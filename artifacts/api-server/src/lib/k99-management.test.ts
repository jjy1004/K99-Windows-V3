import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { MessageHistoryInput } from "@workspace/api-zod";

const dir = path.resolve(import.meta.dirname, "../../../../generated-artifacts/management-test-data", randomUUID());
process.env.NODE_ENV = "test";
process.env.K99_TEST_DATA_DIR = dir;
const store = await import("./k99-store");
const management = await import("./k99-management");
const { worksheetPrices } = await import("./k99-catalog");
const { closeTestDatabase } = store;
const { RecordMessageHistoryBody } = await import("@workspace/api-zod");
let checks = 0;
function check(name: string, fn: () => void) { fn(); checks++; console.log(`확인 ${checks}: ${name}`); }
try {
  const catalog = store.workspace().catalog;
  check("하프패딩 일반 39,000원·프리미엄 48,000원", () => {
    const c = catalog.find(c => c.name === "하프패딩")!;
    assert.equal(c.price, 39000); assert.equal(c.premiumPrice, 48000);
  });
  check("엑셀 38품목과 기존 운동화·어그·미기재 품목 보존", () => {
    assert.equal(worksheetPrices.length, 38);
    for (const [category, name] of worksheetPrices)
      assert.ok(catalog.some(c => c.category === category && c.name === name), `${category} · ${name} 보존`);
    for (const [name, price] of [["운동화 일반 세탁", 9000], ["운동화 프리미엄 세탁", 18000], ["어그부츠 샌들", 39000], ["하프 어그 부츠", 49000]] as const)
      assert.equal(catalog.find(c => c.name === name)?.price, price);
    assert.ok(catalog.find(c => c.name === "니트·스웨터"));
    assert.equal(catalog.filter(c => c.name === "어그부츠").length, 0);
  });
  store.transaction(s => {
    const base = s.customers[0]!;
    s.customers.push({ ...base, id: "mg-test-existing", name: "명부검증", phone: "010-9999-8801", address: "기존 주소", note: "보존할 특이사항", balance: 777000, visits: 12 });
    s.orders.push({ ...s.orders[0]!, id: "mg-test-order", customerId: "mg-test-existing", customerName: "명부검증", customerPhone: "010-9999-8801", status: "ready", archivedAt: undefined, inspectionErrorAt: undefined });
  });
  const protectedData = () => { const s = store.readState(); return JSON.stringify({ orders: s.orders, ledger: s.voucherLedger, photos: s.photoFiles, sequence: s.sequence, tags: s.manualTagRegistry, settings: s.settings }); };
  const baseline = protectedData();
  const row = () => store.readState().customers.find(c => c.id === "mg-test-existing")!;
  const payload = { requestId: randomUUID(), updateExisting: true, rows: [
    { name: "명부검증수정", phone: "01099998801", address: "", note: "", expectedId: row().id, expectedProfile: management.profileFingerprint(row()) },
    { name: "신규명부검증", phone: "01099998802", address: "신규 주소", note: "신규 메모" },
  ] };
  check("명부 신규·기존 갱신 및 빈 주소·특이사항 보존", () => {
    assert.deepEqual(management.importCustomerProfiles(payload), { created: 1, updated: 1, unchanged: 0 });
    assert.equal(row().address, "기존 주소"); assert.equal(row().note, "보존할 특이사항");
    assert.equal(row().balance, 777000); assert.equal(row().visits, 12);
  });
  check("명부 재시도 중복 생성 방지", () => {
    assert.deepEqual(management.importCustomerProfiles(payload), { created: 1, updated: 1, unchanged: 0 });
    assert.equal(store.readState().customers.filter(c => c.phone.replace(/\D/g, "") === "01099998802").length, 1);
  });
  check("동일 요청 번호의 다른 파일은 거절", () => assert.throws(() => management.importCustomerProfiles({ ...payload, rows: [{ ...payload.rows[1]!, name: "다른 파일" }] }), /다른 파일/));
  check("뒤 행 충돌 시 앞 행 변경까지 전체 취소", () => {
    const before = JSON.stringify(store.readState().customers);
    assert.throws(() => management.importCustomerProfiles({ requestId: randomUUID(), updateExisting: true, rows: [
      { ...payload.rows[0]!, name: "남으면 안 되는 수정", expectedProfile: management.profileFingerprint(row()) },
      payload.rows[1]!,
    ] }), /변경/);
    assert.equal(JSON.stringify(store.readState().customers), before);
  });
  check("중복 번호·유효하지 않은 전화번호는 반영 전 거절", () => {
    assert.throws(() => management.importCustomerProfiles({ requestId: randomUUID(), rows: [payload.rows[1]!, payload.rows[1]!] }), /중복/);
    assert.throws(() => management.importCustomerProfiles({ requestId: randomUUID(), rows: [{ ...payload.rows[1]!, phone: "123" }] }), /전화번호/);
  });
  check("고객 정보 낙관적 충돌 방지 및 잔액·방문수 보존", () => {
    const c = row(), input = { name: "명부검증개별수정", phone: c.phone, address: "수정 주소", note: "수정 특이사항", expectedProfile: management.profileFingerprint(c) };
    management.saveCustomerProfile(c.id, input);
    assert.equal(row().address, "수정 주소"); assert.equal(row().balance, 777000); assert.equal(row().visits, 12);
    assert.throws(() => management.saveCustomerProfile(c.id, input), /변경/);
  });
  check("품목 가격 수정·추가 및 동시 수정 충돌 방지", () => {
    const c = catalog.find(c => c.name === "하프패딩")!;
    const input = { name: c.name, category: c.category, price: 39001, premiumPrice: 48001, expectedRevision: c.revision ?? 0 };
    management.saveCatalogItem(c.id, input);
    assert.equal(store.workspace().catalog.find(x => x.id === c.id)?.premiumPrice, 48001);
    assert.throws(() => management.saveCatalogItem(c.id, input), /변경/);
    management.saveCatalogItem("mg-new-shoe", { name: "검증 운동화", category: "운동화", price: 25000, premiumPrice: 25000, expectedRevision: 0 });
    assert.equal(store.workspace().catalog.find(x => x.id === "mg-new-shoe")?.price, 25000);
  });
  const notice: MessageHistoryInput = { requestId: randomUUID(), orderId: "mg-test-order", kind: "bankTransfer", channel: "sms", text: "검증용 계좌 안내", recipient: "010-9999-8801", confirmed: true };
  check("발송 준비만으로는 이력 생성 안 함·명시적 완료 확인 필수", () => {
    assert.equal(management.getMessageHistory().length, 0);
    assert.equal(RecordMessageHistoryBody.safeParse({ ...notice, confirmed: false }).success, false);
  });
  check("발송 확인 이력 저장·재시도 중복 방지·본문 보존", () => {
    const r = management.recordMessageHistory(notice);
    assert.equal(r.text, notice.text); assert.ok(Number.isFinite(Date.parse(r.at)));
    assert.deepEqual(management.recordMessageHistory(notice), r);
    assert.equal(management.getMessageHistory().length, 1);
    assert.throws(() => management.recordMessageHistory({ ...notice, text: "다른 본문" }), /다른 발송/);
  });
  check("미완성 변수·잘못된 수신 번호 발송 확인 거절", () => {
    assert.throws(() => management.recordMessageHistory({ ...notice, requestId: randomUUID(), text: "{계좌번호}" }), /완료 확인/);
    assert.throws(() => management.recordMessageHistory({ ...notice, requestId: randomUUID(), recipient: "01000000000" }), /번호/);
  });
  check("과거 접수·장부·사진·접수 순번·수기택·설정 무변경", () => assert.equal(protectedData(), baseline));
  console.log(`관리센터 격리 검증 ${checks}개 통과`);
} finally {
  closeTestDatabase(); fs.rmSync(dir, { recursive: true, force: true });
}

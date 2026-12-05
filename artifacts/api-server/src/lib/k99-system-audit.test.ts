import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { financeReport } from "./k99-finance";
import { stageFirstPhotoTag, claimTagForDownload } from "./k99-tag-policy";
import { renderTagHtml } from "@workspace/k99-core/tags";
import { AGE_BUCKETS, elapsedDays, isArchiveExpired, isRecentDelivery } from "@workspace/k99-core/policies";
import type { FinanceFilterInput } from "@workspace/api-zod";
import type { Order } from "./k99-types";

const run = randomUUID(), root = path.resolve("generated-artifacts", `system-audit-${run}`), evidence = path.resolve("generated-artifacts/k99-audit-evidence");
const decoderRequire = createRequire(import.meta.url);
process.env.NODE_ENV = "test"; process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store"), management = await import("./k99-management");
const desktop = await import("./k99-desktop");
const results: { area: number; name: string; method: string; status: string; actual: string }[] = [];
const ids = { customers: [] as string[], orders: [] as string[], tags: [] as string[], imports: [] as string[] };
const record = (area: number, name: string, method: string, fn: () => string | void) => {
  try { results.push({ area, name, method, status: "통과", actual: fn() || "예상 결과와 일치" }); }
  catch (e) { results.push({ area, name, method, status: "실패", actual: e instanceof Error ? e.message : String(e) }); }
};
const filter: FinanceFilterInput = { mode: "day", period: new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()), customer: "", number: "", status: "", payment: "" };
const finance = () => financeReport(store.readState(), filter);
fs.mkdirSync(evidence, { recursive: true });
try {
  assert.equal(store.dataRoot, root);
  store.transaction(s => { s.customers = []; s.orders = []; s.voucherLedger = []; s.photoFiles = {}; s.autoTags = []; s.settings.backupEnabled = false; s.settings.discountEnabled = false; });
  const settings = store.readState().settings;
  record(1, "TSC 저장·재조회", "격리 SQLite 실제 저장", () => {
    store.saveSettings({ ...settings, labelPrinter: "TSC" }); assert.equal(store.readState().settings.labelPrinter, "TSC");
  });
  const customers = [100000, 200000].map((amount, i) => {
    const c = store.createCustomer({ name: `가상검사${i + 1}`, phone: `010-0000-77${11 + i}`, note: "격리 가상 고객" }); ids.customers.push(c.id);
    store.adjustVoucher(c.id, amount, "가상 충전", `charge-${i}`);
    store.adjustVoucher(c.id, amount, "가상 충전", `charge-${i}`);
    return c;
  });
  const orders = customers.map((c, n) => {
    const input = { requestId: `order-${n}`, customerId: c.id, status: "received" as const, paymentMethod: "voucher" as const, delivery: true,
      items: [9000, 18000, 9000].map((price, i) => ({ id: `item-${n}-${i}`, name: ["일반 가상품목", "프리미엄 가상품목", "운동화 가상품목"][i]!, category: i === 2 ? "운동화" : "의류", amountClass: i === 1 ? "premium" as const : "general" as const, price, quantity: 1, material: "면", color: "흰색", note: "" })) };
    const order = store.createOrder(input); ids.orders.push(order.id); store.createOrder(input);
    store.updateOrder(order.id, { note: "중복 차감 방지 확인", items: order.items, paymentMethod: "voucher" });
    return order;
  });
  record(3, "두 충전 구간·당일 36,000원·재요청/수정 중복 방지", "격리 SQLite 실제 저장", () => {
    assert.deepEqual(store.readState().customers.map(c => c.balance), [74000, 194000]);
    assert.equal(store.readState().voucherLedger.length, 4); assert.equal(store.readState().orders.length, 2);
    assert.equal(finance().total, 72000); assert.equal(finance().paidAmount, 300000); assert.equal(finance().bonusAmount, 40000); assert.equal(finance().voucherCharged, 72000);
    return "74,000원·194,000원 / 접수 72,000원·구매 300,000원·보너스 40,000원 분리";
  });
  const c = customers[0]!, order = orders[0]!;
  const bodyBeforeCatalog = JSON.stringify({ orders: store.readState().orders, ledger: store.readState().voucherLedger });
  const catalog = store.workspace().catalog[0]!;
  management.saveCatalogItem(catalog.id, { name: catalog.name, category: catalog.category, price: 9123, premiumPrice: 18234, expectedRevision: catalog.revision ?? 0 });
  record(6, "단가 수정·과거 접수·정액권 소급 변경 없음", "격리 SQLite 실제 저장", () => {
    assert.equal(JSON.stringify({ orders: store.readState().orders, ledger: store.readState().voucherLedger }), bodyBeforeCatalog);
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", `import{DatabaseSync}from'node:sqlite';const d=new DatabaseSync(process.argv[1],{readOnly:true});const s=JSON.parse(d.prepare('select body from preview_state where id=1').get().body);if(s.settings.labelPrinter!=='TSC'||!s.catalogOverrides.some(c=>c.price===9123))process.exitCode=1;d.close();`, path.join(root, "preview.sqlite")]);
    assert.equal(child.status, 0, child.stderr.toString());
    return "별도 Node 프로세스에서 TSC·수정 단가 보존 확인";
  });
  record(6, "잘못된 단가·동시 수정은 거절", "실제 저장 함수", () => {
    assert.throws(() => management.saveCatalogItem(catalog.id, { ...catalog, premiumPrice: 1, price: 1.5, expectedRevision: 1 }));
    assert.throws(() => management.saveCatalogItem(catalog.id, { ...catalog, premiumPrice: 1, price: 1, expectedRevision: 0 }));
  });
  const importId = randomUUID(); ids.imports.push(importId);
  record(6, "명부 기본 건너뛰기·신규 등록·재전송 보호", "격리 SQLite 실제 저장", () => {
    const before = JSON.stringify(store.readState().customers.find(x => x.id === c.id));
    const input = { requestId: importId, rows: [{ name: "덮어쓰면 안 됨", phone: c.phone, address: "변경 금지", note: "변경 금지" }, { name: "가상명부", phone: "01000007713", address: "", note: "" }] };
    assert.deepEqual(management.importCustomerProfiles(input), { created: 1, updated: 0, unchanged: 1 });
    management.importCustomerProfiles(input);
    assert.equal(JSON.stringify(store.readState().customers.find(x => x.id === c.id)), before);
    ids.customers.push(store.readState().customers.find(x => x.phone === "010-0000-7713")!.id);
  });
  const cert = store.voucherCertificate(c.id);
  fs.writeFileSync(path.join(evidence, "가상_잔액확인서자료.json"), JSON.stringify(cert, null, 2));
  fs.writeFileSync(path.join(evidence, "가상_접수자료.json"), JSON.stringify(order, null, 2));
  const tagState = store.readState(), testOrder: Order = { ...order, photos: [] };
  const docs: string[] = [], a = testOrder.items[0]!, b = testOrder.items[1]!;
  const photo = (item: typeof a, via: string) => {
    const id = `${via}-${randomUUID()}`, tag = stageFirstPhotoTag(tagState, testOrder, item, id, (_id, html) => docs.push(html));
    testOrder.photos.push({ id, itemId: item.id, url: "", archivePath: "", createdAt: new Date().toISOString() });
    if (tag) ids.tags.push(tag.id); return tag;
  };
  record(2, "첫 촬영·반복·다음 품목·일반/휴대폰 교차", "메모리 판정 단위 검사·실물 촬영 아님", () => {
    const first = photo(a, "일반"); assert.ok(first); assert.equal(photo(a, "휴대폰"), null); a.material = "울"; a.color = "파랑"; assert.equal(photo(a, "일반"), null);
    assert.equal(first.material, "면"); assert.equal(first.color, "흰색"); assert.ok(photo(b, "휴대폰")); assert.equal(photo(b, "일반"), null); assert.equal(docs.length, 2);
    const cloned = JSON.parse(JSON.stringify(tagState));
    assert.equal(stageFirstPhotoTag(cloned, testOrder, a, "재진입", () => assert.fail()), null);
    const tag = cloned.autoTags.find((t: { id: string }) => t.id === first.id);
    assert.throws(() => claimTagForDownload(cloned, tag.id, () => { throw Error("문서 읽기 실패"); }));
    assert.equal(tag.autoRequestedAt, undefined);
    assert.throws(() => stageFirstPhotoTag(cloned, { ...testOrder, id: "실패건", photos: [] }, a, "실패", () => { throw Error("저장 실패"); }));
    assert.equal(cloned.autoTags.length, tagState.autoTags!.length);
  });
  const html = docs[0] ?? renderTagHtml(order, settings);
  fs.writeFileSync(path.join(evidence, "가상_30mm_태그.html"), html);
  record(2, "30mm·필수 6항목·QR 독립 디코딩", "실제 생성 SVG를 픽셀로 변환 후 jsQR 독립 해독", () => {
    for (const text of ["30mm", c.name, order.number, a.name, "소재", "색상", "<svg"]) assert.ok(html.includes(text), text);
    const svg = html.match(/<svg[\s\S]*?<\/svg>/)![0], size = Number(svg.match(/viewBox="0 0 (\d+)/)![1]);
    const scale = 8, width = size * scale, pixels = new Uint8ClampedArray(width * width * 4).fill(255);
    for (const m of svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) {
      const pos = ((Number(m[2]) * scale + y) * width + Number(m[1]) * scale + x) * 4; pixels[pos] = pixels[pos + 1] = pixels[pos + 2] = 0;
    }
    const decode = qrDecoder;
    const decoded = decode(pixels, width, width); assert.ok(decoded);
    assert.deepEqual(JSON.parse(decoded.data), { receipt: order.number, item: a.id });
    return "QR 픽셀 독립 해독 일치 / 실제 프린터 출력 미검증";
  });
  record(5, "삭제 보관·복원·완성·출고 후 장부 유지", "격리 SQLite 실제 저장", () => {
    const before = finance().total, balance = store.readState().customers.map(c => c.balance), ledger = JSON.stringify(store.readState().voucherLedger);
    store.updateOrder(order.id, { archived: true }); assert.ok(store.readState().orders.find(x => x.id === order.id)?.archivedAt); assert.equal(finance().total, before);
    store.updateOrder(order.id, { archived: false }); store.updateOrder(order.id, { status: "ready" });
    const ready = store.readState().orders.find(x => x.id === order.id)!.readyAt;
    store.updateOrder(order.id, { status: "delivered" });
    assert.ok(!store.workspace().orders.some(x => x.id === order.id && x.status === "ready"));
    assert.equal(store.readState().orders.find(x => x.id === order.id)!.readyAt, ready);
    assert.equal(finance().total, before); assert.equal(JSON.stringify(store.readState().voucherLedger), ledger); assert.deepEqual(store.readState().customers.map(c => c.balance), balance);
    return "소프트 삭제(archivedAt) / 원본·금융 이력 유지 / 출고 대기에서만 제외";
  });
  record(5, "기간 경계·자정·삭제 168시간·최근 출고 오늘/어제", "명시적 가상 날짜 단위 검사", () => {
    const now = Date.parse("2026-12-02T00:00:00+09:00"), expected = ["recent","m1","m1","m3","m3","m6","m6","y1","y1","y2"];
    const boundaries = [29,30,89,90,179,180,364,365,729,730];
    boundaries.forEach((n, i) => { const d = elapsedDays(new Date(now - n * 86400000).toISOString(), undefined, now); assert.equal(AGE_BUCKETS.find(x => d >= x.min && d <= x.max)!.id, expected[i]); });
    assert.equal(elapsedDays("2026-12-01T23:59:59+09:00", undefined, now), 1);
    assert.equal(isArchiveExpired(new Date(now - 7 * 86400000 + 1).toISOString(), now), false);
    assert.equal(isArchiveExpired(new Date(now - 7 * 86400000).toISOString(), now), true);
    assert.equal(isRecentDelivery("2026-11-30T23:59:59+09:00", now), false);
    return boundaries.join("/") + " 경계와 한국 자정 확인";
  });
  record(6, "한국 날짜·월말·윤일·연말·검색·빈 기간", "가상 상태 순수 집계", () => {
    const state = store.readState(), o = state.orders[0]!;
    state.orders = [{ ...o, createdAt: "2024-02-29T14:59:59Z" }, { ...o, id: "nextday", number: "다른번호", customerId: "다른고객", customerName: "다른 가상고객", customerPhone: "010-0000-9999", createdAt: "2024-02-29T15:00:00Z" }, { ...o, id: "draft", status: "draft", createdAt: "2024-02-29T14:59:59Z" }];
    assert.equal(financeReport(state, { ...filter, period: "2024-02-29" }).orders.length, 1);
    assert.equal(financeReport(state, { ...filter, mode: "month", period: "2024-03" }).orders.length, 1);
    assert.equal(financeReport(state, { ...filter, mode: "year", period: "2024" }).total, 72000);
    assert.equal(financeReport(state, { ...filter, mode: "year", period: "2025" }).total, 0);
    assert.throws(() => financeReport(state, { ...filter, period: "2025-02-29" }));
    assert.equal(financeReport(state, { ...filter, mode: "year", period: "2024", number: o.number }).orders.length, 1);
    assert.equal(financeReport(state, { ...filter, mode: "year", period: "2024", customer: o.customerPhone.replace(/\D/g, "").slice(-8), payment: "voucher", status: o.status }).orders.length, 1);
    state.orders = [{ ...o, createdAt: "2024-12-31T15:00:00Z" }];
    assert.equal(financeReport(state, { ...filter, mode: "year", period: "2025" }).orders.length, 1);
  });
  const prepared = await desktop.prepareMessage({ recipient: c.phone.replace(/\D/g, ""), text: "가상 안내문 · 실제 전송 금지" });
  record(7, "휴대폰 미연동·클라우드 문자 준비", "실제 로컬 연결 차단 함수", () => { assert.equal(prepared.state, "local-required"); return "실제 외부 앱 실행·발송 없음"; });
} finally {
  store.closeTestDatabase(); fs.rmSync(root, { recursive: true, force: true });
  fs.writeFileSync(path.join(evidence, "격리_검사결과.json"), JSON.stringify({ run, root, ids, results, cleanup: { rootRemoved: !fs.existsSync(root), remaining: fs.existsSync(root) ? fs.readdirSync(root) : [], liveDatabaseTouched: false, automaticBackups: false } }, null, 2));
  results.forEach(r => console.log(`${r.status} · ${r.area} · ${r.name} · ${r.actual}`));
  if (results.some(r => r.status === "실패")) process.exitCode = 1;
}

// 설치된 독립 QR 해독기를 사용한다. 인코더의 원문을 읽는 검사가 아니다.
function qrDecoder(pixels: Uint8ClampedArray, width: number, height: number) {
  return independentDecoder(pixels, width, height);
}
// CJS 해독기 로딩은 테스트 시작 시 실행된다.
function independentDecoder(pixels: Uint8ClampedArray, width: number, height: number): { data: string } | null {
  const packageDir = fs.readdirSync(path.resolve("node_modules/.pnpm")).find(n => n.startsWith("jsqr@"));
  if (!packageDir) throw Error("독립 QR 해독기를 찾을 수 없습니다.");
  const decode = decoderRequire(path.resolve("node_modules/.pnpm", packageDir, "node_modules/jsqr/dist/jsQR.js"));
  return decode(pixels, width, height);
}

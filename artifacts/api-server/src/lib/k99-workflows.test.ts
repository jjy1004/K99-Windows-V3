import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DEFAULT_MESSAGES, renderMessage } from "@workspace/k99-core/policies";
import { renderTagHtml, tagQrPayload } from "@workspace/k99-core/tags";

process.env.NODE_ENV = "test";
const root = path.resolve(import.meta.dirname, "../../../../generated-artifacts", `workflows-test-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store");
const desktop = await import("./k99-desktop");
const { PHONE_LINK_SCRIPT } = await import("./k99-desktop-script");
let checks = 0;
const check = (s: string) => { checks++; console.log(`확인 ${checks}: ${s}`); };
try {
  const c = store.createCustomer({ name: "격리 검증 고객", phone: "010-0000-7788", note: "원본 유지" });
  store.adjustVoucher(c.id, 100000, "충전", "one");
  store.adjustVoucher(c.id, 100000, "충전", "one");
  assert.equal(store.readState().customers.find(x => x.id === c.id)!.balance, 110000);
  store.adjustVoucher(c.id, 200000, "충전", "two");
  assert.equal(store.readState().customers.find(x => x.id === c.id)!.balance, 340000);
  store.adjustVoucher(c.id, -10000, "사용", "use");
  store.adjustVoucher(c.id, -10000, "사용", "use");
  assert.equal(store.readState().customers.find(x => x.id === c.id)!.balance, 330000);
  check("충전 두 종류와 재전송 보호·사용 차감");

  const o = store.createOrder({ customerId: c.id, status: "received", paymentMethod: "voucher", delivery: true, items: [{ id: "test-shirt", name: "셔츠", category: "일반", quantity: 2, price: 9000, note: "", material: "면", color: "흰색" }] });
  const snapshot = () => {
    const s = store.readState(), order = s.orders.find(x => x.id === o.id)!;
    return JSON.stringify({ total: order.total, payment: order.paymentMethod, items: order.items, photos: order.photos, balance: s.customers.find(x => x.id === c.id)!.balance, ledger: s.voucherLedger, settings: s.settings, number: order.number });
  };
  const before = snapshot();
  store.updateOrder(o.id, { archived: true });
  assert(store.readState().orders.find(x => x.id === o.id)!.archivedAt);
  assert.equal(snapshot(), before);
  assert.throws(() => store.updateOrder(o.id, { status: "ready" }), /먼저 복원/);
  assert.throws(() => store.updateOrder(o.id, { archived: false, paymentMethod: "cash" }), /별도로/);
  store.updateOrder(o.id, { archived: false });
  assert.equal(snapshot(), before);
  check("삭제 보관·복원이 장부·정액권·품목·설정을 변경하지 않음");

  store.updateOrder(o.id, { inspectionError: true });
  assert.throws(() => store.updateOrder(o.id, { status: "ready" }), /오류 보관함/);
  store.updateOrder(o.id, { archived: true });
  store.updateOrder(o.id, { archived: false });
  assert(store.readState().orders.find(x => x.id === o.id)!.inspectionErrorAt);
  store.updateOrder(o.id, { inspectionError: false });
  store.updateOrder(o.id, { status: "washing" });
  store.updateOrder(o.id, { status: "ready" });
  const readyDate = store.readState().orders.find(x => x.id === o.id)!.readyAt;
  store.updateOrder(o.id, { delivery: false });
  assert.equal(store.readState().orders.find(x => x.id === o.id)!.readyAt, readyDate);
  assert.equal(store.readState().orders.find(x => x.id === o.id)!.total, o.total);
  store.updateOrder(o.id, { status: "delivered" });
  assert.equal(store.readState().orders.find(x => x.id === o.id)!.status, "delivered");
  assert.equal(store.readState().customers.find(x => x.id === c.id)!.balance, 312000);
  check("오류 복원·세탁·완성·출고 이동과 완성일·기존 차감 보존");

  for (const key of ["surcharge", "exemption", "combined"] as const) {
    assert(DEFAULT_MESSAGES[key].includes("입력"));
    const r = renderMessage(DEFAULT_MESSAGES[key], { 고객명: c.name, 매장명: "시험 매장", 접수번호: o.number, 매장전화: "02-000-0000" });
    assert.equal(r.unresolved.length, 0);
    assert.match(r.text, /\[[^\]]*입력[^\]]*\]/);
  }
  assert.match(DEFAULT_MESSAGES.storage7, /접수 후 7일/);
  assert.match(DEFAULT_MESSAGES.storage12, /접수 후 12일/);
  assert.match(DEFAULT_MESSAGES.storage16, /16일 차부터 1점당 1,000원/);
  assert(!DEFAULT_MESSAGES.storage16.includes("매일"));
  const settings = store.readState().settings;
  store.saveSettings({ ...settings, messages: { ...settings.messages, surcharge: "직접 저장한 추가 요금 안내", storage16: DEFAULT_MESSAGES.storage16 } });
  assert.equal(store.readState().settings.messages!.surcharge, "직접 저장한 추가 요금 안내");
  assert.equal(store.readState().settings.messages!.inspection, settings.messages!.inspection);
  assert.equal(store.readState().settings.archiveRoot, settings.archiveRoot);
  check("검수 4종·출고 3종/장기 7·12·16일 문구와 기존 설정 병합 보존");

  for (const args of [
    ["192.168.1.10", "http://localhost", "localhost", "same-origin"],
    ["127.0.0.1", "https://evil.example", "localhost", "cross-site"],
    ["127.0.0.1", "http://localhost", "evil.example", "same-origin"],
  ]) assert.throws(() => desktop.assertDesktopCaller(...args as [string,string,string,string]), /로컬|원격/);
  desktop.assertDesktopCaller("127.0.0.1", "http://localhost:21033", "localhost:8080", "same-origin");
  desktop.assertDesktopCaller("::ffff:127.0.0.1", undefined, "127.0.0.1:8080");
  let invoked = 0;
  const input = { recipient: "010-0000-7788", text: "직접 확인한 안내입니다." };
  const cloud = await desktop.prepareMessage(input, { platform: "linux", run: async () => { invoked++; return ""; } });
  assert.equal(cloud.state, "local-required");
  assert.equal(invoked, 0);
  assert(!fs.existsSync(path.join(root, "message-attachments")));
  check("원격 창 조작 차단·클라우드 안내 및 사진 대체 저장 없음");

  const incomplete = await desktop.prepareMessage(input, { platform: "win32", run: async () => JSON.stringify({ state: "prepared", message: "검증 누락" }) });
  assert.equal(incomplete.state, "partial");
  const complete = await desktop.prepareMessage(input, { platform: "win32", run: async (script, data) => {
    assert.equal(script, PHONE_LINK_SCRIPT);
    assert.equal((data as {text:string}).text, input.text);
    return JSON.stringify({ state: "prepared", message: "준비만 완료", recipientVerified: true, textVerified: true, attachmentVerified: true });
  } });
  assert.equal(complete.state, "prepared");
  await assert.rejects(desktop.prepareMessage({ ...input, text: "[추가 요금 입력]" }, { platform: "win32" }), /안내 내용/);
  await assert.rejects(desktop.prepareMessage({ ...input, imageDataUrl: "data:image/png;base64,AAAA" }, { platform: "win32" }), /PNG/);
  assert(!/SendWait\("\{ENTER\}"\)|SendWait\("~"\)/.test(PHONE_LINK_SCRIPT));
  assert(PHONE_LINK_SCRIPT.includes("recipient-readback") && PHONE_LINK_SCRIPT.includes("기존 작성 중인 메시지"));
  check("번호·본문·첨부 검증 없이는 준비 완료 금지·미작성 문구 차단·기존 초안 보호");

  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  const attached = await desktop.prepareMessage({ ...input, imageDataUrl: png }, { platform: "win32", imageRoot: path.join(root, "message-test"), run: async (_script, data) => {
    const image = (data as { imagePath: string }).imagePath;
    assert(fs.existsSync(image));
    assert(image.startsWith(path.join(root, "message-test")));
    assert(!image.includes(c.name));
    return JSON.stringify({ state: "prepared", message: "준비만 완료", recipientVerified: true, textVerified: true, attachmentVerified: true });
  } });
  assert.equal(attached.state, "prepared");
  check("MMS 첨부는 고객 촬영 폴더가 아닌 별도 문서 위치의 PNG만 사용");

  const html = renderTagHtml(o, settings);
  for (const text of [o.number, c.name, "셔츠", "면", "흰색", "align-items:center", "justify-content:center", "text-align:center", "size:30mm 60mm"]) assert(html.includes(text));
  assert.equal(JSON.parse(tagQrPayload(o, o.items[0])).receipt, o.number);
  check("30mm 문서 전체 중앙 정렬과 QR·소재·색상 정보 보존");
  console.log(`격리 업무 검증 ${checks}개 항목 통과. 실제 Windows 앱과 휴대폰은 모의 결과와 구분해야 합니다.`);
} finally { fs.rmSync(root, { recursive: true, force: true }); }

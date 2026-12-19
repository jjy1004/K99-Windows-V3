import assert from "node:assert/strict";
import { tagPng } from "./__tests__/tag-png";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { renderTagHtml } from "@workspace/k99-core/tags";
import { CompleteCaptureIntakeBody, GetCaptureCompletionResponse } from "@workspace/api-zod";

process.env.NODE_ENV = "test";
process.env.K99_TEST_DATA_DIR = path.resolve("generated-artifacts", `capture-completion-${randomUUID()}`);
const store = await import("./k99-store");
const completion = await import("./k99-capture-completion");
const { autoTagFilePath } = await import("./k99-tags");
const { printItemTagSilently } = await import("./k99-item-tag-silent");
const seed = structuredClone(store.readState());
function fixture(balance = 100000) {
  const id = randomUUID(), customerId = randomUUID();
  store.transaction(state => {
    state.customers.push({ ...structuredClone(seed.customers[0]!), id: customerId, name: "가상 검정 고객",
      phone: "01000001111", note: "기존 특이사항\n날짜별 누적 보존", balance, visits: 0 });
    const items = [0, 1].map(n => ({ ...structuredClone(seed.orders[0]!.items[0]!), id: randomUUID(),
      name: `검정 의류 ${n + 1}`, quantity: 2, price: 1000, material: "면", color: "흰색", amountClass: "general" as const }));
    state.orders.push({ ...structuredClone(seed.orders[0]!), id, customerId, customerName: "가상 검정 고객", customerPhone: "01000001111",
      number: `검정-${id}`, items, status: "draft", paymentMethod: "voucher", note: "기존 접수 메모", photos: [],
      voucherCharged: 0, archivedAt: undefined, inspectionErrorAt: undefined, historyImport: undefined,
      requestId: undefined, total: 4000, subtotal: 4000, discountAmount: 0, discountRate: 0, discountMinTotal: 0 });
    Object.assign(state.settings, { tagEnabled: true, laundryTagMode: "label", labelPrinter: "가상 프린터", discountEnabled: false });
  });
  return id;
}
function document(orderId: string, index: number, state?: string) {
  const order = completion.getCaptureCompletion(orderId).order, item = order.items[index]!, id = randomUUID();
  const file = autoTagFilePath(id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, renderTagHtml({ ...order, items: [item] }, store.readState().settings));
  store.transaction(s => (s.autoTags ??= []).push({ id, orderId, itemId: item.id, firstPhotoId: randomUUID(),
    itemName: item.name, material: item.material, color: item.color, orderNumber: order.number,
    createdAt: new Date().toISOString(), autoRequestedAt: new Date().toISOString() }));
  const marker = file.replace(/\.html$/, ".silent-print.json");
  if (state) fs.writeFileSync(marker, JSON.stringify({ state }));
  return { file, marker };
}
const stamp = (id: string) => completion.getCaptureCompletion(id).orderStamp;
const finish = (id: string, source: "button" | "all-tags" = "button", expectedOrderStamp = stamp(id)) =>
  completion.completeCaptureIntake(id, { source, expectedOrderStamp });
const text = () => JSON.stringify(store.readState());
const customer = (id: string) => {
  const state = store.readState(), order = state.orders.find(o => o.id === id)!;
  return state.customers.find(c => c.id === order.customerId)!;
};

const partial = fixture(), first = document(partial, 0, "submitted"), second = document(partial, 1);
GetCaptureCompletionResponse.parse(completion.getCaptureCompletion(partial));
assert.equal(completion.getCaptureCompletion(partial).issuedItems, 1);
assert.equal(completion.getCaptureCompletion(partial).allIssued, false, "문서 생성·claim만으로 전량 발행 처리하지 않음");
for (const status of ["started", "uncertain", "failed", "not-installed", "local-required"]) {
  fs.writeFileSync(second.marker, JSON.stringify({ state: status }));
  const before = text();
  assert.throws(() => finish(partial, "all-tags"), /접수 완료 버튼/);
  assert.equal(text(), before);
}
const beforePartial = store.readState(), oldStamp = stamp(partial), oldCustomer = customer(partial);
const confirmed = finish(partial);
assert.equal(confirmed.id, partial); assert.equal(confirmed.status, "received");
assert.equal(customer(partial).visits, oldCustomer.visits + 1);
assert.equal(customer(partial).balance, oldCustomer.balance - confirmed.total);
assert.equal(store.readState().orders.length, beforePartial.orders.length, "카드용 접수를 별도 생성하지 않음");
assert.equal(store.readState().sequence, beforePartial.sequence);
assert.equal(customer(partial).note, oldCustomer.note);
assert.deepEqual(confirmed.photos, beforePartial.orders.find(o => o.id === partial)!.photos);
const once = text();
for (let n = 0; n < 40; n++) finish(partial, "button", oldStamp);
assert.throws(() => finish(partial, "all-tags", oldStamp), /접수 완료 버튼/);
assert.equal(text(), once, "버튼 반복·과거 자동 요청은 방문·잔액·장부에 한 번만 반영");
assert.equal(fs.readFileSync(first.marker, "utf8"), '{"state":"submitted"}');
for (const status of ["washing", "ready", "delivered"] as const) {
  store.transaction(state => { state.orders.find(o => o.id === partial)!.status = status; });
  const advanced = text(); assert.equal(finish(partial, "button", oldStamp).status, status); assert.equal(text(), advanced);
}

const all = fixture(); document(all, 0, "submitted"); const last = document(all, 1, "submitted");
assert.equal(completion.getCaptureCompletion(all).allIssued, true);
fs.writeFileSync(last.marker, "{잘못된 기록");
assert.equal(completion.getCaptureCompletion(all).allIssued, false);
fs.writeFileSync(last.marker, '{"state":"submitted"}');
const allStamp = stamp(all);
const beforeAutomatic = text();
assert.throws(() => finish(all, "all-tags", allStamp), /접수 완료 버튼/);
assert.equal(text(), beforeAutomatic, "전량 라벨 발행이어도 자동 요청으로 확정·정산하지 않음");
assert.equal(completion.getCaptureCompletion(all).order.status, "draft");
assert.equal(finish(all, "button", allStamp).status, "received");
const allOnce = text(); finish(all, "button", allStamp); assert.equal(text(), allOnce);

const changed = fixture(); document(changed, 0, "submitted"); document(changed, 1, "submitted");
const stale = stamp(changed);
store.transaction(state => { state.orders.find(o => o.id === changed)!.items[0]!.quantity++; });
assert.equal(completion.getCaptureCompletion(changed).allIssued, false, "출력 후 수량 추가는 전량 발행으로 오인하지 않음");
const changedBefore = text(); assert.throws(() => finish(changed, "button", stale), /변경/); assert.equal(text(), changedBefore);
const newer = stamp(changed);
store.transaction(state => { state.orders.find(o => o.id === changed)!.paymentMethod = "cash"; });
assert.throws(() => finish(changed, "button", newer), /변경/);

const poor = fixture(0); document(poor, 0, "submitted"); document(poor, 1, "submitted");
const insufficient = text(); assert.throws(() => finish(poor, "button"), /잔액/); assert.equal(text(), insufficient);
assert.equal(completion.getCaptureCompletion(poor).allIssued, true, "확정 실패에도 발행 성공 기록 보존");
store.transaction(state => { state.customers.find(c => c.id === customer(poor).id)!.balance = 10000; });
assert.equal(finish(poor).status, "received");
assert.equal(customer(poor).balance, 6000);
const charged = text(); finish(poor); assert.equal(text(), charged);

const mixed = fixture(), mixedOrder = completion.getCaptureCompletion(mixed).order, item = mixedOrder.items[0]!;
const png = tagPng();
const itemStamp = JSON.stringify([item.id, item.name, item.quantity, item.material, item.color]);
const beforePrint = text();
await printItemTagSilently(mixed, item.id, { silent: true, pages: [`data:image/png;base64,${png.toString("base64")}`], itemStamp },
  { platform: "win32", run: async () => '{"state":"submitted","message":"실장비 미연결 검정"}' });
assert.equal(text(), beforePrint, "기존 출력 함수 자체는 DB·정산을 변경하지 않음");
document(mixed, 1, "submitted");
assert.equal(completion.getCaptureCompletion(mixed).allIssued, false, "사진 없는 한 장만으로 두 점의 발행 완료를 인정하지 않음");
await printItemTagSilently(mixed, item.id, { silent: true, pages: [`data:image/png;base64,${png.toString("base64")}`], itemStamp, unitIndex: 2 },
  { platform: "win32", run: async () => '{"state":"submitted","message":"두 번째 수량 격리 검정"}' });
assert.equal(completion.getCaptureCompletion(mixed).allIssued, true, "사진 없는 발행과 촬영 라벨 성공을 함께 조회");
const mixedBefore = text();
assert.throws(() => finish(mixed, "all-tags"), /접수 완료 버튼/);
assert.equal(text(), mixedBefore);
finish(mixed, "button");
const key = createHash("sha256").update(JSON.stringify([mixed, item.id, itemStamp, 1])).digest("hex");
assert(fs.existsSync(path.join(store.dataRoot, "tag-documents", "item-tags", key + ".silent-print.json")));
for (const flag of ["archivedAt", "inspectionErrorAt"] as const) {
  const id = fixture(); store.transaction(state => { state.orders.find(o => o.id === id)![flag] = new Date().toISOString(); });
  const before = text(); assert.throws(() => finish(id), /보관·오류/); assert.equal(text(), before);
}
const empty = fixture(); store.transaction(state => { state.orders.find(o => o.id === empty)!.items = []; });
assert.equal(completion.getCaptureCompletion(empty).allIssued, false);
const emptyBefore = text(); assert.throws(() => finish(empty)); assert.equal(text(), emptyBefore);
// 가접수(draft, 정액권 차감·사진 연결 전) 고객 변경 허용 및 확정 건 고객 변경 409 차단 검증
const draftForSwap = fixture();
const otherCustomer = store.createCustomer({ name: "변경대상고객", phone: "010-7777-8888", address: "" });
const swapped = store.updateOrder(draftForSwap, { customerId: otherCustomer.id, paymentMethod: "card" });
assert.equal(swapped.customerId, otherCustomer.id);
assert.equal(swapped.customerName, "변경대상고객");
const confirmedForSwap = store.updateOrder(draftForSwap, { status: "received" });
assert.equal(confirmedForSwap.status, "received");
assert.throws(() => store.updateOrder(draftForSwap, { customerId: store.workspace().customers[0]!.id }), /확정된 접수의 고객/);
assert(!CompleteCaptureIntakeBody.safeParse({ source: "other", expectedOrderStamp: allStamp }).success);
assert(!CompleteCaptureIntakeBody.safeParse({ source: "button" }).success);

// 브라우저 검사도 이 합성 자료만 사용한다.
const browserId = fixture(), workspace = store.workspace();
workspace.orders = [workspace.orders.find(order => order.id === browserId)!];
workspace.customers = [workspace.customers.find(c => c.id === workspace.orders[0]!.customerId)!];
fs.mkdirSync("generated-artifacts/capture-completion-check", { recursive: true });
fs.writeFileSync("generated-artifacts/capture-completion-check/fixture.json", JSON.stringify(workspace));
const report = { passed: true, directory: store.dataRoot, checks: [
  "부분 발행·문서/claim/불확실 상태 제외", "버튼 단독 확정", "전량 성공이어도 버튼 전에는 가접수 유지", "반복 40회 중복 방문·차감 방지",
  "진행 상태 역행 방지", "수량·결제 변경 거부", "잔액 부족 롤백·재인쇄 없는 재시도", "기존 무인 출력 DB 불변",
  "사진 없는 라벨 혼합", "사진·메모·다른 접수 보존", "보관·오류·빈 품목 차단",
] };
store.closeTestDatabase();
fs.writeFileSync("generated-artifacts/capture-completion-check/server-report.json", JSON.stringify(report, null, 2));
console.log("통과: 촬영 접수 완료·전량 발행·멱등 정산·실패 복구 격리 검사");

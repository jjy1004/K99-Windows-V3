import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { CreateOrderResponse, UpdateOrderResponse, GetWorkspaceResponse } from "@workspace/api-zod";

process.env["NODE_ENV"] = "test";
const directory = path.resolve("generated-artifacts", `manual-tags-${randomUUID()}`);
process.env["K99_TEST_DATA_DIR"] = directory;
const store = await import("./k99-store");
const tags = await import("./k99-tags");
try {
  const initial = store.readState();
  const oldOrders = JSON.stringify(initial.orders);
  const oldCustomers = JSON.stringify(initial.customers);
  const oldLedger = JSON.stringify(initial.voucherLedger);
  const settings = store.saveSettings({ ...initial.settings, laundryTagMode: "manual", tagEnabled: false, manualTagNextNumber: 321 });
  assert.equal(settings.manualTagNextNumber, 321);
  const input = { customerId: initial.customers[0]!.id, status: "draft" as const, paymentMethod: "cash" as const, requestId: randomUUID(), items: [
    { id: randomUUID(), name: "수기택 검증 품목", category: "의류", quantity: 2, price: 9000, note: "", material: "", color: "" },
  ] };
  const order = store.createOrder(input);
  const sheet = tags.prepareManualTags(order.id);
  assert.deepEqual(sheet.items[0]!.numbers, ["321-1", "321-2"]);
  assert.deepEqual(tags.prepareManualTags(order.id), sheet);
  assert.equal(store.createOrder(input).id, order.id);
  assert.equal(store.readState().settings.manualTagNextNumber, 322);
  const after = store.readState();
  assert.equal(JSON.stringify(after.orders.filter(o => o.id !== order.id)), oldOrders);
  assert.equal(JSON.stringify(after.customers), oldCustomers);
  assert.equal(JSON.stringify(after.voucherLedger), oldLedger);
  const same = store.saveSettings({ ...after.settings });
  assert.equal(same.manualTagNextNumber, 322);
  assert.throws(() => store.saveSettings({ ...same, manualTagNextNumber: 10001 }), /1~10000/);
  assert.throws(() => store.saveSettings({ ...same, settingsRevision: 0 }), /다른 화면/);
  const label = store.saveSettings({ ...same, laundryTagMode: "label", tagEnabled: true, labelPrinter: "Xprinter XP-TT374B" });
  assert.equal(label.tagMode, "print-dialog");
  const labelOrder = store.createOrder({ ...input, requestId: randomUUID() });
  assert(!store.readState().manualTagRegistry!.orders[labelOrder.id]);
  assert.throws(() => tags.prepareManualTags(order.id), /수기택/);
  const off = store.saveSettings({ ...label, laundryTagMode: "none" });
  assert.equal(off.tagEnabled, false);
  assert.equal(JSON.stringify(store.readState().manualTagRegistry), JSON.stringify(after.manualTagRegistry));
  store.saveSettings({ ...off, laundryTagMode: "manual", manualTagNextNumber: 3 });
  const threeInput = { ...input, requestId: randomUUID(), items: [1, 2, 3].map(n => ({ ...input.items[0]!, id: randomUUID(), name: `세탁물 ${n}`, quantity: 1 })) };
  const three = CreateOrderResponse.parse(store.createOrder(threeInput));
  assert(three.number.includes("-"));
  assert.equal(three.manualTag!.customerNumber, 3);
  assert.deepEqual(three.manualTag!.items.flatMap(i => i.numbers), ["3-1", "3-2", "3-3"]);
  assert.equal(store.createOrder(threeInput).id, three.id);
  assert.equal(store.readState().settings.manualTagNextNumber, 4);
  const increased = UpdateOrderResponse.parse(store.updateOrder(three.id, { items: [
    { ...three.items[0]!, quantity: 2 }, ...three.items.slice(1),
    { ...three.items[0]!, id: randomUUID(), name: "추가 품목", quantity: 1 },
  ] }));
  assert.deepEqual(increased.manualTag!.items.map(i => i.numbers), [["3-1", "3-4"], ["3-2"], ["3-3"], ["3-5"]]);
  assert.equal(increased.number, three.number);
  const fresh = GetWorkspaceResponse.parse(store.workspace()).orders.find(o => o.id === three.id)!;
  assert.deepEqual(fresh.manualTag, increased.manualTag);
  const four = store.createOrder({ ...input, requestId: randomUUID() });
  assert.equal(four.customerId, three.customerId);
  assert.equal(four.manualTag!.customerNumber, 4);
  let current = store.readState();
  store.saveSettings({ ...current.settings, manualTagNextNumber: 20 });
  const twenty = store.createOrder({ ...input, requestId: randomUUID() });
  assert.equal(twenty.manualTag!.customerNumber, 20);
  assert.equal(store.readState().orders.find(o => o.id === three.id)!.manualTag!.customerNumber, 3);
  assert.equal(store.readState().orders.find(o => o.id === order.id)!.manualTag!.customerNumber, 321);
  assert.equal(store.readState().settings.manualTagNextNumber, 21);
  current = store.readState();
  const existingState = JSON.stringify({ customers: current.customers, ledger: current.voucherLedger, photos: current.photoFiles });
  const itemsBefore = JSON.stringify(current.orders.find(o => o.id === three.id)!.items);
  assert.throws(() => store.updateOrder(three.id, { items: [{ ...three.items[0]!, price: 100000001 }] }), /접수 총액/);
  current = store.readState();
  assert.equal(JSON.stringify(current.orders.find(o => o.id === three.id)!.items), itemsBefore);
  assert.equal(JSON.stringify({ customers: current.customers, ledger: current.voucherLedger, photos: current.photoFiles }), existingState);
  store.transaction(state => {
    state.settings.laundryTagMode = "manual";
    state.manualTagRegistry = { customers: Object.fromEntries(Array.from({ length: 10000 }, (_, i) => [`full-${i}`, { number: i + 1, nextItem: 1 }])), orders: {} };
  });
  const full = JSON.stringify(store.readState());
  assert.throws(() => store.createOrder({ ...input, requestId: randomUUID() }), /모두 사용/);
  assert.equal(JSON.stringify(store.readState()), full);
  process.stdout.write("격리 DB: 설정 저장·번호 영속성·요청 재시도·중복 방지·출력 방식·과거 장부 보존·번호 소진 시 전체 롤백 통과\n");
} finally {
  store.closeTestDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
}

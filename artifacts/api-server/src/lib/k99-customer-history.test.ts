import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { ImportCustomerProfilesBody, ImportCustomerProfilesResponse, GetWorkspaceResponse } from "@workspace/api-zod";
import { elapsedDays, AGE_BUCKETS } from "@workspace/k99-core/policies";
process.env.NODE_ENV = "test";
const directory = path.resolve("generated-artifacts", `customer-history-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = directory;
const store = await import("./k99-store");
const management = await import("./k99-management");
const { financeReport } = await import("./k99-finance");
try {
  const initial = store.readState();
  const filter = { mode: "year" as const, period: "2026", customer: "", number: "", status: "" as const, payment: "" as const };
  const originalFinance = JSON.stringify(financeReport(initial, filter));
  const originalOrders = JSON.stringify(initial.orders), originalCustomers = JSON.stringify(initial.customers);
  const originalLedger = JSON.stringify(initial.voucherLedger), originalTags = JSON.stringify(initial.manualTagRegistry);
  const base = { name: "가상 이력 고객", phone: "1098765432", address: "가상 주소", note: "가상 메모" };
  const history = { reference: "가상엑셀-1", createdAt: "2026/01/01", readyAt: "2026.09.05", visits: 7, visitHistory: "원본 방문 이력 보존", orderTotal: 30000 };
  const input = ImportCustomerProfilesBody.parse({ requestId: randomUUID(), rows: [
    { ...base, history: { ...history, itemName: "정장 상의", quantity: 2, unitPrice: 7000, amount: 14000 } },
    { ...base, history: { ...history, itemName: "운동화", quantity: 1, amount: 19000 } },
  ] });
  const result = ImportCustomerProfilesResponse.parse(management.importCustomerProfiles(input));
  assert.equal(result.created, 1); assert.equal(result.ordersCreated, 1);
  let state = store.readState(), order = state.orders.find(o => o.number === history.reference)!;
  assert.equal(order.status, "ready"); assert.equal(order.total, 30000); assert.equal(order.subtotal, 33000);
  assert.equal(order.items.length, 2); assert.equal(order.items.reduce((n, i) => n + i.quantity, 0), 3);
  assert.equal(order.historyImport!.paymentKnown, false);
  assert(order.note.includes("원본 방문 이력 보존"));
  assert.equal(state.customers.find(c => c.id === order.customerId)!.phone, "010-9876-5432");
  assert.equal(state.customers.find(c => c.id === order.customerId)!.visits, 7);
  const now = Date.parse("2026-12-04T00:00:00+09:00");
  assert.equal(elapsedDays(order.createdAt, order.readyAt, now), 90);
  assert.equal(AGE_BUCKETS.find(b => 90 >= b.min && 90 <= b.max)!.id, "m3");
  assert.equal(elapsedDays(order.createdAt, order.readyAt, now - 86400000), 89);
  assert(GetWorkspaceResponse.parse(store.workspace()).orders.find(o => o.id === order.id)!.historyImport);
  assert.equal(JSON.stringify(state.orders.filter(o => !o.historyImport)), originalOrders);
  assert.equal(JSON.stringify(state.customers.filter(c => c.id !== order.customerId)), originalCustomers);
  assert.equal(JSON.stringify(state.voucherLedger), originalLedger);
  assert.equal(JSON.stringify(state.manualTagRegistry), originalTags);
  assert.equal(state.sequence, initial.sequence);
  assert.equal(JSON.stringify(financeReport(state, filter)), originalFinance);
  const snapshot = JSON.stringify(state);
  management.importCustomerProfiles(input);
  assert.equal(JSON.stringify(store.readState()), snapshot);
  const duplicate = management.importCustomerProfiles({ ...input, requestId: randomUUID() });
  assert.equal(duplicate.ordersCreated, 0); assert.equal(duplicate.ordersSkipped, 1);
  state = store.readState();
  const beforeBad = JSON.stringify(state);
  assert.throws(() => management.importCustomerProfiles({ requestId: randomUUID(), rows: [{ ...base, history: { itemName: "날짜 없음" } }] }), /날짜/);
  assert.equal(JSON.stringify(store.readState()), beforeBad);
  assert.throws(() => management.importCustomerProfiles({ requestId: randomUUID(), rows: [{ ...base, history: { ...history, itemName: "다른 내용", amount: 1 } }] }), /덮어쓰지/);
  assert.equal(JSON.stringify(store.readState()), beforeBad);
  const voucher = management.importCustomerProfiles({ requestId: randomUUID(), rows: [{ ...base, history: { reference: "과거정액권", createdAt: "2026-01-01", readyAt: "2026-01-10", itemName: "와이셔츠", amount: 15000, paymentMethod: "voucher" } }] });
  assert.equal(voucher.ordersCreated, 1);
  order = store.readState().orders.find(o => o.number === "과거정액권")!;
  const beforeDelivery = JSON.stringify(store.readState().voucherLedger);
  store.updateOrder(order.id, { status: "delivered" });
  assert.equal(JSON.stringify(store.readState().voucherLedger), beforeDelivery);
  assert.equal(store.readState().orders.find(o => o.id === order.id)!.voucherCharged, 0);
  const disk = new DatabaseSync(path.join(directory, "preview.sqlite"), { readOnly: true });
  try {
    const persisted = JSON.parse(disk.prepare("SELECT body FROM preview_state WHERE id=1").get()!.body as string);
    assert(persisted.orders.find((o: { id: string }) => o.id === order.id).historyImport);
  } finally { disk.close(); }
  const legacy = management.importCustomerProfiles({ requestId: randomUUID(), rows: [{ name: "명부 전용", phone: "01012349876", address: "", note: "" }] });
  assert.deepEqual(legacy, { created: 1, updated: 0, unchanged: 0 });
  assert(!store.readState().orders.some(o => o.customerName === "명부 전용"));
  process.stdout.write("통과: 격리 SQLite 저장·다중 품목 카드·미구분 완성·기간 경계·재조회·원본 방문수·중복/충돌/무날짜 차단·기존 장부/태그/수기번호/정산 보존·과거 정액권 재차감 방지\n");
} finally {
  store.closeTestDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
}

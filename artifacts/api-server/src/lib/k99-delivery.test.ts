import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isRecentDelivery } from "@workspace/k99-core/policies";
import { RestoreDeliveryBody, UpdateOrderResponse } from "@workspace/api-zod";

process.env.NODE_ENV = "test";
const root = path.resolve(import.meta.dirname, "../../../../generated-artifacts", `delivery-test-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store");
let checks = 0;
const pass = (message: string) => { checks++; console.log(`확인 ${checks}: ${message}`); };
try {
  const now = Date.parse("2026-12-01T23:59:59+09:00");
  assert(isRecentDelivery("2026-11-30T00:00:00+09:00", now));
  assert(isRecentDelivery("2026-12-01T00:00:00+09:00", now));
  assert(!isRecentDelivery("2026-11-29T23:59:59+09:00", now));
  assert(!isRecentDelivery("2026-12-02T00:00:00+09:00", now));
  assert(!isRecentDelivery(undefined, now));
  assert(!isRecentDelivery("잘못된 날짜", now));
  assert(!isRecentDelivery("2026-11-30T23:59:59+09:00", Date.parse("2026-12-02T00:00:00+09:00")));
  pass("한국 날짜 오늘·어제, 자정 경계, 누락·잘못된 날짜·미래 출고 제외");
  const c = store.createCustomer({ name: "출고 격리검증", phone: "01000006637", note: "보존할 주의사항" });
  store.adjustVoucher(c.id, 100000, "격리 시험 충전");
  const order = store.createOrder({ customerId: c.id, status: "received", paymentMethod: "voucher", items: [
    { id: "delivery-item", name: "검증 셔츠", category: "일반", quantity: 2, price: 9000, note: "보존", material: "면", color: "흰색" },
  ] });
  store.updateOrder(order.id, { status: "ready" });
  const originalReadyAt = new Date(Date.now() - 90 * 86400000).toISOString();
  store.transaction(s => {
    const o = s.orders.find(x => x.id === order.id)!;
    o.readyAt = originalReadyAt;
    o.photos.push({ id: "preserved-photo", itemId: "delivery-item", url: "/api/photos/preserved-photo",
      archivePath: "D:\\K99과천매장\\01_고객세탁사진\\보존.png", createdAt: originalReadyAt });
  });
  const beforeDelivery = store.readState();
  const delivered = store.updateOrder(order.id, { status: "delivered" });
  assert(delivered.deliveredAt && delivered.deliveryEventId);
  assert(isRecentDelivery(delivered.deliveredAt));
  assert.equal(delivered.readyAt, originalReadyAt);
  assert.equal(delivered.deliveryHistory?.length, 1);
  assert.equal(UpdateOrderResponse.parse(delivered).deliveryEventId, delivered.deliveryEventId);
  const firstAt = delivered.deliveredAt, firstEvent = delivered.deliveryEventId;
  pass("출고 시 서버 시각·고유 이벤트 기록, 기존 완성일 유지 및 응답 계약 확인");
  const same = store.updateOrder(order.id, { status: "delivered" });
  assert.equal(same.deliveredAt, firstAt);
  assert.equal(same.deliveryHistory?.length, 1);
  pass("출고 완료 중복 요청은 시각 갱신·이력 중복·이틀 기간 연장 없음");
  const deliveredSnapshot = store.readState();
  assert.throws(() => store.updateOrder(order.id, { status: "ready" }), /2일 출고/);
  assert.deepEqual(store.readState(), deliveredSnapshot);
  const restored = store.restoreDelivery(order.id, firstAt, firstEvent);
  assert.equal(restored.status, "ready");
  assert.equal(restored.readyAt, originalReadyAt);
  assert.equal(restored.deliveredAt, undefined);
  assert.equal(restored.deliveryEventId, undefined);
  assert.equal(restored.deliveryHistory?.length, 2);
  const unchanged = (s: ReturnType<typeof store.readState>) => ({
    ...s, orders: s.orders.map(o => o.id === order.id ? {
      ...o, status: "", deliveredAt: "", deliveryEventId: "", deliveryHistory: [],
    } : o),
  });
  assert.deepEqual(unchanged(beforeDelivery), unchanged(store.readState()));
  pass("복구는 상태만 변경: 원장·정액권·방문수·완성일·사진·품목·설정 불변");
  const afterRestore = store.readState();
  store.restoreDelivery(order.id, firstAt, firstEvent);
  assert.deepEqual(store.readState(), afterRestore);
  pass("중복 복구 요청은 안전한 동일 결과로 반환하고 이력·정산 추가 없음");
  const again = store.updateOrder(order.id, { status: "delivered" });
  assert(again.deliveredAt && again.deliveryEventId);
  assert.notEqual(again.deliveryEventId, firstEvent);
  const againSnapshot = store.readState();
  assert.throws(() => store.restoreDelivery(order.id, again.deliveredAt!, firstEvent), /상태가 변경/);
  assert.deepEqual(store.readState(), againSnapshot);
  pass("재출고는 새 고유번호, 오래된 카드의 복구 요청은 동일 시각이어도 거부");
  store.updateOrder(order.id, { archived: true });
  assert.throws(() => store.restoreDelivery(order.id, again.deliveredAt!, again.deliveryEventId!), /먼저 정상 복원/);
  store.updateOrder(order.id, { archived: false });
  store.transaction(s => { s.orders.find(o => o.id === order.id)!.inspectionErrorAt = new Date().toISOString(); });
  assert.throws(() => store.restoreDelivery(order.id, again.deliveredAt!, again.deliveryEventId!), /먼저 정상 복원/);
  store.transaction(s => { delete s.orders.find(o => o.id === order.id)!.inspectionErrorAt; });
  pass("삭제·오류 보관 건의 직접 출고 복구 차단");
  store.transaction(s => {
    s.orders.find(o => o.id === order.id)!.deliveredAt = new Date(Date.now() - 3 * 86400000).toISOString();
  });
  const expired = store.readState(), expiredOrder = expired.orders.find(o => o.id === order.id)!;
  assert.throws(() => store.restoreDelivery(order.id, expiredOrder.deliveredAt!, expiredOrder.deliveryEventId!), /오늘·어제/);
  assert.deepEqual(store.readState(), expired);
  pass("이틀 기간을 벗어난 건은 서버에서도 거부하고 자료 불변");
  store.transaction(s => {
    const o = s.orders.find(x => x.id === order.id)!;
    delete o.deliveredAt; delete o.deliveryEventId;
  });
  const legacy = store.readState();
  assert.throws(() => store.restoreDelivery(order.id, firstAt, firstEvent), /상태가 변경/);
  assert.deepEqual(store.readState(), legacy);
  assert(!RestoreDeliveryBody.safeParse({ expectedDeliveredAt: firstAt }).success);
  pass("과거 출고일 추정·기록 보충 없음, 불완전한 복구 요청 차단");
  console.log(`출고 복구 격리 검사 ${checks}개 통과`);
} finally {
  store.closeTestDatabase();
  fs.rmSync(root, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isArchiveExpired, isRecentDelivery } from "@workspace/k99-core/policies";

process.env.NODE_ENV = "test";
const root = path.resolve(import.meta.dirname, "../../../../generated-artifacts", `retention-test-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store");
const realNow = Date.now;
let now = realNow();
Date.now = () => now;
const day = 86400000;
let checks = 0;
const pass = (text: string) => { checks++; console.log(`확인 ${checks}: ${text}`); };
try {
  const archivedAt = "2026-11-20T10:15:30+09:00", archivedTime = Date.parse(archivedAt);
  assert(!isArchiveExpired(archivedAt, archivedTime + 7 * day - 1));
  assert(isArchiveExpired(archivedAt, archivedTime + 7 * day));
  assert(isArchiveExpired(archivedAt, archivedTime + 100 * day));
  assert(!isArchiveExpired(archivedAt, archivedTime - 1));
  for (const date of [undefined, "", "날짜 미확인"]) assert(!isArchiveExpired(date, now));
  assert(!isArchiveExpired(archivedAt, NaN));
  pass("삭제 보관 168시간 경계·장기 종료, 누락·잘못된 날짜·미래 시각은 추정 정리하지 않음");

  const customer = store.createCustomer({ name: "보관기간 격리 검증", phone: "010-0000-8264", note: "고객 특이사항 보존" });
  store.adjustVoucher(customer.id, 100000, "검증 충전", "retention-charge");
  const items = [{ id: "retention-shirt", name: "셔츠", category: "일반", price: 9000, quantity: 2, note: "품목 메모", material: "면", color: "흰색" }];
  const order = store.createOrder({ customerId: customer.id, status: "received", paymentMethod: "voucher", items });
  store.updateOrder(order.id, { status: "ready" });
  const photo = path.join(root, "preserved-photo.png");
  fs.writeFileSync(photo, Buffer.from("격리 시험 원본 파일"));
  store.transaction(s => {
    const o = s.orders.find(x => x.id === order.id)!;
    o.archivedAt = archivedAt;
    o.photos.push({ id: "retention-photo", itemId: items[0]!.id, url: "/api/photos/retention-photo",
      archivePath: photo, createdAt: o.createdAt });
  });
  const archived = store.readState();
  now = archivedTime + 7 * day;
  const summary = store.workspace().summary;
  assert.throws(() => store.updateOrder(order.id, { archived: false }), /7일 복원 유예/);
  assert.deepEqual(store.readState(), archived);
  assert.deepEqual(store.workspace().summary, summary);
  assert(store.workspace().orders.some(x => x.id === order.id));
  assert(!store.workspace().orders.filter(o => o.archivedAt && !isArchiveExpired(o.archivedAt, now)).some(o => o.id === order.id));
  assert.equal(fs.readFileSync(photo, "utf8"), "격리 시험 원본 파일");
  pass("만료된 카드·복원 요청 제외, API 원본·집계·고객·정액권·원장·결제·완성일·품목·사진·설정 전체 불변");

  now--;
  store.updateOrder(order.id, { archived: false });
  const restoredExpected = structuredClone(archived);
  delete restoredExpected.orders.find(o => o.id === order.id)!.archivedAt;
  assert.deepEqual(store.readState(), restoredExpected);
  pass("168시간 직전 정상 복원은 기존과 동일하며 삭제 보관 표시만 해제");

  store.transaction(s => { s.orders.find(x => x.id === order.id)!.inspectionErrorAt = "2020-01-01T00:00:00+09:00"; });
  const errorExpected = store.readState();
  delete errorExpected.orders.find(x => x.id === order.id)!.inspectionErrorAt;
  store.updateOrder(order.id, { inspectionError: false });
  assert.deepEqual(store.readState(), errorExpected);
  pass("오래된 오류 보관함 자료는 7일 정리 대상이 아니며 기존 정상 복원 유지");

  now = realNow();
  const rearchived = store.updateOrder(order.id, { archived: true });
  assert(rearchived.archivedAt && rearchived.archivedAt !== archivedAt);
  assert(!isArchiveExpired(rearchived.archivedAt, now));
  const beforeRetry = store.readState();
  assert.throws(() => store.updateOrder(order.id, { archived: true }), /먼저 복원/);
  assert.deepEqual(store.readState(), beforeRetry);
  pass("정상 복원 후 다시 보관한 시각부터 새 유예 기간, 재삭제 요청으로 기존 보관 시각 연장 금지");

  const delivery = store.createOrder({ customerId: customer.id, status: "received", paymentMethod: "cash", items });
  const deliveredAt = "2026-12-01T23:59:59+09:00", eventId = randomUUID();
  store.transaction(s => {
    const o = s.orders.find(x => x.id === delivery.id)!;
    Object.assign(o, { status: "delivered", deliveredAt, deliveryEventId: eventId,
      createdAt: "2020-01-01T00:00:00+09:00", readyAt: "2020-01-02T00:00:00+09:00" });
    (o.deliveryHistory ??= []).push({ action: "delivered", at: deliveredAt, deliveredAt, eventId });
  });
  now = Date.parse("2026-12-03T00:00:00+09:00");
  const expiredDelivery = store.readState(), expiredSummary = store.workspace().summary;
  assert(!isRecentDelivery(deliveredAt, now));
  assert.throws(() => store.restoreDelivery(delivery.id, deliveredAt, eventId), /오늘·어제/);
  assert.deepEqual(store.readState(), expiredDelivery);
  assert.deepEqual(store.workspace().summary, expiredSummary);
  pass("출고일 기준 모레 한국 자정에 목록·복구 제외, 접수일·완성일과 무관하며 원본 이력·집계 보존");

  now--;
  assert(isRecentDelivery(deliveredAt, now));
  const deliveryRestored = store.restoreDelivery(delivery.id, deliveredAt, eventId);
  assert.equal(deliveryRestored.status, "ready");
  assert.equal(deliveryRestored.readyAt, "2020-01-02T00:00:00+09:00");
  const stable = (s: ReturnType<typeof store.readState>) => ({
    ...s, orders: s.orders.map(o => o.id === delivery.id
      ? { ...o, status: "", deliveredAt: "", deliveryEventId: "", deliveryHistory: [] } : o),
  });
  assert.deepEqual(stable(store.readState()), stable(expiredDelivery));
  assert.equal(fs.readFileSync(photo, "utf8"), "격리 시험 원본 파일");
  pass("모레 자정 직전까지 출고 복구 가능, 상태·출고 기록 외 데이터와 기존 사진 불변");
  console.log(`보관기간 격리 검사 ${checks}개 통과`);
} finally {
  Date.now = realNow;
  store.closeTestDatabase();
  fs.rmSync(root, { recursive: true, force: true });
}

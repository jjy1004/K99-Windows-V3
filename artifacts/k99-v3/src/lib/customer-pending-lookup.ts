import type { Order } from "@workspace/api-client-react";
import { AGE_BUCKETS, elapsedDays } from "@workspace/k99-core/policies";

/** 이름·뒷번호는 후보 검색에만 쓴다. 이력·사진 연결은 저장된 고객 ID로만 한다. */
export function pendingCustomerOrders(customerId: string, orders: Order[]) {
  return orders.filter(o => o.customerId === customerId && !o.archivedAt
    && (o.status === "received" || o.status === "washing" || o.status === "ready"))
    .sort((a, b) => Date.parse(b.readyAt ?? b.createdAt) - Date.parse(a.readyAt ?? a.createdAt));
}

export function pendingOrderPeriod(order: Order, now = Date.now()) {
  if (order.status !== "ready") return "검수·세탁 진행 중";
  const days = elapsedDays(order.createdAt, order.readyAt, now);
  return AGE_BUCKETS.find(bucket => days >= bucket.min && days <= bucket.max)?.label ?? "기간 확인 필요";
}

export function pendingOrderPhotos(order: Order) {
  return order.photos.filter(photo => !photo.quarantinedAt).map(photo => ({
    ...photo,
    label: photo.kind === "comparison" || (!photo.kind && photo.archivePath.includes("02_세탁전후사진"))
      ? "세탁 전후 사진" : "접수 사진",
  }));
}

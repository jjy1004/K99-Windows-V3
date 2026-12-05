import type { Customer, Order } from "./k99-types";

/** 읽기 전용 승계. 저장된 고객 원문·과거 접수는 여기서 절대 변경하지 않는다. */
export function customerCommonNote(customer: Customer, orders: Order[]): string {
  if (customer.commonNoteManaged === true) return customer.note;
  const parts = customer.note ? [customer.note] : [];
  const seen = new Set(parts.map(text => text.trim()));
  for (const order of orders) {
    if (order.customerId !== customer.id || !order.note?.trim() || seen.has(order.note.trim())) continue;
    seen.add(order.note.trim());
    parts.push(`[기존 접수 ${order.number}]\n${order.note}`);
  }
  return parts.join("\n\n");
}

/** 자주 조회하는 전체 명부는 고객 수 × 접수 수의 중첩 탐색을 피한다. */
export function customerCommonNotes(customers: Customer[], orders: Order[]): Map<string, string> {
  const grouped = new Map<string, Order[]>();
  for (const order of orders) {
    const group = grouped.get(order.customerId);
    if (group) group.push(order); else grouped.set(order.customerId, [order]);
  }
  return new Map(customers.map(customer => [customer.id, customerCommonNote(customer, grouped.get(customer.id) ?? [])]));
}

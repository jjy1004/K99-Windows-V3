import type { Order } from "@workspace/api-client-react";

type TagOrder = Pick<Order, "manualTag"> | null | undefined;
type TagItem = Pick<Order["items"][number], "id" | "quantity">;

export function isNumberTagSheet(sheet: Order["manualTag"] | null | undefined): boolean {
  return sheet?.tagKind === "number";
}

/** 접수 카드·목록 헤더에 표시할 택 라벨 (수기택 vs 번호택 구분). */
export function manualTagHeaderLabel(order: TagOrder, compact = false): string | null {
  const sheet = order?.manualTag;
  if (!sheet) return null;
  if (isNumberTagSheet(sheet)) {
    const all = sheet.items.flatMap((line) => line.numbers);
    if (all.length > 1) return `${compact ? "번호" : "번호택"} ${all[0]}~${all[all.length - 1]}`;
    return `${compact ? "번호" : "번호택"} ${all[0] ?? sheet.customerNumber}`;
  }
  return compact ? `수기 ${sheet.customerNumber}` : `수기 접수번호 ${sheet.customerNumber}`;
}

/** 저장된 배정표만 조회한다. 화면에서 번호를 새로 만들거나 재배정하지 않는다. */
export function manualTagNumberText(order: TagOrder, item: TagItem) {
  if (!order?.manualTag) return null;
  const numbers = order.manualTag.items.find(line => line.itemId === item.id)?.numbers.slice(0, item.quantity) ?? [];
  const pending = Math.max(0, item.quantity - numbers.length);
  const prefix = isNumberTagSheet(order.manualTag) ? "번호택" : "수기택";
  return `${prefix} ${numbers.join(", ") || "미배정"}${pending ? ` · ${pending}점 저장 후 번호 확인` : ""}`;
}

export function ManualTagNumbers({ order, item }: { order: TagOrder; item: TagItem }) {
  const text = manualTagNumberText(order, item);
  return text ? <span className="num block whitespace-normal break-words text-sm font-semibold" data-testid={`manual-tag-item-${item.id}`}>{text}</span> : null;
}

export function ManualTagItems({ order }: { order: Pick<Order, "id" | "manualTag" | "items"> }) {
  if (!order.manualTag) return null;
  return <span className="block min-w-0 whitespace-normal break-words text-left text-sm" data-testid={`manual-tag-items-${order.id}`}>
    {order.items.map(item => <span key={item.id} className="block">
      {item.name}{item.quantity > 1 ? ` ×${item.quantity}` : ""}
      <ManualTagNumbers order={order} item={item} />
    </span>)}
  </span>;
}

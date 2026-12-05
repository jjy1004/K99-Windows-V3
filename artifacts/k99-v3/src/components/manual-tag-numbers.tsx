import type { Order } from "@workspace/api-client-react";

type TagOrder = Pick<Order, "manualTag"> | null | undefined;
type TagItem = Pick<Order["items"][number], "id" | "quantity">;

/** 저장된 배정표만 조회한다. 화면에서 번호를 새로 만들거나 재배정하지 않는다. */
export function manualTagNumberText(order: TagOrder, item: TagItem) {
  if (!order?.manualTag) return null;
  const numbers = order.manualTag.items.find(line => line.itemId === item.id)?.numbers.slice(0, item.quantity) ?? [];
  const pending = Math.max(0, item.quantity - numbers.length);
  return `수기택 ${numbers.join(", ") || "미배정"}${pending ? ` · ${pending}점 저장 후 번호 확인` : ""}`;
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

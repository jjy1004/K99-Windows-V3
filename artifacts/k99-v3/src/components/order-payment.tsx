import type { Order } from "@workspace/api-client-react";
export function orderCardStyle(order: Pick<Order, "delivery" | "paymentMethod" | "historyImport">) {
  if (order.historyImport) return { backgroundColor: "#edf4ff", borderColor: "#829bc2" };
  return { backgroundColor: order.delivery ? "#fff7cc" : order.paymentMethod === "unpaid" ? "#ffeded" : "#eaf6e9", borderColor: order.delivery ? "#d5b85b" : order.paymentMethod === "unpaid" ? "#d99999" : "#8fbc90" };
}
export function OrderPaymentBadge({ order }: { order: Order }) {
  if (order.historyImport) return <span className="rounded border border-blue-400 bg-blue-50 px-1.5 py-0.5 text-[12px] font-semibold text-blue-950" data-testid={`payment-badge-${order.id}`}>엑셀 이력 · {order.historyImport.paymentKnown ? "과거 결제 내역" : "결제 정보 없음"} · 정산 제외</span>;
  const unpaid = order.paymentMethod === "unpaid";
  return <span className="inline-flex gap-1.5 text-[12px] font-semibold" data-testid={`payment-badge-${order.id}`}>
    {order.delivery && <span className="rounded border border-amber-500/50 bg-amber-50 px-1.5 py-0.5 text-amber-950">배달</span>}
    <span className="rounded border px-1.5 py-0.5" style={unpaid ? { background: "#f6d3d3", borderColor: "#c26b6b", color: "#7a1f1f" } : { background: "#d3ecd2", borderColor: "#6fa871", color: "#1f5a22" }}>{unpaid ? "후불" : "선불"}</span>
  </span>;
}

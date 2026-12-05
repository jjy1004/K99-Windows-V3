import { completeCaptureIntake, getCaptureCompletion, type Order } from "@workspace/api-client-react";

const visibleState = (order: Order) => JSON.stringify([
  order.id, order.customerId, order.paymentMethod, !!order.delivery, order.note,
  order.items.map(item => [item.id, item.name, item.category, item.quantity, item.price,
    item.amountClass ?? "general", item.material ?? "", item.color ?? "", item.note]),
]);

/** 출력은 호출하지 않는다. 실패·응답 유실도 동일 접수의 상태만 확인한다. */
export async function finishCaptureIntake(orderId: string, source: "button" | "all-tags", visible?: Order) {
  const current = await getCaptureCompletion(orderId, { signal: AbortSignal.timeout(15000) });
  if (current.order.archivedAt || current.order.inspectionErrorAt) throw new Error("보관·오류 접수는 먼저 복원해 주세요.");
  if (current.order.status !== "draft") return current.order;
  if (source === "all-tags" && !current.allIssued) return null;
  if (source === "button" && visible && visibleState(visible) !== visibleState(current.order))
    throw new Error("접수 품목·결제 정보가 변경되었습니다. 최신 목록을 확인한 뒤 접수 완료를 다시 눌러 주세요.");
  try {
    return await completeCaptureIntake(orderId, { source, expectedOrderStamp: current.orderStamp }, { signal: AbortSignal.timeout(15000) });
  } catch (error) {
    try {
      const recovered = await getCaptureCompletion(orderId, { signal: AbortSignal.timeout(15000) });
      if (!recovered.order.archivedAt && !recovered.order.inspectionErrorAt && recovered.order.status !== "draft") return recovered.order;
    } catch { /* 상태를 확인하지 못했다면 확정되었다고 표시하지 않는다. */ }
    throw error;
  }
}

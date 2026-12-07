import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetWorkspaceQueryKey, useUpdateOrder, type Order, type Workspace } from "@workspace/api-client-react";
import { orderCardStyle } from "./order-payment";
import { errMsg } from "@/lib/k99";

/** 검수·출고 상세에서만 사용하는 기존 결제 구분 편집기. */
export function OrderPaymentEditor({ order }: { order: Order }) {
  const cache = useQueryClient(), update = useUpdateOrder();
  const [message, setMessage] = useState("");
  const unpaid = order.paymentMethod === "unpaid";
  const blocked = update.isPending || !!order.historyImport || !!order.archivedAt;
  const change = async (nextUnpaid: boolean) => {
    if (blocked || nextUnpaid === unpaid) return;
    if (nextUnpaid && order.paymentMethod === "voucher" && !window.confirm(
      "정액권으로 결제한 접수입니다. 후불로 변경하면 기존 정산 규칙에 따라 정액권 사용액이 환원되고 세탁비가 재계산될 수 있습니다. 후불로 변경할까요?"
    )) return;
    setMessage("");
    await cache.cancelQueries({ queryKey: getGetWorkspaceQueryKey() });
    try {
      const saved = await update.mutateAsync({ id: order.id, data: { paymentMethod: nextUnpaid ? "unpaid" : "cash" } });
      cache.setQueryData<Workspace>(getGetWorkspaceQueryKey(), previous => previous
        ? { ...previous, orders: previous.orders.map(row => row.id === saved.id ? saved : row) } : previous);
      setMessage(`${nextUnpaid ? "후불" : "선불"}로 저장했습니다.`);
    } catch (error) {
      setMessage(`저장 결과를 확인하지 못했습니다. ${errMsg(error)}`);
    } finally {
      void cache.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
    }
  };
  return <section className="rounded-lg border-2 p-3 space-y-2" style={orderCardStyle({ ...order, delivery: false })} aria-label="선불·후불 결제 구분" data-testid="order-payment-editor">
    <p className="text-lg font-bold">결제 구분 · {unpaid ? "후불" : "선불"}</p>
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="결제 구분 변경">
      <button type="button" className="chip !min-h-14 !text-lg font-bold" aria-pressed={!unpaid} disabled={blocked || !unpaid} onClick={() => void change(false)} data-testid="button-payment-prepaid">선불</button>
      <button type="button" className="chip !min-h-14 !text-lg font-bold" aria-pressed={unpaid} disabled={blocked || unpaid} onClick={() => void change(true)} data-testid="button-payment-postpaid">후불</button>
    </div>
    <p className="text-sm">{order.historyImport ? "과거 엑셀 이력은 결제 구분을 변경하지 않습니다." : order.archivedAt ? "삭제 보관된 접수는 복원 후 변경할 수 있습니다." : "선불은 일반 수납, 후불은 미수로 즉시 저장합니다."}</p>
    <p role="status" aria-live="polite" className="text-sm font-semibold">{update.isPending ? "결제 구분 저장 중…" : message}</p>
  </section>;
}

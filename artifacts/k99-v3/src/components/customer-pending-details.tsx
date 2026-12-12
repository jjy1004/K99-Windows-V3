import { useEffect, useState } from "react";
import type { Customer, Order } from "@workspace/api-client-react";
import { STATUS_LABEL, fmtDate, fmtPhone, won } from "@/lib/k99";
import { pendingCustomerOrders, pendingOrderPeriod, pendingOrderPhotos } from "@/lib/customer-pending-lookup";
import { manualTagHeaderLabel } from "@/components/manual-tag-numbers";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function LookupPhoto({ id, label, customer, compact }: { id: string; label: string; customer: string; compact: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [id]);
  // 기존 인증·경로 검사를 수행하는 사진 API만 사용한다. file://나 엑셀의 임의 경로는 열지 않는다.
  const src = `${BASE}/api/photos/${encodeURIComponent(id)}`;
  if (failed) return <span className="block text-sm font-semibold text-amber-950" data-testid={`lookup-photo-missing-${id}`}>사진 파일을 읽지 못했습니다. 기존 저장 경로를 확인해 주세요.</span>;
  const image = <img src={src} alt={`${customer} ${label}`} loading="lazy" onError={() => setFailed(true)}
    className={`${compact ? "h-20 w-28" : "h-32 w-44"} rounded border-2 border-slate-500 object-contain bg-white`} data-testid={`lookup-photo-${id}`} />;
  return compact ? image : <a href={src} target="_blank" rel="noreferrer" aria-label={`${customer} ${label} 크게 보기`}>{image}</a>;
}

/** 모든 검색 화면에서 같은 고객·미출고·사진 정보를 읽기 전용으로 표시한다. */
export function CustomerPendingDetails({ customer, orders, compact = false, showIdentity = true }: {
  customer: Customer; orders: Order[]; compact?: boolean; showIdentity?: boolean;
}) {
  const pending = pendingCustomerOrders(customer.id, orders);
  return <div className={`space-y-2 ${compact ? "text-sm" : "rounded-md border bg-accent/30 p-3"}`} data-testid={`customer-pending-${customer.id}`}>
    {showIdentity && <><p className="font-bold">{customer.name} · <span className="num">{fmtPhone(customer.phone)}</span></p>
      <p className="break-words">주소: {customer.address || "미등록"}</p></>}
    <p className="whitespace-pre-wrap break-words"><b>특이사항:</b> {customer.note || "등록된 특이사항 없음"}</p>
    <p className="font-bold">미출고 내역 {pending.length}건</p>
    {!pending.length && <p className="text-sm text-muted-foreground">미출고 내역이 없습니다.</p>}
    {pending.map(order => {
      const photos = pendingOrderPhotos(order);
      return <div key={order.id} className="rounded border border-slate-300 bg-white/60 p-2 space-y-1" data-testid={`lookup-pending-order-${order.id}`}>
        <p className="font-semibold">{manualTagHeaderLabel(order, true) ?? order.number} · {STATUS_LABEL[order.status]}</p>
        <p>{pendingOrderPeriod(order)} · {order.readyAt ? "완성일" : order.historyImport && !order.historyImport.receiptDateKnown ? "원본 날짜" : "접수일"} {fmtDate(order.readyAt ?? order.createdAt)}</p>
        <p className="break-words">{order.items.map(item => `${item.name} × ${item.quantity}`).join(", ")} · {won(order.total)}</p>
        {photos.length ? <div className="flex flex-wrap gap-2" aria-label={`${customer.name} 미출고 사진`}>
          {photos.map(photo => <div key={photo.id} className="space-y-1">
            <p className="text-sm font-semibold">{photo.label}</p>
            <LookupPhoto id={photo.id} label={photo.label} customer={customer.name} compact={compact} />
          </div>)}
        </div> : <p className="text-sm text-muted-foreground">이 미출고 접수에 연결된 사진이 없습니다.</p>}
      </div>;
    })}
  </div>;
}

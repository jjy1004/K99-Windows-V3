import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace, useRefresh } from "@/hooks/use-k99";
import { errMsg, fmtPhone, STATUS_LABEL, won } from "@/lib/k99";
import { useOpenOrderPhotoFolder, useUpdateOrder } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState } from "react";
import { MessageDialog } from "@/components/message-dialog";
import { CaptureSetupDialog, CaptureStudio, type CaptureTarget } from "@/components/capture";
import { OrderPaymentBadge } from "@/components/order-payment";
import { InspectionMessageComposer } from "@/components/inspection-message-composer";
import { DeliveryMessageComposer } from "@/components/delivery-message-composer";
import { Camera, CheckCircle2, FolderOpen } from "lucide-react";
import { ComparisonDialog } from "@/components/comparison-dialog";
import { ManualTagNumbers, manualTagHeaderLabel } from "@/components/manual-tag-numbers";
import { OrderPaymentEditor } from "@/components/order-payment-editor";
import { useQrScanner } from "@/components/qr-scanner-provider";
import { ZONE_STYLE } from "@/lib/qr-scanner";

export function CustomerCaution({ note, testId = "customer-card-caution" }: { note: string; testId?: string }) {
  return <div className="rounded-md border border-[hsl(var(--brass))] bg-accent p-3 text-[hsl(30_60%_24%)]" data-testid={testId}>
    <h3 className="text-[12px] font-semibold">▲ 특이사항</h3>
    <p className="mt-1 whitespace-pre-wrap break-words text-[13px]">{note || "등록된 특이사항이 없습니다."}</p>
  </div>;
}

export function CustomerOrderDialog({ orderId, onClose, inspection = false, allowPaymentChange = false }: { orderId: string; onClose: () => void; inspection?: boolean; allowPaymentChange?: boolean }) {
  const q = useWorkspace();
  const [setup, setSetup] = useState(false);
  const [studio, setStudio] = useState<CaptureTarget | null>(null);
  const [message, setMessage] = useState(false);
  const [delivery, setDelivery] = useState<boolean | null>(null);
  const [comparison, setComparison] = useState(false);
  const [folderBusy, setFolderBusy] = useState(false);
  const update = useUpdateOrder(), folder = useOpenOrderPhotoFolder(), refresh = useRefresh(), { toast } = useToast();
  const { registerActiveOrderDialog, getOrderScanCheck, clearOrderScanCheck } = useQrScanner();
  useEffect(() => registerActiveOrderDialog(orderId), [registerActiveOrderDialog, orderId]);
  const order = q.data?.orders.find(o => o.id === orderId);
  const customer = q.data?.customers.find(c => c.id === order?.customerId);
  const scanCheck = getOrderScanCheck(orderId);
  const totalPieces = order ? order.items.reduce((sum, i) => sum + i.quantity, 0) : 0;
  const remainingPieces = scanCheck ? Math.max(0, totalPieces - scanCheck.totalScanned) : totalPieces;
  const workflowMessage = inspection || order?.status === "ready" || order?.status === "delivered";
  const openPhotoFolder = async () => {
    if (!order || folderBusy) return;
    setFolderBusy(true);
    try {
      const r = await folder.mutateAsync({ id: order.id });
      const ok = r.state === "opened" || r.state === "prepared";
      toast({ variant: ok ? "default" : "destructive", title: ok ? "사진 폴더를 열었습니다" : r.state === "local-required" ? "매장 PC에서만 열 수 있습니다" : "사진 폴더를 열지 못했습니다", description: r.message });
    } catch (e) { toast({ variant: "destructive", title: "사진 폴더를 열지 못했습니다", description: errMsg(e) }); }
    finally { setFolderBusy(false); }
  };
  if (comparison && order) return <ComparisonDialog order={order} onClose={() => setComparison(false)} />;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="w-[96vw] max-w-[1080px] max-h-[90dvh] gap-3 overflow-y-auto bg-card p-4 sm:p-5">
      <div className="flex items-center gap-3"><DialogTitle className="text-[17px]">고객 카드 · {order?.customerName ?? "불러오는 중"}</DialogTitle></div>
      <DialogDescription className="text-[12px]">왼쪽 특이사항은 접수 당시 문구가 아닌 고객 정보의 최신 기록입니다.</DialogDescription>
      {q.isError ? <div role="alert" className="text-[13px]">고객 정보를 불러오지 못했습니다. <button className="chip" onClick={() => q.refetch()}>다시 시도</button></div>
        : !order || !customer ? <p className="text-[13px]">{q.isFetching ? "고객 정보를 불러오고 있습니다." : "해당 고객 또는 접수 정보를 찾을 수 없습니다."}</p>
          : <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]" data-testid="customer-order-card">
            <aside className="min-w-0 space-y-2 rounded-lg border bg-muted/25 p-3">
              <h2 className="text-[15px] font-semibold break-all">{customer.name}</h2>
              <p className="num text-[13px]">{fmtPhone(customer.phone)}</p>
              {customer.address && <p className="text-[12px] break-words text-muted-foreground">{customer.address}</p>}
              <CustomerCaution note={customer.note} />
              {inspection && <InspectionMessageComposer key={order.id} orderId={order.id} name={order.customerName} recipient={order.customerPhone} number={order.number} amount={order.total} />}
              {!inspection && (order.status === "ready" || order.status === "delivered") && <DeliveryMessageComposer key={order.id} orderId={order.id} name={order.customerName} recipient={order.customerPhone} number={order.number} amount={order.total} createdAt={order.createdAt} />}
            </aside>
            <section className="min-w-0 space-y-3">
              <div><p className="text-[12px] text-muted-foreground">접수번호 · {STATUS_LABEL[order.status]}</p><p className="num text-[14px] font-semibold">{manualTagHeaderLabel(order) ?? order.number}</p></div>
              {scanCheck && scanCheck.totalScanned > 0 && (
                <div
                  role="status"
                  data-testid="banner-order-scan-check"
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 p-2.5 text-sm font-bold ${
                    remainingPieces === 0
                      ? "border-emerald-700 bg-emerald-50 text-emerald-950"
                      : "border-blue-800 bg-blue-50 text-blue-950"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {remainingPieces === 0
                      ? `전체 ${totalPieces}벌 모두 확인 완료`
                      : `전체 ${totalPieces}벌 중 ${scanCheck.totalScanned}벌 확인, ${remainingPieces}벌 남음`}
                  </span>
                  <button type="button" className="chip !min-h-8 !px-2 !text-xs" onClick={() => clearOrderScanCheck(order.id)}>초기화</button>
                </div>
              )}
              <table className="kg-price w-full" data-testid="table-item-prices"><thead><tr className="text-muted-foreground border-b"><th className="text-left font-medium">품목</th><th className="text-right font-medium">단가</th><th className="text-right font-medium">수량</th><th className="text-right font-medium">소계</th></tr></thead>
                <tbody className="divide-y">{order.items.map(item => {
                  const zoneStyle = item.storageZone ? ZONE_STYLE[item.storageZone] : null;
                  const scannedForItem = scanCheck?.byItem[item.id] ?? 0;
                  return <tr key={item.id} data-testid={`row-item-${item.id}`}>
                  <td className="break-words">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span>{item.name}</span>
                      {zoneStyle && <span data-testid={`badge-zone-${item.id}`} className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-extrabold ${zoneStyle.badge}`}>{zoneStyle.label}</span>}
                      {scannedForItem > 0 && <span className="inline-flex items-center rounded bg-emerald-700 px-1.5 py-0.5 text-[11px] font-bold text-white">확인 {scannedForItem}/{item.quantity}</span>}
                    </span>
                    <ManualTagNumbers order={order} item={item} />{item.note && <span className="block text-[11.5px] text-muted-foreground">{item.note}</span>}
                  </td>
                  <td className="text-right num">{won(item.price)}</td><td className="text-right num">{item.quantity}</td><td className="text-right num font-semibold">{won(item.price * item.quantity)}</td>
                </tr>; })}</tbody></table>
              <p className="text-right text-[16px] font-semibold num">{won(order.total)}</p>
              <div className="space-y-2 rounded-lg border border-slate-300 bg-slate-50/70 p-2.5" data-testid="box-order-payment-category">
                <p className="text-[12px] font-bold text-slate-900">결제 구분</p>
                <OrderPaymentBadge order={order} />
                {allowPaymentChange && <OrderPaymentEditor key={order.id} order={order} />}
                <div className="flex flex-wrap items-center gap-2 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={delivery ?? order.delivery ?? false} onChange={e => setDelivery(e.target.checked)} disabled={update.isPending} />배달 여부</label><button className="chip" disabled={update.isPending || delivery === null || delivery === !!order.delivery} onClick={() => {
                  update.mutate({ id: order.id, data: { delivery: delivery ?? false } }, {
                    onSuccess: async () => { await refresh(); setDelivery(null); toast({title:"배달 여부를 저장했습니다"}); },
                    onError: e => toast({ variant: "destructive", title: "배달 여부 저장 실패", description: errMsg(e) }),
                  });
                }}>배달 구분 저장</button></div>
              </div>
              {order.historyImport && <p className="text-sm" data-testid="imported-history-details">엑셀 원본 방문수: {order.historyImport.visits ?? "미기재"} · 과거 품목·금액 조회용이며 새 수납·정액권 차감은 하지 않습니다.{!order.historyImport.receiptDateKnown && " 원접수일은 미기재로, 원본에 있는 완성일/출고일을 정렬 기준으로 사용했습니다."}<span className="block">{order.note}</span></p>}
              <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50/35 p-2.5" data-testid="box-order-photo-capture">
                <p className="text-[12px] font-bold text-amber-950">사진·촬영</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="chip !min-h-11 !h-auto !py-2 inline-flex items-center justify-center gap-1.5 whitespace-normal leading-tight" disabled={folderBusy} onClick={openPhotoFolder} data-testid="button-order-photo-folder"><FolderOpen className="h-5 w-5 shrink-0 text-amber-600" /><span>{folderBusy ? "여는 중" : "사진 열기"}</span></button>
                  {!workflowMessage && <button className="chip !min-h-11 !h-auto !py-2" onClick={() => setMessage(true)}>안내 문구</button>}
                  <button type="button" className="chip !min-h-11 !h-auto !py-2 inline-flex items-center justify-center gap-1.5 whitespace-normal leading-tight" onClick={() => setSetup(true)} data-testid="button-order-comparison-capture"><Camera className="h-5 w-5 shrink-0 text-sky-600" /><span>완성·추가 촬영</span></button>
                </div>
                {!inspection && (order.status === "ready" || order.status === "delivered") && (
                  <button
                    type="button"
                    className="chip inline-flex items-center justify-center gap-2.5 !min-h-12 !h-auto !py-2.5 w-full !border-2 !border-red-800 !bg-red-600 hover:!bg-red-700 !text-white !font-extrabold !text-[16px] shadow-sm whitespace-normal leading-tight"
                    onClick={() => setComparison(true)}
                    data-testid="button-open-before-after"
                  >
                    <Camera className="h-6 w-6 shrink-0 text-white" />
                    <span>세탁 전후 촬영</span>
                  </button>
                )}
              </div>
              {order.note && <div className="rounded-md border p-3 text-[12px]"><p className="mb-1 text-muted-foreground">접수 당시 메모</p><p className="whitespace-pre-wrap break-words">{order.note}</p></div>}
            </section>
          </div>}
      <div className="flex justify-end"><button type="button" className="chip" onClick={onClose}>닫기</button></div>
    </DialogContent>
    {order && q.data && <>
      {!workflowMessage && <MessageDialog open={message} onOpenChange={setMessage} orderId={order.id} name={order.customerName} number={order.number} store={q.data.settings.storeName} phone={q.data.settings.phone} amount={order.total} recipient={order.customerPhone} />}
      <CaptureSetupDialog order={order} open={setup} onOpenChange={setSetup} footKey={q.data.settings.footswitchKey} selectedItemId={order.items[0]?.id ?? null} defaultKind="comparison" onStart={target => { setSetup(false); setStudio(target); }} />
      {studio && <CaptureStudio order={order} initial={studio} footKey={q.data.settings.footswitchKey} open onClose={() => setStudio(null)} />}
    </>}
  </Dialog>;
}

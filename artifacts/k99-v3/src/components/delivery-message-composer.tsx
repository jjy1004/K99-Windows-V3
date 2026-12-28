import { useEffect, useState, type ReactNode } from "react";
import { elapsedDays, messageTitle } from "@workspace/k99-core/policies";
import { useMessageTemplates, useMessageDrafts } from "@/hooks/use-message-templates";
import { MessageActions } from "./message-actions";
import { PackageCheck, Truck, Clock3, Landmark } from "lucide-react";
import { MessageHistoryPanel } from "./management/message-history";
type Key = "collection" | "deliveryPlan" | "storage7" | "storage12" | "storage16" | "bankTransfer";
export function DeliveryMessageComposer({ name, recipient, number, amount, createdAt, orderId, onTitleChange, photoShare }: { name: string; recipient: string; number: string; amount: number; createdAt: string; orderId?: string; onTitleChange?: (title: string) => void; photoShare?: (text: string, textBlocked: boolean) => ReactNode }) {
  const messages = useMessageTemplates({ orderId, name, recipient, number, amount, createdAt }), settings = messages.settings;
  const [group, setGroup] = useState<"collection" | "deliveryPlan" | "storage" | "bankTransfer" | null>(null);
  const [key, setKey] = useState<Key | null>(null);
  const drafts = useMessageDrafts();
  const choose = (next: Key) => {
    setKey(next);
  };
  const source = key ? messages.get(key).text : "";
  const text = drafts.get(key ?? "custom", source);
  const selectedTitle = key ? messages.get(key).label : "출고 안내";
  useEffect(() => { onTitleChange?.(selectedTitle); }, [selectedTitle, onTitleChange]);
  return <section className="space-y-3" data-testid="delivery-message-composer">
    <h3 className="font-semibold text-sm">{key ? messages.get(key).label : "완성 출고 대기 안내"}</h3>
    <p className="text-xs text-muted-foreground">세탁 완료 후 수거·배달·보관 안내입니다. 세탁 전 추가 요금·면책 안내와 별도로 선택·수정합니다.</p>
    <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-2.5" data-testid="box-delivery-notice-select">
      <p className="text-[12px] font-bold text-blue-950">안내 선택</p>
      <div className="grid grid-cols-3 gap-1.5">
        <button type="button" className="chip !min-h-20 !h-auto !py-2 !px-1.5 text-[11.5px] flex flex-col justify-center items-center gap-1.5 whitespace-normal text-center leading-tight" data-testid="button-delivery-template-collection" data-on={group === "collection"} onClick={() => { setGroup("collection"); choose("collection"); }}><PackageCheck className="h-5 w-5 shrink-0 text-blue-600" /><span>{messageTitle(settings, "collection")}</span></button>
        <button type="button" className="chip !min-h-20 !h-auto !py-2 !px-1.5 text-[11.5px] flex flex-col justify-center items-center gap-1.5 whitespace-normal text-center leading-tight" data-testid="button-delivery-template-deliveryPlan" data-on={group === "deliveryPlan"} onClick={() => { setGroup("deliveryPlan"); choose("deliveryPlan"); }}><Truck className="h-5 w-5 shrink-0 text-teal-600" /><span>{messageTitle(settings, "deliveryPlan")}</span></button>
        <button type="button" className="chip !min-h-20 !h-auto !py-2 !px-1.5 text-[11.5px] flex flex-col justify-center items-center gap-1.5 whitespace-normal text-center leading-tight" data-testid="button-delivery-template-storage" data-on={group === "storage"} onClick={() => { setGroup("storage"); if (!key?.startsWith("storage")) setKey(null); }}><Clock3 className="h-5 w-5 shrink-0 text-orange-600" /><span>장기 미수거·보관료 안내</span></button>
      </div>
      <button type="button" className="chip !min-h-11 !h-auto !py-2 w-full inline-flex items-center justify-center gap-2 whitespace-normal text-center leading-tight" data-testid="button-delivery-template-bankTransfer" data-on={group === "bankTransfer"} onClick={() => { setGroup("bankTransfer"); choose("bankTransfer"); }}><Landmark className="h-5 w-5 shrink-0 text-indigo-600" /><span>{messageTitle(settings, "bankTransfer")}</span></button>
      {group === "bankTransfer" && (!settings?.bankName || !settings?.bankAccount || !settings?.bankHolder) && <p className="text-xs text-destructive">매장 맞춤 설정 → 매장정보에서 은행명·계좌번호·예금주를 등록하세요. 미입력 항목을 임의로 추정하지 않습니다.</p>}
      {group === "storage" && <div className="space-y-2 rounded-md border bg-card p-3">
        <p className="text-xs">접수 후 {Math.max(0, elapsedDays(createdAt))}일 경과 · 수동 선택</p>
        <div className="grid grid-cols-3 gap-1">{(["storage7", "storage12", "storage16"] as const).map(k => <button type="button" key={k} className="chip !min-h-10 !h-auto !py-1.5 !px-1 text-xs whitespace-normal leading-tight" data-on={key === k} onClick={() => choose(k)} data-testid={`button-delivery-template-${k}`}>{messageTitle(settings, k)}</button>)}</div>
        <p className="text-[11px] text-muted-foreground">접수일 기준 안내입니다. 16일 차부터 1점당 1,000원 발생 문구를 제공합니다. 자동 발송·자동 청구·일별 누적 계산은 하지 않습니다. 완성 의류 기간 필터는 기존 완성일 기준을 유지합니다.</p>
      </div>}
    </div>
    <textarea className="field w-full min-h-36 text-sm" aria-label="완성 출고 안내 보낼 글" value={text} placeholder="직접 입력하거나 위 안내 종류를 선택해 내용을 수정하세요." onChange={e => drafts.set(key ?? "custom", source, e.target.value)} maxLength={5000} data-testid="input-delivery-message" />
    <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/35 p-2.5" data-testid="box-delivery-send-copy">
      <p className="text-[12px] font-bold text-emerald-950">전송·복사</p>
      <MessageActions recipient={recipient} text={text} pricingWarnings={messages.validateText(text)} draftActions extraAction={photoShare?.(text, messages.validateText(text).length > 0)} />
    </div>
    {orderId && <MessageHistoryPanel orderId={orderId} kind={key} text={text} recipient={recipient} />}
  </section>;
}

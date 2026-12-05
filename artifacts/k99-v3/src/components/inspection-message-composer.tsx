import { useState } from "react";
import { useMessageTemplates, useMessageDrafts } from "@/hooks/use-message-templates";
import { MessageActions } from "./message-actions";
import { BadgeDollarSign, TriangleAlert, MessageSquareText, PenLine } from "lucide-react";

const KINDS = [
  { key: "surcharge", label: "추가 요금 안내", Icon: BadgeDollarSign },
  { key: "exemption", label: "면책 동의 안내", Icon: TriangleAlert },
  { key: "combined", label: "면책·추가 요금 동시 요청", Icon: MessageSquareText },
  { key: "custom", label: "기타 직접 입력", Icon: PenLine },
] as const;
export function InspectionMessageComposer({ name, recipient, number, amount, orderId }: { name: string; recipient: string; number: string; amount: number; orderId?: string }) {
  const messages = useMessageTemplates({ orderId, name, recipient, number, amount });
  const [kind, setKind] = useState<typeof KINDS[number]["key"]>("custom");
  const drafts = useMessageDrafts();
  const choose = (key: typeof kind) => {
    setKind(key);
  };
  const source = kind === "custom" ? "" : messages.get(kind).text;
  const text = drafts.get(kind, source);
  return <section className="space-y-3 rounded-lg border bg-muted/20 p-3" data-testid="inspection-message-composer">
    <h3 className="font-semibold text-sm">{kind === "custom" ? "세탁 전 검수 안내" : messages.get(kind).label}</h3>
    <p className="text-xs text-muted-foreground">추가 요금·고객 확인을 요청하는 단계입니다. 완성 수거·배달·보관 안내는 완성 의류·출고에서 선택합니다.</p>
    <div className="grid grid-cols-2 gap-1.5">{KINDS.map(k => <button type="button" className="chip !h-16 text-xs !px-2 flex flex-col items-center justify-center gap-1 whitespace-normal text-center leading-tight" key={k.key} data-on={kind === k.key} onClick={() => choose(k.key)} data-testid={`button-inspection-template-${k.key}`}><k.Icon className="h-4 w-4 shrink-0" /><span>{k.key === "custom" ? k.label : messages.get(k.key).label}</span></button>)}</div>
    <textarea aria-label="검수 안내 보낼 글" className="field w-full min-h-36 text-[13px]" value={text} onChange={e => drafts.set(kind, source, e.target.value)} maxLength={5000} data-testid="input-inspection-message" />
    <MessageActions recipient={recipient} text={text} pricingWarnings={messages.validateText(text)} draftActions />
    <p className="text-[11px] text-muted-foreground">선택한 안내문만 작성창에 넣습니다. 접수 메모·합의서·동의 체크를 만들거나 고객 회신을 동의 완료로 기록하지 않습니다. 편집한 각 문구는 이 창을 닫기 전까지 유지합니다.</p>
  </section>;
}

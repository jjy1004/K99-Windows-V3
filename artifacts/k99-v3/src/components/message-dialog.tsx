import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { MessageActions } from "./message-actions";
import { DEFAULT_MESSAGES } from "@workspace/k99-core/policies";
import { useMessageTemplates, useMessageDrafts } from "@/hooks/use-message-templates";

export function MessageDialog({ open, onOpenChange, name, store, phone, number, amount, recipient = "", orderId }: { open: boolean; onOpenChange: (v: boolean) => void; name: string; store: string; phone: string; number?: string; amount?: number; recipient?: string; orderId?: string }) {
  const messages = useMessageTemplates({ orderId, name, recipient, number, amount });
  const tpls = (Object.keys(DEFAULT_MESSAGES) as (keyof typeof DEFAULT_MESSAGES)[]).map(key => ({ key, ...messages.get(key) }));
  const [key, setKey] = useState<keyof typeof DEFAULT_MESSAGES>("pickup");
  const drafts = useMessageDrafts(), source = messages.get(key).text;
  useEffect(() => { if (!open) drafts.reset(); }, [open, drafts.reset]);
  const text = drafts.get(key, source);
  const unresolved = [...new Set(Array.from(text.matchAll(/\{([^{}]+)\}/g), m => m[1]))];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-card">
        <DialogTitle className="text-[16px]">{messages.get(key).label}</DialogTitle>
        <DialogDescription className="text-[12px]">문구를 편집한 뒤 연결된 휴대폰 대화창이나 카카오톡에서 직접 확인하고 전송하세요.</DialogDescription>
        <div className="flex gap-1.5 flex-wrap">
          {tpls.map((t) => (
            <button key={t.key} className="chip" data-on={key === t.key} onClick={() => setKey(t.key)} data-testid={`chip-template-${t.key}`}>{t.label}</button>
          ))}
        </div>
        <textarea className="field text-[13px] leading-relaxed" rows={6} value={text} onChange={(e) => drafts.set(key, source, e.target.value)} data-testid="input-message" />
        {unresolved.length > 0 && <p role="alert" className="text-sm text-destructive">채워지지 않은 변수: {unresolved.join(", ")}. 버튼은 사용할 수 있으니 실제 전송 전에 내용을 확인해 주세요.</p>}
        <div className="flex justify-between items-center">
          <span className="num text-[11px] text-muted-foreground">{text.length}자</span>
        </div>
        <MessageActions recipient={recipient} text={text} pricingWarnings={messages.validateText(text)} draftActions />
      </DialogContent>
    </Dialog>
  );
}

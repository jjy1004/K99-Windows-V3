import { useRef, useState } from "react";
import type { StoreSettings } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { MessageActions } from "./message-actions";
import { receiptHtml } from "@/lib/k99";
import { receiptText, type ReceiptData } from "@/lib/receipt-document";
import { cardPng } from "@/lib/card-mms";
export function ReceiptDialog({ order, settings, onClose }: { order: ReceiptData; settings: StoreSettings; onClose: () => void }) {
  const [text, setText] = useState(() => receiptText(order, settings));
  const cardFrame = useRef<HTMLIFrameElement>(null);
  const image = () => cardPng(cardFrame.current?.contentDocument?.querySelector<HTMLElement>(".p") ?? null);
  const unsaved = order.number === "미저장";
  return <Dialog open onOpenChange={v => { if (!v) onClose(); }}>
    <DialogContent className="max-w-2xl max-h-[92dvh] overflow-y-auto bg-card">
      <DialogTitle>접수증 보기 · {order.number}</DialogTitle>
      <DialogDescription>문서 확인과 문자·MMS·카카오톡 연결입니다. 발송은 대화창에서 직접 확인합니다.</DialogDescription>
      {unsaved && <p role="alert" className="text-xs text-destructive">아직 저장하지 않은 접수의 미리보기입니다. 저장 후 확정 접수증을 보내 주세요.</p>}
      <iframe ref={cardFrame} title="접수증 문서" srcDoc={receiptHtml(order, settings, unsaved)} sandbox="allow-same-origin" className="w-full h-72 rounded border bg-white" />
      <label className="text-sm font-medium">함께 보낼 문구<textarea className="field mt-1 w-full text-sm min-h-28" value={text} onChange={e => setText(e.target.value)} maxLength={5000} aria-label="접수증 보낼 문구" /></label>
      <MessageActions recipient={order.customerPhone} text={text} image={image} disabled={unsaved} cardMms kakaoCardImage />
      <p className="text-xs text-muted-foreground">카카오톡 열기는 접수증 전체를 640px PNG로 먼저 복사합니다. 받는 고객의 대화창에서 Ctrl+V로 붙여넣고 직접 전송해 주세요. 문자·MMS의 크기와 요금은 휴대폰·통신사에 따라 다릅니다.</p>
      <button type="button" className="chip ml-auto" onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}

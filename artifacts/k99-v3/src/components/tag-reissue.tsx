import { useState } from "react";
import { Tag } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TagRecoveryButton, TagUnitRows, useTagUnitPrint } from "@/components/tag-recovery";

// 화면 공통 규칙(overflow-wrap:anywhere)보다 우선해야 어절 단위 줄바꿈이 유지된다.
const WRAP = "[word-break:keep-all] ![overflow-wrap:break-word] [&_p]:![overflow-wrap:break-word] [&_button]:![overflow-wrap:break-word]";

/** 세탁 검수 카드 전용. 태그를 골라 한 장씩 다시 보낸다. */
export function TagReissueButton({ orderId, customerName }: { orderId: string; customerName: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={`chip !min-h-12 !h-auto !py-2 w-full inline-flex items-center justify-center gap-2 font-bold ${WRAP}`} onClick={() => setOpen(true)} data-testid="button-inspection-tag-reissue">
      <Tag className="h-5 w-5 shrink-0" />태그 재발행
    </button>
    {open && <TagReissueDialog orderId={orderId} customerName={customerName} onClose={() => setOpen(false)} />}
  </>;
}

function TagReissueDialog({ orderId, customerName, onClose }: { orderId: string; customerName: string; onClose: () => void }) {
  const tags = useTagUnitPrint(orderId);
  return <Dialog open onOpenChange={next => { if (!next && !tags.busy) onClose(); }}>
    <DialogContent className={`max-w-xl max-h-[90dvh] overflow-y-auto bg-card text-foreground ${WRAP}`}>
      <DialogTitle>태그 재발행 · {customerName}</DialogTitle>
      <DialogDescription>다시 필요한 태그를 눌러 주세요. 누를 때마다 한 장만 보냅니다.</DialogDescription>
      <div className="space-y-2 text-[14px]" data-testid="box-tag-reissue"><TagUnitRows {...tags} /></div>
      <TagRecoveryButton orderId={orderId} />
      <button type="button" className="chip" disabled={!!tags.busy} onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}

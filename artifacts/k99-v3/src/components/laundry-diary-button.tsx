import { useState } from "react";
import { NotebookPen } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LaundryDiaryForm, useDiaryDraft } from "./laundry-diary-form";
import { LaundryDiaryList } from "./laundry-diary-list";

export function LaundryDiaryButton({ className }: { className: string; prescriptionUrl: string; externalUrl?: string }) {
  const [open, setOpen] = useState(false), [saving, setSaving] = useState(false), [confirm, setConfirm] = useState(false);
  const draft = useDiaryDraft();
  const requestClose = () => {
    if (saving) return;
    if (draft.dirty) { setConfirm(true); return; }
    setOpen(false);
  };
  return <>
    <button type="button" className={className} onClick={() => { setConfirm(false); setOpen(true); }} aria-label="나의 세탁 일기 열기" data-testid="button-eco-일기"><NotebookPen className="w-[18px] h-[18px] shrink-0" /><span>나의 세탁 일기</span></button>
    <Dialog open={open} onOpenChange={o => { if (o) setOpen(true); else requestClose(); }}>
      <DialogContent className="!max-w-4xl w-[96vw] max-h-[94dvh] overflow-y-auto" aria-describedby="laundry-diary-description"
        onEscapeKeyDown={e => { if (saving) e.preventDefault(); }} onPointerDownOutside={e => { if (saving || draft.dirty) e.preventDefault(); }}>
        <DialogHeader><DialogTitle className="text-[19px]">나의 세탁 일기</DialogTitle>
          <DialogDescription id="laundry-diary-description" className="sr-only">세탁 일기 작성과 제목·키워드 검색</DialogDescription></DialogHeader>
        {confirm && <div role="alertdialog" aria-label="저장하지 않은 내용" className="rounded-md border border-[hsl(var(--brass)/.6)] bg-[hsl(var(--accent))] p-3 space-y-2" data-testid="dialog-diary-close-confirm">
          <p className="font-semibold text-[14.5px] text-[hsl(30_60%_26%)]">저장하지 않은 내용이 있습니다. 닫으면 입력한 내용이 사라집니다.</p>
          <div className="flex gap-2">
            <button type="button" className="chip !h-10 !px-4" onClick={() => setConfirm(false)} data-testid="button-diary-close-cancel">계속 쓰기</button>
            <button type="button" className="chip !h-10 !px-4 text-destructive border-destructive/40" onClick={() => { draft.reset(); setConfirm(false); setOpen(false); }} data-testid="button-diary-close-discard">버리고 닫기</button>
          </div>
        </div>}
        {saving && <p role="status" className="text-[13px] text-muted-foreground">저장 중에는 창을 닫을 수 없습니다.</p>}
        {open && <div className="space-y-4">
          <LaundryDiaryForm draft={draft} onSavingChange={setSaving} />
          <LaundryDiaryList />
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}

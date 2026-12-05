import { useState } from "react";
import { Info } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CustomerImportNotice } from "@/lib/customer-import-notices";

export function CustomerImportNoticeButton({ notices }: { notices: CustomerImportNotice[] }) {
  const [open, setOpen] = useState(false);
  if (!notices.length) return null;
  return <>
    <button type="button" className="chip !h-12 !px-4 !text-lg font-bold gap-2" onClick={() => setOpen(true)}
      data-testid="button-customer-import-notices"><Info className="size-6 shrink-0" />미등록 고객 안내 ({notices.length}건)</button>
    <CustomerImportNoticeDialog notices={notices} open={open} onOpenChange={setOpen} />
  </>;
}
export function CustomerImportNoticeDialog({ notices, open, onOpenChange }: {
  notices: CustomerImportNotice[]; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent showCloseButton={false} className="sm:max-w-3xl" data-testid="dialog-customer-import-notices">
      <DialogHeader>
        <DialogTitle className="text-2xl font-bold">미등록 고객 안내 ({notices.length}건)</DialogTitle>
        <DialogDescription className="text-base leading-relaxed">명부에 등록되지 않았거나 일부 정보·출고 카드가 보류된 행입니다. 이미 반영된 고객 정보는 그대로 유지됩니다.</DialogDescription>
      </DialogHeader>
      <ul className="max-h-[45vh] overflow-y-auto space-y-3 pr-2" data-testid="customer-import-notice-list">
        {notices.map(notice => <li key={notice.key} className="rounded border bg-muted/40 p-3 text-lg leading-relaxed text-foreground">
          <strong>{notice.location}:</strong> {notice.message}
        </li>)}
      </ul>
      <div className="flex justify-end pt-2">
        <button type="button" className="chip !h-14 !min-w-40 !px-8 !text-xl font-bold" data-on="true"
          onClick={() => onOpenChange(false)} data-testid="button-close-customer-import-notices">닫기</button>
      </div>
    </DialogContent>
  </Dialog>;
}

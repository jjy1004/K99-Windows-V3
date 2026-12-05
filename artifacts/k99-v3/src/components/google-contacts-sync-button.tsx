import { useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { useLocation } from "wouter";
import { ContactRound, LoaderCircle } from "lucide-react";
import { GOOGLE_CONTACTS_SETTINGS, googleContactsError, useGoogleContacts } from "@/hooks/use-google-contacts";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function GoogleContactsSyncButton() {
  const [, navigate] = useLocation();
  const { status, sync } = useGoogleContacts();
  const [report, setReport] = useState("");
  async function run() {
    if (!status.data?.connected) { navigate(GOOGLE_CONTACTS_SETTINGS); return; }
    try {
      const result = await sync.mutateAsync();
      setReport(result.message);
    } catch (error) { setReport(googleContactsError(error)); }
  }
  return <>
    <button type="button" className="chip !h-11 !px-3 !text-base font-bold shrink-0" title="신규 고객 이름·전화번호를 Google 주소록에 저장"
      aria-label="연락처 동기화" disabled={status.isLoading || sync.isPending || status.data?.busy || status.data?.connecting}
      onClick={() => void run()} data-testid="button-google-contacts-sync">
      {sync.isPending || status.data?.busy ? <LoaderCircle className="size-5 animate-spin" /> : <ContactRound className="size-5" />}
      {sync.isPending || status.data?.busy ? "주소록 저장 중" : "연락처 동기화"}
    </button>
    <Dialog open={!!report} onOpenChange={open => { if (!open) setReport(""); }}>
      <DialogContent className="sm:max-w-xl" data-testid="dialog-google-contacts-result">
        <DialogHeader>
          <DialogTitle className="text-2xl">연락처 동기화 결과</DialogTitle>
          <DialogDescription className="text-base">Google 주소록 저장 결과와 휴대폰 동기화는 구분됩니다.</DialogDescription>
        </DialogHeader>
        <p role="status" className="text-xl font-bold leading-relaxed">{koreanSystemMessage(report, "주소록 처리 결과를 확인해 주세요.")}</p>
        <p className="text-base">휴대폰에서 같은 Google 계정의 연락처 동기화를 켜 주세요. 기존 연락처·세탁 고객 자료는 수정하거나 삭제하지 않습니다.</p>
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="chip !h-12 !text-base" onClick={() => { setReport(""); navigate(GOOGLE_CONTACTS_SETTINGS); }}>Google 연결 설정</button>
          <button type="button" className="chip !h-12 !text-base" data-on="true" onClick={() => setReport("")}>확인</button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

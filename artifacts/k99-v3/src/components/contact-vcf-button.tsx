import { useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { ContactRound, FolderOpen, LoaderCircle } from "lucide-react";
import { useExportLocalContactsVcf, useOpenLocalContactsVcfFolder, type ContactVcfResult } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/k99";

export const VCF_GUIDE = "① ‘휴대폰 연락처 받기’를 누르면 다운로드 폴더에 연락처 파일(.vcf)이 만들어지고 탐색기가 열립니다. ② 선택된 파일을 ‘휴대폰과 연결’로 보낸 뒤 휴대폰 알림에서 ‘연락처 가져오기’를 눌러 저장하세요.";

export function ContactVcfButton({ compact = false }: { compact?: boolean }) {
  const mutation = useExportLocalContactsVcf();
  const reopen = useOpenLocalContactsVcfFolder();
  const [report, setReport] = useState("");
  const [reopenNote, setReopenNote] = useState("");
  const [result, setResult] = useState<ContactVcfResult | null>(null);
  const icon = mutation.isPending ? <LoaderCircle className="size-5 shrink-0 animate-spin" /> : <ContactRound className="size-5 shrink-0" />;

  async function run() {
    setResult(null);
    setReopenNote("");
    try {
      const next = await mutation.mutateAsync();
      setResult(next);
      setReport(next.message);
    } catch (error) {
      setReport(errMsg(error));
    }
  }

  async function reopenFolder() {
    setReopenNote("");
    try {
      const next = await reopen.mutateAsync({ data: { filename: result?.filename } });
      setReopenNote(next.message);
    } catch (error) {
      setReopenNote(errMsg(error));
    }
  }

  return <>
    <button type="button" className={compact ? "chip !h-11 !px-3 !text-base font-bold shrink-0" : "chip !h-12 !px-4 !text-lg font-bold inline-flex items-center justify-center gap-1"}
      style={compact ? { position: "relative" } : undefined}
      title="다운로드 폴더에 이름·휴대전화번호만 담은 .vcf 파일을 만듭니다" aria-label="휴대폰 연락처 받기" disabled={mutation.isPending} onClick={() => void run()} data-testid={compact ? "button-header-contacts-vcf" : "button-settings-contacts-vcf"}>
      {compact ? <>
        {/* 기존 버튼의 실제 폰트·확대 배율·아이콘 공간을 유지한다. 접근성 이름은 새 기능만 사용한다. */}
        <ContactRound className="size-5 invisible" aria-hidden="true" />
        <span aria-hidden="true" className="invisible" style={{ font: "inherit", lineHeight: "inherit" }}>연락처 동기화</span>
        <span className="absolute inset-0 flex items-center justify-center gap-1">
          {icon}<span className="text-sm leading-[17px]">{mutation.isPending ? <>파일 준비<br />중입니다</> : <>휴대폰<br />연락처 받기</>}</span>
        </span>
      </> : <>{icon}<span>{mutation.isPending ? "연락처 파일 준비 중" : "휴대폰 연락처 받기 (.vcf)"}</span></>}
    </button>
    <Dialog open={!!report} onOpenChange={open => { if (!open) { setReport(""); setReopenNote(""); } }}>
      <DialogContent className="sm:max-w-xl" data-testid="dialog-contact-vcf-result">
        <DialogHeader>
          <DialogTitle className="text-2xl">휴대폰 연락처 받기</DialogTitle>
          <DialogDescription className="text-base">고객 명부는 변경하지 않고 이름·휴대전화번호만 연락처 파일(.vcf)로 저장합니다.</DialogDescription>
        </DialogHeader>
        {result?.state === "prepared" ? (
          <ol className="space-y-2.5 rounded-lg border bg-muted/25 p-4 text-lg font-semibold leading-relaxed" role="status" data-testid="list-contact-vcf-3line-guide">
            <li>1. 다운로드 폴더에 <b>{result.filename}</b> ({result.count}건) 파일이 저장{result.opened ? "되고 탐색기가 열렸습니다." : "되었습니다."}</li>
            <li>2. 선택된 파일을 PC <b>‘휴대폰과 연결’</b> 창으로 끌어다 보내세요.</li>
            <li>3. 휴대폰 알림을 열어 <b>‘연락처 가져오기’</b>를 누르면 저장이 완료됩니다.</li>
          </ol>
        ) : (
          <p role="status" className="text-xl font-bold leading-relaxed">{koreanSystemMessage(report, "연락처 파일 준비 결과를 확인해 주세요.")}</p>
        )}
        {reopenNote && <p role="status" className="text-base font-medium text-primary" data-testid="text-contact-vcf-reopen-status">{koreanSystemMessage(reopenNote, "다운로드 폴더 열기 결과를 확인해 주세요.")}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {result?.state === "prepared" && (
            <button
              type="button"
              className="h-12 px-4 rounded-md bg-primary text-primary-foreground text-base font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
              disabled={reopen.isPending}
              onClick={() => void reopenFolder()}
              data-testid="button-reopen-contact-vcf-folder"
            >
              <FolderOpen className="w-5 h-5" />
              {reopen.isPending ? "폴더 여는 중..." : "다운로드 폴더 다시 열기"}
            </button>
          )}
          <button type="button" className="chip !h-12 !px-5 !text-lg font-bold" onClick={() => { setReport(""); setReopenNote(""); }} data-testid="button-close-contact-vcf">닫기</button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

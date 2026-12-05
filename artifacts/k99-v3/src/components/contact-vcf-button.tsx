import { useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { ContactRound, LoaderCircle } from "lucide-react";
import { useExportLocalContactsVcf, type ContactVcfResult } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/k99";

export const VCF_GUIDE = "① ‘휴대폰 연락처 받기’를 누르면 다운로드 폴더에 연락처 파일(.vcf)이 만들어지고 창이 열립니다. ② 파일을 ‘휴대폰과 연결’로 보낸 뒤 휴대폰 알림을 열고 연락처 가져오기를 확인해 주세요.";
export function ContactVcfButton({ compact = false }: { compact?: boolean }) {
  const mutation = useExportLocalContactsVcf();
  const [report, setReport] = useState(""), [result, setResult] = useState<ContactVcfResult | null>(null);
  const icon = mutation.isPending ? <LoaderCircle className="size-5 shrink-0 animate-spin" /> : <ContactRound className="size-5 shrink-0" />;
  async function run() {
    setResult(null);
    try { const next = await mutation.mutateAsync(); setResult(next); setReport(next.message); }
    catch (error) { setReport(errMsg(error)); }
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
    <Dialog open={!!report} onOpenChange={open => { if (!open) setReport(""); }}>
      <DialogContent className="sm:max-w-xl" data-testid="dialog-contact-vcf-result">
        <DialogHeader><DialogTitle className="text-2xl">휴대폰 연락처 파일</DialogTitle>
          <DialogDescription className="text-base">고객 명부를 변경하지 않고 이름·휴대전화번호만 파일로 준비합니다.</DialogDescription></DialogHeader>
        <p role="status" className="text-xl font-bold leading-relaxed">{koreanSystemMessage(report, "연락처 파일 준비 결과를 확인해 주세요.")}</p>
        {result?.path && <p className="break-all select-all rounded border p-3 text-base" data-testid="text-contact-vcf-path">{result.path}</p>}
        {result?.state === "prepared" && <p className="text-base">기종·앱에 따라 파일 끌어놓기가 지원되지 않거나 연락처 앱에서 추가 확인이 필요할 수 있습니다. 이 경우 Windows 파일 공유 기능을 이용하고 휴대폰에서 ‘가져오기’를 확인하세요.</p>}
        <button type="button" className="chip !h-12 !text-lg font-bold" onClick={() => setReport("")} data-testid="button-close-contact-vcf">닫기</button>
      </DialogContent>
    </Dialog>
  </>;
}

import { useState, type ReactNode } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { useOpenLocalKakao, usePrepareLocalMessage } from "@workspace/api-client-react";
import { Copy, MessageCircle, MessageSquare, Image } from "lucide-react";
import { errMsg } from "@/lib/k99";
import { copyCardPng, prepareCardMms } from "@/lib/card-mms";
import { hasMessagePlaceholders } from "@workspace/k99-core/policies";

export function MessageActions({ recipient, text, image, disabled = false, hideCopyButtons = false, cardMms = false, kakaoCardImage = false, draftActions = false, pricingWarnings = [], compact = false, cardLabel = "접수증", extraAction }: {
  recipient: string; text: string; image?: () => Promise<Blob>; disabled?: boolean; hideCopyButtons?: boolean; cardMms?: boolean; kakaoCardImage?: boolean;
  /** 고객 카드·검수 작성창만 초안 복사·문자 작성·본문 없는 카카오톡 실행을 허용한다. */
  draftActions?: boolean;
  pricingWarnings?: string[];
  /** 카드 이미지 안내에 표시할 카드 이름 */
  cardLabel?: string;
  /** 1/3 좁은 섹터용 콤팩트 2열 타일 모드 */
  compact?: boolean;
  /** 버튼 묶음의 마지막 칸에 놓는 화면별 추가 버튼 */
  extraAction?: ReactNode;
}) {
  const prepare = usePrepareLocalMessage(), kakao = useOpenLocalKakao();
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState("");
  const [statusKind, setStatusKind] = useState<"success" | "warning" | "error" | "info">("info");
  const unresolved = hasMessagePlaceholders(text);
  const blocked = working || disabled || pricingWarnings.length > 0 || !text.trim() || unresolved;
  const copyBlocked = draftActions ? working || disabled || pricingWarnings.length > 0 || !text.trim() : blocked;
  const smsBlocked = copyBlocked || !recipient.trim();
  const imageBlocked = cardMms ? working || disabled || pricingWarnings.length > 0 : blocked;
  const kakaoBlocked = kakaoCardImage ? imageBlocked : draftActions ? working || disabled || pricingWarnings.length > 0 : blocked;
  const showLocalResult = (result: { state: string; message: string }, prefix = "") => {
    const labels: Record<string, string> = {
      opened: "앞창 표시 확인", prepared: "문자 작성·앞창 표시 확인",
      partial: "일부 완료 · 직접 확인 필요", failed: "실행 실패",
      "not-installed": "앱 설치·경로 확인 필요", "local-required": "Windows 매장 PC에서 실행 필요",
    };
    setStatusKind(["opened", "prepared"].includes(result.state) ? "success" : result.state === "failed" ? "error" : "warning");
    setStatus(`[${labels[result.state] ?? "결과 확인 필요"}] ${prefix}${koreanSystemMessage(result.message, "처리 결과를 확인해 주세요.")}`);
  };
  const openCopiedImage = async (message: string) => {
    try {
      const result = await kakao.mutateAsync();
      showLocalResult(result, `${message} `);
    } catch (error) {
      setStatusKind("warning"); setStatus(`${message} 카카오톡 실행은 확인하지 못했습니다. ${errMsg(error)} 복사한 이미지는 직접 붙여넣을 수 있습니다.`);
    }
  };
  const run = async (action: "sms" | "kakao" | "copy" | "image") => {
    if (action === "image" ? imageBlocked : action === "kakao" ? kakaoBlocked : action === "sms" ? smsBlocked : copyBlocked) return;
    setWorking(true); setStatus(""); setStatusKind("info");
    try {
      if (action === "kakao" && kakaoCardImage) {
        if (!image) throw new Error(cardLabel + " 카드가 준비되지 않았습니다. 문서가 표시된 뒤 다시 시도해 주세요.");
        await copyCardPng(image);
        await openCopiedImage(cardLabel + " 카드 전체를 가로 640px PNG로 복사했습니다. 고객 대화창에서 Ctrl+V로 붙여넣고 전송은 직접 확인해 주세요.");
      } else if (action === "copy" || action === "kakao") {
        const hasText = !!text.trim();
        if (hasText) await navigator.clipboard.writeText(text);
        if (action === "copy") { setStatusKind("success"); setStatus("문구를 복사했습니다. 발송하지 않았습니다."); return; }
        const r = await kakao.mutateAsync();
        showLocalResult(r, hasText ? "문구를 복사했습니다. " : "본문이 없어 앱만 열기를 요청했습니다. ");
      } else if (action === "image" && image) {
        if (cardMms) {
          await copyCardPng(image);
          await openCopiedImage("카드 전체를 가로 640px PNG로 복사했습니다.");
          return;
        }
        if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("이 브라우저는 이미지 복사를 지원하지 않습니다. 문서의 이미지 저장을 이용해 주세요.");
        await navigator.clipboard.write([new ClipboardItem({ "image/png": image() })]);
        await openCopiedImage("문서 이미지를 복사했습니다.");
      } else if (action === "sms") {
        // 사용자 클릭 안에서 문구 전체를 먼저 복사한다. 실제 전송 버튼은 누르지 않는다.
        let copied = false;
        try { await navigator.clipboard.writeText(text); copied = true; }
        catch { /* 로컬 작성 준비는 계속 시도하고 복사 미확인을 별도로 안내한다. */ }
        const prefix = copied ? "안내 문구 전체를 복사했습니다. " : "브라우저 문구 복사를 확인하지 못했습니다. ";
        if (cardMms && image) {
          setStatus(prefix + await prepareCardMms(recipient, text, image));
          return;
        }
        const imageDataUrl = image ? await blobDataUrl(await image()) : undefined;
        const r = await prepare.mutateAsync({ data: { recipient: recipient.trim(), text, imageDataUrl } });
        showLocalResult(r, prefix);
      }
    } catch (e) { setStatusKind("error"); setStatus(errMsg(e)); } finally { setWorking(false); }
  };
  return <section className={compact ? "space-y-1" : "space-y-2"} aria-label="문자와 카카오톡 연결">
    {pricingWarnings.length > 0 && <p role="alert" className="text-sm font-bold text-destructive" data-testid="message-pricing-warning">{pricingWarnings.join(" ")} 저장 원문은 유지했습니다. 이 초안을 현재 기준 또는 해당 접수의 확정 금액에 맞게 수정하면 복사·발송 준비가 가능합니다.</p>}
    {unresolved && <p role="alert" className="text-xs text-destructive">{draftActions ? "작성 안내 표시나 미치환 변수가 남아 있습니다. 버튼은 사용할 수 있으니 실제 전송 전에 내용을 확인해 주세요." : "남아 있는 변수나 [입력] 표시를 실제 안내 내용으로 바꿔 주세요."}</p>}
    <div className={compact
      ? "grid grid-cols-2 gap-1.5 [&>button]:!whitespace-normal [&>button]:!min-h-8 [&>button]:!h-auto [&>button]:!py-1 [&>button]:!px-1.5 [&>button]:!text-[11px] [&>button]:!leading-tight"
      : "grid grid-cols-2 gap-2 [&>button]:!whitespace-normal [&>button]:!min-h-12 [&>button]:!h-auto [&>button]:!py-2 [&>button]:!leading-tight"}>
      <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={smsBlocked} onClick={() => void run("sms")} data-testid="button-prepare-local-message"><MessageSquare className={`${compact ? "h-3.5 w-3.5" : "h-5 w-5"} shrink-0 text-emerald-600`} /><span>{working ? "처리 중" : draftActions ? "문자 보내기" : image ? "문자·MMS 대화 준비" : "문자 대화 준비"}</span></button>
      <button type="button" className="chip inline-flex items-center justify-center gap-1" disabled={kakaoBlocked} onClick={() => void run("kakao")} data-testid="button-open-kakao"><MessageCircle className={`${compact ? "h-3.5 w-3.5" : "h-5 w-5"} shrink-0 text-amber-600`} /><span>{kakaoCardImage ? "카카오톡 열기·이미지 복사" : "카카오톡 열기·문구 복사"}</span></button>
      {!hideCopyButtons && <button type="button" className="chip inline-flex justify-center items-center gap-1" disabled={copyBlocked} onClick={() => void run("copy")} data-testid="button-copy-message"><Copy className={`${compact ? "h-3.5 w-3.5" : "h-5 w-5"} shrink-0 text-slate-600`} /><span>문구 복사</span></button>}
      {!hideCopyButtons && image && <button type="button" className="chip inline-flex justify-center items-center gap-1" disabled={imageBlocked} onClick={() => void run("image")} data-testid="button-copy-message-image"><Image className={`${compact ? "h-3.5 w-3.5" : "h-5 w-5"} shrink-0 text-indigo-600`} /><span>첨부 이미지 복사</span></button>}
      {extraAction}
    </div>
    {compact ? (
      <p className="text-[10.5px] leading-snug text-muted-foreground">수신: {recipient || "번호 확인 필요"} · 자동 전송 안 함(대화창 준비만)</p>
    ) : (
      <p className="text-[11.5px] text-muted-foreground">수신 번호: {recipient || "고객 전화번호 확인 필요"}. Windows 매장 PC에서 연결된 휴대폰의 대화창을 준비하며 자동 전송하지 않습니다. 카카오톡은 받는 고객을 직접 선택해 주세요.</p>
    )}
    {status && <p role={statusKind === "error" ? "alert" : "status"} className={`rounded-md border-2 ${compact ? "p-1.5 text-[11px]" : "p-3 text-sm"} font-semibold whitespace-pre-wrap break-words ${statusKind === "success" ? "border-green-700 bg-green-50 text-green-950" : statusKind === "error" ? "border-red-700 bg-red-50 text-red-950" : statusKind === "warning" ? "border-amber-700 bg-amber-50 text-amber-950" : "bg-muted/40"}`} data-state={statusKind} data-testid="text-message-action-result">{status}</p>}
  </section>;
}
function blobDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("문서 이미지를 읽지 못했습니다."));
    reader.readAsDataURL(blob);
  });
}

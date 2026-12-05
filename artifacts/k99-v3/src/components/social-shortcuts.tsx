import { MessageCircle, UsersRound } from "lucide-react";
import { useOpenLocalKakao } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { errMsg, safeHttps } from "@/lib/k99";

export function KakaoShortcut({ iconOnly = false, textOnly = false, disabled = false, onStatus }: {
  iconOnly?: boolean; textOnly?: boolean; disabled?: boolean; onStatus?: (message: string) => void;
}) {
  const open = useOpenLocalKakao();
  const { toast } = useToast();
  const launch = async () => {
    try {
      const result = await open.mutateAsync();
      if (onStatus) onStatus(result.message);
      else toast({ title: "카카오톡 바로가기", description: result.message, variant: result.state === "failed" || result.state === "not-installed" ? "destructive" : "default" });
    } catch (error) {
      if (onStatus) onStatus(errMsg(error));
      else toast({ title: "카카오톡을 열지 못했습니다", description: errMsg(error), variant: "destructive" });
    }
  };
  return <button type="button" className={`chip inline-flex shrink-0 items-center justify-center gap-1 !border-2 !border-amber-800 !bg-yellow-300 !text-slate-950 ${iconOnly ? "!h-10 !w-10 !p-0" : ""}`}
    title="카카오톡 바로가기" aria-label="카카오톡 바로가기" disabled={disabled || open.isPending}
    onClick={() => void launch()} data-testid="button-kakao-shortcut">
    {textOnly ? "카톡" : <><MessageCircle className="h-5 w-5 shrink-0" />{!iconOnly && "카카오톡 바로가기"}</>}
  </button>;
}

export function SocialShortcuts({ bandUrl, intakeLabels = false }: { bandUrl?: string; intakeLabels?: boolean }) {
  const target = bandUrl?.trim() ? safeHttps(bandUrl) : "https://band.us";
  return <div className={`flex shrink-0 items-center gap-1${intakeLabels ? " k99-intake-social" : ""}`} data-testid="social-shortcuts">
    <a href={target ?? undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!target}
      className={`chip inline-flex !p-0 items-center justify-center !border-2 !text-white ${intakeLabels ? "!border-blue-900 !bg-blue-700" : "!h-10 !w-10 !border-green-900 !bg-green-700"}`}
      title={target ? "네이버 밴드 바로가기" : "매장정보에서 밴드 주소를 확인해 주세요"} aria-label="네이버 밴드 바로가기"
      data-testid="button-band-shortcut">{intakeLabels ? "밴드" : <UsersRound className="h-5 w-5" />}</a>
    <KakaoShortcut iconOnly={!intakeLabels} textOnly={intakeLabels} />
  </div>;
}

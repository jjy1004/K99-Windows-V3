import { useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, CheckCircle2, Circle, AlertCircle, ShieldCheck, Download } from "lucide-react";
import { useStartLocalUpdate, useGetLocalUpdateProgress, getGetLocalUpdateProgressQueryKey, type LocalUpdateProgress } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const CONNECTION_ERROR = "지금은 업데이트 서버에 연결할 수 없습니다. 잠시 후 다시 눌러 주세요.";
function initial(): LocalUpdateProgress {
  return { state: "running", message: "최신 버전 정보 확인 중...", currentBuild: "", downloadedBytes: 0,
    steps: ["최신 버전 정보 확인", "새 패키지 확인 및 다운로드", "기존 고객·접수·정산 DB 및 사진 폴더 안전 보호 확인", "업데이트 준비·완료 안내"]
      .map((title, index) => ({ title, number: index + 1, state: index === 0 ? "running" : "waiting" })) };
}
const mb = (bytes: number) => (bytes / 1024 / 1024).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
const LABELS = { waiting: "대기", running: "진행 중", done: "확인 완료", skipped: "필요 없음", error: "중단" };
export function LocalUpdateButton() {
  const [opened, setOpened] = useState(false), [polling, setPolling] = useState(false);
  const [local, setLocal] = useState<LocalUpdateProgress | null>(null);
  const client = useQueryClient(), start = useStartLocalUpdate();
  const query = useGetLocalUpdateProgress({ query: {
    enabled: opened && polling, retry: false, refetchIntervalInBackground: true,
    refetchInterval: q => q.state.status !== "error" && q.state.data?.state === "running" ? 500 : false,
  } });
  const progress = local ?? query.data ?? initial();
  const failed = !local && query.isError;
  const running = !failed && progress.state === "running";
  const complete = progress.steps.filter(step => step.state === "done" || step.state === "skipped").length;
  const ratio = progress.totalBytes ? Math.min(1, progress.downloadedBytes / progress.totalBytes) : 0;
  const percent = Math.min(100, Math.round(complete * 25 + (progress.steps[1]?.state === "running" ? ratio * 25 : 0)));
  async function begin() {
    setOpened(true); setPolling(false); setLocal(initial());
    await client.cancelQueries({ queryKey: getGetLocalUpdateProgressQueryKey() });
    try {
      const next = await start.mutateAsync();
      client.setQueryData(getGetLocalUpdateProgressQueryKey(), next);
      setLocal(null); setPolling(true);
    } catch {
      const next = initial(); next.state = "error"; next.message = CONNECTION_ERROR; next.steps[0]!.state = "error";
      setLocal(next);
    }
  }
  return <>
    <button type="button" className="chip !h-14 !px-5 !text-2xl font-black !border-2 !border-orange-700 !bg-orange-100 !text-orange-950 inline-flex items-center gap-2"
      aria-label="업데이트" onClick={() => void begin()} data-testid="button-local-update">
      <RefreshCw className="size-7" />업데이트
    </button>
    <Dialog open={opened} onOpenChange={setOpened}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto" data-testid="dialog-local-update">
        <DialogHeader><DialogTitle className="flex items-center gap-2 text-3xl"><Download className="size-7" />스마트 접수 업데이트</DialogTitle>
          <DialogDescription className="text-lg">확인부터 새 폴더 실행 안내까지 진행 상황을 보여 드립니다.</DialogDescription></DialogHeader>
        <p role="status" aria-live="polite" className={`rounded-lg border-2 p-4 text-2xl font-black leading-relaxed ${failed || progress.state === "error" ? "border-red-400 bg-red-50" : progress.state === "unconfigured" ? "border-amber-400 bg-amber-50" : "border-primary/40 bg-accent"}`} data-testid="text-update-message">
          {failed ? CONNECTION_ERROR : koreanSystemMessage(progress.message, "업데이트 진행 상태를 확인해 주세요.")}
        </p>
        <div>
          <div role="progressbar" aria-label="업데이트 준비 진행" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-4 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-1 text-lg font-bold" data-testid="text-update-progress">
            {progress.totalBytes ? `다운로드 ${mb(progress.downloadedBytes)} / ${mb(progress.totalBytes)} MB · 전체 ${percent}%` : running ? "서버 응답을 확인하고 있습니다." : progress.state === "unconfigured" ? "서버 주소 연결 대기 · 파일 변경 없음" : `확인 절차 ${percent}%`}
          </p>
        </div>
        <ol className="space-y-2" aria-label="업데이트 진행 단계">
          {progress.steps.map(step => {
            const state = failed && step.state === "running" ? "error" : step.state;
            const Icon = state === "done" ? CheckCircle2 : state === "running" ? RefreshCw : state === "error" ? AlertCircle : Circle;
            return <li key={step.number} className={`grid grid-cols-[30px_1fr_auto] items-center gap-3 rounded-lg border-2 p-3 ${state === "running" ? "border-primary bg-accent" : state === "done" ? "border-emerald-300 bg-emerald-50" : "border-border bg-card"}`} data-testid={`update-step-${step.number}`} data-state={state}>
              <Icon aria-hidden="true" className={`size-7 ${state === "running" ? "animate-spin" : ""}`} />
              <span className="text-xl font-bold">{step.number}단계 · {koreanSystemMessage(step.title, initial().steps[step.number - 1]?.title ?? "업데이트 확인")}</span>
              <span className="whitespace-nowrap text-base font-bold">{LABELS[state] ?? "상태 확인 필요"}</span>
            </li>;
          })}
        </ol>
        <p className="flex gap-2 rounded-lg border p-3 text-base font-bold"><ShieldCheck className="size-6 shrink-0" />업데이트 기능은 기존 DB·사진을 열거나 수정하지 않습니다. 기존 실행 파일도 자동 교체하지 않습니다.</p>
        <a href="https://github.com/jjy1004/K99-Windows-V3/releases/latest" target="_blank" rel="noopener noreferrer"
          className="chip !h-auto min-h-12 !px-4 !py-3 !text-lg font-bold" data-testid="link-update-releases">
          배포 저장소의 최신 릴리스 열기
        </a>
        {progress.filePath && <div className="rounded-lg border-2 border-emerald-400 bg-emerald-50 p-4">
          <h3 className="text-xl font-black">다운로드·검증 완료 / 새 폴더 실행은 아직입니다</h3>
          <p className="my-2 break-all select-all text-base" data-testid="text-update-file">{progress.filePath}</p>
          <ol className="list-decimal pl-5 text-lg font-bold leading-relaxed">
            <li>접수 작업을 저장하고 기존 프로그램을 종료하세요.</li>
            <li>받은 ZIP을 기존 폴더가 아닌 <strong>새 폴더</strong>에 풀어 주세요.</li>
            <li>같은 Windows 계정으로 새 폴더의 실행 파일을 실행하세요.</li>
            <li>기존 DB·사진 폴더는 이동하거나 덮어쓰지 마세요.</li>
          </ol>
        </div>}
        {running && <p className="text-base">이 창을 닫아도 이미 시작한 다운로드는 계속됩니다. 프로그램을 자동 종료하거나 교체하지 않습니다.</p>}
        <div className="flex gap-3">
          {!running && <button type="button" className="chip !h-12 !px-4 !text-xl font-bold" onClick={() => void begin()} data-testid="button-retry-update">다시 확인</button>}
          <button type="button" className="chip !h-12 !px-5 !text-xl font-black ml-auto" onClick={() => setOpened(false)} data-testid="button-close-update">닫기</button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

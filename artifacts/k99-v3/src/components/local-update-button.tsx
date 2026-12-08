import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, CheckCircle2, Circle, AlertCircle, ShieldCheck, Download, MinusCircle, MonitorSmartphone, PauseCircle } from "lucide-react";
import { useStartLocalUpdate, useGetLocalUpdateProgress, getGetLocalUpdateProgressQueryKey, type LocalUpdateProgress, type LocalUpdateStep } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { getUpdateBlockReason, setUpdateInputLock } from "@/lib/update-safety";
import { useToast } from "@/hooks/use-toast";

const CONNECTION_ERROR = "업데이트 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 [다시 시도]를 눌러 주세요.";
const ACK_KEY = "k99-update-complete-ack";
const RETRY_PARAM = "k99-update-retry";
const DATA_NOTICE = "※ 기존 고객·접수·정액권·사진 데이터(D:\\K99과천매장 등)는 변경 없이 그대로 유지됩니다.";
const TITLES = ["최신 버전 확인", "새 프로그램 내려받기", "기존 데이터 안전 확인", "프로그램 교체·재시작"];
const LABELS: Record<LocalUpdateStep["state"], string> = { waiting: "대기", running: "진행 중", done: "완료", skipped: "필요 없음", error: "중단" };

function initialSteps(): LocalUpdateStep[] {
  return TITLES.map((title, i) => ({ number: i + 1, title, state: i === 0 ? "running" : "waiting" }));
}
const mb = (b: number) => (b / 1048576).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** 네이티브 도우미 주소만 허용: http://127.0.0.1:<port>/update/<64hex> */
export function safeHandoffUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" || u.hostname !== "127.0.0.1") return null;
    if (!/^\/update\/[0-9a-fA-F]{64}$/.test(u.pathname)) return null;
    if (u.username || u.password) return null;
    const port = Number(u.port);
    if (!u.port || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return u.toString();
  } catch { return null; }
}
function readAck() { try { return localStorage.getItem(ACK_KEY); } catch { return null; } }
function writeAck(build: string) { try { localStorage.setItem(ACK_KEY, build); } catch { /* 저장 불가 시 무시 */ } }

type Tone = { box: string; text: string };
const TONES: Record<string, Tone> = {
  error: { box: "border-red-700 bg-red-50", text: "text-red-900" },
  warn: { box: "border-amber-600 bg-amber-50", text: "text-amber-950" },
  ok: { box: "border-emerald-700 bg-emerald-50", text: "text-emerald-950" },
  run: { box: "border-blue-800 bg-blue-50", text: "text-blue-950" },
};

export function LocalUpdateButton() {
  const { toast } = useToast();
  const client = useQueryClient(), start = useStartLocalUpdate();
  const [opened, setOpened] = useState(false);
  const [starting, setStarting] = useState(false);
  const [connError, setConnError] = useState(false);
  const [handoffError, setHandoffError] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const autoShown = useRef(false), retryChecked = useRef(false), redirected = useRef(false);

  const query = useGetLocalUpdateProgress({ query: {
    queryKey: getGetLocalUpdateProgressQueryKey(),
    enabled: true, retry: false, refetchIntervalInBackground: true,
    refetchInterval: q => q.state.status !== "error" && q.state.data?.state === "running" ? 500 : false,
  } });
  const data = query.data;
  const progress: LocalUpdateProgress = data ?? { state: "running", message: "최신 버전을 확인하고 있습니다.", steps: initialSteps(), currentBuild: "", downloadedBytes: 0 };
  const failed = connError || (opened && !starting && query.isError);
  const state = failed ? "error" : starting ? "running" : progress.state;
  const locked = state === "running" || state === "handoff";

  // 처음 조회에서 complete면 한 번만 완료 창을 띄움 (확인한 빌드는 다시 열지 않음)
  useEffect(() => {
    if (autoShown.current || !data || data.state !== "complete") return;
    autoShown.current = true;
    if (readAck() !== data.currentBuild) setOpened(true);
  }, [data]);

  // 네이티브 도우미 진행 페이지로 이동
  useEffect(() => {
    if (!data || data.state !== "handoff" || redirected.current) return;
    const url = safeHandoffUrl(data.handoffUrl);
    if (!url) { setHandoffError(true); return; }
    redirected.current = true;
    window.location.assign(url);
  }, [data]);

  // 업데이트 중 촬영 키(F7/F9)만 차단
  useEffect(() => {
    if (!opened) return;
    setUpdateInputLock(true);
    const stop = (e: KeyboardEvent) => {
      if (e.key === "F7" || e.key === "F9") { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener("keydown", stop, true);
    window.addEventListener("keyup", stop, true);
    return () => { setUpdateInputLock(false); window.removeEventListener("keydown", stop, true); window.removeEventListener("keyup", stop, true); };
  }, [opened, locked]);

  async function run() {
    setOpened(true); setStarting(true); setConnError(false); setHandoffError(false); setBlocked(null); redirected.current = false;
    await client.cancelQueries({ queryKey: getGetLocalUpdateProgressQueryKey() });
    try {
      const next = await start.mutateAsync();
      client.setQueryData(getGetLocalUpdateProgressQueryKey(), next);
    } catch {
      setConnError(true);
    } finally { setStarting(false); }
  }

  /** 클릭(또는 재시도 주소) 진입 시에만 안전 검사 */
  function begin() {
    const reason = getUpdateBlockReason() ?? (client.isMutating() > 0 ? "저장 중인 작업이 끝난 뒤 업데이트해 주세요. 작성 중인 내용은 그대로 유지됩니다." : null);
    if (reason) {
      setBlocked(reason);
      toast({ title: "업데이트를 잠시 보류했습니다", description: reason });
      return;
    }
    void run();
  }
  /** 업데이트 창 안의 재시도: 자기 창 때문에 막히지 않도록 저장 중 여부만 확인 */
  function retryInside() {
    const reason = getUpdateBlockReason(true);
    if (reason) { toast({ title: "업데이트를 잠시 보류했습니다", description: reason }); return; }
    if (client.isMutating() > 0) { toast({ title: "잠시만 기다려 주세요", description: "저장 중인 작업이 끝난 뒤 다시 눌러 주세요." }); return; }
    void run();
  }

  // ?k99-update-retry=1 → 주소에서 제거 후 안전할 때만 다시 시작
  useEffect(() => {
    if (retryChecked.current) return;
    retryChecked.current = true;
    const url = new URL(window.location.href);
    if (url.searchParams.get(RETRY_PARAM) !== "1") return;
    url.searchParams.delete(RETRY_PARAM);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    const t = window.setTimeout(begin, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close(next: boolean) {
    if (next) { setOpened(true); return; }
    if (locked && !handoffError) return;
    if (progress.state === "complete" && progress.currentBuild) writeAck(progress.currentBuild);
    setOpened(false); setBlocked(null);
  }

  const steps = starting || !data ? initialSteps() : progress.steps;
  const doneCount = steps.filter(s => s.state === "done" || s.state === "skipped").length;
  const overall = state === "complete" || state === "current" ? 100 : Math.round(doneCount / 4 * 100);
  const hasBytes = !!progress.totalBytes && !starting;
  const dlPercent = hasBytes ? Math.max(0, Math.min(100, Math.floor(progress.downloadedBytes / (progress.totalBytes as number) * 100))) : 0;

  const tone = failed || state === "error" || handoffError ? TONES.error
    : state === "complete" || state === "current" ? TONES.ok
    : state === "unconfigured" || state === "local-required" ? TONES.warn : TONES.run;

  const headline = failed ? "연결 오류"
    : handoffError ? "도우미 주소 확인 실패"
    : state === "current" ? "이미 최신 버전입니다"
    : state === "complete" ? "업데이트가 완료되었습니다"
    : state === "handoff" ? "프로그램 교체 준비 완료"
    : state === "local-required" ? "매장 컴퓨터에서만 업데이트됩니다"
    : state === "unconfigured" ? "업데이트 경로가 설정되지 않았습니다"
    : state === "ready" ? "새 버전 준비 완료"
    : state === "error" ? "업데이트가 중단되었습니다"
    : state === "idle" ? "업데이트 대기"
    : "업데이트 진행 중";

  const message = failed ? CONNECTION_ERROR
    : handoffError ? "교체 도우미 주소가 올바르지 않아 이동하지 않았습니다. 프로그램과 데이터는 바뀌지 않았습니다. [다시 시도]를 눌러 주세요."
    : state === "local-required" ? "지금은 브라우저(미리보기) 화면이라 프로그램을 교체할 수 없습니다. 매장 Windows 컴퓨터의 스마트 접수 프로그램에서 [업데이트]를 눌러 주세요."
    : starting ? "최신 버전을 확인하고 있습니다."
    : koreanSystemMessage(progress.message, "업데이트 진행 상태를 확인해 주세요.");

  return <>
    <button type="button" className="chip !h-14 !px-5 !text-2xl font-black !border-2 !border-orange-700 !bg-orange-100 !text-orange-950 inline-flex items-center gap-2"
      aria-label="업데이트" onClick={begin} data-testid="button-local-update">
      <RefreshCw className="size-7" />업데이트
    </button>

    {blocked && !opened && <div role="alert" className="fixed inset-x-4 bottom-6 z-[90] mx-auto max-w-2xl rounded-xl border-4 border-amber-600 bg-amber-50 p-5 text-amber-950 shadow-xl" data-testid="alert-update-blocked">
      <p className="flex items-center gap-3 text-2xl font-black"><PauseCircle className="size-9 shrink-0" />업데이트를 잠시 보류했습니다</p>
      <p className="mt-2 text-xl font-bold leading-relaxed">{blocked}</p>
      <button type="button" className="chip mt-3 !h-14 !px-6 !text-xl font-black !border-2 !border-amber-700" onClick={() => setBlocked(null)} data-testid="button-dismiss-blocked">확인</button>
    </div>}

    <Dialog open={opened} onOpenChange={close}>
      <DialogContent
        className={`sm:max-w-2xl max-h-[92dvh] overflow-y-auto border-4 ${locked && !handoffError ? "[&>button:last-child]:hidden" : ""}`}
        onEscapeKeyDown={e => { if (locked && !handoffError) e.preventDefault(); }}
        onPointerDownOutside={e => { if (locked && !handoffError) e.preventDefault(); }}
        onInteractOutside={e => { if (locked && !handoffError) e.preventDefault(); }}
        data-testid="dialog-local-update" data-state-update={state}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 text-3xl font-black"><Download className="size-8" />스마트 접수 업데이트</DialogTitle>
          <DialogDescription className="text-xl font-bold text-foreground">
            {progress.currentBuild ? <>현재 버전 <span className="num">{progress.currentBuild.slice(0, 8)}</span>{progress.availableBuild && progress.availableBuild !== progress.currentBuild ? <> → 새 버전 <span className="num">{progress.availableBuild.slice(0, 8)}</span></> : null}</> : "버튼 한 번으로 확인부터 재시작까지 진행합니다."}
          </DialogDescription>
        </DialogHeader>

        <section role="status" aria-live="polite" className={`rounded-xl border-4 p-5 ${tone.box} ${tone.text}`} data-testid="text-update-message">
          <p className="flex items-center gap-3 text-3xl font-black leading-tight">
            {failed || state === "error" || handoffError ? <AlertCircle className="size-9 shrink-0" />
              : state === "complete" || state === "current" ? <CheckCircle2 className="size-9 shrink-0" />
              : state === "local-required" ? <MonitorSmartphone className="size-9 shrink-0" />
              : <RefreshCw className={`size-9 shrink-0 ${locked ? "animate-spin" : ""}`} />}
            {headline}
          </p>
          <p className="mt-3 text-2xl font-bold leading-relaxed">{message}</p>
        </section>

        {!failed && state !== "local-required" && state !== "current" && <div className="space-y-3">
          <div>
            <div className="flex items-baseline justify-between text-xl font-black"><span>전체 진행</span><span className="num text-3xl">{overall}%</span></div>
            <div role="progressbar" aria-label="전체 업데이트 진행" aria-valuemin={0} aria-valuemax={100} aria-valuenow={overall} className="mt-1 h-6 overflow-hidden rounded-full border-2 border-slate-700 bg-slate-100">
              <div className="h-full bg-blue-800 transition-[width] duration-300" style={{ width: `${overall}%` }} />
            </div>
          </div>
          {hasBytes && <div data-testid="text-update-progress">
            <div className="flex items-baseline justify-between text-xl font-black"><span>내려받기</span><span className="num text-3xl">{dlPercent}%</span></div>
            <div role="progressbar" aria-label="새 프로그램 내려받기" aria-valuemin={0} aria-valuemax={100} aria-valuenow={dlPercent} className="mt-1 h-6 overflow-hidden rounded-full border-2 border-emerald-800 bg-emerald-50">
              <div className="h-full bg-emerald-700 transition-[width] duration-300" style={{ width: `${dlPercent}%` }} />
            </div>
            <p className="mt-1 text-lg font-bold num">{mb(progress.downloadedBytes)} MB / {mb(progress.totalBytes as number)} MB</p>
          </div>}
        </div>}

        {state !== "local-required" && <ol className="space-y-2" aria-label="업데이트 진행 단계">
          {steps.map(step => {
            const s = failed && step.state === "running" ? "error" : step.state;
            const Icon = s === "done" ? CheckCircle2 : s === "running" ? RefreshCw : s === "error" ? AlertCircle : s === "skipped" ? MinusCircle : Circle;
            const cls = s === "running" ? "border-blue-800 bg-blue-50 text-blue-950" : s === "done" ? "border-emerald-700 bg-emerald-50 text-emerald-950" : s === "error" ? "border-red-700 bg-red-50 text-red-900" : "border-slate-300 bg-card text-slate-700";
            return <li key={step.number} className={`grid grid-cols-[44px_1fr_auto] items-center gap-3 rounded-lg border-2 p-3 ${cls}`} data-testid={`update-step-${step.number}`} data-state={s}>
              <span className="num grid size-11 place-items-center rounded-md bg-white/70 border border-current text-2xl font-black">{step.number}</span>
              <span className="text-xl font-black">{koreanSystemMessage(step.title, TITLES[step.number - 1] ?? "업데이트 확인")}</span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-lg font-black"><Icon aria-hidden="true" className={`size-6 ${s === "running" ? "animate-spin" : ""}`} />{LABELS[s] ?? "확인 필요"}</span>
            </li>;
          })}
        </ol>}

        {locked && !failed && !handoffError && <div className="rounded-xl border-4 border-orange-700 bg-orange-50 p-4 text-orange-950" data-testid="text-update-restart">
          <p className="text-2xl font-black">프로그램이 잠시 꺼졌다가 다시 켜집니다</p>
          <p className="mt-1 text-xl font-bold leading-relaxed">교체가 끝나면 자동으로 다시 실행되어 원래 화면으로 돌아옵니다. 그동안 컴퓨터를 끄지 말고 기다려 주세요. 촬영 버튼(F7·F9)은 잠시 멈춥니다.</p>
        </div>}

        {state === "ready" && !failed && !handoffError && <div className="rounded-xl border-4 border-emerald-700 bg-emerald-50 p-4 text-emerald-950" data-testid="text-update-manual-ready">
          <p className="text-2xl font-black">새 버전 파일 준비 완료 · 수동 실행 안내</p>
          <p className="mt-1 text-xl font-bold leading-relaxed">이 창을 닫고 프로그램을 종료한 뒤, 내려받은 파일의 압축을 새 폴더에 풀어 K99-V3-Verification.exe를 직접 실행해 주세요.</p>
          {progress.filePath && <p className="mt-2 rounded-lg border border-emerald-800 bg-white px-3 py-2 font-mono text-base font-bold break-all text-slate-900" data-testid="text-update-filepath">{progress.filePath}</p>}
        </div>}

        <p className="flex gap-2 rounded-lg border-2 border-slate-700 bg-slate-50 p-3 text-lg font-black text-slate-900" data-testid="text-update-data-safe">
          <ShieldCheck className="size-7 shrink-0" />{DATA_NOTICE}
        </p>

        <div className="flex flex-wrap gap-3">
          {(failed || state === "error" || handoffError || state === "unconfigured") && <button type="button" className="chip !h-16 !px-6 !text-2xl font-black !border-2 !border-blue-900 !bg-blue-800 !text-white" onClick={retryInside} data-testid="button-retry-update">
            <RefreshCw className="mr-2 inline size-7" />다시 시도
          </button>}
          {(!locked || handoffError) && <button type="button" className="chip !h-16 !px-6 !text-2xl font-black !border-2 !border-slate-700 ml-auto" onClick={() => close(false)} data-testid="button-close-update">
            {state === "complete" ? "확인" : "닫기"}
          </button>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

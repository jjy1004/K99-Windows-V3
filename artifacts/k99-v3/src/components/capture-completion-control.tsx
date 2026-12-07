import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";
import { getGetWorkspaceQueryKey, useGetCaptureCompletion, type Order, type Workspace } from "@workspace/api-client-react";
import { finishCaptureIntake } from "@/lib/capture-completion";
import { errMsg } from "@/lib/k99";

export function CaptureCompletionControl({ order, canFinish, setFinishing, onComplete }: {
  order: Order; canFinish: () => boolean; setFinishing: (busy: boolean) => void; onComplete: (order: Order) => void;
}) {
  const query = useGetCaptureCompletion(order.id, { query: { refetchInterval: 2000, retry: false } });
  const qc = useQueryClient();
  const latest = useRef({ order, canFinish, setFinishing, onComplete });
  latest.current = { order, canFinish, setFinishing, onComplete };
  const lock = useRef(false), completed = useRef(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const finish = useCallback(async () => {
    if (lock.current || completed.current) return;
    if (!latest.current.canFinish()) {
      setError("사진·소재·색상 저장이 끝난 뒤 접수 완료를 눌러 주세요. 진행 중인 저장은 그대로 유지됩니다.");
      return;
    }
    lock.current = true; setBusy(true); setError(""); latest.current.setFinishing(true);
    try {
      const result = await finishCaptureIntake(order.id, "button", latest.current.order);
      if (!result) return;
      completed.current = true;
      qc.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? { ...old,
        orders: old.orders.map(candidate => candidate.id === result.id ? result : candidate),
      } : old);
      void qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
      latest.current.onComplete(result);
    } catch (e) {
      setError(`${errMsg(e)} · 사진·라벨 발행 기록은 유지됩니다. 재인쇄하지 말고 접수 완료만 다시 시도해 주세요.`);
      void qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
    } finally {
      lock.current = false; setBusy(false); latest.current.setFinishing(false);
    }
  }, [order.id, qc]);
  return <section className="k99-capture-completion contents" aria-label="촬영 접수 완료">
    <button type="button" disabled={busy || !canFinish()} onClick={() => void finish()}
      className="inline-flex min-h-16 items-center justify-center gap-2 rounded-lg border-[3px] border-white bg-emerald-200 px-3 py-3 text-2xl font-extrabold text-emerald-950 shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300 disabled:opacity-60"
      data-testid="button-complete-capture">
      {busy ? <Loader2 aria-hidden="true" className="h-9 w-9 animate-spin" /> : <CheckCircle2 aria-hidden="true" className="h-9 w-9" />}
      {busy ? "접수 완료 처리 중" : error ? "접수 완료 다시 시도" : "접수 완료"}
    </button>
    <p className="k99-studio-completion-message text-base font-semibold" data-testid="capture-completion-progress">라벨 발행 확인 {query.data?.issuedItems ?? 0} / {query.data?.totalItems ?? order.items.length}품목
      <span className="block text-lg font-bold">「접수 완료」를 눌러야 검수로 이동합니다. 촬영·라벨 발행만으로 넘어가지 않습니다.</span>
    </p>
    {query.isError && <p className="k99-studio-completion-message" role="status">발행 상태 조회 실패 · 자동 확정하지 않았습니다. 연결을 확인해 주세요.</p>}
    {error && <p role="alert" className="k99-studio-completion-message w-full rounded border-2 border-amber-300 bg-amber-100 p-2 text-amber-950" data-testid="capture-completion-error">{error}</p>}
  </section>;
}

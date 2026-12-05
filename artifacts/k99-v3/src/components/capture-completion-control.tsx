import { useCallback, useEffect, useRef, useState } from "react";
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
  const lock = useRef(false), completed = useRef(false), attempted = useRef("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const finish = useCallback(async (source: "button" | "all-tags") => {
    if (lock.current || completed.current) return;
    if (!latest.current.canFinish()) {
      if (source === "button") setError("사진·소재·색상 저장이 끝난 뒤 접수 완료를 눌러 주세요. 진행 중인 저장은 그대로 유지됩니다.");
      return;
    }
    lock.current = true; setBusy(true); setError(""); latest.current.setFinishing(true);
    try {
      const result = await finishCaptureIntake(order.id, source, source === "button" ? latest.current.order : undefined);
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
  useEffect(() => {
    const status = query.data;
    if (!status || !latest.current.canFinish() || (!status.allIssued && status.order.status === "draft" && order.status === "draft")) return;
    const key = `${status.orderStamp}:${status.order.status}:${order.status}`;
    if (attempted.current === key) return;
    attempted.current = key;
    void finish("all-tags");
  }, [query.data, query.dataUpdatedAt, order.status, finish]);
  return <section className="flex flex-wrap items-center gap-3 border-b border-white/20 bg-emerald-950 px-4 py-3" aria-label="촬영 접수 완료">
    <button type="button" disabled={busy || !canFinish()} onClick={() => void finish("button")}
      className="inline-flex items-center justify-center gap-2 rounded-md border-2 border-white bg-emerald-200 px-5 py-3 text-xl font-bold text-emerald-950 disabled:opacity-60"
      data-testid="button-complete-capture">
      {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <CheckCircle2 className="h-6 w-6" />}
      {busy ? "접수 완료 처리 중" : error ? "접수 완료 다시 시도" : "접수 완료"}
    </button>
    <p className="font-semibold" data-testid="capture-completion-progress">라벨 발행 확인 {query.data?.issuedItems ?? 0} / {query.data?.totalItems ?? order.items.length}품목
      <span className="block text-sm">Windows 대기열 전달 성공 기준 · 전량 발행 또는 버튼 클릭 시 세탁 검수로 이동</span>
    </p>
    {query.isError && <p role="status">발행 상태 조회 실패 · 자동 확정하지 않았습니다. 연결을 확인해 주세요.</p>}
    {error && <p role="alert" className="w-full rounded border-2 border-amber-300 bg-amber-100 p-2 text-amber-950" data-testid="capture-completion-error">{error}</p>}
  </section>;
}

import { useGetMessageHistory, type Order } from "@workspace/api-client-react";
import { elapsedDays, messageTitle } from "@workspace/k99-core/policies";
import { MessageHistoryList } from "./message-history";
import { useMessageTemplates } from "@/hooks/use-message-templates";
import { won } from "@/lib/k99";

export function TodayTasks({ orders, onOpen }: { orders: Order[]; onOpen: (id: string) => void }) {
  const { settings } = useMessageTemplates({});
  const history = useGetMessageHistory({ query: { refetchInterval: 10000 } });
  const ready = orders.filter(o => o.status === "ready" && !o.archivedAt && !o.inspectionErrorAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  return <div className="space-y-3">
    <p className="rounded border p-3 text-sm">완성 후 아직 수거하지 않은 고객의 안내 검토 목록입니다. 경과 일수는 접수일 기준이며, 완료일 기준의 출고 기간 필터와 다릅니다. 추천 구분을 참고하고 실제 발송 이력을 확인한 뒤 결정하세요. 자동 발송·보관료 청구는 하지 않습니다.</p>
    {history.isError && <button className="chip" onClick={() => void history.refetch()}>발송 이력 조회 실패 · 다시 시도</button>}
    {ready.length === 0 && <p className="p-5">미출고 안내 대상이 없습니다.</p>}
    <div className="grid items-start gap-3 lg:grid-cols-2 xl:grid-cols-3">{ready.map(o => {
      const days = elapsedDays(o.createdAt);
      const kind = days >= 16 ? "storage16" : days >= 12 ? "storage12" : days >= 7 ? "storage7" : o.delivery ? "deliveryPlan" : "collection";
      const rows = (history.data ?? []).filter(r => r.orderId === o.id);
      const sentToday = rows.some(r => r.kind === kind && new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date(r.at)) === today);
      return <article key={o.id} className="sector p-4 space-y-2" data-testid={`task-card-${o.id}`}>
        <h3 className="font-semibold">{o.customerName} · 미출고 안내</h3>
        <p className="num text-sm">{o.customerPhone}</p><p className="text-xs">접수 {new Date(o.createdAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })} · {days < 0 ? "날짜 확인" : `${days}일 경과`} · {won(o.total)}</p>
        <p className="rounded bg-accent p-2 text-xs">오늘 검토할 구분: <b>{messageTitle(settings, kind)}</b>{days > 16 && " · 장기 미수거 재안내 여부 검토"}{sentToday && " · 오늘 완료 확인 기록 있음"}</p>
        <button className="chip" onClick={() => onOpen(o.id)}>고객 상세 · 안내 작성</button>
        <h4 className="text-xs font-semibold">해당 접수의 발송 완료 확인 이력</h4>
        {history.isLoading ? <p className="text-xs">발송 이력 조회 중…</p> : history.isError ? <p className="text-xs text-destructive">이력을 확인할 수 없습니다. 미발송으로 판단하지 마세요.</p> : <MessageHistoryList rows={rows} />}
      </article>;
    })}</div>
  </div>;
}

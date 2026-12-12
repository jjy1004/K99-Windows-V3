import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { isRecentDelivery } from "@workspace/k99-core/policies";
import { getGetWorkspaceQueryKey, useRestoreDelivery, type Order, type Workspace } from "@workspace/api-client-react";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { LoadState, PageTitle } from "@/components/shell";
import { BackButton, GridToolbar, OrderGrid, OrderGridCard, PAGE_SIZE, Pager, matchOrder, sortOrders, type SortKey } from "@/components/order-grid";
import { manualTagHeaderLabel } from "@/components/manual-tag-numbers";
import { useAppBack, usePageState, useScrollRestore } from "@/hooks/use-k99-nav";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/k99";

const validTime = (iso?: string) => !!iso && Number.isFinite(Date.parse(iso));

function krDateTime(iso?: string) {
  if (!validTime(iso)) return "-";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso!));
}

function sortRecent(list: Order[], sort: SortKey) {
  if (sort === "name") return sortOrders(list, "name");
  return [...list].sort((a, b) => Date.parse(b.deliveredAt!) - Date.parse(a.deliveredAt!) || b.createdAt.localeCompare(a.createdAt));
}

export default function RecentDeliveriesPage() {
  const q = useWorkspace(), back = useAppBack(), refresh = useRefresh(), qc = useQueryClient(), { toast } = useToast();
  const restore = useRestoreDelivery();
  const restoreRef = useRef(restore.mutateAsync);
  restoreRef.current = restore.mutateAsync;
  const lock = useRef(new Set<string>());
  const [busy, setBusy] = useState<string[]>([]);
  const [restored, setRestored] = useState<Order | null>(null);
  const [st, patch] = usePageState<{ sort: SortKey; search: string; page: number }>("recent-deliveries", { sort: "date", search: "", page: 0 });
  const searched = useRef(JSON.stringify([st.search, st.sort]));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => { clearInterval(timer); window.removeEventListener("focus", tick); };
  }, []);
  useScrollRestore("recent-deliveries", !!q.data);

  const { list, excluded } = useMemo(() => {
    const delivered = (q.data?.orders ?? []).filter(o => o.status === "delivered" && !o.archivedAt && !o.inspectionErrorAt);
    const timed = delivered.filter(o => validTime(o.deliveredAt) && !!o.deliveryEventId);
    return { list: timed.filter(o => isRecentDelivery(o.deliveredAt, now)), excluded: delivered.length - timed.length };
  }, [q.data, now]);
  const sorted = useMemo(() => sortRecent(list, st.sort), [list, st.sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(st.page, pages - 1);

  useEffect(() => {
    const signature = JSON.stringify([st.search, st.sort]);
    if (searched.current === signature) return;
    searched.current = signature;
    if (!st.search.trim()) return;
    const i = sorted.findIndex(o => matchOrder(o, st.search));
    if (i >= 0) patch({ page: Math.floor(i / PAGE_SIZE) });
  }, [st.search, st.sort, sorted, patch]);
  useEffect(() => { if (q.data && st.page > pages - 1) patch({ page: pages - 1 }); }, [q.data, pages, st.page, patch]);

  const doRestore = useCallback(async (o: Order) => {
    if (lock.current.has(o.id) || !o.deliveredAt || !o.deliveryEventId) return;
    if (!window.confirm(`${o.customerName} 고객 ${o.number} 건을 완성 출고 대기로 복구할까요?\n출고 처리만 취소되며 장부·정액권·완성일·사진은 그대로 유지됩니다.`)) return;
    if (lock.current.has(o.id)) return;
    lock.current.add(o.id);
    setBusy(b => [...b, o.id]);
    let saved: Order | null = null;
    try {
      saved = await restoreRef.current({ id: o.id, data: { expectedDeliveredAt: o.deliveredAt, expectedEventId: o.deliveryEventId } });
    } catch (e) {
      toast({ variant: "destructive", title: "출고 복구 실패", description: errMsg(e) });
    }
    if (saved) {
      const next = saved;
      qc.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? { ...old, orders: old.orders.map(x => x.id === next.id ? next : x) } : old);
      setRestored(next);
      toast({ title: "완성 출고 대기로 복구했습니다", description: `${next.customerName} · ${next.number}` });
    }
    try { await refresh(); } catch { /* 저장 결과와 무관한 새로고침 실패 — 주기 갱신이 재시도 */ }
    lock.current.delete(o.id);
    setBusy(b => b.filter(x => x !== o.id));
  }, [qc, refresh, toast]);

  if (q.isLoading) return <LoadState />;
  if (q.isError || !q.data) return <LoadState error onRetry={() => q.refetch()} />;

  return <div>
    <div className="flex flex-wrap items-start gap-3">
      <BackButton onClick={back} testId="button-recent-deliveries-back" />
      <div className="flex-1 min-w-0"><PageTitle title="2일 출고 · 출고 복구" sub="한국 날짜 기준 오늘·어제 출고한 세탁물입니다. 잘못 출고한 카드를 눌러 확인하면 완성 출고 대기로 되돌립니다." /></div>
      <Link href="/delivery" className="chip inline-flex items-center" data-testid="link-delivery-ready">완성 대기 보기</Link>
    </div>
    <div className="kg-tabs mb-3"><button className="chip" data-on="true" data-testid="tab-recent-deliveries">2일 출고 <span className="num">{list.length}</span></button></div>
    {restored && <p className="mb-3 text-sm" data-testid="text-restored-notice">
      <strong>{restored.customerName} · {restored.number}</strong> 건을 완성 출고 대기로 복구했습니다. 이 목록에서 빠졌으며 <Link href={`/delivery?focus=${encodeURIComponent(restored.id)}`} className="underline" data-testid="link-restored-delivery">완성 대기에서 확인</Link>할 수 있습니다. 완성일이 30일 이상 지난 건은 완성 화면의 해당 보관기간 필터에 표시됩니다.
    </p>}
    {excluded > 0 && <p className="mb-3 text-sm text-muted-foreground" data-testid="text-excluded-count">
      출고 시각 기록이 없어 이틀 이내인지 확인할 수 없는 이전 출고 <span className="num">{excluded}</span>건은 제외했습니다. <Link href="/delivery?view=history" className="underline" data-testid="link-delivery-history">출고 이력</Link>에서 확인하세요.
    </p>}
    <GridToolbar idPrefix="recent-deliveries" search={st.search} onSearch={v => patch({ search: v })} sort={st.sort} onSort={s => patch({ sort: s, page: 0 })} />
    <OrderGrid orders={sorted} page={page} emptyText="오늘·어제 출고한 세탁물이 없습니다."
      render={o => {
        const b = busy.includes(o.id);
        return <OrderGridCard order={o} flash={matchOrder(o, st.search)} busy={b} onOpen={() => { void doRestore(o); }} openLabel={`${o.customerName} 고객 ${manualTagHeaderLabel(o) ?? o.number} 출고 복구 확인`}
          sub={<>출고 <span className="num">{krDateTime(o.deliveredAt)}</span></>}
          actions={<span className="text-xs text-muted-foreground" data-testid={`text-restore-hint-${o.id}`}>{b ? "복구 중" : "카드를 눌러 복구"}</span>} />;
      }} />
    <Pager idPrefix="recent-deliveries" page={page} total={sorted.length} onPage={p => { patch({ page: p }); window.scrollTo(0, 0); }} />
  </div>;
}

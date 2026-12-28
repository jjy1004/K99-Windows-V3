import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCheck, TriangleAlert, Archive, PackageCheck } from "lucide-react";
import { isArchiveExpired } from "@workspace/k99-core/policies";
import { useLocation, useSearch } from "wouter";
import type { Order } from "@workspace/api-client-react";
import { useWorkspace } from "@/hooks/use-k99";
import { LoadState, PageTitle } from "@/components/shell";
import { CustomerOrderDialog } from "@/components/customer-order-dialog";
import { BackButton, GridToolbar, OrderGrid, OrderGridCard, PAGE_SIZE, Pager, matchOrder, sortOrders, type SortKey } from "@/components/order-grid";
import { useAppBack, usePageState, useScrollRestore } from "@/hooks/use-k99-nav";
import { useCardMutation } from "@/hooks/use-card-mutation";
import { useSearchHighlight } from "@/hooks/use-search-highlight";
import { STATUS_LABEL } from "@/lib/k99";

type Tab = "active" | "error" | "archive";
const TABS: { id: Tab; label: string; I: typeof ClipboardCheck; tone: string }[] = [
  { id: "active", label: "검수 대기", I: ClipboardCheck, tone: "text-emerald-800" },
  { id: "error", label: "오류보관함", I: TriangleAlert, tone: "text-amber-900" },
  { id: "archive", label: "삭제보관함", I: Archive, tone: "text-rose-800" },
];

export default function InspectionPage() {
  const q = useWorkspace();
  const [, setLocation] = useLocation();
  const back = useAppBack();
  const { run, isBusy } = useCardMutation();
  const [st, patch] = usePageState<{ tab: Tab; sort: SortKey; search: string; page: number }>("inspection", { tab: "active", sort: "date", search: "", page: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const highlight = useSearchHighlight("inspection", st.search);
  const [archiveNow, setArchiveNow] = useState(Date.now);
  const query = useSearch(), focused = useRef("");
  useEffect(() => {
    if (st.tab !== "archive") return;
    const tick = () => setArchiveNow(Date.now());
    tick();
    const timer = setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => { clearInterval(timer); window.removeEventListener("focus", tick); };
  }, [st.tab]);
  const searched = useRef(JSON.stringify([st.search, st.sort, st.tab]));
  useScrollRestore("inspection", !!q.data);

  const lists = useMemo(() => {
    const o = q.data?.orders ?? [];
    return {
      active: o.filter(x => (x.status === "received" || x.status === "washing") && !x.archivedAt && !x.inspectionErrorAt),
      error: o.filter(x => x.inspectionErrorAt && !x.archivedAt),
      archive: o.filter(x => x.archivedAt && !isArchiveExpired(x.archivedAt, archiveNow) && x.status !== "delivered" && x.status !== "ready"),
    };
  }, [q.data, archiveNow]);
  const sorted = useMemo(() => sortOrders(lists[st.tab], st.sort), [lists, st.tab, st.sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  // 검색 시 첫 일치 카드 페이지로 이동
  useEffect(() => {
    const signature = JSON.stringify([st.search, st.sort, st.tab]);
    if (searched.current === signature) return;
    searched.current = signature;
    if (!st.search.trim()) return;
    const i = sorted.findIndex(o => matchOrder(o, st.search));
    if (i >= 0) patch({ page: Math.floor(i / PAGE_SIZE) });
  }, [st.search, st.sort, st.tab, sorted, patch]);
  useEffect(() => { if (q.data && st.page > pages - 1) patch({ page: pages - 1 }); }, [q.data, pages, st.page, patch]);
  useEffect(() => {
    const id = new URLSearchParams(query).get("focus");
    if (!id) { focused.current = ""; return; }
    if (!q.data || focused.current === id) return;
    focused.current = id;
    const nextTab: Tab = lists.active.some(o => o.id === id) ? "active"
      : lists.error.some(o => o.id === id) ? "error"
      : lists.archive.some(o => o.id === id) ? "archive" : st.tab;
    const index = sortOrders(lists[nextTab], st.sort).findIndex(o => o.id === id);
    if (index >= 0) patch({ tab: nextTab, search: "", page: Math.floor(index / PAGE_SIZE) });
    if (q.data.orders.some(o => o.id === id)) setSelected(id);
    const url = new URL(window.location.href);
    url.searchParams.delete("focus");
    url.searchParams.delete("scannedItem");
    window.history.replaceState(window.history.state, "", url);
  }, [query, q.data, lists, st.tab, st.sort, patch]);

  if (q.isLoading) return <LoadState />;
  if (q.isError || !q.data) return <LoadState error onRetry={() => q.refetch()} />;

  const del = (o: Order) => { if (window.confirm(`${o.customerName} 고객 ${o.number} 건을 삭제보관함으로 옮길까요?\n장부·사진·정액권은 삭제되지 않습니다.`)) run(o, { archived: true }, "삭제보관함으로 이동", "삭제하지 못했습니다"); };
  const toDelivery = async (o: Order) => { const r = await run(o, { status: "ready" }, "완성 · 출고 화면으로", "완성 처리 실패"); if (r) setLocation(`/delivery?focus=${encodeURIComponent(r.id)}`); };

  const actions = (o: Order) => {
    const b = isBusy(o.id);
    if (st.tab === "archive") return <button className="kg-act kg-act-blue" disabled={b} onClick={() => run(o, { archived: false }, "삭제 복원", "복원 실패")} data-testid={`button-restore-archive-${o.id}`}>{b ? "처리 중" : "복원"}</button>;
    if (st.tab === "error") return <button className="kg-act kg-act-blue" disabled={b} onClick={() => run(o, { inspectionError: false }, "오류 복원", "복원 실패")} data-testid={`button-restore-error-${o.id}`}>{b ? "처리 중" : "오류 복원"}</button>;
    return <button className="kg-act kg-act-primary inline-flex !flex-row items-center justify-center gap-1 !whitespace-nowrap" disabled={b} onClick={() => toDelivery(o)} title="완성 처리 후 완성 의류·출고로 이동합니다." data-testid={`button-to-delivery-${o.id}`}><PackageCheck aria-hidden="true" className="w-4 h-4 shrink-0" />{b ? "처리 중" : "완성·출고이동"}</button>;
  };

  return <div>
    <div className="flex flex-wrap items-start gap-3">
      <BackButton onClick={back} testId="button-inspection-back" />
      <div className="flex-1 min-w-0"><PageTitle title="세탁검수 · 완성검수" sub="접수·세탁 중 세탁물을 한 화면 8×4로 확인합니다. 카드를 누르면 고객 상세와 검수 메시지가 열립니다." /></div>
    </div>
    <div className="kg-tabs mb-3">{TABS.map(t => <button key={t.id} className="chip inline-flex items-center gap-1.5" data-on={st.tab === t.id} onClick={() => patch({ tab: t.id, page: 0 })} data-testid={`tab-inspection-${t.id}`}><t.I aria-hidden="true" className={`w-4 h-4 shrink-0 ${st.tab === t.id ? "" : t.tone}`} />{t.label} <span className="num">{lists[t.id].length}</span></button>)}</div>
    <GridToolbar idPrefix="inspection" search={st.search} onSearch={v => patch({ search: v })} sort={st.sort} onSort={s => patch({ sort: s, page: 0 })} />
    <OrderGrid orders={sorted} page={Math.min(st.page, pages - 1)} emptyText={st.tab === "active" ? "검수할 세탁물이 없습니다." : st.tab === "error" ? "오류보관함이 비어 있습니다." : "삭제보관함이 비어 있습니다."}
      render={o => <OrderGridCard order={o} paymentColors emphasize flash={false} highlight={highlight.isHit(o)} onPick={() => highlight.dismiss(o.id)} busy={isBusy(o.id)} onOpen={() => setSelected(o.id)} onDelete={st.tab !== "archive" ? () => del(o) : undefined}
        sub={<>{STATUS_LABEL[o.status]} · 사진 {o.photos.length}</>} actions={actions(o)} />} />
    <Pager idPrefix="inspection" page={Math.min(st.page, pages - 1)} total={sorted.length} onPage={p => { patch({ page: p }); window.scrollTo(0, 0); }} />
    {selected && <CustomerOrderDialog key={selected} orderId={selected} inspection allowPaymentChange onClose={() => { setSelected(null); focused.current = ""; }} />}
  </div>;
}

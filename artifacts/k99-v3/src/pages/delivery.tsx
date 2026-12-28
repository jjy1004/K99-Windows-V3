import { useEffect, useRef, useState } from "react";
import { FolderOpen, Images } from "lucide-react";
import { Link, useSearch } from "wouter";
import { AGE_BUCKETS, elapsedDays, isArchiveExpired } from "@workspace/k99-core/policies";
import { useOpenOrderPhotoFolder, type Order } from "@workspace/api-client-react";
import { useWorkspace } from "@/hooks/use-k99";
import { LoadState, PageTitle } from "@/components/shell";
import { CustomerOrderDialog } from "@/components/customer-order-dialog";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DeliveryMessageComposer } from "@/components/delivery-message-composer";
import { BackButton, GridToolbar, OrderGrid, OrderGridCard, PAGE_SIZE, Pager, matchOrder, sortOrders, type SortKey } from "@/components/order-grid";
import { photoSrc } from "@/components/photo-manager";
import { useAppBack, usePageState, useScrollRestore } from "@/hooks/use-k99-nav";
import { useCardMutation } from "@/hooks/use-card-mutation";
import { useSearchHighlight } from "@/hooks/use-search-highlight";
import { useToast } from "@/hooks/use-toast";
import { openCustomerComparison } from "@/lib/customer-display";
import { errMsg } from "@/lib/k99";

type View = "recent" | "history" | "archive";
type St = { view: View; sort: SortKey; search: string; page: number; bucket: string | null; bpage: number };

export default function DeliveryPage() {
  const q = useWorkspace(), { toast } = useToast(), back = useAppBack();
  const { run, isBusy } = useCardMutation();
  const folder = useOpenOrderPhotoFolder();
  const [folderBusy, setFolderBusy] = useState<string | null>(null);
  const [st, patch] = usePageState<St>("delivery", { view: "recent", sort: "date", search: "", page: 0, bucket: null, bpage: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const highlight = useSearchHighlight("delivery", st.search);
  const [message, setMessage] = useState<Order | null>(null);
  const [now, setNow] = useState(Date.now());
  const searched = useRef(JSON.stringify([st.search, st.sort, st.view, st.bucket]));
  const query = useSearch(), focused = useRef("");
  const [messageTitle, setMessageTitle] = useState("출고 안내");
  const historyOpened = useRef(false);
  useEffect(() => {
    if (new URLSearchParams(query).get("view") !== "history" || historyOpened.current) return;
    historyOpened.current = true;
    patch({ view: "history", bucket: null, page: 0, search: "" });
    const url = new URL(window.location.href);
    url.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", url);
  }, [query, patch]);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => { clearInterval(timer); window.removeEventListener("focus", tick); };
  }, []);
  useScrollRestore("delivery", !!q.data);

  const age = (o: Order) => elapsedDays(o.createdAt, o.readyAt, now);
  const inBucket = (o: Order, b: typeof AGE_BUCKETS[number]) => { const a = age(o); return a >= b.min && a <= b.max; };
  const orders = q.data?.orders ?? [];
  const ready = orders.filter(o => o.status === "ready" && !o.archivedAt && !o.inspectionErrorAt);
  const popup = AGE_BUCKETS.find(b => b.id === st.bucket);
  const base = st.view === "history" ? orders.filter(o => o.status === "delivered" && !o.archivedAt)
    : st.view === "archive" ? orders.filter(o => o.archivedAt && !isArchiveExpired(o.archivedAt, now) && (o.status === "ready" || o.status === "delivered"))
      : ready.filter(o => inBucket(o, AGE_BUCKETS[0]!));
  const main = sortOrders(base, st.sort);
  const pop = popup ? sortOrders(ready.filter(o => inBucket(o, popup)), st.sort) : [];
  useEffect(() => {
    const id = new URLSearchParams(query).get("focus");
    if (!id) { focused.current = ""; return; }
    if (!q.data || focused.current === id) return;
    focused.current = id;
    const target = ready.find(o => o.id === id);
    const delivered = orders.find(o => o.id === id && o.status === "delivered" && !o.archivedAt);
    if (target) {
      const bucket = AGE_BUCKETS.find(b => inBucket(target, b));
      if (!bucket || bucket.id === AGE_BUCKETS[0]!.id) {
        const index = sortOrders(ready.filter(o => inBucket(o, AGE_BUCKETS[0]!)), st.sort).findIndex(o => o.id === id);
        patch({ view: "recent", bucket: null, search: "", page: Math.max(0, Math.floor(index / PAGE_SIZE)) });
      } else {
        const index = sortOrders(ready.filter(o => inBucket(o, bucket)), st.sort).findIndex(o => o.id === id);
        patch({ view: "recent", bucket: bucket.id, search: "", bpage: Math.max(0, Math.floor(index / PAGE_SIZE)) });
      }
      setSelected(id);
    } else if (delivered) {
      const index = sortOrders(orders.filter(o => o.status === "delivered" && !o.archivedAt), st.sort).findIndex(o => o.id === id);
      patch({ view: "history", bucket: null, search: "", page: Math.max(0, Math.floor(index / PAGE_SIZE)) });
      setSelected(id);
    } else if (orders.some(o => o.id === id)) {
      setSelected(id);
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("focus");
    url.searchParams.delete("scannedItem");
    window.history.replaceState(window.history.state, "", url);
  }, [query, q.data, ready, orders, patch, st.sort]);

  useEffect(() => {
    const signature = JSON.stringify([st.search, st.sort, st.view, st.bucket]);
    if (searched.current === signature) return;
    searched.current = signature;
    if (!st.search.trim()) return;
    const list = popup ? pop : main, i = list.findIndex(o => matchOrder(o, st.search));
    if (i >= 0) patch(popup ? { bpage: Math.floor(i / PAGE_SIZE) } : { page: Math.floor(i / PAGE_SIZE) });
  }, [st.search, st.sort, st.view, st.bucket, main, pop, popup, patch]);

  if (q.isLoading) return <LoadState />;
  if (q.isError || !q.data) return <LoadState error onRetry={() => q.refetch()} />;
  const ws = q.data;

  const deliver = (o: Order) => { if (window.confirm(`${o.customerName} 고객의 ${o.number} 세탁물을 출고 완료로 확정할까요?\n확정하면 미출고 목록에서 빠집니다.`)) run(o, { status: "delivered" }, "출고 완료", "출고하지 못했습니다"); };
  const del = (o: Order) => { if (window.confirm(`${o.customerName} 고객 ${o.number} 건을 삭제보관함으로 옮길까요?\n장부·사진·정액권은 삭제되지 않습니다.`)) run(o, { archived: true }, "삭제보관함으로 이동", "삭제하지 못했습니다"); };
  const openFolder = async (o: Order) => {
    if (folderBusy) return;
    setFolderBusy(o.id);
    try {
      const r = await folder.mutateAsync({ id: o.id });
      const ok = r.state === "opened" || r.state === "prepared";
      toast({ variant: ok ? "default" : "destructive", title: ok ? "사진 폴더를 열었습니다" : r.state === "partial" ? "사진 폴더의 큰 창·전면 표시를 확인해 주세요" : r.state === "local-required" ? "매장 PC에서만 열 수 있습니다" : "사진 폴더를 열지 못했습니다", description: r.message });
    } catch (e) { toast({ variant: "destructive", title: "사진 폴더를 열지 못했습니다", description: errMsg(e) }); }
    finally { setFolderBusy(null); }
  };
  const openComparisonOnCustomerScreen = (o: Order) => {
    const savedComparisons = o.photos
      .filter(p => Boolean(p.comparisonDraft) && !p.quarantinedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(p => ({
        url: photoSrc(p.url),
        itemName: o.items.find(i => i.id === p.itemId)?.name ?? "",
        createdAt: p.createdAt,
      }));
    if (savedComparisons.length === 0) return;
    const ok = openCustomerComparison(savedComparisons, ws.settings.storeName?.trim() || "K99", {
      index: 0,
      title: "세탁 전후 비교 사진",
    });
    toast({
      variant: ok ? "default" : "destructive",
      title: ok ? "고객 전용 창에 세탁 전후 사진을 표시했습니다" : "고객 전용 창을 열지 못했습니다",
      description: ok
        ? savedComparisons.length > 1 ? `저장된 전후 비교 사진 ${savedComparisons.length}장을 고객 모니터 큰 화면으로 보냈습니다.` : "저장된 전후 비교 사진을 고객 모니터 큰 화면으로 보냈습니다."
        : "브라우저 팝업 차단을 허용한 뒤 다시 눌러 주세요.",
    });
  };
  const card = (o: Order) => {
    const b = isBusy(o.id), archived = !!o.archivedAt;
    const comparisonCount = o.photos.filter(p => Boolean(p.comparisonDraft) && !p.quarantinedAt).length;
    return <OrderGridCard order={o} paymentColors emphasize subFullWidth flash={false} highlight={highlight.isHit(o)} onPick={() => highlight.dismiss(o.id)} busy={b} onOpen={() => setSelected(o.id)} onDelete={archived ? undefined : () => del(o)}
      sub={<span className="flex min-w-0 items-center justify-between gap-1 whitespace-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <span className="truncate" title={o.status === "delivered" ? "출고 완료" : `보관 ${age(o)}일 · ${o.readyAt ? "완성일" : "접수일"} 기준`}>{o.status === "delivered" ? "출고 완료" : <>보관 <span className="num">{age(o)}</span>일 · {o.readyAt ? "완성일" : "접수일"} 기준</>}</span>
        <strong className="num shrink-0" title="총 세탁비" aria-label={`총 세탁비 ${o.total.toLocaleString("ko-KR")}원`} data-testid={`card-total-${o.id}`}>총 {o.total.toLocaleString("ko-KR")}원</strong>
      </span>}
      actions={archived ? <button className="kg-act kg-act-blue" disabled={b} onClick={() => run(o, { archived: false }, "삭제 복원", "복원 실패")} data-testid={`button-restore-${o.id}`}>복원</button> : <div className={`k99-delivery-actions flex-wrap min-w-0 ${comparisonCount > 0 ? "k99-delivery-actions-3" : ""}`} data-testid={`delivery-actions-${o.id}`}>
        {o.status === "ready" && <button className="kg-act kg-act-primary min-w-0" disabled={b} onClick={() => deliver(o)} data-testid={`button-deliver-${o.id}`}>{b ? "처리 중" : "출고완료"}</button>}
        {comparisonCount > 0 && <button className="kg-act kg-act-blue inline-flex !flex-row items-center justify-center gap-1 !whitespace-nowrap min-w-0" onClick={() => openComparisonOnCustomerScreen(o)} title="세탁 전후 사진" data-testid={`button-comparison-display-${o.id}`}><Images aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />전후</button>}
        <button className="kg-act inline-flex !flex-row items-center justify-center gap-1 !whitespace-nowrap min-w-0" disabled={folderBusy === o.id} onClick={() => openFolder(o)} title="사진 폴더 열기" data-testid={`button-folder-${o.id}`}><FolderOpen aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-amber-900" />{folderBusy === o.id ? "여는 중" : "사진"}</button>
      </div>} />;
  };
  const mainPages = Math.max(1, Math.ceil(main.length / PAGE_SIZE)), popPages = Math.max(1, Math.ceil(pop.length / PAGE_SIZE));
  const VIEWS: { id: View; label: string; n: number }[] = [
    { id: "recent", label: "30일 미만 미출고", n: ready.filter(o => inBucket(o, AGE_BUCKETS[0]!)).length },
    { id: "history", label: "출고 이력", n: orders.filter(o => o.status === "delivered" && !o.archivedAt).length },
    { id: "archive", label: "삭제보관함", n: orders.filter(o => o.archivedAt && !isArchiveExpired(o.archivedAt, now) && (o.status === "ready" || o.status === "delivered")).length },
  ];

  return <div className="k99-delivery-page">
    <div className="flex flex-wrap items-start gap-3">
      <BackButton onClick={back} testId="button-delivery-back" />
      <div className="flex-1 min-w-0"><PageTitle title="완성 의류·출고" sub="선불 녹색 · 후불 붉은색 · 배달 노란색. 보관 기간은 한국 날짜 기준으로 자동 갱신합니다." /></div>
      <Link href="/management" className="chip inline-flex items-center">통합관리센터</Link>
    </div>
    <div className="mb-4 grid gap-2 grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
      {AGE_BUCKETS.slice(1).map(b => <button className="kg-bucket" key={b.id} onClick={() => patch({ bucket: b.id, bpage: 0 })} data-testid={`button-age-${b.id}`}>
        <span className="block text-[13px] font-semibold">{b.label}</span><strong className="num text-2xl">{ready.filter(o => inBucket(o, b)).length}</strong><span className="ml-1 text-xs text-muted-foreground">건 · 열기</span></button>)}
    </div>
    <GridToolbar idPrefix="delivery" search={st.search} onSearch={v => patch({ search: v })} sort={st.sort} onSort={s => patch({ sort: s, page: 0, bpage: 0 })}>
      <div className="kg-tabs ml-auto">{VIEWS.map(v => <button key={v.id} className="chip" data-on={st.view === v.id} onClick={() => patch({ view: v.id, page: 0 })} data-testid={`tab-delivery-${v.id}`}>{v.label} <span className="num">{v.n}</span></button>)}</div>
    </GridToolbar>
    <OrderGrid orders={main} page={Math.min(st.page, mainPages - 1)} emptyText={st.view === "history" ? "출고 이력이 없습니다." : st.view === "archive" ? "삭제보관함이 비어 있습니다." : "30일 미만 미출고 의류가 없습니다."} render={card} />
    <Pager idPrefix="delivery" page={Math.min(st.page, mainPages - 1)} total={main.length} onPage={p => { patch({ page: p }); window.scrollTo(0, 0); }} />
    <Dialog open={!!popup} onOpenChange={open => { if (!open) patch({ bucket: null }); }}>
      <DialogContent className="k99-delivery-page max-w-[min(96vw,1320px)] max-h-[90dvh] overflow-y-auto overflow-x-hidden">
        <div className="flex items-center gap-3"><BackButton onClick={() => patch({ bucket: null })} label="닫기" testId="button-bucket-back" /><DialogTitle>{popup?.label} 보관 의류</DialogTitle></div>
        <DialogDescription>미출고 건만 표시합니다. 데이터는 이동하거나 삭제하지 않습니다.</DialogDescription>
        <GridToolbar idPrefix="bucket" search={st.search} onSearch={v => patch({ search: v })} sort={st.sort} onSort={s => patch({ sort: s, bpage: 0 })} />
        <OrderGrid orders={pop} page={Math.min(st.bpage, popPages - 1)} emptyText="해당 기간의 미출고 의류가 없습니다." render={card} />
        <Pager idPrefix="bucket" page={Math.min(st.bpage, popPages - 1)} total={pop.length} onPage={p => patch({ bpage: p })} />
      </DialogContent>
    </Dialog>
    {selected && <CustomerOrderDialog key={selected} orderId={selected} allowPaymentChange onClose={() => { setSelected(null); focused.current = ""; }} />}
    <Dialog open={!!message} onOpenChange={v => { if (!v) setMessage(null); }}>
      <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center gap-3"><BackButton onClick={() => setMessage(null)} label="닫기" testId="button-message-back" /><DialogTitle>{messageTitle} · {message?.customerName}</DialogTitle></div>
        <DialogDescription>완성 수거 / 배달 / 장기 미수거·보관료 안내. 자동 전송·자동 부과는 하지 않습니다.</DialogDescription>
        {message && <DeliveryMessageComposer key={message.id} orderId={message.id} name={message.customerName} recipient={message.customerPhone} number={message.number} amount={message.total} createdAt={message.createdAt} onTitleChange={setMessageTitle} />}
      </DialogContent>
    </Dialog>
  </div>;
}

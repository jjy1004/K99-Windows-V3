import { useLayoutEffect, useMemo, useState } from "react";
import { ArrowLeft, FileSpreadsheet, BookOpen, ContactRound, PackageCheck, ListTodo, BarChart3, Users, Tags } from "lucide-react";
import { useUpdateOrder, type Order } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { useAppBack } from "@/hooks/use-k99-nav";
import { LoadState, PageTitle } from "@/components/shell";
import { CustomerOrderDialog } from "@/components/customer-order-dialog";
import { CatalogEditor } from "@/components/management/catalog-editor";
import { CustomerRegistry } from "@/components/management/customer-registry";
import { TodayTasks } from "@/components/management/today-tasks";
import { FinanceAnalysis } from "@/components/management/finance-analysis";
import { PAY_LABEL, STATUS_LABEL, STATUS_TONE, downloadCsv, downloadCustomerHistory, errMsg, fmtDate, fmtPhone, isToday, won } from "@/lib/k99";
import "./management-navigation.css";

const TABS = [
  { k: "today", l: "오늘 할 일", I: ListTodo, color: "#205b3e", background: "#e7f5eb" },
  { k: "out", l: "출고·미수 관리", I: PackageCheck, color: "#194f88", background: "#e7f0ff" },
  { k: "stats", l: "정산·매출 분석", I: BarChart3, color: "#805000", background: "#fff2cb" },
  { k: "customers", l: "고객 이력 관리", I: Users, color: "#633395", background: "#f2eaff" },
  { k: "prices", l: "세탁비 설정 수정", I: Tags, color: "#94412b", background: "#ffebe2" },
] as const;

export default function ManagementPage() {
  const q = useWorkspace();
  const { toast } = useToast();
  const refresh = useRefresh();
  const goBack = useAppBack();
  const update = useUpdateOrder();
  const [tab, setTab] = useState<(typeof TABS)[number]["k"] | "home">("home");
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const backButton = <ManagementBack onBack={() => { setSelectedOrder(null); setTab("home"); goBack(); }} />;
  const ws = q.data;
  const stats = useMemo(() => {
    if (!ws) return null;
    const byStatus: Record<string, number> = {};
    const byPay: Record<string, number> = {};
    ws.orders.forEach((o) => { byStatus[o.status] = (byStatus[o.status] ?? 0) + 1; if (!o.historyImport && o.status !== "draft") byPay[o.paymentMethod] = (byPay[o.paymentMethod] ?? 0) + o.total; });
    return { byStatus, byPay };
  }, [ws]);
  if (q.isLoading) return <div>{backButton}<LoadState /></div>;
  if (q.isError || !ws || !stats) return <div>{backButton}<LoadState error onRetry={() => q.refetch()} /></div>;

  const today = ws.orders.filter((o) => !o.historyImport && isToday(o.createdAt));
  const ready = ws.orders.filter((o) => o.status === "ready" && !o.archivedAt && !o.inspectionErrorAt);

  const deliver = (o: Order) =>
    update.mutate({ id: o.id, data: { status: "delivered" } }, {
      onSuccess: (r) => { refresh(); toast({ title: `${r.number} 출고 처리`, description: `${r.customerName} 고객` }); },
      onError: (e) => toast({ variant: "destructive", title: "출고 처리 실패", description: errMsg(e) }),
    });

  const exportCustomers = () => {
    downloadCsv(`고객목록_${new Date().toISOString().slice(0, 10)}.csv`, ["이름", "전화번호", "방문횟수", "정액권잔액", "최근방문", "메모"],
      ws.customers.map((c) => [c.name, c.phone, c.visits, c.balance, c.lastVisit, c.note]));
    toast({ title: "고객 CSV 내보내기", description: `${ws.customers.length}명 · 엑셀 호환 UTF-8` });
  };
  const exportOrders = () => {
    downloadCsv(`접수장부_${new Date().toISOString().slice(0, 10)}.csv`, ["접수번호", "일시", "고객", "전화", "상태", "결제", "품목", "수량", "합계", "메모"],
      ws.orders.map((o) => [o.number, o.createdAt, o.customerName, o.customerPhone, STATUS_LABEL[o.status], o.historyImport ? `${o.historyImport.paymentKnown ? PAY_LABEL[o.paymentMethod] : "결제 정보 없음"} · 조회용·정산 제외` : PAY_LABEL[o.paymentMethod], o.items.map((i) => i.name).join(" / "), o.items.reduce((s, i) => s + i.quantity, 0), o.total, o.note]));
    toast({ title: "접수 장부 CSV 내보내기", description: `${ws.orders.length}건` });
  };
  const exportHistory = async () => {
    setExporting(true);
    try {
      await downloadCustomerHistory(ws.customers, ws.orders);
      toast({ title: "고객 이력 엑셀 파일을 저장했습니다", description: "고객 목록과 품목별 전체 접수 이력을 두 시트로 담았습니다." });
    } catch (e) {
      toast({ variant: "destructive", title: "엑셀 파일 저장 실패", description: errMsg(e) });
    } finally { setExporting(false); }
  };

  const kpis = [
    { k: "오늘 접수", v: `${ws.summary.todayOrders}건` },
    { k: "오늘 품목", v: `${ws.summary.todayItems}점` },
    { k: "오늘 매출", v: won(ws.summary.todayRevenue) },
    { k: "가접수", v: `${ws.summary.draftCount}건` },
    { k: "출고 대기", v: `${ws.summary.readyCount}건` },
    { k: "미수 합계", v: won(ws.summary.unpaidTotal) },
  ];

  return (
    <div>
      {backButton}
      <PageTitle title={tab === "home" ? "통합관리센터" : TABS.find(t => t.k === tab)!.l} sub="기존 장부·접수 이력을 보존하며 작업·고객·가격을 관리합니다."
        right={<div className="flex gap-2">
          <button className="chip inline-flex items-center gap-1.5" disabled={exporting} onClick={() => void exportHistory()} data-testid="button-export-history"><FileSpreadsheet aria-hidden="true" className="w-4 h-4 shrink-0" />{exporting ? "파일 작성 중" : "고객 이력 엑셀"}</button>
          <button className="chip inline-flex items-center gap-1.5" onClick={exportOrders} data-testid="button-export-orders"><BookOpen aria-hidden="true" className="w-4 h-4 shrink-0" />장부 CSV</button>
          <button className="chip inline-flex items-center gap-1.5" data-on onClick={exportCustomers} data-testid="button-export-customers"><ContactRound aria-hidden="true" className="w-4 h-4 shrink-0" />고객 CSV</button>
        </div>} />
      <div className="grid grid-cols-2 md:grid-cols-6 gap-2 mb-4">
        {kpis.map((k, i) => (
          <div key={k.k} className="sector px-4 py-3 rise" style={{ ["--sec" as string]: "var(--brass)", animationDelay: `${i * 40}ms` }}>
            <div className="text-[11px] text-muted-foreground">{k.k}</div>
            <div className="num text-[18px] font-semibold mt-0.5" data-testid={`kpi-${i}`}>{k.v}</div>
          </div>
        ))}
      </div>
      <nav aria-label="통합관리센터 메뉴" className="k99-management-menu mb-4 overflow-x-auto pb-1" data-testid="management-menu">
        <div className="k99-management-tabs">
        {TABS.map((t) => (
          <button key={t.k} type="button" onClick={() => { setSelectedOrder(null); setTab(t.k); }} aria-pressed={tab === t.k} data-testid={`tab-${t.k}`}
            style={{ borderColor: t.color, backgroundColor: tab === t.k ? t.color : t.background, color: tab === t.k ? "#ffffff" : t.color }}
            className="rounded-xl border-2 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            <t.I aria-hidden="true" /><span>{t.l}</span>
          </button>
        ))}
        </div>
      </nav>
      <div className="sector p-0 overflow-hidden rise" key={tab} style={{ ["--sec" as string]: "var(--primary)" }}>
        {tab === "home" && <p className="p-5 text-sm text-muted-foreground">위의 다섯 메뉴에서 작업을 선택하세요. 뒤로 가기를 누르면 관리센터 진입 직전 화면으로 돌아갑니다.</p>}
        {tab === "today" && <div className="p-4 space-y-4"><TodayTasks orders={ws.orders} onOpen={setSelectedOrder} /><details><summary className="cursor-pointer text-sm font-semibold">오늘 접수 장부도 보기</summary><OrderTable orders={today} empty="오늘 접수된 세탁물이 없습니다." /></details></div>}
        {tab === "prices" && <div className="p-4"><CatalogEditor catalog={ws.catalog} /></div>}
        {tab === "out" && (ready.length === 0 ? <Empty t="출고 대기 중인 완성품이 없습니다." /> : (
          <table className="w-full text-[12.5px]">
            <thead className="bg-muted/60 text-[11px] text-muted-foreground"><tr><th className="text-left p-2.5 pl-5">접수번호</th><th className="text-left">고객</th><th className="text-left">품목</th><th className="text-right">금액</th><th className="text-left pl-4">결제</th><th /></tr></thead>
            <tbody>{ready.map((o) => (
              <tr key={o.id} className="border-t hover:bg-muted/30">
                <td className="p-2.5 pl-5 num">{o.number}</td><td>{o.customerName} <span className="num text-muted-foreground">{fmtPhone(o.customerPhone)}</span></td>
                <td className="truncate max-w-[260px]">{o.items.map((i) => i.name).join(", ")}</td><td className="text-right num">{won(o.total)}</td>
                <td className={`pl-4 ${!o.historyImport && o.paymentMethod === "unpaid" ? "text-destructive font-medium" : ""}`}>{o.historyImport ? "과거 이력 · 정산 제외" : PAY_LABEL[o.paymentMethod]}</td>
                <td className="text-right pr-4 whitespace-nowrap space-x-1.5">
                  <button className="chip" onClick={() => setSelectedOrder(o.id)} data-testid={`button-msg-${o.id}`}>고객 상세 · 안내</button>
                  <button className="chip inline-flex items-center gap-1" data-on onClick={() => deliver(o)} disabled={update.isPending} data-testid={`button-deliver-${o.id}`}><PackageCheck className="w-4 h-4" />출고</button>
                </td>
              </tr>))}</tbody>
          </table>))}
        {tab === "stats" && (
          <div className="p-4 space-y-4"><FinanceAnalysis orders={ws.orders} onOpen={setSelectedOrder} /><details><summary className="cursor-pointer text-sm">전체 기간 기존 집계도 보기</summary><div className="grid md:grid-cols-2 gap-6 p-5">
            <Bars title="상태별 건수" data={Object.entries(stats.byStatus).map(([k, v]) => ({ k: STATUS_LABEL[k] ?? "상태 확인 필요", v, label: `${v}건` }))} />
            <Bars title="결제수단별 금액 (가접수·엑셀 이력 제외)" data={Object.entries(stats.byPay).map(([k, v]) => ({ k: PAY_LABEL[k] ?? "결제 방식 확인 필요", v, label: won(v) }))} />
          </div></details></div>
        )}
        {tab === "customers" && <div className="p-4"><CustomerRegistry customers={ws.customers} orders={ws.orders} onOpenOrder={setSelectedOrder} /></div>}
      </div>
      {selectedOrder && <CustomerOrderDialog key={selectedOrder} orderId={selectedOrder} onClose={() => setSelectedOrder(null)} />}
    </div>
  );
}

function ManagementBack({ onBack }: { onBack: () => void }) {
  const [headerHeight, setHeaderHeight] = useState(0);
  useLayoutEffect(() => {
    const header = document.querySelector("header");
    if (!header) return;
    const measure = () => setHeaderHeight(Math.ceil(header.getBoundingClientRect().height));
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="sticky z-20 mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 bg-background py-2" style={{ top: headerHeight }}>
      <button type="button" onClick={onBack} data-testid="button-management-back"
        className="inline-flex min-h-12 items-center gap-2 rounded-xl border-2 border-amber-400 bg-slate-900 px-5 py-3 text-base font-bold text-white shadow-md hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-lg">
        <ArrowLeft aria-hidden="true" className="h-5 w-5 shrink-0" />뒤로 가기 · 통합관리센터
      </button>
      <span className="text-xs text-muted-foreground">진입 직전 화면으로 복귀 · 직접 접속한 경우 접수 화면으로 이동</span>
    </div>
  );
}

function Empty({ t }: { t: string }) {
  return <div className="p-10 text-center text-[13px] text-muted-foreground">{t}</div>;
}

function OrderTable({ orders, empty }: { orders: Order[]; empty: string }) {
  if (!orders.length) return <Empty t={empty} />;
  return (
    <table className="w-full text-[12.5px]">
      <thead className="bg-muted/60 text-[11px] text-muted-foreground"><tr><th className="text-left p-2.5 pl-5">접수번호</th><th className="text-left">시각</th><th className="text-left">고객</th><th className="text-left">상태</th><th className="text-left">품목</th><th className="text-right pr-5">금액</th></tr></thead>
      <tbody>{orders.map((o) => (
        <tr key={o.id} className="border-t hover:bg-muted/30"><td className="p-2.5 pl-5 num">{o.number}</td><td className="num">{fmtDate(o.createdAt)}</td><td>{o.customerName}</td>
          <td><span className={`px-1.5 py-0.5 rounded text-[10.5px] ${STATUS_TONE[o.status]}`}>{STATUS_LABEL[o.status]}</span></td>
          <td className="truncate max-w-[300px]">{o.items.map((i) => `${i.name}×${i.quantity}`).join(", ")}</td><td className="text-right pr-5 num">{won(o.total)}</td></tr>
      ))}</tbody>
    </table>
  );
}

function Bars({ title, data }: { title: string; data: { k: string; v: number; label: string }[] }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  return (
    <div>
      <div className="label mb-3">{title}</div>
      {data.length === 0 ? <p className="text-[12px] text-muted-foreground">자료 없음</p> : data.map((d) => (
        <div key={d.k} className="grid grid-cols-[70px_1fr_90px] items-center gap-2 mb-2 text-[12.5px]">
          <span>{d.k}</span>
          <div className="h-3 rounded bg-muted overflow-hidden"><div className="h-full bg-primary origin-left transition-transform duration-500" style={{ transform: `scaleX(${d.v / max})` }} /></div>
          <span className="num text-right">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

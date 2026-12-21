import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { queryFinance, type FinanceFilterInput, type Order } from "@workspace/api-client-react";
import { downloadCsv, errMsg, STATUS_LABEL, won } from "@/lib/k99";
import { financeModeLabel, formatFinancePeriod, shiftFinancePeriod, weekRangeOfDay, weekStartDay } from "@/lib/finance-period";
import { InsightDetail, InsightHub, SectionBar, usePdf, INK, PAPER, type Section } from "./finance-insights";

const krDate = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date(iso));
/** 새 접수는 접수 확정일(salesDate), 과거 접수는 기존 한국 생성일을 그대로 사용한다. */
const salesDay = (o: Order) => o.salesDate || krDate(o.createdAt);
const before = (o: Order) => o.subtotal ?? o.items.reduce((s, i) => s + i.price * i.quantity, 0);
const rateText = (o: Order) => (o.discountRate ? `${o.discountRate}%` : (o.discountAmount ?? 0) > 0 ? "기록 없음" : "0%");
const dayKey = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const ledgerKind = (payment: string) => payment === "voucher" ? "정액권" : payment === "unpaid" ? "미수" : "일반 접수";
export function FinanceAnalysis({ orders, onOpen }: { orders: Order[]; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<FinanceFilterInput>({ mode: "month", period: dayKey().slice(0, 7), customer: "", number: "", status: "", payment: "" });
  void orders; // 자동 갱신 끔: 접수 변경 시 매번 재조회하지 않고 수동 새로고침만 제공
  const q = useQuery({ queryKey: ["management-finance", filter], queryFn: ({ signal }) => queryFinance(filter, { signal }), retry: 1, staleTime: 300000, refetchOnWindowFocus: false });
  const data = q.data, rows = data?.orders ?? [];
  const [section, setSection] = useState<Section | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const pdf = usePdf(data, filter, q.isFetching || q.isError);
  const set = (patch: Partial<FinanceFilterInput>) => setFilter(f => ({ ...f, ...patch }));
  const move = (n: number) => { const next = shiftFinancePeriod(filter.period, filter.mode, n); if (next) set({ period: next }); };
  const periodLabel = formatFinancePeriod(filter.period, filter.mode);
  const modeLabel = financeModeLabel(filter.mode);
  const exportRows = () => {
    if (!data || q.isFetching) return;
    const weekRange = filter.mode === "week" ? weekRangeOfDay(filter.period) : null;
    const filePeriod = weekRange ? `${weekRange.start}_${weekRange.end}` : filter.period;
    downloadCsv(`K99_기간별집계_${filePeriod}.csv`, ["접수번호", "고객", "전화", "매출일(한국)", "날짜 기준", "접수 확정 시각", "상태", "정액권·미수 구분", "점수", "할인 전 금액", "할인액", "할인율", "최종 금액", "미수 기록", "현재 정액권 차감"],
      [...rows.map(o => [o.number, o.customerName, o.customerPhone, salesDay(o), o.salesDate ? "접수 확정일" : "생성일(과거 기록)", o.confirmedAt ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(new Date(o.confirmedAt)) : "", STATUS_LABEL[o.status], ledgerKind(o.paymentMethod), o.items.reduce((s, i) => s + i.quantity, 0), before(o), o.discountAmount ?? 0, rateText(o), o.total, o.paymentMethod === "unpaid" ? o.total : 0, o.voucherCharged]),
        ["합계", `이용 고객 ${data.customerCount}명`, `접수 ${rows.length}건`, periodLabel, "", "", filter.status || "전체 상태", filter.payment || "전체 결제", data.itemCount, data.subtotal, data.discount, "", data.total, data.unpaid, data.voucherCharged]]);
  };
  return <section className="sector p-4 space-y-4" data-testid="finance-analysis" style={{ background: PAPER }}>
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-lg font-bold" style={{ color: INK }} data-testid="text-finance-period-header">조회 기간 <b className="num">{periodLabel}</b> · {modeLabel}</span>
      <button type="button" className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border-2 px-4 text-base font-bold disabled:opacity-45" style={{ borderColor: INK, color: INK }} disabled={q.isFetching} onClick={() => void q.refetch()} data-testid="button-finance-refresh"><RefreshCw aria-hidden className={`h-5 w-5 ${q.isFetching ? "animate-spin" : ""}`} />{q.isFetching ? "불러오는 중" : "새로고침"}</button>
    </div>
    <details className="rounded-xl border-2 p-3" style={{ borderColor: "#d9d2c3" }} data-testid="details-finance-filter"><summary className="cursor-pointer inline-flex items-center gap-2 text-base font-bold" style={{ color: INK }}><SlidersHorizontal aria-hidden className="h-5 w-5" />기간·고객·결제 조건 바꾸기</summary><div className="space-y-3 mt-3">
    <div className="flex flex-wrap gap-2">
      {(["day", "week", "month", "year"] as const).map(mode => (
        <button
          key={mode}
          type="button"
          className="chip"
          data-on={filter.mode === mode}
          data-testid={`button-finance-mode-${mode}`}
          onClick={() => {
            const today = dayKey();
            const nextPeriod = mode === "week" ? weekStartDay(today) : today.slice(0, mode === "day" ? 10 : mode === "month" ? 7 : 4);
            set({ mode, period: nextPeriod });
          }}
        >
          {financeModeLabel(mode)}
        </button>
      ))}
      <button type="button" className="chip" onClick={() => move(-1)} data-testid="button-finance-prev">이전 기간</button>
      <input
        className="field !w-auto max-w-full"
        aria-label="집계 기간"
        type={filter.mode === "day" || filter.mode === "week" ? "date" : filter.mode === "month" ? "month" : "number"}
        value={filter.period}
        min={filter.mode === "year" ? 1900 : undefined}
        max={filter.mode === "year" ? 9999 : undefined}
        onChange={e => set({ period: filter.mode === "week" ? weekStartDay(e.target.value) : e.target.value })}
      />
      <button type="button" className="chip" onClick={() => move(1)} data-testid="button-finance-next">다음 기간</button>
      <button type="button" className="chip" disabled={!data || q.isFetching} onClick={exportRows} data-testid="button-finance-csv">현재 조건 장부 CSV</button>
    </div>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <input className="field" aria-label="거래 고객 검색" placeholder="고객명·전화번호" value={filter.customer} maxLength={100} onChange={e => set({ customer: e.target.value })} />
      <input className="field" aria-label="거래 접수번호 검색" placeholder="접수번호" value={filter.number} maxLength={100} onChange={e => set({ number: e.target.value })} />
      <select className="field" aria-label="거래 상태" value={filter.status} onChange={e => set({ status: e.target.value as FinanceFilterInput["status"] })}><option value="">전체 상태</option>{Object.entries(STATUS_LABEL).filter(([k]) => k !== "draft").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <select className="field" aria-label="정액권·미수 조건" value={filter.payment} onChange={e => set({ payment: e.target.value as FinanceFilterInput["payment"] })}><option value="">전체 접수</option><option value="voucher">정액권</option><option value="unpaid">미수</option></select>
    </div>
    </div></details>
    <p className="text-xs text-muted-foreground">집계 날짜는 새 접수는 한국 기준 접수 확정일, 확정일 기록이 없는 과거 접수는 기존 한국 생성일을 그대로 보존해 사용합니다(실제 수납일 기록 없음). 정액권 구매액·보너스는 세탁 매출(접수 금액)에 중복 합산하지 않습니다. 가접수는 제외합니다. 삭제 보관·출고·복구로 금액을 재산정하지 않고 보존 원본을 포함합니다. 건수는 접수 수, 점수는 품목 수량 합계, 이용 고객 수는 중복을 뺀 고객 수입니다. 미수는 현재 결제 구분 기록이며 실제 수납 대사가 아닙니다.</p>
    {q.isFetching && <p role="status" className="text-sm font-semibold" data-testid="status-finance-loading">{data ? "현재 조건으로 다시 집계하고 있습니다. 잠시 기다려 주세요." : "선택한 기간을 불러오고 있습니다. 아래 표는 불러온 뒤 표시됩니다."}</p>}
    {q.isPending && !q.isError && <div className="space-y-2" aria-hidden>{[0, 1, 2].map(i => <div key={i} className="h-24 rounded border animate-pulse" style={{ background: "hsl(var(--muted))" }} />)}</div>}
    {q.isError && <p role="alert" className="text-destructive text-sm">{errMsg(q.error)} <button className="chip" onClick={() => void q.refetch()}>다시 조회</button></p>}
    {data && !q.isError && <>
      <div className={q.isFetching ? "opacity-50 space-y-4" : "space-y-4"} aria-busy={q.isFetching}>
        {data.analysis ? <>
          {!section ? <InsightHub pdf={pdf} label={periodLabel} onPick={s => { setSection(s); setDetail(null); }} /> : <>
            <SectionBar section={section} detail={detail} onDetail={setDetail} onHome={() => { setSection(null); setDetail(null); }} pdf={pdf} />
            {detail && <InsightDetail key={detail} a={data.analysis} section={section} detail={detail} label={periodLabel} pdf={pdf} />}
          </>}
          {!!data.analysis.notes.length && <details className="rounded-xl border p-3"><summary className="cursor-pointer text-base font-semibold">집계 기준 펼치기</summary><ul className="mt-3 space-y-2 text-base text-muted-foreground list-disc pl-5" data-testid="text-finance-notes">{data.analysis.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
        </> : <p role="status" className="rounded border border-dashed p-4 text-base" data-testid="status-analysis-unsupported">연결된 서버가 분석 표(요약·비교·상위 고객)를 아직 지원하지 않습니다. 아래 세부 장부는 그대로 사용할 수 있습니다.</p>}
      </div>
      <details className="rounded border p-3" data-testid="details-finance-ledger"><summary className="cursor-pointer text-base font-semibold">세부 장부 · 결제 구분 · 정액권 장부 펼치기</summary><div className="space-y-4 mt-3">
      <div className="grid gap-3 sm:grid-cols-3">{[["확정 접수", `${rows.length}건`], ["총 점수", `${data.itemCount}점`], ["이용 고객", `${data.customerCount}명`], ["할인 전 금액", won(data.subtotal)], ["할인액", won(data.discount)], ["최종 금액(접수 금액)", won(data.total)], ["미수 기록", won(data.unpaid)], ["선택 접수의 현재 정액권 사용", won(data.voucherCharged)]].map(([label, value]) => <div key={label} className="rounded border p-3"><p className="text-xs">{label}</p><b className="num">{value}</b></div>)}</div>
      <table className="w-full text-sm"><thead><tr><th className="text-left">접수 구분</th><th>접수 건수</th><th className="text-right">접수 금액</th></tr></thead><tbody>{["일반 접수", "정액권", "미수"].map(label => { const list = rows.filter(o => ledgerKind(o.paymentMethod) === label); return <tr key={label} className="border-t"><td className="py-3">{label}</td><td className="text-center num">{list.length}</td><td className="text-right num">{won(list.reduce((n, o) => n + o.total, 0))}</td></tr>; })}</tbody></table>
      <div className="rounded border p-3 space-y-2 text-xs">
        <b>별도 정액권 장부 · 접수 금액에 합산하지 않음</b>
        <p>기간·고객 검색만 적용합니다. 접수번호·상태·결제 필터는 적용하지 않습니다. 실제 은행 수납 대사를 뜻하지 않습니다.</p>
        <p>기록된 구매액 {won(data.paidAmount)} · 보너스 {won(data.bonusAmount)} · 차감 기록 {won(data.ledgerDebits)}(취소 상계 전)</p>
        <p>구매·환급 구분 불가 증가 기록 {won(data.unknownCredits)} · 과거 이력 {data.historyComplete && !data.unknownCredits ? "기록된 범위 조회" : "불완전·실제 순수납/순사용액 확정 불가"}</p>
      </div>
      <div className="max-h-80 overflow-auto"><table className="w-full text-xs"><thead><tr><th>접수번호·상세</th><th>고객·전화</th><th>매출일</th><th>품목</th><th className="text-right">할인 전</th><th className="text-right">할인액</th><th className="text-right">할인율</th><th className="text-right">최종 금액</th></tr></thead><tbody>{rows.map(o => <tr className="border-t" key={o.id}><td className="p-2"><button className="chip" onClick={() => onOpen(o.id)}>{o.number}</button>{o.archivedAt && <span className="block">삭제 보관 원본</span>}</td><td>{o.customerName}<br />{o.customerPhone}</td><td>{salesDay(o)}<span className="block text-muted-foreground">{o.salesDate ? "접수 확정일" : "생성일(과거)"}</span></td><td>{o.items.map(i => `${i.name} ${i.quantity}점`).join(", ")}</td><td className="text-right num">{won(before(o))}</td><td className="text-right num">{won(o.discountAmount ?? 0)}</td><td className="text-right num">{rateText(o)}</td><td className="text-right num font-semibold">{won(o.total)}</td></tr>)}</tbody></table>{!rows.length && <p className="p-4 text-sm">선택 조건에 해당하는 확정 접수가 없습니다.</p>}</div>
      </div></details>
    </>}
  </section>;
}

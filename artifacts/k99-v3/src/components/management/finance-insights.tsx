import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, BadgeDollarSign, BarChart3, CalendarRange, Coins, Crown, Download, FileDown, Flame, GitCompareArrows, ListOrdered, PieChart, Repeat, Table2, TrendingUp, Trophy, Users, type LucideIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceAnalysis, FinanceFilterInput, FinanceReport, FinanceVipCustomer } from "@workspace/api-client-react";
import { downloadFinancePdf, type FinancePdfScope } from "@/lib/finance-pdf";
import { useToast } from "@/hooks/use-toast";
import { downloadCsv, errMsg, won } from "@/lib/k99";
import { FinanceSummaryTable } from "./finance-tables";

/* 색: 세탁 꼬리표 주홍 + 먹 남색. 핵심 다섯 메뉴마다 고유 색. */
export const INK = "#1d2340", TAG = "#e2471f", PAPER = "#fbf6ec";
const SERIES = ["#e2471f", "#1d2340", "#c99a2e"];

export type Section = "sales" | "popular" | "vip" | "revisit";
export const SECTIONS: { k: Section; l: string; sub: string; I: typeof Flame; c: string; bg: string; details: { k: string; l: string; I: LucideIcon }[] }[] = [
  { k: "sales", l: "매출·단가", sub: "얼마 벌었나, 한 점에 얼마인가", I: BadgeDollarSign, c: "#e2471f", bg: "#fde9e1", details: [{ k: "summary", I: BarChart3, l: "핵심 요약" }, { k: "comparison", I: CalendarRange, l: "기간 비교" }, { k: "unit-price", I: Coins, l: "점당·고객당 세탁비" }] },
  { k: "popular", l: "인기 품목", sub: "많이 맡긴 품목 다섯 가지", I: Flame, c: "#b4560c", bg: "#fcecd6", details: [{ k: "popular-top", I: Trophy, l: "인기 TOP5" }, { k: "popular-change", I: TrendingUp, l: "전월·전년 변화" }] },
  { k: "vip", l: "VIP 1~10위", sub: "가장 많이 맡긴 단골 고객", I: Crown, c: "#1d2340", bg: "#e3e6f3", details: [{ k: "vip-rank", I: ListOrdered, l: "VIP 순위" }, { k: "vip-items", I: PieChart, l: "고객별 품목 구성" }, { k: "vip-change", I: GitCompareArrows, l: "기여도 변동" }] },
  { k: "revisit", l: "재방문·관리", sub: "다시 찾아온 손님 살피기", I: Repeat, c: "#0f6a5b", bg: "#dcefe9", details: [{ k: "revisit-summary", I: Users, l: "이용 현황" }, { k: "revisit-change", I: Repeat, l: "재방문 비교" }] },
];

const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const nf = (n: number, d = 1) => new Intl.NumberFormat("ko-KR", { maximumFractionDigits: d }).format(n);
const unitFmt = (v: number | null | undefined, unit: string) => !fin(v) ? "자료 없음" : unit === "원" ? won(v) : `${nf(v)}${unit}`;
const signed = (v: number | null | undefined, unit: string) => !fin(v) ? "계산 불가" : `${v > 0 ? "+" : v < 0 ? "-" : ""}${unitFmt(Math.abs(v), unit)}`;
const axisFmt = (unit: string) => (v: number) => unit === "원" ? (Math.abs(v) >= 10000 ? `${nf(v / 10000)}만` : nf(v, 0)) : nf(v);
const itemName = (it: { name: string; amountClass: string }) => it.amountClass === "premium" ? `[명품] ${it.name}` : it.name;
const Premium = ({ it }: { it: { name: string; amountClass: string } }) => <>{it.amountClass === "premium" && <span className="mr-1.5 rounded px-1.5 py-0.5 text-sm font-bold" style={{ background: "#c99a2e", color: INK }}>명품</span>}{it.name}</>;
const clean = (s: string) => s.replace(/[\\/:*?"<>|]/g, "_");

/* ---------- PDF ---------- */
export function usePdf(data: FinanceReport | undefined, filter: FinanceFilterInput, stale: boolean) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);
  const run = async (scope: FinancePdfScope, detail?: string, customerId?: string) => {
    if (!data || stale || lock.current) return;
    lock.current = true; setBusy(`${scope}:${detail ?? ""}`);
    try { await downloadFinancePdf(data, filter, scope, detail, customerId); toast({ title: "PDF 다운로드를 시작했습니다", description: "브라우저 다운로드 목록에서 파일을 확인해 주세요." }); }
    catch (e) { toast({ variant: "destructive", title: "PDF 파일을 만들지 못했습니다", description: errMsg(e) || "잠시 후 다시 눌러 주세요." }); }
    finally { lock.current = false; setBusy(null); }
  };
  return { run, busy, disabled: !data || stale || busy !== null };
}
export type Pdf = ReturnType<typeof usePdf>;

export function PdfButton({ pdf, scope, detail, label, big, customerId }: { pdf: Pdf; scope: FinancePdfScope; detail?: string; label: string; big?: boolean; customerId?: string }) {
  const mine = pdf.busy === `${scope}:${detail ?? ""}`;
  return <button type="button" disabled={pdf.disabled} onClick={() => void pdf.run(scope, detail, customerId)} data-testid={`button-pdf-${scope}${detail ? `-${detail}` : ""}`}
    className={`inline-flex items-center justify-center gap-2 rounded-xl border-2 font-bold transition-transform active:scale-[.97] disabled:opacity-45 disabled:cursor-not-allowed ${big ? "min-h-14 px-5 text-lg" : "min-h-11 px-4 text-base"}`}
    style={{ borderColor: INK, background: PAPER, color: INK }}>
    <FileDown aria-hidden className="h-5 w-5 shrink-0" />{mine ? "PDF 만드는 중…" : label}
  </button>;
}

/* ---------- 1차 핵심 아이콘 ---------- */
export function InsightHub({ onPick, pdf, label }: { onPick: (s: Section) => void; pdf: Pdf; label: string }) {
  return <div className="space-y-3" data-testid="finance-hub">
    <p className="text-lg font-bold" style={{ color: INK }}>{label} · 무엇을 볼까요? 큰 단추를 눌러 주세요.</p>
    <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-5">
      {SECTIONS.map((s, i) => <button key={s.k} type="button" onClick={() => onPick(s.k)} data-testid={`button-hub-${s.k}`}
        className="rise group relative flex min-h-36 flex-col items-start justify-between gap-3 rounded-2xl border-2 p-5 text-left transition-transform hover:-translate-y-0.5 active:scale-[.98]"
        style={{ borderColor: s.c, background: s.bg, color: s.c, animationDelay: `${i * 50}ms` }}>
        <span className="grid h-14 w-14 place-items-center rounded-xl" style={{ background: s.c, color: PAPER }}><s.I aria-hidden className="h-8 w-8" /></span>
        <span><span className="block text-2xl font-extrabold tracking-tight">{s.l}</span><span className="block text-base font-medium opacity-80" style={{ color: INK }}>{s.sub}</span></span>
      </button>)}
      <button type="button" disabled={pdf.disabled} onClick={() => void pdf.run("all")} data-testid="button-hub-pdf-all"
        className="rise relative flex min-h-36 flex-col items-start justify-between gap-3 rounded-2xl p-5 text-left transition-transform active:scale-[.98] disabled:opacity-45 disabled:cursor-not-allowed"
        style={{ background: INK, color: PAPER, animationDelay: "200ms", backgroundImage: `repeating-linear-gradient(135deg, transparent 0 14px, ${TAG}22 14px 16px)` }}>
        <span className="grid h-14 w-14 place-items-center rounded-xl" style={{ background: TAG }}><Download aria-hidden className="h-8 w-8" /></span>
        <span><span className="block text-2xl font-extrabold tracking-tight">{pdf.busy === "all:" ? "만드는 중…" : "전체 PDF 받기"}</span><span className="block text-base opacity-80">모든 분석을 한 파일로 저장</span></span>
      </button>
    </div>
  </div>;
}

/* ---------- 차트 공통 ---------- */
type Row = { name: string } & Record<string, number | null | string>;
function ChartCard({ title, unit, rows, series, horizontal, note, csvName, signedBars }: { title: string; unit: string; rows: Row[]; series: { k: string; l: string }[]; horizontal?: boolean; note?: string; csvName: string; signedBars?: boolean }) {
  const has = rows.some(r => series.some(s => fin(r[s.k])));
  const missing = rows.some(r => series.some(s => !fin(r[s.k])));
  const exportCsv = () => downloadCsv(`K99_그래프_${clean(csvName)}.csv`, ["항목", ...series.map(s => `${s.l}(${unit})`)], rows.map(r => [r.name, ...series.map(s => fin(r[s.k]) ? r[s.k] : "자료 없음")]));
  const h = horizontal ? Math.max(220, rows.length * (series.length * 26 + 18) + 70) : 300;
  return <figure className="rounded-xl border-2 p-3 space-y-2" style={{ borderColor: "#d9d2c3", background: PAPER }} data-testid={`chart-${csvName}`}>
    <figcaption className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-lg font-bold" style={{ color: INK }}>{title} <span className="ml-1 rounded-md px-2 py-0.5 text-sm" style={{ background: INK, color: PAPER }}>단위: {unit}</span></span>
      <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border-2 px-3 text-sm font-bold" style={{ borderColor: INK, color: INK }} disabled={!rows.length} onClick={exportCsv} data-testid={`button-csv-${csvName}`}><Table2 aria-hidden className="h-4 w-4" />그래프 CSV</button>
    </figcaption>
    {!has ? <p className="rounded-lg border-2 border-dashed p-6 text-center text-base" style={{ color: INK }}>이 기간에는 그래프로 그릴 자료가 없습니다.</p> :
      <div style={{ height: h }}><ResponsiveContainer width="100%" height="100%" debounce={0}>
        <BarChart data={rows} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 24, left: 8, bottom: 4 }} barCategoryGap="22%">
          <CartesianGrid strokeDasharray="3 3" stroke="#e4dccb" horizontal={!horizontal} vertical={!!horizontal} />
          {/* React 19 + Recharts 2의 자식 탐색 호환을 위해 축은 Fragment로 감싸지 않는다. */}
          {horizontal && <XAxis type="number" tickFormatter={axisFmt(unit)} tick={{ fontSize: 16, fill: INK }} domain={signedBars ? [(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)] : [0, "auto"]} />}
          {horizontal && <YAxis type="category" dataKey="name" width={150} tickFormatter={(s: string) => s.length > 9 ? `${s.slice(0, 8)}…` : s} tick={{ fontSize: 16, fill: INK }} />}
          {!horizontal && <XAxis type="category" dataKey="name" tick={{ fontSize: 16, fill: INK }} />}
          {!horizontal && <YAxis type="number" tickFormatter={axisFmt(unit)} tick={{ fontSize: 16, fill: INK }} width={80} domain={signedBars ? [(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)] : [0, "auto"]} />}
          {horizontal ? <ReferenceLine x={0} stroke={INK} /> : <ReferenceLine y={0} stroke={INK} />}
          <Tooltip isAnimationActive={false} cursor={{ fill: "rgba(29,35,64,.06)" }} content={({ active, payload, label }) => !active || !payload?.length ? null :
            <div className="rounded-lg border-2 bg-[#fffdf8] px-3 py-2 text-sm" style={{ borderColor: INK, color: INK }}>
              <b className="block mb-1 text-base">{label}</b>
              {series.map((s, i) => { const v = payload[0]?.payload?.[s.k]; return <div key={s.k} className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: SERIES[i % 3] }} />{s.l}<b className="ml-auto pl-3 num">{signedBars ? signed(v, unit) : unitFmt(v, unit)}</b></div>; })}
            </div>} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 14, color: INK }} />}
          {series.map((s, i) => <Bar key={s.k} dataKey={s.k} name={s.l} fill={SERIES[i % 3]} isAnimationActive={false} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} />)}
        </BarChart>
      </ResponsiveContainer></div>}
    <p className="text-sm text-muted-foreground">막대에 손가락이나 마우스를 올리면 정확한 값이 나옵니다. 0은 실제 0, “자료 없음”은 서버에 값이 없는 것입니다.{missing && has && " 일부 막대는 자료가 없어 비어 있습니다."}{note ? ` ${note}` : ""}</p>
  </figure>;
}

function Tbl({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  return <div className="overflow-x-auto rounded-xl border-2" style={{ borderColor: "#d9d2c3" }}><table className="w-full min-w-[560px] text-base">
    <thead style={{ background: INK, color: PAPER }}><tr>{head.map((h, i) => <th key={h} scope="col" className={`p-3 font-bold whitespace-nowrap ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
    <tbody>{rows.length ? rows.map((r, i) => <tr key={i} className="border-t" style={{ background: i % 2 ? "#f6f0e3" : "#fffdf8" }}>{r.map((c, j) => <td key={j} className={`p-3 whitespace-nowrap ${j ? "text-right num" : "font-semibold"}`}>{c}</td>)}</tr>) : <tr><td colSpan={head.length} className="p-5 text-center">{empty}</td></tr>}</tbody>
  </table></div>;
}
const Delta = ({ v, unit }: { v: number | null | undefined; unit: string }) => <span style={{ color: fin(v) ? v > 0 ? "#0f6a5b" : v < 0 ? TAG : INK : "#777", fontWeight: 700 }}>{signed(v, unit)}</span>;
const Pct = ({ v }: { v: number | null | undefined }) => <span>{fin(v) ? `${v > 0 ? "+" : ""}${nf(v)}%` : "계산 불가"}</span>;

function VipCompareTable({ v }: { v: FinanceVipCustomer }) {
  return <Tbl head={["비교 기간", "매출", "접수", "점수", "방문", "점당가", "매출 증감", "증감률", "매출 비중", "비중 변화", "전체 증감 영향"]} empty="비교 기간 자료가 없습니다."
    rows={[["이번", won(v.total), `${nf(v.orderCount, 0)}건`, `${nf(v.itemCount, 0)}점`, `${nf(v.visits, 0)}회`, won(v.averageItemPrice), "-", "-", `${nf(v.share)}%`, "-", "-"] as ReactNode[],
      ...v.comparisons.map(x => [`${x.label} (${x.period})`, won(x.total), `${nf(x.orderCount, 0)}건`, `${nf(x.itemCount, 0)}점`, `${nf(x.visits, 0)}회`, won(x.averageItemPrice), <Delta key="a" v={x.amount} unit="원" />, <Pct key="b" v={x.percent} />, `${nf(x.share)}%`, <Delta key="c" v={x.shareChange} unit="%p" />, fin(x.contributionImpact) ? `${x.contributionImpact > 0 ? "+" : ""}${nf(x.contributionImpact)}%p` : "계산 불가"])]} />;
}

/* ---------- 2차 세부 화면 ---------- */
export function InsightDetail({ a, section, detail, label, pdf }: { a: FinanceAnalysis; section: Section; detail: string; label: string; pdf: Pdf }) {
  const c = a.current, cmps = a.comparisons, d = a.details;
  const periods = [{ name: `이번 (${label})`, m: c }, ...cmps.map(x => ({ name: `${x.label} (${x.period})`, m: x.metrics }))];
  const noDetails = <p className="rounded-xl border-2 border-dashed p-6 text-lg" data-testid="status-details-unsupported">연결된 서버가 이 세부 분석을 아직 보내지 않습니다. 매출·단가 화면과 아래 세부 장부는 사용할 수 있습니다.</p>;
  const [vipId, setVipId] = useState<string>("");
  const vip = useMemo(() => d?.vipCustomers ?? [], [d]);
  const sel: FinanceVipCustomer | undefined = vip.find(v => v.customerId === vipId) ?? vip[0];
  const cmpLabels = cmps.map(x => x.label);

  let body: ReactNode = null;
  if (detail === "summary") body = <>
    <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">{[["총 세탁 금액", won(c.total)], ["접수", `${nf(c.orderCount, 0)}건`], ["세탁물", `${nf(c.itemCount, 0)}점`], ["이용 고객", `${nf(c.customerCount, 0)}명`]].map(([k, v]) =>
      <div key={k} className="rounded-xl border-2 p-4" style={{ borderColor: TAG, background: "#fff7f2" }}><p className="text-base font-semibold" style={{ color: INK }}>{k}</p><p className="num text-3xl font-extrabold" style={{ color: TAG }} data-testid={`text-summary-${k}`}>{v}</p></div>)}</div>
    <FinanceSummaryTable a={a} label={label} />
  </>;
  else if (detail === "comparison") body = <>
    {!cmps.length && <p className="rounded-xl border-2 border-dashed p-4 text-base">비교할 이전 기간 자료가 서버에서 오지 않았습니다.</p>}
    <ChartCard title="세탁 금액 비교" unit="원" csvName="기간비교_금액" series={[{ k: "v", l: "세탁 금액" }]} rows={periods.map(p => ({ name: p.name, v: p.m.total }))} />
    <ChartCard title="접수 건수 비교" unit="건" csvName="기간비교_접수건" series={[{ k: "v", l: "접수" }]} rows={periods.map(p => ({ name: p.name, v: p.m.orderCount }))} />
    <ChartCard title="세탁물 점수 비교" unit="점" csvName="기간비교_세탁물점" series={[{ k: "v", l: "세탁물" }]} rows={periods.map(p => ({ name: p.name, v: p.m.itemCount }))} />
    <ChartCard title="이용 고객 수 비교" unit="명" csvName="기간비교_고객명" series={[{ k: "v", l: "이용 고객" }]} rows={periods.map(p => ({ name: p.name, v: p.m.customerCount }))} />
    {cmps.map(x => <div key={x.label} className="space-y-1"><p className="text-lg font-bold" style={{ color: INK }}>이번 ({label}) 대 {x.label} ({x.period})</p>
      <Tbl head={["항목", "이번 값", `${x.label} 값`, "증감액", "증감률"]} empty="비교 항목이 없습니다."
        rows={x.changes.map(ch => { const u = ch.unit === "%p" ? "%" : ch.unit; return [ch.label, unitFmt(ch.current, u), unitFmt(ch.previous, u), <Delta key="a" v={ch.amount} unit={ch.unit} />, <Pct key="b" v={ch.percent} />]; })} /></div>)}
  </>;
  else if (detail === "unit-price") body = <>
    <ChartCard title="한 점당 평균 세탁비" unit="원" csvName="점당세탁비" series={[{ k: "v", l: "점당 세탁비" }]} rows={periods.map(p => ({ name: p.name, v: p.m.averageItemPrice }))} />
    <ChartCard title="고객 한 명당 평균 세탁비" unit="원" csvName="고객당세탁비" series={[{ k: "v", l: "고객당 세탁비" }]} rows={periods.map(p => ({ name: p.name, v: p.m.averageCustomerSpend }))} />
    <Tbl head={["기간", "점당 세탁비", "고객당 세탁비", "총 금액", "점수", "고객"]} empty="자료가 없습니다." rows={periods.map(p => [p.name, won(p.m.averageItemPrice), won(p.m.averageCustomerSpend), won(p.m.total), `${nf(p.m.itemCount, 0)}점`, `${nf(p.m.customerCount, 0)}명`])} />
  </>;
  else if (detail.startsWith("popular")) {
    const items = d?.popularItems ?? [];
    if (!d) body = noDetails;
    else if (detail === "popular-top") body = <>
      <ChartCard horizontal title="인기 품목 TOP5 · 맡긴 점수" unit="점" csvName="인기TOP5_점수" series={[{ k: "v", l: "점수" }]} rows={items.map(p => ({ name: `${p.rank}위 ${itemName(p.item)}`, v: p.item.itemCount }))} />
      <ChartCard horizontal title="인기 품목 TOP5 · 매출" unit="원" csvName="인기TOP5_매출" series={[{ k: "v", l: "매출" }]} rows={items.map(p => ({ name: `${p.rank}위 ${itemName(p.item)}`, v: p.item.revenue }))} />
      <Tbl head={["순위·품목", "분류", "점수", "매출", "점당 가격"]} empty="이 기간에는 인기 품목 기록이 없습니다." rows={items.map(p => [<span key="n">{p.rank}위 <Premium it={p.item} /></span>, p.item.amountClass === "premium" ? `명품 · ${p.item.category || "-"}` : p.item.category || "-", `${nf(p.item.itemCount, 0)}점`, unitFmt(p.item.revenue, "원"), unitFmt(p.item.averageItemPrice, "원")])} />
    </>;
    else body = <>
      <ChartCard horizontal title="품목별 점수 · 이번과 이전 기간" unit="점" csvName="인기품목_변화_점수" series={[{ k: "cur", l: "이번" }, ...cmpLabels.map((l, i) => ({ k: `c${i}`, l }))]}
        rows={items.map(p => ({ name: itemName(p.item), cur: p.item.itemCount, ...Object.fromEntries(cmpLabels.map((l, i) => [`c${i}`, p.comparisons.find(x => x.label === l)?.itemCount ?? null])) }))} />
      <Tbl head={["품목", "기간", "점수", "매출", "점당 가격", "점수 증감", "매출 증감", "매출 증감률"]} empty="비교할 품목 자료가 없습니다."
        rows={items.flatMap(p => [
          [<Premium key="n" it={p.item} />, `이번 (${label})`, `${nf(p.item.itemCount, 0)}점`, unitFmt(p.item.revenue, "원"), unitFmt(p.item.averageItemPrice, "원"), "-", "-", "-"] as ReactNode[],
          ...p.comparisons.map(x => [<Premium key="n" it={p.item} />, `${x.label} (${x.period})`, `${nf(x.itemCount, 0)}점`, unitFmt(x.revenue, "원"), unitFmt(x.averageItemPrice, "원"), <Delta key="a" v={x.itemCountChange} unit="점" />, <Delta key="b" v={x.revenueChange} unit="원" />, <Pct key="c" v={x.revenuePercent} />]),
        ])} />
    </>;
  } else if (detail.startsWith("vip")) {
    if (!d) body = noDetails;
    else if (detail === "vip-rank") body = <>
      <ChartCard horizontal title="VIP 1~10위 · 누적 세탁 금액" unit="원" csvName="VIP_순위" series={[{ k: "v", l: "세탁 금액" }]} rows={vip.map((v, i) => ({ name: `${v.rank ?? i + 1}위 ${v.name}`, v: v.total }))} />
      <Tbl head={["순위·고객", "세탁 금액", "매출 비중", "접수", "방문", "점수", "점당 가격", "재방문"]} empty="이 기간에는 VIP 기록이 없습니다."
        rows={vip.map((v, i) => [`${v.rank ?? i + 1}위 ${v.name}`, won(v.total), `${nf(v.share)}%`, `${nf(v.orderCount, 0)}건`, `${nf(v.visits, 0)}회`, `${nf(v.itemCount, 0)}점`, won(v.averageItemPrice), v.returning ? "재방문" : "신규"])} />
      <p className="text-lg font-bold" style={{ color: INK }}>고객별 전월·전년 동월 비교 (눌러서 펼치기)</p>
      {vip.map((v, i) => <details key={v.customerId} className="rounded-xl border-2 p-3" style={{ borderColor: "#d9d2c3" }} data-testid={`details-vip-compare-${i + 1}`}>
        <summary className="cursor-pointer text-lg font-bold" style={{ color: INK }}>{v.rank ?? i + 1}위 {v.name} · 이번 {won(v.total)}</summary>
        <div className="mt-3"><VipCompareTable v={v} /></div></details>)}
    </>;
    else if (detail === "vip-items") body = <>
      {vip.length ? <div className="flex flex-wrap gap-2" role="group" aria-label="고객 선택">{vip.map((v, i) => <button key={v.customerId} type="button" onClick={() => setVipId(v.customerId)} aria-pressed={sel?.customerId === v.customerId} data-testid={`button-vip-${i + 1}`}
        className="min-h-11 rounded-lg border-2 px-3 text-base font-bold" style={sel?.customerId === v.customerId ? { background: INK, color: PAPER, borderColor: INK } : { borderColor: INK, color: INK }}>{v.rank ?? i + 1}위 {v.name}</button>)}</div> : null}
      {sel ? <>
        <ChartCard horizontal title={`${sel.name} 고객 · 품목별 점수`} unit="점" csvName={`VIP품목_${sel.rank ?? ""}위`} series={[{ k: "v", l: "점수" }]} rows={sel.items.map(it => ({ name: itemName(it), v: it.itemCount }))} />
        <p className="text-lg font-bold" style={{ color: INK }}>{sel.name} 고객 · 전월·전년 동월 비교</p>
        <VipCompareTable v={sel} />
        <Tbl head={["품목", "분류", "점수", "매출", "점당 가격"]} empty="품목 기록이 없습니다." rows={sel.items.map(it => [<Premium key="n" it={it} />, it.amountClass === "premium" ? `명품 · ${it.category || "-"}` : it.category || "-", `${nf(it.itemCount, 0)}점`, unitFmt(it.revenue, "원"), unitFmt(it.averageItemPrice, "원")])} />
      </> : <p className="rounded-xl border-2 border-dashed p-6 text-lg">이 기간에는 VIP 고객이 없습니다.</p>}
    </>;
    else { const ch = d.changingCustomers; const labels = Array.from(new Set(ch.flatMap(v => v.comparisons.map(x => x.label)))); const first = ch[0]?.comparisons[0]?.label ?? cmpLabels[0] ?? "이전 기간"; body = <>
      <ChartCard horizontal signedBars title={`매출 변동 큰 고객 10명 · ${first} 대비`} unit="원" csvName="VIP_기여도변동" note="오른쪽은 늘어난 금액, 왼쪽은 줄어든 금액입니다." series={[{ k: "v", l: "증감액" }]} rows={ch.map(v => ({ name: v.name, v: v.comparisons[0]?.amount ?? null }))} />
      <Tbl head={["고객", "이번 금액", "이전 금액", "증감액", "증감률", "비중 변화", "전체 증감 기여"]} empty="비교할 고객 변동 자료가 없습니다."
        rows={ch.map(v => { const x = v.comparisons[0]; return [v.name, won(v.total), x ? won(x.total) : "자료 없음", <Delta key="a" v={x?.amount} unit="원" />, <Pct key="b" v={x?.percent} />, <Delta key="c" v={x?.shareChange} unit="%p" />, fin(x?.contributionImpact) ? `${nf(x!.contributionImpact!)}%p` : "계산 불가"]; })} />
      {labels.slice(1).map(l => <ChartCard key={l} horizontal signedBars title={`같은 고객 · ${l} 대비 증감`} unit="원" csvName={`VIP_기여도변동_${l}`} series={[{ k: "v", l: "증감액" }]} rows={ch.map(v => ({ name: v.name, v: v.comparisons.find(x => x.label === l)?.amount ?? null }))} />)}
      <p className="text-lg font-bold" style={{ color: INK }}>고객별 모든 비교 기간 상세 (눌러서 펼치기)</p>
      {ch.map((v, i) => <details key={v.customerId} className="rounded-xl border-2 p-3" style={{ borderColor: "#d9d2c3" }} data-testid={`details-change-compare-${i + 1}`}>
        <summary className="cursor-pointer text-lg font-bold" style={{ color: INK }}>{v.name} · 이번 {won(v.total)}</summary><div className="mt-3"><VipCompareTable v={v} /></div></details>)}
    </>; }
  } else if (detail === "revisit-summary") body = <>
    <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">{[["신규 고객", `${nf(c.newCustomerCount, 0)}명`], ["재방문 고객", `${nf(c.returningCustomerCount, 0)}명`], ["재방문율", `${nf(c.revisitRate)}%`], ["평균 재방문 간격", fin(c.averageRevisitDays) ? `${nf(c.averageRevisitDays)}일` : "기록 없음"]].map(([k, v]) =>
      <div key={k} className="rounded-xl border-2 p-4" style={{ borderColor: "#0f6a5b", background: "#eef7f3" }}><p className="text-base font-semibold" style={{ color: INK }}>{k}</p><p className="num text-3xl font-extrabold" style={{ color: "#0f6a5b" }}>{v}</p></div>)}</div>
    <ChartCard title="이번 기간 신규·재방문 고객 수" unit="명" csvName="이용현황" series={[{ k: "v", l: "고객 수" }]} rows={[{ name: "신규", v: c.newCustomerCount }, { name: "재방문", v: c.returningCustomerCount }]} />
  </>;
  else if (detail === "revisit-change") body = <>
    <ChartCard title="신규·재방문 고객 수 비교" unit="명" csvName="재방문비교_고객수" series={[{ k: "n", l: "신규" }, { k: "r", l: "재방문" }]} rows={periods.map(p => ({ name: p.name, n: p.m.newCustomerCount, r: p.m.returningCustomerCount }))} />
    <ChartCard title="재방문율 비교" unit="%" csvName="재방문비교_비율" series={[{ k: "v", l: "재방문율" }]} rows={periods.map(p => ({ name: p.name, v: p.m.revisitRate }))} />
    <ChartCard title="평균 재방문 간격 비교" unit="일" csvName="재방문비교_평균간격" series={[{ k: "v", l: "평균 재방문 간격" }]} rows={periods.map(p => ({ name: p.name, v: p.m.averageRevisitDays }))} />
    <Tbl head={["기간", "신규", "재방문", "재방문율", "평균 간격"]} empty="자료가 없습니다." rows={periods.map(p => [p.name, `${nf(p.m.newCustomerCount, 0)}명`, `${nf(p.m.returningCustomerCount, 0)}명`, `${nf(p.m.revisitRate)}%`, fin(p.m.averageRevisitDays) ? `${nf(p.m.averageRevisitDays)}일` : "기록 없음"])} />
  </>;

  const sec = SECTIONS.find(s => s.k === section)!, det = sec.details.find(x => x.k === detail);
  return <div className="space-y-4" data-testid={`finance-detail-${detail}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-2xl font-extrabold" style={{ color: sec.c }}>{det?.l}</h3><PdfButton pdf={pdf} scope={section} detail={detail} customerId={detail === "vip-items" ? sel?.customerId : undefined} label={detail === "vip-items" && sel ? `${sel.name} 고객 PDF` : "이 화면 PDF"} /></div>
    {body}
  </div>;
}

export function SectionBar({ section, detail, onDetail, onHome, pdf }: { section: Section; detail: string | null; onDetail: (d: string) => void; onHome: () => void; pdf: Pdf }) {
  const s = SECTIONS.find(x => x.k === section)!;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={onHome} data-testid="button-hub-back" className="inline-flex min-h-12 items-center gap-2 rounded-xl px-4 text-lg font-bold" style={{ background: INK, color: PAPER }}><ArrowLeft aria-hidden className="h-5 w-5" />처음 메뉴로</button>
      <span className="inline-flex min-h-12 items-center gap-2 rounded-xl border-2 px-4 text-xl font-extrabold" style={{ borderColor: s.c, color: s.c, background: s.bg }}><s.I aria-hidden className="h-6 w-6" />{s.l}</span>
      <span className="ml-auto"><PdfButton pdf={pdf} scope={section} label={`${s.l} PDF`} /></span>
    </div>
    <div className="grid gap-2 grid-cols-1 sm:grid-cols-3">{s.details.map(x => <button key={x.k} type="button" onClick={() => onDetail(x.k)} aria-pressed={detail === x.k} data-testid={`button-detail-${x.k}`}
      className="inline-flex min-h-16 items-center justify-center gap-3 rounded-xl border-2 px-4 text-xl font-bold transition-transform active:scale-[.98]" style={detail === x.k ? { background: s.c, color: PAPER, borderColor: s.c } : { borderColor: s.c, color: s.c, background: "#fffdf8" }}><x.I aria-hidden className="h-7 w-7 shrink-0" />{x.l}</button>)}</div>
    {!detail && <p className="text-lg" style={{ color: INK }}>위에서 보고 싶은 항목을 하나 눌러 주세요.</p>}
  </div>;
}

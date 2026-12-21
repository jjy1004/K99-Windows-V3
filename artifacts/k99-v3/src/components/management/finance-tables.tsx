import { Fragment as FragmentRows, useState, type ReactNode } from "react";
import type { FinanceAnalysis, FinanceFilterInputMode, FinanceMetricChange } from "@workspace/api-client-react";
import { won } from "@/lib/k99";

const fin = (n: number | null | undefined) => typeof n === "number" && Number.isFinite(n);
const num = (n: number, d = 1) => new Intl.NumberFormat("ko-KR", { maximumFractionDigits: d }).format(n);
const days = (n: number | null) => (fin(n) ? `${num(n as number)}일` : "기록 없음");
const rate = (n: number) => (fin(n) ? `${num(n)}%` : "계산 불가");

/** 서버가 준 값을 단위에 맞춰 표시만 한다. 새로 계산하지 않는다. */
function unitText(v: number | null, unit: string, signed = false) {
  if (!fin(v)) return null;
  const n = v as number, sign = signed ? (n > 0 ? "+" : n < 0 ? "-" : "") : "", a = signed ? Math.abs(n) : n;
  if (unit === "원") return `${sign}${won(a)}`;
  return `${sign}${num(a)}${unit}`;
}

function Shell({ step, title, desc, children, testId }: { step: string; title: string; desc: string; children: ReactNode; testId: string }) {
  return <div className="rounded border p-3 space-y-2" data-testid={testId} style={{ background: "hsl(var(--card))" }}>
    <div className="flex items-center gap-2"><span className="sector-badge" style={{ ["--sec" as string]: "var(--sector-1)" }}>{step}</span><h3 className="text-base font-bold">{title}</h3></div>
    <p className="text-sm text-muted-foreground">{desc}</p>
    {children}
  </div>;
}

const th = "p-2 text-left font-semibold whitespace-nowrap", td = "p-2 whitespace-nowrap";

export function FinanceSummaryTable({ a, label }: { a: FinanceAnalysis; label: string }) {
  const c = a.current;
  const rows: [string, string, string][] = [
    ["총 세탁 금액", won(c.total), `접수 ${num(c.orderCount, 0)}건 기준`],
    ["이용 고객", `${num(c.customerCount, 0)}명`, `신규 ${num(c.newCustomerCount, 0)}명 · 재방문 ${num(c.returningCustomerCount, 0)}명`],
    ["세탁물 점수", `${num(c.itemCount, 0)}점`, "품목 수량 합계"],
    ["재방문율", rate(c.revisitRate), "이용 고객 중 재방문 고객 비율"],
    ["평균 재방문 간격", days(c.averageRevisitDays), "재방문 기록이 없으면 기록 없음"],
  ];
  const split: [string, number | undefined, string][] = [
    ["내점 접수", c.walkInTotal, "매장에서 직접 맡긴 금액"], ["수거·배달", c.deliveryTotal, "수거·배달 접수 금액"],
    ["정액권 결제", c.voucherTotal, "정액권에서 차감된 금액"], ["그 외 접수", c.nonVoucherTotal, "일반 접수·미수 등"],
  ];
  const hasSplit = split.some(([, v]) => fin(v));
  return <Shell step="1" title="핵심 지표 요약" desc={`${label} 기간의 요약입니다. 값이 0이면 실제로 0인 것입니다.`} testId="table-finance-summary">
    <div className="overflow-x-auto"><table className="w-full text-base min-w-[480px]"><caption className="sr-only">{label} 핵심 지표 요약표</caption>
      <thead><tr className="border-b"><th scope="col" className={th}>항목</th><th scope="col" className={`${th} text-right`}>값</th><th scope="col" className={th}>설명</th></tr></thead>
      <tbody>{rows.map(([k, v, d], i) => <FragmentRows key={k}><tr className="border-t"><th scope="row" className={th}>{k}</th><td className={`${td} text-right num text-lg font-bold`}>{v}</td><td className={`${td} text-sm text-muted-foreground`}>{d}</td></tr>
        {i === 0 && hasSplit && split.map(([sk, sv, sd], j) => <tr key={sk} className={j === 2 ? "border-t-2 border-dashed" : ""} style={{ background: j < 2 ? "hsl(224 40% 96%)" : "hsl(36 58% 93%)" }} data-testid={`row-finance-split-${j}`}>
          <th scope="row" className={`${th} pl-6`}><span aria-hidden="true">└ </span>{sk}</th><td className={`${td} text-right num text-lg font-bold`}>{fin(sv) ? won(sv as number) : "기록 없음"}</td><td className={`${td} text-sm text-muted-foreground`}>{sd}</td></tr>)}</FragmentRows>)}</tbody></table></div>
    {hasSplit && <p className="rounded border-2 p-2 text-base font-bold" style={{ borderColor: "hsl(var(--brass))", background: "hsl(var(--accent))", color: "hsl(30 60% 22%)" }} data-testid="text-finance-split-note">내점/수거·배달과 정액권/그 외 결제는 같은 총액을 다른 기준으로 나눈 것입니다. 두 분류를 서로 더하지 마세요.</p>}
  </Shell>;
}

function ChangeRow({ ch }: { ch: FinanceMetricChange }) {
  const amt = unitText(ch.amount, ch.unit, true);
  const up = fin(ch.amount) && (ch.amount as number) > 0, down = fin(ch.amount) && (ch.amount as number) < 0;
  const color = up ? "hsl(var(--sector-2))" : down ? "hsl(var(--destructive))" : undefined;
  return <tr className="border-t">
    <th scope="row" className={th}>{ch.label}{ch.unit === "%p" && <span className="block text-xs font-normal text-muted-foreground">%p = 퍼센트포인트</span>}</th>
    <td className={`${td} text-right num`}>{unitText(ch.previous, ch.unit === "%p" ? "%" : ch.unit) ?? "기록 없음"}</td>
    <td className={`${td} text-right num font-semibold`}>{unitText(ch.current, ch.unit === "%p" ? "%" : ch.unit) ?? "기록 없음"}</td>
    <td className={`${td} text-right num font-bold`} style={{ color }}>{amt ?? "계산 불가"}</td>
    <td className={`${td} text-right num font-bold`} style={{ color }}>{fin(ch.percent) ? `${(ch.percent as number) > 0 ? "+" : ""}${num(ch.percent as number)}%` : "계산 불가"}</td>
  </tr>;
}

export function FinanceComparisonTable({ a, mode }: { a: FinanceAnalysis; mode: FinanceFilterInputMode }) {
  return <Shell step="2" title="기간 비교 · 단가 · 신규와 재방문" desc={mode === "year" ? "연간은 전년 같은 기간과 비교합니다." : mode === "week" ? "전주 및 전년 동주(월~일 7일)와 비교합니다." : "전월과 전년 같은 기간을 비교합니다. 일별은 같은 날짜를 비교하며 없는 날짜는 월말로 맞춥니다."} testId="table-finance-compare">
    <p className="text-sm rounded border p-2" style={{ background: "hsl(var(--accent))" }}>증감률은 이전 값이 0이면 나눌 수 없어 <b>계산 불가</b>로 표시합니다. 단위 <b>%p(퍼센트포인트)</b>는 비율끼리의 차이입니다. 예: 재방문율 30%에서 35%로 오르면 +5%p입니다.</p>
    {!a.comparisons.length && <p className="text-sm p-3 rounded border border-dashed">비교할 이전 기간 자료가 서버에서 오지 않았습니다.</p>}
    {a.comparisons.map((cmp, i) => <div key={`${cmp.label}-${i}`} className="overflow-x-auto"><table className="w-full text-base min-w-[640px]">
      <caption className="text-left font-bold py-1">{cmp.label} 비교 <span className="num font-normal text-muted-foreground">({cmp.period})</span></caption>
      <thead><tr className="border-b"><th scope="col" className={th}>항목</th><th scope="col" className={`${th} text-right`}>이전 값</th><th scope="col" className={`${th} text-right`}>현재 값</th><th scope="col" className={`${th} text-right`}>증감액</th><th scope="col" className={`${th} text-right`}>증감률</th></tr></thead>
      <tbody>{cmp.changes.length ? cmp.changes.map(ch => <ChangeRow key={ch.key} ch={ch} />) : <tr><td colSpan={5} className="p-3 text-sm">비교 항목이 없습니다.</td></tr>}</tbody></table></div>)}
  </Shell>;
}

export function FinanceTopCustomersTable({ a, mode }: { a: FinanceAnalysis; mode: FinanceFilterInputMode }) {
  const [limit, setLimit] = useState(10);
  const n = mode === "year" ? 10 : limit, list = a.topCustomers.slice(0, n);
  return <Shell step="3" title="상위 고객" desc="선택 기간 누적 금액이 많은 순서입니다. 다른 기간 금액은 합치지 않습니다." testId="table-finance-top">
    {mode !== "year" ? <div className="flex gap-2 items-center" role="group" aria-label="상위 고객 표시 인원"><span className="text-sm">표시 인원</span>{[3, 4, 5, 6, 7, 8, 9, 10].map(k => <button key={k} className="chip" data-testid={`button-top-${k}`} data-on={limit === k} aria-pressed={limit === k} onClick={() => setLimit(k)}>{k}명</button>)}</div> : <p className="text-sm">연간은 상위 10명을 표시합니다.</p>}
    <div className="overflow-x-auto"><table className="w-full text-base min-w-[760px]"><caption className="sr-only">상위 고객 표</caption>
      <thead><tr className="border-b"><th scope="col" className={th}>순위</th><th scope="col" className={th}>고객</th><th scope="col" className={th}>전화</th><th scope="col" className={`${th} text-right`}>누적 금액</th><th scope="col" className={`${th} text-right`}>방문 / 점수</th><th scope="col" className={th}>재방문</th><th scope="col" className={`${th} text-right`}>평균 간격</th></tr></thead>
      <tbody>{list.length ? list.map((c, i) => <tr key={c.customerId} className="border-t" data-testid={`row-top-${i + 1}`}>
        <td className={`${td} num font-bold`}>{i + 1}</td>
        <td className={td}>{c.name}</td>
        <td className={`${td} num`}>{c.phone}</td>
        <td className={`${td} text-right num font-bold`}>{won(c.total)}</td>
        <td className={`${td} text-right num`}>{num(c.visits, 0)}회 / {num(c.itemCount, 0)}점</td>
        <td className={td}>{c.returning ? "재방문" : "신규"}</td>
        <td className={`${td} text-right num`}>{days(c.averageRevisitDays)}</td>
      </tr>) : <tr><td colSpan={7} className="p-4 text-sm">이 기간에는 상위 고객 기록이 없습니다.</td></tr>}</tbody></table></div>
  </Shell>;
}

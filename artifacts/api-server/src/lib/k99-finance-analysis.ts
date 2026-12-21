import type { FinanceFilterInput, FinanceMetrics, FinanceAnalysis } from "@workspace/api-zod";
import type { PreviewState } from "./k99-types";
import { financeDetails } from "./k99-finance-details";
type Order = PreviewState["orders"][number];
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const countItems = (orders: Order[]) => sum(orders.map(o => sum(o.items.map(i => i.quantity))));
const round = (value: number) => Math.round(value * 100) / 100;
const timestamp = (day: string) => Date.parse(day + "T00:00:00Z");
export function comparisonPeriod(period: string, months: number) {
  const [year, month = 1, day = 1] = period.split("-").map(Number);
  const start = new Date(Date.UTC(year!, month! - 1 + months, 1));
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(day!, last));
  return start.toISOString().slice(0, period.length);
}
/** 저장 상태를 변경하지 않는 확정 접수 조회 집계. 같은 한국 날짜의 여러 접수는 한 번의 방문이다. */
export function financeAnalysis(state: PreviewState, filter: FinanceFilterInput, current: Order[], base: Order[],
  getSalesDay: (order: Order) => string): FinanceAnalysis {
  const dayCache = new Map<Order, string>(), customers = new Map(state.customers.map(c => [c.id, c]));
  const salesDay = (order: Order) => {
    if (!dayCache.has(order)) dayCache.set(order, getSalesDay(order));
    return dayCache.get(order)!;
  };
  const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(timestamp(day))
    && new Date(timestamp(day)).toISOString().slice(0, 10) === day;
  const history = new Map<string, string[]>();
  for (const order of state.orders) {
    if (order.historyImport || order.status === "draft") continue;
    const day = salesDay(order);
    if (!validDay(day)) continue;
    const dates = history.get(order.customerId) ?? [];
    dates.push(day); history.set(order.customerId, dates);
  }
  for (const [id, dates] of history) history.set(id, [...new Set(dates)].sort());
  const customerRows = (orders: Order[]) => {
    const groups = new Map<string, Order[]>();
    for (const order of orders) {
      const group = groups.get(order.customerId) ?? [];
      group.push(order); groups.set(order.customerId, group);
    }
    return [...groups].map(([id, list]) => {
      const dates = [...new Set(list.map(salesDay).filter(validDay))].sort(), gaps: number[] = [];
      for (const day of dates) {
        const days = history.get(id) ?? [];
        let lo = 0, hi = days.length;
        while (lo < hi) { const mid = (lo + hi) >>> 1; if (days[mid]! < day) lo = mid + 1; else hi = mid; }
        const previous = days[lo - 1];
        if (previous) gaps.push((timestamp(day) - timestamp(previous)) / 86400000);
      }
      const customer = customers.get(id), latest = [...list].sort((a, b) => salesDay(b).localeCompare(salesDay(a)))[0]!;
      return { customerId: id, name: customer?.name ?? latest.customerName, phone: customer?.phone ?? latest.customerPhone,
        total: sum(list.map(o => o.total)), visits: dates.length, itemCount: countItems(list),
        returning: gaps.length > 0, averageRevisitDays: gaps.length ? round(sum(gaps) / gaps.length) : null, gaps };
    });
  };
  const metrics = (orders: Order[]): FinanceMetrics => {
    const rows = customerRows(orders), gaps = rows.flatMap(row => row.gaps);
    const total = sum(orders.map(o => o.total)), itemCount = countItems(orders), returning = rows.filter(r => r.returning).length;
    return { total, customerCount: rows.length, itemCount, orderCount: orders.length,
      newCustomerCount: rows.length - returning, returningCustomerCount: returning,
      revisitRate: rows.length ? round(returning / rows.length * 100) : 0,
      averageRevisitDays: gaps.length ? round(sum(gaps) / gaps.length) : null,
      averageItemPrice: itemCount ? round(total / itemCount) : 0, averageCustomerSpend: rows.length ? round(total / rows.length) : 0,
      walkInTotal: sum(orders.filter(o => !o.delivery).map(o => o.total)),
      deliveryTotal: sum(orders.filter(o => o.delivery).map(o => o.total)),
      voucherTotal: sum(orders.filter(o => o.paymentMethod === "voucher").map(o => o.total)),
      nonVoucherTotal: sum(orders.filter(o => o.paymentMethod !== "voucher").map(o => o.total)) };
  };
  const now = metrics(current);
  const definitions = [
    ["total", "총 세탁 금액", "원"], ["customerCount", "이용 고객", "명"], ["itemCount", "세탁물 점수", "점"],
    ["orderCount", "접수 건수", "건"], ["averageItemPrice", "세탁물 1점당 평균 세탁비", "원"],
    ["averageCustomerSpend", "고객 1인당 평균 세탁비", "원"], ["newCustomerCount", "신규 고객", "명"],
    ["returningCustomerCount", "재방문 고객", "명"], ["revisitRate", "재방문율", "%p"], ["averageRevisitDays", "평균 재방문 간격", "일"],
  ] as const;
  const shiftWeekRange = (day: string, deltaDays: number) => {
    const baseDate = new Date(`${day}T00:00:00Z`);
    const dow = baseDate.getUTCDay();
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const start = new Date(baseDate.getTime() + (diffToMon + deltaDays) * 86400000);
    const end = new Date(start.getTime() + 6 * 86400000);
    const s = start.toISOString().slice(0, 10), e = end.toISOString().slice(0, 10);
    return { period: `${s} ~ ${e}`, matches: (d: string) => d >= s && d <= e };
  };
  const periods: { label: string; period: string; matches: (d: string) => boolean }[] = filter.mode === "year"
    ? (() => { const p = comparisonPeriod(filter.period, -12); return [{ label: "전년", period: p, matches: (d: string) => d.startsWith(p) }]; })()
    : filter.mode === "week"
      ? [
          { label: "전주", ...shiftWeekRange(filter.period, -7) },
          { label: "전년 동주", ...shiftWeekRange(filter.period, -364) },
        ]
      : [
          (() => { const p = comparisonPeriod(filter.period, -1); return { label: filter.mode === "day" ? "전월 같은 날" : "전월", period: p, matches: (d: string) => d.startsWith(p) }; })(),
          (() => { const p = comparisonPeriod(filter.period, -12); return { label: filter.mode === "day" ? "전년 같은 날" : "전년 동월", period: p, matches: (d: string) => d.startsWith(p) }; })(),
        ];
  return { current: now,
    details: financeDetails(current, periods.map(p => ({ label: p.label, period: p.period, orders: base.filter(o => p.matches(salesDay(o))) })),
      orders => customerRows(orders).map(({ gaps: _gaps, ...row }) => row)),
    comparisons: periods.map(({ label, period, matches }) => {
    const previous = metrics(base.filter(o => matches(salesDay(o))));
    return { label, period, metrics: previous, changes: definitions.map(([key, title, unit]) => {
      const a = now[key], b = previous[key], amount = a === null || b === null ? null : round(a - b);
      return { key, label: title, unit, current: a, previous: b, amount,
        percent: amount === null || b === null || b === 0 ? null : round(amount / Math.abs(b) * 100) };
    }) };
  }), topCustomers: customerRows(current).sort((a, b) => b.total - a.total || b.visits - a.visits || a.customerId.localeCompare(b.customerId))
    .slice(0, 10).map(({ gaps: _gaps, ...row }) => row), notes: [
      "확정 접수 금액 기준이며 실제 수납액이 아닙니다. 가접수·가져온 과거 접수는 제외하고 정액권 구매액·혜택은 중복 합산하지 않습니다.",
      "비교 표는 현재와 같은 검색·상태·결제 조건을 적용합니다. 연간은 전년 연간과 비교하며 전월 비교는 월별에서 확인합니다. 없는 날짜는 해당 월의 마지막 날과 비교합니다.",
      "재방문은 저장된 확정 접수 이력의 이전 한국 날짜 이용이 확인된 고객입니다. 기간 내 신규 방문 후 다시 온 고객도 재방문으로 구분하며 신규·재방문 고객은 중복 없이 합계합니다.",
      "이용 횟수는 한국 날짜별 방문 수입니다. 평균 재방문 간격은 선택 기간 방문과 그 직전 방문 사이의 일수 평균이며 같은 날 여러 접수는 한 번으로 계산합니다.",
      "순위의 누적 금액·이용 횟수·점수는 선택 기간 기준입니다. 비교 기준이 0이거나 간격 이력이 없으면 증감률·간격을 계산 불가로 표시합니다.",
      "내점·수거배달은 접수 방식별 구분이고 정액권·그 외 결제는 결제 방식별 구분입니다. 두 구분을 서로 더하지 않으며 정액권 충전액을 세탁 금액에 다시 합산하지 않습니다.",
      "품목별 매출·점당 가격은 할인 후 확정 접수 금액을 품목의 할인 전 금액 비율로 원 단위 배분한 참고값입니다. 배분 기준이 없는 기록은 계산 불가이며 원본 금액·명품 가격은 변경하지 않습니다.",
      "기여도는 기간 총 세탁 금액에서 해당 고객 금액이 차지하는 비율입니다. 기여도 영향(%p)은 고객별 증감액을 비교 기간 전체 금액으로 나눈 값으로, 실제 원인이나 수납을 뜻하지 않습니다.",
      "인기 품목은 점수 상위 5종, VIP는 기간 금액 상위 10명입니다. 기여도 변동 고객은 첫 비교 기간 대비 증감액 절대값 상위 10명이며 현재 이용이 없는 이전 고객도 포함합니다.",
    ] };
}

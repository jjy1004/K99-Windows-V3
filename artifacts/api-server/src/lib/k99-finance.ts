import type { FinanceFilterInput } from "@workspace/api-zod";
import { fail, type PreviewState } from "./k99-types";
import { financeAnalysis } from "./k99-finance-analysis";

export function financeDay(s: string) {
  return Number.isFinite(Date.parse(s)) ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date(s)) : "";
}
/** 한국 날짜(YYYY-MM-DD)가 속한 월~일 7일 주간 범위를 반환한다. */
export function financeWeekRange(day: string): { start: string; end: string } {
  const base = new Date(`${day}T00:00:00Z`);
  const dow = base.getUTCDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(base.getTime() + diffToMonday * 86400000);
  const sun = new Date(mon.getTime() + 6 * 86400000);
  return { start: mon.toISOString().slice(0, 10), end: sun.toISOString().slice(0, 10) };
}
export function financeReport(state: PreviewState, filter: FinanceFilterInput) {
  const { mode, period } = filter;
  const pattern = mode === "year" ? /^\d{4}$/ : mode === "month" ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
  const fullDay = period + (mode === "year" ? "-01-01" : mode === "month" ? "-01" : "");
  if (!pattern.test(period) || Number(period.slice(0, 4)) < 1900 || financeDay(`${fullDay}T00:00:00+09:00`) !== fullDay)
    throw fail("유효한 한국 날짜의 집계 기간을 선택하세요.");
  const week = mode === "week" ? financeWeekRange(period) : null;
  const matchesDay = (day: string) => !!day && (week ? day >= week.start && day <= week.end : day.startsWith(period));
  const inPeriod = (at: string) => matchesDay(financeDay(at));
  const query = filter.customer.normalize("NFC").trim().toLowerCase(), numeric = query.replace(/[\s()-]/g, "");
  const matchesCustomer = (name: string, phone: string) => !query || name.normalize("NFC").toLowerCase().includes(query) || phone.includes(query) || (!!numeric && phone.replace(/\D/g, "").includes(numeric));
  const base = state.orders.filter(o => !o.historyImport && o.status !== "draft"
    && (!filter.status || o.status === filter.status) && (!filter.payment || o.paymentMethod === filter.payment)
    && o.number.toLowerCase().includes(filter.number.trim().toLowerCase()) && matchesCustomer(o.customerName, o.customerPhone));
  const orders = base.filter(o => o.salesDate ? matchesDay(o.salesDate) : inPeriod(o.createdAt))
    .sort((a, b) => (b.confirmedAt ?? b.createdAt).localeCompare(a.confirmedAt ?? a.createdAt) || a.number.localeCompare(b.number));
  const customers = state.customers.filter(c => matchesCustomer(c.name, c.phone)), ids = new Set(customers.map(c => c.id));
  const ledger = state.voucherLedger.filter(e => ids.has(e.customerId) && inPeriod(e.at));
  const sum = (fn: (o: (typeof orders)[number]) => number) => orders.reduce((n, o) => n + fn(o), 0);
  return {
    analysis: financeAnalysis(state, filter, orders, base, o => o.salesDate || financeDay(o.createdAt)),
    orders, customerCount: new Set(orders.map(o => o.customerId)).size,
    itemCount: sum(o => o.items.reduce((n, i) => n + i.quantity, 0)),
    total: sum(o => o.total), unpaid: sum(o => o.paymentMethod === "unpaid" ? o.total : 0),
    subtotal: sum(o => o.subtotal ?? o.items.reduce((n, i) => n + i.price * i.quantity, 0)),
    discount: sum(o => o.discountAmount ?? 0), voucherCharged: sum(o => o.voucherCharged ?? 0),
    paidAmount: ledger.reduce((n, e) => n + (e.paidAmount ?? 0), 0),
    bonusAmount: ledger.reduce((n, e) => n + (e.bonusAmount ?? 0), 0),
    ledgerDebits: ledger.reduce((n, e) => n + (e.amount < 0 ? -e.amount : 0), 0),
    unknownCredits: ledger.reduce((n, e) => n + (e.amount > 0 && e.paidAmount === undefined ? e.amount : 0), 0),
    historyComplete: customers.every(c => c.voucherHistoryComplete === true) && !state.voucherLedger.some(e => ids.has(e.customerId) && !financeDay(e.at)),
  };
}

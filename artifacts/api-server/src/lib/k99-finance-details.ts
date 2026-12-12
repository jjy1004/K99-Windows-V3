import type { FinanceAnalysisDetails, FinanceItemBreakdown, FinanceRankedCustomer, FinanceVipCustomer } from "@workspace/api-zod";
import type { PreviewState } from "./k99-types";

type Order = PreviewState["orders"][number];
type Period = { label: string; period: string; orders: Order[] };
const round = (n: number) => Math.round(n * 100) / 100;
const sum = (orders: Order[]) => orders.reduce((n, o) => n + o.total, 0);
const orderCounts = (orders: Order[]) => {
  const counts = new Map<string, number>();
  for (const o of orders) counts.set(o.customerId, (counts.get(o.customerId) ?? 0) + 1);
  return counts;
};
const pct = (change: number | null, previous: number | null) =>
  change === null || previous === null || previous === 0 ? null : round(change / Math.abs(previous) * 100);

/** 확정 접수 금액을 품목 금액 비율로 배분한다. 원 단위 잔여는 큰 소수점 순서로 배정한다. */
export function financeItemBreakdown(orders: Order[]): FinanceItemBreakdown[] {
  const groups = new Map<string, FinanceItemBreakdown>();
  for (const order of orders) {
    const weights = order.items.map(i => i.price * i.quantity);
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const valid = Number.isSafeInteger(order.total) && order.total >= 0 && Number.isFinite(totalWeight) && weights.every(n => Number.isFinite(n) && n >= 0)
      && (totalWeight > 0 || order.total === 0);
    const raw = weights.map(w => totalWeight > 0 ? order.total * w / totalWeight : 0);
    const allocated = raw.map(Math.floor);
    if (valid) {
      const left = order.total - allocated.reduce((a, b) => a + b, 0);
      const indices = raw.map((_, i) => i).sort((a, b) => (raw[b]! - allocated[b]!) - (raw[a]! - allocated[a]!) || a - b);
      for (let i = 0; i < left; i++) allocated[indices[i % indices.length]!]!++;
    }
    order.items.forEach((item, i) => {
      const amountClass = item.amountClass ?? "general";
      const category = typeof item.category === "string" ? item.category : "";
      const key = JSON.stringify([item.name, category, amountClass]);
      const row = groups.get(key) ?? { key, name: item.name, category, amountClass, itemCount: 0, revenue: 0, averageItemPrice: null };
      row.itemCount += item.quantity;
      row.revenue = !valid || row.revenue === null ? null : row.revenue + allocated[i]!;
      row.averageItemPrice = row.revenue === null || !row.itemCount ? null : round(row.revenue / row.itemCount);
      groups.set(key, row);
    });
  }
  return [...groups.values()].sort((a, b) => b.itemCount - a.itemCount || (b.revenue ?? 0) - (a.revenue ?? 0) || a.key.localeCompare(b.key));
}

/** 조회 응답 전용이다. 저장·상태 전환·정액권 정산 또는 고객 계정 조회를 하지 않는다. */
export function financeDetails(current: Order[], periods: Period[],
  customerRows: (orders: Order[]) => FinanceRankedCustomer[]): FinanceAnalysisDetails {
  const currentItems = financeItemBreakdown(current), currentTotal = sum(current);
  const ranked = customerRows(current).sort((a, b) => b.total - a.total || b.visits - a.visits || a.customerId.localeCompare(b.customerId));
  const ranks = new Map(ranked.map((c, i) => [c.customerId, i + 1]));
  const customers = new Map(ranked.map(c => [c.customerId, c]));
  const customerOrders = new Map<string, Order[]>();
  for (const order of current) {
    const list = customerOrders.get(order.customerId) ?? [];
    list.push(order); customerOrders.set(order.customerId, list);
  }
  const previous = periods.map(p => ({ ...p, total: sum(p.orders), orderCounts: orderCounts(p.orders),
    items: new Map(financeItemBreakdown(p.orders).map(i => [i.key, i])),
    customers: new Map(customerRows(p.orders).map(c => [c.customerId, c])),
  }));
  const popularItems = currentItems.slice(0, 5).map((item, i) => ({
    rank: i + 1, item, comparisons: previous.map(p => {
      const old = p.items.get(item.key);
      const count = old?.itemCount ?? 0, revenue = old ? old.revenue : 0;
      const change = item.revenue === null || revenue === null ? null : item.revenue - revenue;
      return { label: p.label, period: p.period, itemCount: count, revenue, averageItemPrice: old?.averageItemPrice ?? (old ? null : 0),
        itemCountChange: item.itemCount - count, itemCountPercent: pct(item.itemCount - count, count),
        revenueChange: change, revenuePercent: pct(change, revenue) };
    }),
  }));
  const makeCustomer = (id: string): FinanceVipCustomer => {
    const currentCustomer = customers.get(id);
    const source = currentCustomer ?? previous.map(p => p.customers.get(id)).find(Boolean)!;
    const row = currentCustomer ?? { customerId: id, name: source.name, phone: source.phone, total: 0, visits: 0,
      itemCount: 0, returning: false, averageRevisitDays: null };
    const share = currentTotal ? round(row.total / currentTotal * 100) : 0;
    return { ...row, rank: ranks.get(id) ?? null, orderCount: customerOrders.get(id)?.length ?? 0,
      share, averageItemPrice: row.itemCount ? round(row.total / row.itemCount) : 0,
      items: financeItemBreakdown(customerOrders.get(id) ?? []),
      comparisons: previous.map(p => {
        const old = p.customers.get(id), total = old?.total ?? 0, itemCount = old?.itemCount ?? 0;
        const previousShare = p.total ? round(total / p.total * 100) : 0, amount = row.total - total;
        return { label: p.label, period: p.period, total, itemCount, orderCount: p.orderCounts.get(id) ?? 0, visits: old?.visits ?? 0,
          averageItemPrice: itemCount ? round(total / itemCount) : 0, amount, percent: pct(amount, total),
          share: previousShare, shareChange: round(share - previousShare), contributionImpact: p.total ? round(amount / p.total * 100) : null };
      }) };
  };
  const candidates = new Set([...customers.keys(), ...(previous[0]?.customers.keys() ?? [])]);
  const changing = [...candidates].map(makeCustomer).filter(c => c.comparisons[0]?.amount !== 0);
  changing.sort((a, b) => Math.abs(b.comparisons[0]?.amount ?? 0) - Math.abs(a.comparisons[0]?.amount ?? 0)
    || a.customerId.localeCompare(b.customerId));
  return { popularItems, vipCustomers: ranked.slice(0, 10).map(c => makeCustomer(c.customerId)), changingCustomers: changing.slice(0, 10) };
}

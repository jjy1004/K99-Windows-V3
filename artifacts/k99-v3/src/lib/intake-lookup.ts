import type { Customer, Order } from "@workspace/api-client-react";
import { normalizeFullwidth, normalizeLookupText } from "@workspace/k99-core/import-values";

const normalized = (s: string) => normalizeLookupText(s).toLocaleLowerCase("ko-KR");
const phoneMatches = (phone: string, query: string) => {
  const q = normalizeFullwidth(query);
  const digits = q.replace(/\D/g, "");
  return /^[+\d()\s-]+$/.test(q) && digits.length >= 4 && normalizeFullwidth(phone).replace(/\D/g, "").endsWith(digits);
};

export function intakeLookup(customers: Customer[], orders: Order[], query: string) {
  const term = normalized(query);
  if (!term) return { customers: [], orders: [], totalCustomers: 0, totalOrders: 0 };
  const allCustomers = customers.filter(c => normalized(c.name).includes(term) || phoneMatches(c.phone, term));
  const allOrders = orders.filter(o => normalized(o.number).includes(term) || normalized(o.customerName).includes(term)
    || phoneMatches(o.customerPhone, term) || o.items.some(i => normalized(i.name).includes(term)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    customers: allCustomers.slice(0, 40),
    orders: allOrders.slice(0, 40),
    totalCustomers: allCustomers.length,
    totalOrders: allOrders.length,
  };
}

/** 전용 팝업: 접수번호로 찾더라도 같은 고객의 접수 이력 전체를 함께 조회한다. */
export function customerReceptionLookup(customers: Customer[], orders: Order[], query: string) {
  const term = normalized(query);
  if (!term) return { customers: [], orders: [] };
  const ids = new Set(customers.filter(c => normalized(c.name).includes(term) || phoneMatches(c.phone, term)).map(c => c.id));
  for (const order of orders) {
    if (normalized(order.number).includes(term) || normalized(order.customerName).includes(term) || phoneMatches(order.customerPhone, term)
        || (order.manualTag && (normalized(String(order.manualTag.customerNumber)) === term || order.manualTag.items.some(i => i.numbers.some(n => normalized(n) === term)))))
      ids.add(order.customerId);
  }
  return {
    customers: customers.filter(c => ids.has(c.id)),
    orders: orders.filter(o => ids.has(o.customerId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export function lookupNoteEntry(text: string, orderNumber?: string, at = new Date()) {
  const content = text.normalize("NFC").trim();
  if (!content) throw new Error("추가할 특이사항을 입력하세요.");
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23",
  }).format(at);
  return `[${stamp}${orderNumber ? ` · 접수 ${orderNumber}` : " · 고객 공통"}]\n${content}`;
}

export function appendLookupNote(existing: string, entry: string) {
  // 응답이 끊긴 동일 저장 재시도는 이미 기록된 항목을 다시 덧붙이지 않는다.
  if (existing.includes(entry)) return existing;
  const next = existing ? `${existing}\n\n${entry}` : entry;
  if (next.length > 2000) throw new Error("기존 기록과 합쳐 2,000자를 넘습니다. 새로 입력한 내용을 줄여 주세요. 기존 기록은 지우지 않았습니다.");
  return next;
}

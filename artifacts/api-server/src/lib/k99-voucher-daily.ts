import type { VoucherDailyTransaction } from "@workspace/api-zod";
import type { PreviewState } from "./k99-types";

const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });

/** 조회 전용. 현재 잔액에서 원장 기록의 역순으로 증감을 되짚으며 저장·차감·재정산하지 않는다. */
export function dailyVoucherDetails(state: Pick<PreviewState, "customers" | "orders" | "voucherLedger">, customerId: string, issuedDate: string) {
  const customer = state.customers.find(c => c.id === customerId);
  if (!customer) throw new Error("고객 정보를 확인할 수 없습니다.");
  let running = customer.balance;
  let uncertain = !Number.isSafeInteger(running) || running < 0;
  let invalidDates = 0;
  const dailyTransactions: VoucherDailyTransaction[] = [];
  const entries = state.voucherLedger.filter(e => e.customerId === customerId);
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]!;
    if (!Number.isSafeInteger(entry.amount)) throw new Error("정액권 원장 금액을 확인해 주세요.");
    const after = running, before = after - entry.amount;
    uncertain ||= !Number.isSafeInteger(before) || before < 0;
    running = before;
    const at = new Date(entry.at);
    if (!Number.isFinite(at.getTime())) { invalidDates++; continue; }
    if (day.format(at) !== issuedDate || entry.amount === 0) continue;
    const matches = state.orders.filter(o => o.customerId === customerId && entry.reason === `${o.number} 접수 정산`);
    const order = matches.length === 1 && entry.requestAmount === undefined ? matches[0] : undefined;
    dailyTransactions.push({
      at: entry.at, amount: entry.amount,
      description: order ? `${entry.reason} · ${order.items.map(i => `${i.name} × ${i.quantity}`).join(" / ")}` : entry.reason || "항목 기록 없음",
      itemBasis: order ? "current-order" : "ledger-reason",
      balanceBefore: uncertain ? null : before, balanceAfter: uncertain ? null : after,
    });
  }
  dailyTransactions.reverse();
  const notices = [
    ...(dailyTransactions.some(e => e.itemBasis === "current-order") ? ["접수 품목은 현재 연결 접수의 참고 정보입니다. 차감 당시 품목별 금액은 원장에 별도 기록되어 있지 않아 추정하지 않았습니다."] : []),
    ...(invalidDates ? [`날짜를 확인할 수 없는 원장 ${invalidDates}건은 당일 명세에 포함하지 않았습니다.`] : []),
    ...(dailyTransactions.some(e => e.balanceBefore === null) ? ["원장과 현재 잔액만으로 확정할 수 없는 잔액 흐름은 미확인으로 표시했습니다."] : []),
  ];
  return { dailyTransactions, ...(notices.length ? { dailyNotice: notices.join(" ") } : {}) };
}

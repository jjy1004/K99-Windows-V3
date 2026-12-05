import type { Customer, VoucherEntry } from "./k99-types";

/** 확인된 두 구매 구간만 보너스를 적용한다. 차감·정산에는 적용하지 않는다. */
export function voucherCredit(paid: number) {
  return paid === 100000 ? 110000 : paid === 200000 ? 230000 : paid;
}

export function firstVoucherPurchase(customer: Customer, ledger: VoucherEntry[]) {
  const entries = ledger.filter(e => e.customerId === customer.id);
  const purchase = entries.find(e => e.paidAmount !== undefined);
  if (purchase?.firstPurchaseVerified && purchase.paidAmount !== undefined) return {
    firstPurchaseAmount: purchase.paidAmount,
    firstCreditAmount: purchase.amount,
    purchaseStatus: "recorded" as const,
  };
  return {
    firstPurchaseAmount: null, firstCreditAmount: null,
    purchaseStatus: customer.voucherHistoryComplete && !entries.length && customer.balance === 0 ? "not-purchased" as const : "unavailable" as const,
  };
}

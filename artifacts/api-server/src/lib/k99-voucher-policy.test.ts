import assert from "node:assert/strict";
import { firstVoucherPurchase, voucherCredit } from "./k99-voucher-policy";
import type { Customer, VoucherEntry } from "./k99-types";

assert.equal(voucherCredit(100000), 110000);
assert.equal(voucherCredit(200000), 230000);
assert.equal(voucherCredit(50000), 50000);
assert.equal(voucherCredit(-100000), -100000);
const customer: Customer = { id: "test", name: "검증고객", phone: "010-0000-0000", note: "", visits: 0, balance: 0, lastVisit: "", voucherHistoryComplete: true };
assert.equal(firstVoucherPurchase(customer, []).purchaseStatus, "not-purchased");
assert.equal(firstVoucherPurchase({ ...customer, balance: 85000 }, []).firstPurchaseAmount, null);
assert.equal(firstVoucherPurchase({ ...customer, voucherHistoryComplete: undefined }, []).purchaseStatus, "unavailable");
const purchase: VoucherEntry = { customerId: customer.id, amount: 110000, paidAmount: 100000, bonusAmount: 10000, firstPurchaseVerified: true, reason: "검증 충전", at: "2026-12-01T00:00:00Z" };
assert.deepEqual(firstVoucherPurchase(customer, [purchase]), { firstPurchaseAmount: 100000, firstCreditAmount: 110000, purchaseStatus: "recorded" });
assert.equal(firstVoucherPurchase(customer, [{ ...purchase, firstPurchaseVerified: false }]).purchaseStatus, "unavailable");
assert.equal(firstVoucherPurchase(customer, [{ customerId: customer.id, amount: 100000, reason: "과거 충전", at: purchase.at }]).firstPurchaseAmount, null);
assert.equal(firstVoucherPurchase(customer, [purchase, { ...purchase, paidAmount: 200000, amount: 230000, firstPurchaseVerified: false }]).firstPurchaseAmount, 100000);
console.log("정액권 두 구간 환산·차감 비환산·최초 구매 보존·기존 기록 비추정 검사 통과");

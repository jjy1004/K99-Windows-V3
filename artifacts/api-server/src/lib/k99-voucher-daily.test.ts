import assert from "node:assert/strict";
import { dailyVoucherDetails } from "./k99-voucher-daily";
import { effectiveCatalog } from "./k99-catalog";
import { initialState } from "./k99-seed";
import type { VoucherEntry } from "./k99-types";

const state = initialState(), customer = { ...state.customers[0]!, id: "daily-test", balance: 74000 };
state.customers = [customer];
state.orders = [{ ...state.orders[0]!, id: "daily-order", number: "TEST-001", customerId: customer.id, total: 36000,
  items: [{ ...state.orders[0]!.items[0]!, name: "니트·스웨터", price: 9000, quantity: 4 }] }];
const entry = (amount: number, at: string, reason = "TEST-001 접수 정산"): VoucherEntry => ({ customerId: customer.id, amount, at, reason });
const topup = entry(110000, "2026-12-02T01:00:00Z", "10만 원 충전"), debit = entry(-36000, "2026-12-02T01:05:00Z");
state.voucherLedger = [topup, { ...entry(-999, topup.at), customerId: "other" }, debit];
const before = JSON.stringify(state);
const result = dailyVoucherDetails(state, customer.id, "2026-12-02");
assert.deepEqual(result.dailyTransactions.map(e => [e.amount, e.balanceBefore, e.balanceAfter]), [[110000, 0, 110000], [-36000, 110000, 74000]]);
assert(result.dailyTransactions[1]!.description.includes("니트·스웨터 × 4"));
assert.equal(result.dailyTransactions[1]!.itemBasis, "current-order");
assert(result.dailyNotice?.includes("차감 당시"));
assert.equal(JSON.stringify(state), before);

customer.balance = 194000; state.voucherLedger = [{ ...topup, amount: 230000 }, debit];
assert.deepEqual(dailyVoucherDetails(state, customer.id, "2026-12-02").dailyTransactions[1], {
  ...result.dailyTransactions[1], balanceBefore: 230000, balanceAfter: 194000,
});
customer.balance = 110000; state.voucherLedger = [topup, debit, entry(36000, debit.at)];
assert.deepEqual(dailyVoucherDetails(state, customer.id, "2026-12-02").dailyTransactions.map(e => [e.balanceBefore, e.balanceAfter]), [[0, 110000], [110000, 74000], [74000, 110000]]);

customer.balance = 4000; state.voucherLedger = [entry(5000, "2026-12-01T14:59:59Z", "전날"), entry(-1000, "2026-12-01T15:00:00Z", "직접 사용")];
const boundary = dailyVoucherDetails(state, customer.id, "2026-12-02");
assert.equal(boundary.dailyTransactions.length, 1);
assert.equal(boundary.dailyTransactions[0]!.balanceBefore, 5000);
assert.equal(boundary.dailyTransactions[0]!.itemBasis, "ledger-reason");
assert.equal(boundary.dailyTransactions[0]!.description, "직접 사용");
assert.deepEqual(dailyVoucherDetails(state, customer.id, "2026-12-03").dailyTransactions, []);
state.voucherLedger = [entry(-1000, "날짜 미확인")];
assert(dailyVoucherDetails(state, customer.id, "2026-12-02").dailyNotice?.includes("1건"));
state.voucherLedger = [entry(Number.MAX_SAFE_INTEGER + 1, debit.at)];
assert.throws(() => dailyVoucherDetails(state, customer.id, "2026-12-02"), /원장 금액/);
customer.balance = 0; state.voucherLedger = [entry(1000, debit.at)];
assert.equal(dailyVoucherDetails(state, customer.id, "2026-12-02").dailyTransactions[0]!.balanceBefore, null);

const catalogBefore = JSON.stringify(state.catalogOverrides);
const catalog = effectiveCatalog(state);
for (const name of ["니트·스웨터", "바지", "스커트", "남방", "조끼", "스웨터"]) {
  const item = catalog.find(c => c.name === name)!;
  assert(item, name); assert.equal(item.price, 15000, name); assert.equal(item.premiumPrice, 24000, name);
  assert.equal(item.revision, 1, "구 단가 편집기의 충돌 검증 기준도 갱신");
}
for (const [name, price] of [["운동화 일반 세탁", 9000], ["운동화 프리미엄 세탁", 18000], ["어그부츠 샌들", 39000], ["하프 어그 부츠", 49000]] as const) assert.equal(catalog.find(c => c.name === name)!.price, price);
assert.equal(catalog.find(c => c.name === "하프패딩")!.premiumPrice, 48000);
assert.equal(JSON.stringify(state.catalogOverrides), catalogBefore);
assert.equal(state.orders[0]!.items[0]!.price, 9000);
const custom = { ...catalog.find(c => c.id === "knit")!, price: 17000, premiumPrice: 26000, revision: 3 };
assert.equal(effectiveCatalog({ catalogOverrides: [custom] }).find(c => c.id === "knit")!.price, 17000);
console.log("통과: 원장 읽기 전용·2개 충전 구간·차감/환원·같은 시각 순서·한국 자정·타 고객 제외·빈 명세·불명 기록·5개 단가·기타 단가/과거 접수/관리자 저장값 보존");

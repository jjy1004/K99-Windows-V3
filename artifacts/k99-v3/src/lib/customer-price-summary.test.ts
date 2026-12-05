import assert from "node:assert/strict";
import { customerPriceItem, customerPriceSummary, isCurrentVideoEnd, monitorVideo } from "./customer-monitor";
const items = [
  { name: "정장 상의", quantity: 1, amount: 10000, generalPrice: 10000, premiumExtra: 5000 },
  { name: "와이셔츠", quantity: 2, amount: 8000, generalPrice: 4000, premiumExtra: 2000 },
  { name: "운동화", quantity: 1, amount: 8000, generalPrice: 8000, premiumExtra: 7000 },
];
const original = JSON.stringify(items);
assert.equal(customerPriceSummary(items, {}).total, 26000);
assert.equal(customerPriceSummary(items, { discountEnabled: true, discountPercent: 10 }).total, 23400);
assert.equal(customerPriceSummary(items, { discountEnabled: true, discountPercent: 10 }).discountAmount, 2600);
assert.equal(customerPriceSummary(items, { discountEnabled: true, discountPercent: 10, discountMinTotal: 30000 }).total, 26000);
const pending = [...items, { name: "입력 중 자유 품목", quantity: 2, amount: 6000 }];
assert.equal(customerPriceSummary(pending, {}).total, 32000, "추가 버튼을 누르기 전 입력 가격도 표시 전용 합계에 포함");
assert.equal(customerPriceSummary([...items, { name: "가격 미입력", quantity: 1, amount: NaN }], {}).amountsComplete, false);
assert.equal(customerPriceSummary([{ name: "잘못된 금액", quantity: 1, amount: -1 }], {}).amountsComplete, false);
const premium = customerPriceItem({ name: "정장 상의", category: "정장", quantity: 2, price: 15000, amountClass: "premium" }, [{ id: "suit", name: "정장 상의", category: "정장", price: 10000, premiumPrice: 15000 }]);
assert.equal(premium.generalPrice, 10000); assert.equal(premium.premiumExtra, 5000); assert.equal(premium.amount, 30000);
assert.equal(customerPriceSummary([premium], {}).total, 30000, "실제 선택 가격·수량의 금액으로 합산");
assert.equal(JSON.stringify(items), original, "원본 접수 품목은 수정하지 않는다");
const state = { ts: 1, seq: 1, storeName: "가상", mode: "order" as const, items, general: 26000, premium: 0, total: 26000,
  video: { key: "laundry" as const, label: "세탁 안내", url: "/old.mp4", playId: "old" },
  waitingVideo: { key: "waiting" as const, label: "대기", url: "/waiting.mp4" } };
assert.equal(monitorVideo(state, null), undefined, "가격 안내 중에는 안내/대기 영상을 선택하지 않는다");
assert.equal(isCurrentVideoEnd(state, { url: "/old.mp4", playId: "old" }), false, "이전 영상 종료가 가격 안내를 덮어쓰지 않는다");
console.log("통과: 단가/품목 금액·실제 선택 가격·입력 중 합계·할인·미입력 보호·영상 중단 모드·기존 접수 값 보존");

import assert from "node:assert/strict";
import { initialState } from "./k99-seed";
import { manualTagSheet, nextFreeTagNumber, tagSettings } from "./k99-manual-tags";
import { stageFirstPhotoTag } from "./k99-tag-policy";
import type { Order } from "./k99-types";

const state = initialState();
state.settings.laundryTagMode = "manual";
state.settings.tagEnabled = false;
state.settings.manualTagNextNumber = 2;
// 구형 고객별 번호가 이미 배정된 접수는 재번호 없이 그대로 이어야 한다.
state.manualTagRegistry = {
  customers: { "tag-customer": { number: 1, nextItem: 1 } },
  orders: {
    "tag-order": { customerId: "tag-customer", items: {} },
    "tag-next-order": { customerId: "tag-customer", items: {} },
  },
};
const item = { id: "tag-shirt", name: "셔츠", quantity: 2, price: 9000, category: "의류", note: "", material: "면", color: "흰색" };
const order: Order = { ...state.orders[0]!, id: "tag-order", customerId: "tag-customer", items: [item], photos: [] };
const originals = JSON.stringify({ orders: state.orders, customers: state.customers, ledger: state.voucherLedger, order });
const first = manualTagSheet(state, order);
assert.deepEqual(first.items[0]!.numbers, ["1-1", "1-2"]);
assert.deepEqual(manualTagSheet(state, order), first);
assert.equal(state.settings.manualTagNextNumber, 2);
assert.equal(JSON.stringify({ orders: state.orders, customers: state.customers, ledger: state.voucherLedger, order }), originals);
const next = manualTagSheet(state, { ...order, id: "tag-next-order", items: [{ ...item, quantity: 1 }] });
assert.deepEqual(next.items[0]!.numbers, ["1-3"]);
assert.equal(next.customerNumber, 1);
item.quantity = 1;
assert.deepEqual(manualTagSheet(state, order).items[0]!.numbers, ["1-1"]);
item.quantity = 3;
assert.deepEqual(manualTagSheet(state, order).items[0]!.numbers, ["1-1", "1-2", "1-4"]);
const settings = { ...state.settings, manualTagNextNumber: 1 };
tagSettings(state, settings);
assert.equal(settings.manualTagNextNumber, 2);
assert.equal(settings.tagEnabled, false);
state.settings = settings;
const another = manualTagSheet(state, { ...order, id: "tag-other-order", customerId: "tag-other-customer" });
assert.equal(another.customerNumber, 2);
assert.equal(state.settings.manualTagNextNumber, 3);
const same = { ...state.settings };
tagSettings(state, same);
assert.equal(same.manualTagNextNumber, 3);
for (const invalid of [0, 10001, 1.5, NaN]) assert.throws(() => nextFreeTagNumber(state, invalid), /1~10000/);
assert.equal(nextFreeTagNumber(state, 10000), 10000);
for (const mode of ["manual", "none"] as const) {
  state.settings = { ...state.settings, laundryTagMode: mode, tagEnabled: true };
  assert.equal(stageFirstPhotoTag(state, order, item, "photo", () => assert.fail("라벨 발행 금지")), null);
}
state.settings.laundryTagMode = "label";
state.settings.tagEnabled = true;
const documents: string[] = [];
const tag = stageFirstPhotoTag(state, order, item, "photo", (_id, html) => documents.push(html));
assert(tag);
assert.equal(stageFirstPhotoTag(state, order, item, "photo-again", () => assert.fail("중복 라벨")), null);
assert.equal(documents.length, 1);
for (const text of ["소재 면", "색상 흰색", order.number, "width:30mm"]) assert(documents[0]!.includes(text));
assert(!documents[0]!.includes('class="manual-tag"'));
const receipts = initialState();
receipts.settings.laundryTagMode = "manual";
receipts.settings.manualTagNextNumber = 3;
const three = { ...order, id: "receipt-three", items: [1, 2, 3].map(n => ({ ...item, id: `three-${n}`, quantity: 1 })) };
const threeSheet = manualTagSheet(receipts, three);
assert.equal(three.number, order.number);
assert.deepEqual(threeSheet.items.flatMap(i => i.numbers), ["3-1", "3-2", "3-3"]);
assert.deepEqual(manualTagSheet(receipts, three), threeSheet);
assert.equal(receipts.settings.manualTagNextNumber, 4);
const four = manualTagSheet(receipts, { ...three, id: "receipt-four", items: [{ ...item, quantity: 3 }] });
assert.deepEqual(four.items[0]!.numbers, ["4-1", "4-2", "4-3"]);
const changed = { ...receipts.settings, manualTagNextNumber: 20 };
tagSettings(receipts, changed);
receipts.settings = changed;
assert.equal(manualTagSheet(receipts, { ...three, id: "receipt-twenty" }).customerNumber, 20);
assert.deepEqual(manualTagSheet(receipts, three), threeSheet);
three.items.push({ ...item, id: "three-added", quantity: 2 });
assert.deepEqual(manualTagSheet(receipts, three).items[3]!.numbers, ["3-4", "3-5"]);
assert.equal(nextFreeTagNumber(receipts, 3), 5);
state.manualTagRegistry = { customers: Object.fromEntries(Array.from({ length: 10000 }, (_, i) => [`customer-${i}`, { number: i + 1, nextItem: 1 }])), orders: {} };
assert.equal(nextFreeTagNumber(state, 1), null);
state.settings.laundryTagMode = "manual";
assert.throws(() => manualTagSheet(state, { ...order, customerId: "no-free-number" }), /모두 사용/);
process.stdout.write("수기택 번호·재조회·수량 변경·기존 자료 보존·10000 경계·첫 촬영 발행 회귀 검사 통과\n");

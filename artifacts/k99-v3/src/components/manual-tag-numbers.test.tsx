import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ManualTagItems, ManualTagNumbers, manualTagNumberText } from "./manual-tag-numbers";
import { OrderGridCard } from "./order-grid";
import type { Order } from "@workspace/api-client-react";

const item = (id: string, name: string, quantity = 1) => ({
  id, name, quantity, category: "의류", price: 1000, note: "", material: "", color: "",
});
const order = {
  id: "manual-three",
  manualTag: {
    customerNumber: 3, customerName: "검정 고객", orderNumber: "원접수-001",
    items: [
      { itemId: "a", itemName: "셔츠", numbers: ["3-1"] },
      { itemId: "b", itemName: "바지", numbers: ["3-2", "3-3"] },
    ],
  },
  items: [item("a", "셔츠"), item("b", "바지", 2)],
};
const before = JSON.stringify(order);
assert.equal(manualTagNumberText(order, order.items[0]!), "수기택 3-1");
assert.equal(manualTagNumberText(order, order.items[1]!), "수기택 3-2, 3-3");
assert.equal(manualTagNumberText(order, item("b", "변경된 품목명")), "수기택 3-2");
assert.match(manualTagNumberText(order, item("b", "바지", 3))!, /3-2, 3-3 · 1점 저장 후 번호 확인/);
assert.match(manualTagNumberText(order, item("new", "추가 품목"))!, /미배정 · 1점 저장 후 번호 확인/);
assert.equal(manualTagNumberText({}, order.items[0]!), null);
assert.equal(renderToStaticMarkup(<ManualTagNumbers order={null} item={order.items[0]!} />), "");
assert.equal(renderToStaticMarkup(<ManualTagItems order={{ ...order, manualTag: undefined }} />), "");
const html = renderToStaticMarkup(<ManualTagItems order={{ ...order, items: [...order.items].reverse() }} />);
for (const text of ["셔츠", "바지", "3-1", "3-2, 3-3"]) assert(html.includes(text));
assert(!html.includes("truncate") && !html.includes("line-clamp"));
assert.equal(JSON.stringify(order), before);
const card: Order = {
  ...order, number: "20261204-015", customerName: "검정 고객", customerPhone: "01000000000",
  customerId: "test-customer", createdAt: "2026-12-04T01:00:00.000Z",
  status: "draft", paymentMethod: "cash", total: 3000, note: "", photos: [],
};
const cardBefore = JSON.stringify(card);
for (const status of ["draft", "received", "washing", "ready", "delivered"] as const) {
  const cardHtml = renderToStaticMarkup(<OrderGridCard order={{ ...card, status }} flash={false} busy={false} onOpen={() => {}} actions={null} />);
  assert(cardHtml.includes("수기 접수번호"));
  for (const number of ["3-1", "3-2", "3-3", "261204"]) assert(cardHtml.includes(number));
  assert(!cardHtml.includes(card.number) && !cardHtml.includes("원접수"));
}
const regular = renderToStaticMarkup(<OrderGridCard order={{ ...card, manualTag: undefined }} flash={false} busy={false} onOpen={() => {}} actions={null} />);
assert(regular.includes("261204") && regular.includes("셔츠") && regular.includes("바지"));
assert(!regular.includes("수기 접수번호") && !regular.includes("수기택"));
assert.equal(JSON.stringify(card), cardBefore);
console.log("통과: 수기 품목·수량별 번호, 순서·품목명 변경, 수량 증감·미저장 안내, 일반 접수 미표시, 원본 배정표 보존");
console.log("통과: 접수·검수·출고 카드의 원접수 번호 비노출, 수기 번호·접수일 유지, 내부 원접수 번호 보존");

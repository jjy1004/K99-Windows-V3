import assert from "node:assert/strict";
import type { Order } from "@workspace/api-client-react";
import { matchOrder } from "./order-grid";

const order = {
  customerName: "12홍길동", customerPhone: "010-0000-5678",
  items: [{ name: "12차 세탁" }, { name: "운동화" }],
} as Order;
for (const query of ["12홍길동", "12차 세탁", "운동화", "5678", "010-0000-5678"]) {
  assert.equal(matchOrder(order, query), true, query);
}
for (const query of ["12다른고객", "5678다른품목", "9999", ""]) {
  assert.equal(matchOrder(order, query), false, query);
}
assert.equal(matchOrder(order, "12홍길동".normalize("NFD")), true);
assert.equal(matchOrder(order, "12차 세탁".normalize("NFD")), true);
const split = { ...order, customerName: "홍길동", customerPhone: "010-0000-0012" };
assert.equal(matchOrder(split, "12홍길동"), true, "전화번호 숫자와 이름을 함께 만족하는 혼합 검색");
assert.equal(matchOrder(split, "12다른고객"), false, "숫자만 일치하면 다른 이름을 강조하지 않음");
console.log("통과: 혼합 이름·품목·순수 전화번호 검색과 한글 정규화, 숫자만 일치하는 혼합 검색의 오선택 방지");

import assert from "node:assert/strict";
import type { Order, StoreSettings, SilentTagResult } from "@workspace/api-client-react";
import { allTagsConfirmed, tagItemStamp } from "./single-item-tag";
import { issueSingleItemTag } from "./single-item-tag-silent";

const items = [
  { id: "one", name: "정장 상의", quantity: 1, price: 8000, material: "울", color: "검정", note: "", amountClass: "general" as const },
  { id: "two", name: "와이셔츠", quantity: 2, price: 3000, material: "면", color: "흰색", note: "", amountClass: "general" as const },
];
const order = { id: "isolated-order", number: "격리-태그", customerName: "격리 확인", items } as Order;
const settings = { storeName: "격리 매장", tagMode: "document" } as StoreSettings;
const original = JSON.stringify(order);
let pages = 0, calls = 0;
const services = {
  pages: async (html: string) => {
    pages++;
    assert.equal((html.match(/<section class="t">/g) ?? []).length, 1);
    assert.ok(html.includes("size:30mm 45mm") && html.includes("manual-single-tag-page"));
    return ["격리 태그 이미지"];
  },
  print: async (request: { id: string; itemId: string; data: { silent: true; pages: string[]; itemStamp: string } }) => {
    calls++;
    assert.equal(request.id, order.id);
    assert.equal(request.data.silent, true);
    assert.deepEqual(request.data.pages, ["격리 태그 이미지"]);
    assert.equal(request.data.itemStamp, tagItemStamp(items.find(item => item.id === request.itemId)!));
    return { state: "submitted", message: "격리 대기열 전달 성공" } as SilentTagResult;
  },
};
const first = await issueSingleItemTag(order, "one", settings, {}, services);
assert.equal(first.one, tagItemStamp(items[0]!));
assert.equal(allTagsConfirmed(items, first), false, "첫 품목만 발행되면 검수 이동 대상 아님");
const final = await issueSingleItemTag(order, "two", settings, first, services);
assert.equal(allTagsConfirmed(items, final), true, "마지막 품목 성공 직후 수동 확인 없이 검수 이동 조건 충족");
assert.deepEqual(first, { one: tagItemStamp(items[0]!) }, "이전 발행 기록 객체를 바꾸지 않음");
assert.equal(calls, 2); assert.equal(pages, 2);
for (const state of ["local-required", "not-installed", "failed", "uncertain"] as const) {
  await assert.rejects(issueSingleItemTag(order, "two", settings, first, {
    ...services, print: async () => ({ state, message: "격리 출력 실패" }),
  }), /격리 출력 실패/);
  assert.equal(allTagsConfirmed(items, first), false, "실패한 품목은 완료로 처리하지 않음");
}
const recovered = await issueSingleItemTag(order, "two", settings, first, {
  ...services, print: async () => ({ state: "already-submitted", message: "기존 대기열 전달 기록" }),
});
assert.equal(allTagsConfirmed(items, recovered), true, "응답 유실 뒤 재시도는 기존 성공 기록으로 완료 복구");
await assert.rejects(issueSingleItemTag(order, "two", settings, first, {
  ...services, print: async () => { throw new Error("격리 통신 실패"); },
}), /격리 통신 실패/);
await assert.rejects(issueSingleItemTag(order, "two", settings, first, {
  ...services, pages: async () => ["첫 장", "둘째 장"], print: async () => assert.fail("여러 장 전송 금지"),
}));
assert.equal(JSON.stringify(order), original, "품목 원본·수량·가격을 변경하지 않음");
process.stdout.write("통과: 선택 품목 1장·30×60mm·무인 페이로드·실패 시 미완료·마지막 품목 자동 완료·응답 유실 복구\n");

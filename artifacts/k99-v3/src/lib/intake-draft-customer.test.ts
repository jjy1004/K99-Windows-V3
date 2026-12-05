import assert from "node:assert/strict";
import type { Customer } from "@workspace/api-client-react";
import { hasPendingCustomerLookup, inlineNewCustomer, phoneInputError, resolveDraftCustomer } from "./intake-draft-customer";

const customer: Customer = {
  id: "isolated-customer", name: "검증가상", phone: "010-0000-0001",
  address: "", note: "기존 메모", visits: 2, balance: 110000, lastVisit: "", voucherHistoryComplete: true,
};
let creates = 0, reloads = 0;
const api = {
  create: async (input: { name: string; phone: string }) => { creates++; return { ...customer, ...input }; },
  reload: async () => { reloads++; return [customer]; },
};
assert.deepEqual(inlineNewCustomer({ name: "  신규가상  ", phone: "010-0000-0002" }, [customer]), { name: "신규가상", phone: "01000000002" });
for (const drafts of [
  { name: null, phone: "01000000002" }, { name: "신규가상", phone: null },
  { name: " ", phone: "01000000002" }, { name: "신규가상", phone: "0002" },
  { name: "신규가상", phone: "01000000002한글" },
  { name: customer.name, phone: "01000000001" }, { name: "다른 이름", phone: "01000000001" },
]) assert.equal(inlineNewCustomer(drafts, [customer]), null);
assert.equal(creates + reloads, 0, "자동 시작 판별만으로 고객·접수를 저장하지 않음");
await assert.rejects(resolveDraftCustomer("", "0001", [], api), /고객명 전체/);
assert.equal(creates + reloads, 0, "불완전 입력은 API로 저장하지 않음");
await assert.rejects(resolveDraftCustomer("검증가상", "01000000001한글", [], api), /한글 이름/);
assert.equal(creates + reloads, 0, "전화번호의 한글을 조용히 제거하여 저장하지 않음");
assert.equal(phoneInputError("010-0000-0001"), "");
assert.match(phoneInputError("0001홍길동"), /입력 내용은 유지/);
assert.equal(hasPendingCustomerLookup(customer, { name: "검증가상", phone: "01000000001" }), false);
assert.equal(hasPendingCustomerLookup(customer, { name: "12검증가상", phone: null }), true);
assert.equal(hasPendingCustomerLookup(customer, { name: null, phone: "01000000001한글" }), true);
const created = await resolveDraftCustomer("  검증가상  ", "010-0000-0001", [], api);
assert.equal(created.name, "검증가상"); assert.equal(created.phone, "01000000001"); assert.equal(creates, 1);
assert.equal(await resolveDraftCustomer("검증가상", "01000000001", [customer], api), customer);
assert.equal(creates, 1, "동일 이름·전화번호의 기존 고객은 재생성하지 않음");
await assert.rejects(resolveDraftCustomer("다른가상", "01000000001", [customer], api), /고객명이 다릅니다/);
assert.equal(creates, 1, "같은 번호의 다른 고객 정보를 덮어쓰거나 임의 연결하지 않음");
const lost = new Error("응답 유실");
assert.equal(await resolveDraftCustomer("검증가상", "01000000001", [], {
  create: async () => { throw lost; }, reload: async () => [customer],
}), customer, "생성 응답만 유실된 경우 동일인 조회로 복구");
await assert.rejects(resolveDraftCustomer("검증가상", "01000000001", [], {
  create: async () => { throw lost; }, reload: async () => [{ ...customer, name: "다른가상" }],
}), error => error === lost, "다른 이름의 동시 등록은 잘못 복구하지 않음");
await assert.rejects(resolveDraftCustomer("검증가상", "01000000001", [], {
  create: async () => { throw lost; }, reload: async () => { throw new Error("조회 실패"); },
}), error => error === lost, "조회까지 실패하면 원래 오류를 숨기지 않음");
assert.equal(customer.balance, 110000); assert.equal(customer.note, "기존 메모");
console.log("통과: 미등록 가접수 고객 연결·입력 검증·동일인 재사용·응답 유실 복구·기존 고객 보존");

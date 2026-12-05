import test from "node:test";
import assert from "node:assert/strict";
import { calculatePrice } from "./pricing.mjs";
import { messageValues, renderMessage, messagePricingWarnings, VOUCHER_GUIDANCE, MESSAGE_VARIABLES } from "./policies.mjs";
const settings = { discountEnabled: true, discountTiers: [{ minTotal: 120000, percent: 8 }, { minTotal: 250000, percent: 12 }] };
test("할인 설정 변경 후 견적·모든 금액 변수·기준 안내를 함께 변경", () => {
  for (const amount of [119999,120000,249999,250000,350000]) {
    const p=calculatePrice(amount,settings), v=messageValues(settings,{amount:p.total,subtotal:amount});
    assert.equal(v.할인금액,p.total.toLocaleString("ko-KR"));
    assert.equal(v.최종세탁비,v.할인금액);assert.equal(v.할인전금액,amount.toLocaleString("ko-KR"));
    assert.equal(v.적용할인율,p.discountRate);assert.equal(v.할인액,p.discountAmount.toLocaleString("ko-KR"));
    assert.match(v.할인기준안내,/120,000원 이상 8%/);assert.match(v.할인기준안내,/250,000원 이상 12%/);
    assert.deepEqual(messagePricingWarnings(v.견적안내,settings,{amount}),[]);
  }
});
test("새 변수 허용·치환 및 저장 원문 불변", () => {
  const source="{할인기준안내}\n{할인전금액} {할인액} {적용할인율}% {할인기준금액} {최종세탁비}\n{정액권안내}";
  const original=source, rendered=renderMessage(source,messageValues(settings,{amount:250000}));
  assert.deepEqual(rendered.unresolved,[]);assert.equal(source,original);
  for (const v of ["할인기준안내","할인전금액","할인액","적용할인율","할인기준금액","최종세탁비","정액권안내"]) assert.ok(MESSAGE_VARIABLES.includes(v));
});
test("고정 조건·구간 상한·적용률·최종 금액 불일치만 보류", () => {
  const c={amount:250000};
  for (const text of ["10만 원 이상 10% 할인","10만 원 이상 10% 할인(정액권과 중복 불가)","10만 원 이상 시 할인율 10%","120,000원 이상 200,000원 미만 8% 할인","15% 할인되었습니다.","할인율: 15%","할인율: 0%","최종 세탁비: 200,000원","전체 품목 합계: 220,000원"])
    assert.ok(messagePricingWarnings(text,settings,c).length,text);
  for (const text of ["120,000원 이상 250,000원 미만 8% 할인","250,000원 이상 12% 할인되었습니다.","최종 세탁비: 220,000원","전체 품목 합계: 250,000원","세탁이 완료되었습니다.","15% 할인을 적용하지 않습니다."])
    assert.deepEqual(messagePricingWarnings(text,settings,c),[],text);
});
test("정액권 안내는 증액 적립이며 할인된 세탁비를 다시 차감하지 않음", () => {
  const c={amount:250000,paymentMethod:"voucher"},v=messageValues(settings,c);
  assert.equal(v.할인금액,"250,000");assert.equal(v.할인액,"0");assert.equal(v.적용할인율,0);
  assert.match(v.견적안내,/중복 적용하지/);
  assert.match(VOUCHER_GUIDANCE,/10만 원 결제 시 11만 원 사용/);assert.match(VOUCHER_GUIDANCE,/20만 원 결제 시 23만 원 사용/);
  assert.deepEqual(messagePricingWarnings(VOUCHER_GUIDANCE,settings,c),[]);
  assert.ok(messagePricingWarnings("250,000원 이상 12% 할인되었습니다.",settings,c).length);
});
test("과거 확정 접수의 금액·정책은 새 설정과 비교해 잘못 차단하지 않음", () => {
  const old={discountEnabled:true,discountTiers:[{minTotal:100000,percent:10},{minTotal:200000,percent:15}]};
  const p=calculatePrice(200000,old), c={amount:p.total,subtotal:200000,pricing:p};
  assert.equal(messageValues(settings,c).최종세탁비,"170,000");
  assert.deepEqual(messagePricingWarnings("200,000원 이상 15% 할인되었습니다. 최종 세탁비: 170,000원",settings,c),[]);
  assert.ok(messagePricingWarnings("12% 할인되었습니다.",settings,c).length);
  const {discountMinTotal,...wireSnapshot}=p;
  assert.equal(messageValues(settings,{...c,pricing:wireSnapshot}).할인기준금액,"200,000");
  const legacy={...c,pricing:{total:170000,discountAmount:30000,discountRate:15}};
  assert.deepEqual(messagePricingWarnings("15% 할인되었습니다.",settings,legacy),[]);
  assert.ok(messagePricingWarnings("할인율: 12%",settings,legacy).length);
});
test("할인 끔·0원·금액 미상은 가짜 금액을 넣지 않음", () => {
  const off={...settings,discountEnabled:false};
  assert.equal(messageValues(off,{amount:250000}).최종세탁비,"250,000");
  assert.ok(messagePricingWarnings("250,000원 이상 12% 할인",off,{amount:250000}).length);
  assert.equal(messageValues(settings,{amount:0}).최종세탁비,"0");
  const v=messageValues(settings,{subtotal:NaN,items:[{name:"금액 미정",price:NaN,quantity:1}]});
  assert.equal(v.최종세탁비,undefined);assert.doesNotMatch(v.품목내역,/NaN/);
});

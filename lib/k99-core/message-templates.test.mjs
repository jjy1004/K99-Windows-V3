import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_MESSAGES, DEFAULT_MESSAGE_TITLES, MESSAGE_VARIABLES, messageTitle, messageValues, renderMessage, hasMessagePlaceholders, priceTotal } from "./policies.mjs";

const settings = { storeName: "검증매장", phone: "02-123-4567", bankName: "검증은행", bankAccount: "검증계좌", bankHolder: "검증예금주", messageOperatingHours: "평일 10:00~19:00\n토요일 11:00~16:00\n일요일·공휴일 휴무" };
const context = { name: "검증고객", recipient: "01012345678", number: "검증-001", amount: 200000, createdAt: "2026-12-31T15:30:00Z", address: "검증 주소", items: [{name: "검증 품목", quantity: 2, price: 100000}] };
const keys = ["pickupEstimate", "surcharge", "exemption", "combined", "collection", "deliveryPlan", "storage7", "storage12"];

test("기본 템플릿 8종의 제목·본문·모든 변수와 보관료 16일 통일", () => {
  for (const key of keys) {
    assert.ok(DEFAULT_MESSAGE_TITLES[key]);
    assert.ok(DEFAULT_MESSAGES[key].includes("한양대학교 유기나노공학과 정재윤 교수"));
    for (const [,variable] of DEFAULT_MESSAGES[key].matchAll(/\{([^{}]+)\}/g)) assert.ok(MESSAGE_VARIABLES.includes(variable));
    const rendered = renderMessage(DEFAULT_MESSAGES[key], messageValues(settings, context));
    assert.deepEqual(rendered.unresolved, []);
    assert.ok(!/\{[^{}]+\}/.test(rendered.text));
    assert.ok(rendered.text.includes("검증고객"));
  }
  assert.match(DEFAULT_MESSAGES.storage7, /\{접수일\+16\}/);
  assert.ok(!DEFAULT_MESSAGES.storage7.includes("{접수일+7} 이후"));
  assert.match(DEFAULT_MESSAGES.storage12, /\{접수일\+13\}/);
  assert.match(DEFAULT_MESSAGES.storage12, /\{접수일\+16\}/);
});
test("할인 안내 경계값·천 단위 콤마·해당 조건 하나만 표시", () => {
  for (const [amount, net, rate] of [[0,"0",0],[99999,"99,999",0],[100000,"90,000",10],[199999,"180,000",10],[200000,"170,000",15],[300000,"255,000",15]]) {
    const v = messageValues(settings, {...context, amount});
    assert.equal(v.할인금액, net);
    const text = renderMessage(DEFAULT_MESSAGES.pickupEstimate, v).text;
    assert.equal(text.includes("10%"), rate === 10);
    assert.equal(text.includes("15%"), rate === 15);
    assert.equal(text.includes("안내해 드린 합계 금액으로"), rate === 0);
    assert.ok(!text.includes("반응형 규칙"));
  }
  assert.equal(messageValues(settings, {...context, amount: 90000, subtotal: 100000}).할인금액, "90,000");
  assert.deepEqual(priceTotal(100000, 0, 0), {subtotal:100000, discountAmount:0, total:100000});
});
test("한국 접수 날짜·월말·연말·윤년 경계와 날짜 미상 보호", () => {
  const values = messageValues(settings, context);
  assert.equal(values.접수일, "2027-01-01");
  assert.equal(values["접수일+7"], "2027-01-08");
  assert.equal(values["접수일+13"], "2027-01-14");
  assert.equal(values["접수일+16"], "2027-01-17");
  const leap = messageValues(settings, {...context, createdAt:"2028-02-25T00:00:00+09:00"});
  assert.equal(leap["접수일+7"], "2028-03-03");
  assert.equal(leap["접수일+13"], "2028-03-09");
  const missing = renderMessage("{접수일+7} {운영시간}", messageValues({}, {...context, createdAt:"날짜 미상"}));
  assert.deepEqual(missing.unresolved, ["접수일+7", "운영시간"]);
  assert.ok(hasMessagePlaceholders(missing.text));
  assert.equal(renderMessage("{접수일+16} {할인금액}", {접수일:"2026-12-31",금액:"200,000"}).text, "2027-01-16 170,000");
});
test("기존 변수 직접 값·사용자 제목·미입력 발송 차단 보호", () => {
  const vars = Object.fromEntries(MESSAGE_VARIABLES.map(v=>[v, `${v} 검증값`]));
  const template = MESSAGE_VARIABLES.map(v=>`{${v}}`).join("\n");
  assert.equal(renderMessage(template, vars).text, Object.values(vars).join("\n"));
  assert.equal(messageTitle({messageTitles:{collection:"사용자 직접 제목"}}, "collection"), "사용자 직접 제목");
  assert.ok(hasMessagePlaceholders("(직원 입력란)"));
  assert.ok(hasMessagePlaceholders("(배달 예정 시간 입력란)"));
  assert.ok(hasMessagePlaceholders("[추가 요금 입력]"));
  assert.ok(!hasMessagePlaceholders("원단 보강 작업 3,000원"));
  assert.equal(Object.values(DEFAULT_MESSAGES).filter(s=>s.length>2000).length, 0);
});

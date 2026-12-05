import { pricingMessageValues } from "./pricing-guidance.mjs";
export { messagePricingWarnings, VOUCHER_GUIDANCE } from "./pricing-guidance.mjs";
// 기존 메시지 키는 발송 이력·설정 호환을 위해 바꾸지 않는다.
export const DEFAULT_MESSAGE_TITLES = {
  pickupEstimate: "수거 세탁비 견적 안내", bankTransfer: "계좌 이체 안내",
  inspection: "검수 안내", ready: "세탁 완료", delivery: "출고", pickup: "방문 수거",
  day7: "완료 7일 경과", day12: "완료 12일 경과", transfer: "계좌 입금 안내",
  surcharge: "검수 추가 요금 안내", exemption: "정밀 검수 면책 동의 안내",
  combined: "추가 요금 및 면책 동의 안내", collection: "세탁물 완성 수령 안내",
  deliveryPlan: "세탁물 완성 배달 안내", storage7: "7일 미수령 재고지",
  storage12: "13일 미수령 재고지", storage16: "16일 차 보관료 안내",
};
const greeting = "{고객명}님, {매장명}을 이용해 주셔서 진심으로 감사드립니다.\n한양대학교 유기나노공학과 정재윤 교수가 직접 케어하며, 과학적인 세탁으로 더 건강한 세탁물을 제공해 드립니다.";
const notice = (heading, body, estimate = false) => `■ [K99 세탁의 품격] ${heading}\n\n${estimate ? greeting.replace("더 건강한", "잔류 걱정 없는 더 건강한") : greeting}\n\n${body}\n\n문의: {매장전화}`;
export const DEFAULT_MESSAGES = {
  pickupEstimate: notice("수거 세탁비 견적 안내", `▶ 접수번호: {접수번호}
▶ 품목 및 금액 내역
{품목내역}
▶ 전체 품목 합계: {할인전금액}원
{견적안내}

소중한 의류 상태와 소재에 맞춰 한 벌 한 벌 꼼꼼히 살핀 뒤 안내해 드렸습니다.
위 견적 내용으로 진행을 원하시면 "동의합니다"라고 회신해 주시면, 성의껏 정성껏 세탁을 진행하겠습니다.
수정이나 상담이 필요하신 부분도 편하게 말씀해 주세요.`, true),
  bankTransfer: "[{매장명}] {고객명}님, 접수 {접수번호} 세탁비 {금액}원을 아래 계좌로 이체 부탁드립니다.\n은행: {은행명}\n계좌번호: {계좌번호}\n예금주: {예금주}\n현금영수증은 고객님의 휴대폰 번호({휴대폰})로 발행해 드립니다. 이미 결제하신 경우 중복 입금하지 마세요. 문의 {매장전화}",
  inspection: "{고객명}님, {매장명}에서 세탁물을 검수하고 있습니다. 문의 {매장전화}",
  ready: "{고객명}님, {접수번호} 세탁이 완료되었습니다. 방문 부탁드립니다. {매장명} {매장전화}",
  delivery: "{고객명}님, {접수번호} 세탁물을 출고했습니다. 이용해 주셔서 감사합니다. {매장명}",
  pickup: "{고객명}님, 방문 수거를 안내드립니다. 일정 문의 {매장명} {매장전화}",
  day7: "{고객명}님, 세탁 완료 후 7일이 지났습니다. 보관 중인 세탁물을 찾아 주세요. {매장명}",
  day12: "{고객명}님, 세탁 완료 후 12일이 지났습니다. 방문 일정 연락 부탁드립니다. {매장명} {매장전화}",
  transfer: "{고객명}님, 세탁비 {금액}원 입금 안내입니다. {계좌번호} 예금주 {예금주}. 문의 {매장전화}",
  surcharge: notice("검수 추가 관리 및 요금 안내", `{날짜}에 접수해 주신 세탁물을 꼼꼼히 검수한 결과, 원단과 상태를 안전하게 살리기 위해 특별히 추가 관리가 필요한 부분이 확인되어 안내드립니다.

▶ 추가 작업 사유: (직원 입력란)
▶ 추가 예정 금액: (직원 입력란)

무조건 요금을 더 받기 위함이 아니라, 옷감을 손상 없이 오래 입으실 수 있도록 필요한 공정만 선별해 안내해 드렸습니다.
추가 작업과 요금을 확인하신 뒤 진행을 원하시면 "동의합니다"라고 회신해 주세요. 성심껏 정성껏 세탁을 진행하겠습니다.

추가 작업 없이 기본 세탁만 원하시거나 궁금한 점이 있으시면 편하게 말씀해 주세요.`),
  exemption: notice("정밀 검수 및 면책 동의 안내", `정밀 검수 과정에서 아래와 같은 상태를 확인해서 먼저 알려드립니다.

▶ 검수 상태: (직원 입력란)
▶ 예상되는 위험: (직원 입력란)

소재의 특성과 기존 상태에 따라 얼룩이 완전히 제거되지 않거나 세탁물의 변형이 발생할 수 있습니다.
특별히 개발된 프리미엄 특수 세탁으로 정밀하고 세심하게 세탁하겠지만, 해당 부분의 얼룩을 제거하기 위해서는 케어 라벨에 제시된 방법과 다른 맞춤 케어 공정이 일부 적용될 수 있습니다.

이로 인해 발생하는 세탁 사고에 대해 {매장명}의 면책에 동의하시면 "면책에 동의합니다"라고 회신해 주세요.
혹시 모를 위험에 대해 크게 부담 가지시지 않도록 면밀하고 조심해서 세탁을 진행하겠습니다.`),
  combined: notice("추가 관리 요금 및 면책 동의 안내", `{날짜}에 접수해 주신 세탁물을 정밀 검수한 결과, 원단과 상태를 안전하게 살리기 위해 추가 관리가 필요한 부분과 함께 아래 내용을 먼저 알려드립니다.

▶ 검수 상태: (직원 입력란)
▶ 예상되는 위험: (직원 입력란)
▶ 추가 작업 사유: (직원 입력란)
▶ 추가 예정 금액: (직원 입력란)

소재의 특성과 기존 상태에 따라 얼룩이 완전히 제거되지 않거나 세탁물의 변형이 발생할 수 있습니다.
특별히 개발된 프리미엄 특수 세탁으로 정밀하고 세심하게 세탁하겠지만, 해당 부분의 얼룩을 제거하기 위해서는 케어 라벨에 제시된 방법과 다른 맞춤 케어 공정이 일부 적용될 수 있습니다.

추가 작업과 추가 요금, 그리고 이로 인해 발생하는 세탁 사고에 대한 {매장명}의 면책에 동의하신다면 "동의합니다"라고 회신해 주세요.
부담을 덜어드릴 수 있도록 꼭 필요한 공정만 선별해 성심껏 정성껏, 면밀하고 조심스럽게 세탁을 진행하겠습니다.`),
  collection: notice("세탁물 완성 수령 안내", `고객님께서 의뢰하신 세탁물이 정성껏 완성되었습니다.
편하신 시간에 매장을 방문하셔서 수거해 가시기 바랍니다.

▶ 매장 운영 시간
{운영시간}

고객님, 4벌 이상 세탁 시 무료 수거·배달 서비스를 이용하실 수 있습니다.`),
  deliveryPlan: notice("세탁물 완성 배달 안내", `고객님께서 요청하신 세탁물이 정성껏 완성되어 배달을 안내해 드립니다.

▶ 세탁비 총 금액: {금액}원
▶ 입금 계좌: {은행명} {계좌번호} (예금주: {예금주})
▶ 현금영수증: 접수하신 휴대폰 번호({휴대폰})로 발행해 드리겠습니다.
▶ 배달 예정 일시: {날짜} (배달 예정 시간 입력란)

입금 확인 후 안전하게 배달해 드리겠습니다. 감사합니다.`),
  storage7: notice("세탁물 수령 안내 (7일 경과)", `고객님의 세탁물이 고객님을 기다리고 있습니다.
{접수일+16}부터는 한 벌당 하루에 1,000원씩 보관료가 발생할 수 있습니다.

바로 방문하시기 어려우시면 배달비 1만 원으로 배달해 드립니다.
오늘도 행복한 하루 되세요.`),
  // 기존 storage12 키와 과거 이력을 유지하며 새 기본 문구만 13일 안내로 제공한다.
  storage12: notice("장기 보관 세탁물 수령 안내 (13일 경과)", `고객님의 세탁물이 장기간 매장에 보관되어 있어 말씀드립니다.
번거로우시겠지만 {접수일+13}까지 세탁물을 수거해 주시면 감사하겠습니다.

해당 날짜까지 수거되지 않는 세탁물은 부득이하게 {접수일+16}부터 세탁물 한 점당 하루 1,000원의 보관료가 발생하게 됩니다.
고객님의 너그러운 이해와 협조 부탁드립니다.

편하신 시간에 방문하셔서 수거해 주시기 바랍니다.
오늘도 행복한 하루 보내세요.`),
  storage16: "[{매장명}] {고객명}님, 접수 {접수번호} 장기 미수거·보관료 안내입니다. 접수 후 16일 차부터 1점당 1,000원의 보관료가 발생합니다. 수거 일정과 보관료 확인을 위해 매장으로 연락해 주세요. 문의 {매장전화}",
};
export const MESSAGE_VARIABLES = ["고객명", "매장명", "매장전화", "접수번호", "금액", "은행명", "계좌번호", "예금주", "휴대폰", "날짜", "주소", "품목내역", "견적안내", "할인금액", "할인기준안내", "할인전금액", "할인액", "적용할인율", "할인기준금액", "최종세탁비", "정액권안내", "운영시간", "접수일", "접수일+7", "접수일+13", "접수일+16"];
export function messageTitle(settings, key) {
  return settings?.messageTitles?.[key]?.trim() || DEFAULT_MESSAGE_TITLES[key] || key;
}
const isoDay = date => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(date);
function receiptDates(at) {
  if (!at) return {};
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return {};
  const day = isoDay(date), values = { 접수일: day };
  for (const n of [7, 13, 16]) values[`접수일+${n}`] = isoDay(new Date(`${day}T12:00:00+09:00`).getTime() + n * 86400000);
  return values;
}
function estimateValues(amount, settings, paymentMethod, snapshot) {
  return pricingMessageValues(settings, { subtotal: amount, paymentMethod, pricing: snapshot });
}
export function messageValues(settings, context = {}) {
  return {
    고객명: context.name, 매장명: settings?.storeName, 매장전화: settings?.phone,
    접수번호: context.number, 금액: context.amount?.toLocaleString("ko-KR"),
    은행명: settings?.bankName, 계좌번호: settings?.bankAccount, 예금주: settings?.bankHolder,
    휴대폰: context.recipient, 운영시간: settings?.messageOperatingHours,
    날짜: isoDay(new Date()), 주소: context.address,
    품목내역: context.items?.map(i => `${i.name} ${i.quantity}점 · ${Number.isFinite(i.price * i.quantity) ? `${(i.price * i.quantity).toLocaleString("ko-KR")}원` : "금액 확인 필요"}`).join("\n"),
    ...estimateValues(context.subtotal ?? context.amount, settings, context.paymentMethod, context.pricing), ...receiptDates(context.createdAt),
  };
}
export function renderMessage(template, values) {
  const resolved = { ...estimateValues(values.금액), ...receiptDates(values.접수일), ...values };
  const unresolved = [];
  const text = template.replace(/\{([^{}]+)\}/g, (token, key) => {
    if (!Object.hasOwn(resolved, key) || !String(resolved[key] ?? "").trim()) { unresolved.push(key); return token; }
    return String(resolved[key]);
  });
  return { text, unresolved: [...new Set(unresolved)] };
}
export function hasMessagePlaceholders(text) {
  return /\{[^{}]+\}|\[[^\]]*입력[^\]]*\]|\((?:직원|배달 예정 시간)\s*입력란\)/.test(text);
}

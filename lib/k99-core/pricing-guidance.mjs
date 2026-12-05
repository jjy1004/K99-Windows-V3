import { calculatePrice, resolveDiscountPolicy } from "./pricing.mjs";

export const VOUCHER_GUIDANCE = "정액권은 10만 원 결제 시 11만 원 사용, 20만 원 결제 시 23만 원 사용이 가능합니다. 증액 적립 혜택이며 금액별 자동 할인과 중복 적용되지 않습니다. 사용 시 할인 없는 세탁비만큼 사용 가능 잔액에서 차감됩니다.";
const won = n => Number(n).toLocaleString("ko-KR");
export function messagePricing(settings, context = {}) {
  const raw = context.subtotal ?? context.amount;
  const gross = Number(String(raw ?? "").replace(/,/g, ""));
  if (raw === undefined || raw === null || raw === "" || !Number.isSafeInteger(gross) || gross < 0) return undefined;
  const pricing = context.pricing ?? calculatePrice(gross, settings, context.paymentMethod);
  const policy = context.pricing
    ? context.pricing.discountPolicy
    : resolveDiscountPolicy(settings);
  const discountMinTotal = pricing.discountMinTotal ?? (pricing.discountAmount === 0 ? 0
    : policy?.enabled ? [...policy.tiers].reverse().find(t => gross >= t.minTotal && t.percent === pricing.discountRate)?.minTotal : undefined);
  return { ...pricing, discountMinTotal, subtotal: gross, policy, voucher: context.paymentMethod === "voucher" };
}
export function discountPolicyText(policy) {
  if (!policy) return "당시 할인 기준은 저장된 접수 금액을 확인해 주세요.";
  if (!policy.enabled) return "금액별 자동 할인을 사용하지 않습니다.";
  return `${policy.tiers.map(t => `${won(t.minTotal)}원 이상 ${t.percent}% 할인`).join(" / ")}. 조건이 겹치면 가장 높은 기준 금액의 한 단계만 적용하며 정액권과 중복 적용하지 않습니다.`;
}
export function pricingMessageValues(settings, context) {
  const p = messagePricing(settings, context);
  const values = { 할인기준안내: discountPolicyText(p?.policy ?? (context?.pricing ? undefined : resolveDiscountPolicy(settings))), 정액권안내: VOUCHER_GUIDANCE };
  if (!p) return values;
  const rate = p.discountRate ?? (p.discountAmount === 0 ? 0 : undefined);
  return { ...values, 할인전금액: won(p.subtotal), 할인액: p.discountAmount === undefined ? undefined : won(p.discountAmount),
    적용할인율: rate, 할인기준금액: p.discountMinTotal === undefined ? undefined : won(p.discountMinTotal),
    최종세탁비: won(p.total), 할인금액: won(p.total),
    견적안내: p.voucher
      ? `정액권 사용 기준 세탁비는 ${won(p.total)}원입니다. 금액별 자동 할인은 중복 적용하지 않습니다.`
      : p.discountAmount > 0
        ? `${p.discountMinTotal > 0 ? `${won(p.discountMinTotal)}원 이상 접수로 ` : ""}${rate === undefined ? "" : `${rate}% `}할인되어 총 세탁비는 ${won(p.total)}원입니다.`
        : "안내해 드린 합계 금액으로 세탁이 진행됩니다." };
}

// 자유 문장을 임의 수정하지 않는다. 숫자 의미가 명확한 할인 조건·적용 결과만 확인한다.
export function messagePricingWarnings(text, settings, context = {}) {
  const p = messagePricing(settings, context);
  const policy = p?.policy ?? (context.pricing ? undefined : resolveDiscountPolicy(settings));
  const warnings = [];
  const money = String.raw`(\d[\d,]*(?:\.\d+)?)\s*(만\s*)?원`;
  const amount = (n, man) => Number(n.replaceAll(",", "")) * (man ? 10000 : 1);
  const pairs = [];
  const pair = new RegExp(`${money}\\s*(?:이상|부터)\\s*(?:(?:[~～-]\\s*)?${money}\\s*미만\\s*)?(?:(?:접수|결제|이용|세탁)\\s*)?(?:(?:시|로|부터)\\s*)?(?:할인율\\s*[:：]?\\s*)?(\\d+(?:\\.\\d+)?)\\s*%`, "g");
  const negated = (end) => /^(?:할인)?(?:을|이|은|는)?(?:적용)?(?:되|하)?(?:지)?(?:않|없|불가|제외|미적용|아니|아닌)/.test(text.slice(end, end + 24).split(/[.!?\n]/)[0].replace(/\s/g, ""));
  for (const m of text.matchAll(pair)) {
    pairs.push([m.index, m.index + m[0].length]);
    if (negated(m.index + m[0].length)) continue;
    const min = amount(m[1], m[2]), rate = Number(m[5]);
    const applied = /^\s*할인(?:되|받|적용)/.test(text.slice(m.index + m[0].length));
    const tierIndex = policy?.tiers.findIndex(t => t.minTotal === min && t.percent === rate) ?? -1;
    if ((applied && p && ((p.discountRate !== undefined && rate !== p.discountRate) || (p.voucher && rate > 0)))
      || (policy && rate > 0 && (!policy.enabled || tierIndex < 0
        || (m[3] && policy.tiers[tierIndex + 1] && amount(m[3], m[4]) !== policy.tiers[tierIndex + 1].minTotal))))
      warnings.push(`‘${m[0]}’는 이 안내에 적용할 할인 기준과 다릅니다.`);
  }
  for (const re of [/(\d+(?:\.\d+)?)\s*%\s*할인(?:되|적용|받)?/g, /할인율\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/g]) {
    for (const m of text.matchAll(re)) {
      if (pairs.some(([a,b]) => m.index >= a && m.index < b) || negated(m.index + m[0].length)) continue;
      const rate = Number(m[1]), applied = /할인(?:되|적용|받)/.test(m[0]) || /^할인율/.test(m[0]);
      const bad = applied && p && p.discountRate !== undefined ? rate !== p.discountRate
        : policy ? rate > 0 && (!policy.enabled || !policy.tiers.some(t => t.percent === rate))
          : /^할인율/.test(m[0]) && p?.discountRate !== undefined ? rate !== p.discountRate : false;
      if (bad || (p?.voucher && applied && rate > 0)) warnings.push(`‘${m[0]}’는 실제 적용 할인율과 다릅니다.`);
    }
  }
  if (p) for (const [label, expected] of [["(?:전체\\s*품목\\s*합계|할인\\s*전\\s*(?:세탁비|금액))", p.subtotal], ["(?:최종\\s*(?:세탁비|금액)|할인\\s*후\\s*(?:세탁비|금액))", p.total]]) {
    for (const m of text.matchAll(new RegExp(`${label}\\s*[:：]?\\s*${money}`, "g")))
      if (amount(m[1], m[2]) !== expected) warnings.push(`‘${m[0]}’는 실제 계산 금액과 다릅니다.`);
  }
  return [...new Set(warnings)];
}

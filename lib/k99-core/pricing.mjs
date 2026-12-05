export const DEFAULT_DISCOUNT_TIERS = Object.freeze([
  Object.freeze({ minTotal: 100000, percent: 10 }),
  Object.freeze({ minTotal: 200000, percent: 15 }),
]);

/** 이미 설정한 구버전 단일 할인은 보존하고, 미설정 매장만 두 단계 기본값을 사용한다. */
export function resolveDiscountPolicy(settings = {}) {
  if (Array.isArray(settings.discountTiers) && settings.discountTiers.length)
    return { enabled: settings.discountEnabled !== false, tiers: settings.discountTiers.map(t => ({ ...t })) };
  const legacy = (settings.discountPercent ?? 0) > 0 || (settings.discountMinTotal ?? 0) > 0;
  if (legacy) return {
    enabled: settings.discountEnabled === true,
    tiers: [{ minTotal: settings.discountMinTotal ?? 0, percent: settings.discountPercent ?? 0 }],
  };
  return { enabled: true, tiers: DEFAULT_DISCOUNT_TIERS.map(t => ({ ...t })) };
}

export function validDiscountTiers(tiers) {
  return Array.isArray(tiers) && tiers.length >= 1 && tiers.length <= 2
    && tiers.every((t, i) => t && Number.isSafeInteger(t.minTotal) && t.minTotal >= 0 && t.minTotal <= 100000000
      && Number.isFinite(t.percent) && t.percent >= 0 && t.percent <= 100
      && (!i || t.minTotal > tiers[i - 1].minTotal));
}

/** 접수·서버·고객창 공통 계산. 정액권 결제는 금액 할인을 절대 함께 계산하지 않는다. */
export function calculatePrice(subtotal, settings, paymentMethod = "unpaid") {
  const policy = resolveDiscountPolicy(settings);
  if (!validDiscountTiers(policy.tiers)) throw new Error("할인 기준 금액과 할인율을 확인해 주세요.");
  const tier = paymentMethod !== "voucher" && policy.enabled
    ? [...policy.tiers].reverse().find(t => subtotal >= t.minTotal) : undefined;
  const discountRate = tier?.percent ?? 0, discountMinTotal = tier?.minTotal ?? 0;
  const discountAmount = Math.floor(subtotal * discountRate / 100);
  return {
    subtotal, discountAmount, total: subtotal - discountAmount,
    discountRate, discountMinTotal, discountPolicy: policy, pricingVersion: 2,
  };
}

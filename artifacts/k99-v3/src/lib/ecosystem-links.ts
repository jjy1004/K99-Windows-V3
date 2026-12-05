/** 매장에 저장된 처방 주소를 우선하며, 미등록일 때만 사용자가 지정한 프로그램을 사용한다. */
export const DEFAULT_PRESCRIPTION_URL = "https://k-99-washcare-ai.replit.app";
export function prescriptionLink(saved?: string) {
  return saved?.trim() ? saved : DEFAULT_PRESCRIPTION_URL;
}

/** 사용자가 지정한 계산기를 기본 연결로 쓰되 기존 매장 주소를 덮어쓰지 않는다. */
export const DEFAULT_PRICING_URL = "https://k-99-luxury-laundry-pricing.replit.app";
export function pricingLink(saved?: string) {
  return saved?.trim() ? saved : DEFAULT_PRICING_URL;
}

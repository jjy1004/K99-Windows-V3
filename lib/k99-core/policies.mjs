export { DEFAULT_MESSAGES, DEFAULT_MESSAGE_TITLES, MESSAGE_VARIABLES, messageTitle, messageValues, renderMessage, hasMessagePlaceholders, messagePricingWarnings, VOUCHER_GUIDANCE } from "./message-templates.mjs";
export function priceTotal(subtotal, rate = 0, threshold = 0) {
  const discountAmount = subtotal >= threshold ? Math.floor(subtotal * rate / 100) : 0;
  return { subtotal, discountAmount, total: subtotal - discountAmount };
}
export function elapsedDays(createdAt, readyAt, now = Date.now()) {
  const start = Date.parse(readyAt || createdAt);
  if (!Number.isFinite(start)) return -1;
  const day = time => Math.floor((time + 9 * 3600000) / 86400000);
  return Math.max(0, day(now) - day(start));
}
/** 삭제 보관 시각부터 168시간. 날짜가 불명확하면 만료로 추정하지 않는다. */
export function isArchiveExpired(archivedAt, now = Date.now()) {
  const at = archivedAt ? Date.parse(archivedAt) : NaN;
  return Number.isFinite(at) && Number.isFinite(now) && now - at >= 7 * 86400000;
}
/** 한국 날짜의 오늘·어제. 48시간 이동 구간이나 접수일 추정이 아니다. */
export function isRecentDelivery(deliveredAt, now = Date.now()) {
  const at = deliveredAt ? Date.parse(deliveredAt) : NaN;
  if (!Number.isFinite(at) || !Number.isFinite(now) || at > now) return false;
  const day = time => Math.floor((time + 9 * 3600000) / 86400000);
  return day(now) - day(at) <= 1;
}
export const AGE_BUCKETS = [
  { id: "recent", label: "30일 미만", min: 0, max: 29 },
  { id: "m1", label: "1~3개월", min: 30, max: 89 },
  { id: "m3", label: "3~6개월", min: 90, max: 179 },
  { id: "m6", label: "6개월~1년", min: 180, max: 364 },
  { id: "y1", label: "1~2년", min: 365, max: 729 },
  { id: "y2", label: "2년 이상", min: 730, max: Infinity },
];

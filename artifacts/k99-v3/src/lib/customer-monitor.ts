import type { DisplayItem, DisplayPayload, DisplayVideo } from "./customer-display";
import { calculatePrice, type DiscountSettings } from "@workspace/k99-core/pricing";

type PublicItem = { name: string; quantity: number; price: number; category: string; amountClass?: string };
type PriceRow = { id: string; name: string; category: string; price: number; premiumPrice?: number };

/** 접수·고객창·문자 견적의 대상만 통일하며 저장용 배열은 변경하지 않는다. */
export function intakeQuoteItems(items: PublicItem[], catalog: PriceRow[], free: {name: string; price: string; qty: string; cls: string}, shoe: {id: string; qty: string}): PublicItem[] {
  const result = [...items], quantity = (v: string) => Math.max(1, Math.min(999, Number(v) || 1));
  if (free.name.trim()) result.push({
    name: free.name.trim(), price: free.price.trim() === "" || !Number.isFinite(Number(free.price)) || Number(free.price) < 0 ? NaN : Math.min(10000000, Number(free.price)),
    quantity: quantity(free.qty), category: "자유 기재", amountClass: free.cls,
  });
  const c = catalog.find(c => c.id === shoe.id);
  if (c) result.push({ name: c.name, price: c.price, quantity: quantity(shoe.qty), category: c.category, amountClass: c.id === "sneaker-premium" ? "premium" : "general" });
  return result;
}

/** 고객창 비교 표시 전용. 접수 단가·합계·저장 자료는 변경하지 않는다. */
export function customerPriceItem(item: PublicItem, catalog: PriceRow[]): DisplayItem {
  const row = catalog.find(c => c.name === item.name && c.category === item.category);
  const sneaker = row?.id === "sneaker" || row?.id === "sneaker-general" || row?.id === "sneaker-premium";
  const generalRow = sneaker ? catalog.find(c => c.id === "sneaker" || c.id === "sneaker-general") : row;
  const premiumRow = sneaker ? catalog.find(c => c.id === "sneaker-premium") : row;
  const generalPrice = item.amountClass === "premium" ? generalRow?.price : item.price;
  const premiumPrice = item.amountClass === "premium" ? item.price
    : sneaker ? premiumRow?.price : premiumRow?.premiumPrice;
  return {
    name: item.name, quantity: item.quantity, amount: item.price * item.quantity,
    generalPrice,
    premiumExtra: generalPrice !== undefined && premiumPrice !== undefined ? premiumPrice - generalPrice : undefined,
  };
}

/** 접수 저장과 분리된 고객 안내 계산. 입력 중인 자유 품목도 화면 합계에 포함한다. */
export function customerPriceSummary(items: DisplayItem[], settings: DiscountSettings, paymentMethod = "unpaid") {
  const known = (value: number) => Number.isFinite(value) && value >= 0;
  const subtotal = items.reduce((sum, item) => sum + (known(item.amount) ? item.amount : 0), 0);
  return {
    ...calculatePrice(subtotal, settings, paymentMethod),
    amountsComplete: items.every(item => known(item.amount)),
  };
}

/** 종료된 이전 영상 알림으로 최신 가격 안내를 덮어쓰지 않는다. */
export function isCurrentVideoEnd(payload: DisplayPayload | null, end: { url: string; playId?: string }) {
  return payload?.mode === "video" && payload.video?.url === end.url && payload.video?.playId === end.playId;
}

export function monitorVideo(payload: DisplayPayload | null, endedPlayId: string | null): DisplayVideo | undefined {
  if (payload?.mode === "order" || payload?.mode === "program") return undefined;
  const requested = payload?.mode === "video" ? payload.video : undefined;
  if (requested && (requested.playId ?? requested.url) !== endedPlayId) return requested;
  return payload?.waitingVideo;
}

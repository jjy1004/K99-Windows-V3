/** 한글 우선은 입력기 강제 전환이 아니라 명시적인 텍스트 분류·조합 보호이다. */
export const KOREAN_COMPOSITION_GRACE_MS = 80;
export const KOREAN_TEXT_SELECTORS = [
  '[data-testid="input-customer-name"]', '[data-testid="input-order-lookup"]',
  '[data-testid="input-customer-address"]', '[data-testid="input-new-customer-address"]',
  '[data-testid^="input-name-"]', '[placeholder="브랜드 · 소재 · 상태 기록"]',
  '[data-testid="input-free-name"]', '[data-testid="input-order-note"]',
  '[data-testid="input-pickup-quote"]', '[data-testid="input-customer-note"]',
  '[data-testid="input-new-name"]', '[data-testid="input-new-address"]', '[data-testid="input-new-note"]',
  '[data-testid="inspection-search"]', '[data-testid="delivery-search"]',
  '[data-testid="bucket-search"]', '[data-testid="recent-deliveries-search"]',
  '[data-testid="input-customer-reception-query"]', '#customer-reception-query',
  '[data-testid="input-lookup-note"]', '[placeholder="고객명·전화번호·뒷번호 검색"]',
  '[data-testid="input-profile-name"]', '[data-testid="input-profile-address"]', '[data-testid="input-profile-note"]',
  '[aria-label="품목명"]', '[placeholder="고객명·전화번호"]',
  '[data-testid="input-message"]', '[data-testid="input-inspection-message"]', '[data-testid="input-delivery-message"]',
  '[aria-label="접수증 보낼 문구"]', '[data-testid="input-photo-search"]', '[data-testid="input-annotation-text"]',
  '[data-testid="input-mark-text"]', '[data-testid="input-comparison-message"]',
  '[data-testid="input-diary-title"]', '[data-testid="input-diary-body"]',
  '[data-testid="input-diary-keyword"]', '[data-testid="input-diary-search"]',
  '[data-testid="input-message-title"]', '[data-testid="input-message-body"]', '[data-testid="input-message-operating-hours"]',
  '[data-testid="input-store-name"]', '[data-testid="input-bank-name"]',
  '[data-testid="input-bank-holder"]', '[data-testid="input-introduction"]',
  '[data-testid="input-guest-name"]', '[data-testid="input-guest-store"]', '[data-testid="input-member-search"]',
  '[data-korean-text="true"]',
] as const;
const textSelector = KOREAN_TEXT_SELECTORS.join(",");
export type KoreanTextField = HTMLInputElement | HTMLTextAreaElement;

export function isKoreanTextField(value: unknown): value is KoreanTextField {
  if (!(value instanceof HTMLInputElement || value instanceof HTMLTextAreaElement)) return false;
  if (value instanceof HTMLInputElement && !["text", "search"].includes(value.type)) return false;
  if (value.inputMode && !["text", "search"].includes(value.inputMode)) return false;
  if (value.getAttribute("data-korean-text") === "false") return false;
  const identity = `${value.id} ${value.name} ${value.getAttribute("data-testid") ?? ""}`
    .replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
  if (/(?:^|[\s_-])(phone|tel|pin|password|account|url|path|root|identifier|token|secret|email|username|credential)(?:$|[\s_-])/.test(identity)) return false;
  if (value.getAttribute("placeholder") === "접수번호") return false;
  if (value.matches(textSelector)) return true;
  // 새 일반 텍스트 입력도 기본 보호한다. 수치·인증·외부 주소는 영문 원문을 보존한다.
  if (value.classList.contains("num")
    || /(?:^|[\s_-])(amount|price|total|qty|quantity|count|point|score|rate|percent|factor|multiplier|balance|date|time|code|client|login|auth)(?:$|[\s_-])/.test(identity)
    || /^(?:tel|email|username|current-password|new-password|one-time-code|cc-)/.test(value.autocomplete)
    || /^(?:https?:\/\/|[A-Za-z]:\\|\\\\)/.test(value.placeholder)
    || value.getAttribute("data-numeric") === "true") return false;
  return true;
}

const compositions = new WeakMap<KoreanTextField, { active: boolean; endedAt: number }>();
export function recordKoreanComposition(field: KoreanTextField, active: boolean) {
  compositions.set(field, { active, endedAt: active ? -Infinity : Date.now() });
}
export function isKoreanInputBusy(field: KoreanTextField) {
  const state = compositions.get(field);
  return !!state && (state.active || Date.now() - state.endedAt < KOREAN_COMPOSITION_GRACE_MS);
}
export function isKoreanComposition(event: {
  target?: EventTarget | null; keyCode?: number; isComposing?: boolean;
  nativeEvent?: unknown;
}) {
  const native = (event.nativeEvent ?? event) as { isComposing?: boolean; keyCode?: number };
  return native.isComposing === true || native.keyCode === 229
    || (isKoreanTextField(event.target) && isKoreanInputBusy(event.target));
}
export function hasActiveKoreanComposition(form: HTMLFormElement) {
  return [...form.querySelectorAll("input,textarea")].some(field =>
    isKoreanTextField(field) && compositions.get(field)?.active);
}
export function isKoreanCompositionActive(field: KoreanTextField) {
  return compositions.get(field)?.active === true;
}

/** 값·커서를 바꾸지 않고 조합 종료와 유예를 기다린다. 소유 화면에서 반환한 취소 함수를 정리한다. */
export function afterKoreanComposition(field: KoreanTextField, run: () => void) {
  let stopped = false, timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    stopped = true; clearTimeout(timer);
    field.removeEventListener("compositionend", schedule);
    field.removeEventListener("blur", schedule);
  };
  const attempt = () => {
    if (stopped) return;
    if (!field.isConnected) { cancel(); return; }
    const state = compositions.get(field);
    if (state?.active) return;
    const remaining = state ? KOREAN_COMPOSITION_GRACE_MS - (Date.now() - state.endedAt) : 0;
    if (remaining > 0) { timer = setTimeout(attempt, remaining + 1); return; }
    cancel(); run();
  };
  function schedule() { clearTimeout(timer); timer = setTimeout(attempt, 0); }
  field.addEventListener("compositionend", schedule);
  field.addEventListener("blur", schedule);
  schedule();
  return cancel;
}

export function canRestoreKoreanFocus(field: KoreanTextField, expectedActive: Element | null) {
  return field.isConnected && !isKoreanInputBusy(field)
    && (field.ownerDocument.activeElement === field || field.ownerDocument.activeElement === expectedActive);
}

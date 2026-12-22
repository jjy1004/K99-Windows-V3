export type OwnerWindowRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OwnerWindowPresetKey = "compact" | "medium" | "large";

export const OWNER_WINDOW_MIN_WIDTH = 380;
export const OWNER_WINDOW_MIN_HEIGHT = 420;
export const OWNER_WINDOW_MARGIN = 16;
export const OWNER_PRICING_POPUP_NAME = "k99-owner-pricing";

export const OWNER_WINDOW_PRESETS: Record<OwnerWindowPresetKey, { label: string; width: number; height: number }> = {
  compact: { label: "작게", width: 540, height: 640 },
  medium: { label: "보통", width: 820, height: 700 },
  large: { label: "크게", width: 1020, height: 780 },
};

/**
 * 주 모니터(점주 화면) 뷰포트 크기에 맞춰 접수 입력란을 과도하게 가리지 않으면서
 * 자동 산정과 예상 견적을 한 창에 함께 보기 편한 적정 크기와 초기 위치(오른쪽 여백 우선)를 계산한다.
 */
export function computeInitialOwnerWindowRect(viewportWidth: number, viewportHeight: number): OwnerWindowRect {
  const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;

  const targetWidth = Math.round(Math.min(600, Math.max(480, vw * 0.42)));
  const targetHeight = Math.round(Math.min(760, Math.max(540, vh * 0.82)));

  const width = Math.min(targetWidth, Math.max(OWNER_WINDOW_MIN_WIDTH, vw - OWNER_WINDOW_MARGIN * 2));
  const height = Math.min(targetHeight, Math.max(OWNER_WINDOW_MIN_HEIGHT, vh - OWNER_WINDOW_MARGIN * 2 - 48));

  const x = Math.max(OWNER_WINDOW_MARGIN, vw - width - OWNER_WINDOW_MARGIN);
  const y = Math.max(OWNER_WINDOW_MARGIN + 48, Math.round((vh - height) / 2));

  return clampOwnerWindowRect({ x, y, width, height }, vw, vh);
}

/**
 * 드래그 이동·크기 조절·브라우저 창 리사이즈 시에도
 * 점주 조작 창과 상단 헤더(이동·닫기 버튼)가 화면 밖으로 사라지지 않도록 안전 범위로 보정한다.
 */
export function clampOwnerWindowRect(rect: OwnerWindowRect, viewportWidth: number, viewportHeight: number): OwnerWindowRect {
  const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;

  const maxW = Math.max(OWNER_WINDOW_MIN_WIDTH, vw - OWNER_WINDOW_MARGIN * 2);
  const maxH = Math.max(OWNER_WINDOW_MIN_HEIGHT, vh - OWNER_WINDOW_MARGIN * 2);

  const width = Math.round(Math.min(maxW, Math.max(OWNER_WINDOW_MIN_WIDTH, rect.width)));
  const height = Math.round(Math.min(maxH, Math.max(OWNER_WINDOW_MIN_HEIGHT, rect.height)));

  const maxX = Math.max(OWNER_WINDOW_MARGIN, vw - width - OWNER_WINDOW_MARGIN);
  const maxY = Math.max(OWNER_WINDOW_MARGIN, vh - height - OWNER_WINDOW_MARGIN);

  const x = Math.round(Math.min(maxX, Math.max(OWNER_WINDOW_MARGIN, rect.x)));
  const y = Math.round(Math.min(maxY, Math.max(OWNER_WINDOW_MARGIN, rect.y)));

  return { x, y, width, height };
}

/**
 * 외부 사이트가 iframe을 제한하거나 점주님이 별도 OS 창으로 빼고 싶을 때
 * 주 모니터(점주 화면) 중앙에 적정 크기의 독립 팝업을 연다.
 */
export function buildOwnerPopupFeatures(host: Window = window): string {
  const screen = host.screen as Screen & { availLeft?: number; availTop?: number };
  const availLeft = Number.isFinite(screen?.availLeft) ? (screen.availLeft as number) : 0;
  const availTop = Number.isFinite(screen?.availTop) ? (screen.availTop as number) : 0;
  const availWidth = screen?.availWidth || 1280;
  const availHeight = screen?.availHeight || 800;

  const width = Math.min(620, Math.max(460, Math.round(availWidth * 0.4)));
  const height = Math.min(820, Math.max(580, Math.round(availHeight * 0.84)));
  const left = Math.round(availLeft + Math.max(0, (availWidth - width) / 2));
  const top = Math.round(availTop + Math.max(0, (availHeight - height) / 2));

  return `popup,resizable=yes,scrollbars=yes,left=${left},top=${top},width=${width},height=${height}`;
}

export function openOwnerPricingPopup(url: string, host: Window = window): Window | null {
  const popup = host.open(url, OWNER_PRICING_POPUP_NAME, buildOwnerPopupFeatures(host));
  if (popup && !popup.closed) {
    try { popup.focus(); } catch { /* ignore */ }
  }
  return popup;
}

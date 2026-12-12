export const CUSTOMER_WINDOW_NOTICE = "k99-customer-window-notice";
export const CUSTOMER_WINDOW_NAME = "k99-customer-display";
export const CUSTOMER_WINDOW_TITLE = "고객화면";

export type CustomerScreen = {
  availLeft?: number;
  availTop?: number;
  availWidth?: number;
  availHeight?: number;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  isPrimary?: boolean;
  label?: string;
};

export type NormalizedScreenBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
  isPrimary?: boolean;
};

export type CustomerScreens = { screens: CustomerScreen[]; currentScreen?: CustomerScreen };

type ScreenWindow = Window & {
  getScreenDetails?: () => Promise<CustomerScreens>;
  navigator?: Navigator & {
    permissions?: {
      query?: (descriptor: { name: string }) => Promise<{ state: "granted" | "denied" | "prompt" }>;
    };
  };
};

type NativePlaceResponse = {
  local?: boolean;
  placed?: boolean;
  monitor?: CustomerScreen | null;
  reason?: string;
};

type NativeScreensResponse = {
  local?: boolean;
  screens?: CustomerScreen[];
  secondary?: CustomerScreen | null;
};

let detailsPromise: Promise<CustomerScreens> | null = null;
let cachedSecondary: NormalizedScreenBounds | null = null;
let warned = false;
let primed = false;

function apiBase(): string {
  const base = (typeof import.meta !== "undefined" && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

/** 음수 좌표(예: -1920, -1280)를 0으로 덮어쓰지 않고 정확하게 정규화한다. */
export function normalizeScreenBounds(screen: CustomerScreen): NormalizedScreenBounds {
  const left = Number.isFinite(screen.availLeft)
    ? (screen.availLeft as number)
    : Number.isFinite(screen.left)
      ? (screen.left as number)
      : 0;
  const top = Number.isFinite(screen.availTop)
    ? (screen.availTop as number)
    : Number.isFinite(screen.top)
      ? (screen.top as number)
      : 0;
  const width = Number.isFinite(screen.availWidth) && (screen.availWidth as number) > 0
    ? (screen.availWidth as number)
    : Number.isFinite(screen.width) && (screen.width as number) > 0
      ? (screen.width as number)
      : 1280;
  const height = Number.isFinite(screen.availHeight) && (screen.availHeight as number) > 0
    ? (screen.availHeight as number)
    : Number.isFinite(screen.height) && (screen.height as number) > 0
      ? (screen.height as number)
      : 800;
  return { left, top, width, height, isPrimary: screen.isPrimary };
}

function isSameScreen(a: CustomerScreen, b: CustomerScreen): boolean {
  const na = normalizeScreenBounds(a);
  const nb = normalizeScreenBounds(b);
  return na.left === nb.left && na.top === nb.top && na.width === nb.width && na.height === nb.height;
}

/**
 * 실제 디스플레이 목록에서 주 모니터(primary)가 아닌 보조 모니터를 고정 선택한다.
 * - 보조 모니터가 주 모니터의 왼쪽(음수 X), 오른쪽(양수 X), 위(음수 Y), 아래(양수 Y) 어느 위치에 있든 정확히 선택한다.
 * - 보조 모니터가 연결되어 있지 않거나 비활성화된 경우에만 undefined를 반환한다(주 모니터 폴백 조건).
 */
export function selectCustomerScreen(value: CustomerScreens): CustomerScreen | undefined {
  const screens = Array.isArray(value.screens) ? value.screens : [];
  if (screens.length === 0) return undefined;

  // 1순위: primary가 아닌 명시적 보조 모니터를 항상 우선 고정 (음수 X/Y 포함 전 방향 지원)
  const explicitSecondary = screens.find((screen) => screen.isPrimary === false);
  if (explicitSecondary) return explicitSecondary;

  // 2순위: isPrimary 속성이 명시되지 않은 환경에서는 isPrimary !== true이면서 currentScreen과 다른 모니터 선택
  const current = value.currentScreen;
  const others = current ? screens.filter((screen) => !isSameScreen(screen, current)) : [];
  const implicitSecondary = others.find((screen) => screen.isPrimary !== true);
  if (implicitSecondary) return implicitSecondary;

  // 3순위: 보조 모니터가 없거나 비활성화된 경우(단일 모니터 등)
  return undefined;
}

/** 보조 모니터가 연결되어 있지 않을 때만 주 모니터 작업 영역으로 폴백 좌표를 계산한다. */
export function getPrimaryFallbackBounds(host: ScreenWindow = window, screens?: CustomerScreen[]): NormalizedScreenBounds {
  const primary = screens?.find((s) => s.isPrimary === true);
  if (primary) return normalizeScreenBounds(primary);
  const s = host.screen as (Screen & Partial<CustomerScreen>) | undefined;
  return normalizeScreenBounds({
    availLeft: s?.availLeft ?? 0,
    availTop: s?.availTop ?? 0,
    availWidth: s?.availWidth || 1280,
    availHeight: s?.availHeight || 800,
    isPrimary: true,
  });
}

export function getCachedCustomerScreen(): NormalizedScreenBounds | null {
  return cachedSecondary;
}

export function setCachedCustomerScreen(bounds: NormalizedScreenBounds | null) {
  cachedSecondary = bounds;
}

export function resetCustomerWindowStateForTest() {
  detailsPromise = null;
  cachedSecondary = null;
  warned = false;
  primed = false;
}

/** window.open 시점부터 보조 모니터(음수 X 좌표 포함)에 열리도록 features 문자열을 구성한다. */
export function buildCustomerWindowFeatures(
  host: ScreenWindow = window,
  preferred: NormalizedScreenBounds | null = cachedSecondary,
): string {
  if (preferred) {
    const left = Math.round(preferred.left);
    const top = Math.round(preferred.top);
    const width = Math.max(640, Math.round(preferred.width));
    const height = Math.max(480, Math.round(preferred.height));
    return `popup,left=${left},top=${top},width=${width},height=${height}`;
  }
  const width = host.screen?.availWidth || 1280;
  const height = host.screen?.availHeight || 800;
  return `popup,width=${width},height=${height}`;
}

function notify(host: Window, message: string) {
  if (warned) return;
  warned = true;
  console.warn(message);
  host.dispatchEvent(new CustomEvent(CUSTOMER_WINDOW_NOTICE, { detail: message }));
}

async function queryWindowManagementPermission(host: ScreenWindow): Promise<"granted" | "denied" | "prompt" | "unsupported"> {
  try {
    const query = host.navigator?.permissions?.query;
    if (!query) return "unsupported";
    const status = await query.call(host.navigator.permissions, { name: "window-management" });
    return status.state;
  } catch {
    return "unsupported";
  }
}

async function fetchNativeSecondaryMonitor(): Promise<NormalizedScreenBounds | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetch(`${apiBase()}api/customer-window/screens`, { credentials: "same-origin" });
    if (!res.ok) return null;
    const data = (await res.json()) as NativeScreensResponse;
    if (data.local && data.secondary) {
      return normalizeScreenBounds(data.secondary);
    }
    if (data.local && Array.isArray(data.screens)) {
      const picked = selectCustomerScreen({ screens: data.screens });
      if (picked) return normalizeScreenBounds(picked);
    }
    return null;
  } catch {
    return null;
  }
}

async function placeViaNativeWindowsApi(titleMarker = CUSTOMER_WINDOW_TITLE, maximize = false): Promise<NativePlaceResponse | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetch(`${apiBase()}api/customer-window/place`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ titleMarker, maximize }),
    });
    if (!res.ok) return null;
    return (await res.json()) as NativePlaceResponse;
  } catch {
    return null;
  }
}

/**
 * 창이 실제로 목표 보조 모니터 영역 안에 위치했는지 확인한다.
 * Chrome/Edge에서 권한이 없으면 moveTo(-1920, 0) 호출 시 예외 없이 주 모니터(x >= 0)로 클램핑되므로
 * 실제 screenX/screenLeft를 검사해 튕김 여부를 감지한다.
 */
export function isWindowOnBounds(target: Window, bounds: NormalizedScreenBounds): boolean {
  const actualX = Number.isFinite(target.screenX) ? target.screenX : target.screenLeft;
  const actualY = Number.isFinite(target.screenY) ? target.screenY : target.screenTop;
  if (!Number.isFinite(actualX) || !Number.isFinite(actualY)) return true; // 테스트/모의 창 환경에서는 검증 통과
  const margin = 96;
  const inX = actualX >= bounds.left - margin && actualX < bounds.left + bounds.width - margin;
  const inY = actualY >= bounds.top - margin && actualY < bounds.top + bounds.height - margin;
  return inX && inY;
}

/**
 * 창 이동·크기 조절 순서를 엄격히 보장한다:
 * 1) 전체화면 상태면 먼저 해제 (주 모니터 복귀 방지)
 * 2) 보조 모니터 좌상단(음수 X 포함)으로 먼저 moveTo
 * 3) 보조 모니터 크기로 resizeTo
 * 4) 크기 조절 중 경계 보정으로 밀리지 않도록 좌상단 좌표 재적용
 */
export async function applyWindowBoundsInOrder(target: Window, bounds: NormalizedScreenBounds): Promise<void> {
  if (target.closed) return;
  try {
    const doc = target.document as Document | undefined;
    if (doc?.fullscreenElement && typeof doc.exitFullscreen === "function") {
      await doc.exitFullscreen().catch(() => undefined);
    }
  } catch { /* 교차 출처/초기 로드 중이면 무시하고 이동을 계속한다. */ }

  const left = Math.round(bounds.left);
  const top = Math.round(bounds.top);
  const width = Math.max(640, Math.round(bounds.width));
  const height = Math.max(480, Math.round(bounds.height));

  target.moveTo(left, top);
  target.resizeTo(width, height);
  // Windows에서 큰 창을 주 모니터에서 보조 모니터로 옮긴 직후 크기 변경 시 좌표가 살짝 어긋나는 경우를 보정
  if (!isWindowOnBounds(target, bounds)) {
    target.moveTo(left, top);
  }
}

/**
 * 앱 진입 시 보조 모니터 좌표를 미리 캐시해 두어,
 * 사용자가 영상 재생/세탁 가격 안내 창을 누르는 즉시 음수 좌표를 포함한 window.open으로 열리게 한다.
 */
export async function primeCustomerScreen(host: ScreenWindow = window): Promise<NormalizedScreenBounds | null> {
  if (primed && cachedSecondary) return cachedSecondary;
  primed = true;

  // 1) 브라우저 Window Management 권한이 이미 granted이면 즉시 조회
  if (host.getScreenDetails) {
    const perm = await queryWindowManagementPermission(host);
    if (perm === "granted") {
      try {
        detailsPromise ??= host.getScreenDetails();
        const selected = selectCustomerScreen(await detailsPromise);
        if (selected) {
          cachedSecondary = normalizeScreenBounds(selected);
          return cachedSecondary;
        }
      } catch {
        detailsPromise = null;
      }
    }
  }

  // 2) Windows 로컬 서버 폴백으로 실제 보조 모니터(!Primary) 좌표 사전 확보
  const native = await fetchNativeSecondaryMonitor();
  if (native) {
    cachedSecondary = native;
    return cachedSecondary;
  }
  return cachedSecondary;
}

/** 화면 관리 API(getScreenDetails) + 음수 좌표 클램핑 감지 + Windows OS 네이티브 배치 폴백으로 보조 모니터에 정확히 배치한다. */
export async function positionCustomerWindow(
  target: Window,
  host: ScreenWindow = window,
  options: { allowNativeFallback?: boolean } = {},
): Promise<boolean> {
  if (target.closed) return false;
  const allowNativeFallback = options.allowNativeFallback !== false;

  let resolvedBounds: NormalizedScreenBounds | null = null;
  let browserApiSupported = Boolean(host.getScreenDetails);
  let browserPermissionDenied = false;
  let knownScreens: CustomerScreen[] | undefined;
  let confirmedNoSecondary = false;

  if (host.getScreenDetails) {
    try {
      const perm = await queryWindowManagementPermission(host);
      if (perm === "denied") {
        browserPermissionDenied = true;
      } else {
        detailsPromise ??= host.getScreenDetails();
        const details = await detailsPromise;
        knownScreens = details.screens;
        const selected = selectCustomerScreen(details);
        if (selected) {
          resolvedBounds = normalizeScreenBounds(selected);
          cachedSecondary = resolvedBounds;
        } else if (Array.isArray(details.screens) && details.screens.length <= 1) {
          confirmedNoSecondary = true;
          cachedSecondary = null;
        }
      }
    } catch {
      detailsPromise = null;
      browserPermissionDenied = true;
    }
  }

  if (target.closed) return false;

  // 브라우저 API에서 보조 모니터를 찾지 못했거나 권한이 거부된 경우, Windows 로컬 API에서 보조 모니터 좌표 조회
  if (!resolvedBounds && allowNativeFallback) {
    const nativeMonitor = await fetchNativeSecondaryMonitor();
    if (nativeMonitor) {
      resolvedBounds = nativeMonitor;
      cachedSecondary = nativeMonitor;
      confirmedNoSecondary = false;
    }
  }

  if (target.closed) return false;

  if (resolvedBounds) {
    let browserMoveSucceeded = false;
    try {
      await applyWindowBoundsInOrder(target, resolvedBounds);
      // 브라우저가 음수 좌표를 주 모니터(0)로 클램핑했는지 확인
      browserMoveSucceeded = isWindowOnBounds(target, resolvedBounds);
    } catch {
      browserMoveSucceeded = false;
    }

    if (browserMoveSucceeded) {
      warned = false;
      return true;
    }

    // 브라우저가 moveTo(음수 좌표)를 차단하거나 주 모니터로 튕겨 낸 경우 → Windows OS 네이티브 창 이동으로 보정
    if (allowNativeFallback) {
      const nativePlaced = await placeViaNativeWindowsApi(CUSTOMER_WINDOW_TITLE, false);
      if (nativePlaced?.placed) {
        if (nativePlaced.monitor) cachedSecondary = normalizeScreenBounds(nativePlaced.monitor);
        warned = false;
        return true;
      }
      if (nativePlaced?.reason === "no-secondary-monitor") {
        confirmedNoSecondary = true;
        cachedSecondary = null;
      }
    }
  }

  // 여기까지 실패했다면 Windows OS 폴백을 한 번 더 시도(예: getScreenDetails 미지원 브라우저)
  if (!resolvedBounds && allowNativeFallback) {
    const nativePlaced = await placeViaNativeWindowsApi(CUSTOMER_WINDOW_TITLE, false);
    if (nativePlaced?.placed) {
      if (nativePlaced.monitor) cachedSecondary = normalizeScreenBounds(nativePlaced.monitor);
      warned = false;
      return true;
    }
    if (nativePlaced?.reason === "no-secondary-monitor") {
      confirmedNoSecondary = true;
      cachedSecondary = null;
    }
  }

  // 보조 모니터가 연결되어 있지 않거나 비활성화된 경우에만 주 모니터로 안전하게 폴백 표시
  if (confirmedNoSecondary) {
    try {
      await applyWindowBoundsInOrder(target, getPrimaryFallbackBounds(host, knownScreens));
    } catch { /* 브라우저가 창 크기 변경을 제한하면 기본 표시를 유지한다. */ }
    notify(host, "연결된 보조 모니터가 없어 주 모니터에 고객창을 표시합니다. 보조 모니터 연결 후 확장 모드를 확인해 주세요.");
    return false;
  }

  if (!browserApiSupported) {
    notify(host, "이 브라우저는 보조 모니터 자동 배치를 지원하지 않습니다. 고객창을 고객 모니터로 옮겨 주세요. 큰 창 표시는 유지합니다.");
  } else if (browserPermissionDenied) {
    notify(host, "고객 모니터 자동 배치를 위해 브라우저의 창 관리·화면 배치 권한을 허용해 주세요. 허용 전에는 열린 고객창을 고객 모니터로 옮겨 주세요.");
  } else {
    notify(host, "직원 화면과 다른 보조 모니터를 찾지 못했습니다. Windows 디스플레이 설정의 확장 모드와 고객 모니터 연결을 확인해 주세요.");
  }
  return false;
}

/**
 * 고객창을 보조 모니터에 배치한다.
 * 중요: 기존처럼 주 모니터(0, 0)로 먼저 moveTo하지 않는다(주 모니터 튕김·복귀 방지).
 * 캐시된 보조 모니터 좌표가 있으면 즉시 이동→크기 조절 순서를 적용한 뒤 최신 화면 정보로 검증한다.
 */
export function enlargeCustomerWindow(target: Window, host: ScreenWindow = window) {
  if (target.closed) return;
  if (cachedSecondary) {
    try {
      target.moveTo(Math.round(cachedSecondary.left), Math.round(cachedSecondary.top));
      target.resizeTo(Math.max(640, Math.round(cachedSecondary.width)), Math.max(480, Math.round(cachedSecondary.height)));
    } catch { /* 브라우저가 즉시 이동을 제한하면 아래 비동기 배치·OS 폴백으로 넘긴다. */ }
  }
  void positionCustomerWindow(target, host);
}

/** 모든 고객용 팝업(영상 재생, 세탁 가격 안내, 명품 계산기)을 보조 모니터 좌표로 여는 단일 진입점. */
export function openCustomerDisplayWindow(url: string, host: ScreenWindow = window): Window | null {
  const features = buildCustomerWindowFeatures(host, cachedSecondary);
  const target = host.open(url, CUSTOMER_WINDOW_NAME, features);
  if (!target) return null;
  enlargeCustomerWindow(target, host);
  return target;
}

export const CUSTOMER_WINDOW_NOTICE = "k99-customer-window-notice";
export const CUSTOMER_WINDOW_NAME = "k99-customer-display";
export const CUSTOMER_WINDOW_TITLE = "고객화면";
export const CUSTOMER_LIFECYCLE_CHANNEL = "k99-customer-lifecycle";
const CUSTOMER_MONITOR_MODE_KEY = "k99:customer-monitor-mode";

export type CustomerMonitorMode = "auto" | "monitor-1" | "monitor-2";

export type CustomerScreen = {
  deviceName?: string;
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
  fallbackToPrimary?: boolean;
  reason?: string;
};

type NativeScreensResponse = {
  local?: boolean;
  screens?: CustomerScreen[];
  secondary?: CustomerScreen | null;
  selected?: CustomerScreen | null;
  fallbackToPrimary?: boolean;
};

let detailsPromise: Promise<CustomerScreens> | null = null;
let cachedSecondary: NormalizedScreenBounds | null = null;
let activeCustomerWindow: Window | null = null;
let configuredMonitorMode: CustomerMonitorMode | null = null;
let warned = false;
let primed = false;
let lifecycleStarted = false;

/**
 * 메인 접수 앱의 생존(heartbeat)과 종료(closing) 신호를 고객 영상 창에 전파한다.
 * - 새로고침(F5) 시에는 재로딩 직후 heartbeat가 재개되므로 고객 영상 창이 유지된다.
 * - X 버튼·Alt+F4 등으로 실제 앱이 닫히면 closing 이후 heartbeat가 중단되어 고객 영상 창이 자동 종료된다.
 */
export function startMainAppCustomerLifecycle(): void {
  if (lifecycleStarted || typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  lifecycleStarted = true;
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(CUSTOMER_LIFECYCLE_CHANNEL);
  } catch {
    return;
  }
  const send = (type: "heartbeat" | "closing") => {
    try { ch?.postMessage({ type, at: Date.now() }); } catch { /* ignore */ }
  };
  send("heartbeat");
  const timer = window.setInterval(() => send("heartbeat"), 1000);
  const onClosing = () => {
    send("closing");
  };
  window.addEventListener("pagehide", onClosing);
  window.addEventListener("beforeunload", onClosing);
  // 테스트·예외 환경에서 페이지 종료 시 정리
  window.addEventListener("unload", () => {
    window.clearInterval(timer);
    send("closing");
    try { ch?.close(); } catch { /* ignore */ }
  });
}

function apiBase(): string {
  const base = (typeof import.meta !== "undefined" && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

export function normalizeCustomerMonitorMode(raw: unknown): CustomerMonitorMode {
  if (raw === "monitor-1" || raw === "monitor-2" || raw === "auto") return raw;
  return "auto";
}

export function getCustomerMonitorMode(): CustomerMonitorMode {
  if (configuredMonitorMode) return configuredMonitorMode;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem(CUSTOMER_MONITOR_MODE_KEY);
      if (saved) {
        configuredMonitorMode = normalizeCustomerMonitorMode(saved);
        return configuredMonitorMode;
      }
    }
  } catch { /* ignore */ }
  return "auto";
}

export function setCustomerMonitorMode(mode: CustomerMonitorMode | undefined | null): void {
  const next = normalizeCustomerMonitorMode(mode);
  const changed = configuredMonitorMode !== next;
  configuredMonitorMode = next;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(CUSTOMER_MONITOR_MODE_KEY, next);
    }
  } catch { /* ignore */ }
  if (changed) {
    cachedSecondary = null;
    primed = false;
    warned = false;
  }
}

export function getActiveCustomerWindow(): Window | null {
  if (activeCustomerWindow && !activeCustomerWindow.closed) return activeCustomerWindow;
  activeCustomerWindow = null;
  return null;
}

export function registerActiveCustomerWindow(target: Window | null): void {
  activeCustomerWindow = target && !target.closed ? target : null;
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

function sortScreensForSlot(screens: CustomerScreen[]): CustomerScreen[] {
  return [...screens].sort((a, b) => {
    const da = /(\d+)$/.exec(a.deviceName ?? "");
    const db = /(\d+)$/.exec(b.deviceName ?? "");
    if (da && db && Number(da[1]) !== Number(db[1])) return Number(da[1]) - Number(db[1]);
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    const na = normalizeScreenBounds(a);
    const nb = normalizeScreenBounds(b);
    return na.left - nb.left || na.top - nb.top;
  });
}

/**
 * 실제 디스플레이 목록에서 매장 설정(auto / monitor-1 / monitor-2)에 따라 목표 모니터를 선택한다.
 * - auto(기본): 주 모니터(primary)가 아닌 보조 모니터를 고정 선택(음수 X/Y 포함 전 방향 지원).
 * - monitor-1: 정렬된 1번 모니터 고정.
 * - monitor-2: 정렬된 2번 모니터 고정. 단일 모니터 PC에서는 undefined를 반환해 주 모니터로 안전 폴백한다.
 */
export function selectCustomerScreen(
  value: CustomerScreens,
  mode: CustomerMonitorMode = getCustomerMonitorMode(),
): CustomerScreen | undefined {
  const screens = Array.isArray(value.screens) ? value.screens : [];
  if (screens.length === 0) return undefined;

  if (mode === "monitor-1") {
    return sortScreensForSlot(screens)[0];
  }
  if (mode === "monitor-2") {
    const sorted = sortScreensForSlot(screens);
    return sorted.length >= 2 ? sorted[1] : undefined;
  }

  // auto 모드 1순위: primary가 아닌 명시적 보조 모니터를 항상 우선 고정 (음수 X/Y 포함 전 방향 지원)
  const explicitSecondary = screens.find((screen) => screen.isPrimary === false);
  if (explicitSecondary) return explicitSecondary;

  // auto 모드 2순위: isPrimary 속성이 명시되지 않은 환경에서는 isPrimary !== true이면서 currentScreen과 다른 모니터 선택
  const current = value.currentScreen;
  const others = current ? screens.filter((screen) => !isSameScreen(screen, current)) : [];
  const implicitSecondary = others.find((screen) => screen.isPrimary !== true);
  if (implicitSecondary) return implicitSecondary;

  // auto 모드 3순위: 보조 모니터가 없거나 비활성화된 경우(단일 모니터 등)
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
  activeCustomerWindow = null;
  configuredMonitorMode = null;
  warned = false;
  primed = false;
}

/** window.open 시점부터 목표 모니터(음수 X 좌표 포함)에 열리도록 features 문자열을 구성한다. */
export function buildCustomerWindowFeatures(
  host: ScreenWindow = window,
  preferred: NormalizedScreenBounds | null = cachedSecondary,
): string {
  if (preferred) {
    const left = Math.round(preferred.left);
    const top = Math.round(preferred.top);
    const width = Math.max(640, Math.round(preferred.width));
    const height = Math.max(480, Math.round(preferred.height));
    return `popup,resizable=yes,scrollbars=yes,left=${left},top=${top},width=${width},height=${height}`;
  }
  // 목표 보조 모니터 좌표가 아직 없을 때는 주 모니터를 완전히 덮지 않는 70% 일반 창으로 먼저 연다.
  const availW = host.screen?.availWidth || 1280;
  const availH = host.screen?.availHeight || 800;
  const width = Math.max(720, Math.round(availW * 0.7));
  const height = Math.max(520, Math.round(availH * 0.7));
  return `popup,resizable=yes,scrollbars=yes,width=${width},height=${height}`;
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

async function fetchNativeTargetMonitor(mode: CustomerMonitorMode = getCustomerMonitorMode()): Promise<{
  local: boolean;
  bounds: NormalizedScreenBounds | null;
  confirmedNoSecondary: boolean;
}> {
  if (typeof fetch !== "function") return { local: false, bounds: null, confirmedNoSecondary: false };
  try {
    const res = await fetch(`${apiBase()}api/customer-window/screens?mode=${encodeURIComponent(mode)}`, { credentials: "same-origin" });
    if (!res.ok) return { local: false, bounds: null, confirmedNoSecondary: false };
    const data = (await res.json()) as NativeScreensResponse;
    if (!data.local) return { local: false, bounds: null, confirmedNoSecondary: false };
    const screens = Array.isArray(data.screens) ? data.screens : [];
    if (data.selected && !data.fallbackToPrimary) {
      return { local: true, bounds: normalizeScreenBounds(data.selected), confirmedNoSecondary: false };
    }
    if (mode === "auto" && data.secondary) {
      return { local: true, bounds: normalizeScreenBounds(data.secondary), confirmedNoSecondary: false };
    }
    const picked = selectCustomerScreen({ screens }, mode);
    if (picked) return { local: true, bounds: normalizeScreenBounds(picked), confirmedNoSecondary: false };
    return { local: true, bounds: null, confirmedNoSecondary: screens.length <= 1 || data.fallbackToPrimary === true };
  } catch {
    return { local: false, bounds: null, confirmedNoSecondary: false };
  }
}

async function placeViaNativeWindowsApi(
  titleMarker = CUSTOMER_WINDOW_TITLE,
  maximize = true,
  mode: CustomerMonitorMode = getCustomerMonitorMode(),
): Promise<NativePlaceResponse | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetch(`${apiBase()}api/customer-window/place`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ titleMarker, maximize, mode }),
    });
    if (!res.ok) return null;
    return (await res.json()) as NativePlaceResponse;
  } catch {
    return null;
  }
}

/**
 * 창이 실제로 목표 모니터 영역 안에 위치했는지 확인한다.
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
 * 창 이동 → 크기 조절 → 전체화면(F11 상당) 순서를 엄격히 보장한다:
 * 1) 전체화면 상태면 먼저 해제 (주 모니터 복귀 방지)
 * 2) 목표 모니터 좌상단(음수 X/Y 포함)으로 먼저 moveTo
 * 3) 목표 모니터 크기로 resizeTo
 * 4) 크기 조절 중 경계 보정으로 밀리지 않도록 좌상단 좌표 재적용
 * 5) 옵션(requestFullscreen) 활성화 시 전체화면 진입 시도(정책 거부 시 예외 없이 최대 크기 유지)
 */
export async function applyWindowBoundsInOrder(
  target: Window,
  bounds: NormalizedScreenBounds,
  options: { requestFullscreen?: boolean } = {},
): Promise<void> {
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
  // 실제 목표 모니터 영역에 안착한 경우에만 전체화면을 시도한다(주 모니터 클램핑 상태에서 전체화면 잠금 원천 차단).
  if (options.requestFullscreen && isWindowOnBounds(target, bounds)) {
    try {
      const rootEl = target.document?.documentElement as (HTMLElement & { requestFullscreen?: () => Promise<void> }) | undefined;
      if (rootEl && !target.document?.fullscreenElement && typeof rootEl.requestFullscreen === "function") {
        await rootEl.requestFullscreen().catch(() => undefined);
      }
    } catch { /* 브라우저 제스처 정책으로 거부되면 최대 크기/OS 최대화를 유지한다. */ }
  }
}

/**
 * 앱 진입 시 목표 모니터 좌표를 미리 캐시해 두어,
 * 사용자가 영상 재생/세탁 가격 안내 창을 누르는 즉시 음수 좌표를 포함한 window.open으로 열리게 한다.
 */
export async function primeCustomerScreen(
  host: ScreenWindow = window,
  mode: CustomerMonitorMode = getCustomerMonitorMode(),
): Promise<NormalizedScreenBounds | null> {
  if (primed && cachedSecondary) return cachedSecondary;
  primed = true;

  // 1) Windows 로컬 서버에서 OS 실제 모니터(!Primary 또는 고정 순번) 좌표 우선 확보 (브라우저 권한 팝업 불필요)
  const native = await fetchNativeTargetMonitor(mode);
  if (native.bounds) {
    cachedSecondary = native.bounds;
    return cachedSecondary;
  }

  // 2) 브라우저 Window Management 권한이 이미 granted이면 즉시 조회
  if (host.getScreenDetails) {
    const perm = await queryWindowManagementPermission(host);
    if (perm === "granted") {
      try {
        detailsPromise ??= host.getScreenDetails();
        const selected = selectCustomerScreen(await detailsPromise, mode);
        if (selected) {
          cachedSecondary = normalizeScreenBounds(selected);
          return cachedSecondary;
        }
      } catch {
        detailsPromise = null;
      }
    }
  }

  return cachedSecondary;
}

/**
 * 어떤 PC 환경에서도 확장 모드 보조 모니터(또는 매장 설정 고정 모니터)에 강제 배치한다.
 * - 브라우저 권한 상태(granted / prompt / denied / 미지원)와 무관하게 Windows 로컬 OS 네이티브 배치(이동→크기→SW_MAXIMIZE)를 자동 결합한다.
 * - 보조 모니터가 없는 단일 모니터 PC에서는 예외 없이 주 모니터로 안전 폴백한다.
 */
export async function positionCustomerWindow(
  target: Window,
  host: ScreenWindow = window,
  options: { allowNativeFallback?: boolean; mode?: CustomerMonitorMode; requestFullscreen?: boolean } = {},
): Promise<boolean> {
  if (target.closed) return false;
  const allowNativeFallback = options.allowNativeFallback !== false;
  const mode = normalizeCustomerMonitorMode(options.mode ?? getCustomerMonitorMode());
  // 기본값을 false로 두어 브라우저 requestFullscreen 잠금 가능성을 원천 차단하고,
  // Windows 로컬 환경에서는 보조 모니터 한정 OS SetWindowPos + SW_MAXIMIZE만 사용한다.
  const requestFullscreen = options.requestFullscreen === true;

  let resolvedBounds: NormalizedScreenBounds | null = null;
  const browserApiSupported = Boolean(host.getScreenDetails);
  let browserPermissionDenied = false;
  let knownScreens: CustomerScreen[] | undefined;
  let confirmedNoSecondary = false;

  const perm = host.getScreenDetails ? await queryWindowManagementPermission(host) : "unsupported";

  // 1) 브라우저 권한이 이미 허용(granted)되어 있거나, 네이티브 폴백이 비활성화된 환경에서는 getScreenDetails 우선 조회
  if (host.getScreenDetails && (perm === "granted" || !allowNativeFallback)) {
    try {
      if (perm === "denied") {
        browserPermissionDenied = true;
      } else {
        detailsPromise ??= host.getScreenDetails();
        const details = await detailsPromise;
        knownScreens = details.screens;
        const selected = selectCustomerScreen(details, mode);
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

  // 2) Windows 로컬 OS에서 권한 팝업 없이 실제 목표 모니터 좌표 확보
  let nativeLocalAvailable = false;
  if (!resolvedBounds && allowNativeFallback) {
    const nativeInfo = await fetchNativeTargetMonitor(mode);
    nativeLocalAvailable = nativeInfo.local;
    if (nativeInfo.bounds) {
      resolvedBounds = nativeInfo.bounds;
      cachedSecondary = nativeInfo.bounds;
      confirmedNoSecondary = false;
    } else if (nativeInfo.confirmedNoSecondary) {
      confirmedNoSecondary = true;
      cachedSecondary = null;
    }
  }

  if (target.closed) return false;

  // 3) 비-Windows 웹 환경에서 권한이 prompt/unsupported 상태인 경우 getScreenDetails 폴백 시도
  if (!resolvedBounds && !confirmedNoSecondary && !nativeLocalAvailable && host.getScreenDetails && (perm === "prompt" || perm === "unsupported")) {
    try {
      detailsPromise ??= host.getScreenDetails();
      const details = await detailsPromise;
      knownScreens = details.screens;
      const selected = selectCustomerScreen(details, mode);
      if (selected) {
        resolvedBounds = normalizeScreenBounds(selected);
        cachedSecondary = resolvedBounds;
      } else if (Array.isArray(details.screens) && details.screens.length <= 1) {
        confirmedNoSecondary = true;
        cachedSecondary = null;
      }
    } catch {
      detailsPromise = null;
      browserPermissionDenied = true;
    }
  }

  if (target.closed) return false;

  // 4) 목표 모니터 배치 실행: 이동 → 크기 조절 → 전체화면/OS 최대화
  if (resolvedBounds) {
    let browserMoveSucceeded = false;
    // Windows 로컬 OS 배치가 가능하면 브라우저 requestFullscreen 잠금을 피하고 OS SetWindowPos + SW_MAXIMIZE에 맡긴다.
    const shouldTryBrowserFullscreen = requestFullscreen && !nativeLocalAvailable;
    try {
      await applyWindowBoundsInOrder(target, resolvedBounds, { requestFullscreen: shouldTryBrowserFullscreen });
      // 브라우저가 음수 좌표를 주 모니터(0)로 클램핑했는지 확인
      browserMoveSucceeded = isWindowOnBounds(target, resolvedBounds);
    } catch {
      browserMoveSucceeded = false;
    }

    // Windows 로컬 환경에서는 권한 팝업·브라우저 클램핑 여부와 무관하게 OS 네이티브 최대화(SW_MAXIMIZE)까지 강제 보정
    if (allowNativeFallback && (nativeLocalAvailable || !browserMoveSucceeded)) {
      const nativePlaced = await placeViaNativeWindowsApi(CUSTOMER_WINDOW_TITLE, true, mode);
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

    if (browserMoveSucceeded) {
      warned = false;
      return true;
    }
  }

  // 5) 좌표 조회 단계에서 놓쳤더라도 Windows OS 네이티브 강제 배치 1회 추가 시도
  if (!resolvedBounds && !confirmedNoSecondary && allowNativeFallback) {
    const nativePlaced = await placeViaNativeWindowsApi(CUSTOMER_WINDOW_TITLE, true, mode);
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

  // 6) 보조 모니터가 없는 단일 모니터 PC에서는 접수창을 잠그지 않는 70% 일반 창으로 주 모니터에 안전 폴백
  if (confirmedNoSecondary) {
    try {
      const primary = getPrimaryFallbackBounds(host, knownScreens);
      const safeW = Math.max(720, Math.round(primary.width * 0.7));
      const safeH = Math.max(520, Math.round(primary.height * 0.7));
      await applyWindowBoundsInOrder(target, {
        left: primary.left + Math.round((primary.width - safeW) / 2),
        top: primary.top + Math.round((primary.height - safeH) / 2),
        width: safeW,
        height: safeH,
        isPrimary: true,
      }, { requestFullscreen: false });
    } catch { /* 브라우저가 창 크기 변경을 제한하면 기본 표시를 유지한다. */ }
    notify(host, "연결된 보조 모니터가 없어 주 모니터에 고객창을 일반 창으로 표시합니다. 보조 모니터 연결 후 확장 모드를 확인해 주세요.");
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
 * 고객창을 목표 모니터(보조 모니터 또는 고정 선택 모니터)에 배치한다.
 * 중요: 주 모니터(0, 0)로 먼저 moveTo하지 않으며(주 모니터 튕김 방지),
 * 캐시된 목표 모니터 좌표가 있으면 즉시 이동→크기 조절을 적용한 뒤 비동기 검증·OS 최대화로 확정한다.
 */
export function enlargeCustomerWindow(target: Window, host: ScreenWindow = window) {
  if (target.closed) return;
  registerActiveCustomerWindow(target);
  if (cachedSecondary) {
    try {
      target.moveTo(Math.round(cachedSecondary.left), Math.round(cachedSecondary.top));
      target.resizeTo(Math.max(640, Math.round(cachedSecondary.width)), Math.max(480, Math.round(cachedSecondary.height)));
    } catch { /* 브라우저가 즉시 이동을 제한하면 아래 비동기 배치·OS 폴백으로 넘긴다. */ }
  }
  void positionCustomerWindow(target, host);
}

function sameDestinationUrl(target: Window, nextUrl: string): boolean {
  try {
    const base = typeof window !== "undefined" ? window.location.href : "http://localhost/";
    const a = new URL(target.location.href, base);
    const b = new URL(nextUrl, base);
    return a.pathname === b.pathname && a.search === b.search;
  } catch {
    return false;
  }
}

/**
 * 모든 고객용 팝업(영상 재생, 세탁 가격 안내, 명품 계산기, 전후 비교)의 단일 진입점.
 * - 이미 열린 고객 창이 있으면 새 창을 주 모니터에 중복 생성하지 않고 기존 창을 그대로 재사용한다.
 */
export function openCustomerDisplayWindow(url: string, host: ScreenWindow = window): Window | null {
  startMainAppCustomerLifecycle();
  const existing = getActiveCustomerWindow();
  if (existing && !existing.closed) {
    try {
      if (!sameDestinationUrl(existing, url)) {
        existing.location.href = url;
      }
    } catch { /* 교차 출처 등 접근 불가 시 아래 window.open 재사용 경로로 폴백 */ }
    enlargeCustomerWindow(existing, host);
    return existing;
  }

  const features = buildCustomerWindowFeatures(host, cachedSecondary);
  const target = host.open(url, CUSTOMER_WINDOW_NAME, features);
  if (!target) return null;
  registerActiveCustomerWindow(target);
  enlargeCustomerWindow(target, host);
  return target;
}

/**
 * [매장설정 → 05 영상관리] 또는 고객 화면 상단에서 즉시 2번 보조 모니터로 이동·재정렬할 때 사용한다.
 * - 열려 있는 고객 창이 있으면 그 창을 즉시 목표 모니터로 이동하고,
 * - 닫혀 있거나 다른 탭에서 열렸더라도 Windows 로컬 OS 네이티브 배치를 직접 시도한다.
 */
export async function placeCustomerWindowNow(
  mode: CustomerMonitorMode = "monitor-2",
  host: ScreenWindow = window,
  openUrlIfClosed?: string,
): Promise<{ placed: boolean; message: string }> {
  const safeMode = normalizeCustomerMonitorMode(mode);
  cachedSecondary = null;
  primed = false;
  warned = false;
  const existing = getActiveCustomerWindow();
  if (existing && !existing.closed) {
    const ok = await positionCustomerWindow(existing, host, { mode: safeMode, requestFullscreen: false });
    return {
      placed: ok,
      message: ok
        ? "고객 화면을 지정한 모니터로 이동·재정렬했습니다."
        : "보조 모니터가 감지되지 않거나 권한이 필요합니다. Windows 디스플레이 확장 모드를 확인해 주세요.",
    };
  }
  const nativePlaced = await placeViaNativeWindowsApi(CUSTOMER_WINDOW_TITLE, true, safeMode);
  if (nativePlaced?.placed) {
    if (nativePlaced.monitor) cachedSecondary = normalizeScreenBounds(nativePlaced.monitor);
    return { placed: true, message: "열려 있는 고객 화면을 지정한 모니터로 이동·재정렬했습니다." };
  }
  if (openUrlIfClosed) {
    const opened = openCustomerDisplayWindow(openUrlIfClosed, host);
    if (opened) {
      const ok = await positionCustomerWindow(opened, host, { mode: safeMode, requestFullscreen: false });
      return {
        placed: ok,
        message: ok
          ? "고객 화면을 열고 지정한 모니터로 배치했습니다."
          : "고객 화면을 일반 창으로 열었습니다. 보조 모니터 연결과 Windows 확장 모드를 확인해 주세요.",
      };
    }
  }
  return {
    placed: false,
    message: nativePlaced?.reason === "no-secondary-monitor"
      ? "연결된 보조 모니터가 없습니다. Windows 디스플레이 설정의 확장 모드를 확인해 주세요."
      : "열려 있는 고객 화면을 찾지 못했습니다. 먼저 안내 영상이나 고객 화면을 열어 주세요.",
  };
}

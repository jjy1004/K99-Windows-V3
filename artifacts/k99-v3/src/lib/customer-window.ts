export const CUSTOMER_WINDOW_NOTICE = "k99-customer-window-notice";
export const CUSTOMER_WINDOW_NAME = "k99-customer-display";
export const CUSTOMER_WINDOW_TITLE = "고객화면";
export const CUSTOMER_LIFECYCLE_CHANNEL = "k99-customer-lifecycle";
const LEGACY_MONITOR_MODE_KEY = "k99:customer-monitor-mode";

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
  dpiScale?: number;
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

export type NativePlaceResponse = {
  local?: boolean;
  placed?: boolean;
  verified?: boolean;
  attempts?: number;
  targetDisplayId?: string;
  actualDisplayId?: string;
  monitor?: CustomerScreen | null;
  rect?: { left: number; top: number; width: number; height: number };
  mode?: CustomerMonitorMode;
  restoredPreferred?: boolean;
  fallbackToPrimary?: boolean;
  fallbackReason?: string;
  reason?: string;
};

type NativeScreensResponse = {
  local?: boolean;
  screens?: CustomerScreen[];
  secondary?: CustomerScreen | null;
  selected?: CustomerScreen | null;
  preferredDisplayId?: string;
  restoredPreferred?: boolean;
  fallbackToPrimary?: boolean;
  fallbackReason?: string;
};

export type PlaceWindowNowResult = {
  placed: boolean;
  verified: boolean;
  targetDisplayId?: string;
  actualDisplayId?: string;
  rect?: { left: number; top: number; width: number; height: number };
  fallbackToPrimary?: boolean;
  fallbackReason?: string;
  message: string;
};

let detailsPromise: Promise<CustomerScreens> | null = null;
let cachedSecondary: NormalizedScreenBounds | null = null;
let activeCustomerWindow: Window | null = null;
let configuredMonitorMode: CustomerMonitorMode = "auto";
let configuredDisplayId = "";
let warned = false;
let primed = false;
let lifecycleStarted = false;
let inFlightPositionPromise: Promise<boolean> | null = null;
let inFlightManualPlacePromise: Promise<PlaceWindowNowResult> | null = null;

/** 구버전 localStorage 캐시가 서버 DB 설정을 덮어쓰는 충돌 경로를 정리한다. */
function clearLegacyMonitorStorage(): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(LEGACY_MONITOR_MODE_KEY);
    }
  } catch { /* ignore */ }
}

/**
 * 메인 접수 앱의 생존(heartbeat)과 종료(closing) 신호를 고객 영상 창에 전파한다.
 * - 새로고침(F5) 시에는 재로딩 직후 heartbeat가 재개되므로 고객 영상 창이 유지된다.
 * - X 버튼·Alt+F4 등으로 실제 앱이 닫히면 closing 이후 heartbeat가 중단되어 고객 영상 창이 자동 종료된다.
 */
export function startMainAppCustomerLifecycle(): void {
  if (lifecycleStarted || typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  lifecycleStarted = true;
  clearLegacyMonitorStorage();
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
  const onClosing = () => { send("closing"); };
  window.addEventListener("pagehide", onClosing);
  window.addEventListener("beforeunload", onClosing);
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
  return configuredMonitorMode;
}

export function getCustomerMonitorDisplayId(): string {
  return configuredDisplayId;
}

export function setCustomerMonitorMode(
  mode: CustomerMonitorMode | undefined | null,
  displayId?: string | null,
): void {
  const next = normalizeCustomerMonitorMode(mode);
  const nextId = typeof displayId === "string" ? displayId.trim() : configuredDisplayId;
  const changed = configuredMonitorMode !== next || configuredDisplayId !== nextId;
  configuredMonitorMode = next;
  configuredDisplayId = nextId;
  clearLegacyMonitorStorage();
  if (changed) {
    cachedSecondary = null;
    primed = false;
    warned = false;
  }
}

export async function saveCustomerMonitorPreference(
  mode: CustomerMonitorMode,
  displayId?: string,
): Promise<boolean> {
  setCustomerMonitorMode(mode, displayId);
  if (typeof fetch !== "function") return false;
  try {
    const res = await fetch(`${apiBase()}api/customer-window/preference`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ mode: normalizeCustomerMonitorMode(mode), displayId }),
    });
    return res.ok;
  } catch {
    return false;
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

/**
 * 서버 DisplayManager와 동일한 결정 규칙(a):
 * 0번은 항상 Primary(주/접수 모니터), 1번~은 보조 모니터(!Primary)로 정렬한다.
 */
function sortScreensForSlot(screens: CustomerScreen[]): CustomerScreen[] {
  return [...screens].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    const da = /(\d+)$/.exec(a.deviceName ?? "");
    const db = /(\d+)$/.exec(b.deviceName ?? "");
    if (da && db && Number(da[1]) !== Number(db[1])) return Number(da[1]) - Number(db[1]);
    const na = normalizeScreenBounds(a);
    const nb = normalizeScreenBounds(b);
    return na.left - nb.left || na.top - nb.top;
  });
}

export function selectCustomerScreen(
  value: CustomerScreens,
  mode: CustomerMonitorMode = getCustomerMonitorMode(),
): CustomerScreen | undefined {
  const screens = Array.isArray(value.screens) ? value.screens : [];
  if (screens.length === 0) return undefined;

  if (mode === "monitor-1") {
    return sortScreensForSlot(screens)[0];
  }

  const sorted = sortScreensForSlot(screens);
  const explicitSecondaries = sorted.filter((screen) => screen.isPrimary === false);
  if (explicitSecondaries.length > 0) {
    if (configuredDisplayId) {
      const matched = explicitSecondaries.find(
        (s) => (s.deviceName ?? "").toLowerCase() === configuredDisplayId.toLowerCase(),
      );
      if (matched) return matched;
    }
    return explicitSecondaries[0];
  }

  if (mode === "monitor-2") {
    return sorted.length >= 2 ? sorted[1] : undefined;
  }

  const current = value.currentScreen;
  const others = current ? screens.filter((screen) => !isSameScreen(screen, current)) : [];
  const implicitSecondary = others.find((screen) => screen.isPrimary !== true);
  if (implicitSecondary) return implicitSecondary;

  return undefined;
}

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
  configuredMonitorMode = "auto";
  configuredDisplayId = "";
  warned = false;
  primed = false;
  inFlightPositionPromise = null;
  inFlightManualPlacePromise = null;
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
  const availW = host.screen?.availWidth || 1280;
  const availH = host.screen?.availHeight || 800;
  const width = Math.max(720, Math.round(availW * 0.7));
  const height = Math.max(520, Math.round(availH * 0.7));
  return `popup,resizable=yes,scrollbars=yes,width=${width},height=${height}`;
}

function notify(host: Window, message: string, force = false) {
  if (warned && !force) return;
  warned = true;
  console.warn("[DisplayManager]", message);
  try {
    host.dispatchEvent(new CustomEvent(CUSTOMER_WINDOW_NOTICE, { detail: message }));
  } catch { /* ignore */ }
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
  fallbackReason?: string;
}> {
  if (typeof fetch !== "function") return { local: false, bounds: null, confirmedNoSecondary: false };
  try {
    const params = new URLSearchParams({ mode });
    if (configuredDisplayId) params.set("preferredDisplayId", configuredDisplayId);
    const res = await fetch(`${apiBase()}api/customer-window/screens?${params.toString()}`, { credentials: "same-origin" });
    if (!res.ok) return { local: false, bounds: null, confirmedNoSecondary: false };
    const data = (await res.json()) as NativeScreensResponse;
    if (!data.local) return { local: false, bounds: null, confirmedNoSecondary: false };
    const screens = Array.isArray(data.screens) ? data.screens : [];
    if (data.selected && !data.fallbackToPrimary) {
      return { local: true, bounds: normalizeScreenBounds(data.selected), confirmedNoSecondary: false, fallbackReason: data.fallbackReason };
    }
    if (mode === "auto" && data.secondary) {
      return { local: true, bounds: normalizeScreenBounds(data.secondary), confirmedNoSecondary: false, fallbackReason: data.fallbackReason };
    }
    return {
      local: true,
      bounds: null,
      confirmedNoSecondary: screens.filter((s) => s.isPrimary === false).length === 0 || data.fallbackToPrimary === true,
      fallbackReason: data.fallbackReason,
    };
  } catch {
    return { local: false, bounds: null, confirmedNoSecondary: false };
  }
}

async function placeViaDisplayManager(options: {
  titleMarker?: string;
  maximize?: boolean;
  mode?: CustomerMonitorMode;
  preferredDisplayId?: string;
  persist?: boolean;
}): Promise<NativePlaceResponse | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetch(`${apiBase()}api/customer-window/place`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        titleMarker: options.titleMarker ?? CUSTOMER_WINDOW_TITLE,
        maximize: options.maximize !== false,
        mode: options.mode ?? getCustomerMonitorMode(),
        preferredDisplayId: options.preferredDisplayId ?? (configuredDisplayId || undefined),
        persist: options.persist === true,
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as NativePlaceResponse;
  } catch {
    return null;
  }
}

function describeNativePlaceFailure(res: NativePlaceResponse | null): string {
  const reason = res?.fallbackReason || res?.reason;
  if (reason === "no-secondary-monitor") {
    return "연결된 보조(2번) 모니터가 감지되지 않아 주 모니터에 일반 창으로 유지합니다. Windows 디스플레이 설정의 확장 모드를 확인해 주세요.";
  }
  if (reason === "window-not-found") {
    return "열려 있는 고객 화면 창을 찾지 못했습니다. 고객 화면을 먼저 연 뒤 다시 시도해 주세요.";
  }
  if (reason === "verification-mismatch") {
    return `보조 모니터 이동 후 실제 위치 검증에 실패했습니다 (목표: ${res?.targetDisplayId ?? "2번 모니터"}, 실제: ${res?.actualDisplayId ?? "미확인"}). Windows 디스플레이 확장 모드·DPI 설정을 확인해 주세요.`;
  }
  if (reason === "no-session") {
    return "Windows 사용자 데스크톱 세션에서 실행되지 않아 창 위치를 제어할 수 없습니다.";
  }
  return "보조 모니터 이동에 실패했습니다. Windows 디스플레이 확장 모드와 고객 화면 상태를 확인해 주세요.";
}

export function isWindowOnBounds(target: Window, bounds: NormalizedScreenBounds): boolean {
  const actualX = Number.isFinite(target.screenX) ? target.screenX : target.screenLeft;
  const actualY = Number.isFinite(target.screenY) ? target.screenY : target.screenTop;
  if (!Number.isFinite(actualX) || !Number.isFinite(actualY)) return true;
  const margin = 96;
  const inX = actualX >= bounds.left - margin && actualX < bounds.left + bounds.width - margin;
  const inY = actualY >= bounds.top - margin && actualY < bounds.top + bounds.height - margin;
  return inX && inY;
}

/** 비-Windows 웹 미리보기 전용 창 좌표 적용(Windows 로컬에서는 DisplayManager가 전담하므로 호출하지 않음). */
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
  } catch { /* ignore */ }

  const left = Math.round(bounds.left);
  const top = Math.round(bounds.top);
  const width = Math.max(640, Math.round(bounds.width));
  const height = Math.max(480, Math.round(bounds.height));

  target.moveTo(left, top);
  target.resizeTo(width, height);
  if (!isWindowOnBounds(target, bounds)) {
    target.moveTo(left, top);
  }
  if (options.requestFullscreen && isWindowOnBounds(target, bounds)) {
    try {
      const rootEl = target.document?.documentElement as (HTMLElement & { requestFullscreen?: () => Promise<void> }) | undefined;
      if (rootEl && !target.document?.fullscreenElement && typeof rootEl.requestFullscreen === "function") {
        await rootEl.requestFullscreen().catch(() => undefined);
      }
    } catch { /* ignore */ }
  }
}

export async function primeCustomerScreen(
  host: ScreenWindow = window,
  mode: CustomerMonitorMode = getCustomerMonitorMode(),
): Promise<NormalizedScreenBounds | null> {
  if (primed && cachedSecondary) return cachedSecondary;
  primed = true;

  const native = await fetchNativeTargetMonitor(mode);
  if (native.bounds) {
    cachedSecondary = native.bounds;
    return cachedSecondary;
  }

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
 * 단일 DisplayManager 경유 고객 창 배치:
 * - Windows 로컬(local: true)에서는 서버 DisplayManager(SetWindowPlacement + SetWindowPos + 검증 3회 재시도)만 실행한다.
 *   렌더러가 moveTo/resizeTo로 좌표를 덮어쓰는 이중 충돌 경로를 완전히 제거했다.
 * - 비-Windows 웹 미리보기(local: false) 또는 단위 테스트(allowNativeFallback: false)에서만 브라우저 getScreenDetails 폴백을 사용한다.
 */
export async function positionCustomerWindow(
  target: Window,
  host: ScreenWindow = window,
  options: { allowNativeFallback?: boolean; mode?: CustomerMonitorMode; requestFullscreen?: boolean; persist?: boolean } = {},
): Promise<boolean> {
  if (target.closed) return false;
  const allowNativeFallback = options.allowNativeFallback !== false;
  const mode = normalizeCustomerMonitorMode(options.mode ?? getCustomerMonitorMode());
  const requestFullscreen = options.requestFullscreen === true;

  // 1) Windows 로컬 단일 DisplayManager 우선 실행 (렌더러 임의 moveTo/resizeTo 개입 없음)
  if (allowNativeFallback) {
    const nativePlaced = await placeViaDisplayManager({
      titleMarker: CUSTOMER_WINDOW_TITLE,
      maximize: true,
      mode,
      persist: options.persist === true,
    });
    if (nativePlaced?.local) {
      if (nativePlaced.placed && nativePlaced.verified) {
        if (nativePlaced.monitor) {
          cachedSecondary = normalizeScreenBounds(nativePlaced.monitor);
          if (!nativePlaced.monitor.isPrimary && nativePlaced.actualDisplayId) {
            configuredDisplayId = nativePlaced.actualDisplayId;
          }
        }
        if (nativePlaced.fallbackReason === "preferred-disconnected") {
          notify(host, `저장된 선호 보조 모니터가 연결되지 않아 현재 보조 모니터(${nativePlaced.actualDisplayId ?? "2번 모니터"})에 배치했습니다.`, true);
        } else if (nativePlaced.fallbackToPrimary) {
          notify(host, "연결된 보조 모니터가 없어 주 모니터에 70% 일반 창으로 안전 폴백했습니다. 보조 모니터 연결 후 확장 모드를 확인해 주세요.", true);
          return false;
        } else {
          warned = false;
        }
        return true;
      }
      if (nativePlaced.reason === "no-secondary-monitor" || nativePlaced.fallbackToPrimary) {
        cachedSecondary = null;
      }
      notify(host, describeNativePlaceFailure(nativePlaced), true);
      return false;
    }
  }

  if (target.closed) return false;

  // 2) 비-Windows 웹 미리보기 전용 폴백 (getScreenDetails)
  let resolvedBounds: NormalizedScreenBounds | null = null;
  const browserApiSupported = Boolean(host.getScreenDetails);
  let browserPermissionDenied = false;
  let knownScreens: CustomerScreen[] | undefined;
  let confirmedNoSecondary = false;

  const perm = host.getScreenDetails ? await queryWindowManagementPermission(host) : "unsupported";
  if (host.getScreenDetails) {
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

  if (resolvedBounds) {
    try {
      await applyWindowBoundsInOrder(target, resolvedBounds, { requestFullscreen });
      if (isWindowOnBounds(target, resolvedBounds)) {
        warned = false;
        return true;
      }
    } catch { /* fall through to notice */ }
  }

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
    } catch { /* ignore */ }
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
 * 진행 중인 배치를 병합(직렬화)해 렌더러에서 여러 번 호출되어도 단일 DisplayManager 요청으로만 실행한다.
 * 동기 target.moveTo/resizeTo를 제거해 OS SetWindowPos와의 경합·1번 모니터 튕김을 차단했다.
 */
export function enlargeCustomerWindow(target: Window, host: ScreenWindow = window) {
  if (target.closed) return;
  registerActiveCustomerWindow(target);
  if (inFlightPositionPromise) return;
  inFlightPositionPromise = positionCustomerWindow(target, host).finally(() => {
    inFlightPositionPromise = null;
  });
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
 * - 이미 열린 고객 창이 있으면 중복 생성 없이 재사용하고 DisplayManager 배치를 1회 보강한다.
 * - 새로 열 때는 고객 화면 마운트(document.title="고객화면" 확정) 시 단일 DisplayManager 배치가 실행된다.
 */
export function openCustomerDisplayWindow(url: string, host: ScreenWindow = window): Window | null {
  startMainAppCustomerLifecycle();
  const existing = getActiveCustomerWindow();
  if (existing && !existing.closed) {
    try {
      if (!sameDestinationUrl(existing, url)) {
        existing.location.href = url;
      }
    } catch { /* ignore */ }
    enlargeCustomerWindow(existing, host);
    return existing;
  }

  const features = buildCustomerWindowFeatures(host, cachedSecondary);
  const target = host.open(url, CUSTOMER_WINDOW_NAME, features);
  if (!target) return null;
  registerActiveCustomerWindow(target);
  return target;
}

/**
 * [매장설정 → 05 영상관리] 및 고객 화면 상단 [2번 모니터로 이동] 버튼의 단일 핸들러.
 * - 중복 클릭을 직렬화(디바운스)하고, Windows DisplayManager를 통해 원자 이동·검증·선호 모니터 영구 저장까지 수행한다.
 * - 반환값에 실제 소속 displayId, rect, verified, fallbackReason을 담아 무음 실패를 차단한다.
 */
export async function placeCustomerWindowNow(
  mode: CustomerMonitorMode = "monitor-2",
  host: ScreenWindow = window,
  openUrlIfClosed?: string,
  options: { persist?: boolean } = {},
): Promise<PlaceWindowNowResult> {
  if (inFlightManualPlacePromise) return inFlightManualPlacePromise;

  const run = async (): Promise<PlaceWindowNowResult> => {
    const safeMode = normalizeCustomerMonitorMode(mode);
    const shouldPersist = options.persist !== false;
    cachedSecondary = null;
    primed = false;
    warned = false;

    const formatSuccess = (res: NativePlaceResponse): PlaceWindowNowResult => {
      const displayLabel = res.actualDisplayId || res.monitor?.deviceName || "보조 모니터";
      const rectText = res.rect ? ` (${res.rect.left}, ${res.rect.top} · ${res.rect.width}×${res.rect.height})` : "";
      if (res.fallbackToPrimary) {
        return {
          placed: false,
          verified: false,
          targetDisplayId: res.targetDisplayId,
          actualDisplayId: res.actualDisplayId,
          rect: res.rect,
          fallbackToPrimary: true,
          fallbackReason: res.fallbackReason ?? "no-secondary-monitor",
          message: `연결된 보조 모니터가 없어 주 모니터(${displayLabel})에 일반 창으로 유지했습니다. Windows 확장 모드를 확인해 주세요.`,
        };
      }
      const prefNote = res.fallbackReason === "preferred-disconnected"
        ? " (이전 선호 모니터가 연결 해제되어 현재 보조 모니터로 전환·저장됨)"
        : "";
      return {
        placed: true,
        verified: true,
        targetDisplayId: res.targetDisplayId,
        actualDisplayId: res.actualDisplayId,
        rect: res.rect,
        fallbackToPrimary: false,
        fallbackReason: res.fallbackReason ?? "none",
        message: `고객 화면을 ${displayLabel}에 이동·검증 완료했습니다${rectText}.${prefNote}`,
      };
    };

    // 1) 서버 DisplayManager에 직접 이동·검증·영구 저장 요청
    let nativePlaced = await placeViaDisplayManager({
      titleMarker: CUSTOMER_WINDOW_TITLE,
      maximize: true,
      mode: safeMode,
      persist: shouldPersist,
    });

    // 창이 아직 닫혀 있으면 열기 후 타이틀 확정 대기(350ms) 뒤 DisplayManager 재실행
    if (nativePlaced?.local && !nativePlaced.placed && nativePlaced.reason === "window-not-found" && openUrlIfClosed) {
      const opened = openCustomerDisplayWindow(openUrlIfClosed, host);
      if (opened) {
        await new Promise((r) => window.setTimeout(r, 350));
        nativePlaced = await placeViaDisplayManager({
          titleMarker: CUSTOMER_WINDOW_TITLE,
          maximize: true,
          mode: safeMode,
          persist: shouldPersist,
        });
      }
    }

    if (nativePlaced?.local) {
      if (nativePlaced.placed && nativePlaced.verified) {
        if (nativePlaced.monitor) {
          cachedSecondary = normalizeScreenBounds(nativePlaced.monitor);
        }
        setCustomerMonitorMode(safeMode, nativePlaced.monitor?.isPrimary ? "" : (nativePlaced.actualDisplayId || nativePlaced.monitor?.deviceName || ""));
        return formatSuccess(nativePlaced);
      }
      return {
        placed: false,
        verified: false,
        targetDisplayId: nativePlaced.targetDisplayId,
        actualDisplayId: nativePlaced.actualDisplayId,
        rect: nativePlaced.rect,
        fallbackToPrimary: nativePlaced.fallbackToPrimary,
        fallbackReason: nativePlaced.fallbackReason ?? nativePlaced.reason ?? "place-failed",
        message: describeNativePlaceFailure(nativePlaced),
      };
    }

    // 2) 비-Windows 웹 미리보기 폴백
    const target = getActiveCustomerWindow() ?? (openUrlIfClosed ? openCustomerDisplayWindow(openUrlIfClosed, host) : host);
    if (!target || target.closed) {
      return {
        placed: false,
        verified: false,
        fallbackReason: "window-not-found",
        message: "열려 있는 고객 화면을 찾지 못했습니다. 브라우저 팝업 허용 여부를 확인해 주세요.",
      };
    }
    const ok = await positionCustomerWindow(target, host, { allowNativeFallback: false, mode: safeMode, requestFullscreen: false });
    return {
      placed: ok,
      verified: ok,
      fallbackReason: ok ? "none" : "non-windows",
      message: ok
        ? "고객 화면을 지정한 모니터로 이동·재정렬했습니다."
        : "웹 미리보기 환경이거나 보조 모니터가 감지되지 않았습니다. Windows 매장 PC에서 확장 모드를 확인해 주세요.",
    };
  };

  inFlightManualPlacePromise = run().finally(() => {
    inFlightManualPlacePromise = null;
  });
  return inFlightManualPlacePromise;
}

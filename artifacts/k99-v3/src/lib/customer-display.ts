import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetMonitorVideoLibraryQueryKey, useGetMonitorVideoLibrary, type StoreSettings, type MonitorVideoLibrary } from "@workspace/api-client-react";
import { safeHttps, uid } from "@/lib/k99";
import type { LuxuryPricingState } from "@/lib/luxury-pricing";
export {
  enlargeCustomerWindow,
  openCustomerDisplayWindow,
  placeCustomerWindowNow,
  primeCustomerScreen,
  saveCustomerMonitorPreference,
  setCustomerMonitorMode,
  getCustomerMonitorMode,
  CUSTOMER_WINDOW_NOTICE,
  type CustomerMonitorMode,
} from "./customer-window";
import { openCustomerDisplayWindow } from "./customer-window";
import { monitorVideoAudio } from "./monitor-video-audio";

export const DISPLAY_CHANNEL = "k99-customer-display";

export type VideoKey = "laundry" | "dry" | "pricing" | "sneakers" | "waiting";
export const VIDEO_LIST: { key: VideoKey; label: string }[] = [
  { key: "laundry", label: "세탁 안내" },
  { key: "dry", label: "드라이세탁 안내" },
  { key: "pricing", label: "세탁 가격 안내" },
  { key: "sneakers", label: "프리미엄 운동화" },
  { key: "waiting", label: "대기 홍보 영상" },
];

/** 고객화면에 전달하는 공개용 데이터. 이름·전화·주소·메모는 절대 넣지 않는다. */
export type DisplayItem = { name: string; quantity: number; amount: number; generalPrice?: number; premiumExtra?: number };
export type DisplayVideo = { key: VideoKey; label: string; url: string; playId?: string };
export type DisplayComparisonPhoto = { url: string; itemName?: string; createdAt?: string };
export type DisplayComparison = { photos: DisplayComparisonPhoto[]; index: number; title?: string };
export type DisplayPayload = {
  ts: number;
  seq: number;
  storeName: string;
  mode: "idle" | "order" | "video" | "program" | "comparison";
  items: DisplayItem[];
  general: number;
  premium: number;
  total: number;
  subtotal?: number;
  discountAmount?: number;
  discountRate?: number;
  discountMinTotal?: number;
  celebrationKey?: string;
  voucher?: { member: boolean; balance: number; before?: number; used?: number; after?: number };
  amountsComplete?: boolean;
  video?: DisplayVideo;
  waitingVideo?: DisplayVideo;
  program?: { url: string; title: string };
  luxuryPricing?: LuxuryPricingState;
  comparison?: DisplayComparison;
};
export type VideoStatus = "playing" | "error" | "manual" | "embed" | "link";
export type DisplayMsg =
  | { type: "state"; payload: DisplayPayload }
  | { type: "hello" }
  | { type: "ended"; playId?: string; url: string }
  | { type: "status"; key: VideoKey; status: VideoStatus; detail?: string };

export const CUSTOMER_VIDEO_REQUEST = "k99-customer-video-request";
export type CustomerVideoRequest = { video: DisplayVideo; handled: boolean };
export const CUSTOMER_PROGRAM_REQUEST = "k99-customer-program-request";
export type CustomerProgramRequest = {
  program: { url: string; title: string };
  luxuryPricing?: LuxuryPricingState;
  handled: boolean;
  opened?: boolean;
};
export const CUSTOMER_PROGRAM_UPDATE_REQUEST = "k99-customer-program-update-request";
export type CustomerProgramUpdateRequest = {
  luxuryPricing: LuxuryPricingState;
  handled: boolean;
};
export const CUSTOMER_PROGRAM_CLOSE_REQUEST = "k99-customer-program-close-request";
let standaloneDisplay: {
  window: Window;
  channel: BroadcastChannel;
  storeName?: string;
  mode?: DisplayPayload["mode"];
  program?: { url: string; title: string };
  luxuryPricing?: LuxuryPricingState;
} | null = null;
let displaySeqCounter = 0;

/** 고객 전용 창에 표시할 세탁 전후 비교 사진 경로를 로컬 /api/photos/:id 로만 제한한다. */
export function safeComparisonPhotoUrl(raw: string | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (/^(?:\/[a-zA-Z0-9._-]+)*\/api\/photos\/[a-zA-Z0-9_-]{4,120}$/.test(value)) return value;
  return null;
}

/** 저장된 세탁 전후 비교 사진을 고객 전용 창(보조 모니터 큰 화면)으로 출력한다. 고객 개인정보는 전달하지 않는다. */
export function openCustomerComparison(
  photos: DisplayComparisonPhoto[],
  storeName: string,
  options?: { index?: number; title?: string },
): boolean {
  if (typeof BroadcastChannel === "undefined") return false;
  const safePhotos = photos
    .map(p => {
      const url = safeComparisonPhotoUrl(p.url);
      return url ? { url, itemName: p.itemName?.trim() || undefined, createdAt: p.createdAt } : null;
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);
  if (safePhotos.length === 0) return false;
  const clampedIndex = Math.max(0, Math.min(safePhotos.length - 1, Math.floor(options?.index ?? 0)));
  const comparison: DisplayComparison = {
    photos: safePhotos,
    index: clampedIndex,
    title: options?.title?.trim() || "세탁 전후 비교 사진",
  };

  const buildPayload = (): DisplayPayload => ({
    ts: Date.now(),
    seq: ++displaySeqCounter,
    storeName,
    mode: "comparison",
    comparison,
    items: [],
    general: 0,
    premium: 0,
    total: 0,
  });

  if (standaloneDisplay && !standaloneDisplay.window.closed) {
    const existing = standaloneDisplay;
    existing.storeName = storeName;
    existing.mode = "comparison";
    existing.channel.onmessage = (e: MessageEvent<DisplayMsg>) => {
      if (e.data?.type === "hello") existing.channel.postMessage({ type: "state", payload: buildPayload() } satisfies DisplayMsg);
    };
    existing.channel.postMessage({ type: "state", payload: buildPayload() } satisfies DisplayMsg);
    try { window.focus(); } catch { /* ignore */ }
    return true;
  }

  const name = `${DISPLAY_CHANNEL}-${uid()}`, channel = new BroadcastChannel(name);
  const target = openCustomerDisplayWindow(displayUrl(name));
  if (!target) { channel.close(); return false; }
  standaloneDisplay?.channel.close();
  standaloneDisplay = { window: target, channel, storeName, mode: "comparison" };
  const send = () => channel.postMessage({ type: "state", payload: buildPayload() } satisfies DisplayMsg);
  channel.onmessage = (e: MessageEvent<DisplayMsg>) => { if (e.data?.type === "hello") send(); };
  send();
  try { window.focus(); } catch { /* ignore */ }
  return true;
}

/** 등록된 명품 계산기만 고객창(보조 모니터 큰 화면)에 표시하며, 포커스는 점주 창에 유지한다. */
export function openCustomerProgram(
  url: string,
  title: string,
  storeName: string,
  luxuryPricing?: LuxuryPricingState,
): boolean {
  const safe = safeHttps(url);
  if (!safe || typeof BroadcastChannel === "undefined") return false;
  const request: CustomerProgramRequest = { program: { url: safe, title }, luxuryPricing, handled: false };
  window.dispatchEvent(new CustomEvent(CUSTOMER_PROGRAM_REQUEST, { detail: request }));
  if (request.handled) {
    try { window.focus(); } catch { /* ignore */ }
    return request.opened !== false;
  }

  const buildPayload = (
    targetStore: string,
    targetProgram: { url: string; title: string },
    targetPricing?: LuxuryPricingState,
  ): DisplayPayload => ({
    ts: Date.now(),
    seq: ++displaySeqCounter,
    storeName: targetStore,
    mode: "program",
    program: targetProgram,
    luxuryPricing: targetPricing,
    items: [],
    general: 0,
    premium: 0,
    total: 0,
  });

  if (standaloneDisplay && !standaloneDisplay.window.closed) {
    const existing = standaloneDisplay;
    existing.storeName = storeName;
    existing.mode = "program";
    existing.program = request.program;
    existing.luxuryPricing = luxuryPricing;
    existing.channel.onmessage = (e: MessageEvent<DisplayMsg>) => {
      if (e.data?.type === "hello" && existing.mode === "program" && existing.program) {
        existing.channel.postMessage({
          type: "state",
          payload: buildPayload(existing.storeName ?? storeName, existing.program, existing.luxuryPricing),
        } satisfies DisplayMsg);
      }
    };
    existing.channel.postMessage({
      type: "state",
      payload: buildPayload(storeName, request.program, luxuryPricing),
    } satisfies DisplayMsg);
    try { window.focus(); } catch { /* ignore */ }
    return true;
  }

  const name = `${DISPLAY_CHANNEL}-${uid()}`, channel = new BroadcastChannel(name);
  const target = openCustomerDisplayWindow(displayUrl(name));
  if (!target) { channel.close(); return false; }
  standaloneDisplay?.channel.close();
  const entry = { window: target, channel, storeName, mode: "program" as const, program: request.program, luxuryPricing };
  standaloneDisplay = entry;
  const send = () => {
    if (entry.mode !== "program" || !entry.program) return;
    channel.postMessage({
      type: "state",
      payload: buildPayload(entry.storeName ?? storeName, entry.program, entry.luxuryPricing),
    } satisfies DisplayMsg);
  };
  channel.onmessage = (e: MessageEvent<DisplayMsg>) => { if (e.data?.type === "hello") send(); };
  send();
  // 고객창을 보조 모니터에 연 직후 점주 측 조작 포커스가 빼앗기지 않도록 주 창 포커스 복원
  try { window.focus(); } catch { /* ignore */ }
  return true;
}

/** 점주 조작창에서 명품 세탁비 품목·구입 가격 등이 바뀔 때마다 고객창으로 즉시 미러링 발행한다. */
export function syncCustomerProgramPricing(luxuryPricing: LuxuryPricingState): void {
  const request: CustomerProgramUpdateRequest = { luxuryPricing, handled: false };
  window.dispatchEvent(new CustomEvent(CUSTOMER_PROGRAM_UPDATE_REQUEST, { detail: request }));
  if (request.handled) return;
  if (standaloneDisplay && !standaloneDisplay.window.closed && standaloneDisplay.mode === "program" && standaloneDisplay.program) {
    standaloneDisplay.luxuryPricing = luxuryPricing;
    try {
      standaloneDisplay.channel.postMessage({
        type: "state",
        payload: {
          ts: Date.now(),
          seq: ++displaySeqCounter,
          storeName: standaloneDisplay.storeName ?? "K99",
          mode: "program",
          program: standaloneDisplay.program,
          luxuryPricing,
          items: [],
          general: 0,
          premium: 0,
          total: 0,
        },
      } satisfies DisplayMsg);
    } catch { /* ignore */ }
  }
}

/** 점주 조작창 닫기 시 고객창의 프로그램 표시도 안전하게 이전 화면(대기/가격 안내)으로 복귀한다. */
export function closeCustomerProgram(): void {
  window.dispatchEvent(new CustomEvent(CUSTOMER_PROGRAM_CLOSE_REQUEST));
  if (standaloneDisplay && standaloneDisplay.mode === "program") {
    standaloneDisplay.mode = "idle";
    standaloneDisplay.program = undefined;
    standaloneDisplay.luxuryPricing = undefined;
    try {
      standaloneDisplay.channel.postMessage({
        type: "state",
        payload: {
          ts: Date.now(),
          seq: ++displaySeqCounter,
          storeName: standaloneDisplay.storeName ?? "K99",
          mode: "idle",
          items: [],
          general: 0,
          premium: 0,
          total: 0,
        },
      } satisfies DisplayMsg);
    } catch { /* ignore */ }
  }
}

/** 접수창이 열려 있으면 같은 고객창·입력 전환 흐름을 재사용한다. */
export function openCustomerVideo(video: DisplayVideo, waitingVideo: DisplayVideo | undefined, storeName: string): boolean {
  const request: CustomerVideoRequest = { video, handled: false };
  window.dispatchEvent(new CustomEvent(CUSTOMER_VIDEO_REQUEST, { detail: request }));
  if (request.handled) return true;
  if (typeof BroadcastChannel === "undefined") return false;
  const name = `${DISPLAY_CHANNEL}-${uid()}`;
  const channel = new BroadcastChannel(name);
  const target = openCustomerDisplayWindow(displayUrl(name));
  if (!target) { channel.close(); return false; }
  standaloneDisplay?.channel.close();
  standaloneDisplay = { window: target, channel };
  let state: DisplayPayload = { ts: Date.now(), seq: 0, storeName, mode: "video", items: [], general: 0, premium: 0, total: 0, video, waitingVideo };
  const send = () => {
    state = { ...state, ts: Date.now(), seq: state.seq + 1 };
    channel.postMessage({ type: "state", payload: state } satisfies DisplayMsg);
  };
  channel.onmessage = (e: MessageEvent<DisplayMsg>) => {
    if (e.data?.type === "hello") send();
    if (e.data?.type === "ended" && state.mode === "video" && state.video?.playId === e.data.playId && state.video?.url === e.data.url) {
      state = { ...state, mode: "idle", video: undefined };
      send();
    }
  };
  send();
  return true;
}

/** 다른 업무 화면에서 연 고객창도 접수 진입 시 같은 가격 안내 채널로 이어받는다. */
export function adoptCustomerVideoWindow(channel: string): Window | null {
  const current = standaloneDisplay;
  if (!current) return null;
  standaloneDisplay = null;
  current.channel.close();
  if (current.window.closed) return null;
  current.window.location.href = displayUrl(channel);
  return current.window;
}

const MONITOR_VIDEOS_SYNC_CHANNEL = "k99-monitor-videos-sync";
const MONITOR_VIDEOS_SYNC_STORAGE_KEY = "k99:monitor-videos-refreshed-at";

/** [영상 목록 새로고침] 시 접수 창·고객 화면 등 모든 열린 탭에 즉시 갱신 신호를 전파한다. */
export function notifyMonitorVideosRefreshed(): void {
  const stamp = String(Date.now());
  try {
    window.localStorage.setItem(MONITOR_VIDEOS_SYNC_STORAGE_KEY, stamp);
  } catch { /* ignore */ }
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(MONITOR_VIDEOS_SYNC_CHANNEL);
      ch.postMessage({ type: "refreshed", at: stamp });
      ch.close();
    }
  } catch { /* ignore */ }
}

/** 영상별 주소. 대기 홍보 영상만 미설정 시 기존 단일 영상 주소(videoUrl)를 명시적으로 대안 사용. */
export function useMonitorVideos() {
  const qc = useQueryClient();
  useEffect(() => {
    const refresh = () => { void qc.invalidateQueries({ queryKey: getGetMonitorVideoLibraryQueryKey() }); };
    const onStorage = (e: StorageEvent) => {
      if (e.key === MONITOR_VIDEOS_SYNC_STORAGE_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        ch = new BroadcastChannel(MONITOR_VIDEOS_SYNC_CHANNEL);
        ch.onmessage = () => refresh();
      }
    } catch { /* ignore */ }
    return () => {
      window.removeEventListener("storage", onStorage);
      try { ch?.close(); } catch { /* ignore */ }
    };
  }, [qc]);
  return useGetMonitorVideoLibrary({ query: { staleTime: 1000, refetchInterval: 3000, refetchOnWindowFocus: true, retry: 1 } });
}
export function monitorVideoTitle(key: VideoKey, library?: MonitorVideoLibrary) {
  return library?.slots.find(s => s.legacyKey === key)?.title ?? VIDEO_LIST.find(v => v.key === key)!.label;
}
export function videoSource(s: StoreSettings, key: VideoKey, library?: MonitorVideoLibrary): { raw: string; url: string | null; fallback: boolean; muted: boolean; volume: number } {
  const audio = monitorVideoAudio(key);
  const local = library?.local && library.slots.find(v => v.legacyKey === key);
  if (local && local.url && /^\/api\/videos\/files\/[1-5]\/[a-f0-9]{16}\.mp4$/.test(local.url))
    return { ...audio, raw: local.url, url: local.url, fallback: false };
  const own = s.videos?.[key]?.trim() ?? "";
  if (own) return { ...audio, raw: own, url: safeHttps(own), fallback: false };
  if (key === "waiting" && s.videoUrl?.trim()) return { ...audio, raw: s.videoUrl.trim(), url: safeHttps(s.videoUrl), fallback: true };
  return { ...audio, raw: "", url: null, fallback: false };
}

export function classifyVideo(url: string): { kind: "file" | "embed" | "page"; src: string } {
  if (/^\/api\/videos\/files\/[1-5]\/[a-f0-9]{16}\.mp4$/.test(url)) return { kind: "file", src: url };
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (/\.(mp4|webm|ogg|ogv|m4v|mov)$/i.test(u.pathname)) return { kind: "file", src: url };
    let yt = "";
    if (host === "youtu.be") yt = u.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") yt = u.searchParams.get("v") ?? (u.pathname.match(/\/(embed|shorts|live)\/([\w-]+)/)?.[2] ?? "");
    if (yt) return { kind: "embed", src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}?autoplay=1&playsinline=1` };
    if (host === "vimeo.com") {
      const id = u.pathname.match(/\/(\d+)/)?.[1];
      if (id) return { kind: "embed", src: `https://player.vimeo.com/video/${id}?autoplay=1` };
    }
    if (host === "player.vimeo.com") return { kind: "embed", src: url };
    return { kind: "page", src: url };
  } catch {
    return { kind: "page", src: url };
  }
}

export function displayUrl(channel?: string) {
  const base = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/customer-display`;
  return channel ? `${base}?channel=${encodeURIComponent(channel)}` : base;
}

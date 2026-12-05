import { useGetMonitorVideoLibrary, type StoreSettings, type MonitorVideoLibrary } from "@workspace/api-client-react";
import { safeHttps, uid } from "@/lib/k99";
export { enlargeCustomerWindow, CUSTOMER_WINDOW_NOTICE } from "./customer-window";
import { enlargeCustomerWindow } from "./customer-window";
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
export type DisplayPayload = {
  ts: number;
  seq: number;
  storeName: string;
  mode: "idle" | "order" | "video" | "program";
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
export type CustomerProgramRequest = { program: { url: string; title: string }; handled: boolean; opened?: boolean };
let standaloneDisplay: { window: Window; channel: BroadcastChannel } | null = null;

/** 등록된 명품 계산기만 고객창에 표시하며, 주소나 업무 자료를 저장하지 않는다. */
export function openCustomerProgram(url: string, title: string, storeName: string): boolean {
  const safe = safeHttps(url);
  if (!safe || typeof BroadcastChannel === "undefined") return false;
  const request: CustomerProgramRequest = { program: { url: safe, title }, handled: false };
  window.dispatchEvent(new CustomEvent(CUSTOMER_PROGRAM_REQUEST, { detail: request }));
  if (request.handled) return request.opened !== false;
  const name = `${DISPLAY_CHANNEL}-${uid()}`, channel = new BroadcastChannel(name);
  const target = window.open(displayUrl(name), "k99-customer-display", `popup,width=${window.screen.availWidth || 1280},height=${window.screen.availHeight || 800}`);
  if (!target) { channel.close(); return false; }
  enlargeCustomerWindow(target);
  standaloneDisplay?.channel.close();
  standaloneDisplay = { window: target, channel };
  let seq = 0;
  const send = () => channel.postMessage({ type: "state", payload: {
    ts: Date.now(), seq: ++seq, storeName, mode: "program", program: request.program,
    items: [], general: 0, premium: 0, total: 0,
  } } satisfies DisplayMsg);
  channel.onmessage = (e: MessageEvent<DisplayMsg>) => { if (e.data?.type === "hello") send(); };
  send();
  return true;
}

/** 접수창이 열려 있으면 같은 고객창·입력 전환 흐름을 재사용한다. */
export function openCustomerVideo(video: DisplayVideo, waitingVideo: DisplayVideo | undefined, storeName: string): boolean {
  const request: CustomerVideoRequest = { video, handled: false };
  window.dispatchEvent(new CustomEvent(CUSTOMER_VIDEO_REQUEST, { detail: request }));
  if (request.handled) return true;
  if (typeof BroadcastChannel === "undefined") return false;
  const name = `${DISPLAY_CHANNEL}-${uid()}`;
  const channel = new BroadcastChannel(name);
  const target = window.open(displayUrl(name), "k99-customer-display", `popup,width=${window.screen.availWidth || 1280},height=${window.screen.availHeight || 800}`);
  if (!target) { channel.close(); return false; }
  enlargeCustomerWindow(target);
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

/** 영상별 주소. 대기 홍보 영상만 미설정 시 기존 단일 영상 주소(videoUrl)를 명시적으로 대안 사용. */
export function useMonitorVideos() {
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

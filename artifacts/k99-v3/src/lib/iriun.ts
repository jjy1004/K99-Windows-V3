import { ensureIriunWebcam, getIriunWebcamProcess, type IriunLaunchStatus } from "@workspace/api-client-react";

export const IRIUN_ANDROID_URL = "https://play.google.com/store/apps/details?id=com.jacksoftw.webcam&hl=ko";
export const IRIUN_OFFICIAL_URL = "https://iriun.com/";
let launchRequest: Promise<IriunLaunchStatus> | null = null;
let confirmed = false;
export function requestIriun() {
  launchRequest ??= ensureIriunWebcam().then(result => {
    confirmed = result.state === "running" || result.state === "started";
    return result;
  }, error => { confirmed = false; throw error; }).finally(() => { launchRequest = null; });
  return launchRequest;
}
/** 이번 실행에서 가장 최근의 전체 확인이 성공했는지. */
export const iriunConfirmed = () => confirmed;
/** 지금 Iriun이 켜져 있는지 빠르게 확인한다. 응답이 없거나 실패하면 기존 연결 순서를 쓴다. */
export async function isIriunRunning() {
  try { return (await getIriunWebcamProcess({ signal: AbortSignal.timeout(1500) })).running === true; }
  catch { return false; }
}

const stop = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());

const REMEMBERED_KEY = "k99.iriun.camera";
type Remembered = { deviceId: string; label: string };
type CameraMemory = Pick<Storage, "getItem" | "setItem">;
// 저장소를 쓸 수 없는 환경에서는 기억 없이 기존 방식으로 연결한다.
function browserMemory(): CameraMemory | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}
function recall(memory?: CameraMemory): Remembered | null {
  try {
    const value = JSON.parse(memory?.getItem(REMEMBERED_KEY) ?? "null") as Partial<Remembered> | null;
    return value && typeof value.deviceId === "string" && value.deviceId && typeof value.label === "string" ? value as Remembered : null;
  } catch { return null; }
}
function remember(memory: CameraMemory | undefined, track: MediaStreamTrack) {
  try {
    const deviceId = track.getSettings().deviceId;
    if (deviceId) memory?.setItem(REMEMBERED_KEY, JSON.stringify({ deviceId, label: track.label }));
  } catch { /* 기억 실패는 촬영을 막지 않는다. */ }
}

type CameraDevices = Pick<MediaDevices, "getUserMedia" | "enumerateDevices">;

/** 기억한 Iriun 카메라만 바로 연다. 열 수 없거나 Iriun이 아니면 null. */
export async function openRememberedCamera(devices: Pick<MediaDevices, "getUserMedia">, cancelled: () => boolean, memory: CameraMemory | undefined = browserMemory()) {
  const last = recall(memory);
  if (!last) return null;
  let direct: MediaStream | null = null;
  try {
    direct = await devices.getUserMedia({ video: { deviceId: { exact: last.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch { /* 장치 번호가 바뀌었거나 연결되지 않으면 기존 방식으로 찾는다. */ }
  const track = direct?.getVideoTracks()[0];
  if (cancelled()) {
    if (direct) stop(direct);
    throw new DOMException("촬영창이 닫혔습니다.", "AbortError");
  }
  if (direct && track && /iriun/i.test(track.label || last.label)) return { stream: direct, label: track.label || last.label, iriun: true };
  if (direct) stop(direct);
  return null;
}

export async function openPreferredCamera(devices: CameraDevices, cancelled: () => boolean, memory: CameraMemory | undefined = browserMemory()) {
  const remembered = await openRememberedCamera(devices, cancelled, memory);
  if (remembered) return remembered;
  let stream: MediaStream | null = null;
  try {
    stream = await devices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    if (cancelled()) throw new DOMException("촬영창이 닫혔습니다.", "AbortError");
    const track = stream.getVideoTracks()[0];
    const inputs = await devices.enumerateDevices();
    if (cancelled()) throw new DOMException("촬영창이 닫혔습니다.", "AbortError");
    const iriun = inputs.find(device => device.kind === "videoinput" && /iriun/i.test(device.label));
    if (iriun && !/iriun/i.test(track?.label ?? "") && track?.getSettings().deviceId !== iriun.deviceId) {
      stop(stream); stream = null;
      stream = await devices.getUserMedia({ video: { deviceId: { exact: iriun.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    }
    if (cancelled()) throw new DOMException("촬영창이 닫혔습니다.", "AbortError");
    const selected = stream.getVideoTracks()[0];
    if (!selected) throw new Error("카메라 영상 트랙이 없습니다.");
    const isIriun = /iriun/i.test(selected.label) || !!iriun && selected.getSettings().deviceId === iriun.deviceId;
    if (isIriun) remember(memory, selected);
    return { stream, label: selected.label || "기본 카메라", iriun: isIriun };
  } catch (e) {
    if (stream) stop(stream);
    throw e;
  }
}

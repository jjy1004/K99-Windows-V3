import { ensureIriunWebcam, type IriunLaunchStatus } from "@workspace/api-client-react";

export const IRIUN_ANDROID_URL = "https://play.google.com/store/apps/details?id=com.jacksoftw.webcam&hl=ko";
export const IRIUN_OFFICIAL_URL = "https://iriun.com/";
let launchRequest: Promise<IriunLaunchStatus> | null = null;
export function requestIriun() {
  launchRequest ??= ensureIriunWebcam().finally(() => { launchRequest = null; });
  return launchRequest;
}

const stop = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());
export async function openPreferredCamera(devices: Pick<MediaDevices, "getUserMedia" | "enumerateDevices">, cancelled: () => boolean) {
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
    return { stream, label: selected.label || "기본 카메라", iriun: /iriun/i.test(selected.label) || !!iriun && selected.getSettings().deviceId === iriun.deviceId };
  } catch (e) {
    if (stream) stop(stream);
    throw e;
  }
}

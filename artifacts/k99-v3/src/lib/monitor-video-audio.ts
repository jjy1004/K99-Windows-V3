import type { VideoKey } from "./customer-display";

/** 음소거는 저장 주소가 아니라 슬롯의 역할로 결정한다. 05 대기 영상만 무음(volume=0), 01~04는 유음(volume=1). */
export function monitorVideoAudio(key: VideoKey) {
  const isWaiting = key === "waiting";
  return { muted: isWaiting, volume: isWaiting ? 0 : 1 };
}

export function applyMonitorVideoAudio(video: HTMLVideoElement, key: VideoKey) {
  const { muted } = monitorVideoAudio(key);
  if (video.muted !== muted) video.muted = muted;
  if (video.defaultMuted !== muted) video.defaultMuted = muted;
  if (muted) {
    if (video.volume !== 0) video.volume = 0;
  } else if (video.volume === 0) {
    video.volume = 1;
  }
}

/** 기존 주소의 mute/muted=1과 Vimeo 배경 재생 강제 무음을 슬롯 정책으로 보정한다. */
export function monitorEmbedSource(source: string, key: VideoKey) {
  const url = new URL(source), { muted } = monitorVideoAudio(key);
  url.searchParams.set("autoplay", "1");
  url.searchParams.set("muted", muted ? "1" : "0");
  url.searchParams.set("mute", muted ? "1" : "0");
  url.searchParams.set("loop", muted ? "1" : "0");
  url.searchParams.set("enablejsapi", "1");
  if (url.hostname === "player.vimeo.com") {
    url.searchParams.set("background", "0");
    url.searchParams.set("volume", muted ? "0" : "1");
  }
  if (muted && url.hostname.includes("youtube"))
    url.searchParams.set("playlist", url.pathname.split("/").pop() ?? "");
  return url.toString();
}

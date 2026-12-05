import assert from "node:assert/strict";
import { openPreferredCamera, IRIUN_ANDROID_URL } from "./iriun";

function camera(label: string, id: string) {
  let stops = 0;
  const track = { label, getSettings: () => ({ deviceId: id }), stop: () => { stops++; } };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { stream, stopped: () => stops };
}
const inputs = [{ kind: "videoinput", label: "Iriun Webcam", deviceId: "iriun-id" }] as MediaDeviceInfo[];
let calls = 0;
const builtin = camera("내장 카메라", "builtin");
const iriun = camera("Iriun Webcam", "iriun-id");
const chosen = await openPreferredCamera({
  getUserMedia: async constraints => {
    calls++;
    if (calls === 1) return builtin.stream;
    assert.deepEqual((constraints?.video as MediaTrackConstraints).deviceId, { exact: "iriun-id" });
    return iriun.stream;
  },
  enumerateDevices: async () => inputs,
}, () => false);
assert.equal(chosen.iriun, true);
assert.equal(builtin.stopped(), 1);
assert.equal(iriun.stopped(), 0);
const native = camera("기본 카메라", "native");
const fallback = await openPreferredCamera({ getUserMedia: async () => native.stream, enumerateDevices: async () => [] }, () => false);
assert.equal(fallback.iriun, false);
assert.equal(fallback.label, "기본 카메라");
const cancelled = camera("기본", "cancel");
await assert.rejects(() => openPreferredCamera({ getUserMedia: async () => cancelled.stream, enumerateDevices: async () => inputs }, () => true));
assert.equal(cancelled.stopped(), 1);
const failureProbe = camera("기본", "probe");
let attempt = 0;
await assert.rejects(() => openPreferredCamera({
  getUserMedia: async () => { if (attempt++ === 0) return failureProbe.stream; throw new Error("가상 카메라 연결 실패"); },
  enumerateDevices: async () => inputs,
}, () => false));
assert.equal(failureProbe.stopped(), 1);
const listFailure = camera("기본", "list");
await assert.rejects(() => openPreferredCamera({ getUserMedia: async () => listFailure.stream, enumerateDevices: async () => { throw new Error(); } }, () => false));
assert.equal(listFailure.stopped(), 1);
assert.equal(new URL(IRIUN_ANDROID_URL).hostname, "play.google.com");
assert.equal(new URL(IRIUN_ANDROID_URL).searchParams.get("id"), "com.jacksoftw.webcam");
console.log("Iriun 우선 선택·기본 카메라 명시·가상 카메라 실패·취소/오류 스트림 해제·공식 설치 링크 검사 통과.");

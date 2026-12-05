import assert from "node:assert/strict";
import type { MonitorVideoLibrary, StoreSettings } from "@workspace/api-client-react";
import { classifyVideo, monitorVideoTitle, videoSource } from "./customer-display";

const settings = { videos: { pricing: "https://example.test/default.mp4" }, videoUrl: "https://example.test/legacy.mp4" } as StoreSettings;
const url = "/api/videos/files/1/0123456789abcdef.mp4";
const library: MonitorVideoLibrary = { local: true, root: "D:\\K99\\03_모니터영상", individualPath: "개별", promoPath: "홍보", revision: "검증", message: "", warnings: [], files: [], slots: [
  { number: 1, key: "value", legacyKey: "pricing", title: "새 가격 안내", source: "replacement", url, warning: "" },
] };
assert.equal(videoSource(settings, "pricing", library).url, url);
assert.equal(monitorVideoTitle("pricing", library), "새 가격 안내");
assert.deepEqual(classifyVideo(url), { kind: "file", src: url });
assert.equal(videoSource(settings, "pricing").url, settings.videos?.pricing);
assert.equal(videoSource(settings, "waiting").url, settings.videoUrl);
assert.equal(videoSource(settings, "waiting").fallback, true);
const removed = { ...library, slots: [] };
assert.equal(monitorVideoTitle("pricing", removed), "세탁 가격 안내");
assert.equal(videoSource(settings, "pricing", removed).url, settings.videos?.pricing);
assert.equal(videoSource({ videos: {} } as StoreSettings, "pricing", removed).url, null);
assert.equal(videoSource(settings, "pricing", { ...library, local: false }).url, settings.videos?.pricing);
const malformed = { ...library, slots: [{ ...library.slots[0]!, url: "/api/다른경로" }] };
assert.equal(videoSource(settings, "pricing", malformed).url, settings.videos?.pricing);
assert.equal(classifyVideo("https://youtu.be/검증").kind, "embed");
console.log("영상 표시 검증 통과 · 로컬 재생 URL·교체 제목·삭제 후 기본 복귀·기존 HTTPS/대기 영상 유지");

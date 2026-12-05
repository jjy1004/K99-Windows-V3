import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = require("esbuild");
const out = path.resolve("generated-artifacts/intake");
fs.mkdirSync(out, { recursive: true });
await build({
  entryPoints: ["artifacts/k99-v3/src/lib/customer-display.ts"],
  outfile: `${out}/display-helpers.cjs`, bundle: true, platform: "node", format: "cjs",
  define: { "import.meta.env.BASE_URL": '"/"' }, logLevel: "silent",
});
const { videoSource, classifyVideo, displayUrl, VIDEO_LIST } = require(`${out}/display-helpers.cjs`);
const settings = { videoUrl: "https://example.invalid/legacy.mp4", videos: {
  laundry: "https://example.invalid/laundry.mp4", dry: "", pricing: "", sneakers: "", waiting: "",
} };
assert.equal(VIDEO_LIST.length, 5);
assert.deepEqual(videoSource(settings, "laundry"), { raw: settings.videos.laundry, url: settings.videos.laundry, fallback: false });
assert.equal(videoSource(settings, "dry").url, null);
assert.equal(videoSource(settings, "waiting").fallback, true);
assert.equal(videoSource(settings, "waiting").url, settings.videoUrl);
assert.equal(videoSource({ videos: { laundry: "https://user:pass@example.invalid" } }, "laundry").url, null);
assert.equal(videoSource({ videos: { laundry: "javascript:alert(1)" } }, "laundry").url, null);
assert.equal(classifyVideo("https://example.invalid/test.mp4?x=1").kind, "file");
assert.equal(classifyVideo("https://youtu.be/test-id").src, "https://www.youtube-nocookie.com/embed/test-id?autoplay=1&mute=1&playsinline=1");
assert.equal(classifyVideo("https://youtube.com/shorts/test-id").kind, "embed");
assert.equal(classifyVideo("https://notyoutube.com/watch?v=test-id").kind, "page");
assert.equal(classifyVideo("https://vimeo.com/12345").kind, "embed");
assert.equal(classifyVideo("https://example.invalid/page").kind, "page");
assert.equal(displayUrl("k99-customer-display-test"), "/customer-display?channel=k99-customer-display-test");
const report = { result: "통과", checks: [
  "영상 5종 정의·각 주소 독립 선택", "미설정 주소·구 영상 대안 명시",
  "위험 프로토콜·자격증명 포함 주소 차단", "직접 파일·외부 플레이어·원문 페이지 분리",
  "유사 동영상 사이트 주소 오인 방지", "고객화면 탭별 연결 주소",
], unverified: ["실제 영상 재생·제공 사이트 임베드 허용 여부"] };
fs.writeFileSync(`${out}/display-verification.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

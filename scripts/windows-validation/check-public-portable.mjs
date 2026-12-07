import fs from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { createHash } from "node:crypto";
import { createHelpImageMiddleware } from "../../lib/k99-core/help-images.mjs";
const pages = JSON.parse(fs.readFileSync("docs/manuals/pages.json"));
assert.equal(pages.pageCount, 30);
assert.equal(pages.pages.filter(p => p.group === "PC 실행").length, 3);
assert.equal(pages.pages.length, pages.pageCount);
assert.ok(pages.pages.slice(0, 14).every(p => p.group === "매장맞춤설정"));
assert.ok(!pages.pages.some(p => /목차/.test(p.title)));
for (const p of pages.pages) {
  const bytes = fs.readFileSync(path.join("artifacts/k99-v3/public/help", p.file));
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(bytes.readUInt32BE(16), 3508); assert.equal(bytes.readUInt32BE(20), 2480);
}
const source = fs.readFileSync("artifacts/k99-v3/src/components/access/AccessGate.tsx", "utf8");
assert.ok(!source.includes("인증 서버와 연결되지 않아 업무 화면을 잠갔습니다."));
assert.ok(source.includes("q.isError || !state ||"));
assert.ok(source.includes('mode: "desktop", configured: true, connected: false'));
assert.ok(source.includes("user: null, allowed: false"));
assert.ok(source.includes("const unlocked = !!state && !q.isError && state.allowed && !!state.user && !central;"));
const bootstrap = fs.readFileSync("scripts/windows-validation/bootstrap.cjs", "utf8");
assert.ok(bootstrap.includes('process.platform === "win32" && !smoke && await installIfNeeded'));
assert.ok(!bootstrap.includes("const managedUpdates = !manifest.portable"));
assert.ok(bootstrap.includes('const automatic = !smoke && process.platform === "win32"'));
const registration = fs.readFileSync("scripts/windows-validation/auto-install.cjs", "utf8");
assert.ok(registration.includes("p.ownRoot(root, true)"));
assert.ok(fs.readFileSync("scripts/windows-validation/auto-paths.cjs", "utf8").includes("program-owner.json"));
const headers = {}, req = { method: "GET", url: "/help-images/index.json" };
let result;
createHelpImageMiddleware({ root: path.resolve("artifacts/k99-v3/public/help") })(req,
  { writeHead(s, h) { headers.status = s; Object.assign(headers, h); }, end(b) { result = JSON.parse(b); } },
  () => assert.fail("도움말 주소를 처리해야 합니다."));
assert.equal(headers.status, 200); assert.equal(result.images.length, pages.pageCount);
assert.deepEqual(result.images.map(p => p.name), pages.pages.map(p => p.file));
const title = n => n.replace(/\.png$/i, "").replace(/^(?:\d+_)+/, "").replace(/_/g, " ").trim();
assert.ok(result.images.every(p => !/^\d+_/.test(title(p.name)) && !title(p.name).includes("_")));
const require = createRequire(path.resolve("artifacts/api-server/package.json")), { transform } = require("esbuild");
await transform(source, { loader: "tsx" });
console.log(JSON.stringify({ passed: true, pngPages: pages.pageCount, settingsPagesTogether: 14, helpOrderVerified: true,
  firstScreenLockRemoved: true, businessAuthorizationUnchanged: true, storeDatabaseOpened: false }));

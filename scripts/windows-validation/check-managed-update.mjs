import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = require("esbuild");
const out = path.resolve("generated-artifacts/managed-update-check");
fs.mkdirSync(out, { recursive: true });
await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `
export {LocalUpdateService} from "./artifacts/api-server/src/lib/k99-local-update";
export {readGithubAutomaticRelease} from "./artifacts/api-server/src/lib/k99-github-release";
export {financeAnalysis} from "./artifacts/api-server/src/lib/k99-finance-analysis";` },
  outfile: path.join(out, "pure.mjs"), platform: "node", format: "esm", bundle: true, logLevel: "silent",
  plugins: [{ name: "no-business-database", setup(b) { b.onResolve({ filter: /k99-store|@workspace\/db|node:sqlite/ }, () => { throw Error("검사에서 업무 DB 접근을 차단했습니다."); }); } }] });
const { LocalUpdateService, readGithubAutomaticRelease, financeAnalysis } = await import(path.join(out, "pure.mjs"));
const before = { TMPDIR: process.env.TMPDIR, GITHUB_ACTIONS: process.env.GITHUB_ACTIONS, K99_AUTO_FIXTURE_ROOT: process.env.K99_AUTO_FIXTURE_ROOT };
process.env.TMPDIR = out; process.env.GITHUB_ACTIONS = "true";
const root = path.join(out, "k99-auto-" + randomUUID().replaceAll("-", ""));
fs.mkdirSync(root); fs.writeFileSync(path.join(root, "fixture.marker"), "{}");
process.env.K99_AUTO_FIXTURE_ROOT = root;
const p = createRequire(import.meta.url)("./auto-paths.cjs"), program = p.ownRoot(undefined, true);
const checks = [];
const test = async (name, fn) => { await fn(); checks.push(name); };
const digest = b => createHash("sha256").update(b).digest("hex");
const exe = Buffer.alloc(4096); exe.write("MZ"); exe.writeUInt32LE(128, 60); exe.writeUInt32LE(0x4550, 128);
exe.writeUInt16LE(0x8664, 132); exe.writeUInt16LE(0x20b, 152); exe.writeUInt16LE(2, 220);
const current = path.join(program, p.EXE); fs.writeFileSync(current, exe);
const witness = path.join(root, "external-data.marker"); fs.writeFileSync(witness, "자료 보호 합성 표식");
const original = p.hash(witness);
let calls = 0, receipt = null;
const prefix = "https://github.com/jjy1004/K99-Windows-V3/releases/download/v3.1.0/";
const auto = { protocol: 1, product: p.PRODUCT, platform: "win-x64", version: "3.1.0", buildId: "b".repeat(40),
  releasedAt: "2026-12-05T12:00:00Z", bytes: exe.length, sha256: digest(exe), url: prefix + p.EXE };
const legacy = { ...auto, product: "K99-Smart-Laundry-V3", bytes: 4, sha256: "a".repeat(64), url: prefix + "package.zip" };
const asset = (name, bytes, sha) => ({ name, size: bytes, browser_download_url: prefix + name, ...(sha ? { digest: "sha256:" + sha } : {}) });
const release = { draft: false, prerelease: false, tag_name: "v3.1.0", html_url: "https://github.com/jjy1004/K99-Windows-V3/releases/tag/v3.1.0",
  target_commitish: auto.buildId, assets: [asset("K99-update.json", 500), asset("K99-auto-update.json", 500), asset("package.zip", 4, legacy.sha256), asset(p.EXE, exe.length, auto.sha256)] };
const fetcher = (changes = {}, data = exe) => async address => {
  const url = String(address);
  if (url.startsWith("https://api.github.com/")) return Response.json(release);
  if (url.endsWith("/K99-update.json")) return Response.json(legacy);
  if (url.endsWith("/K99-auto-update.json")) return Response.json({ ...auto, ...changes });
  if (url === auto.url) return new Response(new ReadableStream({ start(c) { for (let n = 0; n < data.length; n += 512) c.enqueue(data.subarray(n, n + 512)); c.close(); } }));
  throw Error("가상 연결 이외의 요청을 차단했습니다.");
};
const options = { buildId: "a".repeat(40), builtAt: "2026-01-01T00:00:00Z", platform: "win32",
  defaultFeedUrl: "https://github.com/jjy1004/K99-Windows-V3/releases/latest", fetcher: fetcher(),
  automatic: { downloadFolder: () => p.stage(program), receipt: () => receipt,
    async prepare(file, feed) { calls++; p.checkExe(file, feed.sha256); return { handoffUrl: "http://127.0.0.1:6000/update/" + "c".repeat(64) }; } } };
async function finish(service) {
  service.start();
  for (let n = 0; n < 300; n++) { await p.delay(10); const value = service.snapshot(); if (value.state !== "running") return value; }
  throw Error("가상 업데이트가 끝나지 않았습니다.");
}
try {
  await test("프로그램 전용 고정 경로 소유권 확인", () => assert.equal(p.ownRoot(), program));
  await test("다른 폴더로 설치·교체 금지", () => assert.throws(() => p.ownRoot(root)));
  await test("실제 PE 헤더의 Windows x64 GUI 형식 확인", () => p.checkExe(current, digest(exe)));
  await test("콘솔 실행 형식 거절", () => {
    const bad = Buffer.from(exe); bad.writeUInt16LE(3, 220); const file = path.join(root, "console.exe"); fs.writeFileSync(file, bad);
    assert.throws(() => p.checkExe(file));
  });
  await test("정식 릴리스·메타데이터·실행 파일 크기 일치", async () => assert.equal((await readGithubAutomaticRelease(fetcher())).sha256, auto.sha256));
  for (const invalid of [{ protocol: 2 }, { buildId: "d".repeat(40) }, { version: "3.0.0" }, { url: "https://example.com/unsafe.exe" }, { bytes: 1 }]) {
    await test("호환되지 않는 자동 업데이트 명세 거절", () => assert.rejects(() => readGithubAutomaticRelease(fetcher(invalid))));
  }
  const service = new LocalUpdateService(options);
  await test("전체 다운로드·실제 해시 검증 후에만 도우미 인계", async () => {
    const done = await finish(service); assert.equal(done.state, "handoff"); assert.equal(calls, 1);
    assert.equal(done.downloadedBytes, exe.length); assert.equal(p.hash(done.filePath), digest(exe));
  });
  await test("같은 업데이트 중복 실행 차단", () => { assert.equal(service.start().state, "handoff"); assert.equal(calls, 1); });
  await test("적용 실패 뒤 다시 시도 가능", () => {
    receipt = { state: "error", buildId: auto.buildId, message: "기존 버전을 유지했습니다." };
    assert.equal(service.snapshot().state, "error"); receipt = null;
  });
  await test("변조 다운로드는 교체 도우미 실행 전 차단", async () => {
    const corrupt = Buffer.from(exe); corrupt[1000] ^= 1;
    const state = await finish(new LocalUpdateService({ ...options, fetcher: fetcher({}, corrupt) }));
    assert.equal(state.state, "error"); assert.equal(calls, 1); assert.equal(p.hash(current), digest(exe));
  });
  await test("이미 최신일 때 다운로드·교체 없음", async () => {
    const state = await finish(new LocalUpdateService({ ...options, buildId: auto.buildId }));
    assert.equal(state.state, "current"); assert.equal(state.downloadedBytes, 0);
  });
  await test("브라우저 미리보기에서 자동 교체하지 않음", async () => {
    const state = await finish(new LocalUpdateService({ ...options, platform: "linux" })); assert.equal(state.state, "local-required");
  });
  await test("교체 완료 영수증은 새 버전에서만 완료로 표시", () => {
    receipt = { state: "complete", buildId: auto.buildId };
    assert.equal(new LocalUpdateService({ ...options, buildId: auto.buildId }).snapshot().state, "complete");
    assert.notEqual(new LocalUpdateService(options).snapshot().state, "complete"); receipt = null;
  });
  await test("내점·수거배달과 정액권·그 외 금액은 총액과 각각 일치", () => {
    const make = (id, total, delivery, paymentMethod) => ({ id, customerId: id, customerName: "가상", customerPhone: "", total, delivery, paymentMethod, status: "received",
      createdAt: "2026-12-05T00:00:00Z", items: [{ quantity: 1 }] });
    const orders = [make("1", 10000, false, "voucher"), make("2", 20000, true, "card")];
    const result = financeAnalysis({ orders, customers: [] }, { mode: "month", period: "2026-12" }, orders, orders, () => "2026-12-05");
    assert.equal(result.current.walkInTotal + result.current.deliveryTotal, 30000);
    assert.equal(result.current.voucherTotal + result.current.nonVoucherTotal, 30000);
  });
  await test("외부 자료의 바이트 지문 보존", () => assert.equal(p.hash(witness), original));
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify({ passed: true, checks, realDatabaseAccess: false }, null, 2));
  console.log(JSON.stringify({ passed: true, checks: checks.length, realDatabaseAccess: false }));
} finally {
  for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}

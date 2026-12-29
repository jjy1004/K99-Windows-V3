const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const assert = require("node:assert/strict"), { EventEmitter } = require("node:events");
const { randomUUID } = require("node:crypto");
const base = path.resolve("generated-artifacts/portable-auto-check-" + randomUUID());
fs.mkdirSync(base, { recursive: true });
const checks = [];
function exe() {
  const b = Buffer.alloc(1024); b.write("MZ"); b.writeUInt32LE(128, 60); b.writeUInt32LE(0x4550, 128);
  b.writeUInt16LE(0x8664, 132); b.writeUInt16LE(0x20b, 152); b.writeUInt16LE(2, 220); return b;
}
const sourceOf = name => fs.readFileSync(path.join(__dirname, name), "utf8");
function load(name, processStub, overrides = {}) {
  const module = { exports: {} };
  vm.runInNewContext(sourceOf(name), { module, exports: module.exports, Buffer, process: processStub,
    // 설치 뒤 지연 정리 타이머는 격리 검사에서 실행하지 않는다.
    setTimeout: () => ({ unref() {} }),
    require: n => Object.hasOwn(overrides, n) ? overrides[n] : n.startsWith("./") ? require(path.join(__dirname, n)) : require(n) });
  return module.exports;
}
async function registration() {
  const local = path.join(base, "사용자"), source = path.join(base, "받은 ZIP");
  fs.mkdirSync(local); fs.mkdirSync(source);
  const sourceExe = path.join(source, "K99-V3-Verification.exe"); fs.writeFileSync(sourceExe, exe());
  const processStub = { execPath: sourceExe, env: { LOCALAPPDATA: local } };
  const p = load("auto-paths.cjs", processStub);
  const launches = [];
  const install = load("auto-install.cjs", processStub, {
    "./auto-paths.cjs": p, "node:child_process": { spawn(target, args, options) { launches.push({ target, args, options }); const c = new EventEmitter(); c.unref = () => {}; return c; } },
  }).installIfNeeded;
  const profile = path.join(local, "K99-Smart-Laundry-V3-Verification"); fs.mkdirSync(profile);
  const witness = path.join(profile, "기존-자료-경로.json");
  fs.writeFileSync(witness, JSON.stringify({ photo: "D:\\K99과천매장\\01_고객세탁사진", compare: "D:\\K99과천매장\\02_세탁전후사진", database: "기존 DB 연결 유지" }));
  const original = fs.readFileSync(witness), originalExe = fs.readFileSync(sourceExe);
  const connection = Buffer.from('{"feedUrl":"https://example.invalid/K99-update.json"}');
  fs.writeFileSync(path.join(source, "K99-업데이트-연결.json"), connection);
  const manifest = { portable: true, version: "3.2.2", sourceCommit: "a".repeat(40), files: [] };
  const assets = () => Buffer.from("격리 검사 리소스");
  assert.equal(await install(manifest, assets), true);
  const root = p.installRoot(), target = path.join(root, p.EXE);
  assert.deepEqual(fs.readFileSync(target), originalExe);
  assert.deepEqual(fs.readFileSync(path.join(root, "K99-업데이트-연결.json")), connection);
  assert.deepEqual(fs.readFileSync(witness), original); assert.deepEqual(fs.readFileSync(sourceExe), originalExe);
  assert.equal(launches.at(-1).target, target);
  assert.equal(launches.at(-1).options.cwd, root);
  checks.push("ZIP 실행판의 프로그램 전용 경로 등록·자동 실행·기존 프로필과 원본 EXE 보존");
  const stages = fs.readdirSync(path.join(root, "updates"));
  assert.equal(await install(manifest, assets), true);
  assert.deepEqual(fs.readdirSync(path.join(root, "updates")), stages);
  checks.push("같은 ZIP 재실행 시 EXE·백업·업데이트 전용 폴더 중복 생성 없음");
  processStub.execPath = target;
  assert.equal(await install(manifest, assets), false);
  assert.equal(launches.length, 2, "고정 경로 안에서는 새 런처를 만들지 않는다.");
  checks.push("등록된 실행 파일은 다시 복사·분리 실행하지 않음");
  processStub.execPath = sourceExe;
  fs.writeFileSync(path.join(root, "program-info.json"), JSON.stringify({ version: "9.0.0", buildId: "b".repeat(40) }));
  await assert.rejects(install(manifest, assets, ["--k99-installer-sync"]), /더 최신/);
  assert.deepEqual(fs.readFileSync(target), originalExe);
  const beforeDelegate = launches.length;
  assert.equal(await install(manifest, assets), true);
  assert.equal(launches.length, beforeDelegate + 1);
  assert.equal(launches.at(-1).target, target);
  assert.deepEqual(fs.readFileSync(target), originalExe);
  checks.push("이전 버전 덮어쓰기 차단 및 구버전 바로가기·ZIP 실행 시 최신 고정 실행 파일로 안전 위임");
  fs.writeFileSync(path.join(root, "세탁박사.ico.new"), "잔존 임시 파일");
  processStub.execPath = target;
  assert.equal(await install(manifest, assets), false);
  checks.push("잔존 .new 임시 파일이 있어도 시작이 중단되지 않음");
  processStub.execPath = sourceExe;
  fs.writeFileSync(path.join(source, "K99-업데이트-연결.json"), '{"feedUrl":"https://other.invalid/feed.json"}');
  await assert.rejects(install(manifest, assets), /서로 달라/);
  assert.deepEqual(fs.readFileSync(path.join(root, "K99-업데이트-연결.json")), connection);
  assert.deepEqual(fs.readFileSync(witness), original);
  checks.push("기존 수동 연결 주소 충돌 시 원본·대상 설정 보존");
  const otherLocal = path.join(base, "다른 사용자"); fs.mkdirSync(otherLocal);
  processStub.env.LOCALAPPDATA = otherLocal;
  const foreignRoot = p.installRoot(); fs.mkdirSync(foreignRoot, { recursive: true });
  fs.writeFileSync(path.join(foreignRoot, "자료.txt"), "다른 자료");
  await assert.rejects(install(manifest, assets), /기존 자료/);
  assert.deepEqual(fs.readdirSync(foreignRoot), ["자료.txt"]);
  checks.push("소유권 없는 폴더에 프로그램을 덮어쓰지 않음");
}
async function startup(mode) {
  const calls = [], args = ["--k99-background-server"];
  const local = path.join(base, "시작 검사 사용자");
  const manifest = { portable: true, version: "3.2.2", payloadId: "b".repeat(64), sourceCommit: "a".repeat(40), nodeVersion: process.versions.node };
  const root = path.join(local, "K99-Smart-Laundry-V3-Verification");
  const expected = { profileRoot: root };
  const processStub = { argv: ["app", "app", ...args], platform: "win32", arch: "x64", versions: process.versions, execPath: path.join(local, "Programs/K99-Smart-Reception/K99-V3-Verification.exe"), env: { LOCALAPPDATA: local }, once() {} };
  const readies = [];
  const d = { stage() {}, ready(message) { readies.push(message); }, describe: e => e.message };
  const context = { process: processStub, Buffer, console: { log() {} }, AbortSignal,
    fetch: async () => {
      calls.push("health");
      if (mode === "cold" || mode === "register") throw Error("연결 없음");
      return { json: async () => ({ application: mode === "foreign" ? "다른 프로그램" : "K99-Smart-Laundry-V3-Verification", payloadId: manifest.payloadId, ready: mode !== "pending" }) };
    },
    __entry: { async startVerificationServer(options) { calls.push("server"); assert.equal(options.profileRoot, expected.profileRoot); assert.ok(options.automatic); return { origin: "http://127.0.0.1:47993" }; } },
    require: n => {
      if (n === "./startup-diagnostics.cjs") return { install: () => d };
      if (n === "./shortcut-on-entry.cjs") return { startShortcutOnEntry: () => Promise.resolve() };
      if (n === "node:sea") return { isSea: () => true, getAsset: () => JSON.stringify(manifest) };
      if (n === "./safe-files.cjs") return { application: "K99-Smart-Laundry-V3-Verification", extract: () => { calls.push("extract"); return path.join(base, "가상 코드"); } };
      if (n === "./auto-paths.cjs") return { installRoot: () => path.dirname(processStub.execPath), EXE: "K99-V3-Verification.exe", fixtureRoot: () => null };
      if (n === "./auto-install.cjs") return { installIfNeeded: async () => { calls.push("register"); return mode === "register"; } };
      if (n === "./auto-control.cjs") return { createAutoController: options => { calls.push("automatic"); assert.equal(options.profileRoot, root); return { test: true }; } };
      if (n === "./windows-launcher.cjs") return { handleGuiLaunch: () => false };
      if (n === "./central-connection.cjs") return { ensureCentralConnection: r => assert.equal(r, root) };
      if (n === "./first-run-storage.cjs") return { firstRunStorage: () => undefined };
      if (n === "./desktop-shortcut.cjs") return { ensureDesktopShortcut() {} };
      if (n === "node:child_process") return { spawn() { calls.push("browser"); const c = new EventEmitter(); c.unref = () => {}; queueMicrotask(() => c.emit("spawn")); return c; } };
      return require(n);
    } };
  let source = sourceOf("bootstrap.cjs");
  source = source.slice(0, source.lastIndexOf("\nmain().catch(")).replace('await import(pathToFileURL(path.join(release, "server", "windows-validation.mjs")).href)', "globalThis.__entry");
  vm.runInNewContext(source + "\nglobalThis.result = main();", context);
  if (["foreign", "pending"].includes(mode)) {
    await assert.rejects(context.result, /다른 버전|시작이 아직/); assert.deepEqual(calls, ["health"]);
  } else {
    await context.result;
    if (mode === "register") {
      assert.deepEqual(calls, ["health", "register"]);
      assert.ok(readies.some(s => s.includes("등록 완료")), "고정 실행 파일로 인계할 때 GUI 부모에게 정상 준비를 알린다.");
    } else if (mode === "warm") assert.deepEqual(calls, ["health", "browser"]);
    else {
      assert.ok(calls.indexOf("register") < calls.indexOf("extract"));
      assert.ok(calls.indexOf("automatic") < calls.indexOf("server"));
    }
  }
}
function help() {
  const { preserveCustomHelp } = require("./register-help-resources.cjs");
  const p = require("./auto-paths.cjs");
  const src = path.join(base, "도움말 출처"), dst = path.join(base, "도움말 대상");
  fs.mkdirSync(src); fs.mkdirSync(dst); fs.mkdirSync(path.join(src, "도움말이미지"));
  const png = path.join(src, "도움말이미지/안내.png"); fs.writeFileSync(png, "가상 그림");
  const manifest = { files: [{ path: "public/help/안내.png", sha256: p.hash(png) }] };
  preserveCustomHelp(src, dst, manifest); assert.equal(fs.existsSync(path.join(dst, "도움말이미지")), false);
  fs.writeFileSync(png, "맞춤 그림");
  preserveCustomHelp(src, dst, manifest); assert.equal(fs.readFileSync(path.join(dst, "도움말이미지/안내.png"), "utf8"), "맞춤 그림");
  fs.writeFileSync(png, "다른 그림"); preserveCustomHelp(src, dst, manifest);
  assert.equal(fs.readFileSync(path.join(dst, "도움말이미지/안내.png"), "utf8"), "맞춤 그림");
  const emptySource = path.join(base, "빈 도움말 출처"), emptyTarget = path.join(base, "빈 도움말 대상");
  fs.mkdirSync(emptySource); fs.mkdirSync(emptyTarget); fs.mkdirSync(path.join(emptySource, "도움말이미지"));
  preserveCustomHelp(emptySource, emptyTarget, manifest); assert.deepEqual(fs.readdirSync(path.join(emptyTarget, "도움말이미지")), []);
  checks.push("내장 도움말 갱신 경로·사용자 맞춤/빈 외부 도움말·기존 대상 우선 보존");
}
(async () => {
  try {
    await registration();
    for (const mode of ["warm", "cold", "register", "foreign", "pending"]) await startup(mode);
    checks.push("같은 서버는 재추출 없이 즉시 화면 요청·차가운 시작도 자동 업데이트 연결·다른 서버/준비 중 서버 보호");
    help();
    console.log(JSON.stringify({ passed: true, checks, realDatabaseAccess: false, windowsExecutionTested: false }, null, 2));
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; });

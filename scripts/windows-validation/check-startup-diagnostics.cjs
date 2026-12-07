const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createDiagnostics } = require("./startup-diagnostics.cjs");
const safety = require("./safe-files.cjs");
const root = path.resolve("generated-artifacts/startup-diagnostics/unit-fixtures");
fs.mkdirSync(root, { recursive: true });
const regular = createDiagnostics({ executable: path.join(root, "normal", "app.exe"), env: {}, temporary: root });
regular.stage("첫 단계", "password=검사용비밀번호 token=검사용토큰");
regular.stage("두 번째 단계", "비동기 단계 오류");
const contents = fs.readFileSync(regular.file, "utf8");
assert.ok(contents.includes("첫 단계") && contents.includes("두 번째 단계"));
assert.ok(!contents.includes("검사용비밀번호") && !contents.includes("검사용토큰"));
const locked = path.join(root, "blocked");
fs.mkdirSync(path.join(locked, "error-log.txt"), { recursive: true });
const fallback = createDiagnostics({ executable: path.join(locked, "app.exe"), env: { LOCALAPPDATA: path.join(root, "local-app-data") }, temporary: root });
assert.equal(fallback.file, path.join(root, "local-app-data/K99-Startup-Diagnostics/error-log.txt"));
fallback.stage("폴더 쓰기 불가 대체 경로 확인");
const original = JSON.parse(fs.readFileSync("generated-artifacts/startup-diagnostics/original-manifest.json", "utf8"));
assert.throws(() => safety.extract(path.join(root, "must-not-create"), original, () => { throw Error("여기까지 오면 안 됩니다."); }), /목록 지문/);
assert.equal(fs.existsSync(path.join(root, "must-not-create")), false);

// Windows 런처의 이벤트 계약을 DB·브라우저·PowerShell 실행 없이 검사한다.
function launcherCase(kind, check = false) {
  const calls = [], child = new EventEmitter(), proc = { platform: "win32", execPath: "/isolated/program.exe", env: {}, argv: ["app", "app"] };
  child.pid = 123; child.connected = true;
  child.disconnect = () => { calls.push("연결 종료"); child.connected = false; };
  child.unref = () => calls.push("분리 완료");
  const d = { stage: name => calls.push(name), openStderr: () => undefined, show: () => calls.push("시간 초과 안내"),
    fail: () => calls.push("오류 기록·안내") };
  let timer, options;
  const context = { module: { exports: {} }, Buffer, process: proc,
    setTimeout: fn => { timer = fn; return 1; }, clearTimeout: () => calls.push("시간 제한 해제"),
    require: name => name === "node:child_process" ? { spawn: (_exe, _args, opts) => { options = opts; return child; } }
      : name === "./startup-diagnostics.cjs" ? { current: () => d, describe: e => e.message } : require(name) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "windows-launcher.cjs"), "utf8"), context);
  assert.equal(context.module.exports.handleGuiLaunch(check ? ["--verify-launcher"] : []), true);
  assert.equal(options.windowsHide, true); assert.equal(options.stdio[3], "ipc");
  child.emit("spawn");
  if (kind === "ready") child.emit("message", { type: "k99-startup-ready" });
  if (kind === "failure") child.emit("message", { type: "k99-startup-failed", message: "모의 오류" });
  if (kind === "exit") child.emit("exit", check ? 0 : 1, null);
  if (kind === "error") child.emit("error", Error("모의 실행 실패"));
  if (kind === "timeout") timer();
  assert.ok(calls.includes("분리 완료") && calls.includes("시간 제한 해제"));
  if (kind === "ready") assert.ok(!calls.includes("오류 기록·안내") && calls.includes("숨김 서버 준비 응답 수신"));
  if (kind === "error" || (kind === "exit" && !check)) assert.ok(calls.includes("오류 기록·안내"));
  if (kind === "failure") assert.equal(proc.exitCode, 1);
  if (kind === "timeout") { assert.ok(calls.includes("시간 초과 안내")); assert.equal(proc.exitCode, 1); }
}
for (const c of ["ready", "failure", "exit", "error", "timeout"]) launcherCase(c);
launcherCase("exit", true);
console.log("통과: 로그 누적·인증정보 가림·대체 경로·구형 지문 오류 재현·준비/오류/조기 종료/시간 초과·GUI 검사 종료 처리. DB 접근 없음.");

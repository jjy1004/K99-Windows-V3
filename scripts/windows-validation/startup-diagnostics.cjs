const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const childProcess = require("node:child_process");

function redact(value) {
  return String(value).replace(/(https?:\/\/)[^/\s:@]+:[^@\s]+@/gi, "$1[인증정보 가림]@")
    .replace(/((?:password|passwd|token|secret|authorization|api[_-]?key)\s*["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi, "$1[가림]")
    .replace(/([?&](?:code|token|secret|password|key)=)[^&\s]+/gi, "$1[가림]").slice(0, 16000);
}
function describe(error, depth = 0) {
  if (!error) return "";
  return redact((error.stack || error.message || String(error)) + (error.code ? "\n오류 코드: " + error.code : "")
    + (error.cause && depth < 3 ? "\n하위 원인: " + describe(error.cause, depth + 1) : ""));
}
function createDiagnostics({ executable = process.execPath, env = process.env, temporary = os.tmpdir(),
  platform = process.platform, spawn = childProcess.spawn, spawnSync = childProcess.spawnSync } = {}) {
  const bases = [path.dirname(executable), env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "K99-Startup-Diagnostics"),
    path.join(temporary, "K99-Startup-Diagnostics")].filter(Boolean);
  let file;
  for (const base of bases) {
    try {
      fs.mkdirSync(base, { recursive: true });
      const candidate = path.join(base, "error-log.txt");
      if (fs.existsSync(candidate) && (!fs.lstatSync(candidate).isFile() || fs.lstatSync(candidate).isSymbolicLink())) continue;
      const fd = fs.openSync(candidate, "a", 0o600); fs.closeSync(fd); file = candidate; break;
    } catch {}
  }
  function stage(name, detail = "") {
    const line = `[${new Date().toISOString()}] [프로세스 ${process.pid}] ${name}${detail ? "\n" + redact(detail) : ""}\n`;
    if (file) {
      try { fs.appendFileSync(file, line, "utf8"); return; } catch {}
    }
    try { process.stderr.write(line); } catch {}
  }
  // 압축 푼 폴더와 설치 폴더의 기록 위치를 함께 안내한다.
  function logGuide() {
    const launched = env.K99_LAUNCH_FOLDER || path.dirname(executable);
    const installed = env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs", "K99-Smart-Reception");
    const fromInstalled = installed && path.resolve(launched).toLowerCase() === path.resolve(installed).toLowerCase();
    const lines = [
      "1) 압축 푼 폴더: " + (fromInstalled ? "ZIP을 푼 폴더 안의 error-log.txt" : path.join(launched, "error-log.txt")),
      "2) 설치 폴더: " + (installed ? path.join(installed, "error-log.txt") : "%LOCALAPPDATA%\\Programs\\K99-Smart-Reception\\error-log.txt"),
    ];
    if (!file) lines.push("이번 실행은 기록 파일을 만들지 못했습니다.");
    else if (!lines.some(line => line.endsWith(": " + file))) lines.push("이번 실행 기록: " + file);
    return lines.join("\n");
  }
  // PowerShell 창이 차단되거나 실패하면 메모장으로 같은 내용을 보여 준다.
  function openNotice(text) {
    for (const base of [file && path.dirname(file), temporary].filter(Boolean)) {
      try {
        const notice = path.join(base, "K99-시작-오류-안내.txt");
        if (fs.existsSync(notice) && !fs.lstatSync(notice).isFile()) continue;
        fs.writeFileSync(notice, "\uFEFF" + text.replace(/\n/g, "\r\n"), "utf8");
        const child = spawn("notepad.exe", [notice], { detached: true, stdio: "ignore" });
        child.on("error", e => stage("메모장 안내 실패", describe(e))); child.unref();
        return;
      } catch (e) { stage("메모장 안내 실패", describe(e)); }
    }
  }
  // wait: 안내창 결과를 확인할 때까지 유지 · sync: 곧바로 종료하는 처리기에서 사용
  function show(message, { wait = false, sync = false } = {}) {
    if (platform !== "win32") return;
    const full = String(message + "\n\n진단 기록 위치\n" + logGuide()
      + "\n\n기존 고객 DB·사진 폴더를 삭제하거나 옮기지 마세요.");
    const script = `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Windows.Forms;[void][Windows.Forms.MessageBox]::Show('${full.replace(/'/g, "''")}','K99 스마트 접수 V3 시작 안내',[Windows.Forms.MessageBoxButtons]::OK,[Windows.Forms.MessageBoxIcon]::Warning)`;
    const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
      "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")];
    const options = { cwd: path.dirname(executable), windowsHide: true, stdio: "ignore" };
    let fallbackDone = false;
    const fallback = reason => {
      if (fallbackDone) return;
      fallbackDone = true; stage("오류 안내창 실행 실패", reason); openNotice(full);
    };
    try {
      if (sync) {
        const result = spawnSync("powershell.exe", args, options);
        if (result.error || result.status !== 0) fallback(result.error ? describe(result.error) : "종료 코드: " + result.status);
        return;
      }
      const child = spawn("powershell.exe", args, { ...options, detached: true });
      child.on("error", e => fallback(describe(e)));
      child.on("exit", code => { if (code !== 0) fallback("종료 코드: " + code); });
      if (!wait) child.unref();
    } catch (e) { fallback(describe(e)); }
  }
  function fail(error, label = "시작 실패", { summary, sync = false } = {}) {
    stage(label, describe(error));
    try { if (process.connected) process.send({ type: "k99-startup-failed", message: redact(error.message || error), log: file }); } catch {}
    const cause = redact(error.message || error).split("\n")[0].slice(0, 400);
    show("프로그램을 시작하지 못했습니다.\n" + (summary && summary !== cause ? summary + "\n원인: " : "원인: ")
      + cause + (error.code ? " (" + error.code + ")" : ""), { wait: true, sync });
  }
  function ready(detail) {
    stage("시작 준비 완료", detail);
    try { if (process.connected) process.send({ type: "k99-startup-ready", log: file }); } catch {}
  }
  return { file, stage, fail, ready, show, describe,
    openStderr() { try { return file ? fs.openSync(file, "a") : undefined; } catch { return undefined; } } };
}
let singleton;
function current() { return singleton ||= createDiagnostics(); }
function install() {
  const d = current();
  d.stage("실행 파일 진입", `실행 파일: ${process.execPath}\n작업 폴더: ${process.cwd()}\n런타임: ${process.version} / ${process.platform} / ${process.arch}`);
  process.on("uncaughtException", e => { d.fail(e, "처리되지 않은 시작 오류", { sync: true }); process.exit(1); });
  process.on("unhandledRejection", e => { d.fail(e instanceof Error ? e : Error(String(e)), "처리되지 않은 비동기 오류", { sync: true }); process.exit(1); });
  process.on("exit", code => d.stage("프로세스 종료", "종료 코드: " + code));
  return d;
}
module.exports = { createDiagnostics, current, install, redact, describe };

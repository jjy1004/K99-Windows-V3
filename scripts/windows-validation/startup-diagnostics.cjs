const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");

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
function createDiagnostics({ executable = process.execPath, env = process.env, temporary = os.tmpdir() } = {}) {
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
  function show(message) {
    if (process.platform !== "win32") return;
    const text = String(message + "\n\n진단 기록: " + (file || "기록 파일을 만들지 못했습니다.")
      + "\n기존 고객 DB·사진 폴더를 삭제하거나 옮기지 마세요.").replace(/'/g, "''");
    const script = `Add-Type -AssemblyName System.Windows.Forms;[void][Windows.Forms.MessageBox]::Show('${text}','K99 스마트 접수 V3 시작 안내',[Windows.Forms.MessageBoxButtons]::OK,[Windows.Forms.MessageBoxIcon]::Warning)`;
    try {
      const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
        "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { cwd: path.dirname(executable), detached: true, windowsHide: true, stdio: "ignore" });
      child.on("error", e => stage("오류 안내창 실행 실패", describe(e))); child.unref();
    } catch (e) { stage("오류 안내창 실행 실패", describe(e)); }
  }
  function fail(error, label = "시작 실패") {
    stage(label, describe(error));
    try { if (process.connected) process.send({ type: "k99-startup-failed", message: redact(error.message || error), log: file }); } catch {}
    show("프로그램을 시작하지 못했습니다.\n" + redact(error.message || error));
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
  process.on("uncaughtException", e => { d.fail(e, "처리되지 않은 시작 오류"); process.exit(1); });
  process.on("unhandledRejection", e => { d.fail(e instanceof Error ? e : Error(String(e)), "처리되지 않은 비동기 오류"); process.exit(1); });
  process.on("exit", code => d.stage("프로세스 종료", "종료 코드: " + code));
  return d;
}
module.exports = { createDiagnostics, current, install, redact, describe };

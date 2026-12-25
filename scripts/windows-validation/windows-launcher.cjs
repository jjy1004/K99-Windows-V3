const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const diagnostics = require("./startup-diagnostics.cjs");

const workerFlag = "--k99-background-server";
function hiddenOptions(executable = process.execPath) {
  return { cwd: path.dirname(executable), detached: true, windowsHide: true, stdio: "ignore" };
}
function notify(message) {
  diagnostics.current().stage("화면 안내 요청", message);
  // GUI 실행은 표준 출력 창이 없으므로 시작 오류만 별도 한글 안내창에 표시한다.
  const text = String(message).replace(/'/g, "''");
  const script = `Add-Type -AssemblyName System.Windows.Forms;[void][Windows.Forms.MessageBox]::Show('${text}','세탁박사 실행 안내',[Windows.Forms.MessageBoxButtons]::OK,[Windows.Forms.MessageBoxIcon]::Warning)`;
  const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
    "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], hiddenOptions());
  child.on("error", error => diagnostics.current().stage("화면 안내 실패", diagnostics.describe(error)));
  child.unref();
}
function startHidden(extra = []) {
  const d = diagnostics.current(), check = extra.includes("--verify-launcher");
  d.stage("숨김 서버 시작 요청");
  const fd = d.openStderr();
  let child;
  try {
    child = spawn(process.execPath, [workerFlag, ...extra],
      { ...hiddenOptions(), stdio: ["ignore", "ignore", fd ?? "ignore", "ipc"] });
  } finally { if (fd !== undefined) fs.closeSync(fd); }
  let complete = false;
  function finish() {
    complete = true; clearTimeout(timer);
    if (child.connected) child.disconnect();
    child.unref();
  }
  const timer = setTimeout(() => {
    d.stage("시작 확인 시간 초과", "숨김 서버에서 180초 안에 준비 응답이 오지 않았습니다.");
    d.show("프로그램의 시작 완료를 확인하지 못했습니다.\nerror-log.txt의 마지막 단계를 확인해 주세요.", { wait: true });
    process.exitCode = 1;
    finish();
  }, 180000); // 업데이트 도우미의 준비 대기(최소 120초)보다 길어야 한다.
  child.on("spawn", () => d.stage("숨김 서버 생성", "자식 프로세스: " + child.pid));
  child.on("message", message => {
    if (message?.type === "k99-startup-ready") { d.stage("숨김 서버 준비 응답 수신"); finish(); }
    else if (message?.type === "k99-startup-failed") {
      d.stage("숨김 서버 시작 실패 응답", message.message); process.exitCode = 1; finish();
    }
  });
  child.on("error", error => { d.fail(error, "숨김 서버 실행 실패"); process.exitCode = 1; finish(); });
  child.on("exit", (code, signal) => {
    if (complete) return;
    if (check && code === 0) { finish(); return; }
    d.fail(Error(`숨김 서버가 준비 전에 종료되었습니다. 종료 코드: ${code}, 신호: ${signal || "없음"}`));
    process.exitCode = 1; finish();
  });
}
function handleGuiLaunch(args = process.argv.slice(2), onCheck) {
  if (process.platform !== "win32" || args.includes("--smoke")) return false;
  const check = args.includes("--verify-launcher") || process.env.K99_VERIFY_LAUNCHER_WITHOUT_DB === "1";
  if (!args.includes(workerFlag)) { startHidden(check ? ["--verify-launcher"] : args); return true; }
  if (check) {
    let desktopSetup;
    try { desktopSetup = onCheck?.(); } catch (error) { desktopSetup = { ok: false, error: String(error.message || error) }; }
    // 격리 Windows 검사 전용. 서버·인증·DB 모듈을 불러오기 전에 종료한다.
    fs.writeFileSync(path.join(path.dirname(process.execPath), "launcher-check.json"), JSON.stringify({
      executable: process.execPath, workingDirectory: process.cwd(), pid: process.pid,
      databaseOpened: false, windowsHide: true, stdio: "ignore", desktopSetup,
    }, null, 2), { flag: "wx" });
    setTimeout(() => process.exit(0), 4000);
    return true;
  }
  return false;
}
module.exports = { hiddenOptions, handleGuiLaunch, notify };

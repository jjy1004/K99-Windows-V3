const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const workerFlag = "--k99-background-server";
function hiddenOptions(executable = process.execPath) {
  return { cwd: path.dirname(executable), detached: true, windowsHide: true, stdio: "ignore" };
}
function notify(message) {
  // GUI 실행은 표준 출력 창이 없으므로 시작 오류만 별도 한글 안내창에 표시한다.
  const text = String(message).replace(/'/g, "''");
  const script = `Add-Type -AssemblyName System.Windows.Forms;[void][Windows.Forms.MessageBox]::Show('${text}','세탁박사 실행 안내',[Windows.Forms.MessageBoxButtons]::OK,[Windows.Forms.MessageBoxIcon]::Warning)`;
  const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
    "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], hiddenOptions());
  child.on("error", () => {});
  child.unref();
}
function startHidden(extra = []) {
  const child = spawn(process.execPath, [workerFlag, ...extra], hiddenOptions());
  child.on("error", () => notify("프로그램을 시작하지 못했습니다. 압축을 푼 폴더에서 실행 파일을 다시 확인해 주세요."));
  child.unref();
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

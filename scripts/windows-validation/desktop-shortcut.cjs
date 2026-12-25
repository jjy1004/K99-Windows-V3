const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { ensureProfile } = require("./safe-files.cjs");
/** 생성 파일은 런처 전용 하위 폴더에만 둔다. 업무 DB·사진·설정은 열지 않는다. */
function ensureDesktopShortcut(root, getAsset, desktop, executable = process.execPath) {
  const script = Buffer.from(getAsset("desktop-shortcut-script"));
  const icon = Buffer.from(getAsset("desktop-shortcut-icon"));
  const id = createHash("sha256").update(script).update(icon).digest("hex").slice(0, 20);
  // 처음 쓰는 PC에서는 소유 표시까지 함께 만들어야 다음 일반 실행이 이 폴더를 거부하지 않는다.
  if (!fs.existsSync(root) || fs.readdirSync(root).length === 0) ensureProfile(root);
  const base = path.join(root, "launcher-tools"), folder = path.join(base, id);
  for (const dir of [base, folder]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    if (fs.lstatSync(dir).isSymbolicLink() || !fs.statSync(dir).isDirectory()) throw Error("바로가기 도우미 경로를 확인해 주세요.");
  }
  const write = (name, data) => {
    const file = path.join(folder, name);
    if (!fs.existsSync(file)) fs.writeFileSync(file, data, { flag: "wx" });
    if (fs.lstatSync(file).isSymbolicLink() || !fs.readFileSync(file).equals(data)) throw Error("바로가기 도우미 파일을 확인해 주세요.");
    return file;
  };
  const file = write("create-desktop-shortcut.ps1", script);
  const ico = write("세탁박사.ico", icon);
  let wizardIco = ico;
  try {
    const rawWizardIcon = getAsset("desktop-shortcut-wizard-icon");
    if (rawWizardIcon) wizardIco = write("세탁박사 설치도우미.ico", Buffer.from(rawWizardIcon));
  } catch { /* 전용 아이콘 에셋이 없는 구버전/테스트에서는 기본 아이콘 유지 */ }
  const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass",
    "-File", file, "-NonInteractive", "-ExecutablePath", executable, "-IconPath", ico, "-WizardIconPath", wizardIco];
  if (desktop) args.push("-DesktopDirectory", desktop);
  // 단발성 도우미는 분리하지 않는다. GUI 부모에서도 표준 핸들이 있는 숨김 파이프로 완료를 확인한다.
  const result = spawnSync("powershell.exe", args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    cwd: path.dirname(executable), encoding: "utf8", timeout: 20000, maxBuffer: 65536 });
  return { ok: !result.error && result.status === 0, status: result.status,
    error: result.error ? String(result.error.code || "실행 오류") : undefined,
    output: desktop || result.status !== 0 ? String(result.stdout || "") + String(result.stderr || "") : undefined };
}
module.exports = { ensureDesktopShortcut };

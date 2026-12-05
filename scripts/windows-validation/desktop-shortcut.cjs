const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
/** 생성 파일은 런처 전용 하위 폴더에만 둔다. 업무 DB·사진·설정은 열지 않는다. */
function ensureDesktopShortcut(root, getAsset, desktop) {
  const script = Buffer.from(getAsset("desktop-shortcut-script"));
  const icon = Buffer.from(getAsset("desktop-shortcut-icon"));
  const id = createHash("sha256").update(script).update(icon).digest("hex").slice(0, 20);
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
  const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass",
    "-File", file, "-NonInteractive", "-ExecutablePath", process.execPath, "-IconPath", ico];
  if (desktop) args.push("-DesktopDirectory", desktop);
  const child = spawn("powershell.exe", args, { windowsHide: true, stdio: "ignore", detached: true, cwd: path.dirname(process.execPath) });
  child.on("error", () => {}); child.unref();
}
module.exports = { ensureDesktopShortcut };

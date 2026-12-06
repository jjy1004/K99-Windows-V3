const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const p = require("./auto-paths.cjs");
function syncResources(root, manifest, getAsset) {
  const resources = {
    "세탁박사.ico": "desktop-shortcut-icon", "create-desktop-shortcut.ps1": "desktop-shortcut-script",
    "바탕화면-바로가기-만들기.cmd": "desktop-shortcut-cmd",
  };
  for (const [name, asset] of Object.entries(resources)) {
    const file = path.join(root, name), data = Buffer.from(getAsset(asset));
    if (fs.existsSync(file)) { p.plain(file); if (fs.readFileSync(file).equals(data)) continue; }
    const temporary = file + ".new";
    fs.writeFileSync(temporary, data, { flag: "wx" });
    fs.renameSync(temporary, file);
  }
  p.writeJson(path.join(root, "program-info.json"), { version: manifest.version, buildId: manifest.sourceCommit });
}
async function installIfNeeded(manifest, getAsset, args = []) {
  const root = p.installRoot(), target = path.join(root, p.EXE);
  if (path.resolve(process.execPath).toLowerCase() === target.toLowerCase()) {
    p.ownRoot(root); syncResources(root, manifest, getAsset); return false;
  }
  // 최초 설치는 실행 중인 옛 프로그램을 강제 종료하지 않는다.
  let occupied = false, previousHealth;
  try { const response = await fetch("http://127.0.0.1:47993/__k99_validation/health", { signal: AbortSignal.timeout(1200) }); occupied = response.ok; if (occupied) previousHealth = await response.json(); } catch {}
  if (occupied && args.includes("--k99-installer-sync") && fs.existsSync(root)) {
    p.ownRoot(root);
    if (await require("./installer-handoff.cjs").stopForInstallation(root, previousHealth)) occupied = false;
  }
  if (occupied) throw Error("기존 접수 프로그램이 실행 중입니다. 작업을 저장하고 완전히 종료한 뒤 설치 파일을 다시 실행해 주세요. 처음 전환할 때 숨김 서버가 남으면 PC를 재시작해 주세요. 기존 자료는 변경하지 않았습니다.");
  p.ownRoot(root, true);
  if (fs.existsSync(target)) {
    const info = path.join(root, "program-info.json");
    if (!fs.existsSync(info) && p.hash(target) !== p.hash(process.execPath))
      throw Error("기존 프로그램의 버전을 확인하지 못해 교체하지 않았습니다.");
    if (fs.existsSync(info)) {
      const old = p.readJson(info).version, a = String(old).split(".").map(Number), b = manifest.version.split(".").map(Number);
      if (a.some((n, i) => n > b[i] && a.slice(0, i).every((x, j) => x === b[j])))
        throw Error("더 최신 프로그램이 설치되어 있어 이전 설치 파일로 바꾸지 않았습니다.");
    }
  }
  const folder = p.stage(root), temporary = path.join(folder, "install.exe");
  fs.copyFileSync(process.execPath, temporary, fs.constants.COPYFILE_EXCL);
  p.checkExe(temporary, p.hash(process.execPath));
  if (fs.existsSync(target)) { p.checkExe(target); fs.renameSync(target, path.join(folder, "previous.exe")); }
  try { fs.renameSync(temporary, target); }
  catch (error) {
    if (fs.existsSync(path.join(folder, "previous.exe")) && !fs.existsSync(target)) fs.renameSync(path.join(folder, "previous.exe"), target);
    throw error;
  }
  syncResources(root, manifest, getAsset);
  // NSIS 전용 경로는 설치·바로가기 검증을 동기 완료한 뒤 설치기가 직접 실행한다.
  if (args.includes("--k99-installer-sync")) return true;
  const child = spawn(target, args.includes("--k99-shortcut-only") ? ["--k99-shortcut-only"] : [], { cwd: root, detached: true, windowsHide: true, stdio: "ignore" });
  child.on("error", () => require("./windows-launcher.cjs").notify("고정 폴더 설치를 마쳤지만 프로그램을 열지 못했습니다. 바탕화면 바로가기로 다시 실행해 주세요."));
  child.unref();
  return true;
}
module.exports = { installIfNeeded };

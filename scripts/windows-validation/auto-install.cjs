const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const p = require("./auto-paths.cjs");
async function renameWithRetry(from, to, retries = 20) {
  for (let n = 0; ; n++) {
    try { fs.renameSync(from, to); return; }
    catch (error) {
      if (n >= retries || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
      await p.delay(150);
    }
  }
}
function preserveUpdateConnection(root) {
  const source = path.join(path.dirname(process.execPath), "K99-업데이트-연결.json");
  if (!fs.existsSync(source)) return;
  const target = path.join(root, "K99-업데이트-연결.json");
  const read = file => {
    p.plain(file);
    if (fs.statSync(file).size > 8192) throw Error("기존 업데이트 연결 설정이 너무 커 자동 등록을 중단했습니다.");
    const bytes = fs.readFileSync(file), feed = JSON.parse(bytes.toString("utf8")).feedUrl;
    if (feed !== undefined && typeof feed !== "string") throw Error("기존 업데이트 연결 설정을 확인해 주세요.");
    return { bytes, feed: (feed ?? "").trim() };
  };
  const previous = read(source);
  if (fs.existsSync(target)) {
    if (read(target).feed !== previous.feed) throw Error("기존 업데이트 연결 설정이 서로 달라 자동 등록을 중단했습니다. 기존 설정과 자료는 보존했습니다.");
  } else fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
}
function startInstalled(root, args) {
  if (args.includes("--k99-installer-sync")) return;
  const child = spawn(path.join(root, p.EXE), args.filter(a => a === "--k99-setup-wizard"), { cwd: root, detached: true, windowsHide: true, stdio: "ignore",
    env: { ...process.env, K99_LAUNCH_FOLDER: path.dirname(process.execPath) } });
  child.on("error", () => require("./windows-launcher.cjs").notify("고정 폴더 등록을 마쳤지만 프로그램을 열지 못했습니다. 바탕화면 바로가기로 다시 실행해 주세요."));
  child.unref();
}
function syncResources(root, manifest, getAsset) {
  const resources = {
    "세탁박사.ico": "desktop-shortcut-icon", "create-desktop-shortcut.ps1": "desktop-shortcut-script",
    "바탕화면-바로가기-만들기.cmd": "desktop-shortcut-cmd",
  };
  for (const [name, asset] of Object.entries(resources)) {
    const file = path.join(root, name), data = Buffer.from(getAsset(asset));
    try {
      if (fs.existsSync(file)) { p.plain(file); if (fs.readFileSync(file).equals(data)) continue; }
      const temporary = file + "." + randomUUID() + ".tmp";
      fs.writeFileSync(temporary, data, { flag: "wx" });
      try { fs.renameSync(temporary, file); }
      catch (error) { try { fs.unlinkSync(temporary); } catch {} throw error; }
    } catch { /* 보조 리소스 동기화 지연이 업무 프로그램 시작을 막지 않는다. */ }
  }
  const infoFile = path.join(root, "program-info.json");
  let old = null;
  // 실행 파일에서 다시 만들 수 있는 버전 기록만 손상 시 새로 쓴다.
  try { if (fs.existsSync(infoFile)) old = p.readJson(infoFile); }
  catch (error) { if (error.name !== "SyntaxError") throw error; }
  if (old?.version !== manifest.version || old?.buildId !== manifest.sourceCommit)
    p.writeJson(infoFile, { version: manifest.version, buildId: manifest.sourceCommit });
}
async function installIfNeeded(manifest, getAsset, args = []) {
  const root = p.installRoot(), target = path.join(root, p.EXE);
  if (path.resolve(process.execPath).toLowerCase() === target.toLowerCase()) {
    p.ownRoot(root); syncResources(root, manifest, getAsset);
    // 이전 업데이트 폴더(수백 MB) 정리는 서버 준비를 늦추지 않도록 뒤로 미룬다.
    if (typeof p.cleanupOldStages === "function") setTimeout(() => p.cleanupOldStages(root, { keep: 2 }), 120000).unref();
    return false;
  }
  // 최초 설치는 실행 중인 옛 프로그램을 강제 종료하지 않는다.
  let occupied = false, previousHealth;
  try { const response = await fetch("http://127.0.0.1:47993/__k99_validation/health", { signal: AbortSignal.timeout(1200) }); occupied = response.ok; if (occupied) previousHealth = await response.json(); } catch {}
  if (occupied && args.includes("--k99-installer-sync") && fs.existsSync(root)) {
    p.ownRoot(root);
    if (await require("./installer-handoff.cjs").stopForInstallation(root, previousHealth)) occupied = false;
  }
  // 바로가기만 요청한 실행은 설치본을 교체할 수 없어도 바로가기 생성까지 진행한다.
  const shortcutOnly = args.includes("--k99-shortcut-only");
  if (occupied && shortcutOnly) return false;
  // 바로가기 요청은 새 프로세스에 넘기지 않고 같은 실행에서 만들어 성공·실패를 호출한 곳에 돌려준다.
  const handOff = () => { if (shortcutOnly) return false; startInstalled(root, args); return true; };
  if (occupied) throw Error("기존 접수 프로그램이 실행 중입니다. 작업을 저장하고 완전히 종료한 뒤 설치 파일을 다시 실행해 주세요. 처음 전환할 때 숨김 서버가 남으면 PC를 재시작해 주세요. 기존 자료는 변경하지 않았습니다.");
  p.ownRoot(root, true);
  preserveUpdateConnection(root);
  require("./register-help-resources.cjs").preserveCustomHelp(path.dirname(process.execPath), root, manifest);
  const sourceHash = p.hash(process.execPath);
  if (fs.existsSync(target)) {
    const info = path.join(root, "program-info.json");
    if (!fs.existsSync(info) && p.hash(target) !== sourceHash)
      throw Error("기존 프로그램의 버전을 확인하지 못해 교체하지 않았습니다.");
    if (fs.existsSync(info)) {
      const old = p.readJson(info).version, a = String(old).split(".").map(Number), b = manifest.version.split(".").map(Number);
      if (a.some((n, i) => n > b[i] && a.slice(0, i).every((x, j) => x === b[j]))) {
        if (args.includes("--k99-installer-sync"))
          throw Error("더 최신 프로그램이 설치되어 있어 이전 설치 파일로 바꾸지 않았습니다.");
        // 구버전 바로가기·ZIP을 눌러도 기존 최신 파일을 덮어쓰지 않고 고정 경로의 최신 프로그램을 대신 연다.
        p.checkExe(target);
        return handOff();
      }
    }
    // 같은 ZIP을 다시 열어도 실행 파일·백업·임시 런처를 새로 만들지 않는다.
    if (p.hash(target) === sourceHash) {
      p.checkExe(target, sourceHash);
      syncResources(root, manifest, getAsset);
      return handOff();
    }
  }
  const folder = p.stage(root), temporary = path.join(folder, "install.exe");
  fs.copyFileSync(process.execPath, temporary, fs.constants.COPYFILE_EXCL);
  p.checkExe(temporary, sourceHash);
  if (fs.existsSync(target)) { p.checkExe(target); await renameWithRetry(target, path.join(folder, "previous.exe")); }
  try { await renameWithRetry(temporary, target); }
  catch (error) {
    if (fs.existsSync(path.join(folder, "previous.exe")) && !fs.existsSync(target))
      await renameWithRetry(path.join(folder, "previous.exe"), target);
    throw error;
  }
  syncResources(root, manifest, getAsset);
  return handOff();
}
module.exports = { installIfNeeded };

const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawn } = require("node:child_process");
const sea = require("node:sea");
const { application, extract } = require("./safe-files.cjs");
const { handleGuiLaunch, notify } = require("./windows-launcher.cjs");
const { ensureDesktopShortcut } = require("./desktop-shortcut.cjs");
const { installIfNeeded } = require("./auto-install.cjs");
const { createAutoController } = require("./auto-control.cjs");
const autoPaths = require("./auto-paths.cjs");
function openBrowser(url, root) {
  const choices = [
    [process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe"],
    [process.env.ProgramFiles, "Microsoft/Edge/Application/msedge.exe"],
    [process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"],
    [process.env.LOCALAPPDATA, "Microsoft/Edge/Application/msedge.exe"],
  ].filter(([base]) => base).map(([base, file]) => path.join(base, file));
  const browser = choices.find(file => fs.existsSync(file));
  const child = browser
    ? spawn(browser, ["--app=" + url, "--user-data-dir=" + path.join(root, "browser-profile"), "--no-first-run", "--start-maximized"], { detached: true, windowsHide: true, stdio: "ignore" })
    : spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { detached: true, windowsHide: true, stdio: "ignore" });
  child.on("error", () => console.error("브라우저를 자동으로 열지 못했습니다. 표시된 로컬 주소를 직접 열어 주세요."));
  child.unref();
}
async function main() {
  if (!sea.isSea()) throw new Error("패키징된 실행 파일로 실행해 주세요.");
  const args = process.argv.slice(2);
  const manifest = JSON.parse(sea.getAsset("manifest", "utf8"));
  if (args[0] === "--k99-install-program") {
    const installer = require("./nsis-install.cjs");
    installer.assertInstallerOrigin();
    const result = await installer.runInstallation({ manifest, getAsset: name => sea.getAsset(name), nativeShortcut: true });
    installer.writeReceipt(path.dirname(process.execPath), result);
    process.exitCode = result.ok ? 0 : 1;
    return;
  }
  if (args[0] === "--k99-apply-update") { await require("./auto-helper.cjs").applyJob(args[1]); return; }
  if (args[0] === "--k99-fixture-server") { await require("./auto-fixture.cjs").startFixture(args.slice(1), manifest); return; }
  if (args[0] === "--k99-check-candidate") {
    const folder = path.dirname(args[1]);
    autoPaths.stagePath(autoPaths.installRoot(), folder);
    if (path.basename(args[1]) !== "candidate-check.json" || process.execPath !== path.join(folder, "candidate.exe"))
      throw Error("새 실행 파일 검사 경로가 다릅니다.");
    fs.writeFileSync(args[1], JSON.stringify({ product: autoPaths.PRODUCT, buildId: manifest.sourceCommit, version: manifest.version, databaseOpened: false }), { flag: "wx" });
    return;
  }
  if (handleGuiLaunch(process.argv.slice(2), () => {
    if (process.env.K99_VERIFY_SHORTCUT_DESKTOP)
      return ensureDesktopShortcut(path.dirname(process.execPath), name => sea.getAsset(name), process.env.K99_VERIFY_SHORTCUT_DESKTOP);
  })) return;
  const smoke = process.argv.slice(2).includes("--smoke");
  if (!smoke && (process.platform !== "win32" || process.arch !== "x64")) throw new Error("Windows 10/11 64비트 검증용 프로그램입니다.");
  if (process.platform === "win32" && !manifest.portable && !smoke && await installIfNeeded(manifest, name => sea.getAsset(name), args)) return;
  if (args.includes("--k99-shortcut-only")) {
    const result = ensureDesktopShortcut(manifest.portable ? path.dirname(process.execPath) : autoPaths.installRoot(), name => sea.getAsset(name), process.env.K99_VERIFY_SHORTCUT_DESKTOP);
    if (!result.ok) throw Error("바탕화면 바로가기를 만들지 못했습니다. 바탕화면 쓰기 권한을 확인해 주세요.");
    return;
  }
  if (autoPaths.fixtureRoot()) throw Error("격리 검사에서는 업무 서버를 실행하지 않습니다.");
  if (manifest.nodeVersion !== process.versions.node) throw new Error("내장 런타임 버전이 빌드 버전과 다릅니다.");
  if (!smoke && !process.env.LOCALAPPDATA) throw new Error("Windows 사용자 저장 폴더를 찾지 못했습니다.");
  const root = smoke ? path.join(path.dirname(process.execPath), "smoke-data")
    : path.join(process.env.LOCALAPPDATA, application);
  console.log("K99 스마트 접수 V3 · 장비 검증 전용");
  console.log("원본 V2 DB는 연결하지 않습니다. 실제 업무용으로 전환하지 마세요.");
  console.log("검증 데이터 위치: " + root);
  const release = extract(root, manifest, name => sea.getAsset(name));
  if (!smoke) require("./central-connection.cjs").ensureCentralConnection(root);
  if (!smoke && !manifest.portable) {
    try { ensureDesktopShortcut(root, name => sea.getAsset(name)); } catch { /* 바로가기 실패가 접수를 막지 않는다. */ }
  }
  if (!smoke) {
    try {
      const response = await fetch("http://127.0.0.1:47993/__k99_validation/health", { signal: AbortSignal.timeout(1200) });
      const health = await response.json();
      if (health.application !== application || health.payloadId !== manifest.payloadId) throw new Error("다른 버전 또는 다른 프로그램이 검증 포트를 사용 중입니다.");
      openBrowser("http://127.0.0.1:47993", root); return;
    } catch (error) {
      if (error.message.includes("다른 버전")) throw error;
      // 이미 포트를 사용하는 다른 서버는 뒤의 listen 오류로 중지한다.
    }
  }
  process.env.NODE_ENV = "production";
  delete process.env.K99_TEST_DATA_DIR;
  const firstLaunch = !fs.existsSync(path.join(root, "local-data", "k99-v3-preview", "preview.sqlite"));
  const initialStorage = smoke ? undefined : require("./first-run-storage.cjs").firstRunStorage({ firstLaunch });
  const entry = await import(pathToFileURL(path.join(release, "server", "windows-validation.mjs")).href);
  let running;
  // 직접 실행판은 설치하지 않는다. 기존에 소유 표시가 있는 고정 설치본의 업데이트만 그대로 지원한다.
  const managedUpdates = !manifest.portable || (process.platform === "win32"
    && path.resolve(process.execPath).toLowerCase() === path.join(autoPaths.installRoot(), autoPaths.EXE).toLowerCase()
    && fs.existsSync(path.join(autoPaths.installRoot(), "program-owner.json")));
  const automatic = !smoke && managedUpdates && process.platform === "win32" ? createAutoController({ profileRoot: root, manifest,
    stop: async () => { if (!running) throw Error("프로그램 초기화가 아직 끝나지 않았습니다."); await running.close(); } }) : undefined;
  running = await entry.startVerificationServer({ profileRoot: root, webRoot: path.join(release, "public"),
    sourceCommit: manifest.sourceCommit, payloadId: manifest.payloadId, smoke, firstLaunch, automatic, initialStorage });
  if (smoke) {
    try {
      const report = { ...(await running.verify()), bundledRuntime: sea.isSea(), payloadId: manifest.payloadId };
      fs.writeFileSync(path.join(path.dirname(process.execPath), "smoke-report.json"), JSON.stringify(report, null, 2));
      console.log("통과: 실행 코드 추출·내장 SQLite·화면·API·외부 접근 차단·기존 검증 데이터 보존");
    } finally { await running.close(); }
    process.exit(0);
  }
  console.log("접속 주소: " + running.origin);
  const stop = async () => { await running.close(); process.exit(0); };
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  if (!args.includes("--k99-updated")) openBrowser(running.origin, root);
}
main().catch(error => {
  try {
    const fixture = autoPaths.fixtureRoot();
    if (fixture) autoPaths.writeJson(path.join(fixture, "bootstrap-error.json"), {
      message: String(error.message || error), code: error.code, executable: path.basename(process.execPath),
      stack: String(error.stack || ""), realDatabaseAccess: false,
    });
  } catch {}
  const message = error.code === "EADDRINUSE" ? "프로그램 통신 주소가 사용 중입니다. 이전 프로그램을 완전히 종료한 후 다시 실행해 주세요."
    : /^[가-힣]/.test(error.message || "") ? error.message : "프로그램을 시작하지 못했습니다. 설치 폴더의 쓰기 권한과 디스크 공간을 확인해 주세요.";
  if (process.platform === "win32" && !process.argv.includes("--smoke")) {
    notify("검증 프로그램을 시작하지 못했습니다: " + message + "\n기존 고객 DB·사진 폴더는 삭제하지 마세요.");
    process.exitCode = 1;
    return;
  }
  console.error("검증 프로그램을 시작하지 못했습니다: " + message);
  console.error("local-data 폴더·기존 고객 DB·사진을 삭제하지 마세요.");
  if (process.argv.slice(2).includes("--smoke") || !process.stdin.isTTY) process.exit(1);
  console.error("종료하려면 Enter 키를 누르세요.");
  process.stdin.resume(); process.stdin.once("data", () => process.exit(1));
});

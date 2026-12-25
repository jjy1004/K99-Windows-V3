const startup = require("./startup-diagnostics.cjs").install();
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawn } = require("node:child_process");
const sea = require("node:sea");
const { application, extract } = require("./safe-files.cjs");
const { handleGuiLaunch } = require("./windows-launcher.cjs");
const { ensureDesktopShortcut } = require("./desktop-shortcut.cjs");
const { installIfNeeded } = require("./auto-install.cjs");
const { createAutoController } = require("./auto-control.cjs");
const autoPaths = require("./auto-paths.cjs");
const { backupBeforeFirstRun, markFirstRunDone } = require("./pre-update-backup.cjs");
function openDefaultBrowser(url) {
  startup.stage("기본 웹 브라우저로 설치도우미 열기", "접속 주소: " + url);
  const child = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
    detached: true, windowsHide: true, stdio: "ignore",
  });
  return new Promise((resolve, reject) => {
    child.once("spawn", () => { startup.stage("기본 브라우저 실행 요청 성공", url); child.unref(); resolve(); });
    child.once("error", reject);
  });
}
function openBrowser(url, root) {
  startup.stage("업무 화면 브라우저 준비", "접속 주소: " + url);
  const choices = [
    [process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe"],
    [process.env.ProgramFiles, "Microsoft/Edge/Application/msedge.exe"],
    [process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"],
    [process.env.LOCALAPPDATA, "Microsoft/Edge/Application/msedge.exe"],
  ].filter(([base]) => base).map(([base, file]) => path.join(base, file));
  const browser = choices.find(file => fs.existsSync(file));
  const child = browser
    ? spawn(browser, ["--app=" + url, "--user-data-dir=" + path.join(root, "browser-profile"), "--no-first-run", "--start-maximized"], { detached: true, windowsHide: false, stdio: "ignore" })
    : spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { detached: true, windowsHide: true, stdio: "ignore" });
  return new Promise((resolve, reject) => {
    child.once("spawn", () => { startup.stage("브라우저 실행 요청 성공", url); child.unref(); resolve(); });
    child.once("error", reject);
    child.on("exit", code => {
      if (code) { startup.stage("브라우저 종료 오류", "종료 코드: " + code); startup.show("브라우저를 열지 못했습니다.\n직접 열 주소: " + url); }
    });
  });
}
async function waitForSameServer(manifest, tries = 15) {
  for (let i = 0; i < tries; i++) {
    try {
      const response = await fetch("http://127.0.0.1:47993/__k99_validation/health", { signal: AbortSignal.timeout(1200) });
      const health = await response.json();
      if (health.application !== application || health.payloadId !== manifest.payloadId) return false;
      if (health.ready === true) return true;
    } catch { /* 먼저 시작한 서버가 응답할 때까지 다시 확인한다. */ }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return false;
}
function preferredShortcutExecutable() {
  if (process.platform === "win32" && process.env.LOCALAPPDATA && typeof autoPaths.installRoot === "function") {
    try {
      const installed = path.join(autoPaths.installRoot(), autoPaths.EXE);
      if (fs.existsSync(installed) && fs.lstatSync(installed).isFile() && !fs.lstatSync(installed).isSymbolicLink())
        return installed;
    } catch {}
  }
  return process.execPath;
}
async function main() {
  const shortcutTarget = preferredShortcutExecutable();
  const shortcutTask = require("./shortcut-on-entry.cjs").startShortcutOnEntry({
    getAsset: name => sea.getAsset(name), diagnostics: startup,
    executable: shortcutTarget !== process.execPath ? shortcutTarget : undefined,
  }).then(result => {
    if (result?.ok !== false) return result;
    // 내장 도우미가 백신 등에 막힌 경우에만 PowerShell 방식으로 한 번 더 만든다. 실패해도 시작은 막지 않는다.
    try {
      const fallback = ensureDesktopShortcut(path.join(process.env.LOCALAPPDATA, application),
        name => sea.getAsset(name), undefined, preferredShortcutExecutable());
      startup.stage("바탕화면 바로가기 예비 생성 " + (fallback.ok ? "성공" : "실패"),
        fallback.ok ? "" : "종료 코드: " + fallback.status + " / " + (fallback.error || "") + "\n" + (fallback.output || ""));
      return { ok: fallback.ok };
    } catch (error) {
      startup.stage("바탕화면 바로가기 예비 생성 실패", startup.describe(error));
      return result;
    }
  });
  startup.stage("내장 실행 환경 확인");
  if (!sea.isSea()) throw new Error("패키징된 실행 파일로 실행해 주세요.");
  const args = process.argv.slice(2);
  const openSetupWizard = args.includes("--k99-setup-wizard");
  const manifest = JSON.parse(sea.getAsset("manifest", "utf8"));
  startup.stage("실행 목록 읽기 완료", "버전: " + manifest.version + "\n배포 지문: " + manifest.payloadId);
  if (args.includes("--k99-startup-diagnostics-check")) {
    startup.stage("DB 없는 시작 진단 검사", "업무 서버·인증·DB는 열지 않습니다.");
    if (args.includes("--k99-simulate-startup-failure")) throw Error("시작 오류 기록을 확인하기 위한 모의 오류입니다.");
    startup.ready("DB 없는 시작 진단 검사를 완료했습니다."); return;
  }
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
  startup.stage("실행 경로와 숨김 서버 분기 확인");
  if (process.platform === "win32" && process.env.LOCALAPPDATA
    && path.resolve(process.execPath).toLowerCase() !== path.join(autoPaths.installRoot(), autoPaths.EXE).toLowerCase()) {
    // 최초 고정 경로 인계 전에 원래 GUI 부모의 바로가기 작업이 끝나야 옛 경로가 나중에 덮이지 않는다.
    await shortcutTask;
  }
  if (handleGuiLaunch(process.argv.slice(2), () => {
    if (process.env.K99_VERIFY_SHORTCUT_DESKTOP)
      return ensureDesktopShortcut(path.dirname(process.execPath), name => sea.getAsset(name), process.env.K99_VERIFY_SHORTCUT_DESKTOP);
  })) { await shortcutTask; return; }
  const smoke = process.argv.slice(2).includes("--smoke");
  if (!smoke && (process.platform !== "win32" || process.arch !== "x64")) throw new Error("Windows 10/11 64비트 검증용 프로그램입니다.");
  if (!smoke && !process.env.LOCALAPPDATA) throw new Error("Windows 사용자 저장 폴더를 찾지 못했습니다.");
  const root = smoke ? path.join(path.dirname(process.execPath), "smoke-data")
    : path.join(process.env.LOCALAPPDATA, application);
  // 재실행은 내장 자료를 다시 읽기 전에 같은 버전의 준비된 서버를 사용한다.
  if (!smoke && !args.includes("--k99-shortcut-only") && !args.includes("--k99-installer-sync")) {
    let existingServer = false;
    try {
      const response = await fetch("http://127.0.0.1:47993/__k99_validation/health", { signal: AbortSignal.timeout(1200) });
      const health = await response.json();
      if (health.application !== application) throw new Error("다른 버전 또는 다른 프로그램이 검증 포트를 사용 중입니다.");
      if (health.payloadId !== manifest.payloadId) {
        const installed = process.platform === "win32" && process.env.LOCALAPPDATA && typeof autoPaths.installRoot === "function"
          ? path.join(autoPaths.installRoot(), autoPaths.EXE) : null;
        const fromLegacyCopy = installed && path.resolve(process.execPath).toLowerCase() !== path.resolve(installed).toLowerCase()
          && fs.existsSync(installed);
        // 설치 기록과 지문이 일치하고 이 실행 파일보다 새 버전인 설치본 서버만 이어받는다.
        let installedIsNewer = false;
        if (fromLegacyCopy) {
          try {
            const info = autoPaths.readJson(path.join(autoPaths.installRoot(), "program-info.json"));
            const a = String(info.version).split(".").map(Number), b = String(manifest.version).split(".").map(Number);
            const at = a.findIndex((n, i) => n !== b[i]);
            installedIsNewer = info.buildId === health.sourceCommit && at >= 0 && a[at] > b[at];
          } catch (error) { startup.stage("설치 버전 확인 실패", startup.describe(error)); }
        }
        if (installedIsNewer && health.ready === true) {
          startup.stage("고정 설치 경로의 최신 서버 감지 · 구경로 실행을 현재 화면으로 연결");
          existingServer = true;
        } else {
          throw new Error("다른 버전의 접수 프로그램이 이미 실행 중입니다. 작업을 저장하고 기존 프로그램을 완전히 종료(또는 PC 재시작)한 뒤 다시 실행해 주세요. 기존 자료는 변경하지 않았습니다.");
        }
      } else {
        existingServer = health.ready === true;
        if (!existingServer) throw Error("같은 버전의 시작이 아직 진행 중입니다. 잠시 후 다시 실행해 주세요.");
      }
    } catch (error) {
      if (error.message.includes("다른 버전") || error.message.includes("시작이 아직 진행")) throw error;
      startup.stage("기존 서버 확인 후 신규 시작", startup.describe(error));
    }
    if (existingServer) {
      startup.stage("동일 버전 서버 확인 · 코드 재추출 생략");
      if (openSetupWizard) {
        await openDefaultBrowser("http://localhost:47993/setup-wizard");
        startup.ready("기존 서버에서 세탁박사 설치도우미를 기본 브라우저로 열었습니다."); return;
      }
      await openBrowser("http://127.0.0.1:47993", root);
      startup.ready("기존 동일 버전 서버의 화면 열기를 요청했습니다."); return;
    }
  }
  // ZIP은 배포 형식이다. 실행 파일만 프로그램 전용 경로에 등록하고 자료 프로필은 그대로 쓴다.
  if (process.platform === "win32" && !smoke && await installIfNeeded(manifest, name => sea.getAsset(name), args)) {
    startup.ready("프로그램 전용 경로 등록 완료 · 고정 실행 파일의 시작을 요청했습니다.");
    return;
  }
  if (args.includes("--k99-shortcut-only")) {
    const targetExe = preferredShortcutExecutable();
    const result = ensureDesktopShortcut(root, name => sea.getAsset(name), process.env.K99_VERIFY_SHORTCUT_DESKTOP, targetExe);
    if (!result.ok) {
      startup.stage("바탕화면 바로가기 도우미 실패", "종료 코드: " + result.status + " / " + (result.error || "") + "\n" + (result.output || ""));
      throw Error("바탕화면 바로가기를 만들지 못했습니다. 바탕화면 쓰기 권한을 확인해 주세요.");
    }
    startup.ready("바탕화면 바로가기 생성 완료");
    return;
  }
  if (autoPaths.fixtureRoot()) throw Error("격리 검사에서는 업무 서버를 실행하지 않습니다.");
  if (manifest.nodeVersion !== process.versions.node) throw new Error("내장 런타임 버전이 빌드 버전과 다릅니다.");
  startup.stage("프로그램 코드 폴더 준비", root);
  console.log("K99 스마트 접수 V3 · 장비 검증 전용");
  console.log("원본 V2 DB는 연결하지 않습니다. 실제 업무용으로 전환하지 마세요.");
  console.log("검증 데이터 위치: " + root);
  startup.stage("내장 파일 지문 검사·코드 추출 시작");
  const release = extract(root, manifest, name => sea.getAsset(name));
  startup.stage("내장 파일 지문 검사·코드 추출 완료", release);
  if (!smoke) {
    startup.stage("기존 중앙 연결 설정 확인 시작");
    require("./central-connection.cjs").ensureCentralConnection(root);
    startup.stage("기존 중앙 연결 설정 확인 완료");
  }
  if (!smoke && process.platform === "win32") {
    try {
      const entryShortcut = await shortcutTask;
      if (!manifest.portable || entryShortcut?.ok === false) {
        ensureDesktopShortcut(root, name => sea.getAsset(name), undefined, preferredShortcutExecutable());
      }
    } catch { /* 바로가기 실패가 접수를 막지 않는다. */ }
  }
  process.env.NODE_ENV = "production";
  if (manifest && typeof manifest.version === "string" && manifest.version.trim()) {
    process.env.K99_APP_VERSION = manifest.version.trim();
  }
  delete process.env.K99_TEST_DATA_DIR;
  startup.stage("기존 자료 경로 확인 시작");
  const firstLaunch = !fs.existsSync(path.join(root, "local-data", "k99-v3-preview", "preview.sqlite"));
  const initialStorage = smoke ? undefined : require("./first-run-storage.cjs").firstRunStorage({ firstLaunch });
  startup.stage("기존 자료 경로 확인 완료");
  if (!smoke && !firstLaunch) {
    // 업무 서버 모듈이 DB를 열기 전에 만든다. 백업 실패가 접수 시작을 막지는 않는다.
    try {
      const backup = backupBeforeFirstRun(root, manifest.version);
      if (backup.file) startup.stage("새 버전 첫 실행 전 DB 백업 완료", backup.file);
    } catch (error) { startup.stage("새 버전 첫 실행 전 DB 백업 실패 · 원본은 그대로", startup.describe(error)); }
  }
  startup.stage("업무 서버 모듈 읽기 시작");
  const entry = await import(pathToFileURL(path.join(release, "server", "windows-validation.mjs")).href);
  startup.stage("업무 서버 모듈 읽기 완료");
  let running;
  const automatic = !smoke && process.platform === "win32" ? createAutoController({ profileRoot: root, manifest,
    stop: async () => { if (!running) throw Error("프로그램 초기화가 아직 끝나지 않았습니다."); await running.close(); } }) : undefined;
  startup.stage("로컬 서버 시작");
  try {
    running = await entry.startVerificationServer({ profileRoot: root, webRoot: path.join(release, "public"),
      sourceCommit: manifest.sourceCommit, payloadId: manifest.payloadId, smoke, firstLaunch, automatic, initialStorage });
  } catch (error) {
    // 두 번 눌러 동시에 시작한 경우에는 먼저 열린 같은 버전 서버의 화면을 연다.
    if (smoke || error.code !== "EADDRINUSE" || !await waitForSameServer(manifest)) throw error;
    startup.stage("동시에 시작된 동일 버전 서버 확인");
    if (openSetupWizard) await openDefaultBrowser("http://localhost:47993/setup-wizard");
    else await openBrowser("http://127.0.0.1:47993", root);
    startup.ready("먼저 시작된 동일 버전 서버의 화면 열기를 요청했습니다.");
    setTimeout(() => process.exit(0), 1000).unref();
    return;
  }
  if (!smoke) {
    try { markFirstRunDone(root, manifest.version); }
    catch (error) { startup.stage("백업 완료 표시 실패", startup.describe(error)); }
  }
  if (smoke) {
    try {
      const report = { ...(await running.verify()), bundledRuntime: sea.isSea(), payloadId: manifest.payloadId };
      fs.writeFileSync(path.join(path.dirname(process.execPath), "smoke-report.json"), JSON.stringify(report, null, 2));
      console.log("통과: 실행 코드 추출·내장 SQLite·화면·API·외부 접근 차단·기존 검증 데이터 보존");
    } finally { await running.close(); }
    process.exit(0);
  }
  console.log("접속 주소: " + running.origin);
  startup.stage("로컬 서버 준비 완료", running.origin);
  const stop = async () => { await running.close(); process.exit(0); };
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  if (!args.includes("--k99-updated")) {
    if (openSetupWizard) {
      const wizardUrl = running.origin.replace("127.0.0.1", "localhost") + "/setup-wizard";
      await openDefaultBrowser(wizardUrl);
    } else {
      await openBrowser(running.origin, root);
    }
  }
  startup.ready(args.includes("--k99-updated") ? "업데이트 재시작 서버 준비 완료" : (openSetupWizard ? "세탁박사 설치도우미 브라우저 열기 요청 완료" : "업무 화면 브라우저 열기 요청 완료"));
}
function failureSummary(error) {
  if (/^[가-힣]/.test(error.message || "")) return error.message;
  if (error.syscall === "listen" && error.code === "EACCES") return "Windows 또는 보안 프로그램이 통신 주소(47993) 사용을 막았습니다. PC를 재시작한 뒤에도 같으면 기록을 전달해 주세요.";
  if (error.code === "ERR_SQLITE_ERROR") return (error.errcode === 13 ? "디스크 공간이 부족해 매장 자료를 열지 못했습니다. 공간을 확보한 뒤 다시 실행해 주세요."
    : "매장 자료 DB를 열지 못했습니다. PC를 재시작해 다시 실행하고, 같으면 기록을 전달해 주세요.")
    + " preview.sqlite, -wal, -shm 파일은 지우지 마세요.";
  if (error.code === "EADDRINUSE") return "프로그램 통신 주소가 사용 중입니다. 이전 프로그램을 완전히 종료한 후 다시 실행해 주세요.";
  if (["EACCES", "EPERM", "EBUSY"].includes(error.code)) return "파일 접근이 차단되었습니다. 이전 프로그램 종료 여부와 백신·Windows 보안의 차단 기록을 확인해 주세요.";
  if (error.code === "ENOSPC") return "디스크 공간이 부족합니다.";
  if (error.code === "ENOENT") return "필요한 파일이나 폴더를 찾지 못했습니다. ZIP 전체를 새 폴더에 다시 풀고 백신 격리 목록을 확인해 주세요.";
  if (error.name === "SyntaxError") return "설정 또는 자료 파일의 내용이 손상되었을 수 있습니다. 파일을 지우지 말고 기록을 전달해 주세요.";
  return "프로그램을 시작하지 못했습니다. 설치 폴더의 쓰기 권한과 디스크 공간을 확인해 주세요.";
}
main().catch(error => {
  const message = failureSummary(error);
  startup.fail(error, "시작 실패", { summary: message });
  try {
    const fixture = autoPaths.fixtureRoot();
    if (fixture) autoPaths.writeJson(path.join(fixture, "bootstrap-error.json"), {
      message: String(error.message || error), code: error.code, executable: path.basename(process.execPath),
      stack: String(error.stack || ""), realDatabaseAccess: false,
    });
  } catch {}
  if (process.platform === "win32" && !process.argv.includes("--smoke")) {
    process.exitCode = 1;
    return;
  }
  console.error("검증 프로그램을 시작하지 못했습니다: " + message);
  console.error("local-data 폴더·기존 고객 DB·사진을 삭제하지 마세요.");
  if (process.argv.slice(2).includes("--smoke") || !process.stdin.isTTY) process.exit(1);
  console.error("종료하려면 Enter 키를 누르세요.");
  process.stdin.resume(); process.stdin.once("data", () => process.exit(1));
});

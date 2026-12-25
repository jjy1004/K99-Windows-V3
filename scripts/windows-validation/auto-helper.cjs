const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const p = require("./auto-paths.cjs");
const { progressWindow } = require("./auto-progress.cjs");
// 느린 PC·백신 검사를 고려한 대기 횟수(1회 150ms 이상).
const CHECK_TRIES = 400, CHECK_EXIT_TRIES = 100, READY_TRIES = 800;
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function rename(from, to) {
  for (let n = 0; ; n++) {
    try { fs.renameSync(from, to); return; }
    catch (error) {
      if (n >= 50 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
      await p.delay(200);
    }
  }
}
async function until(check, count = 200) {
  for (let i = 0; i < count; i++) { if (await check()) return; await p.delay(150); }
  throw Error("프로그램의 안전한 종료·재실행을 확인하지 못했습니다.");
}
async function health(origin) {
  try {
    const response = await fetch(origin + "/__k99_validation/health", { signal: AbortSignal.timeout(1000), cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}
async function launch(target, job, token, rollback = false) {
  const args = job.fixture ? ["--k99-fixture-server", job.folder, rollback ? "previous" : "updated"] : ["--k99-updated"];
  const child = spawn(target, args, { cwd: job.root, detached: true, windowsHide: true, stdio: "ignore",
    env: { ...process.env, K99_AUTO_CONTROL_TOKEN: token } });
  let failure; child.once("error", error => { failure = error; }); child.unref();
  child.once("exit", code => { if (code !== 0) failure = Error("새 실행 파일이 정상 준비 전에 종료되었습니다."); });
  const status = () => failure;
  status.pid = child.pid;
  return status;
}
async function candidateCheck(file, job) {
  const output = path.join(job.folder, "candidate-check.json");
  const child = spawn(file, ["--k99-check-candidate", output], { cwd: job.folder, windowsHide: true, stdio: "ignore" });
  let failure; child.once("error", error => { failure = error; });
  await until(async () => { if (failure) throw failure; return fs.existsSync(output); }, CHECK_TRIES);
  const report = p.readJson(output);
  if (report.product !== p.PRODUCT || report.buildId !== job.expected.buildId || report.version !== job.expected.version
    || report.databaseOpened !== false) throw Error("새 실행 파일의 제품·버전 검증이 일치하지 않습니다.");
  await until(() => !alive(child.pid), CHECK_EXIT_TRIES);
}
async function applyJob(jobFile) {
  const job = p.readJson(jobFile), root = p.ownRoot(job.root);
  p.stagePath(root, job.folder);
  if (path.resolve(jobFile) !== path.join(job.folder, "job.json") || job.product !== p.PRODUCT
    || path.resolve(process.execPath) !== path.join(job.folder, "helper.exe")
    || !Number.isSafeInteger(job.pid) || job.pid < 1 || !/^[a-f0-9]{64}$/.test(job.control)
    || !/^[a-f0-9]{64}$/.test(job.previousHash) || !/^[a-f0-9]{64}$/.test(job.expected?.sha256)
    || !/^[a-f0-9]{40}$/.test(job.expected?.buildId) || !Number.isFinite(Date.parse(job.createdAt))
    || Date.now() - Date.parse(job.createdAt) > 3600000 || Date.parse(job.createdAt) - Date.now() > 60000
    || job.expected.protocol !== 1 || job.expected.product !== p.PRODUCT || job.expected.platform !== "win-x64"
    || !/^\d+\.\d+\.\d+$/.test(job.expected.version) || !/^\d+\.\d+\.\d+$/.test(job.previousVersion)
    || job.expected.version.split(".").reduce((comparison, value, index) => comparison || Math.sign(Number(value) - Number(job.previousVersion.split(".")[index])), 0) <= 0)
    throw Error("업데이트 작업 정보를 확인하지 못했습니다.");
  const url = new URL(job.origin);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.pathname !== "/" || url.search || url.hash
    || (!job.fixture && url.port !== "47993") || (job.fixture && !p.fixtureRoot()))
    throw Error("프로그램의 로컬 주소를 확인하지 못했습니다.");
  const target = path.join(root, p.EXE), candidate = path.join(job.folder, "candidate.exe"), backup = path.join(job.folder, "previous.exe");
  p.checkExe(target, job.previousHash); p.checkExe(candidate, job.expected.sha256);
  let window;
  const record = (state, message) => {
    window.set(state, message);
    p.writeJson(path.join(root, "update-result.json"), { state, message, buildId: job.expected.buildId, previousBuild: job.previousBuild,
      folder: job.folder, version: job.expected.version, at: new Date().toISOString() });
  };
  window = await progressWindow(job.origin, async () => {
    let moved = false, replaced = false, newStarted = false, stoppedOld = false, newPid;
    const nextControl = randomBytes(32).toString("hex");
    try {
      await candidateCheck(candidate, job);
      const before = await health(job.origin);
      if (!before || before.sourceCommit !== job.previousBuild) throw Error("실행 중인 프로그램이 바뀌어 업데이트를 중단했습니다.");
      p.checkExe(target, job.previousHash); p.checkExe(candidate, job.expected.sha256);
      window.set("applying", "새 버전을 적용하고 프로그램을 다시 시작하는 중입니다...");
      const stopped = await fetch(job.origin + "/__k99_auto_update/shutdown", { method: "POST",
        headers: { "x-k99-update-control": job.control }, signal: AbortSignal.timeout(5000) });
      if (stopped.status !== 202) throw Error("다른 작업이 진행 중입니다. 작업을 저장하고 마친 뒤 다시 시도해 주세요.");
      window.set("applying", "진행 중인 저장·촬영 연결의 안전한 종료를 기다리고 있습니다...");
      try {
        await until(() => !alive(job.pid), 120); // 최대 18초(120 × 150ms) 안전 종료 대기
      } catch {
        window.set("applying", "이전 프로그램 종료가 지연되어 연결을 정리하고 있습니다...");
        try { process.kill(job.pid); } catch { /* 이미 종료된 경우 무시 */ }
        try {
          await until(() => !alive(job.pid), 20); // 강제 정리 후 최대 3초 확인
        } catch {
          throw Error("이전 프로그램이 제한 시간(18초) 안에 종료되지 않아 업데이트를 중단했습니다. 기존 프로그램과 데이터는 그대로 보존됩니다. K99를 직접 닫은 뒤 다시 시도해 주세요.");
        }
      }
      stoppedOld = true;
      p.checkExe(target, job.previousHash);
      await rename(target, backup); moved = true;
      try { await rename(candidate, target); replaced = true; }
      catch (error) { await rename(backup, target); moved = false; throw error; }
      p.checkExe(target, job.expected.sha256);
      p.writeJson(path.join(root, "program-info.json"), { version: job.expected.version, buildId: job.expected.buildId });
      const failure = await launch(target, job, nextControl); newStarted = true; newPid = failure.pid;
      await until(async () => {
        if (failure()) throw failure();
        const ready = await health(job.origin);
        return ready?.sourceCommit === job.expected.buildId && ready?.ready === true;
      }, READY_TRIES);
      record("complete", "업데이트 완료 · 새 버전으로 다시 시작했습니다.");
      p.cleanupOldStages(root, { keep: 2, excludeFolder: job.folder });
      if (!job.fixture && Date.now() - window.lastSeen() > 3000) {
        const reopen = spawn(target, [], { cwd: root, detached: true, windowsHide: true, stdio: "ignore" });
        reopen.on("error", () => {}); reopen.unref();
      }
    } catch (error) {
      let recovered = !moved;
      if (moved) {
        try {
          if (newStarted) {
            const processBefore = await health(job.origin);
            if (processBefore) {
              const response = await fetch(job.origin + "/__k99_auto_update/shutdown", { method: "POST",
                headers: { "x-k99-update-control": nextControl }, signal: AbortSignal.timeout(3000) });
              if (response.status !== 202) throw Error("새 프로그램을 강제 종료하지 않습니다.");
              await until(async () => processBefore.pid ? !alive(processBefore.pid) : !(await health(job.origin)), 100);
            } else if (Number.isSafeInteger(newPid) && alive(newPid)) {
              throw Error("새 실행 프로세스가 남아 있어 강제 종료·덮어쓰지 않습니다.");
            }
          }
          if (replaced) {
            p.checkExe(target, job.expected.sha256);
            await rename(target, path.join(job.folder, "not-applied.exe"));
          }
          p.checkExe(backup, job.previousHash);
          await rename(backup, target);
          p.writeJson(path.join(root, "program-info.json"), { version: job.previousVersion, buildId: job.previousBuild });
          await launch(target, job, randomBytes(32).toString("hex"), true);
          await until(async () => (await health(job.origin))?.sourceCommit === job.previousBuild, READY_TRIES);
          recovered = true;
        } catch { /* 모르는 프로세스나 파일을 강제 종료·삭제하지 않는다. */ }
      }
      if (!moved && stoppedOld) {
        try {
          p.checkExe(target, job.previousHash);
          await launch(target, job, randomBytes(32).toString("hex"), true);
          await until(async () => (await health(job.origin))?.sourceCommit === job.previousBuild, READY_TRIES);
          recovered = true;
        } catch { recovered = false; }
      }
      record("error", recovered
        ? "업데이트를 적용하지 못해 기존 버전을 유지·복구했습니다. 기존 자료는 그대로입니다. 작업을 확인한 뒤 다시 시도해 주세요."
        : "자동 복구를 마치지 못했습니다. 기존 실행 파일은 업데이트 폴더에 보존했습니다. 기존 DB·사진은 변경하지 않았습니다.");
      p.writeJson(path.join(job.folder, "failure.json"), { message: error instanceof Error ? error.message : "적용 오류", recovered });
    }
  }, () => record("error", "업데이트 진행 창으로 연결하지 못해 기존 버전을 그대로 유지했습니다. 다시 시도해 주세요."));
  p.writeJson(path.join(job.folder, "helper-ready.json"), { url: window.url });
}
module.exports = { applyJob, health };

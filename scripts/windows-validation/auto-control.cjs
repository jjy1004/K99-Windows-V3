const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { randomBytes, timingSafeEqual } = require("node:crypto");
const p = require("./auto-paths.cjs");
function createAutoController({ profileRoot, manifest, stop, origin = "http://127.0.0.1:47993", fixture = false }) {
  const root = p.ownRoot();
  if (p.inside(root, profileRoot) || path.resolve(profileRoot) === root || p.inside(profileRoot, root))
    throw Error("프로그램과 업무 자료 경로가 분리되지 않아 업데이트를 중단했습니다.");
  const control = process.env.K99_AUTO_CONTROL_TOKEN || randomBytes(32).toString("hex");
  delete process.env.K99_AUTO_CONTROL_TOKEN;
  let active = 0, stopping = false, prepared = false, preparedFolder;
  const installer = require("./installer-handoff.cjs").createInstallerHandoff({ root, control, origin, manifest });
  const controller = {
    downloadFolder: () => p.stage(root),
    receipt: () => {
      const file = path.join(root, "update-result.json");
      if (!fs.existsSync(file)) return null;
      const record = p.readJson(file);
      return (record.state === "complete" && record.buildId === manifest.sourceCommit)
        || (record.state === "error" && record.previousBuild === manifest.sourceCommit) ? record : null;
    },
    middleware(req, res, next) {
      if (req.url === "/__k99_installer/request" && (prepared || stopping)) { res.statusCode = 409; res.end("다른 프로그램 교체 작업이 진행 중입니다."); return; }
      if (installer.handle(req, res)) return;
      if (req.url === "/__k99_auto_update/shutdown" && req.method === "POST") {
        const received = String(req.headers["x-k99-update-control"] || "");
        if (!/^[a-f0-9]{64}$/.test(received) || received.length !== control.length || !timingSafeEqual(Buffer.from(received), Buffer.from(control))) { res.statusCode = 403; res.end(); return; }
        if (active || stopping) { res.statusCode = 409; res.end("작업이 진행 중이어서 종료하지 않았습니다."); return; }
        if (req.headers["x-k99-installer-stop"] === "1" && !installer.canStop()) { res.statusCode = 409; res.end("열린 화면의 미저장·저장 상태를 확인하고 있습니다."); return; }
        stopping = true; res.statusCode = 202;
        const beginStop = () => {
          setTimeout(async () => {
            try { await stop(); process.exit(0); }
            catch { stopping = false; /* 강제 종료하지 않는다. 도우미는 기존 파일을 교체하지 않고 중단한다. */ }
          }, 80);
        };
        res.once("finish", beginStop);
        res.end();
        return;
      }
      const mutating = !["GET", "HEAD", "OPTIONS"].includes(req.method)
        && !String(req.url).startsWith("/api/local/update/")
        && !String(req.url).startsWith("/api/local/ime/");
      if (stopping && mutating) { res.statusCode = 503; res.end("업데이트를 위해 프로그램을 안전하게 종료하고 있습니다."); return; }
      if (mutating) {
        active++;
        let done = false;
        const release = () => { if (!done) { done = true; active--; } };
        res.once("finish", release); res.once("close", release);
      }
      next();
    },
    async prepare(file, feed) {
      if (prepared && controller.receipt()?.state === "error" && controller.receipt()?.folder === preparedFolder) prepared = false;
      if (prepared || stopping) throw Error("다른 업데이트가 진행 중입니다.");
      prepared = true;
      try {
        const folder = path.dirname(file); p.stagePath(root, folder); preparedFolder = folder;
        if (path.basename(file) !== "candidate.exe") throw Error("업데이트 실행 파일의 이름이 다릅니다.");
        p.checkExe(file, feed.sha256);
        const current = path.join(root, p.EXE);
        if (path.resolve(process.execPath).toLowerCase() !== current.toLowerCase())
          throw Error("고정 설치 경로에서 실행한 프로그램만 자동 업데이트할 수 있습니다.");
        p.writeJson(path.join(root, "update-result.json"), { state: "preparing", buildId: feed.buildId,
          previousBuild: manifest.sourceCommit, folder });
        const helper = path.join(folder, "helper.exe");
        fs.copyFileSync(current, helper, fs.constants.COPYFILE_EXCL);
        const job = { product: p.PRODUCT, root, folder, pid: process.pid, control, origin,
          previousHash: p.hash(current), previousBuild: manifest.sourceCommit, previousVersion: manifest.version,
          expected: feed, fixture: fixture && !!p.fixtureRoot(), createdAt: new Date().toISOString() };
        const jobFile = path.join(folder, "job.json");
        fs.writeFileSync(jobFile, JSON.stringify(job), { flag: "wx", mode: 0o600 });
        const child = spawn(helper, ["--k99-apply-update", jobFile], { cwd: folder, detached: true, windowsHide: true, stdio: "ignore" });
        let failure; child.once("error", error => { failure = error; }); child.unref();
        for (let i = 0; i < 200; i++) {
          if (failure) throw failure;
          const readyFile = path.join(folder, "helper-ready.json");
          if (fs.existsSync(readyFile)) {
            const ready = p.readJson(readyFile), url = new URL(ready.url);
            if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !/^\d+$/.test(url.port)
              || !/^\/update\/[a-f0-9]{64}$/.test(url.pathname)) throw Error("업데이트 진행 창의 주소가 올바르지 않습니다.");
            return { handoffUrl: ready.url };
          }
          await p.delay(100);
        }
        throw Error("업데이트 도우미를 시작하지 못했습니다. 기존 프로그램과 자료는 그대로 유지됩니다.");
      } catch (error) { prepared = false; throw error; }
    },
  };
  return controller;
}
module.exports = { createAutoController };

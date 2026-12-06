const fs = require("node:fs");
const path = require("node:path");
const { timingSafeEqual } = require("node:crypto");
const p = require("./auto-paths.cjs");
const CONTROL_FILE = "installer-control.json";
function createInstallerHandoff({ root, control, origin, manifest, clock = Date.now }) {
  const views = new Map();
  let requestedUntil = 0, unknownView = false, requestEpoch = 0;
  p.writeJson(path.join(root, CONTROL_FILE), { product: p.PRODUCT, protocol: 1, pid: process.pid,
    origin, buildId: manifest.sourceCommit, control });
  function authorized(req) {
    const received = String(req.headers["x-k99-update-control"] || "");
    return /^[a-f0-9]{64}$/.test(received) && received.length === control.length
      && timingSafeEqual(Buffer.from(received), Buffer.from(control));
  }
  function reply(res, status, value) {
    res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(value));
  }
  return {
    handle(req, res) {
      const url = new URL(req.url, origin);
      if (url.pathname === "/__k99_installer/request" && req.method === "POST") {
        if (!authorized(req)) { reply(res, 403, { error: "설치 종료 권한이 없습니다." }); return true; }
        requestEpoch++; requestedUntil = clock() + 10000; reply(res, 202, { pending: true }); return true;
      }
      if (url.pathname === "/__k99_installer/cancel" && req.method === "POST") {
        if (!authorized(req)) { reply(res, 403, { error: "설치 종료 권한이 없습니다." }); return true; }
        requestedUntil = 0; reply(res, 200, { cancelled: true }); return true;
      }
      if (url.pathname !== "/__k99_installer/view" || req.method !== "GET") return false;
      const id = url.searchParams.get("id") || "", sequence = Number(url.searchParams.get("seq"));
      if (req.headers["x-k99-local-view"] !== "1" || (req.headers.origin && req.headers.origin !== origin)
        || !/^[a-f0-9-]{36}$/i.test(id) || !Number.isSafeInteger(sequence) || sequence < 1) {
        reply(res, 403, { error: "설치 화면 상태를 확인하지 못했습니다." }); return true;
      }
      for (const [key, value] of views) if (key !== id && value.closed) views.delete(key);
      if (!views.has(id) && views.size >= 100) {
        unknownView = true;
        reply(res, 409, { error: "열린 화면이 너무 많아 안전 종료를 보류했습니다." }); return true;
      }
      const requested = requestedUntil > clock();
      if (sequence > (views.get(id)?.sequence ?? 0)) {
        const previous = views.get(id), at = clock(), busy = url.searchParams.get("busy") !== "0";
        const frozen = requested && url.searchParams.get("frozen") === "1";
        const frozenSince = frozen && !busy && previous?.frozen && !previous.busy && previous.epoch === requestEpoch
          ? previous.frozenSince : at;
        views.set(id, { sequence, at, busy, frozen, frozenSince, epoch: requestEpoch,
          closed: url.searchParams.get("alive") === "0" });
      }
      reply(res, 200, { requested }); return true;
    },
    canStop() {
      return !unknownView && requestedUntil > clock() && views.size > 0
        && [...views.values()].every(v => v.closed || (!v.busy && v.frozen && v.epoch === requestEpoch
          && v.at - v.frozenSince >= 500 && clock() - v.at >= 0 && clock() - v.at < 3500));
    },
  };
}
async function stopForInstallation(root, health, { request = fetch, delay = p.delay,
  alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code !== "ESRCH"; } } } = {}) {
  const recordFile = path.join(root, CONTROL_FILE);
  if (!fs.existsSync(recordFile)) return false; // 구형 실행 파일은 강제 종료하지 않는다.
  const record = p.readJson(recordFile);
  if (record.product !== p.PRODUCT || record.protocol !== 1 || record.pid !== health?.pid
    || record.buildId !== health?.sourceCommit || record.origin !== "http://127.0.0.1:47993"
    || !/^[a-f0-9]{64}$/.test(record.control || "")) return false;
  const headers = { "X-K99-Update-Control": record.control, "X-K99-Installer-Stop": "1" };
  let stopped = false;
  try {
    const prepared = await request(record.origin + "/__k99_installer/request", { method: "POST", headers, signal: AbortSignal.timeout(1500) });
    if (prepared.status !== 202) return false;
    for (let i = 0; i < 16; i++) {
      await delay(300);
      const result = await request(record.origin + "/__k99_auto_update/shutdown", { method: "POST", headers, signal: AbortSignal.timeout(1500) });
      if (result.status === 202) { stopped = true; break; }
      if (result.status !== 409) return false;
    }
    if (!stopped) throw Error("미저장 입력·저장 중인 작업 또는 확인되지 않은 화면이 있어 자동 종료하지 않았습니다. 작업을 저장하고 기존 프로그램을 종료한 뒤 다시 설치해 주세요.");
    // 이미 시작한 인증 조회·촬영 전송의 정상 종료를 기다린다. 종료 신호 이후 새 작업은 받지 않는다.
    for (let i = 0; i < 200; i++) {
      await delay(150);
      if (alive(record.pid)) continue;
      let responding = false;
      try {
        const response = await request(record.origin + "/__k99_validation/health", { signal: AbortSignal.timeout(800) });
        responding = response.ok;
      } catch { /* 포트뿐 아니라 기존 실행 파일 프로세스의 종료까지 확인한다. */ }
      if (!responding) return true;
      throw Error("다른 프로그램 실행이 확인되어 설치를 보류했습니다. 기존 자료는 변경하지 않았습니다.");
    }
    throw Error("기존 프로그램의 안전한 종료를 아직 확인하지 못해 파일을 교체하지 않았습니다.");
  } finally {
    if (!stopped) await request(record.origin + "/__k99_installer/cancel", { method: "POST", headers, signal: AbortSignal.timeout(1000) }).catch(() => {});
  }
}
module.exports = { CONTROL_FILE, createInstallerHandoff, stopForInstallation };

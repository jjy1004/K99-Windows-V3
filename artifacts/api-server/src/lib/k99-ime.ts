import { spawn, type ChildProcess } from "node:child_process";
import readline from "node:readline";
import { WINDOWS_KOREAN_IME_WORKER_SCRIPT } from "./k99-ime-script";

export type LocalImeState = "switched" | "already-korean" | "local-required" | "unavailable";
export interface LocalImeResult {
  state: LocalImeState;
  message: string;
}

interface WorkerHandle {
  child: ChildProcess;
  ready: Promise<boolean>;
  send: () => Promise<string>;
  dispose: () => void;
}

let worker: WorkerHandle | null = null;
let inFlight: Promise<LocalImeResult> | null = null;

function createWindowsImeWorker(): WorkerHandle {
  const encoded = Buffer.from(WINDOWS_KOREAN_IME_WORKER_SCRIPT, "utf16le").toString("base64");
  const child = spawn("powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded,
  ], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  child.unref();

  const rl = readline.createInterface({ input: child.stdout });
  const waiters: Array<(line: string) => void> = [];
  let closed = false;
  let resolveReady!: (ok: boolean) => void;
  const ready = new Promise<boolean>(resolve => { resolveReady = resolve; });
  let readyDone = false;

  const finishAll = (val: string) => {
    closed = true;
    if (!readyDone) { readyDone = true; resolveReady(false); }
    while (waiters.length) waiters.shift()!(val);
    if (worker?.child === child) worker = null;
  };

  rl.on("line", raw => {
    const line = raw.trim();
    if (!readyDone && line === "READY") {
      readyDone = true;
      resolveReady(true);
      return;
    }
    const next = waiters.shift();
    if (next) next(line);
  });
  child.once("exit", () => finishAll("closed"));
  child.once("error", () => finishAll("error"));

  const readyTimer = setTimeout(() => {
    if (!readyDone) {
      readyDone = true;
      resolveReady(false);
    }
  }, 10000);
  readyTimer.unref();

  const send = () => new Promise<string>(resolve => {
    if (closed || !child.stdin.writable) { resolve("closed"); return; }
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; resolve("timeout"); }
    }, 1000);
    timer.unref();
    waiters.push(line => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(line);
      }
    });
    try {
      child.stdin.write("korean\n");
    } catch {
      if (!settled) { settled = true; clearTimeout(timer); resolve("error"); }
    }
  });

  const dispose = () => {
    clearTimeout(readyTimer);
    try { child.stdin.end("quit\n"); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
    rl.close();
  };

  return { child, ready, send, dispose };
}

export function disposeLocalImeWorker() {
  if (worker) {
    const current = worker;
    worker = null;
    current.dispose();
  }
}

/** Windows 매장 PC의 현재 활성 브라우저 창 IME를 토글 없이 한글 모드로 고정한다. */
export async function ensureWindowsKoreanIme(): Promise<LocalImeResult> {
  if (process.platform !== "win32") {
    return { state: "local-required", message: "Windows 매장 PC 실행 환경에서만 OS 한글 입력기 전환을 지원합니다." };
  }
  if (inFlight) return inFlight;
  inFlight = (async (): Promise<LocalImeResult> => {
    try {
      if (!worker) worker = createWindowsImeWorker();
      const ok = await worker.ready;
      if (!ok || !worker) {
        disposeLocalImeWorker();
        return { state: "unavailable", message: "Windows 한글 입력기 제어 워커를 준비하지 못했습니다." };
      }
      const code = await worker.send();
      if (code === "switched") return { state: "switched", message: "Windows 입력기를 한글 모드로 전환했습니다." };
      if (code === "already-korean") return { state: "already-korean", message: "이미 한글 입력 모드입니다." };
      if (code === "closed" || code === "error") disposeLocalImeWorker();
      return { state: "unavailable", message: `Windows 입력기 상태를 전환하지 못했습니다 (${code}).` };
    } catch {
      disposeLocalImeWorker();
      return { state: "unavailable", message: "Windows 입력기 전환 중 오류가 발생했습니다." };
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

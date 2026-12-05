import assert from "node:assert/strict";
import { createIriunEnsurer, IRIUN_SCRIPT } from "./k99-iriun";

let calls = 0;
const cloud = createIriunEnsurer("linux", async () => { calls++; throw new Error(); });
assert.equal((await cloud()).state, "local-required");
assert.equal(calls, 0);
for (const state of ["started", "running"] as const) {
  const result = await createIriunEnsurer("win32", async () => JSON.stringify({ state, positioned: true }))();
  assert.equal(result.state, state);
  assert.equal(result.positioned, true);
  assert.ok(result.message.includes("최소화"));
}
const noWindow = await createIriunEnsurer("win32", async () => '{"state":"running","positioned":false}')();
assert.ok(noWindow.message.includes("확인하지 못했습니다"));
assert.equal((await createIriunEnsurer("win32", async () => '{"state":"not-installed"}')()).state, "not-installed");
assert.ok((await createIriunEnsurer("win32", async () => '{"state":"failed","reason":"no-session"}')()).message.includes("로그인 세션"));
for (const response of ["bad json", '{"state":"unknown"}']) {
  assert.equal((await createIriunEnsurer("win32", async () => response)()).state, "failed");
}
assert.equal((await createIriunEnsurer("win32", async () => { throw new Error("차단"); })()).state, "failed");
let finish!: (value: string) => void;
const once = createIriunEnsurer("win32", () => { calls++; return new Promise<string>(resolve => { finish = resolve; }); });
const first = once(); const second = once();
assert.equal(first, second);
assert.equal(calls, 1);
finish('{"state":"running","positioned":false}');
await Promise.all([first, second]);
assert.ok(IRIUN_SCRIPT.includes("-WindowStyle Minimized"));
assert.ok(IRIUN_SCRIPT.includes("SetWindowPos") && IRIUN_SCRIPT.includes("IsIconic"));
assert.ok(!IRIUN_SCRIPT.includes("Stop-Process"));
console.log("Iriun 로컬/클라우드·실행 중/실행 요청·미설치·세션/권한 실패·중복 요청 합치기 검사 통과. 실제 Windows 프로세스·창 제어는 미검증.");

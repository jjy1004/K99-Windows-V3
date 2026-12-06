const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { createInstallerHandoff, stopForInstallation } = require("./installer-handoff.cjs");
const base = fs.mkdtempSync(path.join(os.tmpdir(), "k99-installer-handoff-"));
(async () => {
  const control = randomBytes(32).toString("hex"), origin = "http://127.0.0.1:47993", manifest = { sourceCommit: "격리-검사" };
  let now = 1000;
  const gate = createInstallerHandoff({ root: base, control, origin, manifest, clock: () => now });
  const checks = [];
  function call(url, headers = {}, method = "GET") {
    const res = { statusCode: 200, setHeader() {}, end(s) { this.value = JSON.parse(s); } };
    assert.equal(gate.handle({ url, headers, method }, res), true); return res;
  }
  const privileged = { "x-k99-update-control": control };
  let sequence = 0;
  const view = (busy, frozen = false, alive = true, id = "00000000-0000-4000-8000-000000000001", seq = ++sequence) =>
    call(`/__k99_installer/view?id=${id}&seq=${seq}&busy=${+busy}&frozen=${+frozen}&alive=${+alive}`, { "x-k99-local-view": "1" });
  assert.equal(gate.canStop(), false); checks.push("열린 화면 상태가 불명확하면 종료 금지");
  assert.equal(call("/__k99_installer/request", {}, "POST").statusCode, 403); checks.push("설치 제어 권한 없는 종료 요청 거부");
  call("/__k99_installer/request", privileged, "POST");
  view(false); assert.equal(gate.canStop(), false); checks.push("화면 입력 잠금 확인 전에는 종료 금지");
  view(true, true); assert.equal(gate.canStop(), false); checks.push("미저장 입력·진행 중 작업이 있으면 종료 금지");
  view(false, true); assert.equal(gate.canStop(), false);
  now += 600; view(false, true); assert.equal(gate.canStop(), true);
  checks.push("입력 잠금 뒤 서로 다른 두 시점의 작업 없음 확인 후 안전 종료 허용");
  view(true, true); view(false, true, true, undefined, sequence - 1);
  assert.equal(gate.canStop(), false); checks.push("늦게 도착한 이전 응답으로 미저장 상태를 덮어쓰지 않음");
  view(false, true); now += 3501; assert.equal(gate.canStop(), false); checks.push("오래된 화면 응답은 종료 승인으로 사용하지 않음");
  now += 1000; view(false, true);
  view(true, false, true, "00000000-0000-4000-8000-000000000002");
  assert.equal(gate.canStop(), false); checks.push("여러 창 중 하나라도 작업 중이면 전체 종료 보류");
  call("/__k99_installer/cancel", privileged, "POST");
  assert.equal(view(false).value.requested, false); checks.push("설치 취소·중단 후 입력 잠금 해제 신호");
  assert.equal(call("/__k99_installer/view?id=00000000-0000-4000-8000-000000000003&seq=1", { "x-k99-local-view": "1", origin: "https://foreign.example.invalid" }).statusCode, 403);
  checks.push("다른 사이트에서 화면 안전 상태 위조 차단");
  for (let n = 3; n < 150; n++)
    view(false, false, false, "00000000-0000-4000-8000-" + String(n).padStart(12, "0"));
  assert.equal(view(true, false, true, "00000000-0000-4000-8000-999999999999").statusCode, 200);
  call("/__k99_installer/request", privileged, "POST");
  assert.equal(gate.canStop(), false); checks.push("닫힌 창을 반복 사용해도 새 작업 창의 미저장 보호 유지");
  const health = { pid: process.pid, sourceCommit: manifest.sourceCommit };
  let stopCalls = 0, aliveChecks = 0;
  const result = await stopForInstallation(base, health, {
    delay: async () => {}, alive: () => ++aliveChecks < 3,
    request: async url => {
      if (url.endsWith("/request")) return { status: 202 };
      if (url.endsWith("/shutdown")) return { status: ++stopCalls < 2 ? 409 : 202 };
      if (url.endsWith("/health")) throw Error("격리된 종료 시뮬레이션");
      throw Error("예상하지 않은 요청");
    },
  });
  assert.equal(result, true); assert.equal(aliveChecks, 3);
  checks.push("포트 종료뿐 아니라 실행 프로세스 해제까지 기다린 뒤 파일 교체 허용");
  let cancelled = false;
  await assert.rejects(stopForInstallation(base, health, { delay: async () => {}, request: async url => {
    if (url.endsWith("/request")) return { status: 202 };
    if (url.endsWith("/cancel")) { cancelled = true; return { status: 200 }; }
    return { status: 409 };
  } }), /미저장/); assert.equal(cancelled, true); checks.push("저장되지 않은 작업이 지속되면 설치 취소·기존 프로그램 유지");
  assert.equal(await stopForInstallation(base, { ...health, pid: -1 }), false); checks.push("다른 프로세스·오래된 제어 파일로 종료하지 않음");
  fs.unlinkSync(path.join(base, "installer-control.json"));
  assert.equal(await stopForInstallation(base, health), false); checks.push("안전 종료를 지원하지 않는 구형 실행 파일 강제 종료 금지");
  console.log(JSON.stringify({ passed: true, checks, forcedTermination: false, realDatabaseAccess: false, realWindowsExecution: false }, null, 2));
})().finally(() => fs.rmSync(base, { recursive: true, force: true })).catch(error => { console.error(error); process.exitCode = 1; });

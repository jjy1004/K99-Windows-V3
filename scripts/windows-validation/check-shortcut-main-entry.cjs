const fs = require("node:fs"), assert = require("node:assert/strict"), vm = require("node:vm");
const diagnostics = require("./startup-diagnostics.cjs");
const { startShortcutOnEntry } = require("./shortcut-on-entry.cjs");
const source = fs.readFileSync(require.resolve("./bootstrap.cjs"), "utf8");
const end = source.lastIndexOf("\nmain().catch(");
assert.ok(end > 0);
async function check(manifest, args, expected) {
  const messages = [], events = [];
  const processStub = { argv: ["app", "app", ...args], platform: "win32", execPath: "C:\\점주\\새 폴더\\K99-V3-Verification.exe", env: {} };
  let calls = 0, completed = false;
  const d = { stage: s => messages.push(s), describe: diagnostics.describe, ready: () => {} };
  const context = { process: processStub, Buffer, console,
    require: name => {
      if (name === "./startup-diagnostics.cjs") return { install: () => d };
      if (name === "./shortcut-on-entry.cjs") return { startShortcutOnEntry: config => startShortcutOnEntry({
        ...config, args, platform: "win32", schedule: (_asset, logger) => {
          calls++; events.push("생성 호출");
          return new Promise(resolve => setImmediate(() => {
            logger.stage("바탕화면 바로가기 생성 성공: C:\\점주\\OneDrive\\바탕화면\\K99 스마트 접수 V3.lnk");
            completed = true; resolve();
          }));
        } }) };
      if (name === "node:sea") return { isSea: () => true, getAsset: () => JSON.stringify(manifest) };
      if (name === "./windows-launcher.cjs") return { handleGuiLaunch: () => { events.push("GUI 부모 분리"); return true; } };
      if (name.startsWith("./")) return {};
      return require(name);
    } };
  vm.runInNewContext(source.slice(0, end) + "\nglobalThis.mainResult = main();", context);
  await context.mainResult;
  assert.equal(calls, expected);
  if (expected) {
    assert.equal(events[0], "생성 호출", "GUI 분리보다 먼저 실제 main 함수가 호출해야 합니다.");
    assert.equal(completed, true, "GUI 부모는 생성 결과가 기록되기 전에 종료하면 안 됩니다.");
    assert.ok(messages.findIndex(s => s.startsWith("바로가기 생성 함수 호출:")) < messages.indexOf("내장 실행 환경 확인"));
    assert.equal(messages.filter(s => s.includes("바로가기 생성 성공:")).length, 1);
    assert.ok(messages.some(s => s.includes("OneDrive\\바탕화면\\K99 스마트 접수 V3.lnk")));
  } else assert.ok(messages.some(s => s.startsWith("바로가기 자동 생성 제외:")));
}
async function run() {
  // 배포 플래그가 빠지거나 false여도 보통 더블클릭 진입에서는 실제 호출한다.
  await check({ version: "3.2.0" }, [], 1);
  await check({ version: "3.2.0", portable: false, automaticDesktopShortcut: false }, [], 1);
  await check({ version: "3.2.0", portable: true, automaticDesktopShortcut: true }, [], 1);
  await check({ version: "3.2.0" }, ["--k99-background-server"], 0);
  await check({ version: "3.2.0" }, ["--k99-startup-diagnostics-check"], 0);
  for (const asynchronous of [false, true]) {
    const lines = [];
    await startShortcutOnEntry({ platform: "win32", args: [], getAsset: () => {},
      diagnostics: { stage: s => lines.push(s), describe: diagnostics.describe },
      schedule: () => { const error = Error("권한 거부\n두 번째 줄"); if (asynchronous) return Promise.reject(error); throw error; } });
    assert.equal(lines.filter(s => s.includes("생성 실패:")).length, 1);
    assert.ok(lines.every(s => !/[\r\n]/.test(s)));
  }
  console.log("통과: 실제 main 함수 진입→GUI 분리 이전 호출·배포 플래그 무관·부모 종료 전 결과 기록·중복 실행 방지·동기/비동기 실패 한 줄 처리. 업무 서버·DB 접근 없음.");
}
run().catch(e => { console.error(e); process.exitCode = 1; });

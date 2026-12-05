import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";

const spawns = [], writes = [], timers = [];
const executable = "C:\\검정판 새 폴더\\K99-V3-Verification.exe";
const processMock = { platform: "win32", execPath: executable, argv: ["프로그램"], env: {},
  cwd: () => "다른 작업 폴더", pid: 123, exit: () => { throw Error("검사 중 강제 종료 금지"); } };
const moduleMock = { exports: {} };
vm.runInNewContext(fs.readFileSync("scripts/windows-validation/windows-launcher.cjs", "utf8"), {
  module: moduleMock, Buffer, process: processMock,
  require: name => {
    if (name === "node:path") return path.win32;
    if (name === "node:fs") return { writeFileSync: (...args) => writes.push(args) };
    if (name === "node:child_process") return { spawn: (...args) => {
      spawns.push(args); return { on() {}, unref() {} };
    } };
    throw Error("업무 모듈 접근 금지: " + name);
  },
  setTimeout: (...args) => timers.push(args),
});
const launcher = moduleMock.exports;
assert.equal(launcher.handleGuiLaunch([]), true);
assert.equal(spawns[0][0], executable);
assert.deepEqual([...spawns[0][1]], ["--k99-background-server"]);
assert.equal(spawns[0][2].cwd, path.win32.dirname(executable));
assert.equal(spawns[0][2].windowsHide, true);
assert.equal(spawns[0][2].stdio, "ignore");
assert.equal(spawns[0][2].detached, true);
assert.equal(launcher.handleGuiLaunch(["--k99-background-server"]), false);
assert.equal(launcher.handleGuiLaunch(["--smoke"]), false);
assert.equal(launcher.handleGuiLaunch(["--k99-background-server", "--verify-launcher"]), true);
assert.equal(writes.length, 1);
assert.equal(writes[0][0], path.win32.join(path.win32.dirname(executable), "launcher-check.json"));
assert.equal(JSON.parse(writes[0][1]).databaseOpened, false);
assert.equal(timers.length, 1);
launcher.notify("실행 오류 ' 확인");
assert.equal(spawns[1][2].windowsHide, true);
assert.equal(spawns[1][2].stdio, "ignore");
const script = Buffer.from(spawns[1][1].at(-1), "base64").toString("utf16le");
assert.ok(script.includes("실행 오류 '' 확인"));
assert.ok(script.includes("MessageBox"));
processMock.platform = "linux";
assert.equal(launcher.handleGuiLaunch([]), false);
console.log("통과: GUI 본체의 숨김 서버 실행·고정 작업 폴더·표준 출력 차단·숨김 오류 안내·DB 없는 검사 분기");

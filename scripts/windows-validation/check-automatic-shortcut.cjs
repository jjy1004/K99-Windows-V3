const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const { EventEmitter } = require("node:events"), { PassThrough } = require("node:stream");
const { scheduleAutomaticShortcut, createAutomaticShortcut } = require("./automatic-desktop-shortcut.cjs");
const diagnostics = require("./startup-diagnostics.cjs");
const root = path.resolve("generated-artifacts/automatic-shortcut/unit-fixtures");
const nativeRoot = process.env.K99_SHORTCUT_BUILD_DIR || "generated-artifacts/automatic-shortcut";
fs.mkdirSync(root, { recursive: true });
function asset(name) {
  if (name === "desktop-shortcut-native") return fs.readFileSync(path.join(nativeRoot, "native-shortcut.exe"));
  if (name === "desktop-shortcut-icon") return fs.readFileSync("artifacts/k99-v3/public/icons/setakbaksa.ico");
  throw Error("검사에서 허용하지 않은 자산");
}
function mockSpawner(outcome, captures) {
  return (exe, args, options) => {
    captures.push({ exe, args, options });
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => { child.emit("close", 1, "SIGTERM"); };
    if (outcome !== "timeout") setImmediate(() => {
      if (outcome === "error") child.emit("error", Error("권한 거부\n두 번째 줄"));
      else {
        child.stdout.end(outcome === "ok" ? "K99_SHORTCUT_PATH=C:\\Users\\점주\\OneDrive\\바탕화면\\K99 스마트 접수 V3.lnk\n"
          : "Windows 바탕화면 쓰기 거부 (0x80070005)");
        child.emit("close", outcome === "ok" || outcome === "empty" ? 0 : 1, null);
      }
    });
    return child;
  };
}
async function main() {
  const calls = [], lines = [], options = { executable: path.join(root, "한글 새 폴더", "K99-V3-Verification.exe"),
    localAppData: root, spawn: mockSpawner("ok", calls) };
  const promise = scheduleAutomaticShortcut(asset, { stage: s => lines.push(s), describe: diagnostics.describe }, options);
  assert.equal(calls.length, 1, "업무 코드 추출 전에 즉시 시작 요청해야 합니다.");
  assert.equal(lines.length, 0, "완료를 기다려 업무 시작을 막지 않습니다.");
  await promise;
  assert.equal(lines.length, 1); assert.ok(lines[0].includes("성공") && lines[0].includes("OneDrive\\바탕화면\\K99 스마트 접수 V3.lnk"));
  assert.equal(calls[0].options.windowsHide, true);
  assert.equal(calls[0].args[calls[0].args.indexOf("--target") + 1], options.executable);
  assert.equal(calls[0].options.cwd, path.dirname(options.executable));
  assert.ok(calls[0].exe.endsWith("K99-Shortcut.exe"));
  assert.ok(!/powershell|cmd\.exe|\.ps1|wscript|cscript/i.test(calls[0].exe + calls[0].args.join(" ")));
  const second = [], moved = path.join(root, "이동한 폴더", "K99-V3-Verification.exe");
  await createAutomaticShortcut(asset, { ...options, executable: moved, spawn: mockSpawner("ok", second) });
  assert.equal(second[0].args[1], moved);
  for (const outcome of ["failure", "error", "timeout", "empty"]) {
    const failures = [], observed = [];
    let mainScreenContinues = false;
    const task = scheduleAutomaticShortcut(asset, { stage: s => failures.push(s), describe: diagnostics.describe },
      { ...options, spawn: mockSpawner(outcome, observed), timeout: 25 });
    mainScreenContinues = true;
    await task;
    assert.equal(mainScreenContinues, true);
    assert.equal(failures.length, 1);
    assert.ok(failures[0].includes("실패")); assert.ok(!/[\r\n]/.test(failures[0]));
  }
  const missing = [];
  await scheduleAutomaticShortcut(() => { throw Error("내부 도우미 읽기 실패"); },
    { stage: s => missing.push(s), describe: diagnostics.describe }, options);
  assert.equal(missing.length, 1);
  const c = fs.readFileSync("scripts/windows-validation/native-desktop-shortcut.c", "utf8");
  for (const s of ["SHGetKnownFolderPath(&FOLDERID_Desktop", "IShellLinkW_SetPath(link, target)",
    "IShellLinkW_SetWorkingDirectory(link, folder)", "IShellLinkW_SetIconLocation(link, icon, 0)",
    "MOVEFILE_REPLACE_EXISTING", 'L"%ls\\\\K99 스마트 접수 V3.lnk"', "SET(verify(file, target, folder, icon))"])
    assert.ok(c.includes(s), s);
  const b = fs.readFileSync(path.join(nativeRoot, "native-shortcut.exe")), pe = b.readUInt32LE(60);
  assert.equal(b.readUInt16LE(pe + 4), 0x8664); assert.equal(b.readUInt16LE(pe + 24 + 68), 2);
  for (const name of ["SHGetKnownFolderPath", "CoCreateInstance", "MoveFileExW", "GetCommandLineW"])
    assert.ok(b.includes(Buffer.from(name)));
  // 도우미는 Windows 기본 DLL만 사용한다. 외부 런타임·스크립트 호스트는 없다.
  const count = b.readUInt16LE(pe + 6), optional = b.readUInt16LE(pe + 20), sections = pe + 24 + optional;
  function rva(value) {
    for (let i = 0; i < count; i++) {
      const p = sections + i * 40, virtual = b.readUInt32LE(p + 12), size = Math.max(b.readUInt32LE(p + 8), b.readUInt32LE(p + 16));
      if (value >= virtual && value < virtual + size) return b.readUInt32LE(p + 20) + value - virtual;
    }
    throw Error("PE 주소 검사 실패");
  }
  let table = rva(b.readUInt32LE(pe + 24 + 112 + 8));
  const dlls = [];
  for (; b.readUInt32LE(table + 12); table += 20) {
    const p = rva(b.readUInt32LE(table + 12)), name = b.subarray(p, b.indexOf(0, p)).toString("ascii");
    dlls.push(name);
    assert.match(name, /^(?:kernel32|msvcrt|ole32|shell32|user32|advapi32|ntdll)\.dll$/i);
  }
  fs.writeFileSync(path.join(nativeRoot, "unit-verification.json"),
    JSON.stringify({ passed: true, hiddenGuiHelper: true, nativeDlls: dlls, shellDesktopApiReferenced: true,
      noScriptHost: true, movedExecutablePassed: true, failuresLoggedOnceWithoutBlocking: true,
      storeDatabaseOpened: false, actualWindowsDesktopTested: false }, null, 2));
  console.log("통과: 즉시 비동기 요청·현재/이동 경로·숨김 GUI·한 줄 오류·실패 시 계속 실행·기본 DLL/API 검사. 실제 Windows 바탕화면 검사는 별도입니다.");
}
main().catch(e => { console.error(e); process.exitCode = 1; });

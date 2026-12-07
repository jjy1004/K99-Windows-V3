const fs = require("node:fs"), assert = require("node:assert/strict");
const file = "scripts/windows-validation/native-desktop-shortcut.c";
const source = fs.readFileSync(file, "utf8");
for (const token of ["SHCNF_PATHW | SHCNF_FLUSHNOWAIT", "SHCNE_UPDATEITEM : SHCNE_CREATE", "SHCNE_UPDATEDIR",
  "if (existed && SUCCEEDED(verify(file, target, folder, icon)))", "notify_desktop(file, desktop, TRUE);",
  "notify_desktop(file, desktop, existed);"]) assert.ok(source.includes(token), token);
assert.ok(source.indexOf("if (existed && SUCCEEDED(verify(") < source.indexOf("GetTempFileNameW("));
assert.ok(source.indexOf("SET(verify(file, target, folder, icon));") < source.indexOf("notify_desktop(file, desktop, existed);"));
assert.ok(!source.includes("SHCNE_ASSOCCHANGED") && !source.includes("Sleep("));
const binary = fs.readFileSync("generated-artifacts/shortcut-shell-refresh/native-shortcut.exe");
assert.ok(binary.includes(Buffer.from("SHChangeNotify")));
console.log("통과: 기존 정상 링크 재쓰기 생략·신규/갱신 후 검증 및 쉘 통지·폴더 통지·불필요한 대기 없음. 실제 Windows 표시 속도는 미측정입니다.");

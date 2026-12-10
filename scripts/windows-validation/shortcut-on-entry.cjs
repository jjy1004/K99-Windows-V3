const { scheduleAutomaticShortcut } = require("./automatic-desktop-shortcut.cjs");
function startShortcutOnEntry({ args = process.argv.slice(2), platform = process.platform,
  getAsset, diagnostics, executable, schedule = scheduleAutomaticShortcut }) {
  const internal = ["--k99-background-server", "--smoke", "--verify-launcher", "--k99-startup-diagnostics-check",
    "--k99-install-program", "--k99-apply-update", "--k99-fixture-server", "--k99-check-candidate", "--k99-shortcut-only"];
  const skipped = args.find(arg => internal.includes(arg));
  if (platform !== "win32" || skipped) {
    diagnostics.stage("바로가기 자동 생성 제외: " + (skipped || "Windows 이외의 진단 환경"));
    return Promise.resolve({ ok: true, skipped: true });
  }
  const targetExecutable = executable || process.execPath;
  // 일반 EXE의 메인 진입에서 호출한다. 배포 목록 플래그·서버 상태에 의존하지 않는다.
  diagnostics.stage("바로가기 생성 함수 호출: " + targetExecutable);
  function failed(error) {
    diagnostics.stage("바탕화면 바로가기 생성 실패: " + diagnostics.describe(error).replace(/\s+/g, " ").slice(0, 1500));
    return { ok: false };
  }
  try {
    return Promise.resolve(schedule(getAsset, diagnostics, executable ? { executable } : undefined))
      .then(result => (result && typeof result.ok === "boolean" ? result : { ok: true }))
      .catch(failed);
  }
  catch (error) {
    return Promise.resolve(failed(error));
  }
}
module.exports = { startShortcutOnEntry };

const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");

async function createAutomaticShortcut(getAsset, options = {}) {
  const executable = options.executable || process.execPath;
  const local = options.localAppData || process.env.LOCALAPPDATA;
  if (!local) throw Error("Windows 사용자 프로그램 폴더를 찾지 못했습니다.");
  const binary = Buffer.from(getAsset("desktop-shortcut-native"));
  const icon = Buffer.from(getAsset("desktop-shortcut-icon"));
  const id = createHash("sha256").update(binary).update(icon).digest("hex").slice(0, 24);
  let folder = local;
  // 데이터 프로필과 분리된 내부 도우미만 준비한다.
  for (const part of ["K99-Startup-Diagnostics", "shortcut-tools", id]) {
    folder = path.join(folder, part);
    if (!fs.existsSync(folder)) fs.mkdirSync(folder);
    const stat = fs.lstatSync(folder);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error("내부 바로가기 도우미 폴더가 안전하지 않습니다.");
  }
  function materialize(name, bytes) {
    const file = path.join(folder, name);
    if (fs.existsSync(file)) {
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink() || !stat.isFile()) throw Error("내부 바로가기 도우미 파일이 안전하지 않습니다.");
      if (fs.readFileSync(file).equals(bytes)) return file;
    }
    const temporary = file + "." + randomUUID() + ".tmp";
    fs.writeFileSync(temporary, bytes, { flag: "wx", mode: 0o600 });
    try {
      fs.renameSync(temporary, file);
    } catch (error) {
      try { fs.unlinkSync(temporary); } catch {}
      if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) throw error;
    }
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink() || !fs.readFileSync(file).equals(bytes))
      throw Error("내부 바로가기 도우미 파일이 원본과 다릅니다.");
    return file;
  }
  const native = materialize("K99-Shortcut.exe", binary), ico = materialize("세탁박사.ico", icon);
  const args = ["--target", executable, "--icon", ico];
  if (options.desktop) args.push("--desktop-directory", options.desktop);
  return new Promise((resolve, reject) => {
    const child = (options.spawn || spawn)(native, args, { cwd: path.dirname(executable), windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"] });
    let text = "", settled = false;
    const timer = setTimeout(() => {
      finish(Error("Windows 바로가기 저장 확인 시간 초과"));
      child.kill();
    }, options.timeout || 10000);
    function finish(error) {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (error) reject(error);
      else {
        const match = text.match(/^K99_SHORTCUT_PATH=(.+)$/m);
        if (!match) reject(Error("바로가기 저장 결과 경로를 확인하지 못했습니다."));
        else resolve({ ok: true, shortcutPath: match[1].trim(), output: text.trim() });
      }
    }
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding("utf8");
      stream?.on("data", textChunk => { if (text.length < 16000) text += textChunk; });
    }
    child.once("error", finish);
    child.once("close", (code, signal) => {
      if (code === 0) finish();
      else finish(Error((text.trim() || "Windows 바로가기 도우미 실패") + ` / 종료 코드 ${code}, 신호 ${signal || "없음"}`));
    });
  });
}
function scheduleAutomaticShortcut(getAsset, diagnostics, options = {}) {
  // 호출자는 기다리지 않는다. 실패는 오직 한 줄의 진단 기록으로 처리한다.
  return createAutomaticShortcut(getAsset, options).then(
    result => {
      diagnostics.stage("바탕화면 바로가기 생성 성공: " + result.shortcutPath.replace(/[\r\n]/g, " "));
      return { ok: true, shortcutPath: result.shortcutPath };
    },
    error => {
      diagnostics.stage("바탕화면 바로가기 자동 생성 실패: " +
        diagnostics.describe(error).replace(/\s+/g, " ").slice(0, 1500));
      return { ok: false };
    });
}
module.exports = { createAutomaticShortcut, scheduleAutomaticShortcut };

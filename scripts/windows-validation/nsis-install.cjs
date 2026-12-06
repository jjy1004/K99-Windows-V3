const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const p = require("./auto-paths.cjs");
const { installIfNeeded } = require("./auto-install.cjs");
const { ensureDesktopShortcut } = require("./desktop-shortcut.cjs");
const RECEIPT = "k99-install-result.ini";
const MARKER = "K99-Smart-Reception-NSIS";

function assertInstallerOrigin() {
  if (process.platform !== "win32" || process.arch !== "x64"
    || path.basename(process.execPath) !== "K99-setup-payload.exe")
    throw Error("V3 전용 설치 프로그램에서만 설치를 시작할 수 있습니다.");
  const folder = path.dirname(process.execPath);
  p.ancestry(folder);
  const actual = fs.realpathSync.native(folder);
  const temporary = [...new Set([os.tmpdir(), process.env.TMP, process.env.TEMP].filter(Boolean))]
    .filter(f => fs.existsSync(f)).map(f => fs.realpathSync.native(f));
  if (!temporary.some(parent => p.inside(parent, actual)))
    throw Error("임시 설치 경로를 확인하지 못했습니다.");
  const marker = path.join(folder, "k99-setup.marker");
  p.plain(marker);
  if (fs.readFileSync(marker, "utf8") !== MARKER)
    throw Error("정상 설치 파일 표시를 확인하지 못했습니다.");
}

/** 명시적인 NSIS 설치 때만 도움말을 갱신한다. 일반 실행·자동 업데이트 경로는 바꾸지 않는다. */
function syncBundledHelp(root, manifest, getAsset) {
  p.ownRoot(root);
  const folder = path.join(root, "도움말이미지");
  p.ancestry(folder);
  if (!fs.existsSync(folder)) fs.mkdirSync(folder);
  p.plain(folder, true);
  const retirement = JSON.parse(Buffer.from(getAsset("public/retired-installation.json")).toString("utf8"));
  if (retirement.format !== 1 || !Array.isArray(retirement.retired) || retirement.retired.length !== 8)
    throw Error("설치 도움말 교체 목록을 확인하지 못했습니다.");
  let backup;
  const preserve = file => {
    p.plain(file);
    if (!backup) { backup = path.join(p.stage(root), "previous-help"); fs.mkdirSync(backup); }
    fs.renameSync(file, path.join(backup, path.basename(file)));
  };
  const valid = name => typeof name === "string" && name.length < 240
    && !/[\\/:<>"|?*\u0000-\u001f]/.test(name) && !name.startsWith(".") && /\.png$/i.test(name);
  const retired = retirement.retired.map(item => {
    if (!valid(item.name) || !/^(?:0[123]_스마트_접수_시스템_설치\.png|07_0[1-5]_스마트_접수_시스템_설치(?:_[가-힣_]+)?\.png)$/i.test(item.name))
      throw Error("허용되지 않은 설치 도움말 교체 경로입니다.");
    return item.name;
  });
  const files = manifest.files.filter(f => f.path.startsWith("public/help/") && /\.png$/i.test(f.path));
  if (files.length < 39) throw Error("여섯 매뉴얼이 빠짐없이 포함되었는지 확인해 주세요.");
  if (!["04","05","06","07","08","09"].every(prefix => files.some(f => new RegExp("^public/help/" + prefix + "_\\d{2}_").test(f.path))))
    throw Error("여섯 매뉴얼의 각 항목을 모두 확인하지 못했습니다.");
  // 먼저 내장 파일을 모두 검증한다. 잘못된 묶음 때문에 기존 도움말을 먼저 치우지 않는다.
  const resources = files.map(item => {
    const name = item.path.slice("public/help/".length);
    if (!valid(name) || retired.includes(name)) throw Error("설치 도움말 파일 이름이 올바르지 않습니다.");
    const bytes = Buffer.from(getAsset(item.path));
    const hash = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
    if (hash !== item.sha256 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
      throw Error("내장 도움말의 지문이 달라 설치를 중단했습니다.");
    return { name, bytes };
  });
  for (const { name, bytes } of resources) {
    const file = path.join(folder, name);
    if (fs.existsSync(file)) {
      p.plain(file);
      if (fs.readFileSync(file).equals(bytes)) continue;
      preserve(file);
    }
    const temporary = path.join(folder, ".new-" + randomUUID());
    fs.writeFileSync(temporary, bytes, { flag: "wx" });
    fs.renameSync(temporary, file);
  }
  // 사용자 추가 PNG와 다른 파일은 건드리지 않는다. 지정된 옛 설치 안내만 보관 이동한다.
  for (const name of retired) {
    const file = path.join(folder, name);
    if (fs.existsSync(file)) preserve(file);
  }
  return { count: resources.length, backedUp: !!backup };
}

async function runInstallation({ manifest, getAsset, executable = process.execPath,
  install = installIfNeeded, shortcut = ensureDesktopShortcut, nativeShortcut = false }) {
  try {
    await install(manifest, getAsset, ["--k99-installer-sync"]);
    const root = p.installRoot(), target = path.join(root, p.EXE);
    p.ownRoot(root); p.checkExe(target, p.hash(executable));
    const help = syncBundledHelp(root, manifest, getAsset);
    if (!nativeShortcut) {
      const link = shortcut(root, getAsset, undefined, target);
      if (!link.ok) throw Error("설치는 완료했지만 바탕화면 바로가기를 확인하지 못했습니다. 바탕화면 쓰기 권한을 확인한 뒤 설치를 다시 실행해 주세요.");
    }
    return { ok: true, sha256: p.hash(target), helpImages: help.count,
      shortcutOwner: nativeShortcut ? "nsis" : "helper",
      message: nativeShortcut ? "프로그램 파일과 도움말을 확인했습니다. 설치기에서 바로가기를 만듭니다."
        : "설치가 완료되었습니다. K99 스마트 접수 V3를 시작합니다.", databaseOpened: false };
  } catch (error) {
    return { ok: false, sha256: "", message: /^[가-힣]/.test(error.message || "")
      ? String(error.message).replace(/[\r\n]/g, " ")
      : "설치를 마치지 못했습니다. 기존 프로그램을 완전히 종료하고 디스크 공간과 쓰기 권한을 확인한 뒤 다시 실행해 주세요. 기존 매장 자료는 변경하지 않았습니다.",
      databaseOpened: false };
  }
}
function writeReceipt(folder, result) {
  p.ancestry(folder);
  const file = path.join(folder, RECEIPT);
  if (fs.existsSync(file)) throw Error("새 설치 결과 경로가 이미 사용 중입니다.");
  const message = String(result.message).replace(/[\r\n]/g, " ");
  const temporary = file + ".new";
  fs.writeFileSync(temporary, Buffer.from("\uFEFF[result]\r\nok=" + (result.ok ? "1" : "0")
    + "\r\nsha256=" + result.sha256 + "\r\nshortcutOwner=" + (result.shortcutOwner || "")
    + "\r\nmessage=" + message + "\r\n", "utf16le"), { flag: "wx" });
  fs.renameSync(temporary, file);
}
module.exports = { assertInstallerOrigin, syncBundledHelp, runInstallation, writeReceipt, RECEIPT, MARKER };

const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const PRODUCT = "K99-Smart-Reception-Code";
const EXE = "K99-V3-Verification.exe";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function inside(root, file) {
  const rel = path.relative(path.resolve(root), path.resolve(file));
  return rel !== "" && !rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel);
}
function plain(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile()))
    throw Error("프로그램 경로에 연결 파일이 있어 안전을 위해 중단했습니다.");
}
function ancestry(file) {
  let current = path.resolve(file);
  while (current !== path.dirname(current)) {
    if (fs.existsSync(current)) {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink()) throw Error("프로그램 경로에 연결 폴더가 있어 중단했습니다.");
    }
    current = path.dirname(current);
  }
}
function fixtureRoot() {
  const supplied = process.env.K99_AUTO_FIXTURE_ROOT;
  if (!supplied) return null;
  const os = require("node:os");
  if (process.env.GITHUB_ACTIONS !== "true") throw Error("격리 검사 경로가 올바르지 않습니다.");
  ancestry(supplied);
  const root = fs.realpathSync.native(supplied);
  if (!inside(fs.realpathSync.native(os.tmpdir()), root)
    || !/^k99-auto-[a-f0-9]{32}$/.test(path.basename(root))) throw Error("격리 검사 경로가 올바르지 않습니다.");
  ancestry(root); plain(path.join(root, "fixture.marker"));
  return root;
}
function installRoot() {
  const fixture = fixtureRoot();
  if (fixture) return path.join(fixture, "program");
  if (!process.env.LOCALAPPDATA || !path.isAbsolute(process.env.LOCALAPPDATA))
    throw Error("Windows 프로그램 설치 경로를 확인하지 못했습니다.");
  ancestry(process.env.LOCALAPPDATA);
  return path.join(fs.realpathSync.native(process.env.LOCALAPPDATA), "Programs", "K99-Smart-Reception");
}
function ownRoot(root = installRoot(), create = false) {
  if (path.resolve(root).toLowerCase() !== path.resolve(installRoot()).toLowerCase())
    throw Error("지정된 프로그램 경로가 아니어서 중단했습니다.");
  ancestry(root);
  const marker = path.join(root, "program-owner.json");
  if (!fs.existsSync(root)) {
    if (!create) throw Error("프로그램 설치 표시를 찾지 못했습니다.");
    fs.mkdirSync(root, { recursive: true });
  }
  plain(root, true);
  if (!fs.existsSync(marker)) {
    if (!create || fs.readdirSync(root).length) throw Error("기존 자료가 있는 폴더에는 프로그램을 설치하지 않습니다.");
    fs.writeFileSync(marker, JSON.stringify({ product: PRODUCT, format: 1 }), { flag: "wx" });
  }
  plain(marker);
  if (JSON.parse(fs.readFileSync(marker, "utf8")).product !== PRODUCT) throw Error("프로그램 전용 폴더 표시가 다릅니다.");
  return root;
}
function stage(root) {
  ownRoot(root);
  const parent = path.join(root, "updates");
  if (!fs.existsSync(parent)) fs.mkdirSync(parent);
  plain(parent, true);
  const folder = path.join(parent, randomUUID());
  fs.mkdirSync(folder);
  return folder;
}
function stagePath(root, folder) {
  ownRoot(root); ancestry(folder); plain(folder, true);
  if (path.dirname(path.dirname(folder)) !== root || path.basename(path.dirname(folder)) !== "updates"
    || !/^[a-f0-9-]{36}$/.test(path.basename(folder))) throw Error("업데이트 전용 폴더가 아닙니다.");
}
const hash = file => { plain(file); return createHash("sha256").update(fs.readFileSync(file)).digest("hex"); };
function checkExe(file, expected) {
  plain(file);
  if (expected && hash(file) !== expected) throw Error("실행 파일의 지문이 달라 적용하지 않았습니다.");
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(64); fs.readSync(fd, head, 0, 64, 0);
    const offset = head.readUInt32LE(60), size = fs.fstatSync(fd).size;
    if (head.toString("ascii", 0, 2) !== "MZ" || offset < 64 || offset + 96 > size) throw Error("실행 파일 형식이 다릅니다.");
    const pe = Buffer.alloc(96); fs.readSync(fd, pe, 0, 96, offset);
    if (pe.readUInt32LE(0) !== 0x4550 || pe.readUInt16LE(4) !== 0x8664 || pe.readUInt16LE(24) !== 0x20b
      || pe.readUInt16LE(92) !== 2) throw Error("콘솔 없는 Windows x64 실행 파일이 아닙니다.");
  } finally { fs.closeSync(fd); }
}
function writeJson(file, value) {
  ancestry(path.dirname(file));
  if (fs.existsSync(file)) plain(file);
  const temporary = file + "." + randomUUID() + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value), { flag: "wx", mode: 0o600 });
  try { fs.renameSync(temporary, file); } catch (error) { fs.unlinkSync(temporary); throw error; }
}
function readJson(file) {
  plain(file);
  if (fs.statSync(file).size > 65536) throw Error("업데이트 정보의 크기가 올바르지 않습니다.");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
module.exports = { PRODUCT, EXE, delay, inside, plain, ancestry, fixtureRoot, installRoot, ownRoot, stage, stagePath, hash, checkExe, writeJson, readJson };

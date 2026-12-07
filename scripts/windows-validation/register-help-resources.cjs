const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const p = require("./auto-paths.cjs");
// 배포 PNG와 같은 외부 사본은 내장 도움말로 이어간다. 사용자가 바꾼 전용 도움말만 보존한다.
function preserveCustomHelp(sourceRoot, targetRoot, manifest) {
  const source = path.join(sourceRoot, "도움말이미지"), target = path.join(targetRoot, "도움말이미지");
  if (path.resolve(source) === path.resolve(target) || !fs.existsSync(source) || fs.existsSync(target)) return;
  p.plain(source, true);
  const files = fs.readdirSync(source).filter(n => /\.png$/i.test(n)).sort();
  if (files.length > 10000) throw Error("기존 도움말 파일 수를 확인해 주세요. 원본은 변경하지 않았습니다.");
  let total = 0;
  const records = files.map(name => {
    if (/^[.]|[\\/<>:"|?*\u0000-\u001f]/.test(name)) throw Error("기존 도움말 파일 이름을 확인해 주세요.");
    const file = path.join(source, name); p.plain(file);
    total += fs.statSync(file).size;
    if (total > 64 * 1024 * 1024) throw Error("기존 맞춤 도움말이 커 자동 등록을 보류했습니다. 원본은 그대로입니다.");
    return { name, file, sha256: p.hash(file) };
  });
  const bundled = (manifest.files ?? []).filter(f => /^public\/help\/[^/]+\.png$/i.test(f.path));
  if (records.length === bundled.length && records.every(f => bundled.some(b => b.path === "public/help/" + f.name && b.sha256 === f.sha256))) return;
  const staging = path.join(targetRoot, "help-import-" + randomUUID());
  fs.mkdirSync(staging);
  try {
    for (const file of records) {
      const copied = path.join(staging, file.name);
      fs.copyFileSync(file.file, copied, fs.constants.COPYFILE_EXCL);
      if (p.hash(copied) !== file.sha256) throw Error("기존 도움말이 변경되어 자동 등록을 보류했습니다. 원본은 그대로입니다.");
    }
    if (fs.existsSync(target)) throw Error("다른 실행에서 도움말을 준비하여 기존 폴더를 덮어쓰지 않았습니다.");
    fs.renameSync(staging, target); // 빈 외부 폴더도 포함하여 완성된 목록만 한 번에 반영한다.
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}
module.exports = { preserveCustomHelp };

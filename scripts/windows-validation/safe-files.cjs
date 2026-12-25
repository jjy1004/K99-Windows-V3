const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const application = "K99-Smart-Laundry-V3-Verification";
const markerName = ".k99-verification.json";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
function directory(dir) {
  if (fs.existsSync(dir)) {
    const stat = fs.lstatSync(dir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("검증 폴더가 실제 디렉터리가 아닙니다.");
  } else fs.mkdirSync(dir);
}
function writeOnce(file, bytes) {
  // 전원 차단·디스크 부족으로 남은 빈 파일은 다시 쓴다.
  if (fs.existsSync(file) && fs.lstatSync(file).isFile() && fs.lstatSync(file).size === 0 && bytes.length) fs.unlinkSync(file);
  if (fs.existsSync(file)) {
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink() || sha(fs.readFileSync(file)) !== sha(bytes))
      throw new Error("검증 실행 코드가 손상되었거나 다른 파일이 있습니다. 기존 데이터는 보존했습니다: " + file);
    return;
  }
  // 완성한 파일만 제 이름으로 보이게 하여 중간에 끊긴 사본이 남지 않도록 한다.
  const temporary = file + "." + randomUUID() + ".tmp";
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.renameSync(temporary, file); }
    catch (error) { if (!fs.existsSync(file) || sha(fs.readFileSync(file)) !== sha(bytes)) throw error; }
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function ensureProfile(root) {
  const marker = path.join(root, markerName);
  if (fs.existsSync(root)) {
    directory(root);
    if (!fs.existsSync(marker) && fs.readdirSync(root).length) throw new Error("검증 전용 표시가 없는 기존 폴더는 사용하지 않습니다.");
  } else { fs.mkdirSync(path.dirname(root), { recursive: true }); directory(root); }
  writeOnce(marker, JSON.stringify({ application, format: 1 }));
  writeOnce(path.join(root, "pnpm-workspace.yaml"), "packages: []\n");
}
function assetPath(root, relative) {
  // 새 도움말 폴더의 한글 PNG 이름만 추가 허용한다. 기존 실행 코드 경계는 유지한다.
  const helpResource = typeof relative === "string" && (relative === "public/help/도움말-넣는-방법.txt"
    || /^public\/help\/[^./\\<>:"|?*\u0000-\u001f][^/\\<>:"|?*\u0000-\u001f]*\.png$/i.test(relative));
  if (typeof relative !== "string" || (!/^(?:server\/[A-Za-z0-9_.-]+\.mjs|public\/[A-Za-z0-9_./-]+|NOTICE\.txt)$/.test(relative) && !helpResource)
    || (relative.startsWith("public/help/") && !helpResource)
    || relative.split("/").some(p => !p || p === "." || p === "..") || /\.(?:mp4|sqlite|db|exe|env|map)$/i.test(relative))
    throw new Error("허용하지 않는 실행 코드 경로입니다.");
  const target = path.resolve(root, ...relative.split("/"));
  if (!target.startsWith(path.resolve(root) + path.sep)) throw new Error("실행 코드 경로를 벗어났습니다.");
  return target;
}
function extract(root, manifest, getAsset) {
  if (manifest.format !== 1 || !/^[a-f0-9]{64}$/.test(manifest.payloadId)
    || !Array.isArray(manifest.files) || manifest.files.length < 2 || manifest.files.length > 10000
    || manifest.files.reduce((sum, f) => sum + f.bytes, 0) > 128 * 1024 * 1024)
    throw new Error("검증 실행 파일의 목록 또는 크기가 올바르지 않습니다.");
  const description = { sourceCommit: manifest.sourceCommit, nodeVersion: manifest.nodeVersion, files: manifest.files };
  if (sha(JSON.stringify(description)) !== manifest.payloadId) throw new Error("실행 파일 목록 지문이 일치하지 않습니다.");
  ensureProfile(root);
  const releases = path.join(root, "releases"); directory(releases);
  const release = path.join(releases, manifest.payloadId); directory(release);
  for (const f of manifest.files) {
    if (!Number.isSafeInteger(f.bytes) || f.bytes < 0 || !/^[a-f0-9]{64}$/.test(f.sha256))
      throw new Error("검증 실행 코드의 목록이 올바르지 않습니다.");
    const target = assetPath(release, f.path);
    const pieces = path.relative(release, path.dirname(target)).split(path.sep).filter(Boolean);
    let parent = release;
    for (const piece of pieces) { parent = path.join(parent, piece); directory(parent); }
    if (fs.existsSync(target)) {
      const stat = fs.lstatSync(target);
      const broken = "검증 실행 코드가 손상되었거나 다른 파일이 있습니다. 기존 데이터는 보존했습니다: " + target;
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(broken);
      // 캐시도 매번 지문을 확인하되 같은 내장 파일을 중복으로 읽거나 쓰지 않는다.
      if (stat.size === f.bytes && sha(fs.readFileSync(target)) === f.sha256) continue;
      // 내장 원본으로 다시 만들 수 있는 코드 사본만 이름을 바꿔 보관한다. 업무 자료는 이 폴더에 없다.
      try { fs.renameSync(target, target + ".damaged-" + Date.now()); }
      catch (error) { throw new Error(broken, { cause: error }); }
    }
    const bytes = Buffer.from(getAsset(f.path));
    if (bytes.length !== f.bytes || sha(bytes) !== f.sha256)
      throw new Error("검증 실행 코드의 크기 또는 지문이 일치하지 않습니다.");
    writeOnce(target, bytes);
  }
  return release;
}
module.exports = { application, sha, ensureProfile, assetPath, extract };

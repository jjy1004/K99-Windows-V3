import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { managedPackage } from "./managed-package.mjs";
import { execFileSync } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { collectHelpZipEntries } from "../../lib/k99-core/help-images.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
process.chdir(root);
const api = path.join(root, "artifacts/api-server");
const require = createRequire(path.join(api, "package.json"));
const { build } = require("esbuild");
const { inject } = require("postject");
const { zipSync } = require("fflate");
const { sha, assetPath } = createRequire(import.meta.url)("./safe-files.cjs");
const version = "24.22.3";
const workingVerification = process.argv.includes("--uncommitted-verification");
const baseCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const excludedSource = /^(?:\.agents\/|\.local\/|\.config\/|\.conversation\/|attached_assets\/|local-data\/|generated-artifacts\/)/;
function sourceSnapshot() {
  const args = workingVerification ? ["ls-files", "-z", "--cached", "--others", "--exclude-standard"] : ["ls-files", "-z"];
  const files = [...new Set(execFileSync("git", args, { encoding: "utf8" }).split("\0").filter(file => file && !excludedSource.test(file)))].sort();
  const digest = createHash("sha256");
  for (const file of files) {
    if (/(?:^|\/)\.env(?:\.|$)|\.(?:sqlite|db|mp4|exe|zip)$/i.test(file)) throw new Error("검정 소스에 업무·비밀 파일을 넣지 않습니다: " + file);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw new Error("소스 파일 유형/크기를 확인해 주세요: " + file);
    digest.update(file + "\0" + sha(fs.readFileSync(file)) + "\n");
  }
  return { files, sha256: digest.digest("hex") };
}
const snapshot = workingVerification ? sourceSnapshot() : null;
const buildLabel = baseCommit.slice(0, 8) + (snapshot ? "-working-" + snapshot.sha256.slice(0, 16) : "");
const output = path.join(root, "generated-artifacts/windows-validation", ...(snapshot ? ["working-" + snapshot.sha256.slice(0, 16)] : []));
const payload = path.join(output, "payload");
const release = path.join(output, "release");
const fuse = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";
if (process.versions.node !== version || process.arch !== "x64") throw new Error("빌드에는 Node.js " + version + " x64가 필요합니다.");
if (!workingVerification && execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim())
  throw new Error("빌드 전 소스 변경 사항을 커밋해 주세요. 원본과 일치하는 커밋으로만 빌드합니다.");
const commit = baseCommit + (snapshot ? "+working-" + snapshot.sha256 : "");
fs.mkdirSync(release, { recursive: true });
const run = (command, args, env = {}) => execFileSync(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: "inherit" });
run("pnpm", ["--filter", "@workspace/api-server", "run", "build"], { K99_VERIFICATION_BUILD: "1" });
if (workingVerification) fs.cpSync(path.join(root, "generated-artifacts/windows-validation/payload/server"), path.join(payload, "server"), { recursive: true });
run("pnpm", ["--filter", "@workspace/k99-v3", "run", "build"], { NODE_ENV: "production", PORT: "47993", BASE_PATH: "/" });
// 새로 만든 실행 코드/화면만 복사한다. 업무 DB·사진·영상·node_modules는 수집하지 않는다.
fs.rmSync(path.join(payload, "public"), { recursive: true, force: true });
fs.cpSync(path.join(root, "artifacts/k99-v3/dist/public"), path.join(payload, "public"), { recursive: true });
const updateBuiltAt = new Date().toISOString();
fs.writeFileSync(path.join(payload, "public", "update-build.json"), JSON.stringify({ buildId: commit, builtAt: updateBuiltAt }));
async function text(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error("공식 배포 자료 다운로드 실패: " + response.status);
  return response.text();
}
const sums = await text(`https://nodejs.org/dist/v${version}/SHASUMS256.txt`);
const expected = sums.split("\n").find(line => line.endsWith("  win-x64/node.exe"))?.split(/\s/)[0];
if (!expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error("공식 Windows 런타임 지문이 없습니다.");
const runtime = path.join(workingVerification ? path.dirname(output) : output, `node-v${version}-win-x64.exe`);
if (!fs.existsSync(runtime) || sha(fs.readFileSync(runtime)) !== expected) {
  const response = await fetch(`https://nodejs.org/dist/v${version}/win-x64/node.exe`, { signal: AbortSignal.timeout(180000) });
  if (!response.ok || !response.body) throw new Error("공식 Windows 런타임을 받지 못했습니다.");
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(runtime + ".part", { flags: "w" }));
  if (sha(fs.readFileSync(runtime + ".part")) !== expected) throw new Error("공식 Windows 런타임 지문이 다릅니다.");
  fs.renameSync(runtime + ".part", runtime);
}
const nodeLicense = await text(`https://raw.githubusercontent.com/nodejs/node/v${version}/LICENSE`);
// 설치된 오픈소스의 고지문만 수집한다. 패키지 코드와 사용자 파일은 넣지 않는다.
const notices = ["Node.js " + version + "\n" + nodeLicense];
const store = path.join(root, "node_modules/.pnpm");
for (const item of fs.readdirSync(store).sort()) {
  const modules = path.join(store, item, "node_modules");
  if (!fs.existsSync(modules) || !fs.statSync(modules).isDirectory()) continue;
  const packages = fs.readdirSync(modules).flatMap(name => name.startsWith("@")
    ? fs.readdirSync(path.join(modules, name)).map(child => path.join(modules, name, child)) : [path.join(modules, name)]);
  for (const pkg of packages) {
    if (fs.lstatSync(pkg).isSymbolicLink() || !fs.lstatSync(pkg).isDirectory()) continue;
    const metadata = path.join(pkg, "package.json");
    if (!fs.existsSync(metadata)) continue;
    const info = JSON.parse(fs.readFileSync(metadata, "utf8"));
    for (const name of fs.readdirSync(pkg).filter(name => /^(?:licen[sc]e|copying|notice)(?:\.|$)/i.test(name))) {
      const file = path.join(pkg, name), stat = fs.lstatSync(file);
      if (stat.isFile() && stat.size < 512000) notices.push(`\n\n${info.name} ${info.version} · ${name}\n${fs.readFileSync(file, "utf8")}`);
    }
  }
}
fs.writeFileSync(path.join(payload, "NOTICE.txt"), notices.join("\n"));
function walk(dir, prefix = "") {
  return fs.readdirSync(dir).sort().flatMap(name => {
    const absolute = path.join(dir, name), relative = prefix + name;
    if (fs.lstatSync(absolute).isSymbolicLink()) throw new Error("실행 코드에 연결 파일을 넣지 않습니다.");
    return fs.statSync(absolute).isDirectory() ? walk(absolute, relative + "/") : [relative];
  });
}
const files = walk(payload).map(relative => {
  const file = assetPath(payload, relative), bytes = fs.readFileSync(file);
  return { path: relative, bytes: bytes.length, sha256: sha(bytes) };
});
if (!files.some(file => file.path === "server/windows-validation.mjs")) throw new Error("검정판 서버 실행 코드가 누락되어 패키징을 중지합니다.");
if (files.reduce((n, f) => n + f.bytes, 0) > 64 * 1024 * 1024) throw new Error("실행 코드가 64MB를 초과했습니다. 영상 등 불필요한 파일을 확인해 주세요.");
const description = { sourceCommit: commit, nodeVersion: version, files };
const manifest = { format: 1, version: "3.1.0", ...description, payloadId: sha(JSON.stringify(description)) };
const manifestFile = path.join(output, "manifest.json");
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
const bootstrap = path.join(output, "bootstrap.cjs");
await build({ entryPoints: [path.join(root, "scripts/windows-validation/bootstrap.cjs")], outfile: bootstrap,
  bundle: true, platform: "node", format: "cjs", target: "node24", logLevel: "info" });
const blob = path.join(output, "sea-prep.blob");
const config = path.join(output, "sea-config.json");
const shortcutScript = path.join(output, "desktop-shortcut.ps1");
fs.writeFileSync(shortcutScript, "\uFEFF" + fs.readFileSync("scripts/windows-validation/create-desktop-shortcut.ps1", "utf8").replace(/^\uFEFF/, "").replace(/\r?\n/g, "\r\n"));
fs.writeFileSync(config, JSON.stringify({ main: bootstrap, output: blob, disableExperimentalSEAWarning: true,
  useCodeCache: false, useSnapshot: false, execArgvExtension: "none",
  assets: { manifest: manifestFile, "desktop-shortcut-script": shortcutScript,
    "desktop-shortcut-icon": path.join(root, "artifacts/k99-v3/public/icons/setakbaksa.ico"),
    "desktop-shortcut-cmd": path.join(root, "scripts/windows-validation/create-desktop-shortcut.cmd"),
    ...Object.fromEntries(files.map(f => [f.path, path.join(payload, f.path)])) } }));
run(process.execPath, ["--experimental-sea-config", config]);
const exe = path.join(release, "K99-V3-Verification.exe");
fs.copyFileSync(runtime, exe);
await inject(exe, "NODE_SEA_BLOB", fs.readFileSync(blob), { sentinelFuse: fuse });
const binary = fs.readFileSync(exe), pe = binary.readUInt32LE(0x3c);
if (binary.subarray(0, 2).toString() !== "MZ" || binary.readUInt16LE(pe + 4) !== 0x8664
  || !binary.includes(Buffer.from(fuse + ":1"))) throw new Error("Windows x64 실행 파일/내장 코드 검사가 실패했습니다.");
// Node 공식 런타임의 콘솔(3) 대신 Windows GUI(2) 서브시스템으로 실행한다.
if (binary.subarray(pe, pe + 4).toString("hex") !== "50450000" || binary.readUInt16LE(pe + 24) !== 0x20b)
  throw new Error("Windows GUI 실행 형식을 확인하지 못했습니다.");
binary.writeUInt16LE(2, pe + 24 + 68);
binary.writeUInt32LE(0, pe + 24 + 64);
fs.writeFileSync(exe, binary);
if (fs.readFileSync(exe).readUInt16LE(pe + 24 + 68) !== 2) throw new Error("GUI 실행 형식 저장 검사가 실패했습니다.");
if (process.argv.includes("--test-linux") && process.platform === "linux") {
  const linux = path.join(output, "validation-linux");
  fs.copyFileSync(process.execPath, linux); fs.chmodSync(linux, 0o700);
  await inject(linux, "NODE_SEA_BLOB", fs.readFileSync(blob), { sentinelFuse: fuse });
  run(linux, ["--smoke"]); run(linux, ["--smoke"]);
}
const sourceEntries = {};
if (snapshot && sourceSnapshot().sha256 !== snapshot.sha256) throw new Error("빌드 중 검정 소스가 변경되었습니다. 배포 파일을 전달하지 말고 다시 빌드해 주세요.");
for (const relative of snapshot?.files ?? execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean)) {
  if (/^(?:\.agents\/|\.local\/|\.config\/|\.conversation\/|attached_assets\/|local-data\/|generated-artifacts\/)/.test(relative)) continue;
  if (/(?:^|\/)\.env(?:\.|$)|\.(?:sqlite|db|mp4|exe|zip)$/i.test(relative)) throw new Error("소스 묶음에 업무·대용량 파일을 넣지 않습니다: " + relative);
  const stat = fs.lstatSync(relative);
  if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw new Error("소스 파일 유형/크기를 확인해 주세요: " + relative);
  sourceEntries[relative] = new Uint8Array(fs.readFileSync(relative));
}
const sourceName = `K99-Smart-Laundry-V3-Source-${buildLabel}.zip`;
fs.writeFileSync(path.join(release, sourceName), zipSync(sourceEntries, { level: 6 }));
const exeSum = `${sha(binary)}  K99-V3-Verification.exe\n`;
const packagedAtKorea = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
const packagedStamp = packagedAtKorea.replace(/\D/g, "");
const portableName = snapshot
  ? `K99-V3-Verification-win-x64-${packagedStamp.slice(0, 8)}-${packagedStamp.slice(8)}-${snapshot.sha256.slice(0, 8)}.zip`
  : `K99-V3-Verification-win-x64-${buildLabel}.zip`;
fs.writeFileSync(path.join(release, portableName), zipSync(snapshot ? {
  ...collectHelpZipEntries("artifacts/k99-v3/public/help"),
  "도움말-PNG-안내.md": new Uint8Array(fs.readFileSync("docs/도움말-PNG-검정판-안내.md")),
  "최종-한글입력-카카오톡-안내.md": new Uint8Array(fs.readFileSync("docs/최종-Windows-한글입력-카카오톡-안내.md")),
  "K99-V3-Verification.exe": new Uint8Array(binary),
  "세탁박사.ico": new Uint8Array(fs.readFileSync("artifacts/k99-v3/public/icons/setakbaksa.ico")),
  "휴대폰-홈화면-세탁박사-1024.png": new Uint8Array(fs.readFileSync("artifacts/k99-v3/public/icons/setakbaksa-1024.png")),
  "바탕화면-바로가기-만들기.cmd": new TextEncoder().encode(fs.readFileSync("scripts/windows-validation/create-desktop-shortcut.cmd", "utf8").replace(/\r?\n/g, "\r\n")),
  "create-desktop-shortcut.ps1": new TextEncoder().encode("\uFEFF" + fs.readFileSync("scripts/windows-validation/create-desktop-shortcut.ps1", "utf8").replace(/^\uFEFF/, "").replace(/\r?\n/g, "\r\n")),
  "세탁박사-바로가기-안내.md": new Uint8Array(fs.readFileSync("docs/세탁박사-바로가기-검정판-안내.md")),
  "매장정보-기본값-안내.md": new Uint8Array(fs.readFileSync("docs/매장정보-기본값-검정판-안내.md")),
  "자동할인-정액권-매출-안내.md": new Uint8Array(fs.readFileSync("docs/자동할인-정액권-매출-검정판-안내.md")),
  "Google-주소록-원클릭-안내.md": new Uint8Array(fs.readFileSync("docs/Google-주소록-원클릭-검정판-안내.md")),
  "검증-시작안내.md": new Uint8Array(fs.readFileSync("docs/Windows-검증용-실행파일.md")),
  "최신-검정판-관리자-접수이동-안내.md": new Uint8Array(fs.readFileSync("docs/관리자-접수이동-검정판-안내.md")),
  "최신-메시지-앞창복구-안내.md": new Uint8Array(fs.readFileSync("docs/메시지-앞창복구-검정판-안내.md")),
  "최신-카카오톡-실행파일-자동탐색-안내.md": new Uint8Array(fs.readFileSync("docs/카카오톡-신구실행파일-검정판-안내.md")),
  "최신-명부-유연매핑-안내.md": new Uint8Array(fs.readFileSync("docs/명부-유연매핑-검정판-안내.md")),
  "최신-회원로그인-전용-안내.md": new Uint8Array(fs.readFileSync("docs/고객조회-로그인-제한대소문자-검정판.md")),
  "최신-사진-검은색-글씨-안내.md": new Uint8Array(fs.readFileSync("docs/사진-검은색-글씨-검정판.md")),
  ...(snapshot ? { "미커밋-검정안내.txt": new TextEncoder().encode(
    "K99 스마트 접수 V3 · 최신 작업 코드 검정판\n\n"
    + "Git 커밋·GitHub 푸시 없이 작업 폴더의 소스를 묶은 검정용 파일입니다. 접수 화면 맨 위 오른쪽의 업데이트 버튼으로 실제 단계별 상태를 확인합니다. 업데이트 주소는 미정이며 연결 전에는 최신 여부·다운로드 완료로 표시하지 않습니다.\n"
    + `새 ZIP 생성 시각: ${packagedAtKorea} 한국시간\n`
    + `기준 소스 기록: ${baseCommit}\n검정 소스 SHA-256: ${snapshot.sha256}\n\n`
    + "이전 검정판 콘솔을 Ctrl+C로 종료한 뒤 새 폴더에 압축을 풀고 실행하세요. 기존 V2·DB·사진 폴더에 덮어 풀지 마세요.\n"
    + "기존 Windows 사용자와 검정 프로필 경로를 유지합니다. 검정 전 기존 검정 자료를 백업하고 고객 엑셀은 사본으로 확인하세요.\n"
    + "기존 중앙 인증 연결 설정은 유지합니다. 새 PC에서 중앙 인증 주소가 미설정이면 연결 설정이 필요하며 인증을 우회하지 않습니다.\n"
    + "혼합 검색, 조회 입력 포커스 이동, 자유 품목명 조합·추가, 엑셀 단위 오류 안내를 확인하세요. 금액·수량은 숫자 전용입니다.\n"
    + "자유 기재·자유 품목 추가는 운동화 위에 있고, 운동화 켤레 선택란은 제거했습니다. 수량은 추가한 품목 목록에서 조정합니다.\n"
    + "신규 고객명·전체 연락처 입력으로 접수가 준비되며 실제 고객 등록은 저장·접수 완료 때 처리합니다. 기존 미저장 내용 확인은 유지합니다.\n"
    + "수기 접수 카드는 수기 번호와 세부 번호를 표시하고 내부 원접수 번호 연결은 보존합니다. 로그인 비밀번호 원문을 가공하지 않습니다.\n"
    + "최신 중앙 서버에서는 최초 관리자 진입 시 본인 복구 PIN 6자리를 설정합니다. 비밀번호 5회 오류 때 본인 PIN으로 잠금만 풀고 기존 비밀번호로 다시 로그인합니다. PIN 5회 오류는 15분 제한됩니다.\n"
    + "PIN은 관리자 본인 전용이며 다른 회원·사용 중지·이용 기간을 변경하지 않습니다. 실제 PIN·회원 명단·업무 DB는 이 ZIP에 넣지 않았습니다.\n"
    + "중요: 운영 PIN 기능은 중앙 인증 서버와 운영 저장 구조 반영이 별도로 필요합니다. ZIP 교체나 개발 계정 초기화만으로 운영 잠금이 풀리지 않습니다. 사전 PIN 미설정 계정은 승인된 운영 SQL 초기화가 먼저 필요합니다.\n"
    + "완성 출고 카드의 안내 아이콘만 제거하고 안내 기능은 유지했으며 기존 줄에 총 세탁비를 표시했습니다. 내부 노란 카카오톡 보조 버튼을 제거하고 일반 이미지 복사 후 카카오톡 실행을 연결했습니다. 자동 전송하지 않습니다.\n"
    + "코드 서명 없는 Windows x64 검정판입니다. SHA256SUMS.txt를 확인하고 백신을 끄지 마세요. 이 환경에서 실제 Windows 장비 실행은 검증하지 않았습니다.\n"
  ) } : {}),
  "K99-업데이트-연결.json": new TextEncoder().encode(JSON.stringify({ feedUrl: "https://github.com/jjy1004/K99-Windows-V3/releases/latest" }, null, 2)),
  "업데이트-연결-안내.md": new Uint8Array(fs.readFileSync("docs/업데이트-연결-준비.md")),
  "NOTICE.txt": new Uint8Array(fs.readFileSync(path.join(payload, "NOTICE.txt"))),
  "SHA256SUMS.txt": new TextEncoder().encode(exeSum),
} : managedPackage(binary), { level: 6 }));
fs.writeFileSync(path.join(release, "SHA256SUMS.txt"), exeSum + [portableName, sourceName]
  .map(name => `${sha(fs.readFileSync(path.join(release, name)))}  ${name}\n`).join(""));
fs.writeFileSync(path.join(release, "K99-v3.0.1-update-repair.zip"), zipSync({
  "v3.0.1-업데이트-연결-복구.cmd": new TextEncoder().encode(fs.readFileSync("scripts/windows-validation/repair-v301-update.cmd", "utf8").replace(/\r?\n/g, "\r\n")),
  "repair-v301-update.ps1": new TextEncoder().encode("\uFEFF" + fs.readFileSync("scripts/windows-validation/repair-v301-update.ps1", "utf8").replace(/^\uFEFF/, "").replace(/\r?\n/g, "\r\n")),
}, { level: 6 }));
fs.appendFileSync(path.join(release, "SHA256SUMS.txt"), `${sha(fs.readFileSync(path.join(release, "K99-v3.0.1-update-repair.zip")))}  K99-v3.0.1-update-repair.zip\n`);
fs.writeFileSync(path.join(release, "build-info.json"), JSON.stringify({
  repositoryName: "K99-Smart-Laundry-V3", sourceCommit: commit, baseCommit, uncommittedVerification: workingVerification,
  sourceTreeSha256: snapshot?.sha256, nodeVersion: version,
  target: "win-x64", version: manifest.version, packagedAtKorea, portable: portableName, sourceArchive: sourceName, officialNodeSha256: expected,
  executableSha256: sha(binary), payloadId: manifest.payloadId, payloadFiles: files.length,
  payloadBytes: files.reduce((n, f) => n + f.bytes, 0), sourceFiles: Object.keys(sourceEntries).length,
  updateBuiltAt, updateFeedConfigured: true, updateReleaseUrl: "https://github.com/jjy1004/K99-Windows-V3/releases/latest",
  windowsExecutionVerifiedHere: false, originalV2Connected: false,
  windowsSubsystem: "gui", hiddenServer: true, shortcutReadbackRequired: true,
}, null, 2));
console.log("Windows x64 검증용 파일 생성: " + portableName);
console.log("실제 Windows 실행·카메라·프린터 검증은 별도 결과와 구분해야 합니다.");

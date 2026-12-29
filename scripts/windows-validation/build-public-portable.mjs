import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { collectHelpZipEntries } from "../../lib/k99-core/help-images.mjs";
import { buildNativeShortcut } from "./build-native-shortcut.mjs";

// 깨끗한 공개 소스 체크아웃만으로 재현하는 직접 실행판. 업무 서버·DB를 실행하지 않는다.
const root = process.cwd(), runtimeVersion = "24.22.3";
assert.equal(process.versions.node, runtimeVersion);
const workingVerification = process.argv.includes("--uncommitted-verification");
const version = (process.env.K99_RELEASE_VERSION || (workingVerification ? "3.2.2" : "3.2.32")).replace(/^v/, "");
assert.match(version, /^\d+\.\d+\.\d+$/);
const sha = b => createHash("sha256").update(b).digest("hex");
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = require("esbuild"), { inject } = require("postject"), { zipSync, unzipSync } = require("fflate");
function sourceSnapshot() {
  const files = [...new Set(execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\0"))]
    .filter(n => n && !/^(?:\.agents\/|\.local\/|\.config\/|\.conversation\/|attached_assets\/|local-data\/|generated-artifacts\/)/.test(n) && fs.existsSync(n)).sort();
  const hash = createHash("sha256");
  for (const file of files) {
    assert.ok(!/(?:^|\/)\.env(?:\.|$)|\.(?:sqlite|db|mp4|exe|zip)$/i.test(file), "검정 소스 지문에서 업무·비밀 파일을 차단했습니다.");
    const stat = fs.lstatSync(file); assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 64 * 1024 * 1024);
    hash.update(file + "\0" + sha(fs.readFileSync(file)) + "\n");
  }
  return { sha256: hash.digest("hex"), files: files.length };
}
const snapshot = workingVerification ? sourceSnapshot() : null;
const output = path.resolve(snapshot ? `generated-artifacts/verification-v${version}-${snapshot.sha256.slice(0, 12)}` : "generated-artifacts/public-portable");
const payload = path.join(output, "payload"), release = snapshot ? path.join(output, "release") : path.resolve("generated-artifacts/windows-validation/release");
for (const dir of [output, payload, release]) fs.mkdirSync(dir, { recursive: true });
const run = (command, args, env = {}) => execFileSync(command, args,
  { cwd: root, env: { ...process.env, ...env }, stdio: "inherit", timeout: 300000 });
const baseCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const sourceCommit = snapshot ? snapshot.sha256.slice(0, 40) : baseCommit;
const preserveDirectories = ["artifacts/k99-v3/src", "artifacts/api-server/src", "lib/k99-core"];
const walk = (folder, prefix = "", sourceOnly = false) => fs.readdirSync(folder).sort().flatMap(name => {
  if (sourceOnly && (["node_modules", "dist"].includes(name) || name.endsWith(".tsbuildinfo"))) return [];
  const file = path.join(folder, name), relative = prefix + name, stat = fs.lstatSync(file);
  assert.ok(!stat.isSymbolicLink(), "배포 자료에서 연결 파일을 제외합니다: " + file);
  return stat.isDirectory() ? walk(file, relative + "/", sourceOnly) : [relative];
});
const before = Object.fromEntries(preserveDirectories.flatMap(dir => walk(dir, "", true).map(n => {
  const file = dir + "/" + n; return [file, sha(fs.readFileSync(file))];
})));
run("pnpm", ["--filter", "@workspace/api-server", "run", "build"], { K99_VERIFICATION_BUILD: "1" });
fs.cpSync("generated-artifacts/windows-validation/payload/server", path.join(payload, "server"), { recursive: true });
run("pnpm", ["--filter", "@workspace/k99-v3", "run", "build"], { NODE_ENV: "production", PORT: "47993", BASE_PATH: "/" });
fs.rmSync(path.join(payload, "public"), { recursive: true, force: true });
fs.cpSync("artifacts/k99-v3/dist/public", path.join(payload, "public"), { recursive: true });
fs.writeFileSync(path.join(payload, "public/update-build.json"), JSON.stringify({ buildId: sourceCommit, builtAt: new Date().toISOString() }));
const sumsResponse = await fetch(`https://nodejs.org/dist/v${runtimeVersion}/SHASUMS256.txt`);
assert.ok(sumsResponse.ok);
const official = (await sumsResponse.text()).split("\n").find(l => l.endsWith("  win-x64/node.exe"))?.split(/\s+/)[0];
assert.match(official || "", /^[a-f0-9]{64}$/);
const runtime = path.resolve(`generated-artifacts/windows-validation/node-v${runtimeVersion}-win-x64.exe`);
if (!fs.existsSync(runtime) || sha(fs.readFileSync(runtime)) !== official) {
  const response = await fetch(`https://nodejs.org/dist/v${runtimeVersion}/win-x64/node.exe`);
  assert.ok(response.ok && response.body);
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(runtime + ".part"));
  assert.equal(sha(fs.readFileSync(runtime + ".part")), official);
  fs.renameSync(runtime + ".part", runtime);
}
const licenseResponse = await fetch(`https://raw.githubusercontent.com/nodejs/node/v${runtimeVersion}/LICENSE`);
assert.ok(licenseResponse.ok);
const notices = [`Node.js ${runtimeVersion}\n${await licenseResponse.text()}`];
const store = path.resolve("node_modules/.pnpm");
for (const name of fs.readdirSync(store).sort()) {
  const modules = path.join(store, name, "node_modules");
  if (!fs.existsSync(modules)) continue;
  const packages = fs.readdirSync(modules).flatMap(n => n.startsWith("@")
    ? fs.readdirSync(path.join(modules, n)).map(p => path.join(modules, n, p)) : [path.join(modules, n)]);
  for (const dir of packages) {
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink() || !fs.existsSync(path.join(dir, "package.json"))) continue;
    const info = JSON.parse(fs.readFileSync(path.join(dir, "package.json")));
    for (const f of fs.readdirSync(dir).filter(n => /^(?:licen[sc]e|copying|notice)(?:\.|$)/i.test(n))) {
      const p = path.join(dir, f), s = fs.lstatSync(p);
      if (s.isFile() && s.size < 512000) notices.push(`\n${info.name} ${info.version}\n${fs.readFileSync(p, "utf8")}`);
    }
  }
}
fs.writeFileSync(path.join(payload, "NOTICE.txt"), notices.join("\n\n"));
const files = walk(payload).map(p => { const bytes = fs.readFileSync(path.join(payload, p)); return { path: p, bytes: bytes.length, sha256: sha(bytes) }; });
assert.ok(files.some(f => f.path === "server/windows-validation.mjs"));
assert.ok(files.reduce((n, f) => n + f.bytes, 0) < 128 * 1024 * 1024);
const manual = JSON.parse(fs.readFileSync("docs/manuals/pages.json"));
const helpFiles = files.filter(f => /^public\/help\/.*\.png$/i.test(f.path));
assert.equal(helpFiles.length, manual.pageCount);
const description = { sourceCommit, nodeVersion: runtimeVersion, files };
const manifest = { format: 1, version, portable: true, automaticDesktopShortcut: true, ...description, payloadId: sha(JSON.stringify(description)) };
const manifestFile = path.join(output, "manifest.json"); fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
// GUI 진입 검사와 별도로, 실제 시작부가 사용하는 목록·추출 계약을 포장 전에 검증한다. DB는 열지 않는다.
require(path.resolve("scripts/windows-validation/safe-files.cjs")).extract(
  path.join(output, "preflight-extracted-code"), manifest, name => fs.readFileSync(path.join(payload, name)));
const bootstrap = path.join(output, "bootstrap.cjs");
await build({ entryPoints: [path.resolve("scripts/windows-validation/bootstrap.cjs")], outfile: bootstrap,
  bundle: true, platform: "node", format: "cjs", target: "node24" });
const shortcut = path.join(output, "desktop-shortcut.ps1");
fs.writeFileSync(shortcut, "\uFEFF" + fs.readFileSync("scripts/windows-validation/create-desktop-shortcut.ps1", "utf8").replace(/^\uFEFF/, "").replace(/\r?\n/g, "\r\n"));
const blob = path.join(output, "sea-prep.blob"), seaConfig = path.join(output, "sea-config.json");
const nativeShortcut = buildNativeShortcut(path.join(output, "native-shortcut.exe"));
fs.writeFileSync(seaConfig, JSON.stringify({ main: bootstrap, output: blob, disableExperimentalSEAWarning: true,
  useCodeCache: false, useSnapshot: false, execArgvExtension: "none", assets: {
    manifest: manifestFile, "desktop-shortcut-script": shortcut, "desktop-shortcut-native": nativeShortcut,
    "desktop-shortcut-icon": path.resolve("artifacts/k99-v3/public/icons/setakbaksa.ico"),
    "desktop-shortcut-wizard-icon": path.resolve("artifacts/k99-v3/public/icons/setakbaksa-setup-wizard.ico"),
    "desktop-shortcut-cmd": path.resolve("scripts/windows-validation/create-desktop-shortcut.cmd"),
    ...Object.fromEntries(files.map(f => [f.path, path.join(payload, f.path)])),
  } }));
run(process.execPath, ["--experimental-sea-config", seaConfig]);
const exe = path.join(release, "K99-V3-Verification.exe");
fs.copyFileSync(runtime, exe);
await inject(exe, "NODE_SEA_BLOB", fs.readFileSync(blob), { sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2" });
const binary = fs.readFileSync(exe), pe = binary.readUInt32LE(60);
assert.equal(binary.readUInt16LE(pe + 4), 0x8664);
binary.writeUInt16LE(2, pe + 24 + 68); binary.writeUInt32LE(0, pe + 24 + 64); fs.writeFileSync(exe, binary);
const text = s => new TextEncoder().encode(s);
// 도움말 화면의 「PDF 받기」 점주 매뉴얼 3종. 내장 화면·ZIP·릴리스 첨부가 같은 파일이어야 한다.
const ownerManuals = [["K99-V3-Manual-Tag-Settings.pdf", "K99-V3-태그설정.pdf"], ["K99-V3-Owner-Manual.pdf", "K99-V3-점주-이용.pdf"],
  ["K99-V3-Customer-Excel-Sync.pdf", "K99-V3-고객엑셀-동기화.pdf"]].map(([name, zipName]) => {
  const bytes = fs.readFileSync(path.join(payload, "public/manuals", name));
  fs.writeFileSync(path.join(release, name), bytes);
  return { name, zipName: "교육용매뉴얼/" + zipName, bytes };
});
const pdf = fs.readFileSync("generated-artifacts/education-renewal/K99-V3-Education-Complete.pdf");
const pcPdf = fs.readFileSync("generated-artifacts/education-renewal/K99-V3-PC-Guide.pdf");
fs.writeFileSync(path.join(release, "K99-V3-Education.pdf"), pdf);
fs.writeFileSync(path.join(release, "K99-V3-PC-Guide.pdf"), pcPdf);
const entries = {
  ...collectHelpZipEntries("artifacts/k99-v3/public/help"),
  "K99-V3-Verification.exe": new Uint8Array(binary),
  "교육용매뉴얼/K99-V3-통합-교육용.pdf": new Uint8Array(pdf),
  "교육용매뉴얼/K99-V3-PC-설치실행-안내.pdf": new Uint8Array(pcPdf),
  ...Object.fromEntries(ownerManuals.map(m => [m.zipName, new Uint8Array(m.bytes)])),
  "세탁박사.ico": new Uint8Array(fs.readFileSync("artifacts/k99-v3/public/icons/setakbaksa.ico")),
  "세탁박사 설치도우미.ico": new Uint8Array(fs.readFileSync("artifacts/k99-v3/public/icons/setakbaksa-setup-wizard.ico")),
  "launch-setup-wizard.ps1": text("\uFEFF" + fs.readFileSync("scripts/windows-validation/launch-setup-wizard.ps1", "utf8").replace(/^\uFEFF/, "").replace(/\r?\n/g, "\r\n")),
  "세탁박사 설치도우미.cmd": text(fs.readFileSync("scripts/windows-validation/세탁박사 설치도우미.cmd", "utf8").replace(/\r?\n/g, "\r\n")),
  "create-desktop-shortcut.ps1": new Uint8Array(fs.readFileSync(shortcut)),
  "바탕화면-바로가기-만들기.cmd": text(fs.readFileSync("scripts/windows-validation/create-desktop-shortcut.cmd", "utf8").replace(/\r?\n/g, "\r\n")),
  "먼저-읽어주세요.txt": text("K99 스마트 접수 V3 · ZIP 직접 실행판\n\n" +
    "1. 기존 업무를 저장하고 기존 V3를 종료합니다. 숨김 서버가 남아 있으면 PC 재시작 후 기존 V3를 열지 말고 진행하세요.\n" +
    "2. 매장 데이터 폴더가 아닌 새 폴더에 ZIP 전체를 풉니다.\n" +
    "3. 압축 푼 폴더의 K99-V3-Verification.exe를 더블클릭합니다. 별도 설치기 없이 프로그램 파일만 사용자 프로그램 전용 경로에 자동 등록합니다. 기존 자료는 옮기지 않습니다.\n" +
    "4. 도움말이미지 폴더의 PNG와 교육용매뉴얼 폴더의 통합 PDF를 함께 보관합니다.\n" +
    "5. 기존 매장 DB·사진·설정 경로를 옮기거나 초기화하지 않습니다. D드라이브 없는 신규 PC만 C:\\K99(쓸 수 없으면 %LOCALAPPDATA%\\K99)에 사진·백업 폴더를 준비합니다.\n" +
    "6. 연결 대기·오류에도 로그인 입력 화면을 표시합니다. 계정 로그인·6자리 PIN 등 기존 인증 검증은 유지합니다.\n" +
    "7. 출처와 SHA256을 확인한 파일만 실행하고 백신·학교 보안 정책을 끄지 마세요.\n\n" +
    "[안 열리거나 빨간 세탁박사 아이콘이 없을 때]\n" +
    "- 압축: 내려받은 ZIP을 오른쪽 클릭 > 속성 > '차단 해제' 후 C:\\K99실행 같은 짧은 새 폴더에 전체를 푸세요. 압축 프로그램 창 안에서 바로 실행하지 마세요. 폴더가 겹쳐 생기면 exe가 있는 안쪽 폴더에서 실행합니다.\n" +
    "- 파란 SmartScreen 창: 출처와 SHA256을 확인한 경우에만 '추가 정보' > '실행'을 누르세요.\n" +
    "- 백신(Windows 보안·V3·알약): 격리·차단 기록에서 K99-V3-Verification.exe, K99-Shortcut.exe를 확인하세요. 백신을 끄지 말고 확인된 파일만 복원·예외 처리하세요. '랜섬웨어 방지(제어된 폴더 액세스)'는 바탕화면 바로가기를 막을 수 있습니다.\n" +
    "- 권한: '관리자 권한으로 실행'하지 말고 평소 로그인한 사용자로 실행하세요. 다른 계정으로 실행하면 자료가 비어 보일 수 있습니다.\n" +
    "- 옛 프로그램: 작업을 저장하고 PC를 재시작하세요. 다시 저절로 켜지면 Win+R > shell:startup 에서 옛 K99 바로가기만 지우세요.\n" +
    "- 아이콘: 바탕화면의 'K99 스마트 접수 V3'를 사용하세요. 다른 이름의 옛 K99 바로가기는 자동으로 지우지 않습니다. 없으면 '바탕화면-바로가기-만들기.cmd'를 실행하세요.\n" +
    "- 기록: 이 폴더와 %LOCALAPPDATA%\\Programs\\K99-Smart-Reception 의 error-log.txt를 전달하세요. 사진 폴더와 %LOCALAPPDATA%\\K99-Smart-Laundry-V3-Verification 폴더는 지우지 마세요.\n"),
  "NOTICE.txt": new Uint8Array(fs.readFileSync(path.join(payload, "NOTICE.txt"))),
};
entries["SHA256SUMS.txt"] = text(Object.keys(entries).sort().map(n => sha(entries[n]) + "  " + n + "\n").join(""));
if (snapshot) {
  for (const [file, name] of [
    ["generated-artifacts/update-cycle-check/report.json", "검정결과/업데이트-격리검증.json"],
    ["generated-artifacts/field-seven-report.json", "검정결과/현장-보완검증.json"],
  ]) {
    const report = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(report.passed, true, "통과한 격리 검사 결과만 검정판에 포함합니다.");
    entries[name] = text(JSON.stringify(report, null, 2));
  }
  entries["미커밋-검정안내.txt"] = text("K99 스마트 접수 V3 · 로컬 검정판\nGit 커밋·푸시·릴리즈 게시·운영 배포 없이 현재 작업 소스로 만들었습니다.\n작업 소스 SHA256: " + snapshot.sha256 +
    "\n업데이트 왕복은 격리 모의 환경에서 검사했습니다. 실제 Windows 매장·프린터·카메라·탐색기·백신 판정은 검증하지 않았습니다.\n과천 매장 PC에서 반복 설치 시험을 요구하지 않습니다. 기존 D:\\K99과천매장 자료를 이동하거나 덮어쓰지 마세요.\n");
  entries["SHA256SUMS.txt"] = text(Object.keys(entries).filter(n => n !== "SHA256SUMS.txt").sort().map(n => sha(entries[n]) + "  " + n + "\n").join(""));
}
const packageName = snapshot ? `K99-V3-Verification-win-x64-v${version}-${snapshot.sha256.slice(0, 12)}.zip` : `K99-V3-Portable-win-x64-v${version}.zip`;
fs.writeFileSync(path.join(release, packageName), zipSync(entries, { level: 6 }));
const packaged = unzipSync(fs.readFileSync(path.join(release, packageName)));
assert.equal(sha(packaged["K99-V3-Verification.exe"]), sha(binary));
assert.equal(sha(packaged["교육용매뉴얼/K99-V3-통합-교육용.pdf"]), sha(pdf));
for (const n of Object.keys(entries).filter(n => /^도움말이미지\/.*\.png$/i.test(n))) assert.equal(sha(packaged[n]), sha(entries[n]));
for (const m of ownerManuals) assert.equal(sha(packaged[m.zipName]), sha(m.bytes));
for (const [f, value] of Object.entries(before)) assert.equal(sha(fs.readFileSync(f)), value, "빌드 도중 기존 소스 변경: " + f);
const releasedAt = new Date().toISOString();
const releaseRoot = `https://github.com/jjy1004/K99-Windows-V3/releases/download/v${version}/`;
const common = { platform: "win-x64", buildId: sourceCommit, releasedAt };
fs.writeFileSync(path.join(release, "K99-update.json"), JSON.stringify({
  ...common, product: "K99-Smart-Laundry-V3", url: releaseRoot + packageName,
  bytes: fs.statSync(path.join(release, packageName)).size, sha256: sha(fs.readFileSync(path.join(release, packageName))),
}, null, 2));
fs.writeFileSync(path.join(release, "K99-auto-update.json"), JSON.stringify({
  ...common, protocol: 1, product: "K99-Smart-Reception-Code", version,
  url: releaseRoot + "K99-V3-Verification.exe", bytes: binary.length, sha256: sha(binary),
}, null, 2));
const sha512 = createHash("sha512").update(binary).digest("base64");
fs.writeFileSync(path.join(release, "latest.yml"), `version: ${version}\nfiles:\n  - url: K99-V3-Verification.exe\n    sha512: ${sha512}\n    size: ${binary.length}\npath: K99-V3-Verification.exe\nsha512: ${sha512}\nreleaseDate: '${releasedAt}'\n`);
const info = { version, target: "win-x64", sourceCommit, baseCommit, sourceKind: snapshot ? "working-tree" : "git-commit",
  uncommittedVerification: workingVerification, sourceTreeSha256: snapshot?.sha256,
  portable: packageName, portableExecution: false, zipDistribution: true,
  nodeVersion: runtimeVersion, executableSha256: sha(binary), zipSha256: sha(fs.readFileSync(path.join(release, packageName))),
  pdfSha256: sha(pdf), pcPdfSha256: sha(pcPdf), payloadId: manifest.payloadId, helpPngCount: helpFiles.length, pdfPages: manual.pageCount + 1, pcPdfPages: 3,
  programAutoInstall: true, installerRequired: false, authenticationBypass: false, businessDatabaseOpenedDuringBuild: false, officialNodeSha256: official };
fs.writeFileSync(path.join(release, "build-info.json"), JSON.stringify(info, null, 2));
fs.writeFileSync(path.join(release, "SHA256SUMS.txt"), ["K99-V3-Verification.exe", packageName, "K99-V3-Education.pdf", "K99-V3-PC-Guide.pdf",
  "build-info.json", "K99-update.json", "K99-auto-update.json", "latest.yml", ...ownerManuals.map(m => m.name)]
  .map(n => sha(fs.readFileSync(path.join(release, n))) + "  " + n + "\n").join(""));
if (snapshot) assert.equal(sourceSnapshot().sha256, snapshot.sha256, "빌드 중 작업 소스가 바뀌어 검정판 전달을 중단했습니다.");
console.log(JSON.stringify(info, null, 2));

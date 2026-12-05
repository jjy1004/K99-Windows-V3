import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const root = process.cwd(), dir = path.resolve("generated-artifacts/windows-validation/release");
const { zipSync, unzipSync } = createRequire(path.resolve("artifacts/api-server/package.json"))("fflate");
const hash = data => createHash("sha256").update(data).digest("hex");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const bytes = text => new TextEncoder().encode(text);
const korean = date => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date);
const old = read(path.join(dir, "latest-build-info.json")), info = read(path.join(dir, "build-info.json"));
const smoke = read("generated-artifacts/windows-validation/smoke-report.json"), scope = read("generated-artifacts/access-scope-report.json");
const core = read("generated-artifacts/access-core-report.json"), files = read("generated-artifacts/access-files-report.json");
const browser = read("generated-artifacts/access-browser-report.json"), production = read("generated-artifacts/access-production-state.json");
const roster = read("generated-artifacts/access-roster-report.json");
assert.ok(roster.applied && roster.total === 268 && roster.admins === 3 && roster.members === 265 && roster.verifiedPasswords === 268);
assert.ok(scope.passed && core.passed && core.actualAccountRowsUnchanged && files.passed && browser.passed && browser.reloginWarningFixed);
for (const [file, expected] of Object.entries(core.moduleHashes)) assert.equal(hash(fs.readFileSync(`artifacts/api-server/src/lib/${file}`)), expected);
assert.equal(hash(fs.readFileSync("artifacts/k99-v3/src/lib/access-files.ts")), files.sourceHash);
const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
assert.equal(source, info.sourceCommit); assert.equal(source, smoke.sourceCommit);
assert.ok(smoke.passed && smoke.statePreserved && smoke.loopbackOnly && smoke.crossOriginBlocked && smoke.workspaceStatus === 401 && smoke.unknownApiStatus === 401);
const executable = fs.readFileSync(path.join(dir, "K99-V3-Verification.exe"));
assert.equal(hash(executable), info.executableSha256);
if (source !== old.sourceCommit) assert.notEqual(hash(executable), old.executableSha256);
const previousPackaging = Date.parse(old.packagedAtKorea.replace(" KST", "+09:00").replace(" ", "T"));
assert.ok(Number.isFinite(previousPackaging));
for (const file of [path.join(dir, "K99-V3-Verification.exe"), path.join(dir, "build-info.json"), "generated-artifacts/windows-validation/smoke-report.json"])
  assert.ok(fs.statSync(file).mtimeMs > previousPackaging, "이전 파일을 다시 묶지 말고 현재 소스로 실행 파일과 격리 실행 검사를 새로 생성해 주세요.");
assert.equal(executable.toString("ascii", 0, 2), "MZ");
const pe = executable.readUInt32LE(60);
assert.equal(executable.readUInt32LE(pe), 0x4550); assert.equal(executable.readUInt16LE(pe + 4), 0x8664);
const builtAt = korean(fs.statSync(path.join(dir, "build-info.json")).mtime), packagedAt = korean(new Date());
const suffix = `${packagedAt.replaceAll("-", "").replaceAll(":", "").replace(" ", "-")}-${source.slice(0, 8)}`;
const filename = `K99-V3-Verification-win-x64-${suffix}.zip`, guide = `K99-V3-최신-빌드-안내-${suffix}.html`;
const centralPublished = !!(production.isDeployed && production.hasSuccessfulBuild && production.primaryUrl);
const central = centralPublished ? production.primaryUrl : null;
const changes = [
  "기존 세탁 고객 SQLite와 완전히 분리한 프로그램 사용자 중앙 계정·이용 권한·접속 이력",
  "회원·관리자 최초 번호/비밀번호, 이후 기억한 번호의 비밀번호 입장 및 비회원 필수 동의",
  "정회원·관리자에게만 맨 위 K59 표시, 지정 관리자 3명 비밀번호 재확인과 닫은 뒤 재인증",
  "한국 날짜 2026년 말까지 무료, 2027년부터 모든 PC 공통 최초 7일 1회만 적용",
  "5회 잠금·초기화, 1/6/12개월 승인·연장, 사용 정지/해제, 비회원 정회원 전환 및 날짜별 오류 이력",
  "머리글만 있는 XLSX/CSV 양식·명단 가져오기·비밀번호 제외 내보내기, 기존 승인일·무료 이력 덮어쓰기 방지",
  "중앙 연결 실패 시 업무 잠금, 기존 입력 화면 보존 및 인증 복구 시 오류 조회 즉시 갱신",
  "기존 회원이름·전화번호·비번·일반회원 엑셀 호환, 휴대폰 우선 대표번호·다중 시트·정규화 중복 검증",
  "정회원·관리자 / 비회원 접속 목록 분리, 최초·최근 접속·동의·누적 횟수·무료/승인 구분",
];
const metadata = { ...info, appVersion: "3.0.0", portable: filename, builtAtKorea: `${builtAt} KST`, packagedAtKorea: `${packagedAt} KST`,
  githubPushPerformed: false, windowsExecutionVerifiedHere: false, originalV2Connected: false, centralServerPublished: centralPublished,
  centralServerUrl: central, centralConnectionRequired: true, actualMembersSeeded: true,
  seededAccountEnvironment: roster.environment, seededAccountCount: roster.total, seededMemberCount: roster.members,
  seededAdminCount: roster.admins, seededPasswordsVerified: roster.verifiedPasswords, productionAccountsVerified: false,
  userAccessChecksPassed: true, browserAuthLifecyclePassed: true, reloginWarningFixed: true, originalBusinessSourcesUnchanged: true,
  sourceScopeDigest: scope.sourceDigest, printEngine: "기존 Windows 직접 무인 출력 유지", changes };
const connection = central ? `게시된 중앙 서버: ${central} (운영 DB 계정 반영 확인 필요)` : "중앙 운영 서버는 아직 게시되지 않았습니다. 서버 게시·운영 계정 DB의 초기 명단 반영 확인 후 Windows 프로그램에서 해당 HTTPS 주소를 연결해야 합니다. 개발 미리보기 주소를 운영 주소로 넣지 않았습니다.";
const start = `# K99 스마트 접수 V3 · 중앙 사용자 인증 / K59 관리자 검증판

- 버전: 3.0.0
- 실행 파일 빌드 완료: ${builtAt} KST
- 최종 패키징: ${packagedAt} KST
- 최신 파일: ${filename}
- 소스: ${source}

## 실행 전 필수 확인
${connection}
중앙 서버 미연결이나 통신 실패를 무료 입장 또는 가짜 인증으로 대체하지 않습니다. 이 검증판은 온라인 중앙 인증이 필요합니다.
사용자가 제공하고 대표번호 기준을 승인한 명단 268명(정회원 265명·관리자 3명)을 개발용 중앙 계정 DB에 초기 등록했습니다. 비밀번호 268건 모두 원본과 해시 대조를 통과했습니다. 이름·전화번호·비밀번호 원문이나 해시는 ZIP에 포함하지 않습니다.
운영 서버는 게시 후 별도로 계정 수와 연결을 확인해야 하며, 운영 DB 등록까지 끝났다고 표시하지 않습니다. 기존 계정이 있으면 초기 등록을 반복하지 말고 관리자 화면의 추가 가져오기를 사용하세요.

## 실행
이전 검증판 콘솔을 Ctrl+C로 종료하고 새 폴더에 ZIP을 모두 압축 해제한 뒤 K99-V3-Verification.exe를 실행하세요.
기존 V2 설치·업무 DB·사진 폴더에 덮어 풀지 마세요. 원본 운영 DB 대신 별도 검증 자료로 확인하세요.
코드 서명 없는 검증판입니다. 출처와 SHA256SUMS.txt를 확인하세요. 백신을 끄지 마세요.

## 반영 내용
${changes.map((value, i) => `${i + 1}. ${value}`).join("\n")}

## 접근
로그인 후 맨 위 왼쪽 K59 → 지정 관리자 3명 중 한 명의 비밀번호 확인 → 정회원·관리자 목록 / 비회원 접속 목록 / 일일 오류·이력 / 명단 가져오기·내보내기.
비회원은 K59가 표시되지 않습니다. 정회원 비밀번호만으로 관리자 모드에 들어가지 않습니다.
최초 명단·중앙 연결·무료 정책과 저장 분리는 사용자-인증-K59-안내.md를 확인하세요.

## 유지한 기존 기능
기존 고객 SQLite·V2 호환·사진/백업 경로·촬영·30mm 직접 무인 출력·풋스위치·품목 전환·결제·정액권·일기·AI 연결·고객창·영상·메신저·매장 설정의 업무 소스는 변경하지 않았습니다.
이 검증판은 Electron이 아닙니다. 기존 Windows 직접 무인 출력과 F6/A/a/1, F7/B/b/2, F8/C/c/3·숫자패드·01 지정 키는 그대로 유지했습니다.
이전-무인출력-풋스위치-안내.md는 이전 기능 참고용입니다. 그 안의 옛 빌드 시각/파일명은 현재 파일 정보가 아닙니다.
현재 버전·파일명은 본 안내와 빌드-정보.json을 기준으로 하세요. 일기 연결도 기존 관리자 검토 JSON 방식 그대로입니다.

## 확인 범위
중앙 인증·기간 경계·5회 잠금·다른 PC 승인 공유·기존 명단 보호·파일 변환 검사를 통과했습니다.
브라우저에서 잠금→타 관리자 인증→해제/승인→재입장→비회원 동의/K59 숨김 및 재로그인 조회 복구를 확인했습니다.
기존 업무 원본 ${scope.preservedOriginalFiles}개와 API 선언 ${scope.preservedApiDeclarations}개 보존을 대조했습니다.
동일 내장 코드의 Linux 격리 실행·접근 제한·업무 상태 보존·Windows x64 실행 파일 형식과 지문을 확인했습니다.
실제 Windows 설치·프린터·USB 풋스위치·원본 V2 전체 호환 및 게시 후 운영 중앙 서버는 이 환경에서 검증하지 않았습니다.
GitHub 푸시는 하지 않았습니다. 운영 DB·사진·영상·명단·실제 비밀번호·서버 연결 비밀값은 ZIP에 넣지 않았습니다.
`;
const previousZip = unzipSync(fs.readFileSync(path.join(dir, old.portable)));
const previousPrintGuide = previousZip["이전-무인출력-풋스위치-안내.md"] ?? previousZip["검증-시작안내.md"];
assert.ok(previousPrintGuide);
const entries = {
  "K99-V3-Verification.exe": new Uint8Array(executable), "검증-시작안내.md": bytes(start),
  "사용자-인증-K59-안내.md": new Uint8Array(fs.readFileSync("docs/Windows-사용자인증-K59-검증안내.md")),
  "이전-무인출력-풋스위치-안내.md": previousPrintGuide,
  "기존-전체-검증안내.md": new Uint8Array(fs.readFileSync("docs/Windows-검증용-실행파일.md")),
  "NOTICE.txt": new Uint8Array(fs.readFileSync("generated-artifacts/windows-validation/payload/NOTICE.txt")),
  "SHA256SUMS.txt": bytes(`${info.executableSha256}  K99-V3-Verification.exe\n`),
  "빌드-정보.json": bytes(JSON.stringify(metadata, null, 2)),
};
const archive = zipSync(entries, { level: 6 }), zipHash = hash(archive), unpacked = unzipSync(archive);
assert.equal(Object.keys(unpacked).length, 8);
assert.equal(hash(unpacked["K99-V3-Verification.exe"]), info.executableSha256);
assert.equal(JSON.parse(new TextDecoder().decode(unpacked["빌드-정보.json"])).sourceCommit, source);
fs.writeFileSync(path.join(dir, filename), archive, { flag: "wx" });
fs.writeFileSync(path.join(dir, `${filename}.sha256`), `${zipHash}  ${filename}\n`, { flag: "wx" });
const domain = process.env.REPLIT_DEV_DOMAIN;
assert.ok(domain && /^[a-zA-Z0-9.-]+$/.test(domain), "파일 다운로드용 개발 미리보기 주소를 확인해 주세요.");
const base = `https://${domain}/@fs${dir}/`, size = `${(archive.length / 1024 / 1024).toFixed(1)}MB`;
const escape = value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const page = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>K99 V3 중앙 인증·K59 최신 검증판</title><style>
body{font-family:system-ui,sans-serif;background:#f2f4f7;color:#152238;margin:0;padding:24px;line-height:1.7}main{max-width:940px;margin:auto;background:white;border:2px solid #263a59;border-radius:16px;padding:28px}h1{font-size:29px;line-height:1.4}.download{display:inline-block;background:#164d3b;color:white;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:750}.file{padding:16px;background:#eaf1fa;border:2px solid #263a59;border-radius:10px;overflow-wrap:anywhere;font-weight:750}.notice{background:#fff1cd;border-left:5px solid #936300;padding:16px}dt{font-weight:750;margin-top:12px}dd{margin:3px 0;overflow-wrap:anywhere}code{overflow-wrap:anywhere}</style><main>
<p>최신 검증판 · Windows 64비트</p><h1>K99 스마트 접수 V3<br>중앙 사용자 인증 · K59 관리자</h1><div class="file">${filename}</div><p><a class="download" href="${base + filename}" download>최신 검증판 ZIP 다운로드</a></p>
<p class="notice">${escape(connection)}</p><p>개발용 중앙 계정 DB 초기 반영: 정회원 265명·관리자 3명. 원본 비밀번호와 해시 268건을 대조했습니다. 운영 DB 반영은 게시 후 확인해야 하며, ZIP에는 회원 명단·전화번호·비밀번호·해시를 넣지 않았습니다.</p><dl><dt>버전</dt><dd>3.0.0</dd><dt>실행 파일 빌드 완료</dt><dd>${builtAt} KST</dd><dt>최종 패키징</dt><dd>${packagedAt} KST</dd><dt>크기</dt><dd>${size}</dd><dt>소스</dt><dd><code>${source}</code></dd></dl>
<h2>반영 내용</h2><ul>${changes.map(value => `<li>${escape(value)}</li>`).join("")}</ul><h2>K59 진입</h2><p>로그인한 회원·관리자에게만 맨 위 왼쪽에 표시됩니다. 지정 관리자 3명 중 한 명의 비밀번호로 재확인한 뒤 회원·기간·잠금·접속 이력을 관리합니다. 비회원에게는 표시하지 않습니다.</p>
<h2>기존 시스템 보존과 확인</h2><p>기존 업무 원본 ${scope.preservedOriginalFiles}개·API 선언 ${scope.preservedApiDeclarations}개를 대조했습니다. 고객 SQLite·사진/백업·촬영·30mm 무인 출력·풋스위치·결제·일기·고객창·영상 등 업무 소스는 유지했습니다.</p><p>기간·잠금·명단 보호·파일 변환과 브라우저 인증 여정, 동일 코드의 Linux 격리 실행을 확인했습니다. 실제 Windows 설치·프린터·USB 풋스위치·V2 전체 호환·게시 후 중앙 운영 연결은 검증하지 않았습니다.</p>
<h2>실행</h2><p>이전 검증판을 종료한 뒤 새 폴더에 ZIP 전체를 압축 해제하세요. V2·DB·사진 폴더에 덮어 풀지 마세요. 상세 절차는 ZIP 안 검증-시작안내.md와 사용자-인증-K59-안내.md에 있습니다.</p>
<dl><dt>ZIP SHA-256</dt><dd><code>${zipHash}</code></dd><dt>실행 파일 SHA-256</dt><dd><code>${info.executableSha256}</code></dd></dl><p>GitHub 푸시는 하지 않았습니다.</p></main></html>`;
fs.writeFileSync(path.join(dir, guide), page, { flag: "wx" });
const latest = { ...metadata, zipSha256: zipHash, zipBytes: archive.length, zipSize: size, guide, zipEntries: Object.keys(unpacked),
  downloadUrl: base + filename, guideUrl: base + encodeURIComponent(guide), packagingVerified: true };
fs.writeFileSync(path.join(dir, "latest-build-info.json"), JSON.stringify(latest, null, 2));
console.log(JSON.stringify(latest, null, 2));

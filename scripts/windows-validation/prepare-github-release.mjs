import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const tag = process.argv[2];
if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) throw Error("정식 버전 태그를 확인해 주세요.");
const release = path.resolve("generated-artifacts/windows-validation/release");
const info = JSON.parse(fs.readFileSync(path.join(release, "build-info.json"), "utf8"));
const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (info.sourceCommit !== head || info.version !== tag.slice(1) || info.uncommittedVerification || !/^[a-f0-9]{40}$/.test(head)
  || !/^K99-V3-Verification-win-x64-[a-f0-9]{8}\.zip$/.test(info.portable))
  throw Error("빌드 기준과 공개 소스가 일치하지 않습니다.");
const bytes = fs.readFileSync(path.join(release, info.portable));
const feed = {
  product: "K99-Smart-Laundry-V3", platform: "win-x64", buildId: head,
  releasedAt: info.updateBuiltAt,
  url: `https://github.com/jjy1004/K99-Windows-V3/releases/download/${tag}/${info.portable}`,
  bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
};
fs.writeFileSync(path.join(release, "K99-update.json"), JSON.stringify(feed, null, 2) + "\n");
const exe = fs.readFileSync(path.join(release, "K99-V3-Verification.exe"));
const auto = { protocol: 1, product: "K99-Smart-Reception-Code", platform: "win-x64", version: tag.slice(1),
  buildId: head, releasedAt: info.updateBuiltAt, url: `https://github.com/jjy1004/K99-Windows-V3/releases/download/${tag}/K99-V3-Verification.exe`,
  bytes: exe.length, sha256: createHash("sha256").update(exe).digest("hex") };
const sha512 = createHash("sha512").update(exe).digest("base64");
fs.writeFileSync(path.join(release, "K99-auto-update.json"), JSON.stringify(auto, null, 2) + "\n");
fs.writeFileSync(path.join(release, "latest.yml"), `version: ${auto.version}\nfiles:\n  - url: K99-V3-Verification.exe\n    sha512: ${sha512}\n    size: ${exe.length}\npath: K99-V3-Verification.exe\nsha512: ${sha512}\nreleaseDate: '${auto.releasedAt}'\n`);
fs.writeFileSync(path.join(release, "build-info.json"), JSON.stringify({ ...info, version: tag.slice(1), automaticUpdateProtocol: 1,
  fixedProgramPath: "%LocalAppData%\\Programs\\K99-Smart-Reception", externalDataPreserved: true }, null, 2) + "\n");
fs.writeFileSync(path.join(release, "SHA256SUMS.txt"), ["K99-V3-Verification.exe", info.portable, "K99-update.json",
  "K99-auto-update.json", "latest.yml", "build-info.json"].map(name =>
  createHash("sha256").update(fs.readFileSync(path.join(release, name))).digest("hex") + "  " + name).join("\n") + "\n");
fs.writeFileSync(path.join(release, "릴리스-안내.md"), `# K99 스마트 접수 V3 · Windows x64 검정판

- GUI 실행 형식과 숨김 백그라운드 서버로 검은 로그 콘솔 창 제거
- 최초 한 번 실행하면 Windows 사용자 프로그램 전용 고정 폴더에 설치
- 이후 업데이트 버튼에서 다운로드·무결성 검사·안전 종료·자동 교체·재실행
- 작성 중인 접수·진행 중인 작업 보호, 실패 시 기존 실행 파일 복구
- 큰 한글 단계·실제 다운로드 진행률·재시작과 완료 안내
- 고정 프로그램 경로의 K99 스마트 접수 V3 바로가기와 세탁박사 아이콘 유지
- 앱 시작 시 현재 실행 파일을 가리키는 K99 스마트 접수 V3 바로가기를 질문 없이 생성·갱신
- Iriun 자동 탐색·실행·해당 창 최소화, 미설치는 팝업 없이 건너뜀
- 문자 전체 복사와 숫자 전화번호 문자 주소 연결 후 대상·본문 확인, 기존 초안 보호·자동 전송 금지
- 정산 분석은 일·월·연 공통 핵심 지표·이전 기간 비교·상위 고객 3단 표
- 정산 핵심 표의 내점·수거배달·정액권·그 외 결제 구분과 월별 상위 3~10명 선택
- 도움말 20장·문자·카카오톡·업데이트·기존 업무 기능 보존
- 기존 DB·사진 경로 유지, 프로그램 코드와 업무 데이터 경로 분리

최초 설치: K99-V3-Verification.exe
ZIP이 필요한 경우: ${info.portable}
latest.yml과 K99-auto-update.json은 같은 실행 파일의 크기와 해시를 제공합니다.
독립 자동 교체 업데이터이며 Electron 설치 프로그램을 사용하는 구조가 아닙니다.

실제 Windows 입력기·휴대폰 연결·카메라·프린터 동작은 별도 장비 검증이 필요합니다.

## 이전 휴대용 버전에서 최초 전환
자동 교체 기능이 없는 이전 실행 파일은 원격으로 수정할 수 없습니다.
새 설치 실행 파일을 최초 한 번 내려받아 실행해 주세요. 이후부터는 업데이트 버튼으로 자동 적용됩니다.
처음 전환 시 기존 작업을 저장하고 프로그램과 숨김 서버를 완전히 종료하세요.
이전 서버가 남으면 PC 재시작 후 설치 파일을 실행하세요. 실행 중인 옛 프로그램은 강제 종료하지 않습니다.
기존 DB·사진·설정 폴더는 복사·초기화·덮어쓰기하지 마세요.
`);
console.log(JSON.stringify({ sourceCommit: head, portable: info.portable, sha256: feed.sha256 }));

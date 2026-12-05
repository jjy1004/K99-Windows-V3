import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const tag = process.argv[2];
if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) throw Error("정식 버전 태그를 확인해 주세요.");
const release = path.resolve("generated-artifacts/windows-validation/release");
const info = JSON.parse(fs.readFileSync(path.join(release, "build-info.json"), "utf8"));
const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (info.sourceCommit !== head || info.uncommittedVerification || !/^[a-f0-9]{40}$/.test(head)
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
fs.writeFileSync(path.join(release, "릴리스-안내.md"), `# K99 스마트 접수 V3 · Windows x64 검정판

- GUI 실행 형식과 숨김 백그라운드 서버로 검은 로그 콘솔 창 제거
- 바로가기의 대상·작업 폴더를 현재 압축 해제 폴더로 지정하고 저장 후 재확인
- 이전 검정판 링크는 새 폴더로 갱신하고 다른 프로그램의 링크는 보존
- 도움말 20장·문자·카카오톡·업데이트·기존 업무 기능 보존
- 기존 DB·사진 경로 유지, 새 폴더에 전체 압축 해제 후 실행

권장 다운로드: ${info.portable}
단독 실행 파일도 제공합니다. 설치형이 아닌 휴대용 검정판입니다.

실제 Windows 입력기·휴대폰 연결·카메라·프린터 동작은 별도 장비 검증이 필요합니다.
`);
console.log(JSON.stringify({ sourceCommit: head, portable: info.portable, sha256: feed.sha256 }));

# K99 스마트 접수 V3

## ZIP을 풀고 바로 실행

1. [최신 공개 릴리스](https://github.com/jjy1004/K99-Windows-V3/releases/latest)에서 **K99-V3-Portable-win-x64**로 시작하는 ZIP을 받습니다.
2. 기존 업무를 저장·종료하고 **매장 데이터 폴더가 아닌 새 폴더**에 ZIP을 모두 풉니다.
3. 폴더 안의 **K99-V3-Verification.exe**를 더블클릭합니다. 설치기는 없습니다.

이전 숨김 서버가 남았다면 PC를 재시작하고 기존 V3를 열지 않은 상태에서 실행하세요.

## 함께 제공하는 교육 자료

- 프로그램 도움말과 같은 순서의 고해상도 PNG 28장
- 인쇄·교육용 통합 PDF 28쪽
- 매장맞춤설정, 휴대폰 연결, 문자·카카오톡·접수증, 촬영, 통합관리센터, AI 세탁처방 안내
- 매장맞춤설정 안내 연속 배치, 큰 한글과 행동 순서 중심 구성

## 자료 보호

- 기존 매장 DB·사진 폴더를 이동·덮어쓰기·초기화하지 않습니다.
- D드라이브 없는 신규 PC는 `C:\K99스마트접수_데이터`에 사진·백업 폴더를 준비합니다.
- 연결 대기·오류에도 회원 로그인 입력 화면을 표시하지만, 로그인·PIN·계정 권한 검증은 생략하지 않습니다.
- 카메라·휴대폰 연결·프린터·실매장 자료는 각 매장 장비에서 별도로 확인해야 합니다.
- 받은 파일은 릴리스의 `SHA256SUMS.txt`와 대조하세요. 보안 프로그램이나 학교 보안 정책을 끄지 마세요.

## 공개 소스로 빌드

Node.js 24.22.3과 pnpm 10.26.1을 사용합니다.

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
node scripts/manuals/pdf-from-help.mjs
node scripts/windows-validation/check-public-portable.mjs
node scripts/windows-validation/build-public-portable.mjs
```

PDF 생성에는 Chrome 또는 Chromium이 필요합니다. 릴리스 빌드는 수동 실행만 허용하며, 업무 DB나 실제 고객 자료를 사용하지 않습니다.

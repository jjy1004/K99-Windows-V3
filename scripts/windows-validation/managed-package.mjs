import fs from "node:fs";
import { collectHelpZipEntries } from "../../lib/k99-core/help-images.mjs";
export function managedPackage(binary) {
  return {
    ...collectHelpZipEntries("artifacts/k99-v3/public/help"),
    "K99-V3-Verification.exe": new Uint8Array(binary),
    "세탁박사.ico": new Uint8Array(fs.readFileSync("artifacts/k99-v3/public/icons/setakbaksa.ico")),
    "create-desktop-shortcut.ps1": new TextEncoder().encode("\uFEFF" + fs.readFileSync("scripts/windows-validation/create-desktop-shortcut.ps1", "utf8").replace(/^\uFEFF/, "").replace(/\r?\n/g, "\r\n")),
    "바탕화면-바로가기-만들기.cmd": new TextEncoder().encode(fs.readFileSync("scripts/windows-validation/create-desktop-shortcut.cmd", "utf8").replace(/\r?\n/g, "\r\n")),
    "처음-한번-설치-안내.txt": new TextEncoder().encode("K99 스마트 접수 V3\n\nK99-V3-Verification.exe를 최초 한 번 실행하면 Windows 사용자 프로그램 폴더에 설치하고 바탕화면 바로가기를 만듭니다.\n이후에는 접수 화면의 업데이트 버튼으로 다운로드·교체·재실행이 자동 진행됩니다.\n기존 프로그램에서 작성 중인 내용을 먼저 저장하세요. 처음 전환할 때 기존 숨김 서버가 실행 중이면 안전을 위해 설치하지 않습니다. 기존 프로그램을 완전히 종료하거나 PC 재시작 후 다시 설치하세요.\n\n기존 DB·사진·정액권 자료를 복사·이동·덮어쓰기·삭제하지 마세요. 프로그램 폴더와 자료 폴더는 분리되어 있습니다.\n도움말 PNG 20장은 실행 파일에 내장되어 있습니다.\n"),
    "NOTICE.txt": new Uint8Array(fs.readFileSync("generated-artifacts/windows-validation/payload/NOTICE.txt")),
  };
}

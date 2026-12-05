import fs from "node:fs";
import path from "node:path";
import { archivePaths } from "./k99-paths";

function writableAncestor(target: string) {
  let dir = target;
  while (!fs.existsSync(dir)) {
    const parent = path.win32.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
  if (!fs.statSync(dir).isDirectory()) return false;
  fs.accessSync(dir, fs.constants.W_OK);
  return true;
}

export function captureStorageStatus(
  root: string,
  platform: string = process.platform,
  writable: (target: string) => boolean = writableAncestor,
  overrides?: { intakePhotoPath?: string; comparisonPhotoPath?: string },
) {
  const paths = {
    intakePath: overrides?.intakePhotoPath || archivePaths(root, "", "intake"),
    comparisonPath: overrides?.comparisonPhotoPath || archivePaths(root, "", "comparison"),
  };
  if (platform !== "win32") return {
    ...paths, ready: false, state: "local-required" as const,
    message: "로컬 실행 필요: 현재 서버는 매장 PC의 D드라이브에 접근할 수 없습니다. 사진 경로에 접근 가능한 매장 Windows PC에서 V3 백엔드와 촬영 화면을 함께 실행해 주세요. 저장 창이나 다운로드를 열지 않으며 사진은 저장하지 않습니다.",
  };
  try {
    if (!/^[a-zA-Z]:\\/.test(root) && !/^\\\\[^\\]+\\[^\\]+/.test(root)) throw new Error("절대 경로 필요");
    for (const target of Object.values(paths)) if (!/^[a-zA-Z]:\\/.test(target) && !/^\\\\[^\\]+\\[^\\]+/.test(target)) throw new Error("절대 경로 필요");
    if (!writable(paths.intakePath) || !writable(paths.comparisonPath)) throw new Error("쓰기 권한 필요");
    return { ...paths, ready: true, state: "ready" as const, message: "매장 로컬 경로에 저장 창 없이 자동 저장합니다." };
  } catch {
    return { ...paths, ready: false, state: "path-unavailable" as const, message: "사진 저장 경로에 접근할 수 없습니다. 매장 Windows PC의 드라이브 연결과 폴더 쓰기 권한, 매장 맞춤 설정의 사진 경로를 확인해 주세요. 사진은 저장하지 않았습니다." };
  }
}

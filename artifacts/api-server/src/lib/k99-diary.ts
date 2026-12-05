import path from "node:path";
import { dataRoot, readState } from "./k99-store";
import { monitorVideoPaths } from "./k99-monitor-videos";
import { LaundryDiaryFiles } from "./k99-diary-files";

export function laundryDiary() {
  if (process.platform !== "win32") return new LaundryDiaryFiles({
    storagePath: path.join(dataRoot, "laundry-diary", "entries-v1"),
    backupPath: path.join(dataRoot, "backups", "laundry-diary", "entries-v1"), mode: "preview",
  });
  // 이미 검증된 D 우선/C 부재 대체 규칙만 재사용하며 영상 경로는 변경하지 않는다.
  const root = path.win32.dirname(monitorVideoPaths().root);
  return new LaundryDiaryFiles({
    storagePath: path.win32.join(root, "나의세탁일기", "V3_기록"),
    backupPath: path.win32.join(readState().settings.backupPath || path.win32.join(root, "04_백업"), "나의세탁일기", "V3_기록"),
    mode: "local",
  });
}

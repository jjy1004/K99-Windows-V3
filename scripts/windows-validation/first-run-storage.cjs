const fs = require("node:fs");
const path = require("node:path");
const p = require("./auto-paths.cjs");
const FALLBACK_ROOT = "C:\\K99스마트접수_데이터";
function firstRunStorage({ firstLaunch, platform = process.platform, exists = fs.existsSync, mkdir = fs.mkdirSync,
  validate = folder => { p.ancestry(folder); if (fs.existsSync(folder)) p.plain(folder, true); } } = {}) {
  // 기존 매장의 DB·설정을 조회하거나 수정하지 않는다. 처음 생성하는 검증 프로필에만 전달한다.
  if (!firstLaunch || platform !== "win32") return undefined;
  const hasD = exists("D:\\");
  const root = hasD
    ? exists("D:\\K99과천매장") ? "D:\\K99과천매장" : exists("D:\\K99") ? "D:\\K99" : "D:\\K99과천매장"
    : FALLBACK_ROOT;
  const intake = path.win32.join(root, "01_고객세탁사진"), legacyIntake = path.win32.join(root, "01_접수사진");
  const result = { archiveRoot: root,
    intakePhotoPath: exists(intake) || !exists(legacyIntake) ? intake : legacyIntake,
    comparisonPhotoPath: path.win32.join(root, "02_세탁전후사진"),
    backupPath: path.win32.join(root, "04_백업", "V3_검증용") };
  if (!hasD) {
    // 새 C 드라이브 폴더만 준비한다. 기존 파일을 열거나 이동·초기화하지 않는다.
    const folders = [root, result.intakePhotoPath, result.comparisonPhotoPath, result.backupPath];
    try {
      for (const folder of folders) validate(folder);
      for (const folder of folders) if (!exists(folder)) mkdir(folder, { recursive: true });
    } catch {
      throw Error("신규 매장 자료 폴더 C:\\K99스마트접수_데이터를 준비하지 못했습니다. C드라이브 쓰기 권한과 연결 폴더 여부를 확인해 주세요. 기존 매장 DB와 사진은 이동하거나 초기화하지 않았습니다.");
    }
  }
  return result;
}
module.exports = { firstRunStorage, FALLBACK_ROOT };

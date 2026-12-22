const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const p = require("./auto-paths.cjs");
const FALLBACK_ROOT = "C:\\K99";
const FALLBACK_FOLDER_NAME = "K99";
const FORBIDDEN_FOLDER_VARIANTS = ["K99 과천점", "1 접수 사진"];

function assertNoForbiddenFolderVariant(targetPath) {
  const normalized = String(targetPath || "");
  for (const variant of FORBIDDEN_FOLDER_VARIANTS) {
    if (normalized.includes(variant)) {
      throw new Error(`허용되지 않는 폴더 변형 경로("${variant}")는 생성할 수 없습니다: ${normalized}`);
    }
  }
}

function buildStoragePaths(root, exists) {
  assertNoForbiddenFolderVariant(root);
  const stdIntake = path.win32.join(root, "01_접수사진"), legacyIntake = path.win32.join(root, "01_고객세탁사진");
  const stdBackup = path.win32.join(root, "04_백업"), legacyBackup = path.win32.join(root, "03_데이터백업");
  const stdVideo = path.win32.join(root, "03_모니터영상");
  const legacyVideo = [path.win32.join(root, "03_고객모니터영상"), path.win32.join(root, "02_모니터 영상")].find((p) => exists(p));
  return {
    archiveRoot: root,
    intakePhotoPath: exists(stdIntake) ? stdIntake : exists(legacyIntake) ? legacyIntake : stdIntake,
    comparisonPhotoPath: path.win32.join(root, "02_세탁전후사진"),
    videoPath: exists(stdVideo) ? stdVideo : legacyVideo ?? stdVideo,
    backupRootPath: exists(stdBackup) ? stdBackup : exists(legacyBackup) ? legacyBackup : stdBackup,
    backupPath: path.win32.join(exists(legacyBackup) && !exists(stdBackup) ? legacyBackup : stdBackup, "V3_검증용"),
    etcPath: path.win32.join(root, "05_기타"),
  };
}

function defaultWritableCheck(folder) {
  const probe = path.win32.join(folder, `.k99-write-check-${randomUUID()}.tmp`);
  fs.writeFileSync(probe, "ok", { flag: "wx", mode: 0o600 });
  try { fs.unlinkSync(probe); } catch {}
}

function prepareFallbackRoot(root, { exists, mkdir, validate, checkWritable }) {
  const result = buildStoragePaths(root, exists);
  const folders = [root, result.intakePhotoPath, result.comparisonPhotoPath, result.videoPath, result.backupRootPath, result.etcPath];
  for (const folder of folders) {
    assertNoForbiddenFolderVariant(folder);
    validate(folder);
  }
  for (const folder of folders) if (!exists(folder)) mkdir(folder, { recursive: true });
  if (checkWritable) checkWritable(root);
  return {
    archiveRoot: result.archiveRoot,
    intakePhotoPath: result.intakePhotoPath,
    comparisonPhotoPath: result.comparisonPhotoPath,
    backupPath: result.backupPath,
  };
}

function firstRunStorage({ firstLaunch, platform = process.platform, exists = fs.existsSync, mkdir = fs.mkdirSync,
  localAppData = process.env.LOCALAPPDATA,
  checkWritable = mkdir === fs.mkdirSync ? defaultWritableCheck : undefined,
  validate = folder => { p.ancestry(folder); if (fs.existsSync(folder)) p.plain(folder, true); } } = {}) {
  // 기존 매장의 DB·설정을 조회하거나 수정하지 않는다. 처음 생성하는 검증 프로필에만 전달한다.
  if (!firstLaunch || platform !== "win32") return undefined;
  const hasD = exists("D:\\");
  if (hasD) {
    // 기존 운영 매장(D:\K99과천매장)이 이미 존재할 때만 보존하고, 신규 기본 상위 폴더는 D:\K99로 고정한다.
    const root = exists("D:\\K99과천매장") ? "D:\\K99과천매장" : "D:\\K99";
    const built = buildStoragePaths(root, exists);
    return {
      archiveRoot: built.archiveRoot,
      intakePhotoPath: built.intakePhotoPath,
      comparisonPhotoPath: built.comparisonPhotoPath,
      backupPath: built.backupPath,
    };
  }
  // C:\K99과천매장 또는 C:\K99 기존 운영 루트가 이미 있으면 우선 보존한다.
  const existingCRoot = exists("C:\\K99과천매장") ? "C:\\K99과천매장" : exists("C:\\K99") ? "C:\\K99" : null;
  if (existingCRoot) {
    const built = buildStoragePaths(existingCRoot, exists);
    return {
      archiveRoot: built.archiveRoot,
      intakePhotoPath: built.intakePhotoPath,
      comparisonPhotoPath: built.comparisonPhotoPath,
      backupPath: built.backupPath,
    };
  }
  // D 드라이브 부재 시 C:\K99 우선 준비, 권한·쓰기 실패 시 %LOCALAPPDATA%\K99로 안전 폴백한다.
  try {
    return prepareFallbackRoot(FALLBACK_ROOT, { exists, mkdir, validate, checkWritable });
  } catch (primaryError) {
    const userBase = typeof localAppData === "string" ? localAppData.trim() : "";
    if (userBase && path.win32.isAbsolute(userBase)) {
      const userFallback = path.win32.join(userBase, FALLBACK_FOLDER_NAME);
      try {
        return prepareFallbackRoot(userFallback, { exists, mkdir, validate, checkWritable });
      } catch { /* 아래 통합 안내로 전환한다. */ }
    }
    throw Error("신규 매장 자료 폴더 C:\\K99 및 사용자 폴더(%LOCALAPPDATA%\\K99)를 준비하지 못했습니다. 디스크 쓰기 권한과 연결 폴더 여부를 확인해 주세요. 기존 매장 DB와 사진은 이동하거나 초기화하지 않았습니다.", { cause: primaryError });
  }
}
module.exports = { firstRunStorage, FALLBACK_ROOT, FALLBACK_FOLDER_NAME, FORBIDDEN_FOLDER_VARIANTS, assertNoForbiddenFolderVariant };

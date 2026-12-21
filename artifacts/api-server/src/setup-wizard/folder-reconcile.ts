import fs from "node:fs";
import path from "node:path";

export const STANDARD_STORE_FOLDERS = [
  "01_접수사진",
  "02_세탁전후사진",
  "02_모니터 영상",
  "04_백업",
  "05_기타",
] as const;

export const MONITOR_VIDEO_ROOT_FOLDER = "02_모니터 영상";
export const MONITOR_VIDEO_LEGACY_HEALTHY_ALIASES = ["03_고객모니터영상", "03_모니터영상"] as const;
export const INTAKE_LEGACY_HEALTHY_ALIASES = ["01_고객세탁사진"] as const;
export const BACKUP_LEGACY_HEALTHY_ALIASES = ["03_데이터백업"] as const;
export const MONITOR_INDIVIDUAL_SUBFOLDER = "개별안내영상";

/** 중복/구버전 폴더 -> 표준 경로 매핑 (확장자 .mp4 강제 추가 금지, 기존 운영 폴더 01_고객세탁사진·02_세탁전후사진·03_데이터백업은 절대 변경·이동 금지) */
export const LEGACY_DUPLICATE_FOLDER_MAP: Readonly<Record<string, readonly string[]>> = {
  "1. 세탁 접수 사진": ["01_접수사진"],
  "2. 세탁 전후 사진": ["02_세탁전후사진"],
  "3. 영상 정보": ["02_모니터 영상"],
  "4. 백업 정보": ["04_백업"],
  "5. 기타": ["05_기타"],
  "03_모니터영상": ["02_모니터 영상"],
  "03_고객모니터영상": ["02_모니터 영상"],
  개별안내영상: ["02_모니터 영상", "개별안내영상"],
};

const GUIDE_VIDEO_PREFIX_RE = /^0?[1-4][_\s.-]+.+/u;

export interface FolderHealthReport {
  root: string;
  isHealthy: boolean;
  missingStandardFolders: string[];
  missingIndividualSubfolder: boolean;
  duplicateLegacyFolders: string[];
  misplacedGuideVideosInPromo: string[];
}

export interface ReconcileAction {
  kind: "create_dir" | "migrate_file" | "skip_existing_file" | "move_misplaced_guide" | "backup_and_remove_legacy_dir";
  from?: string;
  to?: string;
  detail: string;
}

export interface ReconcileResult {
  root: string;
  dryRun: boolean;
  changed: boolean;
  skippedReason?: "already_healthy";
  backupDir?: string;
  healthBefore: FolderHealthReport;
  healthAfter: FolderHealthReport;
  actions: ReconcileAction[];
  logs: string[];
}

/**
 * 매장 루트 폴더의 정상/비정상 상태를 읽기 전용으로 진단한다.
 * - 신규 표준('02_모니터 영상') 완비 매장뿐만 아니라 기존 정상 완비 매장('03_고객모니터영상' 또는 '03_모니터영상' 단일 구성 + 중복/오배치 0건)도 isHealthy=true로 0건 무수정 보호한다.
 */
export function inspectStoreFolderHealth(root: string): FolderHealthReport {
  const dirExists = (p: string) => fs.existsSync(p) && fs.statSync(p).isDirectory();
  const hasNewVideoDir = dirExists(path.join(root, MONITOR_VIDEO_ROOT_FOLDER));
  const existingAliases = MONITOR_VIDEO_LEGACY_HEALTHY_ALIASES.filter((a) => dirExists(path.join(root, a)));

  // 기존 정상 완비 매장 별칭(01_고객세탁사진, 03_데이터백업, 03_고객모니터영상/03_모니터영상)은 무수정 보호
  const activeVideoFolder =
    !hasNewVideoDir && existingAliases.length === 1 ? existingAliases[0]! : MONITOR_VIDEO_ROOT_FOLDER;
  const activeIntakeFolder =
    !dirExists(path.join(root, "01_접수사진")) &&
    INTAKE_LEGACY_HEALTHY_ALIASES.some((a) => dirExists(path.join(root, a)))
      ? INTAKE_LEGACY_HEALTHY_ALIASES.find((a) => dirExists(path.join(root, a)))!
      : "01_접수사진";
  const activeBackupFolder =
    !dirExists(path.join(root, "04_백업")) &&
    BACKUP_LEGACY_HEALTHY_ALIASES.some((a) => dirExists(path.join(root, a)))
      ? BACKUP_LEGACY_HEALTHY_ALIASES.find((a) => dirExists(path.join(root, a)))!
      : "04_백업";

  const missingStandardFolders: string[] = [];
  for (const name of STANDARD_STORE_FOLDERS) {
    const checkName =
      name === MONITOR_VIDEO_ROOT_FOLDER
        ? activeVideoFolder
        : name === "01_접수사진"
          ? activeIntakeFolder
          : name === "04_백업"
            ? activeBackupFolder
            : name;
    if (!dirExists(path.join(root, checkName))) {
      missingStandardFolders.push(name);
    }
  }

  const individualDir = path.join(root, activeVideoFolder, MONITOR_INDIVIDUAL_SUBFOLDER);
  const missingIndividualSubfolder = !dirExists(individualDir);

  const duplicateLegacyFolders: string[] = [];
  if (dirExists(root)) {
    for (const legacyName of Object.keys(LEGACY_DUPLICATE_FOLDER_MAP)) {
      // 기존 정상 완비 매장의 단독 별칭 폴더는 오염 폴더로 취급하지 않는다
      if (legacyName === activeVideoFolder) continue;
      if (dirExists(path.join(root, legacyName))) {
        duplicateLegacyFolders.push(legacyName);
      }
    }
  }

  // 만약 번호형 중복 폴더 등 다른 오염이 함께 존재하면 기존 별칭(03_고객모니터영상 등)도 표준 '02_모니터 영상'으로 일괄 통합 대상에 포함
  if (duplicateLegacyFolders.length > 0 && activeVideoFolder !== MONITOR_VIDEO_ROOT_FOLDER) {
    if (!duplicateLegacyFolders.includes(activeVideoFolder)) {
      duplicateLegacyFolders.push(activeVideoFolder);
    }
    if (!hasNewVideoDir && !missingStandardFolders.includes(MONITOR_VIDEO_ROOT_FOLDER)) {
      missingStandardFolders.push(MONITOR_VIDEO_ROOT_FOLDER);
    }
  }

  const misplacedGuideVideosInPromo: string[] = [];
  const promoDir = path.join(root, activeVideoFolder);
  if (dirExists(promoDir)) {
    for (const entry of fs.readdirSync(promoDir, { withFileTypes: true })) {
      if (entry.isFile() && GUIDE_VIDEO_PREFIX_RE.test(entry.name.normalize("NFC").trim())) {
        misplacedGuideVideosInPromo.push(entry.name);
      }
    }
  }

  const isHealthy =
    missingStandardFolders.length === 0 &&
    !missingIndividualSubfolder &&
    duplicateLegacyFolders.length === 0 &&
    misplacedGuideVideosInPromo.length === 0;

  return {
    root,
    isHealthy,
    missingStandardFolders,
    missingIndividualSubfolder,
    duplicateLegacyFolders,
    misplacedGuideVideosInPromo,
  };
}

function collectFilesRecursively(baseDir: string, relPrefix = ""): { relPath: string; fullPath: string }[] {
  const out: { relPath: string; fullPath: string }[] = [];
  if (!fs.existsSync(baseDir)) return out;
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const rel = relPrefix ? path.join(relPrefix, entry.name) : entry.name;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursively(full, rel));
    } else if (entry.isFile()) {
      out.push({ relPath: rel, fullPath: full });
    }
  }
  return out;
}

/**
 * 비정상·중복·미설정 상태가 감지된 매장에 한해서만 표준 5대 폴더로 안전 복구·정리한다.
 * - 이미 정상 구성된 매장(isHealthy=true)은 단 1건도 건드리지 않고 즉시 반환한다.
 * - 기존 정상 파일은 절대 덮어쓰지 않으며, .mp4 확장자를 강제로 붙이지 않는다.
 * - 중복/구버전 폴더 제거 전 04_백업/_정리백업_<timestamp>/에 안전 백업한다.
 */
export function reconcileStoreFolders(
  root: string,
  options: { dryRun?: boolean; timestamp?: string } = {},
): ReconcileResult {
  const dryRun = options.dryRun === true;
  const actions: ReconcileAction[] = [];
  const logs: string[] = [];

  const healthBefore = inspectStoreFolderHealth(root);
  if (healthBefore.isHealthy) {
    logs.push(`[가드레일] 이미 정상 구성된 매장 폴더입니다. 변경 없이 보호합니다: ${root}`);
    return {
      root,
      dryRun,
      changed: false,
      skippedReason: "already_healthy",
      healthBefore,
      healthAfter: healthBefore,
      actions,
      logs,
    };
  }

  const stamp = options.timestamp ?? new Date().toISOString().replace(/[:.]/g, "-");
  const backupBase = path.join(root, "04_백업", `_정리백업_${stamp}`);
  let backupUsed = false;

  // 1) 누락된 표준 5대 폴더 및 03_고객모니터영상/개별안내영상 생성
  for (const name of healthBefore.missingStandardFolders) {
    const target = path.join(root, name);
    actions.push({ kind: "create_dir", to: target, detail: `표준 폴더 생성: ${name}` });
    logs.push(`${dryRun ? "[DRY-RUN] " : ""}표준 폴더 생성: ${target}`);
    if (!dryRun) fs.mkdirSync(target, { recursive: true });
  }
  if (healthBefore.missingIndividualSubfolder) {
    const individualDir = path.join(root, MONITOR_VIDEO_ROOT_FOLDER, MONITOR_INDIVIDUAL_SUBFOLDER);
    actions.push({
      kind: "create_dir",
      to: individualDir,
      detail: `개별안내영상 하위 폴더 생성: ${MONITOR_VIDEO_ROOT_FOLDER}/${MONITOR_INDIVIDUAL_SUBFOLDER}`,
    });
    logs.push(`${dryRun ? "[DRY-RUN] " : ""}하위 폴더 생성: ${individualDir}`);
    if (!dryRun) fs.mkdirSync(individualDir, { recursive: true });
  }

  // 2) 중복/구버전 폴더 내부 파일을 표준 경로로 안전 이관·병합 (기존 파일 덮어쓰기 금지, 확장자 변경 금지)
  for (const legacyName of healthBefore.duplicateLegacyFolders) {
    const targetParts = LEGACY_DUPLICATE_FOLDER_MAP[legacyName]!;
    const legacyDir = path.join(root, legacyName);
    const targetDir = path.join(root, ...targetParts);
    const files = collectFilesRecursively(legacyDir);

    for (const file of files) {
      // 03_모니터영상/3. 영상 정보 직하위의 01~04 파일은 개별안내영상 하위로 자동 분류
      const isDirectChild = !file.relPath.includes(path.sep);
      const isVideoTarget = targetParts[0] === MONITOR_VIDEO_ROOT_FOLDER && targetParts.length === 1;
      const destPath =
        isVideoTarget && isDirectChild && GUIDE_VIDEO_PREFIX_RE.test(file.relPath.normalize("NFC").trim())
          ? path.join(root, MONITOR_VIDEO_ROOT_FOLDER, MONITOR_INDIVIDUAL_SUBFOLDER, file.relPath)
          : path.join(targetDir, file.relPath);

      if (fs.existsSync(destPath)) {
        actions.push({
          kind: "skip_existing_file",
          from: file.fullPath,
          to: destPath,
          detail: `기존 정상 파일 보존(덮어쓰기 금지): ${destPath}`,
        });
        logs.push(`${dryRun ? "[DRY-RUN] " : ""}기존 파일 보존: ${destPath}`);
        continue;
      }

      actions.push({
        kind: "migrate_file",
        from: file.fullPath,
        to: destPath,
        detail: `이관·병합(확장자 유지): ${legacyName}/${file.relPath} -> ${path.relative(root, destPath)}`,
      });
      logs.push(`${dryRun ? "[DRY-RUN] " : ""}파일 이관: ${file.fullPath} -> ${destPath}`);
      if (!dryRun) {
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.copyFileSync(file.fullPath, destPath);
      }
    }

    // 중복 폴더 원본을 04_백업/_정리백업_<timestamp>/에 안전 백업 후 제거
    const backupTarget = path.join(backupBase, legacyName);
    backupUsed = true;
    actions.push({
      kind: "backup_and_remove_legacy_dir",
      from: legacyDir,
      to: backupTarget,
      detail: `안전 백업 후 중복 폴더 제거: ${legacyName}`,
    });
    logs.push(`${dryRun ? "[DRY-RUN] " : ""}백업 후 제거: ${legacyDir} -> ${backupTarget}`);
    if (!dryRun) {
      fs.mkdirSync(path.dirname(backupTarget), { recursive: true });
      fs.cpSync(legacyDir, backupTarget, { recursive: true });
      fs.rmSync(legacyDir, { recursive: true, force: true });
    }
  }

  // 3) 03_고객모니터영상 직하위에 잘못 놓인 01~04 개별안내영상을 개별안내영상 하위로 안전 이동
  const promoDir = path.join(root, MONITOR_VIDEO_ROOT_FOLDER);
  const individualDir = path.join(promoDir, MONITOR_INDIVIDUAL_SUBFOLDER);
  for (const fileName of healthBefore.misplacedGuideVideosInPromo) {
    const src = path.join(promoDir, fileName);
    const dest = path.join(individualDir, fileName);
    if (fs.existsSync(dest)) {
      actions.push({
        kind: "skip_existing_file",
        from: src,
        to: dest,
        detail: `개별안내영상 기존 파일 보존: ${dest}`,
      });
      logs.push(`${dryRun ? "[DRY-RUN] " : ""}개별안내영상 기존 파일 보존: ${dest}`);
      continue;
    }
    actions.push({
      kind: "move_misplaced_guide",
      from: src,
      to: dest,
      detail: `오배치 개별안내영상 이동(확장자 유지): ${fileName}`,
    });
    logs.push(`${dryRun ? "[DRY-RUN] " : ""}오배치 안내영상 이동: ${src} -> ${dest}`);
    if (!dryRun) {
      fs.mkdirSync(individualDir, { recursive: true });
      fs.renameSync(src, dest);
    }
  }

  const healthAfter = dryRun ? healthBefore : inspectStoreFolderHealth(root);
  return {
    root,
    dryRun,
    changed: actions.length > 0 && !dryRun,
    backupDir: backupUsed ? backupBase : undefined,
    healthBefore,
    healthAfter,
    actions,
    logs,
  };
}

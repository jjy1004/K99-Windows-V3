import fs from "node:fs";
import path from "node:path";

export const STANDARD_STORE_FOLDERS = [
  "01_접수사진",
  "02_세탁전후사진",
  "03_모니터영상",
  "04_백업",
  "05_기타",
] as const;

export const MONITOR_VIDEO_ROOT_FOLDER = "03_모니터영상";
export const MONITOR_INDIVIDUAL_SUBFOLDER = "개별안내영상";

/** 기존 운영 폴더 호환 별칭 (이미 존재하면 이름 변경·이동·_정리백업_·중복 생성을 0건으로 건너뛴다) */
export const INTAKE_LEGACY_HEALTHY_ALIASES = ["01_고객세탁사진"] as const;
export const MONITOR_VIDEO_LEGACY_HEALTHY_ALIASES = ["03_고객모니터영상", "02_모니터 영상"] as const;
export const BACKUP_LEGACY_HEALTHY_ALIASES = ["03_데이터백업"] as const;

const SLOT_ALIASES: Readonly<Record<(typeof STANDARD_STORE_FOLDERS)[number], readonly string[]>> = {
  "01_접수사진": INTAKE_LEGACY_HEALTHY_ALIASES,
  "02_세탁전후사진": [],
  "03_모니터영상": MONITOR_VIDEO_LEGACY_HEALTHY_ALIASES,
  "04_백업": BACKUP_LEGACY_HEALTHY_ALIASES,
  "05_기타": [],
};

export interface FolderHealthReport {
  root: string;
  isHealthy: boolean;
  missingStandardFolders: string[];
  missingIndividualSubfolder: boolean;
  duplicateLegacyFolders: string[];
  misplacedGuideVideosInPromo: string[];
}

export interface ReconcileAction {
  kind: "create_dir";
  to: string;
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

function resolveExistingSlotFolder(root: string, standardName: (typeof STANDARD_STORE_FOLDERS)[number]): string | null {
  const dirExists = (p: string) => fs.existsSync(p) && fs.statSync(p).isDirectory();
  if (dirExists(path.join(root, standardName))) return standardName;
  for (const alias of SLOT_ALIASES[standardName]) {
    if (dirExists(path.join(root, alias))) return alias;
  }
  return null;
}

/**
 * 매장 루트 폴더의 누락 상태를 읽기 전용으로 진단한다.
 * - 표준 5대 폴더(01_접수사진, 02_세탁전후사진, 03_모니터영상, 04_백업, 05_기타) 또는
 *   기존 운영 별칭(01_고객세탁사진, 03_고객모니터영상, 02_모니터 영상, 03_데이터백업)이 이미 존재하면 정상(isHealthy=true)으로 판정한다.
 * - 기존 폴더에 대한 이름 변경·이동·_정리백업_ 생성·중복 생성은 일절 계획하지 않는다.
 */
export function inspectStoreFolderHealth(root: string): FolderHealthReport {
  const dirExists = (p: string) => fs.existsSync(p) && fs.statSync(p).isDirectory();
  const missingStandardFolders: string[] = [];

  for (const name of STANDARD_STORE_FOLDERS) {
    if (!resolveExistingSlotFolder(root, name)) {
      missingStandardFolders.push(name);
    }
  }

  const activeVideoFolder = resolveExistingSlotFolder(root, MONITOR_VIDEO_ROOT_FOLDER) ?? MONITOR_VIDEO_ROOT_FOLDER;
  const individualDir = path.join(root, activeVideoFolder, MONITOR_INDIVIDUAL_SUBFOLDER);
  const missingIndividualSubfolder = !dirExists(individualDir);

  const isHealthy = missingStandardFolders.length === 0 && !missingIndividualSubfolder;

  return {
    root,
    isHealthy,
    missingStandardFolders,
    missingIndividualSubfolder,
    duplicateLegacyFolders: [],
    misplacedGuideVideosInPromo: [],
  };
}

/**
 * 멱등성 보장 폴더 준비 함수 (누락 폴더 생성 전용).
 * - 기존 표준 폴더나 기존 운영 폴더(01_고객세탁사진, 03_데이터백업, 03_고객모니터영상 등)가 이미 존재하면
 *   이름 변경, 이동, _정리백업_ 생성, 중복 생성을 0건으로 건너뛴다.
 * - 누락된 표준 폴더(또는 영상 폴더 하위 개별안내영상)가 있을 때만 해당 폴더를 생성한다.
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
    logs.push(`[멱등성 가드] 표준/기존 운영 폴더가 이미 모두 존재합니다. 변경 0건으로 건너뜁니다: ${root}`);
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

  for (const name of healthBefore.missingStandardFolders) {
    const target = path.join(root, name);
    actions.push({ kind: "create_dir", to: target, detail: `누락된 표준 폴더 생성: ${name}` });
    logs.push(`${dryRun ? "[DRY-RUN] " : ""}표준 폴더 생성: ${target}`);
    if (!dryRun) fs.mkdirSync(target, { recursive: true });
  }

  if (healthBefore.missingIndividualSubfolder) {
    const activeVideoFolder = resolveExistingSlotFolder(root, MONITOR_VIDEO_ROOT_FOLDER) ?? MONITOR_VIDEO_ROOT_FOLDER;
    const individualDir = path.join(root, activeVideoFolder, MONITOR_INDIVIDUAL_SUBFOLDER);
    actions.push({
      kind: "create_dir",
      to: individualDir,
      detail: `개별안내영상 하위 폴더 생성: ${activeVideoFolder}/${MONITOR_INDIVIDUAL_SUBFOLDER}`,
    });
    logs.push(`${dryRun ? "[DRY-RUN] " : ""}하위 폴더 생성: ${individualDir}`);
    if (!dryRun) fs.mkdirSync(individualDir, { recursive: true });
  }

  const healthAfter = dryRun ? healthBefore : inspectStoreFolderHealth(root);
  return {
    root,
    dryRun,
    changed: actions.length > 0 && !dryRun,
    healthBefore,
    healthAfter,
    actions,
    logs,
  };
}

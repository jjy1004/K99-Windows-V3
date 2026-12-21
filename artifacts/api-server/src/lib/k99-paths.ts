import fs from "node:fs";
import path from "node:path";

export const DEFAULT_ARCHIVE_ROOT = "D:\\K99과천매장";
export const INTAKE_FOLDER = "01_고객세탁사진";
export const COMPARISON_FOLDER = "02_세탁전후사진";
export const BACKUP_FOLDER = "03_데이터백업";

export const INTAKE_FOLDER_ALIASES = ["01_고객세탁사진", "01_접수사진"] as const;
export const BACKUP_FOLDER_ALIASES = ["03_데이터백업", "04_백업"] as const;

const defaultDirExists = (target: string) => {
  try { return fs.existsSync(target) && fs.statSync(target).isDirectory(); } catch { return false; }
};

/**
 * 기존 운영 폴더가 이미 존재하면 이름 변경·중복 생성 없이 기존 폴더명을 우선 해석한다.
 * 둘 다 없으면 preferred 기본명을 반환한다.
 */
export function resolveExistingSubfolder(
  root: string,
  preferred: string,
  aliases: readonly string[],
  exists: (p: string) => boolean = defaultDirExists,
) {
  if (process.platform === "win32" || exists !== defaultDirExists) {
    if (exists(path.win32.join(root, preferred))) return preferred;
    for (const alt of aliases) {
      if (alt !== preferred && exists(path.win32.join(root, alt))) return alt;
    }
  }
  return preferred;
}

export function resolveIntakeFolderName(root: string, exists: (p: string) => boolean = defaultDirExists) {
  return resolveExistingSubfolder(root, INTAKE_FOLDER, INTAKE_FOLDER_ALIASES, exists);
}

export function resolveBackupFolderName(root: string, exists: (p: string) => boolean = defaultDirExists) {
  return resolveExistingSubfolder(root, BACKUP_FOLDER, BACKUP_FOLDER_ALIASES, exists);
}

/**
 * 명시된 archiveRoot가 없을 때 이미 운영 중인 D:\K99과천매장 / D:\K99 / C:\K99 루트를 우선 보존한다.
 */
export function resolveExistingArchiveRoot(
  exists: (p: string) => boolean = defaultDirExists,
  driveExists: (d: string) => boolean = (d) => fs.existsSync(d),
) {
  for (const candidate of ["D:\\K99과천매장", "D:\\K99", "C:\\K99과천매장", "C:\\K99"]) {
    if (exists(candidate)) return candidate;
  }
  return driveExists("D:\\") ? DEFAULT_ARCHIVE_ROOT : "C:\\K99과천매장";
}

export function koreanDay(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" })
    .format(date).replace(/-/g, "");
}

export function safeSegment(input: string) {
  const value = input.normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "").slice(0, 90);
  return !value || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(value)
    ? `_${value || "이름없음"}` : value;
}

export function customerFolder(date: Date, name: string, phone: string) {
  const suffix = phone.replace(/\D/g, "").slice(-4);
  if (suffix.length !== 4) throw new Error("전화번호 뒷4자리가 필요합니다.");
  return `${koreanDay(date)}_${safeSegment(name)}_${suffix}`;
}

export function archivePaths(root: string, folder: string, kind: "intake" | "comparison") {
  return path.win32.join(root, kind === "comparison" ? COMPARISON_FOLDER : INTAKE_FOLDER, folder);
}
export function configuredPhotoPath(settings: { archiveRoot: string; intakePhotoPath?: string; comparisonPhotoPath?: string }, folder: string, kind: "intake" | "comparison") {
  const base = kind === "comparison" ? settings.comparisonPhotoPath : settings.intakePhotoPath;
  return base ? path.win32.join(base, folder) : archivePaths(settings.archiveRoot, folder, kind);
}

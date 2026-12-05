import path from "node:path";

export const DEFAULT_ARCHIVE_ROOT = "D:\\K99과천매장";
export const INTAKE_FOLDER = "01_고객세탁사진";
export const COMPARISON_FOLDER = "02_세탁전후사진";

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

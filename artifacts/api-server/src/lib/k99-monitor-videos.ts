import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { MonitorVideoEntry, MonitorVideoLibrary, MonitorVideoSlot } from "@workspace/api-zod";
import { fail } from "./k99-types";
import { readState } from "./k99-store";
import {
  isPathInsideRoot,
  monitorVideoPaths,
  prepareAndOpenVideoFolder,
  foregroundVideoExplorer,
} from "./k99-monitor-video-folders";
export { monitorVideoPaths } from "./k99-monitor-video-folders";

function safeConfiguredArchiveRoot(): string | undefined {
  try {
    return readState().settings.archiveRoot;
  } catch {
    return undefined;
  }
}

const defaults = [
  [1, "value", "pricing", "세탁 가격 안내"], [2, "process", "laundry", "세탁 안내"],
  [3, "water", "dry", "드라이세탁 안내"], [4, "sneakers", "sneakers", "프리미엄 운동화"],
  [5, "promo", "waiting", "대기 홍보 영상"],
] as const;
type Folder = "individual" | "promo";
export type VideoFile = { folder: Folder; name: string; path: string; size: number; mtime: number };

const IGNORE_TEMP_FILE_RE = /^(?:\.|~\$)|(?:\.(?:tmp|part|crdownload|download|partial))$/i;

/** 실제 MP4(ISO BMFF) 파일 헤더(offset 4~7 === "ftyp") 여부를 읽기 전용으로 확인한다. */
export function hasMp4FtypHeader(fd: number, readFn: typeof fs.readSync = fs.readSync): boolean {
  try {
    const header = Buffer.alloc(12);
    const bytesRead = readFn(fd, header, 0, 12, 0);
    return bytesRead >= 8 && header.toString("ascii", 4, 8) === "ftyp";
  } catch {
    return false;
  }
}

export const videoBaseName = (name: string) => name.normalize("NFC").trim().replace(/(?:\.mp4)+$/i, "").trim();
/**
 * 1~4번 자유제목 파싱:
 * - 01_소개톡, 01_세탁 가격 안내, 1. 세탁안내, 02-세탁과정, 03)드라이, 04번_운동화, 01가격안내 등 모두 인식
 * - 10_... 같은 두 자리 이상 숫자는 (?=[^\d])로 차단한다.
 * - .mp4 확장자 미부여 규칙 유지 (확장자가 없어도 동일 인식).
 */
const guide = (name: string) => videoBaseName(name).match(/^0?([1-4])(?:[_\s.\-＿)번]+|(?=[^\d]))(.+)$/u);
const promoPrefixRe = /^0?5(?:[_\s.\-＿)번]+|(?=[^\d]))(.+)$/u;
const version = (f: VideoFile) => createHash("sha256").update(JSON.stringify([f.path, f.size, f.mtime])).digest("hex").slice(0, 16);

export function selectMonitorVideos(files: VideoFile[]) {
  const selected = new Map<number, VideoFile>();
  const entries: MonitorVideoEntry[] = files.map(f => ({ folder: f.folder, name: f.name, baseName: videoBaseName(f.name), slot: f.folder === "individual" ? Number(guide(f.name)?.[1]) || null : 5, selected: false, warning: "" }));
  const slots: MonitorVideoSlot[] = defaults.map(([number, key, legacyKey, title]) => ({ number, key, legacyKey, title, source: "default", url: null, warning: "" }));
  for (const slot of slots.slice(0, 4)) {
    const matches = files.filter(f => f.folder === "individual" && Number(guide(f.name)?.[1]) === slot.number);
    if (matches.length === 1) {
      const file = matches[0]!;
      slot.title = guide(file.name)![2]!.trim(); slot.source = "replacement"; selected.set(slot.number, file);
    } else if (matches.length > 1) slot.warning = `${slot.number}번 파일이 ${matches.length}개입니다. 하나만 남긴 뒤 새로고침하세요. 그동안 기본값을 사용합니다.`;
  }
  const promos = files.filter(f => f.folder === "promo" && videoBaseName(f.name) && !guide(f.name))
    .sort((a, b) => Number(promoPrefixRe.test(videoBaseName(b.name))) - Number(promoPrefixRe.test(videoBaseName(a.name)))
      || a.name.localeCompare(b.name, "ko", { numeric: true }) || a.name.localeCompare(b.name));
  if (promos[0]) {
    const file = promos[0], slot = slots[4]!;
    const matchedPromo = videoBaseName(file.name).match(promoPrefixRe);
    slot.title = matchedPromo ? matchedPromo[1]!.trim() : videoBaseName(file.name);
    slot.source = "promo"; selected.set(5, file);
    if (promos.length > 1) slot.warning = `대기 홍보 파일 ${promos.length}개 중 05_제목 형식을 우선하고, 같은 우선순위에서는 파일명 순 첫 파일을 연결합니다.`;
  }
  entries.forEach((entry, i) => {
    const f = files[i]!;
    entry.selected = [...selected.values()].includes(f);
    if (f.folder === "individual" && entry.slot === null) entry.warning = "01_소개톡 ~ 04_항목톡 형식이 아니므로 안내 영상에 적용하지 않습니다.";
    if (f.folder === "promo" && guide(f.name)) { entry.slot = null; entry.warning = "1~4번 파일은 개별안내영상 폴더로 옮겨 주세요."; }
    if (entry.slot && slots[entry.slot - 1]?.warning) entry.warning = slots[entry.slot - 1]!.warning;
  });
  for (const slot of slots) {
    const f = selected.get(slot.number);
    if (f) slot.url = `/api/videos/files/${slot.number}/${version(f)}.mp4`;
  }
  return { slots, entries, selected };
}

let snapshot: { library: MonitorVideoLibrary; selected: Map<number, VideoFile> } | undefined;

function insideRoot(file: string, root: string) {
  if (!isPathInsideRoot(file, root)) throw fail("영상 폴더 밖으로 연결된 경로는 읽지 않습니다.");
}

/**
 * 단일 영상 디렉터리 안전 스캔.
 * - USB 복사 중 잠금 파일(EBUSY/EACCES/EPERM)이나 부분·임시 파일(.tmp/.part/.crdownload/0바이트)이 있더라도
 *   해당 파일 1건만 경고로 제외하고 나머지 정상 영상 파일은 100% 반영한다.
 */
export function scanVideoDirectory(
  dir: string,
  root: string,
  folder: Folder,
  warnings: string[],
  io: {
    existsSync?: typeof fs.existsSync;
    readdirSync?: typeof fs.readdirSync;
    statSync?: typeof fs.statSync;
    openSync?: typeof fs.openSync;
    readSync?: typeof fs.readSync;
    closeSync?: typeof fs.closeSync;
    realpathSync?: typeof fs.realpathSync;
  } = {},
): VideoFile[] {
  const exists = io.existsSync ?? fs.existsSync;
  const readdir = io.readdirSync ?? fs.readdirSync;
  const statFn = io.statSync ?? fs.statSync;
  const openFn = io.openSync ?? fs.openSync;
  const readFn = io.readSync ?? fs.readSync;
  const closeFn = io.closeSync ?? fs.closeSync;
  const realpathFn = io.realpathSync ?? fs.realpathSync;

  if (!exists(dir)) {
    warnings.push(`${dir} 폴더가 없습니다. 해당 폴더 열기를 누르면 생성 후 탐색기를 엽니다.`);
    return [];
  }
  let dirEntries: fs.Dirent[];
  try {
    if (!isPathInsideRoot(dir, root, realpathFn)) {
      warnings.push(`${dir} 경로가 영상 기준 폴더 밖에 있어 읽지 않았습니다.`);
      return [];
    }
    dirEntries = readdir(dir, { withFileTypes: true }) as fs.Dirent[];
  } catch {
    warnings.push(`${dir} 폴더 읽기에 실패했습니다. 접근 권한·연결 상태를 확인하고 다시 새로고침하세요.`);
    return [];
  }

  const folderFiles: VideoFile[] = [];
  for (const entry of dirEntries) {
    if (!entry.isFile()) continue;
    if (IGNORE_TEMP_FILE_RE.test(entry.name)) continue;
    // 기존 확장자 없음 또는 .mp4(대소문자 무관) 허용 경로 유지 + 그 외 확장자 형태도 실제 MP4(ftyp) 헤더면 추가 허용
    const nameMatchesDefault = !path.extname(entry.name) || /\.mp4$/i.test(entry.name);

    const file = path.join(dir, entry.name);
    try {
      const stat = statFn(file);
      if (!stat.size) {
        if (nameMatchesDefault) {
          warnings.push(`${entry.name}: 빈 파일(또는 복사 준비 중)이므로 제외했습니다. 복사 완료 후 새로고침하세요.`);
        }
        continue;
      }
      if (!isPathInsideRoot(file, root, realpathFn)) {
        if (nameMatchesDefault) {
          warnings.push(`${entry.name}: 영상 폴더 밖으로 연결된 파일은 읽지 않습니다.`);
        }
        continue;
      }
      // USB 복사 중 배타적 잠금 여부를 읽기 핸들로 경량 점검 + 필요 시 실제 MP4(ftyp) 헤더 확인
      const fd = openFn(file, "r");
      let isMp4ByHeader = false;
      try {
        if (!nameMatchesDefault) {
          isMp4ByHeader = hasMp4FtypHeader(fd, readFn);
        }
      } finally {
        closeFn(fd);
      }
      if (!nameMatchesDefault && !isMp4ByHeader) continue;
      folderFiles.push({ folder, name: entry.name, path: file, size: stat.size, mtime: stat.mtimeMs });
    } catch (error) {
      if (!nameMatchesDefault) continue;
      const code = (error as NodeJS.ErrnoException)?.code ?? "";
      if (["EBUSY", "EACCES", "EPERM", "ENOENT"].includes(code)) {
        warnings.push(`${entry.name}: USB 복사 중이거나 다른 프로그램에서 사용 중입니다. 복사가 끝난 뒤 [영상 목록 새로고침]을 누르세요.`);
      } else {
        warnings.push(`${entry.name}: 파일을 확인하지 못해 건너뛰었습니다. 다시 새로고침해 주세요.`);
      }
    }
  }
  return folderFiles;
}

export function monitorVideoLibrary(refresh = false): MonitorVideoLibrary {
  if (snapshot && !refresh) return snapshot.library;
  const folders = monitorVideoPaths(process.platform, undefined, process.env.LOCALAPPDATA, safeConfiguredArchiveRoot());
  const local = process.platform === "win32";
  const warnings: string[] = [];
  const files: VideoFile[] = [];
  if (local) {
    files.push(...scanVideoDirectory(folders.individualPath, folders.root, "individual", warnings));
    files.push(...scanVideoDirectory(folders.promoPath, folders.root, "promo", warnings));
  }
  files.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name, "ko", { numeric: true }));
  const chosen = selectMonitorVideos(files);
  const library: MonitorVideoLibrary = {
    ...folders,
    local,
    revision: createHash("sha256").update(JSON.stringify([folders, files, warnings, local])).digest("hex").slice(0, 16),
    warnings,
    message: local
      ? "매장 PC의 영상 목록입니다. 열린 화면에서 약 3초 간격으로 변경을 확인합니다. 바로 적용하려면 [영상 목록 새로고침]을 누르세요."
      : "클라우드 미리보기에서는 매장 PC 드라이브를 읽거나 탐색기를 열 수 없습니다. 매장 Windows PC에서 로컬 앱을 실행하세요. 기존 영상 폴더는 보존하고 D 드라이브가 없는 새 PC는 Windows 사용자 데이터 폴더를 사용합니다.",
    slots: chosen.slots,
    files: chosen.entries,
  };
  snapshot = { library, selected: chosen.selected };
  return library;
}

export async function openMonitorVideoFolder(kind: Folder) {
  const paths = monitorVideoPaths(process.platform, undefined, process.env.LOCALAPPDATA, safeConfiguredArchiveRoot());
  const defaultTarget = kind === "individual" ? paths.individualPath : paths.promoPath;
  if (process.platform !== "win32") return { opened: false, path: defaultTarget, message: monitorVideoLibrary().message };
  const openedTarget = await prepareAndOpenVideoFolder(kind, paths);
  const foreground = await foregroundVideoExplorer(openedTarget);
  snapshot = undefined;
  return {
    opened: true,
    path: openedTarget,
    message: foreground
      ? "영상 폴더를 열고 탐색기 창을 전면으로 복원했습니다. 파일 교체 후 자동 반영되며 바로 적용하려면 [영상 목록 새로고침]을 누르세요."
      : "Windows 탐색기에 폴더 열기를 요청했습니다. 전면 표시를 확인하지 못했으니 작업표시줄의 탐색기를 확인하세요.",
  };
}

export function resolveMonitorVideoFile(slot: number, token: string) {
  const library = monitorVideoLibrary(), f = snapshot!.selected.get(slot);
  if (!library.local || !f) throw fail("매장 로컬 영상이 없습니다.", 404);
  if (token !== version(f)) throw fail("영상 목록이 변경되었습니다. 영상 목록 새로고침 후 다시 재생하세요.", 410);
  if (!fs.existsSync(f.path) || !fs.lstatSync(f.path).isFile()) throw fail("영상이 이동·삭제되었습니다. 목록을 새로고침하세요.", 404);
  insideRoot(f.path, library.root);
  const stat = fs.statSync(f.path);
  if (version({ ...f, mtime: stat.mtimeMs, size: stat.size }) !== token) throw fail("영상이 교체되었습니다. 목록을 새로고침하세요.", 410);
  return f.path;
}

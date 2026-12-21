import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fail } from "./k99-types";
import { MONITOR_VIDEO_FOLDER_SCRIPT } from "./k99-monitor-video-folder-script";

const IGNORE_TEMP_VIDEO_RE = /^(?:\.|~\$)|(?:\.(?:tmp|part|crdownload|download|partial))$/i;

/**
 * Windows 드라이브 미준비·CD-ROM·권한 제한·잠금 등에서도 500 예외로 전체 스캔이 죽지 않도록
 * 접근 불가 디렉터리는 안전하게 false를 반환해 다음 후보 경로(C:\K99\03_모니터영상 등)로 이어지게 한다.
 */
export function videoPathExists(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isSupportedVideoFileName(name: string): boolean {
  if (!name || IGNORE_TEMP_VIDEO_RE.test(name)) return false;
  const ext = path.extname(name);
  // .mp4 확장자 미부여 규칙 유지: 확장자가 없거나 .mp4 인 파일만 인식한다.
  return !ext || /^\.mp4$/i.test(ext);
}

function hasMp4MagicHeader(filePath: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    return bytesRead >= 8 && buf.toString("ascii", 4, 8) === "ftyp";
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

/** 해당 기준 폴더(또는 하위 '개별안내영상')에 실제 0바이트 초과 영상 파일이 1개 이상 있는지 확인한다. */
export function directoryHasMonitorVideoFiles(root: string): boolean {
  for (const dir of [root, path.win32.join(root, "개별안내영상"), path.join(root, "개별안내영상")]) {
    try {
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || IGNORE_TEMP_VIDEO_RE.test(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        if (!isSupportedVideoFileName(entry.name) && !hasMp4MagicHeader(fullPath)) continue;
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size > 0) return true;
        } catch {
          // 복사 중 잠금 파일 등은 무시하고 다음 파일 확인
        }
      }
    } catch {
      // 접근 불가 폴더는 건너뛴다
    }
  }
  return false;
}

export function buildMonitorVideoCandidates(localAppData = process.env.LOCALAPPDATA, configuredArchiveRoot?: string): string[] {
  // 이미 사용 중인 기존 정상 영상 폴더(03_모니터영상, 03_고객모니터영상)를 최우선 보존하고, 신규 표준('02_모니터 영상')까지 별칭·폴백으로 호환한다.
  const legacy = ["D:\\K99\\03_모니터영상", "C:\\K99\\03_모니터영상"];
  const aliasAndStandard: string[] = [];
  const trimmedArchive = (configuredArchiveRoot ?? "").trim();
  if (trimmedArchive && path.win32.isAbsolute(trimmedArchive)) {
    aliasAndStandard.push(
      path.win32.join(trimmedArchive, "03_모니터영상"),
      path.win32.join(trimmedArchive, "03_고객모니터영상"),
      path.win32.join(trimmedArchive, "02_모니터 영상"),
    );
  }
  aliasAndStandard.push(
    "D:\\K99\\03_고객모니터영상",
    "C:\\K99\\03_고객모니터영상",
    "D:\\K99과천매장\\03_고객모니터영상",
    "C:\\K99과천매장\\03_고객모니터영상",
    "D:\\K99\\02_모니터 영상",
    "C:\\K99\\02_모니터 영상",
    "D:\\K99과천매장\\02_모니터 영상",
    "C:\\K99과천매장\\02_모니터 영상",
  );
  const userStandard = localAppData && path.win32.isAbsolute(localAppData)
    ? path.win32.join(localAppData, "K99스마트접수", "02_모니터 영상") : undefined;
  const userRoot = localAppData && path.win32.isAbsolute(localAppData)
    ? path.win32.join(localAppData, "K99", "03_모니터영상") : undefined;

  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...legacy, ...aliasAndStandard, ...(userStandard ? [userStandard] : []), ...(userRoot ? [userRoot] : [])]) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

export function monitorVideoPaths(
  platform = process.platform,
  exists = videoPathExists,
  localAppData = process.env.LOCALAPPDATA,
  configuredArchiveRoot?: string,
  hasVideoFiles?: (root: string) => boolean,
) {
  const legacy = ["D:\\K99\\03_모니터영상", "C:\\K99\\03_모니터영상"];
  const userRoot = localAppData && path.win32.isAbsolute(localAppData)
    ? path.win32.join(localAppData, "K99", "03_모니터영상") : undefined;
  const candidates = buildMonitorVideoCandidates(localAppData, configuredArchiveRoot);

  let existing: string | undefined;
  if (platform === "win32") {
    const checkContent = hasVideoFiles ?? (exists === videoPathExists ? directoryHasMonitorVideoFiles : undefined);
    if (checkContent) {
      // 빈 D:\K99\03_모니터영상 때문에 C:\K99\03_모니터영상(경로 C)이나 설정 폴더(경로 A)의 실제 파일이 가려지지 않도록
      // 실제 영상 파일이 들어 있는 폴더를 빈 폴더보다 최우선 선택한다.
      const existingDirs = candidates.filter(exists);
      existing = existingDirs.find(checkContent) ?? existingDirs[0];
    } else {
      existing = candidates.find(exists);
    }
  }

  const root = existing ?? (platform !== "win32" || exists("D:\\") ? legacy[0]! : userRoot ?? legacy[1]!);
  return { root, individualPath: path.win32.join(root, "개별안내영상"), promoPath: root };
}

export function isPathInsideRoot(file: string, root: string, realpath: (p: fs.PathLike) => string = (p) => fs.realpathSync(p)): boolean {
  const realRoot = realpath(root);
  const realFile = realpath(file);
  const isWin = process.platform === "win32" || /^[a-zA-Z]:\\/.test(realRoot);
  const rel = isWin
    ? path.win32.relative(realRoot.toLowerCase(), realFile.toLowerCase())
    : path.relative(realRoot, realFile);
  return !rel.startsWith("..") && !(isWin ? path.win32.isAbsolute(rel) : path.isAbsolute(rel));
}

type FolderPaths = ReturnType<typeof monitorVideoPaths>;
export async function prepareAndOpenVideoFolder(
  kind: "individual" | "promo",
  paths: FolderPaths,
  io: { mkdir: typeof fs.mkdirSync; realpath: (p: fs.PathLike) => string; launch: typeof launchVideoExplorer } = { mkdir: fs.mkdirSync, realpath: (p) => fs.realpathSync(p), launch: launchVideoExplorer },
  fallbackRoots?: string[],
) {
  const tryRoots = [
    paths.root,
    ...(fallbackRoots ?? [
      "C:\\K99\\03_모니터영상",
      ...(process.env.LOCALAPPDATA && path.win32.isAbsolute(process.env.LOCALAPPDATA)
        ? [path.win32.join(process.env.LOCALAPPDATA, "K99", "03_모니터영상")]
        : []),
    ]),
  ];
  const tried = new Set<string>();
  let preparedTarget: string | undefined;
  let lastErrorTarget = kind === "individual" ? paths.individualPath : paths.promoPath;

  for (const candidateRoot of tryRoots) {
    const key = candidateRoot.toLowerCase();
    if (tried.has(key)) continue;
    tried.add(key);
    const candidateTarget = kind === "individual" ? path.win32.join(candidateRoot, "개별안내영상") : candidateRoot;
    lastErrorTarget = candidateTarget;
    try {
      io.mkdir(candidateTarget, { recursive: true });
      if (!isPathInsideRoot(candidateTarget, candidateRoot, io.realpath)) throw Error("폴더 밖 연결");
      preparedTarget = candidateTarget;
      break;
    } catch {
      // D 드라이브 미연결·쓰기 불가 시 C:\K99\03_모니터영상 등 안전 폴백으로 계속 시도
    }
  }

  if (!preparedTarget) {
    throw fail(`영상 폴더를 만들거나 확인하지 못했습니다. 접근 권한·디스크 공간을 확인하세요. 기존 파일은 변경하지 않았습니다: ${lastErrorTarget}`, 500);
  }
  // Explorer의 기존 프로세스 재사용 시 종료 코드 1도 나올 수 있으므로 spawn 성공을 기준으로 한다.
  await io.launch(preparedTarget);
  return preparedTarget;
}

function launchVideoExplorer(target: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn("explorer.exe", [target], { detached: true, stdio: "ignore", shell: false });
    child.once("error", () => reject(fail(`Windows 탐색기를 실행하지 못했습니다. 표시된 경로를 복사해 직접 여세요: ${target}`, 500)));
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}

/** 전면 활성화는 보조 기능이다. PowerShell/COM 제한이 있어도 이미 실행한 탐색기를 실패로 되돌리지 않는다. */
export function foregroundVideoExplorer(target: string) {
  return new Promise<boolean>(resolve => {
    const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-NonInteractive", "-EncodedCommand",
      Buffer.from(MONITOR_VIDEO_FOLDER_SCRIPT, "utf16le").toString("base64")],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], shell: false });
    let output = "";
    const timer = setTimeout(() => { child.kill(); resolve(false); }, 4500);
    child.stdout.on("data", chunk => { output = (output + chunk.toString()).slice(-64000); });
    child.once("error", () => { clearTimeout(timer); resolve(false); });
    child.once("close", code => {
      clearTimeout(timer);
      try { resolve(code === 0 && JSON.parse(output.trim()).foreground === true); }
      catch { resolve(false); }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ path: target }));
  });
}

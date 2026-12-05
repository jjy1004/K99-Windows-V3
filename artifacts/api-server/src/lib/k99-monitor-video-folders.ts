import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fail } from "./k99-types";
import { MONITOR_VIDEO_FOLDER_SCRIPT } from "./k99-monitor-video-folder-script";

export function videoPathExists(target: string) {
  try { return fs.statSync(target).isDirectory(); }
  catch (error) {
    if (["ENOENT", "ENODEV", "ENXIO"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
    throw fail(`영상 경로에 접근할 수 없습니다. 권한·드라이브 연결을 확인하세요: ${target}`, 500);
  }
}

export function monitorVideoPaths(platform = process.platform, exists = videoPathExists, localAppData = process.env.LOCALAPPDATA) {
  // 이미 사용 중인 D/C 영상 폴더를 보존한다. 사진 경로·매장 DB는 참조하거나 수정하지 않는다.
  const legacy = ["D:\\K99\\03_모니터영상", "C:\\K99\\03_모니터영상"];
  const userRoot = localAppData && path.win32.isAbsolute(localAppData)
    ? path.win32.join(localAppData, "K99", "03_모니터영상") : undefined;
  const existing = platform === "win32" ? [...legacy, ...(userRoot ? [userRoot] : [])].find(exists) : undefined;
  const root = existing ?? (platform !== "win32" || exists("D:\\") ? legacy[0]! : userRoot ?? legacy[1]!);
  return { root, individualPath: path.win32.join(root, "개별안내영상"), promoPath: root };
}

type FolderPaths = ReturnType<typeof monitorVideoPaths>;
export async function prepareAndOpenVideoFolder(
  kind: "individual" | "promo",
  paths: FolderPaths,
  io = { mkdir: fs.mkdirSync, realpath: fs.realpathSync, launch: launchVideoExplorer },
) {
  const target = kind === "individual" ? paths.individualPath : paths.promoPath;
  try {
    io.mkdir(target, { recursive: true });
    const relative = path.relative(io.realpath(paths.root), io.realpath(target));
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw Error("폴더 밖 연결");
  } catch {
    throw fail(`영상 폴더를 만들거나 확인하지 못했습니다. 접근 권한·디스크 공간을 확인하세요. 기존 파일은 변경하지 않았습니다: ${target}`, 500);
  }
  // Explorer의 기존 프로세스 재사용 시 종료 코드 1도 나올 수 있으므로 spawn 성공을 기준으로 한다.
  await io.launch(target);
  return target;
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

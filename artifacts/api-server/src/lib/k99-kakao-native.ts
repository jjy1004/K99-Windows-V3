import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { isKakaoExecutablePath, KAKAO_DISCOVER_SCRIPT } from "./k99-kakao-path";

export type KakaoNativeOptions = {
  env?: NodeJS.ProcessEnv;
  exists?: (file: string) => boolean;
  run?: (script: string, input: unknown) => Promise<string>;
  spawnProcess?: typeof spawn;
};

export function nativeKakaoFile(file: string, options: KakaoNativeOptions = {}) {
  if (!isKakaoExecutablePath(file)) return false;
  if (options.exists) return options.exists(file);
  try { return fs.existsSync(file) && fs.statSync(file).isFile(); }
  catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
    throw error;
  }
}

export function nativeKakaoCandidates(env: NodeJS.ProcessEnv = process.env) {
  const join = path.win32.join;
  const local = env.LOCALAPPDATA || (env.USERPROFILE ? join(env.USERPROFILE, "AppData", "Local") : "");
  const roots = [env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", env.ProgramFiles || "C:\\Program Files"];
  return [...new Set([
    ...roots.map(root => join(root, "Kakao", "KakaoTalk", "KakaoTalk.exe")),
    ...(local ? [join(local, "Programs", "Kakao", "KakaoTalk", "KakaoTalk.exe")] : []),
    "C:\\Kakao\\KakaoTalk\\KakaoTalk.exe",
    "D:\\Kakao\\KakaoTalk\\KakaoTalk.exe",
    "D:\\Program Files (x86)\\Kakao\\KakaoTalk\\KakaoTalk.exe",
    ...(local ? [
      join(local, "Programs", "Kakao", "KakaoTalk", "bin", "KakaoTalkUI.exe"),
      join(local, "Kakao", "KakaoTalk", "KakaoTalk.exe"),
      join(local, "Kakao", "KakaoTalk", "bin", "KakaoTalkUI.exe"),
    ] : []),
    ...roots.map(root => join(root, "Kakao", "KakaoTalk", "bin", "KakaoTalkUI.exe")),
  ])];
}

export async function findNativeKakao(configured: string, options: KakaoNativeOptions) {
  if (configured && nativeKakaoFile(configured, options)) return configured;
  for (const candidate of nativeKakaoCandidates(options.env))
    if (nativeKakaoFile(candidate, options)) return candidate;
  if (!options.run) throw new Error("카카오톡 설치 경로 탐색기를 사용할 수 없습니다.");
  const result = JSON.parse(await options.run(KAKAO_DISCOVER_SCRIPT, { configuredPath: "" }));
  if (result.state === "not-installed") return null;
  if (result.state !== "found" || typeof result.executablePath !== "string" || !nativeKakaoFile(result.executablePath, options))
    throw new Error("카카오톡 설치 경로를 확인하지 못했습니다.");
  return result.executablePath as string;
}

/** 프로세스·전면 창 감지를 성공 조건으로 삼지 않는다. Windows의 spawn 수락만 확인한다. */
export function spawnNativeKakao(executable: string, create: typeof spawn = spawn): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = create(executable, [], { detached: true, stdio: "ignore", windowsHide: false });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}

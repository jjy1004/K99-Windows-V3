import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);
async function listIriunProcess() {
  const { stdout } = await execute("tasklist.exe", ["/FI", "IMAGENAME eq IriunWebcam.exe", "/FO", "CSV", "/NH"],
    { windowsHide: true, timeout: 2000, maxBuffer: 65536, encoding: "utf8" });
  return stdout;
}

/** 실행 여부만 빠르게 본다. 프로그램을 켜거나 창을 옮기지 않으며, 확인할 수 없으면 꺼짐으로 본다. */
export async function isIriunProcessRunning(platform = process.platform as string, list: () => Promise<string> = listIriunProcess) {
  if (platform !== "win32") return false;
  try { return /"IriunWebcam\.exe"/i.test(await list()); } catch { return false; }
}

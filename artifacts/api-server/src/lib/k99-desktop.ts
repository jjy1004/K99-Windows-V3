import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PHONE_LINK_SCRIPT, PHONE_LINK_FALLBACK_SCRIPT } from "./k99-desktop-script";
import { KAKAO_DISCOVER_SCRIPT, isKakaoExecutablePath } from "./k99-kakao-path";
import { findNativeKakao, nativeKakaoFile, spawnNativeKakao, type KakaoNativeOptions } from "./k99-kakao-native";
import { KAKAO_ACTIVATE_SCRIPT, tryActivateKakao } from "./k99-kakao-activate";
import { PHOTO_FOLDER_SCRIPT, photoFolderWindowResult } from "./k99-photo-folder-script";
import { readState, dataRoot, transaction } from "./k99-store";
import { configuredPhotoPath, customerFolder } from "./k99-paths";
import { fail } from "./k99-types";

export interface DesktopResult {
  state: "prepared" | "opened" | "local-required" | "not-installed" | "partial" | "failed";
  message: string;
  recipientVerified?: boolean; textVerified?: boolean; attachmentVerified?: boolean;
}
const localRequired = (): DesktopResult => ({ state: "local-required", message: "Windows 매장 PC의 로컬 앱에서만 사용할 수 있습니다. 클라우드 미리보기는 매장 휴대폰·카카오톡·D드라이브를 조작하지 않습니다." });
let busy = false;
const isLoopback = (value: string) => ["localhost", "127.0.0.1", "::1", "[::1]", "::ffff:127.0.0.1"].includes(value.toLowerCase());
/** CORS 설정과 무관하게 외부 페이지/원격 요청의 데스크톱 조작을 차단한다. */
export function assertDesktopCaller(remote: string, origin: string | undefined, host: string, site?: string) {
  let originHost = "", requestHost = "";
  try { originHost = origin ? new URL(origin).hostname : ""; requestHost = new URL(`http://${host}`).hostname; } catch { throw fail("로컬 주소에서만 실행할 수 있습니다.", 403); }
  if (!isLoopback(remote) || !isLoopback(requestHost) || (origin && !isLoopback(originHost)) || (site && site !== "same-origin" && site !== "none"))
    throw fail("매장 PC의 로컬 접속에서 직접 눌러 실행해 주세요. 원격 화면 조작은 허용하지 않습니다.", 403);
}
export function runDesktopScript(script: string, input: unknown): Promise<string> {
  return runDesktopScriptWithTimeout(script, input, 45000);
}
function runDesktopScriptWithTimeout(script: string, input: unknown, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const code = 'try{[Console]::InputEncoding=[Text.Encoding]::UTF8}catch{};' + script;
    const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(code, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let out = ""; let settled = false;
    const done = (error?: Error) => { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(out.replace(/^\uFEFF/, "").trim()); };
    const timer = setTimeout(() => { child.kill(); done(new Error("실행 시간이 초과되었습니다.")); }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (s: string) => { out += s; if (out.length > 20000) { child.kill(); done(new Error("응답 한도를 초과했습니다.")); } });
    child.stderr.resume();
    child.on("error", () => done(new Error("Windows 로컬 연결을 실행하지 못했습니다.")));
    child.on("close", code => done(code === 0 ? undefined : new Error("Windows 로컬 연결이 종료되었습니다.")));
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(input));
  });
}
async function exclusive<T>(fn: () => Promise<T>) {
  if (busy) throw fail("다른 로컬 창 작업이 진행 중입니다. 완료 후 다시 눌러 주세요.", 409);
  busy = true;
  try { return await fn(); } finally { busy = false; }
}
type Input = { recipient: string; text: string; imageDataUrl?: string };
export async function prepareMessage(input: Input, options: { platform?: string; run?: typeof runDesktopScript; imageRoot?: string } = {}): Promise<DesktopResult> {
  if ((options.platform ?? process.platform) !== "win32") return localRequired();
  // 직원 작성 표시·미치환 문구는 전송 전 화면 경고로 안내한다. 이 API는 작성창만 준비하며 전송하지 않는다.
  if (!/^\+?[0-9 -]{9,20}$/.test(input.recipient) || input.text.length > 5000 || !input.text.trim()) throw fail("고객 전화번호 형식과 1~5,000자의 보낼 문구를 확인해 주세요.");
  let recipient = input.recipient.replace(/\D/g, "");
  if (recipient.startsWith("0082")) recipient = "0" + recipient.slice(4);
  else if (recipient.startsWith("82") && recipient.length >= 11) recipient = "0" + recipient.slice(2);
  return exclusive(async () => {
    let imagePath: string | undefined;
    if (input.imageDataUrl) {
      if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(input.imageDataUrl)) throw fail("PNG 문서 이미지만 첨부할 수 있습니다.");
      const bytes = Buffer.from(input.imageDataUrl.split(",")[1]!, "base64");
      if (bytes.length < 33 || bytes.length > 4 * 1024 * 1024 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || bytes.toString("ascii", 12, 16) !== "IHDR") throw fail("4MB 이하의 올바른 PNG 문서 이미지를 사용해 주세요.");
      const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
      if (!w || !h || w > 4096 || h > 20000 || w * h > 20000000) throw fail("첨부 이미지 크기 한도를 초과했습니다.");
      const root = options.imageRoot ?? path.join(dataRoot, "message-attachments");
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      imagePath = path.join(root, `K99_문서_${randomUUID()}.png`);
      fs.writeFileSync(imagePath, bytes, { flag: "wx", mode: 0o600 });
    }
    try {
      const raw = JSON.parse(await (options.run ?? runDesktopScript)(PHONE_LINK_SCRIPT, { ...input, recipient, imageDataUrl: undefined, imagePath })) as DesktopResult;
      if (!["prepared", "partial", "failed", "not-installed"].includes(raw.state)) throw new Error();
      if (raw.state === "prepared" && !(raw.recipientVerified && raw.textVerified && raw.attachmentVerified))
        return { state: "partial", message: "대화창 입력 결과를 모두 검증하지 못했습니다. 번호·본문·첨부를 직접 확인해 주세요. 아직 발송하지 않았습니다." };
      return raw;
    } catch {
      try {
        const fallback = JSON.parse(await (options.run ?? runDesktopScript)(PHONE_LINK_FALLBACK_SCRIPT, { recipient, text: input.text })) as DesktopResult;
        if (fallback.state === "partial" || fallback.state === "failed") return { ...fallback, recipientVerified: false, textVerified: false, attachmentVerified: false };
      } catch { /* 로컬 실행 자체가 차단된 경우만 명시적으로 실패를 안내한다. */ }
      return { state: "failed", message: "Windows에서 문자 연결을 실행하지 못했습니다. 복사한 문구는 보존되며 휴대폰과 연결의 메시지 권한을 확인해 주세요. 발송하지 않았습니다." };
    }
  });
}
function rememberKakaoPath(expected: string, detected: unknown) {
  if (typeof detected !== "string" || (detected !== "" && !isKakaoExecutablePath(detected)) || expected === detected) return;
  if ((readState().settings.kakaoExecutablePath ?? "") !== expected) return;
  transaction(state => {
    if ((state.settings.kakaoExecutablePath ?? "") !== expected) return;
    state.settings.kakaoExecutablePath = detected;
    state.settings.settingsRevision = (state.settings.settingsRevision ?? 0) + 1;
  });
}
let kakaoDiscovery: Promise<void> | undefined;
let nextKakaoDiscovery = 0;
/** 매장정보 조회 시 로컬 경로만 확인한다. 유효한 수동 설정·다른 설정의 동시 편집을 보존한다. */
export async function discoverKakaoPath(options: { platform?: string; run?: typeof runDesktopScript } = {}): Promise<void> {
  if ((options.platform ?? process.platform) !== "win32") return;
  const discover = async () => {
    const expected = readState().settings.kakaoExecutablePath ?? "";
    try {
      const raw = options.run
        ? await options.run(KAKAO_DISCOVER_SCRIPT, { configuredPath: expected })
        : await runDesktopScriptWithTimeout(KAKAO_DISCOVER_SCRIPT, { configuredPath: expected }, 6000);
      const result = JSON.parse(raw);
      if (result.state === "found") rememberKakaoPath(expected, result.executablePath);
    } catch { /* 탐색 실패가 접수·설정 조회를 막거나 기존 경로를 지우지 않는다. */ }
  };
  if (options.run) { await discover(); return; }
  if (kakaoDiscovery) { await kakaoDiscovery; return; }
  if (Date.now() < nextKakaoDiscovery) return;
  kakaoDiscovery = discover().finally(() => { nextKakaoDiscovery = Date.now() + 60000; kakaoDiscovery = undefined; });
  await kakaoDiscovery;
}
export async function openKakao(options: KakaoNativeOptions & { platform?: string; configuredPath?: string; activateWindow?: () => Promise<string> } = {}): Promise<DesktopResult> {
  if ((options.platform ?? process.platform) !== "win32") return localRequired();
  return exclusive(async () => {
    try {
      let expected = options.configuredPath ?? readState().settings.kakaoExecutablePath ?? "";
      if (expected && !nativeKakaoFile(expected, options)) {
        rememberKakaoPath(expected, "");
        expected = "";
      }
      const executable = await findNativeKakao(expected, {
        ...options, run: options.run ?? ((script, input) => runDesktopScriptWithTimeout(script, input, 8000)),
      });
      if (!executable) return { state: "not-installed", message: "PC에서 카카오톡 설치 파일을 찾지 못했습니다. 카카오톡을 설치하거나 매장 맞춤 설정 → 매장정보에서 실제 실행 파일 경로를 지정해 주세요." };
      rememberKakaoPath(expected, executable);
      try { await spawnNativeKakao(executable, options.spawnProcess); }
      catch { return { state: "failed", message: "카카오톡 실행 요청이 거부되었습니다. Windows 앱 실행 권한과 보안 프로그램 차단 여부를 확인해 주세요." }; }
      const activated = await tryActivateKakao(options.activateWindow ?? (() => process.platform === "win32"
        ? runDesktopScriptWithTimeout(KAKAO_ACTIVATE_SCRIPT, {}, 5000) : Promise.resolve('{"activated":false}')));
      return { state: "opened", message: activated
        ? "카카오톡 창을 앞으로 열었습니다. 받는 고객을 직접 선택해 붙여넣고 전송해 주세요. 자동 발송하지 않았습니다."
        : "Windows에 카카오톡 실행을 요청했습니다. 창이 보이지 않으면 작업표시줄의 카카오톡을 누르고 로그인·Windows 실행 권한을 확인해 주세요. 자동 발송하지 않았습니다." };
    }
    catch { return { state: "failed", message: "카카오톡 설치 경로를 확인하거나 저장하지 못했습니다. 매장 PC의 파일 접근 권한과 설정을 확인해 주세요." }; }
  });
}
export async function openPhotoFolder(orderId: string): Promise<DesktopResult> {
  if (process.platform !== "win32") return localRequired();
  const state = readState(), order = state.orders.find(o => o.id === orderId);
  if (!order) throw fail("접수를 찾을 수 없습니다.", 404);
  const defaults = ["intake", "comparison"].map(kind => configuredPhotoPath(state.settings, "", kind as "intake" | "comparison"));
  const safe = (dir: string) => defaults.some(base => { const rel = path.win32.relative(base, dir); return !rel.startsWith("..") && !path.win32.isAbsolute(rel); });
  const candidates = order.photos.map(photo => state.photoFiles[photo.id]?.path).filter((p): p is string => !!p).map(p => path.win32.dirname(p));
  candidates.push(configuredPhotoPath(state.settings, customerFolder(new Date(order.createdAt), order.customerName, order.customerPhone), "intake"));
  const dir = candidates.find(p => safe(p) && fs.existsSync(p) && fs.statSync(p).isDirectory());
  if (!dir) return { state: "failed", message: "이 접수의 기존 로컬 사진 폴더를 찾지 못했습니다. 새 폴더를 만들거나 원본 경로를 바꾸지 않았습니다." };
  return exclusive(async () => {
    try {
      // 전체 경로를 JSON 값으로 전달하며 명령 문자열에 삽입하지 않는다.
      return photoFolderWindowResult(await runDesktopScript(PHOTO_FOLDER_SCRIPT, { path: dir }));
    } catch { return { state: "failed", message: "탐색기 실행 결과를 확인하지 못했습니다." }; }
  });
}

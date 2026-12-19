import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Router, type Request, type Response, type RequestHandler } from "express";
import {
  GetAccessStateResponse, GetAccessMembersResponse, GetAccessAuditResponse, GetAccessExportResponse,
  PerformAccessActionBody, PerformAccessActionResponse, PerformCentralAccessRpcResponse,
  type AccessRpcInput, type AccessState,
} from "@workspace/api-zod";
import { AccessFault, kstDay, tokenHash } from "./access-policy";
import type { AccessCredentials } from "./access-central-store";
import type { AccessTransport } from "./access-transport";
import { centralRouter } from "./access-central-rpc";

interface Runtime { mode: "desktop" | "development" | "central"; profileRoot?: string; transport?: AccessTransport }
interface Profile { version: 1; centralUrl: string; rememberedPhone: string }
let runtime: Runtime = { mode: "desktop" };
let desktopNonce = randomBytes(16).toString("hex");
const cache = new Map<string, { state: AccessState; until: number }>();
export function configureAccessRuntime(next: Runtime) { runtime = next; cache.clear(); desktopNonce = randomBytes(16).toString("hex"); }
function readProfile(): Profile {
  if (!runtime.profileRoot) return { version: 1, centralUrl: "", rememberedPhone: "" };
  const file = path.join(runtime.profileRoot, "user-access", "client.json");
  if (!fs.existsSync(file)) return { version: 1, centralUrl: "", rememberedPhone: "" };
  if (fs.lstatSync(file).isSymbolicLink()) throw new AccessFault("인증 설정 파일의 바로가기를 사용할 수 없습니다.");
  const value = JSON.parse(fs.readFileSync(file, "utf8")) as Profile;
  if (value.version !== 1 || typeof value.centralUrl !== "string" || typeof value.rememberedPhone !== "string")
    throw new AccessFault("인증 연결 설정 파일을 확인해 주세요.");
  return value;
}
function writeProfile(value: Profile) {
  if (!runtime.profileRoot) return;
  const dir = path.join(runtime.profileRoot, "user-access");
  if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()) throw new AccessFault("인증 설정 폴더의 바로가기를 사용할 수 없습니다.");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "client.json"), temp = `${file}.${randomBytes(8).toString("hex")}.tmp`;
  if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new AccessFault("인증 설정 파일의 바로가기를 사용할 수 없습니다.");
  fs.writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  try { fs.renameSync(temp, file); } finally { fs.rmSync(temp, { force: true }); }
}
function cookies(req: Request): Record<string, string> {
  return Object.fromEntries((req.headers.cookie ?? "").split(";").map(part => {
    const split = part.indexOf("=");
    if (split < 0) return ["", ""];
    try { return [part.slice(0, split).trim(), decodeURIComponent(part.slice(split + 1))]; } catch { return ["", ""]; }
  }));
}
function credentials(req: Request): AccessCredentials {
  const jar = cookies(req);
  const value = jar.k99v3_access ?? "";
  // EXE 재실행 시에는 예전 브라우저 쿠키로 자동 입장하지 않고 비밀번호를 다시 받는다.
  const token = runtime.mode === "desktop" ? value.startsWith(`${desktopNonce}.`) ? value.slice(desktopNonce.length + 1) : undefined : value;
  return { token, adminToken: jar.k99v3_admin };
}
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
function desktopBrowser(req: Request) {
  const address = req.socket.remoteAddress;
  return runtime.mode === "desktop" && LOOPBACK_HOSTS.has(req.hostname)
    && (address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1");
}
function remember(req: Request) { return desktopBrowser(req) ? readProfile().rememberedPhone : cookies(req).k99v3_phone ?? ""; }
function cookie(req: Request, res: Response, name: string, value: string, age?: number) {
  const content = name === "k99v3_access" && value && runtime.mode === "desktop" ? `${desktopNonce}.${value}` : value;
  res.cookie(name, content, { path: "/api", httpOnly: true, sameSite: "strict", secure: !LOOPBACK_HOSTS.has(req.hostname), ...(age !== undefined ? { maxAge: age } : {}) });
}
function centralOrigin(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new AccessFault("중앙 인증 서버의 HTTPS 주소를 확인해 주세요."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search || !["", "/"].includes(url.pathname))
    throw new AccessFault("중앙 인증 서버의 HTTPS 기본 주소만 입력해 주세요.");
  return url.origin;
}
let initialDesktopStatePending = true;
async function rpc(input: AccessRpcInput, auth: AccessCredentials, origin?: string) {
  if (runtime.transport && !origin) return runtime.transport(input, auth);
  const url = origin ?? readProfile().centralUrl;
  if (!url) throw new AccessFault("중앙 인증 서버 주소를 먼저 연결해 주세요.", 503);
  const firstDesktopCheck = runtime.mode === "desktop" && input.operation === "state" && !auth.token && initialDesktopStatePending;
  if (firstDesktopCheck) initialDesktopStatePending = false;
  const response = await fetch(`${centralOrigin(url)}/api/k99-auth/rpc`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(firstDesktopCheck ? 8000 : 15000),
    headers: { "Content-Type": "application/json", ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}), ...(auth.adminToken ? { "X-K99-Admin": auth.adminToken } : {}) },
    body: JSON.stringify(input),
  });
  const data = await response.json() as { error?: string };
  if (!response.ok) throw new AccessFault(typeof data.error === "string" ? data.error : "중앙 인증 요청이 거절되었습니다.", response.status);
  return PerformCentralAccessRpcResponse.parse(data);
}
function fallback(req: Request, message: string): AccessState {
  const profile = readProfile();
  return { mode: runtime.mode, configured: !!runtime.transport || !!profile.centralUrl, connected: false, needsBootstrap: false, bootstrapReady: false,
    rememberedPhone: remember(req), user: null, allowed: false, admin: null, serverTime: new Date().toISOString(), today: kstDay(Date.now()), message, centralUrl: profile.centralUrl, leaseMs: 0 };
}
async function getState(req: Request) {
  const auth = credentials(req), key = auth.token ? tokenHash(auth.token) : "";
  try {
    const reply = await rpc({ operation: "state" }, auth);
    if (!reply.state) throw new AccessFault("중앙 인증 상태 응답이 없습니다.", 503);
    const state = GetAccessStateResponse.parse({ ...reply.state, mode: runtime.mode, rememberedPhone: remember(req), centralUrl: readProfile().centralUrl });
    if (key) cache.set(key, { state, until: performance.now() + state.leaseMs });
    if (cache.size > 2000) for (const [id, item] of cache) if (item.until <= performance.now()) cache.delete(id);
    return state;
  } catch (error) {
    if (key) cache.delete(key);
    return fallback(req, error instanceof AccessFault ? error.message : "중앙 인증 서버에 연결할 수 없습니다. 사용자 상태를 확인할 때까지 입장할 수 없습니다.");
  }
}
function clear(req: Request, res: Response) {
  const token = credentials(req).token;
  if (token) cache.delete(tokenHash(token));
  cookie(req, res, "k99v3_access", "", 0); cookie(req, res, "k99v3_admin", "", 0);
}
const router = Router();
router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.get("/state", async (req, res): Promise<void> => { res.json(GetAccessStateResponse.parse(await getState(req))); });
router.post("/action", async (req, res): Promise<void> => {
  try {
    const parsed = PerformAccessActionBody.safeParse(req.body);
    if (!parsed.success) throw new AccessFault("인증 입력값을 확인해 주세요.");
    const input = parsed.data, auth = credentials(req);
    if (input.action === "forget") {
      if (auth.token) await rpc({ operation: "action", input: { action: "logout" } }, auth).catch(() => {});
      clear(req, res); req.headers.cookie = "";
      const profile = readProfile();
      if (desktopBrowser(req)) writeProfile({ ...profile, rememberedPhone: "" });
      cookie(req, res, "k99v3_phone", "", 0);
      res.json({ message: "로그인 번호를 다시 입력해 주세요.", state: { ...await getState(req), rememberedPhone: "" } }); return;
    }
    if (input.action === "connect") {
      if (runtime.mode !== "desktop" || readProfile().centralUrl) throw new AccessFault("현재 화면에서는 중앙 서버 주소를 바꿀 수 없습니다.", 403);
      const origin = centralOrigin(input.url ?? "");
      const probe = await rpc({ operation: "state" }, {}, origin);
      if (!probe.state?.connected) throw new AccessFault("중앙 인증 서버인지 확인할 수 없습니다.", 503);
      writeProfile({ ...readProfile(), centralUrl: origin }); clear(req, res);
      res.json({ message: "중앙 인증 서버를 연결했습니다.", state: await getState(req) }); return;
    }
    if (input.action === "login" && !input.phone) input.phone = remember(req);
    if (input.action === "logout") {
      await rpc({ operation: "action", input }, auth).catch(() => {});
      const savedPhone = remember(req);
      clear(req, res); req.headers.cookie = savedPhone ? `k99v3_phone=${encodeURIComponent(savedPhone)}` : "";
      res.json({ message: "로그아웃했습니다.", state: await getState(req) }); return;
    }
    const reply = await rpc({ operation: "action", input }, auth), result = reply.result;
    if (!result) throw new AccessFault("중앙 인증 처리 결과가 없습니다.", 503);
    if (result.token) { cookie(req, res, "k99v3_access", result.token); auth.token = result.token; auth.adminToken = undefined; cookie(req, res, "k99v3_admin", "", 0); }
    if (result.adminToken) { cookie(req, res, "k99v3_admin", result.adminToken); auth.adminToken = result.adminToken; }
    if (result.clearAdmin) { cookie(req, res, "k99v3_admin", "", 0); auth.adminToken = undefined; }
    if (result.clearToken) { clear(req, res); auth.token = undefined; auth.adminToken = undefined; }
    if (result.phone && input.action === "login") {
      if (desktopBrowser(req)) writeProfile({ ...readProfile(), rememberedPhone: result.phone });
      cookie(req, res, "k99v3_phone", result.phone, 365 * 86400_000);
    }
    if (auth.token) cache.delete(tokenHash(auth.token));
    // 응답 쿠키가 아직 요청에는 없으므로 새 자격증명으로 상태를 직접 조회한다.
    const state = (await rpc({ operation: "state" }, auth)).state;
    if (state && auth.token) cache.set(tokenHash(auth.token), { state: GetAccessStateResponse.parse({ ...state, mode: runtime.mode }), until: performance.now() + state.leaseMs });
    res.json(PerformAccessActionResponse.parse({ message: result.message, member: result.member, imported: result.imported, preserved: result.preserved,
      ...(state ? { state: { ...state, mode: runtime.mode, rememberedPhone: input.action === "login" ? result.phone ?? remember(req) : remember(req), centralUrl: readProfile().centralUrl } } : {}) }));
  } catch (error) {
    const failedToken = credentials(req).token;
    if (failedToken) cache.delete(tokenHash(failedToken));
    if (error instanceof AccessFault) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    const err = error as { name?: string; code?: string } | null;
    req.log?.error({ name: err?.name ?? "인증오류", code: err?.code }, "사용자 인증 요청 실패");
    if (err?.code && ["ENOENT", "EACCES", "EPERM", "EISDIR", "ENOSPC"].includes(err.code)) {
      res.status(500).json({ error: "로컬 인증 설정 파일을 읽거나 저장하지 못했습니다. 폴더 권한과 디스크 공간을 확인해 주세요." });
      return;
    }
    if (err?.name === "SyntaxError" || err?.name === "ZodError") {
      res.status(502).json({ error: "중앙 인증 서버 응답 형식을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." });
      return;
    }
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      res.status(504).json({ error: "중앙 인증 서버 응답 시간이 초과되었습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요." });
      return;
    }
    res.status(503).json({ error: "중앙 인증 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요." });
  }
});
for (const [suffix, schema, operation] of [
  ["/admin/members", GetAccessMembersResponse, "members"],
  ["/admin/audit", GetAccessAuditResponse, "audit"],
  ["/admin/export", GetAccessExportResponse, "export"],
] as const) router.get(suffix, async (req, res): Promise<void> => {
  try {
    const params = Object.fromEntries(Object.entries(req.query).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    const reply = await rpc({ operation, params }, credentials(req));
    res.json(schema.parse(reply[operation]));
  } catch (error) { res.status(error instanceof AccessFault ? error.status : 503).json({ error: error instanceof AccessFault ? error.message : "관리자 자료를 불러오지 못했습니다." }); }
});
export const accessRouter = router;
export const accessCentralRouter = centralRouter(async (input, auth) => {
  if (!runtime.transport || runtime.mode === "desktop") throw new AccessFault("이 실행 파일은 중앙 인증 서버가 아닙니다.", 404);
  return runtime.transport(input, auth);
});
/** 촬영 토큰은 발급 당시 사용자 세션에 귀속되며, 사용할 때마다 중앙에서 확인한다. */
export function mobileSessionAuthorization(req: Request) {
  const auth = credentials(req);
  if (!auth.token) throw new AccessFault("로그인한 사용자만 휴대폰 촬영 연결을 발급할 수 있습니다.", 401);
  return async () => {
    const state = (await rpc({ operation: "state" }, auth)).state;
    if (!state?.connected || !state.user || !state.allowed)
      throw new AccessFault(state?.message || "발급 계정의 인증·이용 상태가 변경되었습니다. PC에서 로그인 후 촬영 연결을 다시 만드세요.", state?.connected ? state.user?.status === "locked" ? 423 : 403 : 503);
  };
}
export const requireBusinessAccess: RequestHandler = async (req, res, next) => {
  // 기존 임시 토큰 검증이 있는 휴대폰 촬영 경로만 보존한다.
  if (req.path === "/healthz" || /^\/mobile\/[^/]+(?:\/capture)?$/.test(req.path)
    || (req.method === "GET" && (req.path === "/videos/library" || /^\/videos\/files\/[1-5]\/[a-f0-9]+\.mp4$/.test(req.path)))) { next(); return; }
  const auth = credentials(req);
  if (!auth.token) { res.status(401).json({ error: "스마트 접수 시스템 사용자 로그인이 필요합니다." }); return; }
  // 다른 PC의 사용 중지·잠금도 다음 업무 요청부터 반영한다. 허용 캐시는 사용하지 않는다.
  const state = await getState(req);
  if (!state.connected || !state.user || !state.allowed) {
    res.status(!state.connected ? 503 : state.user?.status === "locked" ? 423 : 403).json({ error: state.message || "사용자 인증 또는 이용 승인이 필요합니다." }); return;
  }
  next();
};

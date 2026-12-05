import { Router, type Request, type Response } from "express";
import { SaveGoogleContactsCredentialsBody } from "@workspace/api-zod";
import { mobileSessionAuthorization } from "../lib/access-local";
import { GoogleContactsService } from "../lib/google-contacts-service";
import { GoogleContactsFault } from "../lib/google-contacts-api";
import { WindowsContactsVault } from "../lib/google-contacts-vault";

let service: GoogleContactsService | undefined;
/** Windows 실행 진입점에서만 구성한다. 공개 웹·중앙 인증 서버에는 비밀 보관소를 열지 않는다. */
export function configureGoogleContacts(profileRoot: string, customers: () => { name: string; phone: string }[]) {
  if (process.platform === "win32") service = new GoogleContactsService(new WindowsContactsVault(profileRoot), customers);
}
const router = Router();
router.use("/google-contacts", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
const unavailable = {
  available: false, configured: false, connected: false, connecting: false, busy: false, clientId: "",
  message: "Google 주소록 연결은 Windows x64 검정판에서 설정할 수 있습니다. 웹 미리보기에는 인증 정보를 저장하지 않습니다.",
};
router.get("/google-contacts/status", async (req, res) => {
  if (!service) { res.json(unavailable); return; }
  if (!loopback(req)) { res.status(403).json({ error: "매장 PC의 로컬 접수 창에서만 사용할 수 있습니다." }); return; }
  await respond(res, () => service!.status());
});
function loopback(req: Request) {
  return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(req.hostname)
    && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress || "");
}
router.use("/google-contacts", (req, res, next) => {
  if (!service) { res.status(409).json({ error: unavailable.message }); return; }
  // 쿠키 인증에 더해 로컬 Origin·JSON을 요구한다. 외부 사이트의 폼/직접 호출은 차단한다.
  if (!loopback(req) || req.headers.origin !== `http://${req.headers.host}` || !req.is("application/json")) {
    res.status(403).json({ error: "매장 PC의 접수 창에서 실행한 요청만 허용됩니다." }); return;
  }
  next();
});
async function respond(res: Response, run: () => Promise<unknown>) {
  res.setHeader("Cache-Control", "no-store");
  try { res.json(await run()); } catch (error) {
    // Google 응답 원문·토큰·OAuth 코드·요청 본문을 기록하거나 브라우저에 반환하지 않는다.
    res.status(error instanceof GoogleContactsFault ? (error.status >= 500 ? 503 : 409) : 503)
      .json({ error: error instanceof GoogleContactsFault ? error.message : "Google 연결 정보 처리에 실패했습니다. 기존 데이터는 보존됩니다." });
  }
}
router.put("/google-contacts/credentials", async (req, res) => {
  const parsed = SaveGoogleContactsCredentialsBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Google 연결 입력값을 확인해 주세요." }); return; }
  await respond(res, () => service!.credentials(parsed.data.clientId, parsed.data.clientSecret));
});
router.post("/google-contacts/connect", async (req, res) => {
  await respond(res, () => service!.connect(mobileSessionAuthorization(req)));
});
router.post("/google-contacts/disconnect", async (_req, res) => {
  await respond(res, () => service!.disconnect());
});
router.post("/google-contacts/sync", async (req, res) => {
  await respond(res, () => service!.sync(mobileSessionAuthorization(req)));
});
export default router;

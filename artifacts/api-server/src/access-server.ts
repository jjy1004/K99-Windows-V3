// 게시용 중앙 인증 전용 진입점. 세탁 고객·업무 SQLite·사진·백업 모듈은 가져오지 않는다.
import express, { type ErrorRequestHandler } from "express";
import pinoHttp from "pino-http";
import { pool } from "@workspace/db";
import { logger } from "./lib/logger";
import { CentralAccess } from "./lib/access-central-service";
import { AccessStore } from "./lib/access-central-store";
import { centralTransport } from "./lib/access-central-rpc";
import { accessRouter, accessCentralRouter, configureAccessRuntime } from "./lib/access-local";
import { AdminRecoveryConfigurationError, unlockAdministratorsOnce } from "./lib/access-admin-recovery";

configureAccessRuntime({ mode: "central", transport: centralTransport(new CentralAccess(new AccessStore(pool))) });
const app = express();
app.use(pinoHttp({ logger, serializers: {
  req: req => ({ id: req.id, method: req.method, url: req.url?.split("?")[0] }),
  res: res => ({ statusCode: res.statusCode }),
} }));
app.use(express.json({ limit: "2mb" }));
let healthProbe: Promise<unknown> | undefined;
app.get("/api/healthz", async (req, res) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!healthProbe) healthProbe = pool.query("SELECT m.id,s.token_hash,e.kind FROM k99_access_members m LEFT JOIN k99_access_sessions s ON false LEFT JOIN k99_access_events e ON false LIMIT 0")
      .finally(() => { healthProbe = undefined; });
    await Promise.race([healthProbe, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("계정 DB 준비 확인 시간 초과")), 5000);
    })]);
    res.json({ status: "ok" });
  } catch (error) {
    req.log.error({ name: error instanceof Error ? error.name : "연결오류" }, "중앙 계정 DB 준비 상태 확인 실패");
    res.status(503).json({ error: "중앙 계정 DB 연결과 계정 테이블 반영을 확인해 주세요." });
  } finally {
    if (timer) clearTimeout(timer);
  }
});
app.use("/api/access", accessRouter);
app.use("/api/k99-auth", accessCentralRouter);
const accessError: ErrorRequestHandler = (error, req, res, _next) => {
  const name = error instanceof Error ? error.name : "인증오류";
  req.log.error({ name }, "중앙 인증 요청 처리 실패"); // 원문 본문·비밀번호·토큰은 로그에 넣지 않는다.
  const status = error instanceof SyntaxError ? 400 : name === "PayloadTooLargeError" ? 413 : 500;
  res.status(status).json({ error: status === 413 ? "명단 크기가 너무 큽니다. 나누어 가져와 주세요." : "인증 요청 형식과 서버 상태를 확인해 주세요." });
};
app.use(accessError);
app.use((_req, res) => { res.status(404).json({ error: "중앙 인증 전용 서버입니다. 접수 업무 API는 제공하지 않습니다." }); });
const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port <= 0) throw new Error("중앙 인증 서버 포트가 지정되지 않았습니다.");
async function startCentralServer() {
  try {
    const recovery = await unlockAdministratorsOnce(new AccessStore(pool));
    logger.info({ state: recovery.state, restored: recovery.restored }, "관리자 일회 잠금 해제 상태 확인·비밀번호 해시 유지");
    app.listen(port, "0.0.0.0", () => logger.info({ port }, "K99 중앙 사용자 인증 서버 시작"));
  } catch (error) {
    logger.error({
      name: error instanceof Error ? error.name : "관리자복구오류",
      reason: error instanceof AdminRecoveryConfigurationError ? error.message : "중앙 DB의 일회 복구 처리를 완료하지 못했습니다.",
    }, "중앙 인증 서버 시작 중단: 기존 데이터는 트랜잭션으로 보호되며 설정 확인 후 다시 게시해 주세요.");
    await pool.end().catch(() => {});
    process.exitCode = 1;
  }
}
void startCentralServer();

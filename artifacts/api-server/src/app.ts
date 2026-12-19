import express, { type Express, type ErrorRequestHandler } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { accessRouter, accessCentralRouter, requireBusinessAccess } from "./lib/access-local";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0]?.replace(/\/mobile\/[^/]+/, "/mobile/비공개연결"),
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "46mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api/access", accessRouter);
app.use("/api/k99-auth", accessCentralRouter);
app.use("/api", requireBusinessAccess, router);

function classifyServerError(error: unknown): { status: number; message: string } {
  const err = error as { code?: string; errcode?: number; message?: string } | null;
  const code = String(err?.code ?? "");
  const errcode = typeof err?.errcode === "number" ? err.errcode : undefined;
  const msg = String(err?.message ?? "");
  if (
    (code === "ERR_SQLITE_ERROR" && (errcode === 5 || errcode === 6)) ||
    /SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked/i.test(msg)
  ) {
    return { status: 503, message: "자료 저장이 잠시 집중되고 있습니다(DB 잠금). 데이터는 보존되었습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (code === "SQLITE_CORRUPT" || errcode === 11 || /SQLITE_CORRUPT|database disk image is malformed/i.test(msg)) {
    return { status: 500, message: "저장 자료의 상태를 확인해야 합니다(DB 무결성 오류). 초기화하지 말고 담당자에게 문의해 주세요." };
  }
  if (code === "ENOSPC" || /ENOSPC|no space left on device/i.test(msg)) {
    return { status: 507, message: "컴퓨터 저장 공간이 부족합니다. 디스크 여유 공간을 확보한 뒤 다시 시도해 주세요." };
  }
  if (code === "EACCES" || code === "EPERM" || /EACCES|EPERM|permission denied/i.test(msg)) {
    return { status: 500, message: "저장 폴더 또는 파일 접근 권한이 없습니다. Windows 폴더 권한과 보안 프로그램을 확인해 주세요." };
  }
  if (code === "ENOENT" || /ENOENT|no such file or directory/i.test(msg)) {
    return { status: 500, message: "필요한 저장 경로 또는 파일을 찾지 못했습니다. 설정의 저장 경로를 확인해 주세요." };
  }
  return { status: 500, message: "처리 중 오류가 발생했습니다. 데이터는 보존되었습니다." };
}

const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const status = typeof error.status === "number" ? error.status : 500;
  if (status >= 500) {
    req.log.error({ name: error.name, code: (error as { code?: string })?.code }, "요청 처리 실패");
    const classified = classifyServerError(error);
    res.status(classified.status).json({ error: classified.message });
    return;
  }
  res.status(status).json({ error: error.message });
};
app.use(errorHandler);

export default app;

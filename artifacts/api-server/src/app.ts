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

const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const status = typeof error.status === "number" ? error.status : 500;
  if (status >= 500) req.log.error({ name: error.name }, "요청 처리 실패");
  res.status(status).json({
    error: status >= 500 ? "처리 중 오류가 발생했습니다. 데이터는 보존되었습니다." : error.message,
  });
};
app.use(errorHandler);

export default app;

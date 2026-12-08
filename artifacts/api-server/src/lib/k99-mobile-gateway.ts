import express, { type ErrorRequestHandler } from "express";
import { networkInterfaces } from "node:os";
import { SaveCaptureBody, SaveCaptureResponse } from "@workspace/api-zod";
import { configureMobileEndpoint, authorizeMobileSession, mobilePage } from "./k99-mobile";
import { saveCapture } from "./k99-photos";
import { fail } from "./k99-types";

const PORT = 47994;
export function isPrivateMobileAddress(ip: string) {
  const n = ip.split(".").map(Number);
  return n.length === 4 && n.every(v => Number.isInteger(v) && v >= 0 && v <= 255)
    && (n[0] === 10 || n[0] === 192 && n[1] === 168 || n[0] === 172 && n[1]! >= 16 && n[1]! <= 31);
}

export function mobileNetworkAddresses() {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/docker|veth|virtual|vethernet|tailscale|loopback/i.test(name))
    .sort(([a], [b]) => Number(/wi.?fi|wlan|무선/i.test(b)) - Number(/wi.?fi|wlan|무선/i.test(a)))
    .flatMap(([, entries]) => (entries ?? []).filter(v => v.family === "IPv4" && !v.internal && isPrivateMobileAddress(v.address)).map(v => v.address));
}

/** 업무 API와 분리하며, 15분 토큰의 사진 화면/업로드 두 경로만 연다. */
export function createMobileGateway(hosts: () => string[] = () => mobileNetworkAddresses().map(ip => `${ip}:${PORT}`)) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const host = req.headers.host ?? "";
    if (!hosts().includes(host) || req.headers.origin && req.headers.origin !== `http://${host}`) {
      res.status(403).json({ error: "매장 개인 네트워크의 촬영 연결에서만 접근할 수 있습니다." }); return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });
  app.get("/api/mobile/:token", async (req, res) => {
    await authorizeMobileSession(req.params.token);
    res.type("html").send(mobilePage(req.params.token));
  });
  app.post("/api/mobile/:token/capture", express.json({ limit: "14mb" }), async (req, res) => {
    const session = await authorizeMobileSession(req.params.token);
    const input = SaveCaptureBody.safeParse({ itemId: session.itemId, material: session.material, color: session.color,
      kind: session.kind ?? "intake", dataUrl: req.body?.dataUrl });
    if (!input.success) { res.status(400).json({ error: "올바른 촬영 사진이 필요합니다." }); return; }
    res.status(201).json(SaveCaptureResponse.parse(saveCapture(session.orderId, input.data)));
  });
  app.use((_req, res) => { res.status(404).json({ error: "휴대폰 촬영 전용 연결입니다." }); });
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    const status = typeof error.status === "number" ? error.status : 500;
    res.status(status).json({ error: status >= 500 ? "촬영을 처리하지 못했습니다. 사진을 다시 확인해 주세요." : error.message });
  };
  app.use(errors);
  return app;
}

export async function startMobileCaptureGateway() {
  const server = createMobileGateway().listen(PORT, "0.0.0.0");
  try {
    await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    configureMobileEndpoint(() => {
      const ip = mobileNetworkAddresses()[0];
      if (!ip) throw fail("휴대폰에 연결할 매장 네트워크 주소가 없습니다. PC와 휴대폰을 같은 Wi-Fi에 연결해 주세요.", 409);
      return `http://${ip}:${PORT}`;
    });
    return () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
    });
  } catch {
    configureMobileEndpoint(() => { throw fail("휴대폰 촬영 연결을 열지 못했습니다. 실행 중인 검증판을 확인하고 Windows 방화벽의 개인 네트워크 허용을 확인해 주세요.", 409); });
    return async () => {};
  }
}

import { Router } from "express";
import { PerformCentralAccessRpcBody, PerformCentralAccessRpcResponse } from "@workspace/api-zod";
import { AccessFault, tokenHash } from "./access-policy";
import type { CentralAccess } from "./access-central-service";
import type { AccessTransport } from "./access-transport";

export function centralTransport(service: CentralAccess): AccessTransport {
  return async (input, credentials) => {
    let reply: object;
    if (input.operation === "state") reply = { state: await service.state(credentials) };
    else if (input.operation === "action") {
      if (!input.input) throw new AccessFault("인증 요청 내용을 확인해 주세요.");
      reply = { result: await service.action(input.input, credentials) };
    } else reply = { [input.operation]: await service.query(input.operation, input.params ?? {}, credentials) };
    return PerformCentralAccessRpcResponse.parse({ protocol: "k99-access-v1", ...reply });
  };
}
export function centralRouter(transport: AccessTransport) {
  const router = Router(), limits = new Map<string, { until: number; n: number }>();
  router.post("/rpc", async (req, res): Promise<void> => {
    try {
      const now = Date.now(), bearer = req.get("authorization") ?? "", admin = req.get("x-k99-admin") ?? "";
      const credentials = { token: /^Bearer [a-f0-9]{64}$/.test(bearer) ? bearer.slice(7) : undefined, adminToken: /^[a-f0-9]{64}$/.test(admin) ? admin : undefined };
      // 프록시 뒤의 정상 PC들이 하나의 IP 한도에 묶이지 않도록 세션별로 제한한다.
      const key = credentials.token ? tokenHash(credentials.token) : req.socket.remoteAddress ?? "인증";
      if (limits.size > 2000) for (const [id, entry] of limits) if (entry.until <= now) limits.delete(id);
      if (!limits.has(key) && limits.size >= 2000) limits.delete(limits.keys().next().value!);
      const bucket = limits.get(key);
      if (bucket && bucket.until > now && bucket.n >= 300) throw new AccessFault("인증 요청이 많습니다. 잠시 후 다시 시도해 주세요.", 429);
      if (!bucket || bucket.until <= now) limits.set(key, { until: now + 60000, n: 1 }); else bucket.n++;
      const input = PerformCentralAccessRpcBody.safeParse(req.body);
      if (!input.success) throw new AccessFault("인증 요청 형식을 확인해 주세요.");
      res.setHeader("Cache-Control", "no-store");
      res.json(await transport(input.data, credentials));
    } catch (error) {
      const known = error instanceof AccessFault;
      if (!known) req.log?.error({ name: error instanceof Error ? error.name : "인증오류" }, "중앙 사용자 인증 처리 실패");
      res.status(known ? error.status : 503).json({ error: known ? error.message : "중앙 사용자 인증 저장소를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요." });
    }
  });
  return router;
}

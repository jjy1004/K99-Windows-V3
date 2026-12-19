import { Router, type Request } from "express";
import { PerformCentralAccessRpcBody, PerformCentralAccessRpcResponse } from "@workspace/api-zod";
import { AccessFault, tokenHash } from "./access-policy";
import type { CentralAccess } from "./access-central-service";
import type { AccessTransport } from "./access-transport";

function clientIp(req: Request): string {
  const forwarded = req.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && first.length <= 64) return first;
  }
  const realIp = req.get("x-real-ip")?.trim();
  if (realIp && realIp.length <= 64) return realIp;
  return req.socket.remoteAddress ?? "인증";
}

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
      const input = PerformCentralAccessRpcBody.safeParse(req.body);
      if (!input.success) throw new AccessFault("인증 요청 형식을 확인해 주세요.");
      // 프록시 뒤 실제 클라이언트 IP를 우선 식별하고, state 조회와 login/guest 액션의 레이트 리밋을 분리한다.
      const opGroup = input.data.operation === "state" ? "state" : input.data.operation === "action" ? "action" : "query";
      const maxPerMinute = opGroup === "state" ? 600 : opGroup === "action" ? 120 : 300;
      const subject = credentials.token ? tokenHash(credentials.token) : clientIp(req);
      const key = `${opGroup}:${subject}`;
      if (limits.size > 4000) for (const [id, entry] of limits) if (entry.until <= now) limits.delete(id);
      if (!limits.has(key) && limits.size >= 4000) limits.delete(limits.keys().next().value!);
      const bucket = limits.get(key);
      if (bucket && bucket.until > now && bucket.n >= maxPerMinute) throw new AccessFault("인증 요청이 많습니다. 잠시 후 다시 시도해 주세요.", 429);
      if (!bucket || bucket.until <= now) limits.set(key, { until: now + 60000, n: 1 }); else bucket.n++;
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

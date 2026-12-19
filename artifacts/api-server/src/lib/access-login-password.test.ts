import assert from "node:assert/strict";
import express from "express";
import { loginPasswordMatches } from "./access-login-password";
import { passwordHash } from "./access-policy";
import { centralRouter } from "./access-central-rpc";

// 1. 일반 회원(member): 하이픈 유무, K/k/ㅏ, 전각 숫자/기호, 앞뒤 공백 교차 허용 + 4자리 숫자 불일치 거절
const hashNoDashLower = await passwordHash("k3253");
const hashNoDashUpper = await passwordHash("K3253");
const hashWithDashUpper = await passwordHash("K-3253");

for (const stored of [hashNoDashLower, hashNoDashUpper, hashWithDashUpper]) {
  for (const okInput of ["K3253", "k3253", "K-3253", "k-3253", "ㅏ3253", "ㅏ-3253", "Ｋ－３２５３", " K-3253 ", "K–3253", "K—3253"]) {
    assert.equal(await loginPasswordMatches(okInput, stored, "member"), true, `member 입력 허용: ${okInput}`);
  }
  for (const badInput of ["K3254", "K-3254", "3253", "K325", "K32530", "A3253", ""]) {
    assert.equal(await loginPasswordMatches(badInput, stored, "member"), false, `member 잘못된 입력 거절: ${badInput}`);
  }
}

// 2. 관리자(admin): 엄격 일치 유지 (K-3253 저장 시 k-3253, K3253, ㅏ-3253 모두 거절)
assert.equal(await loginPasswordMatches("K-3253", hashWithDashUpper, "admin"), true);
assert.equal(await loginPasswordMatches("k-3253", hashWithDashUpper, "admin"), false);
assert.equal(await loginPasswordMatches("K3253", hashWithDashUpper, "admin"), false);
assert.equal(await loginPasswordMatches("ㅏ-3253", hashWithDashUpper, "admin"), false);
assert.equal(await loginPasswordMatches(" K-3253 ", hashWithDashUpper, "admin"), false);

// 3. centralRouter: state 조회와 action 레이트 리밋 분리 + X-Forwarded-For 클라이언트 IP 분리 검증
const app = express();
app.use(express.json());
app.use("/api/k99-auth", centralRouter(async input => {
  if (input.operation === "state") {
    return {
      protocol: "k99-access-v1",
      state: {
        mode: "central", configured: true, connected: true, needsBootstrap: false, bootstrapReady: true,
        rememberedPhone: "", user: null, allowed: false, admin: null,
        serverTime: new Date().toISOString(), today: "2026-12-19", message: "", centralUrl: "", leaseMs: 0,
      },
    };
  }
  return { protocol: "k99-access-v1", result: { message: "ok" } };
}));

const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const addr = server.address();
assert.ok(addr && typeof addr !== "string");
const origin = `http://127.0.0.1:${addr.port}`;

try {
  // IP A에서 action을 120회 채워 121회째에 429가 뜨더라도:
  // 1) 같은 IP A의 state 조회는 200으로 정상 응답 (버킷 분리)
  // 2) 다른 IP B의 action 요청도 200으로 정상 응답 (X-Forwarded-For IP 분리)
  for (let i = 0; i < 120; i++) {
    const r = await fetch(`${origin}/api/k99-auth/rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
      body: JSON.stringify({ operation: "action", input: { action: "logout" } }),
    });
    assert.equal(r.status, 200);
  }
  const blockedActionA = await fetch(`${origin}/api/k99-auth/rpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
    body: JSON.stringify({ operation: "action", input: { action: "logout" } }),
  });
  assert.equal(blockedActionA.status, 429, "같은 IP의 action 121회째는 429");

  const stateA = await fetch(`${origin}/api/k99-auth/rpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
    body: JSON.stringify({ operation: "state" }),
  });
  assert.equal(stateA.status, 200, "action 한도 도달 후에도 같은 IP의 state 조회는 정상");

  const actionB = await fetch(`${origin}/api/k99-auth/rpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.20" },
    body: JSON.stringify({ operation: "action", input: { action: "logout" } }),
  });
  assert.equal(actionB.status, 200, "프록시 뒤 다른 클라이언트 IP의 action은 영향 없음");
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()));
}

process.stdout.write("통과: 회원 K/k/ㅏ·하이픈·전각·공백 관용화, 4자리 불일치 거절, 관리자 엄격 일치, RPC state/action 및 X-Forwarded-For 레이트 리밋 분리\n");

import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { pool } from "@workspace/db";
import { CentralAccess } from "./access-central-service";
import { AccessStore, type AccessPool, type AccessCredentials } from "./access-central-store";
import { AccessFault, newToken } from "./access-policy";
import { centralTransport } from "./access-central-rpc";
import type { AccessActionInput } from "@workspace/api-zod";

const client = await pool.connect(), release = client.release.bind(client);
const publicCounts = async () => (await client.query("SELECT (SELECT COUNT(*) FROM public.k99_access_members) AS users,(SELECT COUNT(*) FROM public.k99_access_events) AS events")).rows[0];
const before = await publicCounts();
try {
  for (const table of ["k99_access_members", "k99_access_sessions", "k99_access_events"])
    await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  client.release = () => {};
  let now = Date.parse("2026-12-04T00:00:00Z");
  const setup = newToken(), password = newToken();
  const pinA = String(randomInt(1_000_000)).padStart(6, "0");
  const pinB = String((Number(pinA) + 1) % 1_000_000).padStart(6, "0");
  const service = new CentralAccess(new AccessStore({ connect: async () => client } as unknown as AccessPool), () => now, () => setup);
  const rpc = centralTransport(service);
  const run = async (input: AccessActionInput, auth: AccessCredentials = {}) => {
    const result = (await rpc({ operation: "action", input }, auth)).result;
    assert.ok(result); return result;
  };
  const deny = (request: Promise<unknown>, status: number) => assert.rejects(request, (e: unknown) => e instanceof AccessFault && e.status === status);
  const rows = [1, 2, 3, 4].map(n => ({ name: `격리 PIN 검사 ${n}`, phone: `0000000010${n}`, password, storeName: "격리 검사", role: n <= 3 ? "admin" as const : "member" as const }));
  await run({ action: "bootstrap", setupKey: setup, rows });
  const login = async (n: number) => {
    const { token } = await run({ action: "login", phone: rows[n - 1]!.phone, password });
    assert.ok(token); return { token };
  };
  const admin = async (n: number) => {
    const auth: AccessCredentials = await login(n);
    auth.adminToken = (await run({ action: "admin-login", password }, auth)).adminToken;
    return auth;
  };
  const read = async (n: number) => (await client.query("SELECT * FROM k99_access_members WHERE phone=$1", [rows[n - 1]!.phone])).rows[0];
  const protectedState = (row: Awaited<ReturnType<typeof read>>) => ({
    password: row.password_hash, role: row.role, blocked: row.blocked,
    approval: row.approval_until, trial: row.trial_started_at, trialUntil: row.trial_until,
  });
  const originalA = protectedState(await read(1)), originalB = protectedState(await read(2));
  await deny(run({ action: "pin-setup", pin: pinA }), 401);
  const a = await admin(1);
  assert.equal((await service.state(a)).admin?.recoveryPinConfigured, false);
  await run({ action: "pin-setup", pin: pinA }, a);
  assert.equal((await service.state(a)).admin?.recoveryPinConfigured, true);
  const pinHash = (await read(1)).recovery_pin_hash;
  assert.ok(pinHash.startsWith("scrypt$")); assert.notEqual(pinHash, pinA);
  await deny(run({ action: "pin-setup", pin: pinB }, a), 409);
  assert.equal((await read(1)).recovery_pin_hash, pinHash);
  const b = await admin(2);
  await run({ action: "pin-setup", pin: pinB }, b);
  // 회원이 관리자 비밀번호를 알더라도 다른 관리자의 PIN을 대신 설정하지 못한다.
  const member: AccessCredentials = await login(4);
  member.adminToken = (await run({ action: "admin-login", password }, member)).adminToken;
  await deny(run({ action: "pin-setup", pin: pinA }, member), 403);
  await deny(run({ action: "pin-unlock", phone: rows[3]!.phone, pin: pinA }), 403);
  await deny(run({ action: "pin-unlock", phone: rows[2]!.phone, pin: pinA }), 403);
  for (const n of [1, 2]) {
    for (let i = 1; i <= 5; i++) await deny(run({ action: "login", phone: rows[n - 1]!.phone, password: "격리 검사 오입력" }), i === 5 ? 423 : 401);
  }
  await deny(run({ action: "login", phone: rows[0]!.phone, password }), 423);
  await deny(run({ action: "pin-unlock", phone: rows[0]!.phone, pin: "한글12" }), 400);
  // A의 PIN을 B 번호에 넣어도 B는 풀리지 않는다.
  await deny(run({ action: "pin-unlock", phone: rows[1]!.phone, pin: pinA }), 401);
  assert.ok((await read(2)).locked_at);
  const recovered = await run({ action: "pin-unlock", phone: rows[0]!.phone, pin: pinA });
  assert.equal(recovered.token, undefined); assert.equal(recovered.adminToken, undefined);
  assert.equal((await read(1)).failed_attempts, 0); assert.equal((await read(1)).locked_at, null);
  assert.equal((await service.state(a)).allowed, false);
  assert.deepEqual(protectedState(await read(1)), originalA);
  const loggedA = await login(1);
  assert.equal((await service.state(loggedA)).allowed, true);
  for (let i = 2; i <= 5; i++) await deny(run({ action: "pin-unlock", phone: rows[1]!.phone, pin: pinA }), i === 5 ? 429 : 401);
  await deny(run({ action: "pin-unlock", phone: rows[1]!.phone, pin: pinB }), 429);
  now += 15 * 60_000 + 1;
  await run({ action: "pin-unlock", phone: rows[1]!.phone, pin: pinB });
  assert.equal((await read(2)).locked_at, null);
  assert.deepEqual(protectedState(await read(2)), originalB);
  await client.query("UPDATE k99_access_members SET blocked=true,locked_at=$2,failed_attempts=5 WHERE phone=$1", [rows[0]!.phone, new Date(now)]);
  await deny(run({ action: "pin-unlock", phone: rows[0]!.phone, pin: pinA }), 403);
  assert.equal((await read(1)).blocked, true); assert.ok((await read(1)).locked_at);
  const c = await admin(3);
  const memberList = await service.query("members", {}, c), events = await service.query("audit", {}, c);
  const safe = JSON.stringify({ memberList, events });
  assert.ok(!safe.includes(pinHash)); assert.ok(!safe.includes("recovery_pin_hash")); assert.ok(!safe.includes('"pin":'));
  assert.deepEqual(await publicCounts(), before);
  console.log("통과: 격리 PIN 설정·중복 덮어쓰기 거절·본인 한정·타 계정/회원/미설정 거절·5회 PIN 제한·15분 경계·기존 비밀번호 재로그인·세션 폐기·사용 중지 유지·해시/권한/기간/실계정 보존");
} finally {
  for (const table of ["k99_access_events", "k99_access_sessions", "k99_access_members"])
    await client.query(`DROP TABLE IF EXISTS pg_temp.${table}`);
  client.release = release; release(); await pool.end();
}

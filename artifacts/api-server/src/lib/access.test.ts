import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { request as httpRequest } from "node:http";
import { createHash } from "node:crypto";
import { pool } from "@workspace/db";
import { CentralAccess } from "./access-central-service";
import { accessMembersList } from "./access-central-queries";
import { AccessStore, type AccessPool, type AccessCredentials } from "./access-central-store";
import { centralTransport } from "./access-central-rpc";
import { accessRouter, configureAccessRuntime, mobileSessionAuthorization, requireBusinessAccess } from "./access-local";
import { AccessFault, ENDED, FREE_END, LOCKED, TRIAL_MS, addMonths, newToken, phoneId } from "./access-policy";
import type { AccessActionInput } from "@workspace/api-zod";

const client = await pool.connect(), release = client.release.bind(client);
const profile = fs.mkdtempSync(path.resolve("generated-artifacts/access-unit-"));
const countsBefore = (await client.query("SELECT (SELECT COUNT(*) FROM public.k99_access_members) AS users,(SELECT COUNT(*) FROM public.k99_access_events) AS events")).rows[0];
try {
  // 접속을 닫으면 사라지는 임시 테이블만 사용한다. 운영/개발 실제 계정은 등록·변경하지 않는다.
  for (const table of ["k99_access_members", "k99_access_sessions", "k99_access_events"])
    await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  client.release = () => {};
  const fixturePool = { connect: async () => client } as unknown as AccessPool;
  let now = FREE_END - 1000;
  const setup = newToken(), password = newToken(), changedPassword = newToken();
  const a = new CentralAccess(new AccessStore(fixturePool), () => now, () => setup);
  const b = new CentralAccess(new AccessStore(fixturePool), () => now, () => setup);
  const ta = centralTransport(a), tb = centralTransport(b);
  const run = async (input: AccessActionInput, auth: AccessCredentials = {}, other = false) => {
    const result = (await (other ? tb : ta)({ operation: "action", input }, auth)).result;
    assert.ok(result); return result;
  };
  const denied = async (promise: Promise<unknown>, status: number) => assert.rejects(promise, (error: unknown) => error instanceof AccessFault && error.status === status);
  const roster = [
    ...[1, 2, 3].map(n => ({ name: `임시 검증 관리자 ${n}`, phone: `0000000000${n}`, password: n === 3 ? "v2 " : password, storeName: "임시 검사", role: "admin" as const })),
    ...[4, 5].map(n => ({ name: `임시 검증 회원 ${n}`, phone: `0000000000${n}`, password, storeName: "임시 검사", role: "member" as const })),
  ];
  assert.equal((await a.state()).needsBootstrap, true);
  await denied(run({ action: "bootstrap", setupKey: "틀린 등록키", rows: roster }), 403);
  await denied(run({ action: "bootstrap", setupKey: setup, rows: roster.slice(0, 2) }), 400);
  assert.equal((await run({ action: "bootstrap", setupKey: setup, rows: roster })).imported, 5);
  await denied(run({ action: "bootstrap", setupKey: setup, rows: roster }), 409);
  assert.equal((await a.state()).needsBootstrap, false);
  const unvisited = (await accessMembersList(client, {}, now)).members.find(row => row.role === "member")!;
  assert.equal(unvisited.firstLoginAt, null);
  assert.equal(unvisited.loginCount, 0);
  assert.equal(unvisited.accessUntil, new Date(FREE_END).toISOString());
  assert.ok((await client.query("SELECT password_hash FROM k99_access_members LIMIT 1")).rows[0].password_hash.startsWith("scrypt$"));
  const login = async (phone: string, pass = password, other = false) => {
    const result = await run({ action: "login", phone, password: pass }, {}, other);
    assert.ok(result.token); return { token: result.token };
  };
  let admin = await login(roster[0]!.phone);
  assert.equal((await a.state(await login(roster[2]!.phone, roster[2]!.password))).user?.role, "admin");
  let member = await login(roster[3]!.phone);
  assert.equal((await a.state(member)).allowed, true);
  assert.equal((await a.state(member)).user?.trialStartedAt, null);
  for (let n = 1; n <= 5; n++) await denied(login(roster[4]!.phone, "틀린 비밀번호"), n === 5 ? 423 : 401);
  await denied(login(roster[4]!.phone), 423);
  const lockedMember = (await client.query("SELECT * FROM k99_access_members WHERE phone=$1", [roster[4]!.phone])).rows[0];
  assert.equal(lockedMember.failed_attempts, 5);
  now = FREE_END;
  const january = await a.state(member);
  assert.equal(january.user?.trialStartedAt, new Date(FREE_END).toISOString());
  assert.equal(january.user?.trialUntil, new Date(FREE_END + TRIAL_MS).toISOString());
  assert.equal(january.allowed, true);
  now += 2 * 86400_000;
  member = await login(roster[3]!.phone, password, true);
  assert.equal((await b.state(member)).user?.trialStartedAt, january.user?.trialStartedAt);
  await denied(login(roster[4]!.phone), 423); // 날짜가 바뀌어도 잠금 해제하지 않는다.
  await denied(run({ action: "guest", name: "임시 비회원", phone: "00000000006", consent: false }), 400);
  const guestLogin = await run({ action: "guest", name: "임시 비회원", phone: "00000000006", consent: true, storeName: "임시 검사" });
  assert.ok(guestLogin.token); const guest = { token: guestLogin.token };
  const guestFirst = (await a.state(guest)).user!;
  await denied(run({ action: "guest", name: "다른 이름", phone: "00000000006", consent: true }), 401);
  await denied(a.query("members", {}, guest), 403);
  await denied(run({ action: "admin-login", password }, guest), 403);
  now = FREE_END + TRIAL_MS;
  member = await login(roster[3]!.phone);
  assert.equal((await a.state(member)).allowed, false);
  assert.equal((await a.state(member)).message, ENDED);
  admin = await login(roster[0]!.phone);
  const proof = await run({ action: "admin-login", password }, admin);
  assert.ok(proof.adminToken); const manager = { ...admin, adminToken: proof.adminToken };
  await denied(a.query("members", {}, { ...admin, adminToken: newToken() }), 403);
  const all = await a.query("members", {}, manager) as { members: Array<{ id: string; phone: string; role: string; lastLoginAt: string | null; firstLoginAt: string | null; loginCount: number; consentedAt: string | null; stoppedAt: string | null }> };
  const recentTimes = all.members.map(row => Date.parse(row.lastLoginAt ?? "") || 0);
  assert.deepEqual(recentTimes, [...recentTimes].sort((a, b) => b - a), "관리자 목록은 등록순이 아닌 최근 접속순");
  const currentNow = now;
  now -= 30 * 86400_000;
  await run({ action: "guest", name: "과거 검증 비회원", phone: "00000000007", consent: true });
  const oldLoginAt = new Date(now).toISOString();
  now = currentNow;
  const guestsOnly = await a.query("members", { filter: "guest" }, manager) as typeof all;
  assert.ok(guestsOnly.members.every(row => row.role === "guest"));
  assert.equal(guestsOnly.members.find(row => row.phone === "00000000007")?.lastLoginAt, oldLoginAt, "일주일 전보다 오래된 접속도 제외하지 않는다");
  const membersOnly = await a.query("members", { filter: "member" }, manager) as typeof all;
  assert.ok(membersOnly.members.every(row => row.role === "member"), "정회원은 비회원·관리자와 분리 조회");
  const guestSummary = all.members.find(row => row.id === guestFirst.id)!;
  assert.ok(guestSummary.consentedAt && guestSummary.firstLoginAt);
  assert.equal(guestSummary.loginCount, 1);
  assert.ok(all.members.find(row => row.phone === roster[0]!.phone)!.loginCount >= 1);
  assert.equal(all.members.find(row => row.phone === roster[4]!.phone)!.firstLoginAt, null);
  const id = all.members.find(row => row.phone === roster[3]!.phone)!.id;
  await run({ action: "member-update", userId: id, memberAction: "block" }, manager);
  await denied(login(roster[3]!.phone), 403);
  assert.equal((await a.state(member)).allowed, false, "사용 중지는 기존 세션도 폐기한다");
  const stopped = (await a.query("members", {}, manager) as typeof all).members.find(row => row.id === id)!;
  assert.equal(stopped.stoppedAt, new Date(now).toISOString(), "기존 사용 정지 이력에서 실제 정지일 조회");
  const firstBeforeStop = all.members.find(row => row.id === id)!.firstLoginAt;
  assert.equal(stopped.firstLoginAt, firstBeforeStop, "정지 이력을 최초 접속일에 섞지 않는다");
  await run({ action: "member-update", userId: id, memberAction: "unblock" }, manager);
  assert.equal((await a.state(member)).allowed, false, "사용 중지 해제 후에도 예전 세션은 되살아나지 않는다");
  assert.equal((await a.query("members", {}, manager) as typeof all).members.find(row => row.id === id)!.stoppedAt, stopped.stoppedAt, "해제 후에도 정지 기록은 보존");
  await run({ action: "member-update", userId: id, memberAction: "grant", months: 1 }, manager);
  member = await login(roster[3]!.phone);
  assert.equal((await b.state(member)).allowed, true); // 다른 PC가 즉시 같은 승인 읽음
  const beforeImport = (await client.query("SELECT * FROM k99_access_members WHERE id=$1", [id])).rows[0];
  const imported = await run({ action: "member-import", rows: [{ ...roster[3]!, password: changedPassword }] }, manager);
  assert.equal(imported.preserved, 1);
  assert.deepEqual((await client.query("SELECT * FROM k99_access_members WHERE id=$1", [id])).rows[0], beforeImport);
  assert.ok((await a.query("members", { filter: "locked" }, manager) as typeof all).members.some(row => row.id === lockedMember.id), "다른 날짜의 5회 잠금도 전용 목록에 유지");
  await run({ action: "member-update", userId: lockedMember.id, memberAction: "unlock-reset", password: changedPassword }, manager);
  assert.ok(!(await a.query("members", { filter: "locked" }, manager) as typeof all).members.some(row => row.id === lockedMember.id), "비밀번호 변경 후 현재 잠금 목록에서 해제");
  const resetState = (await client.query("SELECT locked_at,unlocked_at,failed_attempts FROM k99_access_members WHERE id=$1", [lockedMember.id])).rows[0];
  assert.equal(resetState.locked_at, null); assert.equal(resetState.failed_attempts, 0); assert.ok(resetState.unlocked_at);
  await denied(login(roster[4]!.phone, password), 401);
  await login(roster[4]!.phone, changedPassword);
  assert.equal((await client.query("SELECT failed_attempts FROM k99_access_members WHERE id=$1", [lockedMember.id])).rows[0].failed_attempts, 0);
  await run({ action: "member-update", userId: guestFirst.id, memberAction: "promote", password: changedPassword, months: 6 }, manager);
  const promoted = (await a.state(await login("00000000006", changedPassword))).user!;
  assert.equal(promoted.role, "member"); assert.equal(promoted.trialStartedAt, guestFirst.trialStartedAt);
  now += 1000;
  for (let n = 1; n <= 5; n++) await denied(login(roster[4]!.phone, "다시 틀린 비밀번호"), n === 5 ? 423 : 401);
  const audit = await a.query("audit", { date: "2026-12-31" }, manager) as { errors: Array<{ phone: string; count: number; lockedAt: string | null; unlockedAt: string | null; currentlyLocked: boolean }> };
  assert.equal(audit.errors.find(row => row.phone === roster[4]!.phone)?.count, 5);
  assert.equal(audit.errors.find(row => row.phone === roster[4]!.phone)?.lockedAt, new Date(FREE_END - 1000).toISOString());
  assert.ok(audit.errors.find(row => row.phone === roster[4]!.phone)?.unlockedAt);
  assert.equal(audit.errors.find(row => row.phone === roster[4]!.phone)?.currentlyLocked, true);
  await run({ action: "member-update", userId: lockedMember.id, memberAction: "block" }, manager);
  await run({ action: "member-update", userId: lockedMember.id, memberAction: "extend", months: 1 }, manager);
  let separated = (await client.query("SELECT * FROM k99_access_members WHERE id=$1", [lockedMember.id])).rows[0];
  assert.equal(separated.blocked, true); assert.ok(separated.locked_at); assert.equal(separated.failed_attempts, 5);
  const preservedUntil = separated.approval_until.toISOString();
  await run({ action: "member-update", userId: lockedMember.id, memberAction: "unlock" }, manager);
  separated = (await client.query("SELECT * FROM k99_access_members WHERE id=$1", [lockedMember.id])).rows[0];
  assert.equal(separated.blocked, true); assert.equal(separated.locked_at, null); assert.equal(separated.failed_attempts, 0);
  assert.equal(separated.approval_until.toISOString(), preservedUntil);
  await denied(login(roster[4]!.phone, changedPassword), 403);
  await run({ action: "member-update", userId: lockedMember.id, memberAction: "unlock-reset", password: changedPassword }, manager);
  assert.equal((await client.query("SELECT blocked FROM k99_access_members WHERE id=$1", [lockedMember.id])).rows[0].blocked, true);
  await run({ action: "member-update", userId: lockedMember.id, memberAction: "unblock" }, manager);
  await login(roster[4]!.phone, changedPassword);
  const delegated = await login(roster[4]!.phone, changedPassword);
  for (let n = 1; n <= 5; n++) await denied(run({ action: "admin-login", password: "틀린 관리자 비밀번호" }, delegated), n === 5 ? 423 : 401);
  const afterAdminFail = (await client.query("SELECT failed_attempts,locked_at FROM k99_access_members WHERE id=$1", [lockedMember.id])).rows[0];
  assert.equal(afterAdminFail.failed_attempts, 0, "관리자 2차 인증 실패가 진입 사용자 계정의 failed_attempts를 올리지 않는다");
  assert.equal(afterAdminFail.locked_at, null, "관리자 2차 인증 5회 실패가 진입 사용자 계정을 연쇄 잠금하지 않는다");
  const delegatedFresh = await login(roster[4]!.phone, changedPassword);
  const delegatedProof = await run({ action: "admin-login", password }, delegatedFresh);
  await client.query("UPDATE k99_access_members SET approval_until=$2,trial_until=$2 WHERE id=$1", [lockedMember.id, new Date(now)]);
  const expiredDelegate = { ...delegatedFresh, adminToken: delegatedProof.adminToken };
  assert.equal((await a.state(expiredDelegate)).admin, null);
  await denied(a.query("members", {}, expiredDelegate), 403);
  await run({ action: "member-update", userId: lockedMember.id, memberAction: "grant", months: 1 }, manager);
  for (let n = 1; n <= 5; n++) await denied(login(roster[2]!.phone, "임시 잘못된 관리자 비밀번호"), n === 5 ? 423 : 401);
  const legacyAdmin = (await client.query("SELECT id FROM k99_access_members WHERE phone=$1", [roster[2]!.phone])).rows[0];
  await run({ action: "member-update", userId: legacyAdmin.id, memberAction: "unlock" }, manager);
  await login(roster[2]!.phone, roster[2]!.password);
  const missingPhone = "00000000009";
  await denied(run({ action: "login", phone: "번호 오류", password }), 400);
  await denied(run({ action: "login", phone: missingPhone, password }), 401);
  await denied(run({ action: "guest", name: "오류 검증 비회원", phone: missingPhone, consent: false }), 400);
  await denied(run({ action: "guest", name: "이름 불일치", phone: "00000000007", consent: true }), 401);
  const kinds = (await client.query("SELECT kind FROM k99_access_events")).rows.map(row => row.kind);
  for (const kind of ["번호 형식 오류", "비회원 동의 거절", "비회원 이름 불일치", "잠금 후 재시도", "사용 중지 후 로그인 시도", "잠금 해제"]) assert(kinds.includes(kind), `${kind} 저장`);
  const freshAudit = await a.query("audit", { date: "2026-12-31" }, manager) as { errors: Array<{ phone: string; currentFailedAttempts: number; currentStatus: string; blocked: boolean }> };
  assert.equal(freshAudit.errors.find(row => row.phone === roster[4]!.phone)?.currentFailedAttempts, 0);
  assert.equal(freshAudit.errors.find(row => row.phone === roster[4]!.phone)?.currentStatus, "active");
  const exported = JSON.stringify(await a.query("export", { kind: "members" }, manager));
  assert.ok(!exported.includes(password) && !exported.includes(changedPassword) && !exported.includes("password_hash") && !exported.includes(proof.adminToken));
  now += 11 * 60_000;
  await denied(a.query("members", {}, manager), 403);
  now = FREE_END + 40 * 86400_000;
  member = await login(roster[3]!.phone);
  assert.equal((await a.state(member)).allowed, false);
  await denied(run({ action: "admin-login", password }, member), 403);
  assert.equal((await a.state(member)).user?.trialStartedAt, january.user?.trialStartedAt);
  assert.equal(addMonths(Date.parse("2027-01-31T10:15:00+09:00"), 1).toISOString(), "2027-02-28T01:15:00.000Z");
  assert.equal(addMonths(Date.parse("2028-02-29T10:15:00+09:00"), 12).toISOString(), "2029-02-28T01:15:00.000Z");
  assert.equal(phoneId("+82 10-0000-0000"), "01000000000");
  assert.ok(LOCKED.includes("010-2456-6905"));

  // 실제 Express 경계·쿠키·재실행 및 비밀번호만 재입장을 검사한다.
  configureAccessRuntime({ mode: "desktop", profileRoot: profile, transport: async (input, auth) => {
    const result = await ta(input, auth);
    // 구형 중앙 서버가 15초 임대를 주더라도 새 업무 요청은 반드시 재검증해야 한다.
    if (result.state) result.state.leaseMs = 15000;
    return result;
  } });
  const app = express(); app.use(express.json()); app.use("/api/access", accessRouter);
  app.use("/api", requireBusinessAccess); app.get("/api/workspace", (_req, res) => { res.json({ test: true }); });
  let captureOwner: (() => Promise<void>) | undefined;
  app.post("/api/test-owner", (req, res) => { captureOwner = mobileSessionAuthorization(req); res.json({ test: true }); });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`, jar = new Map<string, string>();
  async function request(url: string, data?: object) {
    const response = await fetch(origin + url, { method: data ? "POST" : "GET", headers: { "Content-Type": "application/json", Cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; ") }, ...(data ? { body: JSON.stringify(data) } : {}) });
    for (const item of response.headers.getSetCookie()) { const [key, ...rest] = item.split(";")[0]!.split("="), value = rest.join("="); if (value) jar.set(key!, value); else jar.delete(key!); }
    return { response, body: await response.json() as Record<string, unknown> };
  }
  function mobileRequest(url: string, data?: object, cookie = "") {
    // Node fetch는 Host 재지정을 무시하므로 HTTP 경계를 직접 검사한다.
    return new Promise<{ status: number; cookies: string[]; body: Record<string, unknown> }>((resolve, reject) => {
      const req = httpRequest(origin + url, { method: data ? "POST" : "GET",
        headers: { Host: "mobile.example", "Content-Type": "application/json", Cookie: cookie } }, res => {
        const chunks: Buffer[] = [];
        res.on("data", chunk => chunks.push(Buffer.from(chunk)));
        res.on("end", () => { try { resolve({ status: res.statusCode!, cookies: res.headers["set-cookie"] ?? [], body: JSON.parse(Buffer.concat(chunks).toString()) }); } catch (error) { reject(error); } });
      });
      req.on("error", reject); req.end(data ? JSON.stringify(data) : undefined);
    });
  }
  try {
    assert.equal((await request("/api/workspace")).response.status, 401);
    const signed = await request("/api/access/action", { action: "login", phone: roster[0]!.phone, password });
    assert.equal(signed.response.status, 200);
    assert.ok(signed.response.headers.getSetCookie().some(value => value.includes("HttpOnly") && value.includes("SameSite=Strict")));
    assert.ok(!JSON.stringify(signed.body).includes('"token"'));
    assert.equal((await request("/api/workspace")).response.status, 200);
    const remoteAdmin = await login(roster[0]!.phone);
    const remoteProof = await run({ action: "admin-login", password }, remoteAdmin);
    const remoteManager = { ...remoteAdmin, adminToken: remoteProof.adminToken };
    await run({ action: "member-update", userId: id, memberAction: "grant", months: 1 }, remoteManager);
    assert.equal((await request("/api/access/action", { action: "login", phone: roster[3]!.phone, password })).response.status, 200);
    assert.equal((await request("/api/workspace")).response.status, 200);
    assert.equal((await request("/api/test-owner", {})).response.status, 200);
    await captureOwner!();
    await run({ action: "member-update", userId: id, memberAction: "block" }, remoteManager);
    assert.equal((await request("/api/workspace")).response.status, 403, "다른 PC의 정지를 대기 없이 다음 요청에서 차단");
    await denied(captureOwner!(), 403);
    const stoppedLogin = await request("/api/access/action", { action: "login", phone: roster[3]!.phone, password });
    assert.equal(stoppedLogin.response.status, 403); assert(String(stoppedLogin.body.error).includes("사용 중지"));
    await run({ action: "member-update", userId: id, memberAction: "unblock" }, remoteManager);
    await denied(captureOwner!(), 403);
    assert.equal((await request("/api/access/action", { action: "login", phone: roster[0]!.phone, password })).response.status, 200);
    const saved = fs.readFileSync(path.join(profile, "user-access/client.json"), "utf8");
    assert.ok(saved.includes(roster[0]!.phone) && !saved.includes(password) && !saved.includes(String(signed.body.token)));
    const mobileState = await mobileRequest("/api/access/state");
    assert.equal(mobileState.body.rememberedPhone, "", "PC 기억 번호를 모바일의 로그인 대상으로 공유하지 않는다");
    const mobileSigned = await mobileRequest("/api/access/action", { action: "login", phone: roster[2]!.phone, password: roster[2]!.password });
    assert.equal(mobileSigned.status, 200);
    const mobileCookie = mobileSigned.cookies.map(value => value.split(";")[0]).join("; ");
    assert.ok(mobileSigned.cookies.length >= 2 && mobileSigned.cookies.every(value => value.includes("Secure")), "원격 접속 쿠키의 보안 속성은 완화하지 않는다");
    assert.equal(fs.readFileSync(path.join(profile, "user-access/client.json"), "utf8"), saved, "모바일 로그인으로 PC 기억 번호를 덮어쓰지 않는다");
    const mobileAgain = await mobileRequest("/api/access/action", { action: "login", password: roster[2]!.password }, mobileCookie);
    assert.equal(mobileAgain.status, 200, "자기 브라우저 기억 번호로 원문 공백 포함 비밀번호가 첫 시도에 인증된다");
    const mobileForgot = await mobileRequest("/api/access/action", { action: "forget" }, mobileCookie);
    assert.equal(mobileForgot.status, 200);
    assert.equal(fs.readFileSync(path.join(profile, "user-access/client.json"), "utf8"), saved, "모바일의 다른 사용자 선택이 PC 기억 번호를 지우지 않는다");
    assert.equal((await client.query("SELECT failed_attempts FROM k99_access_members WHERE phone=$1", [roster[2]!.phone])).rows[0].failed_attempts, 0);
    configureAccessRuntime({ mode: "desktop", profileRoot: profile, transport: ta });
    assert.equal((await request("/api/workspace")).response.status, 401);
    const remembered = (await request("/api/access/state")).body;
    assert.equal(remembered.rememberedPhone, roster[0]!.phone); assert.equal(remembered.user, null);
    assert.equal((await request("/api/access/action", { action: "login", password })).response.status, 200);
    assert.equal((await request("/api/workspace")).response.status, 200);
    assert.equal((await request("/api/access/action", { action: "forget" })).response.status, 200);
    assert.equal((await request("/api/access/state")).body.user, null);
    assert.equal((await request("/api/access/state")).body.rememberedPhone, "");
    configureAccessRuntime({ mode: "desktop", profileRoot: profile });
    assert.equal((await request("/api/access/state")).body.connected, false);
    assert.equal((await request("/api/workspace")).response.status, 401);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
  const countsAfter = (await client.query("SELECT (SELECT COUNT(*) FROM public.k99_access_members) AS users,(SELECT COUNT(*) FROM public.k99_access_events) AS events")).rows[0];
  assert.deepEqual(countsAfter, countsBefore);
  const modules = fs.readdirSync("artifacts/api-server/src/lib").filter(file => /^access-.*\.ts$/.test(file) && !/fixture|development/.test(file));
  const moduleHashes = Object.fromEntries(modules.map(file => [file, createHash("sha256").update(fs.readFileSync(`artifacts/api-server/src/lib/${file}`)).digest("hex")]));
  fs.writeFileSync("generated-artifacts/access-core-report.json", JSON.stringify({ passed: true, actualAccountRowsUnchanged: true, moduleHashes }));
  process.stdout.write("통과: 실제 계정 미등록 임시 PG·관리자 정확히 3명·별도 인증·2026/2027 경계·7일 1회·PC 공통 승인·5회 잠금·초기화·명단 보호·내보내기 비밀 제외·HttpOnly 쿠키·재실행 비밀번호 재인증·통신 실패 차단\n");
} finally {
  fs.rmSync(profile, { recursive: true, force: true });
  client.release = release; release(); await pool.end();
}

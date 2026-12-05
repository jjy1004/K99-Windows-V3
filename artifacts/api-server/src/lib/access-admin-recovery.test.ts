import assert from "node:assert/strict";
import { pool } from "@workspace/db";
import { AccessStore, type AccessPool } from "./access-central-store";
import { passwordHash, passwordMatches, newToken, type MemberRow } from "./access-policy";
import { CentralAccess } from "./access-central-service";
import { centralTransport } from "./access-central-rpc";
import { ADMIN_RECOVERY_MARKER, ADMIN_RECOVERY_TARGETS, recoverAdministratorsOnce, unlockAdministratorsOnce } from "./access-admin-recovery";

const client = await pool.connect(), release = client.release.bind(client);
const publicCounts = async () => (await client.query("SELECT (SELECT COUNT(*) FROM public.k99_access_members) AS users,(SELECT COUNT(*) FROM public.k99_access_events) AS events")).rows[0];
const before = await publicCounts();
try {
  for (const table of ["k99_access_members", "k99_access_sessions", "k99_access_events"])
    await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  client.release = () => {};
  const store = new AccessStore({ connect: async () => client } as unknown as AccessPool);
  const now = Date.parse("2026-12-04T06:00:00Z"), oldHash = await passwordHash(newToken());
  const pinHash = await passwordHash(newToken());
  const keys = ADMIN_RECOVERY_TARGETS.map(target => target.secretKey);
  const sharedPassword = `G9!${newToken()}`;
  const secrets = Object.fromEntries(keys.map(key => [key, sharedPassword]));
  const distinctSecrets = Object.fromEntries(keys.map(key => [key, `G9!${newToken()}`]));
  const read = async () => (await client.query<MemberRow>("SELECT * FROM k99_access_members ORDER BY phone")).rows;
  const sessions = async () => (await client.query("SELECT * FROM k99_access_sessions ORDER BY token_hash")).rows;
  const snapshot = async () => ({ users: await read(), sessions: await sessions(), events: (await client.query("SELECT * FROM k99_access_events ORDER BY id")).rows });
  const done = async () => Number((await client.query("SELECT COUNT(*) AS n FROM k99_access_events WHERE id=$1", [ADMIN_RECOVERY_MARKER])).rows[0].n);
  for (const [i, target] of ADMIN_RECOVERY_TARGETS.entries()) {
    await client.query(
      "INSERT INTO k99_access_members (id,name,phone,store_name,role,password_hash,blocked,failed_attempts,locked_at,approval_until,trial_started_at,trial_until,recovery_pin_hash,recovery_pin_set_at,recovery_pin_failed_attempts,recovery_pin_locked_until,created_at) VALUES ($1,$2,$3,'격리 복구 검사','admin',$4,$5,5,$6,$7,$6,$7,$8,$6,2,$7,$6)",
      [`recovery-admin-${i}`, `격리 관리자 ${i}`, target.phone, oldHash, i === 0, new Date(now - 1000), new Date(now + 86400_000), pinHash],
    );
  }
  await client.query("INSERT INTO k99_access_members (id,name,phone,store_name,role,password_hash,blocked,failed_attempts,created_at) VALUES ('other','격리 회원','00000000999','격리 검사','member',$1,true,3,$2)", [oldHash, new Date(now)]);
  for (const [token, user, admin] of [["old-admin", "recovery-admin-1", "recovery-admin-1"], ["old-proof", "other", "recovery-admin-2"], ["unrelated", "other", null]] as const)
    await client.query("INSERT INTO k99_access_sessions (token_hash,user_id,admin_user_id,expires_at,admin_until,created_at) VALUES ($1,$2,$3,$4,$4,$5)", [token, user, admin, new Date(now + 86400_000), new Date(now)]);
  const initial = await snapshot();
  assert.equal((await recoverAdministratorsOnce(store, () => ({}), now)).state, "not-configured");
  assert.deepEqual(await snapshot(), initial);
  await assert.rejects(recoverAdministratorsOnce(store, () => ({ [keys[0]!]: secrets[keys[0]!] }), now), /모두 설정/);
  for (const weak of ["", "short", "k", "K", "a".repeat(12), "공백 비밀번호   ", "G9!" + "x".repeat(126)])
    await assert.rejects(recoverAdministratorsOnce(store, () => ({ ...secrets, [keys[0]!]: weak }), now));
  assert.deepEqual(await snapshot(), initial);
  await client.query("UPDATE k99_access_members SET role='member' WHERE id='recovery-admin-2'");
  await assert.rejects(recoverAdministratorsOnce(store, () => secrets, now), /기존 관리자/);
  await client.query("UPDATE k99_access_members SET role='admin' WHERE id='recovery-admin-2'");
  const query = client.query.bind(client);
  try {
    client.query = ((...args: unknown[]) => {
      if (String(args[0]).startsWith("INSERT INTO k99_access_events") && (args[1] as unknown[])?.[0] === ADMIN_RECOVERY_MARKER)
        throw new Error("격리 검사에서 완료 기록 실패를 재현합니다.");
      return (query as (...values: unknown[]) => unknown)(...args);
    }) as typeof client.query;
    await assert.rejects(recoverAdministratorsOnce(store, () => distinctSecrets, now), /완료 기록 실패/);
  } finally { client.query = query; }
  assert.deepEqual(await snapshot(), initial, "완료 기록 실패 시 비밀번호·잠금·세션·이력 전체 롤백");
  assert.deepEqual(await recoverAdministratorsOnce(store, () => secrets, now), { state: "completed", restored: 3 });
  assert.equal(await done(), 1);
  const after = await read();
  assert.equal(new Set(after.filter(row => row.role === "admin").map(row => row.password_hash)).size, 3,
    "같은 강한 비밀번호도 계정마다 독립된 솔트로 해싱");
  for (const target of ADMIN_RECOVERY_TARGETS) {
    const original = initial.users.find(row => row.phone === target.phone)!;
    const updated = after.find(row => row.phone === target.phone)!;
    assert.equal(updated.failed_attempts, 0); assert.equal(updated.locked_at, null);
    assert.equal(Number(updated.unlocked_at), now);
    assert.notEqual(updated.password_hash, oldHash);
    assert.ok(await passwordMatches(secrets[target.secretKey]!, updated.password_hash));
    assert.equal(await passwordMatches("k", updated.password_hash), false);
    assert.equal(await passwordMatches("K", updated.password_hash), false);
    const preserved = (row: MemberRow) => {
      const { password_hash: _hash, failed_attempts: _failed, locked_at: _locked, unlocked_at: _unlocked, ...rest } = row;
      return rest;
    };
    assert.deepEqual(preserved(updated), preserved(original), "사용 중지·권한·이용 기간·무료 이력·PIN을 그대로 유지");
  }
  assert.deepEqual(after.find(row => row.id === "other"), initial.users.find(row => row.id === "other"));
  for (const row of await sessions())
    assert.equal(Number(row.expires_at), row.token_hash === "unrelated" ? now + 86400_000 : now);
  const service = new CentralAccess(store, () => now + 100);
  const rpc = centralTransport(service);
  const { result: login } = await rpc({ operation: "action", input: { action: "login", phone: ADMIN_RECOVERY_TARGETS[1].phone, password: secrets[keys[1]!] } }, {});
  assert.ok(login);
  assert.ok(login.token);
  const { result: proof } = await rpc({ operation: "action", input: { action: "admin-login", password: secrets[keys[1]!] } }, { token: login.token });
  assert.ok(proof);
  assert.ok(proof.adminToken);
  await service.action({ action: "pin-setup", pin: "582146" }, { token: login.token, adminToken: proof.adminToken }).then(
    () => assert.fail("기존 PIN을 일회 복구에서 지우거나 덮어쓰면 안 됩니다."),
    error => assert.match(String(error), /이미 설정/),
  );
  await client.query("UPDATE k99_access_members SET blocked=true,failed_attempts=5,locked_at=$1,password_hash=$2 WHERE id='recovery-admin-1'", [new Date(now + 200), await passwordHash(newToken())]);
  const relocked = await snapshot();
  assert.equal((await recoverAdministratorsOnce(store, () => { throw new Error("완료 후 비밀 값을 다시 읽으면 안 됩니다."); }, now + 1000)).state, "already-completed");
  assert.deepEqual(await snapshot(), relocked, "재시작 후 재잠금·사용 중지·변경된 비밀번호를 자동 복구하지 않음");
  const unlockTime = now + 2000;
  const queryBeforeUnlock = client.query.bind(client);
  try {
    client.query = ((...args: unknown[]) => {
      if (String(args[0]).startsWith("INSERT INTO k99_access_events") && (args[1] as unknown[])?.[0] === "k99-admin-unlock-once")
        throw new Error("격리 검사에서 잠금 해제 완료 기록 실패를 재현합니다.");
      return (queryBeforeUnlock as (...values: unknown[]) => unknown)(...args);
    }) as typeof client.query;
    await assert.rejects(unlockAdministratorsOnce(store, unlockTime), /잠금 해제 완료 기록 실패/);
  } finally { client.query = queryBeforeUnlock; }
  assert.deepEqual(await snapshot(), relocked, "해시 보존 잠금 해제도 실패 시 전체 롤백");
  assert.deepEqual(await unlockAdministratorsOnce(store, unlockTime), { state: "completed", restored: 3 });
  const unlocked = await snapshot();
  for (const target of ADMIN_RECOVERY_TARGETS) {
    const original = relocked.users.find(row => row.phone === target.phone)!;
    const updated = unlocked.users.find(row => row.phone === target.phone)!;
    assert.equal(updated.blocked, false);
    assert.equal(updated.failed_attempts, 0);
    assert.equal(updated.locked_at, null);
    assert.equal(Number(updated.unlocked_at), unlockTime);
    const preserved = (row: MemberRow) => {
      const { blocked: _blocked, failed_attempts: _failed, locked_at: _locked, unlocked_at: _unlocked, ...rest } = row;
      return rest;
    };
    assert.deepEqual(preserved(updated), preserved(original), "잠금만 해제하고 비밀번호 해시·권한·이용 기간·PIN 보존");
  }
  assert.deepEqual(unlocked.users.find(row => row.id === "other"), relocked.users.find(row => row.id === "other"));
  assert.deepEqual(unlocked.sessions.find(row => row.token_hash === "unrelated"), relocked.sessions.find(row => row.token_hash === "unrelated"));
  for (const row of unlocked.sessions.filter(row => row.token_hash !== "unrelated"))
    assert.equal(Number(row.expires_at), unlockTime);
  await client.query("UPDATE k99_access_members SET blocked=true,failed_attempts=5,locked_at=$1 WHERE id='recovery-admin-1'", [new Date(unlockTime + 100)]);
  const lockedAgain = await snapshot();
  assert.equal((await unlockAdministratorsOnce(store, unlockTime + 200)).state, "already-completed");
  assert.deepEqual(await snapshot(), lockedAgain, "해시 보존 잠금 해제 역시 재시작마다 반복하지 않음");
  const events = JSON.stringify((await snapshot()).events);
  for (const password of Object.values(secrets)) assert.ok(!events.includes(password));
  assert.ok(!events.includes(oldHash)); assert.ok(!events.includes(pinHash));
  assert.deepEqual(await publicCounts(), before);
  console.log("통과: 관리자 일회 복구·해시 보존 잠금 해제·3명 한정·전체 롤백·세션 폐기·비밀번호/권한/기간/PIN 보존·재시작 재실행 방지·실계정 보존");
} finally {
  for (const table of ["k99_access_sessions", "k99_access_events", "k99_access_members"])
    await client.query(`DROP TABLE IF EXISTS pg_temp.${table}`).catch(() => {});
  client.release = release; release(); await pool.end();
}

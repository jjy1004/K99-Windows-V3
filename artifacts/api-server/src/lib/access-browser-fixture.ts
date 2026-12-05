// 브라우저 검증 전용 합성 계정. 실제 회원/기존 세탁 SQLite는 읽거나 수정하지 않는다.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { pool } from "@workspace/db";
import { newToken, passwordHash } from "./access-policy";

const file = path.resolve("generated-artifacts/k99-access-browser/fixture.json");
interface FixtureUser { id: string; phone: string; name: string; password: string; role: "admin" | "member" }
interface Fixture { marker: string; users: FixtureUser[]; guest: { phone: string; name: string }; newPassword: string; startedAt: string }
const action = process.argv[2], client = await pool.connect();
try {
  if (action === "seed") {
    assert.equal(fs.existsSync(file), false, "이전 시험 자료를 먼저 정리해야 합니다.");
    await client.query("BEGIN"); await client.query("SELECT pg_advisory_xact_lock(59993000)");
    assert.equal(Number((await client.query("SELECT COUNT(*) AS n FROM k99_access_members")).rows[0].n), 0, "실제 계정이 있으므로 시험 자료를 추가하지 않습니다.");
    const marker = newToken().slice(0, 6), phones = new Set<string>();
    const phone = () => { let value: string; do value = `000${String(randomInt(100000000)).padStart(8, "0")}`; while (phones.has(value)); phones.add(value); return value; };
    const users: FixtureUser[] = [1, 2, 3, 4].map(n => ({
      id: newToken(), phone: phone(), name: `검증용 ${n <= 3 ? "관리자" : "회원"} ${marker}-${n}`, password: newToken(), role: n <= 3 ? "admin" : "member",
    }));
    const fixture: Fixture = { marker, users, guest: { phone: phone(), name: `검증용 비회원 ${marker}` }, newPassword: newToken(), startedAt: new Date().toISOString() };
    for (const user of users) await client.query(
      "INSERT INTO k99_access_members (id,name,phone,store_name,role,password_hash) VALUES ($1,$2,$3,$4,$5,$6)",
      [user.id, user.name, user.phone, "검증 전용 가상 매장", user.role, await passwordHash(user.password)],
    );
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify(fixture), { flag: "wx", mode: 0o600 });
    await client.query("COMMIT");
    console.log("브라우저 검증용 합성 계정 4개 준비됨. 개인정보·비밀번호는 출력하지 않았습니다.");
  } else if (action === "cleanup") {
    const fixture = JSON.parse(fs.readFileSync(file, "utf8")) as Fixture;
    const phones = [...fixture.users.map(user => user.phone), fixture.guest.phone];
    assert.ok(phones.length === 5 && phones.every(phone => /^000\d{8}$/.test(phone)));
    const ids = (await client.query<{ id: string; name: string }>("SELECT id,name FROM k99_access_members WHERE phone=ANY($1::text[])", [phones])).rows;
    assert.ok(ids.every(row => row.name.startsWith("검증용 ") && row.name.includes(fixture.marker)));
    const keys = ids.map(row => row.id);
    await client.query("BEGIN");
    await client.query("DELETE FROM k99_access_sessions WHERE user_id=ANY($1::text[]) OR admin_user_id=ANY($1::text[])", [keys]);
    await client.query("DELETE FROM k99_access_events WHERE phone=ANY($1::text[]) OR user_id=ANY($2::text[])", [phones, keys]);
    await client.query("DELETE FROM k99_access_members WHERE id=ANY($1::text[])", [keys]);
    await client.query("COMMIT");
    assert.equal(Number((await client.query("SELECT COUNT(*) AS n FROM k99_access_members WHERE phone=ANY($1::text[])", [phones])).rows[0].n), 0);
    fs.rmSync(file);
    console.log("합성 계정·해당 세션·시험 이력·임시 암호 파일 정리됨. 실제 계정은 변경하지 않았습니다.");
  } else throw new Error("seed 또는 cleanup 작업을 지정해 주세요.");
} catch (error) { await client.query("ROLLBACK"); throw error; }
finally { client.release(); await pool.end(); }

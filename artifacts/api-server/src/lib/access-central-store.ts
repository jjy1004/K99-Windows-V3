import { randomUUID } from "node:crypto";
import type { pool, PoolClient } from "@workspace/db";
import { AccessFault, type MemberRow } from "./access-policy";

export type AccessClient = PoolClient;
export type AccessPool = Pick<typeof pool, "connect">;
export interface AccessCredentials { token?: string; adminToken?: string }
export interface SessionRow { token_hash: string; user_id: string; expires_at: Date; admin_hash: string | null; admin_user_id: string | null; admin_until: Date | null }
export class AccessStore {
  constructor(public pool: AccessPool) {}
  async tx<T>(run: (client: AccessClient) => Promise<T | AccessFault>): Promise<T> {
    const client = await this.pool.connect();
    let result: T | AccessFault;
    try {
      await client.query("BEGIN");
      result = await run(client);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { client.release(); }
    // 잘못된 비밀번호에 대한 오류 횟수·잠금 기록도 반드시 커밋한 뒤 응답한다.
    if (result instanceof AccessFault) throw result;
    return result;
  }
}
export async function byId(client: AccessClient, id: string, lock = false) {
  return (await client.query<MemberRow>(`SELECT * FROM k99_access_members WHERE id=$1${lock ? " FOR UPDATE" : ""}`, [id])).rows[0];
}
export async function audit(client: AccessClient, user: Pick<MemberRow, "id" | "name" | "phone" | "store_name" | "role"> | undefined, kind: string, now: number, detail = "", unknownPhone = "") {
  await client.query("INSERT INTO k99_access_events (id,user_id,name,phone,store_name,role,kind,at,detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [randomUUID(), user?.id ?? null, user?.name ?? "미등록", user?.phone ?? unknownPhone, user?.store_name ?? "", user?.role ?? "미등록", kind, new Date(now), detail]);
}
export async function recordFailure(client: AccessClient, user: MemberRow, now: number, kind: string) {
  const attempts = user.failed_attempts + 1, locked = attempts >= 5;
  await client.query("UPDATE k99_access_members SET failed_attempts=$2,locked_at=CASE WHEN $3 THEN $4 ELSE locked_at END WHERE id=$1",
    [user.id, attempts, locked, new Date(now)]);
  if (locked) await client.query("UPDATE k99_access_sessions SET expires_at=$2,admin_until=$2 WHERE user_id=$1 OR admin_user_id=$1", [user.id, new Date(now)]);
  await audit(client, user, kind, now, `${attempts}회${locked ? " · 계정 잠금" : ""}`);
  return attempts;
}

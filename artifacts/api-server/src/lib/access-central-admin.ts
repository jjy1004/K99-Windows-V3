import { randomUUID } from "node:crypto";
import type { AccessActionInput, AccessImportRow } from "@workspace/api-zod";
import { AccessFault, addMonths, iso, memberView, named, newPassword, passwordHash, phoneId, type MemberRow } from "./access-policy";
import { audit, byId, type AccessClient } from "./access-central-store";

export function importRows(rows: AccessImportRow[] | undefined, bootstrap: boolean) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 2000) throw new AccessFault("명단은 1~2,000행으로 가져와 주세요.");
  const seen = new Set<string>();
  const parsed = rows.map((row, index) => {
    const name = named(row.name), phone = phoneId(row.phone), storeName = row.storeName?.trim() ?? "";
    if (storeName.length > 150 || !["admin", "member"].includes(row.role)) throw new AccessFault(`${index + 1}행의 매장명 또는 구분을 확인해 주세요.`);
    if (seen.has(phone)) throw new AccessFault(`${index + 1}행의 휴대폰 번호가 명단 안에서 중복됩니다.`);
    seen.add(phone);
    if (bootstrap) newPassword(row.password, row.role, true);
    return { name, phone, storeName, role: row.role, password: row.password };
  });
  if (bootstrap && parsed.filter(row => row.role === "admin").length !== 3)
    throw new AccessFault("최초 명단에는 총괄 관리자가 정확히 3명이어야 합니다.");
  return parsed;
}
export async function importMembers(client: AccessClient, rows: AccessImportRow[] | undefined, now: number, actor?: MemberRow) {
  const parsed = importRows(rows, !actor);
  let imported = 0, preserved = 0;
  // 명단 가져오기는 다른 인스턴스에서도 한 번에 하나만 수행한다.
  await client.query("SELECT pg_advisory_xact_lock(59993001)");
  for (const row of parsed) {
    const existing = (await client.query<MemberRow>("SELECT * FROM k99_access_members WHERE phone=$1 FOR UPDATE", [row.phone])).rows[0];
    if (existing) { preserved++; continue; }
    if (actor && row.role === "admin") throw new AccessFault("관리자 3명 외의 관리자 계정은 추가할 수 없습니다.");
    const password = newPassword(row.password, row.role, true), id = randomUUID();
    const inserted = await client.query("INSERT INTO k99_access_members (id,name,phone,store_name,role,password_hash,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (phone) DO NOTHING RETURNING id",
      [id, row.name, row.phone, row.storeName, row.role, await passwordHash(password), new Date(now)]);
    if (inserted.rows.length) imported++; else preserved++;
  }
  await audit(client, actor, actor ? "명단 가져오기" : "최초 관리자 등록", now, `신규 ${imported}명 · 기존 보호 ${preserved}명`);
  return { imported, preserved, message: `신규 ${imported}명 등록, 기존 ${preserved}명은 비밀번호·구분·승인일·무료 사용 이력을 그대로 보존했습니다.` };
}
export async function updateMember(client: AccessClient, input: AccessActionInput, now: number, actor: MemberRow) {
  const target = await byId(client, named(input.userId), true);
  if (!target) throw new AccessFault("해당 시스템 사용자를 찾을 수 없습니다.", 404);
  const action = input.memberAction, months = input.months;
  if ((action === "grant" || action === "extend" || action === "promote") && ![1, 6, 12].includes(months ?? 0))
    throw new AccessFault("기간을 1개월·6개월·1년 중에서 선택해 주세요.");
  let detail: string;
  if (action === "grant" || action === "extend") {
    const anchor = action === "extend" ? Math.max(now, Number(target.approval_until ?? 0)) : now;
    const until = addMonths(anchor, months!);
    await client.query("UPDATE k99_access_members SET approval_until=$2 WHERE id=$1", [target.id, until]);
    detail = `${action === "extend" ? "기간 연장" : "기간 승인"} ${months}개월 · 담당 ${actor.name}(${actor.id}) · 승인 만료 ${iso(target.approval_until) ?? "없음"} → ${until.toISOString()} · 사용 중지 유지 · 잠금 상태 유지`;
  } else if (action === "unlock") {
    await client.query("UPDATE k99_access_members SET failed_attempts=0,locked_at=NULL,unlocked_at=$2 WHERE id=$1", [target.id, new Date(now)]);
    await client.query("UPDATE k99_access_sessions SET expires_at=$2,admin_until=$2 WHERE user_id=$1 OR admin_user_id=$1", [target.id, new Date(now)]);
    detail = `잠금 해제 · 담당 ${actor.name}(${actor.id}) · 비밀번호 유지 · 기간 유지 · 사용 중지 유지`;
  } else if (action === "unlock-reset" || action === "promote") {
    if (action === "promote" && target.role !== "guest") throw new AccessFault("비회원만 정회원으로 전환할 수 있습니다.");
    const hash = await passwordHash(newPassword(input.password, action === "promote" ? "member" : target.role));
    const until = action === "promote" ? addMonths(now, months!) : target.approval_until;
    await client.query("UPDATE k99_access_members SET password_hash=$2,role=$3,approval_until=$4,failed_attempts=0,locked_at=NULL,unlocked_at=$5 WHERE id=$1",
      [target.id, hash, action === "promote" ? "member" : target.role, until, new Date(now)]);
    await client.query("UPDATE k99_access_sessions SET expires_at=$2,admin_until=$2 WHERE user_id=$1 OR admin_user_id=$1", [target.id, new Date(now)]);
    detail = `${action === "promote" ? `비회원 정회원 전환 · ${months}개월 승인` : "잠금 해제·비밀번호 초기화"} · 담당 ${actor.name}(${actor.id}) · 사용 중지 유지${action === "promote" ? "" : " · 승인 기간 유지"}`;
  } else if (action === "block" || action === "unblock") {
    if (target.id === actor.id && action === "block") throw new AccessFault("현재 작업 중인 관리자 자신을 정지할 수 없습니다.");
    await client.query("UPDATE k99_access_members SET blocked=$2 WHERE id=$1", [target.id, action === "block"]);
    if (action === "block") await client.query("UPDATE k99_access_sessions SET expires_at=$2,admin_until=$2 WHERE user_id=$1 OR admin_user_id=$1", [target.id, new Date(now)]);
    detail = `${action === "block" ? "사용 정지" : "사용 정지 해제"} · 담당 ${actor.name}(${actor.id}) · 비밀번호 잠금·승인 기간 유지`;
  } else throw new AccessFault("회원 관리 작업을 선택해 주세요.");
  // 승인·연장·비밀번호 변경은 trial_started_at/trial_until을 변경하지 않는다.
  await audit(client, target, detail.split(" · ")[0]!, now, detail);
  const member = memberView((await byId(client, target.id))!, now);
  return { member, message: `사용자 상태를 반영했습니다.${member.blocked ? " 사용 중지는 유지됩니다. 별도로 사용 중지를 해제해야 합니다." : ""}${member.lockedAt ? " 비밀번호 잠금은 유지됩니다." : ""}${["expired", "trial-exhausted"].includes(member.status) ? " 이용 기간은 만료 상태입니다. 별도 기간 승인이 필요합니다." : ""}` };
}

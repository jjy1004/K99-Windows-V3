import { AccessFault, FREE_END, dayRange, iso, kstDay, memberView, type MemberRow } from "./access-policy";
import type { AccessClient } from "./access-central-store";

interface EventRow {
  id: string; user_id: string | null; name: string; phone: string; store_name: string;
  role: string; kind: string; at: Date; detail: string;
}
const roleName: Record<string, string> = { admin: "관리자", member: "정회원", guest: "비회원" };
const stateName: Record<string, string> = { active: "정상", expired: "기간 만료", blocked: "사용 중지", locked: "5회 잠금", "trial-exhausted": "최초 7일 체험 종료" };
export async function accessMembersList(client: AccessClient, params: Record<string, string>, now: number) {
  const q = (params.q ?? "").trim(), filter = params.filter ?? "all";
  if (q.length > 100 || !["all", "member", "admin", "guest", "blocked", "locked"].includes(filter)) throw new AccessFault("검색 조건을 확인해 주세요.");
  const rows = (await client.query<MemberRow>("SELECT * FROM k99_access_members ORDER BY created_at DESC,id")).rows;
  const normalizedPhone = q.replace(/[\s()+-]/g, "");
  const stats = (await client.query<{ user_id: string; first_login: Date | null; login_count: string; stopped_at: Date | null }>(
    "SELECT user_id,MIN(at) FILTER (WHERE kind IN ('회원 접속','비회원 접속')) AS first_login,COUNT(*) FILTER (WHERE kind IN ('회원 접속','비회원 접속')) AS login_count,MAX(at) FILTER (WHERE kind='사용 정지') AS stopped_at FROM k99_access_events WHERE kind IN ('회원 접속','비회원 접속','사용 정지') AND user_id IS NOT NULL GROUP BY user_id")).rows;
  const byUser = new Map(stats.map(row => [row.user_id, row]));
  const members = rows.map(row => ({
    ...memberView(row, now),
    firstLoginAt: iso(byUser.get(row.id)?.first_login ?? null),
    stoppedAt: iso(byUser.get(row.id)?.stopped_at ?? null),
    loginCount: Number(byUser.get(row.id)?.login_count ?? 0),
    consentedAt: iso(row.consented_at),
    accessUntil: row.role === "admin" ? null
      : now < FREE_END ? iso(new Date(Math.max(FREE_END, Number(row.approval_until ?? 0), Number(row.trial_until ?? 0))))
        : iso(Number(row.approval_until ?? 0) > Number(row.trial_until ?? 0) ? row.approval_until : row.trial_until),
    accessLabel: row.role === "admin" ? "관리자 권한" : row.approval_until && Number(row.approval_until) > now ? "기간 승인"
      : now < FREE_END ? "2026년 말까지 무료"
        : !row.trial_started_at ? "최초 7일 시작 전" : row.trial_until && Number(row.trial_until) > now ? "최초 7일 무료" : "무료 소진",
  })).filter(row =>
    (!q || row.name.toLocaleLowerCase().includes(q.toLocaleLowerCase()) || row.storeName.toLocaleLowerCase().includes(q.toLocaleLowerCase())
      || (!!normalizedPhone && row.phone.includes(normalizedPhone)))
    && (filter === "all" || filter === row.role || (filter === "locked" && !!row.lockedAt)
      || (filter === "blocked" && (row.blocked || ["expired", "trial-exhausted"].includes(row.status)))))
    .sort((a, b) => (Date.parse(b.lastLoginAt ?? "") || 0) - (Date.parse(a.lastLoginAt ?? "") || 0));
  return { members, today: kstDay(now), total: members.length };
}
export async function accessAudit(client: AccessClient, params: Record<string, string>, now: number) {
  const date = params.date ?? kstDay(now), [start, end] = dayRange(date);
  const rows = (await client.query<EventRow>("SELECT * FROM k99_access_events WHERE at>=$1 AND at<$2 ORDER BY at DESC,id", [start, end])).rows;
  const members = new Map((await client.query<MemberRow>("SELECT * FROM k99_access_members")).rows.map(member => [member.id, member]));
  const unlocks = (await client.query<Pick<EventRow, "user_id" | "at">>(
    "SELECT user_id,at FROM k99_access_events WHERE at>=$1 AND at<=$2 AND (((kind LIKE '기간 승인 %' OR kind LIKE '기간 연장 %') AND detail NOT LIKE '%잠금 상태 유지%') OR kind='잠금 해제' OR kind='비회원 정회원 전환' OR kind='잠금 해제·비밀번호 초기화') ORDER BY at,id",
    [start, new Date(now)])).rows;
  const groups = new Map<string, { userId: string | null; name: string; phone: string; storeName: string; role: string; count: number; times: string[]; lockedAt: string | null; unlockedAt: string | null; currentlyLocked: boolean; currentStatus: ReturnType<typeof memberView>["status"] | null; currentFailedAttempts: number | null; blocked: boolean }>();
  for (const row of rows) {
    if (!["비밀번호 오류", "관리자 비밀번호 오류"].includes(row.kind)) continue;
    const key = row.user_id ?? row.phone, current = row.user_id ? members.get(row.user_id) : undefined;
    let group = groups.get(key);
    if (!group) {
      group = { userId: row.user_id, name: row.name, phone: row.phone, storeName: row.store_name, role: roleName[row.role] ?? row.role,
        count: 0, times: [], lockedAt: null, unlockedAt: null, currentlyLocked: !!current?.locked_at,
        currentStatus: current ? memberView(current, now).status : null, currentFailedAttempts: current?.failed_attempts ?? null, blocked: current?.blocked ?? false };
      groups.set(key, group);
    }
    group.count++; group.times.push(row.at.toISOString());
    // 선택한 과거 날짜의 잠금 기록도 해제 후 사라지지 않게 보존한다.
    if (row.detail.includes("계정 잠금") && !group.lockedAt) group.lockedAt = row.at.toISOString();
  }
  for (const group of groups.values()) if (group.lockedAt) {
    const release = unlocks.find(event => event.user_id === group.userId && Number(event.at) >= Date.parse(group.lockedAt!));
    group.unlockedAt = iso(release?.at ?? null);
  }
  return {
    date, errors: [...groups.values()], events: rows.map(row => ({
      id: row.id, userId: row.user_id, name: row.name, phone: row.phone, storeName: row.store_name,
      role: roleName[row.role] ?? row.role, kind: row.kind, at: row.at.toISOString(), detail: row.detail,
    })),
  };
}
export async function accessExport(client: AccessClient, params: Record<string, string>, now: number) {
  if (params.kind === "members") {
    const { members } = await accessMembersList(client, {}, now);
    return { filename: `K99_시스템사용자_${kstDay(now)}`, headers: ["이름", "매장명", "휴대폰번호", "구분", "상태", "승인만료일", "최초무료시작", "최초무료만료", "오류횟수", "잠금시각", "해제시각", "최근접속", "등록일", "최초접속", "누적접속횟수", "정보제공동의일", "무료승인구분"],
      rows: members.map(row => [row.name, row.storeName, row.phone, roleName[row.role]!, stateName[row.status]!, row.approvalUntil ?? "", row.trialStartedAt ?? "", row.trialUntil ?? "", String(row.failedAttempts), row.lockedAt ?? "", row.unlockedAt ?? "", row.lastLoginAt ?? "", row.createdAt, row.firstLoginAt ?? "", String(row.loginCount), row.consentedAt ?? "", row.accessLabel]) };
  }
  if (params.kind !== "logins") throw new AccessFault("내보낼 자료 종류를 선택해 주세요.");
  const from = params.from ? dayRange(params.from)[0] : new Date(0), to = params.to ? dayRange(params.to)[1] : new Date(now + 1);
  if (Number(from) >= Number(to)) throw new AccessFault("내보내기 시작일과 종료일을 확인해 주세요.");
  const events = (await client.query<EventRow>("SELECT id,user_id,name,phone,store_name,role,kind,at,detail FROM k99_access_events WHERE at>=$1 AND at<$2 ORDER BY at DESC,id", [from, to])).rows;
  return { filename: `K99_사용자접속이력_${kstDay(now)}`, headers: ["일시", "이름", "매장명", "휴대폰번호", "구분", "유형", "내용"],
    rows: events.map(row => [new Date(Number(row.at) + 9 * 3600_000).toISOString().replace("T", " ").replace("Z", " KST"), row.name, row.store_name, row.phone, roleName[row.role] ?? row.role, row.kind, row.detail]) };
}

import { timingSafeEqual } from "node:crypto";
import type { AccessActionInput } from "@workspace/api-zod";
import { AccessFault, ENDED, FREE_END, LOCKED, STOPPED, TRIAL_MS, kstDay, memberView, named, newToken, passwordHash, passwordMatches, phoneId, tokenHash, type MemberRow } from "./access-policy";
import { AccessStore, audit, byId, recordFailure, type AccessClient, type AccessCredentials, type SessionRow } from "./access-central-store";
import { importMembers, updateMember } from "./access-central-admin";
import { accessAudit, accessExport, accessMembersList } from "./access-central-queries";
import { setupRecoveryPin, unlockWithRecoveryPin } from "./access-recovery-pin";
import { loginPasswordMatches } from "./access-login-password";

interface Identity { user: MemberRow; session: SessionRow; admin?: MemberRow }
export class CentralAccess {
  private readonly dummy = passwordHash(newToken());
  private readonly adminFailures = new Map<string, { count: number; until: number }>();
  constructor(public store: AccessStore, public clock = Date.now, private secret = () => process.env.K99_AUTH_BOOTSTRAP_SECRET ?? "") {}
  private async ready(client: AccessClient) {
    const count = Number((await client.query("SELECT COUNT(*) AS n FROM k99_access_members WHERE role='admin'")).rows[0].n);
    if (count !== 3) throw new AccessFault("최초 관리자 3명의 명단 등록이 필요합니다.", 409);
  }
  async identity(client: AccessClient, credentials: AccessCredentials, now: number, startTrial = false): Promise<Identity | undefined> {
    if (!/^[a-f0-9]{64}$/.test(credentials.token ?? "")) return;
    const session = (await client.query<SessionRow>("SELECT * FROM k99_access_sessions WHERE token_hash=$1 AND expires_at>$2", [tokenHash(credentials.token!), new Date(now)])).rows[0];
    if (!session) return;
    let user = await byId(client, session.user_id, startTrial);
    if (!user) return;
    if (startTrial && user.role !== "admin" && !user.locked_at && !user.blocked && now >= FREE_END && !user.trial_started_at) {
      await client.query("UPDATE k99_access_members SET trial_started_at=$2,trial_until=$3 WHERE id=$1 AND trial_started_at IS NULL", [user.id, new Date(now), new Date(now + TRIAL_MS)]);
      await audit(client, user, "최초 7일 무료 시작", now);
      user = (await byId(client, user.id))!;
    }
    let admin: MemberRow | undefined;
    if (credentials.adminToken && session.admin_hash === tokenHash(credentials.adminToken) && session.admin_until && Number(session.admin_until) > now && session.admin_user_id) {
      const candidate = await byId(client, session.admin_user_id);
      if (candidate?.role === "admin" && !candidate.locked_at && !candidate.blocked && memberView(user, now).status === "active") admin = candidate;
    }
    return { user, session, admin };
  }
  async state(credentials: AccessCredentials = {}) {
    const now = this.clock();
    return this.store.tx(async client => {
      const n = Number((await client.query("SELECT COUNT(*) AS n FROM k99_access_members WHERE role='admin'")).rows[0].n);
      if (n !== 0 && n !== 3) throw new AccessFault("관리자 명단 구성을 확인해야 합니다.", 503);
      const who = await this.identity(client, credentials, now, true);
      const last = !who && /^[a-f0-9]{64}$/.test(credentials.token ?? "")
        ? (await client.query<{ locked_at: Date | null; blocked: boolean }>("SELECT m.locked_at,m.blocked FROM k99_access_sessions s JOIN k99_access_members m ON m.id=s.user_id WHERE s.token_hash=$1", [tokenHash(credentials.token!)])).rows[0] : undefined;
      const user = who ? memberView(who.user, now) : null, allowed = user?.status === "active";
      return { mode: "central" as const, configured: true, connected: true, needsBootstrap: n === 0, bootstrapReady: this.secret().length >= 20,
        rememberedPhone: "", user, allowed, admin: who?.admin ? memberView(who.admin, now) : null,
        serverTime: new Date(now).toISOString(), today: kstDay(now), message: !user ? last?.blocked ? STOPPED : last?.locked_at ? LOCKED : "" : allowed ? "" : user.blocked ? STOPPED : user.status === "locked" ? LOCKED : ENDED,
        centralUrl: "", leaseMs: 0, selfPinRecoverySupported: true };
    });
  }
  private async requireIdentity(client: AccessClient, credentials: AccessCredentials, now: number, admin = false) {
    const who = await this.identity(client, credentials, now);
    const rejection = !who ? new AccessFault("로그인 후 이용해 주세요.", 401)
      : who.user.blocked ? new AccessFault(STOPPED, 403)
      : who.user.locked_at ? new AccessFault(LOCKED, 423)
      : admin && memberView(who.user, now).status !== "active" ? new AccessFault(ENDED, 403)
      : admin && !who.admin ? new AccessFault("관리자 비밀번호를 다시 확인해 주세요.", 403) : undefined;
    if (rejection) {
      await audit(client, who?.user, admin ? "관리자 API 접근 거절" : "인증 요청 거절", now, rejection.message);
      return rejection;
    }
    if (!who) return new AccessFault("로그인 후 이용해 주세요.", 401);
    return who;
  }
  async action(input: AccessActionInput, credentials: AccessCredentials = {}) {
    const now = this.clock(), action = input.action;
    if (action === "bootstrap") {
      const secret = this.secret(), supplied = input.setupKey ?? "";
      if (secret.length < 20) throw new AccessFault("중앙 서버 최초 등록키 설정이 필요합니다.", 503);
      if (!timingSafeEqual(Buffer.from(tokenHash(secret)), Buffer.from(tokenHash(supplied)))) throw new AccessFault("최초 등록키가 일치하지 않습니다.", 403);
      return this.store.tx(async client => {
        await client.query("SELECT pg_advisory_xact_lock(59993000)");
        if (Number((await client.query("SELECT COUNT(*) AS n FROM k99_access_members")).rows[0].n) !== 0)
          throw new AccessFault("최초 명단은 이미 등록되어 있습니다. 관리자 로그인 후 가져오기를 이용해 주세요.", 409);
        return importMembers(client, input.rows, now);
      });
    }
    return this.store.tx(async client => {
      await this.ready(client);
      if (action === "login" || action === "guest") return this.signIn(client, input, now);
      if (action === "pin-unlock") return unlockWithRecoveryPin(client, input, now);
      const who = await this.requireIdentity(client, credentials, now);
      if (who instanceof AccessFault) return who;
      if (action === "logout") {
        await client.query("UPDATE k99_access_sessions SET expires_at=$2,admin_until=$2 WHERE token_hash=$1", [who.session.token_hash, new Date(now)]);
        await audit(client, who.user, "로그아웃", now);
        return { message: "로그아웃했습니다.", clearToken: true };
      }
      if (action === "admin-login") {
        const current = (await byId(client, who.user.id, true))!;
        if (current.blocked || current.locked_at || memberView(current, now).status !== "active") {
          const message = current.blocked ? STOPPED : current.locked_at ? LOCKED : ENDED;
          await audit(client, current, "관리자 인증 거절", now, message);
          return new AccessFault(message, current.locked_at && !current.blocked ? 423 : 403);
        }
        if (who.user.role === "guest") {
          await audit(client, current, "관리자 인증 거절", now, "비회원 관리자 진입 시도");
          return new AccessFault("비회원은 관리자 모드에 진입할 수 없습니다.", 403);
        }
        const sessionKey = who.session.token_hash;
        if (this.adminFailures.size > 2000) {
          for (const [key, entry] of this.adminFailures) if (entry.until <= now) this.adminFailures.delete(key);
        }
        const prior = this.adminFailures.get(sessionKey);
        if (prior && prior.until > now && prior.count >= 5) {
          await audit(client, current, "관리자 비밀번호 오류", now, "2차 인증 일시 제한 중 재시도");
          return new AccessFault("관리자 비밀번호를 5회 연속 잘못 입력했습니다. 10분 후 다시 시도해 주세요.", 423);
        }
        const admins = (await client.query<MemberRow>("SELECT * FROM k99_access_members WHERE role='admin' ORDER BY id")).rows;
        let matched: MemberRow | undefined;
        for (const candidate of admins) {
          const matches = await passwordMatches(input.password ?? "", candidate.password_hash);
          if (matches && !candidate.locked_at && !candidate.blocked && (!matched || candidate.id === who.user.id)) matched = candidate;
        }
        if (!matched) {
          // 관리자 2차 인증 실패는 세션 단위로만 제한하고, 현재 로그인한 사용자의 failed_attempts·계정 잠금과 분리한다.
          const nextCount = prior && prior.until > now ? prior.count + 1 : 1;
          this.adminFailures.set(sessionKey, { count: nextCount, until: now + 10 * 60_000 });
          await audit(client, current, "관리자 비밀번호 오류", now, `${nextCount}/5회`);
          return new AccessFault(
            nextCount >= 5
              ? "관리자 비밀번호를 5회 연속 잘못 입력했습니다. 10분 후 다시 시도해 주세요."
              : `관리자 비밀번호가 일치하지 않습니다. (${nextCount}/5회)`,
            nextCount >= 5 ? 423 : 401,
          );
        }
        this.adminFailures.delete(sessionKey);
        const adminToken = newToken();
        await client.query("UPDATE k99_access_sessions SET admin_hash=$2,admin_user_id=$3,admin_until=$4 WHERE token_hash=$1",
          [who.session.token_hash, tokenHash(adminToken), matched.id, new Date(now + 10 * 60_000)]);
        await audit(client, matched, "관리자 인증", now, `진입 사용자 ${who.user.name}`);
        return { message: "관리자 인증을 확인했습니다.", adminToken };
      }
      if (action === "admin-logout") {
        await client.query("UPDATE k99_access_sessions SET admin_hash=NULL,admin_user_id=NULL,admin_until=NULL WHERE token_hash=$1", [who.session.token_hash]);
        return { message: "관리자 모드를 닫았습니다.", clearAdmin: true };
      }
      const authorized = await this.requireIdentity(client, credentials, now, true);
      if (authorized instanceof AccessFault) return authorized;
      if (action === "pin-setup") {
        if (authorized.user.role !== "admin" || authorized.admin?.id !== authorized.user.id)
          return new AccessFault("관리자 본인 계정으로 로그인하고 관리자 비밀번호를 확인한 뒤 PIN을 설정해 주세요.", 403);
        return setupRecoveryPin(client, authorized.user.id, input.pin, now);
      }
      if (action === "member-import") return importMembers(client, input.rows, now, authorized.admin!);
      if (action === "member-update") return updateMember(client, input, now, authorized.admin!);
      throw new AccessFault("지원하지 않는 인증 요청입니다.");
    });
  }
  private async signIn(client: AccessClient, input: AccessActionInput, now: number) {
    let phone: string;
    try { phone = phoneId(input.phone); }
    catch (error) {
      if (!(error instanceof AccessFault)) throw error;
      await audit(client, undefined, "번호 형식 오류", now, "로그인 번호 형식 확인 필요", String(input.phone ?? "").replace(/[^0-9+() -]/g, "").slice(0, 30));
      return error;
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`k99-access:${phone}`]);
    let user = (await client.query<MemberRow>("SELECT * FROM k99_access_members WHERE phone=$1 FOR UPDATE", [phone])).rows[0];
    if (user?.blocked || user?.locked_at) {
      await audit(client, user, user.blocked ? "사용 중지 후 로그인 시도" : "잠금 후 재시도", now);
      return new AccessFault(user.blocked ? STOPPED : LOCKED, user.blocked ? 403 : 423);
    }
    if (input.action === "guest") {
      if (!input.consent) {
        await audit(client, user, "비회원 동의 거절", now, "정보 제공 미동의로 입장 거절", phone);
        return new AccessFault("개인정보 제공에 동의해야 비회원으로 입장할 수 있습니다.");
      }
      let name: string;
      try { name = named(input.name); }
      catch (error) {
        if (!(error instanceof AccessFault)) throw error;
        await audit(client, user, "비회원 정보 오류", now, "필수 이름 확인 필요", phone); return error;
      }
      const storeName = input.storeName?.trim() ?? "";
      if (storeName.length > 150) {
        await audit(client, user, "비회원 정보 오류", now, "매장명 길이 초과", phone);
        return new AccessFault("매장명은 150자 이하로 입력해 주세요.");
      }
      if (user && user.role !== "guest") {
        await audit(client, user, "접속 방식 불일치", now, "등록 회원의 비회원 입장 시도");
        return new AccessFault("등록된 회원은 회원 로그인으로 입장해 주세요.", 403);
      }
      if (user && user.name !== name) {
        await audit(client, user, "비회원 이름 불일치", now);
        return new AccessFault("입력한 비회원 정보가 일치하지 않습니다. 이름과 휴대폰 번호를 확인해 주세요.", 401);
      }
      if (!user) {
        const id = newToken();
        await client.query("INSERT INTO k99_access_members (id,name,phone,store_name,role,consented_at,created_at) VALUES ($1,$2,$3,$4,'guest',$5,$5)", [id, name, phone, storeName, new Date(now)]);
        user = (await byId(client, id))!;
      }
      await audit(client, user, "비회원 개인정보 동의", now, `입력 이름 ${name}${storeName ? ` · 매장 ${storeName}` : ""}`);
    } else {
      if (user?.role === "guest") {
        await audit(client, user, "접속 방식 불일치", now, "비회원의 회원 로그인 시도");
        return new AccessFault("비회원 입장을 이용하거나 관리자에게 정회원 전환을 요청해 주세요.", 403);
      }
      const matches = user?.role === "admin"
        ? await passwordMatches(input.password ?? "", user.password_hash)
        : await loginPasswordMatches(input.password ?? "", user?.password_hash ?? await this.dummy, user?.role);
      if (!user || !matches) {
        const count = user ? await recordFailure(client, user, now, "비밀번호 오류") : 0;
        if (!user) await audit(client, undefined, "비밀번호 오류", now, "미등록 번호 로그인 시도", phone);
        return new AccessFault(count >= 5 ? LOCKED : user ? `비밀번호가 일치하지 않습니다. (${count}/5회)` : "휴대폰 번호 또는 비밀번호를 확인해 주세요.", count >= 5 ? 423 : 401);
      }
      await client.query("UPDATE k99_access_members SET failed_attempts=0 WHERE id=$1", [user.id]);
    }
    if (user.locked_at) return new AccessFault(LOCKED, 423);
    if (user.role !== "admin" && now >= FREE_END && !user.trial_started_at && !user.blocked) {
      await client.query("UPDATE k99_access_members SET trial_started_at=$2,trial_until=$3 WHERE id=$1 AND trial_started_at IS NULL", [user.id, new Date(now), new Date(now + TRIAL_MS)]);
      await audit(client, user, "최초 7일 무료 시작", now);
    }
    user = (await byId(client, user.id))!;
    const allowed = memberView(user, now).status === "active", token = newToken();
    await client.query("INSERT INTO k99_access_sessions (token_hash,user_id,expires_at,created_at) VALUES ($1,$2,$3,$4)",
      [tokenHash(token), user.id, new Date(now + 12 * 3600_000), new Date(now)]);
    if (allowed) await client.query("UPDATE k99_access_members SET last_login_at=$2 WHERE id=$1", [user.id, new Date(now)]);
    await audit(client, user, allowed ? input.action === "guest" ? "비회원 접속" : "회원 접속" : "기간·사용 제한", now);
    return { message: allowed ? "인증을 확인했습니다." : ENDED, token, phone };
  }
  async query(kind: "members" | "audit" | "export", params: Record<string, string>, credentials: AccessCredentials) {
    const now = this.clock();
    return this.store.tx(async client => {
      const who = await this.requireIdentity(client, credentials, now, true);
      if (who instanceof AccessFault) return who;
      if (kind === "members") return accessMembersList(client, params, now);
      if (kind === "audit") return accessAudit(client, params, now);
      return accessExport(client, params, now);
    });
  }
}

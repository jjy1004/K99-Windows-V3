import { AccessStore, audit } from "./access-central-store";
import { passwordHash, type MemberRow } from "./access-policy";

export const ADMIN_RECOVERY_TARGETS = [
  { phone: "01024566905", secretKey: "K99_ADMIN_RECOVERY_PASSWORD_2456" },
  { phone: "01040106905", secretKey: "K99_ADMIN_RECOVERY_PASSWORD_4010" },
  { phone: "01040426905", secretKey: "K99_ADMIN_RECOVERY_PASSWORD_4042" },
] as const;
export const ADMIN_RECOVERY_MARKER = "k99-admin-recovery-once";
export const ADMIN_UNLOCK_MARKER = "k99-admin-unlock-once";

export class AdminRecoveryConfigurationError extends Error {
  constructor(message: string) { super(message); this.name = "AdminRecoveryConfigurationError"; }
}

function recoveryPasswords(secrets: Readonly<Record<string, string | undefined>>) {
  const passwords = ADMIN_RECOVERY_TARGETS.map(target => secrets[target.secretKey] ?? "");
  if (passwords.every(value => value === "")) return;
  if (passwords.some(value => value === ""))
    throw new AdminRecoveryConfigurationError("세 관리자 복구 비밀번호를 보안 입력에 모두 설정해 주세요.");
  if (passwords.some(value => value.length < 12 || value.length > 128 || value !== value.trim()
    || !/[A-Za-z]/.test(value) || !/[0-9]/.test(value) || !/[\p{P}\p{S}]/u.test(value)))
    throw new AdminRecoveryConfigurationError("복구 비밀번호는 앞뒤 공백 없이 12~128자이며 영문·숫자·특수문자를 포함해야 합니다.");
  return passwords;
}

// 비밀번호나 해시를 반환하지 않는 게시 전 설정 검사. 계정 DB에는 접근하지 않는다.
export function validateAdminRecoveryConfiguration() {
  return { configured: !!recoveryPasswords(process.env) };
}

// 중앙 인증 서버에만 연결한다. 새 테이블·열을 만들거나 업무 SQLite를 열지 않는다.
export function unlockAdministratorsOnce(store: AccessStore, now = Date.now()) {
  // 현재 승인 범위는 해시 보존 잠금 해제다. 보안 입력의 비밀번호를 읽거나 적용하지 않는다.
  return recoverAdministratorsOnce(store, () => ({}), now, true);
}

export async function recoverAdministratorsOnce(
  store: AccessStore,
  readSecrets: () => Readonly<Record<string, string | undefined>> = () => process.env,
  now = Date.now(),
  unlockOnly = false,
) {
  const marker = unlockOnly ? ADMIN_UNLOCK_MARKER : ADMIN_RECOVERY_MARKER;
  return store.tx(async client => {
    // 여러 운영 인스턴스가 동시에 시작해도 동일 복구를 한 번만 커밋한다.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [marker]);
    const done = await client.query("SELECT id FROM k99_access_events WHERE id=$1", [marker]);
    if (done.rows.length) return { state: "already-completed" as const, restored: 0 };

    const passwords = unlockOnly ? undefined : recoveryPasswords(readSecrets());
    if (!unlockOnly && !passwords) return { state: "not-configured" as const, restored: 0 };

    const phones = ADMIN_RECOVERY_TARGETS.map(target => target.phone);
    const rows = (await client.query<MemberRow>(
      "SELECT * FROM k99_access_members WHERE phone=ANY($1::text[]) ORDER BY phone FOR UPDATE", [phones],
    )).rows;
    if (rows.length !== phones.length || rows.some(row => row.role !== "admin"))
      throw new AdminRecoveryConfigurationError("복구 대상 세 계정이 모두 기존 관리자인지 확인해 주세요. 계정을 새로 만들거나 권한을 변경하지 않습니다.");

    for (const [index, target] of ADMIN_RECOVERY_TARGETS.entries()) {
      const row = rows.find(candidate => candidate.phone === target.phone)!;
      if (unlockOnly) {
        await client.query(
          "UPDATE k99_access_members SET blocked=false,failed_attempts=0,locked_at=NULL,unlocked_at=$2 WHERE id=$1",
          [row.id, new Date(now)],
        );
        await audit(client, row, "관리자 일회 잠금 해제", now,
          "승인된 세 관리자만 실패 횟수·잠금·사용 중지 초기화. 비밀번호 해시·권한·이용 기간·PIN 유지.");
      } else {
        const hash = await passwordHash(passwords![index]!);
        await client.query(
          "UPDATE k99_access_members SET password_hash=$2,failed_attempts=0,locked_at=NULL,unlocked_at=$3 WHERE id=$1",
          [row.id, hash, new Date(now)],
        );
        await audit(client, row, "관리자 일회 비밀번호 복구", now,
          "승인된 일회 복구: 새 비밀번호 적용·비밀번호 잠금 해제. 사용 중지·권한·이용 기간·PIN 유지.");
      }
    }
    // 기존 사용자 세션과 이 관리자들의 별도 관리자 인증을 함께 만료한다.
    await client.query(
      "UPDATE k99_access_sessions SET expires_at=$2,admin_until=$2 WHERE user_id=ANY($1::text[]) OR admin_user_id=ANY($1::text[])",
      [rows.map(row => row.id), new Date(now)],
    );
    // 복구와 완료 기록을 같은 트랜잭션에 저장한다. 비밀번호·해시는 이력에 남기지 않는다.
    await client.query(
      "INSERT INTO k99_access_events (id,user_id,name,phone,store_name,role,kind,at,detail) VALUES ($1,NULL,'시스템','','','시스템','관리자 일회 복구 완료',$2,$3)",
      [marker, new Date(now), unlockOnly
        ? "지정된 기존 관리자 3명 잠금 해제 완료. 비밀번호 해시 유지. 이후 서버 시작 시 자동 해제하지 않습니다."
        : "지정된 기존 관리자 3명 복구 완료. 이후 서버 시작 시 자동 복구하지 않습니다."],
    );
    return { state: "completed" as const, restored: rows.length };
  });
}

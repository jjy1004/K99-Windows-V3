import type { AccessActionInput } from "@workspace/api-zod";
import { AccessFault, STOPPED, passwordHash, passwordMatches, phoneId } from "./access-policy";
import { audit, byId, type AccessClient } from "./access-central-store";

const domain = "k99-admin-self-recovery-v1:";
const cooldown = 15 * 60_000;
const unavailable = "본인 복구 PIN을 미리 설정한 관리자만 이용할 수 있습니다. 다른 관리자에게 기존 잠금 해제를 요청해 주세요.";

function pinValue(value: unknown) {
  if (typeof value !== "string" || !/^[0-9]{6}$/.test(value))
    throw new AccessFault("PIN은 숫자 6자리로 입력해 주세요.");
  return value;
}

export async function setupRecoveryPin(client: AccessClient, id: string, pinInput: unknown, now: number) {
  const pin = pinValue(pinInput), user = await byId(client, id, true);
  if (!user || user.role !== "admin" || user.blocked || user.locked_at) return new AccessFault(unavailable, 403);
  if (user.recovery_pin_hash) return new AccessFault("이미 설정한 PIN을 덮어쓰지 않았습니다.", 409);
  if (await passwordMatches(pin, user.password_hash)) return new AccessFault("기존 비밀번호와 다른 PIN을 설정해 주세요.");
  await client.query("UPDATE k99_access_members SET recovery_pin_hash=$2,recovery_pin_set_at=$3,recovery_pin_failed_attempts=0,recovery_pin_locked_until=NULL WHERE id=$1",
    [user.id, await passwordHash(domain + pin), new Date(now)]);
  await audit(client, user, "본인 복구 PIN 설정", now, "비밀번호·권한·이용 기간 유지");
  return { message: "관리자 본인 복구 PIN을 설정했습니다. 안전한 곳에 기록하고 기억해 주세요." };
}

/** 전화번호로 선택한 관리자 자신의 PIN만 검증한다. 로그인·관리자 토큰을 발급하지 않는다. */
export async function unlockWithRecoveryPin(client: AccessClient, input: AccessActionInput, now: number) {
  const phone = phoneId(input.phone), pin = pinValue(input.pin);
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`k99-access:${phone}`]);
  const user = (await client.query<import("./access-policy").MemberRow>("SELECT * FROM k99_access_members WHERE phone=$1 FOR UPDATE", [phone])).rows[0];
  if (!user || user.role !== "admin" || !user.recovery_pin_hash) {
    await audit(client, user, "본인 PIN 복구 거절", now, "관리자 본인 복구 설정 확인 필요", phone);
    return new AccessFault(unavailable, 403);
  }
  if (user.blocked) {
    await audit(client, user, "본인 PIN 복구 거절", now, "사용 중지 유지");
    return new AccessFault(STOPPED, 403);
  }
  if (user.recovery_pin_locked_until && Number(user.recovery_pin_locked_until) > now)
    return new AccessFault("PIN 5회 오류로 15분 동안 PIN 복구가 제한됩니다. 잠시 후 다시 시도하거나 다른 관리자에게 문의해 주세요.", 429);
  if (!user.locked_at) return { message: "현재 비밀번호 잠금이 없습니다. 기존 비밀번호로 로그인해 주세요." };
  if (!await passwordMatches(domain + pin, user.recovery_pin_hash)) {
    const attempts = (user.recovery_pin_locked_until ? 0 : user.recovery_pin_failed_attempts ?? 0) + 1;
    await client.query("UPDATE k99_access_members SET recovery_pin_failed_attempts=$2,recovery_pin_locked_until=$3 WHERE id=$1",
      [user.id, attempts, attempts >= 5 ? new Date(now + cooldown) : null]);
    await audit(client, user, "본인 PIN 복구 실패", now, `${attempts}회 · 비밀번호 잠금 유지`);
    return new AccessFault(attempts >= 5 ? "PIN 5회 오류로 15분 동안 PIN 복구가 제한됩니다." : `PIN이 일치하지 않습니다. (${attempts}/5회)`, attempts >= 5 ? 429 : 401);
  }
  await client.query("UPDATE k99_access_members SET failed_attempts=0,locked_at=NULL,unlocked_at=$2,recovery_pin_failed_attempts=0,recovery_pin_locked_until=NULL WHERE id=$1",
    [user.id, new Date(now)]);
  await client.query("UPDATE k99_access_sessions SET expires_at=$2,admin_until=$2 WHERE user_id=$1 OR admin_user_id=$1", [user.id, new Date(now)]);
  await audit(client, user, "본인 PIN 잠금 해제", now, "본인 계정만 해제 · 기존 비밀번호 재로그인 필요 · 권한·기간 유지");
  return { message: "본인 계정의 비밀번호 잠금을 해제했습니다. 기존 비밀번호로 다시 로그인해 주세요.", clearToken: true };
}

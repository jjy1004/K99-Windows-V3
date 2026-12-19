import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { normalizeFullwidth, normalizeLookupText } from "@workspace/k99-core/import-values";

const derive = promisify(scrypt);
export const FREE_END = Date.parse("2027-01-01T00:00:00+09:00");
export const TRIAL_MS = 7 * 24 * 60 * 60 * 1000;
export const ENDED = "무료 사용 기간이 종료되었습니다. 계속 사용하시려면 정식 요금 이용을 위해 정재윤 교수(010-2456-6905) 휴대폰으로 연락해 주세요.";
export const LOCKED = "비밀번호 5회 오류로 사용이 제한되었습니다. 정재윤 교수(010-2456-6905) 휴대폰으로 연락해 주세요.";
export const STOPPED = "관리자에 의해 사용 중지된 계정입니다. 관리자에게 사용 중지 해제를 요청해 주세요.";
export type AccessRole = "admin" | "member" | "guest";
export class AccessFault extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function phoneId(value: unknown) {
  let phone = normalizeFullwidth(value).trim().replace(/[\s()+-]/g, "");
  if (phone.startsWith("82")) phone = "0" + phone.slice(2);
  if (/^10\d{8}$/.test(phone)) phone = "0" + phone;
  if (!/^0\d{8,10}$/.test(phone)) throw new AccessFault("전화번호 형식을 확인해 주세요.");
  return phone;
}
export function named(value: unknown, max = 100) {
  if (typeof value !== "string") throw new AccessFault("이름 또는 필수 입력값을 확인해 주세요.");
  const cleaned = normalizeLookupText(value);
  if (!cleaned || cleaned.length > max)
    throw new AccessFault("이름 또는 필수 입력값을 확인해 주세요.");
  return cleaned;
}
export function newPassword(value: unknown, role: AccessRole, originalRoster = false) {
  // 명단의 기존 비밀번호를 길이 정책 때문에 임의 변경하도록 요구하지 않는다.
  const min = originalRoster ? 1 : role === "admin" ? 8 : 4;
  if (typeof value !== "string" || value.length < min || value.length > 128)
    throw new AccessFault(`비밀번호는 ${min}~128자로 입력해 주세요.`);
  return value; // 비밀번호의 앞뒤 공백을 임의 변경하지 않는다.
}
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 32) as Buffer;
  return `scrypt$${salt}$${key.toString("hex")}`;
}
export async function passwordMatches(password: string, hash: string | null) {
  if (!hash || password.length > 128) return false;
  const [method, salt, hex] = hash.split("$");
  if (method !== "scrypt" || !/^[a-f0-9]{32}$/.test(salt ?? "") || !/^[a-f0-9]{64}$/.test(hex ?? "")) return false;
  const key = await derive(password, salt!, 32) as Buffer;
  return timingSafeEqual(key, Buffer.from(hex!, "hex"));
}
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("hex");
export const iso = (value: Date | string | null) => value ? new Date(value).toISOString() : null;
export const kstDay = (time: number | Date) => new Date(Number(time) + 9 * 3600_000).toISOString().slice(0, 10);
export function dayRange(day: string) {
  const start = Date.parse(`${day}T00:00:00+09:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(start) || kstDay(start) !== day)
    throw new AccessFault("조회 날짜를 확인해 주세요.");
  return [new Date(start), new Date(start + 86400_000)] as const;
}
export function addMonths(time: number, months: number) {
  if (![1, 6, 12].includes(months)) throw new AccessFault("승인 기간은 1개월·6개월·1년 중에서 선택해 주세요.");
  const d = new Date(time + 9 * 3600_000), y = d.getUTCFullYear(), m = d.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()) - 9 * 3600_000);
}
export interface MemberRow {
  id: string; name: string; phone: string; store_name: string; role: AccessRole; password_hash: string | null;
  blocked: boolean; failed_attempts: number; locked_at: Date | null; unlocked_at: Date | null;
  recovery_pin_hash?: string | null; recovery_pin_set_at?: Date | null;
  recovery_pin_failed_attempts?: number; recovery_pin_locked_until?: Date | null;
  approval_until: Date | null; trial_started_at: Date | null; trial_until: Date | null;
  last_login_at: Date | null; consented_at: Date | null; created_at: Date;
}
export function memberView(row: MemberRow, now: number) {
  const approved = row.approval_until !== null && Number(row.approval_until) > now;
  const free = now < FREE_END || row.trial_started_at === null || (row.trial_until !== null && Number(row.trial_until) > now);
  const status = row.locked_at ? "locked" : row.blocked ? "blocked" : row.role === "admin" || approved || free ? "active"
    : row.trial_started_at ? "trial-exhausted" : "expired";
  return {
    id: row.id, name: row.name, phone: row.phone, storeName: row.store_name, role: row.role, status, blocked: row.blocked,
    recoveryPinConfigured: row.role === "admin" && !!row.recovery_pin_hash,
    failedAttempts: row.failed_attempts, approvalUntil: iso(row.approval_until), trialStartedAt: iso(row.trial_started_at),
    trialUntil: iso(row.trial_until), lockedAt: iso(row.locked_at), unlockedAt: iso(row.unlocked_at),
    lastLoginAt: iso(row.last_login_at), createdAt: iso(row.created_at)!,
  };
}

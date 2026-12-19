import { passwordMatches, type AccessRole } from "./access-policy";

function normalizeMemberPasswordInput(raw: string): string {
  return raw
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, " ")
    .replace(/[–—―﹣−]/g, "-")
    .replace(/^[ \t]+|[ \t]+$/g, "");
}

/**
 * 일반 회원(member) 로그인에만 적용한다.
 * 앞글자(K/k/ㅏ), 하이픈(-/–/—/－ 유무), 전각 숫자·공백을 정규화·교차 허용하되
 * 4자리 숫자 불일치는 거절하고, DB 저장 해시와 관리자(admin) 엄격 검증은 유지한다.
 */
export async function loginPasswordMatches(password: string, hash: string | null, role?: AccessRole): Promise<boolean> {
  if (await passwordMatches(password, hash)) return true;
  if (role && role !== "member") return false;
  if (/[\r\n]/.test(password)) return false;
  const normalized = normalizeMemberPasswordInput(password);
  const match = /^[kKㅏ][ \t]*-?[ \t]*(\d{4})$/.exec(normalized);
  if (!match) return false;
  const digits = match[1]!;
  for (const candidate of [`K${digits}`, `k${digits}`, `K-${digits}`, `k-${digits}`]) {
    if (candidate === password) continue;
    if (await passwordMatches(candidate, hash)) return true;
  }
  return false;
}

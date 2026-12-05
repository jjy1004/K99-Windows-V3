import { passwordMatches } from "./access-policy";

/** 회원 로그인에만 적용한다. 관리자 재인증·PIN·저장 해시는 원래 검증을 유지한다. */
export async function loginPasswordMatches(password: string, hash: string | null): Promise<boolean> {
  if (await passwordMatches(password, hash)) return true;
  if (password.length !== 5 || !/^[kK]\d{4}$/.test(password)) return false;
  const alternate = (password[0] === "k" ? "K" : "k") + password.slice(1);
  return passwordMatches(alternate, hash);
}

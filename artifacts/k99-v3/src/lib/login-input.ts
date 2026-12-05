/** 자동완성도 제출 시 화면의 실제 값을 사용한다. 비밀번호 자체는 정규화하지 않는다. */
export function loginInput(values: Pick<FormData, "get">) {
  const phone = values.get("phone") ?? values.get("username"), password = values.get("password");
  if (typeof phone !== "string" || !phone.trim() || typeof password !== "string" || password.length === 0)
    throw new Error("휴대폰번호와 비밀번호를 입력해 주세요.");
  return { action: "login" as const, phone, password };
}

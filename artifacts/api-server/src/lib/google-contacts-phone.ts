/** 연락처 비교 전용. 기존 고객 연락처 저장·검증 규칙은 변경하지 않는다. */
export function googleContactPhone(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const text = value.normalize("NFKC").trim();
  if (!/^\+?[\d\s().-]+$/.test(text)) return;
  let digits = text.replace(/\D/g, "");
  if (digits.startsWith("0082")) digits = "0" + digits.slice(4).replace(/^0/, "");
  else if ((text.startsWith("+82") || (/^82/.test(digits) && digits.length >= 11 && digits.length <= 13)))
    digits = "0" + digits.slice(2).replace(/^0/, "");
  else if (/^10\d{8}$/.test(digits)) digits = "0" + digits;
  if (/^0[1-9]\d{7,9}$/.test(digits)) return digits;
  if (text.startsWith("+") && !text.startsWith("+82") && /^[1-9]\d{7,14}$/.test(digits)) return "+" + digits;
  return;
}

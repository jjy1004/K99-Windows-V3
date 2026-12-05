import type { Customer } from "@workspace/api-client-react";

export function phoneInputError(value: string): string {
  return /[^\d+().\s-]/u.test(value)
    ? "연락처에는 전화번호와 구분기호만 입력해 주세요. 한글 이름은 고객명에, 설명은 특이사항에 입력하세요. 입력 내용은 유지됩니다."
    : "";
}

export function hasPendingCustomerLookup(customer: Customer, drafts: { name: string | null; phone: string | null }): boolean {
  return (drafts.name !== null && drafts.name.normalize("NFC").trim() !== customer.name.normalize("NFC").trim())
    || (drafts.phone !== null && (!!phoneInputError(drafts.phone) || drafts.phone.replace(/\D/g, "") !== customer.phone.replace(/\D/g, "")));
}

/** 신규 접수의 화면 준비 상태만 판별한다. 기존 고객은 검색·선택 흐름을 유지한다. */
export function inlineNewCustomer(drafts: { name: string | null; phone: string | null }, knownCustomers: Customer[]) {
  if (drafts.name === null || drafts.phone === null || phoneInputError(drafts.phone)) return null;
  const name = drafts.name.normalize("NFC").trim(), phone = drafts.phone.replace(/\D/g, "");
  if (!name || !/^0\d{8,10}$/.test(phone) || knownCustomers.some(customer => customer.phone.replace(/\D/g, "") === phone)) return null;
  return { name, phone };
}

/** 입력 중에는 저장하지 않는다. 가접수 저장·접수 완료를 명시한 경우에만 기존 API를 사용한다. */
export async function resolveDraftCustomer(
  nameValue: string,
  phoneValue: string,
  knownCustomers: Customer[],
  api: {
    create: (input: { name: string; phone: string }) => Promise<Customer>;
    reload: () => Promise<Customer[]>;
  },
): Promise<Customer> {
  const error = phoneInputError(phoneValue);
  if (error) throw new Error(error);
  const name = nameValue.normalize("NFC").trim(), phone = phoneValue.replace(/\D/g, "");
  if (!name || !/^0\d{8,10}$/.test(phone)) throw new Error("고객명 전체와 올바른 전화번호 전체를 입력해 주세요.");
  const samePhone = (customers: Customer[]) => customers.find(c => c.phone.replace(/\D/g, "") === phone);
  const existing = samePhone(knownCustomers);
  if (existing) {
    if (existing.name.normalize("NFC").trim() !== name) throw new Error("입력한 전화번호의 기존 고객명이 다릅니다. 조회 결과에서 정확한 고객을 확인해 주세요.");
    return existing;
  }
  try {
    return await api.create({ name, phone });
  } catch (error) {
    // 고객 생성 응답만 유실됐거나 다른 PC가 먼저 저장했으면 동일인만 복구한다.
    try {
      const saved = samePhone(await api.reload());
      if (saved?.name.normalize("NFC").trim() === name) return saved;
    } catch { /* 조회 실패 시 입력을 유지하고 원래 저장 오류를 표시한다. */ }
    throw error;
  }
}

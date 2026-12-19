import type { Customer } from "@workspace/api-client-react";
import { normalizeFullwidth, normalizeLookupText } from "@workspace/k99-core/import-values";

export function phoneInputError(value: string): string {
  const normalized = normalizeFullwidth(value);
  return /[^\d+().\s-]/u.test(normalized)
    ? "연락처에는 전화번호와 구분기호만 입력해 주세요. 한글 이름은 고객명에, 설명은 특이사항에 입력하세요. 입력 내용은 유지됩니다."
    : "";
}

export function hasPendingCustomerLookup(customer: Customer, drafts: { name: string | null; phone: string | null }): boolean {
  return (drafts.name !== null && normalizeLookupText(drafts.name) !== normalizeLookupText(customer.name))
    || (drafts.phone !== null && (!!phoneInputError(drafts.phone) || normalizeFullwidth(drafts.phone).replace(/\D/g, "") !== normalizeFullwidth(customer.phone).replace(/\D/g, "")));
}

/** 신규 접수의 화면 준비 상태만 판별한다. 기존 고객은 검색·선택 흐름을 유지한다. */
export function inlineNewCustomer(drafts: { name: string | null; phone: string | null }, knownCustomers: Customer[]) {
  if (drafts.name === null || drafts.phone === null || phoneInputError(drafts.phone)) return null;
  const name = normalizeLookupText(drafts.name), phone = normalizeFullwidth(drafts.phone).replace(/\D/g, "");
  if (!name || !/^0\d{8,10}$/.test(phone) || knownCustomers.some(customer => normalizeFullwidth(customer.phone).replace(/\D/g, "") === phone)) return null;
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
  const name = normalizeLookupText(nameValue), phone = normalizeFullwidth(phoneValue).replace(/\D/g, "");
  if (!name || !/^0\d{8,10}$/.test(phone)) throw new Error("고객명 전체와 올바른 전화번호 전체를 입력해 주세요.");
  const samePhones = (customers: Customer[]) => customers.filter(c => normalizeFullwidth(c.phone).replace(/\D/g, "") === phone);
  const matches = samePhones(knownCustomers);
  if (matches.length > 1) throw new Error("같은 전화번호로 등록된 고객이 여러 명입니다. 조회 결과에서 정확한 고객을 선택해 주세요.");
  const existing = matches[0];
  if (existing) {
    if (normalizeLookupText(existing.name) !== name) throw new Error("입력한 전화번호의 기존 고객명이 다릅니다. 조회 결과에서 정확한 고객을 확인해 주세요.");
    return existing;
  }
  try {
    return await api.create({ name, phone });
  } catch (error) {
    // 고객 생성 응답만 유실됐거나 다른 PC가 먼저 저장했으면 단일 동일인만 복구한다.
    try {
      const savedMatches = samePhones(await api.reload());
      if (savedMatches.length > 1) throw new Error("같은 전화번호로 등록된 고객이 여러 명입니다. 조회 결과에서 정확한 고객을 선택해 주세요.");
      if (savedMatches[0] && normalizeLookupText(savedMatches[0].name) === name) return savedMatches[0];
    } catch (reloadErr) {
      if (reloadErr instanceof Error && reloadErr.message.includes("여러 명")) throw reloadErr;
      /* 조회 실패 시 입력을 유지하고 원래 저장 오류를 표시한다. */
    }
    throw error;
  }
}

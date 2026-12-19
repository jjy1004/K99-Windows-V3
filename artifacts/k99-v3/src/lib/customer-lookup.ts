import type { Customer } from "@workspace/api-client-react";
import { normalizeFullwidth, normalizeLookupText } from "@workspace/k99-core/import-values";
import { phoneInputError } from "./intake-draft-customer";

export function matchIntakeCustomer(customer: Pick<Customer, "name" | "phone">, value: string, field: "name" | "phone"): boolean {
  const term = normalizeLookupText(value);
  if (!term) return false;
  const phone = normalizeFullwidth(customer.phone).replace(/\D/g, "");
  if (field === "phone") {
    const digits = normalizeFullwidth(term).replace(/\D/g, "");
    return !phoneInputError(term) && digits.length >= 4 && phone.endsWith(digits);
  }
  return term.length >= 2 && normalizeLookupText(customer.name).toLocaleLowerCase("ko-KR").includes(term.toLocaleLowerCase("ko-KR"));
}

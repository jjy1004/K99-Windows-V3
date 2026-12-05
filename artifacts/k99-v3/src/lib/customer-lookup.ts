import type { Customer } from "@workspace/api-client-react";
import { phoneInputError } from "./intake-draft-customer";

export function matchIntakeCustomer(customer: Pick<Customer, "name" | "phone">, value: string, field: "name" | "phone"): boolean {
  const term = value.normalize("NFC").trim();
  if (!term) return false;
  const phone = customer.phone.replace(/\D/g, "");
  if (field === "phone") {
    const digits = term.replace(/\D/g, "");
    return !phoneInputError(term) && digits.length >= 4 && phone.endsWith(digits);
  }
  return term.length >= 2 && customer.name.normalize("NFC").toLocaleLowerCase("ko-KR").includes(term.toLocaleLowerCase("ko-KR"));
}

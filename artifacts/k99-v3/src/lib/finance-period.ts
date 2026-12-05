import type { FinanceFilterInput } from "@workspace/api-client-react";
export function shiftFinancePeriod(period: string, mode: FinanceFilterInput["mode"], step: number) {
  const parts = period.split("-").map(Number), year = parts[0], month = parts[1] ?? 1, day = parts[2] ?? 1;
  if (!year || year < 1900 || year > 9999 || !Number.isFinite(Date.parse(`${period}${mode === "year" ? "-01-01" : mode === "month" ? "-01" : ""}T00:00:00Z`))) return null;
  const date = new Date(Date.UTC(year + (mode === "year" ? step : 0), month - 1 + (mode === "month" ? step : 0), day + (mode === "day" ? step : 0)));
  if (date.getUTCFullYear() < 1900 || date.getUTCFullYear() > 9999) return null;
  return date.toISOString().slice(0, mode === "year" ? 4 : mode === "month" ? 7 : 10);
}

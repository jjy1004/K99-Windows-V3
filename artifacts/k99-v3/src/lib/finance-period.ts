import type { FinanceFilterInput } from "@workspace/api-client-react";

/** 한국 날짜(YYYY-MM-DD)가 속한 월요일~일요일 7일 범위를 반환한다. */
export function weekRangeOfDay(day: string): { start: string; end: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return null;
  const base = new Date(parsed);
  if (base.toISOString().slice(0, 10) !== day) return null;
  const dow = base.getUTCDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(parsed + diffToMonday * 86400000);
  const sun = new Date(mon.getTime() + 6 * 86400000);
  return { start: mon.toISOString().slice(0, 10), end: sun.toISOString().slice(0, 10) };
}

export function weekStartDay(day: string): string {
  return weekRangeOfDay(day)?.start ?? day;
}

export function formatFinancePeriod(period: string, mode: FinanceFilterInput["mode"]): string {
  if (mode === "week") {
    const range = weekRangeOfDay(period);
    return range ? `${range.start} ~ ${range.end}` : period;
  }
  return period;
}

export function financeModeLabel(mode: FinanceFilterInput["mode"]): string {
  return mode === "day" ? "일별" : mode === "week" ? "주간" : mode === "month" ? "월별" : "연간";
}

export function shiftFinancePeriod(period: string, mode: FinanceFilterInput["mode"], step: number) {
  if (mode === "week") {
    const range = weekRangeOfDay(period);
    if (!range) return null;
    const next = new Date(Date.parse(`${range.start}T00:00:00Z`) + step * 7 * 86400000);
    if (next.getUTCFullYear() < 1900 || next.getUTCFullYear() > 9999) return null;
    return next.toISOString().slice(0, 10);
  }
  const parts = period.split("-").map(Number), year = parts[0], month = parts[1] ?? 1, day = parts[2] ?? 1;
  if (!year || year < 1900 || year > 9999 || !Number.isFinite(Date.parse(`${period}${mode === "year" ? "-01-01" : mode === "month" ? "-01" : ""}T00:00:00Z`))) return null;
  const date = new Date(Date.UTC(year + (mode === "year" ? step : 0), month - 1 + (mode === "month" ? step : 0), day + (mode === "day" ? step : 0)));
  if (date.getUTCFullYear() < 1900 || date.getUTCFullYear() > 9999) return null;
  return date.toISOString().slice(0, mode === "year" ? 4 : mode === "month" ? 7 : 10);
}

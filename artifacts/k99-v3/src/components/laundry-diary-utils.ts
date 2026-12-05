import type { LaundryDiaryEducation } from "@workspace/api-client-react";
import { download, downloadCsv } from "@/lib/k99";

export const DIARY_LIMITS = { keywords: 20, keyword: 50, title: 200, body: 20000, minKeywords: 3 } as const;

export const seoulToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());

export function validDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 일기 전용: 앞 공백 뒤 수식 시작 문자까지 보호한 새 문자열을 만든다. 원본 값은 바꾸지 않는다. */
export function diaryCsvSafe(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  return /^[\s\u00a0\u3000]*[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function exportEducationJson(edu: LaundryDiaryEducation) {
  download(`세탁일기_교육자료_${seoulToday()}.json`, JSON.stringify(edu, null, 2), "application/json;charset=utf-8");
}

export function exportEducationCsv(edu: LaundryDiaryEducation) {
  const header = ["id", "date", "title", "body", "keywords", "createdAt", "schemaVersion", "source"];
  const rows = edu.entries.map(r => [r.id, r.date, r.title, r.body, JSON.stringify(r.keywords), r.createdAt, r.schemaVersion, r.source].map(diaryCsvSafe));
  downloadCsv(`세탁일기_교육자료_${seoulToday()}.csv`, header, rows);
}

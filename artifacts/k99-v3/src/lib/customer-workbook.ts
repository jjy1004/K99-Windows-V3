import type { Customer, CustomerImportRow } from "@workspace/api-client-react";
import { download } from "./k99";
import { importPhone, importDate } from "@workspace/k99-core/import-values";
import { historyFromRow, HISTORY_HEADERS, type HistoryColumnKey } from "./customer-history-source";
import { CUSTOMER_IMPORT_SLOTS, customerColumns, normalizeImportHeader, importStatusText } from "./customer-import-columns";
import { readCustomerSource, type CustomerSource } from "./customer-file-reader";
export { customerColumns, CUSTOMER_IMPORT_SLOTS, readCustomerSource };
export type { CustomerSource };
export { parseCsv } from "./customer-file-reader";

export const customerProfileFingerprint = (c: { name: string; phone: string; address?: string; note?: string }) => JSON.stringify([c.name, c.phone, c.address ?? "", c.note ?? ""]);
export const CUSTOMER_COLUMNS = ["이름", "전화번호", "주소", "특이사항"];
export function previewCustomerSource(source: CustomerSource, customers: Customer[], sheet = 0, cols = customerColumns(source.sheets[sheet]?.table[0] ?? []), includeHistory = false) {
  const current = source.sheets[sheet]!, table = current?.table.slice(1) ?? [];
  const numbered = table.map((row, i) => ({ row, line: i + (current?.headerLine ?? 1) + 1 })).filter(r => r.row?.some(c => c?.trim()));
  if (!numbered.length) throw Error("가져올 고객 행이 없습니다.");
  const issues: string[][] = [], warnings: string[][] = [], historyIssues: string[][] = [];
  const metadata: { recentDate: string; groupDate: string; sourceStatus: string; reference: string; raw: string[]; hasDetails: boolean; cardDisposition?: "not-undelivered" | "undelivered"; skipMissingIdentity?: boolean }[] = [];
  const existingPhones = new Map<string, Customer[]>();
  for (const c of customers) {
    let phone = c.phone.replace(/\D/g, ""); try { phone = importPhone(c.phone); } catch { /* 원본 번호는 바꾸지 않는다. */ }
    existingPhones.set(phone, [...(existingPhones.get(phone) ?? []), c]);
  }
  const used = new Set<number>();
  const effective = cols.map(c => { if (c < 0 || used.has(c)) return -1; used.add(c); return c; });
  const historyMapping: Partial<Record<HistoryColumnKey, number>> = {};
  CUSTOMER_IMPORT_SLOTS.forEach((slot, i) => { if ("historyKey" in slot && i < cols.length) historyMapping[slot.historyKey] = effective[i] ?? -1; });
  const rows: CustomerImportRow[] = numbered.map(({ row, line }, i) => {
    const values = effective.map(c => c < 0 ? "" : (row[c] ?? "").trim());
    const [name = "", rawPhone = ""] = values;
    let address = values[2] ?? "", note = values[3] ?? "";
    const notes = [...(current.rowWarnings?.[line] ?? [])], rowErrors = notes.filter(n => n.includes("따옴표"));
    if (effective.some((c, n) => c < 0 && cols[n]! >= 0)) notes.push("동일 원본 열에 중복 대응한 뒤쪽 항목은 건너뛰었습니다.");
    let phone = rawPhone;
    try { phone = importPhone(rawPhone); } catch (e) { rowErrors.push(`${line}행: ${(e as Error).message}`); }
    if (!name || name.length > 60 || !/^0\d{8,10}$/.test(phone)) rowErrors.push(`${line}행: 이름·전체 전화번호 확인 불가 — 명부 보류`);
    if (address.length > 300) { notes.push("주소 300자 초과: 주소만 건너뜀"); address = ""; }
    if (note.length > 2000) { notes.push("비고 2,000자 초과: 비고만 건너뜀"); note = ""; }
    const existing = existingPhones.get(phone) ?? [];
    if (existing.length > 1) rowErrors.push(`${line}행: 기존 명부에 중복 번호가 있습니다.`);
    let recentDate = "확인 불가";
    try { recentDate = importDate(values[4], current.date1904)?.slice(0, 10) ?? recentDate; } catch { notes.push("최근 접수일 확인 불가 — 원문 보존"); }
    let groupDate = recentDate;
    if (groupDate === "확인 불가" && !values[4]) {
      const fallback = current.table[0]!.findIndex(h => ["완성일", "완성일자", "완료일", "완료일자", "세탁완료일", "세탁완료일자", "출고일", "출고일자", "수령일"].includes(normalizeImportHeader(h)));
      try { groupDate = importDate(row[fallback], current.date1904)?.slice(0, 10) ?? groupDate; } catch { /* 모호한 날짜는 묶음 보류 대상으로 남긴다. */ }
    }
    const hasDetails = values.slice(4).some(Boolean) || current.table[0]!.some((h, c) => HISTORY_HEADERS.includes(h) && !!row[c]?.trim());
    metadata[i] = { recentDate, groupDate, sourceStatus: importStatusText(values[8] ?? ""), reference: values[9] ?? "", raw: row, hasDetails };
    const pending: string[] = [];
    let history: CustomerImportRow["history"];
    if (hasDetails) {
      try { history = historyFromRow(current.table[0] ?? [], row, current.date1904, historyMapping, true); }
      catch (e) { pending.push((e as Error).message); }
      if (!includeHistory && !pending.length) pending.push("명부만 가져오기 — 이력 카드 반영은 별도 선택");
      const extra = values.slice(4).map((value, n) => `${CUSTOMER_IMPORT_SLOTS[n + 4]!.label}: ${value || "확인 불가"}`).join(" / ");
      const referenceNote = `${note ? `${note}\n` : ""}[엑셀 원본 참고·정산 제외] ${extra}`;
      if (referenceNote.length <= 2000) note = referenceNote;
      else notes.push("조회용 참고내용 2,000자 초과 — 원본·처리결과에 보존");
    }
    issues[i] = rowErrors; warnings[i] = notes; historyIssues[i] = pending;
    return { name: name.normalize("NFC"), phone, address, note, expectedId: existing[0]?.id, expectedProfile: existing[0] ? customerProfileFingerprint(existing[0]) : undefined, ...(includeHistory && history ? { history } : {}) };
  });
  const byPhone = new Map<string, number[]>();
  rows.forEach((row, i) => { if (!issues[i]!.length) { const group = byPhone.get(row.phone); if (group) group.push(i); else byPhone.set(row.phone, [i]); } });
  for (const indices of byPhone.values()) {
    if (new Set(indices.map(i => rows[i]!.name)).size > 1) for (const i of indices) issues[i]!.push("같은 전화번호에 서로 다른 이름 — 임의 합치지 않고 보류");
    else if (indices.length > 1) for (const i of indices) warnings[i]!.push("같은 고객의 명부는 한 번만 등록하고 원본 행은 유지합니다.");
  }
  return { rows, errors: issues.flat(), issues, warnings, historyIssues, metadata, lines: numbered.map(r => r.line) };
}
export async function readCustomerFile(file: File, customers: Customer[]) {
  return previewCustomerSource(await readCustomerSource(file), customers);
}
export async function exportCustomerWorkbook(customers: Customer[], template = false) {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("고객 명부");
  ws.columns = [{ header: "이름", key: "name", width: 20 }, { header: "전화번호", key: "phone", width: 22, style: { numFmt: "@" } }, { header: "주소", key: "address", width: 45 }, { header: "특이사항", key: "note", width: 45 }];
  if (!template) customers.forEach(c => ws.addRow({ name: c.name, phone: c.phone, address: c.address ?? "", note: c.note }));
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const history = wb.addWorksheet("접수 이력 양식");
  history.addRow([...CUSTOMER_COLUMNS, ...HISTORY_HEADERS]);
  history.columns.forEach(column => { column.width = 18; column.numFmt = "@"; });
  wb.addWorksheet("작성 안내").addRows([["파일 선택 시 이름·전체 전화번호가 확인된 명부부터 자동 저장하며 기존 고객은 덮어쓰지 않습니다."], ["전화번호는 텍스트 형식을 권장하며 알려진 국내 번호의 누락된 앞 0만 복구합니다."], ["명시적 미출고·미수거 중 날짜·품목·수량·금액이 확인된 행만 완성 대기 카드로 묶습니다. 완료·미구분·빈 상태는 카드 대상이 아닙니다. 불완전한 카드는 보류합니다."], ["같은 고객·접수번호(없으면 실제 접수일)의 품목을 한 카드로 묶습니다. 과거 금액은 새 매출·수납·정액권 차감에 반영하지 않습니다. 수량×단가와 품목금액을 맞추고 할인 후 총액은 접수총액에 입력하세요."]]);
  const buffer = await wb.xlsx.writeBuffer();
  download(template ? "K99_고객명부_표준양식.xlsx" : "K99_고객명부.xlsx", buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

import type { Customer } from "@workspace/api-client-react";
import { importDate, importPhone } from "@workspace/k99-core/import-values";
import { CUSTOMER_IMPORT_SLOTS, normalizeImportHeader } from "./customer-import-columns";
import { HISTORY_COLUMN_ALIASES } from "./customer-history-source";
import { previewCustomerSource, type CustomerSource } from "./customer-workbook";
import type { ImportPreview } from "./customer-import-runner";

export type ImportOrigin = { sheet: string; header: string[]; line: number };
type Disposition = "undelivered" | "completed" | "unknown" | "conflict";
export function skipMissingCustomerIdentities(preview: ImportPreview) {
  preview.rows.forEach((row, i) => {
    if (row.name.trim() && row.phone.trim()) return;
    preview.metadata[i]!.skipMissingIdentity = true;
    delete row.history;
    preview.historyIssues[i] = [];
  });
  preview.errors = preview.issues.flatMap((errors, i) => preview.metadata[i]!.skipMissingIdentity ? [] : errors);
}
const normalize = normalizeImportHeader;
const pending = new Set(["미출고", "미수거", "미수령", "미인도", "미출고미수거", "미수거미출고", "출고대기", "수거대기", "수령대기", "uncollected", "undelivered", "notcollected", "notdelivered"]);
const completed = new Set(["출고", "출고완료", "수거완료", "수령완료", "인도완료", "delivered", "collected", "pickedup"]);
const completionHeaders = new Set(["수거출고완료여부", "출고완료여부", "수거완료여부", "수령완료여부", "출고여부", "수거여부", "수령여부"]);
const statusHeaders = new Set(CUSTOMER_IMPORT_SLOTS[8].aliases.map(normalize));

/** 빈 상태·세탁 완료·결제 미수는 미출고의 증거로 취급하지 않는다. */
export function undeliveredDisposition(header: string[], row: string[], date1904 = false): Disposition {
  let yes = false, no = false;
  header.forEach((h, index) => {
    const key = normalize(h), state = normalize(row[index] ?? "");
    if (HISTORY_COLUMN_ALIASES.deliveredAt.includes(key) && state) {
      try { if (importDate(row[index], date1904)) no = true; } catch { /* 날짜가 아닌 '미기재' 등을 완료 증거로 삼지 않는다. */ }
    }
    if (!statusHeaders.has(key) || !state) return;
    if (pending.has(state)) yes = true;
    if (completed.has(state)) no = true;
    if (completionHeaders.has(key)) {
      if (["n", "no", "false", "0", "x", "미완료", "아니오"].includes(state)) yes = true;
      if (["y", "yes", "true", "1", "o", "완료", "예"].includes(state)) no = true;
    }
  });
  return yes && no ? "conflict" : yes ? "undelivered" : no ? "completed" : "unknown";
}

const extraColumns = [
  ...(["readyAt", "deliveredAt", "unitPrice", "orderTotal", "paymentMethod", "visits", "visitHistory"] as const)
    .map(key => ({ label: HISTORY_COLUMN_ALIASES[key][0]!, aliases: HISTORY_COLUMN_ALIASES[key] as readonly string[], key })),
  { label: "최초방문일", aliases: ["최초방문일", "최초접수일", "첫방문일", "첫접수일"], key: "firstVisit" },
];
const fields = [
  ...CUSTOMER_IMPORT_SLOTS.map((slot, i) => ({ label: slot.aliases[0], aliases: slot.aliases as readonly string[], key: String(i) })),
  ...extraColumns,
];

function automaticSheet(sheet: CustomerSource["sheets"][number]) {
  const header = sheet.table[0] ?? [];
  const normalized = header.map(normalize);
  const candidates = fields.map(field => normalized.flatMap((h, i) =>
    field.aliases.includes(h) ? [{ index: i, rank: field.aliases.indexOf(h) }] : []).sort((a, b) => a.rank - b.rank));
  const notes: string[][] = [], originalLines: number[] = [], originals: string[][] = [];
  const table = [fields.map(field => field.label)];
  sheet.table.slice(1).forEach((row, n) => {
    if (!row?.some(cell => cell?.trim())) return;
    const warnings: string[] = [], line = n + (sheet.headerLine ?? 1) + 1;
    const cells = candidates.map((list, column) => {
      const values = list.filter(c => row[c.index]?.trim());
      if (!values.length) return "";
      const top = values[0]!, sameRank = column < 2 ? values : values.filter(c => c.rank === top.rank);
      const comparable = (text: string) => {
        if (column === 1) { try { return importPhone(text); } catch { return text.trim(); } }
        return text.trim().normalize("NFC");
      };
      if (new Set(sameRank.map(c => comparable(row[c.index]!))).size > 1) {
        warnings.push(`${fields[column]!.label}: 같은 항목 후보의 값이 달라 이 항목은 건너뛰었습니다.`);
        return "";
      }
      let text = row[top.index]!.trim();
      if (column === 6 || fields[column]?.key === "visits") {
        const unit = column === 6 ? /^(\d[\d,]*)\s*(점|벌|개|켤레)$/ : /^(\d[\d,]*)\s*(회|건)$/;
        text = text.replace(unit, "$1");
      }
      const key = fields[column]!.key;
      if (["visits", "unitPrice", "orderTotal"].includes(key)) {
        const value = Number(text.replace(/[,₩원\s]/g, ""));
        const limit = key === "visits" ? 1000000 : key === "unitPrice" ? 10000000 : 100000000;
        if (!Number.isSafeInteger(value) || value < 0 || value > limit) {
          warnings.push(`${fields[column]!.label}: 숫자를 확인할 수 없어 이 항목만 건너뛰었습니다.`);
          return "";
        }
      }
      if (column === 4 || ["readyAt", "deliveredAt"].includes(key)) {
        try { importDate(text, sheet.date1904); }
        catch { warnings.push(`${fields[column]!.label}: 날짜 확인 불가 — 원문은 처리결과에 보존`); return ""; }
      }
      if (key === "visitHistory" && text.length > 2000) {
        warnings.push("방문이력: 길이 한도를 넘어 이 항목만 건너뛰고 원문을 보존했습니다.");
        return "";
      }
      return text;
    });
    // 세탁 건수는 품목 수량이 아니다. 최초 방문일 역시 최근 접수일의 대용값이 아니다.
    const reference = extraColumns.map((field, i) => {
      const raw = cells[10 + i];
      if (!raw || field.key === "visitHistory") return "";
      if (field.key === "firstVisit") {
        try { return `${field.label}: ${importDate(raw, sheet.date1904)?.slice(0, 10) ?? "확인 불가"}`; }
        catch { warnings.push("최초 방문일 확인 불가 — 원문은 처리결과에 보존"); return ""; }
      }
      return `${field.label}: ${raw}`;
    }).filter(Boolean).join(" / ");
    if (reference) {
      const next = `${cells[3] ? `${cells[3]}\n` : ""}[자동 인식 원본 참고·정산 제외] ${reference}`;
      if (next.length <= 2000) cells[3] = next;
      else warnings.push("추가 참고정보가 비고 한도를 넘어 원본·처리결과에 보존되었습니다.");
    }
    if (!cells.some(value => value?.trim())) cells[3] = "자동 인식 가능한 제목이 없습니다. 원본 제목·인코딩을 확인하세요.";
    table.push(cells); notes.push(warnings); originalLines.push(line); originals.push(row);
  });
  const rowWarnings = Object.fromEntries(originalLines.map((line, index) => [index + 2, sheet.rowWarnings?.[line] ?? []]));
  return { sheet: { name: sheet.name, table, date1904: sheet.date1904, headerLine: 1, rowWarnings }, notes, originalLines, originals };
}

/** 파일 전체를 하나의 실행 계획으로 만들어 시트 사이에도 기존 묶음·부분 실패 보호를 적용한다. */
export function automaticCustomerPreview(source: CustomerSource, customers: Customer[], onlySheet?: number) {
  const merged: ImportPreview = { rows: [], errors: [], issues: [], warnings: [], historyIssues: [], metadata: [], lines: [] };
  const origins: ImportOrigin[] = [], dispositions: Disposition[] = [];
  source.sheets.forEach((original, index) => {
    if (onlySheet !== undefined && index !== onlySheet) return;
    const prepared = automaticSheet(original);
    if (prepared.sheet.table.length < 2) return;
    const p = previewCustomerSource({ sheets: [prepared.sheet] }, customers, 0, undefined, true);
    p.rows.forEach((row, n) => {
      const disposition = undeliveredDisposition(original.table[0]!, prepared.originals[n]!, original.date1904);
      dispositions.push(disposition);
      const target = disposition === "undelivered" || disposition === "conflict";
      p.metadata[n]!.raw = prepared.originals[n]!;
      p.metadata[n]!.cardDisposition = target ? "undelivered" : "not-undelivered";
      if (disposition === "undelivered") p.metadata[n]!.sourceStatus = `미출고(미수거) · 원본: ${p.metadata[n]!.sourceStatus}`;
      if (disposition === "completed") p.metadata[n]!.sourceStatus = `완료 분류 · 원본: ${p.metadata[n]!.sourceStatus}`;
      if (disposition === "unknown" && !original.table[0]!.some((h, i) => statusHeaders.has(normalize(h)) && prepared.originals[n]![i]?.trim()))
        p.metadata[n]!.sourceStatus = "완료 기본 분류(원본 상태 없음·출고 대기 제외)";
      p.warnings[n]!.push(...prepared.notes[n]!);
      if (disposition !== "undelivered") {
        delete row.history;
        p.historyIssues[n] = disposition === "conflict"
          ? ["미출고·완료 또는 출고일 표시가 서로 충돌하여 카드만 보류했습니다."]
          : [];
      }
      if (row.history) { row.history.status = "ready"; row.history.sourceStatus = "미출고(미수거)"; }
      origins.push({ sheet: original.name, header: original.table[0]!, line: prepared.originalLines[n]! });
    });
    skipMissingCustomerIdentities(p);
    for (const key of ["rows", "issues", "warnings", "historyIssues", "metadata"] as const)
      (merged[key] as unknown[]).push(...p[key]);
    merged.lines.push(...prepared.originalLines);
  });
  if (!merged.rows.length) throw Error("읽을 수 있는 고객 행이 없습니다.");
  const phones = new Map<string, number[]>(), receipts = new Map<string, number[]>();
  merged.rows.forEach((row, i) => {
    if (merged.metadata[i]!.skipMissingIdentity) return;
    if (!merged.issues[i]!.length) phones.set(row.phone, [...(phones.get(row.phone) ?? []), i]);
    const meta = merged.metadata[i]!;
    const key = `${row.phone}|${meta.reference || meta.groupDate}`;
    receipts.set(key, [...(receipts.get(key) ?? []), i]);
  });
  for (const indices of phones.values()) if (new Set(indices.map(i => merged.rows[i]!.name)).size > 1)
    indices.forEach(i => merged.issues[i]!.push("여러 시트의 같은 전화번호에 서로 다른 이름 — 명부·카드 보류"));
  for (const indices of receipts.values()) {
    if (!indices.some(i => dispositions[i] === "undelivered")) continue;
    if (indices.some(i => dispositions[i] !== "undelivered")) {
      indices.filter(i => dispositions[i] === "undelivered").forEach(i => {
        delete merged.rows[i]!.history;
        merged.historyIssues[i]!.push("같은 접수 묶음의 미출고·완료·미확인 표시가 달라 카드만 보류했습니다.");
      });
    }
  }
  merged.errors = merged.issues.flatMap((errors, i) => merged.metadata[i]!.skipMissingIdentity ? [] : errors);
  return { preview: merged, origins };
}

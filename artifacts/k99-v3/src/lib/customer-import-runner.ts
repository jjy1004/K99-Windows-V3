import type { Customer, CustomerImportInput, CustomerImportRow, CustomerImportSummary } from "@workspace/api-client-react";
import type { previewCustomerSource } from "./customer-workbook";
import { customerProfileFingerprint } from "./customer-workbook";
import { importPhone } from "@workspace/k99-core/import-values";

export type ImportPreview = ReturnType<typeof previewCustomerSource>;
export type ImportResultRow = { roster: string; history: string; messages: string[] };
export type ImportProgress = { stage: string; done: number; total: number };
export type ImportReport = { created: number; updated: number; unchanged: number; ordersCreated: number; ordersSkipped: number; rows: ImportResultRow[] };
type Unit = { indices: number[]; rows: CustomerImportRow[] };
type Options = {
  requestId: string; updateExisting: boolean; includeHistory: boolean;
  submit: (data: CustomerImportInput) => Promise<CustomerImportSummary>;
  loadCustomers: () => Promise<Customer[]>;
  progress?: (progress: ImportProgress) => void;
};
const phoneKey = (phone: string) => { try { return importPhone(phone); } catch { return phone.replace(/\D/g, ""); } };
const receiptKey = (p: ImportPreview, i: number) => `${p.rows[i]!.phone}|${p.metadata[i]!.reference || p.metadata[i]!.groupDate}`;

/** 명부와 이력은 별도 요청으로 처리한다. 기존 서버의 트랜잭션·중복·충돌 보호를 우회하지 않는다. */
export async function runCustomerImport(preview: ImportPreview, selected: Set<number>, options: Options): Promise<ImportReport> {
  const report: ImportReport = { created: 0, updated: 0, unchanged: 0, ordersCreated: 0, ordersSkipped: 0,
    rows: preview.rows.map((_, i) => ({ roster: preview.metadata[i]!.skipMissingIdentity ? "건너뜀" : preview.issues[i]!.length ? "명부 보류" : selected.has(i) ? "처리 대기" : "미선택",
      history: preview.metadata[i]!.skipMissingIdentity ? "건너뜀" : preview.metadata[i]!.cardDisposition === "not-undelivered" ? "카드 대상 아님·명부만" : preview.metadata[i]!.hasDetails ? "이력 보류" : "추가 정보 없음",
      messages: preview.metadata[i]!.skipMissingIdentity ? ["이름 또는 전화번호 누락·미인식으로 등록하지 않고 건너뛰었습니다."] : [...preview.issues[i]!, ...preview.warnings[i]!, ...preview.historyIssues[i]!] })) };
  const byPhone = new Map<string, number[]>();
  preview.rows.forEach((row, i) => {
    if (!preview.metadata[i]!.skipMissingIdentity && selected.has(i) && !preview.issues[i]!.length) { const group = byPhone.get(row.phone); if (group) group.push(i); else byPhone.set(row.phone, [i]); }
  });
  const profiles: Unit[] = [...byPhone.values()].map(indices => {
    const first = preview.rows[indices[0]!]!;
    const notes = [...new Set(indices.map(i => preview.rows[i]!.note).filter(Boolean))].join("\n");
    const address = indices.map(i => preview.rows[i]!.address).find(Boolean) ?? "";
    if (notes.length > 2000) for (const i of indices) report.rows[i]!.messages.push("여러 원본 행의 참고내용은 2,000자를 넘어 첫 행만 저장했습니다. 전체는 처리결과에 보존합니다.");
    const { history: _history, ...profile } = first;
    return { indices, rows: [{ ...profile, address, note: notes.length <= 2000 ? notes : first.note }] };
  });
  let globalFailure = "";
  const failedProfiles = new Set<string>();
  const submitUnits = async (units: Unit[], kind: "명부" | "이력") => {
    let done = 0;
    const notify = () => options.progress?.({ stage: `${kind} 처리`, done, total: units.length });
    const failUnits = (part: Unit[], message: string) => {
      for (const unit of part) {
        if (kind === "명부") failedProfiles.add(unit.rows[0]!.phone);
        for (const i of unit.indices) {
          report.rows[i]![kind === "명부" ? "roster" : "history"] = `${kind} 보류·재확인`;
          report.rows[i]!.messages.push(message);
        }
      }
      done += part.length; notify();
    };
    const send = async (part: Unit[], key: string): Promise<void> => {
      if (globalFailure) { failUnits(part, globalFailure); return; }
      try {
        const result = await options.submit({ requestId: `${options.requestId}-${kind === "명부" ? "p" : "h"}-${key}`,
          updateExisting: kind === "명부" && options.updateExisting, rows: part.flatMap(u => u.rows) });
        if (kind === "명부") for (const key of ["created", "updated", "unchanged"] as const) report[key] += result[key];
        else { report.ordersCreated += result.ordersCreated ?? 0; report.ordersSkipped += result.ordersSkipped ?? 0; }
        for (const unit of part) for (const i of unit.indices)
          report.rows[i]![kind === "명부" ? "roster" : "history"] = kind === "명부"
            ? preview.rows[i]!.expectedId && !options.updateExisting ? "기존 고객 유지" : "명부 반영 완료"
            : "이력 반영·중복 보존 완료";
        done += part.length; notify();
      } catch (error) {
        const status = Number((error as { status?: number })?.status);
        const message = error instanceof Error ? error.message : "저장 응답을 확인하지 못했습니다.";
        if ([400, 409, 413, 422].includes(status) && part.length > 1) {
          const middle = Math.ceil(part.length / 2);
          await send(part.slice(0, middle), `${key}l`); await send(part.slice(middle), `${key}r`); return;
        }
        if (!Number.isFinite(status) || status === 0 || status === 401 || status === 403 || status === 429 || status >= 500)
          globalFailure = "인증·서버 연결 확인 필요: 응답 미확정 요청은 같은 미리보기에서 재시도하세요. 완료를 임의 판정하지 않았습니다.";
        failUnits(part, globalFailure || message);
      }
    };
    notify();
    const size = kind === "명부" ? 100 : 30;
    for (let i = 0; i < units.length; i += size) await send(units.slice(i, i + size), String(i));
  };
  await submitUnits(profiles, "명부");
  if (options.includeHistory && !globalFailure) {
    let current: Customer[] = [];
    try { current = await options.loadCustomers(); }
    catch { globalFailure = "명부는 처리했으나 최신 고객 연결을 확인하지 못해 이력만 보류했습니다."; }
    const customers = new Map<string, Customer[]>();
    for (const c of current) { const key = phoneKey(c.phone); customers.set(key, [...(customers.get(key) ?? []), c]); }
    const groups = new Map<string, number[]>();
    const unknownReceiptPhones = new Set<string>();
    preview.rows.forEach((row, i) => {
      if (!preview.metadata[i]!.skipMissingIdentity && preview.metadata[i]!.hasDetails && preview.metadata[i]!.cardDisposition !== "not-undelivered" && /^0\d{8,10}$/.test(row.phone)) {
        const key = receiptKey(preview, i), group = groups.get(key);
        if (group) group.push(i); else groups.set(key, [i]);
        if (!preview.metadata[i]!.reference && preview.metadata[i]!.groupDate === "확인 불가") unknownReceiptPhones.add(row.phone);
      }
    });
    const historyUnits: Unit[] = [];
    for (const indices of groups.values()) {
      if (!indices.some(i => selected.has(i))) continue;
      const first = preview.rows[indices[0]!]!, matches = customers.get(first.phone) ?? [], customer = matches[0];
      const reason = globalFailure || (failedProfiles.has(first.phone) ? "명부 저장을 확인하지 못해 이력만 보류" :
        !preview.metadata[indices[0]!]!.reference && unknownReceiptPhones.has(first.phone) ? "일부 원본 행의 접수번호·날짜 확인 불가 — 해당 고객의 번호 없는 이력은 묶음을 추정하지 않고 보류" :
        indices.length > 200 ? "한 접수 200품목 초과 — 묶음을 임의 분리하지 않고 보류" :
        indices.some(i => !selected.has(i) || !preview.rows[i]!.history || preview.historyIssues[i]!.length)
          ? "같은 접수 묶음의 일부 행이 미선택·불완전하여 이력 묶음 전체 보류" :
        matches.length !== 1 || !customer || customer.name !== first.name ? "기존 고객 이름·번호 연결 확인 불가 — 이력 보류" : "");
      if (reason) { for (const i of indices) report.rows[i]!.messages.push(reason); continue; }
      historyUnits.push({ indices, rows: indices.map(i => ({ ...preview.rows[i]!, name: customer!.name, phone: phoneKey(customer!.phone),
        address: customer!.address ?? "", note: customer!.note, expectedId: customer!.id, expectedProfile: customerProfileFingerprint(customer!) })) });
    }
    await submitUnits(historyUnits, "이력");
  }
  if (globalFailure) for (const row of report.rows) if (row.history === "이력 보류") row.messages.push(globalFailure);
  options.progress?.({ stage: "전체 처리 완료", done: preview.rows.length, total: preview.rows.length });
  return report;
}

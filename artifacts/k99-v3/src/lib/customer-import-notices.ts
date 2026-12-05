import type { ImportPreview, ImportReport } from "./customer-import-runner";
import type { ImportOrigin } from "./customer-auto-import";

export interface CustomerImportNotice { key: string; location: string; message: string }
export function isCustomerImportApplied(roster?: string) {
  return roster === "명부 반영 완료" || roster === "기존 고객 유지";
}
export function customerImportSummary(report: ImportReport) {
  return `등록 결과 · 신규 ${report.created}명 · 기존 유지 ${report.unchanged}명`
    + (report.updated ? ` · 정보 변경 ${report.updated}명` : "")
    + ` · 미출고 카드 ${report.ordersCreated}건`;
}
const oneLine = (value: string) => value.replace(/\s+/g, " ").replace(/^\d+행:\s*/, "").trim();
function rosterReason(text: string, missing: boolean, roster?: string) {
  if (missing) return "이름 또는 전화번호가 불명확하여 명부에 등록되지 않았습니다.";
  if (/서로 다른 이름|이름이 다|이름 불일치/.test(text))
    return "같은 전화번호에 서로 다른 이름이 있어 안전을 위해 등록되지 않았습니다.";
  if (/기존 명부.*중복|중복 번호/.test(text))
    return "기존 명부에 같은 전화번호가 여러 번 있어 안전을 위해 등록되지 않았습니다.";
  if (/인증|서버|연결|응답|미확정/.test(text) || /재확인|처리 대기/.test(roster || ""))
    return "저장 결과를 확인하지 못했습니다. 로그인과 연결 상태를 확인해 주세요.";
  if (/미선택/.test(roster || "")) return "등록 대상으로 선택하지 않아 명부에 등록되지 않았습니다.";
  if (/이름|전화번호|연락처/.test(text))
    return "이름 또는 전화번호가 불명확하여 명부에 등록되지 않았습니다.";
  if (/따옴표|구분/.test(text)) return "파일의 열 구분을 확인할 수 없어 명부에 등록되지 않았습니다.";
  if (/변경|충돌|수정/.test(text)) return "기존 고객 정보와 차이가 있어 안전을 위해 등록을 보류했습니다.";
  return "고객 정보를 확인할 수 없어 명부 등록을 보류했습니다.";
}
function historyReason(text: string, applied: boolean) {
  const prefix = applied ? "명부는 반영했으며, " : "명부는 등록할 수 있으나, ";
  if (/충돌|서로.*달|표시가 달/.test(text)) return prefix + "출고 상태가 서로 달라 출고 대기 카드는 보류했습니다.";
  if (/인증|서버|연결|응답|미확정/.test(text)) return prefix + "접수 저장을 확인하지 못해 출고 대기 카드는 보류했습니다.";
  const fields = [
    [/날짜|접수일|방문일|완성일/, "날짜"], [/품목/, "품목"], [/수량/, "수량"],
    [/금액|세탁비|단가/, "금액"], [/접수번호/, "접수번호"],
  ] as const;
  const names = fields.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
  return prefix + (names.length ? `${names.join("·")} 확인이 어려워 ` : "접수 정보가 부족해 ") + "출고 대기 카드는 보류했습니다.";
}
/** 결과 표시만 정리한다. 가져오기 대상·저장·중복 판단에는 사용하지 않는다. */
export function customerImportNotices(preview: ImportPreview, report: ImportReport | null,
  origins: ImportOrigin[], fileNotices: string[] = []): CustomerImportNotice[] {
  const notices: CustomerImportNotice[] = [];
  const multipleSheets = new Set(origins.map(origin => origin.sheet)).size > 1;
  const relevant = (text: string) => !text.startsWith("같은 고객의 명부는 한 번만 등록하고 원본 행은 유지합니다.");
  preview.rows.forEach((_, index) => {
    const row = report?.rows[index], meta = preview.metadata[index]!;
    const issues = preview.issues[index] || [], warnings = (preview.warnings[index] || []).filter(relevant);
    const historyIssues = preview.historyIssues[index] || [];
    const resultMessages = (row?.messages || []).filter(relevant);
    const applied = isCustomerImportApplied(row?.roster);
    const blocked = row ? !applied : !!meta.skipMissingIdentity || issues.length > 0;
    const held = row ? /보류|재확인|미확정/.test(row.history) : historyIssues.length > 0;
    const messages = [...issues, ...warnings, ...historyIssues, ...resultMessages];
    if (!blocked && !held && !warnings.length && !resultMessages.length) return;
    let message: string;
    if (blocked) message = rosterReason(messages.join(" / "), !!meta.skipMissingIdentity, row?.roster);
    else if (held) message = historyReason([...historyIssues, ...resultMessages].join(" / "), applied);
    else {
      const text = messages.join(" / ");
      const prefix = applied ? "명부는 반영했으며, " : "명부 등록 시 ";
      message = /주소.*초과/.test(text) ? prefix + "주소가 너무 길어 주소만 제외했습니다."
        : /비고.*초과|2,000자|2000자/.test(text) ? prefix + "메모가 너무 길어 일부 내용만 반영했습니다."
          : /날짜|방문일|접수일/.test(text) ? prefix + "일부 날짜는 확인할 수 없어 제외했습니다."
            : prefix + "일부 참고 정보는 확인이 필요합니다.";
    }
    const sheet = origins[index]?.sheet;
    notices.push({ key: `row-${index}`, location: `${sheet && multipleSheets ? `${sheet} · ` : ""}${preview.lines[index]}행`, message });
  });
  const rowErrors = new Set(preview.issues.flat());
  for (const text of [...new Set([...preview.errors.filter(error => !rowErrors.has(error)), ...fileNotices])]) {
    notices.push({ key: `file-${notices.length}`, location: "파일 안내", message: oneLine(text) });
  }
  return notices;
}

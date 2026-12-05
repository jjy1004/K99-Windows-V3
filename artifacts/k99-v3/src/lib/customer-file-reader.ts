import { importPhone } from "@workspace/k99-core/import-values";
import { customerColumns, CUSTOMER_IMPORT_SLOTS, normalizeImportHeader } from "./customer-import-columns";

export type CustomerSource = {
  notices?: string[];
  sheets: { name: string; table: string[][]; headerLine?: number; date1904?: boolean; rowWarnings?: Record<number, string[]> }[];
};
export const CUSTOMER_FILE_ACCEPT = ".xlsx,.xls,.xlsm,.xlsb,.xltx,.xltm,.xlt,.ods,.fods,.xml,.html,.htm,.slk,.sylk,.dif,.csv,.tsv,.txt";
export function parseCsv(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [], row: string[] = [];
  let value = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else if (quoted || !value) quoted = !quoted;
      else value += c;
    } else if (!quoted && (c === delimiter || c === "\n" || c === "\r")) {
      row.push(value); value = "";
      if (c !== delimiter) { if (c === "\r" && text[i + 1] === "\n") i++; rows.push(row.splice(0)); }
    } else value += c;
  }
  if (quoted) throw Error("CSV 따옴표가 닫히지 않았습니다.");
  if (value || row.length) { row.push(value); rows.push(row); }
  return rows;
}
function delimited(text: string) {
  const sample = text.split(/\r\n|\n|\r/).slice(0, 25).join("\n");
  const scores = [",", "\t", ";"].map(delimiter => {
    let rows: string[][] = [];
    try { rows = parseCsv(sample, delimiter); } catch { rows = sample.split("\n").map(line => line.split(delimiter)); }
    const useful = rows.filter(row => row.length > 1);
    return { delimiter, score: useful.length + Math.max(0, ...rows.map(row => customerColumns(row).filter(c => c >= 0).length * 20)) };
  });
  const delimiter = scores.sort((a, b) => b.score - a.score)[0]!.delimiter;
  const rowWarnings: Record<number, string[]> = {};
  try { return { table: parseCsv(text, delimiter), rowWarnings }; }
  catch {
    const table = text.split(/\r\n|\n|\r/).map((line, index) => {
      try { return parseCsv(line, delimiter)[0] ?? []; }
      catch { rowWarnings[index + 1] = ["따옴표가 닫히지 않아 해당 행은 명부 보류했습니다."]; return line.split(delimiter); }
    });
    return { table, rowWarnings };
  }
}
function prepareSheet(sheet: CustomerSource["sheets"][number], notices: string[]) {
  let best = -1, score = 0;
  sheet.table.slice(0, 30).forEach((row, index) => {
    const cols = customerColumns(row ?? []);
    const core = [0, 1].map(i => (row ?? []).some(h => CUSTOMER_IMPORT_SLOTS[i]!.aliases.some(alias => alias === normalizeImportHeader(h))));
    const n = cols.filter(c => c >= 0).length + (core[0] ? 10 : 0) + (core[1] ? 10 : 0);
    if (n > score) { score = n; best = index; }
  });
  if (best >= 0 && score >= 10) {
    sheet.headerLine = best + 1;
    sheet.table = sheet.table.slice(best);
  } else {
    const first = sheet.table.findIndex(row => row?.some(v => v?.trim()));
    const data = sheet.table.slice(Math.max(first, 0));
    const width = data.reduce((n, row) => Math.max(n, row?.length ?? 0), 0);
    const header = Array.from({ length: width }, (_, i) => `${i + 1}열`);
    const sample = data.filter(Boolean).slice(0, 20);
    const phones = header.map((_, i) => sample.filter(row => { try { importPhone(row[i]); return true; } catch { return false; } }).length);
    const phone = phones.indexOf(Math.max(0, ...phones));
    const threshold = Math.max(1, Math.ceil(sample.length * 0.6));
    if (phones[phone]! >= threshold && phones.filter(n => n >= threshold).length === 1) {
      header[phone] = "전화번호";
      const names = header.map((_, i) => i === phone ? -1 : sample.filter(row => /^[가-힣a-zA-Z][가-힣a-zA-Z\s·]{0,29}$/.test(row[i]?.trim() ?? "")).length);
      const name = names.indexOf(Math.max(...names));
      if (names[name]! >= threshold && names.filter(n => n === names[name]).length === 1) header[name] = "이름";
    }
    sheet.headerLine = Math.max(first, 0);
    sheet.table = [header, ...data];
    notices.push(`${sheet.name}: 명확한 제목이 없어 값으로 이름·전화번호 후보를 인식했습니다. 불확실한 행은 보류하므로 원본 포함 처리결과를 확인하세요.`);
  }
  const width = sheet.table.reduce((n, row) => Math.max(n, row?.length ?? 0), 0);
  sheet.table[0] = Array.from({ length: width }, (_, i) => (sheet.table[0]?.[i] ?? "").replace(/^\uFEFF/, "").trim() || `${i + 1}열`);
}
export async function readCustomerSource(file: File): Promise<CustomerSource> {
  if (file.size > 10 * 1024 * 1024) throw Error("안전한 읽기를 위해 10MB 이하 파일로 나누어 가져오세요.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const notices: string[] = [];
  let sheets: CustomerSource["sheets"];
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    let text: string;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes);
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = new TextDecoder("utf-16be").decode(bytes);
    else {
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch {
        try { text = new TextDecoder("euc-kr", { fatal: true }).decode(bytes); }
        catch { throw Error("문자 인코딩을 확인할 수 없습니다. UTF-8 CSV로 다시 저장해 주세요."); }
        notices.push("CP949/EUC-KR 계열 문자로 읽었습니다. 처리결과에서 이름을 확인하세요.");
      }
    }
    sheets = [{ name: file.name, ...delimited(text.replace(/^\uFEFF/, "")) }];
  } else if (/\.(xlsx|xls|xlsm|xlsb|xltx|xltm|xlt|ods|fods|xml|html|htm|slk|sylk|dif)$/i.test(file.name)) {
    const XLSX = await import("@e965/xlsx");
    let wb: ReturnType<typeof XLSX.read>;
    try { wb = XLSX.read(bytes, { type: "array", raw: true, cellDates: false, cellFormula: true, cellHTML: false, bookVBA: false }); }
    catch { throw Error("엑셀 파일을 읽지 못했습니다. 손상·암호화 여부를 확인하거나 XLSX·CSV로 다시 저장해 주세요."); }
    sheets = [];
    for (const name of wb.SheetNames) {
      try {
        const ws = wb.Sheets[name]!, table: string[][] = [], rowWarnings: Record<number, string[]> = {};
        for (const address of Object.keys(ws)) {
          if (!/^[A-Z]+\d+$/.test(address)) continue;
          const { r, c } = XLSX.utils.decode_cell(address), cell = ws[address]!;
          const row = table[r] ??= [];
          if (cell.f || cell.t === "e") {
            row[c] = "";
            (rowWarnings[r + 1] ??= []).push(`${c + 1}열 수식·오류 셀은 실행하지 않고 건너뛰었습니다.`);
          } else row[c] = cell.v === undefined || cell.v === null ? "" : String(cell.v);
        }
        sheets.push({ name, table, rowWarnings, date1904: wb.Workbook?.WBProps?.date1904 === true });
      } catch { notices.push(`${name}: 읽을 수 없는 시트는 건너뛰었습니다.`); }
    }
  } else throw Error("CSV·TSV·TXT·XLSX·XLS·XLSM·XLSB·ODS 파일을 선택하세요. 손상·암호화 파일은 원본에서 다시 저장하세요.");
  for (const sheet of sheets) prepareSheet(sheet, notices);
  sheets = sheets.filter(sheet => sheet.table.length > 1);
  if (!sheets.length) throw Error("읽을 수 있는 고객 행이 없습니다. 암호·손상 여부와 원본을 확인하세요.");
  return { sheets, notices };
}

import type { AccessImportRow } from "@workspace/api-client-react";

export const ROSTER_HEADERS = ["이름", "휴대폰번호", "비밀번호", "구분", "매장명"] as const;

type Field = "name" | "phone" | "password" | "role" | "storeName";
const ALIASES: Record<Field, string[]> = {
  name: ["이름", "성명", "회원이름", "회원명", "name"],
  phone: ["휴대폰번호", "휴대폰", "전화번호", "phone", "mobile"],
  password: ["비밀번호", "비번", "암호", "password"],
  role: ["구분", "역할", "role"],
  storeName: ["매장명", "매장", "storename", "store"],
};

function norm(h: string) {
  return h.replace(/^\uFEFF/, "").replace(/\s+/g, "").toLowerCase();
}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (quoted) throw new Error("CSV 따옴표가 닫히지 않았습니다.");
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

async function readXlsx(file: File): Promise<string[][][]> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  if (!wb.worksheets.length) throw new Error("엑셀 파일에 시트가 없습니다.");
  return wb.worksheets.map((ws) => {
    if (ws.actualRowCount > 2001) throw new Error("한 번에 최대 2,000명까지 가져올 수 있습니다.");
    const out: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const vals: string[] = [];
      for (let c = 1; c <= Math.min(ws.columnCount, 256); c++) vals.push(r.getCell(c).text ?? "");
      if (vals.some((v) => v.trim() !== "")) out.push(vals);
    });
    return out;
  }).filter((table) => table.length);
}

function mapRole(v: string, line: number): AccessImportRow["role"] {
  const t = v.trim().toLowerCase();
  if (t === "정회원" || t === "일반회원" || t === "회원" || t === "member") return "member";
  if (t === "관리자" || t.replace(/\s+/g, "") === "총괄관리자" || t === "admin") return "admin";
  throw new Error(`${line}번째 줄 구분을 확인해 주세요. 정회원 또는 관리자로 적어 주세요.`);
}

export function rosterPhone(value: string, line: number): string {
  const normalize = (v: string) => {
    let p = v.replace(/\D/g, "");
    if (p.startsWith("82")) p = "0" + p.slice(2);
    if (/^10\d{8}$/.test(p)) p = "0" + p;
    return p;
  };
  const direct = normalize(value);
  if (/^0\d{8,10}$/.test(direct)) return direct;
  // 승인한 명단 기준: 휴대폰 우선, 여러 휴대폰이면 앞에 적힌 번호.
  const mobile = value.match(/(?<!\d)(?:\+?82[- .]?)?0?1[016789][- .]?\d{3,4}[- .]?\d{4}(?!\d)/)?.[0];
  const preferred = mobile ? normalize(mobile) : "";
  if (/^0\d{8,10}$/.test(preferred)) return preferred;
  throw new Error(`${line}번째 줄의 로그인 전화번호를 확인해 주세요.`);
}

export async function parseRosterFile(file: File): Promise<AccessImportRow[]> {
  if (file.size > 5 * 1024 * 1024) throw new Error("명단 파일은 5MB 이하로 선택해 주세요.");
  const lower = file.name.toLowerCase();
  let tables: string[][][];
  if (lower.endsWith(".xlsx")) tables = await readXlsx(file);
  else if (lower.endsWith(".csv")) tables = [parseCsv(await file.text())];
  else throw new Error("XLSX 또는 CSV 파일만 가져올 수 있습니다.");
  const rows = tables.flatMap(parseRosterTable);
  if (!rows.length) throw new Error("머리글 아래에 명단이 없습니다.");
  if (rows.length > 2000) throw new Error("한 번에 최대 2,000명까지 가져올 수 있습니다.");
  const seen = new Set<string>();
  rows.forEach((row, n) => {
    if (seen.has(row.phone)) throw new Error(`${n + 2}번째 명단의 로그인 전화번호가 중복됩니다.`);
    seen.add(row.phone);
  });
  return rows;
}

function parseRosterTable(table: string[][]): AccessImportRow[] {
  if (table.length < 2) throw new Error("머리글 아래에 명단이 없습니다.");
  if (table.length > 2001) throw new Error("한 번에 최대 2,000명까지 가져올 수 있습니다.");
  const head = table[0].map(norm);
  const idx = {} as Record<Field, number>;
  (Object.keys(ALIASES) as Field[]).forEach((f) => {
    const i = head.findIndex((h) => ALIASES[f].includes(h));
    if (i < 0 && f !== "storeName") throw new Error(`필수 머리글 "${ALIASES[f][0]}"이 없습니다.`);
    idx[f] = i;
  });
  return table.slice(1).map((r, n) => {
    const line = n + 2;
    const cell = (f: Field) => r[idx[f]] ?? "";
    const row: AccessImportRow = {
      name: cell("name").trim(),
      phone: rosterPhone(cell("phone"), line),
      storeName: cell("storeName").trim(),
      role: mapRole(cell("role"), line),
    };
    const pw = cell("password");
    if (pw !== "") row.password = pw; // 원본 그대로, trim 하지 않음
    return row;
  });
}

export function safeCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /^(?:\s*[=+\-@]|[\t\r\n])/.test(s) ? `'${s}` : s;
}

function csvText(headers: string[], rows: string[][]) {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "\uFEFF" + [headers, ...rows].map((r) => r.map((v) => esc(safeCell(v))).join(",")).join("\r\n");
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function saveTable(baseName: string, headers: string[], rows: string[][], format: "xlsx" | "csv") {
  const name = baseName.replace(/\.(xlsx|csv)$/i, "") + "." + format;
  if (format === "csv") {
    download(new Blob([csvText(headers, rows)], { type: "text/csv;charset=utf-8" }), name);
    return;
  }
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("명단");
  ws.addRow(headers.map(safeCell));
  rows.forEach((r) => ws.addRow(r.map(safeCell)));
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => { c.width = 18; c.numFmt = "@"; });
  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), name);
}

export function downloadRosterTemplate(format: "xlsx" | "csv", kind: "admin" | "member") {
  return saveTable(kind === "admin" ? "K99_최초관리자_양식" : "K99_회원명단_양식", [...ROSTER_HEADERS], [], format);
}

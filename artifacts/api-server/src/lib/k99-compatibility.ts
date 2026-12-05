import { DatabaseSync } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataRoot } from "./k99-store";
import { fail } from "./k99-types";

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
export function inspectDatabase(filename: string, base64: string) {
  if (!/\.(sqlite3?|db)$/i.test(filename)) throw fail("SQLite DB 사본(.db, .sqlite, .sqlite3)을 선택해 주세요.");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > 32 * 1024 * 1024 || bytes.length < 100 ||
      bytes.subarray(0, 16).toString() !== "SQLite format 3\0") throw fail("32MB 이하의 올바른 SQLite 사본이 필요합니다.");
  const copy = path.join(dataRoot, `inspect-${randomUUID()}.sqlite`);
  const before = createHash("sha256").update(bytes).digest("hex");
  fs.writeFileSync(copy, bytes, { flag: "wx", mode: 0o600 });
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(copy, { readOnly: true, enableDoubleQuotedStringLiterals: false });
    db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;");
    if (db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw fail("무결성 검사에 실패했습니다. 원본 DB는 변경하지 않았습니다.");
    const tableRows = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 201").all();
    if (tableRows.length > 200) throw fail("테이블 수가 너무 많아 자동 검사를 중단했습니다.");
    const tables = tableRows.map(row => {
      const name = String(row.name);
      if (/CREATE\s+VIRTUAL/i.test(String(row.sql))) return { name, rows: 0, columns: ["가상 테이블 검사 제외"] };
      const columns = db!.prepare(`PRAGMA table_info(${quote(name)})`).all().map(c => String(c.name));
      const rows = Number(db!.prepare(`SELECT COUNT(*) AS n FROM ${quote(name)}`).get()!.n);
      return { name, rows, columns };
    });
    const version = Number(db.prepare("PRAGMA user_version").get()!.user_version);
    const base = ["state", "metadata", "orders"].every(name => tables.some(t => t.name === name));
    const after = createHash("sha256").update(fs.readFileSync(copy)).digest("hex");
    return {
      status: base ? "structure-found" : "schema-review-required",
      message: base
        ? "V2 기본 테이블을 확인했습니다. 고객·정액권·매출 JSON 및 전체 업무 규칙의 대조 전에는 쓰기를 허용하지 않습니다. 원본·업로드 사본 변경 없음."
        : "V2 기준 구조와 추가 대조가 필요합니다. 쓰기와 자동 변환을 하지 않았습니다. 원본 데이터 변경 없음.",
      tables, originalUnchanged: before === after, writeEnabled: false, version,
    };
  } finally {
    db?.close();
    fs.rmSync(copy, { force: true });
  }
}

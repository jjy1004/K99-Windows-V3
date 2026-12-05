import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";

/**
 * A strict reader for the verified V2 base tables.
 * It never guesses customer/voucher JSON shapes and cannot enable shop writes.
 */
export function openV2Reader(filename) {
  if (!existsSync(filename)) throw new Error("기존 DB가 없습니다. 빈 DB를 자동 생성하지 않습니다.");
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;");
    if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok") throw new Error("DB 무결성 검사 실패");
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
    if (!["state", "metadata", "orders"].every(n => names.includes(n))) throw new Error("V2 기본 테이블 대조가 필요합니다.");
    return {
      writeEnabled: false,
      readState(key) { return db.prepare("SELECT value FROM state WHERE key=?").get(key)?.value ?? null; },
      readMetadata(key) { return db.prepare("SELECT value FROM metadata WHERE key=?").get(key)?.value ?? null; },
      readOrderRaw(id) { return db.prepare("SELECT body FROM orders WHERE id=?").get(id)?.body ?? null; },
      listOrderIds() { return db.prepare("SELECT id FROM orders").all().map(row => row.id); },
      close() { db.close(); },
    };
  } catch (error) { db.close(); throw error; }
}

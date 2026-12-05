import assert from "node:assert/strict";
import express, { type ErrorRequestHandler } from "express";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import type { Customer, Order } from "@workspace/api-client-react";
import { appendLookupNote, intakeLookup, lookupNoteEntry } from "../../artifacts/k99-v3/src/lib/intake-lookup";
import router from "../../artifacts/api-server/src/routes/k99";
import { readState, dataRoot, closeTestDatabase } from "../../artifacts/api-server/src/lib/k99-store";

if (process.env.NODE_ENV !== "test" || !process.env.K99_TEST_DATA_DIR) throw Error("격리된 시험 DB에서만 실행하세요.");
const customers = [
  { id: "a", name: "김하나", phone: "010-1234-5678", note: "기존 고객 기록" },
  { id: "b", name: "김하나", phone: "010-8765-4321", note: "" },
] as Customer[];
const orders = [{ id: "o", number: "2026-검증001", customerId: "a", customerName: "김하나",
  customerPhone: "010-1234-5678", createdAt: "2026-12-02T00:00:00Z", items: [{ name: "울 코트" }] }] as Order[];
assert.equal(intakeLookup(customers, orders, " ").customers.length, 0);
assert.equal(intakeLookup(customers, orders, "김하나").customers.length, 2, "동명이인 유지");
assert.equal(intakeLookup(customers, orders, "김하나".normalize("NFD")).customers.length, 2);
assert.equal(intakeLookup(customers, orders, "5678").customers[0]!.id, "a");
assert.equal(intakeLookup(customers, orders, "010-1234-5678").orders[0]!.id, "o");
assert.equal(intakeLookup(customers, orders, "567").customers.length, 0, "전화 뒷자리 최소4자리");
assert.equal(intakeLookup(customers, orders, "2026-검증001").orders.length, 1);
assert.equal(intakeLookup(customers, orders, "코트").orders.length, 1);
assert.equal(intakeLookup(customers, orders, "없는검색어").orders.length, 0);
const first = lookupNoteEntry(" 새 특이사항\n줄바꿈 보존 ", orders[0]!.number, new Date("2026-12-02T00:00:00.123Z"));
assert.ok(first.includes("2026-12-02 09:00:00"));
assert.ok(first.includes("접수 2026-검증001"));
assert.ok(first.endsWith("새 특이사항\n줄바꿈 보존"));
assert.throws(() => lookupNoteEntry("  "));
const accumulated = appendLookupNote(customers[0]!.note, first);
assert.ok(accumulated.startsWith("기존 고객 기록\n\n"));
assert.equal(appendLookupNote(accumulated, first), accumulated, "동일 응답 유실 재시도 중복 방지");
assert.throws(() => appendLookupNote("원".repeat(1990), first), "한도 초과 시 기존 내용 보존");
assert.equal(customers[0]!.note, "기존 고객 기록");
const second = lookupNoteEntry("두 번째 추가", undefined, new Date("2026-12-02T00:00:01Z"));
assert.ok(appendLookupNote(accumulated, second).includes(first));

const app = express();
app.use(express.json()); app.use("/api", router);
app.use(((e, _req, res, _next) => res.status(e.status ?? 500).json({ error: e.message })) as ErrorRequestHandler);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const addr = server.address();
assert.ok(addr && typeof addr !== "string");
const origin = `http://127.0.0.1:${addr.port}/api`;
const baseline = structuredClone(readState());
const target = baseline.customers[0]!;
assert.ok(target && target.note.length < 1000);
const db = new DatabaseSync(path.join(dataRoot, "preview.sqlite"), { readOnly: true });
const schema = JSON.stringify(db.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all());
try {
  const payload = { note: appendLookupNote(target.note, first) };
  const res = await fetch(`${origin}/customers/${target.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  assert.equal(res.status, 200);
  let after = structuredClone(readState());
  assert.equal(after.customers.find(c => c.id === target.id)!.note, payload.note);
  after.customers.find(c => c.id === target.id)!.note = target.note;
  assert.deepEqual(after, baseline, "특이사항 외 고객정보·접수·결제·정액권·설정·사진 전체 동일");
  const fresh = await (await fetch(`${origin}/workspace`)).json() as { customers: Customer[] };
  const next = appendLookupNote(fresh.customers.find(c => c.id === target.id)!.note, second);
  const again = await fetch(`${origin}/customers/${target.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: next }) });
  assert.equal(again.status, 200);
  assert.ok(readState().customers.find(c => c.id === target.id)!.note.includes(first));
  assert.ok(readState().customers.find(c => c.id === target.id)!.note.includes(second));
  const bad = await fetch(`${origin}/customers/${target.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: "가".repeat(2001) }) });
  assert.equal(bad.status, 400);
  assert.equal(readState().customers.find(c => c.id === target.id)!.note, next);
  assert.equal(JSON.stringify(db.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all()), schema);
  console.info("통과: 통합 조회 기준·동명이인·키워드·누적/재시도/길이 제한·실제 기존 API 저장/재조회·다른 데이터/DB 스키마 보존");
} finally {
  await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
  db.close(); closeTestDatabase();
}

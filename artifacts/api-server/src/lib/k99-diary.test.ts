import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { LaundryDiaryFiles } from "./k99-diary-files";

const root = path.resolve("generated-artifacts/diary-check", randomUUID());
const locations = { storagePath: path.join(root, "diary"), backupPath: path.join(root, "backup"), mode: "preview" as const };
fs.mkdirSync(root, { recursive: true });
const sentinel = path.join(root, "기존V2일기.json");
fs.writeFileSync(sentinel, '{"기존기록":"보존"}', { flag: "wx" });
const store = new LaundryDiaryFiles(locations);
const input = { requestId: randomUUID(), date: "2026-12-02", title: "실크 얼룩 관리", body: "직접 입력한 작업 일기\n수식 같은 본문 =1+1도 원문 보존", keywords: ["실크", "얼룩", "저온"] };
assert.equal(store.list().count, 0);
assert.ok(!fs.existsSync(locations.storagePath), "조회만으로 폴더 생성 금지");
for (const bad of [
  { ...input, keywords: ["실크", "얼룩"] },
  { ...input, keywords: ["실크", "실크 ", "얼룩"] },
  { ...input, keywords: ["Silk", "SILK", "얼룩"] },
  { ...input, date: "2026-02-29" }, { ...input, date: "2026-02-31" },
  { ...input, title: "  " }, { ...input, body: " " }, { ...input, requestId: "../다른파일" },
]) assert.throws(() => store.save(bad));
const record = store.save(input);
assert.deepEqual(store.get(record.id), record);
assert.deepEqual(store.save(input), record, "재시도는 생성시각과 내용 보존");
assert.equal(store.list().count, 1);
assert.equal(store.list({ q: "실크", field: "title" }).count, 1);
assert.equal(store.list({ q: "저온", field: "keyword" }).count, 1);
assert.equal(store.list({ q: "직접 입력", field: "all" }).count, 0, "본문은 검색 범위 제외");
assert.equal(store.list({ q: "실크", field: "keyword" }).entries[0]!.id, record.id);
assert.equal(store.list({ q: "없는 제목" }).count, 0);
assert.ok(!("body" in store.list().entries[0]!));
assert.throws(() => store.save({ ...input, title: "덮어쓰기 금지" }));
const file = path.join(locations.storagePath, record.id, "entry.json"), backup = path.join(locations.backupPath, record.id, "entry.json");
assert.deepEqual(fs.readFileSync(file), fs.readFileSync(backup));
assert.deepEqual(store.education({ q: "실크" }).entries, [record]);
assert.equal(store.education({ q: "없는제목" }).entries.length, 0);
const blocked = path.join(root, "막힌백업경로");
fs.writeFileSync(blocked, "기존 파일 유지");
const second = { ...input, requestId: randomUUID(), title: "백업 재시도" };
const failStore = new LaundryDiaryFiles({ ...locations, backupPath: blocked });
assert.throws(() => failStore.save(second));
assert.equal(failStore.get(second.requestId).title, second.title, "백업 실패 후 저장 원본 보존");
assert.equal(fs.readFileSync(blocked, "utf8"), "기존 파일 유지");
const recovered = store.save(second);
assert.equal(recovered.id, second.requestId);
assert.equal(store.list().count, 2);
fs.writeFileSync(backup, "손상된 백업");
assert.throws(() => store.save(input), "기존 백업을 자동 교체하지 않음");
assert.equal(fs.readFileSync(backup, "utf8"), "손상된 백업");
assert.deepEqual(store.get(record.id), record, "백업 이상 시에도 원본 보존");
assert.equal(fs.readFileSync(sentinel, "utf8"), '{"기존기록":"보존"}');
assert.throws(() => store.get("../다른파일"));
const pendingId = randomUUID();
fs.mkdirSync(path.join(locations.storagePath, pendingId));
fs.writeFileSync(path.join(locations.storagePath, pendingId, "entry.json.pending"), "중단된 일기");
assert.throws(() => store.list(), "중단된 기록을 빈 목록으로 숨기지 않음");
assert.equal(fs.readFileSync(path.join(locations.storagePath, pendingId, "entry.json.pending"), "utf8"), "중단된 일기");
console.info("통과: 최소3개·중복키워드·날짜·검색·전체조회·교육자료·중복저장·백업실패 재시도·원본/V2파일 보존·경로차단");

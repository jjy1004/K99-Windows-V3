const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { execFileSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { backupBeforeFirstRun, markFirstRunDone } = require("./pre-update-backup.cjs");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "k99-pre-update-"));
try {
  assert.equal(backupBeforeFirstRun(root, "3.2.29").skipped, "no-database");
  const dir = path.join(root, "local-data", "k99-v3-preview"), source = path.join(dir, "preview.sqlite");
  fs.mkdirSync(dir, { recursive: true });
  // 닫지 않고 끝낸 프로세스로 강제 종료 뒤 WAL만 남은 상태를 만든다.
  execFileSync(process.execPath, ["-e", `const{DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1]);d.exec("PRAGMA journal_mode=WAL;PRAGMA wal_autocheckpoint=0;CREATE TABLE t(v TEXT);INSERT INTO t VALUES('wal에만 있는 접수')");process.kill(process.pid,"SIGKILL")`, source], { stdio: "ignore" });
} catch (error) { if (error.signal !== "SIGKILL") { fs.rmSync(root, { recursive: true, force: true }); throw error; } }
try {
  const source = path.join(root, "local-data", "k99-v3-preview", "preview.sqlite");
  assert.ok(fs.statSync(source + "-wal").size > 0, "WAL 상태 준비 실패");
  const first = backupBeforeFirstRun(root, "3.2.29", new Date("2026-12-25T00:00:00Z"));
  const read = file => { const db = new DatabaseSync(file, { readOnly: true }); try { return db.prepare("SELECT v FROM t").all().map(r => r.v); } finally { db.close(); } };
  assert.deepEqual(read(first.file), ["wal에만 있는 접수"]);
  assert.deepEqual(read(source), ["wal에만 있는 접수"]);
  // 준비를 마치기 전에 실패했다면 다음 시작 때 새 사본을 만들고 이전 사본은 그대로 둔다.
  const second = backupBeforeFirstRun(root, "3.2.29", new Date("2026-12-26T00:00:00Z"));
  assert.notEqual(second.file, first.file); assert.ok(fs.existsSync(first.file));
  markFirstRunDone(root, "3.2.29");
  assert.equal(backupBeforeFirstRun(root, "3.2.29").skipped, "already-done");
  assert.ok(backupBeforeFirstRun(root, "3.2.30").file);
  console.log("업데이트 첫 실행 백업: WAL 포함·원본 유지·1회 처리·이전 사본 보존 검사 통과.");
} finally { fs.rmSync(root, { recursive: true, force: true }); }

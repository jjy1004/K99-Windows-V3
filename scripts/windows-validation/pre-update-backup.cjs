const fs = require("node:fs");
const path = require("node:path");

/*
 * 새 버전이 기존 DB를 처음 열기 전에 사본을 한 벌 만든다.
 * 원본 DB는 고치거나 옮기지 않으며, 이전 사본을 덮어쓰거나 자동 삭제하지 않는다.
 * 새 서버가 준비를 마치면 완료 표시를 남겨 같은 버전에서는 다시 만들지 않는다.
 */
const folderFor = root => path.join(root, "pre-update-backups");
const markerFor = (root, version) => path.join(folderFor(root), "v" + version + ".done");

function backupBeforeFirstRun(root, version, now = new Date()) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return { skipped: "unknown-version" };
  const source = path.join(root, "local-data", "k99-v3-preview", "preview.sqlite");
  if (!fs.existsSync(source)) return { skipped: "no-database" };
  if (fs.existsSync(markerFor(root, version))) return { skipped: "already-done" };
  const folder = path.join(folderFor(root), "v" + version + "-" + now.toISOString().replace(/[^0-9]/g, ""));
  fs.mkdirSync(folder, { recursive: true });
  const target = path.join(folder, "preview.sqlite"), temporary = target + ".part";
  const { DatabaseSync } = require("node:sqlite");
  try {
    // 강제 종료로 남은 WAL 기록까지 포함해야 하므로 SQLite가 직접 일관된 사본을 만든다.
    const db = new DatabaseSync(source);
    try { db.exec("PRAGMA busy_timeout=5000"); db.prepare("VACUUM INTO ?").run(temporary); }
    finally { db.close(); }
    const copy = new DatabaseSync(temporary, { readOnly: true });
    try {
      if (Object.values(copy.prepare("PRAGMA quick_check").get() ?? {})[0] !== "ok") throw Error("백업 사본 검사에 실패했습니다.");
    } finally { copy.close(); }
    fs.renameSync(temporary, target);
  } catch (error) {
    // 이번에 만든 미완성 사본만 정리한다.
    try { fs.rmSync(temporary, { force: true }); fs.rmdirSync(folder); } catch {}
    throw error;
  }
  return { file: target };
}

function markFirstRunDone(root, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !fs.existsSync(folderFor(root))) return;
  if (!fs.existsSync(markerFor(root, version))) fs.writeFileSync(markerFor(root, version), new Date().toISOString(), { flag: "wx" });
}

module.exports = { backupBeforeFirstRun, markFirstRunDone };

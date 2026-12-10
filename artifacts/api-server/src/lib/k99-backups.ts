import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dataRoot, readState, snapshotDatabase, transaction } from "./k99-store";
import { fail, type PreviewState } from "./k99-types";
import { getPhoto } from "./k99-photos";

interface RecordInfo { id: string; createdAt: string; verified: boolean; bytes: number; photoCount: number; mode: "preview" | "local" }
interface Manifest { record: RecordInfo; databaseSha256: string; photos: { id: string; file: string; sha256: string }[] }
const hash = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function backupRoot() {
  return process.platform === "win32" ? readState().settings.backupPath! : path.join(dataRoot, "backups");
}
function location(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw fail("백업 식별자가 올바르지 않습니다.");
  return path.join(backupRoot(), id);
}
function inspectDb(file: string): PreviewState {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    const check = copy.prepare("PRAGMA integrity_check").get();
    if (Object.values(check ?? {})[0] !== "ok") throw new Error("무결성 오류");
    const state = JSON.parse(copy.prepare("SELECT body FROM preview_state WHERE id=1").get()!.body as string) as PreviewState;
    if (!Array.isArray(state.customers) || !Array.isArray(state.orders) || !Array.isArray(state.voucherLedger) || !state.settings) throw new Error("백업 형식 오류");
    return state;
  } finally { copy.close(); }
}
export function verifyBackup(id: string): RecordInfo {
  const dir = location(id);
  try {
    const m: Manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    inspectDb(path.join(dir, "preview.sqlite"));
    if (hash(path.join(dir, "preview.sqlite")) !== m.databaseSha256) throw new Error();
    for (const photo of m.photos) {
      if (!/^[0-9a-f-]{36}\.(jpg|png)$/.test(photo.file)) throw new Error();
      if (hash(path.join(dir, "photos", photo.file)) !== photo.sha256) throw new Error();
    }
    return { ...m.record, verified: true };
  } catch { throw fail("백업 사본의 무결성을 확인하지 못했습니다. 원본은 변경하지 않았습니다.", 409); }
}
let running: Promise<RecordInfo> | null = null;
export function createBackup() {
  if (running) return running;
  running = (async () => {
    transaction(s => { s.backupStatus = { ...s.backupStatus, lastAttempt: new Date().toISOString(), error: undefined }; });
    const id = randomUUID();
    const dir = location(id);
    let owned = false;
    try {
      fs.mkdirSync(backupRoot(), { recursive: true, mode: 0o700 });
      fs.mkdirSync(dir, { mode: 0o700 }); owned = true;
      const database = path.join(dir, "preview.sqlite");
      snapshotDatabase(database);
      const state = inspectDb(database);
      const photos: Manifest["photos"] = [];
      const missingPhotos: string[] = [];
      if (state.settings.backupIncludePhotos) {
        fs.mkdirSync(path.join(dir, "photos"), { mode: 0o700 });
        for (const order of state.orders) for (const p of order.photos) {
          let destination: string | undefined;
          try {
            const source = getPhoto(p.id);
            const file = `${p.id}.${source.mime === "image/png" ? "png" : "jpg"}`;
            destination = path.join(dir, "photos", file);
            await fs.promises.copyFile(source.path, destination, fs.constants.COPYFILE_EXCL);
            photos.push({ id: p.id, file, sha256: hash(destination) });
          } catch {
            if (destination) fs.rmSync(destination, { force: true });
            const missingPath = state.photoFiles[p.id]?.path || p.archivePath || p.id;
            missingPhotos.push(missingPath);
            console.warn(`K99 백업 사진 누락 건너뜀(SQLite DB 백업은 계속 진행): ${missingPath}`);
          }
        }
      }
      if (missingPhotos.length > 0) {
        console.warn(`K99 백업 완료(누락 사진 ${missingPhotos.length}건 제외, SQLite DB 및 정상 사진 ${photos.length}건 보존)`);
      }
      const bytes = fs.statSync(database).size + photos.reduce((sum, p) => sum + fs.statSync(path.join(dir, "photos", p.file)).size, 0);
      const record: RecordInfo = { id, createdAt: new Date().toISOString(), verified: true, bytes, photoCount: photos.length, mode: process.platform === "win32" ? "local" : "preview" };
      const manifest: Manifest = { record, databaseSha256: hash(database), photos };
      fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600, flush: true });
      verifyBackup(id);
      transaction(s => { s.backupStatus = { ...s.backupStatus, lastSuccess: record.createdAt, error: undefined }; });
      return record;
    } catch {
      if (owned) fs.rmSync(dir, { recursive: true, force: true });
      const error = "백업에 실패했습니다. 대상 드라이브·권한·사진 원본의 접근 상태를 확인해 주세요. 기존 백업과 원본은 유지했습니다.";
      transaction(s => { s.backupStatus = { ...s.backupStatus, lastFailure: new Date().toISOString(), error }; });
      throw fail(error, 409);
    }
  })().finally(() => { running = null; });
  return running;
}
export function backupStatus() {
  const root = backupRoot();
  const records: RecordInfo[] = [];
  if (fs.existsSync(root)) for (const id of fs.readdirSync(root)) {
    if (!/^[0-9a-f-]{36}$/.test(id)) continue;
    try {
      const data: Manifest = JSON.parse(fs.readFileSync(path.join(root, id, "manifest.json"), "utf8"));
      records.push(data.record);
    } catch { /* 완료된 매니페스트가 없는 폴더는 성공 목록에 넣지 않는다. */ }
  }
  return {
    running: !!running, path: root, ...readState().backupStatus,
    message: process.platform === "win32"
      ? "현재 V3 연결 데이터의 SQLite·설정·메타데이터 사본입니다. V2 미연결 상태에서 매장 원본 백업이라고 표시하지 않습니다. 사진은 포함 옵션에 따릅니다. 자동 삭제하지 않습니다."
      : "클라우드 시험 DB 백업입니다. 매장 V2 원본이나 D드라이브 사진 백업이 아닙니다. 사진 포함 여부는 옵션에 따릅니다. 자동 삭제하지 않습니다.",
    records: records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100),
  };
}
export function startAutomaticBackups() {
  const check = () => {
    const state = readState();
    if (!state.settings.backupEnabled || running) return;
    const last = Date.parse(state.backupStatus?.lastSuccess ?? "") || 0;
    const attempt = Date.parse(state.backupStatus?.lastAttempt ?? "") || 0;
    if (Date.now() - last >= (state.settings.backupHours ?? 24) * 3600000 && Date.now() - attempt > 5 * 60000)
      void createBackup().catch(() => undefined); // 실패는 상태에 기록하고 5분 이상 뒤 재시도.
  };
  check();
  const timer = setInterval(check, 60000); timer.unref();
  return () => clearInterval(timer);
}

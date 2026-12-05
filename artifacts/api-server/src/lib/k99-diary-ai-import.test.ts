import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { LaundryDiaryFiles } from "./k99-diary-files";
import { prepareDiaryAiImport, readDiaryAiImport } from "./k99-diary-ai-import";

const root = path.resolve("generated-artifacts/diary-ai-import-check", randomUUID());
const locations = { storagePath: path.join(root, "diary"), backupPath: path.join(root, "backup"), mode: "preview" as const };
const library = new LaundryDiaryFiles(locations);
const input = { requestId: randomUUID(), date: "2026-12-03", title: "AI 검토용 가상 일기", body: "소재: 실크\n색상： 흰색\n얼룩: 커피\n원문을 보존합니다.", keywords: ["소재: 실크", "저온", "검수"] };
const status = (value: number) => (error: unknown) => (error as { status?: number }).status === value;
try {
  const record = library.save(input);
  assert.throws(() => prepareDiaryAiImport(library, "../escape"), status(400));
  const original = fs.readFileSync(path.join(locations.storagePath, record.id, "entry.json"));
  const backup = fs.readFileSync(path.join(locations.backupPath, record.id, "entry.json"));
  const file = prepareDiaryAiImport(library, record.id);
  const firstStat = fs.statSync(file.path);
  assert.deepEqual(prepareDiaryAiImport(library, record.id), file);
  assert.equal(fs.statSync(file.path).mtimeMs, firstStat.mtimeMs, "같은 파일은 재작성하지 않음");
  assert.deepEqual(readDiaryAiImport(library, record.id).entries, [{
    id: record.id, date: record.date, title: record.title, material: "실크", color: "흰색", stain: "커피", content: record.body, keywords: record.keywords,
  }]);
  assert.deepEqual(fs.readFileSync(path.join(locations.storagePath, record.id, "entry.json")), original);
  assert.deepEqual(fs.readFileSync(path.join(locations.backupPath, record.id, "entry.json")), backup);
  assert.equal(library.list().count, 1);
  const unclassified = library.save({ ...input, requestId: randomUUID(), body: "일반 작업 기록입니다.", keywords: ["실크", "빨강", "기름"] });
  const unknownFile = prepareDiaryAiImport(library, unclassified.id);
  const unknown = readDiaryAiImport(library, unclassified.id).entries[0];
  assert.deepEqual([unknown.material, unknown.color, unknown.stain], ["", "", ""], "키워드를 임의 분류하지 않음");
  fs.unlinkSync(unknownFile.path);
  fs.symlinkSync(file.path, unknownFile.path);
  assert.throws(() => prepareDiaryAiImport(library, unclassified.id), status(409), "검토 파일 심볼릭 링크 거부");
  const missingBackup = library.save({ ...input, requestId: randomUUID() });
  fs.unlinkSync(path.join(locations.backupPath, missingBackup.id, "entry.json"));
  assert.throws(() => prepareDiaryAiImport(library, missingBackup.id), status(404));
  assert.ok(fs.existsSync(path.join(locations.storagePath, missingBackup.id, "entry.json")));
  const failed = library.save({ ...input, requestId: randomUUID() });
  const failedDir = path.join(locations.storagePath, "AI_검토용", failed.id);
  fs.mkdirSync(failedDir);
  fs.writeFileSync(path.join(failedDir, "검토파일.json.pending"), "중단된 검토 파일");
  assert.throws(() => prepareDiaryAiImport(library, failed.id), status(409), "중단된 검토 자료 자동 삭제·재생성 금지");
  assert.equal(library.get(failed.id).title, input.title);
  assert.equal(fs.readFileSync(path.join(failedDir, "검토파일.json.pending"), "utf8"), "중단된 검토 파일");
  console.info("통과: AI 단건 JSON 규격·명시값만 분류·중복 방지·원본/백업 보존·링크/누락/중단 차단");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

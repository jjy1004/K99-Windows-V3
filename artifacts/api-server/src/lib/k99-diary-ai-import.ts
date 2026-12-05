import fs from "node:fs";
import path from "node:path";
import type { LaundryDiaryAiImportEntry } from "@workspace/api-zod";
import { LaundryDiaryFiles } from "./k99-diary-files";
import { fail } from "./k99-types";

function directory(dir: string) {
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw fail("AI 검토 파일 경로가 일반 폴더가 아닙니다. 기존 파일은 변경하지 않았습니다.", 409);
}

/** 분류를 추측하지 않고, 기록자가 명시한 ‘소재: …’ 등의 값만 옮긴다. */
function explicitValue(body: string, keywords: string[], label: string) {
  const pattern = new RegExp(`^${label}\\s*[:：]\\s*(\\S.*)$`, "u");
  const values = [...keywords, ...body.split(/\r?\n/u)].flatMap(line => {
    const match = line.trim().match(pattern);
    return match ? [match[1].trim()] : [];
  });
  return [...new Set(values)].join(", ");
}

function expected(library: LaundryDiaryFiles, id: string) {
  const record = library.get(id);
  const backup = new LaundryDiaryFiles({ ...library.locations, storagePath: library.locations.backupPath }).get(id);
  if (JSON.stringify(record) !== JSON.stringify(backup)) throw fail("일기 원본과 백업이 일치하지 않아 AI 검토 파일을 준비하지 않았습니다.", 409);
  const entry: LaundryDiaryAiImportEntry = {
    id: record.id, date: record.date, title: record.title,
    material: explicitValue(record.body, record.keywords, "소재"),
    color: explicitValue(record.body, record.keywords, "색상"),
    stain: explicitValue(record.body, record.keywords, "얼룩"),
    content: record.body, keywords: record.keywords,
  };
  const entries = [entry];
  const bytes = Buffer.from(JSON.stringify(entries, null, 2) + "\n", "utf8");
  const root = path.join(library.locations.storagePath, "AI_검토용");
  const dir = path.join(root, record.id);
  const filename = `K99-일기-${record.date}-${record.id}.json`;
  return { root, dir, filename, file: path.join(dir, filename), bytes, entries, recordId: record.id };
}

function verifiedFile(target: ReturnType<typeof expected>) {
  directory(target.root); directory(target.dir);
  const stat = fs.lstatSync(target.file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== target.bytes.length || !fs.readFileSync(target.file).equals(target.bytes))
    throw fail("기존 AI 검토 파일의 내용 또는 형식이 다릅니다. 원본·백업·검토 파일을 덮어쓰지 않았습니다.", 409);
}

/** 기존 일기 저장·백업 뒤 별도로 호출한다. 동일 일기는 불변 파일 하나로 준비한다. */
export function prepareDiaryAiImport(library: LaundryDiaryFiles, id: string) {
  try {
    const target = expected(library, id);
    try { fs.mkdirSync(target.root, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    directory(target.root);
    let created = false;
    try { fs.mkdirSync(target.dir, { mode: 0o700 }); created = true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    if (created) {
      const pending = path.join(target.dir, "검토파일.json.pending");
      fs.writeFileSync(pending, target.bytes, { flag: "wx", mode: 0o600, flush: true });
      fs.renameSync(pending, target.file);
    }
    verifiedFile(target);
    return { recordId: target.recordId, filename: target.filename, path: target.file };
  } catch (error) {
    if ((error as { status?: number }).status) throw error;
    throw fail("AI 검토 파일 준비를 확인하지 못했습니다. 일기 원본과 백업은 변경하지 않았습니다. 검토 파일만 다시 준비해 주세요.", 409);
  }
}

export function readDiaryAiImport(library: LaundryDiaryFiles, id: string) {
  try {
    const target = expected(library, id);
    verifiedFile(target);
    return { filename: target.filename, entries: target.entries };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw fail("AI 검토 파일이 없습니다. 검토 파일을 먼저 준비해 주세요.", 404);
    if ((error as { status?: number }).status) throw error;
    throw fail("AI 검토 파일을 읽지 못했습니다. 기존 일기와 백업은 변경하지 않았습니다.", 409);
  }
}

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { CreateLaundryDiaryBody, CreateLaundryDiaryResponse, type LaundryDiaryRecord, type LaundryDiaryLibrary, type LaundryDiaryEducation } from "@workspace/api-zod";
import { fail } from "./k99-types";

export interface DiaryLocations { storagePath: string; backupPath: string; mode: "local" | "preview" }
export type DiaryFilter = { q?: string; field?: "all" | "title" | "keyword" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const fold = (text: string) => text.normalize("NFC").toLocaleLowerCase("ko-KR");

export function diaryInput(input: unknown) {
  const parsed = CreateLaundryDiaryBody.safeParse(input);
  if (!parsed.success) throw fail("일기 날짜·제목·본문과 3개 이상의 키워드를 확인해 주세요.");
  const value = parsed.data;
  const title = value.title.trim(), body = value.body.trim();
  const keywords = value.keywords.map(k => k.normalize("NFC").trim());
  if (!title || !body || keywords.some(k => !k) || new Set(keywords.map(fold)).size !== keywords.length)
    throw fail("제목·본문은 비울 수 없고, 키워드는 서로 다른 단어로 3개 이상 입력해야 합니다.");
  const date = new Date(`${value.date}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.date)
    throw fail("실제로 존재하는 일기 날짜를 입력해 주세요.");
  return { ...value, title, body, keywords };
}

/** 일기 전용 불변 파일만 관리한다. 업무 DB·사진·기존 백업을 수정하지 않는다. */
export class LaundryDiaryFiles {
  constructor(readonly locations: DiaryLocations) {}

  private directory(root: string, id: string) {
    if (!uuid.test(id)) throw fail("일기 번호가 올바르지 않습니다.");
    return path.join(root, id);
  }
  private safeDirectory(dir: string) {
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw fail("일기 경로가 일반 폴더가 아닙니다. 기존 파일을 보존하고 중지했습니다.", 409);
  }
  private readBytes(root: string, id: string) {
    this.safeDirectory(root);
    const dir = this.directory(root, id);
    this.safeDirectory(dir);
    const file = path.join(dir, "entry.json"), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 256000)
      throw fail("일기 파일 형식 또는 크기를 확인해 주세요. 원본을 변경하지 않았습니다.", 409);
    return fs.readFileSync(file);
  }
  private decode(bytes: Buffer, id: string): LaundryDiaryRecord {
    const parsed = CreateLaundryDiaryResponse.safeParse(JSON.parse(bytes.toString("utf8")));
    if (!parsed.success || parsed.data.id !== id || !Number.isFinite(Date.parse(parsed.data.createdAt)))
      throw fail("일기 기록 형식이 다릅니다. 자동 변환하거나 덮어쓰지 않았습니다.", 409);
    diaryInput({ ...parsed.data, requestId: id });
    return parsed.data;
  }
  private ensureRoot(root: string) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    this.safeDirectory(root);
  }
  private writeNew(root: string, id: string, bytes: Buffer) {
    this.ensureRoot(root);
    const dir = this.directory(root, id);
    try { fs.mkdirSync(dir, { mode: 0o700 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (hash(this.readBytes(root, id)) !== hash(bytes)) throw fail("같은 번호의 일기 또는 백업 내용이 다릅니다. 덮어쓰지 않았습니다.", 409);
      return;
    }
    // 방금 독점 생성한 폴더 안에서만 임시 파일을 완성한 뒤 공개한다.
    // 중단된 기록도 자동 삭제·초기화하지 않고 재시도 때 명시적으로 알린다.
    const temporary = path.join(dir, "entry.json.pending");
    fs.writeFileSync(temporary, bytes, { flag: "wx", mode: 0o600, flush: true });
    fs.renameSync(temporary, path.join(dir, "entry.json"));
    if (hash(this.readBytes(root, id)) !== hash(bytes)) throw fail("일기 파일 무결성 확인에 실패했습니다.", 409);
  }
  get(id: string) {
    try { return this.decode(this.readBytes(this.locations.storagePath, id), id); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw fail("일기를 찾을 수 없거나 저장이 중단된 기록입니다. 원본 폴더를 확인해 주세요.", 404);
      if (error instanceof SyntaxError) throw fail("일기 파일을 읽지 못했습니다. 원본을 변경하지 않았습니다.", 409);
      throw error;
    }
  }
  save(input: unknown) {
    const value = diaryInput(input), id = value.requestId;
    try {
      let record: LaundryDiaryRecord, bytes: Buffer;
      if (fs.existsSync(this.directory(this.locations.storagePath, id))) {
        bytes = this.readBytes(this.locations.storagePath, id);
        record = this.decode(bytes, id);
        if (JSON.stringify([record.date, record.title, record.body, record.keywords]) !== JSON.stringify([value.date, value.title, value.body, value.keywords]))
          throw fail("같은 저장 번호에 다른 내용이 있습니다. 기존 기록을 덮어쓰지 않았습니다.", 409);
      } else {
        record = { id, date: value.date, title: value.title, body: value.body, keywords: value.keywords, createdAt: new Date().toISOString(), schemaVersion: 1, source: "k99-v3" };
        bytes = Buffer.from(JSON.stringify(record, null, 2), "utf8");
        this.writeNew(this.locations.storagePath, id, bytes);
      }
      this.writeNew(this.locations.backupPath, id, bytes);
      return record;
    } catch (error) {
      if ((error as { status?: number }).status) throw error;
      throw fail("일기 원본 또는 별도 백업을 확인하지 못했습니다. 저장된 기록은 지우지 않았습니다. 입력을 유지하고 같은 내용으로 다시 저장해 주세요.", 409);
    }
  }
  private matches(filter: DiaryFilter) {
    const root = this.locations.storagePath;
    if (!fs.existsSync(root)) return [];
    this.safeDirectory(root);
    const q = fold(filter.q?.trim() ?? ""), field = filter.field ?? "all";
    const entries = fs.readdirSync(root).filter(id => uuid.test(id)).map(id => this.get(id));
    return entries.filter(entry => !q || ((field === "all" || field === "title") && fold(entry.title).includes(q))
      || ((field === "all" || field === "keyword") && entry.keywords.some(k => fold(k).includes(q))))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }
  list(filter: DiaryFilter = {}): LaundryDiaryLibrary {
    const entries = this.matches(filter);
    return { ...this.locations, count: entries.length, entries: entries.slice(0, 500).map(({ body: _body, schemaVersion: _version, source: _source, ...summary }) => summary),
      message: this.locations.mode === "preview" ? "시험용 일기 저장소입니다. 매장 PC의 기존 일기·DB에는 연결하지 않습니다."
        : "일기 전용 기록입니다. 저장 성공은 원본과 별도 백업의 무결성 확인 후 표시됩니다. 기존 V2 일기는 자동 변환하지 않습니다." };
  }
  education(filter: DiaryFilter = {}): LaundryDiaryEducation {
    return { format: "k99-laundry-diary", schemaVersion: 1, exportedAt: new Date().toISOString(),
      purpose: "관리자 검토 후 교육·학습 자료로 수동 사용. 외부 전송 및 AI 모델 학습을 실행하지 않음.", entries: this.matches(filter) };
  }
}

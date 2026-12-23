import fs from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import type { ComparisonInput } from "@workspace/api-zod";
import { readState, transaction, findOrder } from "./k99-store";
import { fail, type Photo, type StoreSettings } from "./k99-types";
import { configuredPhotoPath, customerFolder } from "./k99-paths";
import { captureStorageStatus } from "./k99-capture-storage";
import { getPhoto } from "./k99-photos";
import { comparisonPng } from "./k99-comparison-png";

type Runtime = {
  storage?: typeof captureStorageStatus;
  directory?: (settings: StoreSettings, folder: string, kind: "intake" | "comparison") => string;
  write?: (filename: string, bytes: Buffer) => void;
};
function localStorage(settings: StoreSettings, runtime: Runtime) {
  const status = (runtime.storage ?? captureStorageStatus)(settings.archiveRoot, undefined, undefined, settings);
  if (!status.ready) throw fail(status.message, 409);
}
const normalized = (p: string) => path.resolve(p).toLowerCase();

export function comparisonSources(orderId: string) {
  const state = readState(), order = findOrder(state, orderId);
  return state.orders.filter(o => o.customerId === order.customerId).flatMap(o => o.photos
    .filter(p => !p.quarantinedAt && !p.comparisonDraft)
    .map(p => ({ ...p, kind: p.kind ?? (p.archivePath.includes("02_세탁전후사진") ? "comparison" as const : "intake" as const),
      orderId: o.id, orderNumber: o.number, customerName: o.customerName,
      itemName: o.items.find(i => i.id === p.itemId)?.name ?? "로컬 폴더 사진" })));
}

/** 설정된 같은 고객의 날짜별 폴더만 읽는다. 원본 이동·복사·내용 변경 없음. */
export function importComparisonSources(orderId: string, runtime: Runtime = {}) {
  const state = readState(), order = findOrder(state, orderId);
  localStorage(state.settings, runtime);
  if (order.archivedAt) throw fail("삭제 보관함에서 먼저 복원해 주세요.", 409);
  const folders = new Set<string>();
  const imports: { orderId: string; filename: string; kind: "intake" | "comparison"; mime: string }[] = [];
  const generated = new Set(state.orders.flatMap(o => o.photos
    .filter(p => p.comparisonDraft).map(p => path.win32.basename(p.archivePath).toLowerCase())));
  const known = new Set(state.orders.flatMap(o => o.photos.flatMap(p => [
    state.photoFiles[p.id]?.path ?? p.archivePath, ...(p.comparisonCopies ?? []),
  ])).map(normalized));
  let scanned = 0;
  for (const o of state.orders.filter(o => o.customerId === order.customerId)) {
    const folder = customerFolder(new Date(o.createdAt), o.customerName, o.customerPhone);
    for (const kind of ["intake", "comparison"] as const) {
      const dir = runtime.directory?.(state.settings, folder, kind) ?? configuredPhotoPath(state.settings, folder, kind);
      if (folders.has(normalized(dir))) continue;
      if (state.orders.some(other => other.customerId !== order.customerId &&
          customerFolder(new Date(other.createdAt), other.customerName, other.customerPhone) === folder))
        throw fail("이름·전화 뒷자리·날짜가 같은 다른 고객 폴더가 있습니다. 자동 연결하지 않았습니다. 이미 등록된 사진을 선택해 주세요.", 409);
      folders.add(normalized(dir));
      if (!fs.existsSync(dir)) continue;
      if (fs.lstatSync(dir).isSymbolicLink() || !fs.lstatSync(dir).isDirectory())
        throw fail("고객 사진 폴더의 연결·경로를 확인해 주세요. 원본은 변경하지 않았습니다.", 409);
      const realDir = fs.realpathSync(dir);
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!/\.(?:jpe?g|png)$/i.test(entry.name)) continue;
        if (generated.has(entry.name.toLowerCase())) continue;
        if (++scanned > 1000) throw fail("한 번에 1,000장까지 읽을 수 있습니다. 고객 폴더를 확인해 주세요.", 413);
        const filename = path.join(dir, entry.name);
        if (known.has(normalized(filename))) continue;
        if (!entry.isFile() || entry.isSymbolicLink() ||
            !normalized(fs.realpathSync(filename)).startsWith(normalized(realDir) + path.sep))
          throw fail("사진 폴더 안의 바로가기 파일은 불러오지 않습니다.", 409);
        const stat = fs.statSync(filename);
        if (stat.size > 10 * 1024 * 1024) throw fail("10MB를 초과한 폴더 사진이 있습니다. 원본을 보존하고 크기를 줄인 사본을 준비해 주세요.", 413);
        const header = Buffer.alloc(8), fd = fs.openSync(filename, "r");
        try { fs.readSync(fd, header, 0, 8, 0); } finally { fs.closeSync(fd); }
        const png = header.equals(Buffer.from([137,80,78,71,13,10,26,10]));
        const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
        if (!png && !jpeg) throw fail("읽을 수 없는 JPEG/PNG가 고객 폴더에 있습니다. 원본은 변경하지 않았습니다.");
        known.add(normalized(filename));
        imports.push({ orderId: o.id, filename, kind, mime: png ? "image/png" : "image/jpeg" });
      }
    }
  }
  if (imports.length) transaction(s => {
    for (const file of imports) {
      if (Object.values(s.photoFiles).some(p => normalized(p.path) === normalized(file.filename))) continue;
      const target = findOrder(s, file.orderId), id = randomUUID();
      target.photos.push({ id, itemId: "", url: `/api/photos/${id}`, archivePath: file.filename,
        createdAt: fs.statSync(file.filename).mtime.toISOString(), kind: file.kind });
      s.photoFiles[id] = { path: file.filename, mime: file.mime };
    }
  });
  return comparisonSources(orderId);
}

/** 비교 결과는 02 설정 경로에만 저장한다. 기존 사본·원본은 삭제하지 않는다. */
export function saveComparison(orderId: string, input: ComparisonInput, runtime: Runtime = {}) {
  const settings = readState().settings;
  localStorage(settings, runtime);
  const bytes = comparisonPng(input.dataUrl);
  const fingerprint = createHash("sha256").update(JSON.stringify({
    itemId: input.itemId, draft: input.draft, image: createHash("sha256").update(bytes).digest("hex"),
  })).digest("hex");
  const written: string[] = [];
  try {
    return transaction(state => {
      const order = findOrder(state, orderId);
      if (order.archivedAt) throw fail("삭제 보관함에서 먼저 복원해 주세요.", 409);
      const old = order.photos.find(p => p.comparisonRequestId === input.requestId);
      if (old && old.comparisonFingerprint === fingerprint) {
        const present = getPhoto(old.id);
        if (fs.existsSync(present.path)) return old;
      }
      const item = order.items.find(i => i.id === input.itemId);
      if (!item) throw fail("현재 접수의 세탁물 품목을 선택해 주세요.");
      const hasTextOrMarks = Boolean(input.draft.message?.trim()) || input.draft.marks.length > 0;
      if (!input.draft.beforePhotoId && !input.draft.afterPhotoId && !hasTextOrMarks)
        throw fail("사진을 한 장 이상 선택하거나 안내 문구·표시를 입력해 주세요.");
      if (input.draft.beforePhotoId && input.draft.beforePhotoId === input.draft.afterPhotoId) throw fail("세탁 전·후는 서로 다른 사진을 선택해 주세요.");
      if ((input.draft.layout === "before" && !input.draft.beforePhotoId) ||
          (input.draft.layout === "after" && !input.draft.afterPhotoId))
        throw fail("전체로 표시할 사진을 선택해 주세요.");
      const sources = comparisonSources(orderId);
      for (const id of [input.draft.beforePhotoId, input.draft.afterPhotoId]) {
        // 파일 선택 창에서 사용자가 읽은 사진은 편집 중 브라우저에만 보관한다.
        // 원본을 등록·이동·복사하지 않고 검증된 결과 PNG만 새 파일로 저장한다.
        if (!id || /^local:[0-9a-f-]{36}$/i.test(id)) continue;
        if (!sources.some(p => p.id === id)) throw fail("같은 고객의 격리되지 않은 원본 사진을 선택해 주세요.", 409);
        getPhoto(id);
      }
      if (new Set(input.draft.marks.map(m => m.id)).size !== input.draft.marks.length ||
          input.draft.marks.some(m => m.x + m.w > 1.000001 || m.y + m.h > 1.000001))
        throw fail("도형·글자는 이미지 영역 안에 배치해 주세요.");
      const folder = customerFolder(new Date(order.createdAt), order.customerName, order.customerPhone);
      const id = randomUUID(), filename = `${folder}_세탁전후_${id}.png`;
      const copies: string[] = [];
      let primary = "";
      for (const kind of ["comparison"] as const) {
        const dir = runtime.directory?.(state.settings, folder, kind) ?? configuredPhotoPath(state.settings, folder, kind);
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        if (fs.lstatSync(dir).isSymbolicLink()) throw fail("사진 폴더 바로가기에는 저장하지 않습니다.", 409);
        const file = path.join(dir, filename);
        if (!written.some(p => normalized(p) === normalized(file))) {
          // wx로 원본/기존 결과 덮어쓰기를 차단한다. 부분 기록 실패도 회수한다.
          const fd = fs.openSync(file, "wx", 0o600);
          written.push(file);
          try {
            if (runtime.write) runtime.write(file, bytes);
            else fs.writeFileSync(fd, bytes);
            fs.fsyncSync(fd);
          } finally { fs.closeSync(fd); }
        }
        if (kind === "comparison") primary = file;
        copies.push(path.win32.join(configuredPhotoPath(state.settings, folder, kind), filename));
      }
      const result: Photo = {
        id, itemId: item.id, url: `/api/photos/${id}`, archivePath: copies[0]!,
        createdAt: new Date().toISOString(), kind: "comparison", material: item.material, color: item.color,
        comparisonDraft: input.draft, comparisonCopies: [...new Set(copies)],
        comparisonRequestId: input.requestId, comparisonFingerprint: fingerprint,
      };
      order.photos.push(result);
      state.photoFiles[id] = { path: primary, mime: "image/png" };
      return result;
    });
  } catch (error) {
    const leftovers: string[] = [];
    for (const file of written) {
      try { fs.rmSync(file, { force: true }); } catch { leftovers.push(file); }
    }
    if (leftovers.length) throw fail("비교 저장을 완료하지 못했고 이번에 생성된 일부 파일을 회수하지 못했습니다. 원본은 변경하지 않았습니다. 로컬 폴더의 세탁전후 결과 파일을 확인해 주세요.", 409);
    throw error;
  }
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { SaveComparisonBody, SavePhotoAnnotationsBody } from "@workspace/api-zod";
import { pngCrc, comparisonPng } from "./k99-comparison-png";

process.env.NODE_ENV = "test";
const root = path.resolve(import.meta.dirname, "../../../../generated-artifacts", `comparison-test-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store");
const service = await import("./k99-comparisons");
const { annotatePhoto } = await import("./k99-photo-library");
const { stageFirstPhotoTag } = await import("./k99-tag-policy");
let n = 0;
const check = (message: string) => { n++; console.log(`확인 ${n}: ${message}`); };
const chunk = (kind: string, data: Buffer) => {
  const type = Buffer.from(kind), out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length); type.copy(out, 4); data.copy(out, 8);
  out.writeUInt32BE(pngCrc(Buffer.concat([type, data])), data.length + 8); return out;
};
const header = Buffer.alloc(13);
header.writeUInt32BE(1200); header.writeUInt32BE(840, 4); header[8] = 8; header[9] = 6;
const png = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header),
  chunk("IDAT", deflateSync(Buffer.alloc((1200 * 4 + 1) * 840))), chunk("IEND", Buffer.alloc(0))]);
const uri = `data:image/png;base64,${png.toString("base64")}`;
const directory = (_: unknown, folder: string, kind: string) => path.join(root, "photos", kind, folder);
const ready = () => ({ ready: true, state: "ready" as const, message: "", intakePath: "", comparisonPath: "" });
try {
  const c = store.createCustomer({ name: "비교 격리 고객", phone: "01000007711" });
  const o = store.createOrder({ customerId: c.id, status: "received", paymentMethod: "cash", items: [
    { id: "test-item", name: "검증 셔츠", category: "일반", quantity: 1, price: 9000, note: "", material: "면", color: "흰색" },
  ] });
  store.updateOrder(o.id, { status: "ready" });
  const sources = [randomUUID(), randomUUID()];
  fs.mkdirSync(path.join(root, "photos"), { recursive: true });
  store.transaction(s => {
    for (const [i, id] of sources.entries()) {
      const file = path.join(root, "photos", `${id}.png`); fs.writeFileSync(file, png);
      s.orders.find(x => x.id === o.id)!.photos.push({ id, itemId: "test-item", url: `/api/photos/${id}`, archivePath: file, createdAt: new Date().toISOString(), kind: i ? "comparison" : "intake" });
      s.photoFiles[id] = { path: file, mime: "image/png" };
    }
  });
  for (const [index, id] of sources.entries()) {
    const { annotations } = SavePhotoAnnotationsBody.parse({ annotations: [
      { kind: "text", x: .1, y: .1, w: 0, h: 0, text: index ? "세탁 후 검은색" : "세탁 전 검은색", fontSize: 24, color: "#111111" },
    ] });
    annotatePhoto(id, annotations);
    assert.deepEqual(store.readState().orders.find(order => order.id === o.id)!.photos.find(photo => photo.id === id)!.annotations, annotations);
  }
  check("세탁 전·후 개별 사진에 검은색 표시 저장·재조회");
  const input = SaveComparisonBody.parse({ requestId: randomUUID(), itemId: "test-item", dataUrl: uri, draft: {
    beforePhotoId: sources[0], afterPhotoId: sources[1], message: "복원 설명", marks: [
      { id: "r", kind: "rectangle", x: .1, y: .2, w: .2, h: .2, text: "", fontSize: 28, color: "#dc2626" },
      { id: "t", kind: "text", x: .55, y: .75, w: .4, h: .1, text: "세탁 후 복원", fontSize: 32, color: "#2563eb" },
      { id: "black-before", kind: "text", x: .1, y: .4, w: .3, h: .1, text: "세탁 전 검은색", fontSize: 28, color: "#111111" },
      { id: "black-after", kind: "text", x: .55, y: .4, w: .3, h: .1, text: "세탁 후 검은색", fontSize: 28, color: "#111111" },
    ],
  } });
  const original = store.readState();
  assert.throws(() => service.saveComparison(o.id, input), /로컬 실행 필요/);
  assert.deepEqual(store.readState(), original);
  check("클라우드 실제 저장은 거부하고 DB·원본을 바꾸지 않음");
  assert.equal(comparisonPng(uri).length, png.length);
  const broken = Buffer.from(png); broken[40] = broken[40]! ^ 1;
  assert.throws(() => comparisonPng(`data:image/png;base64,${broken.toString("base64")}`));
  assert.throws(() => comparisonPng("data:image/png;base64,iVBORw0KGgo="));
  check("PNG 크기·헤더·무결성·압축 데이터 검사");
  const result = service.saveComparison(o.id, input, { storage: ready, directory });
  assert.equal(result.comparisonCopies?.length, 1);
  const localFiles = ["comparison"].map(kind => path.join(directory({}, path.win32.basename(path.win32.dirname(result.archivePath)), kind), path.win32.basename(result.archivePath)));
  for (const file of localFiles) assert.deepEqual(fs.readFileSync(file), png);
  assert.match(result.archivePath, /02_세탁전후사진/);
  assert(!fs.existsSync(directory({}, path.win32.basename(path.win32.dirname(result.archivePath)), "intake")));
  assert.deepEqual(result.comparisonDraft, input.draft);
  check("02 고객 폴더에만 PNG 저장·01 사본 미생성·마크업/본문 보존");
  const retry = service.saveComparison(o.id, input, { storage: ready, directory });
  assert.equal(retry.id, result.id);
  assert.throws(() => service.saveComparison(o.id, { ...input, draft: { ...input.draft, message: "다른 내용" } }, { storage: ready, directory }), /동일한 저장 요청/);
  check("응답 유실 후 재시도는 동일 결과, 다른 내용의 같은 키는 거부");
  const financial = (s: ReturnType<typeof store.readState>) => JSON.stringify({
    customers: s.customers, ledger: s.voucherLedger, settings: s.settings, autoTags: s.autoTags,
    order: s.orders.map(x => ({ ...x, photos: [] })),
  });
  assert.equal(financial(original), financial(store.readState()));
  for (const id of sources) assert.deepEqual(fs.readFileSync(store.readState().photoFiles[id]!.path), png);
  check("원본·품목·단가·상태·완성일·정액권·태그·설정 불변");
  const shadow = store.readState(), garment = { ...o.items[0]!, id: "아직촬영하지않은품목" };
  const shadowOrder = shadow.orders.find(x => x.id === o.id)!;
  shadowOrder.items.push(garment);
  shadowOrder.photos.push({ ...result, id: "조합된결과", itemId: garment.id });
  let emitted = 0;
  assert(stageFirstPhotoTag(shadow, shadowOrder, garment, "새원본", () => { emitted++; }));
  shadowOrder.photos.push({ id: "새원본", itemId: garment.id, url: "", archivePath: "", createdAt: new Date().toISOString() });
  assert.equal(stageFirstPhotoTag(shadow, shadowOrder, garment, "다음원본", () => { emitted++; }), null);
  assert.equal(emitted, 1);
  check("조합 결과는 첫 촬영을 가로막지 않으며 실제 첫 촬영만 태그 발행");
  const beforeFailure = store.readState();
  let writes = 0, failureFile = "";
  assert.throws(() => service.saveComparison(o.id, { ...input, requestId: randomUUID() }, {
    storage: ready, directory, write(file, bytes) {
      fs.writeFileSync(file, bytes);
      if (++writes === 1) { failureFile = file; throw new Error("쓰기 실패 검증"); }
    },
  }), /쓰기 실패 검증/);
  assert.deepEqual(store.readState(), beforeFailure);
  assert(!fs.existsSync(failureFile));
  check("02 경로 부분 쓰기 실패 시 새 파일 회수 및 DB 롤백");
  assert.throws(() => service.saveComparison(o.id, { ...input, requestId: randomUUID(), draft: { ...input.draft, afterPhotoId: sources[0]! } }, { storage: ready, directory }), /서로 다른/);
  assert.throws(() => service.saveComparison(o.id, { ...input, requestId: randomUUID(), draft: { ...input.draft, marks: [{ ...input.draft.marks[0]!, x: .95 }] } }, { storage: ready, directory }), /영역 안/);
  store.transaction(s => { s.orders.find(x => x.id === o.id)!.photos.find(p => p.id === sources[1])!.quarantinedAt = new Date().toISOString(); });
  assert.throws(() => service.saveComparison(o.id, { ...input, requestId: randomUUID() }, { storage: ready, directory }), /격리되지 않은/);
  store.transaction(s => { delete s.orders.find(x => x.id === o.id)!.photos.find(p => p.id === sources[1])!.quarantinedAt; });
  check("같은 사진 중복·영역 밖 도형·격리 사진을 거부");
  const c2 = store.createCustomer({ name: "다른 고객", phone: "01000007722" });
  const other = store.createOrder({ customerId: c2.id, status: "received", paymentMethod: "cash", items: o.items });
  store.transaction(s => { s.orders.find(x => x.id === other.id)!.photos.push({ ...o.photos[0]!, id: "other-photo", itemId: "test-item", url: "/api/photos/other-photo", archivePath: "other", createdAt: new Date().toISOString() }); });
  assert.throws(() => service.saveComparison(o.id, { ...input, requestId: randomUUID(), draft: { ...input.draft, afterPhotoId: "other-photo" } }, { storage: ready, directory }), /같은 고객/);
  check("다른 고객 사진 교차 연결 차단");
  const folder = path.win32.basename(path.win32.dirname(result.archivePath));
  fs.mkdirSync(directory({}, folder, "intake"), { recursive: true });
  const oldCopy = path.join(directory({}, folder, "intake"), path.win32.basename(result.archivePath));
  fs.writeFileSync(oldCopy, png);
  store.transaction(s => {
    s.orders.find(x => x.id === o.id)!.photos.find(p => p.id === result.id)!.comparisonCopies!.push(
      path.win32.join(s.settings.intakePhotoPath ?? path.win32.join(s.settings.archiveRoot, "01_고객세탁사진"), folder, path.win32.basename(oldCopy)));
  });
  const newer = service.saveComparison(o.id, { ...input, requestId: randomUUID() }, { storage: ready, directory });
  assert.equal(newer.comparisonCopies?.length, 1);
  assert.deepEqual(fs.readFileSync(oldCopy), png);
  assert.equal(service.saveComparison(o.id, input, { storage: ready, directory }).id, result.id);
  check("이전 01 사본·기존 저장 재시도를 유지하고 새 결과만 02에 저장");
  fs.writeFileSync(path.join(directory({}, folder, "intake"), "추가원본.png"), png);
  const firstImport = service.importComparisonSources(o.id, { storage: ready, directory });
  const secondImport = service.importComparisonSources(o.id, { storage: ready, directory });
  assert.equal(firstImport.length, secondImport.length);
  assert.equal(firstImport.length, 3);
  assert(!firstImport.some(p => p.id === result.id));
  check("기존 폴더 사진 목록 연결·중복 차단·비교 결과를 원본 목록에서 제외");
  store.updateOrder(o.id, { archived: true });
  assert.throws(() => service.saveComparison(o.id, { ...input, requestId: randomUUID() }, { storage: ready, directory }), /먼저 복원/);
  check("보관된 접수의 비교 저장 차단");
  console.log(`세탁 전후 비교 격리 검사 ${n}개 통과`);
} finally {
  store.closeTestDatabase();
  fs.rmSync(root, { recursive: true, force: true });
}

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { dataRoot, findOrder, readState, transaction } from "./k99-store";
import { customerFolder, configuredPhotoPath, safeSegment } from "./k99-paths";
import { captureStorageStatus } from "./k99-capture-storage";
import { fail } from "./k99-types";
import { stageFirstPhotoTag } from "./k99-tag-policy";
import { autoTagFilePath } from "./k99-tags";
import { tagIssueUnits } from "./k99-tag-issues";
import { isXprinterPrinter } from "./k99-xprinter-worker";

export function saveCapture(orderId: string, input: { itemId: string; dataUrl: string; material: string; color: string; kind?: "intake" | "comparison" }) {
  const settings = readState().settings;
  const storage = captureStorageStatus(settings.archiveRoot, undefined, undefined, settings);
  if (!storage.ready) throw fail(storage.message, 409);
  const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(input.dataUrl);
  if (!match) throw fail("JPEG 또는 PNG 사진만 저장할 수 있습니다.");
  const bytes = Buffer.from(match[2]!, "base64");
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (!bytes.length || bytes.length > 10 * 1024 * 1024 || (match[1] === "jpeg" ? !jpeg : !png))
    throw fail("10MB 이하의 올바른 JPEG/PNG 사진이 필요합니다.");
  let savedFile = "";
  let savedTagFile = "";
  try {
    return transaction(state => {
      const order = findOrder(state, orderId);
      const item = order.items.find(i => i.id === input.itemId);
      if (!item) throw fail("촬영 품목을 찾을 수 없습니다.", 404);
      const material = input.material.trim(), color = input.color.trim();
      if (material.length > 100 || color.length > 100) throw fail("섬유 소재와 색상은 각각 100자 이하로 입력해 주세요.");
      const folder = customerFolder(new Date(order.createdAt), order.customerName, order.customerPhone);
      const kind = input.kind || "intake";
      // Windows 로컬 백엔드만 실제 설정 경로에 쓴다. 클라우드 대체 저장은 하지 않는다.
      const dir = configuredPhotoPath(state.settings, folder, kind);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const id = randomUUID();
      const time = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date()).replace(/\D/g, "");
      const filename = `${folder}_${safeSegment(item.name).slice(0, 40)}_${time}_${id}.${match[1] === "jpeg" ? "jpg" : "png"}`;
      savedFile = path.join(dir, filename);
      fs.writeFileSync(savedFile, bytes, { flag: "wx", mode: 0o600, flush: true });
      item.material = material; item.color = color;
      const photo = {
        id, itemId: item.id, url: `/api/photos/${id}`,
        archivePath: path.win32.join(dir, filename),
        createdAt: new Date().toISOString(),
        kind, material, color,
      };
      const xprinterUnits = isXprinterPrinter(state.settings.labelPrinter)
        ? tagIssueUnits(dataRoot, state, order).filter(u => u.itemId === item.id)
        : [];
      const alreadyIssuedOnXprinter = xprinterUnits.length > 0 && xprinterUnits.every(u => u.state === "submitted");
      if (kind !== "comparison" && !alreadyIssuedOnXprinter) stageFirstPhotoTag(state, order, item, id, (tagId, html) => {
        const file = autoTagFilePath(tagId);
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const fd = fs.openSync(file, "wx", 0o600);
        savedTagFile = file;
        try { fs.writeFileSync(fd, html, "utf8"); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      });
      order.photos.push(photo);
      state.photoFiles[id] = { path: savedFile, mime: match[1] === "jpeg" ? "image/jpeg" : "image/png" };
      return photo;
    });
  } catch (error) {
    if (savedTagFile) fs.rmSync(savedTagFile, { force: true });
    if (savedFile) fs.rmSync(savedFile, { force: true });
    throw error;
  }
}
export function getPhoto(id: string) {
  const state = readState();
  const file = state.photoFiles[id];
  if (!file || !fs.existsSync(file.path)) throw fail("사진을 찾을 수 없습니다.", 404);
  const photosRoot = path.join(dataRoot, "photos") + path.sep;
  const archivePath = state.orders.flatMap(o => o.photos).find(p => p.id === id)?.archivePath;
  const localArchive = process.platform === "win32" && archivePath
    && path.win32.isAbsolute(archivePath)
    && path.win32.normalize(file.path).toLowerCase() === path.win32.normalize(archivePath).toLowerCase();
  if (!path.resolve(file.path).startsWith(photosRoot) && !localArchive) throw fail("허용되지 않은 사진 경로입니다.", 403);
  return file;
}

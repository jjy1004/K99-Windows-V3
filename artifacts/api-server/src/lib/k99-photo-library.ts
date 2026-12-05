import { readState, transaction } from "./k99-store";
import { getPhoto } from "./k99-photos";
import { fail, type Annotation } from "./k99-types";
import { captureStorageStatus } from "./k99-capture-storage";

export function photoLibrary() {
  return readState().orders.flatMap(order => order.photos.map(photo => ({
    ...photo, kind: photo.kind ?? (photo.archivePath.includes("02_세탁전후사진") ? "comparison" as const : "intake" as const),
    orderId: order.id, orderNumber: order.number, customerName: order.customerName,
    itemName: order.items.find(i => i.id === photo.itemId)?.name ?? "이전 품목",
  })));
}
export function annotatePhoto(id: string, annotations: Annotation[]) {
  getPhoto(id);
  return transaction(state => {
    const photo = state.orders.flatMap(o => o.photos).find(p => p.id === id);
    if (!photo) throw fail("사진을 찾을 수 없습니다.", 404);
    photo.annotations = annotations;
    return photo;
  });
}
export function quarantinePhoto(id: string, restore: boolean, checkStorage = captureStorageStatus) {
  const s = readState().settings;
  const storage = checkStorage(s.archiveRoot, undefined, undefined, s);
  if (!storage.ready) throw fail(storage.message, 409);
  getPhoto(id);
  return transaction(state => {
    const photo = state.orders.flatMap(o => o.photos).find(p => p.id === id);
    if (!photo) throw fail("사진을 찾을 수 없습니다.", 404);
    if (restore) delete photo.quarantinedAt;
    else photo.quarantinedAt ??= new Date().toISOString();
    return photo;
  });
}

import assert from "node:assert/strict";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { readState, transaction, closeTestDatabase } from "./k99-store";
import { saveCapture, getPhoto } from "./k99-photos";
import { autoTagFilePath } from "./k99-tags";

if (process.env.NODE_ENV !== "test" || !process.env.K99_TEST_DATA_DIR) throw Error("격리 실행만 허용합니다.");
const id = randomUUID();
transaction(state => {
  const source = state.orders[0];
  state.orders.unshift({ ...structuredClone(source), id, number: "가상-태그구분", photos: [], items: [{ id: "가상-품목", name: "가상 셔츠", quantity: 1, price: 1000, category: "의류", note: "", material: "", color: "" }] });
  state.settings.tagEnabled = true; state.settings.laundryTagMode = "label";
});
const tags = () => (readState().autoTags ?? []).filter(tag => tag.orderId === id);
const photoInput = {
  itemId: "가상-품목", material: "면", color: "흰색",
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFOkAAAAASUVORK5CYII=",
};
try {
  const after = saveCapture(id, { ...photoInput, kind: "comparison" });
  assert.equal(after.kind, "comparison");
  assert.ok(fs.existsSync(getPhoto(after.id).path), "세탁 후 사진은 실제 격리 폴더에 저장");
  assert.equal(tags().length, 0, "첫 사진이 세탁 후여도 태그 미발행");
  saveCapture(id, { ...photoInput, kind: "comparison" });
  assert.equal(tags().length, 0);
  const before = saveCapture(id, photoInput);
  assert.equal(before.kind, "intake");
  assert.equal(tags().length, 1, "세탁 후 사진이 먼저 있어도 첫 일반 접수 촬영은 발행");
  assert.equal(tags()[0].firstPhotoId, before.id);
  saveCapture(id, { ...photoInput, kind: "comparison" });
  saveCapture(id, { ...photoInput, kind: "intake" });
  assert.equal(tags().length, 1, "세탁 후·일반 반복 촬영으로 중복 발행하지 않음");
  assert.equal(readState().orders.find(order => order.id === id)!.photos.length, 5);
  const html = fs.readFileSync(autoTagFilePath(tags()[0].id), "utf8");
  assert.ok(!html.includes("window.print()"), "일반 접수 자동 태그의 인쇄창 없는 문서 유지");
  console.info("통과: 실제 사진 저장의 세탁 후 태그 차단·이후 일반 접수 첫 태그·반복 촬영 중복 방지");
} finally {
  closeTestDatabase();
}

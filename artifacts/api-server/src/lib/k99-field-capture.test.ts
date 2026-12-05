import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SaveCaptureBody, CreateMobileSessionBody } from "@workspace/api-zod";
import { renderTagHtml } from "@workspace/k99-core/tags";

// 이 파일은 check-field-fixes.mjs의 격리 경로/저장 장치 모의 주입으로만 실행한다.
assert.equal(process.env.K99_FIELD_CAPTURE_SIMULATION, "1", "전용 격리 검사 실행기를 사용하세요");
process.env.NODE_ENV = "test";
const root = path.resolve("generated-artifacts", `field-capture-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store");
const { saveCapture } = await import("./k99-photos");
const { createMobileSession } = await import("./k99-mobile");
try {
  const customer = store.createCustomer({ name: "현장촬영검증", phone: "01000001234" });
  const item = { id: "shoe-only", name: "운동화 일반 세탁", category: "운동화", amountClass: "general" as const,
    price: 9000, quantity: 1, note: "", material: "", color: "" };
  const order = store.createOrder({ customerId: customer.id, status: "draft", paymentMethod: "cash", items: [item] });
  assert.equal(order.total, 9000);
  const input = { itemId: item.id, material: "", color: "", dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKZkAAAAASUVORK5CYII=" };
  assert(SaveCaptureBody.safeParse(input).success);
  assert(SaveCaptureBody.safeParse({ ...input, material: "면" }).success);
  assert(!SaveCaptureBody.safeParse({ ...input, color: "빨".repeat(101) }).success);
  assert(CreateMobileSessionBody.safeParse({ itemId: item.id, material: "", color: "" }).success);
  process.env.K99_FIELD_STORAGE_READY = "0";
  assert.throws(() => saveCapture(order.id, input), /로컬 저장 미연결/);
  assert.equal(store.readState().orders.find(o => o.id === order.id)!.photos.length, 0);
  process.env.K99_FIELD_STORAGE_READY = "1";
  const first = saveCapture(order.id, input);
  assert.equal(first.material, "");
  assert.equal(first.color, "");
  saveCapture(order.id, input);
  const second = { ...item, id: "shoe-premium", name: "운동화 프리미엄 세탁", amountClass: "premium" as const, price: 18000 };
  store.updateOrder(order.id, { items: [item, second] });
  createMobileSession(order.id, { itemId: second.id, material: "", color: "" });
  saveCapture(order.id, { ...input, itemId: second.id, material: "가죽" });
  let restored = store.readState().orders.find(o => o.id === order.id)!;
  assert.equal(restored.photos.length, 3);
  assert.equal(restored.items[1]!.name, second.name);
  assert.equal(restored.items[1]!.material, "가죽");
  const tags = store.readState().autoTags!.filter(t => t.orderId === order.id);
  assert.equal(tags.length, 2, "첫 사진만 발행, 반복 미발행, 다음 품목 첫 사진 재발행");
  assert.equal(tags[0]!.material, "");
  const ids = restored.photos.map(p => p.id);
  store.updateOrder(order.id, { items: restored.items.map(i => i.id === item.id ? { ...i, material: "울", color: "파랑" } : i) });
  restored = store.readState().orders.find(o => o.id === order.id)!;
  assert.deepEqual(restored.photos.map(p => p.id), ids, "소재·색상 변경 후에도 사진 연결 보존");
  assert.equal(restored.items[0]!.material, "울");
  for (const p of restored.photos) {
    const file = store.readState().photoFiles[p.id]!.path;
    assert(path.resolve(file).startsWith(root + path.sep));
    assert(fs.existsSync(file));
    assert(file.includes("현장촬영검증_1234"));
  }
  const doc = renderTagHtml(restored, store.readState().settings);
  for (const text of ["size:30mm 60mm", "width:30mm", "font-size:10pt", "품목 운동화", "소재 울", "색상 파랑", "<svg"]) assert(doc.includes(text), text);
  assert(!doc.includes("rotate("));
  const completed = store.updateOrder(order.id, { status: "received" });
  assert.equal(completed.total, 27000);
  assert.equal(completed.items.length, 2);
  assert.deepEqual(completed.photos.map(p => p.id), ids);
  console.log("격리 검사 통과: 소재·색상 공란/일부 선택, 운동화 단독 가접수·완료, 사진 복원, 첫 촬영 태그 규칙, 30mm 세로 문서. 실제 Windows 장비 검사는 아님.");
} finally {
  store.closeTestDatabase();
  fs.rmSync(root, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { DeleteCatalogItemBody } from "@workspace/api-zod";

process.env.NODE_ENV = "test";
const directory = path.resolve("generated-artifacts/catalog-removal-check", randomUUID());
process.env.K99_TEST_DATA_DIR = directory;
const store = await import("./k99-store");
const { catalogEntries, catalogIdentity, effectiveCatalog } = await import("./k99-catalog");
const { deleteCatalogItem, saveCatalogItem } = await import("./k99-management");
const router = (await import("../routes/k99-management")).default;
const app = express(); app.use(express.json()); app.use("/api", router);
app.use((error: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(error.status ?? 500).json({ error: error.message });
});
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address(); assert(address && typeof address !== "string");
const endpoint = `http://127.0.0.1:${address.port}/api/management/catalog/`;
let checks = 0;
const check = (message: string) => console.log(`확인 ${++checks}: ${message}`);
const request = (id: string, body: unknown) => fetch(endpoint + id, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const withoutCatalog = () => {
  const { catalogOverrides: _, ...rest } = store.readState(); return JSON.stringify(rest);
};
try {
  assert(!DeleteCatalogItemBody.safeParse({ expectedRevision: -1 }).success);
  assert(!DeleteCatalogItemBody.safeParse({}).success);
  check("삭제 요청은 0 이상 변경 버전을 필수 검증");
  const sweat = store.workspace().catalog.find(c => c.name === "스웨트")!;
  const knit = store.workspace().catalog.find(c => c.name === "니트·스웨터")!;
  const customer = store.createCustomer({ name: "가상 품목 보존 고객", phone: "01000009911" });
  const order = store.createOrder({ customerId: customer.id, status: "received", paymentMethod: "cash", items: [
    { id: randomUUID(), name: sweat.name, category: sweat.category, quantity: 2, price: 12345, note: "과거 저장값", material: "면", color: "흰색" },
  ] });
  store.updateOrder(order.id, { status: "ready" });
  store.transaction(state => {
    state.catalogOverrides = [
      { ...sweat, id: "duplicate-sweat-a", name: " 스웨트 ", price: 17000, premiumPrice: 26000, revision: 2 },
      { ...sweat, id: "duplicate-sweat-b", name: "스 웨트", price: 19000, premiumPrice: 28000, revision: 3 },
      { ...knit, id: "saved-knit-price", price: 12300, premiumPrice: 21300, revision: 0 },
    ];
  });
  const snapshot = store.readState(), untouched = withoutCatalog();
  const key = catalogIdentity(sweat);
  const active = effectiveCatalog(snapshot).filter(c => catalogIdentity(c) === key);
  assert.equal(catalogEntries(snapshot).filter(c => catalogIdentity(c) === key).length, 3);
  assert.equal(active.length, 1);
  assert.equal(active[0]!.id, "duplicate-sweat-b");
  assert.equal(active[0]!.price, 19000);
  assert.deepEqual(store.readState(), snapshot);
  check("스웨트 3건은 조회에서 1건으로 통합, 관리자 저장값·높은 버전 우선, 원본 데이터 불변");
  assert(effectiveCatalog(snapshot).some(c => c.name === "스웨터"));
  assert(effectiveCatalog(snapshot).some(c => c.name === "니트·스웨터"));
  assert.notEqual(catalogIdentity({ category: "상의", name: "특수" }), catalogIdentity({ category: "기타", name: "특수" }));
  check("다른 이름·다른 분류 품목은 임의 병합하지 않음");
  assert.equal(effectiveCatalog(snapshot).find(c => catalogIdentity(c) === catalogIdentity(knit))!.price, 12300);
  check("수정 버전이 낮더라도 관리자가 저장한 가격은 기본 단가보다 우선");
  assert.equal(catalogIdentity({ name: "SWEAT", category: "상의" }), catalogIdentity({ name: " sweat ", category: "상 의" }));
  assert.equal(catalogIdentity(sweat), catalogIdentity({ ...sweat, name: sweat.name.normalize("NFD") }));
  check("영문 대소문자·유니코드·공백 기준 일관성");
  let response = await request(active[0]!.id, { expectedRevision: 2 });
  assert.equal(response.status, 409); assert.deepEqual(store.readState(), snapshot);
  response = await request(active[0]!.id, {});
  assert.equal(response.status, 400); assert.deepEqual(store.readState(), snapshot);
  check("오래된 버전·잘못된 요청은 무변경 거절");
  response = await request(active[0]!.id, { expectedRevision: 3 });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { id: active[0]!.id });
  assert.equal(store.workspace().catalog.filter(c => catalogIdentity(c) === key).length, 0);
  const removed = store.readState().catalogOverrides!.filter(c => catalogIdentity(c) === key);
  assert.equal(removed.length, 3); assert(removed.every(c => c.deletedAt));
  assert.equal(removed.find(c => c.id === "duplicate-sweat-a")!.price, 17000);
  assert.equal(removed.find(c => c.id === "duplicate-sweat-b")!.price, 19000);
  assert.equal(withoutCatalog(), untouched);
  check("확인된 삭제는 중복 전체를 선택 목록에서 제외, 원래 가격·기존 접수·회원·장부·사진·설정 보존");
  assert.throws(() => saveCatalogItem(sweat.id, { ...sweat, premiumPrice: sweat.premiumPrice!, expectedRevision: sweat.revision ?? 0 }), /삭제된 품목/);
  assert.throws(() => deleteCatalogItem(active[0]!.id, 3), /이미 삭제/);
  check("오래 열린 편집기·중복 삭제로 삭제 품목이 재등장하지 않음");
  const sqlite = new DatabaseSync(path.join(directory, "preview.sqlite"), { readOnly: true });
  const disk = JSON.parse(sqlite.prepare("SELECT body FROM preview_state WHERE id=1").get()!.body as string);
  sqlite.close();
  assert.equal(effectiveCatalog(disk).filter(c => catalogIdentity(c) === key).length, 0);
  check("실제 SQLite 저장값을 다시 읽어도 기본 품목·중복이 재등장하지 않음");
  const recreated = saveCatalogItem("recreated-sweat", { name: "스웨트", category: sweat.category, price: 21000, premiumPrice: 30000, expectedRevision: 0 });
  assert.equal(effectiveCatalog(store.readState()).filter(c => catalogIdentity(c) === key).length, 1);
  assert.equal(recreated.price, 21000);
  assert.throws(() => saveCatalogItem("unwanted-duplicate", { ...recreated, name: " 스 웨트 ", expectedRevision: 0 }), /동일한 품목명/);
  check("삭제 후 명시적 신규 등록은 가능, 새 중복 등록은 방지");
  const edited = saveCatalogItem(recreated.id, { ...recreated, price: 22000, premiumPrice: 31000, expectedRevision: recreated.revision });
  assert.equal(edited.price, 22000);
  assert.throws(() => deleteCatalogItem(edited.id, recreated.revision), /다른 작업/);
  check("기존 변경 저장과 동시 수정·삭제 충돌 보호 유지");
  const shoes = effectiveCatalog(store.readState()).find(c => c.category === "운동화")!;
  deleteCatalogItem(shoes.id, shoes.revision ?? 0);
  assert(!store.workspace().catalog.some(c => c.id === shoes.id));
  assert.equal(withoutCatalog(), untouched);
  check("운동화도 동일 삭제 정책, 완료 접수의 품목·금액·총액 등 전체 업무 데이터 불변");
  console.log(`품목 삭제·중복 정리 격리 검사 ${checks}개 통과`);
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()));
  store.closeTestDatabase();
  fs.rmSync(directory, { recursive: true, force: true });
}

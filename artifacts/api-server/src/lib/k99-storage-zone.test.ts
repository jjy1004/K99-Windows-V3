import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const dir = path.resolve("generated-artifacts", `storage-zone-${randomUUID()}`);
process.env.NODE_ENV = "test";
process.env.K99_TEST_DATA_DIR = dir;

const store = await import("./k99-store");

try {
  const c = store.createCustomer({ name: "한미송", phone: "010-1234-5678", address: "", note: "" });
  const o1 = store.createOrder({
    customerId: c.id,
    items: [
      { id: "i-1", name: "듀엘경량점퍼(검정)", category: "아우터", quantity: 1, price: 15000, note: "", material: "", color: "" },
      { id: "i-2", name: "니트", category: "상의", quantity: 2, price: 8000, note: "", material: "", color: "" },
    ],
    paymentMethod: "unpaid",
    status: "received",
    note: "",
  });

  // 1) 여러 품목 A구역 일괄 지정 + 미일치 1건
  const res = store.assignStorageZones("A", [
    { receipt: o1.number, item: "i-1" },
    { receipt: o1.number, item: "i-2" },
    { receipt: "99999999999", item: "missing" },
  ]);
  assert.equal(res.zone, "A");
  assert.equal(res.updatedCount, 2);
  assert.equal(res.notFound.length, 1);

  const saved = store.workspace().orders.find(o => o.id === o1.id)!;
  assert.equal(saved.items[0]!.storageZone, "A");
  assert.equal(saved.items[1]!.storageZone, "A");
  assert.ok(saved.items[0]!.storageZoneUpdatedAt);
  // 금액·결제·상태 보존 확인
  assert.equal(saved.total, o1.total);
  assert.equal(saved.paymentMethod, "unpaid");
  assert.equal(saved.status, "received");

  // 2) C구역으로 변경 저장 및 동일 품목 중복 스캔 시 1건으로 정확히 집계되는지 확인
  const res2 = store.assignStorageZones("C", [
    { receipt: o1.number, item: "i-1" },
    { receipt: o1.number, item: "i-1" },
  ]);
  assert.equal(res2.updatedCount, 1);
  const saved2 = store.workspace().orders.find(o => o.id === o1.id)!;
  assert.equal(saved2.items[0]!.storageZone, "C");
  assert.equal(saved2.items[1]!.storageZone, "A");

  // 3) C구역 → B구역 → D구역 연속 재지정(이동) 확인
  const res3 = store.assignStorageZones("B", [{ receipt: o1.number, item: "i-1" }]);
  assert.equal(res3.updatedCount, 1);
  assert.equal(store.workspace().orders.find(o => o.id === o1.id)!.items[0]!.storageZone, "B");
  const res4 = store.assignStorageZones("D", [{ receipt: o1.number, item: "i-1" }]);
  assert.equal(res4.updatedCount, 1);
  const saved4 = store.workspace().orders.find(o => o.id === o1.id)!;
  assert.equal(saved4.items[0]!.storageZone, "D");
  assert.equal(saved4.items[1]!.storageZone, "A");
  assert.equal(saved4.total, o1.total);

  console.log("통과: 보관 구역 A~D 일괄 저장 · 중복 스캔 집계 정확도 · 기존 금액/상태/결제 보존 · 연속 재지정 덮어쓰기");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import fs from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

// 합성 데이터만 추가한다. 기존 고객·접수·사진은 수정하거나 삭제하지 않는다.
const root = "generated-artifacts/intake";
fs.mkdirSync(root, { recursive: true });
const db = new DatabaseSync("local-data/k99-v3-preview/preview.sqlite", { readOnly: true });
const snapshot = () => JSON.parse(db.prepare("SELECT body FROM preview_state WHERE id=1").get().body);
const before = snapshot();
const photoHashes = Object.fromEntries(Object.entries(before.photoFiles).map(([id, file]) =>
  [id, createHash("sha256").update(fs.readFileSync(file.path)).digest("hex")]));
const results = [];
const pass = (item) => results.push({ item, result: "통과" });
async function api(method, route, data, expected = 200) {
  const response = await fetch(`http://localhost:80/api${route}`, {
    method, headers: { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const value = await response.json();
  assert.equal(response.status, expected, `${method} ${route}: ${JSON.stringify(value)}`);
  return value;
}
const suffix = String(Date.now()).slice(-7);
const a = await api("POST", "/customers", { name: "접수검증동명", phone: `0101${suffix}`, address: "합성 시험 주소 가", note: "" }, 201);
const b = await api("POST", "/customers", { name: "접수검증동명", phone: `0102${suffix}`, address: "합성 시험 주소 나" }, 201);
assert.equal(a.phone.slice(-4), b.phone.slice(-4));
await api("PATCH", `/customers/${a.id}`, { address: "수정된 합성 주소", note: "주의: 합성 특이사항" });
let ws = await api("GET", "/workspace");
assert.equal(ws.customers.find(c => c.id === a.id).address, "수정된 합성 주소");
assert.equal(ws.customers.find(c => c.id === a.id).note, "주의: 합성 특이사항");
assert.equal(ws.customers.find(c => c.id === b.id).note, "");
pass("동명이인·동일 뒷번호 합성 고객과 고객별 주소·특이사항 저장 및 재조회");
await api("PATCH", `/customers/${a.id}`, { note: "" });
assert.equal((await api("GET", "/workspace")).customers.find(c => c.id === a.id).note, "");
pass("특이사항 빈 문자열로 지우기");
await api("POST", `/customers/${a.id}/voucher`, { amount: 100000, reason: "합성 접수 검사" });
const item = (id, name, price, quantity, amountClass) => ({ id, name, price, quantity, amountClass, category: "시험 분류", note: "", material: "", color: "" });
const input = { customerId: a.id, status: "draft", paymentMethod: "voucher", requestId: randomUUID(),
  items: [item("general", "일반 시험", 3000, 2, "general"), item("premium", "프리미엄 시험", 12000, 1, "premium"), item("free", "자유 시험", 700, 3, "general")] };
const [order, duplicate] = await Promise.all([api("POST", "/orders", input, 201), api("POST", "/orders", input, 201)]);
assert.equal(order.id, duplicate.id);
assert.equal(order.total, 20100);
await api("POST", "/orders", { ...input, customerId: b.id }, 409);
ws = await api("GET", "/workspace");
assert.equal(ws.orders.filter(o => o.id === order.id).length, 1);
assert.equal(ws.customers.find(c => c.id === a.id).balance, 100000);
pass("동시 가접수 생성 멱등성·다른 고객 재사용 차단·가접수 정액권 미차감");
const edited = [...order.items, { ...order.items[1], id: "copy", quantity: 2 }];
edited[0].quantity = 3;
edited[2].price = 900;
let updated = await api("PATCH", `/orders/${order.id}`, { items: edited, note: "합성 주문 메모" });
assert.equal(updated.total, 47700);
assert.equal(updated.items.filter(i => i.amountClass === "general").reduce((n, i) => n + i.price * i.quantity, 0), 11700);
assert.equal(updated.items.filter(i => i.amountClass === "premium").reduce((n, i) => n + i.price * i.quantity, 0), 36000);
updated = await api("PATCH", `/orders/${order.id}`, { items: edited.filter(i => i.id !== "copy") });
assert.equal(updated.total, 23700);
for (let n = 0; n < 3; n++) await api("PATCH", `/orders/${order.id}`, { status: "draft", items: updated.items });
ws = await api("GET", "/workspace");
assert.equal(ws.orders.find(o => o.id === order.id).total, 23700);
assert.equal(ws.customers.find(c => c.id === a.id).balance, 100000);
pass("수량·단가 변경·복제·삭제·가접수 반복 저장 및 분류·소계 왕복");
for (let n = 0; n < 2; n++) await api("PATCH", `/orders/${order.id}`, { status: "received" });
ws = await api("GET", "/workspace");
assert.equal(ws.customers.find(c => c.id === a.id).balance, 76300);
assert.equal(ws.customers.find(c => c.id === a.id).visits, 1);
await api("POST", "/orders", input, 201);
assert.equal((await api("GET", "/workspace")).customers.find(c => c.id === a.id).balance, 76300);
await api("PATCH", `/orders/${order.id}`, { status: "draft" }, 409);
const next = await api("POST", "/orders", { ...input, requestId: randomUUID() }, 201);
assert.notEqual(next.id, order.id);
pass("정식 확정·반복 확정·생성 재시도 중복 차감 방지 및 새 접수 별도 생성");
await api("POST", "/orders", { ...input, requestId: randomUUID(), items: [{ ...input.items[0], price: -1 }] }, 400);
pass("잘못된 금액 서버 거절");
const originalSettings = ws.settings;
const videos = { laundry: "https://example.invalid/laundry.mp4", dry: "https://example.invalid/dry",
  pricing: "", sneakers: "https://example.invalid/sneakers", waiting: "" };
try {
  const saved = await api("PUT", "/settings", { ...originalSettings, videos });
  assert.deepEqual(saved.videos, { ...originalSettings.videos, ...videos });
  const loaded = (await api("GET", "/workspace")).settings;
  assert.equal(loaded.videoUrl, originalSettings.videoUrl);
  assert.deepEqual(loaded.videos, saved.videos);
  await api("PUT", "/settings", { ...loaded, videos: { laundry: "javascript:alert(1)" } }, 400);
  await api("PUT", "/settings", { ...loaded, videos: { laundry: "https://user:pass@example.invalid/x" } }, 400);
  pass("영상별 독립 설정·빈 주소·기존 단일 주소 보존·위험 주소 거절");
} finally {
  await api("PUT", "/settings", { ...originalSettings, videos: Object.fromEntries(["laundry", "dry", "pricing", "sneakers", "waiting"].map(k => [k, originalSettings.videos?.[k] ?? ""])) });
}
const after = snapshot();
for (const c of before.customers) assert.deepEqual(after.customers.find(x => x.id === c.id), { ...c, address: c.address ?? "" });
for (const o of before.orders) assert.deepEqual(after.orders.find(x => x.id === o.id), { ...o, items: o.items.map(i => ({ ...i, amountClass: i.amountClass ?? "general" })) });
assert.deepEqual(after.photoFiles, before.photoFiles);
for (const [id, hash] of Object.entries(photoHashes))
  assert.equal(createHash("sha256").update(fs.readFileSync(after.photoFiles[id].path)).digest("hex"), hash);
db.close();
pass("검사 전 기존 고객·접수·사진 참조 및 사진 바이트 보존");
const report = { checkedAt: new Date().toISOString(), results,
  unverified: ["실제 운영체제 한글 조합", "실제 영상 주소 재생", "Windows 사진 저장", "운영 V2 전체 호환"] };
fs.writeFileSync(`${root}/api-verification.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

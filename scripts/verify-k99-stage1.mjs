import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createSingleRelaunch } from "../lib/k99-core/single-relaunch.mjs";
import { openV2Reader } from "../lib/k99-core/v2-database.mjs";
import { tagDocument } from "../lib/k99-core/tags.mjs";
import { customerFolder, archivePaths } from "../artifacts/api-server/src/lib/k99-paths.ts";

// Development preview only. This does not connect to a Windows store or V2 data.
const base = "http://localhost:80/api";
const results = [];
const out = path.resolve("generated-artifacts/stage1");
fs.mkdirSync(out, { recursive: true });
async function api(method, route, data, expected = 200) {
  const response = await fetch(base + route, {
    method, headers: { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const value = await response.json();
  assert.equal(response.status, expected, `${method} ${route}: ${JSON.stringify(value)}`);
  return value;
}
function passed(label) { results.push({ item: label, result: "통과" }); }
const ws = await api("GET", "/workspace");
assert.equal(ws.version, "3.0.0");
assert.equal(ws.mode, "development-preview");
assert.equal(ws.compatibility.writeEnabled, false);
passed("버전 3.0.0·시험 DB 분리·원본 쓰기 차단");

const customer = await api("POST", "/customers", {
  name: "검증용 고객", phone: `010${String(Date.now()).slice(-8)}`, note: "자동 검증용 가상 고객 · 실제 고객 아님",
}, 201);
await api("POST", `/customers/${customer.id}/voucher`, { amount: 20000, reason: "시험 충전" });
const order = await api("POST", "/orders", {
  customerId: customer.id, status: "draft", paymentMethod: "voucher",
  items: [{ id: "validation-item", name: "저장 검증 품목", category: "의류", quantity: 2, price: 5000, note: "시험용", material: "", color: "" }],
}, 201);
let current = await api("GET", "/workspace");
assert.equal(current.customers.find(c => c.id === customer.id).balance, 20000);
await api("PATCH", `/orders/${order.id}`, { status: "received" });
current = await api("GET", "/workspace");
assert.equal(current.customers.find(c => c.id === customer.id).balance, 10000);
await api("PATCH", `/orders/${order.id}`, { status: "received" });
current = await api("GET", "/workspace");
assert.equal(current.customers.find(c => c.id === customer.id).balance, 10000);
assert.equal(current.customers.find(c => c.id === customer.id).visits, 1);
await api("POST", `/customers/${customer.id}/voucher`, { amount: -10001, reason: "잔액 초과 차감 검증" }, 409);
await api("PATCH", `/orders/${order.id}`, { paymentMethod: "cash" });
current = await api("GET", "/workspace");
assert.equal(current.customers.find(c => c.id === customer.id).balance, 20000);
passed("고객 등록·가접수·접수 확정·정액권 자동차감·중복차감 방지·결제변경 환급·잔액초과 차단");

const selectedItems = order.items.map(i => ({ ...i, material: "면", color: "흰색" }));
await api("PATCH", `/orders/${order.id}`, { items: selectedItems });
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==", "base64");
const photo = await api("POST", `/orders/${order.id}/capture`, {
  itemId: "validation-item", material: "면", color: "흰색", dataUrl: `data:image/png;base64,${png.toString("base64")}`,
}, 201);
const file = await fetch("http://localhost:80" + photo.url);
assert.equal(file.status, 200);
assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
assert.ok(photo.archivePath.startsWith("D:\\K99과천매장\\01_고객세탁사진\\"));
assert.match(photo.archivePath, /\d{8}_검증용 고객_\d{4}\\/);
current = await api("GET", "/workspace");
assert.equal(current.orders.find(o => o.id === order.id).items[0].color, "흰색");
assert.equal(current.orders.find(o => o.id === order.id).photos.length, 1);
passed("소재·흰색 저장·사진 업로드·시험 폴더 자동저장·동일 바이트 재조회");

const session = await api("POST", `/orders/${order.id}/mobile-session`, { itemId: "validation-item", material: "면", color: "흰색" }, 201);
assert.ok(Date.parse(session.expiresAt) > Date.now());
assert.equal((await fetch("http://localhost:80" + session.path)).status, 200);
await api("POST", `/mobile/${session.token}/capture`, { dataUrl: `data:image/png;base64,${png.toString("base64")}` }, 201);
passed("휴대폰 만료형 촬영 링크·모바일 업로드 API");
for (const status of ["washing", "ready", "delivered"]) await api("PATCH", `/orders/${order.id}`, { status });
passed("세탁검수·완성검수·출고 상태 저장");

const fixture = path.join(out, "synthetic-v2.sqlite");
fs.rmSync(fixture, { force: true });
const db = new DatabaseSync(fixture);
db.exec("CREATE TABLE state(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE orders(id TEXT PRIMARY KEY,body TEXT NOT NULL); PRAGMA user_version=2");
db.prepare("INSERT INTO state VALUES (?,?)").run("unknown-v2-key", '{"알수없는필드":"보존","balance":12345}');
db.prepare("INSERT INTO metadata VALUES (?,?)").run("catalog", '{"revision":6}');
db.prepare("INSERT INTO orders VALUES (?,?)").run("sentinel", '{"customerId":"sentinel","unknownNested":{"keep":true}}');
db.close();
const bytesBefore = fs.readFileSync(fixture);
const hash = value => createHash("sha256").update(value).digest("hex");
const report = await api("POST", "/compatibility/inspect", { filename: "synthetic-v2.sqlite", base64: bytesBefore.toString("base64") });
assert.equal(report.status, "structure-found");
assert.equal(report.originalUnchanged, true);
assert.equal(report.writeEnabled, false);
assert.equal(report.tables.find(t => t.name === "orders").rows, 1);
const reader = openV2Reader(fixture);
assert.equal(reader.readState("unknown-v2-key"), '{"알수없는필드":"보존","balance":12345}');
assert.equal(reader.readOrderRaw("sentinel"), '{"customerId":"sentinel","unknownNested":{"keep":true}}');
reader.close();
assert.equal(hash(fs.readFileSync(fixture)), hash(bytesBefore));
passed("합성 V2 기본 구조 사본 읽기·미지 JSON 원문 조회·검사 전후 SHA-256 동일");

assert.equal(customerFolder(new Date("2026-12-01T00:00:00Z"), "시험고객", "010-1234-5678"), "20261201_시험고객_5678");
assert.equal(archivePaths("D:\\K99과천매장", "20261201_시험고객_5678", "comparison"),
  "D:\\K99과천매장\\02_세탁전후사진\\20261201_시험고객_5678");
passed("서울 날짜·고객명·뒷4자리·접수/전후 사진 폴더 규칙");
assert.throws(() => tagDocument({ enabled: false }), /사용함/);
const tag = tagDocument({ enabled: true, customerName: "<시험>", orderNumber: "시험1", items: selectedItems });
assert.ok(tag.includes("size:30mm") && tag.includes("&lt;시험&gt;"));
passed("태그 사용 설정·30mm 문서·문구 이스케이프");
let launches = 0, quits = 0, flushes = 0;
const restart = createSingleRelaunch({ isBusy: () => false, flush: async () => { flushes++; }, relaunch: async () => { launches++; }, quit: async () => { quits++; } });
await Promise.all([restart.request(), restart.request(), restart.request()]);
assert.equal(launches, 1); assert.equal(quits, 1); assert.equal(flushes, 1);
await assert.rejects(createSingleRelaunch({ isBusy: () => true, flush() {}, relaunch() {}, quit() {} }).request(), /촬영 중/);
passed("단일 재실행·동시 중복요청 차단·미완료 작업 보호");
const final = { checkedAt: new Date().toISOString(), environment: "독립 웹 개발 미리보기", results,
  excluded: ["실제 매장 V2 DB 읽기·쓰기", "Windows 카메라·풋스위치·D드라이브", "30mm 장비 출력", "문자·카카오 실제 발송", "Windows 설치·업데이트 적용"] };
fs.writeFileSync(path.join(out, "verification.json"), JSON.stringify(final, null, 2));
console.log(JSON.stringify(final, null, 2));

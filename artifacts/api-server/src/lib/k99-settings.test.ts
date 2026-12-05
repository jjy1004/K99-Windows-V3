import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AGE_BUCKETS, elapsedDays, priceTotal, renderMessage } from "@workspace/k99-core/policies";
import { renderTagHtml } from "@workspace/k99-core/tags";
import {
  GetWorkspaceResponse, SaveSettingsResponse, CreateCustomerResponse, CreateOrderResponse,
  UpdateOrderResponse, AdjustVoucherResponse, GetPhotoLibraryResponse, CreateBackupResponse,
  VerifyBackupResponse, GetBackupStatusResponse,
} from "@workspace/api-zod";

// 실제 미리보기/매장 DB를 수정하지 않는 격리 저장소.
process.env.NODE_ENV = "test";
const root = path.resolve(import.meta.dirname, "../../../../generated-artifacts", `settings-test-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store");
const photos = await import("./k99-photo-library");
const { captureStorageStatus } = await import("./k99-capture-storage");
const backups = await import("./k99-backups");
const { default: app } = await import("../app");
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address();
assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api`;
let checks = 0;
const check = (text: string) => { checks++; console.log(`확인 ${checks}: ${text}`); };
async function request(url: string, method = "GET", body?: unknown, status = 200) {
  const response = await fetch(base + url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}
try {
  const initial = GetWorkspaceResponse.parse(await request("/workspace"));
  assert.equal(initial.settings.labelPrinter, "TSC");
  assert.equal(initial.settings.backupHours, 24);
  assert.equal(initial.compatibility.status, "not-connected");
  check("TSC 기본 프로필·24시간 제안·매장 원본 미연결 표시");
  const updated = SaveSettingsResponse.parse(await request("/settings", "PUT", { ...initial.settings, discountEnabled: true, discountMinTotal: 10000, discountPercent: 10, footswitchKey: "F9", captureZoomKey: "F11", captureNextKey: "F10", captureZoomStep: 0.5, backupIncludePhotos: true, messages: { ...initial.settings.messages, ready: "{고객명}님 {접수번호} 완성 · {매장명}" } }));
  assert.equal(updated.settingsRevision, 1);
  await request("/settings", "PUT", initial.settings, 409);
  await request("/settings", "PUT", { ...updated, discountPercent: 101 }, 400);
  await request("/settings", "PUT", { ...updated, intakePhotoPath: "D:\\사진\\..\\다른곳" }, 400);
  await request("/settings", "PUT", { ...updated, messages: { ready: "{지원안함}" } }, 400);
  check("설정 저장·동시 덮어쓰기 차단·할인 및 경로/치환 변수 검증");
  const customer = CreateCustomerResponse.parse(await request("/customers", "POST", { name: "격리검증고객", phone: "010-0000-9099" }, 201));
  const item = { id: "item-test", name: "검증 셔츠", category: "일반", quantity: 2, price: 10000, note: "", material: "면", color: "흰색" };
  const order = CreateOrderResponse.parse(await request("/orders", "POST", { requestId: "isolated", customerId: customer.id, items: [item], status: "received", paymentMethod: "cash", delivery: true }, 201));
  assert.equal(order.subtotal, 20000); assert.equal(order.discountAmount, 2000); assert.equal(order.total, 18000); assert.equal(order.delivery, true);
  await request("/settings", "PUT", { ...updated, discountPercent: 30 });
  const unchanged = UpdateOrderResponse.parse(await request(`/orders/${order.id}`, "PATCH", { note: "메모 수정" }));
  assert.equal(unchanged.total, 18000);
  const edited = UpdateOrderResponse.parse(await request(`/orders/${order.id}`, "PATCH", { items: [{ ...item, quantity: 3 }] }));
  assert.equal(edited.total, 27000); assert.equal(edited.discountRate, 10);
  store.transaction(s => {
    const legacy = s.orders.find(o => o.id === order.id)!;
    legacy.total = 12345; delete legacy.discountRate; delete legacy.discountAmount; delete legacy.subtotal;
  });
  const metadataOnly = UpdateOrderResponse.parse(await request(`/orders/${order.id}`, "PATCH", { items: [{ ...item, quantity: 3, material: "견", color: "검정" }] }));
  assert.equal(metadataOnly.total, 12345);
  check("신규 접수 할인·배달 저장·기존 확정 금액/할인 기준 보존");
  await request(`/customers/${customer.id}/voucher`, "POST", { amount: 100000, reason: "시험", requestId: "voucher-1" });
  const charged = AdjustVoucherResponse.parse(await request(`/customers/${customer.id}/voucher`, "POST", { amount: 200000, reason: "시험", requestId: "voucher-2" }));
  assert.equal(charged.balance, 340000);
  const voucherOrder = CreateOrderResponse.parse(await request("/orders", "POST", { requestId: "voucher-order", customerId: customer.id, items: [item], status: "received", paymentMethod: "voucher" }, 201));
  assert.equal(voucherOrder.total, 14000);
  const remaining = GetWorkspaceResponse.parse(await request("/workspace")).customers.find(c => c.id === customer.id);
  assert.equal(remaining?.balance, 326000);
  check("10만→11만·20만→23만 보너스와 정책 할인·실제 정액권 차감 분리");
  const ready = UpdateOrderResponse.parse(await request(`/orders/${order.id}`, "PATCH", { status: "ready" }));
  assert(ready.readyAt);
  const same = UpdateOrderResponse.parse(await request(`/orders/${order.id}`, "PATCH", { note: "날짜 보존", delivery: false }));
  assert.equal(same.readyAt, ready.readyAt); assert.equal(same.delivery, false);
  const now = Date.parse("2026-12-01T03:00:00Z");
  for (const n of [0, 29, 30, 89, 90, 179, 180, 364, 365, 729, 730, 1000]) {
    const date = new Date(now - n * 86400000).toISOString();
    assert.equal(elapsedDays(date, undefined, now), n);
    assert.equal(AGE_BUCKETS.filter(b => n >= b.min && n <= b.max).length, 1);
  }
  const midnight = Date.parse("2026-12-01T15:00:00Z");
  const origin = new Date(midnight - 30 * 86400000).toISOString();
  assert.equal(elapsedDays(origin, undefined, midnight - 1), 29);
  assert.equal(elapsedDays(origin, undefined, midnight), 30);
  check("완성일 1회 기록·수정 시 보존·모든 보관 경계와 한국 자정 전환");
  const message = renderMessage(updated.messages!.ready!, { 고객명: "검증", 접수번호: order.number, 매장명: "시험매장" });
  assert.deepEqual(message.unresolved, []);
  assert(message.text.includes(order.number));
  assert.deepEqual(renderMessage("{예금주} {모름}", {}).unresolved, ["예금주", "모름"]);
  assert.equal(priceTotal(9999, 10, 10000).discountAmount, 0);
  check("전체 메시지 치환·미해결 변수 표시·할인 기준 미만 제외");
  const photoId = randomUUID();
  fs.mkdirSync(path.join(root, "photos"));
  const original = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  const file = path.join(root, "photos", `${photoId}.png`);
  fs.writeFileSync(file, original);
  store.transaction(state => {
    state.orders.find(o => o.id === order.id)!.photos.push({ id: photoId, itemId: item.id, url: `/api/photos/${photoId}`, archivePath: "D:\\K99과천매장\\02_세탁전후사진\\검증.png", createdAt: new Date().toISOString(), kind: "comparison" });
    state.photoFiles[photoId] = { path: file, mime: "image/png" };
  });
  const annotations = [
    { kind: "rectangle", x: .1, y: .1, w: .3, h: .3, text: "", fontSize: 16, color: "#ff0000" },
    { kind: "ellipse", x: .2, y: .2, w: .2, h: .2, text: "", fontSize: 16, color: "#ff0000" },
    { kind: "arrow", x: .1, y: .1, w: .9, h: .9, text: "", fontSize: 16, color: "#ff0000" },
    { kind: "text", x: .1, y: .1, w: .3, h: .1, text: "원본 보존", fontSize: 24, color: "#ff0000" },
  ];
  await request(`/photos/${photoId}/annotations`, "PUT", { annotations });
  const list = GetPhotoLibraryResponse.parse(await request("/photo-library"));
  assert.equal(list[0]?.kind, "comparison"); assert.equal(list[0]?.annotations?.length, 4); assert.equal(list[0]?.annotations?.[3]?.fontSize, 24);
  assert.deepEqual(fs.readFileSync(file), original);
  await request(`/photos/${photoId}/annotations`, "PUT", { annotations: [{...annotations[0],x:2}] }, 400);
  await request(`/photos/${photoId}/quarantine`, "POST", { restore: false }, 409);
  const simulatedLocal = (r: string) => captureStorageStatus(r, "win32", () => true);
  const hidden = photos.quarantinePhoto(photoId, false, simulatedLocal);
  assert(hidden.quarantinedAt);
  const restored = photos.quarantinePhoto(photoId, true, simulatedLocal);
  assert.equal(restored.quarantinedAt, undefined);
  assert.deepEqual(fs.readFileSync(file), original);
  assert.equal((await fetch(base + `/photos/${photoId}`)).status, 200);
  check("4종 사진 주석 저장·재조회·크기 검증·클라우드 격리 차단·모의 로컬 격리 복원·원본과 링크 보존");
  await request(`/orders/${order.id}/capture`, "POST", { itemId: item.id, material: "면", color: "흰색", dataUrl: `data:image/png;base64,${original.toString("base64")}`, kind: "comparison" }, 409);
  await request(`/orders/${order.id}/mobile-session`, "POST", { itemId: item.id, material: "면", color: "흰색", kind: "comparison" }, 409);
  check("클라우드에서 일반·모바일 촬영의 D드라이브 저장을 대체하지 않고 차단");
  const backup = CreateBackupResponse.parse(await request("/backups", "POST"));
  assert.equal(backup.verified, true); assert.equal(backup.photoCount, 1); assert.equal(backup.mode, "preview");
  const verified = VerifyBackupResponse.parse(await request(`/backups/${backup.id}/verify`, "POST"));
  assert(verified.verified);
  const state = store.readState();
  store.transaction(s => { s.customers[0]!.note = "백업 후 변경"; });
  await request(`/backups/${backup.id}/verify`, "POST");
  const status = GetBackupStatusResponse.parse(await request("/backups"));
  assert(status.lastSuccess); assert.equal(status.records.length, 1);
  const beforeDb = fs.readFileSync(path.join(status.path, backup.id, "preview.sqlite"));
  fs.appendFileSync(path.join(status.path, backup.id, "preview.sqlite"), "변조");
  await request(`/backups/${backup.id}/verify`, "POST", undefined, 409);
  fs.writeFileSync(path.join(status.path, backup.id, "preview.sqlite"), beforeDb);
  await request(`/backups/${backup.id}/verify`, "POST");
  assert.equal(state.settings.captureZoomKey, "F11");
  check("실제 SQLite+사진 백업·사본 무결성/원본 독립성·변조 탐지·상태 기록");
  store.transaction(s => {
    s.settings.backupEnabled = false;
    s.backupStatus = { lastSuccess: new Date(Date.now() - 48 * 3600000).toISOString() };
  });
  const stopDisabled = backups.startAutomaticBackups();
  assert.equal(backups.backupStatus().running, false); stopDisabled();
  store.transaction(s => { s.settings.backupEnabled = true; });
  const stopEnabled = backups.startAutomaticBackups();
  for (let i = 0; i < 100 && backups.backupStatus().running; i++) await new Promise(r => setTimeout(r, 10));
  stopEnabled();
  assert.equal(backups.backupStatus().records.length, 2);
  store.transaction(s => {
    s.photoFiles[photoId]!.path = path.join(root, "없는사진.png");
    s.backupStatus = { lastSuccess: new Date(Date.now() - 48 * 3600000).toISOString() };
  });
  const stopFailure = backups.startAutomaticBackups();
  for (let i = 0; i < 100 && backups.backupStatus().running; i++) await new Promise(r => setTimeout(r, 10));
  stopFailure();
  assert(backups.backupStatus().error);
  assert(backups.backupStatus().lastFailure);
  assert.equal(backups.backupStatus().records.length, 2);
  assert.equal(backups.verifyBackup(backup.id).verified, true);
  store.transaction(s => { s.photoFiles[photoId]!.path = file; });
  const failureTime = backups.backupStatus().lastFailure;
  await backups.createBackup();
  assert.equal(backups.backupStatus().lastFailure, failureTime);
  assert.equal(backups.backupStatus().error, undefined);
  check("자동 백업 사용/중지·주기 도달 실행·실패 상태 기록·기존 사본 보존");
  const tag = renderTagHtml({ number: order.number, customerName: customer.name, items: [item] }, { storeName: "시험", labelPrinter: "Xprinter XP-TT374B", tagMode: "print-dialog" });
  assert(tag.includes("Xprinter XP-TT374B")); assert(tag.includes("window.print")); assert(tag.includes("30mm")); assert(tag.includes("흰색"));
  check("30mm 공통 태그의 모델 프로필·소재·색상·선택한 OS 인쇄창 설정");
  console.log(`격리 검증 ${checks}개 항목 통과. 매장 원본과 미리보기 DB는 수정하지 않았습니다.`);
} finally {
  await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
  store.closeTestDatabase();
  fs.rmSync(root, { recursive: true, force: true });
}

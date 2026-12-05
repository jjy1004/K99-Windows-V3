/** 브라우저 통합 검증용 가상 자료만 추가/회수한다. 운영 DB에서는 실행하지 않는다. */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { createCustomer, createOrder, updateOrder, dataRoot, readState, transaction, workspace } from "./k99-store";

if (process.env.NODE_ENV === "production" || workspace().compatibility.status !== "not-connected")
  throw new Error("매장 원본 미연결 시험 모드에서만 검증 자료를 사용할 수 있습니다.");
const manifestFile = path.join(dataRoot, "browser-fixture.json");
function png() {
  const crc = (b: Buffer) => {
    let n = 0xffffffff;
    for (const byte of b) { n ^= byte; for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0); }
    return (n ^ 0xffffffff) >>> 0;
  };
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), checksum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); checksum.writeUInt32BE(crc(body));
    return Buffer.concat([size, body, checksum]);
  };
  const width = 800, height = 600, head = Buffer.alloc(13);
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc(height * (width * 3 + 1), 245);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) if (x % 100 < 2 || y % 100 < 2) {
      const offset = y * (width * 3 + 1) + 1 + x * 3;
      raw[offset] = 175; raw[offset + 1] = 190; raw[offset + 2] = 205;
    }
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR",head), chunk("IDAT",deflateSync(raw)), chunk("IEND",Buffer.alloc(0))]);
}
if (process.argv[2] === "seed" || process.argv[2] === "seed-grid") {
  if (fs.existsSync(manifestFile)) throw new Error("앞선 검증 자료를 먼저 회수하세요.");
  const key = randomUUID().slice(0, 6);
  const phone = `010-0000-${String(Date.now() % 10000).padStart(4, "0")}`;
  const customer = createCustomer({ name: `자동검증용${key}`, phone, note: "브라우저 검증용 가상 고객 · 실제 매장 자료 아님" });
  const order = createOrder({ requestId: `ui-${key}`, customerId: customer.id, items: [{ id: `ui-item-${key}`, name: "검증 셔츠", category: "일반", amountClass: "general", quantity: 1, price: 20000, note: "", material: "면", color: "흰색" }], status: "draft", paymentMethod: "cash" });
  const photoId = randomUUID(), file = path.join(dataRoot, "photos", `${photoId}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png(), { flag: "wx" });
  const s = readState().settings;
  fs.writeFileSync(manifestFile, JSON.stringify({
    customerId: customer.id, orderId: order.id, photoId, file,
    policy: { discountEnabled: s.discountEnabled, discountMinTotal: s.discountMinTotal, discountPercent: s.discountPercent },
  }), { flag: "wx", mode: 0o600 });
  transaction(state => {
    state.orders.find(o => o.id === order.id)!.photos.push({
      id: photoId, itemId: order.items[0]!.id, createdAt: new Date().toISOString(), url: `/api/photos/${photoId}`,
      archivePath: "가상 검증 이미지 · 매장 D드라이브 저장 아님", kind: "comparison", material: "면", color: "흰색",
    });
    state.photoFiles[photoId] = { path: file, mime: "image/png" };
  });
  let inspectionId = "", readyId = "";
  if (process.argv[2] === "seed-grid") {
    for (let n = 0; n < 73; n++) {
      const next = createOrder({ requestId: `ui-grid-${key}-${n}`, customerId: customer.id, items: [{ id: `ui-grid-item-${key}-${n}`, name: n % 2 ? "검증 운동화" : "검증 셔츠", category: "일반", amountClass: "general", quantity: n % 3 + 1, price: 9000, note: "", material: "면", color: "흰색" }], status: "received", paymentMethod: n % 2 ? "unpaid" : "cash", delivery: n % 3 === 0 });
      if (n < 33) { inspectionId ||= next.id; continue; }
      updateOrder(next.id, { status: "ready" }); readyId ||= next.id;
      if (n >= 68) {
        const days = [30, 90, 180, 365, 730][n - 68]!;
        transaction(s => { s.orders.find(o => o.id === next.id)!.readyAt = new Date(Date.now() - days * 86400000).toISOString(); });
      }
    }
  }
  console.log(JSON.stringify({ customerName: customer.name, orderId: order.id, photoId, inspectionId, readyId }));
} else if (process.argv[2] === "cleanup") {
  const m = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as { customerId: string; orderId: string; photoId: string; file: string; policy: {discountEnabled: boolean; discountMinTotal:number; discountPercent:number} };
  transaction(s => {
    const customer = s.customers.find(c => c.id === m.customerId);
    if (!customer?.name.startsWith("자동검증용")) throw new Error("검증 자료가 아니므로 회수하지 않습니다.");
    const orderIds = new Set(s.orders.filter(o => o.customerId === m.customerId).map(o => o.id));
    s.orders = s.orders.filter(o => !orderIds.has(o.id));
    s.customers = s.customers.filter(c => c.id !== m.customerId);
    s.voucherLedger = s.voucherLedger.filter(l => l.customerId !== m.customerId);
    s.autoTags = s.autoTags?.filter(t => !orderIds.has(t.orderId));
    delete s.photoFiles[m.photoId];
    // 이 검증에서 설정한 값일 때만 되돌린다. 다른 화면에서 변경한 정책은 유지한다.
    if (s.settings.discountEnabled === true && s.settings.discountMinTotal === 10000 && s.settings.discountPercent === 10) {
      Object.assign(s.settings, m.policy);
      s.settings.settingsRevision = (s.settings.settingsRevision ?? 0) + 1;
    }
  });
  fs.rmSync(m.file, { force: true }); fs.rmSync(manifestFile);
  console.log("가상 고객·접수·주석 이미지만 회수했습니다. 기존 자료는 유지했습니다.");
} else throw new Error("seed 또는 cleanup을 지정하세요.");

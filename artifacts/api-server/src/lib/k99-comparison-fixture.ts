/** 가상 UI 검증 자료. 앱의 촬영/로컬 저장 성공을 가장하지 않는다. */
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { dataRoot, readState, transaction, createCustomer, createOrder, updateOrder } from "./k99-store";
import { pngCrc } from "./k99-comparison-png";

const manifestPath = path.join(dataRoot, "comparison-ui-fixture.json");
const digest = () => {
  const s = readState();
  return createHash("sha256").update(JSON.stringify({
    customers: s.customers, orders: s.orders, settings: s.settings,
    files: s.photoFiles, ledger: s.voucherLedger, tags: s.autoTags,
  })).digest("hex");
};
function png(after: boolean) {
  const width = 600, height = 800, raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const shirt = y > 180 && y < 660 && x > 175 && x < 425 ||
      y > 175 && y < 350 && (x > 75 && x < 190 || x > 410 && x < 525);
    let rgb = shirt ? [244, 243, 232] : [222, 224, 225];
    if (!after && shirt) {
      const d = ((x - 340) / 70) ** 2 + ((y - 400) / 40) ** 2;
      if (d < 1.1) rgb = d < .65 ? [166, 128, 82] : [196, 168, 126];
    }
    if (shirt && x > 295 && x < 305) rgb = [220, 220, 213];
    if ((x - 300) ** 2 / 1600 + (y - 180) ** 2 / 900 < 1) rgb = [222, 224, 225];
    const i = y * (width * 4 + 1) + x * 4 + 1;
    raw[i] = rgb[0]!; raw[i + 1] = rgb[1]!; raw[i + 2] = rgb[2]!; raw[i + 3] = 255;
  }
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type), b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length); t.copy(b, 4); data.copy(b, 8);
    b.writeUInt32BE(pngCrc(Buffer.concat([t, data])), data.length + 8); return b;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
if (process.argv[2] === "seed") {
  if (fs.existsSync(manifestPath)) throw new Error("이전 검증 자료를 먼저 회수해 주세요.");
  const original = digest(), token = randomUUID().slice(0, 6);
  let phone = "";
  do { phone = `010${Math.floor(10000000 + Math.random() * 89999999)}`; } while (readState().customers.some(c => c.phone.replace(/\D/g, "") === phone));
  const c = createCustomer({ name: `전후검증${token}`, phone, note: "실제 고객·촬영 사진이 아닌 UI 검증 자료" });
  const o = createOrder({ customerId: c.id, status: "received", paymentMethod: "cash", items: [
    { id: randomUUID(), name: "전후 검증용 셔츠", category: "일반", quantity: 1, price: 9000, note: "", material: "면", color: "흰색" },
  ] });
  updateOrder(o.id, { status: "ready" });
  const dir = path.join(dataRoot, "photos", `comparison-fixture-${randomUUID()}`);
  fs.mkdirSync(dir, { recursive: true });
  const ids = [randomUUID(), randomUUID()];
  transaction(s => {
    ids.forEach((id, i) => {
      const file = path.join(dir, i ? "after-fixture.png" : "before-fixture.png");
      fs.writeFileSync(file, png(!!i));
      s.orders.find(x => x.id === o.id)!.photos.push({
        id, itemId: o.items[0]!.id, url: `/api/photos/${id}`, archivePath: file,
        createdAt: new Date().toISOString(), kind: i ? "comparison" : "intake", material: "면", color: "흰색",
      });
      s.photoFiles[id] = { path: file, mime: "image/png" };
    });
  });
  fs.writeFileSync(manifestPath, JSON.stringify({ original, customerId: c.id, orderId: o.id, ids, dir }), { mode: 0o600 });
  console.log(JSON.stringify({ customerName: c.name, orderId: o.id, sourceIds: ids }));
} else if (process.argv[2] === "cleanup") {
  if (!fs.existsSync(manifestPath)) throw new Error("회수할 검증 자료 목록이 없습니다.");
  const f = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const allowed = path.join(dataRoot, "photos") + path.sep;
  if (!path.resolve(f.dir).startsWith(allowed) || !path.basename(f.dir).startsWith("comparison-fixture-"))
    throw new Error("검증 사진 경로를 확인해 주세요.");
  transaction(s => {
    const order = s.orders.find(o => o.id === f.orderId);
    if (order && order.customerId !== f.customerId) throw new Error("검증 고객 식별자가 다릅니다.");
    for (const p of order?.photos ?? []) delete s.photoFiles[p.id];
    s.orders = s.orders.filter(o => o.id !== f.orderId);
    if (s.orders.some(o => o.customerId === f.customerId)) throw new Error("다른 접수가 있어 고객은 회수하지 않았습니다.");
    s.customers = s.customers.filter(c => c.id !== f.customerId);
    s.voucherLedger = s.voucherLedger.filter(v => v.customerId !== f.customerId);
    if (s.autoTags) s.autoTags = s.autoTags.filter(t => t.orderId !== f.orderId);
  });
  fs.rmSync(f.dir, { recursive: true });
  const preserved = digest() === f.original;
  fs.rmSync(manifestPath);
  console.log(JSON.stringify({ fixtureRemoved: true, existingDataUnchanged: preserved, sequenceNotRewound: true }));
  if (!preserved) process.exitCode = 1;
} else throw new Error("seed 또는 cleanup을 지정해 주세요.");

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { renderTagHtml } from "@workspace/k99-core/tags";

assert.equal(process.env.K99_FIELD_CAPTURE_SIMULATION, "1");
process.env.NODE_ENV = "test";
const root = path.resolve("generated-artifacts", `capture-followup-${randomUUID()}`);
process.env.K99_TEST_DATA_DIR = root;
process.env.K99_FIELD_STORAGE_READY = "1";
const store = await import("./k99-store");
const mobile = await import("./k99-mobile");
const { createMobileGateway, isPrivateMobileAddress } = await import("./k99-mobile-gateway");
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKZkAAAAASUVORK5CYII=";
const item = { id: "test-item-a", name: "니트", category: "상의", amountClass: "general" as const,
  price: 9000, quantity: 1, note: "", material: "", color: "" };
const host = "192.168.1.25:47994";
const server = createMobileGateway(() => [host]).listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address();
assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}`;
const request = (url: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers); headers.set("Host", host);
  return new Promise<Response>((resolve, reject) => {
    const req = httpRequest(base + url, { method: init.method ?? "GET", headers: Object.fromEntries(headers.entries()) }, res => {
      const parts: Buffer[] = [];
      res.on("data", (data: Buffer) => parts.push(data));
      res.on("end", () => resolve(new Response(Buffer.concat(parts), { status: res.statusCode })));
    });
    req.on("error", reject);
    req.end(typeof init.body === "string" ? init.body : undefined);
  });
};
try {
  let number = 1082821000;
  const phone = () => { while (store.readState().customers.some(c => c.phone === `0${number}`)) number++; return `0${number++}`; };
  const a = store.createCustomer({ name: "전환검사갑", phone: phone() });
  const order = store.createOrder({ customerId: a.id, status: "draft", paymentMethod: "cash", items: [item, { ...item, id: "test-item-b", name: "바지", price: 15000 }] });
  mobile.configureMobileEndpoint(() => `http://${host}`);
  let ownerAllowed = true;
  const session = mobile.createMobileSession(order.id, { itemId: item.id, material: "폴리에스테르", color: "유색" }, async () => {
    if (!ownerAllowed) throw Object.assign(new Error("발급 계정 사용 중지"), { status: 403 });
  });
  assert.equal(session.path, `http://${host}/api/mobile/${session.token}`);
  assert(isPrivateMobileAddress("172.16.0.1"));
  for (const value of ["127.0.0.1", "0.0.0.0", "8.8.8.8", "172.32.0.1", "192.168.1.999"]) assert(!isPrivateMobileAddress(value));
  assert.equal((await request("/api/workspace")).status, 404, "휴대폰 서버는 업무 DB API를 노출하지 않는다");
  assert.equal((await request(session.path.replace(`http://${host}`, ""), { headers: { Origin: "https://outside.invalid" } })).status, 403);
  assert.equal((await fetch(base + "/api/workspace")).status, 403, "허용하지 않은 Host 차단");
  assert.equal((await request("/api/mobile/만료된토큰")).status, 410);
  const endpoint = `/api/mobile/${session.token}`;
  assert.equal((await request(endpoint)).status, 200);
  const capture = () => request(endpoint + "/capture", { method: "POST", headers: { "Content-Type": "application/json", Origin: `http://${host}` }, body: JSON.stringify({ dataUrl: png }) });
  assert.equal((await capture()).status, 201);
  assert.equal((await capture()).status, 201);
  const saved = store.readState().orders.find(o => o.id === order.id)!;
  assert.equal(saved.photos.length, 2);
  ownerAllowed = false;
  assert.equal((await request(endpoint)).status, 403, "발급 계정 정지는 이미 열린 촬영 연결도 거절");
  assert.equal((await capture()).status, 410, "거절된 촬영 토큰은 폐기");
  ownerAllowed = true;
  assert.equal((await request(endpoint)).status, 410, "계정 복구 후에도 폐기한 촬영 토큰은 재사용 불가");
  assert.equal(store.readState().orders.find(o => o.id === order.id)!.photos.length, 2);
  assert.equal(saved.items[0]!.material, "폴리에스테르");
  assert.equal(saved.items[0]!.color, "유색");
  assert.equal(store.readState().autoTags?.filter(t => t.orderId === order.id).length, 1);
  for (const material of ["면", "울", "실크", "나일론", "가죽", "폴리에스테르"]) {
    for (const color of ["흰색", "유색"]) {
      const html = renderTagHtml({ ...saved, items: [{ ...item, material, color }] }, store.readState().settings);
      assert(html.includes(`소재 ${material}`)); assert(html.includes(`색상 ${color}`));
      assert(html.includes("size:30mm 60mm"));
    }
  }
  const blank = renderTagHtml({ ...saved, items: [item] }, store.readState().settings);
  assert(!blank.includes("미지정") && !blank.includes('class="s">소재') && !blank.includes('class="s">색상'));
  const b = store.createCustomer({ name: "전환검사을", phone: phone() });
  store.createOrder({ customerId: b.id, status: "draft", paymentMethod: "cash", items: [
    { ...item, id: "test-item-c" }, { ...item, id: "test-item-d", name: "운동화", category: "운동화", price: 18000 }] });
  const c = store.createCustomer({ name: "삭제검사", phone: phone() });
  store.createOrder({ customerId: c.id, status: "draft", paymentMethod: "cash", items: [{ ...item, id: "test-item-e" }] });
  const fixture = store.workspace();
  fixture.customers = fixture.customers.filter(customer => [a.id, b.id, c.id].includes(customer.id));
  fixture.orders = fixture.orders.filter(o => [a.id, b.id, c.id].includes(o.customerId));
  fixture.orders.forEach(o => o.photos.forEach(p => { p.url = png; }));
  const out = path.resolve("generated-artifacts/capture-followup-check");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "workspace-fixture.json"), JSON.stringify(fixture));
  console.log("통과: 사설망 QR 주소·null/루프백 차단·휴대폰 전용 경로·Host/Origin 차단·토큰 만료·휴대폰 첫 촬영만 태그·6종/2색 및 공란 태그. 실제 LAN 장비 검사는 아님.");
} finally {
  mobile.configureMobileEndpoint();
  await new Promise<void>(resolve => server.close(() => resolve()));
  store.closeTestDatabase();
  fs.rmSync(root, { recursive: true, force: true });
}

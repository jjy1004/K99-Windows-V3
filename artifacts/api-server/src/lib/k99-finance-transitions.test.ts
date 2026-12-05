import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { ImportCustomerProfilesResponse, QueryFinanceResponse } from "@workspace/api-zod";
import { financeReport } from "./k99-finance";
const root = path.resolve("generated-artifacts", `finance-transitions-${randomUUID()}`);
process.env.NODE_ENV = "test"; process.env.K99_TEST_DATA_DIR = root;
const store = await import("./k99-store");
const result: string[] = [];
try {
  store.transaction(s => { s.customers = []; s.orders = []; s.voucherLedger = []; s.settings.backupEnabled = false; s.settings.discountEnabled = false; });
  const before = store.readState().settings, videos = { laundry: "https://example.invalid/가상_세탁.mp4", dry: "https://example.invalid/dry.mp4", pricing: "https://example.invalid/pricing.mp4", sneakers: "https://example.invalid/shoe.mp4", waiting: "https://example.invalid/wait.mp4" };
  store.saveSettings({ ...before, videos });
  assert.deepEqual(store.readState().settings.videos, videos);
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", `import{DatabaseSync}from'node:sqlite';const d=new DatabaseSync(process.argv[1],{readOnly:true});const s=JSON.parse(d.prepare('select body from preview_state where id=1').get().body);if(Object.keys(s.settings.videos).length!==5||!s.settings.videos.waiting.includes('wait.mp4'))process.exitCode=1;d.close();`, path.join(root, "preview.sqlite")]);
  assert.equal(child.status, 0);
  result.push("영상 5주소 실제 저장·별도 프로세스 재조회 일치(외부 재생 요청 없음)");
  assert.throws(() => store.saveSettings({ ...store.readState().settings, videos: { ...videos, dry: "http://example.invalid/not-safe" } }));
  assert.deepEqual(store.readState().settings.videos, videos);
  result.push("잘못된 영상 주소 저장 거절·기존 영상 연결 보존");
  const editBase = store.readState().settings;
  store.saveSettings({ ...editBase, storeName: "가상 동시 변경 매장" });
  assert.throws(() => store.saveSettings({ ...store.readState().settings, settingsRevision: editBase.settingsRevision, videos: { ...videos, laundry: "https://example.invalid/old-editor.mp4" } }));
  assert.deepEqual(store.readState().settings.videos, videos);
  assert.equal(store.readState().settings.storeName, "가상 동시 변경 매장");
  result.push("영상 편집 시작 버전이 오래되면 최신 설정 본문을 보냈어도 저장 거절·다른 창 변경 보존");
  const c = store.createCustomer({ name: "가상 결제변경 검증", phone: "010-0000-7755" });
  store.adjustVoucher(c.id, 100000, "가상 충전");
  const order = store.createOrder({ customerId: c.id, status: "received", paymentMethod: "voucher",
    items: [9000,18000,9000].map((price, i) => ({ id: `p-${i}`, name: `가상${i}`, price, quantity: 1, category: "검증", note: "", material: "", color: "" })) });
  const query = () => financeReport(store.readState(), { mode: "year", period: new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()).slice(0,4), customer: "", number: "", status: "", payment: "" });
  const balance = () => store.readState().customers[0]!.balance;
  assert.equal(balance(), 74000);
  store.updateOrder(order.id, { paymentMethod: "cash" }); assert.equal(balance(), 110000);
  assert.equal(query().total, 36000); assert.equal(query().voucherCharged, 0); assert.equal(query().paidAmount, 100000); assert.equal(query().unknownCredits, 36000);
  store.updateOrder(order.id, { paymentMethod: "voucher" }); assert.equal(balance(), 74000);
  assert.equal(query().total, 36000); assert.equal(query().voucherCharged, 36000);
  result.push("정액권↔현금 변경 시 잔액 정산·접수 금액 불변·환급 증가를 구매액으로 오인하지 않음");
  // 실제 관리 라우터와 생성된 요청·응답 계약을 임시 로컬 HTTP 서버에서 검사한다.
  // 정식 서비스나 공유 DB의 실행 설정·포트는 바꾸지 않는다.
  const { default: express } = await import("express"), { default: router } = await import("../routes/k99-management");
  const app = express(); app.use(express.json()); app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  try {
    const address = server.address(); assert(address && typeof address !== "string");
    const post = (route: string, body: unknown) => fetch(`http://127.0.0.1:${address.port}/api/management/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const body = { requestId: randomUUID(), updateExisting: false, rows: [{ name: "가상 API명부", phone: "010-0000-7799", address: "가상 주소", note: "가상 메모" }] };
    const first = await post("customers/import", body); assert.equal(first.status, 200);
    const firstResult = ImportCustomerProfilesResponse.parse(await first.json()); assert.equal(firstResult.created, 1);
    const replay = await post("customers/import", body); assert.equal(replay.status, 200); assert.deepEqual(await replay.json(), firstResult);
    assert.equal(store.readState().customers.length, 2);
    const duplicate = await post("customers/import", { ...body, requestId: randomUUID(), rows: [{ ...body.rows[0], name: "덮어쓰기 금지" }] });
    assert.equal(duplicate.status, 200); assert.equal(ImportCustomerProfilesResponse.parse(await duplicate.json()).unchanged, 1);
    assert.equal(store.readState().customers.find(x => x.phone.replace(/\D/g,"") === "01000007799")?.name, "가상 API명부");
    const report = await post("finance/query", { mode: "year", period: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0,4), customer: "", number: "", status: "", payment: "" });
    assert.equal(report.status, 200); const data = QueryFinanceResponse.parse(await report.json());
    assert.equal(data.total, 36000); assert.equal(data.orders[0]!.voucherCharged, 36000);
    result.push("실제 관리 라우터 HTTP: 유효 행 등록·재전송 방지·기존 건너뛰기·금융 응답 계약 일치(격리 DB)");
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
} finally {
  store.closeTestDatabase(); fs.rmSync(root, { recursive: true, force: true });
  fs.writeFileSync("generated-artifacts/k99-audit-evidence/영상_결제변경_검사.json", JSON.stringify({ root, result, removed: !fs.existsSync(root), externalPlayback: false }, null, 2));
}
result.forEach(s => console.log(`통과 · ${s}`));

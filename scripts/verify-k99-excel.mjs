import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";

const root = process.cwd();
const backendRequire = createRequire(path.join(root, "artifacts/api-server/package.json"));
const frontendRequire = createRequire(path.join(root, "artifacts/k99-v3/package.json"));
const { build } = backendRequire("esbuild");
const output = path.join(root, "generated-artifacts/stage1/export-check.cjs");
await build({
  entryPoints: [path.join(root, "artifacts/k99-v3/src/lib/k99.ts")],
  outfile: output, bundle: true, platform: "node", format: "cjs", logLevel: "silent",
});
let writtenBlob;
const oldCreate = URL.createObjectURL, oldRevoke = URL.revokeObjectURL;
URL.createObjectURL = blob => { writtenBlob = blob; return "blob:검증"; };
URL.revokeObjectURL = () => {};
globalThis.document = {
  createElement: () => ({ click() {}, remove() {} }),
  body: { appendChild() {} },
};
const { downloadCustomerHistory } = backendRequire(output);
const c = { id: "excel-fixture", name: "=1+1", phone: "010-0000-0000", note: "검증 가상 고객", visits: 1, balance: 12345, lastVisit: "2026-12-01" };
const o = {
  id: "excel-order", number: "시험", customerId: c.id, customerName: c.name, customerPhone: c.phone,
  createdAt: "2026-12-01", status: "received", paymentMethod: "cash", total: 7000, note: "엑셀 검증", photos: [],
  items: [{ id: "excel-item", name: "와이셔츠", category: "상의", quantity: 2, price: 3500, note: "", material: "면", color: "흰색" }],
};
try {
  await downloadCustomerHistory([c], [o]);
  assert.ok(writtenBlob);
  const ExcelJS = frontendRequire("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await writtenBlob.arrayBuffer()));
  assert.equal(workbook.worksheets.length, 2);
  assert.equal(workbook.getWorksheet("고객 목록").getCell("A2").value, "=1+1");
  assert.equal(workbook.getWorksheet("고객 목록").getCell("A2").type, ExcelJS.ValueType.String);
  assert.equal(workbook.getWorksheet("고객 접수 이력").getCell("H2").value, 2);
  assert.equal(workbook.getWorksheet("고객 접수 이력").getCell("J2").value, 7000);
  assert.equal(workbook.getWorksheet("고객 접수 이력").getCell("L2").value, "흰색");
  fs.writeFileSync(path.join(root, "generated-artifacts/stage1/excel-verification.json"), JSON.stringify({
    result: "통과", checks: ["실제 XLSX 생성·다시 열기", "고객 목록·고객 접수 이력 두 시트", "품목별 수량·금액·흰색", "수식으로 시작하는 고객명을 문자열로 보존"],
    excluded: ["브라우저 다운로드 클릭 자동화"],
  }, null, 2));
  console.log("엑셀 검증 통과: XLSX 생성·재열기, 두 시트, 수량·금액·흰색, 수식주입 방어");
} finally {
  URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke;
  delete globalThis.document;
}

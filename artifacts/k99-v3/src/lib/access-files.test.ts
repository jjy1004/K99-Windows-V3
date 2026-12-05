import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { parseCsv, parseRosterFile, rosterPhone, safeCell, downloadRosterTemplate, ROSTER_HEADERS } from "./access-files";

assert.deepEqual(parseCsv('\uFEFF이름,휴대폰번호\r\n"가,나","00000000001"\r\n"줄\n바꿈","따옴""표"\r\n'), [
  ["이름", "휴대폰번호"], ["가,나", "00000000001"], ["줄\n바꿈", '따옴"표'],
]);
assert.throws(() => parseCsv('"안 닫힘'));
for (const value of ["=1+1", " +1", "\t이름", "-1", "@함수", "\n=1"]) assert.ok(safeCell(value).startsWith("'"));
assert.equal(safeCell("00000000001"), "00000000001");
const password = ' 공백,"문자" 비밀번호 ';
const csv = `${ROSTER_HEADERS.join(",")}\r\n임시 검증,00000000001,"${password.replace(/"/g, '""')}",정회원,임시 매장`;
const rows = await parseRosterFile(new File([csv], "임시.csv"));
assert.equal(rows[0]!.password, password); assert.equal(rows[0]!.phone, "00000000001");
assert.equal(rows[0]!.role, "member");
const { default: ExcelJS } = await import("exceljs");
const book = new ExcelJS.Workbook(), sheet = book.addWorksheet("임시");
sheet.addRow([...ROSTER_HEADERS]); sheet.addRow(["임시 검증", "00000000001", password, "관리자", "임시"]);
const xlsx = await book.xlsx.writeBuffer();
assert.equal((await parseRosterFile(new File([xlsx], "임시.xlsx")))[0]!.password, password);
assert.equal(rosterPhone("031-000-0000 / 010-0000-0001", 2), "01000000001");
assert.equal(rosterPhone("010-0000-0002 / 010-0000-0003", 2), "01000000002");
assert.equal(rosterPhone("010.0000.0004", 2), "01000000004");
assert.equal(rosterPhone("+82 10-0000-0005", 2), "01000000005");
assert.throws(() => rosterPhone("031-000-0000 / 02-000-0000", 2));
const originalLayout = new ExcelJS.Workbook();
const originalSheet = originalLayout.addWorksheet("일반");
originalSheet.addRow(["회원번호", "회원이름", "전화번호", "주소", "비번", "엔진", "구분"]);
originalSheet.addRow([1, "검증 정회원", "031-000-0000 / 010-0000-0001", "수집 제외", password, "수집 제외", "일반회원"]);
const adminSheet = originalLayout.addWorksheet("관리자");
adminSheet.addRow(["성명", "전화번호", "암호", "역할"]);
adminSheet.addRow(["검증 관리자", "010-0000-0002 / 010-0000-0003", password, "총괄 관리자"]);
const layoutRows = await parseRosterFile(new File([await originalLayout.xlsx.writeBuffer()], "호환.xlsx"));
assert.equal(layoutRows.length, 2);
assert.deepEqual(layoutRows.map(r => [r.role, r.phone, r.storeName]), [["member", "01000000001", ""], ["admin", "01000000002", ""]]);
assert.ok(layoutRows.every(r => r.password === password && !("주소" in r) && !("엔진" in r)));
await assert.rejects(parseRosterFile(new File([`${ROSTER_HEADERS.join(",")}\n검증1,01000000001,검증,정회원,\n검증2,031-000-0000 / 01000000001,검증,정회원,`], "중복.csv")));
await assert.rejects(parseRosterFile(new File([ROSTER_HEADERS.join(",")], "빈양식.csv")));
const blobs: Blob[] = [];
const previousDocument = globalThis.document, previousCreate = URL.createObjectURL, previousRevoke = URL.revokeObjectURL;
try {
  URL.createObjectURL = blob => { blobs.push(blob as Blob); return "blob:임시"; };
  URL.revokeObjectURL = () => {};
  Object.assign(globalThis, { document: { body: { appendChild() {} }, createElement: () => ({ click() {}, remove() {} }) } });
  await downloadRosterTemplate("csv", "admin");
  assert.equal(parseCsv(await blobs[0]!.text()).length, 1);
  await downloadRosterTemplate("xlsx", "member");
  const template = new ExcelJS.Workbook(); await template.xlsx.load(await blobs[1]!.arrayBuffer());
  assert.equal(template.worksheets[0]!.actualRowCount, 1);
} finally {
  Object.assign(globalThis, { document: previousDocument });
  URL.createObjectURL = previousCreate; URL.revokeObjectURL = previousRevoke;
}
console.log("통과: CSV 따옴표·줄바꿈·XLSX 명단·비밀번호 공백 보존·수식 차단·개인정보 없는 빈 양식");
fs.writeFileSync("generated-artifacts/access-files-report.json", JSON.stringify({
  passed: true, sourceHash: createHash("sha256").update(fs.readFileSync("artifacts/k99-v3/src/lib/access-files.ts")).digest("hex"),
}));

import assert from "node:assert/strict";
import fs from "node:fs";
import ExcelJS from "exceljs";
import { readCustomerSource, previewCustomerSource } from "./customer-workbook";
const wb = new ExcelJS.Workbook();
wb.addWorksheet("읽기 안내").addRows([["두 번째 시트가 가상 등록 대상입니다. 실제 고객 아님."]]);
wb.addWorksheet("가상 등록 명부").addRows([
  ["이름", "전화번호", "주소", "특이사항", "정액권 잔액"],
  ["기존이름 변경금지", "01000007711", "갱신 금지", "갱신 금지", 999999],
  ["가상명부신규", "01000007799", "가상 주소", "가상 메모", 999999],
  ["앞자리오류", "1000007788", "", "", 0],
  ["파일중복", "01000007799", "", "", 0],
]);
const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
const file = new File([bytes], "가상_명부.xlsx"), source = await readCustomerSource(file);
assert.equal(source.sheets.length, 2);
const preview = previewCustomerSource(source, [], 1);
assert.equal(preview.rows.length, 4); assert.equal(preview.issues[1]!.length, 0); assert.ok(preview.issues[2]!.length); assert.ok(preview.issues[3]!.length);
assert.equal("balance" in preview.rows[1]!, false);
fs.writeFileSync("generated-artifacts/k99-audit-evidence/가상_명부.xlsx", bytes);
console.log("다중 시트 XLSX·시트 선택·유효 행/선행0/중복·잔액 열 제외 확인. 브라우저 선택용 가상 파일 생성");

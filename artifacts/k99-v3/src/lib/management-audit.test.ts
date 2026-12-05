import assert from "node:assert/strict";
import fs from "node:fs";
import { shiftFinancePeriod } from "./finance-period";
import { customerColumns, previewCustomerSource, readCustomerSource } from "./customer-workbook";
import { receiptText, receiptPng } from "./receipt-document";
import { voucherCertificateText, voucherCertificatePng } from "./voucher-certificate";
import type { StoreSettings, VoucherCertificate } from "@workspace/api-client-react";

assert.equal(shiftFinancePeriod("2024-02-28", "day", 1), "2024-02-29");
assert.equal(shiftFinancePeriod("2024-02-29", "day", 1), "2024-03-01");
assert.equal(shiftFinancePeriod("2024-12", "month", 1), "2025-01");
assert.equal(shiftFinancePeriod("2024", "year", -1), "2023");
assert.equal(shiftFinancePeriod("1900", "year", -1), null);
const source = await readCustomerSource(new File(["임의열,연락처,주소,비고\n가상1,01000000001,가상 주소,가상 메모\n가상2,1000000002,,\n가상3,01000000001,,"], "가상명부.csv"));
assert.equal(customerColumns(source.sheets[0]!.table[0]!, false)[0], -1);
const preview = previewCustomerSource(source, [], 0, [0, 1, 2, 3]);
assert.equal(preview.rows.length, 3); assert.equal(preview.issues[0]!.length, 0);
assert.ok(preview.issues[1]!.length); assert.ok(preview.issues[2]!.some(v => v.includes("중복")));
await assert.rejects(() => readCustomerSource(new File(["가상"], "구형.xls")), /변환/);
console.log("기간 이동·윤일·연말·열 대응·행별 오류·유효 행 분리 확인");
const root = "generated-artifacts/k99-audit-evidence";
const order = JSON.parse(fs.readFileSync(`${root}/가상_접수자료.json`, "utf8"));
const certificate: VoucherCertificate = JSON.parse(fs.readFileSync(`${root}/가상_잔액확인서자료.json`, "utf8"));
const settings = { storeName: "가상 검증 매장", phone: "", archiveRoot: "D:\\K99과천매장", tagEnabled: true, footswitchKey: "F8" } satisfies StoreSettings;
const receipt = receiptText(order, settings), voucher = voucherCertificateText(certificate);
const findings = [
  { area: 3, name: "잔액 확인서의 고객·날짜·구매·적립·최종 잔액", status: [certificate.customerName, certificate.issuedDate, "100,000", "110,000", "74,000"].every(x => voucher.includes(x)) ? "통과" : "실패" },
  { area: 3, name: "잔액 확인서의 당일 품목별 차감 내역·36,000원", status: voucher.includes("36,000") && voucher.includes(order.items[0].name) ? "통과" : "실패", actual: "현행 확인서는 최초 구매·적립·현재 잔액만 포함하며 당일 사용 상세가 없음" },
  { area: 4, name: "접수증 고객·일자·전화·품목·금액·소재·색상", status: [order.customerName, order.customerPhone, order.items[0].name, "36,000", "면", "흰색"].every(x => receipt.includes(x)) ? "통과" : "실패" },
  { area: 4, name: "접수증 선불/후불·배달의 명시적 구분", status: receipt.includes("배달") && /선불|후불/.test(receipt) ? "통과" : "실패", actual: "현행 문서에는 결제수단만 있으며 배달 및 선불/후불 독립 구분이 없음" },
];
// 실제 이미지 생성 함수의 글자 그리기 호출만 수집한다. 픽셀·PNG 인코딩 성공 검사가 아니다.
const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document"), drawn: string[] = [];
const context = { font: "", fillStyle: "", fillRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, fillText: (text: string) => drawn.push(text), measureText: (text: string) => ({ width: text.length * 13 }) };
Object.defineProperty(globalThis, "document", { configurable: true, value: { fonts: { ready: Promise.resolve() }, createElement: () => ({ width: 0, height: 0, getContext: () => context, toBlob: (cb: (value: Blob) => void) => cb(new Blob([], { type: "image/png" })) }) } });
let receiptCanvasText: string[] = [], voucherCanvasText: string[] = [];
try {
  await receiptPng(order, settings); receiptCanvasText = [...drawn]; drawn.length = 0;
  await voucherCertificatePng(certificate); voucherCanvasText = [...drawn];
} finally {
  if (descriptor) Object.defineProperty(globalThis, "document", descriptor); else Reflect.deleteProperty(globalThis, "document");
}
findings.push({ area: 3, name: "잔액 확인서 이미지의 당일 차감 내역", status: voucherCanvasText.some(s => s.includes("36,000")) ? "통과" : "실패", actual: "실제 이미지 그리기 함수에도 당일 차감 내역이 없음" });
fs.writeFileSync(`${root}/가상_문서검사.json`, JSON.stringify({ receipt, voucher, receiptCanvasText, voucherCanvasText, findings, method: "실제 본문 함수·이미지 함수의 그리기 호출 수집. 픽셀·PNG 인코딩은 브라우저에서 별도 확인 필요" }, null, 2));
findings.forEach(x => console.log(`${x.status} · ${x.name}`));

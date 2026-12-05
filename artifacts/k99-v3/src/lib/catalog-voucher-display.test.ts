import assert from "node:assert/strict";
import type { CatalogItem, VoucherCertificate } from "@workspace/api-client-react";
import { catalogGroups } from "./catalog-groups";
import { dailyVoucherLines, voucherCertificatePng, voucherCertificateText } from "./voucher-certificate";
import { mobileCaptureUrl } from "./mobile-capture-url";

const mobilePath = `/api/mobile/${"a".repeat(64)}`;
assert.equal(mobileCaptureUrl(`http://192.168.1.25:47994${mobilePath}`, "null"), `http://192.168.1.25:47994${mobilePath}`);
for (const origin of ["http://127.0.0.1", "http://127.0.0.2", "http://localhost", "null"]) assert.throws(() => mobileCaptureUrl(mobilePath, origin));
assert.throws(() => mobileCaptureUrl("null/api/mobile/잘못된주소", "https://example.com"));

const catalog: CatalogItem[] = [
  ["하의", "스커트"], ["상의", "조끼"], ["침구", "베개"], ["상의", "니트·스웨터"],
  ["정장·원피스·기타", "원피스"], ["상의", "남방"], ["아우터", "패딩"], ["운동화", "운동화 일반 세탁"], ["상의", "가디건"], ["하의", "바지"],
].map(([category, name], index) => ({ id: String(index), category: category!, name: name!, price: 15000, premiumPrice: 24000, icon: "shirt" }));
const snapshot = JSON.stringify(catalog);
const groups = catalogGroups(catalog);
assert.deepEqual(groups.map(g => g.category), ["상의", "아우터", "운동화", "정장·원피스·기타", "침구", "하의"]);
assert.deepEqual(groups[0]!.items.map(i => i.name), ["가디건", "남방", "니트·스웨터", "조끼"]);
assert.deepEqual(groups.at(-1)!.items.map(i => i.name), ["바지", "스커트"]);
assert.equal(JSON.stringify(catalog), snapshot);
assert.deepEqual(catalogGroups([]), []);

const certificate: VoucherCertificate = {
  customerId: "fake", customerName: "가상 고객", storeName: "가상 매장", issuedDate: "2026-12-02",
  firstPurchaseAmount: 100000, firstCreditAmount: 110000, balance: 74000, purchaseStatus: "recorded",
  dailyTransactions: [{ at: "2026-12-02T01:05:00Z", amount: -36000, balanceBefore: 110000, balanceAfter: 74000, description: "니트·스웨터 × 4", itemBasis: "current-order" }],
};
const body = voucherCertificateText(certificate);
for (const text of ["가상 고객님", "74,000", "2026년 12월 2일", "K99 세탁의 품격을 이용해 주셔서 감사합니다."]) assert(body.includes(text), text);
for (const text of ["당일 차감 명세", "36,000", "110,000", "니트·스웨터", "원장", "흐름", "충전", "환불"]) assert(!body.includes(text), text);
assert(dailyVoucherLines({ ...certificate, dailyTransactions: [] }).includes("당일 차감 내역이 없습니다."));
assert(dailyVoucherLines({ ...certificate, dailyTransactions: undefined }).some(l => l.includes("불러오지 못했습니다")));
assert.equal(voucherCertificateText({ ...certificate, customerName: "가상 고객님" }), body);

const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
let canvas = { width: 0, height: 0 }, drawn: { text: string; y: number }[] = [];
const context = { font: "", fillStyle: "", strokeStyle: "", fillRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, measureText: (s: string) => ({ width: [...s].length * 20 }), fillText: (text: string, _x: number, y: number) => drawn.push({ text, y }) };
Object.defineProperty(globalThis, "document", { configurable: true, value: {
  fonts: { ready: Promise.resolve() }, createElement: () => Object.assign(canvas, { getContext: () => context, toBlob: (cb: (b: Blob) => void) => cb(new Blob([], { type: "image/png" })) }),
} });
try {
  for (const sample of [certificate, { ...certificate, dailyTransactions: [] }, { ...certificate, dailyTransactions: Array.from({ length: 40 }, () => ({ ...certificate.dailyTransactions![0]!, description: "긴 품목 설명 ".repeat(20) })) }]) {
    canvas = { width: 0, height: 0 }; drawn = [];
    await voucherCertificatePng(sample);
    assert.equal(canvas.width, 640);
    assert(drawn.every(t => t.y > 0 && t.y < canvas.height));
    assert(drawn.some(t => t.text.includes("가상 고객님")));
    assert(drawn.some(t => t.text.includes("74,000")));
    assert(!drawn.some(t => /원장|차감|흐름|충전|환불/.test(t.text)));
    assert(canvas.height < 720, "내부 명세가 길어도 고객용 확인서는 간결하게 유지");
  }
} finally {
  if (descriptor) Object.defineProperty(globalThis, "document", descriptor); else Reflect.deleteProperty(globalThis, "document");
}
console.log("통과: 기존 분류·가격 정렬 보존, 고객님·한국 날짜·잔액·감사 인사 통일, 내부 원장 비노출, 640px 이미지 그리기 경계.");

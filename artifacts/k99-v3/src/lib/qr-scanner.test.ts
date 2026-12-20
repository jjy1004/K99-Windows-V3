import assert from "node:assert/strict";
import { renderTagHtml, renderZoneQrSheetHtml, tagQrPayload, zoneQrPayload } from "@workspace/k99-core/tags";
import { classifyGarmentScanAction, keyEventToAscii, koreanToQwerty, parseQrScanPayload, QR_AUTO_READY_DELAY_MS } from "./qr-scanner";

// 1) Xprinter · TSC 공통 30×45mm 태그 규격 검증
const order = {
  number: "20261207033",
  customerName: "한미송",
  customerPhone: "010-1234-5678",
  items: [{ id: "item-1", name: "듀엘경량점퍼(검정)", quantity: 1, material: "나일론", color: "검정" }],
};
for (const labelPrinter of ["Xprinter XP-TT374B", "TSC"] as const) {
  const html = renderTagHtml(order, { storeName: "K99 과천매장", labelPrinter, tagMode: "generate-only" });
  assert.ok(html.includes("@page{size:30mm 45mm;margin:0}"), `${labelPrinter}: 30×45mm 페이지 규격`);
  assert.ok(html.includes("한미송 님"), `${labelPrinter}: [이름] 님 표기`);
  assert.ok(!html.includes("5678"), `${labelPrinter}: 휴대전화 뒷 4자리 제거`);
  assert.ok(html.includes('width="18mm" height="18mm"'), `${labelPrinter}: QR 크기 18mm 유지`);
  assert.ok(html.includes("20261207033") && html.includes("듀엘경량점퍼(검정)"), `${labelPrinter}: 접수번호·품목명 포함`);
}
assert.equal(tagQrPayload(order, order.items[0]!), '{"receipt":"20261207033","item":"item-1"}');

// 2) A·B·C·D 구역 QR 시트 검증 (A4 1장 4세트 = 총 16개)
const sheet = renderZoneQrSheetHtml("K99 과천매장");
for (const zone of ["A", "B", "C", "D"] as const) {
  assert.ok(sheet.includes(`${zone}구역`), `${zone}구역 표시`);
  assert.equal(zoneQrPayload(zone), `{"zone":"${zone}"}`);
  const count = (sheet.match(new RegExp(`data-zone="${zone}"`, "g")) || []).length;
  assert.equal(count, 4, `${zone}구역 카드가 4세트(4개) 배치되어야 함`);
}
assert.ok(sheet.includes('id="btn-print"') && sheet.includes('id="btn-png"') && sheet.includes('id="btn-html"'), "인쇄·PNG·HTML 다운로드 버튼 포함");

// 3) NETUM QR 파서 검증
assert.deepEqual(parseQrScanPayload('{"receipt":"20261207033","item":"item-1"}'), {
  kind: "garment", receipt: "20261207033", item: "item-1", raw: '{"receipt":"20261207033","item":"item-1"}',
});
assert.deepEqual(parseQrScanPayload('{"zone":"b"}'), { kind: "zone", zone: "B", raw: '{"zone":"b"}' });
assert.deepEqual(parseQrScanPayload("K99-ZONE-C"), { kind: "zone", zone: "C", raw: "K99-ZONE-C" });
assert.deepEqual(parseQrScanPayload("D구역"), { kind: "zone", zone: "D", raw: "D구역" });
assert.equal(parseQrScanPayload("A"), null, "기본 모드에서는 단독 A 문자를 일반 입력으로 유지");
assert.deepEqual(parseQrScanPayload("A", { allowBareZone: true }), { kind: "zone", zone: "A", raw: "A" });
assert.equal(parseQrScanPayload("홍길동"), null);

// 4) 한글 IME Process 상태에서 e.code ASCII 복원 및 두벌식 한글→QWERTY 역변환 검증
assert.equal(keyEventToAscii({ key: "Process", code: "BracketLeft", shiftKey: true }), "{");
assert.equal(keyEventToAscii({ key: "Process", code: "Quote", shiftKey: true }), '"');
assert.equal(keyEventToAscii({ key: "Process", code: "KeyR", shiftKey: false }), "r");
assert.equal(keyEventToAscii({ key: "Process", code: "Semicolon", shiftKey: true }), ":");
assert.equal(keyEventToAscii({ key: "Process", code: "Digit3", shiftKey: false }), "3");
assert.equal(keyEventToAscii({ key: "Process", code: "BracketRight", shiftKey: true }), "}");

assert.equal(koreanToQwerty('{"캐ㅜㄷ":"ㅠ"}'), '{"zone":"b"}');
assert.deepEqual(parseQrScanPayload('{"ㄱㄷㅊ댜ㅔㅅ":"20261207033","ㅑㅅㄷㅡ":"ㅑㅅㄷㅡ-1"}'), {
  kind: "garment", receipt: "20261207033", item: "item-1", raw: '{"ㄱㄷㅊ댜ㅔㅅ":"20261207033","ㅑㅅㄷㅡ":"ㅑㅅㄷㅡ-1"}',
});
assert.deepEqual(parseQrScanPayload('{"ㄱㄷㅊ댜ㅔㅅㅜㅐ":"20261207033","ㅑㅅㄷㅡ":"ㅑㅅㄷㅡ-1"}'), {
  kind: "garment", receipt: "20261207033", item: "item-1", raw: '{"ㄱㄷㅊ댜ㅔㅅㅜㅐ":"20261207033","ㅑㅅㄷㅡ":"ㅑㅅㄷㅡ-1"}',
});
assert.deepEqual(parseQrScanPayload('{"receiptNo":"20261207033","item":"item-1"}'), {
  kind: "garment", receipt: "20261207033", item: "item-1", raw: '{"receiptNo":"20261207033","item":"item-1"}',
});
assert.deepEqual(parseQrScanPayload('{"캐ㅜㄷ":"ㅁ"}'), { kind: "zone", zone: "A", raw: '{"캐ㅜㄷ":"ㅁ"}' });
assert.deepEqual(parseQrScanPayload('{"캐ㅜㄷ":"ㅠ"}'), { kind: "zone", zone: "B", raw: '{"캐ㅜㄷ":"ㅠ"}' });
assert.deepEqual(parseQrScanPayload('{"캐ㅜㄷ":"ㅊ"}'), { kind: "zone", zone: "C", raw: '{"캐ㅜㄷ":"ㅊ"}' });
assert.deepEqual(parseQrScanPayload('{"캐ㅜㄷ":"ㅇ"}'), { kind: "zone", zone: "D", raw: '{"캐ㅜㄷ":"ㅇ"}' });

// 5) 의류 태그 스캔 상태 전이 액션 판정 검증 (세탁·검수 → 4초 자동 완성 출고 대기 / 완성 출고 대기 → 접수창 고객 카드 오픈)
assert.equal(QR_AUTO_READY_DELAY_MS, 4000);
assert.equal(classifyGarmentScanAction({ status: "received" }), "auto-ready");
assert.equal(classifyGarmentScanAction({ status: "washing" }), "auto-ready");
assert.equal(classifyGarmentScanAction({ status: "ready" }), "open-ready-intake");
assert.equal(classifyGarmentScanAction({ status: "draft" }), "none");
assert.equal(classifyGarmentScanAction({ status: "delivered" }), "none");
assert.equal(classifyGarmentScanAction({ status: "received", archivedAt: "2026-12-20T00:00:00Z" }), "none");
assert.equal(classifyGarmentScanAction({ status: "ready", inspectionErrorAt: "2026-12-20T00:00:00Z" }), "none");

console.log("통과: 30×45mm 태그 규격 · A~D 구역 QR 시트 · NETUM QR 파서 · 한글 IME 두벌식 역변환 · 스캔 상태 전이 가드");

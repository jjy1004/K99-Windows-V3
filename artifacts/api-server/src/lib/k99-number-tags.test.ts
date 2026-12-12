import assert from "node:assert/strict";
import { numberTagSettings, numberTagSheet, storedNumberTagSheet, wrapNumberTag } from "./k99-number-tags";
import { manualTagSheet } from "./k99-manual-tags";
import { stageFirstPhotoTag } from "./k99-tag-policy";
import type { Order, PreviewState } from "./k99-types";

function makeState(start = 4): PreviewState {
  return {
    customers: [],
    orders: [],
    voucherLedger: [],
    photoFiles: {},
    sequence: 1,
    settings: {
      settingsRevision: 1,
      storeName: "과천 명품 세탁",
      phone: "02-0000-0000",
      archiveRoot: "D:\\K99과천매장",
      tagEnabled: false,
      footswitchKey: "F9",
      laundryTagMode: "number",
      manualTagNextNumber: 1,
      numberTagNextNumber: start,
    },
  };
}

function makeOrder(id: string, customerId: string, items: { id: string; name: string; quantity: number }[]): Order {
  return {
    id,
    number: `ORD-${id}`,
    customerId,
    customerName: `고객-${customerId}`,
    customerPhone: "010-1234-5678",
    items: items.map((i) => ({ ...i, category: "일반", price: 5000, note: "", material: "", color: "" })),
    status: "received",
    paymentMethod: "card",
    total: 50000,
    createdAt: new Date().toISOString(),
    note: "",
    photos: [],
    voucherCharged: 0,
  };
}

// 1) 요구사항 핵심 예시: 시작 번호 4, 세탁물 10벌 → 4~13 부여, 하이픈 없음, 다음 고객 시작 번호 14
const s1 = makeState(4);
const order1 = makeOrder("o1", "c1", [
  { id: "i1", name: "와이셔츠", quantity: 6 },
  { id: "i2", name: "바지", quantity: 4 },
]);
const sheet1 = numberTagSheet(s1, order1);
assert.equal(sheet1.tagKind, "number");
assert.equal(sheet1.customerNumber, 4);
assert.deepEqual(sheet1.items[0].numbers, ["4", "5", "6", "7", "8", "9"]);
assert.deepEqual(sheet1.items[1].numbers, ["10", "11", "12", "13"]);
assert.equal(sheet1.items.flatMap((i) => i.numbers).some((n) => n.includes("-")), false, "하이픈이 절대 붙지 않아야 한다");
assert.equal(s1.settings.numberTagNextNumber, 14, "다음 고객 시작 번호는 14");

// 2) 같은 주문 재호출 시 기존 번호 보존, 다음 시작 번호 불변
const sheet1Again = numberTagSheet(s1, order1);
assert.deepEqual(sheet1Again.items[0].numbers, ["4", "5", "6", "7", "8", "9"]);
assert.equal(s1.settings.numberTagNextNumber, 14);

// 3) 다음 고객 주문: 14부터 이어서 부여
const order2 = makeOrder("o2", "c2", [{ id: "i3", name: "코트", quantity: 3 }]);
const sheet2 = numberTagSheet(s1, order2);
assert.equal(sheet2.customerNumber, 14);
assert.deepEqual(sheet2.items[0].numbers, ["14", "15", "16"]);
assert.equal(s1.settings.numberTagNextNumber, 17);

// 4) 10,000 경계값 및 순환 처리: 시작 9998, 5벌 → 9998, 9999, 10000, 1, 2 · 다음 시작 3
const sBoundary = makeState(9998);
const orderB = makeOrder("ob", "cb", [{ id: "ib", name: "패딩", quantity: 5 }]);
const sheetB = numberTagSheet(sBoundary, orderB);
assert.deepEqual(sheetB.items[0].numbers, ["9998", "9999", "10000", "1", "2"]);
assert.equal(sBoundary.settings.numberTagNextNumber, 3);
assert.equal(wrapNumberTag(10000), 10000);
assert.equal(wrapNumberTag(10001), 1);

// 5) 기존 주문 수량 증가 시 기존 번호 유지 + 증가분만 현재 다음 번호에서 추가
order1.items[1].quantity = 6; // 4 -> 6 (+2벌)
const sheet1Expanded = numberTagSheet(s1, order1);
assert.deepEqual(sheet1Expanded.items[1].numbers, ["10", "11", "12", "13", "17", "18"]);
assert.equal(s1.settings.numberTagNextNumber, 19);

// 6) 조회(storedNumberTagSheet)는 채번하지 않음
const stored = storedNumberTagSheet(s1, order2);
assert.equal(stored?.tagKind, "number");
assert.deepEqual(stored?.items[0].numbers, ["14", "15", "16"]);
assert.equal(s1.settings.numberTagNextNumber, 19);

// 7) 번호 택 모드에서는 실물 태그 자동 발행(stageFirstPhotoTag) 차단 및 tagEnabled=false 강제
const settingsCopy = { ...s1.settings, tagEnabled: true, laundryTagMode: "number" as const, numberTagNextNumber: 4 };
numberTagSettings(s1, settingsCopy);
assert.equal(settingsCopy.tagEnabled, false, "번호 택 모드에서는 실물 태그 출력 비활성화");
let stagedHtml = false;
const staged = stageFirstPhotoTag(s1, order1, order1.items[0], "p1", () => { stagedHtml = true; });
assert.equal(staged, null);
assert.equal(stagedHtml, false);

// 8) 수기 택과 완전 독립: 수기 택은 기존 1-1, 1-2 형식 및 manualTagRegistry를 그대로 유지
s1.settings.laundryTagMode = "manual";
const orderManual = makeOrder("om", "cm", [{ id: "im", name: "정장", quantity: 2 }]);
const manualSheet = manualTagSheet(s1, orderManual);
assert.deepEqual(manualSheet.items[0].numbers, ["1-1", "1-2"]);
assert.equal(s1.settings.numberTagNextNumber, 19, "수기 택 채번이 번호 택 카운터를 건드리지 않는다");

// 9) 범위 외 시작 번호 거부
assert.throws(() => numberTagSettings(s1, { ...s1.settings, numberTagNextNumber: 0 }));
assert.throws(() => numberTagSettings(s1, { ...s1.settings, numberTagNextNumber: 10001 }));

console.log("통과: 번호 택 4→4~13(다음 14)·하이픈 금지·10,000 순환·수량 증가·미출력 예외·수기택 독립성");

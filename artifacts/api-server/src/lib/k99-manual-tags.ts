import { fail, type Order, type PreviewState, type StoreSettings } from "./k99-types";

/** 이미 배정한 번호는 삭제·출고 여부와 관계없이 다시 사용하지 않는다. */
export function nextFreeTagNumber(state: PreviewState, start: number): number | null {
  if (!Number.isInteger(start) || start < 1 || start > 10000) throw fail("수기택 시작 번호는 1~10000의 정수로 입력하세요.");
  const used = new Set(Object.values(state.manualTagRegistry?.customers ?? {}).map(c => c.number));
  for (const receipt of Object.values(state.manualTagRegistry?.orders ?? {})) {
    if (receipt.number !== undefined) used.add(receipt.number);
  }
  for (let offset = 0; offset < 10000; offset++) {
    const candidate = (start - 1 + offset) % 10000 + 1;
    if (!used.has(candidate)) return candidate;
  }
  return null;
}

export function tagSettings(state: PreviewState, input: StoreSettings) {
  const mode = input.laundryTagMode;
  if (mode !== undefined) {
    input.tagEnabled = mode === "label";
    if (mode === "label") input.tagMode = "print-dialog";
  }
  const next = nextFreeTagNumber(state, input.manualTagNextNumber ?? state.settings.manualTagNextNumber ?? 1);
  input.manualTagNumbersExhausted = next === null;
  input.manualTagNextNumber = next ?? state.settings.manualTagNextNumber ?? 10000;
}

/** 접수번호·원본 품목·고객 데이터 대신 별도 태그 메타데이터에만 기록한다. */
export function manualTagSheet(state: PreviewState, order: Order) {
  if (state.settings.laundryTagMode !== "manual") throw fail("매장 설정에서 수기택을 선택하고 저장해 주세요.", 409);
  const registry = state.manualTagRegistry ??= { customers: {}, orders: {} };
  let receipt = registry.orders[order.id];
  if (!receipt) {
    const number = nextFreeTagNumber(state, state.settings.manualTagNextNumber ?? 1);
    if (number === null) throw fail("수기택 접수번호 1~10000을 모두 사용했습니다. 기존 번호는 재사용하지 않습니다.", 409);
    receipt = registry.orders[order.id] = { customerId: order.customerId, number, nextItem: 1, items: {} };
    const next = nextFreeTagNumber(state, number % 10000 + 1);
    state.settings.manualTagNextNumber = next ?? number;
    state.settings.manualTagNumbersExhausted = next === null;
    state.settings.settingsRevision = (state.settings.settingsRevision ?? 0) + 1;
  }
  if (receipt.customerId !== order.customerId) throw fail("수기택에 배정된 고객 정보를 확인해 주세요.", 409);
  // 구형 기록은 재배정하지 않고, 새 접수에만 접수별 번호를 사용한다.
  const counter = receipt.number !== undefined
    ? { number: receipt.number, nextItem: receipt.nextItem ?? 1 }
    : registry.customers[order.customerId];
  if (!counter) throw fail("수기택의 기존 번호 정보를 확인해 주세요.", 409);
  const items = order.items.map(item => {
    const numbers = receipt.items[item.id] ??= [];
    while (numbers.length < item.quantity) numbers.push(counter.nextItem++);
    return { itemId: item.id, itemName: item.name, numbers: numbers.slice(0, item.quantity).map(n => `${counter.number}-${n}`) };
  });
  if (receipt.number !== undefined) receipt.nextItem = counter.nextItem;
  return { orderNumber: order.number, customerName: order.customerName, customerNumber: counter.number, items };
}

/** 조회에서는 번호를 새로 배정하지 않고 저장된 수기택 정보만 표시한다. */
export function storedManualTagSheet(state: PreviewState, order: Order) {
  const receipt = state.manualTagRegistry?.orders[order.id];
  if (!receipt || receipt.customerId !== order.customerId) return undefined;
  const number = receipt.number ?? state.manualTagRegistry?.customers[receipt.customerId]?.number;
  if (number === undefined) return undefined;
  return {
    orderNumber: order.number, customerName: order.customerName, customerNumber: number,
    items: order.items.map(item => ({
      itemId: item.id, itemName: item.name,
      numbers: (receipt.items[item.id] ?? []).slice(0, item.quantity).map(n => `${number}-${n}`),
    })),
  };
}

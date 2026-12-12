import { fail, type Order, type PreviewState, type StoreSettings } from "./k99-types";

export const NUMBER_TAG_MIN = 1;
export const NUMBER_TAG_MAX = 10000;

/** 1~10,000 범위 순환 계산 (10,000 다음은 1). */
export function wrapNumberTag(value: number): number {
  return ((((value - 1) % NUMBER_TAG_MAX) + NUMBER_TAG_MAX) % NUMBER_TAG_MAX) + 1;
}

export function validateNumberTagStart(value: number): number {
  if (!Number.isInteger(value) || value < NUMBER_TAG_MIN || value > NUMBER_TAG_MAX) {
    throw fail("번호 택 시작 번호는 1~10000의 정수로 입력하세요.");
  }
  return value;
}

/** 번호 택 설정 검증·정규화. 수기 택 설정 및 라벨 프린터 설정과 독립적으로 동작한다. */
export function numberTagSettings(state: PreviewState, input: StoreSettings): void {
  if (input.laundryTagMode === "number") {
    input.tagEnabled = false;
  }
  const raw = input.numberTagNextNumber ?? state.settings.numberTagNextNumber ?? 1;
  input.numberTagNextNumber = validateNumberTagStart(raw);
}

/**
 * 번호 택 독립 채번:
 * - 1~10,000 순수 숫자만 사용(하이픈 -1, -2 미사용).
 * - 시작 번호가 4이고 세탁물이 10벌이면 4~13을 연속 부여하고, 다음 고객 시작 번호는 14로 갱신한다.
 * - 10,000 경계를 넘으면 1부터 순환한다(예: 9998부터 5벌 → 9998, 9999, 10000, 1, 2 · 다음 시작 3).
 * - 기존에 배정된 번호는 유지하고, 품목 수량이 늘어난 경우에만 현재 다음 시작 번호에서 이어서 채번한다.
 */
export function numberTagSheet(state: PreviewState, order: Order) {
  if (state.settings.laundryTagMode !== "number") {
    throw fail("매장 설정에서 번호 택을 선택하고 저장해 주세요.", 409);
  }
  const registry = (state.numberTagRegistry ??= { orders: {} });
  let receipt = registry.orders[order.id];
  if (receipt && receipt.customerId !== order.customerId) {
    throw fail("번호 택에 배정된 고객 정보를 확인해 주세요.", 409);
  }

  let cursor = validateNumberTagStart(state.settings.numberTagNextNumber ?? 1);
  let assignedAny = false;

  if (!receipt) {
    receipt = registry.orders[order.id] = {
      customerId: order.customerId,
      startNumber: cursor,
      items: {},
    };
  }

  const items = order.items.map((item) => {
    const qty = Math.max(0, Math.floor(item.quantity));
    const list = (receipt!.items[item.id] ??= []);
    while (list.length < qty) {
      list.push(cursor);
      cursor = wrapNumberTag(cursor + 1);
      assignedAny = true;
    }
    return {
      itemId: item.id,
      itemName: item.name,
      numbers: list.slice(0, qty).map((n) => String(n)),
    };
  });

  if (assignedAny) {
    state.settings.numberTagNextNumber = cursor;
    state.settings.settingsRevision = (state.settings.settingsRevision ?? 0) + 1;
  }

  return {
    orderNumber: order.number,
    customerName: order.customerName,
    customerNumber: receipt.startNumber,
    tagKind: "number" as const,
    items,
  };
}

/** 조회 시에는 새 번호를 채번하지 않고 저장된 번호 택 목록만 반환한다. */
export function storedNumberTagSheet(state: PreviewState, order: Order) {
  const receipt = state.numberTagRegistry?.orders[order.id];
  if (!receipt || receipt.customerId !== order.customerId) return undefined;
  return {
    orderNumber: order.number,
    customerName: order.customerName,
    customerNumber: receipt.startNumber,
    tagKind: "number" as const,
    items: order.items.map((item) => ({
      itemId: item.id,
      itemName: item.name,
      numbers: (receipt.items[item.id] ?? []).slice(0, item.quantity).map((n) => String(n)),
    })),
  };
}

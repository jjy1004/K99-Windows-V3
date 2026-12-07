import { createHash } from "node:crypto";
import { dataRoot, findOrder, readState, updateOrder } from "./k99-store";
import { tagIssueUnits } from "./k99-tag-issues";
import { fail, type Order, type PreviewState } from "./k99-types";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const captureOrderStamp = (order: Order) => hash(JSON.stringify([
  order.id, order.customerId, order.paymentMethod, !!order.delivery, order.note,
  order.items.map(item => [item.id, item.name, item.category, item.quantity, item.price,
    item.amountClass ?? "general", item.material ?? "", item.color ?? "", item.note]),
]));
/** 문서 생성·배정만으로 완료 처리하지 않는다. 기존 무인 출력 성공 기록을 읽기만 한다. */
export function captureCompletionStatus(state: PreviewState, order: Order) {
  const tagUnits = tagIssueUnits(dataRoot, state, order);
  const issuedItems = order.items.filter(item => {
    const units = tagUnits.filter(unit => unit.itemId === item.id);
    return units.length === item.quantity && units.every(unit => unit.state === "submitted");
  }).length;
  return {
    order, orderStamp: captureOrderStamp(order), totalItems: order.items.length, issuedItems, tagUnits,
    allIssued: order.items.length > 0 && issuedItems === order.items.length && state.settings.tagEnabled === true
      && (!state.settings.laundryTagMode || state.settings.laundryTagMode === "label")
      && !order.archivedAt && !order.inspectionErrorAt,
  };
}
export function getCaptureCompletion(orderId: string) {
  const state = readState();
  return captureCompletionStatus(state, findOrder(state, orderId));
}
export function completeCaptureIntake(orderId: string, input: { source: "button" | "tag-button" | "all-tags"; expectedOrderStamp: string }) {
  // 과거 클라이언트의 전량 라벨 발행 요청도 접수 확정으로 처리하지 않는다.
  if (input.source !== "button" && input.source !== "tag-button")
    throw fail("사진 촬영창의 접수 완료 버튼을 눌러 확정해 주세요. 라벨 발행만으로는 세탁 검수로 이동하지 않습니다.", 409);
  // 판정과 draft→received를 같은 SQLite 쓰기 트랜잭션에서 실행한다.
  // 이미 확정된 건은 기존 방문/정액권 정산 로직에 다시 진입하지 않는다.
  return updateOrder(orderId, { status: "received" }, (state, order) => {
    if (order.archivedAt || order.inspectionErrorAt) throw fail("보관·오류 접수는 먼저 복원한 뒤 처리해 주세요.", 409);
    if (order.status !== "draft") return false;
    if (captureOrderStamp(order) !== input.expectedOrderStamp) throw fail("접수 품목·결제 정보가 변경되었습니다. 현재 내용을 확인한 뒤 접수 완료를 다시 눌러 주세요.", 409);
    if (input.source === "tag-button" && !captureCompletionStatus(state, order).allIssued)
      throw fail("전체 품목·수량의 태그 발행을 확인한 뒤 접수 완료를 눌러 주세요.", 409);
    return;
  });
}

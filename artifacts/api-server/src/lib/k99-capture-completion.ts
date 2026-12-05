import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { dataRoot, findOrder, readState, updateOrder } from "./k99-store";
import { autoTagFilePath } from "./k99-tags";
import { fail, type Order, type PreviewState } from "./k99-types";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const captureOrderStamp = (order: Order) => hash(JSON.stringify([
  order.id, order.customerId, order.paymentMethod, !!order.delivery, order.note,
  order.items.map(item => [item.id, item.name, item.category, item.quantity, item.price,
    item.amountClass ?? "general", item.material ?? "", item.color ?? "", item.note]),
]));
const submitted = (document: string) => {
  try {
    return fs.existsSync(document) && JSON.parse(fs.readFileSync(document.replace(/\.html$/, ".silent-print.json"), "utf8")).state === "submitted";
  } catch { return false; }
};

/** 문서 생성·배정만으로 완료 처리하지 않는다. 기존 무인 출력 성공 기록을 읽기만 한다. */
export function captureCompletionStatus(state: PreviewState, order: Order) {
  const tags = (state.autoTags ?? []).filter(tag => tag.orderId === order.id);
  const issuedItems = order.items.filter(item => {
    const stamp = JSON.stringify([item.id, item.name, item.quantity, item.material ?? "", item.color ?? ""]);
    const key = hash(JSON.stringify([order.id, item.id, stamp]));
    // 사진 없는 발행은 기존과 동일하게 품목별 1장 발행 성공을 확인한다.
    if (submitted(path.join(dataRoot, "tag-documents", "item-tags", `${key}.html`))) return true;
    return tags.some(tag => {
      if (tag.itemId !== item.id || tag.itemName !== item.name || tag.material !== (item.material ?? "") || tag.color !== (item.color ?? "")) return false;
      try {
        const document = autoTagFilePath(tag.id);
        return submitted(document) && (fs.readFileSync(document, "utf8").match(/<section class="t">/g) ?? []).length >= item.quantity;
      } catch { return false; }
    });
  }).length;
  return {
    order, orderStamp: captureOrderStamp(order), totalItems: order.items.length, issuedItems,
    allIssued: order.items.length > 0 && issuedItems === order.items.length && state.settings.tagEnabled === true
      && (!state.settings.laundryTagMode || state.settings.laundryTagMode === "label")
      && !order.archivedAt && !order.inspectionErrorAt,
  };
}
export function getCaptureCompletion(orderId: string) {
  const state = readState();
  return captureCompletionStatus(state, findOrder(state, orderId));
}
export function completeCaptureIntake(orderId: string, input: { source: "button" | "all-tags"; expectedOrderStamp: string }) {
  // 판정과 draft→received를 같은 SQLite 쓰기 트랜잭션에서 실행한다.
  // 이미 확정된 건은 기존 방문/정액권 정산 로직에 다시 진입하지 않는다.
  return updateOrder(orderId, { status: "received" }, (state, order) => {
    if (order.archivedAt || order.inspectionErrorAt) throw fail("보관·오류 접수는 먼저 복원한 뒤 처리해 주세요.", 409);
    if (order.status !== "draft") return false;
    if (captureOrderStamp(order) !== input.expectedOrderStamp) throw fail("접수 품목·결제 정보가 변경되었습니다. 현재 내용을 확인한 뒤 접수 완료를 다시 눌러 주세요.", 409);
    if (input.source === "all-tags" && !captureCompletionStatus(state, order).allIssued)
      throw fail("아직 모든 품목의 라벨 대기열 전달 성공이 확인되지 않았습니다. 재인쇄하지 말고 발행 상태를 확인해 주세요.", 409);
    return;
  });
}

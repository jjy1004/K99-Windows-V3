import fs from "node:fs";
import path from "node:path";
import { dataRoot, findOrder, readState, transaction } from "./k99-store";
import { fail, type AutoTagRecord } from "./k99-types";
import { safeSegment } from "./k99-paths";
import { claimTagForDownload, releaseAutoTagClaim } from "./k99-tag-policy";
import { manualTagSheet, storedManualTagSheet } from "./k99-manual-tags";
import { numberTagSheet, storedNumberTagSheet } from "./k99-number-tags";

export function prepareManualTags(orderId: string) {
  return transaction(state => {
    const order = findOrder(state, orderId);
    const hasManual = Boolean(state.manualTagRegistry?.orders[order.id]);
    const hasNumber = Boolean(state.numberTagRegistry?.orders[order.id]);
    if (state.settings.laundryTagMode === "number") {
      return hasManual ? storedManualTagSheet(state, order)! : numberTagSheet(state, order);
    }
    return hasNumber ? storedNumberTagSheet(state, order)! : manualTagSheet(state, order);
  });
}

export function autoTagFilePath(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw fail("올바른 태그 식별자가 아닙니다.");
  return path.join(dataRoot, "tag-documents", `${id}.html`);
}
function publicTag(tag: AutoTagRecord) {
  return { ...tag, documentUrl: `/api/auto-tags/${tag.id}/document` };
}
export function pendingAutoTags() {
  const state = readState();
  if (!state.settings.tagEnabled || (state.settings.laundryTagMode && state.settings.laundryTagMode !== "label")) return [];
  // 최신 촬영부터 보낸다. 출력에 실패해 남은 옛 태그가 50건을 넘어도 새 태그가 밀려나지 않는다.
  return (state.autoTags ?? []).filter(t => !t.autoRequestedAt).reverse().slice(0, 50).map(publicTag);
}
export function orderAutoTags(orderId: string) {
  const state = readState();
  findOrder(state, orderId);
  return (state.autoTags ?? []).filter(t => t.orderId === orderId).map(publicTag);
}
function filename(tag: AutoTagRecord) {
  return `태그_${safeSegment(tag.orderNumber)}_${safeSegment(tag.itemName)}.html`;
}
export function getAutoTagFile(id: string) {
  const tag = readState().autoTags?.find(t => t.id === id);
  if (!tag || !fs.existsSync(autoTagFilePath(id))) throw fail("태그 문서를 찾을 수 없습니다.", 404);
  return { path: autoTagFilePath(id), filename: filename(tag) };
}
/** 브라우저 자동 저장 요청은 전체 접수 화면 중 한 곳에서만 시도한다. 인쇄 완료를 뜻하지 않는다. */
export function claimAutoTag(id: string) {
  return transaction(state => {
    if (!state.settings.tagEnabled || (state.settings.laundryTagMode && state.settings.laundryTagMode !== "label")) return { claimed: false };
    return claimTagForDownload(state, id, tag => ({
    html: fs.readFileSync(autoTagFilePath(id), "utf8"), filename: filename(tag),
    }));
  });
}
/** 이미지 변환 실패나 명확한 출력 실패 시 선마킹을 해제한다. 이미 전달·불명확 상태인 마커는 해제하지 않는다. */
export function releaseAutoTag(id: string) {
  const marker = autoTagFilePath(id).replace(/\.html$/, ".silent-print.json");
  if (fs.existsSync(marker)) {
    try {
      const saved = JSON.parse(fs.readFileSync(marker, "utf8")) as { state?: string };
      if (saved.state !== "failed" && saved.state !== "not-installed") return { released: false };
    } catch { return { released: false }; }
  }
  return transaction(state => releaseAutoTagClaim(state, id));
}

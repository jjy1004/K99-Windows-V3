import { randomUUID } from "node:crypto";
import { renderTagHtml } from "@workspace/k99-core/tags";
import { fail, type PreviewState, type Order, type LaundryItem, type AutoTagRecord } from "./k99-types";

/** 사진과 동일한 SQLite 트랜잭션에서 호출한다. 기존 사진·발행 기록이 있으면 재발행하지 않는다. */
export function stageFirstPhotoTag(state: PreviewState, order: Order, item: LaundryItem, photoId: string, write: (id: string, html: string) => void) {
  if (!state.settings.tagEnabled || (state.settings.laundryTagMode && state.settings.laundryTagMode !== "label") || order.photos.some(p => p.itemId === item.id && !p.comparisonDraft && p.kind !== "comparison")
    || state.autoTags?.some(t => t.orderId === order.id && t.itemId === item.id)) return null;
  const record: AutoTagRecord = {
    id: randomUUID(), orderId: order.id, itemId: item.id, firstPhotoId: photoId,
    orderNumber: order.number, itemName: item.name, material: item.material, color: item.color,
    createdAt: new Date().toISOString(),
  };
  write(record.id, renderTagHtml({ ...order, items: [{ ...item }] }, { ...state.settings, tagMode: "document" }));
  (state.autoTags ??= []).push(record);
  return record;
}

export function claimTagForDownload(state: PreviewState, id: string, read: (tag: AutoTagRecord) => { html: string; filename: string }) {
  const tag = state.autoTags?.find(t => t.id === id);
  if (!tag) throw fail("태그 문서를 찾을 수 없습니다.", 404);
  if (tag.autoRequestedAt) return { claimed: false };
  const document = read(tag);
  tag.autoRequestedAt = new Date().toISOString();
  return { claimed: true, ...document, html: document.html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "") };
}

/** 출력 전 준비 실패 또는 명확한 출력 실패 시 선마킹을 해제해 재시도 큐에서 영구 제외되지 않게 한다. */
export function releaseAutoTagClaim(state: PreviewState, id: string) {
  const tag = state.autoTags?.find(t => t.id === id);
  if (!tag || !tag.autoRequestedAt) return { released: false };
  delete tag.autoRequestedAt;
  return { released: true };
}

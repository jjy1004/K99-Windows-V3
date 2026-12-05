import type { LaundryItem, Order, StoreSettings } from "@workspace/api-client-react";
import { renderTagHtml } from "@workspace/k99-core/tags";

export type TagConfirmations = Record<string, string>;
type TagItem = Pick<LaundryItem, "id" | "name" | "quantity" | "material" | "color">;

export const tagConfirmationKey = (orderId: string) => `k99.manual-tag-confirmations.v1:${orderId}`;
export const tagItemStamp = (item: TagItem) => JSON.stringify([item.id, item.name, item.quantity, item.material ?? "", item.color ?? ""]);
export const tagItemConfirmed = (item: TagItem, confirmations: TagConfirmations) => confirmations[item.id] === tagItemStamp(item);
export const allTagsConfirmed = (items: TagItem[], confirmations: TagConfirmations) => items.length > 0 && items.every(item => tagItemConfirmed(item, confirmations));

export function readTagConfirmations(storage: Pick<Storage, "getItem">, orderId: string): TagConfirmations {
  const raw = storage.getItem(tagConfirmationKey(orderId));
  if (!raw) return {};
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.values(value).some(stamp => typeof stamp !== "string"))
    throw new Error("태그 출력 확인 기록을 읽을 수 없습니다. 이미 출력한 태그를 다시 인쇄하지 말고 기록을 확인해 주세요.");
  return value as TagConfirmations;
}

export function writeTagConfirmation(storage: Pick<Storage, "setItem">, orderId: string, confirmations: TagConfirmations) {
  storage.setItem(tagConfirmationKey(orderId), JSON.stringify(confirmations));
}

/** 수동 발행 전용. 원본 수량과 촬영 자동 태그 양식은 수정하지 않는다. */
export function singleItemTagHtml(order: Order, itemId: string, settings: StoreSettings): string {
  const item = order.items.find(candidate => candidate.id === itemId);
  if (!item) throw new Error("발행할 품목을 다시 선택해 주세요.");
  const html = renderTagHtml({ ...order, items: [{ ...item, quantity: 1 }] }, { ...settings, tagMode: "generate-only" });
  const portrait = `<style id="manual-single-tag-page">
@page{size:30mm 60mm;margin:0;page-orientation:upright}
html,body{width:30mm;height:60mm;margin:0!important;padding:0!important;background:white;overflow:hidden}
.n{display:none!important}.w{display:block!important;width:30mm;height:60mm;margin:0;padding:0}
.t{box-sizing:border-box;width:30mm!important;height:60mm!important;min-height:60mm!important;max-height:60mm!important;margin:0!important;border:0!important;overflow:hidden;break-after:auto!important;page-break-after:auto!important}
</style>`;
  return html.replace("</head>", portrait + "</head>");
}

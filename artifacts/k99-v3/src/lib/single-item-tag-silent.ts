import type { ItemTagPrintInput, Order, SilentTagResult, StoreSettings } from "@workspace/api-client-react";
import { singleItemTagHtml, tagItemStamp, type TagConfirmations } from "./single-item-tag";

type Services = {
  pages: (html: string) => Promise<string[]>;
  print: (request: { id: string; itemId: string; data: ItemTagPrintInput }) => Promise<SilentTagResult>;
};

/** 대기열 전달을 확인한 품목만 완료로 돌려준다. 브라우저 인쇄창·수동 확인은 사용하지 않는다. */
export async function issueSingleItemTag(order: Order, itemId: string, settings: StoreSettings,
  confirmed: TagConfirmations, services: Services): Promise<TagConfirmations> {
  const item = order.items.find(candidate => candidate.id === itemId);
  if (!item) throw new Error("발행할 품목을 다시 선택해 주세요.");
  const pages = await services.pages(singleItemTagHtml(order, itemId, settings));
  if (pages.length !== 1) throw new Error("선택 품목의 세로 태그 1장을 준비하지 못했습니다. 출력하지 않았습니다.");
  const result = await services.print({ id: order.id, itemId, data: { silent: true, pages, itemStamp: tagItemStamp(item) } });
  if (result.state !== "submitted" && result.state !== "already-submitted") throw new Error(result.message);
  return { ...confirmed, [item.id]: tagItemStamp(item) };
}

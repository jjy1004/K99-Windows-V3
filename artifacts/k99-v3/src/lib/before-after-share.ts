import type { Order } from "@workspace/api-client-react";

/** ‘세탁 전후 촬영’에서 저장한 비교 이미지만 고른다. 일반 촬영·격리 사진은 제외하고 최신순이다. */
export const beforeAfterPhotos = (order: Pick<Order, "photos">) => order.photos
  .filter(photo => !photo.quarantinedAt && !!(photo.comparisonDraft?.beforePhotoId || photo.comparisonDraft?.afterPhotoId))
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const beforeAfterText = (name: string, draft: string) =>
  draft.trim() || `${name} 고객님, 세탁 전후 사진을 보내 드립니다. 확인 부탁드립니다. 감사합니다.`;

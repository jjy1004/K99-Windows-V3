import { catalog as previousCatalog } from "./k99-seed";
import type { CatalogItem } from "@workspace/api-zod";
import type { PreviewState } from "./k99-types";

/** 첨부 ‘세탁비 전체’ 시트. 하프패딩과 지정 5개 품목은 사용자 정정 단가를 우선한다. */
export const worksheetPrices: [string, string, number, number][] = [
  ["상의", "가디건", 15000, 24000], ["상의", "남방", 15000, 24000],
  ["상의", "블라우스", 15000, 24000], ["상의", "스웨터", 15000, 24000],
  ["상의", "스웨트", 15000, 24000], ["상의", "와이셔츠", 5000, 11000],
  ["상의", "조끼", 15000, 24000], ["상의", "티셔츠", 15000, 24000],
  ["하의", "정장 하의", 15000, 24000], ["하의", "주름치마", 23000, 32000],
  ["하의", "치마", 15000, 24000], ["아우터", "가죽", 95000, 104000],
  ["아우터", "아웃도어", 29000, 38000], ["아우터", "인조 가죽", 49000, 58000],
  ["아우터", "재킷", 29000, 38000], ["아우터", "점퍼(잠바)", 29000, 38000],
  ["아우터", "롱코트", 59000, 68000], ["아우터", "막스마라", 98000, 107000],
  ["아우터", "버버리", 98000, 107000], ["아우터", "버버리 및 막스마라", 98000, 107000],
  ["아우터", "하프코트", 39000, 48000], ["아우터", "경량 패딩", 29000, 39000],
  ["아우터", "롱패딩", 49000, 59000], ["아우터", "몽클레어", 79000, 88000],
  ["아우터", "하프패딩", 39000, 48000],
  ["정장·원피스·기타", "넥타이", 9000, 18000], ["정장·원피스·기타", "모자", 9000, 18000],
  ["정장·원피스·기타", "목도리", 15000, 24000], ["정장·원피스·기타", "빈티지", 30000, 39000],
  ["정장·원피스·기타", "스카프", 15000, 24000], ["정장·원피스·기타", "원피스", 29000, 38000],
  ["정장·원피스·기타", "정장 상의", 19000, 28000], ["정장·원피스·기타", "커튼 2m 이하", 24000, 33000],
  ["정장·원피스·기타", "한복", 49000, 58000], ["침구", "베개", 25000, 34000],
  ["침구", "양모 이불", 39000, 48000], ["침구", "일반 이불", 29000, 38000],
  ["침구", "탬퍼베개", 24000, 33000],
];

export function catalogIdentity(item: Pick<CatalogItem, "name" | "category">) {
  const normalize = (value: string) => value.normalize("NFC").replace(/\s/g, "").toLowerCase();
  return JSON.stringify([normalize(item.category), normalize(item.name)]);
}

export function catalogEntries(state: Pick<PreviewState, "catalogOverrides">) {
  const entries: (CatalogItem & { deletedAt?: string })[] = previousCatalog.map(c => ({ ...c, premiumPrice: c.price, revision: 0, source: "기존 품목 · 엑셀 미기재 가격 유지" }));
  worksheetPrices.forEach(([category, name, price, premiumPrice], index) => {
    const found = entries.find(c => c.name === name);
    const entry = { id: found?.id ?? `worksheet-${index + 1}`, name, category, price, premiumPrice,
      icon: found?.icon ?? "shirt", revision: 0, source: "첨부 엑셀 · 현재 가격표" };
    if (found) Object.assign(found, entry); else entries.push(entry);
  });
  const revisedNames = new Set(["니트", "니트·스웨터", "스웨터", "바지", "스커트", "남방", "난방", "남방(난방)", "조끼"]);
  for (const entry of entries) {
    if (revisedNames.has(entry.name.normalize("NFC").replace(/\s/g, ""))) {
      entry.price = 15000; entry.premiumPrice = 24000;
      // 구 단가(기본 버전 0)로 열어 둔 편집기가 새 단가를 덮어쓰지 않도록 한다.
      entry.revision = 1;
      entry.source = "사용자 지정 단가 · 일반 15,000원 / 프리미엄 24,000원";
    }
  }
  for (const custom of state.catalogOverrides ?? []) {
    const found = entries.find(c => c.id === custom.id);
    if (found) Object.assign(found, custom); else entries.push({ ...custom });
  }
  return entries;
}

/** 명부 원본·가격 수정값·접수 이력은 변경하지 않고 활성 선택 목록만 구성한다. */
export function effectiveCatalog(state: Pick<PreviewState, "catalogOverrides">): CatalogItem[] {
  const overrides = new Set((state.catalogOverrides ?? []).map(c => c.id));
  const unique = new Map<string, CatalogItem>();
  for (const entry of catalogEntries(state)) {
    if (entry.deletedAt) continue;
    const key = catalogIdentity(entry), previous = unique.get(key);
    if (!previous ||
        (overrides.has(entry.id) && !overrides.has(previous.id)) ||
        (overrides.has(entry.id) === overrides.has(previous.id) && (entry.revision ?? 0) > (previous.revision ?? 0)))
      unique.set(key, entry);
  }
  return [...unique.values()];
}

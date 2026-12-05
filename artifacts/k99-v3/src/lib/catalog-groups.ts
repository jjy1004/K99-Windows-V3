import type { CatalogItem } from "@workspace/api-client-react";

export const compareCatalogNames = (a: string, b: string) => a.localeCompare(b, "ko-KR", { numeric: true });

/** 두 가격표 화면은 같은 API의 분류·가격을 사용한다. 입력 배열과 저장 데이터는 변경하지 않는다. */
export function catalogGroups(catalog: readonly CatalogItem[]) {
  const groups = new Map<string, CatalogItem[]>();
  for (const item of catalog) {
    const category = item.category.trim() || "기타";
    const group = groups.get(category) ?? [];
    group.push(item);
    groups.set(category, group);
  }
  return [...groups].sort(([a], [b]) => compareCatalogNames(a, b)).map(([category, items]) => ({
    category, items: [...items].sort((a, b) => compareCatalogNames(a.name, b.name) || compareCatalogNames(a.id, b.id)),
  }));
}

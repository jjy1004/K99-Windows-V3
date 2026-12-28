import { useEffect } from "react";
import type { Order } from "@workspace/api-client-react";
import { matchOrder } from "@/components/order-grid";
import { usePageState } from "@/hooks/use-k99-nav";

/** 검색에 맞는 카드는 누를 때까지 강조한다. 검색어가 바뀌거나 지워지면 누른 기록을 처음부터 다시 센다. */
export function useSearchHighlight(pageKey: string, search: string) {
  const query = search.trim();
  const [seen, patch] = usePageState<{ query: string; ids: string[] }>(`${pageKey}-highlight`, { query: "", ids: [] });
  useEffect(() => { if (seen.query !== query) patch({ query, ids: [] }); }, [seen.query, query, patch]);
  const ids = seen.query === query ? seen.ids : [];
  return {
    isHit: (order: Order) => !!query && !ids.includes(order.id) && matchOrder(order, query),
    dismiss: (id: string) => { if (query && !ids.includes(id)) patch({ query, ids: [...ids, id] }); },
  };
}

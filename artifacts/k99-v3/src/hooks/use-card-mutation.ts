import { useCallback, useRef, useState } from "react";
import { useUpdateOrder, type Order, type OrderUpdate } from "@workspace/api-client-react";
import { useRefresh } from "@/hooks/use-k99";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/k99";

/** 카드 단위 중복 실행 차단 + 실패 토스트. archived는 다른 필드와 섞지 않음. */
export function useCardMutation() {
  const update = useUpdateOrder(), refresh = useRefresh(), { toast } = useToast();
  const lock = useRef(new Set<string>());
  const [pending, setPending] = useState<Set<string>>(new Set());
  const mutateRef = useRef(update.mutateAsync); mutateRef.current = update.mutateAsync;
  const run = useCallback(async (o: Order, data: OrderUpdate, ok: string, fail: string) => {
    if (lock.current.has(o.id)) return null;
    if ("archived" in data && Object.keys(data).length > 1) throw new Error("보관 처리는 다른 변경과 함께 요청할 수 없습니다.");
    lock.current.add(o.id); setPending(new Set(lock.current));
    try {
      const r = await mutateRef.current({ id: o.id, data });
      await refresh();
      toast({ title: `${r.number} · ${ok}`, description: `${r.customerName} 고객` });
      return r;
    } catch (e) { toast({ variant: "destructive", title: fail, description: errMsg(e) }); return null; }
    finally { lock.current.delete(o.id); setPending(new Set(lock.current)); }
  }, [refresh, toast]);
  return { run, isBusy: (id: string) => pending.has(id) };
}

import { useCallback, useEffect, useRef } from "react";
import { afterKoreanComposition, type KoreanTextField } from "@/lib/korean-input-policy";

/** 화면·선택 대상이 바뀌면 예약한 편집/포커스 작업을 취소한다. */
export function useKoreanCompositionTasks(scope?: string | null) {
  const pending = useRef(new Set<() => void>());
  const currentScope = useRef(scope);
  currentScope.current = scope;
  useEffect(() => () => { pending.current.forEach(cancel => cancel()); pending.current.clear(); }, [scope]);
  return useCallback((field: KoreanTextField, run: () => void) => {
    const expectedScope = currentScope.current;
    let cancel = () => {};
    cancel = afterKoreanComposition(field, () => {
      pending.current.delete(cancel);
      if (currentScope.current === expectedScope) run();
    });
    pending.current.add(cancel);
    return () => { pending.current.delete(cancel); cancel(); };
  }, []);
}

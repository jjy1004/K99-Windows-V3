import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";

const TOKEN = "k99.nav.tab";
const tabToken = (() => { try { const token = sessionStorage.getItem(TOKEN) || crypto.randomUUID(); sessionStorage.setItem(TOKEN, token); return token; } catch { return String(Math.random()); } })();
const marker = () => window.history.state?.k99Navigation as { tab: string; depth: number } | undefined;

/** URL의 유사성으로 뒤로가기를 추측하지 않고 실제 브라우저 이력 항목에 깊이를 기록한다.
 * A→B→A를 탭으로 이동해도 뒤로는 B이며, 주소 직접 입력은 새 깊이 0이다. */
export function useTrackNavigation() {
  useLayoutEffect(() => {
    let depth = marker()?.tab === tabToken ? marker()!.depth : 0;
    let writing = false;
    const mark = () => {
      writing = true;
      window.history.replaceState({ ...(window.history.state ?? {}), k99Navigation: { tab: tabToken, depth } }, "");
      writing = false;
    };
    const push = () => { depth++; mark(); };
    const replace = () => { if (!writing) mark(); };
    const pop = () => { depth = marker()?.tab === tabToken ? marker()!.depth : 0; if (marker()?.tab !== tabToken) mark(); };
    mark();
    window.addEventListener("pushState", push);
    window.addEventListener("replaceState", replace);
    window.addEventListener("popstate", pop);
    return () => { window.removeEventListener("pushState", push); window.removeEventListener("replaceState", replace); window.removeEventListener("popstate", pop); };
  }, []);
}

/** 최상위 뒤로가기: 앱 내부 직전 화면이 있으면 history.back, 없으면(직접 주소 진입) 접수로 replace. */
export function useAppBack() {
  const [, setLocation] = useLocation();
  const busy = useRef(false);
  return useCallback(() => {
    if (busy.current) return;
    busy.current = true; setTimeout(() => { busy.current = false; }, 600);
    const m = marker();
    if (m?.tab === tabToken && m.depth > 0 && window.history.length > 1) window.history.back();
    else setLocation("/", { replace: true });
  }, [setLocation]);
}

/** sessionStorage에 보존되는 페이지 상태 (검색/정렬/페이지/탭/기간). */
export function usePageState<T>(key: string, initial: T) {
  const k = `k99.page.${key}`;
  const [v, setV] = useState<T>(() => { try { const r = sessionStorage.getItem(k); return r ? { ...initial, ...JSON.parse(r) } : initial; } catch { return initial; } });
  useEffect(() => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }, [k, v]);
  const patch = useCallback((p: Partial<T>) => setV(o => ({ ...o, ...p })), []);
  return [v, patch] as const;
}

/** 스크롤 위치 저장/복원. ready가 true가 될 때 1회 복원. */
export function useScrollRestore(key: string, ready: boolean) {
  const k = `k99.scroll.${key}`, done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    let y = 0;
    try { y = Number(sessionStorage.getItem(k) || 0); } catch { /* 브라우저 저장 제한 */ }
    if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [ready, k]);
  useEffect(() => {
    const save = () => { try { sessionStorage.setItem(k, String(window.scrollY)); } catch { /* 브라우저 저장 제한 */ } };
    window.addEventListener("scroll", save, { passive: true });
    return () => { window.removeEventListener("scroll", save); };
  }, [k]);
}

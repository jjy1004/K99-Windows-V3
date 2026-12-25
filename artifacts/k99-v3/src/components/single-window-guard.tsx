import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";

const LOCK_NAME = "k99-main-window";
const NOTICE_AFTER_MS = 1000;
/** 고객 화면과 설치도우미는 주 접수 창과 함께 열어 쓰므로 제외한다. */
const EXEMPT = ["/customer-display", "/setup-wizard"];

/**
 * 주 접수 창은 한 개만 사용한다. 잠금은 창이 닫히거나 비정상 종료되면 브라우저가 자동으로 풀고,
 * 기다리던 창이 이어받는다. 잠금을 지원하지 않는 접속 환경에서는 기존처럼 그대로 연다.
 */
export function SingleWindowGuard({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const exempt = EXEMPT.includes(location);
  const [state, setState] = useState<"checking" | "owner" | "duplicate">(() => navigator.locks ? "checking" : "owner");

  useEffect(() => {
    if (exempt || !navigator.locks) return;
    const abort = new AbortController();
    let release: (() => void) | undefined;
    // 새로고침 직후 이전 화면의 잠금이 풀리는 짧은 시간은 안내하지 않는다.
    const timer = window.setTimeout(() => setState(current => current === "owner" ? current : "duplicate"), NOTICE_AFTER_MS);
    navigator.locks.request(LOCK_NAME, { signal: abort.signal }, () => {
      window.clearTimeout(timer);
      setState("owner");
      return new Promise<void>(resolve => { release = resolve; });
    }).catch(() => { if (!abort.signal.aborted) setState("owner"); });
    return () => {
      window.clearTimeout(timer);
      abort.abort();
      release?.();
    };
  }, [exempt]);

  if (exempt || state === "owner") return <>{children}</>;
  if (state === "checking") return null;
  return (
    <main role="alert" className="min-h-[100dvh] flex items-center justify-center p-6" data-testid="page-duplicate-window">
      <div className="max-w-xl rounded-xl border-2 border-primary bg-card p-8 text-center">
        <h1 className="text-[26px] font-bold">접수 프로그램이 이미 열려 있습니다</h1>
        <p className="mt-4 text-[18px] font-semibold">먼저 열어 둔 접수 창을 사용해 주세요. 작업 표시줄에서 찾을 수 있습니다.</p>
        <p className="mt-2 text-[15px]">먼저 연 창을 닫으면 이 창에서 자동으로 이어집니다.</p>
        <button type="button" className="chip mt-6 text-[18px] font-bold" onClick={() => window.close()} data-testid="button-close-duplicate">이 창 닫기</button>
      </div>
    </main>
  );
}

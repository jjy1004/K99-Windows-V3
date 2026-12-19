import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import {
  getGetAccessStateQueryKey,
  getAccessState,
  usePerformAccessAction,
  type AccessActionInput,
  type AccessActionResult,
} from "@workspace/api-client-react";

export function errorText(err: unknown): string {
  const data = (err as { data?: unknown } | null)?.data;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    const m = d.message ?? d.error ?? d.detail;
    if (typeof m === "string" && m.trim()) return koreanSystemMessage(m);
  }
  if (typeof data === "string" && data.trim()) return koreanSystemMessage(data);
  if (err instanceof Error && err.message) return koreanSystemMessage(err.message);
  return "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.";
}

/** 인증 동작 실행 후 상태 캐시를 서버 응답과 동기화 */
export function useAccessAction() {
  const qc = useQueryClient();
  const m = usePerformAccessAction();
  const [checking, setChecking] = useState(false);
  const run = async (data: AccessActionInput): Promise<AccessActionResult> => {
    const queryKey = getGetAccessStateQueryKey();
    const login = data.action === "login" || data.action === "guest";
    const synchronize = login || data.action === "pin-setup" || data.action === "pin-unlock";
    if (login) setChecking(true);
    try {
      if (synchronize) await qc.cancelQueries({ queryKey, exact: true });
      const res = await m.mutateAsync({ data });
      if (login && res.state?.user) {
        // 쿠키가 차단된 성공을 비밀번호 오류나 유지되는 로그인으로 오인하지 않는다. (회원·비회원 공통)
        const confirmed = await getAccessState().catch(() => {
          throw new Error("로그인 결과를 재확인하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.");
        });
        if (!confirmed.user || confirmed.user.id !== res.state.user.id) {
          await qc.cancelQueries({ queryKey, exact: true });
          qc.setQueryData(queryKey, confirmed);
          throw new Error("인증은 확인됐지만 로그인 정보를 유지하지 못했습니다. 브라우저에서 주소를 직접 열고 쿠키 허용 상태를 확인해 주세요.");
        }
        res.state = confirmed;
      }
      if (synchronize) await qc.cancelQueries({ queryKey, exact: true });
      if (res.state) qc.setQueryData(queryKey, res.state);
      else void qc.invalidateQueries({ queryKey });
      return res;
    } catch (e) {
      void qc.invalidateQueries({ queryKey: getGetAccessStateQueryKey() });
      throw e;
    } finally {
      if (login) setChecking(false);
    }
  };
  return { run, pending: checking || m.isPending };
}

export function fmtDate(v: string | null | undefined) {
  if (!v) return "-";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const part = (type: string) => parts.find(value => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

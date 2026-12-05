import { getWorkspace } from "@workspace/api-client-react";

/** 서버 기동 지연·일시적인 연결 실패만 재시도한다. 잘못된 요청은 반복하지 않는다. */
export function retryWorkspace(failureCount: number, error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return failureCount < 3 && !(status && status >= 400 && status < 500 && status !== 408 && status !== 429);
}

export async function loadWorkspace(signal?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const data = await getWorkspace({
      signal: controller.signal,
      cache: "no-store",
      responseType: "json",
    });
    if (!data || !Array.isArray(data.customers) || !Array.isArray(data.orders)
      || !Array.isArray(data.catalog) || !data.settings || !data.summary) {
      throw new Error("작업 데이터 응답 형식이 올바르지 않습니다.");
    }
    return data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

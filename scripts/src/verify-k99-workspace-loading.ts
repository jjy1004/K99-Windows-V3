import assert from "node:assert/strict";
import { loadWorkspace, retryWorkspace } from "../../artifacts/k99-v3/src/lib/workspace-loading";

const originalFetch = globalThis.fetch;
const data = { customers: [], orders: [], catalog: [], settings: {}, summary: {} };
try {
  globalThis.fetch = async (_input, options) => {
    assert.equal(options?.cache, "no-store");
    assert.ok(options?.signal);
    return Response.json(data);
  };
  assert.deepEqual(await loadWorkspace(), data);
  assert.equal(retryWorkspace(0, new TypeError("연결 실패")), true);
  assert.equal(retryWorkspace(2, { status: 503 }), true);
  assert.equal(retryWorkspace(3, { status: 503 }), false);
  assert.equal(retryWorkspace(0, { status: 404 }), false);
  assert.equal(retryWorkspace(0, { status: 429 }), true);

  globalThis.fetch = async () => Response.json({ customers: [] });
  await assert.rejects(loadWorkspace(), /응답 형식/);
  globalThis.fetch = async () => new Response("<html>시작 중</html>", { headers: { "content-type": "text/html" } });
  await assert.rejects(loadWorkspace());
  globalThis.fetch = async () => Response.json({ error: "기동 중" }, { status: 503 });
  await assert.rejects(loadWorkspace(), (error: unknown) => (error as { status: number }).status === 503);

  globalThis.fetch = async (_input, options) => {
    assert.equal(options?.signal?.aborted, true);
    throw new DOMException("취소됨", "AbortError");
  };
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(loadWorkspace(controller.signal), { name: "AbortError" });
  console.log("작업 데이터 조회·재시도·잘못된 응답·요청 취소 검사 통과");
} finally {
  globalThis.fetch = originalFetch;
}

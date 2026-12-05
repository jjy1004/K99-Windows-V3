// 격리 UI 검사 전용. 이 파일은 앱 진입점에 연결하지 않는다.
// 모든 API·클립보드·카카오톡 요청은 이 탭의 메모리 응답으로 대체한다.
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AccessGate } from "./AccessGate";
import { MessageActions } from "@/components/message-actions";
import "@/index.css";

const originalFetch = window.fetch.bind(window);
const phone = "00000000101", password = "격리검증용비밀번호!8";
let logged = false, admin = false, locked = false, failed = 0, pin = "", remembered = "";
let copied = 0, opened = 0, pinRequests = 0;
const member = () => ({
  id: "isolated-pin-admin", phone, name: "격리 검증 관리자", storeName: "실제 자료 미사용",
  role: "admin", status: locked ? "locked" : "active", blocked: false, failedAttempts: failed,
  approvalUntil: null, trialStartedAt: null, trialUntil: null, lockedAt: locked ? new Date().toISOString() : null,
  unlockedAt: null, lastLoginAt: null, createdAt: "2026-12-04T00:00:00Z", recoveryPinConfigured: !!pin,
});
const state = () => ({
  mode: "desktop", configured: true, connected: true, needsBootstrap: false, bootstrapReady: false,
  rememberedPhone: remembered, user: logged ? member() : null, allowed: logged && !locked,
  admin: logged && admin && !locked ? member() : null, serverTime: new Date().toISOString(),
  today: "2026-12-04", message: locked ? "비밀번호 5회 오류로 사용이 제한되었습니다." : "",
  centralUrl: "https://example.invalid", leaseMs: 0, selfPinRecoverySupported: true,
});
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const counters = () => { document.getElementById("pin-test-counters")!.textContent = JSON.stringify({ copied, opened, pinRequests, failed, locked, pinConfigured: !!pin, realApiRequests: 0 }); };
Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
  write: async () => { copied++; counters(); }, writeText: async () => {},
} });
window.fetch = async (input, init) => {
  const request = input instanceof Request ? input : undefined;
  const url = new URL(request?.url ?? String(input), location.href);
  if (!url.pathname.startsWith("/api/")) return originalFetch(input, init);
  if (url.pathname === "/api/access/state") return json(state());
  if (url.pathname.startsWith("/api/access/admin/members")) return json({ members: [], total: 0, page: 1, pageSize: 50 });
  if (url.pathname.startsWith("/api/access/admin/audit")) return json({ date: "2026-12-04", errors: [], events: [] });
  if (url.pathname === "/api/local/kakao/open") { opened++; counters(); return json({ state: "opened", message: "격리 검사: 카카오톡 창 실행 요청을 확인했습니다." }); }
  if (url.pathname !== "/api/access/action") throw new Error("격리 UI에서 실제 API 호출 금지: " + url.pathname);
  const body = JSON.parse(String(init?.body ?? await request?.text() ?? "{}"));
  if (body.action === "login") {
    if (locked) return json({ error: "비밀번호 5회 오류로 사용이 제한되었습니다." }, 423);
    if (body.phone.replace(/[^0-9]/g, "") !== phone || body.password !== password) {
      failed++; if (failed >= 5) { locked = true; logged = false; admin = false; }
      counters();
      return json({ error: locked ? "비밀번호 5회 오류로 사용이 제한되었습니다." : `비밀번호가 일치하지 않습니다. (${failed}/5회)` }, locked ? 423 : 401);
    }
    logged = true; remembered = phone; failed = 0;
  } else if (body.action === "admin-login") {
    if (body.password !== password) return json({ error: "관리자 비밀번호가 일치하지 않습니다." }, 401);
    admin = true;
  } else if (body.action === "pin-setup") {
    if (!logged || !admin || pin || !/^[0-9]{6}$/.test(body.pin)) return json({ error: "격리 PIN 설정 거절" }, 403);
    pin = body.pin;
  } else if (body.action === "admin-logout") admin = false;
  else if (body.action === "logout") { logged = false; admin = false; }
  else if (body.action === "pin-unlock") {
    pinRequests++;
    if (body.phone !== phone || !pin || body.pin !== pin) { counters(); return json({ error: "PIN이 일치하지 않습니다. (1/5회)" }, 401); }
    locked = false; failed = 0; logged = false; admin = false; counters();
    return json({ message: "본인 계정의 비밀번호 잠금을 해제했습니다. 기존 비밀번호로 다시 로그인해 주세요.", state: state() });
  } else return json({ error: "격리 UI 검사에 없는 작업" }, 400);
  counters(); return json({ message: "격리 검사 처리 완료", state: state() });
};
const image = async () => new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" });
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
  <AccessGate><main className="p-8 space-y-4" data-testid="pin-test-workspace">
    <h1>격리 검증 접수 화면</h1><p>본 화면은 실제 DB·운영 인증·PC 카카오톡과 연결하지 않습니다.</p>
    <MessageActions recipient="00000000101" text="격리 이미지 복사 검사입니다." image={image} />
  </main></AccessGate>
</QueryClientProvider>);

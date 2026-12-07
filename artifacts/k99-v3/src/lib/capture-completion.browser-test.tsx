import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CaptureStudio } from "@/components/capture";
import { AutoTagDelivery } from "@/components/auto-tag-delivery";
import InspectionPage from "@/pages/inspection";
import { useWorkspace } from "@/hooks/use-k99";
import type { Workspace } from "@workspace/api-client-react";

// 실제 앱 경로에 등록하지 않는 검사 전용 진입점. 모든 API 호출을 가상 자료로 차단한다.
const workspace = structuredClone((window as unknown as { __captureCompletionData: Workspace }).__captureCompletionData);
const order = workspace.orders[0]!;
order.paymentMethod = "voucher"; order.total = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
const scenario = new URLSearchParams(location.search).get("scenario") ?? "manual";
const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 480;
const context = canvas.getContext("2d")!;
setInterval(() => { context.fillStyle = "#384a5b"; context.fillRect(0, 0, 640, 480); context.fillStyle = "white"; context.font = "bold 32px sans-serif"; context.fillText("실장비 미연결 가상 영상", 60, 230); }, 120);
const stream = canvas.captureStream(12);
const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const issued = new Set<string>(), pending: { id: string; itemId: string; orderId: string }[] = [];
let releasePhoto: (() => void) | undefined;
const bridge = {
  stream, workspace, scenario, posts: 0, transitions: 0, prints: 0, completionGets: 0, callbacks: 0, pendingPhotos: 0, get issued() { return [...issued]; },
  failCompletion: scenario === "error", holdPhoto: scenario === "pending", raceOnLast: scenario === "race",
  queueRemaining() {
    for (const item of order.items) if (!issued.has(item.id) && !pending.some(tag => tag.itemId === item.id)) pending.push({ id: `tag-${item.id}`, itemId: item.id, orderId: order.id });
    void client.invalidateQueries({ queryKey: ["/api/auto-tags/pending"] });
  },
  allowCompletion() { bridge.failCompletion = false; },
  releasePhoto() { bridge.holdPhoto = false; releasePhoto?.(); },
};
Object.assign(window, { __captureCompletionFixture: bridge });
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
  if (!url.pathname.startsWith("/api/")) return nativeFetch(input, init);
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  if (url.pathname === "/api/workspace") return response(workspace);
  if (url.pathname === "/api/capture-storage") return response({ ready: true, message: "검사 전용 가상 저장 경로",
    intakePath: "D:\\K99과천매장\\01_고객세탁사진", comparisonPath: "D:\\K99과천매장\\02_세탁전후사진" });
  if (url.pathname.endsWith("/capture-completion")) {
    if (method === "GET") {
      bridge.completionGets++;
      return response({ order, orderStamp: "a".repeat(64), totalItems: order.items.length, issuedItems: issued.size, allIssued: issued.size === order.items.length });
    }
    bridge.posts++;
    await new Promise(resolve => setTimeout(resolve, 80));
    if (bridge.failCompletion) return response({ error: "가상 정액권 잔액 부족 · 출력 기록 보존" }, 409);
    if (body.source !== "button") return response({ error: "촬영창의 접수 완료 버튼을 눌러 주세요." }, 409);
    if (order.status === "draft") {
      order.status = "received"; bridge.transitions++; workspace.customers[0]!.visits++;
      workspace.customers[0]!.balance -= order.total;
    }
    return response(order);
  }
  if (url.pathname.endsWith("/capture") && method === "POST") {
    if (bridge.holdPhoto) {
      bridge.pendingPhotos++;
      try { await new Promise<void>(resolve => { releasePhoto = resolve; }); }
      finally { bridge.pendingPhotos--; }
    }
    const photo = { id: crypto.randomUUID(), itemId: body.itemId, kind: body.kind, material: body.material, color: body.color,
      url: body.dataUrl, archivePath: "가상 검사 사진", createdAt: new Date().toISOString() };
    order.photos.push(photo);
    if (body.kind !== "comparison" && !issued.has(body.itemId) && !pending.some(tag => tag.itemId === body.itemId))
      pending.push({ id: `tag-${body.itemId}`, itemId: body.itemId, orderId: order.id });
    return response(photo);
  }
  if (url.pathname === `/api/orders/${order.id}` && method === "PATCH") {
    if (body.items) order.items = body.items;
    return response(order);
  }
  if (url.pathname === "/api/auto-tags/pending") return response(pending);
  if (url.pathname.endsWith("/claim")) {
    const id = url.pathname.split("/").at(-2)!;
    const index = pending.findIndex(tag => tag.id === id), tag = pending.splice(index, 1)[0];
    return response({ claimed: index >= 0, html: tag?.itemId, filename: `${id}.html` });
  }
  if (url.pathname.endsWith("/print") && url.pathname.includes("/auto-tags/")) {
    const id = url.pathname.split("/").at(-2)!; bridge.prints++;
    const itemId = id.slice(4);
    if (scenario === "uncertain" && itemId === order.items.at(-1)!.id) return response({ state: "uncertain", message: "가상 불확실 출력 · 자동 재인쇄 금지" });
    issued.add(itemId);
    if (bridge.raceOnLast && issued.size === order.items.length) {
      bridge.raceOnLast = false;
      document.querySelector<HTMLButtonElement>('[data-testid="button-complete-capture"]')?.click();
    }
    return response({ state: "submitted", message: "가상 대기열 전달 성공" });
  }
  if (url.pathname.endsWith("/tags")) return response([]);
  if (url.pathname.includes("/access/")) return response({ authenticated: false });
  return response({ error: `검사에서 허용하지 않은 API: ${url.pathname}` }, 400);
};
function App() {
  const q = useWorkspace(), [done, setDone] = useState(false);
  const current = q.data?.orders.find(candidate => candidate.id === order.id) ?? order;
  return <>
    <AutoTagDelivery />
    {done ? <><p className="p-4 text-xl font-bold" data-testid="fixture-completed">같은 접수 확정 · 검수 카드 확인 · 전환 {bridge.transitions}회 · 호출 {bridge.callbacks}회</p><InspectionPage /></>
      : <CaptureStudio order={current} initial={{ itemId: order.items[0]!.id, material: "면", color: "흰색", kind: scenario === "comparison" ? "comparison" : "intake" }}
        footKey="F9" open onClose={() => {}}
        onComplete={() => { bridge.callbacks++; setDone(true); }} />}
  </>;
}
createRoot(document.getElementById("fixture-root")!).render(<QueryClientProvider client={client}><TooltipProvider><App /></TooltipProvider></QueryClientProvider>);
if (["auto", "error", "uncertain"].includes(scenario)) {
  pending.push({ id: `tag-${order.items[0]!.id}`, itemId: order.items[0]!.id, orderId: order.id });
}
if (scenario === "race") bridge.queueRemaining();

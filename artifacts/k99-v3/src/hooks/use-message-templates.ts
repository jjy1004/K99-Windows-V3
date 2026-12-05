import { useCallback, useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getGetWorkspaceQueryKey } from "@workspace/api-client-react";
import { DEFAULT_MESSAGES, messageTitle, messageValues, renderMessage, messagePricingWarnings, type MessageContext } from "@workspace/k99-core/policies";
import { useWorkspace } from "./use-k99";

const SIGNAL = "k99-message-settings-saved";
const subscriptions = new WeakMap<QueryClient, { count: number; close: () => void }>();
/** 본문·고객정보를 다른 창에 보내지 않고 설정 재조회 신호만 전달한다. */
export function notifyMessageSettingsSaved() {
  let notified = false;
  try { const channel = new BroadcastChannel(SIGNAL); channel.postMessage(SIGNAL); channel.close(); notified = true; } catch { /* 저장소 신호를 함께 시도한다. */ }
  try { localStorage.setItem(SIGNAL, `${Date.now()}-${Math.random()}`); notified = true; } catch { /* 호출 화면이 실패 여부를 안내한다. */ }
  return notified;
}
export function useMessageSettingsSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const existing = subscriptions.get(qc);
    const release = () => {
      const sub = subscriptions.get(qc);
      if (sub && --sub.count === 0) { sub.close(); subscriptions.delete(qc); }
    };
    if (existing) { existing.count++; return release; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => { timer = undefined; void qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() }); }, 25);
    };
    const storage = (e: StorageEvent) => { if (e.key === SIGNAL) refresh(); };
    let channel: BroadcastChannel | undefined;
    try { channel = new BroadcastChannel(SIGNAL); channel.onmessage = refresh; } catch { /* 기존 조회·저장소 알림을 유지한다. */ }
    window.addEventListener("storage", storage);
    subscriptions.set(qc, { count: 1, close: () => { clearTimeout(timer); channel?.close(); window.removeEventListener("storage", storage); } });
    return release;
  }, [qc]);
}
export function useMessageTemplates(context: MessageContext) {
  const ws = useWorkspace();
  useMessageSettingsSync();
  const settings = ws.data?.settings;
  const order = context.orderId ? ws.data?.orders.find(o => o.id === context.orderId)
    : context.number ? ws.data?.orders.find(o => o.number === context.number && (!context.recipient || o.customerPhone === context.recipient)) : undefined;
  const customer = order ? ws.data?.customers.find(c => c.id === order.customerId) : undefined;
  const resolvedContext: MessageContext = {
    name: order?.customerName, recipient: order?.customerPhone, amount: order?.total, ...context,
    createdAt: context.createdAt ?? order?.createdAt,
    items: context.items ?? order?.items,
    subtotal: context.subtotal ?? (context.items ? context.items.reduce((n, i) => n + i.price * i.quantity, 0) : order?.subtotal),
    address: context.address ?? customer?.address,
    paymentMethod: context.paymentMethod ?? order?.paymentMethod,
    pricing: context.pricing ?? (order && order.status !== "draft" ? order : undefined),
  };
  const values = messageValues(settings, resolvedContext);
  return {
    settings, values,
    validateText: (text: string) => messagePricingWarnings(text, settings, resolvedContext),
    get: (key: keyof typeof DEFAULT_MESSAGES) => ({
      label: messageTitle(settings, key),
      ...renderMessage(settings?.messages?.[key] ?? DEFAULT_MESSAGES[key], values),
    }),
  };
}
/** 기본값은 매번 공통 설정에서 파생한다. 제목만 바뀌면 현장 편집은 보존한다. */
export function useMessageDrafts() {
  const [drafts, setDrafts] = useState<Record<string, { source: string; text: string }>>({});
  const reset = useCallback(() => setDrafts({}), []);
  return {
    reset,
    get: (key: string, source: string) => drafts[key]?.source === source ? drafts[key].text : source,
    set: (key: string, source: string, text: string) => setDrafts(prev => ({ ...prev, [key]: { source, text } })),
  };
}

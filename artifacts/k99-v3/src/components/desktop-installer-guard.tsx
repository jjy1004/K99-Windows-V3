import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getUpdateBlockReason, setUpdateInputLock } from "@/lib/update-safety";

/** 업무를 저장·취소하지 않는다. 설치기가 요청한 동안 안전한 화면만 잠시 입력 잠금한다. */
export function startDesktopInstallerGuard(client: { isMutating(): number }, origin: string,
  readBlockReason = getUpdateBlockReason, setInputLock = setUpdateInputLock) {
  const id = crypto.randomUUID(), drafts = new Map<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, string>();
  let frozen = false, stopped = false, active = false, sequence = 0;
  let overlay: HTMLDivElement | undefined;
  const root = document.getElementById("root");
  function remember(event: Event) {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
      if (!drafts.has(target)) drafts.set(target, event.type === "beforeinput" ? target.value
        : "defaultValue" in target ? target.defaultValue : [...target.options].find(o => o.defaultSelected)?.value ?? "");
    }
  }
  function busy() {
    for (const [target, baseline] of drafts) {
      if (!target.isConnected || target.value === baseline) drafts.delete(target);
    }
    return client.isMutating() > 0 || !!readBlockReason() || drafts.size > 0;
  }
  function lock(value: boolean) {
    if (frozen === value) return;
    frozen = value; setInputLock(value);
    if (root) root.inert = value;
    if (value) {
      overlay = document.createElement("div");
      overlay.setAttribute("role", "status");
      overlay.dataset.k99Installer = "waiting";
      overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#f5f2e9;color:#102b48;font:700 32px/1.8 '맑은 고딕',sans-serif;padding:40px;text-align:center";
      overlay.textContent = "새 프로그램 설치를 준비하고 있습니다. 고객·접수·정액권·사진 자료는 그대로 유지됩니다.";
      document.body.append(overlay);
    } else { overlay?.remove(); overlay = undefined; }
  }
  function block(event: Event) {
    if (frozen) { event.preventDefault(); event.stopImmediatePropagation(); }
  }
  async function pulse(closed = false) {
    if ((active && !closed) || stopped) return;
    active = true;
    try {
      const blocked = busy();
      const params = new URLSearchParams({ id, seq: String(++sequence), busy: blocked ? "1" : "0", frozen: frozen ? "1" : "0", alive: closed ? "0" : "1" });
      const response = await fetch(`${origin}/__k99_installer/view?${params}`, { headers: { "X-K99-Local-View": "1" },
        cache: "no-store", keepalive: closed, signal: AbortSignal.timeout(2000) });
      if (!response.ok || stopped) return;
      const state = await response.json() as { requested?: boolean };
      if (state.requested && !busy() && !frozen) {
        lock(true);
        // 입력 차단을 적용한 뒤 다음 응답으로 설치기에 확인한다.
        active = false; void pulse(); return;
      }
      if (!state.requested && frozen) lock(false);
    } catch { /* 서버 교체 중에는 업무를 저장·폐기하거나 다른 주소로 이동하지 않는다. */ }
    finally { active = false; }
  }
  const close = () => { void pulse(true); };
  const types = ["keydown", "pointerdown", "beforeinput", "paste", "submit"] as const;
  document.addEventListener("beforeinput", remember, true);
  document.addEventListener("change", remember, true);
  for (const type of types) document.addEventListener(type, block, true);
  window.addEventListener("pagehide", close);
  const interval = window.setInterval(() => { void pulse(); }, 1000);
  void pulse();
  return () => {
    void pulse(true); stopped = true; clearInterval(interval);
    window.removeEventListener("pagehide", close);
    document.removeEventListener("beforeinput", remember, true);
    document.removeEventListener("change", remember, true);
    for (const type of types) document.removeEventListener(type, block, true);
    lock(false);
  };
}

export function DesktopInstallerGuard() {
  const client = useQueryClient();
  useEffect(() => {
    if (location.protocol !== "http:" || location.hostname !== "127.0.0.1" || location.port !== "47993") return;
    return startDesktopInstallerGuard(client, location.origin);
  }, [client]);
  return null;
}

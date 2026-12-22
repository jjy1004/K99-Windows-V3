import { useEffect, useRef } from "react";

export function isFootswitchKey(
  event: Partial<Pick<KeyboardEvent, "key" | "code">> | null | undefined,
  shortcut: string | null | undefined,
) {
  if (typeof shortcut !== "string" || !shortcut) return false;
  const key = typeof event?.key === "string" ? event.key.toLowerCase() : "";
  const code = typeof event?.code === "string" ? event.code.toLowerCase() : "";
  if (!key && !code) return false;
  if (shortcut === "Space" || shortcut === " ") return code === "space" || event?.key === " ";
  const target = shortcut.trim().toLowerCase();
  if (!target) return false;
  return key === target || code === target;
}

export function bindFootswitch(target: EventTarget, shortcut: string, shoot: () => void) {
  const onKey = (event: Event) => {
    const key = event as KeyboardEvent;
    const functionKey = typeof shortcut === "string" && /^F\d{1,2}$/i.test(shortcut);
    if ((!functionKey && (key.isComposing || key.keyCode === 229)) || key.ctrlKey || key.altKey || key.metaKey
      || !isFootswitchKey(key, shortcut)) return;
    key.preventDefault();
    key.stopImmediatePropagation();
    if (key.type === "keydown" && !key.repeat) shoot();
  };
  const options = { capture: true };
  target.addEventListener("keydown", onKey, options);
  target.addEventListener("keyup", onKey, options);
  return () => {
    target.removeEventListener("keydown", onKey, options);
    target.removeEventListener("keyup", onKey, options);
  };
}

/** 모달 버튼의 기본 키 동작보다 먼저 처리하여 스페이스의 이중 촬영·클릭을 막는다. */
export function useFootswitch(open: boolean, shortcut: string, shoot: () => void) {
  const shootRef = useRef(shoot);
  shootRef.current = shoot;
  useEffect(() => {
    if (!open) return;
    return bindFootswitch(window, shortcut, () => shootRef.current());
  }, [open, shortcut]);
}

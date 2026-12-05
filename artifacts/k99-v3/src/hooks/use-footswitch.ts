import { useEffect, useRef } from "react";

export function isFootswitchKey(event: Pick<KeyboardEvent, "key" | "code">, shortcut: string) {
  if (shortcut === "Space" || shortcut === " ") return event.code === "Space" || event.key === " ";
  return event.key.toLowerCase() === shortcut.toLowerCase() || event.code.toLowerCase() === shortcut.toLowerCase();
}

export function bindFootswitch(target: EventTarget, shortcut: string, shoot: () => void) {
  const onKey = (event: Event) => {
    const key = event as KeyboardEvent;
    const functionKey = /^F\d{1,2}$/i.test(shortcut);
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

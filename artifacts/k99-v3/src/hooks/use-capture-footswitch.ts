import { useEffect, useRef } from "react";
import { isFootswitchKey } from "./use-footswitch";

const KEYS = { zoom: ["F6", "F9", "a", "1"], next: ["F8", "b", "2"], shoot: ["F7", "c", "3"] } as const;
type Action = keyof typeof KEYS;
const GROUPS = Object.entries(KEYS) as [Action, readonly string[]][];
const LEGACY_KEYS: Partial<Record<number, Action>> = { 117: "zoom", 65: "zoom", 49: "zoom", 97: "zoom", 118: "shoot", 66: "next", 50: "next", 98: "next", 119: "next", 120: "zoom", 67: "shoot", 51: "shoot", 99: "shoot" };

/** 촬영창 전용이다. 기존 접수·다른 화면의 키 처리는 변경하지 않는다. */
export function bindCaptureFootswitch(target: EventTarget, action: Action, configured: string, run: () => void) {
  const shortcut = configured === " " ? "Space" : (configured ?? "").trim();
  const listener = (event: Event) => {
    const key = event as KeyboardEvent;
    const element = key.target as HTMLElement | null;
    const active = typeof document === "undefined" ? null : document.activeElement as HTMLElement | null;
    if (key.ctrlKey || key.altKey || key.metaKey) return;
    const name = (key.key ?? "").toLowerCase(), code = (key.code ?? "").toLowerCase();
    const codeMatches = (value: string) => code === value.toLowerCase()
      || (/^[a-z]$/i.test(value) && code === `key${value.toLowerCase()}`)
      || (/^[0-9]$/.test(value) && (code === `digit${value}` || code === `numpad${value}`));
    // 설정 키가 기본 키와 겹쳐도 확대/다음 품목이 촬영으로 바뀌거나 중복 실행되지 않는다.
    const canonical = GROUPS.find(([, values]) => values.some(value => name === value.toLowerCase()))?.[0]
      ?? GROUPS.find(([, values]) => values.some(codeMatches))?.[0]
      ?? LEGACY_KEYS[key.keyCode];
    if (canonical ? canonical !== action : !shortcut || !(isFootswitchKey(key, shortcut) || codeMatches(shortcut))) return;
    const editing = 'input:not([type="file"]):not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="image"]):not([type="color"]):not([type="hidden"]),textarea,select,[role="textbox"],[role="combobox"],[contenteditable]:not([contenteditable="false"])';
    if (element?.closest?.(editing) || active?.closest?.(editing)) {
      if (/^f\d+$/i.test(name) || /^f\d+$/i.test(code)) { key.preventDefault(); key.stopImmediatePropagation(); }
      return;
    }
    key.preventDefault();
    key.stopImmediatePropagation();
    if (key.type === "keydown" && !key.repeat) run();
  };
  const options = { capture: true };
  target.addEventListener("keydown", listener, options);
  target.addEventListener("keyup", listener, options);
  return () => {
    target.removeEventListener("keydown", listener, options);
    target.removeEventListener("keyup", listener, options);
  };
}

export function useCaptureFootswitch(open: boolean, action: Action, configured: string, run: () => void) {
  const ref = useRef(run);
  ref.current = run;
  useEffect(() => {
    if (!open) return;
    return bindCaptureFootswitch(window, action, configured, () => ref.current());
  }, [open, action, configured]);
}

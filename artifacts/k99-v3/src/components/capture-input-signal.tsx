import { useLayoutEffect, useState } from "react";

const EMPTY = "마지막 입력 신호: key=[없음] / code=[없음] / keyCode=[없음] / gamepad=[없음]";

/** 관찰만 한다. 이벤트 차단·기능 실행·설정 저장은 하지 않는다. */
export function observeCaptureInput(target: EventTarget, show: (text: string) => void, browser: Window = window) {
  const keyboard = (event: Event) => {
    const key = event as KeyboardEvent;
    show(`마지막 입력 신호: key=[${key.key || "없음"}] / code=[${key.code || "없음"}] / keyCode=[${key.keyCode ?? "없음"}] / gamepad=[없음]`);
  };
  target.addEventListener("keydown", keyboard, { capture: true });
  let frame: number | undefined;
  let held = new Set<string>();
  const poll = () => {
    const next = new Set<string>();
    try {
      const pads = browser.navigator.getGamepads?.() ?? [];
      for (const pad of pads) {
        if (!pad) continue;
        pad.buttons.forEach((button, index) => {
          if (!button.pressed && !(button.value > 0.5)) return;
          const id = `${pad.index}:${index}`;
          next.add(id);
          if (!held.has(id))
            show(`마지막 입력 신호: key=[없음] / code=[없음] / keyCode=[없음] / gamepad=[${index}]`);
        });
      }
    } catch { /* 게임패드 API 미지원·권한 제한이어도 키보드 관찰은 유지한다. */ }
    held = next;
    frame = browser.requestAnimationFrame(poll);
  };
  frame = browser.requestAnimationFrame(poll);
  return () => {
    target.removeEventListener("keydown", keyboard, { capture: true });
    if (frame !== undefined) browser.cancelAnimationFrame(frame);
  };
}

export function CaptureInputSignal({ open }: { open: boolean }) {
  const [signal, setSignal] = useState(EMPTY);
  // 기존 촬영 훅의 useEffect보다 먼저 등록해 stopImmediatePropagation 전 신호를 관찰한다.
  useLayoutEffect(() => {
    if (!open) return;
    setSignal(EMPTY);
    return observeCaptureInput(window, setSignal);
  }, [open]);
  return <p className="shrink-0 truncate px-4 py-1 text-xs font-semibold" title={signal} data-testid="capture-input-signal">{signal}</p>;
}

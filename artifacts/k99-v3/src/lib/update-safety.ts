import { useEffect } from "react";
const guards = new Map<symbol, string>();
let inputLocked = false;
if (typeof window !== "undefined") {
  const block = (event: KeyboardEvent) => {
    if (inputLocked && (event.key === "F7" || event.key === "F9")) { event.preventDefault(); event.stopImmediatePropagation(); }
  };
  window.addEventListener("keydown", block, true);
  window.addEventListener("keyup", block, true);
}
export function setUpdateInputLock(value: boolean) { inputLocked = value; }
/** 업무 입력을 저장하거나 버리지 않는다. 업데이트 진입만 보류한다. */
export function useUpdateSafety(blocked: boolean, message: string) {
  useEffect(() => {
    const key = Symbol();
    if (blocked) guards.set(key, message);
    return () => { guards.delete(key); };
  }, [blocked, message]);
}
export function getUpdateBlockReason(ignoreDialogs = false) {
  return [...guards.values()][0] ?? (!ignoreDialogs && document.querySelector('[role="dialog"][data-state="open"]')
    ? "열려 있는 작업 창을 먼저 마친 뒤 업데이트해 주세요. 작성 중인 내용은 그대로 유지됩니다." : null);
}

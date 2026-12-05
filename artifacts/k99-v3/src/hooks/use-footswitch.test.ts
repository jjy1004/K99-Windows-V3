import assert from "node:assert/strict";
import { bindFootswitch, isFootswitchKey } from "./use-footswitch";

function press(target: EventTarget, type: string, key: string, extra = {}) {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { key, code: key === " " ? "Space" : key, repeat: false, ...extra });
  target.dispatchEvent(event);
  return event;
}
for (const shortcut of ["F6", "F7", "F8", "F9", "Space"]) {
  const target = new EventTarget();
  let shots = 0;
  const stop = bindFootswitch(target, shortcut, () => shots++);
  const key = shortcut === "Space" ? " " : shortcut;
  assert.equal(press(target, "keydown", key).defaultPrevented, true);
  press(target, "keydown", key, { repeat: true });
  assert.equal(press(target, "keyup", key).defaultPrevented, true);
  assert.equal(shots, 1, "한 번 밟음과 키 반복은 한 번만 촬영");
  press(target, "keydown", key);
  press(target, "keyup", key);
  assert.equal(shots, 2, "다음 밟음은 포커스 재선택 없이 촬영");
  const composing = press(target, "keydown", key, { isComposing: true });
  const expected = shortcut === "Space" ? 2 : 3;
  assert.equal(composing.defaultPrevented, shortcut !== "Space", "기능 키는 한글 조합 중에도 기본 동작을 막는다");
  assert.equal(shots, expected);
  press(target, "keydown", key, { ctrlKey: true });
  assert.equal(shots, expected);
  stop();
  press(target, "keydown", key);
  assert.equal(shots, expected, "모달 닫힘 후 리스너 해제");
}
assert.equal(isFootswitchKey({ key: "F8", code: "F8" }, "F9"), false);
console.log("풋스위치 3종·연속 입력·반복 방지·조합 보호·리스너 해제 검사 통과");

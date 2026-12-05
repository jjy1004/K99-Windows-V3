import assert from "node:assert/strict";
import { bindCaptureFootswitch } from "./use-capture-footswitch";
for (const [action, standard, letter, digit, configured] of [
  ["zoom", "F6", "a", "1", "F11"], ["next", "F8", "b", "2", "F10"], ["shoot", "F7", "c", "3", "F12"],
] as const) {
  const target = new EventTarget();
  let count = 0;
  const stop = bindCaptureFootswitch(target, action, configured, () => count++);
  const press = (type: string, key: string, extra = {}) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...extra });
    target.dispatchEvent(event); return event;
  };
  for (const key of [standard, letter, letter.toUpperCase(), digit, configured]) {
    const before = count;
    assert.ok(press("keydown", key).defaultPrevented);
    press("keydown", key, { repeat: true });
    assert.ok(press("keyup", key).defaultPrevented);
    assert.equal(count, before + 1);
  }
  for (const code of [`Digit${digit}`, `Numpad${digit}`, `Key${letter.toUpperCase()}`]) {
    const before = count;
    assert.ok(press("keydown", "Unidentified", { code, isComposing: true, keyCode: 229 }).defaultPrevented);
    assert.equal(count, before + 1, "한글 입력 모드에서도 입력란 밖의 물리 키 인식");
  }
  for (const keyCode of [standard === "F6" ? 117 : standard === "F7" ? 118 : 119, letter.toUpperCase().charCodeAt(0), 48 + Number(digit), 96 + Number(digit)]) {
    const before = count;
    press("keydown", "Unidentified", { code: "", keyCode });
    assert.equal(count, before + 1, "레거시 풋스위치 키 코드 지원");
  }
  const composing = count;
  press("keydown", letter, { isComposing: true });
  assert.equal(count, composing + 1, "입력란 밖에서는 조합 상태만으로 풋스위치를 무시하지 않음");
  const before = count;
  for (const extra of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) press("keydown", letter, extra);
  assert.equal(count, before);
  const typing = new Event("keydown", { cancelable: true });
  Object.assign(typing, { key: letter, code: `Key${letter.toUpperCase()}` });
  Object.defineProperty(typing, "target", { value: { closest: () => ({}) } });
  target.dispatchEvent(typing);
  assert.equal(typing.defaultPrevented, false);
  assert.equal(count, before, "텍스트 입력 중 문자 촬영 방지");
  stop(); press("keydown", standard);
  assert.equal(count, before, "촬영창 닫힘 후 키 바인딩 해제");
}
for (const configured of ["Space", " "]) {
  const target = new EventTarget();
  let count = 0;
  const stop = bindCaptureFootswitch(target, "shoot", configured, () => count++);
  const event = new Event("keydown", { cancelable: true });
  Object.assign(event, { key: " ", code: "Space" }); target.dispatchEvent(event);
  assert.equal(count, 1, "별도 공백 키 설정 보존"); stop();
}
{
  const target = new EventTarget(), counts = { zoom: 0, next: 0, shoot: 0 };
  const stop = [
    bindCaptureFootswitch(target, "shoot", "F6", () => counts.shoot++),
    bindCaptureFootswitch(target, "zoom", "F8", () => counts.zoom++),
    bindCaptureFootswitch(target, "next", "a", () => counts.next++),
  ];
  for (const key of ["F6", "F7", "F8", "A", "b", "C", "1", "2", "3"]) {
    const event = new Event("keydown", { cancelable: true });
    Object.assign(event, { key, code: "" }); target.dispatchEvent(event);
  }
  assert.deepEqual(counts, { zoom: 3, next: 3, shoot: 3 }, "설정 충돌이 있어도 기본 키 1회 동작 우선");
  stop.forEach(fn => fn());
}
{
  const target = new EventTarget();
  let count = 0;
  const stop = bindCaptureFootswitch(target, "shoot", "q", () => count++);
  const event = new Event("keydown", { cancelable: true });
  Object.assign(event, { key: "ㅂ", code: "KeyQ", isComposing: true, keyCode: 229 });
  target.dispatchEvent(event);
  assert.equal(count, 1, "별도 지정 문자 키도 한글 모드의 물리 키 허용");
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  try {
    Object.defineProperty(globalThis, "document", { configurable: true, value: { activeElement: { closest: () => ({}) } } });
    target.dispatchEvent(event);
    assert.equal(count, 1, "이벤트 대상이 window여도 실제 텍스트 입력 포커스를 보호");
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "document", descriptor); else Reflect.deleteProperty(globalThis, "document");
    stop();
  }
}
{
  const target = new EventTarget(), counts = { zoom: 0, next: 0, shoot: 0 };
  const stop = [
    bindCaptureFootswitch(target, "shoot", "F9", () => counts.shoot++),
    bindCaptureFootswitch(target, "next", "F9", () => counts.next++),
    bindCaptureFootswitch(target, "zoom", "F6", () => counts.zoom++),
  ];
  for (const signal of [
    { key: "F9", code: "", keyCode: 0 },
    { key: "Unidentified", code: "F9", keyCode: 0 },
    { key: "Unidentified", code: "", keyCode: 120 },
    { key: "F9", code: "F9", keyCode: 120 },
  ]) {
    const before = { ...counts };
    for (const [type, repeat] of [["keydown", false], ["keydown", true], ["keyup", false]] as const) {
      const event = new Event(type, { cancelable: true });
      Object.assign(event, signal, { repeat }); target.dispatchEvent(event);
      assert.ok(event.defaultPrevented);
    }
    assert.deepEqual(counts, { ...before, zoom: before.zoom + 1 }, "F9는 설정 충돌에도 확대만 1회 실행");
  }
  for (const signal of [{ key: "F7", keyCode: 118 }, { key: "F8", keyCode: 119 }, { key: "F6", keyCode: 117 }]) {
    const event = new Event("keydown", { cancelable: true });
    Object.assign(event, signal, { code: signal.key }); target.dispatchEvent(event);
  }
  assert.deepEqual(counts, { zoom: 5, shoot: 1, next: 1 }, "F7 촬영·F8 다음 품목·F6 확대 유지");
  stop.forEach(fn => fn());
}
console.log("통과: F9/keyCode120 확대 전용·F7 촬영·F8 다음 품목·기존 문자/숫자/설정 키·입력 보호·리스너 해제");

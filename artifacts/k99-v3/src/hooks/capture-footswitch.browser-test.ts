import { bindCaptureFootswitch } from "./use-capture-footswitch";
import { silentTagPages } from "../lib/silent-tag-image";

const result = document.getElementById("result")!;
const checks = document.getElementById("checks")!;
function check(ok: unknown, text: string) {
  if (!ok) throw Error(text);
  const row = document.createElement("li"); row.textContent = `통과: ${text}`; checks.appendChild(row);
}
const host = document.createElement("div"), button = document.createElement("button");
button.textContent = "가상 촬영 조작"; host.appendChild(button); document.body.appendChild(host);
host.addEventListener("keydown", event => event.stopPropagation());
const counts = { zoom: 0, next: 0, shoot: 0 };
const stop = [
  bindCaptureFootswitch(window, "shoot", "F9", () => counts.shoot++),
  bindCaptureFootswitch(window, "zoom", "F11", () => counts.zoom++),
  bindCaptureFootswitch(window, "next", "F10", () => counts.next++),
];
function press(target: EventTarget, key: string, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, bubbles: true, cancelable: true, ...extra });
  target.dispatchEvent(event); return event;
}
const total = () => counts.zoom + counts.next + counts.shoot;
void (async () => {
  try {
    button.focus();
    for (const key of ["F6", "A", "a", "1", "F8", "B", "b", "2", "F7", "C", "c", "3"]) {
      const before = total(); check(press(button, key).defaultPrevented && total() === before + 1, `${key}가 자식의 전파 차단보다 먼저 1회 실행`);
    }
    check(counts.zoom === 4 && counts.next === 4 && counts.shoot === 4, "확대·다음 품목·촬영의 정확한 기본 키 분리");
    for (const [key, code] of [["ㅁ", "KeyA"], ["ㅠ", "KeyB"], ["ㅊ", "KeyC"], ["Unidentified", "Digit1"], ["Unidentified", "Numpad2"], ["Unidentified", "Numpad3"]]) {
      const before = total(); press(button, key, { code, isComposing: true });
      check(total() === before + 1, `한글 모드·물리 키 ${code} 인식`);
    }
    for (const key of ["F9", "F10", "F11"]) {
      const before = total(); press(button, key);
      check(total() === before + 1, `별도 지정 키 ${key} 동시 허용`);
    }
    const held = total(); press(button, "3", { repeat: true }); press(button, "C", { ctrlKey: true });
    check(total() === held, "키 누름 반복·일반 복사 단축키로 촬영하지 않음");
    for (const tag of ["input", "textarea", "select", "div"]) {
      const input = document.createElement(tag);
      if (tag === "div") input.contentEditable = "true";
      host.appendChild(input); input.focus();
      const before = total();
      for (const key of ["A", "B", "C", "1", "2", "3", "F6", "F7", "F8", "F9"]) press(input, key);
      press(window, "C");
      check(total() === before, `${tag} 입력 포커스 중 모든 촬영 단축키 제외`);
      input.remove();
    }
    stop.forEach(fn => fn());
    const closed = total(); press(button, "F8"); press(button, "C"); press(button, "3");
    check(total() === closed, "촬영창 종료 후 window 키 리스너 해제");

    const htmlResponse = await fetch("./tag-fixture.html");
    if (!htmlResponse.ok) throw Error("합성 태그 문서 확인 실패");
    const html = await htmlResponse.text();
    const originalPrint = window.print;
    let printCalls = 0;
    window.print = () => { printCalls++; };
    try {
      const pages = await silentTagPages(html);
      check(pages.length === 2 && printCalls === 0, "기존 태그 2매를 인쇄창 호출 없이 이미지로 준비");
      for (const page of pages) {
        const image = new Image(); image.src = page; await image.decode();
        check(image.naturalWidth === 354 && image.naturalHeight === 709, "30mm 세로 인쇄 PNG 규격 유지");
        const canvas = document.createElement("canvas"); canvas.width = 354; canvas.height = 709;
        const ctx = canvas.getContext("2d")!; ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, 354, 709).data;
        let ink = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 120 && pixels[i + 1] < 120 && pixels[i + 2] < 120 && pixels[i + 3] > 128) ink++;
        check(ink > 200, "빈 이미지가 아닌 태그 글자·QR 인쇄 내용 유지");
      }
    } finally { window.print = originalPrint; }
    result.textContent = "풋스위치·무인 태그 격리 검사 통과"; result.className = "ok";
    document.documentElement.dataset.result = "passed";
  } catch (error) {
    result.textContent = `검사 실패: ${error instanceof Error ? error.message : String(error)}`;
    result.className = "bad"; document.documentElement.dataset.result = "failed"; throw error;
  } finally {
    stop.forEach(fn => fn()); host.remove();
  }
})();

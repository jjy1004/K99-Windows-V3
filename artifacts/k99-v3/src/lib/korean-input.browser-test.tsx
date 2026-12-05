import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SettingsPage from "@/pages/settings";
import { DEFAULT_MESSAGES } from "@workspace/k99-core/policies";
import { installKoreanInputGuard } from "./korean-input-guard";
import { isKoreanTextField, isKoreanInputBusy, afterKoreanComposition } from "./korean-input-policy";

const stop = installKoreanInputGuard(document);
const state = { ready: false, passed: [] as string[], error: "", submits: 0, keys: 0, excludedKeys: 0, strictKeys: 0, saves: 0 };
const settings = { storeName: "한글 조합 검정", phone: "02-000-0000", archiveRoot: "D:\\K99", tagEnabled: true,
  footswitchKey: "F8", settingsRevision: 0, bankName: "검정은행", bankAccount: "검정원문", bankHolder: "검정",
  messages: { ...DEFAULT_MESSAGES }, messageTitles: {}, messageOperatingHours: "" };
const inventoryFetch = window.fetch.bind(window);
// 실제 업무 API·인증·DB는 호출하지 않는다.
window.fetch = async (input, init) => {
  const url = new URL(String(input), location.href);
  if (url.pathname.endsWith("/workspace")) return new Response(JSON.stringify({ settings, customers: [], orders: [], catalog: [], summary: {} }), { headers: { "content-type": "application/json" } });
  if (url.pathname.endsWith("/settings") && init?.method === "PUT") {
    Object.assign(settings, JSON.parse(String(init.body))); state.saves++;
    return new Response(JSON.stringify(settings), { headers: { "content-type": "application/json" } });
  }
  throw Error("격리 검사에서 실제 요청 차단: " + url.pathname);
};
const report = () => { document.getElementById("korean-result")!.textContent = state.error
  ? "실패: " + state.error : `${state.ready ? "통과" : "검사 중"}\n${state.passed.join("\n")}`; };
const check = (ok: unknown, name: string) => { if (!ok) throw Error(name); state.passed.push(name); report(); };
const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (fn: () => unknown) => { for (let n = 0; n < 200; n++) { if (fn()) return; await wait(10); } throw Error("화면 대기 초과"); };
const find = <T extends HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`)!;
const write = (field: HTMLInputElement | HTMLTextAreaElement, value: string) => flushSync(() => {
  Object.getOwnPropertyDescriptor(field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const compose = (field: HTMLElement, phase: "start" | "end") => {
  flushSync(() => field.dispatchEvent(new CompositionEvent(`composition${phase}`, { bubbles: true, data: "글" })));
};
const key = (field: HTMLElement, options: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true, ...options });
  field.dispatchEvent(event); return event;
};
const formSubmit = (form: HTMLFormElement) => {
  const event = new SubmitEvent("submit", { bubbles: true, cancelable: true });
  form.dispatchEvent(event); return event;
};
const keyboardRoot = createRoot(document.getElementById("keyboard-root")!);
flushSync(() => keyboardRoot.render(<>
  <form id="korean-keyboard-form" onSubmit={event => { event.preventDefault(); state.submits++; report(); }}>
    <label>일반 한글 입력<input data-testid="input-profile-name" aria-label="일반 한글 입력"
      onKeyDown={() => { state.keys++; }} /></label>
    <label>제외 전화번호<input data-testid="input-new-phone" aria-label="제외 전화번호"
      onKeyDown={() => { state.excludedKeys++; }} /></label>
    <button type="submit">명시적 저장 검사</button>
  </form>
  <label>품목 Enter 검사<input data-testid="input-name-fixture" aria-label="품목 Enter 검사"
    onKeyDown={event => { state.strictKeys++; if (event.key === "Enter") event.preventDefault(); }} /></label>
</>));
const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={qc}><SettingsPage /></QueryClientProvider>);

async function run() {
  // 실행 스크립트가 읽은 실제 JSX 속성 18개 파일을 브라우저에서 그대로 대조한다.
  const inventory = await (await inventoryFetch(new URL("./inventory.json", import.meta.url))).json() as {
    file: string; line: number; tag: string; attrs: Record<string, string>; korean: boolean;
  }[];
  const temporary = document.createElement("div");
  temporary.hidden = true; document.body.append(temporary);
  let included = 0, excluded = 0;
  for (const row of inventory) {
    const field = document.createElement(row.tag) as HTMLInputElement | HTMLTextAreaElement;
    Object.entries(row.attrs).forEach(([name, value]) => field.setAttribute(name, value));
    temporary.append(field);
    const before = { value: field.value, lang: field.getAttribute("lang"), mode: field.getAttribute("inputmode") };
    if (isKoreanTextField(field) !== row.korean) throw Error(`입력 분류 불일치: ${row.file}:${row.line} ${JSON.stringify(row.attrs)}`);
    await wait();
    if (row.korean) {
      if (field.lang !== "ko" || field.inputMode !== "text") throw Error("한글 속성 누락: " + row.file + ":" + row.line);
      included++;
    } else {
      if (field.getAttribute("lang") !== before.lang || field.getAttribute("inputmode") !== before.mode) throw Error("제외 입력 속성 변경: " + row.file + ":" + row.line);
      excluded++;
    }
    if (field.value !== before.value) throw Error("입력 원문 변경");
    field.remove();
  }
  temporary.remove();
  check(true, `실제 JSX 분류: 한글 ${included}곳 적용 / 전화·계좌·PIN·비밀번호·경로·식별자 등 ${excluded}곳 제외`);
  const added = document.createElement("div");
  added.innerHTML = '<input id="새로운-메모"><textarea id="추가-설명"></textarea><input id="input-quantity"><input id="input-pricingUrl"><input data-korean-text="false">';
  document.body.append(added); await wait();
  const general = added.querySelector("input")!;
  check(general.lang === "ko" && added.querySelector("textarea")!.inputMode === "text", "미등록 일반 입력·새 모달도 한글 조합 보호");
  check([...added.querySelectorAll("input")].slice(1).every(input => input.getAttribute("lang") === null), "수량·주소·명시적 제외 입력 보존");
  general.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "한" }));
  check(isKoreanInputBusy(general), "시작 이벤트 누락 시 조합 갱신으로 보호 복구");
  const updateEnter = key(general, { isComposing: true, keyCode: 229 });
  check(!updateEnter.defaultPrevented, "조합 갱신 후에도 한글 확정 기본 동작 보존");
  compose(general, "end"); added.remove();
  const field = find<HTMLInputElement>("input-profile-name"), strict = find<HTMLInputElement>("input-name-fixture");
  const form = document.getElementById("korean-keyboard-form") as HTMLFormElement;
  field.focus(); write(field, "한글 kK 한  원문");
  const original = field.value;
  compose(field, "start");
  const before = state.keys;
  const composingEnter = key(field, { isComposing: true, keyCode: 229 });
  check(!composingEnter.defaultPrevented && state.keys === before, "조합 확정 Enter 기본 동작 허용 / React 검색·추가 실행 차단");
  check(formSubmit(form).defaultPrevented && state.submits === 0, "조합 중 암묵적 폼 저장 차단");
  compose(field, "end");
  const recent = key(field);
  check(!recent.defaultPrevented && state.keys === before && formSubmit(form).defaultPrevented, "조합 종료 직후 80ms Enter·제출 유예");
  await wait(100); key(field); formSubmit(form);
  check(state.keys === before + 1 && state.submits === 1 && field.value === original, "유예 후 정상 Enter·저장 및 입력 원문 보존");
  const fallback = key(field, { key: "Process", code: "Enter", keyCode: 229 });
  check(!fallback.defaultPrevented && state.keys === before + 1, "isComposing=false · 229 코드 Enter 보호");
  await wait(100); strict.focus(); compose(strict, "start");
  check(!key(strict, { isComposing: true }).defaultPrevented && state.strictKeys === 0, "품목명 무조건 Enter 차단보다 먼저 조합 확정 보호");
  compose(strict, "end"); await wait(100);
  check(key(strict).defaultPrevented && state.strictKeys === 1, "조합 외 품목 Enter 기존 차단 동작 유지");
  const phone = find<HTMLInputElement>("input-new-phone"); phone.focus();
  const excludedBefore = state.excludedKeys;
  compose(phone, "start"); key(phone, { isComposing: true, keyCode: 229 });
  check(state.excludedKeys === excludedBefore + 1 && phone.getAttribute("inputmode") === null, "type=text 전화번호 이벤트·속성 그대로 유지");
  let fkeys = 0;
  const foot = (event: KeyboardEvent) => { if (event.key === "F9") fkeys++; };
  document.addEventListener("keydown", foot);
  key(field, { key: "F9", code: "F9", isComposing: true }); document.removeEventListener("keydown", foot);
  check(fkeys === 1, "공통 보호는 F9 이벤트를 차단하지 않음");
  const modal = document.createElement("div"); modal.setAttribute("role", "dialog");
  modal.innerHTML = '<textarea data-testid="input-lookup-note"></textarea>';
  document.body.append(modal); await wait();
  const modalField = modal.querySelector("textarea")!;
  check(modalField.lang === "ko" && modalField.inputMode === "text", "앱 바깥 포털 모달의 원시 textarea에도 동일 적용");
  compose(modalField, "start"); let queued = 0;
  const cancel = afterKoreanComposition(modalField, () => queued++);
  await wait(100); check(queued === 0, "조합 중 예약 편집·포커스 작업 대기");
  cancel(); compose(modalField, "end"); await wait(100);
  check(queued === 0, "예약 취소 후 지연 편집 없음"); modal.remove();
  await until(() => find("tab-settings-messages"));
  find("tab-settings-messages").click();
  await until(() => find("input-message-body"));
  const body = find<HTMLTextAreaElement>("input-message-body");
  write(body, "한글 원문"); body.focus(); body.setSelectionRange(body.value.length, body.value.length);
  compose(body, "start");
  const customerVariable = [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "{고객명}")!;
  check(!!customerVariable, "실제 세탁 안내 템플릿 변수 버튼 확인");
  customerVariable.click(); await wait(100);
  check(body.value === "한글 원문", "실제 MessagesSec: 조합 중 템플릿 삽입·커서 이동 대기");
  compose(body, "end"); await until(() => body.value === "한글 원문{고객명}");
  check(body.value === "한글 원문{고객명}", "실제 MessagesSec: 조합 확정 원문 뒤에 변수 1회 삽입");
  write(body, "앞뒤"); body.focus(); body.setSelectionRange(1, 1);
  compose(body, "start");
  customerVariable.click();
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "{매장명}")!.click();
  compose(body, "end");
  await until(() => body.value === "앞{고객명}{매장명}뒤");
  check(body.value === "앞{고객명}{매장명}뒤", "조합 중 연속 변수 요청도 순서·중간 커서·뒤 원문 보존");
  write(body, "한글 원문{고객명}");
  compose(body, "start"); customerVariable.click();
  find("input-message-title").focus(); compose(body, "end"); await wait(120);
  check(document.activeElement === find("input-message-title") && body.value === "한글 원문{고객명}", "다른 입력란으로 이동하면 지연 템플릿이 포커스를 빼앗지 않음");
  body.focus(); compose(body, "start"); customerVariable.click();
  find("chip-msg-surcharge").click(); compose(body, "end"); await wait(120);
  check(!find<HTMLTextAreaElement>("input-message-body").value.endsWith("{고객명}{고객명}"), "템플릿 종류 전환 시 이전 예약 편집 취소");
  check(state.saves === 0 && settings.settingsRevision === 0, "검사 중 실제·가상 설정 저장 호출 없음");
  check(!isKoreanInputBusy(phone), "제외 전화번호에 조합 상태를 등록하지 않음");
  state.ready = true; report();
}

declare global {
  interface Window { __koreanInputTest: { state: typeof state; compose: typeof compose; stop: typeof stop } }
}
window.__koreanInputTest = { state, compose, stop };
// fetch 격리 이전 브라우저 원본은 HTML의 검사 JSON 읽기에만 쓴다.
run().catch(error => { state.error = String(error); report(); console.error(error); });

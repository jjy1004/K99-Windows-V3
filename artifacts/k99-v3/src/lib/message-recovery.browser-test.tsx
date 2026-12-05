// 별도 격리 검사 진입점. 앱에서 가져오지 않으며 실제 API·DB·클립보드·Windows 앱을 사용하지 않는다.
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageActions } from "@/components/message-actions";
import { InspectionMessageComposer } from "@/components/inspection-message-composer";
import { DeliveryMessageComposer } from "@/components/delivery-message-composer";
import { MessageDialog } from "@/components/message-dialog";
import { hasMessagePlaceholders } from "@workspace/k99-core/policies";

declare global {
  interface Window {
    __messageRecoveryCalls: { kind: string; data?: unknown }[];
    __messageRecoveryResult: string;
    __messageRecoveryCopyFails: boolean;
  }
}
window.__messageRecoveryCalls = [];
window.__messageRecoveryResult = "opened";
window.__messageRecoveryCopyFails = false;
window.fetch = async () => { throw new Error("격리 검사에서 실제 통신 금지"); };
Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
  writeText: async (text: string) => {
    if (window.__messageRecoveryCopyFails) throw new Error("격리 검사: 복사 권한 거절");
    window.__messageRecoveryCalls.push({ kind: "copy", data: text });
  },
} });
const root = createRoot(document.getElementById("fixture")!);
const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
const wait = () => new Promise(resolve => setTimeout(resolve, 0));
const checks: string[] = [];
function check(ok: unknown, text: string) { if (!ok) throw new Error(text); checks.push(text); }
async function render(element: React.ReactNode) {
  flushSync(() => root.render(<QueryClientProvider client={client}>{element}</QueryClientProvider>));
  await wait();
}
function button(id: string) {
  const result = document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  if (!result) throw new Error("검사 버튼 누락: " + id);
  return result;
}
const sms = () => button("button-prepare-local-message");
const copy = () => button("button-copy-message");
const kakao = () => button("button-open-kakao");
async function click(element: HTMLButtonElement) { flushSync(() => element.click()); await wait(); }
function fill(element: HTMLTextAreaElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, text);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}
const props = { name: "격리 고객", recipient: "00000000101", number: "격리-1", amount: 3000 };
async function main() {
  await render(<InspectionMessageComposer {...props} />);
  check(sms().textContent === "문자 보내기", "검수의 문자 보내기 명칭");
  check(sms().disabled && copy().disabled && !kakao().disabled, "빈 검수 본문은 카카오톡 앱만 열기 허용");
  await click(kakao());
  check(window.__messageRecoveryCalls.map(call => call.kind).join() === "kakao", "빈 본문에서 복사 없이 카카오톡 실행");
  await click(button("button-inspection-template-surcharge"));
  const body = document.querySelector<HTMLTextAreaElement>('[data-testid="input-inspection-message"]')!;
  check(body.value.includes("(직원 입력란)") && hasMessagePlaceholders(body.value), "실제 기본 문구의 직원 입력란 검출 유지");
  check(!sms().disabled && !copy().disabled && !kakao().disabled, "직원 입력란이 남은 검수 문구의 세 버튼 활성화");
  window.__messageRecoveryCalls = [];
  await click(sms());
  check(window.__messageRecoveryCalls[0]?.kind === "copy" && window.__messageRecoveryCalls[0].data === body.value, "문자 보내기 클릭 즉시 전체 안내 문구 복사");
  const sent = window.__messageRecoveryCalls[1] as { kind: string; data: { text: string; recipient: string } };
  check(sent.kind === "sms" && sent.data.text === body.value && sent.data.recipient === props.recipient, "검수 본문·번호를 그대로 문자 작성 API에 전달");
  window.__messageRecoveryCalls = [];
  await click(kakao());
  check(window.__messageRecoveryCalls.map(call => call.kind).join() === "copy,kakao", "본문 복사 성공 후 카카오톡 실행 순서");
  for (const [state, label, kind] of [
    ["partial", "일부 완료", "warning"], ["failed", "실행 실패", "error"], ["opened", "앞창 표시 확인", "success"],
  ]) {
    window.__messageRecoveryResult = state;
    await click(kakao());
    const result = document.querySelector<HTMLElement>('[data-testid="text-message-action-result"]')!;
    check(result.textContent?.includes(label) && result.dataset.state === kind, `실행 결과 ${state} 구분`);
  }
  window.__messageRecoveryCalls = [];
  window.__messageRecoveryCopyFails = true;
  await click(kakao());
  check(window.__messageRecoveryCalls.length === 0 && !kakao().disabled, "복사 실패 시 앱 미호출·처리 상태 복구");
  window.__messageRecoveryCopyFails = false;
  window.__messageRecoveryResult = "opened";
  window.__messageRecoveryCalls = [];
  window.__messageRecoveryCopyFails = true;
  await click(sms());
  check(window.__messageRecoveryCalls[0]?.kind === "sms", "브라우저 복사 권한 실패 시에도 로컬 본문 준비 시도");
  check(document.querySelector('[data-testid="text-message-action-result"]')?.textContent?.includes("복사를 확인하지 못했습니다"), "복사 미확인과 로컬 결과 구분 안내");
  window.__messageRecoveryCopyFails = false;
  await render(<MessageActions draftActions recipient="" text="{매장전화} (직원 입력란)" />);
  check(sms().disabled && !copy().disabled && !kakao().disabled, "번호 없는 미치환 문구도 복사·카카오톡 허용");
  await click(copy());
  check(window.__messageRecoveryCalls.at(-1)?.kind === "copy", "초안 문구 복사 실행");
  await render(<MessageActions draftActions recipient={props.recipient} text="확인 문구" disabled />);
  check(sms().disabled && copy().disabled && kakao().disabled, "상위의 명시적 공유 차단 유지");
  await render(<MessageActions recipient={props.recipient} text="{매장전화} (직원 입력란)" />);
  check(sms().disabled && copy().disabled && kakao().disabled, "다른 문서의 기존 미완성 문구 차단 유지");
  await render(<MessageActions recipient={props.recipient} text="미저장 접수증" image={async () => new Blob()} cardMms kakaoCardImage disabled />);
  check(sms().disabled && copy().disabled && kakao().disabled && button("button-copy-message-image").disabled, "미저장 접수증의 문자·문구·카카오톡·이미지 차단 유지");
  await render(<DeliveryMessageComposer {...props} createdAt="2026-12-04T00:00:00+09:00" />);
  const delivery = document.querySelector<HTMLTextAreaElement>('[data-testid="input-delivery-message"]')!;
  check(!delivery.disabled && !kakao().disabled, "출고 안내 종류 미선택에도 직접 입력·카카오톡 열기 허용");
  fill(delivery, "완성 안내 (직원 입력란)");
  await wait();
  check(!sms().disabled && !copy().disabled && !kakao().disabled, "출고 직접 입력 후 세 버튼 자동 활성화");
  await render(<MessageDialog open onOpenChange={() => {}} {...props} store="" phone="" />);
  check(!sms().disabled && !copy().disabled && !kakao().disabled, "고객 카드의 미치환 변수 때문에 상위 차단하지 않음");
  await render(<InspectionMessageComposer {...props} />);
  await click(button("button-inspection-template-surcharge"));
  document.getElementById("result")!.textContent = `통과 ${checks.length}건 · 실제 DB·앱·클립보드·발송 미사용`;
  const list = document.getElementById("checks")!;
  for (const text of checks) { const item = document.createElement("li"); item.textContent = text; list.appendChild(item); }
  document.documentElement.dataset.testResult = "passed";
}
main().catch(error => {
  document.documentElement.dataset.testResult = "failed";
  document.getElementById("result")!.textContent = "실패: " + String(error);
  console.error(error);
});

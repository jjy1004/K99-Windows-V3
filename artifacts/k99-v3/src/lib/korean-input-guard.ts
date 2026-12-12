import {
  isKoreanTextField, isKoreanComposition, recordKoreanComposition, hasActiveKoreanComposition,
  isKoreanInputBusy, isKoreanCompositionActive, KOREAN_COMPOSITION_GRACE_MS, type KoreanTextField,
} from "./korean-input-policy";

/**
 * 앱 문서의 원시 입력·포털 모달에 한글 조합 보호를 적용하고,
 * Windows 매장 PC 실행 환경에서는 숫자·인증·URL·경로 제외 일반 텍스트 입력창 포커스 시
 * OS 한글 IME(IME_CMODE_NATIVE)를 토글 없이 한글 모드로 고정한다.
 */
export function installKoreanInputGuard(doc: Document) {
  const owned = new Map<KoreanTextField, { lang: string | null; mode: string | null }>();
  const blockedEnter = new WeakMap<HTMLFormElement, { field: KoreanTextField; at: number }>();
  let imeUnsupported = false;
  let imeTimer: ReturnType<typeof setTimeout> | undefined;
  const imeEndpoint = `${(typeof import.meta !== "undefined" && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ? (import.meta as { env?: { BASE_URL?: string } }).env!.BASE_URL! : "/").replace(/\/$/, "")}/api/local/ime/korean`;

  const requestWindowsKoreanIme = (field: KoreanTextField) => {
    if (imeUnsupported || typeof fetch !== "function") return;
    if (imeTimer) clearTimeout(imeTimer);
    imeTimer = setTimeout(() => {
      imeTimer = undefined;
      if (!field.isConnected || doc.activeElement !== field || isKoreanInputBusy(field)) return;
      void fetch(imeEndpoint, { method: "POST" })
        .then(r => (r.ok ? r.json() : null))
        .then((body: { state?: string } | null) => {
          if (body?.state === "local-required") imeUnsupported = true;
        })
        .catch(() => { /* 오프라인·테스트 환경에서는 조용히 무시 */ });
    }, 40);
  };

  const apply = (element: Element) => {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
    if (isKoreanTextField(element as unknown)) {
      if (!owned.has(element)) owned.set(element, { lang: element.getAttribute("lang"), mode: element.getAttribute("inputmode") });
      if (element.lang !== "ko") element.lang = "ko";
      if (element.inputMode !== "text") element.inputMode = "text";
    } else {
      const old = owned.get(element);
      if (!old) return;
      if (element.lang === "ko") old.lang === null ? element.removeAttribute("lang") : element.setAttribute("lang", old.lang);
      if (element.inputMode === "text") old.mode === null ? element.removeAttribute("inputmode") : element.setAttribute("inputmode", old.mode);
      owned.delete(element);
    }
  };
  const scan = (node: Node) => {
    if (!(node instanceof Element)) return;
    apply(node); node.querySelectorAll("input,textarea").forEach(apply);
  };
  doc.querySelectorAll("input,textarea").forEach(apply);
  const observer = new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === "attributes" && change.target instanceof Element) apply(change.target);
      else change.addedNodes.forEach(scan);
    }
    for (const element of owned.keys()) if (!element.isConnected) owned.delete(element);
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["type", "id", "name", "data-testid", "placeholder", "inputmode", "data-korean-text", "data-numeric", "class", "autocomplete"] });
  const cancelImeTimer = () => {
    if (imeTimer) { clearTimeout(imeTimer); imeTimer = undefined; }
  };
  const start = (event: CompositionEvent) => {
    cancelImeTimer();
    if (isKoreanTextField(event.target)) recordKoreanComposition(event.target, true);
  };
  const end = (event: CompositionEvent) => {
    cancelImeTimer();
    if (isKoreanTextField(event.target)) recordKoreanComposition(event.target, false);
  };
  const focus = (event: FocusEvent) => {
    if (!(event.target instanceof Element)) return;
    apply(event.target);
    if (isKoreanTextField(event.target)) requestWindowsKoreanIme(event.target);
  };
  const leave = (event: FocusEvent) => {
    cancelImeTimer();
    if (isKoreanTextField(event.target) && isKoreanCompositionActive(event.target)) recordKoreanComposition(event.target, false);
  };
  const key = (event: KeyboardEvent) => {
    // 사용자가 이미 타이핑을 시작했다면 지연된 OS IME 전환 요청을 즉시 취소해 조합 끊김을 방지한다.
    if (imeTimer && isKoreanTextField(event.target)) cancelImeTimer();
    if (!["Enter", "NumpadEnter"].includes(event.key) && !["Enter", "NumpadEnter"].includes(event.code)) return;
    if (!isKoreanTextField(event.target) || !isKoreanComposition(event)) return;
    if (event.target.form) blockedEnter.set(event.target.form, { field: event.target, at: Date.now() });
    // 글자/후보 확정의 기본 동작은 허용하되 React의 검색·추가 핸들러로 전달하지 않는다.
    event.stopPropagation();
  };
  const pointer = () => {
    // 실제 버튼 클릭은 직전 조합 확정 Enter가 만든 암묵적 제출과 구분한다.
    doc.querySelectorAll("form").forEach(form => blockedEnter.delete(form));
  };
  const submit = (event: SubmitEvent) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const blocked = blockedEnter.get(form);
    if (!hasActiveKoreanComposition(form) && (!blocked
      || (Date.now() - blocked.at >= KOREAN_COMPOSITION_GRACE_MS && !isKoreanInputBusy(blocked.field)))) return;
    event.preventDefault(); event.stopPropagation();
  };
  doc.addEventListener("compositionstart", start, true);
  doc.addEventListener("compositionupdate", start, true);
  doc.addEventListener("compositionend", end, true);
  doc.addEventListener("focusin", focus, true);
  doc.addEventListener("focusout", leave, true);
  doc.addEventListener("keydown", key, true);
  doc.addEventListener("pointerdown", pointer, true);
  doc.addEventListener("submit", submit, true);
  return () => {
    if (imeTimer) clearTimeout(imeTimer);
    observer.disconnect();
    doc.removeEventListener("compositionstart", start, true);
    doc.removeEventListener("compositionupdate", start, true);
    doc.removeEventListener("compositionend", end, true);
    doc.removeEventListener("focusin", focus, true);
    doc.removeEventListener("focusout", leave, true);
    doc.removeEventListener("keydown", key, true);
    doc.removeEventListener("pointerdown", pointer, true);
    doc.removeEventListener("submit", submit, true);
    for (const [element, old] of owned) {
      if (element.lang === "ko") old.lang === null ? element.removeAttribute("lang") : element.setAttribute("lang", old.lang);
      if (element.inputMode === "text") old.mode === null ? element.removeAttribute("inputmode") : element.setAttribute("inputmode", old.mode);
    }
    owned.clear();
  };
}

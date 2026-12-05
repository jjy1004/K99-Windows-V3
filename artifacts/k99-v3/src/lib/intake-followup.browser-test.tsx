// 격리된 메모리 응답만 사용한다. 원본 API·DB·휴대폰·인쇄 장치에는 요청하지 않는다.
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import type { Workspace } from "@workspace/api-client-react";
import IntakePage from "@/pages/intake";
import { Shell } from "@/components/shell";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

const fixture: Workspace = await (await fetch(new URL("./workspace-fixture.json", import.meta.url))).json();
const lookupOnly = new URLSearchParams(location.search).has("lookup");
const inlineOnly = new URLSearchParams(location.search).has("inline-intake");
let failInlineCreate = true;
const voucherUseOnly = new URLSearchParams(location.search).has("voucher-use");
if (voucherUseOnly) fixture.customers.forEach(customer => { customer.balance = 1000000; });
const voucherCalls: { amount: number; requestId: string; failed: boolean }[] = [];
let voucherFailOnce = false;
if (lookupOnly) fixture.customers.forEach((customer, index) => { customer.address = `합성 고객 주소 ${index + 1}`; });
const events: { method: string; path: string; archived?: boolean }[] = [];
const customerSnapshot = JSON.stringify(fixture.customers);
const showEvents = () => {
  document.getElementById("fixture-events")!.textContent = JSON.stringify({ events, customersPreserved: customerSnapshot === JSON.stringify(fixture.customers) });
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
window.fetch = async (input, init) => {
  const req = input instanceof Request ? input : undefined;
  const url = new URL(req?.url ?? String(input), location.origin);
  const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
  const pathname = url.pathname.slice(url.pathname.indexOf("/api/"));
  if (method === "GET" && pathname === "/api/workspace") return json(structuredClone(fixture));
  if (method === "GET" && pathname === "/api/videos/library") return json({ local: false, slots: [], revision: "격리 검사" });
  if (method === "GET" && pathname.includes("auto-tags")) return json([]);
  if (method === "GET" && pathname.includes("capture")) return json({ ready: false, message: "격리 검사: 장치와 원본 저장소에 연결하지 않습니다." });
  if (inlineOnly && method === "POST" && ["/api/customers", "/api/orders"].includes(pathname)) {
    const body = JSON.parse(typeof init?.body === "string" ? init.body : req ? await req.text() : "{}");
    events.push({ method, path: pathname }); showEvents();
    if (pathname === "/api/customers") {
      if (failInlineCreate) { failInlineCreate = false; return json({ error: "격리 검사: 등록 실패 후 입력 보존 확인" }, 503); }
      const customer = { ...fixture.customers[0], ...body, id: "inline-isolated-customer", note: "", visits: 0, balance: 0 };
      fixture.customers.push(customer);
      return json(structuredClone(customer), 201);
    }
    const customer = fixture.customers.find(c => c.id === body.customerId)!;
    const order = { ...fixture.orders[0], ...body, id: "inline-isolated-order", number: "격리접수-001", createdAt: new Date().toISOString(),
      customerName: customer.name, customerPhone: customer.phone, manualTag: undefined, photos: [],
      total: body.items.reduce((sum: number, item: { price: number; quantity: number }) => sum + item.price * item.quantity, 0) };
    fixture.orders.push(order);
    return json(structuredClone(order), 201);
  }
  if (voucherUseOnly && method === "POST" && /^\/api\/customers\/[^/]+\/voucher$/.test(pathname)) {
    const customer = fixture.customers.find(c => c.id === pathname.split("/")[3])!;
    const body = JSON.parse(typeof init?.body === "string" ? init.body : req ? await req.text() : "{}");
    const failed = voucherFailOnce; voucherFailOnce = false;
    voucherCalls.push({ amount: body.amount, requestId: body.requestId, failed });
    events.push({ method, path: pathname });
    await new Promise(resolve => setTimeout(resolve, 50));
    if (failed) return json({ error: "합성 연결 실패 · 실제 DB 미연결" }, 503);
    customer.balance += body.amount;
    return json(structuredClone(customer));
  }
  if (["PATCH", "PUT"].includes(method) && /^\/api\/orders\/[^/]+$/.test(pathname)) {
    const order = fixture.orders.find(o => o.id === pathname.split("/").at(-1));
    if (!order) return json({ error: "격리 자료에 없는 접수입니다." }, 404);
    const body = JSON.parse(typeof init?.body === "string" ? init.body : req ? await req.text() : "{}");
    if (body.items) { order.items = body.items; order.total = order.items.reduce((sum, i) => sum + i.price * i.quantity, 0); }
    if (body.archived === true) order.archivedAt = new Date().toISOString();
    for (const key of ["paymentMethod", "delivery", "note", "status"] as const) {
      if (body[key] !== undefined) Object.assign(order, { [key]: body[key] });
    }
    events.push({ method, path: pathname, archived: body.archived });
    showEvents();
    return json(structuredClone(order));
  }
  events.push({ method, path: `차단: ${pathname}` }); showEvents();
  return json({ error: "격리 검사에서 허용하지 않은 요청입니다. 실제 서버에는 요청하지 않았습니다." }, 400);
};
const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
function TestApp() {
  const [route, setRoute] = useState("/");
  const useMemoryRoute = (): [string, (path: string) => void] => [route, setRoute];
  return <QueryClientProvider client={query}><TooltipProvider><Router hook={useMemoryRoute}>
    <div className="border-2 border-amber-900 bg-amber-100 p-2 font-bold" data-testid="isolated-test-notice">가접수 격리 검사 · 원본 DB/사진·실제 문자·인쇄와 연결되지 않습니다.</div>
    <Shell>{route === "/" ? <IntakePage /> : <section className="p-8" data-testid="fixture-navigation"><h1>화면 이동 확인</h1><p>메뉴 이동 및 잠금 해제 확인용 격리 화면입니다.</p><button className="chip" onClick={() => setRoute("/")}>접수로 복귀</button></section>}</Shell>
    <details className="p-4"><summary>격리 검사 요청 기록</summary><pre id="fixture-events" className="whitespace-pre-wrap" /></details>
    <Toaster />
  </Router></TooltipProvider></QueryClientProvider>;
}
createRoot(document.getElementById("root")!).render(<TestApp />);
if (inlineOnly) void (async () => {
  const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 25));
  const until = async <T,>(read: () => T) => {
    for (let n = 0; n < 180; n++) { const value = read(); if (value) return value; await tick(); }
    throw Error("자동 신규 접수 검사 시간 초과");
  };
  const el = <T extends HTMLElement,>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`)!;
  const set = async (id: string, value: string) => {
    const input = el<HTMLInputElement>(id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true })); await tick();
  };
  await until(() => el("panel-free"));
  const before = (a: string, b: string) => !!(el(a).compareDocumentPosition(el(b)) & Node.DOCUMENT_POSITION_FOLLOWING);
  check(before("panel-free", "panel-sneakers") && before("button-add-free", "panel-sneakers"), "자유 기재·추가가 운동화보다 위");
  check(before("button-add-free", "button-capture") && before("button-capture", "panel-sneakers"), "촬영 버튼의 자유 품목 아래 배치 유지");
  check(!el("select-shoe-qty") && el("select-shoe-kind"), "켤레 수량 선택 삭제·종류 선택 유지");
  const ordersBefore = JSON.stringify(fixture.orders), oldCustomers = JSON.stringify(fixture.customers);
  const name = "신규검정가상", phone = "01000009999";
  check(!fixture.customers.some(c => c.phone.replace(/\D/g, "") === phone), "합성 신규 번호 중복 없음");
  await set("input-customer-phone", phone);
  const nameInput = el<HTMLInputElement>("input-customer-name");
  nameInput.focus();
  nameInput.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  await set("input-customer-name", "신규검정ㄱ");
  nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, isComposing: true, bubbles: true }));
  await tick();
  check(!el("card-new-intake"), "조합 중 신규 확정·임의 기존 고객 선택 없음");
  await set("input-customer-name", name);
  nameInput.dispatchEvent(new CompositionEvent("compositionend", { data: name, bubbles: true }));
  await until(() => el("card-new-intake"));
  check(el("text-inline-intake-state").textContent?.includes("자동으로 시작"), "시작 버튼 없이 신규 접수 준비");
  const draft = fixture.orders.find(o => o.status === "draft" && o.items.length === 2)!;
  el<HTMLButtonElement>(`button-open-draft-${draft.id}`).click();
  await until(() => el(`input-qty-${draft.items[0].id}`));
  await set(`input-qty-${draft.items[0].id}`, String(draft.items[0].quantity + 1));
  await set("input-customer-name", name); await set("input-customer-phone", phone);
  let confirmations = 0;
  const confirm = window.confirm;
  window.confirm = () => { confirmations++; return false; };
  el<HTMLInputElement>("input-customer-phone").focus();
  el<HTMLButtonElement>("button-add-free").focus(); await tick();
  check(confirmations === 1 && el(`input-qty-${draft.items[0].id}`), "미저장 변경 거절 시 기존 편집 보존");
  check(el<HTMLInputElement>("input-customer-name").value === name, "거절 시 한글 입력 보존");
  window.confirm = () => true;
  el<HTMLInputElement>("input-customer-phone").focus();
  el<HTMLButtonElement>("button-add-free").focus();
  await until(() => el("card-new-intake"));
  window.confirm = confirm;
  check(!el(`input-qty-${draft.items[0].id}`), "신규 접수에 이전 고객 품목을 복사하지 않음");
  check(JSON.stringify(fixture.orders) === ordersBefore && JSON.stringify(fixture.customers) === oldCustomers && events.length === 0, "입력·전환만으로 고객·접수 쓰기 없음");
  await set("input-free-name", "한글자유품목"); await set("input-free-price", "12000");
  el<HTMLButtonElement>("button-add-free").click(); await tick();
  const select = el<HTMLSelectElement>("select-shoe-kind");
  const selectedShoe = fixture.catalog.find(c => /운동화/.test(c.category))!;
  select.value = selectedShoe.id;
  select.dispatchEvent(new Event("change", { bubbles: true })); await tick();
  el<HTMLButtonElement>("button-add-shoe").click(); await tick();
  const qtyInputs = [...document.querySelectorAll<HTMLInputElement>('[data-testid^="input-qty-"]')];
  check(qtyInputs.length === 2 && qtyInputs[1].value === "1", "자유 품목·운동화 추가 및 기본 한 켤레");
  await set(qtyInputs[1].dataset.testid!, "2");
  check(Number(el("text-total").textContent!.replace(/\D/g, "")) === 12000 + selectedShoe.price * 2, "품목 수량 수정·가격 합계 유지");
  el<HTMLButtonElement>("button-submit-received").click();
  await until(() => el("text-customer-input-error"));
  check(el<HTMLInputElement>("input-customer-name").value === name && document.querySelectorAll('[data-testid^="input-qty-"]').length === 2, "등록 실패 후 이름·품목 보존");
  el<HTMLButtonElement>("button-submit-received").click();
  await until(() => fixture.orders.some(o => o.id === "inline-isolated-order"));
  const saved = fixture.orders.find(o => o.id === "inline-isolated-order")!;
  check(saved.status === "received" && saved.items.length === 2 && saved.customerName === name, "시작·가접수 버튼 없이 최종 접수 연결");
  check(events.filter(e => e.path === "/api/orders").length === 1 && fixture.customers.filter(c => c.id === "inline-isolated-customer").length === 1, "재시도 후 중복 고객·접수 없음");
  check(JSON.stringify(fixture.orders.filter(o => o.id !== saved.id)) === ordersBefore && JSON.stringify(fixture.customers.filter(c => c.id !== saved.customerId)) === oldCustomers, "기존 고객·접수 원본 보존");
  const result = document.createElement("h1");
  result.id = "inline-intake-result"; result.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#e4ffe8;padding:12px;font:bold 17px sans-serif";
  result.textContent = "통과: 자유 품목 상단·켤레 선택 삭제·자동 시작·한글 조합·미저장 보호·등록 실패 재시도·중복/원본 보존";
  document.body.append(result);
})().catch(error => {
  const result = document.createElement("h1"); result.id = "inline-intake-result";
  result.style.cssText = "position:fixed;top:0;z-index:9999;background:#ffe0e0;padding:12px";
  result.textContent = "실패: " + String(error); document.body.append(result); console.error(error);
});
if (voucherUseOnly) void (async () => {
  const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
  const until = async <T,>(read: () => T) => {
    for (let n = 0; n < 300; n++) { const value = read(); if (value) return value; await new Promise(r => setTimeout(r, 10)); }
    throw Error("정액권 사용 검사 시간 초과");
  };
  const el = <T extends HTMLElement,>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`)!;
  const draft = fixture.orders.find(o => o.status === "draft" && o.items.length === 2)!;
  const ordersBefore = JSON.stringify(fixture.orders);
  (await until(() => el<HTMLButtonElement>(`button-open-draft-${draft.id}`))).click();
  await until(() => el<HTMLInputElement>(`input-price-${draft.items[0].id}`));
  const amount = await until(() => el<HTMLInputElement>("input-voucher-amount"));
  const button = el<HTMLButtonElement>("button-voucher-deduct");
  const total = () => Number(el("text-total").textContent!.replace(/\D/g, ""));
  const paymentState = () => JSON.stringify([...document.querySelectorAll('[data-testid^="button-pay-"]')].map(node =>
    [node.getAttribute("data-testid"), node.getAttribute("data-on"), node.getAttribute("aria-checked")]));
  const initialPayment = paymentState();
  const set = (input: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const use = async (expected: number, enter = false, twice = false) => {
    const before = voucherCalls.length;
    if (enter) amount.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    else { button.click(); if (twice) button.click(); }
    await until(() => voucherCalls.length > before);
    await until(() => query.isMutating() === 0 && !button.disabled && amount.value === "");
    check(voucherCalls.length === before + 1 && voucherCalls.at(-1)!.amount === -expected, "사용 금액·부호·중복 클릭 차단");
    check(paymentState() === initialPayment, "다른 결제 수단 선택 상태 보존");
  };
  const initialTotal = total();
  await use(initialTotal, false, true);
  set(amount, "5000"); await until(() => amount.value === "5000"); await use(5000);
  set(amount, "3000"); await until(() => amount.value === "3000"); await use(3000, true);
  await use(total());
  set(amount, "7000"); await until(() => amount.value === "7000");
  set(amount, ""); await until(() => amount.value === ""); await use(total());
  set(el<HTMLInputElement>(`input-price-${draft.items[0].id}`), "20000");
  await until(() => total() !== initialTotal); await use(total());
  const beforeInvalid = voucherCalls.length;
  for (const value of ["0", "9000000", "10000001"]) {
    set(amount, value); await until(() => amount.value === value); button.click();
    await new Promise(resolve => setTimeout(resolve, 25));
    check(voucherCalls.length === beforeInvalid, "0원·잔액 부족·한도 초과 차단");
  }
  set(amount, "4000"); await until(() => amount.value === "4000");
  voucherFailOnce = true; button.click();
  await until(() => voucherCalls.length === beforeInvalid + 1 && query.isMutating() === 0);
  const retry = voucherCalls.at(-1)!;
  set(amount, "5000"); await until(() => amount.value === "5000"); button.click();
  await new Promise(resolve => setTimeout(resolve, 25));
  check(voucherCalls.length === beforeInvalid + 1, "미확인 요청 금액 변경 차단");
  set(amount, "4000"); await until(() => amount.value === "4000"); await use(4000);
  check(voucherCalls.at(-1)!.requestId === retry.requestId, "연결 실패 재시도 요청 번호 유지");
  check(JSON.stringify(fixture.orders) === ordersBefore, "접수·품목·결제 기록 변경 요청 없음");
  check(events.every(event => /\/customers\/[^/]+\/voucher$/.test(event.path)), "정액권 외 쓰기 요청 없음");
  const result = document.createElement("h1");
  result.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#fff6c9;padding:12px;font:800 17px sans-serif";
  result.textContent = "통과: 빈칸=현재 총액·입력액만 차감·초기화 후 총액·변경 총액 반영·Enter·중복/잔액/재시도 안전장치·다른 결제 보존";
  document.body.append(result);
  button.scrollIntoView({ block: "center" });
})().catch(error => {
  const result = document.createElement("h1"); result.style.cssText = "position:fixed;top:0;z-index:9999;background:#fff6c9";
  result.textContent = "실패: " + String(error); document.body.append(result); console.error(error);
});
if (new URLSearchParams(location.search).has("camera-layout")) void (async () => {
  const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
  const until = async <T,>(read: () => T) => {
    for (let n = 0; n < 250; n++) { const value = read(); if (value) return value; await new Promise(r => setTimeout(r, 10)); }
    throw Error("촬영 버튼 배치 검사 시간 초과");
  };
  const el = <T extends HTMLElement,>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`)!;
  const draft = fixture.orders.find(order => order.status === "draft" && order.items.length === 2)!;
  (await until(() => el<HTMLButtonElement>(`button-open-draft-${draft.id}`))).click();
  await until(() => el<HTMLInputElement>(`input-price-${draft.items[0].id}`));
  const capture = el<HTMLButtonElement>("button-capture"), free = el("panel-free");
  check(document.querySelectorAll('[data-testid="button-capture"]').length === 1, "촬영 버튼은 한 개");
  check(capture.previousElementSibling === free && !capture.closest(".ki-right"), "자유 품목 박스 바로 아래로 이동");
  for (let node: HTMLElement | null = capture; node; node = node.parentElement) {
    check(!["fixed", "sticky"].includes(getComputedStyle(node).position), "촬영 버튼과 상위 영역 일반 문서 흐름");
  }
  check(!document.body.textContent?.includes("접수증·확인서에서 매장 PC 문자 대화 준비"), "접수 하단 부가 설명 제거");
  const set = (id: string, value: string) => {
    const input = el<HTMLInputElement>(id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const before = capture.getBoundingClientRect().top + scrollY;
  let previous = before;
  for (let n = 0; n < 5; n++) {
    set("input-free-name", `합성 추가 품목 ${n + 1}`); set("input-free-price", "9000");
    await new Promise(r => setTimeout(r, 15));
    el<HTMLButtonElement>("button-add-free").click();
    await until(() => document.querySelectorAll('[data-testid^="row-item-"]').length === draft.items.length + n + 1);
    const next = capture.getBoundingClientRect().top + scrollY;
    check(next > previous + 40, "목록이 길어져도 매 품목 추가 시 촬영 버튼 동반 하강");
    previous = next;
  }
  check(!events.some(event => event.method !== "GET"), "화면 배치 검사로 DB 쓰기 없음");
  capture.scrollIntoView({ block: "center" });
  const result = document.createElement("h1");
  result.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#fff6c9;padding:12px;font:800 17px sans-serif";
  result.textContent = `통과: 설명 제거·촬영 버튼 1개·자유 품목 아래·고정 없음·5회 추가 시 매번 동반 하강(총 ${Math.round(previous - before)}px)·DB 쓰기 0건`;
  document.body.append(result);
})().catch(error => {
  const result = document.createElement("h1"); result.style.cssText = "position:fixed;top:0;z-index:9999;background:#fff6c9";
  result.textContent = "실패: " + String(error); document.body.append(result); console.error(error);
});
if (lookupOnly) void (async () => {
  const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
  const until = async <T,>(read: () => T) => {
    for (let n = 0; n < 250; n++) { const value = read(); if (value) return value; await new Promise(r => setTimeout(r, 10)); }
    throw Error("고객 검색 검사 시간 초과");
  };
  const input = (id: string) => document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
  const enter = (element: HTMLInputElement, value: string, composing = false) => {
    element.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, isComposing: composing }));
  };
  const touch = (id: string) => {
    const option = document.querySelector<HTMLButtonElement>(`[data-testid="option-customer-${id}"]`)!;
    const event = new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch" });
    option.dispatchEvent(event); check(event.defaultPrevented, "터치 시 입력 포커스 유실 방지"); option.click();
  };
  const [a, b] = fixture.customers;
  const name = await until(() => input("input-customer-name"));
  check(!document.querySelector('[data-testid="input-customer-search"]'), "별도 고객 검색 칸 제거");
  enter(name, a.name.slice(0, 1), true);
  await new Promise(r => setTimeout(r, 25));
  check(!document.querySelector('[data-testid^="option-customer-"]'), "이름 1자는 후보 미표시");
  name.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  enter(name, a.name.slice(0, 2), true);
  await until(() => document.querySelector(`[data-testid="option-customer-${a.id}"]`));
  check(!input("input-customer-address"), "조합 중에는 후보만 조회하며 고객 자동 선택 금지");
  touch(a.id);
  await until(() => input("input-customer-address")?.value === a.address);
  check(name.value === a.name && input("input-customer-phone").value.replace(/\D/g, "") === a.phone.replace(/\D/g, ""), "이름 후보 터치 후 이름·전화·주소 자동 입력");
  const phone = input("input-customer-phone");
  enter(phone, b.phone.replace(/\D/g, "").slice(-4));
  await until(() => document.querySelector(`[data-testid="option-customer-${b.id}"]`));
  touch(b.id);
  await until(() => input("input-customer-address")?.value === b.address);
  check(name.value === b.name && phone.value.replace(/\D/g, "") === b.phone.replace(/\D/g, ""), "뒷번호 후보 터치 후 전체 고객 정보 자동 입력");
  const draft = fixture.orders.find(order => order.customerId === a.id && order.status === "draft")!;
  document.querySelector<HTMLButtonElement>(`[data-testid="button-edit-draft-${draft.id}"]`)?.click();
  // 기존 카드의 접근 가능한 이름으로도 클릭할 수 있어야 한다.
  if (!document.querySelector(`[data-testid="input-price-${draft.items[0].id}"]`)) {
    const card = document.querySelector<HTMLElement>(`[data-testid="card-draft-${draft.id}"]`);
    card?.querySelector<HTMLButtonElement>(".k99-draft-open")?.click();
  }
  await until(() => input(`input-price-${draft.items[0].id}`));
  const beforeItems = draft.items.map(item => input(`input-price-${item.id}`).value).join();
  let confirms = 0;
  const originalConfirm = window.confirm;
  try {
    window.confirm = () => { confirms++; return false; };
    enter(phone, b.phone.replace(/\D/g, "").slice(-4));
    await until(() => document.querySelector(`[data-testid="option-customer-${b.id}"]`));
    touch(b.id);
  } finally { window.confirm = originalConfirm; }
  check(confirms === 1 && draft.items.map(item => input(`input-price-${item.id}`).value).join() === beforeItems, "고객 변경 취소 시 가접수 품목 보존");
  document.querySelector<HTMLButtonElement>('[data-testid="button-q-search"]')!.focus();
  await until(() => name.value === a.name && input("input-customer-address").value === a.address);
  check(!events.some(event => event.method !== "GET"), "고객 조회·선택으로 DB 쓰기 요청 없음");
  const result = document.createElement("h1");
  result.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#fff6c9;padding:14px;font-weight:800";
  result.textContent = "통과: 이름 2자·한글 조합 중 즉시 검색·뒷번호 검색·터치 자동 기입·변경 취소 시 가접수 보존·DB 쓰기 0건";
  document.body.append(result);
})().catch(error => {
  const result = document.createElement("h1"); result.style.cssText = "position:fixed;top:0;z-index:9999;background:#fff6c9";
  result.textContent = "실패: " + String(error); document.body.append(result); console.error(error);
});

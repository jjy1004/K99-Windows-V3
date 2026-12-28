import { createRoot } from "react-dom/client";
import { ReceiptDialog } from "@/components/receipt-dialog";
import { VoucherCertificateDialog } from "@/components/voucher-certificate-dialog";
import { cardSmsTarget } from "./card-mms";
import type { ReceiptData } from "./receipt-document";
import type { StoreSettings, VoucherCertificate } from "@workspace/api-client-react";

// 전용 검사 번들에서만 API 훅을 합성 데이터로 교체한다. 앱 진입점에서는 가져오지 않는다.
const settings: StoreSettings = { storeName: "K99 과천매장 · 합성 검사", phone: "02-123-4567", archiveRoot: "D:\\K99",
  tagEnabled: true, footswitchKey: "F8" };
const order: ReceiptData = { number: "검사-20261202-001", customerName: "합성 고객", customerPhone: "01012345678",
  createdAt: "2026-12-02T01:00:00Z", status: "received", paymentMethod: "cash", total: 72000, note: "카드 마지막 메모도 포함합니다.",
  items: Array.from({ length: 8 }, (_, n) => ({ id: `i-${n}`, name: `검사 품목 ${n + 1}`, category: "일반", quantity: 1,
    price: 9000, material: "면", color: "파랑", note: "" })) };
const certificate: VoucherCertificate = { customerId: "mms-synthetic", customerName: "합성 고객", storeName: settings.storeName,
  issuedDate: "2026-12-02", firstPurchaseAmount: 100000, firstCreditAmount: 110000, balance: 74000, purchaseStatus: "recorded",
  dailyTransactions: [{ at: "2026-12-02T01:00:00Z", amount: -36000, balanceBefore: 110000, balanceAfter: 74000,
    description: "합성 품목 차감", itemBasis: "ledger-reason" }] };
const state = { certificate, customers: [{ id: certificate.customerId, phone: order.customerPhone }], settings };
(window as unknown as { __k99MmsFixture: typeof state }).__k99MmsFixture = state;

const check = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const waitFor = async <T,>(read: () => T | null | undefined | false) => {
  for (let n = 0; n < 200; n++) { const value = read(); if (value) return value; await new Promise(r => setTimeout(r, 25)); }
  throw new Error("검사 대기 시간 초과");
};
const copies: Blob[] = [], uris: string[] = [];
let copyingFailed = false;
let kakaoCalls = 0;
Object.assign(window, { __k99KakaoCheck: async () => { kakaoCalls++; return { message: "합성 카카오톡 호출" }; } });
class FakeClipboardItem {
  types = ["image/png"];
  constructor(public entries: Record<string, Promise<Blob>>) {}
}
Object.defineProperty(window, "ClipboardItem", { configurable: true, value: FakeClipboardItem });
Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
  write: async (items: FakeClipboardItem[]) => {
    if (copyingFailed) { await items[0].entries["image/png"]; throw new Error("합성 클립보드 권한 거부"); }
    check(items.length === 1 && Object.keys(items[0].entries).join() === "image/png", "PNG 이외 클립보드 형식");
    copies.push(await items[0].entries["image/png"]);
  },
  writeText: async () => { throw new Error("카드 MMS에서 문구만 복사하는 경로를 사용했습니다."); },
} });
document.addEventListener("click", e => {
  const a = (e.target as Element).closest("a");
  if (a?.href.startsWith("sms:")) { e.preventDefault(); uris.push(a.getAttribute("href")!); }
}, true);

async function main() {
  check(cardSmsTarget("010-0000-1234", "문구").kind === "temporary", "임시 번호 차단");
  check(cardSmsTarget("+82 10 0000 1234", "문구").kind === "temporary", "국가 번호 임시 번호 차단");
  check(cardSmsTarget("02-123-4567", "문구").kind === "invalid", "유선 번호 차단");
  const encoded = cardSmsTarget("+82 10-1234-5678", "안내 & 금액?\n둘째 줄");
  check(encoded.kind === "ready" && encoded.uri === "sms:01012345678?body=" + encodeURIComponent("안내 & 금액?\n둘째 줄"), "SMS 인코딩");
  const host = document.getElementById("fixture-root")!;
  const root = createRoot(host);
  const outputs = document.getElementById("outputs")!;
  for (const kind of ["receipt", "voucher"] as const) {
    root.render(kind === "receipt" ? <ReceiptDialog order={order} settings={settings} onClose={() => {}} />
      : <VoucherCertificateDialog customerId={certificate.customerId} open onOpenChange={() => {}} />);
    await waitFor(() => document.querySelector(kind === "receipt" ? 'iframe[title="접수증 문서"]' : '[data-testid="voucher-certificate-card"]'));
    if (kind === "receipt") await waitFor(() => document.querySelector<HTMLIFrameElement>("iframe")?.contentDocument?.querySelector(".p"));
    const copyButton = await waitFor(() => document.querySelector<HTMLButtonElement>(kind === "receipt"
      ? '[data-testid="button-copy-message-image"]' : '[data-testid="button-copy-voucher-image"]'));
    if (new URLSearchParams(location.search).has("kakao")) {
      const button = document.querySelector<HTMLButtonElement>('[data-testid="button-open-kakao"]')!;
      check(button.textContent?.includes("이미지 복사"), "접수증에만 이미지 복사 버튼 표시");
      button.click();
      await waitFor(() => kakaoCalls === 1);
      check(copies.length === 1, "카카오톡 호출 전에 카드 이미지 1회 복사");
      const png = new DataView(await copies[0].arrayBuffer());
      check(copies[0].type === "image/png" && png.getUint32(16) === 640 && png.getUint32(20) > 640, "카드 전체 640px PNG");
      await waitFor(() => !button.disabled && button);
      copyingFailed = true;
      button.click();
      await waitFor(() => document.querySelector('[data-testid="text-message-action-result"]')?.textContent?.includes("권한 거부"));
      check(kakaoCalls === 1, "이미지 복사 실패 시 카카오톡 호출 금지");
      const texts: string[] = [];
      Object.defineProperty(navigator.clipboard, "writeText", { value: async (text: string) => { texts.push(text); } });
      root.render(<VoucherCertificateDialog customerId={certificate.customerId} open onOpenChange={() => {}} />);
      const voucherKakao = await waitFor(() => {
        const candidate = document.querySelector<HTMLButtonElement>('[data-testid="button-open-kakao"]');
        return candidate?.textContent?.includes("문구 복사") && candidate;
      });
      voucherKakao.click();
      await waitFor(() => kakaoCalls === 2);
      check(copies.length === 1 && texts.length === 1 && texts[0].includes("정액권 잔액 확인서"), "정액권의 기존 카카오톡 문구 복사 유지");
      root.unmount();
      document.getElementById("result")!.textContent = "통과: 접수증 640px PNG 선복사·카카오톡 후호출·복사 실패 시 미호출·정액권 문구 복사 유지";
      const img = new Image(); img.src = URL.createObjectURL(copies[0]); img.width = 640; outputs.append(img);
      return;
    }
    const layoutOnly = new URLSearchParams(location.search).has("layout");
    if (layoutOnly) {
      const dialog = copyButton.closest<HTMLElement>('[role="dialog"]')!;
      const close = dialog.querySelector<HTMLElement>(":scope > .k99-dialog-close")!;
      const scroller = dialog.querySelector<HTMLElement>(":scope > .k99-dialog-scroll")!;
      await document.fonts.ready;
      await Promise.all(dialog.getAnimations({ subtree: true })
        .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {})));
      const previousHeight = scroller.style.maxHeight;
      scroller.style.maxHeight = "360px"; // 검사에서만 긴 창처럼 실제 스크롤을 만든다.
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const beforeClose = close.getBoundingClientRect();
      scroller.scrollTop = scroller.scrollHeight;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const afterClose = close.getBoundingClientRect();
      check(scroller.scrollTop > 0 && Math.abs(beforeClose.top - afterClose.top) < 1 && afterClose.top >= 0 && afterClose.bottom <= innerHeight
        && afterClose.width >= 48 && afterClose.height >= 48, "스크롤해도 큰 닫기 버튼 고정 노출");
      scroller.style.maxHeight = previousHeight;
      scroller.scrollTop = 0;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (kind === "voucher") root.unmount();
      document.getElementById("result")!.textContent = kind === "voucher"
        ? "통과: 실제 두 모달의 큰 닫기 버튼이 내용 스크롤과 무관하게 고정됩니다."
        : "정액권 모달의 고정 닫기 버튼 검사 중입니다.";
      continue;
    }
    if (kind === "voucher") {
      const content = document.querySelector('[data-testid="voucher-certificate-card"]')!.textContent ?? "";
      check(content.includes("합성 고객님") && content.includes("기준 사용 가능한 잔액입니다.")
        && !/원장|흐름|최초 구매|차감 명세|환불/.test(content), "고객용 확인서 간소화");
    }
    const before = copies.length;
    copyButton.click();
    await waitFor(() => copies.length > before);
    const blob = copies.at(-1)!;
    const header = new DataView(await blob.arrayBuffer());
    check(blob.type === "image/png" && header.getUint32(0) === 0x89504e47 && header.getUint32(16) === 640, "실제 PNG 640px 검사");
    check(header.getUint32(20) > 640, "카드 전체 세로 높이 검사");
    if (kind === "voucher") {
      const pixels = document.createElement("canvas");
      pixels.width = 640; pixels.height = header.getUint32(20);
      const ctx = pixels.getContext("2d")!;
      const bitmap = await createImageBitmap(blob);
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const color = ctx.getImageData(5, Math.floor(pixels.height * 0.45), 1, 1).data;
      check(color[0] === 245 && color[1] === 242 && color[2] === 235, "실제 카드 배경색 보존");
    }
    const figure = document.createElement("figure"), img = new Image(), caption = document.createElement("figcaption");
    caption.textContent = `${kind === "receipt" ? "실제 접수증 카드" : "실제 정액권 카드"} · PNG ${header.getUint32(16)} × ${header.getUint32(20)}`;
    img.src = URL.createObjectURL(blob); img.width = 640;
    figure.append(caption, img); outputs.append(figure);
    const sms = await waitFor(() => document.querySelector<HTMLButtonElement>('[data-testid="button-prepare-local-message"]'));
    await waitFor(() => !sms.disabled && sms);
    sms.click();
    await waitFor(() => uris.length === (kind === "receipt" ? 1 : 2));
    check(copies.length === before + 2, "MMS에서도 카드 PNG 복사");
    check(uris.at(-1)!.startsWith("sms:01012345678?body="), "수신자 URI");
    check(decodeURIComponent(uris.at(-1)!.split("?body=")[1]).includes(kind === "receipt" ? order.number : "정액권 잔액 확인서"), "카드별 본문");
    await waitFor(() => !sms.disabled && sms);
  }
  if (new URLSearchParams(location.search).has("layout")) return;
  const previousCopies = copies.length, previousUris = uris.length;
  state.customers[0].phone = "010-0000-4567";
  root.render(<VoucherCertificateDialog customerId={certificate.customerId} open onOpenChange={() => {}} />);
  await waitFor(() => document.querySelector('section[aria-label="문자와 카카오톡 연결"]')?.textContent?.includes("010-0000-4567"));
  document.querySelector<HTMLButtonElement>('[data-testid="button-prepare-local-message"]')!.click();
  await waitFor(() => document.querySelector('[data-testid="text-message-action-result"]')?.textContent?.includes("임시 번호"));
  check(copies.length === previousCopies && uris.length === previousUris, "임시 번호는 복사와 앱 호출 모두 없음");
  state.customers[0].phone = order.customerPhone;
  root.render(<VoucherCertificateDialog customerId={certificate.customerId} open onOpenChange={() => {}} />);
  await waitFor(() => document.querySelector('section[aria-label="문자와 카카오톡 연결"]')?.textContent?.includes(order.customerPhone));
  copyingFailed = true;
  document.querySelector<HTMLButtonElement>('[data-testid="button-prepare-local-message"]')!.click();
  await waitFor(() => document.querySelector('[data-testid="text-message-action-result"]')?.textContent?.includes("권한 거부"));
  check(uris.length === previousUris, "복사 실패 후 앱 호출 없음");

  // 접수증과 견적 안내는 같은 카드 생성기를 쓰고 제목·안내 문구(견적은 접수 전 항목 제외)만 다르다.
  copyingFailed = false;
  const frameCard = () => document.querySelector<HTMLIFrameElement>("iframe")?.contentDocument?.querySelector<HTMLElement>(".p");
  root.render(<ReceiptDialog key="receipt-title" order={order} settings={settings} onClose={() => {}} />);
  const receiptCard = await waitFor(() => frameCard()?.querySelector("h2")?.textContent === "접수증" && frameCard());
  check(receiptCard.textContent!.includes(order.number) && receiptCard.textContent!.includes("결제")
    && !receiptCard.textContent!.includes("예상 견적이며"), "접수증 카드 항목 유지");
  const estimate = { heading: "수거 세탁비 견적 안내", text: "견적 안내 본문", onTextChange: () => {}, pricingWarnings: [] };
  root.render(<ReceiptDialog key="estimate" order={{ ...order, number: "방문 수거 견적", status: "draft", paymentMethod: "unpaid" }}
    settings={settings} onClose={() => {}} estimate={estimate} />);
  const card = await waitFor(() => frameCard()?.querySelector("h2")?.textContent === "세탁비 견적 안내" && frameCard());
  const content = card.textContent!;
  check(content.includes("예상 견적이며 검품·소재 확인 후 변동될 수 있습니다."), "견적 안내 문구");
  check(content.includes("합성 고객") && content.includes("12.02") && content.includes("72,000원") && content.includes("검사 품목 8"), "고객·날짜·금액·내역 유지");
  check(!/방문 수거 견적|상태|결제|보관 기간|저장 전/.test(content), "견적에 접수 전 항목 미표시");
  const count = copies.length;
  (await waitFor(() => document.querySelector<HTMLButtonElement>('[data-testid="button-copy-message-image"]:not(:disabled)'))).click();
  await waitFor(() => copies.length === count + 1);
  const estimateImage = new Image(); estimateImage.src = URL.createObjectURL(copies.at(-1)!); estimateImage.width = 640; outputs.replaceChildren(estimateImage);
  root.render(<ReceiptDialog key="blocked" order={order} settings={settings} onClose={() => {}} estimate={{ ...estimate, blocked: "품목 금액을 입력해 주세요." }} />);
  await waitFor(() => document.querySelector('[data-testid="text-estimate-blocked"]'));
  check(!document.querySelector("iframe") && [...document.querySelectorAll<HTMLButtonElement>('section[aria-label="문자와 카카오톡 연결"] button')].every(b => b.disabled), "금액 미입력 견적 발송 차단");
  root.unmount();
  document.getElementById("result")!.textContent = "통과: 실제 두 모달 카드 전체 · PNG 640px · MMS 복사+URI · 한글/기호 본문 · 임시 번호 차단 · 복사 실패 시 미호출 · 견적 카드 제목·안내 문구·발송 차단";
}
void main().catch(e => {
  document.getElementById("result")!.textContent = "실패: " + String(e);
  console.error(e);
});

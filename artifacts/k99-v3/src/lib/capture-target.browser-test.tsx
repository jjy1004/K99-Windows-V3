// 합성 영상·메모리 응답만 사용하며 실제 DB·카메라·저장·프린터는 호출하지 않는다.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Order, Photo } from "@workspace/api-client-react";
import { CaptureStudio } from "@/components/capture";
import { AutoTagDelivery } from "@/components/auto-tag-delivery";

type Shot = { itemId: string; material: string; color: string; kind: string; dataUrl: string };
type Tag = { id: string; orderId: string; itemId: string; itemName: string; material: string; color: string; documentUrl: string };
const layoutOnly = new URLSearchParams(location.search).has("layout");
const requests: Shot[] = [], toasts: unknown[] = [], printed: string[] = [], tags: Tag[] = [];
let order = {
  id: "capture-synthetic-order", number: "촬영-격리검사", customerName: "합성 고객", customerPhone: "01000000000",
  items: [
    { id: "item-a", name: "니트", material: "면", color: "흰색", qty: 1, unitPrice: 15000 },
    { id: "item-b", name: "바지", material: "울", color: "유색", qty: 1, unitPrice: 15000 },
    { id: "item-c", name: "운동화", material: "나일론", color: "흰색", qty: 1, unitPrice: 9000 },
  ], photos: [],
} as unknown as Order;
const canvas = document.createElement("canvas");
canvas.width = layoutOnly ? 960 : 64; canvas.height = layoutOnly ? 540 : 64;
const context = canvas.getContext("2d")!;
const stream = canvas.captureStream(30);
const paint = setInterval(() => {
  context.fillStyle = "#284d71"; context.fillRect(0, 0, canvas.width, canvas.height);
  if (layoutOnly) { context.fillStyle = "white"; context.font = "bold 28px sans-serif"; context.fillText("촬영 미리보기 · 합성 영상", 36, 60); }
}, 20);
if (layoutOnly) {
  context.fillStyle = "#284d71"; context.fillRect(0, 0, canvas.width, canvas.height);
  order.items.push(...Array.from({ length: 3 }, (_, n) => ({ ...order.items[0], id: `layout-item-${n}`, name: ["프리미엄 운동화", "하프 어그 부츠", "티셔츠"][n] })));
  order.photos = Array.from({ length: 5 }, (_, n) => ({ id: `layout-photo-${n}`, itemId: "item-a", material: "면", color: "흰색",
    kind: "intake", createdAt: new Date().toISOString(), archivePath: "합성 검사 사진", url: canvas.toDataURL() } as Photo));
}
const bridge = {
  stream, toasts, pending: [] as Tag[], failSave: false, failPrint: false,
  history: layoutOnly ? [{ id: "layout-tag", orderId: order.id, itemId: "item-a", itemName: "니트", material: "면", color: "흰색", documentUrl: "#합성-태그" }] : [],
  refresh: () => {},
  async save({ data }: { data: Shot }) {
    requests.push({ ...data });
    if (bridge.failSave) { bridge.failSave = false; throw Error("합성 저장 실패"); }
    const item = order.items.find(i => i.id === data.itemId)!;
    const photo = { id: `photo-${requests.length}`, itemId: item.id, material: data.material, color: data.color,
      kind: data.kind, createdAt: new Date().toISOString(), archivePath: `합성/${item.name}/${requests.length}.jpg`,
      url: data.dataUrl } as Photo;
    order = { ...order, photos: [...order.photos, photo] };
    if (!tags.some(tag => tag.itemId === item.id)) {
      const tag = { id: `tag-${item.id}`, orderId: order.id, itemId: item.id, itemName: item.name,
        material: data.material, color: data.color, documentUrl: `#tag-${item.id}` };
      tags.push(tag); bridge.pending = [...bridge.pending, tag];
    }
    return photo;
  },
  async metadata({ data }: { data: { items: Order["items"] } }) { order = { ...order, items: data.items }; return order; },
  async claim({ id }: { id: string }) {
    const tag = bridge.pending.find(row => row.id === id);
    bridge.pending = bridge.pending.filter(row => row.id !== id);
    return { claimed: !!tag, html: tag?.itemId, filename: `${id}.html` };
  },
  async print(html: string) {
    if (bridge.failPrint) { bridge.failPrint = false; throw Error("합성 인쇄 실패"); }
    printed.push(html);
  },
};
Object.assign(window, { __k99CaptureTargetTest: bridge });
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
function App() {
  const [, update] = useState(0);
  bridge.refresh = () => update(n => n + 1);
  return <QueryClientProvider client={client}>
    <AutoTagDelivery />
    <CaptureStudio order={order} initial={{ itemId: "item-a", material: "면", color: "흰색" }} footKey="F8" open onClose={() => {}} />
  </QueryClientProvider>;
}
const check = (condition: unknown, message: string) => { if (!condition) throw Error(message); };
async function until<T>(get: () => T): Promise<NonNullable<T>> {
  for (let n = 0; n < 300; n++) { const value = get(); if (value) return value as NonNullable<T>; await new Promise(r => setTimeout(r, 10)); }
  throw Error("합성 검사 응답 시간 초과");
}
const press = (key: string) => {
  const down = new KeyboardEvent("keydown", { key, code: key, cancelable: true });
  window.dispatchEvent(down);
  window.dispatchEvent(new KeyboardEvent("keyup", { key, code: key, cancelable: true }));
  check(down.defaultPrevented, `${key} 기본 동작 차단`);
};
async function main() {
  createRoot(document.getElementById("fixture-root")!).render(<App />);
  await until(() => document.querySelector<HTMLVideoElement>("video")?.videoWidth);
  await until(() => !document.querySelector<HTMLButtonElement>('[data-testid="button-shoot"]')?.disabled);
  if (layoutOnly) {
    await document.fonts.ready;
    await new Promise(resolve => setTimeout(resolve, 250));
    const el = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const studio = document.querySelector<HTMLElement>(".k99-capture-studio")!, work = el("studio-work");
    const preview = el("studio-preview"), controls = el("studio-controls"), items = el("studio-item-picker"), photos = el("studio-photos"), side = el("studio-classification");
    const rect = studio.getBoundingClientRect(), area = preview.getBoundingClientRect();
    check(rect.width >= Math.min(1520, innerWidth * .975) && rect.height >= innerHeight * .95, "촬영창 크기 확대");
    check([controls, items, photos].every(node => work.contains(node) && node.getBoundingClientRect().top >= area.bottom), "미리보기 아래 품목·조작·사진 묶음");
    check(side.contains(el("panel-pick-material")) && side.contains(el("auto-tag-history")), "소재·색상·태그 우측 묶음");
    check(!side.contains(photos) && !side.contains(items), "촬영 진행 항목과 분류 영역 분리");
    if (innerWidth > 1150) {
      check(side.getBoundingClientRect().left >= area.right, "분류 영역은 미리보기 오른쪽");
      check(work.scrollHeight <= work.clientHeight + 1 && side.scrollHeight <= side.clientHeight + 1, "기본 촬영 화면 내부 스크롤 없음");
      const picker = items.querySelector<HTMLElement>(".k99-studio-item-list")!;
      check(picker.scrollHeight <= picker.clientHeight + 1, "품목 6종 선택 버튼 잘림·스크롤 없음");
      check(area.height >= 260, "큰 미리보기 높이 유지");
    }
    const close = el("button-close-studio").getBoundingClientRect();
    check(close.right <= rect.right && close.top >= rect.top && close.bottom <= rect.bottom, "닫기 버튼 화면 내 유지");
    check([el("button-shoot"), el("button-next-item"), photos].every(node => node.getBoundingClientRect().bottom <= rect.bottom), "핵심 조작·사진 잘림 없음");
    document.getElementById("result")!.textContent = "통과: 창 크기 확대·미리보기 아래 품목/촬영/사진·우측 소재/색상/태그·기본 화면 스크롤 없음·핵심 버튼 표시";
    document.getElementById("details")!.textContent = `화면 ${innerWidth}×${innerHeight} · 촬영창 ${Math.round(rect.width)}×${Math.round(rect.height)} · 미리보기 ${Math.round(area.width)}×${Math.round(area.height)} · 품목 6종·사진 5장·태그 1건`;
    if (new URLSearchParams(location.search).has("view")) {
      document.getElementById("result")!.style.display = "none";
      document.getElementById("details")!.style.display = "none";
    }
    return;
  }
  press("F6");
  await until(() => document.querySelector('[data-testid="studio-controls"]')?.textContent?.includes("1.25x"));
  // React의 다음 렌더를 기다리지 않고 연속 입력하여 오래된 콜백을 재현한다.
  press("F7"); press("F8");
  await until(() => requests.length === 1);
  check(requests[0].itemId === "item-b" && requests[0].material === "울", "F7 직후 촬영이 원래 품목으로 되돌아갔습니다.");
  await until(() => printed.length === 1);
  press("F8");
  await until(() => requests.length === 2 && order.photos.length === 2);
  document.querySelector<HTMLButtonElement>('[data-testid="button-next-item"]')!.click();
  document.querySelector<HTMLButtonElement>('[data-testid="button-shoot"]')!.click();
  await until(() => requests.length === 3 && printed.length === 2);
  check(requests[2].itemId === "item-c", "다음 품목 버튼 뒤 운동화 촬영 대상 유지");
  press("F7"); press("F7"); press("F8");
  await until(() => requests.length === 4 && order.photos.length === 4);
  check(requests.map(row => row.itemId).join() === "item-b,item-b,item-c,item-b", "연속 전환·대기 저장 대상 불일치");
  await until(() => document.querySelectorAll('a[href^="data:image/"]').length === 3);
  check(tags.length === 2 && printed.join() === "item-b,item-c", "첫 사진 태그만 처리");
  check(toasts.length === 0, "촬영·자동 저장·태그 요청 토스트가 표시됐습니다.");
  bridge.failSave = true;
  press("F8");
  await until(() => document.querySelector('[data-testid="studio-capture-notice"]')?.textContent?.includes("사진 저장 실패"));
  check(toasts.length === 0 && order.photos.length === 4, "저장 오류는 촬영창 안에서만 안내");
  bridge.failPrint = true;
  press("F7"); press("F7"); press("F8"); // 바지 → 운동화 → 니트
  await until(() => document.querySelector('[data-testid="auto-tag-inline-error"]'));
  check(toasts.length === 0 && order.photos.at(-1)?.itemId === "item-a", "인쇄 오류에서도 사진·대상 보존");
  check(!document.querySelector('[data-testid="studio-capture-notice"]'), "다른 품목의 저장 오류를 현재 품목 오류로 표시하지 않음");
  const image = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), "image/png"));
  press("F7"); // 니트 → 바지
  const transfer = new DataTransfer();
  transfer.items.add(new File([image], "합성사진.png", { type: "image/png" }));
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  press("F7"); // 파일 읽기가 끝나기 전에 운동화로 이동
  await until(() => requests.length === 7 && order.photos.length === 6);
  check(requests[6].itemId === "item-b" && requests[6].material === "울", "비동기 파일 읽기 중 전환해도 시작 시 선택한 품목 유지");
  await until(() => document.querySelectorAll('a[href^="data:image/"]').length === 1);
  check(toasts.length === 0, "파일 업로드에도 촬영 토스트 없음");
  press("a"); press("A");
  await until(() => document.querySelector('[data-testid="studio-controls"]')?.textContent?.includes("1.75x"));
  press("b"); press("c");
  await until(() => requests.length === 8 && order.photos.length === 7);
  check(requests[7].itemId === "item-a", "소문자 다음·촬영은 전환한 품목 사용");
  press("B"); press("C");
  await until(() => requests.length === 9 && order.photos.length === 8);
  check(requests[8].itemId === "item-b", "대문자 다음·촬영은 전환한 품목 사용");
  const editor = document.createElement("input");
  document.querySelector(".k99-capture-studio")!.appendChild(editor);
  editor.focus();
  for (const key of ["a", "b", "c", "A", "B", "C"]) {
    const event = new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true });
    editor.dispatchEvent(event);
    check(!event.defaultPrevented, "텍스트 입력 중 문자 키를 가로채지 않음");
  }
  check(requests.length === 9, "문자 입력으로 촬영하지 않음");
  editor.remove();
  const help = document.querySelector<HTMLButtonElement>('[data-testid="button-capture-troubleshooting"]')!;
  help.click();
  const panel = await until(() => document.querySelector<HTMLElement>('[data-testid="capture-troubleshooting"]'));
  check(panel.querySelectorAll("li").length === 6 && panel.textContent?.includes("동일한 Wi-Fi"), "연결 방식별 여섯 점검 안내");
  panel.dispatchEvent(new KeyboardEvent("keydown", { key: "c", code: "KeyC", bubbles: true, cancelable: true }));
  check(requests.length === 9, "점검 안내 안에서 촬영하지 않음");
  panel.querySelectorAll<HTMLButtonElement>("button")[0].click();
  check(document.querySelector('[data-testid="capture-save-location"]')?.textContent?.includes("D:\\K99\\01_접수사진"), "접힌 안내 옆 사진 저장 장소 표시");
  document.getElementById("result")!.textContent = "통과: F6/F7/F8·대소문자 A/B/C·텍스트 입력 보호·촬영 점검 6종·저장 장소·품목 유지·첫 태그·토스트 0건·오류 내부 안내";
  document.getElementById("details")!.textContent = JSON.stringify({ targets: requests.map(r => r.itemId), printed, toasts: toasts.length });
  clearInterval(paint); stream.getTracks().forEach(track => track.stop());
}
void main().catch(error => {
  clearInterval(paint); stream.getTracks().forEach(track => track.stop());
  document.getElementById("result")!.textContent = "실패: " + String(error);
  document.getElementById("details")!.textContent = JSON.stringify({ targets: requests.map(r => r.itemId), toasts: toasts.length });
  console.error(error);
});

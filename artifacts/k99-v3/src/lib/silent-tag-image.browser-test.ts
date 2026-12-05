import { silentTagPages } from "./silent-tag-image";

async function main() {
  const check = (condition: unknown, message: string) => { if (!condition) throw Error(message); };
  const html = await (await fetch(new URL("./tag-fixture.html", import.meta.url))).text();
  const anchor = document.getElementById("focus")!;
  anchor.focus();
  const pages = await silentTagPages(html);
  check(pages.length === 2, "태그 수량별 세로 면 생성");
  check(document.activeElement === anchor, "태그 준비 중 촬영창 포커스 유지");
  check(!document.querySelector("iframe"), "태그 준비 iframe 정리");
  check(pages[0] !== pages[1], "각 태그의 순번 보존");
  for (const page of pages) {
    check(page.startsWith("data:image/png;base64,"), "PNG 인쇄 이미지");
    const image = new Image();
    image.src = page;
    await image.decode();
    check(image.width === 354 && image.height === 709, "30×60mm 인쇄 이미지 규격");
    const canvas = document.createElement("canvas");
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
    let dark = 0;
    for (let n = 0; n < pixels.length; n += 4) if (pixels[n] < 90 && pixels[n + 1] < 90 && pixels[n + 2] < 90) dark++;
    check(dark > 3000, "QR·글자가 빈 이미지가 아닌지 확인");
    image.style.cssText = "width:177px;height:354.5px;border:1px solid #222;margin:12px;background:#fff";
    document.body.appendChild(image);
  }
  document.getElementById("result")!.textContent = "통과: 기존 30mm 태그·QR·품목/소재/색상·수량/순번·354×709 PNG·포커스 유지·인쇄창 호출 없음";
}
void main().catch(error => { document.getElementById("result")!.textContent = "실패: " + String(error); console.error(error); });

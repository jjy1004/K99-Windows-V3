import { toCanvas } from "html-to-image";

const XPRINTER_LABEL_RE = /Xprinter|XP[\s_-]*(?:TT)?(?:374|434)B/i;

/** 첫 촬영 저장 직후 Xprinter 자동 태그 전달기를 즉시 깨우는 브라우저 이벤트 이름. */
export const AUTO_TAG_READY_EVENT = "k99-auto-tag-ready";

/** Xprinter 선택 여부. TSC나 빈 설정은 항상 false를 반환해 기존 경로를 그대로 유지한다. */
export function isXprinterLabelPrinter(labelPrinter: string | undefined): boolean {
  return typeof labelPrinter === "string" && XPRINTER_LABEL_RE.test(labelPrinter.trim());
}

async function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error("태그 이미지 준비 시간이 초과되었습니다. 출력 요청은 보내지 않았습니다.")), 15000);
    })]);
  } finally { window.clearTimeout(timer); }
}

function drawEllipsisText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, maxWidth: number) {
  let out = text.trim();
  if (!out) return;
  if (ctx.measureText(out).width > maxWidth) {
    while (out.length > 1 && ctx.measureText(out + "…").width > maxWidth) {
      out = out.slice(0, -1);
    }
    out += "…";
  }
  ctx.fillText(out, cx, y);
}

function loadSvgImage(svgMarkup: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("QR SVG 로드 실패"));
    img.src = encoded;
  });
}

/**
 * Xprinter 전용 고속 오프스크린 2D Canvas 30×45mm(354×531px) PNG 직접 렌더링.
 * iframe 생성·doc.fonts.ready·html-to-image(SVG foreignObject) 비용을 제거해 장당 10~30ms로 단축한다.
 * 파싱·이미지 로드 오류 시 null을 반환하여 기존 html-to-image 경로로 안전하게 폴백한다.
 */
async function tryRenderXprinterCanvasPages(html: string): Promise<string[] | null> {
  if (typeof DOMParser === "undefined" || typeof document === "undefined") return null;
  try {
    const parsed = new DOMParser().parseFromString(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ""), "text/html");
    const sections = [...parsed.querySelectorAll<HTMLElement>("section.t")];
    if (!sections.length || sections.length > 999) return null;

    const W = 354, H = 531, CX = W / 2, PAD = 12, MAX_W = W - PAD * 2;
    const QR_SIZE = 213; // 18mm @ 300dpi (18 / 25.4 * 300 ≈ 213px)
    const pages: string[] = [];

    for (const sec of sections) {
      const receipt = sec.querySelector(".receipt")?.textContent?.trim() ?? "";
      const customer = sec.querySelector(".customer")?.textContent?.trim() ?? "";
      const itemName = sec.querySelector(".nm")?.textContent?.trim() ?? "";
      const details = sec.querySelector(".s")?.textContent?.trim() ?? "";
      const indexText = sec.querySelector(".index")?.textContent?.trim() ?? "";
      const svgEl = sec.querySelector(".qr svg");
      if (!svgEl) return null;

      const svgMarkup = new XMLSerializer().serializeToString(svgEl);
      const qrImg = await bounded(loadSvgImage(svgMarkup));

      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#000000";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";

      // 1) 접수번호 (7.5pt bold ≈ 31px @ 300dpi)
      ctx.font = '800 31px ui-monospace, "Cascadia Mono", Consolas, monospace';
      drawEllipsisText(ctx, receipt, CX, 14, MAX_W);

      // 2) QR 코드 (18mm × 18mm = 213×213px, 선명한 픽셀 유지)
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qrImg, Math.round((W - QR_SIZE) / 2), 54, QR_SIZE, QR_SIZE);
      ctx.imageSmoothingEnabled = true;

      // 3) 고객명 (10pt bold ≈ 42px @ 300dpi)
      ctx.font = '800 42px "Malgun Gothic", "맑은 고딕", system-ui, sans-serif';
      drawEllipsisText(ctx, customer, CX, 280, MAX_W);

      // 4) 품목명 (7.5pt bold ≈ 31px @ 300dpi)
      ctx.font = '800 31px "Malgun Gothic", "맑은 고딕", system-ui, sans-serif';
      drawEllipsisText(ctx, itemName, CX, 336, MAX_W);

      // 5) 소재·색상 (6.8pt ≈ 28px @ 300dpi)
      let nextY = 382;
      if (details) {
        ctx.font = '600 27px "Malgun Gothic", "맑은 고딕", system-ui, sans-serif';
        drawEllipsisText(ctx, details, CX, nextY, MAX_W);
        nextY += 38;
      }

      // 6) 순번 (6.5pt ≈ 26px @ 300dpi)
      if (indexText) {
        ctx.font = '600 26px "Malgun Gothic", "맑은 고딕", system-ui, sans-serif';
        drawEllipsisText(ctx, indexText, CX, nextY, MAX_W);
      }

      pages.push(canvas.toDataURL("image/png"));
    }
    return pages;
  } catch {
    return null;
  }
}

/** 기존 태그 문서의 각 30×45mm 면을 인쇄용 PNG로 만든다. 인쇄창이나 다운로드는 열지 않는다. */
export async function silentTagPages(html: string, options?: { labelPrinter?: string }): Promise<string[]> {
  if (isXprinterLabelPrinter(options?.labelPrinter)) {
    const fastPages = await tryRenderXprinterCanvasPages(html);
    if (fastPages && fastPages.length > 0) return fastPages;
  }
  const frame = document.createElement("iframe");
  frame.title = "30mm 태그 무인 출력 준비";
  frame.setAttribute("sandbox", "allow-same-origin");
  Object.assign(frame.style, { position: "fixed", left: "-10000px", top: "0", width: "30mm", height: "45mm", border: "0", pointerEvents: "none" });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("태그 이미지 준비 시간이 초과되었습니다. 문서는 보존됩니다.")), 15000);
      frame.onerror = () => { window.clearTimeout(timer); reject(new Error("태그 문서를 읽지 못했습니다.")); };
      frame.onload = () => { window.clearTimeout(timer); resolve(); };
      frame.srcdoc = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
      document.body.appendChild(frame);
    });
    const doc = frame.contentDocument;
    if (!doc) throw new Error("보관된 태그 문서를 확인할 수 없습니다.");
    const style = doc.createElement("style");
    style.textContent = "html,body{margin:0!important;padding:0!important;background:white!important}.n{display:none!important}.w{display:block!important;width:30mm!important}.t{width:30mm!important;height:45mm!important;min-height:45mm!important;border:0!important;margin:0!important}";
    doc.head.appendChild(style);
    await bounded(doc.fonts.ready);
    const tags = [...doc.querySelectorAll<HTMLElement>("section.t")];
    if (!tags.length || tags.length > 999) throw new Error("출력할 30mm 태그 면을 확인해 주세요.");
    const pages: string[] = [];
    for (const tag of tags) {
      const bounds = tag.getBoundingClientRect();
      const clipped = [...tag.children].some(child => {
        const box = child.getBoundingClientRect();
        return box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1 || box.left < bounds.left - 1 || box.right > bounds.right + 1;
      });
      if (clipped || tag.scrollHeight > tag.clientHeight + 2 || tag.scrollWidth > tag.clientWidth + 2) throw new Error("태그 내용이 30×45mm 규격을 넘습니다. 품목명·고객명을 확인해 주세요. 작게 줄이거나 잘라 출력하지 않았습니다.");
      const image = await bounded(toCanvas(tag, {
        width: bounds.width, height: bounds.height, canvasWidth: 354, canvasHeight: 531,
        pixelRatio: 1, skipAutoScale: true, skipFonts: true, backgroundColor: "#ffffff",
      }));
      pages.push(image.toDataURL("image/png"));
    }
    return pages;
  } finally {
    frame.remove();
  }
}

import { toCanvas } from "html-to-image";

async function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error("태그 이미지 준비 시간이 초과되었습니다. 출력 요청은 보내지 않았습니다.")), 15000);
    })]);
  } finally { window.clearTimeout(timer); }
}

/** 기존 태그 문서의 각 30×45mm 면을 인쇄용 PNG로 만든다. 인쇄창이나 다운로드는 열지 않는다. */
export async function silentTagPages(html: string): Promise<string[]> {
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

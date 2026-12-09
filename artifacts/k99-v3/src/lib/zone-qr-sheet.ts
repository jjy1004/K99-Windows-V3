import { ZONE_QR_ITEMS, renderZoneQrSheetHtml, zoneQrMatrix } from "@workspace/k99-core/tags";

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** A4 1장(4세트 = A·B·C·D × 4 = 총 16개) 인쇄용 HTML 파일을 PC에 바로 저장한다. */
export function downloadZoneQrSheetHtml(storeName = "K99 스마트 접수", sets = 4) {
  const html = renderZoneQrSheetHtml(storeName, sets);
  saveBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `K99-보관구역-QR라벨-A4-${sets}세트.html`);
}

/** A4 300DPI(2480×3508px) 4세트(총 16개) 인쇄용 고해상도 PNG 이미지를 PC에 바로 저장한다. */
export async function downloadZoneQrSheetPng(sets = 4): Promise<void> {
  const setCount = Math.max(1, Math.min(4, Math.floor(sets || 4)));
  const W = 2480;
  const H = 3508;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("브라우저에서 이미지 생성을 지원하지 않습니다.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  const marginX = 82;
  const marginY = 82;
  const gap = 42;
  const cols = 4;
  const cardW = Math.floor((W - marginX * 2 - gap * (cols - 1)) / cols);
  const cardH = Math.floor((H - marginY * 2 - gap * (4 - 1)) / 4);
  const matrices = Object.fromEntries(ZONE_QR_ITEMS.map(z => [z.code, zoneQrMatrix(z.code)]));

  for (let r = 0; r < setCount; r++) {
    for (let c = 0; c < cols; c++) {
      const z = ZONE_QR_ITEMS[c];
      const m = matrices[z.code];
      const x = marginX + c * (cardW + gap);
      const y = marginY + r * (cardH + gap);

      ctx.fillStyle = z.bg;
      ctx.fillRect(x, y, cardW, cardH);

      ctx.save();
      ctx.strokeStyle = z.color;
      ctx.lineWidth = 6;
      ctx.setLineDash([18, 12]);
      ctx.strokeRect(x + 3, y + 3, cardW - 6, cardH - 6);
      ctx.restore();

      const badgeW = Math.floor(cardW * 0.62);
      const badgeH = 92;
      const badgeX = x + Math.floor((cardW - badgeW) / 2);
      const badgeY = y + 38;
      ctx.fillStyle = z.color;
      ctx.beginPath();
      ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 46);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.font = "900 56px 'Malgun Gothic', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(z.title, x + cardW / 2, badgeY + badgeH / 2 + 2);

      const qrBox = Math.floor(cardW * 0.72);
      const qrX = x + Math.floor((cardW - qrBox) / 2);
      const qrY = badgeY + badgeH + 34;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(qrX, qrY, qrBox, qrBox);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 4;
      ctx.strokeRect(qrX, qrY, qrBox, qrBox);

      const pad = 28;
      const inner = qrBox - pad * 2;
      const cell = inner / m.size;
      ctx.fillStyle = "#000000";
      for (let my = 0; my < m.size; my++) {
        const rowStr = m.rows[my];
        for (let mx = 0; mx < m.size; mx++) {
          if (rowStr.charCodeAt(mx) === 49) {
            ctx.fillRect(qrX + pad + mx * cell, qrY + pad + my * cell, Math.ceil(cell), Math.ceil(cell));
          }
        }
      }

      ctx.fillStyle = z.color;
      ctx.font = "900 72px 'Malgun Gothic', system-ui, sans-serif";
      ctx.fillText(z.title, x + cardW / 2, qrY + qrBox + 78);

      ctx.fillStyle = "#475569";
      ctx.font = "600 26px monospace";
      ctx.fillText(m.payload, x + cardW / 2, y + cardH - 36);
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error("PNG 파일 변환에 실패했습니다."))), "image/png");
  });
  saveBlob(blob, `K99-보관구역-QR라벨-A4-${setCount}세트.png`);
}

/**
 * 팝업 차단에 막히지 않도록 숨김 iframe을 통해 A4 4세트 구역 QR 시트를 바로 인쇄한다.
 * 브라우저가 인쇄를 지원하지 않으면 자동으로 HTML 다운로드를 실행한다.
 */
export function printZoneQrSheet(storeName = "K99 스마트 접수", sets = 4): "printed" | "downloaded" {
  const html = renderZoneQrSheetHtml(storeName, sets);
  try {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    const doc = iframe.contentDocument;
    if (!win || !doc) {
      iframe.remove();
      downloadZoneQrSheetHtml(storeName, sets);
      return "downloaded";
    }
    doc.open();
    doc.write(html);
    doc.close();
    const cleanup = () => {
      setTimeout(() => {
        try { iframe.remove(); } catch { /* ignore */ }
      }, 1000);
    };
    win.addEventListener("afterprint", cleanup, { once: true });
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        downloadZoneQrSheetHtml(storeName, sets);
      }
      setTimeout(cleanup, 60000);
    }, 150);
    return "printed";
  } catch {
    downloadZoneQrSheetHtml(storeName, sets);
    return "downloaded";
  }
}

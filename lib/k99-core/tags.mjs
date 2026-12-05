import QRCode from "qrcode";

const escape = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function tagQrPayload(order, item) {
  return JSON.stringify({ receipt: order.number, item: item.id || item.name });
}

function qrSvg(payload) {
  const { modules } = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const size = modules.size + 8;
  const squares = [];
  for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++)
    if (modules.get(y, x)) squares.push(`M${x + 4} ${y + 4}h1v1h-1z`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="18mm" height="18mm" shape-rendering="crispEdges" role="img" aria-label="접수 번호와 품목 식별 QR 코드"><rect width="${size}" height="${size}" fill="white"/><path d="${squares.join("")}" fill="black"/></svg>`;
}

/** 수동 발행과 첫 촬영 자동 발행이 함께 사용하는 30mm 폭 양식. */
export function renderTagHtml(order, settings) {
  const tags = order.items.flatMap(item => Array.from({ length: item.quantity }, (_, piece) => ({ item, piece: piece + 1 })));
  const cells = tags.map(({ item, piece }, n) => `<section class="t">
    <b class="receipt">접수 ${escape(order.number)}</b>
    <div class="qr">${qrSvg(tagQrPayload(order, item))}</div>
    <div class="customer">고객 ${escape(order.customerName)} ${escape((order.customerPhone || "").replace(/\D/g, "").slice(-4))}</div>
    <div class="nm">품목 ${escape(item.name)}${item.quantity > 1 ? ` (${piece}/${item.quantity})` : ""}</div>
    ${item.material ? `<div class="s">소재 ${escape(item.material)}</div>` : ""}
    ${item.color ? `<div class="s">색상 ${escape(item.color)}</div>` : ""}
    <div class="index">${n + 1}/${tags.length}</div>
  </section>`).join("");
  const printer = settings.labelPrinter === "Xprinter XP-TT374B" ? "Xprinter XP-TT374B" : "TSC";
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="label-printer" content="${printer}"><title>태그 ${escape(order.number)}</title>
<style>@page{size:30mm 60mm;margin:0}*{box-sizing:border-box}body{font-family:system-ui,sans-serif;background:#efebe3;margin:0;padding:20px;color:#000}
.w{display:flex;flex-wrap:wrap;gap:4mm}.t{width:30mm;min-height:60mm;background:white;border:1px dashed #888;padding:1.5mm;font-size:9pt;line-height:1.2;overflow-wrap:anywhere;break-inside:avoid;break-after:page;page-break-after:always;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;writing-mode:horizontal-tb}
.t>*{max-width:100%;flex-shrink:0}.receipt{display:block;font-family:monospace;font-size:9pt;font-weight:800}.qr{text-align:center;margin:1mm 0}.qr svg{display:block;margin:auto}.customer,.nm{font-size:10pt;font-weight:800}.s{margin-top:.5mm}.index{font-size:7pt;text-align:center;margin-top:.5mm}.n{font-size:12px;margin-bottom:12px}
@media print{html,body{width:30mm;margin:0;background:white;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}.n{display:none}.w{display:block;width:30mm}.t{border:0;margin:0;transform:none}.t:last-child{break-after:auto;page-break-after:auto}}</style></head><body>
<div class="n">${escape(settings.storeName)} · ${printer} · 30mm 태그 문서 ${tags.length}매 · 문서 생성·저장용이며 장비 직접 출력은 하지 않습니다.</div><div class="w">${cells}</div>${settings.tagMode === "print-dialog" ? '<script>addEventListener("load",()=>window.print(),{once:true})</script>' : ""}</body></html>`;
}

export function tagDocument({ enabled, customerName, orderNumber, items }) {
  if (!enabled) throw new Error("매장 설정에서 30mm 세탁 태그를 사용함으로 변경해 주세요.");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>30mm 세탁 태그</title><style>
  @page{size:30mm 50mm;margin:1.5mm}*{box-sizing:border-box}body{margin:0;color:#000;font:9pt sans-serif}.tag{width:27mm;min-height:45mm;break-after:page;border:1px dashed #bbb;padding:2mm;overflow-wrap:anywhere}.tag b{display:block;font-size:13pt;margin-bottom:2mm}.tag p{margin:1.5mm 0}@media print{.tag{border:0}}</style></head><body>${items.flatMap((item, index) =>
    Array.from({ length: item.quantity }, (_, piece) => `<section class="tag"><b>K99</b><p>${escape(orderNumber)}</p><p>${escape(customerName)}</p><strong>${escape(item.name)}</strong><p>${index + 1}-${piece + 1}</p><p>${escape(item.material || "")} ${escape(item.color || "")}</p></section>`)
  ).join("")}</body></html>`;
}

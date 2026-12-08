import QRCode from "qrcode";

const escape = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function tagQrPayload(order, item) {
  return JSON.stringify({ receipt: order.number, item: item.id || item.name });
}

function qrSvg(payload, sizeMm = 18, label = "접수 번호와 품목 식별 QR 코드") {
  const { modules } = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const size = modules.size + 8;
  const squares = [];
  for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++)
    if (modules.get(y, x)) squares.push(`M${x + 4} ${y + 4}h1v1h-1z`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${sizeMm}mm" height="${sizeMm}mm" shape-rendering="crispEdges" role="img" aria-label="${escape(label)}"><rect width="${size}" height="${size}" fill="white"/><path d="${squares.join("")}" fill="black"/></svg>`;
}

export function zoneQrPayload(zone) {
  return JSON.stringify({ zone });
}

/** 행거·선반 부착용 A·B·C·D 보관 구역 QR 라벨 시트(A4 1장). */
export function renderZoneQrSheetHtml(storeName = "K99 스마트 접수") {
  const zones = [
    { code: "A", title: "A구역", color: "#1d4ed8", bg: "#eff6ff" },
    { code: "B", title: "B구역", color: "#047857", bg: "#ecfdf5" },
    { code: "C", title: "C구역", color: "#b45309", bg: "#fffbeb" },
    { code: "D", title: "D구역", color: "#be123c", bg: "#fff1f2" },
  ];
  const cards = zones.map(z => `<section class="card" style="border-color:${z.color};background:${z.bg}">
    <div class="badge" style="background:${z.color}">${z.title}</div>
    <div class="qr">${qrSvg(zoneQrPayload(z.code), 54, `${z.title} 보관 구역 지정 QR 코드`)}</div>
    <p class="desc">의류 태그 스캔 후 이 QR을 1회 스캔하면<br><strong>${z.title}</strong>으로 일괄 저장됩니다.</p>
    <p class="code">${escape(zoneQrPayload(z.code))}</p>
  </section>`).join("");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>보관 구역 QR 라벨 (A·B·C·D)</title>
<style>@page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{font-family:system-ui,"맑은 고딕",sans-serif;margin:0;padding:16px;background:#f8fafc;color:#0f172a}
.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:190mm;margin:0 auto 12px;padding:10px 14px;background:#fff;border:1px solid #cbd5e1;border-radius:10px}
.bar h1{margin:0;font-size:18px}.bar button{font:800 16px system-ui;padding:8px 18px;border-radius:8px;border:0;background:#1e3a8a;color:#fff;cursor:pointer}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8mm;max-width:190mm;margin:0 auto}
.card{border:3px solid #1e293b;border-radius:12px;padding:8mm 6mm;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4mm;break-inside:avoid}
.badge{color:#fff;font-size:28pt;font-weight:900;padding:3mm 10mm;border-radius:999px;letter-spacing:1px}
.qr{background:#fff;padding:3mm;border-radius:8px;border:1px solid #cbd5e1}.qr svg{display:block}
.desc{margin:0;font-size:11pt;line-height:1.45;color:#1e293b}.code{margin:0;font-family:monospace;font-size:9pt;color:#475569}
@media print{body{background:#fff;padding:0}.bar{display:none}}</style></head>
<body><div class="bar"><h1>${escape(storeName)} · 보관 구역 QR 라벨 (A·B·C·D)</h1><button type="button" onclick="window.print()">인쇄하기</button></div>
<div class="grid">${cards}</div></body></html>`;
}

/** 수동 발행과 첫 촬영 자동 발행이 함께 사용하는 30×45mm 세로 단축 양식. */
export function renderTagHtml(order, settings) {
  const tags = order.items.flatMap(item => Array.from({ length: item.quantity }, (_, piece) => ({ item, piece: piece + 1 })));
  const cells = tags.map(({ item, piece }, n) => {
    const details = [item.material ? `소재 ${item.material}` : "", item.color ? `색상 ${item.color}` : ""].filter(Boolean).join(" · ");
    return `<section class="t">
    <b class="receipt">${escape(order.number)}</b>
    <div class="qr">${qrSvg(tagQrPayload(order, item))}</div>
    <div class="customer">${escape(order.customerName)} 님</div>
    <div class="nm">${escape(item.name)}${item.quantity > 1 ? ` (${piece}/${item.quantity})` : ""}</div>
    ${details ? `<div class="s">${escape(details)}</div>` : ""}
    <div class="index">${n + 1}/${tags.length}</div>
  </section>`;
  }).join("");
  const printer = typeof settings.labelPrinter === "string" && settings.labelPrinter.trim() ? settings.labelPrinter.trim() : "자동 탐색";
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="label-printer" content="${escape(printer)}"><title>태그 ${escape(order.number)}</title>
<style>@page{size:30mm 45mm;margin:0}*{box-sizing:border-box}body{font-family:system-ui,sans-serif;background:#efebe3;margin:0;padding:20px;color:#000}
.w{display:flex;flex-wrap:wrap;gap:4mm}.t{width:30mm;height:45mm;min-height:45mm;background:white;border:1px dashed #888;padding:0.8mm 1mm;font-size:8pt;line-height:1.15;break-inside:avoid;break-after:page;page-break-after:always;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;text-align:center;writing-mode:horizontal-tb;overflow:hidden}
.t>*{max-width:100%;flex-shrink:0}.receipt{display:block;width:100%;font-family:monospace;font-size:7.5pt;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-0.2px}.qr{text-align:center;margin:0.4mm 0}.qr svg{display:block;margin:auto}.customer{width:100%;font-size:10pt;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:0.2mm}.nm{width:100%;font-size:7.5pt;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:0.4mm}.s{width:100%;font-size:6.8pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:0.2mm}.index{font-size:6.5pt;text-align:center;margin-top:0.2mm}.n{font-size:12px;margin-bottom:12px}
@media print{html,body{width:30mm;margin:0;background:white;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}.n{display:none}.w{display:block;width:30mm}.t{border:0;margin:0;transform:none}.t:last-child{break-after:auto;page-break-after:auto}}</style></head><body>
<div class="n">${escape(settings.storeName)} · ${escape(printer)} · 30×45mm 태그 문서 ${tags.length}매 · 문서 생성·저장용이며 장비 직접 출력은 하지 않습니다.</div><div class="w">${cells}</div>${settings.tagMode === "print-dialog" ? '<script>addEventListener("load",()=>window.print(),{once:true})</script>' : ""}</body></html>`;
}

export function tagDocument({ enabled, customerName, orderNumber, items }) {
  if (!enabled) throw new Error("매장 설정에서 30mm 세탁 태그를 사용함으로 변경해 주세요.");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>30mm 세탁 태그</title><style>
  @page{size:30mm 50mm;margin:1.5mm}*{box-sizing:border-box}body{margin:0;color:#000;font:9pt sans-serif}.tag{width:27mm;min-height:45mm;break-after:page;border:1px dashed #bbb;padding:2mm;overflow-wrap:anywhere}.tag b{display:block;font-size:13pt;margin-bottom:2mm}.tag p{margin:1.5mm 0}@media print{.tag{border:0}}</style></head><body>${items.flatMap((item, index) =>
    Array.from({ length: item.quantity }, (_, piece) => `<section class="tag"><b>K99</b><p>${escape(orderNumber)}</p><p>${escape(customerName)}</p><strong>${escape(item.name)}</strong><p>${index + 1}-${piece + 1}</p><p>${escape(item.material || "")} ${escape(item.color || "")}</p></section>`)
  ).join("")}</body></html>`;
}

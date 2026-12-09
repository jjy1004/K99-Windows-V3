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

/** A·B·C·D 구역 QR의 정사각형 모듈 행렬(Canvas/PNG 직접 렌더용). */
export function zoneQrMatrix(zone) {
  const { modules } = QRCode.create(zoneQrPayload(zone), { errorCorrectionLevel: "M" });
  const size = modules.size;
  const bits = [];
  for (let y = 0; y < size; y++) {
    let row = "";
    for (let x = 0; x < size; x++) row += modules.get(y, x) ? "1" : "0";
    bits.push(row);
  }
  return { size, rows: bits, payload: zoneQrPayload(zone) };
}

export const ZONE_QR_ITEMS = [
  { code: "A", title: "A구역", color: "#1d4ed8", bg: "#eff6ff" },
  { code: "B", title: "B구역", color: "#047857", bg: "#ecfdf5" },
  { code: "C", title: "C구역", color: "#b45309", bg: "#fffbeb" },
  { code: "D", title: "D구역", color: "#be123c", bg: "#fff1f2" },
];

/** 행거·선반 부착용 A·B·C·D 보관 구역 QR 라벨 시트(A4 1장, 4세트 = 총 16개, 절취선·직접 다운로드 포함). */
export function renderZoneQrSheetHtml(storeName = "K99 스마트 접수", sets = 4) {
  const setCount = Math.max(1, Math.min(4, Math.floor(Number(sets) || 4)));
  const matrices = Object.fromEntries(ZONE_QR_ITEMS.map(z => [z.code, zoneQrMatrix(z.code)]));
  const cards = Array.from({ length: setCount }, (_, setIdx) =>
    ZONE_QR_ITEMS.map(z => `<section class="card" data-zone="${z.code}" data-set="${setIdx + 1}" style="border-color:${z.color};background:${z.bg}">
    <div class="badge" style="background:${z.color}">${z.title}</div>
    <div class="qr">${qrSvg(zoneQrPayload(z.code), 31, `${z.title} 보관 구역 지정 QR 코드`)}</div>
    <div class="big-label" style="color:${z.color}">${z.title}</div>
    <p class="code">${escape(zoneQrPayload(z.code))}</p>
  </section>`).join("")
  ).join("");
  const inlineData = JSON.stringify({ storeName, setCount, zones: ZONE_QR_ITEMS, matrices }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>K99 보관 구역 QR 라벨 (A·B·C·D · A4 ${setCount}세트)</title>
<style>@page{size:A4 portrait;margin:7mm}*{box-sizing:border-box}body{font-family:system-ui,"맑은 고딕","Malgun Gothic",sans-serif;margin:0;padding:12px;background:#f8fafc;color:#0f172a}
.bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;max-width:196mm;margin:0 auto 10px;padding:10px 14px;background:#fff;border:2px solid #cbd5e1;border-radius:12px}
.bar h1{margin:0;font-size:17px;font-weight:900}.bar p{margin:3px 0 0;font-size:12.5px;color:#475569}
.actions{display:flex;flex-wrap:wrap;gap:8px}
.btn{font:800 14px system-ui,"맑은 고딕",sans-serif;padding:9px 14px;border-radius:9px;border:0;cursor:pointer;white-space:nowrap}
.btn-print{background:#1e3a8a;color:#fff}.btn-png{background:#047857;color:#fff}.btn-html{background:#334155;color:#fff}
.notice{display:none;max-width:196mm;margin:0 auto 10px;padding:9px 14px;border-radius:10px;background:#fef3c7;border:1.5px solid #d97706;color:#78350f;font-size:13px;font-weight:700}
.notice.show{display:block}
.sheet{width:196mm;margin:0 auto;background:#fff;padding:0}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:3.5mm;width:100%}
.card{height:67mm;border:2.2px dashed #1e293b;border-radius:8px;padding:3mm 2mm;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:space-between;break-inside:avoid;overflow:hidden}
.badge{color:#fff;font-size:15pt;font-weight:900;padding:1.2mm 5mm;border-radius:999px;letter-spacing:1px;line-height:1.1}
.qr{background:#fff;padding:1.4mm;border-radius:6px;border:1.5px solid #94a3b8;line-height:0}.qr svg{display:block;width:31mm;height:31mm}
.big-label{font-size:18pt;font-weight:900;letter-spacing:1px;line-height:1.05}
.code{margin:0;font-family:monospace;font-size:7pt;color:#475569;line-height:1}
@media print{html,body{background:#fff;padding:0;margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}.bar,.notice{display:none!important}.sheet{width:196mm;margin:0}}</style></head>
<body>
<div class="bar">
  <div>
    <h1>${escape(storeName)} · 보관 구역 QR 라벨 (A·B·C·D × ${setCount}세트 · 총 ${setCount * 4}개)</h1>
    <p>A4 1장에 A·B·C·D 구역이 총 ${setCount}쌍 배치되어 있습니다. 인쇄 후 점선을 따라 오려 행거에 붙여 주세요.</p>
  </div>
  <div class="actions">
    <button type="button" class="btn btn-print" id="btn-print">인쇄하기</button>
    <button type="button" class="btn btn-png" id="btn-png">PNG 이미지 저장</button>
    <button type="button" class="btn btn-html" id="btn-html">HTML 파일 저장</button>
  </div>
</div>
<div class="notice" id="print-notice">미리보기 창에서는 브라우저 보안 설정으로 인쇄 창이 차단될 수 있습니다. 키보드 Ctrl + P를 누르거나, 위의 [PNG 이미지 저장] / [HTML 파일 저장] 버튼으로 PC에 내려받아 인쇄해 주세요.</div>
<main class="sheet"><div class="grid">${cards}</div></main>
<script>(function(){
  var DATA = ${inlineData};
  var notice = document.getElementById("print-notice");
  function showNotice(msg){ if (!notice) return; if (msg) notice.textContent = msg; notice.classList.add("show"); }
  function triggerDownload(blob, filename){
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 10000);
  }
  function renderPngBlob(){
    return new Promise(function(resolve, reject){
      var W = 2480, H = 3508;
      var canvas = document.createElement("canvas");
      canvas.width = W; canvas.height = H;
      var ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas 미지원"));
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
      var marginX = 82, marginY = 82, gap = 42, cols = 4, rows = DATA.setCount;
      var cardW = Math.floor((W - marginX * 2 - gap * (cols - 1)) / cols);
      var cardH = Math.floor((H - marginY * 2 - gap * (4 - 1)) / 4);
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var z = DATA.zones[c];
          var m = DATA.matrices[z.code];
          var x = marginX + c * (cardW + gap);
          var y = marginY + r * (cardH + gap);
          ctx.fillStyle = z.bg;
          ctx.fillRect(x, y, cardW, cardH);
          ctx.save();
          ctx.strokeStyle = z.color; ctx.lineWidth = 6; ctx.setLineDash([18, 12]);
          ctx.strokeRect(x + 3, y + 3, cardW - 6, cardH - 6);
          ctx.restore();
          var badgeW = Math.floor(cardW * 0.62), badgeH = 92;
          var badgeX = x + Math.floor((cardW - badgeW) / 2), badgeY = y + 38;
          ctx.fillStyle = z.color;
          ctx.beginPath(); ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 46); ctx.fill();
          ctx.fillStyle = "#ffffff"; ctx.font = "900 56px 'Malgun Gothic', system-ui, sans-serif";
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(z.title, x + cardW / 2, badgeY + badgeH / 2 + 2);
          var qrBox = Math.floor(cardW * 0.72);
          var qrX = x + Math.floor((cardW - qrBox) / 2), qrY = badgeY + badgeH + 34;
          ctx.fillStyle = "#ffffff"; ctx.fillRect(qrX, qrY, qrBox, qrBox);
          ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 4; ctx.strokeRect(qrX, qrY, qrBox, qrBox);
          var pad = 28, inner = qrBox - pad * 2, cell = inner / m.size;
          ctx.fillStyle = "#000000";
          for (var my = 0; my < m.size; my++) {
            var rowStr = m.rows[my];
            for (var mx = 0; mx < m.size; mx++) {
              if (rowStr.charCodeAt(mx) === 49) {
                ctx.fillRect(qrX + pad + mx * cell, qrY + pad + my * cell, Math.ceil(cell), Math.ceil(cell));
              }
            }
          }
          ctx.fillStyle = z.color; ctx.font = "900 72px 'Malgun Gothic', system-ui, sans-serif";
          ctx.fillText(z.title, x + cardW / 2, qrY + qrBox + 78);
          ctx.fillStyle = "#475569"; ctx.font = "600 26px monospace";
          ctx.fillText(m.payload, x + cardW / 2, y + cardH - 36);
        }
      }
      canvas.toBlob(function(b){ b ? resolve(b) : reject(new Error("PNG 생성 실패")); }, "image/png");
    });
  }
  var pBtn = document.getElementById("btn-print");
  if (pBtn) pBtn.addEventListener("click", function(){
    var fired = false;
    var onBefore = function(){ fired = true; };
    window.addEventListener("beforeprint", onBefore, { once: true });
    try { window.print(); } catch (e) {}
    setTimeout(function(){ if (!fired) showNotice(); }, 400);
  });
  var pngBtn = document.getElementById("btn-png");
  if (pngBtn) pngBtn.addEventListener("click", function(){
    renderPngBlob().then(function(blob){
      triggerDownload(blob, "K99-보관구역-QR라벨-A4-" + DATA.setCount + "세트.png");
    }).catch(function(){ showNotice("PNG 저장에 실패했습니다. [HTML 파일 저장] 버튼을 이용해 주세요."); });
  });
  var htmlBtn = document.getElementById("btn-html");
  if (htmlBtn) htmlBtn.addEventListener("click", function(){
    var blob = new Blob(["<!doctype html>\\n" + document.documentElement.outerHTML], { type: "text/html;charset=utf-8" });
    triggerDownload(blob, "K99-보관구역-QR라벨-A4-" + DATA.setCount + "세트.html");
  });
})();</script></body></html>`;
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

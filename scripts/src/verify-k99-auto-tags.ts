import assert from "node:assert/strict";
import fs from "node:fs";
import jsQR from "jsqr";
import { renderTagHtml } from "../../lib/k99-core/tags.mjs";
const html = renderTagHtml({
  number: "검증-001", customerName: "검증고객", customerPhone: "010-0000-1234",
  items: [{ id: "item-a", name: "검증 셔츠", quantity: 1, material: "면", color: "흰색" }],
}, { storeName: "검증 매장" });
for (const value of ["고객 검증고객", "품목 검증 셔츠", "접수 검증-001", "소재 면", "색상 흰색", "width:30mm"]) assert.ok(html.includes(value), value);
assert.ok(!html.includes("폴리에스터"), "보관한 태그는 나중 촬영 정보로 변하지 않음");
const svg = html.match(/<svg[\s\S]*?<\/svg>/)![0];
const size = Number(svg.match(/viewBox="0 0 (\d+) /)![1]);
const scale = 6, width = size * scale;
const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
for (const square of svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
  const x = Number(square[1]) * scale, y = Number(square[2]) * scale;
  for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
    const offset = ((y + dy) * width + x + dx) * 4;
    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 0;
  }
}
const decoded = jsQR(pixels, width, width);
assert.ok(decoded, "독립 QR 디코더로 실제 QR 행렬 인식");
assert.deepEqual(JSON.parse(decoded.data), { receipt: "검증-001", item: "item-a" });
fs.mkdirSync(new URL("../../generated-artifacts/auto-tags/", import.meta.url), { recursive: true });
fs.writeFileSync(new URL("../../generated-artifacts/auto-tags/태그_30mm_검증.html", import.meta.url), html);
console.log("30mm 태그 필수 정보 6개·독립 QR 디코딩 검사 통과");

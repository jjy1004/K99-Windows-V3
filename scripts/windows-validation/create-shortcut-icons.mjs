// 아이콘 재제작 전용 도구. 앱 실행·Windows 빌드에는 도구나 글꼴 설치가 필요 없다.
// pnpm --dir generated-artifacts/icon-tools --ignore-workspace add fontkit @resvg/resvg-js
// 위 폴더에 NotoSansCJKkr-Bold.otf 및 해당 Sans/LICENSE를 OFL.txt로 준비한다.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "../..");
const tools = path.join(root, "generated-artifacts/icon-tools");
const require = createRequire(path.join(tools, "package.json"));
const fontkit = require("fontkit");
const { Resvg } = require("@resvg/resvg-js");
const font = fontkit.openSync(path.join(tools, "NotoSansCJKkr-Bold.otf"));
const run = font.layout("세탁박사");
if (run.glyphs.length !== 4 || run.glyphs.some(g => g.id === 0)) throw Error("한글 네 글자 윤곽선을 확인해 주세요.");
const size = 80, scale = size / font.unitsPerEm;
const width = run.positions.reduce((sum, p) => sum + p.xAdvance, 0) * scale;
let x = (512 - width) / 2;
const lettering = run.glyphs.map((g, i) => {
  const p = run.positions[i];
  const mark = `<path transform="translate(${(x + p.xOffset * scale).toFixed(4)} ${(464 - p.yOffset * scale).toFixed(4)}) scale(${scale} ${-scale})" d="${g.path.toSVG()}"/>`;
  x += p.xAdvance * scale;
  return mark;
}).join("");
const raw = fs.readFileSync(path.join(root, "scripts/windows-validation/shortcut-hanger.svg"), "utf8");
const hanger = raw.replace(/^.*?<svg[^>]*>/s, "").replace(/<\/svg>\s*$/, "");
if (/<(?:script|image|foreignObject|text)\b|(?:href|url)\s*[=(]/i.test(hanger)) throw Error("옷걸이 심벌은 외부 연결 없는 도형만 허용합니다.");
const art = `<g fill="none" transform="translate(28 -2) scale(.89)">${hanger}</g><g fill="#FFFFFF" aria-label="세탁박사">${lettering}</g>`;
const svg = (maskable = false) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" role="img" aria-labelledby="title"><title id="title">세탁박사</title><rect width="512" height="512" fill="#D61F2C"/>${maskable ? `<g transform="translate(71.68 71.68) scale(.72)">${art}</g>` : art}</svg>`;
const out = path.join(root, "artifacts/k99-v3/public/icons");
fs.mkdirSync(out, { recursive: true });
const render = (pixels, maskable = false) => new Resvg(svg(maskable), { fitTo: { mode: "width", value: pixels } }).render().asPng();
fs.writeFileSync(path.join(out, "setakbaksa.svg"), svg());
fs.writeFileSync(path.join(root, "artifacts/k99-v3/public/favicon.svg"), svg());
for (const n of [32, 180, 192, 512, 1024]) fs.writeFileSync(path.join(out, `setakbaksa-${n}.png`), render(n));
fs.writeFileSync(path.join(out, "setakbaksa-maskable-512.png"), render(512, true));
const sizes = [16, 24, 32, 48, 64, 128, 256], pngs = sizes.map(n => render(n));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((n, i) => {
  const at = 6 + i * 16;
  header[at] = n === 256 ? 0 : n; header[at + 1] = n === 256 ? 0 : n;
  header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(pngs[i].length, at + 8); header.writeUInt32LE(offset, at + 12);
  offset += pngs[i].length;
});
fs.writeFileSync(path.join(out, "setakbaksa.ico"), Buffer.concat([header, ...pngs]));
fs.copyFileSync(path.join(tools, "OFL.txt"), path.join(out, "NotoSansCJK-LICENSE.txt"));
console.log("생성 완료: 빨간 정사각형·옷걸이·한글 윤곽선 SVG, PNG 32~1024, 마스크 안전 아이콘, ICO 7종 크기");

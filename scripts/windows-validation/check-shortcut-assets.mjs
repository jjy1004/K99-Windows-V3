import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
const root = path.resolve(import.meta.dirname, "../.."), icons = path.join(root, "artifacts/k99-v3/public/icons");
let checks = 0;
function png(data) {
  assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
  assert.equal(data[24], 8); assert.equal(data[25], 6); assert.equal(data[28], 0);
  const chunks = [];
  for (let i = 8; i < data.length;) {
    const length = data.readUInt32BE(i), name = data.subarray(i + 4, i + 8).toString();
    if (name === "IDAT") chunks.push(data.subarray(i + 8, i + 8 + length));
    i += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks)), stride = width * 4, rgba = Buffer.alloc(stride * height);
  const paeth = (a, b, c) => { const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c); return x <= y && x <= z ? a : y <= z ? b : c; };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]; assert(filter <= 4);
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x, a = x >= 4 ? rgba[i - 4] : 0, b = y ? rgba[i - stride] : 0, c = x >= 4 && y ? rgba[i - stride - 4] : 0;
      rgba[i] = (raw[y * (stride + 1) + 1 + x] + [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter]) & 255;
    }
  }
  return { width, height, rgba };
}
function shape(data, size, maskable = false) {
  const p = png(data); assert.equal(p.width, size); assert.equal(p.height, size);
  for (const i of [0, size - 1, size * (size - 1), size * size - 1])
    assert.deepEqual([...p.rgba.subarray(i * 4, i * 4 + 4)], [214, 31, 44, 255]);
  let foreground = 0;
  for (let i = 0; i < size * size; i++) {
    const [r, g, b, a] = p.rgba.subarray(i * 4, i * 4 + 4);
    assert.equal(a, 255); assert(r >= 210, "검은색 채움이나 배경 변형이 없어야 합니다.");
    if (g > 80 && b > 80) {
      foreground++;
      if (maskable) assert(Math.hypot(i % size + .5 - size / 2, Math.floor(i / size) + .5 - size / 2) <= size * .4 + 1);
    }
  }
  assert(foreground > size * size * .02); checks++;
}
const svg = fs.readFileSync(path.join(icons, "setakbaksa.svg"), "utf8");
assert(svg.includes("<title id=\"title\">세탁박사</title>"));
assert.equal((svg.match(/<path transform=/g) ?? []).length, 4);
assert(!/<(?:text|script|image|foreignObject)\b|\brx=|\bhref=/i.test(svg));
assert.deepEqual(fs.readFileSync(path.join(icons, "setakbaksa.svg")), fs.readFileSync(path.join(root, "artifacts/k99-v3/public/favicon.svg"))); checks++;
for (const n of [32, 180, 192, 512, 1024]) shape(fs.readFileSync(path.join(icons, `setakbaksa-${n}.png`)), n);
shape(fs.readFileSync(path.join(icons, "setakbaksa-maskable-512.png")), 512, true);
const ico = fs.readFileSync(path.join(icons, "setakbaksa.ico")), sizes = [16, 24, 32, 48, 64, 128, 256];
assert.equal(ico.readUInt16LE(2), 1); assert.equal(ico.readUInt16LE(4), sizes.length);
let next = 6 + 16 * sizes.length;
sizes.forEach((n, i) => {
  const at = 6 + i * 16, start = ico.readUInt32LE(at + 12), length = ico.readUInt32LE(at + 8);
  assert.equal(ico[at] || 256, n); assert.equal(ico[at + 1] || 256, n);
  assert.equal(start, next); assert(start + length <= ico.length);
  shape(ico.subarray(start, start + length), n); next += length;
});
assert.equal(next, ico.length); checks++;
const manifest = JSON.parse(fs.readFileSync(path.join(root, "artifacts/k99-v3/public/manifest.webmanifest"), "utf8"));
assert.equal(manifest.short_name, "세탁박사");
for (const k of ["id", "start_url", "scope"]) assert.equal(manifest[k], "./");
for (const icon of manifest.icons) { const n = Number(icon.sizes.split("x")[0]); const p = png(fs.readFileSync(path.join(root, "artifacts/k99-v3/public", icon.src))); assert.equal(p.width, n); assert.equal(p.height, n); }
const html = fs.readFileSync(path.join(root, "artifacts/k99-v3/index.html"), "utf8");
for (const href of ["%BASE_URL%favicon.svg", "%BASE_URL%icons/setakbaksa-32.png", "%BASE_URL%icons/setakbaksa-180.png", "%BASE_URL%manifest.webmanifest"]) assert(html.includes(href)); checks++;
const ps = fs.readFileSync(path.join(root, "scripts/windows-validation/create-desktop-shortcut.ps1"), "utf8");
assert(!/\b(?:Remove-Item|Move-Item|Copy-Item|Set-Content|Out-File|Set-ExecutionPolicy|Invoke-Expression|Start-Process|Invoke-WebRequest|Invoke-RestMethod)\b/i.test(ps));
for (const s of ["$PSScriptRoot", "'DesktopDirectory'", "K99-V3-Verification.exe", "'세탁박사.ico'", "$old.TargetPath", "$old.Arguments", "$shortcut.TargetPath = $target", "$shortcut.WorkingDirectory = $folder", "$shortcut.IconLocation", "$shortcut.Save()", "'세탁박사-검정판.lnk'"])
  assert(ps.includes(s), s);
assert(ps.indexOf("$old.TargetPath") < ps.indexOf("$shortcut.Save()")); checks++;
console.log(JSON.stringify({통과:true,검사수:checks,한글윤곽선:4,ICO크기:sizes,PNG해상도:[32,180,192,512,1024],각진빨간배경:true,마스크안전영역:true,경로분리:true,실제윈도우바로가기실행검정:false}));

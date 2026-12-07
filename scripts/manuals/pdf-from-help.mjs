import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const out = path.resolve("generated-artifacts/education-renewal");
fs.mkdirSync(out, { recursive: true });
const manual = JSON.parse(fs.readFileSync("docs/manuals/pages.json"));
assert.equal(manual.pages.length, manual.pageCount);
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>K99 스마트 접수 V3 통합 교육용</title>
<style>@page{size:A4 landscape;margin:0}body{margin:0}section{width:297mm;height:210mm;break-after:page;overflow:hidden}section:last-child{break-after:auto}img{display:block;width:100%;height:100%;object-fit:contain}</style>
${manual.pages.map(p => `<section><img src="file://${path.resolve("artifacts/k99-v3/public/help", p.file)}"></section>`).join("")}</html>`;
const input = path.join(out, "교육용.html"), target = path.join(out, "K99-V3-Education.pdf");
fs.writeFileSync(input, html);
let chrome = process.env.CHROME_BINARY;
if (!chrome) for (const name of ["chromium", "google-chrome", "google-chrome-stable"]) {
  try { chrome = execFileSync("which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); break; } catch {}
}
assert.ok(chrome, "PDF 생성용 Chrome을 찾지 못했습니다.");
execFileSync(chrome, ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--no-pdf-header-footer",
  "--user-data-dir=" + path.join(out, "pdf-browser"), "--print-to-pdf=" + target, "file://" + input],
{ stdio: ["ignore", "ignore", "pipe"], timeout: 120000 });
const pdf = fs.readFileSync(target, "latin1");
const pages = (pdf.match(/\/Type\s*\/Page\b/g) || []).length;
const images = (pdf.match(/\/Subtype\s*\/Image\b/g) || []).length;
assert.equal(pages, manual.pageCount);
assert.ok(images >= manual.pageCount, "PDF에 PNG 이미지가 빠졌습니다.");
console.log(JSON.stringify({ pdfPages: pages, sourceImages: manual.pageCount, embeddedImages: images, bytes: fs.statSync(target).size }));
// 내려받기 파일은 생성물 폴더에 보관하고, 앱에는 같은 바이트의 사본을 배치한다.
const downloads = path.resolve("artifacts/k99-v3/public/manuals");
fs.mkdirSync(downloads, { recursive: true });
const pc = manual.pages.filter(p => p.group === "PC 실행");
assert.equal(pc.length, 3, "PC 설치·실행 안내 세 장을 빠짐없이 포함해야 합니다.");
const esc = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const imagePages = list => list.map(p => `<section><img src="file://${path.resolve("artifacts/k99-v3/public/help", p.file)}"></section>`).join("");
const contents = `<section class="toc"><h1>전체 매뉴얼 목차</h1><p>K99 스마트 접수 V3 · 도움말 표시 순서</p><ol>${manual.pages.map((p, i) => `<li><a href="#manual-${i}">${esc(p.title.replace(/^(?:\d+_)+/, "").replaceAll("_", " "))}</a><b>${i + 2}</b></li>`).join("")}</ol></section>`;
for (const item of [
  { name: "K99-V3-PC-Guide", app: "K99-PC-Guide", count: 3, body: imagePages(pc) },
  { name: "K99-V3-Education-Complete", app: "K99-Education-Complete", count: manual.pageCount + 1, body: contents + manual.pages.map((p, i) => `<section id="manual-${i}"><img src="file://${path.resolve("artifacts/k99-v3/public/help", p.file)}"></section>`).join("") },
]) {
  const htmlFile = path.join(out, item.name + ".html"), pdfFile = path.join(out, item.name + ".pdf");
  fs.writeFileSync(htmlFile, `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${item.name}</title><style>
    @font-face{font-family:K99;src:url("file://${path.resolve("docs/manuals/fonts/Regular.ttf")}")}*{box-sizing:border-box}
    @page{size:A4 landscape;margin:0}body{margin:0;font-family:K99,sans-serif;color:#102e52}
    section{width:297mm;height:210mm;break-after:page;overflow:hidden}section:last-child{break-after:auto}
    img{display:block;width:100%;height:100%;object-fit:contain}
    .toc{padding:10mm 14mm}.toc h1{font-size:24pt;margin:0 0 2mm}.toc p{font-size:14pt;margin:0 0 5mm}
    ol{columns:2;column-gap:12mm;padding-left:8mm;margin:0}li{break-inside:avoid;font-size:13pt;line-height:1.45;padding:1mm 7mm 1mm 0;border-bottom:1px solid #d5dee8;position:relative}
    a{color:inherit;text-decoration:none}li b{position:absolute;right:0;top:1mm}
    </style>${item.body}</html>`);
  execFileSync(chrome, ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--no-pdf-header-footer",
    "--user-data-dir=" + path.join(out, "pdf-browser"), "--print-to-pdf=" + pdfFile, "file://" + htmlFile],
  { stdio: ["ignore", "ignore", "pipe"], timeout: 120000 });
  const bytes = fs.readFileSync(pdfFile);
  assert.equal((bytes.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length, item.count);
  fs.copyFileSync(pdfFile, path.join(downloads, item.app + ".pdf"));
  console.log(JSON.stringify({ manual: item.name, pages: item.count, bytes: bytes.length }));
}

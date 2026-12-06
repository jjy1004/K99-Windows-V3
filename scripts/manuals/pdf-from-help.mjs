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

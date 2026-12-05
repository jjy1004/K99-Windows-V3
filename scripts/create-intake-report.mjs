import fs from "node:fs";
const dir = "generated-artifacts/intake";
const esc = value => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const inline = value => esc(value).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
const source = fs.readFileSync("docs/V3-접수흐름-복원-확인결과.md", "utf8");
let table = false;
let body = "";
for (const line of source.split("\n")) {
  if (line.startsWith("|")) {
    if (/^\|[\s|:-]+\|$/.test(line)) continue;
    if (!table) { body += "<table>"; table = true; }
    body += `<tr>${line.slice(1, -1).split("|").map(v => `<td>${inline(v.trim())}</td>`).join("")}</tr>`;
    continue;
  }
  if (table) { body += "</table>"; table = false; }
  if (/^###? /.test(line)) {
    const n = line.startsWith("##") ? 2 : 1;
    body += `<h${n}>${inline(line.replace(/^#+ /, ""))}</h${n}>`;
  } else if (line.startsWith("- ")) body += `<p class="bullet">• ${inline(line.slice(2))}</p>`;
  else if (line.trim()) body += `<p>${inline(line)}</p>`;
}
if (table) body += "</table>";
const figures = [
  ["intake-filled.jpg", "접수 화면: 합성 품목·수량·일반/프리미엄 소계"],
  ["customer-display.jpg", "고객 전용 창: 내부 고객 개인정보 없이 품목과 금액 표시"],
  ["customer-display-cleared.jpg", "새 접수 시작 후 이전 품목 제거"],
  ["video-error.jpg", "합성 영상 주소 실패 안내와 원문 링크"],
].map(([file, label]) => `<figure><figcaption>${label}</figcaption><img alt="${label}" src="data:image/jpeg;base64,${fs.readFileSync(`${dir}/${file}`).toString("base64")}"></figure>`).join("");
fs.writeFileSync(`${dir}/V3-접수흐름-복원-보고서.html`, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>V3 접수 흐름 복원 확인 보고서</title><style>
body{margin:0;background:#f3f1eb;color:#202b3e;font-family:system-ui,sans-serif;font-size:15px;line-height:1.75}main{max-width:1080px;margin:auto;padding:36px 24px 70px}h1{font-size:30px}h2{margin-top:38px;border-bottom:2px solid #296255;padding-bottom:8px}p{margin:9px 0}.bullet{padding-left:16px}code{background:#e7e5df;padding:2px 4px;border-radius:3px;overflow-wrap:anywhere;font-size:12px}table{border-collapse:collapse;width:100%;background:#fff;font-size:14px;margin:18px 0}td{border:1px solid #d5d9d7;padding:9px 12px;vertical-align:top}tr:first-child{background:#e5ede7;font-weight:700}figure{margin:26px 0;background:white;border:1px solid #d5d9d7;padding:12px}img{width:100%;display:block}figcaption{font-weight:700;margin-bottom:10px}@media print{body{background:white}main{padding:0}figure{break-inside:avoid}}</style></head><body><main>${body}<h2>화면 캡처</h2>${figures}</main></body></html>`);
console.log("한국어 확인 보고서와 화면 캡처 묶음을 생성했습니다.");

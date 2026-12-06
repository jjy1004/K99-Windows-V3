import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { pages } from "./education-content.mjs";

const root = process.cwd(), out = path.resolve("generated-artifacts/education-renewal");
const help = path.resolve("artifacts/k99-v3/public/help"), docs = path.resolve("docs/manuals");
const hash = x => createHash("sha256").update(x).digest("hex");
const qr = createRequire(path.resolve("artifacts/k99-v3/package.json"))("qrcode");
for (const d of [out, docs, path.join(docs, "screens"), path.join(docs, "fonts")]) fs.mkdirSync(d, { recursive: true });
const source = {
  "settings/hw": "settings-manual/hw-screen.png", "settings/printer": "settings-manual/printer-screen.png",
  "settings/photos": "settings-manual/photos-screen.png", "settings/messages": "settings-manual/messages-screen.png",
  "settings/store": "settings-manual/store-screen.png", "settings/price": "settings-manual/price-screen.png",
  "settings/backup": "settings-manual/backup-screen.png", "message/sms": "message-manual/sms-screen.png",
  "message/kakao": "message-manual/kakao-screen.png", "message/receipt": "message-manual/receipt-screen.png",
  "photo/camera": "photo-manual/camera-screen.png", "photo/pedal": "photo-manual/pedal-screen.png",
  "photo/phone": "photo-manual/entry-screen.png", "photo/error": "photo-manual/error-screen.png",
  "ai-phone": "ai-phone-manual/current-mobile-login.png",
};
for (const [key, relative] of Object.entries(source)) {
  const target = path.join(docs, "screens", key.replaceAll("/", "-") + ".png");
  if (!fs.existsSync(target)) fs.copyFileSync(path.join("generated-artifacts", relative), target);
  source[key] = target;
}
for (const [key, name] of [["ai-voice", "01_ai_세탁처방_사용법.PNG"], ["ai-select", "02_ai_세탁처방_사용법.PNG"]]) {
  const target = path.join(docs, "screens", key + ".png");
  if (!fs.existsSync(target)) fs.copyFileSync(path.join(help, name), target);
  source[key] = target;
}
for (const f of ["Regular", "Bold"]) {
  const target = path.join(docs, "fonts", f + ".ttf");
  if (!fs.existsSync(target)) fs.copyFileSync(`generated-artifacts/settings-manual/font-${f}.ttf`, target);
}
const license = path.join(docs, "fonts", "OFL.txt");
if (!fs.existsSync(license)) {
  const r = await fetch("https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexsanskr/OFL.txt");
  if (!r.ok) throw Error("매뉴얼 글꼴의 공개 사용 고지문을 확인하지 못했습니다.");
  fs.writeFileSync(license, await r.text());
}
const original = path.join(out, "original-help");
if (!fs.existsSync(original)) fs.cpSync(help, original, { recursive: true });
const originalHashes = Object.fromEntries(fs.readdirSync(original).map(n => [n, hash(fs.readFileSync(path.join(original, n)))]));
const esc = x => String(x).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const rich = x => esc(x).replace(/「([^」]+)」/g, '<b class="key">$1</b>');
const data = file => "data:image/png;base64," + fs.readFileSync(file).toString("base64");
const installQr = await qr.toDataURL("https://play.google.com/store/apps/details?id=com.jacksoftw.webcam&hl=ko",
  { width: 520, margin: 3, errorCorrectionLevel: "M" });
const icon = kind => `<svg viewBox="0 0 160 110" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${
  kind === "plane" ? '<path d="M80 8v88M80 35l-55 32v13l55-13 55 13V67L80 35M80 84l-19 18m19-18 19 18"/>' :
  kind === "camera" ? '<path d="M22 33h34l9-18h31l10 18h32v64H22z"/><circle cx="80" cy="64" r="21"/>' :
  kind === "toggle" ? '<rect x="19" y="33" width="122" height="53" rx="26"/><circle cx="112" cy="60" r="17"/><path d="M30 60h30"/>' :
  kind === "wifi" ? '<path d="M20 38q60-49 120 0M42 60q38-31 76 0M63 82q17-14 34 0"/><circle cx="80" cy="101" r="2"/>' :
  kind === "usb" ? '<path d="M65 10h30v28H65zM80 38v43q0 20 30 20M70 10V0m20 10V0"/>' :
  kind === "contacts" ? '<circle cx="80" cy="34" r="21"/><path d="M39 98q0-38 41-38t41 38"/>' :
  kind === "kakao-friend" || kind === "message" ? '<path d="M20 20h120v64H65L40 104V84H20z"/><path d="M48 50h64"/>' :
  kind === "folder" ? '<path d="M16 26h48l13 16h68v58H16z"/><path d="M16 42h61"/>' :
  kind === "pedal" ? '<rect x="9" y="27" width="39" height="72" rx="7"/><rect x="61" y="11" width="39" height="88" rx="7"/><rect x="113" y="27" width="39" height="72" rx="7"/><path d="M25 42h7m45-15h7m44 15h7"/>' :
  kind === "phone" ? '<path d="M45 20h70M45 43h70M45 66h70M45 89h48"/>' :
  '<rect x="26" y="14" width="108" height="75" rx="8"/><path d="M64 102h32M80 89v13M57 44l19 16 29-28"/>'
}</g></svg>`;
const stepDevices = {
  qr: ["phone", "phone", "pc", "phone", "phone", "phone", "phone"],
  usb: ["phone", "phone", "both", "phone", "phone", "both", "pc"],
  wifi: ["phone", "both", "phone", "pc", "both", "pc", "pc"],
  "phone-link": ["pc", "pc", "pc", "phone", "phone", "phone", "pc"],
  contacts: ["pc", "pc", "both", "both", "phone", "phone", "phone"],
  "kakao-friend": ["phone", "phone", "phone", "phone", "phone", "pc", "pc"],
  "settings/photos": Array(7).fill("pc"), "message/sms": Array(7).fill("pc"),
  "photo/camera": Array(7).fill("pc"), "photo/pedal": Array(7).fill("pc"),
  "photo/phone": ["pc", "pc", "both", "phone", "phone", "phone", "pc"],
};
function phoneCard(p, step, index) {
  if (p.screen === "qr" && index === 0) return `<figure><img class="qr" src="${installQr}" alt="Iriun 설치 QR"></figure>`;
  const device = stepDevices[p.screen]?.[index];
  assert.ok(["phone", "pc", "both"].includes(device), "동작할 기기를 명시해야 합니다: " + p.screen);
  const pc = device !== "phone";
  const kind = /비행기/.test(step.title) ? "plane" : /와이파이|공유기/.test(step.title) ? "wifi"
    : /디버깅|허용|유지/.test(step.title) ? "toggle" : /페달/.test(step.title) ? "pedal"
    : /촬영|카메라|미리보기|화면 확인|Iriun|스캔/.test(step.title) ? "camera"
    : /폴더|파일|영상/.test(step.title) ? "folder" : /고객|친구|연락처|이름/.test(step.title) ? "contacts"
    : /문자|메시지|문구|대화|본문|보내/.test(step.title) ? "message" : pc ? "pc" : "phone";
  const label = device === "both" ? "PC와 휴대폰" : pc ? "PC에서" : "휴대폰에서";
  return `<figure class="${pc ? "pc" : "phone"}"><div class="device-title">${label}</div>${icon(kind)}
    <div class="device-button">${esc(step.title)}</div></figure>`;
}
function illustration(p) {
  if (source[p.screen]) return `<div class="screen"><img src="${data(source[p.screen])}" alt="${esc(p.title)}"></div><div class="source-label">${p.screen.startsWith("ai-") ? "제공된 AI 사용 화면" : "설명용 예시 화면"}</div>`;
  if (p.screen === "pc-zip") return `<div class="explorer"><h3>새 실행 폴더</h3><div>폴더　도움말이미지</div><div>폴더　교육용매뉴얼</div><div class="exe">K99-V3-Verification.exe<br><b>더블클릭</b></div></div><div class="smartscreen"><h3>Windows의 PC 보호</h3><p>출처를 확인한 K99 파일에서만 진행하세요.</p><b class="more">① 추가 정보</b><div class="run">② 실행</div></div><div class="source-label">Windows 실행·보호창 안내 도식</div>`;
  const stats = p.screen === "statistics";
  const rows = stats ? ["일별　｜　월별　｜　연간", "핵심 지표 · 세탁 금액 · 고객 · 점수", "전월·전년 비교 · 평균 단가 · 재방문", "상위 고객 · 이용 횟수 · 재방문 기간"]
    : p.screen === "price-table" ? ["세탁비 설정 수정", "품목 찾기 → 금액 칸 선택", "새 금액 입력", "저장 → 새 접수에서 확인"]
    : ["고객 이력 관리", "표준 엑셀 양식 다운로드", "엑셀/CSV 읽고 바로 저장", "가져오기 결과 확인"];
  return `<div class="mock-table"><h3>통합관리센터</h3>${rows.map((r, i) => `<div class="${i === 0 ? "selected" : ""}">${esc(r)}</div>`).join("")}</div><div class="source-label">화면 구성·버튼 순서 도식</div>`;
}
const regular = fs.readFileSync(path.join(docs, "fonts/Regular.ttf")).toString("base64");
const bold = fs.readFileSync(path.join(docs, "fonts/Bold.ttf")).toString("base64");
const style = `
@font-face{font-family:guide;src:url(data:font/ttf;base64,${regular});font-weight:400}
@font-face{font-family:guide;src:url(data:font/ttf;base64,${bold});font-weight:700}
*{box-sizing:border-box}html,body{margin:0;width:1754px;height:1240px;overflow:hidden}body{font-family:guide,sans-serif;color:#10233d;background:#fff}
header{height:152px;background:#092d62;color:#fff;padding:25px 48px}header p{font-size:20px;line-height:1.3;margin:0 0 4px;color:#ffe578}h1{font-size:44px;line-height:1.5;margin:0;font-weight:700;letter-spacing:-1px}
main{height:982px;padding:30px 45px;display:grid;grid-template-columns:710px 1fr;gap:36px}section{min-width:0}
.steps{display:flex;flex-direction:column;justify-content:center;gap:20px}.step{display:grid;grid-template-columns:64px minmax(0,1fr);gap:17px;align-items:start;min-width:0}.step>div{min-width:0;overflow-wrap:anywhere}.badge{background:#dd570d;color:#fff;border-radius:50%;width:60px;height:60px;display:grid;place-items:center;font-size:36px;font-weight:700}
h2{font-size:32px;line-height:1.3;margin:2px 0 8px}p{font-size:29px;line-height:1.5;margin:0}.key{color:#8c2706;background:#fff4b7;padding:1px 4px;border-bottom:3px solid #d84816}
.visual{display:flex;flex-direction:column;justify-content:center;gap:20px}.screen{background:#f2f5f8;border:4px solid #d45b23;border-radius:15px;padding:12px;overflow:hidden}.screen img{display:block;max-width:100%;max-height:780px;object-fit:contain;margin:auto}
.source-label{font-size:22px;color:#45556b;text-align:center}.seven main{display:block}.cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(2,448px);gap:22px}.card{border:2px solid #ced8e5;border-radius:16px;padding:15px;position:relative;background:#fafbfd}.card .badge{position:absolute;top:12px;left:12px;width:49px;height:49px;font-size:30px}.card h2{font-size:28px;min-height:72px;padding-left:52px;margin:0 0 10px}.card p{font-size:27px;line-height:1.4}.card figure{margin:0 auto 14px;height:145px;width:156px;border:4px solid #173c6a;border-radius:14px;padding:6px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;background:#fff}.card figure.pc{width:250px;border-radius:7px}.card figure svg{height:58px;width:90px;color:#1b659a}.device-title{font-size:17px;color:#3e4b5b}.device-button{font-size:19px;line-height:1.2;font-weight:700;border:3px solid #d74515;padding:5px;text-align:center}.card figure:has(.qr){border:0}.qr{height:145px;width:145px}
footer{height:106px;border-top:4px solid #092d62;padding:14px 45px;display:flex;gap:20px;align-items:center;background:#fff9e7}footer p{font-size:24px;line-height:1.4;flex:1}footer span{font-size:24px;white-space:nowrap;font-weight:700}
.explorer,.mock-table{border:3px solid #8ca0b7;border-radius:12px;padding:25px;background:#f7fafc;font-size:28px}.explorer h3,.mock-table h3{margin:0 0 18px;font-size:34px}.explorer div,.mock-table>div{padding:16px;border-bottom:1px solid #c9d3df}.explorer .exe{border:5px solid #d44715;background:#fff4b9;margin-top:12px;font-size:29px}.smartscreen{background:#0878d4;color:#fff;padding:25px;border-radius:10px;font-size:28px}.smartscreen h3{font-size:37px;margin:0 0 16px}.smartscreen p{font-size:25px;margin-bottom:16px}.more{display:inline-block;border:4px solid #fff274;padding:7px;font-size:30px}.run{float:right;background:#e9e9e9;color:#0b2852;padding:8px 35px;border:4px solid #ffdf47}.mock-table .selected{background:#dceafe;border:3px solid #d44715;font-weight:700}
`;
const chrome = spawn(process.env.CHROME_BINARY || "chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage",
  "--remote-debugging-port=0", "--user-data-dir=" + path.join(out, "browser"), "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let socket, serial = 0, loaded; const pending = new Map();
const watchdog = setTimeout(() => chrome.kill("SIGKILL"), 480000);
try {
  const endpoint = await new Promise((resolve, reject) => {
    let text = ""; chrome.on("error", reject); chrome.stderr.on("data", b => {
      text += b; const m = text.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (m) resolve(m[1]);
    });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = e => { const d = JSON.parse(e.data), p = pending.get(d.id); if (d.method === "Page.loadEventFired") loaded?.(); if (p) { pending.delete(d.id); d.error ? p.reject(Error(d.error.message)) : p.resolve(d.result); } };
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++serial; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
  const c = (m, p) => call(m, p, sessionId);
  await c("Page.enable"); await c("Runtime.enable");
  const navigate = async file => {
    let timer;
    const ready = new Promise((resolve, reject) => {
      loaded = () => { clearTimeout(timer); loaded = undefined; resolve(); };
      timer = setTimeout(() => { loaded = undefined; reject(Error("매뉴얼 페이지 로딩 시간 초과")); }, 30000);
    });
    await c("Page.navigate", { url: "file://" + file }); await ready;
  };
  await c("Emulation.setDeviceMetricsOverride", { width: 1754, height: 1240, deviceScaleFactor: 2, mobile: false });
  const records = [];
  for (const [index, p] of pages.entries()) {
    const body = p.kind === "seven" ? `<main><div class="cards">${p.steps.map((s, i) => `<article class="card"><div class="badge">${"ABCDEFG"[i]}</div><h2>${esc(s.title)}</h2>${phoneCard(p, s, i)}<p>${rich(s.body)}</p></article>`).join("")}</div></main>`
      : `<main><section class="steps">${p.steps.map((s, i) => `<article class="step"><div class="badge">${"①②③④⑤⑥⑦"[i]}</div><div><h2>${esc(s.title)}</h2><p>${rich(s.body)}</p></div></article>`).join("")}</section><section class="visual">${illustration(p)}</section></main>`;
    const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(p.title)}</title><style>${style}</style><body class="${p.kind}"><header><p>K99 스마트 접수 V3 · ${esc(p.group)}</p><h1>${esc(p.title)}</h1></header>${body}<footer><p>${esc(p.note || "화면의 고객·설정은 설명용 예시입니다. 필요한 버튼을 순서대로 눌러 보세요.")}</p><span>${index + 1} / ${pages.length}</span></footer></body></html>`;
    const htmlFile = path.join(out, `${String(index + 1).padStart(2, "0")}.html`);
    fs.writeFileSync(htmlFile, html);
    await navigate(htmlFile);
    await c("Runtime.evaluate", { expression: "document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))))", awaitPromise: true });
    const layout = await c("Runtime.evaluate", { expression: `JSON.stringify([...document.querySelectorAll(".step,.card,h1,footer p")].filter(e=>{const r=e.getBoundingClientRect(),limit=e.matches("h1")?document.querySelector("header").getBoundingClientRect().bottom:e.matches("footer p")?1240:document.querySelector("footer").getBoundingClientRect().top;const p=e.querySelector("p");return e.scrollWidth>e.clientWidth+8||r.bottom>limit+2||(e.matches(".card")&&p&&p.getBoundingClientRect().bottom>r.bottom-8);}).map(e=>e.className||e.tagName))`, returnByValue: true });
    assert.deepEqual(JSON.parse(layout.result.value), [], "글자 넘침: " + p.title);
    const image = await c("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const file = `${String(index + 1).padStart(2, "0")}_${p.title.replace(/·/g, "").replace(/\s+/g, "_")}.png`;
    fs.writeFileSync(path.join(out, file), Buffer.from(image.data, "base64"));
    records.push({ title: p.title, group: p.group, file, bytes: fs.statSync(path.join(out, file)).size });
    console.log("교육용 PNG 생성:", index + 1, p.title);
  }
  const pdfHtml = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>K99 스마트 접수 V3 통합 교육용 매뉴얼</title><style>@page{size:A4 landscape;margin:0}body{margin:0}section{width:297mm;height:210mm;break-after:page;overflow:hidden}section:last-child{break-after:auto}img{display:block;width:100%;height:100%;object-fit:contain}</style>${records.map(r => `<section><img src="file://${path.join(out, r.file)}"></section>`).join("")}</html>`;
  const pdfPage = path.join(out, "통합-교육용.html"); fs.writeFileSync(pdfPage, pdfHtml);
  await navigate(pdfPage);
  await c("Runtime.evaluate", { expression: "Promise.all([...document.images].map(i=>i.decode()))", awaitPromise: true });
  const pdf = await c("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false });
  const pdfFile = path.join(out, "K99-V3-Education.pdf"); fs.writeFileSync(pdfFile, Buffer.from(pdf.data, "base64"));
  const printedPages = (fs.readFileSync(pdfFile, "latin1").match(/\/Type\s*\/Page\b/g) || []).length;
  assert.equal(printedPages, records.length, "PDF 페이지 누락·빈 페이지 확인");
  for (const n of fs.readdirSync(help).filter(n => /\.png$/i.test(n))) fs.unlinkSync(path.join(help, n));
  for (const r of records) fs.copyFileSync(path.join(out, r.file), path.join(help, r.file));
  for (const [name, value] of Object.entries(originalHashes)) assert.equal(hash(fs.readFileSync(path.join(original, name))), value);
  const manifest = { pages: records, pageCount: records.length, pdf: path.relative(root, pdfFile), pdfPages: printedPages,
    width: 3508, height: 2480, noTableOfContents: true, originalFilesBackedUp: Object.keys(originalHashes).length,
    databaseOpened: false, actualDeviceConnection: false };
  fs.writeFileSync(path.join(out, "verification.json"), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(docs, "pages.json"), JSON.stringify({ pageCount: records.length, pages: records }, null, 2));
  console.log(JSON.stringify({ passed: true, pages: records.length, pdf: pdfFile, pdfBytes: fs.statSync(pdfFile).size }));
} finally {
  clearTimeout(watchdog); socket?.close(); chrome.kill("SIGTERM");
}

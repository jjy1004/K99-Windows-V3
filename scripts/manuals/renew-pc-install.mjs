import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";

// 설명서 파일만 다룬다. 업무 API·DB·Windows 매장 경로에는 접근하지 않는다.
const root = process.cwd();
const help = path.resolve("artifacts/k99-v3/public/help");
const out = path.resolve("generated-artifacts/pc-guide-renewal");
const manifestFile = path.resolve("docs/manuals/pages.json");
const currentManifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
const archivedManifest = path.join(out, "original", "pages.json");
const manifest = currentManifest.pages.filter(p => p.group === "PC 실행").length === 3
  ? JSON.parse(fs.readFileSync(archivedManifest, "utf8")) : currentManifest;
const oldInstall = manifest.pages.filter(p => p.group === "PC 실행");
assert.equal(oldInstall.length, 1, "기존 PC 실행 안내가 한 장일 때만 교체합니다.");
const old = oldInstall[0];
const hash = b => createHash("sha256").update(b).digest("hex");
const unchanged = manifest.pages.filter(p => p !== old);
const before = Object.fromEntries(unchanged.map(p => [p.file, hash(fs.readFileSync(path.join(help, p.file)))]));
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(out, "original"), { recursive: true });
if (!fs.existsSync(path.join(out, "original", old.file)))
  fs.copyFileSync(path.join(help, old.file), path.join(out, "original", old.file));
if (!fs.existsSync(archivedManifest)) fs.copyFileSync(manifestFile, archivedManifest);
const sources = [
  "attached_assets/슬라이드1_1796543958778.PNG",
  "attached_assets/슬라이드2_1796543958779.PNG",
  "attached_assets/슬라이드3_1796543958779.PNG",
];
const data = file => `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
const sourceData = sources.map(data);
const regular = fs.readFileSync("docs/manuals/fonts/Regular.ttf").toString("base64");
const bold = fs.readFileSync("docs/manuals/fonts/Bold.ttf").toString("base64");
const esc = x => String(x).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const W = 1754, H = 1240;
const downloadUrl = "https://github.com/jjy1004/K99-Windows-V3/releases/latest/download/K99-V3-Portable-win-x64-latest.zip";

function capture(source, box, width = 310, height = 288, overlay = "") {
  const [x, y, w, h] = box, scale = Math.min(width / w, height / h);
  return `<div class="capture" style="width:${width}px;height:${height}px">
    <div style="position:absolute;overflow:hidden;left:${(width-w*scale)/2}px;top:${(height-h*scale)/2}px;width:${w*scale}px;height:${h*scale}px">
    <div class="source" style="transform:scale(${scale});left:${-x*scale}px;top:${-y*scale}px">
      <img src="${sourceData[source]}" alt="제공된 Windows 화면 일부">
      ${overlay}
    </div></div></div>`;
}
function card(n, title, body, image) {
  return `<article class="card"><h2><span>${n}</span>${title}</h2><div class="card-body">${image}<p>${body}</p></div></article>`;
}
const blue = `<svg viewBox="0 0 1024 576"><circle cx="238" cy="220" r="14" fill="white" stroke="#0868e8" stroke-width="6"/><path d="M238 212v14m-6-6 6 6 6-6" fill="none" stroke="#0868e8" stroke-width="3"/></svg>`;
const bodies = [
  `<main class="grid">
    ${card(1, "ZIP 링크 누르기", `안내받은 주소 중<br><b>.zip으로 끝나는 링크</b>를 한 번 누르세요.`, capture(0, [26, 223, 172, 217]))}
    ${card(2, "다운로드가 끝날 때까지 기다리기", `<b class="blue">파란색 원이 꽉 차면</b><br>위쪽 다운로드 표시를 누르세요.`, capture(0, [214, 160, 178, 234], 310, 288, blue))}
    ${card(3, "받은 ZIP 파일 누르기", `<b>「완료」 표시</b>를 확인한 뒤<br>ZIP 파일 이름을 누르세요.`, capture(0, [486, 205, 264, 63]))}
    ${card(4, "「풀기」 누르기", `압축 프로그램의 <b>「풀기」</b><br>또는 Windows의<br><b>「모두 압축 풀기」</b>를 누르세요.`, capture(0, [646, 315, 88, 86]))}
   </main>`,
  `<main class="grid">
    ${card(5, "새 폴더에 압축 풀기", `기존 매장 자료 폴더와<br><b>다른 새 폴더</b>에 풀고<br><b>「확인」</b>을 누르세요.`, capture(1, [27, 383, 266, 73]))}
    ${card(6, "프로그램 더블클릭", `압축을 푼 폴더에서<br><b class="filename">K99-V3-Verification.exe</b>를<br>더블클릭하세요.`, capture(1, [389, 250, 355, 39]))}
    ${card(7, "보호창이 나오면 「추가 정보」", `파란색<br><b>「Windows의 PC 보호」</b> 창에서<br><b>「추가 정보」</b>를 누르세요.`, capture(1, [758, 144, 214, 196]))}
    ${card(8, "「실행」 누르기", `아래쪽에 생긴<br><b>「실행」</b>을 누르세요.<br>보호창이 없으면 바로 다음으로 가세요.`, capture(1, [758, 349, 214, 210]))}
   </main>`,
  `<main class="login">
    <section class="login-left">
      <article class="choice"><h2><span>9</span>회원인지 먼저 고르세요</h2>
        ${capture(2, [20, 143, 360, 111], 720, 224)}
        <div class="choices"><p><b>정회원</b><br>「회원 로그인」</p><p><b>비회원</b><br>「비회원 사용」</p></div>
      </article>
      <article class="login-action"><h2><span>10</span>정회원 로그인하기</h2>
        <p><b>휴대전화 번호 11자리</b> 입력<br>→ <b>비밀번호</b> 입력 → <b>Enter</b></p>
        <p class="password">초기 안내를 받은 회원: 영문 소문자 <b>k</b> + 휴대전화 뒤 4자리<br>비밀번호를 바꾸셨다면 변경한 비밀번호를 입력하세요.</p>
        <p class="guest">비회원은 「비회원 사용」을 누른 뒤<br>화면 안내에 따라 진행하세요.</p>
      </article>
    </section>
    <section class="result"><h2>접수 화면이 열리면 준비 끝!</h2>
      ${capture(2, [400, 149, 603, 331], 840, 462)}
      <div class="success">다음부터는 바탕화면의<br><b>「K99 스마트 접수 V3」</b>로 여세요.</div>
      <p class="small">바로가기 아이콘이 보이지 않으면 압축을 푼 폴더의<br>K99-V3-Verification.exe를 다시 여세요.</p>
    </section>
  </main>`,
];
const titles = ["PC 설치·실행 안내 · ZIP 내려받기", "PC 설치·실행 안내 · 압축 풀고 실행하기", "PC 설치·실행 안내 · 정회원·비회원 시작하기"];
const names = ["15_01_PC_설치·실행_안내_ZIP_내려받기.png", "15_02_PC_설치·실행_안내_압축_풀고_실행하기.png", "15_03_PC_설치·실행_안내_정회원·비회원_시작하기.png"];
const notes = [
  "내려받기가 끝난 다음 파일을 누르세요. ZIP 안에서 실행하지 말고 먼저 압축을 푸세요.",
  "보낸 곳을 확인한 K99 파일일 때만 「실행」을 누르세요. 기존 고객·접수·정액권·사진 폴더는 그대로 두세요.",
  "회원 안내는 제공된 자료 기준입니다. 스마트 접수 로그인과 AI 세탁처방 로그인을 구분해 주세요.",
];
const css = `
@font-face{font-family:guide;src:url(data:font/ttf;base64,${regular});font-weight:400}
@font-face{font-family:guide;src:url(data:font/ttf;base64,${bold});font-weight:700}
*{box-sizing:border-box}html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
body{font-family:guide,sans-serif;color:#112b4d;background:white}
header{height:158px;background:#092d62;color:#fff;padding:23px 45px}
header p{font-size:23px;color:#ffe79b;margin:0 0 8px}
h1{font-size:43px;line-height:1.3;margin:0;letter-spacing:-1px}
main{height:960px;padding:26px 38px}
.grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:22px}
.card{border:3px solid #b9cce0;border-radius:16px;padding:19px;background:#f8fbff;overflow:hidden}
h2{font-size:30px;line-height:1.4;margin:0 0 18px;display:flex;gap:12px;align-items:center}
h2 span{background:#d43d12;border-radius:50%;color:white;display:inline-grid;place-items:center;flex:0 0 49px;height:49px;font-size:31px}
.card-body{display:flex;align-items:center;gap:20px;height:290px}
p{font-size:30px;line-height:1.55;margin:0;word-break:keep-all}.card-body>p{flex:1;min-width:0}
b{font-weight:700;color:#8f2b0b;background:#fff0b8;padding:0 3px;box-decoration-break:clone}
.blue{color:#075bb9;background:#e0efff}.filename{font-size:26px;overflow-wrap:anywhere}
.capture{position:relative;overflow:hidden;flex-shrink:0;background:white;border-radius:9px;border:1px solid #d7e1ed}
.source{position:absolute;width:1024px;height:576px;transform-origin:top left}
.source>img,.source>svg{position:absolute;top:0;left:0;width:1024px;height:576px;max-width:none}
.source>svg{pointer-events:none}
footer{height:122px;border-top:4px solid #092d62;background:#fff8e2;padding:14px 40px;display:flex;gap:25px;align-items:center}
footer p{flex:1;font-size:25px;line-height:1.5}footer span{font-size:25px;font-weight:bold;white-space:nowrap}
.login{display:grid;grid-template-columns:760px 1fr;gap:35px;padding-top:30px}
.login-left{display:flex;flex-direction:column;gap:20px}.choice,.login-action{border:3px solid #b9cce0;border-radius:16px;padding:18px}
.choices{display:flex;gap:15px;margin-top:14px}.choices p{font-size:28px;flex:1;text-align:center;background:#eaf2fb;border-radius:8px;padding:7px}
.login-action>p{font-size:29px}.login-action .password{font-size:24px;line-height:1.5;margin-top:14px}
.login-action .guest{font-size:25px;line-height:1.45;border-top:2px solid #d7e1ed;padding-top:12px;margin-top:12px}
.result{padding-top:12px}.result>h2{font-size:34px;justify-content:center;margin-bottom:25px}
.success{background:#e0f3e9;color:#124d39;border-radius:14px;text-align:center;padding:26px;font-size:33px;line-height:1.7;margin-top:25px}
.success b{background:none;color:inherit}.small{font-size:23px;text-align:center;margin-top:20px;line-height:1.5}
.toc{display:grid;grid-template-columns:1fr 1fr;gap:34px;padding:24px 42px}
.toc ol{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:8px}
.toc li{display:grid;grid-template-columns:37px 1fr 38px;gap:8px;align-items:start;padding:5px 0;border-bottom:1px solid #dce5ed;font-size:26px;line-height:1.4}
.toc li strong{color:#0b4b8d}.toc li em{font-style:normal;font-weight:bold;text-align:right}
`;
const html = (title, body, footer, count) => `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style><body><header><p>K99 스마트 접수 V3 · 제공된 화면을 바탕으로 편집한 교육용 안내</p><h1>${esc(title)}</h1></header>${body}<footer><p>${footer}</p><span>${count}</span></footer></body></html>`;

const chrome = spawn(process.env.CHROME_BINARY || "chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage",
  "--remote-debugging-port=0", "--user-data-dir="+path.join(out,"browser"), "about:blank"], {stdio:["ignore","ignore","pipe"]});
let socket, serial=0, loaded;
const pending = new Map();
const watchdog = setTimeout(() => chrome.kill("SIGKILL"), 240000);
try {
  const endpoint = await new Promise((resolve,reject) => {
    let text=""; chrome.on("error",reject); chrome.stderr.on("data",b => {
      text+=b; const m=text.match(/DevTools listening on (ws:\/\/[^\s]+)/); if(m)resolve(m[1]);
    });
  });
  socket=new WebSocket(endpoint);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  socket.onmessage=e=>{const d=JSON.parse(e.data),p=pending.get(d.id);if(d.method==="Page.loadEventFired")loaded?.();if(p){pending.delete(d.id);d.error?p.reject(Error(d.error.message)):p.resolve(d.result);}};
  const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params,sessionId}));});
  const {targetId}=await call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await call("Target.attachToTarget",{targetId,flatten:true});
  const c=(m,p)=>call(m,p,sessionId);
  await c("Page.enable");await c("Runtime.enable");
  await c("Emulation.setDeviceMetricsOverride",{width:W,height:H,deviceScaleFactor:2,mobile:false});
  const navigate=async file=>{
    let timer;
    const ready=new Promise((resolve,reject)=>{loaded=()=>{clearTimeout(timer);loaded=undefined;resolve();};timer=setTimeout(()=>reject(Error("매뉴얼 로딩 시간 초과")),30000);});
    await c("Page.navigate",{url:"file://"+file});await ready;
    await c("Runtime.evaluate",{expression:"Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode())])",awaitPromise:true});
  };
  const render=async (filename,content)=>{
    const pageFile=path.join(out,filename+".html");fs.writeFileSync(pageFile,content);await navigate(pageFile);
    const check=await c("Runtime.evaluate",{expression:`JSON.stringify([...document.querySelectorAll("h1,h2,.card,.login-action,.choice,.result,.toc ol,footer")].filter(e=>{const r=e.getBoundingClientRect();return e.scrollHeight>e.clientHeight+5||e.scrollWidth>e.clientWidth+5||r.bottom>1240;}).map(e=>e.className||e.tagName))`,returnByValue:true});
    assert.deepEqual(JSON.parse(check.result.value),[],"문구가 잘리거나 페이지 밖으로 나갔습니다.");
    const shot=await c("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
    fs.writeFileSync(path.join(out,filename+".png"),Buffer.from(shot.data,"base64"));
  };
  const records=[];
  for(let i=0;i<3;i++){
    await render(`pc-guide-${i+1}`,html(titles[i],bodies[i],notes[i],`${i+1} / 3`));
    records.push({title:titles[i],group:"PC 실행",file:names[i],bytes:fs.statSync(path.join(out,`pc-guide-${i+1}.png`)).size});
  }
  const all = manifest.pages.flatMap(p=>p===old?records:[p]);
  assert.equal(all.length,30);
  const cleanTitle=t=>t.replace(/^(?:\d+_)+/,"").replaceAll("_"," ");
  const contents=all.map((p,i)=>`<li><strong>${i+1}</strong><span>${esc(cleanTitle(p.title))}</span><em>${i+2}</em></li>`);
  await render("contents",html("전체 목차 · 도움말 목록 순서",`<main class="toc"><ol>${contents.slice(0,15).join("")}</ol><ol>${contents.slice(15).join("")}</ol></main>`,"오른쪽 숫자는 통합 PDF의 페이지입니다. 도움말의 앞자리 파일 번호는 제목에서 표시하지 않습니다.","1 / 31"));
  const measuredToc=await c("Runtime.evaluate",{expression:"JSON.stringify([...document.querySelectorAll('.toc li')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};}))",returnByValue:true});
  const tocRects=JSON.parse(measuredToc.result.value);
  assert.equal(tocRects.length,all.length);
  async function pdf(target, images, toc=false){
    const file=path.join(out,target+".html");
    const links=toc?tocRects.map((r,i)=>`<a href="#p${i+2}" aria-label="${esc(all[i].title)}" style="position:absolute;left:${r.x/W*100}%;top:${r.y/H*100}%;width:${r.width/W*100}%;height:${r.height/H*100}%"> </a>`).join(""):"";
    fs.writeFileSync(file,`<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(target)}</title><style>@page{size:A4 landscape;margin:0}body{margin:0}section{position:relative;width:297mm;height:210mm;break-after:page;overflow:hidden}section:last-child{break-after:auto}img{width:100%;height:100%;object-fit:contain;display:block}.page-number{position:absolute;bottom:4mm;right:4mm;width:29mm;height:14mm;display:flex;align-items:center;justify-content:center;background:#fff8e2;color:#092d62;font:700 12pt sans-serif}</style>${images.map((im,i)=>`<section id="p${i+1}"><img src="${data(im)}">${toc&&i===0?links:""}<span class="page-number">${i+1} / ${images.length}</span>${!toc&&i===0?`<a aria-label="ZIP 바로 내려받기" href="${downloadUrl}" style="position:absolute;left:2%;top:14%;width:45%;height:30%"></a>`:""}</section>`).join("")}</html>`);
    await navigate(file);
    const printed=await c("Page.printToPDF",{printBackground:true,preferCSSPageSize:true,displayHeaderFooter:false});
    const bytes=Buffer.from(printed.data,"base64");
    assert.equal((bytes.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length,images.length,"PDF 페이지가 누락됐습니다.");
    fs.writeFileSync(path.join(out,target+".pdf"),bytes);
  }
  await pdf("K99-V3-PC-설치실행-안내",records.map((_,i)=>path.join(out,`pc-guide-${i+1}.png`)));
  await pdf("K99-V3-전체목차-리뉴얼-통합매뉴얼",[path.join(out,"contents.png"),...all.map(p=>records.includes(p)?path.join(out,`pc-guide-${records.indexOf(p)+1}.png`):path.join(help,p.file))],true);
  // 두 PDF가 완성된 뒤에만 승인된 설치 안내 한 장을 세 장으로 교체한다.
  for(const [name,digest]of Object.entries(before))assert.equal(hash(fs.readFileSync(path.join(help,name))),digest);
  for(let i=0;i<3;i++)fs.copyFileSync(path.join(out,`pc-guide-${i+1}.png`),path.join(help,names[i]));
  if(fs.existsSync(path.join(help,old.file)))fs.unlinkSync(path.join(help,old.file));
  fs.writeFileSync(manifestFile,JSON.stringify({pageCount:all.length,pages:all},null,2)+"\n");
  const report={helpPages:all.length,standalonePdfPages:3,integratedPdfPages:31,preservedImages:unchanged.length,
    preservedImageHashes:before,sourceImages:sources,sourceResolution:"1024×576 원본의 화면 일부를 사용하고 안내 글자는 새로 조판",
    pngResolution:"3508×2480",databaseOpened:false,appCodeChanged:false,githubPublished:false,githubPush:false,
    pdfs:["K99-V3-PC-설치실행-안내.pdf","K99-V3-전체목차-리뉴얼-통합매뉴얼.pdf"].map(file=>({file,bytes:fs.statSync(path.join(out,file)).size,sha256:hash(fs.readFileSync(path.join(out,file)))}))};
  fs.writeFileSync(path.join(out,"verification.json"),JSON.stringify(report,null,2));
  console.log(JSON.stringify({...report,preservedImageHashes:undefined},null,2));
}finally{clearTimeout(watchdog);socket?.close();chrome.kill("SIGTERM");}

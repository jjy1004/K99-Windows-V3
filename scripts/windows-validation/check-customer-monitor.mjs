import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const require = createRequire(path.resolve("artifacts/k99-v3/package.json"));
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir = "generated-artifacts/customer-monitor-check";
fs.mkdirSync(dir, { recursive: true });
await build({ entryPoints: ["artifacts/k99-v3/src/lib/customer-monitor.ts"], outfile: dir + "/logic.mjs", bundle: true, platform: "node", format: "esm" });
const { customerPriceItem, monitorVideo, isCurrentVideoEnd } = await import(pathToFileURL(path.resolve(dir, "logic.mjs")));
const catalog = [
  { id: "knit", name: "니트", category: "상의", price: 15000, premiumPrice: 24000 },
  { id: "sneaker", name: "운동화 일반 세탁", category: "운동화", price: 9000 },
  { id: "sneaker-premium", name: "운동화 프리미엄 세탁", category: "운동화", price: 18000 },
];
const general = { name: "니트", category: "상의", price: 15000, quantity: 2, amountClass: "general" };
const original = JSON.stringify({ catalog, general });
assert.deepEqual(customerPriceItem(general, catalog), { name: "니트", quantity: 2, amount: 30000, generalPrice: 15000, premiumExtra: 9000 });
assert.equal(customerPriceItem({ ...general, price: 24000, amountClass: "premium" }, catalog).premiumExtra, 9000);
assert.equal(customerPriceItem({ ...general, price: 17000 }, catalog).premiumExtra, 7000);
assert.equal(customerPriceItem({ ...general, name: "자유 품목", category: "자유 기재" }, catalog).premiumExtra, undefined);
for (const row of catalog.slice(1)) {
  const item = customerPriceItem({ ...row, quantity: 1, amountClass: row.id === "sneaker-premium" ? "premium" : "general" }, catalog);
  assert.equal(item.generalPrice, 9000);
  assert.equal(item.premiumExtra, 9000);
}
assert.equal(JSON.stringify({ catalog, general }), original);
const waitingVideo = { key: "waiting", label: "대기 홍보 영상", url: "/api/videos/files/5/5555555555555555.mp4" };
const video = { key: "laundry", label: "세탁 안내", url: "/api/videos/files/2/2222222222222222.mp4", playId: "첫 재생" };
const state = { ts: 1, seq: 1, storeName: "검증", mode: "video", items: [], general: 0, premium: 0, total: 0, waitingVideo, video };
assert.equal(monitorVideo(state, null), video);
assert.equal(monitorVideo(state, video.playId), waitingVideo);
assert.equal(monitorVideo({ ...state, mode: "idle" }, null), waitingVideo);
assert.equal(monitorVideo({ ...state, mode: "order" }, null), undefined);
assert.equal(monitorVideo({ ...state, mode: "program", program: { title: "계산기", url: "https://calculator.example.invalid/k99" } }, null), undefined);
assert.equal(isCurrentVideoEnd(state, video), true);
assert.equal(isCurrentVideoEnd({ ...state, mode: "order" }, video), false);
assert.equal(isCurrentVideoEnd({ ...state, video: { ...video, playId: "새 재생" } }, video), false);

// 지정 범위 밖 업무 핸들러의 원문이 바뀌지 않았는지 비교한다.
const ts = require("typescript");
const intakePath = "artifacts/k99-v3/src/pages/intake.tsx";
const prior = execFileSync("git", ["show", "HEAD:" + intakePath], { encoding: "utf8" });
const current = fs.readFileSync(intakePath, "utf8");
const functions = text => {
  const file = ts.createSourceFile(intakePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Map();
  const walk = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)))
      found.set(node.name.text, node.initializer.getText(file));
    if (ts.isFunctionDeclaration(node) && node.name) found.set(node.name.text, node.getText(file));
    ts.forEachChild(node, walk);
  };
  walk(file); return found;
};
const beforeFunctions = functions(prior), afterFunctions = functions(current);
const permitted = new Set(["Intake", "publish", "openDisplay", "playVideo", "showPriceGuide"]);
let protectedCount = 0;
for (const [name, body] of beforeFunctions) if (!permitted.has(name)) {
  assert.equal(afterFunctions.get(name), body, "업무 함수 원문 보존: " + name); protectedCount++;
}
console.log(`통과: 점당 차액·운동화 비교·미등록 가격·원본 불변·종료/대기/입력 우선순위·업무 함수 ${protectedCount}개 보존`);

// 모의 자료와 모의 영상 이벤트로 실제 접수·고객창 컴포넌트를 함께 검사한다.
// 고객/접수/설정 쓰기 요청은 전부 차단한다. 매장 원본 MP4는 사용하지 않는다.
const fixture = String.raw`
import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import IntakePage from "@/pages/intake";
import CustomerDisplay from "@/pages/customer-display";
import {VideoLibraryButton} from "@/components/video-library-button";
import {Shell} from "@/components/shell";
const result=document.getElementById("result");
const el=(id,root=document)=>root.querySelector('[data-testid="'+id+'"]');
const until=async(fn)=>{for(let n=0;n<400;n++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error("대기 초과");};
const check=(ok,label)=>{if(!ok)throw Error(label)};
const keys=["pricing","laundry","dry","sneakers","waiting"], titles=["세탁 가격 안내","세탁 안내","드라이세탁 안내","프리미엄 운동화","대기 홍보 영상"];
const captured=[], writes=[], opens=[], resizes=[];
const OriginalChannel=window.BroadcastChannel;
let channelName;
window.BroadcastChannel=class extends OriginalChannel{
 constructor(name){super(name);if(name.startsWith("k99-customer-display-"))channelName=name;}
 postMessage(m){if(m.type==="state")captured.push(structuredClone(m.payload));super.postMessage(m);}
};
const popup={closed:false,location:{href:""},focus(){},screen:{availWidth:1920,availHeight:1080},resizeTo(w,h){resizes.push([w,h]);}};
window.open=(url,target,features)=>{opens.push({url,target,features});popup.closed=false;popup.location.href=String(url);return popup;};
const setAttr=Element.prototype.setAttribute;
Element.prototype.setAttribute=function(name,value){
 if(this.tagName==="VIDEO"&&name==="src")return setAttr.call(this,"data-test-src",value);
 if(this.tagName==="IFRAME"&&name==="src"&&String(value).startsWith("https://calculator.example.invalid/"))return setAttr.call(this,"data-program-src",value);
 return setAttr.call(this,name,value);
};
HTMLMediaElement.prototype.play=function(){return Promise.resolve();};
const originalFetch=window.fetch.bind(window);
let ws;
const catalog=${JSON.stringify(catalog)}.map(c=>({...c,icon:"shirt"}));
const library={local:true,root:"검증",revision:"검증",slots:keys.map((legacyKey,i)=>({number:i+1,legacyKey,title:titles[i],url:"/api/videos/files/"+(i+1)+"/"+String(i+1).repeat(16)+".mp4",source:"replacement"})),files:[],warnings:[]};
const nativeInput=async(id,value)=>{
 const node=el(id),proto=node.tagName==="SELECT"?HTMLSelectElement.prototype:HTMLInputElement.prototype;
 Object.getOwnPropertyDescriptor(proto,"value").set.call(node,value);
 node.dispatchEvent(new Event("input",{bubbles:true}));
 node.dispatchEvent(new Event("change",{bubbles:true}));
  await new Promise(r=>setTimeout(r,20));
};
async function main(){
 const response=await originalFetch("/api/workspace");if(!response.ok)throw Error("화면 기준 읽기 실패");
 ws=await response.json();ws.customers=[];ws.orders=[];ws.catalog=catalog;ws.settings.storeName="고객 모니터 검증";ws.settings.pricingUrl="https://calculator.example.invalid/k99";
 const before=JSON.stringify(ws);
 window.fetch=async(input,init)=>{
  const request=new Request(new URL(typeof input==="string"?input:input.url,location.href),init);
  const url=new URL(request.url);
  if(!["GET","HEAD"].includes(request.method)){writes.push(url.pathname);return Response.json({error:"검증 중 실제 쓰기 차단"},{status:409});}
  if(url.pathname.endsWith("/workspace"))return Response.json(ws);
  if(url.pathname.endsWith("/videos/library"))return Response.json(library);
  return originalFetch(input,init);
 };
 const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
 const staffRoot=createRoot(document.getElementById("staff"));
 history.replaceState(null,"","/");
 const staff=(withIntake=true)=>staffRoot.render(<QueryClientProvider client={qc}><Shell>{withIntake?<IntakePage/>:<p>다른 업무 화면 모의 검사</p>}</Shell></QueryClientProvider>);
 staff();
 await until(()=>el("button-video-laundry")&&channelName);
 history.replaceState(null,"","?channel="+encodeURIComponent(channelName));
 const customerRoot=createRoot(document.getElementById("customer"));
 customerRoot.render(<CustomerDisplay key={channelName}/>);
 const currentVideo=()=>el("video-player");
 const customer=()=>document.getElementById("customer");
 await until(()=>currentVideo()?.dataset.testSrc?.includes("/5/"));
 check(currentVideo().muted&&currentVideo().loop,"대기 영상 무음 반복");
 const rect=currentVideo().getBoundingClientRect();
 check(rect.width>innerWidth*.9&&rect.height>innerHeight*.65,"고객창 큰 영상 영역");
 const waitingElement=currentVideo();
 el("button-video-waiting").click();
 await until(()=>captured.at(-1)?.video?.key==="waiting");
 el("button-video-waiting").click();
 await new Promise(r=>setTimeout(r,20));
 check(currentVideo()===waitingElement&&currentVideo().loop&&currentVideo().muted,"대기 아이콘 재클릭해도 재생 중단·선택 해제 없음");
 currentVideo().dispatchEvent(new Event("ended"));
 check(currentVideo()===waitingElement&&currentVideo().loop,"대기 종료 이벤트도 반복 상태 유지");
 popup.closed=true;
 const openBefore=opens.length;
 el("button-open-display").click();
 await until(()=>el("customer-price-guide",customer()));
 check(opens.length>openBefore&&opens.at(-1).target==="k99-customer-display","고객 창 열기는 가격 안내 큰 창");
 check(resizes.at(-1)?.[0]===1920&&resizes.at(-1)?.[1]===1080,"고객창 현재 모니터 크기로 확대");
 el("button-video-waiting").click();await until(()=>currentVideo()?.dataset.testSrc?.includes("/5/"));
 el("button-eco-영상").click();
 await until(()=>el("button-library-video-1"));
 for(let n=1;n<=5;n++){
  el("button-library-video-"+n).click();
  await until(()=>currentVideo()?.dataset.testSrc?.includes("/"+n+"/"));
  check(document.querySelectorAll("video").length===1&&!document.getElementById("staff").querySelector("video"),"공통 목록의 직원용 작은 플레이어 제거");
 }
 document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
 await until(()=>!el("button-library-video-1"));
 currentVideo().muted=false;currentVideo().dispatchEvent(new Event("volumechange"));check(currentVideo().muted,"대기 무음 유지");
 el("button-video-laundry").click();
 await until(()=>currentVideo()?.dataset.testSrc?.includes("/2/"));
 check(!currentVideo().loop,"안내 영상 단회 재생");
 const oldVideo=captured.at(-1).video;
 currentVideo().dispatchEvent(new Event("ended"));
 await until(()=>currentVideo()?.dataset.testSrc?.includes("/5/")&&captured.at(-1)?.mode==="idle");
 check(currentVideo().muted&&currentVideo().loop,"종료 후 대기 홍보 복귀");
 el("button-video-laundry").click();await until(()=>currentVideo()?.dataset.testSrc?.includes("/2/"));
 el("button-open-picker").click();
 await until(()=>el("customer-price-guide",customer()));
 check(!currentVideo(),"품목 추가 시작 즉시 영상 해제");
 await until(()=>el("button-pick-knit"));el("button-pick-knit").click();
 await until(()=>el("button-pick-knit").getAttribute("aria-pressed")==="true");
 el("button-picker-save").click();
 await until(()=>el("text-premium-extra-0",customer())?.textContent==="+9,000원");
 check(customer().textContent.includes("15,000원"),"일반 가격 반영");
 check(!customer().textContent.includes("+24,000원"),"프리미엄 총액이 아닌 차액");
 el("button-video-laundry").click();await until(()=>currentVideo()?.dataset.testSrc?.includes("/2/"));
 currentVideo().dispatchEvent(new Event("ended"));
 await until(()=>currentVideo()?.dataset.testSrc?.includes("/5/"));
 check(!el("customer-price-guide",customer()),"기존 품목이 있어도 영상 종료 후 대기 유지");
 el("button-video-laundry").click();await until(()=>currentVideo()?.dataset.testSrc?.includes("/2/"));
 await nativeInput("input-free-name","시험 자유 품목");
 await until(()=>el("customer-price-guide",customer())&&customer().textContent.includes("시험 자유 품목"));
 check(customer().textContent.includes("확인 필요"),"자유 품목 미등록 차액을 만들지 않음");
 await nativeInput("input-free-price","12000");el("button-add-free").click();
 await until(()=>customer().textContent.includes("12,000원"));
 el("button-video-laundry").click();await until(()=>currentVideo()?.dataset.testSrc?.includes("/2/"));
 await nativeInput("select-shoe-kind","sneaker");await until(()=>el("customer-price-guide",customer()));
 el("button-add-shoe").click();
 await until(()=>customer().textContent.includes("운동화 일반 세탁")&&customer().querySelectorAll('[data-testid^="text-premium-extra-"]').length===3);
 const allRows=Array.from(document.querySelectorAll('[data-testid^="input-price-"]'));
 el("button-video-laundry").click();await until(()=>currentVideo()?.dataset.testSrc?.includes("/2/"));
 await nativeInput(allRows[0].dataset.testid,"17000");
 await until(()=>el("text-premium-extra-0",customer())?.textContent==="+7,000원");
 const late=new OriginalChannel(channelName);
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error("이전 종료 알림 처리 응답 없음")),3000);
  late.onmessage=e=>{if(e.data?.type==="state"){clearTimeout(timer);check(e.data.payload.mode==="order","이전 종료 뒤에도 가격 안내 상태 유지");resolve();}};
  late.postMessage({type:"ended",url:oldVideo.url,playId:oldVideo.playId});
  late.postMessage({type:"hello"});
 });
 late.close();
 check(!!el("customer-price-guide",customer()),"뒤늦은 종료 알림보다 가격 안내 우선");
 const guide=el("customer-price-guide",customer()).getBoundingClientRect(),voucher=el("voucher-promotion",customer()).getBoundingClientRect();
 check(guide.width>innerWidth*.95&&voucher.bottom<=innerHeight,"큰 가격 안내·정액권 잘림 없음");
 check(parseFloat(getComputedStyle(customer().querySelector("h1")).fontSize)>parseFloat(getComputedStyle(customer().querySelector(".customer-price-guide__sub")).fontSize),"첫 줄을 둘째 줄보다 크게 표시");
 check(voucher.top>el("list-display-items",customer()).getBoundingClientRect().top,"품목 아래 정액권 배치");
 check(writes.length===0&&JSON.stringify(ws)===before,"업무 쓰기·원본 변경 없음");
 check(captured.every(p=>p.items.every(i=>Object.keys(i).every(k=>["name","quantity","amount","generalPrice","premiumExtra"].includes(k)))),"고객 개인정보 전달 없음");
 el("button-eco-명품 세탁비 산정").click();
 await until(()=>el("customer-program-frame",customer()));
 check(el("customer-program-frame",customer()).dataset.programSrc===ws.settings.pricingUrl,"기존 계산기 주소만 고객창에 표시");
 check(opens.at(-1).url.includes("/customer-display")&&opens.at(-1).target==="k99-customer-display","계산기를 직원 외부 창이 아닌 고객창으로 열기");
 const frameRect=el("customer-program-frame",customer()).getBoundingClientRect();
 check(frameRect.width>innerWidth*.9&&frameRect.height>innerHeight*.65,"계산기 고객창 큰 영역");
 popup.closed=true;
 const priceOpenBefore=opens.length;
 await nativeInput(allRows[0].dataset.testid,"18000");
 await until(()=>el("text-premium-extra-0",customer())?.textContent==="+6,000원");
 check(opens.length>priceOpenBefore&&!el("customer-program-frame",customer()),"기존 품목 가격 입력 시 닫힌 창도 큰 가격 안내로 다시 열기");
 popup.closed=true;
 const freeOpenBefore=opens.length;
 await nativeInput("input-free-price","13000");
 await until(()=>opens.length>freeOpenBefore&&el("customer-price-guide",customer()));
 check(el("input-free-price").value==="13000"&&document.activeElement===el("input-free-price"),"자유 품목 가격 입력 값·직원 입력 포커스 유지");
 // 접수 외 화면의 공통 영상 목록도 큰 고객창으로 재생하며, 재진입하면 가격 안내를 이어받는다.
 staff(false);await until(()=>!el("button-open-picker"));
 el("button-eco-영상").click();await until(()=>el("button-library-video-2"));
 el("button-library-video-2").click();
 await new Promise(r=>setTimeout(r,20));
 history.replaceState(null,"","?channel="+encodeURIComponent(channelName));
 customerRoot.render(<CustomerDisplay key={channelName}/>);
 await until(()=>currentVideo()?.dataset.testSrc?.includes("/2/"));
 currentVideo().dispatchEvent(new Event("ended"));
 await until(()=>currentVideo()?.dataset.testSrc?.includes("/5/"));
 document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
 await until(()=>!el("button-library-video-1"));
 staff();await until(()=>el("button-open-picker")&&popup.location.href.includes(encodeURIComponent(channelName)));
 history.replaceState(null,"","?channel="+encodeURIComponent(channelName));
 customerRoot.render(<CustomerDisplay key={channelName}/>);
 await until(()=>currentVideo()?.dataset.testSrc?.includes("/5/"));
 el("button-open-picker").click();await until(()=>el("button-pick-knit"));
 el("button-pick-knit").click();await until(()=>el("button-pick-knit").getAttribute("aria-pressed")==="true");
 el("button-picker-save").click();await until(()=>el("text-premium-extra-0",customer())?.textContent==="+9,000원");
 check(writes.length===0&&JSON.stringify(ws)===before,"고객창 인계 후에도 업무 쓰기 없음");
 document.getElementById("staff").style.display="none";
 result.textContent="통과: 대기 재클릭 반복·고객창 가격 진입·계산기 큰 창·가격 입력 재열기·기존 영상/차액 유지 / 모의 자료·실제 Windows/외부 계산기 미검증";
 result.dataset.result="pass";
}
main().catch(e=>{result.textContent="실패: "+e.message;result.dataset.result="fail";console.error(e);});
`;
await build({
  stdin: { contents: fixture, resolveDir: path.resolve("artifacts/k99-v3"), loader: "tsx" },
  tsconfig: "artifacts/k99-v3/tsconfig.json", outfile: dir + "/test.js",
  bundle: true, platform: "browser", format: "esm", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"development"', "import.meta.env.BASE_URL": '"/"' },
});
fs.writeFileSync(dir + "/index.html", `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css?direct"><link rel="stylesheet" href="./test.css"><style>html,body{margin:0}#staff{position:fixed;inset:0;overflow:auto;opacity:0;pointer-events:none}#customer{position:fixed;inset:0;z-index:10}#result{position:fixed;bottom:0;left:0;right:0;z-index:999999;background:#d7ffde;color:#123019;font:700 12px sans-serif;padding:4px}body>[data-radix-popper-content-wrapper],body>[role=dialog],body>[data-state=open]{visibility:hidden}</style><div id="staff"></div><div id="customer"></div><div id="result">고객창 모의 표시·전환 검사 중</div><script type="module" src="./test.js"></script></html>`);
console.log("고객창 격리 확인 경로: /@fs/home/runner/workspace/" + dir + "/index.html");

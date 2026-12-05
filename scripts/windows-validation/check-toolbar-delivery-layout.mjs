import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
const{build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir=path.resolve("generated-artifacts/toolbar-delivery-layout-check");fs.mkdirSync(dir,{recursive:true});
await build({stdin:{resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx",contents:String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{Router,useLocation}from"wouter";import{memoryLocation}from"wouter/memory-location";
import{Shell}from"./src/components/shell";import DeliveryPage from"./src/pages/delivery";
import golden from"../../generated-artifacts/customer-common-note-check/golden.json";
const ws=structuredClone(golden),id="layout-check";
// 날짜와 자료는 메모리의 합성 표시용이며 DB를 만들거나 열지 않는다.
ws.orders=[{...ws.orders[0],id,customerName:"배치 검정",status:"ready",archivedAt:undefined,createdAt:new Date(Date.now()-3*86400000).toISOString(),readyAt:new Date(Date.now()-2*86400000).toISOString()}];
ws.orders.push({...ws.orders[0],id:"period-check",customerName:"기간 검정",createdAt:new Date(Date.now()-46*86400000).toISOString(),readyAt:new Date(Date.now()-45*86400000).toISOString()});
const calls=[];let folderCalls=0,confirmations=0;
window.confirm=()=>{confirmations++;return false;};
window.fetch=async(input,init)=>{
 const request=new Request(new URL(typeof input==="string"?input:input.url,location.href),init),url=new URL(request.url);calls.push([request.method,url.pathname]);
 if(request.method==="GET"&&url.pathname.endsWith("/workspace"))return Response.json(ws);
 if(request.method==="GET"&&url.pathname.endsWith("/auto-tags/pending"))return Response.json([]);
 if(request.method==="POST"&&url.pathname==="/api/orders/"+id+"/photo-folder"){folderCalls++;return Response.json({state:"local-required",message:"격리 검사: 실제 사진 폴더는 열지 않았습니다."});}
 throw Error("실제 데이터·출력·앱 접근 차단: "+request.method+" "+url.pathname);
};
const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}}),memory=memoryLocation({path:"/"});
function App(){const[loc]=useLocation();return <Shell>{loc==="/delivery"?<DeliveryPage/>:<h1 className="p-5 text-xl">접수 도구줄 격리 검정 · 실제 고객 자료 미사용</h1>}</Shell>;}
createRoot(document.getElementById("root")).render(<QueryClientProvider client={client}><Router hook={memory.hook}><App/></Router></QueryClientProvider>);
const el=id=>document.querySelector('[data-testid="'+id+'"]'),assert=(ok,msg)=>{if(!ok)throw Error(msg);},delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<1000;i++){if(fn())return;await delay(10);}throw Error("대기 초과");}
async function sizeCheck(){
 await until(()=>el("button-eco-명품 세탁비 계산")&&el("button-header-contacts-vcf"));
 await Promise.race([document.fonts.ready,delay(2500)]);
 const tools=["button-header-contacts-vcf","button-eco-명품 세탁비 계산","button-eco-AI 세탁 처방","button-eco-일기","button-band-shortcut","button-kakao-shortcut"];
 const boxes=tools.map(id=>{const r=el(id).getBoundingClientRect();return{id,width:r.width,height:r.height,top:r.top};});
 assert(boxes.every(r=>Math.abs(r.height-boxes[0].height)<.6),"6개 버튼 높이 일치: "+JSON.stringify(boxes));
 const three=boxes.slice(1,4);assert(three.every(r=>Math.abs(r.width-three[0].width)<.6),"중앙 3개 버튼 너비 일치");
 assert(!el("button-eco-AI 세탁 처방").textContent.includes("처방 열기"),"처방 열기 삭제");
 assert(el("button-eco-AI 세탁 처방").textContent==="AI 세탁 처방","AI 라벨만 표시");
 assert(!document.querySelector(".k99-intake-tools").textContent.includes("명품 세탁비 산정"),"계산 라벨 변경");
 return boxes;
}
async function run(){
 const first=await sizeCheck();window.layoutSizes=first;
 window.checkNarrow=sizeCheck;
 if(new URLSearchParams(location.search).get("preview")==="intake"){document.getElementById("result").textContent="접수 도구줄 미리보기 · 버튼 6개 높이, 중앙 3개 가로·세로 일치";return;}
 memory.navigate("/delivery");await until(()=>el("button-folder-"+id)&&el("button-deliver-"+id));
 const folder=el("button-folder-"+id),deliver=el("button-deliver-"+id),f=folder.getBoundingClientRect(),d=deliver.getBoundingClientRect(),row=el("delivery-actions-"+id);
 assert(Math.abs(f.top-d.top)<.6&&Math.abs(f.height-d.height)<.6&&f.left>=d.right,"출고완료 바로 오른쪽에 같은 줄 사진폴더");
 assert(folder.scrollWidth<=folder.clientWidth+1,"사진폴더 라벨 잘리지 않음");
 assert(deliver.scrollWidth<=deliver.clientWidth+1,"출고완료 라벨 잘리지 않음");
 assert(row.children.length===2&&!row.querySelector(".invisible"),"보이지 않는 안내 자리와 세로 빈칸 제거");
 if(new URLSearchParams(location.search).get("preview")==="delivery"){document.getElementById("result").textContent="완성 의류·출고 미리보기 · 출고완료 / 사진폴더 한 줄, 동작과 데이터 변경 없음";return;}
 folder.click();await until(()=>folderCalls===1&&!folder.disabled);
 deliver.click();assert(confirmations===1,"기존 출고 완료 확인창 유지");
 assert(!calls.some(([method,p])=>method!=="GET"&&!p.endsWith("/photo-folder")),"업무 쓰기·출력·연락처 추출 요청 없음");
 document.querySelector('[data-testid^="button-age-"]').click();await until(()=>el("button-folder-period-check"));
 const pf=el("button-folder-period-check"),pd=el("button-deliver-period-check"),pr=pf.getBoundingClientRect(),dr=pd.getBoundingClientRect();
 assert(Math.abs(pr.top-dr.top)<.6&&pr.left>=dr.right,"기간별 보관 팝업도 출고완료 옆 한 줄");
 assert(pf.scrollWidth<=pf.clientWidth+1&&pd.scrollWidth<=pd.clientWidth+1,"기간 팝업 버튼 라벨 잘리지 않음: "+JSON.stringify({folder:{width:pf.clientWidth,scroll:pf.scrollWidth,font:getComputedStyle(pf).fontSize,padding:getComputedStyle(pf).padding,icon:getComputedStyle(pf.querySelector("svg")).width},deliver:{width:pd.clientWidth,scroll:pd.scrollWidth,font:getComputedStyle(pd).fontSize}}));
 el("button-bucket-back").click();await until(()=>!el("button-folder-period-check"));
 memory.navigate("/");await until(()=>el("button-eco-명품 세탁비 계산"));
 document.getElementById("result").textContent="통과: 6개 같은 높이 / 중앙 3개 같은 크기 / 라벨 변경 / 사진폴더 한 줄·라벨 표시 / 기존 폴더 요청·출고 확인 유지 / DB·출고 쓰기·실제 폴더 열기 없음";
 window.layoutCheck={passed:true,buttons:first,actions:{folder:{x:f.x,y:f.y,w:f.width,h:f.height},deliver:{x:d.x,y:d.y,w:d.width,h:d.height}},folderCalls,confirmations};
}
run().catch(error=>{document.getElementById("result").textContent="실패: "+error.message;console.error(error);});
`},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><title>접수·출고 배치 격리 검정</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><p id="result" style="padding:10px;background:#fff3c4;font-weight:bold">격리 검사 중 · 모든 실제 DB·외부 앱 접근 차단</p><div id="root"></div><script type="module" src="./ui.js"></script></html>');
if(process.argv.includes("--browser")){
 const chrome=spawn("chromium",["--headless","--no-sandbox","--disable-dev-shm-usage","--remote-debugging-port=0","--user-data-dir="+path.join(dir,"chrome"),"about:blank"],{stdio:["ignore","ignore","pipe"]});let socket;let id=0;const pending=new Map();
 const timer=setTimeout(()=>{chrome.kill("SIGKILL");throw Error("배치 검사 제한 시간 초과");},30000);
 try{
  const endpoint=await new Promise((resolve,reject)=>{let text="";chrome.on("error",reject);chrome.stderr.on("data",chunk=>{text+=chunk;const m=text.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)resolve(m[1]);});});
  socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});socket.onmessage=e=>{const d=JSON.parse(e.data),h=pending.get(d.id);if(h){pending.delete(d.id);d.error?h.reject(Error(d.error.message)):h.resolve(d.result);}};
  const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params,sessionId}));});
  const{targetId}=await call("Target.createTarget",{url:"about:blank"}),{sessionId}=await call("Target.attachToTarget",{targetId,flatten:true});await call("Page.enable",{},sessionId);
  await call("Emulation.setDeviceMetricsOverride",{width:1500,height:1100,deviceScaleFactor:1,mobile:false},sessionId);
  await call("Page.navigate",{url:"http://127.0.0.1:80/@fs"+dir+"/ui.html"},sessionId);
  const r=await call("Runtime.evaluate",{expression:'new Promise((resolve,reject)=>{const end=Date.now()+20000;function check(){if(window.layoutCheck?.passed)return resolve(window.layoutCheck);const t=document.getElementById("result")?.textContent;if(t?.startsWith("실패:"))return reject(Error(t));if(Date.now()>end)return reject(Error("대기 초과: "+t));setTimeout(check,25);}check();})',awaitPromise:true,returnByValue:true},sessionId);
  if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));console.log(JSON.stringify(r.result.value));
  await call("Emulation.setDeviceMetricsOverride",{width:900,height:1100,deviceScaleFactor:1,mobile:false},sessionId);
  const narrow=await call("Runtime.evaluate",{expression:"new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(window.checkNarrow()))))",awaitPromise:true,returnByValue:true},sessionId);
  if(narrow.exceptionDetails)throw Error(JSON.stringify(narrow.exceptionDetails));console.log("좁은 화면 버튼 크기 일치 통과");fs.writeFileSync(path.join(dir,"browser-result.json"),JSON.stringify({desktop:r.result.value,narrow:narrow.result.value},null,2));
 }finally{clearTimeout(timer);socket?.close();chrome.kill("SIGTERM");}
}

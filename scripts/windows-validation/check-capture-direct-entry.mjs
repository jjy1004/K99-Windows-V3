import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
const {build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir=path.resolve("generated-artifacts/capture-direct-entry-check");fs.mkdirSync(dir,{recursive:true});
await build({stdin:{resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx",contents:String.raw`
import React,{StrictMode,useState}from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{CaptureSetupDialog,CaptureStudio}from"./src/components/capture";
import golden from"../../generated-artifacts/customer-common-note-check/golden.json";
const ws=structuredClone(golden),base=ws.orders[0],item={...base.items[0],id:"direct-first",material:"울",color:"유색"},second={...item,id:"direct-selected",name:"선택 품목",material:"",color:""},order={...base,id:"direct-check",customerName:"촬영 직행 검정",items:[item,second]};
const calls=[],starts=[];let control;
window.fetch=async(input,init)=>{
 const req=new Request(new URL(typeof input==="string"?input:input.url,location.href),init),p=new URL(req.url).pathname;calls.push([req.method,p]);
 if(req.method==="GET"&&p==="/api/workspace")return Response.json(ws);
 if(req.method==="GET"&&p==="/api/capture-storage")return Response.json({ready:false,intakePath:"D:\\K99과천매장\\01_고객세탁사진",comparisonPath:"D:\\K99과천매장\\02_세탁전후사진",message:"격리 화면 검사 · 실제 저장 및 경로 접근 없음"});
 if(req.method==="GET")return Response.json([]);
 if(req.method==="POST"&&p==="/api/camera/iriun/ensure")return Response.json({state:"local-required",positioned:false,message:"격리 검사 · 실제 장치 실행 없음"});
 throw Error("업무 쓰기·장치 실행 차단: "+req.method+" "+p);
};
Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia:async()=>{throw new DOMException("격리 검사","NotFoundError");},enumerateDevices:async()=>[]}});
function App(){const[state,set]=useState({open:false,order,selectedItemId:"direct-selected",busy:false,defaultKind:"intake",visual:false}),[studio,setStudio]=useState(null);control=patch=>set(s=>({...s,...patch}));
 return <><CaptureSetupDialog {...state} footKey="F9" onOpenChange={open=>set(s=>({...s,open}))} onStart={target=>{starts.push(target);if(state.visual)setStudio(target);set(s=>({...s,open:false}));}}/>
 {studio&&<CaptureStudio order={order} initial={studio} footKey="F9" open onClose={()=>setStudio(null)}/>}</>;}
createRoot(document.getElementById("root")).render(<StrictMode><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}><App/></QueryClientProvider></StrictMode>);
const delay=ms=>new Promise(r=>setTimeout(r,ms)),check=(v,m)=>{if(!v)throw Error(m);},el=id=>document.querySelector('[data-testid="'+id+'"]');
async function until(fn){for(let n=0;n<600;n++){if(fn())return;await delay(10);}throw Error("화면 대기 초과");}
async function run(){
 await until(()=>control);control({open:true});await until(()=>starts.length===1);await delay(40);
 check(starts.length===1&&starts[0].itemId===second.id&&starts[0].material===""&&starts[0].color===""&&!starts[0].autoShoot&&starts[0].kind==="intake","선택 품목·공란 보존 및 한 번만 진입");
 check(!document.querySelector('[role="dialog"]'),"중간 팝업 없음");
 control({open:true,selectedItemId:"없는 품목",busy:true,defaultKind:"comparison"});await delay(40);check(starts.length===1,"처리 중 중복 진입 없음");
 control({busy:false});await until(()=>starts.length===2);check(starts[1].itemId===item.id&&starts[1].material==="울"&&starts[1].color==="유색"&&starts[1].kind==="comparison","첫 품목 대체·기존 값·완성 사진 구분 보존");
 control({open:true,order:{...order,items:[]}});await delay(60);check(starts.length===2&&!el("button-open-studio"),"빈 품목은 촬영하지 않고 중간창도 없음");
 control({open:true,order,selectedItemId:item.id,defaultKind:"intake",visual:true});await until(()=>document.querySelector(".k99-capture-studio"));
 await until(()=>document.body.textContent.includes("연결된 카메라를 찾지 못했습니다."));
 check(starts.length===3&&!document.body.textContent.includes("촬영 준비 ·")&&!el("button-open-studio"),"기존 두 번째 촬영창 즉시 진입");
 for(const id of["chip-material-울","chip-color-유색","button-next-item","button-shoot"])check(el(id),"기존 촬영 조작부 유지: "+id);
 check(el("chip-material-울").getAttribute("aria-pressed")==="true"&&el("chip-color-유색").getAttribute("aria-pressed")==="true","소재·색상 촬영창 승계");
 check(calls.every(([method,p])=>method==="GET"||p==="/api/camera/iriun/ensure"),"실제 저장·출력·접수 변경 요청 없음");
 window.checkNarrow=()=>!!document.querySelector(".k99-capture-studio")&&!el("button-open-studio");
 window.layoutCheck={passed:true,starts,calls,realDatabaseAccess:false,cameraHardwareAccess:false};
 document.getElementById("result").textContent="통과: 촬영 준비 없이 기존 촬영창 직행 · 선택 품목/기존 소재·색상/사진 구분 유지 · 중복 진입 차단 · 실제 DB·장치 접근 없음";
}
run().catch(e=>{document.getElementById("result").textContent="실패: "+e.message;console.error(e);});
`},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><title>촬영 직행 격리 검정</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><p id="result">격리 검사 중 · 실제 DB·장치 접근 없음</p><div id="root"></div><script type="module" src="./ui.js"></script></html>');
if(process.argv.includes("--browser")){
 const chrome=spawn("chromium",["--headless","--no-sandbox","--disable-dev-shm-usage","--remote-debugging-port=0","--user-data-dir="+path.join(dir,"chrome"),"about:blank"],{stdio:["ignore","ignore","pipe"]});
 let socket,id=0;const pending=new Map(),timer=setTimeout(()=>chrome.kill("SIGKILL"),30000);
 try{
  const endpoint=await new Promise((resolve,reject)=>{let text="";chrome.on("error",reject);chrome.stderr.on("data",chunk=>{text+=chunk;const m=text.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)resolve(m[1]);});});
  socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});socket.onmessage=e=>{const d=JSON.parse(e.data),p=pending.get(d.id);if(p){pending.delete(d.id);d.error?p.reject(Error(d.error.message)):p.resolve(d.result);}};
  const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params,sessionId}));});
  const{targetId}=await call("Target.createTarget",{url:"about:blank"}),{sessionId}=await call("Target.attachToTarget",{targetId,flatten:true});await call("Page.enable",{},sessionId);
  await call("Emulation.setDeviceMetricsOverride",{width:1500,height:1100,deviceScaleFactor:1,mobile:false},sessionId);
  await call("Page.navigate",{url:"http://127.0.0.1:80/@fs"+dir+"/ui.html"},sessionId);
  const r=await call("Runtime.evaluate",{expression:'new Promise((resolve,reject)=>{const end=Date.now()+20000;function check(){if(window.layoutCheck?.passed)return resolve(window.layoutCheck);const t=document.getElementById("result")?.textContent;if(t?.startsWith("실패:"))return reject(Error(t));if(Date.now()>end)return reject(Error("대기 초과: "+t));setTimeout(check,25);}check();})',awaitPromise:true,returnByValue:true},sessionId);
  assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));fs.writeFileSync(path.join(dir,"browser-result.json"),JSON.stringify(r.result.value,null,2));console.log(JSON.stringify(r.result.value));
 }finally{clearTimeout(timer);socket?.close();chrome.kill("SIGTERM");}
}

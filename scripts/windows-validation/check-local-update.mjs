import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync,spawn} from "node:child_process";
const require=createRequire(path.resolve("artifacts/api-server/package.json")),{build}=require("esbuild");
const dir=path.resolve("generated-artifacts/local-update-check");fs.mkdirSync(dir,{recursive:true});
await build({stdin:{resolveDir:process.cwd(),loader:"ts",contents:String.raw`
import fs from"node:fs";import path from"node:path";import assert from"node:assert/strict";import{createHash,randomUUID}from"node:crypto";import{EventEmitter}from"node:events";
import{zipSync}from"fflate";import{LocalUpdateService,UPDATE_CONNECTION_ERROR,validateUpdateFeed}from"./artifacts/api-server/src/lib/k99-local-update";
const dir=path.resolve("generated-artifacts/local-update-check",randomUUID());fs.mkdirSync(dir,{recursive:true});
const config=path.join(dir,"연결.json"),home=path.join(dir,"home");fs.mkdirSync(home);
const files=["고객.sqlite","접수.sqlite","정액권.sqlite","사진.jpg","기존프로그램.exe"].map(name=>path.join(home,name));
files.forEach(file=>fs.writeFileSync(file,"원본 보존 "+file));
const digest=()=>files.map(file=>createHash("sha256").update(fs.readFileSync(file)).digest("hex")).join("|"),before=digest();
const bytes=Buffer.from(zipSync({"K99-V3-Verification.exe":new TextEncoder().encode("합성 실행 파일")}));
const base={product:"K99-Smart-Laundry-V3",platform:"win-x64",buildId:"new-build",releasedAt:"2026-12-06T00:00:00Z",url:"https://updates.example.com/v3.zip",bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")};
let network=0,opened=0,completed=0;
const explorer=((exe,args,options)=>{assert.equal(exe,"explorer.exe");assert.equal(args[0],"/select,");assert.ok(args[1].startsWith(path.join(home,"Downloads","K99-업데이트")+path.sep));assert.equal(options.detached,true);assert.equal(options.windowsHide,false);const c=new EventEmitter();Object.assign(c,{unref:()=>opened++});queueMicrotask(()=>c.emit("spawn"));return c;}) as any;
const opts={buildId:"current-build",builtAt:"2026-12-05T00:00:00Z",configFile:config,platform:"win32",home,spawnProcess:explorer};
const fetcher=(feed=base,buffer=bytes)=>((async(url,options)=>{
 network++;assert.equal(options.redirect,"error");assert.ok(options.signal);
 if(String(url).endsWith(".json"))return Response.json(feed);
 return new Response(new ReadableStream({async start(controller){controller.enqueue(buffer.subarray(0,3));await new Promise(r=>setTimeout(r,15));controller.enqueue(buffer.subarray(3));controller.close();}}));
}) as any);
async function settled(service:LocalUpdateService){for(let i=0;i<1000;i++){const s=service.snapshot();if(s.state!=="running")return s;await new Promise(r=>setTimeout(r,5));}throw Error("제한 시간 초과");}
async function test(title:string,run:()=>unknown|Promise<unknown>){await run();assert.equal(digest(),before,"원본 파일 해시 보존");console.log("통과: "+title);completed++;}
try{
 await test("주소 미정은 최신·다운로드 완료로 표시하지 않으며 쓰기·네트워크 없음",async()=>{
  const service=new LocalUpdateService({...opts,fetcher:fetcher()});assert.equal(service.start().state,"running");const s=await settled(service);assert.equal(s.state,"unconfigured");assert.equal(network,0);assert.equal(s.steps.filter(x=>x.state==="done").length,0);assert.equal(fs.existsSync(path.join(home,"Downloads")),false);
 });
 fs.writeFileSync(config,JSON.stringify({feedUrl:"https://updates.example.com/latest.json"}));
 await test("동일 빌드는 최신 상태, 다운로드·폴더 생성 생략",async()=>{
  const service=new LocalUpdateService({...opts,fetcher:fetcher({...base,buildId:"current-build"})});service.start();const s=await settled(service);assert.equal(s.state,"current");assert.equal(s.message,"현재 최신 버전을 사용 중입니다.");assert.equal(fs.existsSync(path.join(home,"Downloads")),false);
 });
 await test("오래된 배포 정보는 이전 버전으로 내리지 않음",async()=>{
  const service=new LocalUpdateService({...opts,fetcher:fetcher({...base,releasedAt:"2026-12-04T00:00:00Z"})});service.start();assert.equal((await settled(service)).state,"current");
 });
 await test("네트워크 실패는 정해진 한글 안내, 앱 내부 예외 전파 없음",async()=>{
  const service=new LocalUpdateService({...opts,fetcher:(async()=>{throw Error("연결 차단");}) as any});service.start();const s=await settled(service);assert.equal(s.state,"error");assert.equal(s.message,UPDATE_CONNECTION_ERROR);
 });
 await test("1~4단계 진행·실제 바이트·SHA·파일 내용·탐색기 요청과 재클릭 멱등",async()=>{
  const service=new LocalUpdateService({...opts,fetcher:fetcher()}),sequence:number[]=[];
  const original=(service as any).stage.bind(service);(service as any).stage=(n:number,m:string)=>{sequence.push(n);return original(n,m);};
  service.start();service.start();const s=await settled(service);assert.equal(s.state,"ready");assert.equal(s.downloadedBytes,bytes.length);assert.equal(s.totalBytes,bytes.length);assert.equal(s.folderOpened,true);assert.deepEqual(fs.readFileSync(s.filePath!),bytes);assert.ok(s.steps.every(x=>x.state==="done"));assert.deepEqual(sequence,[1,2,3,4]);assert.equal(opened,1);
 });
 await test("해시 불일치는 적용 안내·탐색기 없이 새 부분 파일만 정리",async()=>{
  const service=new LocalUpdateService({...opts,fetcher:fetcher({...base,sha256:"0".repeat(64)})});service.start();const s=await settled(service);assert.equal(s.state,"error");assert.equal(s.filePath,undefined);assert.equal(opened,1);
  assert.ok(!fs.readdirSync(path.join(home,"Downloads","K99-업데이트"),{recursive:true}).some(x=>String(x).endsWith(".part")));
 });
 await test("V2·다른 플랫폼·출처·HTTP·과대 파일·잘못된 날짜 거절",()=>{
  for(const bad of[{...base,product:"V2"},{...base,platform:"win-arm64"},{...base,url:"https://other.example.com/v3.zip"},{...base,url:"http://updates.example.com/v3.zip"},{...base,bytes:1024**3},{...base,releasedAt:"날짜 없음"}])assert.throws(()=>validateUpdateFeed(bad,new URL("https://updates.example.com/latest.json")));
 });
 await test("웹 미리보기는 새 파일을 만들거나 탐색기를 실행하지 않음",async()=>{
  const service=new LocalUpdateService({...opts,platform:"linux",fetcher:fetcher()});service.start();assert.equal((await settled(service)).state,"local-required");assert.equal(opened,1);
 });
 await test("탐색기 오류에도 검증된 ZIP과 수동 경로 보존",async()=>{
  const reject=(()=>{const c=new EventEmitter();queueMicrotask(()=>c.emit("error",Error("격리 탐색기 오류")));return c;}) as any;
  const service=new LocalUpdateService({...opts,fetcher:fetcher(),spawnProcess:reject});service.start();const s=await settled(service);assert.equal(s.state,"ready");assert.equal(s.folderOpened,false);assert.deepEqual(fs.readFileSync(s.filePath!),bytes);
 });
 await test("연결 폴더를 통한 다른 저장 위치 쓰기 차단",async()=>{
  const other=path.join(dir,"linked-home");fs.mkdirSync(other);fs.symlinkSync(home,path.join(other,"Downloads"),"dir");
  const service=new LocalUpdateService({...opts,home:other,fetcher:fetcher()});service.start();const s=await settled(service);assert.equal(s.state,"error");assert.equal(s.filePath,undefined);assert.equal(opened,1);
 });
 const source=fs.readFileSync("artifacts/api-server/src/lib/k99-local-update.ts","utf8");assert.ok(!/from ["'].*(?:store|settings|database|sqlite|photo|k99-backups)["']/.test(source));console.log("총 "+completed+"개 격리 검사 통과 · 모든 보호 파일 해시 일치");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
`},outfile:path.join(dir,"check.mjs"),bundle:true,platform:"node",format:"esm",alias:{fflate:require.resolve("fflate")},banner:{js:'import{createRequire as testRequire}from"node:module";const require=testRequire(import.meta.url);'},logLevel:"silent"});
execFileSync(process.execPath,[path.join(dir,"check.mjs")],{stdio:"inherit"});
await build({stdin:{resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx",contents:String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{Router}from"wouter";import{memoryLocation}from"wouter/memory-location";
import{Shell}from"./src/components/shell";import golden from"../../generated-artifacts/customer-common-note-check/golden.json";
let mode="unconfigured",polls=0;const calls=[];
const titles=["최신 버전 정보 확인","새 업데이트 패키지 확인 및 다운로드 연결","기존 고객·접수·정산 DB 및 사진 폴더 안전 보호 확인","업데이트 준비·완료 안내"];
function progress(state,message,stage=1){return{state,message,currentBuild:"검정 빌드",downloadedBytes:0,steps:titles.map((title,i)=>({number:i+1,title,state:i+1<stage?"done":i+1===stage?"running":"waiting"}))};}
window.fetch=async(input,init)=>{const req=new Request(new URL(typeof input==="string"?input:input.url,location.href),init),p=new URL(req.url).pathname;calls.push([req.method,p]);
 if(req.method==="GET"&&p.endsWith("/workspace"))return Response.json(golden);
 if(req.method==="GET"&&p.endsWith("/auto-tags/pending"))return Response.json([]);
 if(req.method==="POST"&&p.endsWith("/local/update/start")){polls=0;if(mode==="api-failure")throw Error("격리 네트워크 실패");return Response.json(progress("running","최신 버전 정보 확인 중..."));}
 if(req.method==="GET"&&p.endsWith("/local/update/progress")){
  polls++;
  if(mode==="unconfigured"){const s=progress("unconfigured","업데이트 주소 연결이 필요합니다. 아직 최신 버전 여부를 확인하거나 파일을 다운로드하지 않았습니다.");s.steps[0].state="error";return Response.json(s);}
  if(mode==="current"){const s=progress("current","현재 최신 버전을 사용 중입니다.",4);s.steps.forEach(x=>x.state="done");return Response.json(s);}
  if(mode==="error")return Response.json(progress("error","지금은 업데이트 서버에 연결할 수 없습니다. 잠시 후 다시 눌러 주세요."));
  if(polls===1)return Response.json({...progress("running","새 업데이트 패키지 확인 및 다운로드 연결...",2),downloadedBytes:1048576,totalBytes:2097152});
  if(polls===2)return Response.json({...progress("running","새 전용 폴더와 무결성·기존 자료 보호 확인 중",3),downloadedBytes:2097152,totalBytes:2097152});
  const s={...progress("ready","업데이트 파일 준비가 완료되었습니다. 새 폴더에서 실행하는 단계가 남았습니다.",4),downloadedBytes:2097152,totalBytes:2097152,filePath:"C:\\Users\\검정\\Downloads\\K99-업데이트\\새폴더\\K99-V3-win-x64.zip",folderOpened:true};s.steps.forEach(x=>x.state="done");return Response.json(s);
 }
 throw Error("실제 데이터·장비 접근 차단: "+req.method+" "+p);
};
const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}}),memory=memoryLocation({path:"/"});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={qc}><Router hook={memory.hook}><Shell><h1 className="p-4 text-2xl">접수 화면 상단 격리 검정 · 실제 고객 데이터 미사용</h1></Shell></Router></QueryClientProvider>);
const el=id=>document.querySelector('[data-testid="'+id+'"]'),assert=(ok,msg)=>{if(!ok)throw Error(msg);},delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<1200;i++){if(fn())return;await delay(10);}throw Error("대기 초과");}
async function close(){el("button-close-update").click();await until(()=>!el("dialog-local-update"));}
async function run(){
 await until(()=>el("button-local-update")&&el("button-header-contacts-vcf"));
 const b=el("button-local-update").getBoundingClientRect(),nav=document.querySelector(".k99-mainnav-row").getBoundingClientRect();
 assert(b.bottom<=nav.top+1&&b.right<=innerWidth&&b.right>innerWidth*.7,"오른쪽 맨 위의 독립 줄, 기존 버튼 줄과 겹치지 않음");
 assert(document.querySelectorAll('[data-testid="button-header-contacts-vcf"]').length===1,"기존 연락처 버튼 중복 없음");
 if(new URLSearchParams(location.search).has("preview")){
  el("button-local-update").click();await until(()=>el("text-update-message")?.textContent.includes("주소 연결"));
  document.getElementById("result").textContent="연결 대기 화면 · 실제 DB·사진·외부 앱 접근 없음";return;
 }
 for(const test of["unconfigured","current","error","api-failure","ready"]){
  mode=test;el("button-local-update").click();await until(()=>el("dialog-local-update"));
  assert(el("dialog-local-update").querySelectorAll("ol[aria-label] li").length===4,"4단계 표시");
  if(test==="unconfigured"){await until(()=>el("text-update-message").textContent.includes("주소 연결"));assert(!el("text-update-file"),"주소 미정 다운로드 완료 표시 없음");assert(el("update-step-3").dataset.state==="waiting","안전 확인을 실행한 척하지 않음");}
  else if(test==="current")await until(()=>el("text-update-message").textContent==="현재 최신 버전을 사용 중입니다.");
  else if(test==="error"||test==="api-failure")await until(()=>el("text-update-message").textContent.includes("잠시 후 다시 눌러 주세요"));
  else{await until(()=>el("text-update-progress").textContent.includes("1 / 2 MB"));await until(()=>el("text-update-file"));assert(el("dialog-local-update").textContent.includes("새 폴더 실행은 아직"),"자동 적용 완료 허위 표시 없음");assert([...el("dialog-local-update").querySelectorAll("ol[aria-label] li")].every(x=>x.dataset.state==="done"),"완료 체크 표시");}
  await close();
 }
 memory.navigate("/settings");await until(()=>!el("button-local-update"));assert(el("button-header-contacts-vcf"),"다른 화면 연락처 버튼 보존");
 memory.navigate("/");await until(()=>el("button-local-update"));mode="unconfigured";el("button-local-update").click();await until(()=>el("text-update-message")?.textContent.includes("주소 연결"));
 assert(!calls.some(([method,p])=>method!=="GET"&&!p.endsWith("/local/update/start")),"업무 저장·출력·Google·연락처 추출 호출 없음");
 document.getElementById("result").textContent="통과: 실제 상단 셸 배치·연락처 유지 / 4단계 / 미연결·최신·서버/통신 실패·다운로드 진행·검증 완료 / 다른 화면 미표시 / 실제 데이터·외부 앱 접근 없음";
 window.updateCheck={passed:true,cases:5,rightTop:{right:b.right,bottom:b.bottom,navTop:nav.top}};
}
run().catch(error=>{document.getElementById("result").textContent="실패: "+error.message;console.error(error);});
`},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><title>업데이트 진행 격리 검정</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><p id="result" style="padding:10px;background:#fff3c4;font-weight:bold">격리 검사 중 · 실제 고객 DB·외부 앱 접근 차단</p><div id="root"></div><script type="module" src="./ui.js"></script></html>');
if(process.argv.includes("--browser")){
 const chrome=spawn("chromium",["--headless","--no-sandbox","--disable-dev-shm-usage","--remote-debugging-port=0","--user-data-dir="+path.join(dir,"chrome"),"about:blank"],{stdio:["ignore","ignore","pipe"]});let socket;const pending=new Map();let id=0;
 const timer=setTimeout(()=>{chrome.kill("SIGKILL");throw Error("업데이트 화면 검사 제한 시간 초과");},30000);
 try{
  const endpoint=await new Promise((resolve,reject)=>{let text="";chrome.on("error",reject);chrome.stderr.on("data",chunk=>{text+=chunk;const m=text.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)resolve(m[1]);});});
  socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});socket.onmessage=e=>{const d=JSON.parse(e.data),h=pending.get(d.id);if(h){pending.delete(d.id);d.error?h.reject(Error(d.error.message)):h.resolve(d.result);}};
  const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params,sessionId}));});
  const{targetId}=await call("Target.createTarget",{url:"about:blank"}),{sessionId}=await call("Target.attachToTarget",{targetId,flatten:true});await call("Page.enable",{},sessionId);
  await call("Emulation.setDeviceMetricsOverride",{width:1500,height:1100,deviceScaleFactor:1,mobile:false},sessionId);
  await call("Page.navigate",{url:"http://127.0.0.1:80/@fs"+dir+"/ui.html"},sessionId);
  const r=await call("Runtime.evaluate",{expression:'new Promise((resolve,reject)=>{const end=Date.now()+23000;function check(){if(window.updateCheck?.passed)return resolve(window.updateCheck);const t=document.getElementById("result")?.textContent;if(t?.startsWith("실패:"))return reject(Error(t));if(Date.now()>end)return reject(Error("대기 초과: "+t));setTimeout(check,25);}check();})',awaitPromise:true,returnByValue:true},sessionId);
  if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));console.log(JSON.stringify(r.result.value));fs.writeFileSync(path.join(dir,"browser-result.json"),JSON.stringify(r.result.value,null,2));
 }finally{clearTimeout(timer);socket?.close();chrome.kill("SIGTERM");}
}

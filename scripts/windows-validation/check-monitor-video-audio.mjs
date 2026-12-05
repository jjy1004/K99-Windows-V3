import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync, spawn} from "node:child_process";
const {build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir=path.resolve("generated-artifacts/monitor-video-audio-check");fs.mkdirSync(dir,{recursive:true});
await build({stdin:{resolveDir:process.cwd(),loader:"ts",contents:`
import assert from"node:assert/strict";
import{monitorVideoAudio,applyMonitorVideoAudio,monitorEmbedSource}from"./artifacts/k99-v3/src/lib/monitor-video-audio";
import{videoSource,classifyVideo}from"./artifacts/k99-v3/src/lib/customer-display";
const keys=["pricing","laundry","dry","sneakers","waiting"] as const;
for(const key of keys){
 const muted=key==="waiting";assert.deepEqual(monitorVideoAudio(key),{muted,volume:1});
 const fake={muted:!muted,defaultMuted:!muted,volume:0} as HTMLVideoElement;
 applyMonitorVideoAudio(fake,key);assert.equal(fake.muted,muted);assert.equal(fake.defaultMuted,muted);if(!muted)assert.equal(fake.volume,1);
 for(const url of["https://youtu.be/abcdefghijk?mute=1","https://player.vimeo.com/video/12345?muted=1&background=1&volume=0"]){
  const s={videos:{[key]:url}},before=JSON.stringify(s),source=videoSource(s as any,key),kind=classifyVideo(source.url!);
  assert.equal(source.muted,muted);assert.equal(source.volume,1);assert.equal(source.raw,url);assert.equal(kind.kind,"embed");
  const embedded=new URL(monitorEmbedSource(kind.src,key));assert.equal(embedded.searchParams.get("mute"),muted?"1":"0");assert.equal(embedded.searchParams.get("muted"),muted?"1":"0");
  if(embedded.hostname==="player.vimeo.com"){assert.equal(embedded.searchParams.get("background"),"0");assert.equal(embedded.searchParams.get("volume"),muted?"0":"1");}
  assert.equal(JSON.stringify(s),before);
 }
}
console.log("통과: 5개 슬롯·이전 무음/볼륨 0 보정·외부 영상 10종 정책·저장 원본 주소 보존");
`},outfile:path.join(dir,"check.mjs"),bundle:true,platform:"node",format:"esm",define:{"import.meta.env.BASE_URL":'"/"'},banner:{js:'import{createRequire as checkRequire}from"node:module";const require=checkRequire(import.meta.url);'},logLevel:"silent"});
execFileSync(process.execPath,[path.join(dir,"check.mjs")],{stdio:"inherit"});
await build({stdin:{resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx",contents:String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{getSaveSettingsUrl,getRefreshMonitorVideoLibraryUrl,getGetMonitorVideoLibraryUrl}from"@workspace/api-client-react";
import CustomerDisplay from"./src/pages/customer-display";import SettingsPage from"./src/pages/settings";
import{classifyVideo}from"./src/lib/customer-display";import{monitorEmbedSource}from"./src/lib/monitor-video-audio";
import golden from"../../generated-artifacts/customer-common-note-check/golden.json";
const keys=["pricing","laundry","dry","sneakers","waiting"],ws=structuredClone(golden),original=JSON.stringify(ws);
const library={local:true,revision:"격리검사",root:"C:\\가상영상",individualPath:"C:\\가상영상\\개별",promoPath:"C:\\가상영상",defaultGuidePath:"C:\\가상영상\\기본",warnings:[],files:[],slots:keys.map((key,i)=>({number:i+1,key,legacyKey:key,title:"검정 영상 "+(i+1),source:"default",url:"/api/videos/files/"+(i+1)+"/0000000000000001.mp4"}))};
let saved=0,refreshed=0,allowPlay=false,seq=0,commands=[];
const videoUrls=JSON.stringify(ws.settings.videos);
window.fetch=async(input,init)=>{
 const request=new Request(new URL(typeof input==="string"?input:input.url,location.href),init),url=new URL(request.url);
 if(request.method==="GET"&&url.pathname.endsWith("/workspace"))return Response.json(ws);
 if(request.method==="GET"&&url.pathname===getGetMonitorVideoLibraryUrl())return Response.json(library);
 if(request.method==="PUT"&&url.pathname===getSaveSettingsUrl()){
  const data=await request.json();if(JSON.stringify(data.videos)!==videoUrls)throw Error("저장 영상 원본 변경");
  ws.settings={...ws.settings,...data};saved++;return Response.json(ws.settings);
 }
 if(request.method==="POST"&&url.pathname===getRefreshMonitorVideoLibraryUrl()){refreshed++;return Response.json(library);}
 throw Error("실제 API 접근 차단: "+request.method+" "+url.pathname);
};
const nativeAttribute=Element.prototype.setAttribute;
Element.prototype.setAttribute=function(name,value){if((this instanceof HTMLMediaElement||this instanceof HTMLIFrameElement)&&name==="src"){this.dataset.testSrc=value;return;}return nativeAttribute.call(this,name,value);};
Object.defineProperty(HTMLMediaElement.prototype,"src",{configurable:true,get(){return this.dataset.testSrc??"";},set(value){this.dataset.testSrc=value;}});
Object.defineProperty(HTMLIFrameElement.prototype,"src",{configurable:true,get(){return this.dataset.testSrc??"";},set(value){this.dataset.testSrc=value;}});
Object.defineProperty(HTMLIFrameElement.prototype,"contentWindow",{configurable:true,get(){return{postMessage:(message,origin)=>commands.push({message:JSON.parse(message),origin})};}});
HTMLMediaElement.prototype.play=function(){if(!allowPlay)return Promise.reject(new DOMException("격리 자동 재생 차단","NotAllowedError"));queueMicrotask(()=>this.dispatchEvent(new Event("playing")));return Promise.resolve();};
HTMLMediaElement.prototype.pause=function(){};
history.replaceState(null,"","?section=videos&channel=k99-customer-display-audio-check");
const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("settings")).render(<QueryClientProvider client={qc}><SettingsPage/></QueryClientProvider>);
createRoot(document.getElementById("customer")).render(<CustomerDisplay/>);
const ch=new BroadcastChannel("k99-customer-display-audio-check");
const el=id=>document.querySelector('[data-testid="'+id+'"]'),assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const until=async fn=>{for(let i=0;i<700;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error("대기 시간 초과");};
async function show(key,url){ch.postMessage({type:"state",payload:{ts:Date.now(),seq:seq++,storeName:"영상 소리 격리 검정",mode:"video",items:[],general:0,premium:0,total:0,video:{key,label:"검정 영상",url,playId:"검정-"+seq}}});}
async function checkFiles(){
 for(let i=0;i<keys.length;i++){
  const key=keys[i],url=library.slots[i].url;allowPlay=false;await show(key,url);
  await until(()=>el("video-player")?.dataset.testSrc===url);
  const v=el("video-player");v.muted=key!=="waiting";v.defaultMuted=key!=="waiting";v.volume=0;
  v.dispatchEvent(new Event("loadedmetadata"));v.dispatchEvent(new Event("loadeddata"));
  await until(()=>el("button-manual-play"));
  assert(v.muted===(key==="waiting")&&v.defaultMuted===(key==="waiting"),key+"의 이전 무음 상태 보정");
  assert(v.loop===(key==="waiting"),key+"의 기존 반복 정책 유지");
  if(key!=="waiting"){assert(v.volume===1,"개별 영상 볼륨 0 복구");assert(el("button-manual-play").textContent.includes("소리 켜고 재생"),"차단 시 무음 우회 없이 안내");}
  allowPlay=true;el("button-manual-play").click();await until(()=>!el("button-manual-play"));
  assert(v.muted===(key==="waiting"),"수동 재생 후 슬롯 정책 유지");
 }
}
async function run(){
 await until(()=>el("monitor-video-settings")&&el("button-save-section")&&!el("button-save-section").disabled);
 assert(el("text-monitor-video-audio-policy").textContent.includes("1~4번"),"영상 관리 소리 정책 표시");
 await checkFiles();
 el("button-save-section").click();await until(()=>saved===1&&!el("button-save-section").disabled);
 el("button-refresh-video-list").click();await until(()=>refreshed===1&&!el("button-refresh-video-list").disabled);
 await checkFiles();
 for(const key of keys){
  for(const url of["https://youtu.be/abcdefghijk?mute=1","https://player.vimeo.com/video/12345?muted=1&background=1&volume=0"]){
   const before=commands.length,expected=monitorEmbedSource(classifyVideo(url).src,key);await show(key,url);await until(()=>el("iframe-video")?.dataset.testSrc===expected);
   const frame=el("iframe-video"),source=new URL(frame.dataset.testSrc);frame.dispatchEvent(new Event("load"));
   assert(source.searchParams.get("muted")===(key==="waiting"?"1":"0"),"외부 영상의 이전 무음 주소 보정");
   assert(commands.slice(before).some(c=>source.hostname==="player.vimeo.com"?c.message.method==="setMuted"&&c.message.value===(key==="waiting"):c.message.func===(key==="waiting"?"mute":"unMute")),"플레이어 API 소리 정책 전달");
  }
 }
 assert(JSON.stringify(ws.customers)===JSON.stringify(golden.customers)&&JSON.stringify(ws.orders)===JSON.stringify(golden.orders),"고객·접수 원본 보존");
 allowPlay=false;await show("laundry",library.slots[1].url);await until(()=>el("video-player"));el("video-player").dispatchEvent(new Event("loadeddata"));await until(()=>el("button-manual-play"));
 document.getElementById("result").textContent="통과: 5개 슬롯 저장·새로고침 전후 소리/무음·기존 무음과 볼륨 0 보정·자동 재생 차단 후 수동 소리 재생·외부 영상 10종 / 실제 DB·원본 영상·스피커 미사용";
 window.monitorAudioCheck={saved,refreshed,commands,passed:true};
}
run().catch(error=>{document.getElementById("result").textContent="실패: "+error.message;console.error(error);});
`},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><title>영상 소리 정책 격리 검정</title><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><p id="result" style="position:fixed;top:0;left:0;right:0;z-index:999999;margin:0;padding:12px;background:#fff3c4;font-weight:bold">영상 소리 정책 격리 검사 중 · 실제 파일·DB 접근 차단</p><div id="settings" style="display:none"></div><div id="customer"></div><script type="module" src="./ui.js"></script></html>');
if(process.argv.includes("--browser")){
  const chrome=spawn("chromium",["--headless","--no-sandbox","--disable-dev-shm-usage","--remote-debugging-port=0","--user-data-dir="+path.join(dir,"chrome"),"about:blank"],{stdio:["ignore","ignore","pipe"]});
  let socket;const pending=new Map();let id=0;
  const timer=setTimeout(()=>{chrome.kill("SIGKILL");throw Error("격리 브라우저 검사 제한 시간 초과");},25000);
  try{
    const endpoint=await new Promise((resolve,reject)=>{let text="";chrome.on("error",reject);chrome.stderr.on("data",chunk=>{text+=chunk;const match=text.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match)resolve(match[1]);});});
    socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    socket.onmessage=event=>{const data=JSON.parse(event.data),handler=pending.get(data.id);if(handler){pending.delete(data.id);data.error?handler.reject(Error(data.error.message)):handler.resolve(data.result);}};
    const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params,sessionId}));});
    const{targetId}=await call("Target.createTarget",{url:"about:blank"});
    const{sessionId}=await call("Target.attachToTarget",{targetId,flatten:true});
    await call("Page.enable",{},sessionId);
    await call("Page.navigate",{url:"http://127.0.0.1:80/@fs"+dir+"/ui.html"},sessionId);
    const result=await call("Runtime.evaluate",{expression:`new Promise((resolve,reject)=>{const end=Date.now()+17000;function check(){if(window.monitorAudioCheck?.passed)return resolve({saved:window.monitorAudioCheck.saved,refreshed:window.monitorAudioCheck.refreshed,result:document.getElementById("result").textContent});const text=document.getElementById("result")?.textContent;if(text?.startsWith("실패:"))return reject(Error(text));if(Date.now()>end)return reject(Error("검사 결과 대기 시간 초과: "+text));setTimeout(check,20);}check();})`,awaitPromise:true,returnByValue:true},sessionId);
    if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
    fs.writeFileSync(path.join(dir,"browser-result.json"),JSON.stringify(result.result.value,null,2));
    console.log(JSON.stringify(result.result.value,null,2));
  }finally{clearTimeout(timer);socket?.close();chrome.kill("SIGTERM");}
}

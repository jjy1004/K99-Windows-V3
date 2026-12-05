import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";
if(process.platform==="win32")throw Error("이 검사는 Linux 격리 환경 전용입니다. 매장 PC의 실제 영상 폴더·탐색기에 접근하지 않도록 실행을 중단합니다.");
const dir=path.resolve("generated-artifacts/video-folder-check");
fs.mkdirSync(dir,{recursive:true});
const{build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({
 stdin:{resolveDir:process.cwd(),loader:"ts",contents:`
import assert from"node:assert/strict";import fs from"node:fs";import path from"node:path";import cp from"node:child_process";import{syncBuiltinESMExports}from"node:module";import{EventEmitter}from"node:events";import{PassThrough}from"node:stream";import{randomUUID}from"node:crypto";
import express from"express";import router from"./artifacts/api-server/src/routes/k99-monitor-videos";
import{monitorVideoPaths,prepareAndOpenVideoFolder,foregroundVideoExplorer}from"./artifacts/api-server/src/lib/k99-monitor-video-folders";
import{MONITOR_VIDEO_FOLDER_SCRIPT}from"./artifacts/api-server/src/lib/k99-monitor-video-folder-script";
await import("./artifacts/api-server/src/lib/k99-monitor-videos.test");
let checks=0;const check=async(name,run)=>{await run();checks++;console.log("통과: "+name);};
const profile="C:\\\\Users\\\\가상 점주\\\\AppData\\\\Local",D="D:\\\\K99\\\\03_모니터영상",C="C:\\\\K99\\\\03_모니터영상";
await check("새 PC의 D 드라이브가 있으면 기존 D 기본 경로",()=>assert.equal(monitorVideoPaths("win32",p=>p==="D:\\\\",profile).root,D));
await check("D 드라이브 없는 새 PC는 사용자 데이터 폴더로",()=>assert.equal(monitorVideoPaths("win32",()=>false,profile).root,profile+"\\\\K99\\\\03_모니터영상"));
await check("D 드라이브가 있어도 사용 중인 C 영상 폴더 보존",()=>assert.equal(monitorVideoPaths("win32",p=>[C,"D:\\\\"].includes(p),profile).root,C));
await check("이전 사용자 데이터 영상 폴더도 계속 사용",()=>{const r=profile+"\\\\K99\\\\03_모니터영상";assert.equal(monitorVideoPaths("win32",p=>[r,"D:\\\\"].includes(p),profile).root,r);});
await check("접근 권한 오류는 다른 드라이브로 임의 전환하지 않음",()=>assert.throws(()=>monitorVideoPaths("win32",()=>{throw Error("권한 제한");},profile),/권한 제한/));
const temp=path.resolve("generated-artifacts/video-folder-check/fs-"+randomUUID()),root=path.join(temp,"상위","K99","영상");
const folders={root,individualPath:path.join(root,"개별안내영상"),promoPath:root},calls=[];
const io={mkdir:fs.mkdirSync,realpath:fs.realpathSync,launch:async target=>{assert.ok(fs.statSync(target).isDirectory());calls.push(target);}};
try{
 await check("상위 폴더도 없는 PC에서 개별 폴더 전체 생성 후 열기",async()=>{assert.ok(!fs.existsSync(temp));assert.equal(await prepareAndOpenVideoFolder("individual",folders,io),folders.individualPath);assert.equal(calls[0],folders.individualPath);});
 const video=path.join(root,"05_기존 영상.mp4");fs.writeFileSync(video,"기존 원본");
 await check("홍보 폴더 열기와 반복 열기는 기존 영상 파일 보존",async()=>{await prepareAndOpenVideoFolder("promo",folders,io);await prepareAndOpenVideoFolder("individual",folders,io);assert.equal(fs.readFileSync(video,"utf8"),"기존 원본");});
 await check("폴더 생성 실패는 탐색기 실행 없이 명확한 500 안내",async()=>{await assert.rejects(prepareAndOpenVideoFolder("promo",folders,{...io,mkdir:()=>{throw Error("접근 거부");},launch:async()=>{throw Error("실행되면 안 됨");}}),e=>e.status===500&&e.message.includes(root));});
 await check("대상 밖으로 연결된 하위 폴더는 열지 않음",async()=>{const outside=path.join(temp,"외부");fs.mkdirSync(outside);const link=path.join(root,"외부연결");fs.symlinkSync(outside,link,"dir");await assert.rejects(prepareAndOpenVideoFolder("individual",{...folders,individualPath:link},io),e=>e.status===500);});
 const original=cp.spawn;let mode="spawn";const launches=[];
 cp.spawn=((command,args,options)=>{launches.push({command,args,options});const child=new EventEmitter() as any;child.stdin=new PassThrough();child.stdout=new PassThrough();child.kill=()=>true;child.unref=()=>{};queueMicrotask(()=>{if(mode==="error")child.emit("error",Object.assign(Error("실행 불가"),{code:"ENOENT"}));else{child.emit("spawn");child.stdout.end(mode==="invalid"?"응답 없음":'{"foreground":false}');child.emit("close",command==="explorer.exe"?1:0);}});return child;}) as typeof cp.spawn;syncBuiltinESMExports();
 try{
  await check("explorer.exe에 전체 경로를 셸 없이 전달하고 종료 코드 1 허용",async()=>{await prepareAndOpenVideoFolder("individual",folders);assert.equal(launches[0].command,"explorer.exe");assert.deepEqual(launches[0].args,[folders.individualPath]);assert.equal(launches[0].options.shell,false);});
  await check("탐색기 실행 자체 실패는 400이 아닌 500과 경로 안내",async()=>{mode="error";await assert.rejects(prepareAndOpenVideoFolder("promo",folders),e=>e.status===500&&e.message.includes(root));});
  await check("PowerShell 미설치·제한에도 전면 확인 실패만 반환",async()=>assert.equal(await foregroundVideoExplorer(root),false));
  await check("전면 확인 응답이 없어도 폴더 열기를 400으로 바꾸지 않음",async()=>{mode="invalid";assert.equal(await foregroundVideoExplorer(root),false);assert.ok(!MONITOR_VIDEO_FOLDER_SCRIPT.includes('$shell.Explore'));});
 }finally{cp.spawn=original;syncBuiltinESMExports();}
}finally{fs.rmSync(temp,{recursive:true,force:true});}
const app=express();app.use("/api",router);app.use((error,req,res,next)=>res.status(error.status??500).json({error:error.message}));
const server=app.listen(0,"127.0.0.1");await new Promise(resolve=>server.once("listening",resolve));const address=server.address() as any,base="http://127.0.0.1:"+address.port;
try{
 await check("두 실제 API 경로의 POST와 enum 키가 일치하고 200 반환",async()=>{for(const key of["individual","promo"]){const r=await fetch(base+"/api/videos/folders/"+key,{method:"POST"});assert.equal(r.status,200);const data=await r.json();assert.equal(data.opened,false);assert.ok(data.path.includes("03_모니터영상"));}});
 await check("임의 경로·잘못된 폴더 키의 요청은 계속 거절",async()=>{const r=await fetch(base+"/api/videos/folders/invalid",{method:"POST"});assert.equal(r.status,400);});
}finally{await new Promise(resolve=>server.close(resolve));}
console.log(JSON.stringify({passed:true,checks,windowsExplorerActuallyLaunched:false,productionDataAccessed:false}));
`},
 outfile:path.join(dir,"check.mjs"),bundle:true,platform:"node",format:"esm",
 alias:{express:createRequire(path.resolve("artifacts/api-server/package.json")).resolve("express")},
 banner:{js:'import {createRequire as testRequire} from "node:module";const require=testRequire(import.meta.url);'},logLevel:"silent",
});
execFileSync(process.execPath,[path.join(dir,"check.mjs")],{stdio:"inherit"});
const fixture=String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{MonitorVideoSettings}from"./src/components/monitor-video-settings";
const root="C:\\Users\\가상 점주\\AppData\\Local\\K99\\03_모니터영상";
const library={local:true,root,individualPath:root+"\\개별안내영상",promoPath:root,revision:"검정",message:"가상 신규 매장 PC · D 드라이브 없음 · 실제 Windows 장비 미연결",warnings:[],slots:[],files:[]};
const calls=[];let copied="";Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{copied=text;}}});
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==="string"?input:input.url,location.href),method=options.method??"GET";calls.push([method,url.pathname]);
 if(method==="GET"&&url.pathname.endsWith("/videos/library"))return Response.json(library);
 if(method==="POST"&&/\/videos\/folders\/(individual|promo)$/.test(url.pathname))return Response.json({opened:true,path:url.pathname.endsWith("/individual")?library.individualPath:root,message:"가상 폴더 생성·탐색기 실행 요청 확인"});
 throw Error("실제 서버 요청 차단: "+url.pathname);
};
const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={qc}><MonitorVideoSettings settings={{videos:{}}}/></QueryClientProvider>);
const el=id=>document.querySelector('[data-testid="'+id+'"]'),until=async test=>{for(let i=0;i<400;i++){if(test())return;await new Promise(r=>setTimeout(r,10));}throw Error("대기 초과");};
async function run(){
 await until(()=>el("button-copy-guide-video-path"));
 el("button-open-guide-video-folder").click();await until(()=>calls.some(([m,p])=>m==="POST"&&p.endsWith("/individual")));await until(()=>!el("button-open-promo-video-folder").disabled);
 el("button-open-promo-video-folder").click();await until(()=>calls.some(([m,p])=>m==="POST"&&p.endsWith("/promo")));await until(()=>!el("button-open-promo-video-folder").disabled);
 el("button-copy-guide-video-path").click();await until(()=>copied===library.individualPath);
 el("button-copy-promo-video-path").click();await until(()=>copied===root);
 if(el("text-guide-video-path").textContent!==library.individualPath||el("text-promo-video-path").textContent!==root)throw Error("전체 경로 불일치");
 document.getElementById("result").textContent="통과: 두 폴더 버튼의 실제 API 요청·전체 경로 표시·두 경로 복사 / 실제 Windows 탐색기 실행은 별도";
}
run().catch(error=>{document.getElementById("result").textContent="실패: "+error.message;console.error(error);});
`;
await build({stdin:{contents:fixture,resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx"},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"}});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="/src/index.css"><title>영상 폴더 격리 검정</title><div id="result" style="padding:12px;background:#fff0bb;font-weight:bold">영상 폴더 표시 검정 중 · 운영 DB·매장 영상 미접근</div><main id="root" style="max-width:1100px;margin:20px auto"></main><script type="module" src="./ui.js"></script></html>');

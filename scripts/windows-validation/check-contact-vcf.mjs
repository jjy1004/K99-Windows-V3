import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync,spawn} from "node:child_process";
const{build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir=path.resolve("generated-artifacts/contact-vcf-check");fs.mkdirSync(dir,{recursive:true});
await build({stdin:{resolveDir:process.cwd(),loader:"ts",contents:String.raw`
import fs from"node:fs";import path from"node:path";import assert from"node:assert/strict";import{DatabaseSync}from"node:sqlite";import{EventEmitter}from"node:events";import{createHash,randomUUID}from"node:crypto";
import{readVcfContacts,contactsVcf,vcfMobile,exportContactVcf}from"./artifacts/api-server/src/lib/k99-contact-vcf";
const dir=path.resolve("generated-artifacts/contact-vcf-check",randomUUID());fs.mkdirSync(dir,{recursive:true});
const dbFile=path.join(dir,"test.sqlite"),db=new DatabaseSync(dbFile);
const customers=[{name:"검정 고객",phone:"010-2345-6789",note:"내보내면 안 되는 메모",balance:12345},{name:"중복 고객",phone:"+82 10 2345 6789"},{name:"빈 번호",phone:""},{name:"임시 고객",phone:"010-0000-0000"},{name:"다른 고객",phone:"01034567890"},{name:"전화 없는 고객"},{name:"",phone:"01045678901"},{name:"유선 전화",phone:"02-234-5678"},"오류 행"];
db.exec("CREATE TABLE preview_state(id INTEGER PRIMARY KEY, body TEXT)");
db.prepare("INSERT INTO preview_state VALUES(1,?)").run(JSON.stringify({customers,orders:[{id:"접수 보존"}],voucherLedger:[{amount:12345}],photos:["보존 사진"]}));db.close();
const hash=()=>createHash("sha256").update(fs.readFileSync(dbFile)).digest("hex"),before=hash();
let requests=0,unrefs=0;
const create=((file,args,options)=>{
 assert.equal(file,"explorer.exe");assert.deepEqual(options,{detached:true,stdio:"ignore",windowsHide:false});assert.equal(args[0],"/select,");assert.equal(args[1],path.join(dir,"Downloads","K99_고객연락처_20261205.vcf"));requests++;
 const child=new EventEmitter();Object.assign(child,{unref:()=>unrefs++});queueMicrotask(()=>child.emit("spawn"));return child;
}) as any;
try{
 const rows=readVcfContacts(dbFile);assert.equal(rows.length,customers.length-1);assert.ok(rows.every(row=>Object.keys(row).sort().join(",")==="name,phone"));
 const generated=contactsVcf(rows);assert.equal(generated.count,2);assert.ok(generated.text.includes("FN:검정 고객\r\nN:;검정 고객;;;\r\nTEL;TYPE=CELL:010-2345-6789"));
 assert.equal((generated.text.match(/BEGIN:VCARD/g)??[]).length,2);assert.ok(!generated.text.includes("메모")&&!generated.text.includes("12345")&&!generated.text.includes("중복 고객"));assert.ok(!/(?<!\r)\n/.test(generated.text));assert.ok(generated.text.endsWith("\r\n"));
 assert.equal(vcfMobile("+82 (10) 2345-6789"),"01023456789");assert.equal(vcfMobile("0082 10 2345 6789"),"01023456789");assert.equal(vcfMobile(1023456789),null);assert.equal(vcfMobile("010-0000-0000"),null);
 const dangerous=contactsVcf([{name:"김;검정,고객\\\r\nBEGIN:VCARD",phone:"01045678901"}]).text;
 assert.ok(dangerous.includes("김\\;검정\\,고객\\\\\\nBEGIN:VCARD"));assert.equal((dangerous.match(/^BEGIN:VCARD/gm)??[]).length,1);
 const folded=contactsVcf([{name:"한글".repeat(80)+"😀",phone:"01045678901"}]).text;assert.ok(folded.split("\r\n").every(line=>Buffer.byteLength(line)<=75));assert.ok(folded.replace(/\r\n /g,"").includes("한글".repeat(80)+"😀"));
 const result=await exportContactVcf(dbFile,{platform:"win32",home:dir,now:new Date("2026-12-04T16:00:00Z"),spawnProcess:create});
 assert.equal(result.state,"prepared");assert.equal(result.count,2);assert.equal(result.opened,true);assert.equal(result.filename,"K99_고객연락처_20261205.vcf");assert.equal(fs.readFileSync(result.path,"utf8"),generated.text);assert.equal(requests,1);assert.equal(unrefs,1);assert.equal(hash(),before);
 assert.ok(!fs.readFileSync(result.path).subarray(0,3).equals(Buffer.from([239,187,191])));
 const rejected=(()=>{const child=new EventEmitter();queueMicrotask(()=>child.emit("error",Error("격리 탐색기 차단")));return child;}) as any;
 const partial=await exportContactVcf(dbFile,{platform:"win32",home:dir,now:new Date("2026-12-05"),spawnProcess:rejected});
 assert.equal(partial.state,"prepared");assert.equal(partial.opened,false);assert.ok(fs.existsSync(partial.path));assert.equal(hash(),before);
 const missing=path.join(dir,"없는DB.sqlite");assert.throws(()=>readVcfContacts(missing));assert.equal(fs.existsSync(missing),false);
 assert.equal((await exportContactVcf(missing,{platform:"linux",home:dir})).state,"local-required");
 assert.ok(!fs.readdirSync(path.join(dir,"Downloads")).some(name=>name.endsWith(".tmp")));
 console.log("통과: 이름·전화만 SELECT / UTF-8·vCard 3.0·CRLF·75바이트 접기 / 중복·임시·빈값 제외 / 탐색기 선택 요청 / 원본 DB 해시 일치 / 파일 보존과 오류 구분");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
`},outfile:path.join(dir,"check.mjs"),bundle:true,platform:"node",format:"esm",banner:{js:'import{createRequire as testRequire}from"node:module";const require=testRequire(import.meta.url);'},logLevel:"silent"});
execFileSync(process.execPath,[path.join(dir,"check.mjs")],{stdio:"inherit"});
await build({stdin:{resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx",contents:String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{ContactRound}from"lucide-react";
import{getExportLocalContactsVcfUrl}from"@workspace/api-client-react";import{ContactVcfButton}from"./src/components/contact-vcf-button";import SettingsPage from"./src/pages/settings";
import golden from"../../generated-artifacts/customer-common-note-check/golden.json";
let exports=0;const requested=[];
window.fetch=async(input,init)=>{const request=new Request(new URL(typeof input==="string"?input:input.url,location.href),init),url=new URL(request.url);requested.push([request.method,url.pathname]);
 if(request.method==="GET"&&url.pathname.endsWith("/workspace"))return Response.json(golden);
 if(request.method==="POST"&&url.pathname===getExportLocalContactsVcfUrl()){exports++;return Response.json({state:"prepared",count:2,opened:true,filename:"K99_고객연락처_20261205.vcf",path:"C:\\Users\\검정\\Downloads\\K99_고객연락처_20261205.vcf",message:"고객 연락처 2건 파일(K99_고객연락처_20261205.vcf)이 준비되었습니다."});}
 throw Error("실제 API 접근 차단: "+request.method+" "+url.pathname);
};
const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={qc}><div className="k99-shell"><div className="flex items-center gap-2 p-3"><button id="old-size" style={{position:"absolute",visibility:"hidden"}} className="chip !h-11 !px-3 !text-base font-bold shrink-0"><ContactRound className="size-5"/>연락처 동기화</button><ContactVcfButton compact/><strong>기존 상단 버튼 자리</strong></div><div id="settings"><SettingsPage/></div></div></QueryClientProvider>);
const el=id=>document.querySelector('[data-testid="'+id+'"]'),assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const until=async fn=>{for(let i=0;i<600;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error("대기 시간 초과");};
async function run(){
 await until(()=>el("tab-settings-shopPhone"));el("tab-settings-shopPhone").click();await until(()=>el("button-settings-contacts-vcf"));
 const settings=document.getElementById("settings");assert(!/Google|구글|CSV|클라이언트|시크릿/.test(settings.textContent),"04에서 기존 Google·CSV UI와 안내 제거");
 assert(settings.textContent.includes("휴대폰과 연결"),"Microsoft 안내 유지");
 const old=document.getElementById("old-size").getBoundingClientRect(),current=el("button-header-contacts-vcf").getBoundingClientRect();
 assert(Math.abs(old.width-current.width)<=1&&old.height===current.height,"기존 상단 버튼 크기 보존: "+JSON.stringify({old:{w:old.width,h:old.height},current:{w:current.width,h:current.height}}));
 for(const id of["button-header-contacts-vcf","button-settings-contacts-vcf"]){
  el(id).click();await until(()=>el("dialog-contact-vcf-result"));
  assert(el("dialog-contact-vcf-result").textContent.includes("고객 연락처 2건"),"파일 준비 결과 표시");assert(el("text-contact-vcf-path").textContent.endsWith(".vcf"),"생성 파일 경로 표시");
  el("button-close-contact-vcf").click();await until(()=>!el("dialog-contact-vcf-result"));
 }
 assert(exports===2,"두 버튼이 같은 읽기 전용 파일 API 호출");
 assert(!requested.some(([,url])=>/google-contacts|\/customers|\/orders|\/settings/.test(url)),"Google 호출·업무 쓰기 없음");
 document.getElementById("result").textContent="통과: 상단 버튼 위치·크기 유지 / 04의 Google·CSV UI 제거와 Microsoft 안내 유지 / 두 버튼 .vcf 준비·경로 안내·닫기 / 실제 DB·파일·외부 앱 미사용";
 window.vcfCheck={passed:true,exports,width:current.width,height:current.height};
}
run().catch(error=>{document.getElementById("result").textContent="실패: "+error.message;console.error(error);});
`},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><title>연락처 파일 격리 검정</title><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><p id="result" style="padding:10px;background:#fff3c4;font-weight:bold">연락처 파일 격리 검사 중 · 실제 DB·외부 앱 접근 차단</p><div id="root"></div><script type="module" src="./ui.js"></script></html>');
if(process.argv.includes("--browser")){
 const chrome=spawn("chromium",["--headless","--no-sandbox","--disable-dev-shm-usage","--remote-debugging-port=0","--user-data-dir="+path.join(dir,"chrome"),"about:blank"],{stdio:["ignore","ignore","pipe"]});let socket;const pending=new Map();let id=0;
 const timer=setTimeout(()=>{chrome.kill("SIGKILL");throw Error("연락처 화면 검사 제한 시간 초과");},25000);
 try{
  const endpoint=await new Promise((resolve,reject)=>{let text="";chrome.on("error",reject);chrome.stderr.on("data",chunk=>{text+=chunk;const match=text.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match)resolve(match[1]);});});
  socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});socket.onmessage=event=>{const data=JSON.parse(event.data),handler=pending.get(data.id);if(handler){pending.delete(data.id);data.error?handler.reject(Error(data.error.message)):handler.resolve(data.result);}};
  const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params,sessionId}));});
  const{targetId}=await call("Target.createTarget",{url:"about:blank"}),{sessionId}=await call("Target.attachToTarget",{targetId,flatten:true});await call("Page.enable",{},sessionId);await call("Page.navigate",{url:"http://127.0.0.1:80/@fs"+dir+"/ui.html"},sessionId);
  const result=await call("Runtime.evaluate",{expression:'new Promise((resolve,reject)=>{const end=Date.now()+17000;function check(){if(window.vcfCheck?.passed)return resolve(window.vcfCheck);const text=document.getElementById("result")?.textContent;if(text?.startsWith("실패:"))return reject(Error(text));if(Date.now()>end)return reject(Error("검사 대기 초과: "+text));setTimeout(check,20);}check();})',awaitPromise:true,returnByValue:true},sessionId);
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));console.log(JSON.stringify(result.result.value));fs.writeFileSync(path.join(dir,"browser-result.json"),JSON.stringify(result.result.value,null,2));
 }finally{clearTimeout(timer);socket?.close();chrome.kill("SIGTERM");}
}

import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
const ts=createRequire(path.resolve("package.json"))("typescript");
const {build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir=path.resolve("generated-artifacts/korean-ui-check");fs.mkdirSync(dir,{recursive:true});
// 고유명·기술 표준명·파일 형식·단위·실제 키 이름만 허용한다. 일반 영문 메뉴는 허용하지 않는다.
const allowed=new Set("K99 K59 V2 V3 AI Windows Xprinter XP-TT374B Iriun Android Google Play Cloud People API OAuth Microsoft YouTube Vimeo iPhone SQLite KakaoTalk KakaoTalkUI USB Wi-Fi PC DB PIN QR LAN SMS MMS HTML XML XLSX XLS CSV TSV ODS JSON PNG ZIP HTTPS ID MB px mm mp4 webm vcf csv db sqlite exe Ctrl Enter F7 F9 F6 F8 A B C F V x Chrome Edge".split(" "));
const violations=[],exceptions=[];let files=0,checked=0;
function scan(folder){for(const e of fs.readdirSync(folder,{withFileTypes:true})){const p=path.join(folder,e.name);if(e.isDirectory())scan(p);else if(/\.tsx?$/.test(p)&&!/(?:\.test\.|browser-test)/.test(p)){
 files++;const s=ts.createSourceFile(p,fs.readFileSync(p,"utf8"),99,true,p.endsWith("tsx")?4:3);
 const inspect=(text,node)=>{
  if(!text.trim())return;checked++;
  if(/^(?:https?:\/\/|[A-Z]:[\\/])/.test(text.trim())){exceptions.push({file:p,reason:"외부 주소·실제 경로"});return;}
  if(["First Name","Phone 1 - Value"].includes(text.trim())&&ts.isJsxElement(node.parent)&&node.parent.openingElement.tagName.getText(s)==="code"){exceptions.push({file:p,reason:"외부 주소록 파일의 실제 열 키"});return;}
  if(/(?:^|\s)(?:group-|peer-|text-|bg-|border-|rounded-|px-|py-)/.test(text)&&!/[가-힣]/.test(text))return;
  const residual=text.replace(/&[a-z]+;/g,"").replace(/Android Auto/g,"Android").replace(/Iriun Webcam/g,"Iriun").replace(/https?:\/\/[^\s]+/g,"").replace(/[A-Z]:[\\/][^\s]+/g,"").replace(/\b[A-Z](?= 드라이브)/g,"");
  for(const w of residual.match(/[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*/g)||[])if(!allowed.has(w))violations.push({file:p,line:s.getLineAndCharacterOfPosition(node.getStart()).line+1,text,word:w});
 };
 function isDisplayedBranch(n){let child=n,a=n.parent;while(a){
   if(ts.isConditionalExpression(a)){if(child!==a.whenTrue&&child!==a.whenFalse)return false;}
   else if(ts.isBinaryExpression(a)){if(![ts.SyntaxKind.QuestionQuestionToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.AmpersandAmpersandToken].includes(a.operatorToken.kind))return false;}
   else if(ts.isJsxExpression(a))return !ts.isJsxAttribute(a.parent)||["title","placeholder","aria-label","alt","label","data-placeholder"].includes(a.parent.name.text);
   else if(!ts.isParenthesizedExpression(a))return false;
   child=a;a=a.parent;
  }return false;}
 function walk(n){const a=n.parent;if(ts.isJsxText(n))inspect(n.text.trim(),n);
  else if(ts.isStringLiteralLike(n)&&ts.isJsxAttribute(a)&&["title","placeholder","aria-label","alt","label","data-placeholder"].includes(a.name.text))inspect(n.text,n);
  else if(ts.isStringLiteralLike(n)&&ts.isPropertyAssignment(a)&&["label","title","description","placeholder","emptyText"].includes(a.name.getText(s)))inspect(n.text,n);
  else if(ts.isStringLiteralLike(n)&&isDisplayedBranch(n))inspect(n.text,n);
  else if(ts.isStringLiteralLike(n)&&ts.isCallExpression(a)&&a.arguments[0]===n&&/(?:^|\.)(?:alert|confirm)$/.test(a.expression.getText(s)))inspect(n.text,n);
  else if(ts.isStringLiteralLike(n)&&ts.isNewExpression(a)&&a.arguments?.[0]===n&&["Error","DOMException"].includes(a.expression.getText(s)))inspect(n.text,n);
  ts.forEachChild(n,walk);
 }walk(s);
}}}
scan("artifacts/k99-v3/src");
fs.writeFileSync(path.join(dir,"source-audit.json"),JSON.stringify({files,checked,violations,exceptions},null,2));
assert.deepEqual(violations,[],"고정 화면 문구에 허용하지 않은 영문이 있습니다");
console.log(`한글 고정 문구 검사 통과: ${files}개 파일, ${checked}개 문구·속성`);
await build({stdin:{resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx",contents:String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{Pagination,PaginationContent,PaginationItem,PaginationPrevious,PaginationNext,PaginationEllipsis}from"./src/components/ui/pagination";
import{Calendar}from"./src/components/ui/calendar";import{Spinner}from"./src/components/ui/spinner";import{FieldError}from"./src/components/ui/field";
import{LocalUpdateButton}from"./src/components/local-update-button";import{koreanSystemMessage as ko}from"./src/lib/korean-system-message";
const check=(v,m)=>{if(!v)throw Error(m);},calls=[];
for(const error of["Failed to fetch","Internal Server Error","Required","Expected number, received string","SQLITE_BUSY: database is locked","ENOSPC: disk full","TypeError: Cannot read properties of null","Brand new unexpected failure","ошибка"]){check(/[가-힣]/.test(ko(error))&&!/[A-Za-z]/.test(ko(error)),"한글 오류: "+error);}
const reason="정액권과 금액별 할인은 중복 적용할 수 없습니다.";
check(ko("HTTP 400 Bad Request: "+reason).includes(reason)&&!/[A-Za-z]/.test(ko("HTTP 400 Bad Request: "+reason)),"통신 접두어만 한글화하고 기존 업무 차단 사유 보존");
for(const value of["300,000","010-0000-9876","2026-12-05 15:30","1.25","D:\\K99과천매장\\01_고객세탁사진","https://example.com/English","K99-Verification.zip","기존 고객은 보존했습니다."]){check(ko(value)===value,"숫자·경로·주소·기존 한글 보존");}
const progress={state:"unconfigured",message:"Waiting for update source",currentBuild:"K99 V3",downloadedBytes:0,steps:["Check version","Find package","Protect data","Prepare update"].map((title,i)=>({title,number:i+1,state:i===3?"future-state":"waiting"}))};
window.fetch=async(input,init)=>{const r=new Request(new URL(typeof input==="string"?input:input.url,location.href),init),p=new URL(r.url).pathname;calls.push([r.method,p]);if(p.startsWith("/api/local/update/"))return Response.json(progress);throw Error("실제 서버·DB 접근 차단");};
createRoot(document.getElementById("root")).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}>
 <main className="p-6 space-y-5"><h1 className="text-2xl font-bold">한글 표시 격리 검정</h1><div className="flex gap-4"><LocalUpdateButton/><Spinner/></div>
 <Pagination><PaginationContent><PaginationItem><PaginationPrevious href="#previous"/></PaginationItem><PaginationItem><PaginationNext href="#next"/></PaginationItem><PaginationEllipsis/></PaginationContent></Pagination>
 <div className="flex gap-8"><Calendar defaultMonth={new Date(2026,11,5)}/><section><p>사용자 입력·숫자 원문 보존</p><input data-testid="original-name" value="John Doe" readOnly/><input data-testid="original-phone" value="010-0000-9876" readOnly/><p data-testid="amount">100,000원 · 수량 2 · 1.25배</p><FieldError errors={[{message:"Expected number, received string"}]}/></section></div></main>
</QueryClientProvider>);
const el=id=>document.querySelector('[data-testid="'+id+'"]'),delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let n=0;n<1000;n++){if(fn())return;await delay(10);}throw Error("화면 대기 초과");}
async function run(){await until(()=>el("button-local-update"));
 check(document.querySelector('[aria-label="이전 쪽으로 이동"]')&&document.querySelector('[aria-label="다음 쪽으로 이동"]')&&document.querySelector('[aria-label="불러오는 중"]'),"공통 메뉴 한글");
 check(document.querySelector('[aria-label="다음 달"]')&&document.querySelector('[aria-label="이전 달"]'),"달력 한글 안내");
 check(!/\b(?:December|Monday|Tuesday|Next|Previous|Loading)\b/.test(document.body.textContent),"영문 달력·기본 메뉴 없음");
 check(el("original-name").value==="John Doe"&&el("original-phone").value==="010-0000-9876"&&el("amount").textContent==="100,000원 · 수량 2 · 1.25배","입력·숫자 보존");
 if(!new URLSearchParams(location.search).has("closed")){el("button-local-update").click();await until(()=>el("text-update-message")?.textContent.includes("진행 상태"));
  const dialog=el("dialog-local-update");check(!/\b(?:Waiting|Check|Find|Protect|Prepare|future-state)\b/.test(dialog.textContent),"영문 서버 안내·미등록 상태 차단");check(dialog.textContent.includes("상태 확인 필요"),"미등록 상태 한글");
 }
 window.layoutCheck={passed:true,calls,realDatabaseAccess:false};document.getElementById("result").textContent="통과: 한글 메뉴·달력·오류·업데이트 상태 · 숫자·입력 원문 보존 · 실제 서버·DB 접근 없음";
}run().catch(e=>{document.getElementById("result").textContent="실패: "+e.message;console.error(e);});
`},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><title>한글 표시 격리 검정</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><p id="result">격리 검사 중 · 실제 DB·서버 접근 없음</p><div id="root"></div><script type="module" src="./ui.js"></script></html>');
if(process.argv.includes("--browser")){
 const chrome=spawn("chromium",["--headless","--no-sandbox","--disable-dev-shm-usage","--remote-debugging-port=0","--user-data-dir="+path.join(dir,"chrome"),"about:blank"],{stdio:["ignore","ignore","pipe"]});
 let socket,id=0;const pending=new Map(),timer=setTimeout(()=>chrome.kill("SIGKILL"),30000);
 try{
  const endpoint=await new Promise((resolve,reject)=>{let text="";chrome.on("error",reject);chrome.stderr.on("data",chunk=>{text+=chunk;const m=text.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)resolve(m[1]);});});
  socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});socket.onmessage=e=>{const d=JSON.parse(e.data),p=pending.get(d.id);if(p){pending.delete(d.id);d.error?p.reject(Error(d.error.message)):p.resolve(d.result);}};
  const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params,sessionId}));});
  const{targetId}=await call("Target.createTarget",{url:"about:blank"}),{sessionId}=await call("Target.attachToTarget",{targetId,flatten:true});await call("Page.enable",{},sessionId);
  await call("Emulation.setDeviceMetricsOverride",{width:1500,height:1100,deviceScaleFactor:1,mobile:false},sessionId);await call("Page.navigate",{url:"http://127.0.0.1:80/@fs"+dir+"/ui.html"},sessionId);
  const r=await call("Runtime.evaluate",{expression:'new Promise((resolve,reject)=>{const end=Date.now()+20000;function check(){if(window.layoutCheck?.passed)return resolve(window.layoutCheck);const t=document.getElementById("result")?.textContent;if(t?.startsWith("실패:"))return reject(Error(t));if(Date.now()>end)return reject(Error("대기 초과: "+t));setTimeout(check,25);}check();})',awaitPromise:true,returnByValue:true},sessionId);
  assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));fs.writeFileSync(path.join(dir,"browser-result.json"),JSON.stringify(r.result.value,null,2));console.log(JSON.stringify(r.result.value));
 }finally{clearTimeout(timer);socket?.close();chrome.kill("SIGTERM");}
}

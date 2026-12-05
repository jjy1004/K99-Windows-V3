import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";
const dir=path.resolve("generated-artifacts/customer-common-note-check");
fs.mkdirSync(dir,{recursive:true});
const{build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({
 stdin:{resolveDir:process.cwd(),loader:"ts",contents:`
import assert from"node:assert/strict";import fs from"node:fs";import path from"node:path";import{randomUUID}from"node:crypto";
process.env.NODE_ENV="test";process.env.K99_TEST_DATA_DIR=path.resolve("generated-artifacts/customer-common-note-check/db-"+randomUUID());
const store=await import("./artifacts/api-server/src/lib/k99-store"),management=await import("./artifacts/api-server/src/lib/k99-management");
const{UpdateCustomerBody}=await import("./lib/api-zod/src/index");
let count=0;const check=async(label,run)=>{await run();count++;console.log("통과: "+label);};
const first=store.createCustomer({name:"검정고객",phone:"01000008842",address:"가상 검정 주소",note:"고객 공통 원문"}),second=store.createCustomer({name:"다른고객",phone:"01000008843",note:"다른 고객 원문"});
const item={id:"검정품목",name:"검정 셔츠",category:"상의",quantity:1,price:8000,amountClass:"general" as const,note:"원래 품목 비고",material:"면",color:"흰색"};
const order=store.createOrder({customerId:first.id,items:[item],status:"draft",paymentMethod:"card",note:"향이 남는 것을 싫어함"});
const duplicate=store.createOrder({customerId:first.id,items:[{...item,id:"중복메모품목"}],status:"received",paymentMethod:"card",note:"향이 남는 것을 싫어함"});
store.transaction(state=>{state.orders.find(o=>o.id===order.id)!.photos.push({id:"가상사진",itemId:item.id,url:"/api/photos/가상사진",archivePath:"D:\\\\K99과천매장\\\\01_고객세탁사진\\\\가상.jpg",createdAt:order.createdAt});});
const before=store.readState(),raw=JSON.stringify(before),current=()=>store.workspace().customers.find(c=>c.id===first.id)!;
const visible=current().note;
const golden=store.workspace();golden.customers=golden.customers.filter(c=>[first.id,second.id].includes(c.id));golden.orders=golden.orders.filter(o=>[order.id,duplicate.id].includes(o.id));
golden.orders.forEach(order=>{order.photos=[];});
if(!process.argv.includes("--backend-only"))fs.writeFileSync("generated-artifacts/customer-common-note-check/golden.json",JSON.stringify(golden));
try{
 await check("과거 접수에만 있는 메모를 고객별 공통으로 읽기 전용 승계",()=>{assert.ok(visible.includes("고객 공통 원문"));assert.ok(visible.includes("향이 남는 것을 싫어함"));assert.equal(visible.split("향이 남는 것을 싫어함").length,2);assert.equal(JSON.stringify(store.readState()),raw);});
 await check("새 수정 계약과 빈 문자열 삭제를 API가 허용",()=>{assert.equal(UpdateCustomerBody.parse({note:"",expectedNote:visible,replaceNote:true}).replaceNote,true);assert.ok(UpdateCustomerBody.safeParse({note:"가".repeat(3000),expectedNote:visible,replaceNote:true}).success);});
 await check("공통 특이사항 명시적 저장·재조회",()=>{store.updateCustomer(first.id,{note:"고객은 향을 매우 싫어함",expectedNote:visible,replaceNote:true});assert.equal(current().note,"고객은 향을 매우 싫어함");});
 await check("늦은 저장은 거절하고 먼저 저장한 내용을 보존",()=>{assert.throws(()=>store.updateCustomer(first.id,{note:"늦은 수정",expectedNote:visible,replaceNote:true}),e=>e.status===409);assert.equal(current().note,"고객은 향을 매우 싫어함");});
 await check("응답 유실 뒤 같은 요청 재시도는 중복 변경 없음",()=>assert.equal(store.updateCustomer(first.id,{note:"고객은 향을 매우 싫어함",expectedNote:visible,replaceNote:true}).note,"고객은 향을 매우 싫어함"));
 await check("삭제 후 재조회·재저장에도 과거 접수 메모가 되살아나지 않음",()=>{store.updateCustomer(first.id,{note:"",expectedNote:current().note,replaceNote:true});assert.equal(current().note,"");store.updateCustomer(first.id,{address:"가상 검정 주소"});assert.equal(current().note,"");});
 await check("접수의 품목·사진·금액·결제·원문 및 정액권·설정·다른 고객 보존",()=>{const after=store.readState();assert.deepEqual(after.orders,before.orders);assert.deepEqual(after.voucherLedger,before.voucherLedger);assert.deepEqual(after.settings,before.settings);assert.deepEqual(after.customers.find(c=>c.id===second.id),before.customers.find(c=>c.id===second.id));});
 await check("기존 추가 전용 요청은 원문 교체를 계속 거절",()=>{store.updateCustomer(first.id,{note:"보존할 원문"});assert.throws(()=>store.updateCustomer(first.id,{note:"바꿀 원문",expectedNote:"보존할 원문"}));});
 await check("필수 원문 없는 강제 교체 요청은 거절",()=>assert.throws(()=>store.updateCustomer(first.id,{note:"검정",replaceNote:true}),e=>e.status===409));
 await check("주소만 저장할 때 승계 원문을 임의로 저장하지 않음",()=>{const c=store.createCustomer({name:"주소검정",phone:"01000008844",note:"원문"});store.createOrder({customerId:c.id,items:[{...item,id:"주소품목"}],status:"draft",paymentMethod:"card",note:"과거 기록"});const a=store.readState().customers.find(x=>x.id===c.id)!;store.updateCustomer(c.id,{address:"새 가상 주소"});const b=store.readState().customers.find(x=>x.id===c.id)!;assert.equal(b.note,a.note);assert.equal(b.commonNoteManaged,undefined);});
 await check("관리센터도 승계 원문·긴 공통 내용의 수정과 충돌 확인을 지원",()=>{const c=golden.customers[0];store.transaction(state=>{const row=state.customers.find(x=>x.id===c.id)!;row.note="고객 공통 원문";delete row.commonNoteManaged;});let view=current();management.saveCustomerProfile(first.id,{name:view.name,phone:view.phone,address:view.address??"",note:"긴 공통 내용".repeat(1500),expectedProfile:management.profileFingerprint(view)});view=current();assert.ok(view.note.length>6000);management.saveCustomerProfile(first.id,{name:view.name,phone:view.phone,address:view.address??"",note:"관리센터 공통 수정",expectedProfile:management.profileFingerprint(view)});assert.equal(current().note,"관리센터 공통 수정");});
 await check("명부 가져오기도 승계 원문의 변경 감지를 유지",()=>{store.transaction(state=>{const c=state.customers.find(x=>x.id===first.id)!;c.note="고객 공통 원문";delete c.commonNoteManaged;});const c=current(),orders=store.readState().orders;const result=management.importCustomerProfiles({requestId:randomUUID(),updateExisting:true,rows:[{name:c.name,phone:c.phone,address:c.address??"",note:"명부 공통 수정",expectedId:c.id,expectedProfile:management.profileFingerprint(c)}]});assert.equal(result.updated,1);assert.equal(current().note,"명부 공통 수정");assert.deepEqual(store.readState().orders,orders);});
 console.log(JSON.stringify({passed:true,checks:count,productionDatabaseAccessed:false}));
}finally{store.closeTestDatabase();fs.rmSync(process.env.K99_TEST_DATA_DIR,{recursive:true,force:true});}
`},
 outfile:path.join(dir,"check.mjs"),bundle:true,platform:"node",format:"esm",banner:{js:'import{createRequire as testRequire}from"node:module";const require=testRequire(import.meta.url);'},logLevel:"silent",
});
execFileSync(process.execPath,[path.join(dir,"check.mjs"),...process.argv.slice(2)],{stdio:"inherit"});
if(process.argv.includes("--backend-only"))process.exit(0);
const fixture=String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{Router}from"wouter";
import IntakePage from"./src/pages/intake";import{Toaster}from"./src/components/ui/toaster";import{TooltipProvider}from"./src/components/ui/tooltip";
import golden from"../../generated-artifacts/customer-common-note-check/golden.json";
const key="k99-common-note-fixture",saved=sessionStorage.getItem(key);let ws=saved?JSON.parse(saved):structuredClone(golden);const requests=[];
const video={local:false,root:"D:\\K99\\03_모니터영상",individualPath:"D:\\K99\\03_모니터영상\\개별안내영상",promoPath:"D:\\K99\\03_모니터영상",revision:"검정",message:"가상 검정",slots:[],files:[],warnings:[]};
window.commonNoteTest={requests,remoteNote(text){ws.customers[0].note=text;sessionStorage.setItem(key,JSON.stringify(ws));},reset(){sessionStorage.removeItem(key);location.reload();},data(){return structuredClone(ws);}};
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,location.href),method=options.method??"GET";requests.push([method,url.pathname]);
 if(method==="GET"&&url.pathname.endsWith("/workspace"))return Response.json(ws);
 if(method==="GET"&&url.pathname.endsWith("/videos/library"))return Response.json(video);
 if(method==="GET"&&url.pathname.includes("/capture/completion"))return Response.json({orderId:ws.orders[0].id,issuedItems:0,totalItems:1,allIssued:false,canComplete:true});
 if(method==="PATCH"&&url.pathname.includes("/customers/")){
  const id=decodeURIComponent(url.pathname.split("/").at(-1)),c=ws.customers.find(c=>c.id===id),body=JSON.parse(options.body);
  if(!c)return Response.json({error:"가상 고객 없음"},{status:404});
  if(body.replaceNote!==true||body.expectedNote!==c.note)return Response.json({error:"다른 창에서 고객 특이사항이 변경되었습니다."},{status:409});
  c.note=body.note;sessionStorage.setItem(key,JSON.stringify(ws));return Response.json(c);
 }
 throw Error("격리 화면에서 실제 API 요청 차단: "+method+" "+url.pathname);
};
const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={qc}><Router><TooltipProvider><IntakePage/><Toaster/></TooltipProvider></Router></QueryClientProvider>);
if(new URLSearchParams(location.search).has("auto"))void(async()=>{
 const until=async test=>{for(let n=0;n<400;n++){const value=test();if(value)return value;await new Promise(r=>setTimeout(r,15));}throw Error("고객 선택 준비 지연");};
 const input=await until(()=>document.querySelector('[data-testid="input-customer-name"]'));input.focus();
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"검정");input.dispatchEvent(new Event("input",{bubbles:true}));
 const option=await until(()=>document.querySelector('[data-testid="option-customer-'+ws.customers[0].id+'"]'));option.click();
})();
`;
await build({stdin:{contents:fixture,resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx"},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><title>고객 공통 특이사항 격리 검정</title><p style="padding:10px;background:#fff3c4;font-weight:bold">고객 공통 특이사항 격리 검정 · 가상 고객만 사용 · 실제 DB·사진·인증 API 접근 차단</p><div id="root" style="padding:16px"></div><script type="module" src="./ui.js"></script></html>');

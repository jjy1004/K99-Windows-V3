import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";
const dir=path.resolve("generated-artifacts/one-step-tags-check");
fs.mkdirSync(dir,{recursive:true});
const{build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({stdin:{resolveDir:process.cwd(),loader:"ts",contents:`
import assert from"node:assert/strict";
import{TAG_COLORS,TAG_MATERIALS,tagItemOptions,validTagOptions,tagItemCardColors}from"./artifacts/k99-v3/src/lib/single-item-tag-options";
import{issueSingleItemTag}from"./artifacts/k99-v3/src/lib/single-item-tag-silent";
import{tagItemStamp}from"./artifacts/k99-v3/src/lib/single-item-tag";
await import("./artifacts/k99-v3/src/lib/single-item-tag.test");
await import("./artifacts/k99-v3/src/lib/single-item-tag-silent.test");
assert.deepEqual(TAG_COLORS,["흰색","유색"]);assert.deepEqual(TAG_MATERIALS,["면","울","실크","나일론","폴리에스테르","가죽"]);
assert.deepEqual(tagItemOptions(),{material:"",color:""});assert.deepEqual(tagItemOptions({material:"폴리에스터",color:"유색"}),{material:"폴리에스테르",color:"유색"});
const old={material:"기타 소재",color:"파랑"};assert.deepEqual(tagItemOptions(old),{material:"",color:""});assert.deepEqual(old,{material:"기타 소재",color:"파랑"});
for(const[material,color]of[["",""],["","흰색"],["면",""],["울","유색"]]){
 assert.ok(validTagOptions(material,color));
 const item={id:"가상품목",name:"검정 셔츠",quantity:3,price:8000,category:"상의",note:"원문 보존",material,color},order={id:"가상접수",number:"격리",customerName:"검정고객",items:[item]} as any;
 const before=JSON.stringify(order);
 const result=await issueSingleItemTag(order,item.id,{storeName:"격리 매장"} as any,{},{
  pages:async html=>{assert.ok(html.includes("size:30mm 60mm"));assert.equal((html.match(/<section class="t">/g)??[]).length,1);return["가상 이미지"];},
  print:async request=>{assert.equal(request.data.itemStamp,tagItemStamp(item));assert.equal(request.data.pages.length,1);assert.equal(request.data.silent,true);return{state:"submitted",message:"가상 대기열 전달"};}
 });
 assert.equal(result[item.id],tagItemStamp(item));assert.equal(JSON.stringify(order),before);
}
assert.equal(validTagOptions("기타","흰색"),false);assert.equal(validTagOptions("면","검정"),false);
const colors=Array.from({length:200},(_,index)=>tagItemCardColors(index,false).background);assert.equal(new Set(colors).size,200);
assert.ok(tagItemCardColors(0,true).background.endsWith("95%)"));assert.ok(tagItemCardColors(0,false).background.endsWith("76%)"));
console.log("통과: 빈값·색상만·소재만·둘 다 선택한 4종 발행, 2색·6소재, 200개 구분 색조, 선택 시 연한 배경 · 실제 프린터·DB 미사용");
`},outfile:path.join(dir,"check.mjs"),bundle:true,platform:"node",format:"esm",banner:{js:'import{createRequire as testRequire}from"node:module";const require=testRequire(import.meta.url);'},logLevel:"silent"});
execFileSync(process.execPath,[path.join(dir,"check.mjs")],{stdio:"inherit"});
const fixture=String.raw`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{SingleItemTagDialog}from"./src/components/single-item-tag-dialog";
import{tagConfirmationKey}from"./src/lib/single-item-tag";
import golden from"../../generated-artifacts/customer-common-note-check/golden.json";
const ws=structuredClone(golden),order=structuredClone(ws.orders[0]);
order.id="one-step-tag-isolated";order.status="draft";order.items=["셔츠","바지","외투","운동화","보관 품목"].map((name,i)=>({id:"item-"+i,name,category:"상의",quantity:3,price:8000,amountClass:"general",note:"보존 비고",material:"",color:""}));order.photos=[];
ws.orders=[order];Object.assign(ws.settings,{tagEnabled:true,laundryTagMode:"label",labelPrinter:"격리 가상 프린터"});
localStorage.removeItem(tagConfirmationKey(order.id));
const original=structuredClone(order),requests=[],prints=[];let completions=0;
window.oneStepTagTest={requests,prints};
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,location.href),method=options.method??"GET";requests.push([method,url.pathname]);
 if(method==="GET"&&url.pathname.endsWith("/workspace"))return Response.json(ws);
 if(method==="PATCH"&&url.pathname.endsWith("/orders/"+order.id)){
  const data=JSON.parse(options.body);if(data.status)throw Error("격리 검사에서 접수 확정 요청 금지");
  if(!data.items)throw Error("품목 수정 요청이 아닙니다");order.items=data.items;return Response.json(order);
 }
 if(method==="POST"&&url.pathname.includes("/items/")&&url.pathname.endsWith("/print-tag")){
  const data=JSON.parse(options.body),id=url.pathname.split("/items/")[1].split("/")[0],item=order.items.find(item=>item.id===id);
  if(data.pages.length!==1||data.silent!==true)throw Error("1장 무인 출력 계약 불일치");
  if(data.itemStamp!==JSON.stringify([item.id,item.name,item.quantity,item.material,item.color]))throw Error("선택값 전달 불일치");
  const bytes=Uint8Array.from(atob(data.pages[0].split(",")[1]),x=>x.charCodeAt(0)),view=new DataView(bytes.buffer);
  if(view.getUint32(16)!==354||view.getUint32(20)!==709)throw Error("태그 PNG 규격 변경");
  prints.push({id,material:item.material,color:item.color});return Response.json({state:"submitted",message:"격리 대기열 전달 확인"});
 }
 throw Error("실제 API 요청 차단: "+method+" "+url.pathname);
};
const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={qc}><SingleItemTagDialog initial={order} onUpdated={()=>{}} onComplete={()=>{completions++;}} onClose={()=>{}}/></QueryClientProvider>);
const el=id=>document.querySelector('[data-testid="'+id+'"]');
const until=async test=>{for(let i=0;i<1200;i++){if(test())return;await new Promise(r=>setTimeout(r,10));}throw Error("대기 초과: "+el("text-single-tag-error")?.textContent);};
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const brightness=element=>{const [r,g,b]=getComputedStyle(element).backgroundColor.match(/[\d.]+/g).map(Number);return r*.2126+g*.7152+b*.0722;};
async function run(){
 await until(()=>el("button-print-single-tag")&&!el("button-print-single-tag").disabled);
 assert(el("select-tag-color")&&el("select-tag-material"),"중간 단계 없이 선택 패널 표시");
 assert(document.querySelectorAll('[role="dialog"]').length===1,"태그 팝업은 하나");
 assert(el("button-tag-item-item-0").getAttribute("aria-pressed")==="true","첫 품목 자동 선택");
 assert(document.querySelectorAll('input[type="radio"]').length===8,"2색·6소재만 표시");
 const activeBrightness=brightness(el("button-tag-item-item-0"));
 el("button-tag-item-item-1").click();await until(()=>el("button-tag-item-item-1").getAttribute("aria-pressed")==="true");
 assert(activeBrightness>brightness(el("button-tag-item-item-0")),"선택 카드가 눈에 띄게 연한 톤");
 for(let i=0;i<4;i++){
  el("button-tag-item-item-"+i).click();await until(()=>el("button-tag-item-item-"+i).getAttribute("aria-pressed")==="true");
  if(i===1||i===3)document.querySelector('input[value="흰색"]').click();
  if(i===2||i===3)document.querySelector('input[value="면"]').click();
  await until(()=>!el("button-print-single-tag").disabled);el("button-print-single-tag").click();
  await until(()=>prints.length===i+1);await until(()=>el("button-print-single-tag").textContent.includes("발행 완료된"));
 }
 assert(JSON.stringify(prints.map(({material,color})=>[material,color]))===JSON.stringify([["",""],["","흰색"],["면",""],["면","흰색"]]),"4종 선택값이 그대로 저장·발행 요청에 전달");
 assert(order.items.every((item,i)=>item.quantity===original.items[i].quantity&&item.price===original.items[i].price&&item.note===original.items[i].note),"원래 수량·금액·비고 보존");
 assert(completions===0&&order.status==="draft","남은 품목이 있으면 접수 상태 유지");
 el("button-tag-item-item-4").click();await until(()=>!el("button-print-single-tag").disabled);
 document.querySelector('input[value="유색"]').click();document.querySelector('input[value="가죽"]').click();
 await until(()=>!el("button-clear-tag-color").disabled&&!el("button-clear-tag-material").disabled);
 el("button-clear-tag-color").click();el("button-clear-tag-material").click();
 await until(()=>document.querySelectorAll('input[type="radio"]:checked').length===0);
 assert(!el("button-print-single-tag").disabled,"선택 해제 후 발행 가능");
 document.getElementById("result").textContent="통과: 원스텝 패널·첫 품목 자동 선택·미선택/색상만/소재만/둘 다 발행·선택 해제·품목별 색상과 연한 선택·354×709 PNG 1장 / 실제 DB·프린터 미사용";
}
run().catch(error=>{document.getElementById("result").textContent="실패: "+error.message;console.error(error);});
`;
await build({stdin:{contents:fixture,resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx"},outfile:path.join(dir,"ui.js"),bundle:true,platform:"browser",format:"esm",jsx:"automatic",alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"process.env.NODE_ENV":'"development"',"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true"},logLevel:"silent"});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><title>사진 없는 태그 원스텝 격리 검정</title><p id="result" style="position:fixed;top:0;left:0;right:0;z-index:999999;margin:0;padding:10px;background:#fff3c4;font-weight:bold">태그 원스텝 격리 검사 중 · 실제 DB·프린터 접근 차단</p><div id="root"></div><script type="module" src="./ui.js"></script></html>');

import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
const dir=path.resolve("generated-artifacts/voucher-draft-check");
const{build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({
  stdin:{resolveDir:path.resolve("artifacts/k99-v3"),loader:"tsx",contents:`
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{Router}from"wouter";
import Intake from"./src/pages/intake";import{TooltipProvider}from"./src/components/ui/tooltip";import{Toaster}from"./src/components/ui/toaster";
const golden=await(await fetch("./golden.json")).json(),state=structuredClone(golden.uiInitial);
window.__voucherDraftCheck={state,requests:[],errors:[],chargeCount:0,useDeltas:[]};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==="string"?input:input.url,location.href),method=options.method??"GET",data=options.body?JSON.parse(options.body):{};
 const audit=window.__voucherDraftCheck;audit.requests.push({url:url.pathname,method,data});
 const customer=state.customers.find(c=>c.id===golden.customer.id);
 if(method==="GET"&&url.pathname.endsWith("/workspace"))return json(state);
 if(method==="GET"&&(url.pathname.includes("videos")||url.pathname.includes("monitor")))return json({local:false,root:"",individualPath:"",promoPath:"",revision:"격리",warnings:[],slots:[],files:[],message:"가상 영상 안내"});
 if(method==="GET"&&url.pathname.endsWith("/capture-storage"))return json({ready:true,state:"ready",message:"가상 촬영 준비 · 실제 장비 미연결",intakePath:"가상 촬영 경로",comparisonPath:"가상 비교 경로"});
 if(method==="POST"&&url.pathname.includes("/customers/")&&url.pathname.includes("voucher")){
  if(!url.pathname.includes(customer.id)||![100000,200000].includes(data.amount))throw Error("가상 충전 입력 확인 필요");
  customer.balance+=data.amount===100000?110000:230000;audit.chargeCount++;return json(customer);
 }
 if((method==="POST"&&url.pathname.endsWith("/orders"))||(method==="PATCH"&&url.pathname.includes("/orders/"))){
  let old=state.orders.find(o=>o.customerId===customer.id);
  if(method==="POST"&&old)throw Error("가접수 중복 생성 요청");
  if(method==="PATCH"&&(!old||!url.pathname.endsWith("/"+old.id)))throw Error("다른 접수 수정 차단");
  const order={...(old??golden.uiDraft),...data,items:data.items??old?.items??golden.uiDraft.items};
  if(data.settleVoucher)order.voucherDraftPaid=true;if(order.paymentMethod!=="voucher")delete order.voucherDraftPaid;
  order.subtotal=order.items.reduce((sum,item)=>sum+item.price*item.quantity,0);order.total=order.subtotal;order.discountAmount=0;order.discountRate=0;
  const required=(order.status!=="draft"||order.voucherDraftPaid)&&order.paymentMethod==="voucher"?order.total:0;
  const delta=(old?.voucherCharged??0)-required;
  if(customer.balance+delta<0)return json({error:"가상 잔액 부족"},409);
  if(delta){order.voucherBalanceBefore=customer.balance;customer.balance+=delta;order.voucherBalanceAfter=customer.balance;order.voucherTransactionAmount=-delta;audit.useDeltas.push(-delta);}
  order.voucherCharged=required;
  if(data.customerNote!==undefined)customer.note=data.customerNote;
  state.orders=old?state.orders.map(o=>o.id===old.id?order:o):[order,...state.orders];
  return json(order);
 }
 audit.errors.push({url:url.pathname,method});return json({error:"격리 검정에서 실제 서버 연결을 차단했습니다."},409);
};
const q=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={q}><TooltipProvider><Router><Intake/><Toaster/></Router></TooltipProvider></QueryClientProvider>);
`},
  outfile:path.join(dir,"ui.js"),bundle:true,format:"esm",platform:"browser",jsx:"automatic",
  alias:{"@":path.resolve("artifacts/k99-v3/src")},define:{"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"true","process.env.NODE_ENV":'"development"'},
});
fs.writeFileSync(path.join(dir,"ui.html"),'<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css"><title>정액권 가접수 격리 검정</title><div style="padding:10px;background:#fff0bb;font-weight:bold">가상 자료 검정 · 운영 DB·실제 카메라·프린터·외부 서버 미연결</div><div id="root"></div><script type="module" src="./ui.js"></script></html>');

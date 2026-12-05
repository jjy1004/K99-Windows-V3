import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir = path.resolve("generated-artifacts/pricing-voucher-check");
await build({
  stdin: { resolveDir: path.resolve("artifacts/k99-v3"), sourcefile: "pricing-ui.tsx", loader: "tsx", contents: `
import React from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{Router}from"wouter";
import Intake from"./src/pages/intake";import SettingsPage from"./src/pages/settings";import CustomerDisplay from"./src/pages/customer-display";
import{TooltipProvider}from"./src/components/ui/tooltip";import{Toaster}from"./src/components/ui/toaster";
const golden=await(await fetch("./golden.json")).json();
const nativeOpen=window.open.bind(window);
window.open=(url,target,features)=>{
 const next=new URL(String(url),location.href);
 if(next.pathname.endsWith("/customer-display")){
  const local=new URL(location.href);local.search="?monitor=1&"+next.searchParams.toString();
  return nativeOpen(local.toString(),target,features);
 }
 throw Error("격리 검정에서 외부 창 실행을 차단했습니다.");
};
let state=structuredClone(golden.uiInitial),orders=0,redemptions=0;window.__pricingUi={version:2,requests:[],errors:[],redemptions:0,orders:0,state};
const sharedSettingsKey="k99-pricing-ui-격리설정-"+(new URL(location.href).searchParams.get("run")??"기본");
const readSharedSettings=()=>{try{return JSON.parse(localStorage.getItem(sharedSettingsKey)??"null");}catch{return null;}};
window.fetch=async(input,options={})=>{
 const url=String(input instanceof Request?input.url:input),method=options.method??"GET";
 window.__pricingUi.requests.push({url,method});
 if(method==="GET"&&url.endsWith("/workspace")){state.settings=readSharedSettings()??state.settings;return json(state);}
 if(method==="GET"&&(url.includes("monitor")||url.endsWith("/videos/library")))return json({local:false,root:"",individualPath:"",promoPath:"",revision:"격리",warnings:[],slots:[],files:[],message:"격리 검사: 영상 장비 미연결"});
 if(method==="POST"&&url.endsWith("/orders")){
  const data=JSON.parse(options.body);
  if(data.customerId!==golden.uiCustomer.id)throw Error("격리 고객 외 저장 차단");
  const subtotal=data.items.reduce((s,i)=>s+i.price*i.quantity,0);
  if(subtotal!==200000)throw Error("검정 금액은 200,000원만 허용");
  if(orders)throw Error("중복 생성 요청");
  if(data.status==="received"&&data.paymentMethod==="voucher"){
   const order={...golden.uiDirectConfirmed,items:data.items};state.orders.unshift(order);
   orders++;redemptions++;window.__pricingUi.orders=orders;window.__pricingUi.redemptions=redemptions;
   state.customers=state.customers.map(c=>c.id===golden.uiCustomer.id?{...c,balance:order.voucherBalanceAfter}:c);
   return json(order);
  }
  if(data.status!=="draft")throw Error("먼저 가접수 생성 경로를 확인해야 합니다.");
  const order={...golden.uiDraft,items:data.items,paymentMethod:data.paymentMethod};state.orders.unshift(order);orders++;window.__pricingUi.orders=orders;return json(order);
 }
 if(method==="PATCH"&&url.endsWith("/orders/"+golden.uiDraft.id)){
  const data=JSON.parse(options.body),old=state.orders.find(o=>o.id===golden.uiDraft.id);
  if(data.status==="received"&&data.paymentMethod==="voucher"){
   if(!redemptions){redemptions++;Object.assign(old,golden.uiConfirmed,{items:data.items??old.items});state.customers=state.customers.map(c=>c.id===golden.uiCustomer.id?{...c,balance:golden.uiConfirmed.voucherBalanceAfter}:c);}
   window.__pricingUi.redemptions=redemptions;return json(old);
  }
  if(data.status&&data.status!=="draft")throw Error("허용하지 않은 전환");
  Object.assign(old,data);return json(old);
 }
 if(method==="PUT"&&url.endsWith("/settings")){
  const data=JSON.parse(options.body);if(data.discountTiers?.some((t,i)=>i&&t.minTotal<=data.discountTiers[i-1].minTotal))return json({error:"할인 기준 순서를 확인하세요"},400);
  state.settings={...state.settings,...data,settingsRevision:(state.settings.settingsRevision??0)+1};localStorage.setItem(sharedSettingsKey,JSON.stringify(state.settings));return json(state.settings);
 }
 window.__pricingUi.errors.push({url,method});return json({error:"격리 검정에서 실제 API 요청을 차단했습니다."},403);
};
function json(body,status=200){return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});}
const q=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
const monitor=new URL(location.href).searchParams.get("monitor")==="1",settings=new URL(location.href).searchParams.get("settings")==="1";
createRoot(document.getElementById("root")).render(<QueryClientProvider client={q}><TooltipProvider><Router>{monitor?<CustomerDisplay/>:settings?<SettingsPage/>:<Intake/>}<Toaster/></Router></TooltipProvider></QueryClientProvider>);
if(!monitor)document.getElementById("result").textContent="가상 자료 화면 검정 · 실제 DB/카메라/프린터/발송 미연결 · 검정된 서버 응답 재생";
else document.getElementById("result").textContent="가상 고객 안내 화면 · 실제 고객 정보 미사용";
` },
  outfile: path.join(dir, "ui.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") },
  define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true", "process.env.NODE_ENV": '"development"' },
});
fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>할인·정액권 격리 검정</title><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><style>body{padding-top:44px}#result{position:fixed;top:0;left:0;right:0;z-index:99999;background:#fff0bb;color:#111;padding:10px;font-weight:800}</style><div id="result">격리 검정 준비 중</div><div id="root"></div><script type="module" src="./ui.js"></script></html>`);
console.log("/@fs/home/runner/workspace/generated-artifacts/pricing-voucher-check/index.html");

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const folder = path.resolve("generated-artifacts/integrated-customer-ui");
const base = "/@fs" + folder + "/";
fs.mkdirSync(path.join(folder, "api/photos"), { recursive: true });
fs.copyFileSync("generated-artifacts/automatic-import-check/golden.json", path.join(folder, "golden.json"));
for (const [id, title, color] of [
  ["fixture-intake.svg", "접수 사진 검정", "#dbeafe"],
  ["fixture-comparison.svg", "세탁 전후 사진 검정", "#d1fae5"],
  ["fixture-other.svg", "다른 고객 사진", "#fef3c7"],
  ["fixture-delivered.svg", "출고 완료 사진 제외", "#fee2e2"],
  ["fixture-quarantine.svg", "격리 사진 제외", "#e5e7eb"],
]) fs.writeFileSync(path.join(folder, "api/photos", id), `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="320" height="160" fill="${color}"/><text x="160" y="85" text-anchor="middle" font-size="22" fill="#111827">${title}</text></svg>`);
fs.writeFileSync(path.join(folder, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css"><title>명부·미출고·검색 사진 통합 검정</title><body><div id="root"></div><script type="module" src="./fixture.js"></script></body></html>');
await build({
  stdin: { resolveDir: path.resolve("artifacts/k99-v3"), loader: "tsx", contents: `
import React,{useState}from"react";import{createRoot}from"react-dom/client";
import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{Router}from"wouter";
import{TooltipProvider}from"./src/components/ui/tooltip";import{Toaster}from"./src/components/ui/toaster";
import{CustomerRegistry}from"./src/components/management/customer-registry";
import IntakePage from"./src/pages/intake";import DeliveryPage from"./src/pages/delivery";
import{useWorkspace}from"./src/hooks/use-k99";
const golden=await(await fetch("./golden.json")).json();
const other={id:"fixture-other-customer",name:"가상동명",phone:"010-1234-9002",address:"다른 고객 주소",note:"다른 고객 기록",balance:0,visits:0,lastVisit:""};
function decorate(workspace){
 const result=structuredClone(workspace);result.customers.push(other);
 const template=golden.afterHistory.orders.find(o=>o.number==="가상자동-1");
 const owner=result.customers.find(c=>c.phone.replace(/\\D/g,"")==="01000009002");
 result.orders.push({...template,id:"fixture-other-order",number:"가상타인-1",customerId:other.id,customerName:other.name,customerPhone:other.phone,photos:[{...template.photos[0],id:"fixture-other.svg"}]});
 if(owner)result.orders.push({...template,id:"fixture-delivered-order",number:"가상출고완료-1",customerId:owner.id,status:"delivered",photos:[{...template.photos[0],id:"fixture-delivered.svg"}]});
 return result;
}
const saved=sessionStorage.getItem("고객통합격리상태");
window.__integratedFixture={state:saved?JSON.parse(saved):decorate(golden.initial),calls:[],errors:[],download:"",confirmations:0,profileDone:!!saved,historyDone:!!saved};
window.confirm=()=>{window.__integratedFixture.confirmations++;return true;};
const original=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{blob.text().then(text=>window.__integratedFixture.download=text);return original(blob);};
const send=data=>new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}});
const clean=rows=>JSON.stringify(rows.map(({expectedId,expectedProfile,...row})=>row));
window.fetch=async(input,options={})=>{
 const state=window.__integratedFixture,request=input instanceof Request?input:undefined;
 const url=new URL(request?.url??String(input),location.href);
 if(url.pathname.endsWith("/workspace"))return send(state.state);
 if(url.pathname.endsWith("/videos/library"))return send({local:false,slots:[],revision:"격리"});
 if(url.pathname.includes("auto-tags"))return send([]);
 if(url.pathname.includes("capture")&&(options.method??"GET")==="GET")return send({ready:false,state:"local-required",message:"격리 검정: 장치 연결 없음"});
 if(url.pathname.endsWith("/management/customers/import")){
  const data=JSON.parse(options.body??await request?.text()??"{}");state.calls.push(data);
  const history=data.rows.some(row=>row.history),type=history?"history":"profile";
  if(clean(data.rows)!==clean(golden[type+"Rows"])){state.errors.push("실제 API 검정과 다른 요청");throw Error("격리 검정 요청 불일치");}
  if(state[type+"Done"])return send(history?{created:0,updated:0,unchanged:2,ordersCreated:0,ordersSkipped:2}:{created:0,updated:0,unchanged:9});
  state.state=decorate(golden[history?"afterHistory":"afterRoster"]);state[type+"Done"]=true;
  sessionStorage.setItem("고객통합격리상태",JSON.stringify(state.state));
  await new Promise(resolve=>setTimeout(resolve,150));return send(golden[type+"Result"]);
 }
 state.errors.push("차단된 외부 호출: "+url.pathname);return new Response(JSON.stringify({error:"격리 검정에서 실제 API 호출 차단"}),{status:400,headers:{"Content-Type":"application/json"}});
};
function Fixture(){
 const[page,setPage]=useState("registry"),[route,setRoute]=useState("/");const q=useWorkspace();
 const useMemoryRoute=()=>[route,setRoute];
 const select=()=>{const transfer=new DataTransfer();transfer.items.add(new File([golden.csv],"가상통합명부.csv",{type:"text/csv"}));const input=document.querySelector('[data-testid="input-customer-import"]');input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));};
 return <Router hook={useMemoryRoute}><main className="p-4"><h1 className="text-xl font-bold">통합 격리 검정 · 가상 자료만 사용 · 실제 DB 연결 없음</h1>
 <nav className="flex gap-3 my-4"><button className="chip" onClick={()=>setPage("registry")}>통합관리센터 검정</button><button className="chip" onClick={()=>setPage("intake")}>스마트 접수 검색 검정</button><button className="chip" onClick={()=>setPage("delivery")}>완성 대기 출고 검정</button>{page==="registry"&&<button className="chip" onClick={select}>가상 통합 엑셀 선택</button>}</nav>
 {page==="registry"?q.data?<CustomerRegistry customers={q.data.customers} orders={q.data.orders} onOpenOrder={()=>{}}/>:<p>검정 데이터 준비</p>:page==="intake"?<IntakePage/>:<DeliveryPage/>}</main><Toaster/></Router>;
}
const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={client}><TooltipProvider><Fixture/></TooltipProvider></QueryClientProvider>);
` },
  outfile: path.join(folder, "fixture.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") }, define: { "import.meta.env.BASE_URL": JSON.stringify(base), "import.meta.env.DEV": "true" },
});
console.log(base + "index.html");

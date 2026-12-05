import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const folder = path.resolve("generated-artifacts/import-result-ui-check");
fs.mkdirSync(folder, { recursive: true });
fs.copyFileSync("generated-artifacts/automatic-import-check/golden.json", path.join(folder, "golden.json"));
fs.writeFileSync(path.join(folder, "ui.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css"><title>가져오기 결과 표시 검정</title><div id="root"></div><script type="module" src="./ui.js"></script></html>');
await build({
  stdin: { resolveDir: path.resolve("artifacts/k99-v3"), loader: "tsx", contents: `
import React,{useEffect,useRef}from"react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{CustomerRegistry}from"./src/components/management/customer-registry";import{TooltipProvider}from"./src/components/ui/tooltip";import{useWorkspace}from"./src/hooks/use-k99";
const golden=await(await fetch("./golden.json")).json();let workspace=structuredClone(golden.initial);
window.__importResultFixture={calls:[],errors:[]};window.confirm=()=>true;
const send=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==="string"?input:input.url,location.href);
 if(url.pathname.endsWith("/workspace"))return send(workspace);
 if(url.pathname.endsWith("/management/customers/import")){
  const data=JSON.parse(options.body);window.__importResultFixture.calls.push(data);
  const history=data.rows.some(row=>row.history);workspace=structuredClone(golden[history?"afterHistory":"afterRoster"]);
  return send(golden[history?"historyResult":"profileResult"]);
 }
 window.__importResultFixture.errors.push(url.pathname);return send({error:"화면 검정에서는 실제 외부·운영 서버 요청을 차단합니다."},409);
};
function Fixture(){
 const q=useWorkspace(),started=useRef(false);
 useEffect(()=>{
  if(!q.data||started.current)return;started.current=true;
  const timer=setTimeout(()=>{const transfer=new DataTransfer();transfer.items.add(new File([golden.csv],"가상검정명부.csv",{type:"text/csv"}));const input=document.querySelector('[data-testid="input-customer-import"]');input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));},100);
  return()=>clearTimeout(timer);
 },[!!q.data]);
 useEffect(()=>{
  if(new URL(location.href).searchParams.get("dialog")!=="1")return;
  const timer=setInterval(()=>{const label=document.querySelector('[data-testid="text-import-preview"]'),button=document.querySelector('[data-testid="button-customer-import-notices"]');
   if(label?.textContent.startsWith("등록 결과")&&button){clearInterval(timer);button.click();}},100);
  return()=>clearInterval(timer);
 },[]);
 return <main className="p-6 max-w-[1440px] mx-auto"><h1 className="text-xl font-bold mb-4">가상 명부 표시 검정 · 운영 DB 및 외부 서버 미연결</h1>{q.data?<CustomerRegistry customers={q.data.customers} orders={q.data.orders} onOpenOrder={()=>{}}/>:<p>검정 자료를 준비하고 있습니다.</p>}</main>;
}
const query=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={query}><TooltipProvider><Fixture/></TooltipProvider></QueryClientProvider>);
` },
  outfile: path.join(folder, "ui.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") },
  define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true", "process.env.NODE_ENV": '"development"' },
});

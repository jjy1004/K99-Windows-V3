import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const folder = path.resolve("generated-artifacts/automatic-import-ui");
fs.mkdirSync(folder, { recursive: true });
fs.copyFileSync("generated-artifacts/automatic-import-check/golden.json", path.join(folder, "golden.json"));
fs.writeFileSync(path.join(folder, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="/src/index.css"><title>엑셀 자동 저장 격리 검정</title><body><div id="root"></div><script type="module" src="./fixture.js"></script></body></html>');
await build({
  stdin: { resolveDir: path.resolve("artifacts/k99-v3"), loader: "tsx", contents: `
import React,{useState}from"react";import{createRoot}from"react-dom/client";
import{QueryClient,QueryClientProvider}from"@tanstack/react-query";
import{TooltipProvider}from"./src/components/ui/tooltip";
import{CustomerRegistry}from"./src/components/management/customer-registry";
import DeliveryPage from"./src/pages/delivery";
import{useWorkspace}from"./src/hooks/use-k99";
const golden=await(await fetch("./golden.json")).json();
const saved=sessionStorage.getItem("자동명부격리상태");
window.__autoFixture={state:saved?JSON.parse(saved):structuredClone(golden.initial),calls:[],errors:[],download:"",confirmations:0,profileDone:!!saved,historyDone:!!saved};
window.confirm=()=>{window.__autoFixture.confirmations++;return true;};
const original=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{blob.text().then(text=>window.__autoFixture.download=text);return original(blob);};
const send=data=>new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}});
const clean=rows=>JSON.stringify(rows.map(({expectedId,expectedProfile,...row})=>row));
window.fetch=async(input,options={})=>{
 const state=window.__autoFixture,url=new URL(typeof input==="string"?input:input.url,location.href);
 if(url.pathname.endsWith("/workspace"))return send(state.state);
 if(url.pathname.endsWith("/management/customers/import")){
  const data=JSON.parse(options.body);state.calls.push(data);
  const history=data.rows.some(row=>row.history),type=history?"history":"profile";
  if(clean(data.rows)!==clean(golden[type+"Rows"])){state.errors.push("실제 API 검정과 다른 요청");throw Error("격리 검정 요청 불일치");}
  if(state[type+"Done"])return send(history?{created:0,updated:0,unchanged:2,ordersCreated:0,ordersSkipped:2}:{created:0,updated:0,unchanged:9});
  state.state=structuredClone(golden[history?"afterHistory":"afterRoster"]);state[type+"Done"]=true;
  sessionStorage.setItem("자동명부격리상태",JSON.stringify(state.state));
  await new Promise(resolve=>setTimeout(resolve,180));return send(golden[type+"Result"]);
 }
 state.errors.push("차단된 외부 호출: "+url.pathname);throw Error("격리 검정에서 외부 서버 호출 차단");
};
function Fixture(){
 const[page,setPage]=useState("registry");const q=useWorkspace();
 const select=()=>{const transfer=new DataTransfer();transfer.items.add(new File([golden.csv],"가상자동명부.csv",{type:"text/csv"}));const input=document.querySelector('[data-testid="input-customer-import"]');input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));};
 return <main className="p-6"><h1 className="text-xl font-bold">격리 검정 전용 · 운영 DB 연결 없음</h1>
 <nav className="flex gap-3 my-4"><button className="chip" onClick={()=>setPage("registry")}>고객 이력 관리 검정</button><button className="chip" onClick={()=>setPage("delivery")}>완성 대기 출고 검정</button>{page==="registry"&&<button className="chip" onClick={select}>가상 엑셀 명부 선택</button>}</nav>
 {page==="registry"?q.data?<CustomerRegistry customers={q.data.customers} orders={q.data.orders} onOpenOrder={()=>{}}/>:<p>검정 데이터 준비</p>:<DeliveryPage/>}</main>;
}
const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={client}><TooltipProvider><Fixture/></TooltipProvider></QueryClientProvider>);
` },
  outfile: path.join(folder, "fixture.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") }, define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true" },
});
console.log("/@fs" + folder + "/index.html");

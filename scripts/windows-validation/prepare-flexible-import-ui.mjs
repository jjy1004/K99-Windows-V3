import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const folder = path.resolve("generated-artifacts/flexible-import-ui");
fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(path.join(folder, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="/src/index.css"><title>명부 가져오기 격리 검정</title><body><div id="root"></div><script type="module" src="./fixture.js"></script></body></html>');
await build({
  stdin: { resolveDir: path.resolve("artifacts/k99-v3"), loader: "tsx", contents: `
import React,{useState} from "react";import{createRoot}from"react-dom/client";
import{CustomerRegistry}from"./src/components/management/customer-registry";
window.__importFixture={customers:[{id:"fixture-existing",name:"가상기존",phone:"010-9876-0002",address:"기존주소보존",note:"기존메모보존",visits:7,balance:50000}],calls:[],refresh:null,download:"",confirmations:0};
window.confirm=()=>{window.__importFixture.confirmations++;return true;};
const original=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{blob.text().then(text=>window.__importFixture.download=text);return original(blob);};
function Fixture(){const[customers,setCustomers]=useState([...window.__importFixture.customers]);window.__importFixture.refresh=()=>setCustomers([...window.__importFixture.customers]);
const select=()=>{const file=new File(["고객명,연락처,주소,비고,최근 접수일,품목,수량,세탁비\\n가상신규,10-9876-0001,새주소,비고,,셔츠,2,10000\\n가상기존,01098760002,변경주소,변경메모,2026-01-02,상의,,금액미상\\n전화누락,,주소,,,,,\\n가상추가,1098760003,,,,,,"],"가상8열.csv",{type:"text/csv"});const transfer=new DataTransfer();transfer.items.add(file);const input=document.querySelector('[data-testid="input-customer-import"]');input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));};
return <main className="p-6"><h1 className="text-xl font-bold">격리 검정 전용 · 운영 DB 연결 없음</h1><button className="chip my-4" onClick={select}>가상 8열 CSV 선택</button><CustomerRegistry customers={customers} orders={[]} onOpenOrder={()=>{}}/></main>}
createRoot(document.getElementById("root")).render(<Fixture/>);
` },
  outfile: path.join(folder, "fixture.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") },
  plugins: [{
    name: "isolated-import-api",
    setup(builder) {
      builder.onResolve({ filter: /^@workspace\/api-client-react$/ }, () => ({ path: "api", namespace: "import-fixture" }));
      builder.onResolve({ filter: /^(?:@\/hooks\/use-k99|.*\/hooks\/use-k99)$/ }, () => ({ path: "refresh", namespace: "import-fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "import-fixture" }, args => ({ loader: "js", contents: args.path === "refresh"
        ? `export function useRefresh(){return async()=>window.__importFixture.refresh?.();}`
        : `export function useCreateCustomer(){return{isPending:false,mutateAsync:async()=>{throw Error("격리 검정에서 개별 등록은 사용하지 않습니다")}}}
export function useSaveCustomerProfile(){return useCreateCustomer()}
export async function getWorkspace(){return{customers:window.__importFixture.customers}}
export function useImportCustomerProfiles(){return{isPending:false,mutateAsync:async({data})=>{
 const state=window.__importFixture;state.calls.push(data);let created=0,unchanged=0;
 for(const row of data.rows){const existing=state.customers.find(c=>c.phone.replace(/\\D/g,"")===row.phone);
 if(existing){unchanged++;continue;}created++;state.customers.push({id:"fake-"+state.customers.length,name:row.name,phone:row.phone,address:row.address,note:row.note,balance:0,visits:0});}
 await new Promise(resolve=>setTimeout(resolve,200));
 return{created,updated:0,unchanged};
}}}`
      }));
    },
  }],
});
console.log("/@fs" + folder + "/index.html");

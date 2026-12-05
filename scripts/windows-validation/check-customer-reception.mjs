import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = require("esbuild");
const output = path.resolve("generated-artifacts/customer-reception-check");
fs.mkdirSync(output, { recursive: true });
const test = `
import assert from"node:assert/strict";
import fs from"node:fs";
import{DatabaseSync}from"node:sqlite";
process.env.NODE_ENV="test";process.env.K99_TEST_DATA_DIR=${JSON.stringify(output + "/isolated-store")};
const store=await import("./artifacts/api-server/src/lib/k99-store");
const {customerReceptionLookup,lookupNoteEntry,appendLookupNote}=await import("./artifacts/k99-v3/src/lib/intake-lookup");
const {UpdateCustomerBody}=await import("./lib/api-zod/src/index");
const state=store.readState(),customer=state.customers[0], other=state.customers[1];
const before=structuredClone(state);
const original="  기존 특이사항\\n한글 원문 보존 ";
store.transaction(state=>{state.customers.find(c=>c.id===customer.id).note=original;});
const a=lookupNoteEntry("첫날 기록","20261204-777",new Date("2026-12-04T01:02:03Z"));
const b=lookupNoteEntry("다음날 기록",undefined,new Date("2026-12-05T01:02:03Z"));
assert(a.startsWith("[2026-12-04 10:02:03"));
store.updateCustomer(customer.id,{note:appendLookupNote(original,a),expectedNote:original});
const saved=store.readState(),snapshot=JSON.stringify(saved);
assert.throws(()=>store.updateCustomer(customer.id,{address:"변경되면 안 됨",note:appendLookupNote(original,b),expectedNote:original}),/다른 창/);
assert.equal(JSON.stringify(store.readState()),snapshot);
const first=saved.customers.find(c=>c.id===customer.id).note;
const second=appendLookupNote(first,b);
store.updateCustomer(customer.id,{note:second,expectedNote:first});
assert.equal(appendLookupNote(second,b),second);
assert.equal(second,original+"\\n\\n"+a+"\\n\\n"+b);
assert.throws(()=>store.updateCustomer(customer.id,{note:"원문 덮어쓰기 금지",expectedNote:second}),/새 기록/);
assert.throws(()=>appendLookupNote("a".repeat(1999),a),/2,000자/);
assert(!UpdateCustomerBody.safeParse({note:"a".repeat(2001),expectedNote:second}).success);
const after=store.readState();after.customers.find(c=>c.id===customer.id).note=before.customers.find(c=>c.id===customer.id).note;
assert.deepEqual(after,before,"대상 특이사항 외 고객·접수·정산·사진·설정 보존");
const customers=[{...customer,name:"가상수민",phone:"010-0000-1111"},{...other,name:"가상수정",phone:"010-0000-2222"}];
const firstOrder={...state.orders[0],id:"lookup-a",customerId:customer.id,customerName:"가상수민",customerPhone:"010-0000-1111",number:"20261204-777",createdAt:"2026-12-04T01:00:00Z"};
const oldOrder={...firstOrder,id:"lookup-b",number:"20251101-888",createdAt:"2025-11-01T01:00:00Z"};
const rows=[oldOrder,firstOrder];
for(const query of ["가상수민","가상","1111","20261204-777"]){
 const result=customerReceptionLookup(customers,rows,query);
 assert(result.customers.some(c=>c.id===customer.id));
 assert.deepEqual(result.orders.map(o=>o.id),["lookup-a","lookup-b"],query+" 고객의 전체 접수 이력");
}
assert.equal(customerReceptionLookup(customers,rows,"없는고객").customers.length,0);
assert.equal(customerReceptionLookup(customers,rows,"K1111").customers.length,0,"고객 검색에 로그인 규칙 금지");
assert.equal(customerReceptionLookup(customers,[{...firstOrder,manualTag:{customerNumber:3}}],"3").customers[0].id,customer.id);
const many=Array.from({length:45},(_,i)=>({...firstOrder,id:"lookup-"+i}));
assert.equal(customerReceptionLookup(customers,many,"1111").orders.length,45,"40건 이후 이력도 보존");
console.log("통과: 전체 이름·두 글자·전화 끝4자리·접수번호·수기번호 조회 및 전체 고객 이력 연결");
console.log("통과: 한국 날짜 누적·원문 보존·동시 저장 충돌 원자적 거절·재시도 중복 방지·한도 오류 무삭제·관련 외 데이터 보존");
store.closeTestDatabase();
const reopened=new DatabaseSync(${JSON.stringify(output + "/isolated-store/preview.sqlite")});
assert.equal(JSON.parse(reopened.prepare("SELECT body FROM preview_state WHERE id=1").get().body).customers.find(c=>c.id===customer.id).note,second);
reopened.close();fs.rmSync(${JSON.stringify(output + "/isolated-store")},{recursive:true,force:true});
`;
const entry = output + "/store-test.mjs";
await build({ stdin: { contents: test, resolveDir: process.cwd(), loader: "ts" }, outfile: entry,
  bundle: true, platform: "node", format: "esm", logLevel: "silent",
  banner: { js: 'import{createRequire as makeRequire}from"node:module";const require=makeRequire(import.meta.url);' } });
execFileSync(process.execPath, [entry], { stdio: "inherit", timeout: 60000 });
// 1차 실제 접수 컴포넌트 검사·가상 자료 생성을 재사용한다. 실제 API로 전송하지 않는다.
await import("./check-intake-auto-draft.mjs");
const original = fs.readFileSync("artifacts/k99-v3/src/lib/intake-followup.browser-test.tsx", "utf8");
let fixture = original.slice(0, original.indexOf("if (inlineOnly) void"));
assert(fixture.includes('const inlineOnly = new URLSearchParams(location.search).has("inline-intake");'));
fixture = fixture.replace('const inlineOnly = new URLSearchParams(location.search).has("inline-intake");', "const inlineOnly = true;");
fixture = fixture.replace("let failInlineCreate = true;", "let failInlineCreate = false;");
fixture = fixture.replace("customersPreserved: customerSnapshot === JSON.stringify(fixture.customers)", "customersPreserved: fixture.customers.slice(1).every((c, i) => JSON.stringify(c) === JSON.stringify(JSON.parse(customerSnapshot)[i + 1]))");
fixture += `
fixture.customers[0].note="기존 특이사항 원문\\n예전 기록 보존";
const baseOrder=fixture.orders.find(o=>o.customerId===fixture.customers[0].id)!;
fixture.orders.push({...structuredClone(baseOrder),id:"lookup-old-order",number:"20251101-777",createdAt:"2025-11-01T01:00:00Z",note:"이전 접수 당시 메모"});
const originalFetch=window.fetch;
const control={fixture,events,failNext:false,conflictNext:false,loseResponseNext:false};
(window as any).__lookupFixture=control;
window.open=()=>null;
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.href),method=(init.method??"GET").toUpperCase();
 if(method==="PATCH"&&/^\\/api\\/customers\\/[^/]+$/.test(url.pathname)){
   const customer=fixture.customers.find(c=>c.id===url.pathname.split("/").at(-1));
   if(!customer)return json({error:"고객을 찾을 수 없습니다."},404);
   events.push({method,path:url.pathname});
   if(control.failNext){control.failNext=false;showEvents();return json({error:"격리 검사: 저장 연결 실패"},503);}
   if(control.conflictNext){control.conflictNext=false;customer.note+="\\n\\n[2026-12-04 · 다른 창]\\n동시 기록 보존";}
   const data=JSON.parse(String(init.body));
   if(data.expectedNote!==customer.note){showEvents();return json({error:"다른 창에서 특이사항이 추가·변경되었습니다. 다시 저장해 주세요."},409);}
   customer.note=data.note;showEvents();
   if(control.loseResponseNext){control.loseResponseNext=false;throw Error("격리 검사: 저장 후 응답 유실");}
   return json({...customer});
 }
 return originalFetch(input,init);
};
if(new URLSearchParams(location.search).has("preview")) void(async()=>{
 for(let n=0;n<160;n++){
  const open=document.querySelector<HTMLButtonElement>('[data-testid="button-customer-intake-lookup"]');
  if(open){open.click();break;} await new Promise(resolve=>setTimeout(resolve,25));
 }
 for(let n=0;n<160;n++){
  const search=document.querySelector<HTMLInputElement>('[data-testid="input-customer-reception-query"]');
  if(search){
   const two=new URLSearchParams(location.search).get("preview")==="two";
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(search,two?"가상":"가상수민");
   search.dispatchEvent(new Event("input",{bubbles:true}));
   await new Promise(resolve=>setTimeout(resolve,50));
   document.querySelector<HTMLButtonElement>('[data-testid="button-search-customer-reception"]')!.click();
   if(two){
    await new Promise(resolve=>setTimeout(resolve,100));
    const id=fixture.customers[1].id;
    document.querySelector<HTMLButtonElement>('[data-testid="button-reception-customer-'+id+'"]')!.click();
    await new Promise(resolve=>setTimeout(resolve,100));
    const pressed=document.querySelector('[data-testid="button-reception-customer-'+id+'"]')?.getAttribute("aria-pressed")==="true";
    const ownHistory=[...document.querySelectorAll('[data-testid^="reception-history-"]')].every(row=>row.textContent?.includes(fixture.customers[1].name));
    console.log("두 글자 조회 뒤 명시적 고객 선택 검사",JSON.stringify({passed:pressed&&ownHistory&&events.length===0,pressed,ownHistory,writes:events.length}));
    if(!pressed||!ownHistory||events.length)throw Error("후보 고객 선택이 조회 대상에만 적용되지 않았습니다.");
   }
   break;
  }
  await new Promise(resolve=>setTimeout(resolve,25));
 }
})();
`;
await build({ stdin: { contents: fixture, resolveDir: path.resolve("artifacts/k99-v3/src/lib"), loader: "tsx", sourcefile: "customer-reception.browser-test.tsx" },
  outfile: output + "/check.js", bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  tsconfig: "artifacts/k99-v3/tsconfig.json", define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true" } });
fs.copyFileSync("generated-artifacts/intake-auto-draft-check/workspace-fixture.json", output + "/workspace-fixture.json");
fs.writeFileSync(output + "/index.html", '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css?direct"><link rel="stylesheet" href="./check.css"><title>고객 조회·누적 기록 격리 검정</title><div id="root"></div><script type="module" src="./check.js"></script></html>');
console.log("고객 조회 격리 브라우저 경로: /@fs" + output + "/index.html");

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { DEFAULT_STORE_INFORMATION } from "../../lib/k99-core/store-information.mjs";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir = path.resolve("generated-artifacts/store-information-check");
assert.equal(DEFAULT_STORE_INFORMATION.introduction, [
  "세탁에 과학을 더하면, 품격이 달라집니다.",
  "한양대학교 유기나노공학과 정재윤 교수가 연구하고 실천하는 과학적 세탁.",
  "옷의 아름다움과 수명은 물론, 고객의 건강한 일상까지 생각합니다.",
  "단순히 때를 빼는 세탁을 넘어, 옷을 아끼고 사람을 생각하는 프리미엄 세탁.",
  "세탁의 품격은 옷만 깨끗하게 하지 않습니다. 고객의 삶까지 생각합니다.",
].join("\n\n"));
assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "golden.json"), "utf8")).initial.settings.introduction, DEFAULT_STORE_INFORMATION.introduction);
fs.copyFileSync(path.join(dir, "golden.json"), path.join(dir, "ui-golden.json"));
await build({ stdin: { resolveDir: path.resolve("artifacts/k99-v3"), sourcefile: "store-info-ui.tsx", loader: "tsx", contents: `
import React from"react";import{flushSync}from"react-dom";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{Router}from"wouter";
import SettingsPage from"./src/pages/settings";import{TooltipProvider}from"./src/components/ui/tooltip";import{Toaster}from"./src/components/ui/toaster";
import{getGetWorkspaceQueryKey}from"@workspace/api-client-react";
const golden=await(await fetch("./ui-golden.json")).json();let state=structuredClone(golden.initial),step=0,confirm=true,checks=0;
const fields=["phone","introduction","storeDiscountNotice"];const key=["custom","restored","blank"];
window.confirm=()=>confirm;
window.__storeInfoCheck={calls:[],errors:[],passed:false};
window.fetch=async(input,options={})=>{
 const url=String(input instanceof Request?input.url:input);
 if(url.endsWith("/workspace"))return new Response(JSON.stringify(state),{headers:{"Content-Type":"application/json"}});
 if(url.endsWith("/settings")&&options.method==="PUT"){
  const data=JSON.parse(options.body),next=golden[key[step]];
  if(!next||fields.some(k=>data[k]!==next[k]))throw Error("검정된 설정 요청과 다릅니다.");
  for(const k of ["discountEnabled","discountMinTotal","discountPercent","archiveRoot","intakePhotoPath","comparisonPhotoPath","footswitchKey","bankAccount","bankHolder","storeName"])if(JSON.stringify(data[k])!==JSON.stringify(golden.initial.settings[k]))throw Error("무관한 설정 변경: "+k);
  window.__storeInfoCheck.calls.push(data);state={...state,settings:next};step++;
  return new Response(JSON.stringify(next),{headers:{"Content-Type":"application/json"}});
 }
 window.__storeInfoCheck.errors.push(url);throw Error("실제 API 요청 차단: "+url);
};
const q=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});const root=createRoot(document.getElementById("root"));
const show=(key="first")=>flushSync(()=>root.render(<QueryClientProvider client={q}><TooltipProvider><Router><SettingsPage key={key}/><Toaster/></Router></TooltipProvider></QueryClientProvider>));
const until=async(f)=>{for(let i=0;i<400;i++){if(f())return;await new Promise(r=>setTimeout(r,15));}throw Error("화면 갱신 대기 초과: "+JSON.stringify({step,checks,matching:["initial","custom","restored","blank"].filter(k=>same(k==="initial"?golden.initial.settings:golden[k]))}));};
const el=id=>document.querySelector('[data-testid="'+id+'"]');
const fieldIds=["input-store-phone","input-introduction","input-store-discount-notice"];
const same=s=>fieldIds.every((id,i)=>el(id)?.value===s[fields[i]]);
const click=id=>el(id).click();
const change=(id,value)=>{const input=el(id),p=input instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,"value").set.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));};
show();
try{
 await until(()=>el("tab-settings-store"));click("tab-settings-store");await until(()=>el("input-introduction"));if(!same(golden.initial.settings)||el("input-introduction").rows!==9||el("input-introduction").labels[0].textContent!=="매장 소개 기본 글")throw Error("초기 기본값·문단 표시 불일치");checks++;
 fieldIds.forEach((id,i)=>change(id,golden.custom[fields[i]]));await until(()=>!el("button-save-section").disabled);click("button-save-section");await until(()=>step===1&&el("button-save-section").disabled&&!el("button-introduction-default").disabled);if(!same(golden.custom))throw Error("사용자 수정 저장 실패");checks++;
 confirm=false;click("button-introduction-default");if(!same(golden.custom)||step!==1)throw Error("소개 글 기본값 취소 시 입력 변경");checks++;
 confirm=true;click("button-introduction-default");await until(()=>el("input-introduction").value===golden.initial.settings.introduction);
 if(el("input-store-phone").value!==golden.custom.phone||el("input-store-discount-notice").value!==golden.custom.storeDiscountNotice||step!==1)throw Error("소개 글 기본값이 다른 설정을 변경하거나 자동 저장함");checks++;
 click("button-section-revert");await until(()=>same(golden.custom));checks++;
 confirm=false;click("button-store-defaults");if(!same(golden.custom)||step!==1)throw Error("취소했는데 값 변경");checks++;
 confirm=true;click("button-store-defaults");await until(()=>same(golden.restored));if(step!==1)throw Error("기본값 불러오기가 자동 저장함");checks++;
 click("button-section-revert");await until(()=>same(golden.custom));checks++;
 click("button-store-defaults");await until(()=>same(golden.restored));click("button-save-section");await until(()=>step===2&&el("button-save-section").disabled&&!el("button-introduction-default").disabled);checks++;
 fieldIds.forEach(id=>change(id,""));await until(()=>!el("button-save-section").disabled);click("button-save-section");await until(()=>step===3&&el("button-save-section").disabled&&!el("button-introduction-default").disabled);if(!same(golden.blank))throw Error("빈값 저장 실패");checks++;
 show("blank-remount");await until(()=>el("tab-settings-store"));click("tab-settings-store");await until(()=>el("input-introduction"));if(!same(golden.blank))throw Error("재진입 때 빈값 덮어씀");checks++;
 state=structuredClone(golden.initial);q.setQueryData(getGetWorkspaceQueryKey(),state);show("default-preview");await until(()=>el("tab-settings-store"));click("tab-settings-store");await until(()=>el("input-introduction")&&same(golden.initial.settings));
 window.__storeInfoCheck.passed=true;window.__storeInfoCheck.checks=checks;document.getElementById("result").textContent="화면 검사 "+checks+"개 통과 · 수정/저장·기본값 취소/불러오기·되돌리기·빈값 재진입 · 실제 DB 연결 없음";
}catch(e){document.getElementById("result").textContent="검사 실패: "+e.message;window.__storeInfoCheck.errors.push(e.message);}
` }, outfile: path.join(dir, "ui.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") }, define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true", "process.env.NODE_ENV": '"development"' } });
fs.writeFileSync(path.join(dir, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css"><style>body{padding:60px 16px 16px}#result{position:fixed;top:0;left:0;right:0;z-index:99999;padding:12px;background:#fff1c7;color:#111;font-weight:800}*{animation:none!important;transition:none!important}</style><title>매장 정보 격리 검정</title><div id="result">매장 정보 격리 검사 중 · 실제 DB 연결 없음</div><div id="root"></div><script type="module" src="./ui.js"></script></html>');
console.log("/@fs/home/runner/workspace/generated-artifacts/store-information-check/index.html");

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const out = path.resolve("generated-artifacts/xprinter-audit");
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `
import assert from"node:assert/strict";import fs from"node:fs";import{silentTagPages}from"./artifacts/k99-v3/src/lib/silent-tag-image";
let scenario="",removed=0,canvasCalls=0,frame;
globalThis.window={setTimeout:(fn)=>setTimeout(fn,10),clearTimeout};
globalThis.document={createElement:()=>frame={style:{},setAttribute(){},remove(){removed++;},contentDocument:{fonts:{get ready(){return scenario==="font-hang"?new Promise(()=>{}):scenario==="font-error"?Promise.reject(Error("합성 글꼴 오류")):Promise.resolve();}},createElement:()=>({}),head:{appendChild(){}},querySelectorAll:()=>scenario==="empty"?[]:Array.from({length:scenario==="too-many"?1000:2},()=>({children:[],scrollHeight:scenario==="tall"?500:227,clientHeight:227,scrollWidth:scenario==="wide"?500:114,clientWidth:114,getBoundingClientRect:()=>({width:114,height:227})}))}},body:{appendChild(){if(scenario!=="frame-hang")queueMicrotask(()=>{if(scenario==="no-document")frame.contentDocument=null;frame.onload();});}}};
globalThis.__tagCanvas=async()=>{canvasCalls++;if(scenario==="canvas-hang")return new Promise(()=>{});if(scenario==="canvas-error")throw Error("합성 이미지 오류");return{toDataURL:()=> "data:image/png;base64,격리"};};
const report=[];for(scenario of["normal","empty","too-many","tall","wide","font-hang","font-error","canvas-hang","canvas-error","frame-hang","no-document"]){
 removed=canvasCalls=0;if(scenario==="normal")assert.equal((await silentTagPages("<html><head></head><body></body></html>")).length,2);else await assert.rejects(silentTagPages("<html></html>"));
 assert.equal(removed,1,"모든 종료 경로에서 iframe 정리");if(["wide","tall","empty","too-many","font-hang","font-error","no-document","frame-hang"].includes(scenario))assert.equal(canvasCalls,0);
 report.push({name:scenario,passed:true});
}fs.writeFileSync("generated-artifacts/xprinter-audit/render-unit-results.json",JSON.stringify(report,null,2));console.log("이미지 준비·넘침·시간 초과·정리 "+report.length+"개 통과");
` }, outfile: out + "/render-unit.mjs", platform: "node", format: "esm", bundle: true, logLevel: "silent",
  plugins: [{ name: "장비와 브라우저 차단", setup(builder) {
    builder.onResolve({ filter: /^html-to-image$/ }, () => ({ path: "canvas", namespace: "fake" }));
    builder.onLoad({ filter: /.*/, namespace: "fake" }, () => ({ contents: "export const toCanvas=(...args)=>globalThis.__tagCanvas(...args);", loader: "js" }));
  } }] });
execFileSync(process.execPath, [out + "/render-unit.mjs"], { stdio: "inherit", timeout: 30000 });
await build({ stdin: { resolveDir: process.cwd(), contents: `
import{silentTagPages}from"./artifacts/k99-v3/src/lib/silent-tag-image";
import{singleItemTagHtml}from"./artifacts/k99-v3/src/lib/single-item-tag";
import{renderTagHtml}from"./lib/k99-core/tags.mjs";
window.print=()=>{throw Error("실물 인쇄 차단");};
const createElement=document.createElement.bind(document);document.createElement=(name,...args)=>{const el=createElement(name,...args);if(name==="iframe"){const remove=el.remove.bind(el);el.remove=()=>{console.log("K99_TAG_METRICS",JSON.stringify([...el.contentDocument.querySelectorAll("section.t")].map(t=>({height:[t.clientHeight,t.scrollHeight],width:[t.clientWidth,t.scrollWidth],children:[...t.children].map(c=>[c.className,c.offsetHeight])}))));remove();};}return el;};
const settings={storeName:"격리 합성 매장",labelPrinter:"Xprinter XP-TT374B",tagMode:"generate-only"};
const order={id:"가상접수",number:"검정-20261207-001",customerName:"김점주 & ①",customerPhone:"01000001111",createdAt:"2026-12-07T00:00:00Z",items:[{id:"item-1",name:"셔츠 & 린넨 ①",quantity:2,material:"면",color:"흰색",price:12000}]};
const result=[];async function check(name,html,reject=false){try{const pages=await silentTagPages(html);if(reject)throw Error("범위 초과를 차단하지 못함");const images=await Promise.all(pages.map(src=>new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve([i.width,i.height]);i.onerror=reject;i.src=src;})));if(images.some(([w,h])=>w!==354||h!==709))throw Error("PNG 크기 오류");result.push({name,passed:true,pages:pages.length,dimensions:images});
const img=new Image();img.src=pages[0];img.style="height:450px;width:auto;border:2px solid #18314e;margin:12px";document.querySelector("#sheets").append(img);
}catch(e){if(!reject||!e.message.includes("30×60mm 규격을 넘습니다"))throw e;result.push({name,passed:true,blocked:e.message});}}
async function run(){
 await check("촬영 자동 태그 한글·특수문자·수량 2장",renderTagHtml(order,settings));
 await check("사진 없는 품목별 단일 세로 태그",singleItemTagHtml(order,"item-1",settings));
 await check("긴 고객명 세로 넘침 차단",renderTagHtml({...order,customerName:"가나다라마바사아자차카타파하".repeat(12)},settings),true);
 await check("긴 품목명 세로 넘침 차단",renderTagHtml({...order,items:[{...order.items[0],name:"긴품목".repeat(150)}]},settings),true);
 await check("가로 넘침 차단",renderTagHtml(order,settings).replace("</head>","<style>.qr{min-width:80mm!important}</style></head>"),true);
 document.querySelector("#result").textContent=JSON.stringify({passed:true,tests:result},null,2);console.log("K99_XPRINTER_RENDER_RESULT "+JSON.stringify({passed:true,tests:result}));
}
run().catch(error=>{document.querySelector("#result").textContent=error.stack;console.error("K99_XPRINTER_RENDER_FAILED",error);});
` }, outfile: out + "/render-browser.js", platform: "browser", format: "esm", bundle: true, logLevel: "silent" });
fs.writeFileSync(out + "/render.html", '<!doctype html><html lang="ko"><meta charset="utf-8"><title>Xprinter 격리 태그 이미지 검사</title><style>body{font:20px sans-serif;margin:24px}h1{font-size:28px}pre{font:16px sans-serif;white-space:pre-wrap;padding:16px;background:#edf5ee}#sheets{display:flex}</style><h1>Xprinter 태그 이미지 · 합성 자료 격리 검사</h1><p>실제 프린터·DB를 사용하지 않고 PNG 생성과 범위 초과 차단을 검사합니다.</p><pre id="result">검사 중…</pre><div id="sheets"></div><script type="module" src="./render-browser.js"></script></html>');
console.log("브라우저 검사: /@fs" + out + "/render.html");

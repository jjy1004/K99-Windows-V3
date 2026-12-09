import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const output = path.resolve("generated-artifacts/xprinter-audit");
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const banner = { js: 'import{createRequire as makeRequire}from"node:module";const require=makeRequire(import.meta.url);' };
const suites = ["k99-tag-silent", "k99-item-tag-silent", "k99-auto-tags", "k99-manual-tags", "k99-manual-tags-storage", "k99-capture-completion"];
const reports = [];
for (const name of suites) {
  const file = output + "/" + name + ".mjs";
  await build({ entryPoints: ["artifacts/api-server/src/lib/" + name + ".test.ts"], outfile: file, platform: "node", format: "esm", bundle: true, banner, logLevel: "silent" });
  const isolatedRoot = path.join(output, "suite-" + name);
  if (fs.existsSync(isolatedRoot)) throw Error("이전 검사 폴더와 구분할 새 경로가 필요합니다: " + name);
  const text = execFileSync(process.execPath, [file], { encoding: "utf8", timeout: 90000, env: { ...process.env, NODE_ENV: "test", K99_TEST_DATA_DIR: isolatedRoot } });
  if (fs.existsSync(isolatedRoot)) fs.rmSync(isolatedRoot, { recursive: true, force: true });
  console.log(text.trim()); reports.push({ name, passed: true });
}
for (const name of ["single-item-tag", "single-item-tag-silent"]) {
  const file = output + "/" + name + ".mjs";
  await build({ entryPoints: ["artifacts/k99-v3/src/lib/" + name + ".test.ts"], outfile: file, platform: "node", format: "esm", bundle: true, banner, logLevel: "silent" });
  console.log(execFileSync(process.execPath, [file], { encoding: "utf8", timeout: 90000 }).trim());
  reports.push({ name, passed: true });
}
await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `
import assert from"node:assert/strict";import fs from"node:fs";import path from"node:path";import os from"node:os";import{randomUUID}from"node:crypto";
import{tagPng}from"./artifacts/api-server/src/lib/__tests__/tag-png";import{renderTagHtml}from"./lib/k99-core/tags.mjs";import{receiptHtml,PAY_LABEL}from"./artifacts/k99-v3/src/lib/k99";
process.env.NODE_ENV="test";const root=path.resolve("generated-artifacts/xprinter-audit/db-"+randomUUID());process.env.K99_TEST_DATA_DIR=root;
const store=await import("./artifacts/api-server/src/lib/k99-store"),tags=await import("./artifacts/api-server/src/lib/k99-tags");
const{printAutoTagSilently,validateSilentTagPages}=await import("./artifacts/api-server/src/lib/k99-tag-silent");
const{printItemTagSilently}=await import("./artifacts/api-server/src/lib/k99-item-tag-silent");
const report=[];const ok=(name)=>{report.push({name,passed:true});};const png=tagPng(),page="data:image/png;base64,"+png.toString("base64");
function fixture(quantity=2){const id=randomUUID(),orderId=randomUUID(),itemId=randomUUID();store.transaction(s=>{s.settings.labelPrinter="Xprinter XP-TT374B";s.settings.tagEnabled=true;s.settings.laundryTagMode="label";
 const base=s.orders[0],item={...base.items[0],id:itemId,name:"셔츠 & 린넨 <특수> ①",quantity,price:12000,material:"면",color:"흰색"};
 const order={...base,id:orderId,customerName:"김점주 & <가상> ①",customerPhone:"01000001111",number:"가상-"+id,items:[item],photos:[],status:"draft",archivedAt:undefined,inspectionErrorAt:undefined,historyImport:undefined};s.orders.push(order);
 const file=tags.autoTagFilePath(id);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,renderTagHtml(order,s.settings));(s.autoTags??=[]).push({id,orderId,itemId,firstPhotoId:"합성-사진",orderNumber:order.number,itemName:item.name,createdAt:new Date().toISOString(),autoRequestedAt:new Date().toISOString()});});
 const o=store.readState().orders.find(o=>o.id===orderId),item=o.items[0];return{id,orderId,itemId,order:o,input:{silent:true,pages:[page],itemStamp:JSON.stringify([item.id,item.name,item.quantity,item.material??"",item.color??""])}};}
try{
 assert.equal(store.dataRoot,root);
 validateSilentTagPages([page]);ok("완전한 354×709 PNG 허용");
 const header=Buffer.alloc(33);png.subarray(0,33).copy(header);const corrupted=Buffer.from(png);corrupted[corrupted.length-1]^=1;
 const invalid=[header,corrupted,png.subarray(0,-12),Buffer.alloc(400001),Buffer.from("가짜 PNG")];
 for(const [i,b]of invalid.entries()){assert.throws(()=>validateSilentTagPages(["data:image/png;base64,"+b.toString("base64")]));ok("손상·잘림·위조 PNG 차단 "+i);}
 const invalidJob=fixture(1),beforeInvalid=fs.readdirSync(path.join(root,"tag-documents"),{recursive:true});
 await assert.rejects(printItemTagSilently(invalidJob.orderId,invalidJob.itemId,{...invalidJob.input,pages:["data:image/png;base64,"+header.toString("base64")]},{platform:"win32",run:async()=>assert.fail("장비 호출 금지")}));
 assert.deepEqual(fs.readdirSync(path.join(root,"tag-documents"),{recursive:true}),beforeInvalid);ok("잘못된 PNG는 출력·잠금·시도 기록 전에 거절");
 const failed=fixture(1),mk=fs.mkdtempSync;fs.mkdtempSync=()=>{throw Error("합성 임시 폴더 권한 거절");};
 try{assert.equal((await printItemTagSilently(failed.orderId,failed.itemId,failed.input,{platform:"win32",run:async()=>assert.fail("장비 호출 금지")})).state,"failed");}finally{fs.mkdtempSync=mk;}
 assert.equal((await printItemTagSilently(failed.orderId,failed.itemId,failed.input,{platform:"win32",run:async()=>'{\"state\":\"submitted\",\"message\":\"합성 재시도\"}'})).state,"submitted");ok("전송 전 임시 폴더 실패·안전한 재시도");
 const cleanup=fixture(1),rm=fs.rmSync;let temporary="";fs.rmSync=(folder,...args)=>{if(String(folder).includes("k99-label-")){temporary=String(folder);throw Error("합성 임시 정리 거절");}return rm(folder,...args);};
 try{assert.equal((await printItemTagSilently(cleanup.orderId,cleanup.itemId,cleanup.input,{platform:"win32",run:async()=>'{\"state\":\"submitted\",\"message\":\"합성 전달\"}'})).state,"submitted");}finally{fs.rmSync=rm;if(temporary)rm(temporary,{recursive:true,force:true});}ok("임시 파일 정리 실패가 대기열 전달 성공을 덮지 않음");
 const many=fixture(3),before=structuredClone(store.readState());let calls=0;
 const run=async(_s,input)=>{calls++;assert.equal(input.printer,"Xprinter XP-TT374B");assert(input.pages.every(f=>fs.readFileSync(f).equals(png)));await new Promise(r=>setTimeout(r,10));return'{\"state\":\"submitted\",\"message\":\"가상 전달\"}';};
 const rows=await Promise.all(Array.from({length:40},()=>printItemTagSilently(many.orderId,many.itemId,{...many.input,unitIndex:1},{platform:"win32",run})));
 assert.equal(calls,1);assert.equal(rows.filter(r=>r.state==="submitted").length,1);ok("동일 수량 40개 동시 호출 중 한 번만 전달");
 assert.equal((await printAutoTagSilently(many.id,{silent:true,pages:[page,page,page]},{platform:"win32",run:async(s,input)=>{assert.deepEqual(input.pages.map(f=>path.basename(f)),["2.png","3.png"]);return run(s,input);}})).state,"submitted");
 assert.equal(calls,2);assert.equal((await printItemTagSilently(many.orderId,many.itemId,{...many.input,unitIndex:2},{platform:"win32",run})).state,"already-submitted");assert.equal(calls,2);ok("사진 없는 발행↔촬영 자동 발행 수량 1·2·3 교차 중복 차단");
 assert.deepEqual(store.readState(),before);ok("고객·접수·정액권·품목·사진·수기 번호·설정 원문 보존");
 for(const method of["cash","card","transfer","voucher","unpaid"]){
  const order={...many.order,paymentMethod:method,total:36000,subtotal:36000,discountAmount:0};
  const receipt=receiptHtml(order,store.readState().settings);assert(receipt.includes("36,000원"));assert(receipt.includes(PAY_LABEL[method]));assert(receipt.includes("김점주 &amp; &lt;가상&gt; ①"));assert(receipt.includes("셔츠 &amp; 린넨 &lt;특수&gt; ①"));ok("접수증 금액·결제·한글·특수문자 "+method);
 }
 for(const printer of["Xprinter XP-TT374B","TSC","xprinter xp-tt374b","매장 라벨 & \\"전용\\"",""]){const html=renderTagHtml(many.order,{...store.readState().settings,labelPrinter:printer});assert.equal((html.match(/<section class="t">/g)||[]).length,3);assert(html.includes("30mm 45mm"));assert(html.includes("charset=\\"utf-8\\""));assert(!html.includes("<특수>"));assert(!html.includes("window.print"));ok("태그 문서 메타·이스케이프·3장·무인 출력 "+printer);}
 fs.writeFileSync("generated-artifacts/xprinter-audit/service-results.json",JSON.stringify({passed:true,tests:report,shopDatabaseOpened:false,realPrinterCalled:false},null,2));console.log("추가 서비스 검사 "+report.length+"개 통과");
}finally{store.closeTestDatabase();fs.rmSync(root,{recursive:true,force:true});}
` }, outfile: output + "/service.mjs", platform: "node", format: "esm", bundle: true, banner, logLevel: "silent" });
execFileSync(process.execPath, [output + "/service.mjs"], { stdio: "inherit", timeout: 90000 });
fs.writeFileSync(output + "/regression-results.json", JSON.stringify(reports, null, 2));

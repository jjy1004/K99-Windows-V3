import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const ui = createRequire(path.resolve("artifacts/k99-v3/package.json"));
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const output = path.resolve("generated-artifacts/flexible-import-check");
fs.mkdirSync(output, { recursive: true });
await build({
  stdin: { resolveDir: process.cwd(), contents: String.raw`
import assert from "node:assert/strict";
import fs from "node:fs";import path from "node:path";import {randomUUID} from "node:crypto";
import * as XLSX from "@e965/xlsx";
import {readCustomerSource,previewCustomerSource,customerColumns,parseCsv} from "./artifacts/k99-v3/src/lib/customer-workbook";
import {runCustomerImport} from "./artifacts/k99-v3/src/lib/customer-import-runner";
import {importPhone} from "./lib/k99-core/import-values.mjs";
process.env.NODE_ENV="test";
const fixture=path.resolve("generated-artifacts/flexible-import-check","db-"+randomUUID());
process.env.K99_TEST_DATA_DIR=fixture;
const store=await import("./artifacts/api-server/src/lib/k99-store");
const management=await import("./artifacts/api-server/src/lib/k99-management");
const initial=store.readState();
let checks=0,sequence=0;const ok=()=>checks++;
const read=async(text,name="명부.csv")=>readCustomerSource(new File([text],name));
const preview=(s,history=false,cols=customerColumns(s.sheets[0].table[0]))=>previewCustomerSource(s,store.readState().customers,0,cols,history);
const run=async(p,history=false,extra={})=>runCustomerImport(p,new Set(p.rows.flatMap((_,i)=>p.issues[i].length?[]:[i])),{
 requestId:"검정-"+(++sequence),updateExisting:false,includeHistory:history,
 submit:async data=>management.importCustomerProfiles(data),loadCustomers:async()=>store.readState().customers,...extra});
const headers=["고객명","연락처","주소","비고","최근 접수일","품목","수량","세탁비","진행 상태","접수번호"];
try{
 for(const phone of ["010-1234-5678","01012345678","10-1234-5678","1012345678"," 10 1234 5678 "]){assert.equal(importPhone(phone),"01012345678");ok();}
 const csv='고 객 명(필수);연 락 처;주소;비고\r\n홍길동;1012345678;과천;"쉼표, 세미콜론; 보존"';
 let s=await read(csv);let p=preview(s);assert.equal(p.rows.length,1);assert.equal(p.rows[0].name,"홍길동");assert.equal(p.rows[0].phone,"01012345678");assert.equal(p.rows[0].note,"쉼표, 세미콜론; 보존");assert.equal(p.issues[0].length,0);ok();
 s=await read("\uFEFF이름\t전화번호\n탭고객\t1012345679","탭.tsv");assert.equal(preview(s).rows[0].phone,"01012345679");ok();
 const cp=new Uint8Array([0xc0,0xcc,0xb8,0xa7,44,0xc0,0xfc,0xc8,0xad,0xb9,0xf8,0xc8,0xa3,10,0xc8,0xab,0xb1,0xe6,0xb5,0xbf,44,...new TextEncoder().encode("1012345680")]);
 s=await read(cp);assert.equal(preview(s).rows[0].name,"홍길동");assert(s.notices.some(v=>v.includes("CP949")));ok();
 const utf16=Buffer.concat([Buffer.from([255,254]),Buffer.from("이름,전화번호\n유니코드,1012345681","utf16le")]);
 assert.equal(preview(await read(utf16)).rows[0].name,"유니코드");ok();
 s=await read("과천 고객 자료\n\n고객 성명,휴대폰 번호\n제목검정,1012345682");assert.equal(s.sheets[0].headerLine,3);assert.equal(preview(s).rows.length,1);ok();
 const wide=Array.from({length:125},(_,i)=>"모르는열"+i);wide[2]="성함";wide[124]="연락처";
 const values=Array(125).fill("기타");values[2]="다열검정";values[124]="1012345683";
 p=preview(await read(wide.join(",")+"\n"+values.join(",")));assert.equal(p.issues[0].length,0);assert.equal(p.metadata[0].raw.length,125);ok();
 s=await read("무헤더,1012345684\n무제목,1012345685");assert.equal(s.sheets[0].headerLine,0);assert.equal(preview(s).rows.length,2);ok();
 const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headers,["엑셀검정",1012345686,"과천","원본",46360,"셔츠",2,12000,"","A"]]),"고객 자료");
 for(const [type,extension] of [["xlsx","xlsx"],["biff8","xls"],["xlsb","xlsb"],["ods","ods"]]){
  const bytes=XLSX.write(book,{type:"array",bookType:type});s=await read(new Uint8Array(bytes),"검정."+extension);
  p=preview(s,true);assert.equal(p.rows[0].name,"엑셀검정");assert.equal(p.rows[0].phone,"01012345686");assert.equal(p.issues[0].length,0);assert(p.rows[0].history);ok();
 }
 const eight=[headers.slice(0,8).join(","),"부분매핑,1012345690,과천,참고,2026-01-02,셔츠,3,15000"].join("\n");
 p=preview(await read(eight),true);assert.equal(customerColumns(headers).length,10);assert.equal(p.rows[0].history.quantity,3);assert.equal(p.rows[0].history.status,"ready");assert.equal(p.metadata[0].sourceStatus,"확인 불가");assert.equal(p.issues[0].length,0);ok();
 const incomplete=[headers.join(","),"날짜없음,1012345691,과천,원본,,셔츠,2,10000,,","수량없음,1012345692,과천,,2026-01-02,셔츠,,10000,,","금액없음,1012345693,과천,,2026-01-02,셔츠,2,,,","정상고객,1012345694,과천,,2026-01-02,셔츠,2,10000,,R1","번호오류,번호없음,과천,,,,,,,"].join("\n");
 p=preview(await read(incomplete),true);assert.deepEqual(p.issues.map(v=>v.length>0),[false,false,false,false,true]);assert(p.rows.slice(0,3).every(v=>!v.history));assert.equal(p.rows[3].history.quantity,2);ok();
 let report=await run(p,true);assert.equal(report.created,4);assert.equal(report.ordersCreated,1);assert.equal(report.rows[4].roster,"명부 보류");assert(store.readState().customers.find(c=>c.name==="날짜없음").note.includes("셔츠"));ok();
 report=await run(preview(await read(incomplete),true),true);assert.equal(report.created,0);assert.equal(report.ordersCreated,0);assert.equal(report.ordersSkipped,1);ok();
 s=await read("이름,전화번호,주소,비고\n장문검정,1012345695,"+"가".repeat(301)+","+"나".repeat(2001));p=preview(s);assert.equal(p.issues[0].length,0);assert.equal(p.rows[0].address,"");assert.equal(p.rows[0].note,"");assert.equal(p.warnings[0].length,2);ok();
 s=await read("이름,전화번호\n중복검정,1012345696\n중복검정,10-1234-5696");report=await run(preview(s));assert.equal(report.created,1);ok();
 p=preview(await read("이름,전화번호\n다른이름,1012345697\n서로다름,10-1234-5697"));assert(p.issues.every(v=>v.length));report=await run(p);assert.equal(report.created,0);ok();
 const existing=store.createCustomer({name:"기존고객",phone:"010-1234-5698",address:"기존 주소",note:"보존"});
 const protectedProfile=store.readState().customers.find(c=>c.id===existing.id);
 report=await run(preview(await read("이름,전화번호,주소,비고\n기존고객,1012345698,새주소,새메모")));assert.equal(report.updated,0);assert.deepEqual(store.readState().customers.find(c=>c.id===existing.id),protectedProfile);ok();
 store.transaction(state=>{state.customers.find(c=>c.id===existing.id).phone="1012345698";});
 report=await run(preview(await read("이름,전화번호\n기존고객,01012345698")));assert.equal(report.created,0);assert.equal(store.readState().customers.filter(c=>c.name==="기존고객").length,1);ok();
 p=preview(await read("이름,전화번호\n분리첫째,1012345701\n분리거절,1012345702\n분리마지막,1012345703"));
 let progress;
 report=await run(p,false,{progress:v=>progress=v,submit:async data=>{if(data.rows.some(r=>r.phone==="01012345702"))throw Object.assign(Error("이 행 충돌"),{status:409});return management.importCustomerProfiles(data);}});
 assert.equal(report.created,2);assert(report.rows[1].roster.includes("보류"));assert.equal(progress.done,3);assert(store.readState().customers.some(c=>c.name==="분리마지막"));ok();
 const stale=store.createCustomer({name:"동시편집",phone:"010-1234-5712",address:"옛주소",note:"보존"});
 p=preview(await read("이름,전화번호,주소\n앞신규,1012345713,앞주소\n동시편집,1012345712,덮어쓰기시도\n뒤신규,1012345714,뒤주소"));
 store.transaction(state=>{state.customers.find(c=>c.id===stale.id).address="다른 창 최신주소";});
 report=await run(p,false,{updateExisting:true});assert.equal(report.created,2);assert(report.rows[1].roster.includes("보류"));assert.equal(store.readState().customers.find(c=>c.id===stale.id).address,"다른 창 최신주소");ok();
 const retryPreview=preview(await read("이름,전화번호\n응답첫째,1012345704\n응답둘째,1012345705"));let lost=true;
 const retryOptions={requestId:"응답유실-같은요청",submit:async data=>{const r=management.importCustomerProfiles(data);if(lost){lost=false;throw TypeError("응답 유실");}return r;}};
 report=await run(retryPreview,false,retryOptions);assert(report.rows.every(r=>r.roster.includes("재확인")));
 const count=store.readState().customers.length;report=await run(retryPreview,false,retryOptions);assert.equal(store.readState().customers.length,count);assert.equal(report.created,2);ok();
 const sameReceipt=[headers.join(","),"묶음고객,1012345706,,,2026-02-01,셔츠,1,5000,,","묶음고객,1012345706,,,2026-02-01,바지,,6000,,"].join("\n");
 report=await run(preview(await read(sameReceipt),true),true);assert.equal(report.created,1);assert.equal(report.ordersCreated,0);assert(report.rows.every(r=>r.history.includes("보류")));ok();
 const missingReady="고객명,연락처,완성일,품목,수량,금액\n완성묶음,1012345707,2026-02-01,셔츠,1,5000\n완성묶음,1012345707,2026-02-01,바지,,6000";
 report=await run(preview(await read(missingReady),true),true);assert.equal(report.ordersCreated,0);ok();
 s=await read('이름,전화번호\n"깨진행,1012345708\n후속정상,1012345709');p=preview(s);assert.equal(p.rows.length,2);assert(p.issues[0].length);assert.equal(p.issues[1].length,0);report=await run(p);assert.equal(report.created,1);ok();
 const formulaBook=XLSX.utils.book_new();const formulaSheet=XLSX.utils.aoa_to_sheet([["이름","전화번호","비고"],["수식검정","1012345710",""]]);formulaSheet.C2={t:"n",f:"1+1",v:2};XLSX.utils.book_append_sheet(formulaBook,formulaSheet,"수식");
 p=preview(await read(new Uint8Array(XLSX.write(formulaBook,{type:"array",bookType:"xlsx"})),"수식.xlsx"));assert.equal(p.issues[0].length,0);assert.equal(p.rows[0].note,"");assert(p.warnings[0].some(v=>v.includes("수식")));ok();
 assert.deepEqual(parseCsv('이름,전화번호,비고\n줄바꿈,1012345711,"줄1\n줄2"')[1],["줄바꿈","1012345711","줄1\n줄2"]);ok();
 const uncertain=[headers.join(","),"기간미상,1012345715,,,2026-02-01,셔츠,1,5000,,","기간미상,1012345715,,,,바지,1,6000,,"].join("\n");
 report=await run(preview(await read(uncertain),true),true);assert.equal(report.created,1);assert.equal(report.ordersCreated,0);ok();
 p=preview(await read(headers.join(",")+"\n미상상태,1012345716,,,2026-02-01,셔츠,1,5000,알수없는상태,"),true);assert(p.metadata[0].sourceStatus.startsWith("확인 불가"));assert.equal(p.issues[0].length,0);ok();
 const many="이름,전화번호\n"+Array.from({length:10025},(_,i)=>"다량"+i+","+(1013000000+i)).join("\n");
 p=preview(await read(many));assert.equal(p.rows.length,10025);assert.equal(p.errors.length,0);ok();
 for(const old of initial.customers)assert.deepEqual(store.readState().customers.find(c=>c.id===old.id),old);
 for(const old of initial.orders)assert.deepEqual(store.readState().orders.find(o=>o.id===old.id),old);
 assert.deepEqual(store.readState().settings,initial.settings);assert.deepEqual(store.readState().voucherLedger,initial.voucherLedger);ok();
 console.log(JSON.stringify({passed:true,checks,formats:["CSV UTF-8/CP949/UTF-16","XLSX","XLS","XLSB","ODS"],partialMapping:true,partialFailures:true,oldDataPreserved:true,isolatedDatabase:true}));
}finally{store.closeTestDatabase();fs.rmSync(fixture,{recursive:true,force:true});}
` },
  outfile: path.join(output, "check.mjs"), bundle: true, platform: "node", format: "esm",
  alias: { "@e965/xlsx": ui.resolve("@e965/xlsx"), exceljs: ui.resolve("exceljs") },
  banner: { js: 'import {createRequire as makeRequire} from "node:module"; const require=makeRequire(import.meta.url);' },
});
execFileSync(process.execPath, [path.join(output, "check.mjs")], { stdio: "inherit" });

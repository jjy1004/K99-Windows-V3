import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const ui = createRequire(path.resolve("artifacts/k99-v3/package.json"));
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const folder = path.resolve("generated-artifacts/automatic-import-check");
fs.mkdirSync(folder, { recursive: true });
await build({
  stdin: { resolveDir: process.cwd(), contents: String.raw`
import assert from "node:assert/strict";
import fs from "node:fs";import path from "node:path";import {randomUUID} from "node:crypto";
import * as XLSX from "@e965/xlsx";
import {readCustomerSource} from "./artifacts/k99-v3/src/lib/customer-workbook";
import {automaticCustomerPreview,undeliveredDisposition} from "./artifacts/k99-v3/src/lib/customer-auto-import";
import {runCustomerImport} from "./artifacts/k99-v3/src/lib/customer-import-runner";
import {pendingCustomerOrders,pendingOrderPeriod,pendingOrderPhotos} from "./artifacts/k99-v3/src/lib/customer-pending-lookup";
import {intakeLookup,customerReceptionLookup} from "./artifacts/k99-v3/src/lib/intake-lookup";
import {ImportCustomerProfilesBody,GetWorkspaceResponse} from "@workspace/api-zod";
import {elapsedDays,AGE_BUCKETS} from "@workspace/k99-core/policies";
process.env.NODE_ENV="test";
const directory=path.resolve("generated-artifacts/automatic-import-check","db-"+randomUUID());
process.env.K99_TEST_DATA_DIR=directory;
const store=await import("./artifacts/api-server/src/lib/k99-store");
const management=await import("./artifacts/api-server/src/lib/k99-management");
const {financeReport}=await import("./artifacts/api-server/src/lib/k99-finance");
const read=async(text,name="자동명부.csv")=>readCustomerSource(new File([text],name));
const prepared=async(text,name)=>automaticCustomerPreview(await read(text,name),store.readState().customers);
let sequence=0,checks=0;const ok=()=>checks++;
const run=async(plan,extra={})=>runCustomerImport(plan.preview,new Set(plan.preview.rows.flatMap((_,i)=>plan.preview.issues[i].length?[]:[i])),{
requestId:"자동검정-"+(++sequence),updateExisting:false,includeHistory:true,submit:async data=>management.importCustomerProfiles(ImportCustomerProfilesBody.parse(data)),loadCustomers:async()=>store.readState().customers,...extra});
const header=["여분","고객 성명\n(필수)","휴대폰번호","주소","최근 방문일","가장 최근 세탁 품목","수량","세탁비","수거/출고 완료 여부","최초 방문일","세탁 건수","비고","접수번호","모르는 열"];
const row=(name,phone,date="",item="",qty="",amount="",status="",ref="")=>["무시",name,phone,"가상 새 주소",date,item,qty,amount,status,"2020-01-02","7회","가상 원본 비고",ref,"원문 보존"];
const rows=[
 row("가상신규","10-0000-9002","2026-12-03","셔츠","2벌","10,000원","N","가상자동-1"),
 row("가상누적","1000009003","2026-09-05","바지","1","9000","미수거","가상자동-2"),
 row("가상완료","01000009004","2026-12-01","상의","1","5000","Y","가상완료-1"),
 row("가상미확인","01000009005","2026-12-01","상의","1","5000","","가상미확인-1"),
 row("가상수량보류","01000009006","2026-12-01","상의","","5000","미출고","가상보류-1"),
 row("가상날짜보류","01000009007","","상의","1","5000","미수거","가상보류-2"),
 row("가상기존","01000009001"),
 row("가상전화오류","","2026-12-01","상의","1","5000","미출고","가상오류"),
 row("가상금액보류","01000009008","2026-12-01","상의","1","금액미상","미출고","가상보류-3"),
 row("가상끝행","01000009009"),
];
const csv=XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([header,...rows]));
try {
 management.importCustomerProfiles({requestId:"가상기존준비",rows:[{name:"가상기존",phone:"01000009001",address:"기존 주소 유지",note:"기존 메모 유지"}]});
 const before=store.readState(), initial=store.workspace();
 const financeFilter={mode:"year",period:"2026",customer:"",number:"",status:"",payment:""};
 const oldFinance=JSON.stringify(financeReport(before,financeFilter));
 const plan=await prepared(csv);
 assert.equal(plan.preview.rows.length,10);assert.equal(plan.origins.length,10);
 assert.equal(plan.preview.rows[0].phone,"01000009002");
 assert.equal(plan.preview.rows[0].history.quantity,2);
 assert(plan.preview.rows[0].note.includes("최초방문일: 2020-01-02"));
 assert(plan.preview.rows[0].note.includes("방문수: 7"));
 assert.equal(plan.preview.rows[4].history,undefined);
 assert.equal(plan.preview.rows[5].history,undefined);
 assert.equal(plan.preview.rows[2].history,undefined);
 assert.equal(plan.preview.rows[3].history,undefined);ok();
 const golden={initial,csv,profileRows:[],historyRows:[]};
 const result=await run(plan,{submit:async data=>{
  const isHistory=data.rows.some(r=>r.history);
  golden[isHistory?"historyRows":"profileRows"]=structuredClone(data.rows);
  const response=management.importCustomerProfiles(ImportCustomerProfilesBody.parse(data));
  golden[isHistory?"historyResult":"profileResult"]=response;
  golden[isHistory?"afterHistory":"afterRoster"]=GetWorkspaceResponse.parse(store.workspace());
  return response;
 }});
 assert.equal(result.created,8);assert.equal(result.unchanged,1);assert.equal(result.ordersCreated,2);
 assert.equal(result.rows[2].history,"카드 대상 아님·명부만");
 assert.equal(result.rows[3].history,"카드 대상 아님·명부만");
 assert(result.rows[4].history.includes("보류"));assert(result.rows[5].history.includes("보류"));
 assert.equal(result.rows[7].roster,"건너뜀");assert.equal(result.rows[7].history,"건너뜀");assert.equal(result.rows[9].roster,"명부 반영 완료");ok();
 const saved=store.readState();
 for(const c of before.customers)assert.deepEqual(saved.customers.find(v=>v.id===c.id),c);
 for(const o of before.orders)assert.deepEqual(saved.orders.find(v=>v.id===o.id),o);
 for(const k of ["settings","voucherLedger","manualTagRegistry","sequence"])assert.deepEqual(saved[k],before[k]);
 assert.equal(JSON.stringify(financeReport(saved,financeFilter)),oldFinance);ok();
 const card=saved.orders.find(o=>o.number==="가상자동-1");
 assert.equal(card.readyAt,undefined);assert.equal(card.total,10000);assert.equal(card.historyImport.paymentKnown,false);
 const older=saved.orders.find(o=>o.number==="가상자동-2");
 assert.equal(AGE_BUCKETS.find(b=>{const days=elapsedDays(older.createdAt,older.readyAt,Date.parse("2026-12-04T00:00:00+09:00"));return days>=b.min&&days<=b.max}).id,"m3");ok();
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9N8AAAAASUVORK5CYII=","base64");
 const photoFile=path.join(store.dataRoot,"photos","가상조회사진.png");
 fs.mkdirSync(path.dirname(photoFile),{recursive:true});fs.writeFileSync(photoFile,png);
 const importedPhotos=[
  {id:"fixture-intake.svg",itemId:card.items[0].id,url:"/api/photos/fixture-intake.svg",archivePath:"D:\\K99과천매장\\01_고객세탁사진\\가상\\접수.png",createdAt:card.createdAt,kind:"intake"},
  {id:"fixture-comparison.svg",itemId:card.items[0].id,url:"/api/photos/fixture-comparison.svg",archivePath:"D:\\K99과천매장\\02_세탁전후사진\\가상\\전후.png",createdAt:card.createdAt,kind:"comparison"},
  {id:"fixture-missing.svg",itemId:card.items[0].id,url:"/api/photos/fixture-missing.svg",archivePath:"D:\\K99과천매장\\02_세탁전후사진\\가상\\없는사진.png",createdAt:card.createdAt,kind:"comparison"},
  {id:"fixture-quarantine.svg",itemId:card.items[0].id,url:"/api/photos/fixture-quarantine.svg",archivePath:"D:\\K99과천매장\\01_고객세탁사진\\가상\\격리.png",createdAt:card.createdAt,kind:"intake",quarantinedAt:card.createdAt},
 ];
 store.transaction(state=>{state.orders.find(o=>o.id===card.id).photos=importedPhotos;state.photoFiles[importedPhotos[0].id]={path:photoFile,type:"image/png"};});
 const {getPhoto}=await import("./artifacts/api-server/src/lib/k99-photos");
 assert.equal(getPhoto(importedPhotos[0].id).path,photoFile);assert.deepEqual(fs.readFileSync(getPhoto(importedPhotos[0].id).path),png);
 assert.throws(()=>getPhoto("fixture-missing.svg"),/사진을 찾을/);ok();
 const live=store.readState(), owner=live.customers.find(c=>c.id===card.customerId);
 const pending=pendingCustomerOrders(owner.id,live.orders);
 assert.equal(pending.length,1);assert.equal(pendingOrderPhotos(pending[0]).length,3);
 assert(pendingOrderPhotos(pending[0]).some(p=>p.label==="세탁 전후 사진"));
 assert(!pendingOrderPhotos(pending[0]).some(p=>p.quarantinedAt));ok();
 const other={...owner,id:"동일끝번호다른고객",name:"가상동명",phone:"010-1234-9002",address:"다른 주소",note:"다른 고객 특이사항"};
 const otherOrder={...pending[0],id:"다른고객접수",customerId:other.id,customerName:other.name,customerPhone:other.phone,photos:[{...importedPhotos[0],id:"fixture-other.svg"}]};
 const lookupCustomers=[...live.customers,other],lookupOrders=[...live.orders,otherOrder,{...otherOrder,id:"출고완료사진",customerId:owner.id,status:"delivered"},{...otherOrder,id:"삭제보관사진",customerId:owner.id,archivedAt:card.createdAt},{...otherOrder,id:"가접수사진",customerId:owner.id,status:"draft"}];
 for(const find of [intakeLookup,customerReceptionLookup]){
  assert(find(lookupCustomers,lookupOrders,"가상").customers.some(c=>c.id===owner.id));
  const suffix=find(lookupCustomers,lookupOrders,"9002").customers;assert(suffix.some(c=>c.id===owner.id));assert(suffix.some(c=>c.id===other.id));
  assert(!find(lookupCustomers,lookupOrders,"0000").customers.some(c=>c.id===owner.id));
 }ok();
 assert.deepEqual(pendingCustomerOrders(owner.id,lookupOrders).map(o=>o.id),[card.id]);
 assert.deepEqual(pendingCustomerOrders(other.id,lookupOrders).map(o=>o.id),[otherOrder.id]);
 assert.equal(pendingOrderPeriod(older,Date.parse("2026-12-04T00:00:00+09:00")),AGE_BUCKETS.find(b=>b.id==="m3").label);ok();
 golden.afterHistory=GetWorkspaceResponse.parse(store.workspace());
 fs.writeFileSync("generated-artifacts/automatic-import-check/golden.json",JSON.stringify(golden));
 const originalCount=saved.orders.length;let again=await run(await prepared(csv));
 assert.equal(again.created,0);assert.equal(again.ordersCreated,0);assert.equal(again.ordersSkipped,2);assert.equal(store.readState().orders.length,originalCount);assert.deepEqual(store.readState().orders.find(o=>o.id===card.id).photos,importedPhotos);ok();
 store.transaction(state=>{state.orders.find(o=>o.id===card.id).status="delivered";});
 again=await run(await prepared(csv));assert.equal(again.ordersCreated,0);assert.equal(again.ordersSkipped,2);
 assert.equal(store.readState().orders.find(o=>o.id===card.id).status,"delivered");ok();
 const simple=["이름","전화번호","최근 접수일","품목","수량","세탁비","상태","접수번호"];
 const book=table=>{const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(table),"명부");return wb;};
 for(const [type,ext] of [["xlsx","xlsx"],["xls","xls"],["xlsb","xlsb"],["ods","ods"],["xlml","xml"],["html","html"],["slk","slk"],["dif","dif"],["fods","fods"]]){
  console.log("형식 검정:",ext);
  const wb=book([simple,["형식검정","01000009100","2026-11-01","셔츠","1","3000","미출고","형식-1"]]);
  const bytes=XLSX.write(wb,{type:"array",bookType:type});
  const p=await prepared(new Uint8Array(bytes),"양식."+ext);
  if(ext==="slk"||ext==="dif"){
    // 이 두 구형 쓰기 형식은 라이브러리에서 한글을 손실한다. 손상된 제목을 추측해 저장하지 않는다.
    assert(p.preview.issues[0].length>0,ext);assert.equal(p.preview.rows[0].history,undefined,ext);
  }else{assert.equal(p.preview.rows[0].phone,"01000009100",ext);assert.equal(p.preview.rows[0].history.status,"ready",ext);}ok();
 }
 for(const delim of [",","\t",";"]){
  const p=await prepared(simple.join(delim)+"\n"+["구분자","1000009101","2026-11-01","셔츠","1","3000","미출고","구분자"].join(delim));
  assert.equal(p.preview.rows[0].history.status,"ready");ok();
 }
 const cp=new Uint8Array([0xc0,0xcc,0xb8,0xa7,44,0xc0,0xfc,0xc8,0xad,0xb9,0xf8,0xc8,0xa3,10,0xc8,0xab,0xb1,0xe6,0xb5,0xbf,44,...new TextEncoder().encode("1000009102")]);
 assert.equal((await prepared(cp)).preview.rows[0].name,"홍길동");ok();
 const wb=book([simple,["첫시트","01000009103","2026-11-01","상의","1","3000","미출고","다중-1"]]);
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["전화번호","고객명","수거완료여부","세탁비","수량","품목","최근 방문일","접수번호"],["01000009104","둘째시트","아니오","5000","1","하의","2026-11-02","다중-2"]]),"다른 열 순서");
 let p=await prepared(new Uint8Array(XLSX.write(wb,{type:"array",bookType:"xlsx"})),"다중.xlsx");
 assert.equal(p.preview.rows.length,2);assert.equal(p.origins[1].sheet,"다른 열 순서");assert.equal((await run(p)).ordersCreated,2);ok();
 for(const status of ["","확인 불가","미구분","완성","세탁완료","미수","기타","완료","Y"]){
  assert.notEqual(undeliveredDisposition(["상태"],[status]),"undelivered");ok();
 }
 assert.equal(undeliveredDisposition(["수거/출고 완료 여부"],["N"]),"undelivered");
 assert.equal(undeliveredDisposition(["수거/출고 완료 여부"],["0"]),"undelivered");
 assert.equal(undeliveredDisposition(["상태","출고일"],["미출고","2026-11-02"]),"conflict");ok();
 assert.equal(undeliveredDisposition(["상태","출고일"],["미출고","미기재"]),"undelivered");ok();
 const optional=[...simple,"방문수","단가","접수총액","완성일","출고일"];
 p=await prepared(XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([optional,["선택항목오류","01000009109","2026-11-01","상의","1","3000","미출고","선택오류","횟수모름","단가모름","총액모름","날짜미상","미기재"]])));
 assert.equal(p.preview.rows[0].history.amount,3000);assert.equal(p.preview.rows[0].history.visits,undefined);assert(p.preview.warnings[0].length>=4);ok();
 const unrecognized=book([simple,["정상시트","01000009108","2026-11-01","상의","1","3000","미출고","설명포함"]]);
 XLSX.utils.book_append_sheet(unrecognized,XLSX.utils.aoa_to_sheet([["설명문"],["이 시트에는 고객이 없음"]]),"설명만");
 p=await prepared(new Uint8Array(XLSX.write(unrecognized,{type:"array",bookType:"xlsx"})),"설명포함.xlsx");
 assert(p.preview.rows.length>=2);assert(p.preview.rows[0].history);assert(p.preview.issues.slice(1).every(issues=>issues.length>0));ok();
 p=await prepared("이름,전화번호,이름\n다른값,01000009110,상충이름\n동일값,01000009111,동일값");
 assert(p.preview.issues[0].length>0);assert.equal(p.preview.rows[1].name,"동일값");ok();
 p=await prepared("이름,전화번호,고객명,휴대폰번호\n충돌고객,01000009112,다른고객,01000009113\n동일고객,01000009114,동일고객,10-0000-9114");
 assert(p.preview.issues[0].length>0);assert.equal(p.preview.rows[1].phone,"01000009114");assert.equal(p.preview.issues[1].length,0);ok();
 const pair=[simple,["묶음보호","01000009105","2026-11-01","상의","1","3000","미출고","묶음보호"],["묶음보호","01000009105","2026-11-01","하의","","4000","미출고","묶음보호"]];
 let r=await run(await prepared(XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(pair))));
 assert.equal(r.created,1);assert.equal(r.ordersCreated,0);ok();
 const conflictBook=book([simple,["이름하나","01000009106","2026-11-01","상의","1","3000","미출고","이름충돌1"]]);
 XLSX.utils.book_append_sheet(conflictBook,XLSX.utils.aoa_to_sheet([simple,["다른이름","01000009106","2026-11-02","하의","1","4000","미출고","이름충돌2"]]),"충돌");
 r=await run(await prepared(new Uint8Array(XLSX.write(conflictBook,{type:"array",bookType:"xlsx"})),"충돌.xlsx"));
 assert.equal(r.created,0);assert.equal(r.ordersCreated,0);ok();
 store.transaction(state=>state.orders.push({...card,id:"가상직접접수",number:"가상직접-1",status:"delivered",historyImport:undefined}));
 p=await prepared(XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([simple,["가상신규","01000009002","2026-12-03","셔츠","2","10000","미출고",""]])));
 const nativeBefore=JSON.stringify(store.readState().orders.find(o=>o.id==="가상직접접수"));
 r=await run(p);assert.equal(r.ordersCreated,0);assert.equal(r.ordersSkipped,1);
 assert.equal(JSON.stringify(store.readState().orders.find(o=>o.id==="가상직접접수")),nativeBefore);ok();
 const retryPlan=await prepared("이름,전화번호\n연결검정,01000009107");
 const disconnected=await run(retryPlan,{submit:async()=>{throw Object.assign(Error("격리된 연결 오류"),{status:503});}});
 assert(disconnected.rows[0].roster.includes("미확정")||disconnected.rows[0].roster.includes("보류"));assert.equal(disconnected.created,0);ok();
 const names=Array.from({length:225},(_,i)=>["다량검정"+i,String(1000092000+i)]);
 p=await prepared(XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([["이름","전화번호"],...names])));
 let calls=0;r=await run(p,{submit:async data=>{calls++;if(data.rows.some(row=>row.name==="다량검정103"))throw Object.assign(Error("가상 단일행 오류"),{status:422});return management.importCustomerProfiles(ImportCustomerProfilesBody.parse(data));}});
 assert.equal(r.created,224);assert(r.rows[103].roster.includes("보류"));assert.equal(r.rows[224].roster,"명부 반영 완료");assert(calls>3);ok();
 const missing=await prepared("이름,전화번호\n이름만,\n,01000009120\n정상끝고객,01000009121");
 const quiet=await run(missing);
 assert.equal(quiet.created,1);assert.equal(quiet.rows[0].roster,"건너뜀");assert.equal(quiet.rows[1].roster,"건너뜀");
 assert.equal(missing.preview.errors.length,0);assert(!quiet.rows[2].roster.includes("보류"));ok();
 console.log(JSON.stringify({passed:true,checks,autoSavePlan:true,multipleSheets:true,explicitUndeliveredOnly:true,noSyntheticHistoryValues:true,oldDataPreserved:true,duplicateAndDeliveredProtected:true,partialFailuresIsolated:true,productionDatabaseUntouched:true}));
}finally{store.closeTestDatabase();fs.rmSync(directory,{recursive:true,force:true});}
` },
  outfile: path.join(folder, "check.mjs"), bundle: true, platform: "node", format: "esm",
  alias: { "@e965/xlsx": ui.resolve("@e965/xlsx"), exceljs: ui.resolve("exceljs"),
    "@workspace/api-zod": createRequire(path.resolve("artifacts/api-server/package.json")).resolve("@workspace/api-zod"),
    "@workspace/k99-core/policies": ui.resolve("@workspace/k99-core/policies") },
  banner: { js: 'import {createRequire as makeRequire} from "node:module"; const require=makeRequire(import.meta.url);' },
});
execFileSync(process.execPath, [path.join(folder, "check.mjs")], { stdio: "inherit" });

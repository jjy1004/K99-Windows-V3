import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const root = process.cwd(), dir = path.resolve("generated-artifacts/voucher-draft-check");
fs.mkdirSync(dir, { recursive: true });
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({
  stdin: { resolveDir: root, loader: "ts", contents: `
import assert from"node:assert/strict";import fs from"node:fs";import path from"node:path";import{randomUUID}from"node:crypto";
import{CreateOrderBody,UpdateOrderBody,GetWorkspaceResponse}from"@workspace/api-zod";
process.env.NODE_ENV="test";const dbDir=path.resolve("generated-artifacts/voucher-draft-check/db-"+randomUUID());process.env.K99_TEST_DATA_DIR=dbDir;
const s=await import("./artifacts/api-server/src/lib/k99-store");
const completion=await import("./artifacts/api-server/src/lib/k99-capture-completion");
const{financeReport,financeDay}=await import("./artifacts/api-server/src/lib/k99-finance");
let checks=0;const check=(name,run)=>{run();checks++;console.log("통과: "+name);};
const state=()=>structuredClone(s.readState());const item=(price=20000)=>[{id:"가상품목",name:"가상 촬영 의류",category:"검정",quantity:1,price,note:"품목 비고 보존",material:"면",color:"흰색"}];
try{
 const c=s.createCustomer({name:"가상정액권촬영",phone:"01000007771",note:"기존 특이사항 보존",address:"가상 주소"});
 s.adjustVoucher(c.id,100000,"가상 초기 충전","초기");
 const balance=()=>state().customers.find(x=>x.id===c.id)!.balance;
 const ledger=()=>state().voucherLedger.filter(x=>x.customerId===c.id).length;
 const golden={uiInitial:s.workspace(),customer:c} as any;
 s.adjustVoucher(c.id,100000,"가상 충전","충전");
 golden.uiCharged=s.workspace();
 check("충전은 보너스를 반영하고 접수·검수 카드를 만들지 않음",()=>{assert.equal(balance(),220000);assert.equal(state().orders.filter(x=>x.customerId===c.id).length,0);assert.equal(ledger(),2);});
 const input=CreateOrderBody.parse({customerId:c.id,items:item(),status:"draft",paymentMethod:"card",requestId:"가상가접수",note:"접수 메모 보존"});
 const draft=s.createOrder(input);golden.uiDraft=structuredClone(draft);golden.uiAfterDraft=s.workspace();
 check("충전 뒤 품목은 일반 가접수로만 저장",()=>{assert.equal(draft.status,"draft");assert.equal(draft.voucherCharged,0);assert.equal(balance(),220000);});
 let order=s.updateOrder(draft.id,UpdateOrderBody.parse({status:"draft",paymentMethod:"voucher",settleVoucher:true}));
 golden.uiPaid=structuredClone(order);golden.uiAfterPaid=s.workspace();
 check("정액권 사용 후 상태·금액·원장을 함께 저장",()=>{assert.equal(order.status,"draft");assert.equal(order.voucherDraftPaid,true);assert.equal(order.voucherCharged,20000);assert.equal(order.discountAmount,0);assert.equal(balance(),200000);assert.equal(ledger(),3);assert.equal(order.confirmedAt,undefined);assert.equal(state().customers.find(x=>x.id===c.id)!.visits,0);});
 check("새 응답 항목이 API 응답에서 유지됨",()=>{const ws=GetWorkspaceResponse.parse(s.workspace());assert.equal(ws.orders.find(x=>x.id===order.id)!.voucherDraftPaid,true);assert.equal(ws.orders.find(x=>x.id===order.id)!.voucherCharged,20000);});
 check("반복 클릭과 일반 가접수 재저장은 중복 차감하지 않음",()=>{s.updateOrder(order.id,{status:"draft",settleVoucher:true});s.updateOrder(order.id,{status:"draft",items:item()});assert.equal(balance(),200000);assert.equal(ledger(),3);});
 s.transaction(st=>{st.orders.find(x=>x.id===order.id)!.photos.push({id:"가상사진",itemId:"가상품목",url:"/가상사진",archivePath:"가상검정경로",createdAt:new Date().toISOString(),kind:"intake"});});
 order=s.updateOrder(order.id,{status:"draft",items:item(30000)});
 check("품목 증액은 차액만 차감하고 사진·고객·비고를 보존",()=>{assert.equal(balance(),190000);assert.equal(order.voucherCharged,30000);assert.equal(order.status,"draft");assert.equal(order.photos[0]!.id,"가상사진");assert.equal(order.items[0]!.note,"품목 비고 보존");assert.equal(order.note,"접수 메모 보존");assert.equal(order.customerId,c.id);});
 order=s.updateOrder(order.id,{status:"draft",items:item(15000)});
 check("품목 감액은 차액만 환원",()=>{assert.equal(balance(),205000);assert.equal(order.voucherCharged,15000);});
 check("잔액 부족은 주문·사진·잔액·원장을 모두 그대로 보존",()=>{const before=JSON.stringify(state());assert.throws(()=>s.updateOrder(order.id,{items:item(999999)}),/잔액이 부족/);assert.equal(JSON.stringify(state()),before);});
 check("가접수 사용은 아직 검수 카드·확정 매출에 포함하지 않음",()=>{const report=financeReport(state(),{mode:"day",period:financeDay(new Date().toISOString()),customer:c.name,number:"",status:"",payment:""});assert.equal(report.orders.length,0);assert.equal(report.total,0);});
 const beforeFinish=balance(),beforeLedger=ledger();
 order=completion.completeCaptureIntake(order.id,{source:"button",expectedOrderStamp:completion.getCaptureCompletion(order.id).orderStamp});
 completion.completeCaptureIntake(order.id,{source:"button",expectedOrderStamp:"이미 확정된 요청"});
 check("촬영 창의 최종 접수 완료만 검수로 전환하며 중복 차감·카드 없음",()=>{assert.equal(order.status,"received");assert.equal(balance(),beforeFinish);assert.equal(ledger(),beforeLedger);assert.equal(state().orders.filter(x=>x.customerId===c.id).length,1);assert.equal(state().customers.find(x=>x.id===c.id)!.visits,1);assert.equal(order.photos[0]!.id,"가상사진");});
 const other=s.createCustomer({name:"가상기본경로",phone:"01000007772"});s.adjustVoucher(other.id,100000,"가상");
 const ordinary=s.createOrder({customerId:other.id,items:item(),status:"draft",paymentMethod:"voucher"});
 check("기존 일반 가접수는 사용 확인 전까지 차감하지 않음",()=>assert.equal(state().customers.find(x=>x.id===other.id)!.balance,110000));
 s.updateOrder(ordinary.id,{status:"received"});
 check("기존 최종 접수 확정 경로는 그대로 차감",()=>assert.equal(state().customers.find(x=>x.id===other.id)!.balance,90000));
 const paidInput=CreateOrderBody.parse({customerId:other.id,items:item(),status:"draft",paymentMethod:"voucher",settleVoucher:true,requestId:"직접사용"});
 const direct=s.createOrder(paidInput);s.createOrder(paidInput);
 check("새 가접수 사용과 동일 생성 요청 재시도는 한 번만 차감",()=>{assert.equal(direct.status,"draft");assert.equal(state().customers.find(x=>x.id===other.id)!.balance,70000);assert.equal(state().orders.filter(x=>x.requestId==="직접사용").length,1);});
 s.updateOrder(direct.id,{paymentMethod:"cash",status:"draft"});
 check("가접수 결제 수단 변경은 기존 사용액 환원 후 선차감 표시 해제",()=>{const latest=state().orders.find(x=>x.id===direct.id)!;assert.equal(state().customers.find(x=>x.id===other.id)!.balance,90000);assert.equal(latest.voucherDraftPaid,undefined);assert.equal(latest.voucherCharged,0);});
 check("다른 결제 수단 또는 확정 접수로 선차감 표시를 우회할 수 없음",()=>{assert.throws(()=>s.createOrder({...paidInput,requestId:"잘못된입력",status:"received"}),/가접수/);assert.throws(()=>s.updateOrder(direct.id,{settleVoucher:true}),/가접수/);});
 fs.writeFileSync("generated-artifacts/voucher-draft-check/golden.json",JSON.stringify(golden));
 console.log(JSON.stringify({passed:true,checks,productionDataAccessed:false}));
}finally{s.closeTestDatabase();fs.rmSync(dbDir,{recursive:true,force:true});}
`},
  outfile: path.join(dir, "check.mjs"), bundle: true, platform: "node", format: "esm",
  banner: {js:'import {createRequire as testRequire} from "node:module";const require=testRequire(import.meta.url);'},
  alias: {"@workspace/api-zod":path.resolve("lib/api-zod/src/index.ts")},
  logLevel:"silent",
});
execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning",path.join(dir,"check.mjs")],{stdio:"inherit"});

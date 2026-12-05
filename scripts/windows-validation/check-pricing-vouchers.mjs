import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const root = path.resolve(import.meta.dirname, "../..");
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const dir = path.join(root, "generated-artifacts/pricing-voucher-check");
fs.mkdirSync(dir, { recursive: true });
await build({
  stdin: { resolveDir: root, sourcefile: "pricing-voucher.test.ts", loader: "ts", contents: `
import assert from "node:assert/strict";
import fs from "node:fs";import path from "node:path";import{randomUUID}from"node:crypto";
import{calculatePrice,resolveDiscountPolicy,validDiscountTiers}from"@workspace/k99-core/pricing";
import{messageValues,messagePricingWarnings,renderMessage}from"@workspace/k99-core/policies";
import{intakeQuoteItems,customerPriceItem,customerPriceSummary}from"./artifacts/k99-v3/src/lib/customer-monitor";
import{financeDay,financeReport}from"./artifacts/api-server/src/lib/k99-finance";
import{CreateOrderBody,GetWorkspaceResponse,QueryFinanceResponse,SaveSettingsBody}from"@workspace/api-zod";
process.env.NODE_ENV="test";const dbDir=path.resolve("generated-artifacts/pricing-voucher-check/db-"+randomUUID());process.env.K99_TEST_DATA_DIR=dbDir;
const store=await import("./artifacts/api-server/src/lib/k99-store");
let checks=0;const checked=()=>checks++;
const RealDate=Date;
const clock=at=>{globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[at]));}static now(){return new RealDate(at).getTime();}} as typeof Date;};
const state=()=>store.readState();
const item=(amount,id="검사")=>[{id,name:"격리 검정 세탁물",category:"검정",quantity:1,price:amount,note:"",color:"",material:""}];
const filter=(mode,period)=>({mode,period,customer:"",number:"",status:"",payment:""});
const setPolicy=tiers=>store.saveSettings(SaveSettingsBody.parse({...state().settings,discountEnabled:true,discountTiers:tiers,discountMinTotal:tiers[0].minTotal,discountPercent:tiers[0].percent}));
const policy=[{minTotal:100000,percent:10},{minTotal:200000,percent:15}];
try{
 for(const [amount,net]of[[99999,99999],[100000,90000],[199999,180000],[200000,170000],[250001,212501]])assert.equal(calculatePrice(amount,{}).total,net);checked();
 assert.equal(calculatePrice(200000,{},"voucher").discountAmount,0);assert.equal(calculatePrice(200000,{},"voucher").total,200000);checked();
 assert.equal(calculatePrice(200000,{discountEnabled:false,discountTiers:policy}).total,200000);
 assert.deepEqual(resolveDiscountPolicy({discountEnabled:true,discountMinTotal:150000,discountPercent:8}).tiers,[{minTotal:150000,percent:8}]);checked();
 assert(!validDiscountTiers([{minTotal:200000,percent:10},{minTotal:100000,percent:15}]));assert(!validDiscountTiers([{minTotal:0,percent:101}]));checked();
 const baseline=state(),customer=store.createCustomer({name:"할인정액권격리검정",phone:"01000009991",address:"가상 주소"}),balance=()=>state().customers.find(c=>c.id===customer.id).balance;
 const originalSettings=structuredClone(baseline.settings);
 setPolicy(policy);store.adjustVoucher(customer.id,200000,"격리 검정 충전","검정-충전-1");store.adjustVoucher(customer.id,100000,"격리 검정 충전","검정-충전-2");
 assert.equal(balance(),340000);assert(GetWorkspaceResponse.parse(store.workspace()).customers.find(c=>c.id===customer.id).voucherMember);checked();
 const draftInput=CreateOrderBody.parse({customerId:customer.id,items:item(80000),status:"draft",paymentMethod:"voucher",requestId:"검정-접수-1",discountAmount:50000});
 const draft=store.createOrder(draftInput),ledgerBefore=state().voucherLedger.length;
 assert.equal(balance(),340000);assert.equal(draft.total,80000);assert.equal(draft.discountAmount,0);assert.equal(draft.confirmedAt,undefined);checked();
 const redeemed=store.updateOrder(draft.id,{status:"received"});assert.equal(balance(),260000);
 assert.deepEqual([redeemed.voucherBalanceBefore,redeemed.voucherCharged,redeemed.voucherBalanceAfter],[340000,80000,260000]);
 assert.equal(redeemed.salesDate,financeDay(redeemed.confirmedAt));assert.equal(redeemed.salesMonth,redeemed.salesDate.slice(0,7));assert.equal(redeemed.salesYear,redeemed.salesDate.slice(0,4));checked();
 store.updateOrder(draft.id,{status:"received"});assert.equal(store.createOrder(draftInput).id,draft.id);assert.equal(balance(),260000);assert.equal(state().voucherLedger.length,ledgerBefore+1);checked();
 const entry=state().voucherLedger.at(-1);assert.deepEqual([entry.orderId,entry.balanceBefore,entry.amount,entry.balanceAfter],[draft.id,340000,-80000,260000]);checked();
 const cash=store.createOrder({customerId:customer.id,items:item(200000),status:"received",paymentMethod:"cash",requestId:"검정-현금"});
 assert.deepEqual([cash.subtotal,cash.discountAmount,cash.discountRate,cash.total],[200000,30000,15,170000]);checked();
 const beforeRejected=state();assert.throws(()=>store.updateOrder(cash.id,{paymentMethod:"voucher"}),/함께|추가 적용/);assert.deepEqual(state(),beforeRejected);checked();
 setPolicy([{minTotal:100000,percent:8},{minTotal:200000,percent:12}]);const unchanged=store.updateOrder(cash.id,{note:"격리 메모"});assert.equal(unchanged.total,170000);assert.equal(unchanged.discountRate,15);checked();
 const newCash=store.createOrder({customerId:customer.id,items:item(200000),status:"received",paymentMethod:"card"});assert.equal(newCash.total,176000);assert.equal(newCash.discountRate,12);checked();
 const voucher=store.createOrder({customerId:customer.id,items:item(200000),status:"received",paymentMethod:"voucher",requestId:"검정-정액권"});
 assert.equal(voucher.total,200000);assert.equal(voucher.discountAmount,0);assert.equal(balance(),60000);checked();
 const beforeFailure=state();assert.throws(()=>store.createOrder({customerId:customer.id,items:item(200000),status:"received",paymentMethod:"voucher"}),/잔액이 부족/);assert.deepEqual(state(),beforeFailure);checked();
 const switched=store.updateOrder(voucher.id,{paymentMethod:"card"});assert.equal(switched.total,176000);assert.equal(switched.voucherCharged,0);assert.equal(balance(),260000);checked();
 const stamp=state();assert.throws(()=>setPolicy([{minTotal:200000,percent:8},{minTotal:100000,percent:12}]),/할인 기준/);assert.deepEqual(state(),stamp);checked();
 assert.equal(messageValues(state().settings,{amount:176000,subtotal:200000,paymentMethod:"card"}).할인금액,"176,000");
 assert.equal(messageValues(state().settings,{amount:200000,subtotal:200000,paymentMethod:"voucher"}).할인금액,"200,000");
 assert.equal(messageValues(state().settings,{amount:170000,subtotal:200000,pricing:cash}).할인금액,"170,000");checked();
 clock("2026-12-31T14:59:00Z");
 const datedDraft=store.createOrder({customerId:customer.id,items:item(200000),status:"draft",paymentMethod:"cash"});
 setPolicy([{minTotal:100000,percent:5},{minTotal:200000,percent:9}]);clock("2026-12-31T15:01:00Z");
 const finalized=store.updateOrder(datedDraft.id,{status:"received"});assert.equal(finalized.total,182000);assert.equal(finalized.salesDate,"2027-01-01");assert.equal(finalized.salesMonth,"2027-01");assert.equal(finalized.salesYear,"2027");checked();
 for(const [mode,period]of[["day","2027-01-01"],["month","2027-01"],["year","2027"]]){
  const report=QueryFinanceResponse.parse(financeReport(state(),filter(mode,period)));assert.equal(report.orders.length,1);assert.equal(report.subtotal,200000);assert.equal(report.discount,18000);assert.equal(report.total,182000);assert.equal(report.paidAmount,0);
  assert.deepEqual(financeReport(state(),filter(mode,period)),financeReport(state(),filter(mode,period)));
 }checked();
 assert.equal(store.workspace().summary.todayRevenue,182000);checked();
 globalThis.Date=RealDate;
 const after=state();for(const o of baseline.orders)assert.deepEqual(after.orders.find(v=>v.id===o.id),o);
 for(const c of baseline.customers)assert.deepEqual(after.customers.find(v=>v.id===c.id),c);
 assert.deepEqual(after.voucherLedger.slice(0,baseline.voucherLedger.length),baseline.voucherLedger);
 for(const k of ["intakePhotoPath","comparisonPhotoPath","archiveRoot","footswitchKey","labelPrinter","manualTagNextNumber","messages","storeDiscountNotice"])assert.deepEqual(after.settings[k],originalSettings[k]);checked();
 const revised=[{minTotal:120000,percent:8},{minTotal:250000,percent:12}];setPolicy(revised);
 const custom="사용자 고유 문구\\n{할인기준안내}\\n{할인전금액} {할인액} {적용할인율}% {최종세탁비}\\n{정액권안내}";
 store.saveSettings(SaveSettingsBody.parse({...state().settings,messages:{...state().settings.messages,pickupEstimate:custom}}));
 assert.equal(state().settings.messages.pickupEstimate,custom);checked();
 const free={name:"입력 중 가상 품목",price:"250000",qty:"1",cls:"general"},shoe={id:"",qty:"1"};
 const quote=intakeQuoteItems([],[],free,shoe), subtotal=quote.reduce((n,i)=>n+i.price*i.quantity,0);
 const publicQuote=customerPriceSummary(quote.map(i=>customerPriceItem(i,[])),state().settings,"card");
 const textValues=messageValues(state().settings,{amount:publicQuote.total,subtotal,items:quote,paymentMethod:"card"});
 assert.deepEqual([publicQuote.total,Number(String(textValues.최종세탁비).replaceAll(",","")),publicQuote.discountRate],[220000,220000,12]);checked();
 assert.deepEqual(messagePricingWarnings(renderMessage(custom,textValues).text,state().settings,{subtotal,paymentMethod:"card"}),[]);checked();
 const unknown=intakeQuoteItems([],[],{...free,price:""},shoe);assert.equal(customerPriceSummary(unknown.map(i=>customerPriceItem(i,[])),state().settings).amountsComplete,false);checked();
 const capped=intakeQuoteItems([],[],{...free,price:"20000000",qty:"1000"},shoe);assert.deepEqual([capped[0].price,capped[0].quantity],[10000000,999]);checked();
 setPolicy(policy);assert.equal(state().settings.messages.pickupEstimate,custom);checked();
 store.saveSettings(SaveSettingsBody.parse({...state().settings,messages:originalSettings.messages}));
 const uiCustomer=store.createCustomer({name:"가상정액권회원",phone:"01000009992",address:"검정 전용 가상 주소"});
 store.adjustVoucher(uiCustomer.id,300000,"화면 검정 충전","화면-충전");
 const uiInitial=GetWorkspaceResponse.parse(store.workspace());
 const uiDraft=store.createOrder({customerId:uiCustomer.id,items:item(200000,"화면-품목"),status:"draft",paymentMethod:"card",requestId:"화면-접수"});
 const uiConfirmed=store.updateOrder(uiDraft.id,{status:"received",paymentMethod:"voucher"});
 assert.deepEqual([uiConfirmed.voucherBalanceBefore,uiConfirmed.voucherCharged,uiConfirmed.voucherBalanceAfter],[300000,200000,100000]);checked();
 store.adjustVoucher(uiCustomer.id,100000,"화면 검정 추가 충전","화면-추가충전");
 const amended=store.updateOrder(uiDraft.id,{items:item(220000,"화면-품목")});
 assert.deepEqual([amended.voucherBalanceBefore,amended.voucherTransactionAmount,amended.voucherBalanceAfter,amended.voucherCharged],[210000,20000,190000,220000]);checked();
 store.adjustVoucher(uiCustomer.id,100000,"화면 검정 직접 확정 준비","화면-직접확정-충전");
 const uiDirectConfirmed=store.createOrder({customerId:uiCustomer.id,items:item(200000,"화면-품목"),status:"received",paymentMethod:"voucher",requestId:"화면-직접확정"});
 assert.deepEqual([uiDirectConfirmed.voucherBalanceBefore,uiDirectConfirmed.voucherTransactionAmount,uiDirectConfirmed.voucherBalanceAfter],[300000,200000,100000]);checked();
 fs.writeFileSync(path.resolve("generated-artifacts/pricing-voucher-check/golden.json"),JSON.stringify({workspace:GetWorkspaceResponse.parse(store.workspace()),uiInitial,uiDraft,uiConfirmed,uiDirectConfirmed,uiCustomer,cash,newCash,redeemed,finalized,checks}));
 console.log(JSON.stringify({통과:true,검사수:checks,구간경계와반올림:true,서버중복할인차단:true,반복확정중복차감없음:true,잔액부족전체취소:true,일월연금액일치:true,과거이력과장비사진경로보존:true,운영DB미접근:true}));
}finally{globalThis.Date=RealDate;store.closeTestDatabase();fs.rmSync(dbDir,{recursive:true,force:true});}
` },
  outfile: path.join(dir, "check.mjs"), bundle: true, platform: "node", format: "esm",
  banner: { js: 'import { createRequire as testRequire } from "node:module";const require=testRequire(import.meta.url);' },
  alias: {
    "@workspace/api-zod": path.join(root, "lib/api-zod/src/index.ts"),
    "@workspace/k99-core/pricing": path.join(root, "lib/k99-core/pricing.mjs"),
    "@workspace/k99-core/policies": path.join(root, "lib/k99-core/policies.mjs"),
    "@workspace/k99-core/store-information": path.join(root, "lib/k99-core/store-information.mjs"),
  }, logLevel: "silent",
});
execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(dir, "check.mjs")], { cwd: root, stdio: "inherit" });

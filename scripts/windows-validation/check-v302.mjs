import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const root = process.cwd(), folder = path.resolve("generated-artifacts/v302-check");
fs.mkdirSync(folder, { recursive: true });
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const source = String.raw`
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
import React from "react"; import {renderToStaticMarkup} from "react-dom/server";
import {financeReport} from "../../artifacts/api-server/src/lib/k99-finance";
import {comparisonPeriod} from "../../artifacts/api-server/src/lib/k99-finance-analysis";
import {QueryFinanceResponse} from "../../lib/api-zod/src/index";
import {prepareMessage} from "../../artifacts/api-server/src/lib/k99-desktop";
import {PHONE_LINK_SCRIPT,PHONE_LINK_FALLBACK_SCRIPT} from "../../artifacts/api-server/src/lib/k99-desktop-script";
import {IRIUN_SCRIPT,createIriunEnsurer} from "../../artifacts/api-server/src/lib/k99-iriun";
import {LocalUpdateService} from "../../artifacts/api-server/src/lib/k99-local-update";
import {collectHelpZipEntries} from "../../lib/k99-core/help-images.mjs";
import {FinanceSummaryTable,FinanceComparisonTable,FinanceTopCustomersTable} from "../../artifacts/k99-v3/src/components/management/finance-tables";
const folder=process.env.K99_V302_CHECK_FOLDER!;
const checks:string[]=[];
const analysisSchema=QueryFinanceResponse.shape.analysis;
function test(name:string,fn:()=>unknown){fn();checks.push(name);}
const customers=[1,2,3].map(n=>({id:"c"+n,name:"가상고객"+n,phone:"0100000000"+n,note:""}));
let sequence=0;
function order(customer:number,day:string,total:number,quantity:number,extra={}) {
 const c=customers[customer-1]!;
 return {id:"o"+(++sequence),number:"검정"+sequence,customerId:c.id,customerName:c.name,customerPhone:c.phone,
 createdAt:day+"T01:00:00Z",confirmedAt:day+"T01:00:00Z",salesDate:day,total,
 status:"received",paymentMethod:"cash",paymentStatus:"paid",items:[{id:"i"+sequence,name:"가상 품목",quantity}],...extra};
}
const state:any={customers,orders:[
 order(1,"2025-12-05",6000,2),order(1,"2026-11-04",10000,2),
 order(1,"2026-12-04",12000,3),order(1,"2026-12-04",3000,1),
 order(1,"2026-12-05",9000,2,{status:"ready"}),order(2,"2026-12-01",5000,1),
 order(2,"2026-12-05",7000,2,{paymentMethod:"voucher"}),order(3,"2026-12-05",4000,1),
 order(1,"2026-12-05",99999,9,{status:"draft"}),order(1,"2026-12-05",88888,8,{historyImport:{source:"검정"}}),
 order(1,"2027-01-01",1000,1)],
 voucherLedger:[{id:"가상충전",customerId:"c1",at:"2026-12-05T01:00:00Z",kind:"charge",amount:110000,paidAmount:100000,bonusAmount:10000}]};
const before=JSON.stringify(state);
function freeze(value:any){if(value&&typeof value==="object"){Object.freeze(value);Object.values(value).forEach(freeze);}return value;}
freeze(state);
const filter:any={mode:"month",period:"2026-12",customer:"",number:"",status:"",payment:""};
const report=financeReport(state,filter), a=report.analysis;
test("월별 금액·고객·점수와 기존 정산 합계 일치",()=>{assert.equal(report.total,40000);assert.equal(report.customerCount,3);assert.equal(report.itemCount,10);assert.equal(a.current.total,report.total);assert.equal(a.current.itemCount,report.itemCount);assert.equal(a.current.customerCount,report.customerCount);assert.equal(a.current.orderCount,6);analysisSchema.parse(a);});
test("같은 날짜 접수는 1회 방문·기간 내 재방문·평균 간격",()=>{assert.equal(a.current.returningCustomerCount,2);assert.equal(a.current.newCustomerCount,1);assert.equal(a.current.revisitRate,66.67);assert.equal(a.current.averageRevisitDays,11.67);assert.equal(a.topCustomers[0]!.visits,2);assert.equal(a.topCustomers[0]!.averageRevisitDays,15.5);});
test("전월·전년 동월과 단가 비교",()=>{assert.equal(a.comparisons[0]!.metrics.total,10000);assert.equal(a.comparisons[1]!.metrics.total,6000);assert.equal(a.current.averageItemPrice,4000);assert.equal(a.current.averageCustomerSpend,13333.33);assert.equal(a.comparisons[0]!.changes[0]!.percent,300);});
test("일별 수치와 비교 기준 0의 증감률",()=>{const r=financeReport(state,{...filter,mode:"day",period:"2026-12-05"});assert.equal(r.total,20000);assert.equal(r.analysis.current.averageRevisitDays,2.5);assert.equal(r.analysis.comparisons[0]!.changes[0]!.percent,null);assert.equal(r.analysis.comparisons[1]!.metrics.total,6000);});
test("연간은 동일 연간과 비교",()=>{const r=financeReport(state,{...filter,mode:"year",period:"2026"});assert.equal(r.total,50000);assert.equal(r.analysis.comparisons.length,1);assert.equal(r.analysis.comparisons[0]!.period,"2025");assert.equal(r.analysis.comparisons[0]!.metrics.total,6000);});
test("상태 검색은 유지하고 방문 간격은 이전 전체 이력 참조",()=>{const r=financeReport(state,{...filter,status:"ready"});assert.equal(r.total,9000);assert.equal(r.analysis.current.averageRevisitDays,1);assert.equal(r.analysis.current.returningCustomerCount,1);});
test("고객·결제 필터 보존",()=>{assert.equal(financeReport(state,{...filter,customer:"010-0000-0002"}).total,12000);assert.equal(financeReport(state,{...filter,payment:"voucher"}).total,7000);});
test("빈 기간·간격 미확인·금액 0 처리",()=>{const r=financeReport(state,{...filter,period:"2024-01"});assert.equal(r.total,0);assert.equal(r.analysis.current.averageRevisitDays,null);assert.equal(r.analysis.current.revisitRate,0);assert.equal(r.analysis.topCustomers.length,0);analysisSchema.parse(r.analysis);});
test("윤년·월말 날짜 비교와 잘못된 기간 차단",()=>{assert.equal(comparisonPeriod("2024-02-29",-12),"2023-02-28");assert.equal(comparisonPeriod("2026-03-31",-1),"2026-02-28");assert.throws(()=>financeReport(state,{...filter,mode:"day",period:"2026-02-31"}));});
test("가접수·가져온 과거 접수·정액권 충전 중복 제외",()=>{assert.equal(report.orders.length,6);assert.equal(a.current.total,40000);assert.equal(report.orders.filter(o=>o.status==="draft"||o.historyImport).length,0);});
test("누적금액 순위·전화·점수·신규 고객 간격",()=>{assert.deepEqual(a.topCustomers.map(c=>c.total),[24000,12000,4000]);assert.equal(a.topCustomers[0]!.phone,"01000000001");assert.equal(a.topCustomers[0]!.itemCount,6);assert.equal(a.topCustomers[2]!.returning,false);assert.equal(a.topCustomers[2]!.averageRevisitDays,null);});
test("상위 10명 제한",()=>{const many=structuredClone(state);many.customers=Array.from({length:15},(_,i)=>({id:"r"+i,name:"가상순위"+i,phone:"00000000000"}));many.orders=many.customers.map((c:any,i:number)=>({...state.orders[2],id:"r"+i,customerId:c.id,customerName:c.name,customerPhone:c.phone,total:(i+1)*1000}));assert.equal(financeReport(many,filter).analysis.topCustomers.length,10);});
test("원본 상태 불변",()=>assert.equal(JSON.stringify(state),before));
function tables(analysis:any,mode="month"){return renderToStaticMarkup(React.createElement(React.Fragment,null,React.createElement(FinanceSummaryTable,{a:analysis,label:"2026-12"}),React.createElement(FinanceComparisonTable,{a:analysis,mode:mode as any}),React.createElement(FinanceTopCustomersTable,{a:analysis,mode:mode as any})));}
const html=tables(a);
test("3단 표·전화·비교 단위가 한글로 표시",()=>{for(const text of ["총 세탁 금액","이전 값","현재 값","증감률","퍼센트포인트","가상고객1","01000000001"])assert.ok(html.includes(text),text);assert.ok((html.match(/<table/g)??[]).length>=4);assert.ok(!html.includes("100%p"),"재방문율 값은 퍼센트, 차이만 퍼센트포인트");});
test("빈 기간·연간 표의 계산 불가·기록 없음 안내",()=>{const empty=tables(financeReport(state,{...filter,period:"2024-01"}).analysis,"year");assert.ok(empty.includes("계산 불가"));assert.ok(empty.includes("기록 없음"));assert.ok(empty.includes("10명"));assert.ok(!/\bNaN\b|Infinity/.test(empty));});
fs.writeFileSync(path.join(folder,"finance.html"),'<!doctype html><html lang="ko"><meta charset="UTF-8"><title>정산 3단 표 검증</title><link rel="stylesheet" href="/src/index.css"><body><main style="padding:20px;max-width:1440px;margin:auto"><h1 style="font-size:24px;font-weight:bold;margin-bottom:18px">가상 자료로 확인하는 정산 3단 표</h1><p style="margin-bottom:18px">실제 매장 DB에 접근하지 않은 화면 검증입니다.</p>'+html+'</main></body></html>');
test("문자 주소는 숫자 전화번호이며 앱 조회 전에 복사·주소 연결",()=>{assert.ok(PHONE_LINK_SCRIPT.indexOf('("sms:" + $target)')<PHONE_LINK_SCRIPT.indexOf("Get-StartApps"));assert.ok(PHONE_LINK_SCRIPT.includes("IsRecipientHeader"));assert.ok(PHONE_LINK_SCRIPT.includes("기존 작성 중인 메시지를 보호"));assert.ok(!PHONE_LINK_SCRIPT.includes('SendWait("{ENTER}")'));assert.ok(PHONE_LINK_SCRIPT.includes("Start-Sleep -Milliseconds 250"));});
let calls:any[]=[];
const text="가상고객님 안내문 전체\n띄어쓰기와 줄바꿈을 보존합니다.";
const success=await prepareMessage({recipient:"+82 10-0000-0001",text},{platform:"win32",run:async(script,input)=>{calls.push({script,input});return JSON.stringify({state:"prepared",message:"입력 확인",recipientVerified:true,textVerified:true,attachmentVerified:true});}});
test("문자 전체 문구·국제 번호 정규화·완료 검증",()=>{assert.equal(success.state,"prepared");assert.equal(calls[0].input.recipient,"01000000001");assert.equal(calls[0].input.text,text);});
calls=[];
const partial=await prepareMessage({recipient:"01000000001",text},{platform:"win32",run:async(script,input)=>{calls.push({script,input});if(calls.length===1)throw Error("가상 자동화 오류");return JSON.stringify({state:"partial",message:"문구 복사·문자 주소 열기 재시도"});}});
test("자동화 오류도 복사·문자 연결을 독립 재시도",()=>{assert.equal(partial.state,"partial");assert.equal(calls.length,2);assert.equal(calls[1].script,PHONE_LINK_FALLBACK_SCRIPT);assert.equal(calls[1].input.text,text);assert.equal(partial.textVerified,false);});
const unsafe=await prepareMessage({recipient:"01000000001",text},{platform:"win32",run:async()=>JSON.stringify({state:"prepared",message:"미검증",recipientVerified:false,textVerified:true,attachmentVerified:true})});
test("수신인 미검증을 자동 입력 성공으로 표시하지 않음",()=>assert.equal(unsafe.state,"partial"));
let iriunRuns=0;const ensure=createIriunEnsurer("win32",async()=>{iriunRuns++;return JSON.stringify({state:"not-installed",positioned:false});});
const p=ensure(),q=ensure();const missing=await p;
test("Iriun 미설치 건너뛰기·동시 초기화 중복 실행 방지",()=>{assert.equal(p,q);assert.equal(iriunRuns,1);assert.equal(missing.state,"not-installed");assert.ok(IRIUN_SCRIPT.includes("$app.MainWindowHandle"));assert.ok(IRIUN_SCRIPT.includes("App Paths"));assert.ok(IRIUN_SCRIPT.includes("ShowWindowAsync"));});
const help=collectHelpZipEntries("artifacts/k99-v3/public/help");
test("내장 도움말 PNG 20장 보존",()=>assert.equal(Object.keys(help).filter(k=>/\.png$/i.test(k)).length,20));
const home=path.join(folder,"update-home");fs.mkdirSync(home,{recursive:true});const config=path.join(home,"update.json");
fs.writeFileSync(config,JSON.stringify({feedUrl:""}));let sourceUrl="";
const updater=new LocalUpdateService({buildId:"current-build",builtAt:"2026-12-05T00:00:00Z",platform:"win32",home,configFile:config,defaultFeedUrl:"https://updates.example.com/latest.json",fetcher:(async(url:any)=>{sourceUrl=String(url);return Response.json({product:"K99-Smart-Laundry-V3",platform:"win-x64",buildId:"current-build",releasedAt:"2026-12-05T00:00:00Z",url:"https://updates.example.com/test.zip",bytes:123,sha256:"a".repeat(64)});}) as any});
updater.start();for(let i=0;i<1000&&updater.snapshot().state==="running";i++)await new Promise(r=>setTimeout(r,2));
test("빈 업데이트 주소가 기본 연결을 막지 않음",()=>{assert.equal(sourceUrl,"https://updates.example.com/latest.json");assert.equal(updater.snapshot().state,"current");assert.equal(updater.snapshot().message,"현재 최신 버전을 사용 중입니다.");assert.equal(fs.existsSync(path.join(home,"Downloads")),false);});
const write=(name:string,data:string)=>fs.writeFileSync(path.join(folder,name),"\uFEFF"+data);
write("phone-link.ps1",PHONE_LINK_SCRIPT);write("phone-link-fallback.ps1",PHONE_LINK_FALLBACK_SCRIPT);write("iriun.ps1",IRIUN_SCRIPT);
const nativeSource=PHONE_LINK_SCRIPT.match(/Add-Type @"\r?\n([\s\S]*?)\r?\n"@/);
assert.ok(nativeSource,"문자 스크립트의 실제 Windows 전면 활성화 코드");
write("foreground.cs",nativeSource[1]!);
fs.writeFileSync(path.join(folder,"report.json"),JSON.stringify({passed:true,checks,realDatabaseAccess:false,storeModuleBlocked:true,helpImages:20},null,2));
console.log(JSON.stringify({passed:true,checks:checks.length,realDatabaseAccess:false,report:path.join(folder,"report.json")}));
`;
const entry = path.join(folder, "check.ts"), out = path.join(folder, "check.mjs");
fs.writeFileSync(entry, source);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: "node", format: "esm",
  banner: { js: "import {createRequire as k99CreateRequire} from 'node:module';const require=k99CreateRequire(import.meta.url);" },
  packages: "bundle", external: ["react", "react-dom/server"], jsx: "automatic", tsconfig: path.resolve("artifacts/k99-v3/tsconfig.json"),
  plugins: [{ name: "실제-DB-접근-차단", setup(builder) {
    builder.onResolve({ filter: /k99-store$/ }, () => ({ path: "운영-DB-차단", namespace: "blocked-db" }));
    builder.onLoad({ filter: /.*/, namespace: "blocked-db" }, () => ({ contents: "export const dataRoot=" + JSON.stringify(folder) + ";export function readState(){throw Error('실제 DB 접근 금지');}export function transaction(){throw Error('실제 DB 쓰기 금지');}" }));
  }}], alias: { "@": path.resolve("artifacts/k99-v3/src") } });
// 생성된 모듈의 React는 프런트엔드 패키지와 같은 버전을 사용한다.
for (const name of ["react", "react-dom"]) {
  const modules = path.join(folder, "node_modules"); fs.mkdirSync(modules, { recursive: true });
  const target = path.join(modules, name);
  if (!fs.existsSync(target)) fs.symlinkSync(path.dirname(createRequire(path.resolve("artifacts/k99-v3/package.json")).resolve(name + "/package.json")), target, "junction");
}
process.env.K99_V302_CHECK_FOLDER = folder;
await import(pathToFileURL(out).href);

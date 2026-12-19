import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const api = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = api("esbuild");
const folder = path.resolve("generated-artifacts/customer-lookup-login-check");
fs.mkdirSync(folder, { recursive: true });
await build({
  stdin: { resolveDir: process.cwd(), loader: "ts", contents: String.raw`
import assert from "node:assert/strict";
import express from "express";import{request as httpRequest}from"node:http";
import{matchIntakeCustomer}from"./artifacts/k99-v3/src/lib/customer-lookup";
import{matchOrder}from"./artifacts/k99-v3/src/components/order-grid";
import{phoneInputError,inlineNewCustomer,resolveDraftCustomer}from"./artifacts/k99-v3/src/lib/intake-draft-customer";
import{loginInput}from"./artifacts/k99-v3/src/lib/login-input";
import{passwordHash,passwordMatches,phoneId,AccessFault,FREE_END}from"./artifacts/api-server/src/lib/access-policy";
import{loginPasswordMatches}from"./artifacts/api-server/src/lib/access-login-password";
import{CentralAccess}from"./artifacts/api-server/src/lib/access-central-service";
import{AccessStore}from"./artifacts/api-server/src/lib/access-central-store";
import{centralRouter,centralTransport}from"./artifacts/api-server/src/lib/access-central-rpc";
let checks=0;const ok=()=>checks++;
const customer={name:"Kim가상",phone:"010-1234-4738"};
for(const term of["kim","KIM","KiM가상"]){assert(matchIntakeCustomer(customer,term,"name"));ok();}
for(const field of["name","phone"]as const)for(const term of["k4738","K4738"," K4738 "]){assert(!matchIntakeCustomer(customer,term,field));ok();}
assert(matchIntakeCustomer(customer,"4738","phone"));assert(!matchIntakeCustomer(customer,"473","phone"));assert(!matchIntakeCustomer(customer,"4738","name"));ok();
for(const term of["k47381","kk4738","x4738","k473","k 4738","k４７３８"]){assert(!matchIntakeCustomer(customer,term,"phone"));ok();}
const order={customerName:"Kim가상",customerPhone:customer.phone,items:[{name:"셔츠"}]};
for(const term of["k4738","K4738","kim","KIM","4738"]){assert(matchOrder(order as any,term));ok();}
assert(matchOrder({...order,customerPhone:"010-4738-9999"}as any,"k4738"),"기존 이름·전화 혼합 검색 유지");assert(matchOrder({customerName:"홍길동",customerPhone:"01012345678",items:[{name:"바지"}]}as any,"12홍길동"));ok();
for(const term of["k4738","K4738"]){assert(!matchOrder({...order,customerName:"홍길동"}as any,term),"K 접두어로 전화번호를 찾지 않음");ok();}
assert(matchIntakeCustomer({...customer,name:"K4738가상",phone:"01000009999"},"k4738","name"));assert(matchOrder({...order,customerName:"K4738가상",customerPhone:"01000009999"}as any,"k4738"),"일반 이름 문자열 검색은 유지");ok();
assert(phoneInputError("k4738"));assert(phoneInputError("K4738"));assert.equal(inlineNewCustomer({name:"가상신규",phone:"k4738"},[]),null);
let created=0;await assert.rejects(resolveDraftCustomer("가상신규","k4738",[],{create:async()=>{created++;throw Error("저장 금지")},reload:async()=>[]}),/연락처/);assert.equal(created,0);ok();
const hashes=[await passwordHash("k4738"),await passwordHash("K4738")];
for(const hash of hashes)for(const input of["k4738","K4738"]){assert(await loginPasswordMatches(input,hash));ok();}
assert.equal(await passwordMatches("k4738",hashes[1]),false);assert.equal(await passwordMatches("K4738",hashes[0]),false);ok();
for(const input of["k4738","K4738","k-4738","K-4738","ㅏ4738","ㅏ-4738","k 4738","k４７３８","K4738 "," K4738"]){assert.equal(await loginPasswordMatches(input,hashes[0],"member"),true);ok();}
for(const input of["k4739","k47381","kk4738","x4738","k473","K4738\n"]){assert.equal(await loginPasswordMatches(input,hashes[0],"member"),false);ok();}
assert.equal(await loginPasswordMatches("K4738",hashes[0],"admin"),false);assert.equal(await loginPasswordMatches("k4738",hashes[0],"admin"),true);ok();
const trailingHash=await passwordHash("k4738\n");assert.equal(await loginPasswordMatches("K4738\n",trailingHash),false);assert(await loginPasswordMatches("k4738\n",trailingHash));ok();
const generic=await passwordHash("OriginalAbC12");assert(await loginPasswordMatches("OriginalAbC12",generic));assert.equal(await loginPasswordMatches("originalabc12",generic),false);ok();
for(const input of["4738","k4738","K4738"])assert.throws(()=>phoneId(input),AccessFault);ok();
const data=new FormData();data.set("phone","010-0000-0004");data.set("password","K4738");const transmitted=JSON.parse(JSON.stringify(loginInput(data)));assert.equal(transmitted.password,"K4738");assert.equal(transmitted.phone,"010-0000-0004");ok();

// 중앙 인증 서비스·RPC를 메모리 SQL 모형으로 검사한다. 실제 DB 드라이버/연결은 사용하지 않는다.
const now=FREE_END-1000;
const base={store_name:"격리",blocked:false,failed_attempts:0,locked_at:null,unlocked_at:null,approval_until:null,trial_started_at:null,trial_until:null,last_login_at:null,consented_at:null,created_at:new Date(now-1000),recovery_pin_hash:"합성 PIN 보존",recovery_pin_failed_attempts:0};
const users=[1,2,3,4].map(n=>({...base,id:"fake-"+n,name:"가상"+n,phone:"0000000000"+n,role:n<4?"admin":"member",password_hash:hashes[n%2]}));
const sessions=new Map(),events=[],queries=[];
const client={release(){},async query(sql:string,v:any[]=[]){queries.push(sql);const result=(rows:any[]=[])=>({rows,rowCount:rows.length});
 if(["BEGIN","COMMIT","ROLLBACK"].includes(sql)||sql.startsWith("SELECT pg_advisory"))return result();
 if(sql.startsWith("SELECT COUNT(*) AS n"))return result([{n:users.filter(u=>u.role==="admin").length}]);
 if(sql.startsWith("SELECT * FROM k99_access_members WHERE phone="))return result(users.filter(u=>u.phone===v[0]).map(u=>({...u})));
 if(sql.startsWith("SELECT * FROM k99_access_members WHERE id="))return result(users.filter(u=>u.id===v[0]).map(u=>({...u})));
 if(sql.startsWith("UPDATE k99_access_members SET failed_attempts=0")){users.find(u=>u.id===v[0])!.failed_attempts=0;return result();}
 if(sql.startsWith("UPDATE k99_access_members SET failed_attempts=$2")){const u=users.find(u=>u.id===v[0])!;u.failed_attempts=v[1];if(v[2])u.locked_at=v[3];return result();}
 if(sql.startsWith("UPDATE k99_access_members SET last_login_at=")){users.find(u=>u.id===v[0])!.last_login_at=v[1];return result();}
 if(sql.startsWith("INSERT INTO k99_access_events")){events.push({kind:v[6],detail:v[8]});return result();}
 if(sql.startsWith("INSERT INTO k99_access_sessions")){sessions.set(v[0],{user_id:v[1],expires_at:v[2],admin_until:null});return result();}
 if(sql.startsWith("UPDATE k99_access_sessions SET expires_at=")){for(const s of sessions.values())if(s.user_id===v[0]){s.expires_at=v[1];s.admin_until=v[1];}return result();}
 throw Error("격리 모형에 정의하지 않은 SQL 경로");
}};
const store=new AccessStore({connect:async()=>client}as any),service=new CentralAccess(store,()=>now);
const app=express();app.use(express.json());app.use("/api/k99-auth",centralRouter(centralTransport(service)));
const server=await new Promise<any>(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
const post=async(phone:string,password:string)=>new Promise<{status:number,body:any}>((resolve,reject)=>{const request=httpRequest({hostname:"127.0.0.1",port:server.address().port,path:"/api/k99-auth/rpc",method:"POST",headers:{"content-type":"application/json"}},response=>{let body="";response.setEncoding("utf8");response.on("data",chunk=>body+=chunk);response.on("end",()=>resolve({status:response.statusCode!,body:JSON.parse(body)}));});request.on("error",reject);request.end(JSON.stringify({operation:"action",input:{action:"login",phone,password}}));});
try{
 const protectedValues=()=>JSON.stringify(users.map(u=>({hash:u.password_hash,role:u.role,approval:u.approval_until,trial:u.trial_until,pin:u.recovery_pin_hash})));
 const before=protectedValues();
 assert.equal((await post(users[0].phone,"K4738")).status,200);assert.equal((await post(users[0].phone,"k4738")).status,401);users[0].failed_attempts=0;ok();
 for(const password of["k4738","K4738","K-4738","ㅏ-4738"]){const reply=await post(users[3].phone,password);assert.equal(reply.status,200);assert(reply.body.result.token);assert.equal(users[3].failed_attempts,0);ok();}
 const member=users[3];member.failed_attempts=4;const success=await post(member.phone,"k4738");assert.equal(success.status,200);assert.equal(member.failed_attempts,0);assert.equal(member.locked_at,null);ok();
 const failures=events.filter(e=>e.kind==="비밀번호 오류").length;
 const rejected=await post(member.phone,"k9999");assert.equal(rejected.status,401);assert.equal(member.failed_attempts,1);assert.equal(events.filter(e=>e.kind==="비밀번호 오류").length,failures+1);ok();
 member.failed_attempts=4;assert.equal((await post(member.phone,"K9999")).status,423);assert.equal(member.failed_attempts,5);assert(member.locked_at);assert.equal((await post(member.phone,"k4738")).status,423);ok();
 member.failed_attempts=0;member.locked_at=null;member.blocked=true;assert.equal((await post(member.phone,"k4738")).status,403);assert.equal(member.failed_attempts,0);member.blocked=false;ok();
 assert.equal((await post("4738","k4738")).status,400);assert.equal((await post("k4738","k4738")).status,400);assert.equal(member.failed_attempts,0);ok();
 assert.equal(protectedValues(),before,"해시·권한·이용기간·PIN 보존");assert(!queries.some(q=>q.startsWith("UPDATE")&&/password_hash|recovery_pin_hash|approval_until/.test(q)));ok();
 console.log(JSON.stringify({passed:true,checks,realDatabaseConnected:false,fullPhoneRequired:true,singleFailureCount:true,hashesAndPinPreserved:true,centralRpcTested:true}));
}finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
` },
  outfile: path.join(folder, "check.mjs"), bundle: true, platform: "node", format: "esm", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src"), express: api.resolve("express") }, loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl" },
  banner: { js: 'import{createRequire as makeRequire}from"node:module";const require=makeRequire(import.meta.url);' },
});
execFileSync(process.execPath, [path.join(folder, "check.mjs")], { stdio: "inherit", timeout: 60000 });

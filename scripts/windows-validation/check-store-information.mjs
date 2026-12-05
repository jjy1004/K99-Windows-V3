import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const root = path.resolve(import.meta.dirname, "../..");
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const dir = path.join(root, "generated-artifacts/store-information-check");
fs.mkdirSync(dir, { recursive: true });
await build({ stdin: { sourcefile: "store-information.test.ts", resolveDir: root, loader: "ts", contents: `
import assert from "node:assert/strict";import fs from"node:fs";import path from"node:path";import{randomUUID}from"node:crypto";import{DatabaseSync}from"node:sqlite";
import{DEFAULT_STORE_INFORMATION as defaults}from"@workspace/k99-core/store-information";
import{settingsDefaults}from"./artifacts/api-server/src/lib/k99-settings";
import{SaveSettingsBody,SaveSettingsResponse,GetWorkspaceResponse}from"@workspace/api-zod";
process.env.NODE_ENV="test";const dir=path.resolve("generated-artifacts/store-information-check/db-"+randomUUID());process.env.K99_TEST_DATA_DIR=dir;
const store=await import("./artifacts/api-server/src/lib/k99-store");let checks=0;const ok=()=>checks++;
const info=({introduction,phone,storeDiscountNotice})=>({introduction,phone,storeDiscountNotice});
try{
 const db=new DatabaseSync(path.join(dir,"preview.sqlite"),{readOnly:true});const raw=()=>db.prepare("SELECT body FROM preview_state WHERE id=1").get().body;
 const before=raw(),domainBefore=store.readState(),initial=GetWorkspaceResponse.parse(store.workspace());assert.equal(raw(),before);ok();
 assert.deepEqual(info(initial.settings),defaults);assert.equal(defaults.introduction.split("\\n\\n").length,5);
 assert.equal(defaults.phone,"010-8145-2299");assert.equal(defaults.storeDiscountNotice,"10만 원 이상 10% 할인\\n20만 원 이상 15% 할인");ok();
 const old=JSON.parse(before),legacy={...old.settings,phone:"02-000-0000",introduction:" 기존 직접 저장 소개\\n\\n둘째 문단 "};
 const normalized=settingsDefaults(legacy);assert.equal(normalized.phone,legacy.phone);assert.equal(normalized.introduction,legacy.introduction);assert.equal(normalized.storeDiscountNotice,defaults.storeDiscountNotice);ok();
 const custom=SaveSettingsResponse.parse(store.saveSettings(SaveSettingsBody.parse({...initial.settings,phone:"02-000-0000",introduction:"직접 수정 소개\\n\\n두 번째 문단",storeDiscountNotice:"30만 원 이상 20% 할인\\n자유 조건"})));
 assert.equal(custom.introduction,"직접 수정 소개\\n\\n두 번째 문단");assert.equal(custom.storeDiscountNotice,"30만 원 이상 20% 할인\\n자유 조건");
 assert.deepEqual(info(GetWorkspaceResponse.parse(store.workspace()).settings),info(custom));ok();
 const assertUnrelated=(saved)=>{for(const key of Object.keys(initial.settings))if(!["phone","introduction","storeDiscountNotice","settingsRevision"].includes(key))assert.deepEqual(saved[key],initial.settings[key],key);};
 assertUnrelated(custom);const workspaceCustom=GetWorkspaceResponse.parse(store.workspace());ok();
 assert.throws(()=>store.saveSettings({...initial.settings,...defaults}),/다른 화면/);assert.deepEqual(info(store.workspace().settings),info(custom));ok();
 const restored=SaveSettingsResponse.parse(store.saveSettings(SaveSettingsBody.parse({...custom,...defaults})));assert.deepEqual(info(restored),defaults);assertUnrelated(restored);ok();
 const blank=SaveSettingsResponse.parse(store.saveSettings(SaveSettingsBody.parse({...restored,phone:"",introduction:"",storeDiscountNotice:""})));
 assert.deepEqual(info(blank),{phone:"",introduction:"",storeDiscountNotice:""});assert.deepEqual(info(store.workspace().settings),info(blank));assertUnrelated(blank);ok();
 const omitted=SaveSettingsResponse.parse(store.saveSettings(SaveSettingsBody.parse({storeName:blank.storeName,phone:blank.phone,archiveRoot:blank.archiveRoot,tagEnabled:blank.tagEnabled,footswitchKey:blank.footswitchKey,settingsRevision:blank.settingsRevision})));
 assert.deepEqual(info(omitted),info(blank));ok();
 assert(!SaveSettingsBody.safeParse({...blank,storeDiscountNotice:"가".repeat(1001)}).success);assert(!SaveSettingsBody.safeParse({...blank,introduction:"가".repeat(1001)}).success);ok();
 const after=JSON.parse(raw());for(const key of Object.keys(domainBefore))if(key!=="settings")assert.deepEqual(after[key],domainBefore[key],key);
 // 원시 초기 자료의 기존 읽기 호환 보완을 별도로 대조한다. 검사 때문에 업무 데이터를 복원하지 않는다.
 const legacyDifferences=[];for(const c of old.customers){const next=after.customers.find(v=>v.id===c.id);for(const k of Object.keys(next))if(JSON.stringify(next[k])!==JSON.stringify(c[k])){assert.equal(k,"address");assert.equal(next[k],"");assert.equal(c[k],undefined);legacyDifferences.push("기존 호환: 고객 주소 미설정 → 빈값");}}
 for(const o of old.orders){const next=after.orders.find(v=>v.id===o.id);for(const item of o.items){const changed=next.items.find(v=>v.id===item.id);for(const k of Object.keys(changed))if(JSON.stringify(changed[k])!==JSON.stringify(item[k])){assert.equal(k,"amountClass");assert.equal(changed[k],"general");assert.equal(item[k],undefined);legacyDifferences.push("기존 호환: 품목 분류 미설정 → 일반");}}}ok();
 fs.writeFileSync(path.resolve("generated-artifacts/store-information-check/golden.json"),JSON.stringify({initial,workspaceCustom,custom,restored,blank}));db.close();
 console.log(JSON.stringify({통과:true,검사수:checks,다섯문단줄바꿈:true,기존값보존:true,직접저장한빈값보존:true,기존호환정규화제외업무데이터불변:true,원시초기자료의기존호환차이:[...new Set(legacyDifferences)],읽기시DB변경없음:true,운영DB미접근:true}));
}finally{store.closeTestDatabase();fs.rmSync(dir,{recursive:true,force:true});}
` }, outfile: path.join(dir, "check.mjs"), bundle: true, platform: "node", format: "esm",
  banner: { js: 'import { createRequire as k99TestRequire } from "node:module"; const require = k99TestRequire(import.meta.url);' }, alias: {
  "@workspace/api-zod": path.join(root, "lib/api-zod/src/index.ts"),
  "@workspace/k99-core/policies": path.join(root, "lib/k99-core/policies.mjs"),
  "@workspace/k99-core/store-information": path.join(root, "lib/k99-core/store-information.mjs"),
}, logLevel: "silent" });
execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(dir, "check.mjs")], { cwd: root, stdio: "inherit" });

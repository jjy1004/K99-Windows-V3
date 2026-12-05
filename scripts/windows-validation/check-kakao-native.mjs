import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";
const{build}=createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir=path.resolve("generated-artifacts/kakao-native-check");fs.mkdirSync(dir,{recursive:true});
await build({stdin:{resolveDir:process.cwd(),loader:"ts",contents:String.raw`
import assert from"node:assert/strict";import fs from"node:fs";import path from"node:path";import{randomUUID}from"node:crypto";import{EventEmitter}from"node:events";
import{nativeKakaoCandidates,findNativeKakao,spawnNativeKakao}from"./artifacts/api-server/src/lib/k99-kakao-native";
import{KAKAO_DISCOVER_SCRIPT,KAKAO_PATH_FUNCTIONS}from"./artifacts/api-server/src/lib/k99-kakao-path";
process.env.NODE_ENV="test";const fixture=path.resolve("generated-artifacts/kakao-native-check","db-"+randomUUID());process.env.K99_TEST_DATA_DIR=fixture;
const store=await import("./artifacts/api-server/src/lib/k99-store"),desktop=await import("./artifacts/api-server/src/lib/k99-desktop");
const env={"ProgramFiles(x86)":"C:\\Program Files (x86)",ProgramFiles:"C:\\Program Files",LOCALAPPDATA:"C:\\Users\\검정\\AppData\\Local",USERPROFILE:"C:\\Users\\검정"};
const candidates=nativeKakaoCandidates(env),saved="D:\\실제 설치\\KakaoTalkUI.exe",invalid="C:\\Users\\다른매장\\KakaoTalk.exe";
let launches:string[]=[],unrefs=0;const create=((exe,args,options)=>{
 assert.deepEqual(args,[]);assert.deepEqual(options,{detached:true,stdio:"ignore",windowsHide:false});launches.push(exe);
 const child=new EventEmitter();Object.assign(child,{unref:()=>unrefs++});queueMicrotask(()=>child.emit("spawn"));return child;
}) as any;
const save=(value:string)=>store.saveSettings({...store.readState().settings,kakaoExecutablePath:value});
const business=()=>{const copy=structuredClone(store.readState());delete copy.settings.kakaoExecutablePath;delete copy.settings.settingsRevision;return copy;};
let before;let checks=0;
try{
 assert.deepEqual(candidates.slice(0,6),["C:\\Program Files (x86)\\Kakao\\KakaoTalk\\KakaoTalk.exe","C:\\Program Files\\Kakao\\KakaoTalk\\KakaoTalk.exe","C:\\Users\\검정\\AppData\\Local\\Programs\\Kakao\\KakaoTalk\\KakaoTalk.exe","C:\\Kakao\\KakaoTalk\\KakaoTalk.exe","D:\\Kakao\\KakaoTalk\\KakaoTalk.exe","D:\\Program Files (x86)\\Kakao\\KakaoTalk\\KakaoTalk.exe"]);checks++;
 assert.ok(nativeKakaoCandidates({USERPROFILE:"D:\\현재 사용자"}).includes("D:\\현재 사용자\\AppData\\Local\\Programs\\Kakao\\KakaoTalk\\KakaoTalk.exe"));checks++;
 save(saved);before=business();
 let result=await desktop.openKakao({platform:"win32",env,exists:file=>file===saved,run:async()=>assert.fail("유효한 수동 경로는 재탐색 금지"),spawnProcess:create});
 assert.equal(result.state,"opened");assert.equal(launches.at(-1),saved);assert.equal(store.readState().settings.kakaoExecutablePath,saved);assert.deepEqual(business(),before);checks++;
 for(const target of candidates){
  save(invalid);before=business();const reads:string[]=[];
  result=await desktop.openKakao({platform:"win32",env,exists:file=>{reads.push(file);return file===target;},run:async()=>assert.fail("직접 후보가 있으면 PowerShell 미사용"),spawnProcess:create});
  assert.equal(result.state,"opened");assert.equal(reads[0],invalid);assert.equal(store.readState().settings.kakaoExecutablePath,target);assert.equal(launches.at(-1),target);assert.deepEqual(business(),before);checks++;
 }
 save(invalid);before=business();
 result=await desktop.openKakao({platform:"win32",env,exists:file=>file===saved,spawnProcess:create,run:async(script,input)=>{
  assert.equal(script,KAKAO_DISCOVER_SCRIPT);assert.deepEqual(input,{configuredPath:""});assert.equal(store.readState().settings.kakaoExecutablePath,"","무효 경로는 탐색 전에 폐기");
  return JSON.stringify({state:"found",executablePath:saved});
 }});
 assert.equal(result.state,"opened");assert.equal(store.readState().settings.kakaoExecutablePath,saved);assert.deepEqual(business(),before);checks++;
 save(invalid);before=business();
 result=await desktop.openKakao({platform:"win32",env,exists:()=>false,spawnProcess:()=>assert.fail("없으면 실행 금지"),run:async()=>JSON.stringify({state:"not-installed"})});
 assert.equal(result.state,"not-installed");assert.ok(result.message.includes("매장 맞춤 설정"));assert.equal(store.readState().settings.kakaoExecutablePath,"");assert.deepEqual(business(),before);checks++;
 save(saved);before=business();
 const rejectCreate=(()=>{const child=new EventEmitter();queueMicrotask(()=>child.emit("error",Error("실행 차단")));return child;}) as any;
 result=await desktop.openKakao({platform:"win32",exists:file=>file===saved,spawnProcess:rejectCreate});
 assert.equal(result.state,"failed");assert.ok(result.message.includes("실행 요청이 거부"));assert.equal(store.readState().settings.kakaoExecutablePath,saved);assert.deepEqual(business(),before);checks++;
 result=await desktop.openKakao({platform:"win32",exists:()=>false,run:async()=>{throw Error("탐색 차단");}});
 assert.equal(result.state,"failed");assert.ok(!result.message.includes("설치 파일을 찾지 못"));checks++;
 assert.equal((await desktop.openKakao({platform:"linux",exists:()=>assert.fail("Linux 파일 탐색 금지"),spawnProcess:create})).state,"local-required");checks++;
 // 탐색 중 사용자가 저장한 새 수동 경로는 덮어쓰지 않는다.
 save(invalid);before=business();
 result=await desktop.openKakao({platform:"win32",env,exists:file=>file===saved,spawnProcess:create,run:async()=>{save(candidates[0]);return JSON.stringify({state:"found",executablePath:saved});}});
 assert.equal(result.state,"opened");assert.equal(store.readState().settings.kakaoExecutablePath,candidates[0]);assert.deepEqual(business(),before);checks++;
 for(const activation of ['{"activated":true}','{"activated":false}',"잘못된 응답"]){
  save(saved);before=business();
  result=await desktop.openKakao({platform:"win32",exists:file=>file===saved,spawnProcess:create,activateWindow:async()=>activation});
  assert.equal(result.state,"opened");assert.deepEqual(business(),before);
  assert.ok(result.message.includes(activation.includes("true")?"앞으로":"작업표시줄"));checks++;
 }
 result=await desktop.openKakao({platform:"win32",exists:file=>file===saved,spawnProcess:create,activateWindow:async()=>{throw Error("창 활성화 차단");}});
 assert.equal(result.state,"opened");assert.ok(result.message.includes("작업표시줄"));checks++;
 assert.equal(unrefs,launches.length,"spawn 수락마다 unref, 프로세스 종료·창 감지는 성공 조건이 아님");checks++;
 for(const token of["Uninstall\\KakaoTalk","InstallLocation","DisplayIcon","$env:APPDATA","카카오톡\\카카오톡.lnk","TargetPath"])assert.ok(KAKAO_PATH_FUNCTIONS.includes(token),token);
 assert.ok(!KAKAO_DISCOVER_SCRIPT.includes("Start-Process"),"탐색 자체는 앱 실행 금지");checks++;
 const source=fs.readFileSync("artifacts/api-server/src/lib/k99-desktop.ts","utf8");
 assert.ok(!source.includes("카카오톡 실행 결과를 확인하지 못했습니다"));assert.ok(!source.includes("KAKAO_OPEN_SCRIPT"));checks++;
 console.log(JSON.stringify({통과:true,검사수:checks,실제카카오톡실행:false,DB접근:false,메모리모형사용:true,기존업무데이터보존:true,실제Windows검증:false}));
}finally{store.closeTestDatabase();fs.rmSync(fixture,{recursive:true,force:true});}
`},outfile:path.join(dir,"check.mjs"),bundle:true,platform:"node",format:"esm",
plugins:[{name:"업무-DB-접근-차단",setup(plugin){
 plugin.onResolve({filter:/k99-store$/},()=>({path:"memory-store",namespace:"test-memory"}));
 plugin.onLoad({filter:/.*/,namespace:"test-memory"},()=>({loader:"js",contents:`
 const state={settings:{},customers:[],orders:[],voucherLedger:[]};
 export const dataRoot="";
 export const readState=()=>state;
 export const saveSettings=value=>{state.settings={...value};};
 export const transaction=fn=>fn(state);
 export const closeTestDatabase=()=>{};
 `}));
}}],
banner:{js:'import{createRequire as testRequire}from"node:module";const require=testRequire(import.meta.url);'},logLevel:"silent"});
execFileSync(process.execPath,[path.join(dir,"check.mjs")],{stdio:"inherit"});

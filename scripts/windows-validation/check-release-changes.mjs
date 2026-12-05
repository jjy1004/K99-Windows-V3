import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = require("esbuild");
const dir = path.resolve("generated-artifacts/release-changes-check");
fs.mkdirSync(dir, { recursive: true });
await build({
  stdin: { resolveDir: process.cwd(), loader: "ts", contents: String.raw`
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readGithubRelease, fetchGithubAsset, GITHUB_RELEASES_URL } from "./artifacts/api-server/src/lib/k99-github-release";
import { LocalUpdateService } from "./artifacts/api-server/src/lib/k99-local-update";
import { prepareMessage } from "./artifacts/api-server/src/lib/k99-desktop";
import { PHONE_LINK_SCRIPT } from "./artifacts/api-server/src/lib/k99-desktop-script";
const checks:string[]=[];
const check=(value:unknown,name:string)=>{assert.ok(value,name);checks.push(name)};
const prefix="https://github.com/jjy1004/K99-Windows-V3/releases/download/v3.0.0/";
const feed={product:"K99-Smart-Laundry-V3",platform:"win-x64",buildId:"b".repeat(40),releasedAt:"2026-12-05T00:00:00Z",url:prefix+"K99.zip",bytes:4,sha256:"a".repeat(64)};
const meta={draft:false,prerelease:false,tag_name:"v3.0.0",target_commitish:feed.buildId,html_url:"https://github.com/jjy1004/K99-Windows-V3/releases/tag/v3.0.0",
 assets:[{name:"K99-update.json",size:400,browser_download_url:prefix+"K99-update.json"},{name:"K99.zip",size:4,browser_download_url:feed.url,digest:"sha256:"+feed.sha256}]};
const fake=(m=meta,f=feed)=>async(url:any)=>new Response(JSON.stringify(String(url).startsWith("https://api.github.com/")?m:f));
check((await readGithubRelease(fake() as any)).feed.buildId===feed.buildId,"지정 저장소의 정식 릴리스·명세 읽기");
for(const [key,value] of [["draft",true],["prerelease",true],["html_url","https://github.com/other/repo"],["tag_name","../../other"]] as const){
 await assert.rejects(readGithubRelease(fake({...meta,[key]:value}) as any));checks.push("잘못된 릴리스 차단: "+key);
}
for(const f of [{...feed,url:"https://example.com/K99.zip"},{...feed,bytes:5},{...feed,sha256:"c".repeat(64)},{...feed,buildId:"c".repeat(40)}]){
 await assert.rejects(readGithubRelease(fake(meta,f) as any));checks.push("명세·첨부 불일치 차단");
}
let redirected=0;
const fetcher=async()=>++redirected===1?new Response(null,{status:302,headers:{location:"https://release-assets.githubusercontent.com/test/file?sig=test"}}):new Response("정상");
check((await fetchGithubAsset(fetcher as any,feed.url,AbortSignal.timeout(1000))).ok,"공식 GitHub 파일 호스트 이동 허용");
for(const location of ["http://release-assets.githubusercontent.com/file","https://example.com/file","https://github.com/other/repo/file"]){
 await assert.rejects(fetchGithubAsset((async()=>new Response(null,{status:302,headers:{location}})) as any,feed.url,AbortSignal.timeout(1000)));checks.push("외부 이동 차단");
}
const settle=async(service:LocalUpdateService)=>{for(let i=0;i<500;i++){if(service.snapshot().state!=="running")return service.snapshot();await new Promise(r=>setTimeout(r,5));}throw Error("업데이트 대기 초과")};
let service=new LocalUpdateService({buildId:feed.buildId,builtAt:feed.releasedAt,defaultFeedUrl:GITHUB_RELEASES_URL,fetcher:fake() as any});
service.start();check((await settle(service)).state==="current","같은 빌드는 최신으로 표시");
service=new LocalUpdateService({buildId:"이전판",builtAt:"2026-12-04T00:00:00Z",defaultFeedUrl:GITHUB_RELEASES_URL,fetcher:fake() as any,platform:"linux"});
service.start();check((await settle(service)).state==="local-required","웹에서는 다운로드·프로그램 실행 금지");
service=new LocalUpdateService({buildId:"이전판",defaultFeedUrl:GITHUB_RELEASES_URL,fetcher:(async()=>new Response("없음",{status:404})) as any});
service.start();check((await settle(service)).state==="error","릴리스 없음·네트워크 오류를 최신으로 오인하지 않음");
const input={recipient:"01012345678",text:"완성 안내\n전체 문구입니다."};
let calls=0;
const run=async(script:string,value:any)=>{calls++;assert.equal(script,PHONE_LINK_SCRIPT);assert.equal(value.recipient,input.recipient);assert.equal(value.text,input.text);return JSON.stringify({state:"prepared",message:"격리 준비",recipientVerified:true,textVerified:true,attachmentVerified:true})};
check((await prepareMessage(input,{platform:"win32",run})).state==="prepared"&&calls===1,"고객 번호·전체 본문 그대로 로컬 대화 준비");
check((await prepareMessage(input,{platform:"win32",run:async()=>JSON.stringify({state:"prepared",recipientVerified:false,textVerified:true,attachmentVerified:true})})).state==="partial","수신자 미확인 결과는 준비 완료 차단");
check((await prepareMessage(input,{platform:"linux",run:async()=>assert.fail("실제 앱 실행 금지")})).state==="local-required","클라우드에서 휴대폰 앱 조작 금지");
for(const marker of ["[Windows.Forms.Clipboard]::SetText([string]$p.text)","function IsListEntry","if($existing)","$current.TrimEnd() -ne $expected.TrimEnd()","if(!$current.Trim()){SetValue $body $p.text}"]){
 check(PHONE_LINK_SCRIPT.includes(marker),"문자 원문·대화·기존 초안 보호: "+marker);
}
check(!/Find .*전송|Find .*Send|SendWait\("\{ENTER\}"\)/.test(PHONE_LINK_SCRIPT),"자동 전송 경로 없음");
console.log(JSON.stringify({passed:true,checks:checks.length,details:checks,realDatabaseAccess:false,realMessagesSent:false,windowsVerified:false}));
` },
  outfile: path.join(dir, "check.mjs"), bundle: true, platform: "node", format: "esm",
  plugins: [{ name: "업무DB차단", setup(plugin) {
    plugin.onResolve({ filter: /k99-store$/ }, () => ({ path: "blocked-store", namespace: "blocked" }));
    plugin.onLoad({ filter: /.*/, namespace: "blocked" }, () => ({ loader: "js", contents:
      'export const dataRoot=""; export function readState(){throw Error("업무 DB 접근 금지")} export function transaction(){throw Error("업무 DB 쓰기 금지")}' }));
  } }],
  banner: { js: 'import {createRequire as testRequire} from "node:module";const require=testRequire(import.meta.url);' },
  logLevel: "silent",
});
execFileSync(process.execPath, [path.join(dir, "check.mjs")], { stdio: "inherit" });

// 동일한 실제 문자 버튼을 API·클립보드 모형에만 연결해 격리 렌더한다.
await build({
  entryPoints: ["artifacts/k99-v3/src/lib/message-recovery.browser-test.tsx"],
  outfile: path.join(dir, "test.js"), bundle: true, platform: "browser", format: "esm", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"development"' },
  plugins: [{ name: "격리-메시지-API", setup(plugin) {
    plugin.onResolve({ filter: /^@workspace\/api-client-react$/ }, () => ({ path: "api", namespace: "mock" }));
    plugin.onResolve({ filter: /^(?:@\/hooks\/use-k99|\.\/use-k99)$/ }, () => ({ path: "workspace", namespace: "mock" }));
    plugin.onResolve({ filter: /management\/message-history$/ }, () => ({ path: "history", namespace: "mock" }));
    plugin.onLoad({ filter: /.*/, namespace: "mock" }, args => ({ loader: "js", contents:
      args.path === "workspace" ? 'export function useWorkspace(){return {data:{settings:{storeName:"격리 매장",phone:"00000000000",messages:{}},orders:[],customers:[]}}}'
      : args.path === "history" ? "export function MessageHistoryPanel(){return null}"
      : `
      export function getGetWorkspaceQueryKey(){return ["격리검사"]}
      export function usePrepareLocalMessage(){return {mutateAsync:async({data})=>{
        window.__messageRecoveryCalls.push({kind:"sms",data});
        return {state:"prepared",message:"격리 문자 작성 확인. 실제 발송하지 않았습니다."};
      }}}
      export function useOpenLocalKakao(){return {mutateAsync:async()=>{
        window.__messageRecoveryCalls.push({kind:"kakao"});
        return {state:window.__messageRecoveryResult,message:"격리 카카오톡 응답"};
      }}}
    ` }));
  } }],
  logLevel: "warning",
});
fs.writeFileSync(path.join(dir, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/index.css?direct"><title>문자 보내기 격리 검사</title><h1 id="result">검사 중</h1><div id="fixture"></div><ul id="checks"></ul><script type="module" src="./test.js"></script></html>');

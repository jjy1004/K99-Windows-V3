import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const root = process.cwd();
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const ts = createRequire(path.join(root, "package.json"))("typescript");
const dir = path.join(root, "generated-artifacts/social-shortcuts-check");
fs.mkdirSync(dir, { recursive: true });
const previous = file => execFileSync("git", ["show", `HEAD:${file}`], { encoding: "utf8" });
const current = file => fs.readFileSync(file, "utf8");
function namedFunction(source, name) {
  const file = ts.createSourceFile("검사.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let match;
  function visit(node) {
    if ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && node.name?.getText(file) === name) match = node.getText(file);
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert.ok(match, `${name} 원문 확인`);
  return match;
}
for (const [file, names] of [
  ["artifacts/api-server/src/lib/k99-desktop.ts", ["prepareMessage", "assertDesktopCaller", "runDesktopScript", "openPhotoFolder"]],
  ["artifacts/k99-v3/src/components/message-actions.tsx", ["run", "blobDataUrl"]],
  ["artifacts/k99-v3/src/components/shell.tsx", ["openEco"]],
  ["artifacts/k99-v3/src/pages/settings.tsx", ["Settings"]],
]) for (const name of names) assert.equal(namedFunction(current(file), name), namedFunction(previous(file), name), `${name} 기존 처리 보존`);
const storeFile = "artifacts/api-server/src/lib/k99-store.ts";
assert.equal(current(storeFile).replace(", input.bandUrl,", ","), previous(storeFile), "기존 DB·접수·결제 로직은 밴드 URL 검증 항목 외 원문 보존");
const backend = String.raw`
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SaveSettingsBody } from "@workspace/api-zod";
import { KAKAO_OPEN_SCRIPT } from "./artifacts/api-server/src/lib/k99-kakao-script";
process.env.NODE_ENV="test";
const fixture=path.resolve("generated-artifacts/social-shortcuts-check","db-"+randomUUID());
process.env.K99_TEST_DATA_DIR=fixture;
const store=await import("./artifacts/api-server/src/lib/k99-store");
const desktop=await import("./artifacts/api-server/src/lib/k99-desktop");
const unchanged=s=>{const copy=structuredClone(s);delete copy.settings.bandUrl;delete copy.settings.settingsRevision;return copy};
try {
 store.saveSettings(store.readState().settings);
 const before=store.readState();
 const data={...before.settings,bandUrl:"https://band.us/band/12345678"};
 assert.equal(SaveSettingsBody.parse(data).bandUrl,data.bandUrl);
 store.saveSettings(data);
 assert.equal(store.readState().settings.bandUrl,data.bandUrl);
 assert.deepEqual(unchanged(store.readState()),unchanged(before));
 for(const url of ["javascript:alert(1)","http://band.us","https://user:password@band.us"]) {
  const saved=store.readState();assert.throws(()=>store.saveSettings({...saved.settings,bandUrl:url}));
  assert.deepEqual(store.readState(),saved);
 }
 store.saveSettings({...store.readState().settings,bandUrl:""});
 assert.equal(store.readState().settings.bandUrl,"");
 assert.deepEqual(unchanged(store.readState()),unchanged(before));
 assert.equal((await desktop.openKakao({platform:"linux",run:()=>assert.fail("클라우드에서 Windows 호출 금지")})).state,"local-required");
 for(const state of ["opened","partial","failed","not-installed"]) {
  const response=await desktop.openKakao({platform:"win32",run:async(script,input)=>{
   assert.equal(script,KAKAO_OPEN_SCRIPT);assert.deepEqual(input,{});
   return JSON.stringify({state,message:"합성 실행 응답"});
  }});
  assert.equal(response.state,state);
 }
 assert.equal((await desktop.openKakao({platform:"win32",run:async()=>"{잘못된 응답"})).state,"failed");
 assert.equal((await desktop.openKakao({platform:"win32",run:async()=>'{"state":"prepared","message":"허용하지 않은 성공"}'})).state,"failed");
 assert.throws(()=>desktop.assertDesktopCaller("192.168.0.2","https://outside.invalid","127.0.0.1:47993","cross-site"));
 desktop.assertDesktopCaller("127.0.0.1","http://127.0.0.1:47993","127.0.0.1:47993","same-origin");
 for(const marker of ["ShowWindowAsync","SetForegroundWindow","AttachThreadInput","GetForegroundWindow","not-installed",'state="partial"']) assert.ok(KAKAO_OPEN_SCRIPT.includes(marker));
 assert.ok(!/SendKeys|Clipboard|Stop-Process|taskkill/.test(KAKAO_OPEN_SCRIPT),"키 전송·클립보드·프로세스 종료 없음");
 console.log("통과: 밴드 저장·비우기·안전한 URL 검증·기존 데이터 보존·카카오톡 응답 분기·클라우드/원격 조작 차단");
} finally {store.closeTestDatabase();fs.rmSync(fixture,{recursive:true,force:true})}
`;
await build({ stdin: { contents: backend, resolveDir: root, sourcefile: "social-shortcuts.test.ts", loader: "ts" },
  outfile: path.join(dir, "backend.mjs"), bundle: true, platform: "node", format: "esm", logLevel: "silent",
  nodePaths: [path.join(root, "artifacts/api-server/node_modules")] });
execFileSync(process.execPath, [path.join(dir, "backend.mjs")], { stdio: "inherit" });
console.log("통과: 기존 메시지 복사·문자·이미지·사진 폴더·외부 프로그램·설정 동시 편집·업무 저장 처리 원문 보존");
const browser = String.raw`
import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {SocialShortcuts} from "@/components/social-shortcuts";
import {MessageActions} from "@/components/message-actions";
const copies=[],calls=[];
Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{copies.push(text)}}});
window.fetch=async(input,init={})=>{
 const url=new URL(typeof input==="string"?input:input.url,location.href);
 calls.push([init.method??"GET",url.pathname]);
 if(url.pathname==="/api/local/kakao/open") return new Response(JSON.stringify({state:"opened",message:"합성 카카오톡 활성화 확인"}),{status:200,headers:{"Content-Type":"application/json"}});
 throw new Error("허용하지 않은 요청: "+url.pathname);
};
const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
const app=createRoot(document.getElementById("app"));
function render(bandUrl){app.render(<QueryClientProvider client={client}><SocialShortcuts bandUrl={bandUrl}/><MessageActions recipient="010-0000-1234" text="합성 안내 문구"/></QueryClientProvider>)}
const check=(ok,label)=>{if(!ok)throw Error(label)};
const until=async(fn)=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw Error("대기 시간 초과")};
try {
 render(undefined);
 await until(()=>document.querySelector('[data-testid="button-band-shortcut"]'));
 const band=()=>document.querySelector('[data-testid="button-band-shortcut"]');
 check(band().href==="https://band.us/","빈 주소의 기본 밴드 연결");
 check(band().target==="_blank"&&band().rel.includes("noopener"),"외부 창 격리");
 document.querySelector('[data-testid="social-shortcuts"] button').click();
 await until(()=>calls.length===1);
 check(copies.length===0,"상단 바로가기 클립보드 보존");
 const message=document.querySelector('section[aria-label="문자와 카카오톡 연결"]');
 message.querySelector('[data-testid="button-open-kakao"]').click();
 await until(()=>calls.length===2&&!message.querySelector('[data-testid="button-open-kakao"]').disabled);
 check(copies.length===1&&copies[0]==="합성 안내 문구","기존 문구 복사 후 카카오톡 열기 보존");
 message.querySelector('[data-testid="button-kakao-shortcut"]').click();
 await until(()=>calls.length===3);
 check(copies.length===1,"메시지 바로가기는 복사 내용을 덮어쓰지 않음");
 render("https://band.us/band/12345678");
 await until(()=>band().href==="https://band.us/band/12345678");
 render("javascript:alert(1)");
 await until(()=>band().getAttribute("aria-disabled")==="true");
 check(!band().getAttribute("href"),"안전하지 않은 밴드 연결 차단");
 check(calls.every(([method,url])=>method==="POST"&&url==="/api/local/kakao/open"),"다른 API 호출 없음");
 document.getElementById("result").textContent="통과: 기본·등록 밴드 주소·위험 주소 차단·상단/메시지 바로가기·기존 문구 복사·클립보드 보존";
 document.body.dataset.result="passed";
}catch(error){document.getElementById("result").textContent="실패: "+error.message;document.body.dataset.result="failed"}
`;
await build({ stdin: { contents: browser, resolveDir: path.join(root, "artifacts/k99-v3"), sourcefile: "social-shortcuts.browser.tsx", loader: "tsx" },
  outfile: path.join(dir, "browser.js"), bundle: true, platform: "browser", format: "esm", jsx: "automatic",
  alias: { "@": path.join(root, "artifacts/k99-v3/src") }, logLevel: "silent" });
fs.writeFileSync(path.join(dir, "index.html"), '<!doctype html><html lang="ko"><meta charset="UTF-8"><title>바로가기 격리 검사</title><body><div id="app"></div><pre id="result">검사 중</pre><script type="module" src="./browser.js"></script></body></html>');
console.log("생성: 실제 공통 컴포넌트를 사용하는 합성 바로가기 검사 화면");

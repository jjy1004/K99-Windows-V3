import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir = path.resolve("generated-artifacts/message-recovery-check");
fs.mkdirSync(dir, { recursive: true });
const changed = execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const allowed = new Set([
  "artifacts/k99-v3/src/components/message-actions.tsx",
  "artifacts/k99-v3/src/components/inspection-message-composer.tsx",
  "artifacts/k99-v3/src/components/delivery-message-composer.tsx",
  "artifacts/k99-v3/src/components/message-dialog.tsx",
  "artifacts/api-server/src/lib/k99-desktop.ts",
  "artifacts/api-server/src/lib/k99-desktop-script.ts",
  "artifacts/api-server/src/lib/k99-kakao-script.ts",
  "scripts/windows-validation/build.mjs",
]);
assert.deepEqual(changed.filter(file => !allowed.has(file)), [], "기존 인증·PIN·풋스위치·라벨·모니터·가접수·사진·접수증·업무 DB 로직 원문 보존");
if (!process.argv.includes("--ui-only")) {
await build({
  stdin: { contents: `
    import assert from "node:assert/strict";
    import fs from "node:fs"; import path from "node:path"; import {randomUUID} from "node:crypto";
    import {MESSAGE_FOREGROUND_CS} from "./artifacts/api-server/src/lib/k99-message-foreground-script";
    import {KAKAO_OPEN_SCRIPT} from "./artifacts/api-server/src/lib/k99-kakao-script";
    import {PHONE_LINK_SCRIPT} from "./artifacts/api-server/src/lib/k99-desktop-script";
    process.env.NODE_ENV="test";
    const fixture=path.resolve("generated-artifacts/message-recovery-check","db-"+randomUUID());
    process.env.K99_TEST_DATA_DIR=fixture;
    const desktop=await import("./artifacts/api-server/src/lib/k99-desktop");
    const store=await import("./artifacts/api-server/src/lib/k99-store");
    try {
      for(const text of ["확인 문구","(직원 입력란)","{매장전화} [입력]"]){
        const r=await desktop.prepareMessage({recipient:"01000000000",text},{platform:"win32",run:async(script,input)=>{
          assert.equal(script,PHONE_LINK_SCRIPT);assert.equal(input.text,text);
          return JSON.stringify({state:"prepared",message:"격리 작성 응답",recipientVerified:true,textVerified:true,attachmentVerified:true});
        }});
        assert.equal(r.state,"prepared");
      }
      for(const input of [{recipient:"이름",text:"문구"},{recipient:"01000000000",text:" "},{recipient:"01000000000",text:"가".repeat(5001)},{recipient:"01000000000",text:"문구",imageDataUrl:"잘못된 PNG"}])
        await assert.rejects(desktop.prepareMessage(input,{platform:"win32",run:async()=>assert.fail("잘못된 입력으로 앱 호출 금지")}));
      assert.equal((await desktop.prepareMessage({recipient:"01000000000",text:"문구"},{platform:"win32",run:async()=>JSON.stringify({state:"prepared",message:"검증 누락"})})).state,"partial");
      assert.equal((await desktop.prepareMessage({recipient:"01000000000",text:"문구"},{platform:"win32",run:async()=>{throw Error("실행 오류")}})).state,"failed");
      for(const state of ["opened","partial","failed","not-installed"]){
        const r=await desktop.openKakao({platform:"win32",configuredPath:"",run:async(script,input)=>{
          assert.equal(script,KAKAO_OPEN_SCRIPT);assert.deepEqual(input,{configuredPath:""});
          return JSON.stringify({state,message:"격리 카카오톡 응답"});
        }});
        assert.equal(r.state,state);
      }
      assert.equal((await desktop.openKakao({platform:"win32",run:async()=>"잘못된 JSON"})).state,"failed");
      assert.equal((await desktop.openKakao({platform:"linux",run:async()=>assert.fail("Linux에서 앱 실행 금지")})).state,"local-required");
      let busyRejected=false;
      const busyResult=await desktop.prepareMessage({recipient:"01000000000",text:"문구"},{platform:"win32",run:async()=>{
        await assert.rejects(desktop.openKakao({platform:"win32",run:async()=>assert.fail("동시 로컬 앱 호출 금지")}),
          error=>/다른 로컬 창 작업/.test(error.message));
        busyRejected=true;
        throw Error("격리 오류");
      }});
      assert.equal(busyRejected,true);assert.equal(busyResult.state,"failed");
      assert.equal((await desktop.openKakao({platform:"win32",configuredPath:"",run:async()=>JSON.stringify({state:"opened",message:"잠금 해제 확인"})})).state,"opened");
      for(const marker of ["GetForegroundWindow()==window","Thread.Sleep(180)","Thread.Sleep(260)","finally","AttachThreadInput(current,target,false)","SetWindowPos(window,System.IntPtr.Zero"])
        assert.ok(MESSAGE_FOREGROUND_CS.includes(marker),marker);
      assert.ok(!/new (?:System\\.)?IntPtr\\(-1\\)|SystemParametersInfo|SendKeys|AllowSetForegroundWindow/.test(MESSAGE_FOREGROUND_CS),"영구 최상위·시스템 정책·키 입력 변경 없음");
      assert.ok(KAKAO_OPEN_SCRIPT.includes("dialog!=IntPtr.Zero")&&KAKAO_OPEN_SCRIPT.includes("K99MessageForeground.Activate(window)"));
      assert.ok(!/actualProcess==targetProcess|new IntPtr\\(-1\\)/.test(KAKAO_OPEN_SCRIPT),"프로세스 단위 성공 판정·최상위 고정 제거");
      assert.equal(PHONE_LINK_SCRIPT.split("if (!(Foreground))").length-1,2,"휴대폰 앱 입력 전·완료 후 앞창 검증");
      assert.ok(!/Find .*전송|Find .*Send|SendWait\\("\\{ENTER\\}"\\)/.test(PHONE_LINK_SCRIPT),"자동 전송 추가 없음");
      console.log("통과: 초안 문자 허용·번호/길이/PNG 검증·부분 완료/실패 구분·동시 실행 잠금·정확한 HWND 지연 확인·최상위 고정 없음");
    } finally {store.closeTestDatabase();fs.rmSync(fixture,{recursive:true,force:true});}
  `, resolveDir: root, sourcefile: "message-recovery.test.ts", loader: "ts" },
  outfile: path.join(dir, "backend.mjs"), bundle: true, format: "esm", platform: "node",
  logLevel: "silent", banner: { js: "import {createRequire} from 'node:module';globalThis.require=createRequire(import.meta.url);" },
});
execFileSync(process.execPath, [path.join(dir, "backend.mjs")], { stdio: "inherit" });
}
await build({
  entryPoints: ["artifacts/k99-v3/src/lib/message-recovery.browser-test.tsx"],
  outfile: path.join(dir, "test.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  tsconfig: "artifacts/k99-v3/tsconfig.json",
  plugins: [{ name: "메시지-복구-격리-외부연결-차단", setup(api) {
    api.onResolve({ filter: /^@workspace\/api-client-react$/ }, () => ({ path: "sdk", namespace: "isolated" }));
    api.onResolve({ filter: /^(?:@\/hooks\/use-k99|\.\/use-k99)$/ }, () => ({ path: "workspace", namespace: "isolated" }));
    api.onResolve({ filter: /^\.\/management\/message-history$/ }, () => ({ path: "history", namespace: "isolated" }));
    api.onLoad({ filter: /.*/, namespace: "isolated" }, args => ({ loader: "js", contents:
      args.path === "workspace" ? 'export function useWorkspace(){return {data:{settings:{storeName:"격리 매장",phone:"00000000000",messages:{}},orders:[],customers:[]}}}'
      : args.path === "history" ? "export function MessageHistoryPanel(){return null}"
      : `export function getGetWorkspaceQueryKey(){return ["격리검사"]};
         export function usePrepareLocalMessage(){return {mutateAsync:async({data})=>{
           window.__messageRecoveryCalls.push({kind:"sms",data});
           return {state:"prepared",message:"격리 문자 작성·앞창 확인 응답. 실제 발송하지 않았습니다."};
         }}};
         export function useOpenLocalKakao(){return {mutateAsync:async()=>{
           window.__messageRecoveryCalls.push({kind:"kakao"});
           return {state:window.__messageRecoveryResult,message:"격리 카카오톡 응답. 실제 앱 미호출."};
         }}};`,
    }));
  } }],
});
fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>메시지 버튼 복구 격리 검사</title>
<link rel="stylesheet" href="/src/index.css?direct"><style>body{padding:20px;background:#edf1f4;color:#162132;font-family:system-ui}#result{padding:14px;border:3px solid #145239;background:white;font-size:20px;font-weight:800}#fixture{max-width:640px;background:white;padding:16px;margin-top:12px}#checks{font-size:14px;line-height:1.6;padding-left:24px}</style>
<h1 id="result">메시지 버튼 검사 실행 중 · 실제 발송 미연결</h1><div id="fixture"></div><ul id="checks"></ul><script type="module" src="./test.js"></script></html>`);
console.log("기존 보호 대상 파일 원문 유지. 격리 UI 확인: /@fs" + path.join(dir, "index.html"));

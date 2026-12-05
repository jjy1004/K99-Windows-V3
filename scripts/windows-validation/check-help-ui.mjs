import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const dir = path.resolve("generated-artifacts/help-images-check/ui");
fs.mkdirSync(dir, { recursive: true });
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
await build({
  stdin: {
    resolveDir: path.resolve("artifacts/k99-v3"), sourcefile: "help-ui-check.tsx", loader: "tsx",
    contents: `
import React from"react";import{createRoot}from"react-dom/client";import HelpPage from"./src/pages/help";
if(new URLSearchParams(window.location.search).has("preview")){
 createRoot(document.getElementById("root")).render(<main className="p-6"><HelpPage/></main>);
 document.getElementById("result").textContent="실제 도움말 폴더 읽기 전용 연결 · 업무 화면·DB 접근 없음";
}else{
const realTimer=window.setTimeout.bind(window);
window.setTimeout=((fn,ms,...args)=>realTimer(fn,ms===10000?1000:ms,...args));
let phase="empty",checks=0,loads=0;window.helpImagePhase=phase;
const names=["01_접수.png","02_촬영.png","10_출고.png"];
const data=()=>({folder:${JSON.stringify(path.resolve("artifacts/k99-v3/public/help"))},mode:"project",images:phase==="empty"?[]:names.map(name=>({name,title:name.slice(0,-4),url:"help-images/image/"+encodeURIComponent(name)+"?v="+loads}))});
window.fetch=async(input,options={})=>{
 const url=String(input instanceof Request?input.url:input);
 if(!url.startsWith("/help-images/index.json"))throw Error("업무 API 요청 금지: "+url);
 loads++;
 if(phase==="timeout")return new Promise((_,reject)=>options.signal.addEventListener("abort",()=>reject(new DOMException("중단","AbortError")),{once:true}));
 if(phase==="error")return new Response(JSON.stringify({error:"설명서 연결 실패"}),{status:503});
 const value=phase==="unsafe"?{...data(),images:[...data().images,{name:"차단.png",title:"차단",url:"help-images/image/%2e%2e/%2e%2e/api/workspace.png"}]}:data();
 return new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
};
const el=id=>document.querySelector('[data-testid="'+id+'"]');
const until=async(f)=>{for(let i=0;i<500;i++){if(f())return;await new Promise(r=>realTimer(r,15));}throw Error("화면 대기 초과: "+checks);};
const check=(v,m)=>{if(!v)throw Error(m);checks++;};
const click=id=>{const b=el(id);if(!b||b.disabled)throw Error("버튼 사용 불가: "+id);b.click();};
const ready=()=>until(()=>el("img-help-current")?.naturalWidth>0&&!el("status-help-image-loading"));
const load=async(next)=>{phase=next;window.helpImagePhase=next;click("button-help-refresh");await new Promise(r=>realTimer(r,0));await until(()=>!el("button-help-refresh").disabled);};
createRoot(document.getElementById("root")).render(<main className="p-6"><HelpPage/></main>);
window.helpCheck={passed:false,realDatabaseAccess:false};
try{
 await until(()=>el("status-help-empty"));check(el("text-help-folder-path").textContent.includes("public/help"),"실제 프로젝트 폴더 표시");
 await load("ready");await ready();check(el("text-help-position").textContent==="1 / 3"&&el("button-help-prev").disabled,"첫 페이지 경계");
 check(el("button-help-image-0").textContent.trim()==="접수"&&!document.querySelector('[data-testid="list-help-images"]').textContent.includes("01_"),"도움말 제목 숫자 접두어 제거");
 click("button-help-next");await until(()=>el("text-help-position").textContent==="2 / 3");await ready();check(true,"다음 페이지");
 click("button-help-prev");await until(()=>el("text-help-position").textContent==="1 / 3");await ready();check(true,"이전 페이지");
 click("button-help-image-2");await until(()=>el("text-help-position").textContent==="3 / 3");await ready();check(el("button-help-next").disabled&&el("button-help-image-2").getAttribute("aria-current")==="page","목록 직접 선택·마지막 페이지");
 click("button-help-zoom-in");await until(()=>el("text-help-zoom").textContent==="125%");check(el("img-help-current").style.width==="125%","확대");
 click("button-help-zoom-out");await until(()=>el("text-help-zoom").textContent==="100%");check(true,"축소");
 click("button-help-zoom-fit");await until(()=>el("text-help-zoom").textContent==="맞춤 보기");check(true,"맞춤");
 await load("ready");await ready();check(el("text-help-position").textContent==="3 / 3","새로고침 선택 유지");
 await load("image-error");await until(()=>el("status-help-image-error"));check(true,"PNG 읽기 실패 안내");
 phase="ready";window.helpImagePhase=phase;click("button-help-image-retry");await ready();check(true,"PNG 재시도");
 await load("image-timeout");await until(()=>el("status-help-image-error"));check(true,"PNG 응답 지연 종료");
 await load("ready");await ready();
 await load("error");await until(()=>el("status-help-error"));check(!/[A-Za-z]/.test(el("text-help-error").textContent),"서버 오류 한글 안내");
 phase="ready";window.helpImagePhase=phase;click("button-help-retry");await ready();check(true,"목록 재시도");
 await load("unsafe");await ready();check(el("text-help-position").textContent==="3 / 3","경로 우회 URL 제외");
 await load("timeout");await until(()=>el("status-help-error"));check(el("text-help-error").textContent.includes("응답 시간이 초과"),"목록 응답 지연 종료");
 await load("empty");await until(()=>el("status-help-empty"));check(true,"PNG 삭제 후 빈 목록 전환");
 window.helpCheck={passed:true,checks,realDatabaseAccess:false,virtualTimeoutClock:true};
 document.getElementById("result").textContent="도움말 격리 화면 검사 "+checks+"개 통과 · 실제 DB 접근 없음 · 실제 도움말 PNG는 아직 없음";
}catch(e){window.helpCheck={passed:false,checks,error:e.message,realDatabaseAccess:false};document.getElementById("result").textContent="검사 실패: "+e.message;}
}
`,
  },
  outfile: path.join(dir, "ui.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") },
  define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true", "process.env.NODE_ENV": '"development"' },
});
fs.writeFileSync(path.join(dir, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="./ui.css"><title>도움말 격리 검사</title><style>body{padding-top:48px}#result{position:fixed;top:0;left:0;right:0;z-index:99999;padding:10px;background:#fff1c7;color:#111;font-weight:800}</style><div id="result">도움말 검사 중 · 실제 DB 접근 없음</div><div id="root"></div><script type="module" src="./ui.js"></script></html>');

if (process.argv.includes("--browser")) {
  const chrome = spawn("chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--remote-debugging-port=0", "--user-data-dir=" + dir + "/chrome", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let socket, id = 0;
  const pending = new Map(), timer = setTimeout(() => chrome.kill("SIGKILL"), 40000);
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let text = ""; chrome.on("error", reject);
      chrome.stderr.on("data", c => { text += c; const m = text.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (m) resolve(m[1]); });
    });
    socket = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const next = ++id; pending.set(next, { resolve, reject }); socket.send(JSON.stringify({ id: next, method, params, sessionId }));
    });
    let session, png;
    const blockedApi = [];
    socket.onmessage = async e => {
      const d = JSON.parse(e.data), p = pending.get(d.id);
      if (p) { pending.delete(d.id); d.error ? p.reject(Error(d.error.message)) : p.resolve(d.result); }
      if (d.method === "Fetch.requestPaused") {
        try {
          if (new URL(d.params.request.url).pathname.startsWith("/api")) {
            blockedApi.push(d.params.request.url);
            await call("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 403, body: "" }, session);
            return;
          }
          const r = await call("Runtime.evaluate", { expression: "window.helpImagePhase", returnByValue: true }, session);
          const phase = r.result.value;
          if (phase === "image-timeout") return;
          await call("Fetch.fulfillRequest", {
            requestId: d.params.requestId, responseCode: phase === "image-error" ? 404 : 200,
            responseHeaders: [{ name: "Content-Type", value: "image/png" }, { name: "Cache-Control", value: "no-store" }],
            body: phase === "image-error" ? "" : png,
          }, session);
        } catch {}
      }
    };
    const { targetId } = await call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true }); session = sessionId;
    await call("Page.enable", {}, session);
    await call("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1100, deviceScaleFactor: 1, mobile: false }, session);
    const pixel = await call("Runtime.evaluate", { expression: '(()=>{const c=document.createElement("canvas");c.width=4;c.height=4;const x=c.getContext("2d");x.fillStyle="#456789";x.fillRect(0,0,4,4);return c.toDataURL("image/png").split(",")[1];})()', returnByValue: true }, session);
    png = pixel.result.value;
    await call("Fetch.enable", { patterns: [{ urlPattern: "*/help-images/image/*", requestStage: "Request" }, { urlPattern: "*/api*", requestStage: "Request" }] }, session);
    await call("Page.navigate", { url: "http://127.0.0.1:80/@fs" + dir + "/index.html" }, session);
    const r = await call("Runtime.evaluate", {
      expression: 'new Promise(resolve=>{const end=Date.now()+30000;function check(){const v=window.helpCheck;if(v?.passed||v?.error||Date.now()>end)return resolve(v||{passed:false,error:"화면 대기 초과"});setTimeout(check,25);}check();})',
      awaitPromise: true, returnByValue: true,
    }, session);
    assert.ok(!r.exceptionDetails, JSON.stringify(r.exceptionDetails));
    console.log(JSON.stringify(r.result.value)); assert.equal(r.result.value.passed, true);
    assert.deepEqual(blockedApi, []);
    fs.writeFileSync(path.join(dir, "browser-result.json"), JSON.stringify(r.result.value, null, 2));
  } finally { clearTimeout(timer); socket?.close(); chrome.kill("SIGTERM"); }
}

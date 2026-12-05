import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const directory = path.resolve("generated-artifacts/google-contacts-check");
fs.mkdirSync(directory, { recursive: true });
await build({
  stdin: { resolveDir: path.resolve("artifacts/k99-v3"), sourcefile: "google-contacts-ui.tsx", loader: "tsx", contents: `
import React from "react";import{createRoot}from"react-dom/client";import{QueryClient,QueryClientProvider}from"@tanstack/react-query";import{Router}from"wouter";
import{GoogleContactsPanel}from"./src/components/google-contacts-panel";import{GoogleContactsSyncButton}from"./src/components/google-contacts-sync-button";
const connected=new URL(location.href).searchParams.get("state")==="connected";
const state={available:true,configured:connected,connected,connecting:false,busy:false,clientId:connected?"sample.apps.googleusercontent.com":"",message:"가상 응답을 사용한 화면 표시 검정입니다. 실제 Google 계정·고객 DB와 연결하지 않았습니다."};
window.fetch=async(input,options={})=>{
 const url=String(input instanceof Request?input.url:input),method=options.method??"GET";
 if(url.endsWith("/google-contacts/status")&&method==="GET")return json(state);
 if(url.endsWith("/google-contacts/sync")&&method==="POST")return json({total:5,created:2,skipped:3,invalid:0,failed:0,pending:0,message:"신규 2명 Google 주소록 저장 완료 (기존·중복 3명 건너뜀) · 가상 표시 검정 · 휴대폰 반영은 동일 계정의 연락처 동기화 후 확인"});
 return json({error:"격리 표시 검정에서는 실제 외부 연결·설정 저장을 실행하지 않습니다."},409);
};function json(body,status=200){return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});}
const query=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
createRoot(document.getElementById("root")).render(<QueryClientProvider client={query}><Router><main style={{maxWidth:1040,margin:"24px auto",padding:20}}>
<header style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}><h1 className="text-xl font-bold">세탁박사 · 가상 자료 화면 검정</h1><GoogleContactsSyncButton/></header>
<GoogleContactsPanel/></main></Router></QueryClientProvider>);
` },
  outfile: path.join(directory, "ui.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { "@": path.resolve("artifacts/k99-v3/src") },
  define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true", "process.env.NODE_ENV": '"development"' },
});
fs.writeFileSync(path.join(directory, "ui.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google 주소록 가상 자료 화면 검정</title><link rel="stylesheet" href="/src/index.css"><div id="root"></div><script type="module" src="./ui.js"></script></html>');

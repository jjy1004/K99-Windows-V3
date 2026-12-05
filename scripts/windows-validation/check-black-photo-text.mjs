import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const api = createRequire(path.resolve("artifacts/api-server/package.json"));
const ui = createRequire(path.resolve("artifacts/k99-v3/package.json"));
const { build } = api("esbuild");
const ts = createRequire(path.resolve("package.json"))("typescript");
const root = path.resolve("generated-artifacts/black-photo-text-check");
fs.mkdirSync(root, { recursive: true });
for (const [label, entry] of [
  ["geometry", "artifacts/k99-v3/src/lib/comparison-geometry.test.ts"],
  ["save", "artifacts/api-server/src/lib/k99-comparisons.test.ts"],
]) {
  // 원래 검사 파일의 상대 격리 경로도 generated-artifacts 안에 남도록 깊이를 보존한다.
  const outfile = path.join(root, "artifacts/api-server/src/lib", label + ".mjs");
  await build({ entryPoints: [entry], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent",
    banner: { js: 'import{createRequire as makeRequire}from"node:module";const require=makeRequire(import.meta.url);' } });
  execFileSync(process.execPath, [outfile], { stdio: "inherit", timeout: 60000 });
}
const source = fs.readFileSync("artifacts/k99-v3/src/components/comparison-dialog.tsx", "utf8");
const ast = ts.createSourceFile("comparison.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let palette;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ast).replace(/\s/g, "") === "[RED,BLUE,BLACK].map") palette = node.getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
assert(palette, "실제 비교 편집기 색상 선택 UI를 검사에 사용");
const browser = path.join(root, "browser"); fs.mkdirSync(browser, { recursive: true });
await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
import React,{useState}from"react";import{createRoot}from"react-dom/client";
import{BLACK,RED,BLUE,CW,CH,renderComparison,exportComparisonPng,loadImage}from"./artifacts/k99-v3/src/lib/comparison-render";
import{SaveComparisonBody,SavePhotoAnnotationsBody}from"@workspace/api-zod";
function Palette(){const[color,setColor]=useState(BLACK);const sel=null;const patchSel=()=>{};return <div className="flex gap-4 items-center p-4"><b>실제 비교 편집기 색상 선택</b>{${palette}}</div>}
createRoot(document.getElementById("palette")).render(<Palette/>);
const canvas=document.querySelector("canvas");canvas.width=CW;canvas.height=CH;
const picture=await loadImage("data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="white"/></svg>'));
const marks=[];for(const[side,x]of[["전",.1],["후",.55]])for(const[color,i]of[[RED,0],[BLUE,1],[BLACK,2]])marks.push({id:side+i,kind:"text",x,y:.22+i*.16,w:.35,h:.1,text:"세탁 "+side+" "+(["빨간색","파란색","검은색"][i]),fontSize:28,color});
const input={before:picture,after:picture,marks,header:"가상 전·후 사진 · 검은색 합성 검사"};
await document.fonts.load("700 28px sans-serif");
const ctx=canvas.getContext("2d");const overflow=renderComparison(ctx,input);if(overflow.length)throw Error("텍스트 넘침");
const png=await exportComparisonPng(input);const saved=await loadImage(png);const restored=document.createElement("canvas");restored.width=CW;restored.height=CH;restored.getContext("2d").drawImage(saved,0,0);
let checked=0;for(const mark of marks){const pixels=restored.getContext("2d").getImageData(Math.round(mark.x*CW),Math.round(mark.y*CH),Math.round(mark.w*CW),Math.round(mark.h*CH)).data;const expected=mark.color.match(/../g).slice(1);const rgb=[1,3,5].map(i=>parseInt(mark.color.slice(i,i+2),16));let count=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]===rgb[0]&&pixels[i+1]===rgb[1]&&pixels[i+2]===rgb[2]&&pixels[i+3]===255)count++;if(count<10)throw Error(mark.id+" 저장 PNG 색상 불일치");checked++;}
const draft={beforePhotoId:"가상전",afterPhotoId:"가상후",message:"가상 검정",marks};if(!SaveComparisonBody.safeParse({requestId:crypto.randomUUID(),itemId:"가상품목",dataUrl:png,draft}).success)throw Error("검은색 저장 계약 오류");
for(const side of["전","후"])if(!SavePhotoAnnotationsBody.safeParse({annotations:[{kind:"text",x:.1,y:.1,w:0,h:0,text:side+" 검은색",fontSize:28,color:BLACK}]}).success)throw Error("사진 표시 저장 계약 오류");
window.__blackPhotoCheck={passed:true,checkedRegions:checked,black:BLACK,red:RED,blue:BLUE,pngRoundTrip:true};
document.getElementById("status").textContent="통과: 전·후 6개 영역의 실제 PNG 색상과 검은색 저장 검증";
console.log("사진 색상 검정 결과",JSON.stringify(window.__blackPhotoCheck));
` },
  outfile: path.join(browser, "check.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  alias: { react: ui.resolve("react"), "react/jsx-runtime": ui.resolve("react/jsx-runtime"), "react-dom/client": ui.resolve("react-dom/client"), "@workspace/api-zod": api.resolve("@workspace/api-zod") },
});
fs.writeFileSync(path.join(browser, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="/src/index.css"><title>가상 전후 사진 검은색 검정</title><body><main style="padding:20px"><h1>가상 사진 격리 검사 · 실제 고객 자료·DB 연결 없음</h1><div id="palette"></div><p id="status">PNG 합성 검사 중</p><canvas style="width:100%;max-width:1200px"></canvas></main><script type="module" src="./check.js"></script></body></html>');
console.log("브라우저 검사 경로: /@fs" + browser + "/index.html");

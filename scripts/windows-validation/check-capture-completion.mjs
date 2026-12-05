import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(path.resolve("artifacts/api-server/package.json"));
const { build } = require("esbuild");
const output = path.resolve("generated-artifacts/capture-completion-check");
fs.mkdirSync(output, { recursive: true });
const file = path.join(output, "server-check.mjs");
if (!process.argv.includes("--browser-only")) {
await build({ entryPoints: ["artifacts/api-server/src/lib/k99-capture-completion.test.ts"], outfile: file,
  bundle: true, format: "esm", platform: "node", logLevel: "silent",
  banner: { js: 'import{createRequire as makeRequire}from"node:module";const require=makeRequire(import.meta.url);' } });
execFileSync(process.execPath, [file], { stdio: "inherit" });
}
await build({ entryPoints: ["artifacts/k99-v3/src/lib/capture-completion.browser-test.tsx"],
  outfile: path.join(output, "test.js"), bundle: true, platform: "browser", format: "esm",
  jsx: "automatic", tsconfig: "artifacts/k99-v3/tsconfig.json",
  plugins: [{ name: "실장비-미연결-카메라", setup(api) {
    api.onResolve({ filter: /^@\/lib\/(?:iriun|silent-tag-image)$/ }, args => ({ path: args.path, namespace: "synthetic" }));
    api.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ contents: args.path.endsWith("/silent-tag-image") ? `
      export const silentTagPages=async(html)=>[html];
    ` : `
      export const requestIriun=async()=>({message:"가상 영상 · 실장비 미연결"});
      export const openPreferredCamera=async()=>({stream:window.__captureCompletionFixture.stream,label:"가상 카메라",iriun:false});
    ` }));
  } }],
});
fs.writeFileSync(path.join(output, "index.html"), `<!doctype html><html lang="ko"><meta charset="utf-8">
<link rel="stylesheet" href="/src/index.css?direct"><link rel="stylesheet" href="./test.css">
<div id="fixture-root"></div><script>window.__captureCompletionData=${fs.readFileSync(path.join(output, "fixture.json"), "utf8").replace(/</g, "\\u003c")}</script><script type="module" src="./test.js"></script></html>`);
console.log("격리 검사 화면: /@fs" + path.join(output, "index.html") + "?scenario=manual");

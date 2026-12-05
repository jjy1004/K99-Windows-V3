import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const dir = "generated-artifacts/message-template-check/browser";
fs.mkdirSync(dir, { recursive: true });
await build({ entryPoints: ["artifacts/k99-v3/src/lib/message-templates.browser-test.tsx"], outfile: `${dir}/test.js`, bundle: true, format: "esm", platform: "browser", sourcemap: false, jsx: "automatic", define: { "process.env.NODE_ENV": '"development"' } });
fs.writeFileSync(`${dir}/index.html`, `<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="stylesheet" href="/src/index.css?direct"><style>*{animation:none!important;transition:none!important}#result{position:fixed;top:0;left:0;right:0;z-index:999999;background:#fff7cc;color:#111;padding:10px;font-weight:800}body{padding-top:56px}#root>div{padding:12px}iframe{width:100%;height:360px;border:3px solid #173b70}</style><div id="result">메시지 격리 검사 준비 중 · 실제 DB/발송 미연결</div><div id="root"></div><script type="module" src="./test.js"></script></html>`);
console.log("메시지 격리 검사 페이지: /@fs/home/runner/workspace/" + dir + "/index.html");

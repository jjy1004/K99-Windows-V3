import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(path.join(root, "artifacts/api-server/package.json"));
const { build } = require("esbuild");
const output = path.join(root, "generated-artifacts/mms-card-check");
fs.mkdirSync(output, { recursive: true });
await build({
  entryPoints: [path.join(root, "artifacts/k99-v3/src/lib/card-mms.browser-test.tsx")],
  outfile: path.join(output, "test.js"),
  bundle: true, platform: "browser", format: "esm", jsx: "automatic",
  tsconfig: path.join(root, "artifacts/k99-v3/tsconfig.json"),
  plugins: [{ name: "합성-문서-검사-전용-API-차단", setup(api) {
    api.onResolve({ filter: /^@workspace\/api-client-react$/ }, () => ({ path: "sdk", namespace: "synthetic" }));
    api.onResolve({ filter: /^@\/hooks\/use-k99$/ }, () => ({ path: "workspace", namespace: "synthetic" }));
    api.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ contents: args.path === "workspace"
      ? "export function useWorkspace(){return {data:window.__k99MmsFixture}}"
      : `export function useGetVoucherCertificate(){return {data:window.__k99MmsFixture.certificate,isLoading:false,isError:false,isFetching:false}};
         export function getGetVoucherCertificateQueryKey(){return ["합성검사"]};
         function blocked(){throw Error("실제 API 호출 금지")};
         export function usePrepareLocalMessage(){return {mutateAsync:blocked}};
         export function useOpenLocalKakao(){return {mutateAsync:async()=>window.__k99KakaoCheck ? window.__k99KakaoCheck() : blocked()}};`, loader: "js" }));
  } }],
});
fs.writeFileSync(path.join(output, "index.html"), `<!doctype html><html lang="ko"><meta charset="utf-8"><title>카드 MMS 격리 검사</title>
<link rel="stylesheet" href="/src/index.css?direct">
<style>body{margin:0;padding:24px;background:#e9edef}#result{font:700 18px sans-serif;padding:18px;border:2px solid #234c43;background:white}#outputs{display:flex;gap:20px;align-items:flex-start}figure{margin:0;background:white}figcaption{padding:12px;font:700 16px sans-serif}figure img{display:block;width:640px}#fixture-root{font-family:sans-serif}</style>
<h1 id="result">카드 PNG·문자 URI 합성 검사 중입니다.</h1><div id="fixture-root"></div><main id="outputs"></main>
<script type="module" src="./test.js"></script></html>`);
console.log("합성 검사 페이지: /@fs" + path.join(output, "index.html"));
console.log("실제 DB·문자 앱·클립보드를 사용하지 않습니다. 브라우저의 통과 표시를 확인하세요.");

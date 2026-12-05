import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const require = createRequire(path.join(root, "package.json"));
const ts = require("typescript");
const gatePath = "artifacts/k99-v3/src/components/access/AccessGate.tsx";
const gate = fs.readFileSync(gatePath, "utf8");
const ast = ts.createSourceFile(gatePath, gate, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let checked = 0;
function visit(node) {
  if (ts.isJsxAttribute(node) && node.name.getText(ast) === "onOpenIntake") {
    const expression = node.initializer?.expression;
    assert.ok(expression && ts.isArrowFunction(expression));
    const calls = [];
    const inspect = child => {
      if (ts.isCallExpression(child)) calls.push(child.getText(ast));
      ts.forEachChild(child, inspect);
    };
    inspect(expression.body);
    assert.deepEqual(calls, ['navigate("/")', "onClose()"], "화면만 전환하고 인증 API·로그아웃·토큰 변경 금지");
    checked++;
  }
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(checked, 1);
const output = path.resolve("generated-artifacts/admin-intake-check");
fs.mkdirSync(output, { recursive: true });
const apiRequire = createRequire(path.join(root, "artifacts/api-server/package.json"));
await apiRequire("esbuild").build({
  stdin: {
    contents: `
      import React from "react";
      import {renderToStaticMarkup} from "react-dom/server";
      import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
      import {AdminPanel} from "./src/components/access/AdminPanel";
      import fs from "node:fs";
      import assert from "node:assert/strict";
      const base={configured:true,connected:true,needsBootstrap:false,bootstrapReady:false,rememberedPhone:"",
        allowed:true,today:"2026-12-04",serverTime:"2026-12-04T00:00:00Z",message:"",
        user:{id:"isolated",name:"격리 검증 관리자",role:"admin",status:"active",blocked:false,recoveryPinConfigured:true},
        admin:{id:"isolated",name:"격리 검증 관리자",role:"admin",status:"active",blocked:false,recoveryPinConfigured:true}};
      const css=fs.readFileSync("artifacts/k99-v3/src/components/access/access.css","utf8")
        +fs.readFileSync("artifacts/k99-v3/src/components/access/admin-management.css","utf8");
      for(const mode of ["desktop","central"]){
        const client=new QueryClient({defaultOptions:{queries:{enabled:false,retry:false}}});
        const html=renderToStaticMarkup(<QueryClientProvider client={client}>
          <AdminPanel state={{...base,mode}} onClose={()=>{}} onOpenIntake={()=>{}} />
        </QueryClientProvider>);
        for(const tab of ["guests","members","locked","audit","files"])
          assert.ok(html.includes('data-testid="tab-admin-'+tab+'"'),"기존 관리자 메뉴 유지");
        assert.equal(html.includes('data-testid="button-admin-open-intake"'),mode==="desktop");
        assert.equal(html.includes('data-testid="text-admin-intake-notice"'),mode==="central");
        fs.writeFileSync(${JSON.stringify(output)}+"/"+mode+".html",
          '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>관리자 표시 격리 검사</title><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}'+css+'</style>'+html+'</html>');
        client.clear();
      }
      console.log("통과: 접수 복귀는 화면 이동만 실행·로그아웃 없음·검정판 버튼·중앙 웹 안내·기존 관리자 5개 메뉴 보존");
    `,
    resolveDir: path.join(root, "artifacts/k99-v3"),
    sourcefile: "admin-intake-check.tsx", loader: "tsx",
  },
  outfile: path.join(output, "check.mjs"), bundle: true, platform: "node", format: "esm",
  jsx: "automatic", logLevel: "silent",
  banner: { js: "import {createRequire} from 'node:module';globalThis.require=createRequire(import.meta.url);" },
  plugins: [{ name: "검사용-스타일", setup(build) {
    build.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "css" }));
  } }],
});
execFileSync(process.execPath, [path.join(output, "check.mjs")], { stdio: "inherit" });

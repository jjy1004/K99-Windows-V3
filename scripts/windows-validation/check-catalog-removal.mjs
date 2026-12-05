import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const root = process.cwd(), require = createRequire(path.join(root, "artifacts/api-server/package.json"));
const { build } = require("esbuild"), ts = createRequire(path.join(root, "package.json"))("typescript");
const dir = path.join(root, "generated-artifacts/catalog-removal-check/compiled/artifacts/api-server/src/lib");
fs.mkdirSync(dir, { recursive: true });
for (const [name, entry] of [
  ["catalog-removal", "artifacts/api-server/src/lib/k99-catalog-removal.test.ts"],
  ["management", "artifacts/api-server/src/lib/k99-management.test.ts"],
]) {
  const outfile = path.join(dir, name + ".mjs");
  await build({ entryPoints: [entry], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent",
    banner: { js: 'import{createRequire as makeRequire}from"node:module";const require=makeRequire(import.meta.url);' } });
  execFileSync(process.execPath, [outfile], { stdio: "inherit", timeout: 60000 });
}
const source = fs.readFileSync("artifacts/k99-v3/src/components/management/catalog-editor.tsx", "utf8");
const ast = ts.createSourceFile("catalog.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let handler;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "deleteItem") handler = node.initializer.getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast); assert(handler);
const js = ts.transpileModule(handler, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const createHandler = new Function("item", "busy", "window", "setError", "remove", "refresh", "form", "errMsg", `return (${js.trim().replace(/;$/, "")});`);
let requests = [], refreshed = 0, errors = [], confirmed = 0;
const item = { id: "가상품목", name: "가상 셔츠", revision: 7 };
const remove = { mutateAsync: async request => { requests.push(request); } };
const fixture = (allowed, busy = false, entry = item, mutation = remove) => createHandler(
  entry, busy, { confirm: text => { assert(text.includes("과거 접수")); confirmed++; return allowed; } },
  error => errors.push(error), mutation, async () => { refreshed++; }, { revision: 7 }, error => error.message,
);
await fixture(false)(); assert.equal(requests.length, 0); assert.equal(refreshed, 0);
await fixture(true, true)(); await fixture(true, false, null)();
assert.equal(requests.length, 0); assert.equal(confirmed, 1);
await fixture(true)(); assert.deepEqual(requests, [{ id: item.id, data: { expectedRevision: 7 } }]); assert.equal(refreshed, 1);
await fixture(true, false, item, { mutateAsync: async () => { throw Error("가상 충돌"); } })();
assert.equal(errors.at(-1), "가상 충돌"); assert.equal(refreshed, 1);
console.log("통과: 실제 삭제 핸들러의 확인 취소·작업 중·신규 행 차단, 확인 시 버전 전송·갱신, 오류 안내");

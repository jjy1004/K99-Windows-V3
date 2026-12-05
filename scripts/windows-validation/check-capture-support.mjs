import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { renderTagHtml } from "../../lib/k99-core/tags.mjs";
const root = process.cwd();
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const ts = createRequire(path.join(root, "package.json"))("typescript");
const output = path.join(root, "generated-artifacts/capture-support-check");
fs.mkdirSync(output, { recursive: true });
function captureFunction(source, name) {
  const file = ts.createSourceFile("capture.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let result;
  function visit(node) {
    if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name?.getText(file) === name) result = node.getText(file);
    ts.forEachChild(node, visit);
  }
  visit(file); assert.ok(result, name); return result;
}
const capture = "artifacts/k99-v3/src/components/capture.tsx";
const previous = execFileSync("git", ["show", `HEAD:${capture}`], { encoding: "utf8" });
const current = fs.readFileSync(capture, "utf8");
for (const name of ["shoot", "upload", "next", "goItem", "selectTarget", "connectPhone", "onFiles", "closeStudio"])
  assert.equal(captureFunction(current, name), captureFunction(previous, name), `${name} 기존 촬영·저장·품목 전환 처리 보존`);
execFileSync("git", ["diff", "--exit-code", "HEAD", "--",
  "artifacts/api-server/src/lib/k99-store.ts", "artifacts/api-server/src/lib/k99-photos.ts",
  "artifacts/api-server/src/lib/k99-paths.ts",
  "artifacts/k99-v3/src/lib/tag-print.ts", "artifacts/k99-v3/src/components/capture-layout.css", "lib/k99-core/tags.mjs"], { stdio: "inherit" });
const policyPath = "artifacts/api-server/src/lib/k99-tag-policy.ts";
const previousPolicy = execFileSync("git", ["show", `HEAD:${policyPath}`], { encoding: "utf8" });
const currentPolicy = fs.readFileSync(policyPath, "utf8");
assert.equal(captureFunction(currentPolicy, "record"), captureFunction(previousPolicy, "record"), "태그 DB 기록 필드·발행 정보 보존");
assert.equal(currentPolicy.split("  write(record.id")[0], previousPolicy.split("  write(record.id")[0], "첫 촬영 발행 조건 보존");
await build({ stdin: { contents: `
await import("./artifacts/api-server/src/lib/k99-tag-silent.test");
await import("./artifacts/api-server/src/lib/k99-auto-tags.test");
await import("./artifacts/k99-v3/src/hooks/use-capture-footswitch.test");
await import("./artifacts/k99-v3/src/hooks/use-footswitch.test");`, loader: "ts", resolveDir: root },
  outfile: path.join(output, "backend.mjs"), bundle: true, platform: "node", format: "esm",
  banner: { js: 'import { createRequire as requireForTest } from "node:module";const require=requireForTest(import.meta.url);' },
  nodePaths: [path.join(root, "artifacts/api-server/node_modules")], logLevel: "silent" });
execFileSync(process.execPath, [path.join(output, "backend.mjs")], { stdio: "inherit" });
await build({ entryPoints: ["artifacts/k99-v3/src/lib/silent-tag-image.browser-test.ts"], outfile: path.join(output, "test.js"),
  bundle: true, platform: "browser", format: "esm", logLevel: "silent" });
fs.writeFileSync(path.join(output, "tag-fixture.html"), renderTagHtml({
  number: "합성-001", customerName: "합성 고객", customerPhone: "01000000000",
  items: [{ id: "합성-품목", name: "프리미엄 셔츠", material: "폴리에스테르", color: "흰색", quantity: 2 }],
}, { labelPrinter: "Xprinter XP-TT374B", tagMode: "print-dialog" }));
fs.writeFileSync(path.join(output, "index.html"), `<!doctype html><html lang="ko"><meta charset="utf-8">
<style>body{font:700 17px sans-serif;background:#f4f5f6;color:#151b24;padding:20px}</style>
<h1 id="result">무인 태그 이미지 격리 검사 중</h1><p>합성 문서만 사용하며 DB·실제 프린터·출력 API를 호출하지 않습니다.</p>
<button id="focus">촬영창 포커스 확인용</button><script type="module" src="./test.js"></script></html>`);
console.log("태그 이미지 격리 페이지: /@fs" + path.join(output, "index.html"));
console.log("통과: 촬영·저장·다음 품목 핸들러와 기존 DB·경로·태그 양식·수동 인쇄·촬영 레이아웃 원문 보존");

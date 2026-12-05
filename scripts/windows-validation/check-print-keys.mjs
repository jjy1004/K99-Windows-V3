import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { renderTagHtml } from "../../lib/k99-core/tags.mjs";
const root = process.cwd(), output = path.join(root, "generated-artifacts/print-keys-check");
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const ts = createRequire(path.join(root, "package.json"))("typescript");
const baseline = "afc9e1c7242c5673c62d1d87532f4b987dcdf086";
const current = file => fs.readFileSync(file, "utf8");
const previous = file => execFileSync("git", ["show", `${baseline}:${file}`], { encoding: "utf8" });
for (const file of [
  "artifacts/api-server/src/lib/k99-store.ts", "artifacts/api-server/src/lib/k99-paths.ts",
  "artifacts/api-server/src/lib/k99-photos.ts", "artifacts/api-server/src/lib/k99-tag-policy.ts",
  "artifacts/api-server/src/lib/k99-tags.ts", "artifacts/k99-v3/src/hooks/use-footswitch.ts",
  "artifacts/k99-v3/src/pages/intake.tsx", "artifacts/k99-v3/src/pages/settings.tsx",
  "artifacts/k99-v3/src/components/comparison-dialog.tsx", "artifacts/k99-v3/src/components/comparison-stage.tsx",
  "artifacts/k99-v3/src/lib/comparison-render.ts", "artifacts/k99-v3/src/lib/tag-print.ts",
  "artifacts/k99-v3/src/lib/silent-tag-image.ts", "lib/k99-core/tags.mjs", "lib/api-spec/openapi.yaml",
]) assert.equal(current(file), previous(file), `${file} 원문 보존`);
function named(source, name) {
  const file = ts.createSourceFile("check.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found;
  function visit(node) {
    if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name?.getText(file) === name) found = node.getText(file);
    ts.forEachChild(node, visit);
  }
  visit(file); assert.ok(found, name); return found;
}
const capture = "artifacts/k99-v3/src/components/capture.tsx";
for (const name of ["shoot", "next", "goItem", "selectTarget", "connectPhone", "onFiles", "closeStudio"])
  assert.equal(named(current(capture), name), named(previous(capture), name), `${name} 촬영·품목·휴대폰 처리 보존`);
const trigger = '            if (capturedTarget.kind !== "comparison") void tagQueries.invalidateQueries({ queryKey: getGetPendingAutoTagsQueryKey() })\n              .catch(error => console.warn("K99 촬영 태그 목록 갱신 실패", errMsg(error)));\n';
assert.equal(named(current(capture), "upload").replace(trigger, "").replace(", tagQueries]", "]"), named(previous(capture), "upload"), "사진 저장은 일반 태그 목록 즉시 갱신 외 원문 보존");
const hook = "artifacts/k99-v3/src/hooks/use-capture-footswitch.ts";
assert.equal(named(current(hook), "useCaptureFootswitch"), named(previous(hook), "useCaptureFootswitch"), "촬영창 열림·닫힘과 최신 핸들러 참조 보존");
const native = "artifacts/api-server/src/lib/k99-tag-silent-script.ts";
const printBlock = source => source.match(/[ \t]*\$document=New-Object[\s\S]*?[ \t]*\$document\.Print\(\)/)?.[0];
assert.ok(printBlock(current(native)));
assert.equal(printBlock(current(native)), printBlock(previous(native)), "무인 인쇄·30mm 세로 규격·이미지 배경·매수 처리 보존");
const delivery = current("artifacts/k99-v3/src/components/auto-tag-delivery.tsx");
assert.ok(delivery.includes("silentTagPages(result.html)") && delivery.includes("data: { silent: true, pages }"));
assert.ok(delivery.includes("console.warn") && !/window\.print|window\.open|role="alert"|alert\(/.test(delivery), "자동 출력 실패는 화면 대신 로그만");
fs.mkdirSync(output, { recursive: true });
await build({ stdin: { contents: `
await import("./artifacts/api-server/src/lib/k99-tag-silent.test");
await import("./artifacts/api-server/src/lib/k99-auto-tags.test");
await import("./artifacts/k99-v3/src/hooks/use-capture-footswitch.test");
await import("./artifacts/k99-v3/src/hooks/use-footswitch.test");`, loader: "ts", resolveDir: root },
  outfile: path.join(output, "backend.mjs"), bundle: true, platform: "node", format: "esm",
  banner: { js: 'import {createRequire as __makeRequire} from "node:module";const require=__makeRequire(import.meta.url);' }, logLevel: "silent" });
execFileSync(process.execPath, [path.join(output, "backend.mjs")], { stdio: "inherit" });
await build({ entryPoints: ["artifacts/k99-v3/src/hooks/capture-footswitch.browser-test.ts"], outfile: path.join(output, "browser.js"),
  bundle: true, platform: "browser", format: "esm", logLevel: "silent" });
fs.writeFileSync(path.join(output, "tag-fixture.html"), renderTagHtml({
  number: "가상-키검사", customerName: "가상 고객", customerPhone: "01000000000",
  items: [{ id: "가상-품목", name: "검증 셔츠", material: "면", color: "흰색", quantity: 2 }],
}, { labelPrinter: "Xprinter XP-TT374B", tagMode: "print-dialog" }));
fs.writeFileSync(path.join(output, "index.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><title>풋스위치·무인 태그 격리 검사</title><style>body{font:700 19px system-ui;background:#f4f5f7;color:#152238;padding:26px;line-height:1.7}li{margin:9px 0}.ok{color:#14532d}.bad{color:#b91c1c}</style><h1 id="result">풋스위치·무인 태그 격리 검사 중</h1><p>합성 문서와 키 이벤트만 사용하며 업무 DB·카메라·출력 API·실제 프린터를 호출하지 않습니다.</p><ul id="checks"></ul><script type="module" src="./browser.js"></script></html>');
console.info("통과: 기존 DB·경로·세탁 후 태그 차단·촬영/품목 핸들러·수동 인쇄·비교·매장 설정 보존");
console.info("브라우저 격리 검사: /@fs" + path.join(output, "index.html"));

import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const ts = createRequire(path.resolve("package.json"))("typescript");
const git = args => execFileSync("git", args, { encoding: "utf8" });
const baseline = process.argv[2] ?? "HEAD";
const previous = file => git(["show", `${baseline}:${file}`]);
const current = file => fs.readFileSync(file, "utf8");
const allowed = new Set(["artifacts/k99-v3/src/App.tsx", "artifacts/api-server/src/app.ts", "artifacts/api-server/src/index.ts", "artifacts/api-server/src/windows-validation.ts"]);
const originals = git(["ls-tree", "-r", "--name-only", baseline]).trim().split("\n").filter(file =>
  /^(?:artifacts\/(?:api-server|k99-v3)\/src\/|lib\/k99-core\/)/.test(file));
let preserved = 0;
for (const file of originals) if (!allowed.has(file)) {
  assert.deepEqual(fs.readFileSync(file), execFileSync("git", ["show", `${baseline}:${file}`], { maxBuffer: 16 * 1024 * 1024 }), `지정 밖 원본 변경: ${file}`); preserved++;
}
// 치환은 비교용 메모리에만 적용하며 원본 파일에는 쓰지 않는다.
assert.equal(current("artifacts/k99-v3/src/App.tsx")
  .replace('import { AccessGate } from "@/components/access/AccessGate";\n', "")
  .replace("<AccessGate><Router /></AccessGate>", "<Router />"), previous("artifacts/k99-v3/src/App.tsx"));
assert.equal(current("artifacts/api-server/src/app.ts")
  .replace('import { accessRouter, accessCentralRouter, requireBusinessAccess } from "./lib/access-local";\n', "")
  .replace('app.use("/api/access", accessRouter);\napp.use("/api/k99-auth", accessCentralRouter);\napp.use("/api", requireBusinessAccess, router);', 'app.use("/api", router);'), previous("artifacts/api-server/src/app.ts"));
assert.equal(current("artifacts/api-server/src/index.ts")
  .replace('import { configureDevelopmentAccess } from "./lib/access-development";\n', "")
  .replace("configureDevelopmentAccess();\n", ""), previous("artifacts/api-server/src/index.ts"));
const verificationPrefix = text => text.split("    async verify()")[0];
assert.equal(verificationPrefix(current("artifacts/api-server/src/windows-validation.ts"))
  .replace('import { configureAccessRuntime } from "./lib/access-local";\n', "")
  .replace('  configureAccessRuntime({ mode: "desktop", profileRoot: options.profileRoot });\n', ""),
verificationPrefix(previous("artifacts/api-server/src/windows-validation.ts")));

function declarations(text) {
  const source = ts.createSourceFile("계약.ts", text, ts.ScriptTarget.Latest, true);
  return new Map(source.statements.flatMap(node => {
    if (ts.isImportDeclaration(node)) return [];
    const key = ts.isVariableStatement(node) ? node.declarationList.declarations.map(value => value.name.getText(source)).join(",")
      : node.name ? node.name.getText(source) : ts.isExportDeclaration(node) ? node.getText(source) : undefined;
    return key ? [[key, node.getText(source)]] : [];
  }));
}
let preservedDeclarations = 0;
for (const file of ["lib/api-client-react/src/generated/api.ts", "lib/api-client-react/src/generated/api.schemas.ts", "lib/api-zod/src/generated/api.ts", "lib/api-zod/src/generated/types/index.ts"]) {
  const old = declarations(previous(file)), now = declarations(current(file));
  for (const [name, source] of old) { assert.equal(now.get(name), source, `기존 API 선언 변경: ${name}`); preservedDeclarations++; }
}
const oldSpec = previous("lib/api-spec/openapi.yaml"), newSpec = current("lib/api-spec/openapi.yaml");
const firstPath = oldSpec.match(/^  \/[^\n]+:/m)?.[0], firstSchema = oldSpec.slice(oldSpec.indexOf("\n  schemas:\n")).match(/^    \w+:/m)?.[0];
assert.ok(firstPath && firstSchema);
assert.equal(newSpec.slice(0, newSpec.indexOf("\npaths:\n")), oldSpec.slice(0, oldSpec.indexOf("\npaths:\n")));
assert.equal(newSpec.slice(newSpec.indexOf(firstPath), newSpec.indexOf("\ncomponents:\n")), oldSpec.slice(oldSpec.indexOf(firstPath), oldSpec.indexOf("\ncomponents:\n")));
assert.equal(newSpec.slice(newSpec.indexOf(firstSchema)), oldSpec.slice(oldSpec.indexOf(firstSchema)));
const centralMap = JSON.parse(current("artifacts/api-server/dist/access-server.mjs.map"));
assert.ok(!centralMap.sources.some(file => /\/(?:k99-store|k99-seed|k99-backups)\.ts$|\/routes\/k99\.ts$|\/lib\/k99-core\//.test(file)), "게시 중앙 서버에 기존 세탁 DB 코드가 포함됨");
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
  ["node_modules", "dist", ".replit-artifact"].includes(entry.name) ? [] : entry.isDirectory()
    ? walk(path.join(dir, entry.name)) : /\.(?:ts|tsx|css|yaml|mjs)$/.test(entry.name) ? [path.join(dir, entry.name)] : []);
const files = [
  ...["artifacts/api-server/src", "artifacts/k99-v3/src", "lib/api-spec", "lib/api-client-react/src", "lib/api-zod/src", "lib/db/src", "lib/k99-core", "scripts/windows-validation"].flatMap(walk),
  "artifacts/api-server/build.mjs", "artifacts/api-server/.replit-artifact/artifact.toml", ".replit",
].sort();
const digest = createHash("sha256");
for (const file of files) digest.update(file + "\0").update(fs.readFileSync(file));
const report = { passed: true, baseline: git(["rev-parse", baseline]).trim(), preservedOriginalFiles: preserved, preservedApiDeclarations: preservedDeclarations,
  originalBusinessSqliteAndCaptureSourcesUnchanged: true, centralBundleExcludesBusinessSqlite: true, sourceDigest: digest.digest("hex") };
fs.writeFileSync("generated-artifacts/access-scope-report.json", JSON.stringify(report, null, 2));
console.log(`통과: 기존 업무 원본 ${preserved}개·API 선언 ${preservedDeclarations}개 보존, 중앙 게시 서버에 세탁 SQLite 코드 미포함`);

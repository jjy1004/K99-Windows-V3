import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const ts = createRequire(path.join(root, "package.json"))("typescript");
const baseline = "f1803a0998f6cb2ea5648a844e9dedcf04662f66";
const current = file => fs.readFileSync(path.join(root, file), "utf8");
const previous = file => execFileSync("git", ["show", `${baseline}:${file}`], { encoding: "utf8" });
const photos = "artifacts/api-server/src/lib/k99-photos.ts";
assert.equal(current(photos).replace('if (kind !== "comparison") stageFirstPhotoTag', "stageFirstPhotoTag"), previous(photos), "사진 저장은 세탁 후 태그 차단 조건 외 원문 보존");
const policy = "artifacts/api-server/src/lib/k99-tag-policy.ts";
assert.equal(current(policy).replace(' && p.kind !== "comparison"', ""), previous(policy), "기존 태그 조건은 세탁 후 사진 제외 외 원문 보존");
for (const file of [
  "artifacts/api-server/src/lib/k99-store.ts", "artifacts/api-server/src/lib/k99-paths.ts",
  "artifacts/api-server/src/lib/k99-comparisons.ts", "artifacts/api-server/src/lib/k99-tag-silent-script.ts",
  "artifacts/api-server/src/lib/k99-tag-silent.ts", "artifacts/k99-v3/src/lib/comparison-render.ts",
  "artifacts/k99-v3/src/components/capture.tsx", "artifacts/k99-v3/src/components/message-actions.tsx",
  "artifacts/k99-v3/src/components/ui/dialog.tsx",
]) assert.equal(current(file), previous(file), `${file} 원문 보존`);
function named(source, name) {
  const file = ts.createSourceFile("check.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found;
  function visit(node) {
    if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name?.getText(file) === name) found = node.getText(file);
    ts.forEachChild(node, visit);
  }
  visit(file); assert.ok(found, `${name} 확인`); return found;
}
const dialog = "artifacts/k99-v3/src/components/comparison-dialog.tsx";
for (const name of ["save", "savedImage", "doImport", "tryClose", "undo", "remove"])
  assert.equal(named(current(dialog), name), named(previous(dialog), name), `${name} 저장·발송·원본·이력 처리 보존`);
const dir = path.join(root, "generated-artifacts/comparison-editing-check", randomUUID());
fs.mkdirSync(dir, { recursive: true });
const photoFixture = { name: "isolated-photo-storage", setup(plugin) {
  plugin.onLoad({ filter: /\/k99-photos\.ts$/ }, args => {
    let source = fs.readFileSync(args.path, "utf8");
    const pathsImport = 'import { customerFolder, configuredPhotoPath, safeSegment } from "./k99-paths";';
    const storageImport = 'import { captureStorageStatus } from "./k99-capture-storage";';
    assert.ok(source.includes(pathsImport) && source.includes(storageImport));
    source = source.replace(pathsImport, 'import { customerFolder, safeSegment } from "./k99-paths";const configuredPhotoPath=(_settings:unknown,folder:string,kind:string)=>path.join(dataRoot,"photos",kind,folder);');
    source = source.replace(storageImport, 'const captureStorageStatus=(..._args:unknown[])=>({ready:true,message:"격리 저장소"});');
    return { contents: source, loader: "ts", resolveDir: path.dirname(args.path) };
  });
} };
try {
  for (const [name, entry] of [
    ["geometry", "artifacts/k99-v3/src/lib/comparison-geometry.test.ts"],
    ["photo-kind", "artifacts/api-server/src/lib/k99-photo-tag-kind.test.ts"],
    ["first-tag", "artifacts/api-server/src/lib/k99-auto-tags.test.ts"],
    ["silent-tag", "artifacts/api-server/src/lib/k99-tag-silent.test.ts"],
    ["manual-tag", "artifacts/api-server/src/lib/k99-manual-tags.test.ts"],
  ]) {
    const outfile = path.join(dir, `${name}.mjs`);
    await build({ entryPoints: [path.join(root, entry)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent",
      plugins: name === "photo-kind" ? [photoFixture] : [],
      banner: { js: 'import {createRequire as __makeRequire} from "node:module";const require=__makeRequire(import.meta.url);' } });
    execFileSync(process.execPath, [outfile], { stdio: "inherit", env: { ...process.env, NODE_ENV: "test", K99_TEST_DATA_DIR: path.join(dir, `db-${name}`) } });
  }
  console.info("통과: 저장·DB·경로·일반 무인 태그·MMS/카카오톡·촬영 단축키·이미지 렌더링 원문 보존");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

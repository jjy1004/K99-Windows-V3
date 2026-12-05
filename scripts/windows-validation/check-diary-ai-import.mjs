import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const baseline = "dcb5dafc9db76ac5d5cdbf6747513bea1b417979";
for (const file of [
  "artifacts/api-server/src/lib/k99-diary-files.ts", "artifacts/api-server/src/lib/k99-diary.ts",
  "artifacts/api-server/src/lib/k99-store.ts", "artifacts/api-server/src/lib/k99-paths.ts",
  "artifacts/api-server/src/lib/k99-photos.ts", "artifacts/api-server/src/lib/k99-tag-policy.ts",
  "artifacts/api-server/src/lib/k99-tag-silent-script.ts",
]) assert.equal(fs.readFileSync(file, "utf8"), execFileSync("git", ["show", `${baseline}:${file}`], { encoding: "utf8" }), `${file} 원문 보존`);
const directory = path.join(root, "generated-artifacts/diary-ai-flow-check", randomUUID());
fs.mkdirSync(directory, { recursive: true });
try {
  for (const name of ["k99-diary.test", "k99-diary-ai-import.test", "k99-diary-api.test"]) {
    const outfile = path.join(directory, `${name}.mjs`);
    await build({
      entryPoints: [path.join(root, `artifacts/api-server/src/lib/${name}.ts`)],
      outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent",
      banner: { js: 'import {createRequire as __makeRequire} from "node:module";const require=__makeRequire(import.meta.url);' },
    });
    execFileSync(process.execPath, [outfile], {
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "test", K99_TEST_DATA_DIR: path.join(directory, `db-${name}`) },
    });
  }
  console.info("통과: 기존 일기 저장·백업·업무 DB·사진·태그 인쇄 원문 보존");
} finally {
  fs.rmSync(directory, { recursive: true, force: true });
}

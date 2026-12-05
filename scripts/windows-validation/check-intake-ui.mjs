import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(path.join(root, "artifacts/api-server/package.json"));
const { build } = require("esbuild");
const out = path.join(root, "generated-artifacts/capture-followup-check");
fs.mkdirSync(out, { recursive: true });
if (!fs.existsSync(path.join(out, "workspace-fixture.json"))) throw Error("먼저 격리 현장 검사를 실행해 합성 자료를 생성하세요.");
await build({ entryPoints: [path.join(root, "artifacts/k99-v3/src/lib/intake-followup.browser-test.tsx")],
  outfile: path.join(out, "intake-ui.js"), bundle: true, platform: "browser", format: "esm", jsx: "automatic",
  tsconfig: path.join(root, "artifacts/k99-v3/tsconfig.json"), define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "true" } });
fs.writeFileSync(path.join(out, "intake-ui.html"), '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/src/index.css?direct"><title>가접수 격리 검사</title><div id="root"></div><script type="module" src="./intake-ui.js"></script></html>');
console.log("가접수 UI 격리 검사 페이지 생성. 실제 API 호출 없음.");

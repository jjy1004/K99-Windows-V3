import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const root = path.resolve(import.meta.dirname, "../..");
process.chdir(root);
const require = createRequire(path.join(root, "artifacts/api-server/package.json"));
const { build } = require("esbuild");
const out = path.join(root, "generated-artifacts/windows-validation/field-checks");
fs.mkdirSync(out, { recursive: true });
const plugins = [{
  name: "검사에서만-Windows-장치와-경로-모의",
  setup(api) {
    api.onLoad({ filter: /k99-capture-storage\.ts$/ }, () => ({ contents: `
      export function captureStorageStatus() {
        if (process.env.NODE_ENV !== "test" || process.env.K99_FIELD_CAPTURE_SIMULATION !== "1") throw Error("격리 검사 전용");
        return { ready: process.env.K99_FIELD_STORAGE_READY === "1", message: "검사 모의 장치: 로컬 저장 미연결" };
      }`, loader: "ts" }));
    api.onLoad({ filter: /k99-paths\.ts$/ }, args => {
      const source = fs.readFileSync(args.path, "utf8");
      const original = "return base ? path.win32.join(base, folder) : archivePaths(settings.archiveRoot, folder, kind);";
      if (!source.includes(original)) throw Error("사진 경로 모의 지점을 확인하세요");
      return { contents: source.replace(original, 'return path.join(process.env.K99_TEST_DATA_DIR!, "simulated-windows-photos", kind, folder);'), loader: "ts" };
    });
  },
}];
for (const [name, entry, simulation] of [
  ["field-capture", "artifacts/api-server/src/lib/k99-field-capture.test.ts", true],
  ["footswitch", "artifacts/k99-v3/src/hooks/use-footswitch.test.ts", false],
  ["capture-followup", "artifacts/api-server/src/lib/k99-capture-followup.test.ts", true],
  ["voucher-display", "artifacts/k99-v3/src/lib/catalog-voucher-display.test.ts", false],
]) {
  const file = path.join(out, name + ".mjs");
  await build({ entryPoints: [path.join(root, entry)], outfile: file, bundle: true, platform: "node", format: "esm",
    plugins: simulation ? plugins : [], banner: { js: 'import { createRequire as __testRequire } from "node:module";const require=__testRequire(import.meta.url);' } });
  execFileSync(process.execPath, [file], { cwd: root, stdio: "inherit", env: { ...process.env, K99_FIELD_CAPTURE_SIMULATION: "1" } });
}

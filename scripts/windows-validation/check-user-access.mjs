import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const apiRequire = createRequire(path.join(root, "artifacts/api-server/package.json"));
for (const [source, name] of [
  ["artifacts/api-server/src/lib/access.test.ts", "access-unit"],
  ["artifacts/api-server/src/lib/access-recovery-pin.test.ts", "access-recovery-pin-unit"],
  ["artifacts/api-server/src/lib/access-admin-recovery.test.ts", "access-admin-recovery-unit"],
  ["artifacts/k99-v3/src/lib/access-files.test.ts", "access-files-unit"],
]) {
  const outfile = path.join(root, "generated-artifacts", name + ".mjs");
  await apiRequire("esbuild").build({
    entryPoints: [source], outfile, platform: "node", format: "esm", bundle: true, external: ["pg-native"],
    banner: { js: "import {createRequire} from 'node:module';globalThis.require=createRequire(import.meta.url);" },
  });
  execFileSync(process.execPath, [outfile], { cwd: root, stdio: "inherit" });
}

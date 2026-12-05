import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const { build } = createRequire(path.resolve("artifacts/api-server/package.json"))("esbuild");
const directory = path.resolve("generated-artifacts/google-contacts-check");
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, "check.mjs");
await build({ entryPoints: ["artifacts/api-server/src/lib/google-contacts.test.ts"], outfile: output,
  bundle: true, platform: "node", format: "esm", target: "node24", logLevel: "warning" });
execFileSync(process.execPath, ["--test", output], { stdio: "inherit" });

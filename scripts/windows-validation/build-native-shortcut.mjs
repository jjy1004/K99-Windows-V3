import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
export function buildNativeShortcut(output) {
  const local = "/nix/store/22avd2l3wrihal1ac7czy01k1ppvn6hr-zig-0.11.0/bin/zig";
  const zig = process.env.K99_ZIG || (fs.existsSync(local) ? local : "zig");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  execFileSync(zig, ["cc", "-target", "x86_64-windows-gnu", "-Os", "-s",
    path.resolve("scripts/windows-validation/native-desktop-shortcut.c"), "-lole32", "-lshell32", "-luuid", "-o", output],
  { stdio: "inherit", timeout: 240000, env: { ...process.env,
    ZIG_GLOBAL_CACHE_DIR: path.resolve("generated-artifacts/native-shortcut-build/cache") } });
  const bytes = fs.readFileSync(output), pe = bytes.readUInt32LE(60);
  assert.equal(bytes.readUInt16LE(pe + 4), 0x8664);
  bytes.writeUInt16LE(2, pe + 24 + 68); bytes.writeUInt32LE(0, pe + 24 + 64);
  fs.writeFileSync(output, bytes);
  assert.equal(bytes.readUInt16LE(pe + 24 + 68), 2);
  return output;
}

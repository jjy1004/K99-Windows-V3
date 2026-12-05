import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { sha, ensureProfile, assetPath, extract } = require("./safe-files.cjs");
const base = path.resolve("generated-artifacts/windows-validation/paths-test-" + randomUUID());
fs.mkdirSync(base, { recursive: true });
try {
  const root = path.join(base, "검증 프로필");
  const bytes = Buffer.from("검증 코드");
  const description = { sourceCommit: "가상 검사", nodeVersion: process.versions.node,
    files: [{ path: "public/index.html", bytes: bytes.length, sha256: sha(bytes) }, { path: "server/windows-validation.mjs", bytes: bytes.length, sha256: sha(bytes) }] };
  const manifest = { format: 1, ...description, payloadId: sha(JSON.stringify(description)) };
  const release = extract(root, manifest, () => bytes);
  const data = path.join(root, "local-data"); fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, "보존.txt"), "기존 자료");
  assert.equal(extract(root, manifest, () => bytes), release);
  assert.equal(fs.readFileSync(path.join(data, "보존.txt"), "utf8"), "기존 자료");
  assert.throws(() => extract(root, manifest, () => Buffer.from("다른 내용")));
  for (const p of ["../사진.jpg", "public/../원본.db", "public/film.mp4", "public/test.sqlite", "public//index.html", "/절대경로"])
    assert.throws(() => assetPath(root, p), p);
  const foreign = path.join(base, "기존 폴더"); fs.mkdirSync(foreign);
  fs.writeFileSync(path.join(foreign, "원본.txt"), "원본");
  assert.throws(() => ensureProfile(foreign));
  assert.deepEqual(fs.readdirSync(foreign), ["원본.txt"]);
  const linked = path.join(base, "연결 폴더"); fs.symlinkSync(foreign, linked, "junction");
  assert.throws(() => ensureProfile(linked));
  fs.writeFileSync(path.join(release, "public", "index.html"), "변경");
  assert.throws(() => extract(root, manifest, () => bytes));
  assert.equal(fs.readFileSync(path.join(release, "public", "index.html"), "utf8"), "변경");
  console.log("통과: 검증 프로필 격리·기존 자료 보존·재실행·손상 코드 차단·상위 경로/영상/DB 제외·연결 폴더 차단");
} finally { fs.rmSync(base, { recursive: true, force: true }); }

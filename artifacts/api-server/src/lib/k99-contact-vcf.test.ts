import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { exportContactVcf, openContactVcfFolder } from "./k99-contact-vcf";

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "k99-vcf-test-"));
const dbFile = path.join(tmpHome, "preview.sqlite");

try {
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE TABLE preview_state (id INTEGER PRIMARY KEY, body TEXT)");
  db.prepare("INSERT INTO preview_state (id, body) VALUES (1, ?)").run(
    JSON.stringify({
      customers: [
        { name: "홍길동", phone: "010-1234-5678" },
        { name: "김영희", phone: "01098765432" },
        { name: "잘못된번호", phone: "010-0000-0000" },
      ],
    }),
  );
  db.close();

  const spawnCalls: { cmd: string; args: string[]; opts: Record<string, unknown> }[] = [];
  const fakeSpawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
    spawnCalls.push({ cmd, args, opts });
    const child = Object.assign(new EventEmitter(), { unref() {} });
    queueMicrotask(() => child.emit("spawn"));
    return child;
  }) as unknown as typeof import("node:child_process").spawn;

  const fixedNow = new Date("2026-12-19T06:00:00Z"); // Asia/Seoul: 20261219
  const res = await exportContactVcf(dbFile, {
    platform: "win32",
    home: tmpHome,
    now: fixedNow,
    spawnProcess: fakeSpawn,
  });

  assert.equal(res.state, "prepared");
  assert.equal(res.count, 2);
  assert.equal(res.opened, true);
  assert.equal(res.filename, "K99_고객연락처_20261219.vcf");
  const savedFile = path.join(tmpHome, "Downloads", "K99_고객연락처_20261219.vcf");
  assert.ok(fs.existsSync(savedFile), "Downloads/K99_고객연락처_YYYYMMDD.vcf 파일 생성 확인");
  const vcfContent = fs.readFileSync(savedFile, "utf8");
  assert.ok(vcfContent.includes("FN:홍길동") && vcfContent.includes("010-1234-5678"));
  assert.ok(vcfContent.includes("FN:김영희") && vcfContent.includes("010-9876-5432"));
  assert.ok(!vcfContent.includes("잘못된번호"));

  // explorer.exe 단일 인자 /select,"..." + windowsVerbatimArguments 확인
  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0]!.cmd, "explorer.exe");
  assert.equal(spawnCalls[0]!.args.length, 1);
  assert.ok(spawnCalls[0]!.args[0]!.startsWith('/select,"') && spawnCalls[0]!.args[0]!.includes("K99_고객연락처_20261219.vcf"));
  assert.equal(spawnCalls[0]!.opts.windowsVerbatimArguments, true);

  // [다운로드 폴더 다시 열기] 검증 (파일 재생성 없이 기존 파일 하이라이트)
  const reopened = await openContactVcfFolder({
    filename: res.filename,
    platform: "win32",
    home: tmpHome,
    now: fixedNow,
    spawnProcess: fakeSpawn,
  });
  assert.equal(reopened.opened, true);
  assert.ok(reopened.message.includes("K99_고객연락처_20261219.vcf"));
  assert.equal(spawnCalls.length, 2);
  assert.ok(spawnCalls[1]!.args[0]!.startsWith('/select,"'));

  // 경로 탈출 시도 시 안전하게 차단되고 오늘 날짜 파일로 폴백
  const safeReopen = await openContactVcfFolder({
    filename: "..\\..\\Windows\\System32\\cmd.exe",
    platform: "win32",
    home: tmpHome,
    now: fixedNow,
    spawnProcess: fakeSpawn,
  });
  assert.equal(safeReopen.opened, true);
  assert.ok(!spawnCalls[2]!.args[0]!.includes("cmd.exe"));

  console.log("[PASS] 연락처 VCF 저장(K99_고객연락처_YYYYMMDD.vcf)·탐색기 /select 하이라이트·다운로드 폴더 다시 열기·경로 보안 검증 통과");
} finally {
  fs.rmSync(tmpHome, { recursive: true, force: true });
}

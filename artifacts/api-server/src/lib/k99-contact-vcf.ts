import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { ContactVcfFolderOpenResult, ContactVcfResult } from "@workspace/api-zod";
import { fail } from "./k99-types";

type Contact = { name: unknown; phone: unknown };
const SAFE_VCF_FILENAME_RE = /^K99_고객연락처_\d{8}\.vcf$/;

/** 기존 연결/저장 함수를 호출하지 않는다. 이 연결에서는 SQLite 자체가 쓰기를 금지한다. */
export function readVcfContacts(databaseFile: string): Contact[] {
  const db = new DatabaseSync(databaseFile, { readOnly: true });
  try {
    return db.prepare(`SELECT
      json_extract(customer.value, '$.name') AS name,
      json_extract(customer.value, '$.phone') AS phone
      FROM preview_state, json_each(preview_state.body, '$.customers') AS customer
      WHERE preview_state.id = 1 AND customer.type = 'object'`).all() as Contact[];
  } finally { db.close(); }
}

export function vcfMobile(value: unknown): string | null {
  if (typeof value !== "string" || !/^[+\d\s().-]+$/.test(value)) return null;
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("0082")) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith("82")) digits = `0${digits.slice(2)}`;
  if (!/^(?:010\d{8}|01[16789]\d{7,8})$/.test(digits)) return null;
  if (/^01\d0+$/.test(digits)) return null;
  return digits;
}
const escapeText = (value: string) => value.replace(/\\/g, "\\\\")
  .replace(/\r\n|\r|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,")
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
function fold(line: string) {
  let result = "", size = 0;
  for (const character of line) {
    const bytes = Buffer.byteLength(character, "utf8");
    if (size + bytes > 75) { result += "\r\n "; size = 1; }
    result += character; size += bytes;
  }
  return result;
}
export function contactsVcf(contacts: Contact[]) {
  const seen = new Set<string>(), cards: string[] = [];
  for (const contact of contacts) {
    const phone = vcfMobile(contact.phone);
    if (!phone || typeof contact.name !== "string" || !contact.name.trim() || seen.has(phone)) continue;
    const name = escapeText(contact.name.trim());
    if (!name) continue;
    seen.add(phone);
    const formatted = phone.length === 11 ? `${phone.slice(0, 3)}-${phone.slice(3, 7)}-${phone.slice(7)}`
      : `${phone.slice(0, 3)}-${phone.slice(3, 6)}-${phone.slice(6)}`;
    cards.push(["BEGIN:VCARD", "VERSION:3.0", `FN:${name}`, `N:;${name};;;`, `TEL;TYPE=CELL:${formatted}`, "END:VCARD"].map(fold).join("\r\n"));
  }
  return { count: seen.size, text: cards.length ? cards.join("\r\n") + "\r\n" : "" };
}

/**
 * Windows explorer.exe로 파일을 정확히 하이라이트해 열기.
 * - `/select,"파일경로"`를 단일 인자 + windowsVerbatimArguments: true로 전달해야
 *   공백·한글 파일명(K99_고객연락처_YYYYMMDD.vcf)에서도 파일 선택이 풀리지 않는다.
 */
export function launchExplorerSelect(targetFile: string, spawnProcess: typeof spawn = spawn): Promise<boolean> {
  const winFile = path.win32.normalize(targetFile).replace(/"/g, "");
  return new Promise<boolean>((resolve) => {
    try {
      const child = spawnProcess("explorer.exe", [`/select,"${winFile}"`], {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
        windowsVerbatimArguments: true,
      });
      child.once("error", () => resolve(false));
      child.once("spawn", () => { child.unref(); resolve(true); });
    } catch {
      resolve(false);
    }
  });
}

function launchExplorerFolder(folderPath: string, spawnProcess: typeof spawn = spawn): Promise<boolean> {
  const winFolder = path.win32.normalize(folderPath).replace(/"/g, "");
  return new Promise<boolean>((resolve) => {
    try {
      const child = spawnProcess("explorer.exe", [winFolder], {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      });
      child.once("error", () => resolve(false));
      child.once("spawn", () => { child.unref(); resolve(true); });
    } catch {
      resolve(false);
    }
  });
}

function todayVcfFilename(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const day = ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("");
  return `K99_고객연락처_${day}.vcf`;
}

export async function exportContactVcf(databaseFile: string, options: {
  platform?: string; home?: string; now?: Date; spawnProcess?: typeof spawn;
} = {}): Promise<ContactVcfResult> {
  if ((options.platform ?? process.platform) !== "win32") return {
    state: "local-required", count: 0, opened: false,
    message: "Windows 매장 PC의 로컬 앱에서 사용해 주세요. 웹 미리보기에서는 매장 PC의 다운로드 폴더를 열 수 없습니다.",
  };
  let content: ReturnType<typeof contactsVcf>;
  try { content = contactsVcf(readVcfContacts(databaseFile)); }
  catch { throw fail("기존 고객 명부를 읽지 못했습니다. 데이터 파일의 위치와 읽기 권한을 확인해 주세요. 새 DB를 만들거나 기존 자료를 수정하지 않았습니다.", 500); }
  const { count, text } = content;
  if (!count) return { state: "empty", count: 0, opened: false, message: "파일로 받을 수 있는 고객 이름·휴대전화번호가 없습니다. 빈 번호와 임시 번호는 제외했습니다." };
  const filename = todayVcfFilename(options.now);
  const folder = path.join(options.home ?? os.homedir(), "Downloads");
  const file = path.join(folder, filename);
  const temporary = path.join(folder, `.K99_연락처_${randomUUID()}.tmp`);
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(temporary, text, { encoding: "utf8", flag: "wx", mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch {
    try { fs.rmSync(temporary, { force: true }); } catch { /* 원래 저장 오류 안내를 유지한다. */ }
    throw fail("연락처 파일을 저장하지 못했습니다. Windows 사용자 다운로드 폴더의 쓰기 권한과 파일 사용 여부를 확인해 주세요.", 500);
  }
  const opened = await launchExplorerSelect(file, options.spawnProcess ?? spawn);
  return {
    state: "prepared",
    count,
    opened,
    filename,
    path: file,
    message: opened
      ? `다운로드 폴더에 ${filename} (${count}건) 파일이 저장되고 탐색기가 열렸습니다.`
      : `다운로드 폴더에 ${filename} (${count}건) 파일이 저장되었습니다. 아래 [다운로드 폴더 다시 열기]를 눌러 확인해 주세요.`,
  };
}

/**
 * [다운로드 폴더 다시 열기] 버튼 전용 함수.
 * - VCF 파일을 재생성하지 않고 기존 저장 파일을 탐색기에서 바로 하이라이트해 열어준다.
 */
export async function openContactVcfFolder(options: {
  filename?: string; platform?: string; home?: string; now?: Date; spawnProcess?: typeof spawn;
} = {}): Promise<ContactVcfFolderOpenResult> {
  if ((options.platform ?? process.platform) !== "win32") {
    return {
      opened: false,
      message: "다운로드 폴더 열기는 매장 Windows PC에서만 사용할 수 있습니다.",
    };
  }
  const folder = path.join(options.home ?? os.homedir(), "Downloads");
  fs.mkdirSync(folder, { recursive: true });
  const requested = typeof options.filename === "string" ? path.basename(options.filename.trim()) : "";
  const candidateName = SAFE_VCF_FILENAME_RE.test(requested) ? requested : todayVcfFilename(options.now);
  const targetFile = path.join(folder, candidateName);
  const spawnFn = options.spawnProcess ?? spawn;

  if (fs.existsSync(targetFile)) {
    const opened = await launchExplorerSelect(targetFile, spawnFn);
    return {
      opened,
      message: opened
        ? `다운로드 폴더를 다시 열고 ${candidateName} 파일을 선택했습니다.`
        : "탐색기를 열지 못했습니다. Windows 탐색기에서 다운로드 폴더를 직접 열어 확인해 주세요.",
    };
  }
  const opened = await launchExplorerFolder(folder, spawnFn);
  return {
    opened,
    message: opened
      ? "다운로드 폴더를 다시 열었습니다."
      : "탐색기를 열지 못했습니다. Windows 탐색기에서 다운로드 폴더를 직접 열어 확인해 주세요.",
  };
}

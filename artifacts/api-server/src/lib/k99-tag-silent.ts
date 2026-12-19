import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dataRoot, readState } from "./k99-store";
import { issueTagUnits } from "./k99-tag-issues";
import { autoTagFilePath } from "./k99-tags";
import { runDesktopScript } from "./k99-desktop";
import { SILENT_TAG_SCRIPT } from "./k99-tag-silent-script";
import { isXprinterPrinter, runXprinterSilentPrint } from "./k99-xprinter-worker";
import { print424bRawPages, shouldUseXprinter424bRawTransport, type RawTsplRunner } from "./k99-xprinter-424b-raw";
import { completeTagPng } from "./k99-tag-png";
import { fail } from "./k99-types";
import type { SilentTagInput, SilentTagResult } from "@workspace/api-zod";

/** 동일 USB 라벨 프린터에 여러 무인 인쇄 프로세스가 동시에 몰리지 않도록 직렬화한다. */
let silentPrintQueue: Promise<void> = Promise.resolve();
function enqueueSilentPrint<T>(work: () => Promise<T>): Promise<T> {
  const next = silentPrintQueue.then(work, work);
  silentPrintQueue = next.then(() => undefined, () => undefined);
  return next;
}

/** 입력 오류는 출력 시도 기록을 남기기 전에 거절한다. */
export function validateSilentTagPages(pages: readonly string[]): Buffer[] {
  let totalBytes = 0;
  return pages.map(value => {
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) throw fail("태그 PNG 이미지만 출력할 수 있습니다.");
    const image = Buffer.from(value.slice(value.indexOf(",") + 1), "base64");
    totalBytes += image.length;
    if (image.length < 33 || image.length > 400000 || totalBytes > 32 * 1024 * 1024
      || !image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      || image.toString("ascii", 12, 16) !== "IHDR" || image.readUInt32BE(16) !== 354 || ![531, 709].includes(image.readUInt32BE(20)) || !completeTagPng(image))
      throw fail("30mm 세로 태그 이미지 크기·형식·용량을 확인해 주세요.");
    return image;
  });
}

/** 기존 첫 사진 발행 기록은 읽기만 한다. 무인 출력의 중복 방지는 태그 문서 옆 별도 기록으로 처리한다. */
export async function printAutoTagSilently(id: string, input: SilentTagInput,
  options: { platform?: string; run?: typeof runDesktopScript; rawRunner?: RawTsplRunner; itemDocument?: string; pageUnits?: number[] } = {}): Promise<SilentTagResult> {
  if ((options.platform ?? process.platform) !== "win32")
    return { state: "local-required", message: "태그 무인 출력은 매장 Windows PC에서만 가능합니다. 클라우드에서 인쇄창이나 대체 프린터를 열지 않았습니다." };
  if (input.silent !== true) throw fail("촬영 태그 무인 출력 요청만 사용할 수 있습니다.");
  const state = readState();
  const tag = state.autoTags?.find(value => value.id === id);
  if (!options.itemDocument && !tag?.autoRequestedAt) throw fail("첫 촬영으로 발행·배정된 태그만 자동 출력할 수 있습니다.", 409);
  if (!state.settings.tagEnabled || (state.settings.laundryTagMode && state.settings.laundryTagMode !== "label"))
    throw fail("라벨 사용 설정이 아니므로 자동 출력하지 않습니다.", 409);
  // itemDocument는 품목별 발행 서비스에서 검증·보관한 경로이며 HTTP 입력으로 받지 않는다.
  const documentPath = options.itemDocument ?? autoTagFilePath(id);
  const html = fs.readFileSync(documentPath, "utf8");
  const count = (html.match(/<section class="t">/g) ?? []).length;
  if (!count || input.pages.length !== count) throw fail("보관된 태그 문서와 출력 매수가 일치하지 않습니다.");
  const images = validateSilentTagPages(input.pages);
  if (!options.itemDocument && !options.pageUnits) {
    const order = state.orders.find(value => value.id === tag!.orderId);
    if (!order) throw fail("발행할 접수를 찾지 못했습니다.", 404);
    return issueTagUnits(dataRoot, state, order, tag!.itemId, images.map((_, i) => i + 1), "촬영 자동 발행", documentPath,
      units => printAutoTagSilently(id, input, { ...options, pageUnits: units }));
  }
  const marker = documentPath.replace(/\.html$/, ".silent-print.json");
  if (!options.itemDocument && fs.existsSync(marker)) {
    let previous: { state?: string } = {};
    try { previous = JSON.parse(fs.readFileSync(marker, "utf8")); } catch { /* 손상된 기록은 아래 차단 경로로 유지한다. */ }
    if (previous.state === "failed" || previous.state === "not-installed") {
      try { fs.unlinkSync(marker); } catch { /* ignore */ }
    }
  }
  try {
    fs.writeFileSync(marker, JSON.stringify({ state: "started", units: options.pageUnits ?? images.map((_, i) => i + 1), requestedAt: new Date().toISOString() }), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    let previous: { state?: string; units?: number[] } = {};
    try { previous = JSON.parse(fs.readFileSync(marker, "utf8")); } catch { /* 결과가 불명확한 기록도 재출력하지 않는다. */ }
    if (previous.state === "submitted" && previous.units && options.pageUnits?.some(unit => !previous.units!.includes(unit)))
      return { state: "failed", message: "기존 촬영 태그 발행 기록은 보존했습니다. 늘어난 수량은 품목별 태그 발행에서 선택해 주세요. 추가 출력하지 않았습니다." };
    return previous.state === "submitted"
      ? { state: "already-submitted", message: "이미 Windows 인쇄 대기열에 전달한 태그입니다. 중복 출력하지 않았습니다." }
      : { state: "uncertain", message: "이미 출력 시도 기록이 있습니다. 중복 출력 방지를 위해 다시 보내지 않았습니다. 프린터와 인쇄 대기열을 확인해 주세요." };
  }
  let temporary: string | undefined;
  let invoked = false;
  let result: SilentTagResult;
  try {
    if (shouldUseXprinter424bRawTransport(state.settings)) {
      const selectedImages = images.filter((_, index) => !options.pageUnits || options.pageUnits.includes(index + 1));
      invoked = true;
      result = await print424bRawPages(selectedImages, state.settings, {
        platform: options.platform,
        rawRunner: options.rawRunner,
      });
    } else {
      temporary = fs.mkdtempSync(path.join(os.tmpdir(), "k99-label-"));
      const files = images.flatMap((image, index) => {
        if (options.pageUnits && !options.pageUnits.includes(index + 1)) return [];
        const file = path.join(temporary!, `${index + 1}.png`);
        fs.writeFileSync(file, image, { flag: "wx", mode: 0o600 });
        return [file];
      });
      const printerName = typeof state.settings.labelPrinter === "string" ? state.settings.labelPrinter.trim() : "";
      const payload = { silent: true as const, printer: printerName, pages: files };
      const useXprinterWorker = !options.run && isXprinterPrinter(printerName);
      const runPrinter = options.run ?? runDesktopScript;
      const rawText = await enqueueSilentPrint(() => {
        invoked = true;
        return useXprinterWorker ? runXprinterSilentPrint(payload) : runPrinter(SILENT_TAG_SCRIPT, payload);
      });
      const raw = JSON.parse(rawText) as SilentTagResult;
      if (!["submitted", "failed", "uncertain", "not-installed"].includes(raw.state) || typeof raw.message !== "string") throw new Error();
      result = raw;
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "";
    const code = (err as { code?: string } | null)?.code;
    if (invoked) {
      const reason = /시간이 초과|timeout|timed out/i.test(rawMsg)
        ? "인쇄 응답 시간 초과"
        : err instanceof SyntaxError
          ? "프린터 응답 형식 오류"
          : "프린터 연결 중단";
      result = {
        state: "uncertain",
        message: `태그 출력 결과를 확인하지 못했습니다(${reason}). 사진·태그 문서는 보존되며 인쇄창을 열거나 자동 재출력하지 않습니다. 프린터 전원·용지를 확인해 주세요.`,
      };
    } else {
      const prepReason = code === "ENOSPC"
        ? "디스크 여유 공간이 부족합니다."
        : code === "EACCES" || code === "EPERM"
          ? "임시 폴더 쓰기 권한이 없습니다."
          : "임시 폴더 권한·디스크 여유 공간을 확인해 주세요.";
      result = {
        state: "failed",
        message: `태그 임시 이미지를 준비하지 못해 프린터로 보내지 않았습니다. ${prepReason}`,
      };
    }
  } finally {
    if (temporary) {
      try { fs.rmSync(temporary, { recursive: true, force: true }); }
      catch { console.warn("K99 태그 임시 이미지 정리 실패 · 출력 결과 기록은 보존합니다."); }
    }
  }
  fs.writeFileSync(marker, JSON.stringify({ state: result.state, message: result.message, units: options.pageUnits ?? images.map((_, i) => i + 1), updatedAt: new Date().toISOString() }), { mode: 0o600 });
  return result;
}

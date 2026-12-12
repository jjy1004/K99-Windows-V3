import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { renderTagHtml } from "@workspace/k99-core/tags";
import type { ItemTagPrintInput, SilentTagResult } from "@workspace/api-zod";
import { dataRoot, readState } from "./k99-store";
import { fail } from "./k99-types";
import { printAutoTagSilently, validateSilentTagPages } from "./k99-tag-silent";
import { issueTagUnits } from "./k99-tag-issues";

type PrintOptions = Pick<NonNullable<Parameters<typeof printAutoTagSilently>[2]>, "platform" | "run">;

/** 사진 기록을 만들지 않는다. 같은 품목·내용의 요청은 같은 대기열 전달 기록을 사용한다. */
export async function printItemTagSilently(orderId: string, itemId: string, input: ItemTagPrintInput,
  options: PrintOptions = {}): Promise<SilentTagResult> {
  if ((options.platform ?? process.platform) !== "win32")
    return { state: "local-required", message: "사진 없는 태그 무인 출력은 매장 Windows PC에서만 가능합니다. 인쇄창은 열지 않았습니다." };
  if (input.silent !== true || input.pages.length !== 1) throw fail("선택한 품목의 30mm 세로 태그 1장만 요청해 주세요.");
  const state = readState();
  if (!state.settings.tagEnabled || (state.settings.laundryTagMode && state.settings.laundryTagMode !== "label"))
    throw fail("라벨 사용 설정이 아닙니다. 수기택·번호택·태그 사용안함에서는 자동 출력하지 않습니다.", 409);
  if (!state.settings.labelPrinter?.trim())
    throw fail("매장 맞춤 설정 > 02 라벨프린터에서 사용할 프린터를 먼저 선택·저장해 주세요.", 409);
  const order = state.orders.find(candidate => candidate.id === orderId);
  if (!order || order.archivedAt || order.inspectionErrorAt || !["draft", "received", "washing"].includes(order.status))
    throw fail("현재 태그를 발행할 수 없는 접수입니다. 접수 상태를 다시 확인해 주세요.", 409);
  const item = order.items.find(candidate => candidate.id === itemId);
  if (!item) throw fail("발행할 품목이 없습니다. 접수 내역을 다시 확인해 주세요.", 404);
  const stamp = JSON.stringify([item.id, item.name, item.quantity, item.material ?? "", item.color ?? ""]);
  if (input.itemStamp !== stamp) throw fail("품목 정보가 변경되었습니다. 현재 품목을 다시 선택해 주세요.", 409);
  const unitIndex = input.unitIndex ?? 1;
  if (!Number.isInteger(unitIndex) || unitIndex < 1 || unitIndex > item.quantity) throw fail("발행할 수량 번호를 다시 선택해 주세요.", 409);
  validateSilentTagPages(input.pages);

  const key = createHash("sha256").update(JSON.stringify([orderId, itemId, stamp, unitIndex])).digest("hex");
  const directory = path.join(dataRoot, "tag-documents", "item-tags");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const document = path.join(directory, `${key}.html`);
  const marker = document.replace(/\.html$/, ".silent-print.json");
  const lockFile = `${document}.lock`;
  let lock: number;
  try { lock = fs.openSync(lockFile, "wx", 0o600); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return { state: "uncertain", message: "같은 품목의 출력이 진행 중이거나 이전 결과를 확인하지 못했습니다. 중복 출력하지 않았습니다. 인쇄 대기열을 확인한 뒤 다시 시도해 주세요." };
  }
  try {
    const writeOnce = (file: string, content: string) => {
      try { fs.writeFileSync(file, content, { flag: "wx", mode: 0o600 }); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
    };
    writeOnce(document, renderTagHtml({ ...order, items: [{ ...item, quantity: 1 }] }, { ...state.settings, tagMode: "generate-only" }));
    writeOnce(`${document}.job.json`, JSON.stringify({ kind: "item-tag", orderId, itemId, stamp, unitIndex, createdAt: new Date().toISOString() }));
    // 출력 시작 전 실패가 명확한 경우만 재시도한다. 시작·불명확·성공 기록은 보존한다.
    let previous: { state?: string } = {};
    try { previous = JSON.parse(fs.readFileSync(marker, "utf8")); } catch { /* 공통 출력기가 손상된 기록도 안전하게 차단한다. */ }
    if (previous.state === "failed" || previous.state === "not-installed") fs.unlinkSync(marker);
    return await issueTagUnits(dataRoot, state, order, itemId, [unitIndex], "사진 없는 발행", document,
      () => printAutoTagSilently(key, input, { ...options, itemDocument: document }));
  } finally {
    fs.closeSync(lock);
    fs.unlinkSync(lockFile);
  }
}

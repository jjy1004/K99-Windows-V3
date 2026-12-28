import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { renderTagHtml } from "@workspace/k99-core/tags";
import type { ItemTagPrintInput, SilentTagResult } from "@workspace/api-zod";
import { dataRoot, readState } from "./k99-store";
import { fail } from "./k99-types";
import { printAutoTagSilently, validateSilentTagPages } from "./k99-tag-silent";
import { recordReissuedUnit, tagIssueUnits, unitIssueInProgress } from "./k99-tag-issues";

type PrintOptions = Pick<NonNullable<Parameters<typeof printAutoTagSilently>[2]>, "platform" | "run">;
const running = new Set<string>();

/**
 * 직원이 실물 미출력을 확인하고 요청한 1장만 다시 보낸다. 일반 발행의 중복 방지 규칙과 기존 기록 파일은 바꾸지 않고,
 * 요청마다 새 문서와 출력 기록(tag-documents/reissues)을 남긴다.
 */
export async function reprintItemTag(orderId: string, itemId: string, input: ItemTagPrintInput,
  options: PrintOptions = {}): Promise<SilentTagResult> {
  if ((options.platform ?? process.platform) !== "win32")
    return { state: "local-required", message: "태그 재출력은 매장 Windows PC에서만 가능합니다. 인쇄창은 열지 않았습니다." };
  if (input.silent !== true || input.pages.length !== 1) throw fail("선택한 품목의 태그 1장만 요청해 주세요.");
  const state = readState();
  if (!state.settings.tagEnabled || (state.settings.laundryTagMode && state.settings.laundryTagMode !== "label"))
    throw fail("라벨 사용 설정이 아닙니다. 태그를 출력하지 않았습니다.", 409);
  if (!state.settings.labelPrinter?.trim()) throw fail("매장 맞춤 설정 > 02 라벨프린터에서 프린터를 선택해 주세요.", 409);
  const order = state.orders.find(candidate => candidate.id === orderId);
  if (!order || order.archivedAt || order.inspectionErrorAt || order.status === "delivered")
    throw fail("현재 태그를 다시 출력할 수 없는 접수입니다.", 409);
  const item = order.items.find(candidate => candidate.id === itemId);
  if (!item) throw fail("발행할 품목이 없습니다.", 404);
  const stamp = JSON.stringify([item.id, item.name, item.quantity, item.material ?? "", item.color ?? ""]);
  if (input.itemStamp !== stamp) throw fail("품목 정보가 변경되었습니다. 창을 다시 열어 주세요.", 409);
  const unitIndex = input.unitIndex ?? 1;
  const unit = tagIssueUnits(dataRoot, state, order).find(row => row.itemId === itemId && row.unitIndex === unitIndex);
  if (!unit) throw fail("다시 출력할 수량 번호를 확인해 주세요.", 409);
  if (unit.state === "available") throw fail("아직 발행하지 않은 태그는 일반 발행을 사용해 주세요.", 409);
  validateSilentTagPages(input.pages);

  const key = JSON.stringify([orderId, itemId, unitIndex]);
  if (running.has(key) || unitIssueInProgress(dataRoot, orderId, itemId, unitIndex))
    return { state: "uncertain", message: "같은 태그를 지금 출력 중입니다. 잠시 뒤 확인해 주세요." };
  running.add(key);
  try {
    const id = randomUUID();
    const document = path.join(dataRoot, "tag-documents", "reissues", `${id}.html`);
    fs.mkdirSync(path.dirname(document), { recursive: true, mode: 0o700 });
    fs.writeFileSync(document, renderTagHtml({ ...order, items: [{ ...item, quantity: 1 }] }, { ...state.settings, tagMode: "generate-only" }), { flag: "wx", mode: 0o600 });
    const result = await printAutoTagSilently(id, input, { ...options, itemDocument: document });
    if (result.state === "submitted") recordReissuedUnit(dataRoot, orderId, itemId, unitIndex, document);
    return result;
  } finally { running.delete(key); }
}

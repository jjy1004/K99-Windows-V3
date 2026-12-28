import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Order, PreviewState } from "./k99-types";
import type { SilentTagResult } from "@workspace/api-zod";

type Unit = { itemId: string; unitIndex: number; state: "available" | "submitted" | "uncertain"; source: string };
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const folder = (root: string) => path.join(root, "tag-documents", "unit-issues");
const unitFile = (root: string, orderId: string, itemId: string, unit: number) => path.join(folder(root), digest([orderId, itemId, unit]) + ".json");
function record(file: string): { state?: string; [key: string]: unknown } | null {
  if (!fs.existsSync(file)) return null;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) return { state: "uncertain" };
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value && typeof value === "object" ? value : { state: "uncertain" };
  } catch { return { state: "uncertain" }; }
}
const stateOf = (value: { state?: string } | null): Unit["state"] =>
  !value || ["failed", "not-installed"].includes(value.state ?? "") ? "available"
    : value.state === "submitted" ? "submitted" : "uncertain";
type LegacyJob = { itemId: string; unit: number; marker: string };
const jobIndexes = new Map<string, { stamp: number; seen: Set<string>; orders: Map<string, LegacyJob[]> }>();
function legacyJobs(directory: string, orderId: string): LegacyJob[] {
  if (!fs.existsSync(directory)) return [];
  let cache = jobIndexes.get(directory);
  if (!cache) {
    if (jobIndexes.size >= 16) jobIndexes.delete(jobIndexes.keys().next().value!);
    cache = { stamp: -1, seen: new Set(), orders: new Map() }; jobIndexes.set(directory, cache);
  }
  const stamp = fs.statSync(directory).mtimeMs;
  if (cache.stamp !== stamp) {
    for (const name of fs.readdirSync(directory).filter(n => /^[a-f0-9]{64}\.html\.job\.json$/.test(n))) {
      if (cache.seen.has(name)) continue;
      const job = record(path.join(directory, name)); cache.seen.add(name);
      if (typeof job?.orderId !== "string" || typeof job.itemId !== "string") continue;
      const rows = cache.orders.get(job.orderId) ?? [];
      rows.push({ itemId: job.itemId, unit: Number(job.unitIndex ?? 1), marker: path.join(directory, name.replace(".html.job.json", ".silent-print.json")) });
      cache.orders.set(job.orderId, rows);
    }
    cache.stamp = stamp;
  }
  return cache.orders.get(orderId) ?? [];
}

/** 기존 발행 문서는 읽기만 한다. 구형 사진 없는 발행 성공은 실제 출력한 한 장만 인정한다. */
export function tagIssueUnits(root: string, state: PreviewState, order: Order, ownLocks = new Set<string>()): Unit[] {
  const legacy = new Map<string, { unit: number; state: Unit["state"]; source: string }[]>();
  const add = (itemId: string, unit: number, status: Unit["state"], source: string) => {
    if (status === "available") return;
    const rows = legacy.get(itemId) ?? []; rows.push({ unit, state: status, source }); legacy.set(itemId, rows);
  };
  const manual = path.join(root, "tag-documents", "item-tags");
  for (const item of order.items) {
    const stamp = JSON.stringify([item.id, item.name, item.quantity, item.material ?? "", item.color ?? ""]);
    const oldKey = digest([order.id, item.id, stamp]);
    add(item.id, 1, stateOf(record(path.join(manual, oldKey + ".silent-print.json"))), "기존 사진 없는 발행");
  }
  for (const job of legacyJobs(manual, order.id)) add(job.itemId, job.unit, stateOf(record(job.marker)), "사진 없는 발행");
  for (const tag of state.autoTags ?? []) {
    if (tag.orderId !== order.id || !/^[a-f0-9-]{36}$/.test(tag.id)) continue;
    const document = path.join(root, "tag-documents", tag.id + ".html");
    const result = record(document.replace(".html", ".silent-print.json"));
    if (!result) continue;
    let count = 0, verifiedDocument = true;
    try { count = (fs.readFileSync(document, "utf8").match(/<section class="t">/g) ?? []).length; } catch { verifiedDocument = false; }
    if (!count) {
      verifiedDocument = false;
      count = order.items.find(i => i.id === tag.itemId)?.quantity ?? 0;
    }
    const printed = Array.isArray(result.units) ? result.units.filter((unit): unit is number => Number.isInteger(unit) && Number(unit) >= 1 && Number(unit) <= count)
      : Array.from({ length: count }, (_, i) => i + 1);
    for (const unit of printed) add(tag.itemId, unit, verifiedDocument ? stateOf(result) : "uncertain", "촬영 자동 발행");
  }
  return order.items.flatMap(item => Array.from({ length: item.quantity }, (_, index) => {
    const unitIndex = index + 1, file = unitFile(root, order.id, item.id, unitIndex);
    const saved = record(file);
    let status = stateOf(saved), source = typeof saved?.source === "string" ? saved.source : "";
    const prior = legacy.get(item.id)?.filter(row => row.unit === unitIndex) ?? [];
    const evidence = prior.find(row => row.state === "submitted") ?? prior.find(row => row.state === "uncertain");
    if (evidence && status !== "submitted") { status = evidence.state; source = evidence.source; }
    if (status === "available" && fs.existsSync(file + ".lock") && !ownLocks.has(file + ".lock")) status = "uncertain";
    return { itemId: item.id, unitIndex, state: status, source };
  }));
}

/** 두 출력 경로가 같은 수량 단위의 잠금을 공유한다. 불명확한 발행은 자동 재출력하지 않는다. */
export async function issueTagUnits(root: string, state: PreviewState, order: Order, itemId: string,
  requested: number[], source: string, document: string, submit: (units: number[]) => Promise<SilentTagResult>): Promise<SilentTagResult> {
  fs.mkdirSync(folder(root), { recursive: true, mode: 0o700 });
  const locks = new Map<string, number>();
  try {
    for (const unit of [...new Set(requested)].sort((a, b) => a - b)) {
      const file = unitFile(root, order.id, itemId, unit) + ".lock";
      try { locks.set(file, fs.openSync(file, "wx", 0o600)); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        return { state: "uncertain", message: "같은 품목·수량의 태그가 처리 중이거나 결과가 불명확합니다. 중복 출력하지 않았습니다." };
      }
    }
    const rows = tagIssueUnits(root, state, order, new Set(locks.keys())).filter(row => row.itemId === itemId && requested.includes(row.unitIndex));
    if (rows.some(row => row.state === "uncertain")) return { state: "uncertain", message: "이전에 시도한 태그의 출력 결과를 확인하지 못했습니다. 인쇄 대기열을 확인해 주세요." };
    const available = rows.filter(row => row.state === "available").map(row => row.unitIndex);
    if (!available.length) return { state: "already-submitted", message: "촬영·사진 없는 발행 기록에서 이미 전달한 수량입니다. 중복 출력하지 않았습니다." };
    const save = (status: string) => {
      for (const unit of available) {
        const file = unitFile(root, order.id, itemId, unit), temp = file + ".new";
        fs.writeFileSync(temp, JSON.stringify({ orderId: order.id, itemId, unitIndex: unit, state: status, source, document, at: new Date().toISOString() }), { flag: "wx", mode: 0o600 });
        fs.renameSync(temp, file);
      }
    };
    save("started");
    let result: SilentTagResult;
    try { result = await submit(available); }
    catch { result = { state: "uncertain", message: "태그 발행 결과가 불명확하여 재출력을 막았습니다. 인쇄 대기열을 확인해 주세요." }; }
    save(result.state === "already-submitted" ? "submitted" : result.state);
    return result;
  } finally {
    for (const [file, descriptor] of locks) { fs.closeSync(descriptor); fs.unlinkSync(file); }
  }
}

/** 재출력 전용: 일반 발행이 지금 같은 수량을 처리 중인지 확인한다. 3분이 지난 잠금은 중단 흔적으로 본다. */
export function unitIssueInProgress(root: string, orderId: string, itemId: string, unit: number) {
  try { return Date.now() - fs.statSync(unitFile(root, orderId, itemId, unit) + ".lock").mtimeMs < 180000; }
  catch { return false; }
}
/** 재출력 전용: 대기열 전달에 성공한 수량을 기록해 자동 발행이 한 장을 더 보내지 않게 한다. */
export function recordReissuedUnit(root: string, orderId: string, itemId: string, unit: number, document: string) {
  fs.mkdirSync(folder(root), { recursive: true, mode: 0o700 });
  fs.writeFileSync(unitFile(root, orderId, itemId, unit),
    JSON.stringify({ orderId, itemId, unitIndex: unit, state: "submitted", source: "직원 재출력", document, at: new Date().toISOString() }), { mode: 0o600 });
}

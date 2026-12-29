import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { manualTagSheet, storedManualTagSheet, tagSettings } from "./k99-manual-tags";
import { numberTagSettings, numberTagSheet, storedNumberTagSheet } from "./k99-number-tags";
import { effectiveCatalog } from "./k99-catalog";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { initialState } from "./k99-seed";
import { fail, type PreviewState, type Customer, type LaundryItem, type Order, type StoreSettings } from "./k99-types";
import { koreanDay } from "./k99-paths";
import { firstVoucherPurchase, voucherCredit } from "./k99-voucher-policy";
import { dailyVoucherDetails } from "./k99-voucher-daily";
import { customerCommonNote, customerCommonNotes } from "./k99-customer-notes";
import { settingsDefaults } from "./k99-settings";
import { isKakaoExecutablePath } from "./k99-kakao-path";
import { calculatePrice, validDiscountTiers } from "@workspace/k99-core/pricing";
import { financeDay } from "./k99-finance";
import { DEFAULT_MESSAGES, MESSAGE_VARIABLES, isRecentDelivery, isArchiveExpired } from "@workspace/k99-core/policies";
import { normalizeFullwidth, normalizeLookupText } from "@workspace/k99-core/import-values";

// This database is deliberately NOT the shop's V2 database.
let workspaceRoot = import.meta.dirname;
while (!fs.existsSync(path.join(workspaceRoot, "pnpm-workspace.yaml"))) {
  const parent = path.dirname(workspaceRoot);
  if (parent === workspaceRoot) throw new Error("프로젝트 데이터 저장 위치를 확인할 수 없습니다.");
  workspaceRoot = parent;
}
const testDirectory = process.env["K99_TEST_DATA_DIR"];
if (testDirectory && (process.env["NODE_ENV"] !== "test" || !path.resolve(testDirectory).startsWith(path.join(workspaceRoot, "generated-artifacts") + path.sep)))
  throw new Error("격리 검증 DB는 시험 실행에서 생성물 폴더 아래만 사용할 수 있습니다.");
export const dataRoot = testDirectory ? path.resolve(testDirectory) : path.join(workspaceRoot, "local-data/k99-v3-preview");
fs.mkdirSync(dataRoot, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(path.join(dataRoot, "preview.sqlite"));
db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=10000; PRAGMA cache_size=-16000; PRAGMA temp_store=MEMORY; PRAGMA wal_autocheckpoint=1000;");
db.exec("CREATE TABLE IF NOT EXISTS preview_state (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL CHECK(json_valid(body)))");
if (!db.prepare("SELECT id FROM preview_state WHERE id=1").get()) {
  db.prepare("INSERT INTO preview_state VALUES (1,?)").run(JSON.stringify(initialState()));
}

const selectBodyStmt = db.prepare("SELECT body FROM preview_state WHERE id=1");
const updateBodyStmt = db.prepare("UPDATE preview_state SET body=? WHERE id=1");
const dataVersionStmt = db.prepare("PRAGMA data_version");

let cachedDataVersion = -1;
let cachedWriteVersion = 0;
let currentWriteVersion = 0;
let cachedState: PreviewState | null = null;

function isBusyError(error: unknown): boolean {
  const err = error as { code?: string; errcode?: number; message?: string } | null;
  const msg = String(err?.message ?? "");
  return err?.code === "ERR_SQLITE_ERROR" && (err?.errcode === 5 || err?.errcode === 6 || /database is locked|database table is locked|SQLITE_BUSY|SQLITE_LOCKED/i.test(msg));
}

function sleepSync(ms: number) {
  const buf = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(buf, 0, 0, ms);
}

function withBusyRetry<T>(fn: () => T, retries = 4): T {
  for (let attempt = 0; ; attempt++) {
    try {
      return fn();
    } catch (error) {
      if (attempt >= retries || !isBusyError(error)) throw error;
      sleepSync(50 * (attempt + 1));
    }
  }
}

function currentDataVersion(): number {
  const row = dataVersionStmt.get() as Record<string, unknown> | undefined;
  return Number(row ? Object.values(row)[0] : 0);
}

function normalizeState(state: PreviewState): PreviewState {
  // Additive compatibility defaults only: preserve unrecognized stored fields and photos.
  for (const c of state.customers) c.address ??= "";
  for (const o of state.orders) for (const i of o.items) i.amountClass ??= "general";
  for (const o of state.orders) {
    const sheet = storedManualTagSheet(state, o) ?? storedNumberTagSheet(state, o);
    if (sheet) o.manualTag = sheet;
  }
  state.settings = settingsDefaults(state.settings);
  return state;
}

function readStateFresh(): PreviewState {
  const raw = selectBodyStmt.get()!.body as string;
  return normalizeState(JSON.parse(raw) as PreviewState);
}

export function readState(): PreviewState {
  const dv = currentDataVersion();
  if (cachedState && dv === cachedDataVersion && currentWriteVersion === cachedWriteVersion) {
    return structuredClone(cachedState);
  }
  const fresh = withBusyRetry(() => readStateFresh());
  cachedState = fresh;
  cachedDataVersion = dv;
  cachedWriteVersion = currentWriteVersion;
  return structuredClone(fresh);
}
/** 일관된 SQLite 스냅샷. 원본 V2 DB에는 접근하지 않는다. */
export function snapshotDatabase(file: string) {
  withBusyRetry(() => {
    db.prepare("VACUUM INTO ?").run(file);
  });
}
export function closeTestDatabase() {
  if (!testDirectory || process.env["NODE_ENV"] !== "test") throw new Error("시험 DB만 닫을 수 있습니다.");
  cachedState = null;
  db.close();
}
export function transaction<T>(fn: (state: PreviewState) => T): T {
  return withBusyRetry(() => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const state = readStateFresh();
      const result = fn(state);
      updateBodyStmt.run(JSON.stringify(state));
      db.exec("COMMIT");
      currentWriteVersion++;
      cachedState = normalizeState(structuredClone(state));
      cachedDataVersion = currentDataVersion();
      cachedWriteVersion = currentWriteVersion;
      return result;
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch {}
      throw error;
    }
  });
}
export function findOrder(state: PreviewState, id: string) {
  const order = state.orders.find(o => o.id === id);
  if (!order) throw fail("접수 건을 찾을 수 없습니다.", 404);
  return order;
}
function findCustomer(state: PreviewState, id: string) {
  const customer = state.customers.find(c => c.id === id);
  if (!customer) throw fail("고객을 선택해 주세요.", 404);
  return customer;
}
let cachedAppVersion: string | null = null;
export function resolveAppVersion(): string {
  if (cachedAppVersion) return cachedAppVersion;
  const fromEnv = (process.env.K99_RELEASE_VERSION || process.env.K99_APP_VERSION || "").trim().replace(/^v/i, "");
  if (/^\d+\.\d+\.\d+/.test(fromEnv)) { cachedAppVersion = fromEnv; return fromEnv; }
  const candidates = [
    path.join(path.dirname(process.execPath), "build-info.json"),
    path.join(process.cwd(), "build-info.json"),
    path.join(process.cwd(), "generated-artifacts", "windows-validation", "release", "build-info.json"),
    path.join(process.cwd(), "artifacts", "api-server", "package.json"),
    path.join(process.cwd(), "package.json"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: unknown };
      const raw = typeof parsed?.version === "string" ? parsed.version.trim().replace(/^v/i, "") : "";
      if (/^\d+\.\d+\.\d+/.test(raw)) { cachedAppVersion = raw; return raw; }
    } catch { /* 다음 후보 확인 */ }
  }
  cachedAppVersion = "3.0.0";
  return cachedAppVersion;
}

export function workspace() {
  const state = readState();
  const commonNotes = customerCommonNotes(state.customers, state.orders);
  const voucherCustomerIds = new Set(state.voucherLedger.map(e => e.customerId));
  const todayDay = financeDay(new Date().toISOString());
  const today = state.orders.filter(o => !o.historyImport && (o.salesDate ?? financeDay(o.createdAt)) === todayDay && o.status !== "draft");
  return {
    version: resolveAppVersion(), mode: "development-preview",
    customers: state.customers.map(c => ({ ...c, note: commonNotes.get(c.id) ?? c.note, voucherMember: c.balance > 0 || voucherCustomerIds.has(c.id) })), orders: state.orders, settings: state.settings, catalog: effectiveCatalog(state),
    summary: {
      todayOrders: today.length,
      todayItems: today.reduce((n, o) => n + o.items.reduce((q, i) => q + i.quantity, 0), 0),
      todayRevenue: today.filter(o => o.paymentMethod !== "unpaid").reduce((n, o) => n + o.total, 0),
      draftCount: state.orders.filter(o => o.status === "draft" && !o.archivedAt).length,
      readyCount: state.orders.filter(o => o.status === "ready" && !o.archivedAt && !o.inspectionErrorAt).length,
      unpaidTotal: state.orders.filter(o => !o.historyImport && o.status !== "draft" && o.paymentMethod === "unpaid").reduce((n, o) => n + o.total, 0),
    },
    compatibility: {
      status: "not-connected", message: "매장 V2 DB 미연결 · 업로드 사본의 구조 검사만 지원합니다. 실제 데이터 읽기·쓰기 호환 검증은 대기 중입니다.",
      tables: [], originalUnchanged: true, writeEnabled: false, version: 0,
    },
  };
}
export function createCustomer(input: { name: string; phone: string; note?: string; address?: string }) {
  return transaction(state => {
    const name = normalizeLookupText(input.name);
    const digits = normalizeFullwidth(input.phone).replace(/\D/g, "");
    if (!name || !/^0\d{8,10}$/.test(digits)) throw fail("고객명과 올바른 전화번호를 입력해 주세요.");
    if (state.customers.some(c => normalizeFullwidth(c.phone).replace(/\D/g, "") === digits)) throw fail("이미 등록된 전화번호입니다.", 409);
    const customer: Customer = { id: randomUUID(), name, phone: digits.length === 11 ? digits.replace(/(\d{3})(\d{4})(\d{4})/, "$1-$2-$3") : digits,
      note: input.note?.trim() || "", address: input.address?.trim() || "", visits: 0, balance: 0, lastVisit: "", voucherHistoryComplete: true };
    state.customers.push(customer);
    return customer;
  });
}
export function updateCustomer(id: string, input: { address?: string; note?: string; expectedNote?: string; replaceNote?: boolean }) {
  return transaction(state => {
    const customer = findCustomer(state, id);
    const currentNote = customerCommonNote(customer, state.orders);
    if (input.replaceNote && (input.expectedNote === undefined || input.note === undefined))
      throw fail("고객 특이사항 원문을 확인한 뒤 저장해 주세요.", 409);
    if (input.expectedNote !== undefined && currentNote !== input.expectedNote) {
      // 응답 유실 뒤 동일 요청을 재시도하면 이미 저장한 결과만 돌려준다.
      if (input.replaceNote && customer.commonNoteManaged && input.note === customer.note && input.address === undefined) return customer;
      throw fail("다른 창에서 고객 특이사항이 변경되었습니다. 작성한 내용은 유지됩니다. 최신 내용을 확인한 뒤 다시 저장해 주세요.", 409);
    }
    if (!input.replaceNote && input.expectedNote !== undefined && (input.note === undefined || input.note.length <= currentNote.length
        || (currentNote && !input.note.startsWith(`${currentNote}\n\n`))))
      throw fail("기존 특이사항을 바꾸지 않고 새 기록만 뒤에 추가해 주세요.");
    if (input.address !== undefined) customer.address = input.address.normalize("NFC").trim();
    if (input.note !== undefined) {
      customer.note = input.expectedNote !== undefined ? input.note : input.note.normalize("NFC").trim();
      customer.commonNoteManaged = true;
    }
    return { ...customer, note: customerCommonNote(customer, state.orders) };
  });
}
function validateItems(items: LaundryItem[]) {
  if (!items.length || items.length > 200) throw fail("품목은 1~200개까지 등록할 수 있습니다.");
  if (new Set(items.map(i => i.id)).size !== items.length) throw fail("품목 식별자가 중복되었습니다.");
  const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  if (!Number.isSafeInteger(total) || total > 100000000) throw fail("접수 총액을 확인해 주세요.");
  return total;
}
function reconcileVoucher(state: PreviewState, order: Order) {
  if (order.historyImport) return;
  const customer = findCustomer(state, order.customerId);
  const required = (order.status !== "draft" || order.voucherDraftPaid === true) && order.paymentMethod === "voucher" ? order.total : 0;
  const adjustment = (order.voucherCharged || 0) - required;
  if (required > 0 && (order.discountAmount ?? 0) > 0 && (adjustment < 0 || order.pricingVersion === 2))
    throw fail("정액권과 금액별 할인은 함께 사용할 수 없습니다.", 409);
  if (customer.balance + adjustment < 0) throw fail("정액권 잔액이 부족합니다. 충전하거나 다른 결제 구분을 선택해 주세요.", 409);
  if (adjustment) {
    const balanceBefore = customer.balance;
    customer.balance += adjustment;
    state.voucherLedger.push({ customerId: customer.id, amount: adjustment, reason: `${order.number} 접수 정산`, at: new Date().toISOString(), orderId: order.id, balanceBefore, balanceAfter: customer.balance });
    order.voucherBalanceBefore = balanceBefore;
    order.voucherBalanceAfter = customer.balance;
    order.voucherTransactionAmount = -adjustment;
  }
  order.voucherCharged = required;
}
function recordSalesDate(order: Order) {
  order.confirmedAt ??= new Date().toISOString();
  order.salesDate ??= financeDay(order.confirmedAt);
  order.salesMonth ??= order.salesDate.slice(0, 7);
  order.salesYear ??= order.salesDate.slice(0, 4);
}
export function createOrder(input: { customerId: string; items: LaundryItem[]; status: "draft" | "received"; paymentMethod: Order["paymentMethod"]; note?: string; customerNote?: string; requestId?: string; delivery?: boolean; settleVoucher?: boolean }) {
  return transaction(state => {
    const fingerprint = JSON.stringify({ customerId: input.customerId, items: input.items, status: input.status, paymentMethod: input.paymentMethod, note: input.note || "", customerNote: input.customerNote, ...(input.delivery ? {delivery:true} : {}), ...(input.settleVoucher ? {settleVoucher:true} : {}) });
    if (input.requestId) {
      const previous = state.orders.find(o => o.requestId === input.requestId);
      if (previous) {
        if (previous.requestFingerprint !== fingerprint) throw fail("이미 저장된 요청입니다. 저장 결과를 불러온 뒤 수정해 주세요.", 409);
        return previous;
      }
    }
    if (input.settleVoucher && (input.status !== "draft" || input.paymentMethod !== "voucher"))
      throw fail("가접수의 정액권 사용만 별도로 확인할 수 있습니다.", 409);
    const customer = findCustomer(state, input.customerId);
    const subtotal = validateItems(input.items);
    const pricing = calculatePrice(subtotal, state.settings, input.paymentMethod);
    const order: Order = {
      id: randomUUID(), number: `${koreanDay()}-${String(++state.sequence).padStart(3, "0")}`,
      customerId: customer.id, customerName: customer.name, customerPhone: customer.phone,
      items: input.items.map(i => ({ ...i, amountClass: i.amountClass ?? "general" })), status: input.status, paymentMethod: input.paymentMethod, ...pricing, delivery: input.delivery ?? false,
      createdAt: new Date().toISOString(), note: input.note || "", photos: [], voucherCharged: 0,
      requestId: input.requestId, requestFingerprint: fingerprint, voucherDraftPaid: input.settleVoucher || undefined,
    };
    reconcileVoucher(state, order);
    if (input.customerNote !== undefined) customer.note = input.customerNote.normalize("NFC").trim();
    state.orders.unshift(order);
    if (state.settings.laundryTagMode === "manual") order.manualTag = manualTagSheet(state, order);
    else if (state.settings.laundryTagMode === "number") order.manualTag = numberTagSheet(state, order);
    if (order.status !== "draft") { recordSalesDate(order); customer.visits++; customer.lastVisit = order.createdAt; }
    return order;
  });
}
export function updateOrder(id: string, update: Partial<Pick<Order, "customerId" | "items" | "status" | "paymentMethod" | "note" | "delivery">> & { customerNote?: string; archived?: boolean; inspectionError?: boolean; settleVoucher?: boolean; recalculateTotal?: boolean },
  beforeConfirmation?: (state: PreviewState, order: Order) => void | false) {
  return transaction(state => {
    const order = findOrder(state, id);
    if (beforeConfirmation?.(state, order) === false) return order;
    const previousStatus = order.status;
    if (update.customerId && update.customerId !== order.customerId) {
      if (previousStatus !== "draft") throw fail("확정된 접수의 고객은 변경할 수 없습니다.", 409);
      if (order.voucherDraftPaid) throw fail("정액권이 이미 차감된 가접수는 고객을 변경할 수 없습니다.", 409);
      if (order.photos.length > 0) throw fail("사진이 저장된 가접수는 기존 사진 폴더 보존을 위해 고객을 변경할 수 없습니다.", 409);
      const nextCustomer = findCustomer(state, update.customerId);
      order.customerId = nextCustomer.id;
      order.customerName = nextCustomer.name;
      order.customerPhone = nextCustomer.phone;
    }
    const nextPayment = update.paymentMethod ?? order.paymentMethod;
    if (update.settleVoucher && ((update.status ?? order.status) !== "draft" || nextPayment !== "voucher"))
      throw fail("가접수의 정액권 사용만 별도로 확인할 수 있습니다.", 409);
    if (previousStatus !== "draft" && nextPayment === "voucher" && order.paymentMethod !== "voucher" && (order.discountAmount ?? 0) > 0)
      throw fail("금액 할인이 확정된 접수에는 정액권을 추가 적용할 수 없습니다.", 409);
    if (previousStatus === "delivered" && update.status && update.status !== "delivered")
      throw fail("출고 취소는 2일 출고 화면에서 확인 후 복구해 주세요.", 409);
    if (update.archived !== undefined && Object.keys(update).some(key => key !== "archived"))
      throw fail("보관·복원은 상태·품목·결제 변경과 별도로 처리해 주세요.", 409);
    if (update.archived === false && isArchiveExpired(order.archivedAt))
      throw fail("삭제 보관함의 7일 복원 유예 기간이 지났습니다. 원본 이력·장부·사진은 보존됩니다.", 409);
    if (order.archivedAt && update.archived !== false) throw fail("삭제 보관함에서 먼저 복원해 주세요.", 409);
    if (order.inspectionErrorAt && update.status && update.inspectionError !== false)
      throw fail("오류 보관함에서 먼저 정상 복원해 주세요.", 409);
    if (update.inspectionError && (order.status === "draft" || order.status === "delivered" || !!update.status))
      throw fail("진행 중인 확정 접수만 오류 보관함으로 이동할 수 있습니다.", 409);
    // 저장 총액이 품목 합계(할인 반영)와 다른 확정 접수는 결제 수단만 바꿔서는 총액을 덮어쓰지 않는다.
    const totalMatchesItems = order.total === Math.max(0, order.items.reduce((sum, item) => sum + item.price * item.quantity, 0) - (order.discountAmount ?? 0));
    let recalculate = (previousStatus === "draft" && !!update.status && update.status !== "draft")
      || (nextPayment !== order.paymentMethod && (previousStatus === "draft" || totalMatchesItems));
    // Confirmed history cannot be silently turned back into a provisional draft.
    if (previousStatus !== "draft" && update.status === "draft") throw fail("확정 접수는 가접수로 되돌릴 수 없습니다.", 409);
    if (update.items) {
      if (order.photos.some(p => !update.items!.some(i => i.id === p.itemId))) throw fail("사진이 연결된 품목은 삭제할 수 없습니다.", 409);
      const newSubtotal = validateItems(update.items);
      const previousSubtotal = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const expectedCurrentTotal = Math.max(0, previousSubtotal - (order.discountAmount ?? 0));
      // 총액이 품목 합계와 다른 확정 접수는 고객 카드창에서 안내 후 명시한 경우에만 맞춘다. 소재·색상 저장은 총액을 보존한다.
      recalculate ||= previousStatus === "draft" || newSubtotal !== previousSubtotal
        || (update.recalculateTotal === true && order.total !== expectedCurrentTotal);
      order.items = update.items.map(item => ({
        ...order.items.find(previous => previous.id === item.id), ...item,
        amountClass: item.amountClass ?? order.items.find(previous => previous.id === item.id)?.amountClass ?? "general",
      }));
    }
    if (recalculate) {
      const subtotal = validateItems(order.items);
      const policy = previousStatus === "draft" ? state.settings : order.discountPolicy
        ? { discountEnabled: order.discountPolicy.enabled, discountTiers: order.discountPolicy.tiers }
        : { discountEnabled: (order.discountRate ?? 0) > 0, discountTiers: [{ minTotal: order.discountMinTotal ?? 0, percent: order.discountRate ?? 0 }] };
      Object.assign(order, calculatePrice(subtotal, policy, nextPayment));
    }
    if (update.status === "ready" && previousStatus !== "ready") order.readyAt = new Date().toISOString();
    if (update.status === "delivered" && previousStatus !== "delivered") {
      order.deliveredAt = new Date().toISOString();
      order.deliveryEventId = randomUUID();
      (order.deliveryHistory ??= []).push({ action: "delivered", at: order.deliveredAt, deliveredAt: order.deliveredAt, eventId: order.deliveryEventId });
    }
    if (update.delivery !== undefined) order.delivery = update.delivery;
    if (update.status) order.status = update.status;
    if (update.paymentMethod) order.paymentMethod = update.paymentMethod;
    if (update.settleVoucher) order.voucherDraftPaid = true;
    if (order.paymentMethod !== "voucher") delete order.voucherDraftPaid;
    if (update.note !== undefined) order.note = update.note;
    if (update.archived === true) order.archivedAt ||= new Date().toISOString();
    if (update.archived === false) delete order.archivedAt;
    if (update.inspectionError === true) order.inspectionErrorAt ||= new Date().toISOString();
    if (update.inspectionError === false) delete order.inspectionErrorAt;
    reconcileVoucher(state, order);
    if (update.customerNote !== undefined) findCustomer(state, order.customerId).note = update.customerNote.normalize("NFC").trim();
    if (previousStatus === "draft" && order.status !== "draft") {
      recordSalesDate(order);
      const customer = findCustomer(state, order.customerId);
      customer.visits++; customer.lastVisit = new Date().toISOString();
    }
    if (update.items) {
      const hasManual = Boolean(state.manualTagRegistry?.orders[order.id]);
      const hasNumber = Boolean(state.numberTagRegistry?.orders[order.id]);
      if (state.settings.laundryTagMode === "manual") {
        // 이미 번호 택이 배정된 주문은 수기 택 레지스트리에 중복 기록하지 않고 기존 번호 택을 보존한다.
        order.manualTag = hasNumber ? storedNumberTagSheet(state, order) : manualTagSheet(state, order);
      } else if (state.settings.laundryTagMode === "number") {
        // 이미 수기 택이 배정된 주문은 번호 택 레지스트리에 중복 기록하지 않고 기존 수기 택을 보존한다.
        order.manualTag = hasManual ? storedManualTagSheet(state, order) : numberTagSheet(state, order);
      }
    }
    return order;
  });
}
/** 품목 보관 위치를 일괄 저장·해제한다. 금액·결제·사진·상태는 변경하지 않는다. */
function placeItems(rawLocation: string, targets: { receipt: string; item: string }[]) {
  const location = rawLocation.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/[a-z]/g, c => c.toUpperCase());
  if (location.length > 20) throw fail("보관 위치는 20자 이내로 입력해 주세요.");
  // 구역 A~D로 시작하는 위치는 기존 구역 값도 함께 남겨 이전 버전 화면에서도 구역이 보이게 한다.
  const zone = /^([ABCD])(?:-|$)/.exec(location)?.[1] as "A" | "B" | "C" | "D" | undefined;
  return transaction(state => {
    const now = new Date().toISOString();
    const touchedOrders = new Map<string, Order>();
    const seenItems = new Set<string>();
    const notFound: { receipt: string; item: string }[] = [];
    let updatedCount = 0;
    for (const target of targets) {
      const receipt = target.receipt.trim();
      const itemKey = target.item.trim();
      const order = state.orders.find(o => !o.archivedAt && (o.number === receipt || o.id === receipt));
      if (!order) { notFound.push(target); continue; }
      const byId = order.items.find(i => i.id === itemKey);
      const byName = !byId ? order.items.filter(i => i.name === itemKey) : [];
      const item = byId ?? (byName.length === 1 ? byName[0] : undefined);
      if (!item) { notFound.push(target); continue; }
      const dedupKey = `${order.id}::${item.id}`;
      if (seenItems.has(dedupKey)) continue;
      seenItems.add(dedupKey);
      if (location) item.storageLocation = location; else delete item.storageLocation;
      if (zone) item.storageZone = zone; else delete item.storageZone;
      item.storageZoneUpdatedAt = now;
      touchedOrders.set(order.id, order);
      updatedCount++;
    }
    if (!updatedCount) throw fail("일치하는 접수·품목을 찾지 못해 보관 위치를 저장하지 않았습니다.", 404);
    return { location, updatedCount, updatedOrders: [...touchedOrders.values()], notFound };
  });
}
export function assignStorageLocation(location: string, targets: { receipt: string; item: string }[]) {
  return placeItems(location, targets);
}
/** QR 스캔 대기 목록의 의류 품목들에 A·B·C·D 보관 구역을 일괄 저장한다. */
export function assignStorageZones(zone: "A" | "B" | "C" | "D", targets: { receipt: string; item: string }[]) {
  const { location: _location, ...result } = placeItems(zone, targets);
  return { zone, ...result };
}
/** 상태만 복구한다. 기존 완성일·원장·방문수·정액권 재정산을 하지 않는다. */
export function restoreDelivery(id: string, expectedDeliveredAt: string, expectedEventId: string) {
  return transaction(state => {
    const order = findOrder(state, id);
    if (order.archivedAt || order.inspectionErrorAt) throw fail("삭제·오류 보관된 건은 먼저 정상 복원해 주세요.", 409);
    const last = order.deliveryHistory?.at(-1);
    if (order.status === "ready" && last?.action === "restored" && last.deliveredAt === expectedDeliveredAt && last.eventId === expectedEventId)
      return order;
    if (order.status !== "delivered" || !order.deliveredAt || order.deliveredAt !== expectedDeliveredAt || !order.deliveryEventId || order.deliveryEventId !== expectedEventId)
      throw fail("출고 상태가 변경되었습니다. 목록을 새로 불러와 확인해 주세요.", 409);
    if (!isRecentDelivery(order.deliveredAt)) throw fail("한국 날짜 기준 오늘·어제 출고 건만 복구할 수 있습니다.", 409);
    (order.deliveryHistory ??= []).push({ action: "restored", at: new Date().toISOString(), deliveredAt: order.deliveredAt, eventId: order.deliveryEventId });
    order.status = "ready";
    delete order.deliveredAt;
    delete order.deliveryEventId;
    return order;
  });
}
export function adjustVoucher(id: string, amount: number, reason: string, requestId?: string) {
  if (!Number.isSafeInteger(amount) || amount === 0) throw fail("0원이 아닌 정수 금액을 입력해 주세요.");
  return transaction(state => {
    const customer = findCustomer(state, id);
    const existing = requestId ? state.voucherLedger.find(e => e.requestId === requestId) : undefined;
    if (existing) {
      if (existing.customerId !== id || existing.requestAmount !== amount) throw fail("이전 정액권 요청과 금액 또는 고객이 다릅니다.", 409);
      return customer;
    }
    const credit = amount > 0 ? voucherCredit(amount) : amount;
    if (customer.balance + credit < 0) throw fail("잔액보다 많이 차감할 수 없습니다.", 409);
    if (!Number.isSafeInteger(customer.balance + credit)) throw fail("허용되는 잔액 범위를 초과했습니다.");
    const firstPurchaseVerified = customer.voucherHistoryComplete === true && customer.balance === 0 && !state.voucherLedger.some(e => e.customerId === id);
    customer.balance += credit;
    state.voucherLedger.push({
      customerId: id, amount: credit, reason, at: new Date().toISOString(),
      ...(amount > 0 ? { paidAmount: amount, bonusAmount: credit - amount, firstPurchaseVerified } : {}),
      ...(requestId ? { requestId, requestAmount: amount } : {}),
    });
    return customer;
  });
}
export function voucherCertificate(id: string) {
  const state = readState();
  const customer = findCustomer(state, id);
  const issuedDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  return {
    customerId: customer.id, customerName: customer.name, storeName: state.settings.storeName,
    issuedDate,
    balance: customer.balance, ...firstVoucherPurchase(customer, state.voucherLedger),
    ...dailyVoucherDetails(state, id, issuedDate),
  };
}
export function saveSettings(input: StoreSettings) {
  if (input.discountTiers && !validDiscountTiers(input.discountTiers))
    throw fail("할인 기준 금액은 순서대로 커야 하며 할인율은 0~100%여야 합니다.");
  const kakaoPath = input.kakaoExecutablePath ?? "";
  if (kakaoPath && !isKakaoExecutablePath(kakaoPath))
    throw fail("카카오톡 경로는 매장 PC의 KakaoTalkUI.exe 또는 KakaoTalk.exe 로컬 절대 경로를 입력해 주세요.");
  for (const url of [input.prescriptionUrl, input.pricingUrl, input.diaryUrl, input.videoUrl, input.bandUrl, ...Object.values(input.videos ?? {})]) {
    if (url) {
      let parsed: URL;
      try { parsed = new URL(url); } catch { throw fail("연결 주소는 올바른 HTTPS 주소여야 합니다."); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw fail("안전한 HTTPS 주소만 사용할 수 있습니다.");
    }
  }
  for (const value of [input.archiveRoot, input.intakePhotoPath, input.comparisonPhotoPath, input.backupPath].filter(Boolean) as string[]) {
    if (!/^([a-zA-Z]:\\|\\\\[^\\]+\\[^\\]+)/.test(value) || value.split(/[\\/]/).includes("..")) throw fail("사진·백업 경로는 Windows 절대 경로를 입력해 주세요.");
    const rest = value.slice(path.win32.parse(value).root.length);
    if (/[<>:"|?*\u0000-\u001f]/.test(rest) || rest.split(/[\\/]/).some(p => /[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))) throw fail("경로에 Windows에서 사용할 수 없는 문자나 폴더 이름이 있습니다.");
  }
  if ([input.captureZoomKey, input.captureNextKey].includes(input.footswitchKey as never)) throw fail("촬영·확대·다음 품목 단축키는 서로 달라야 합니다.");
  const known = new Set(MESSAGE_VARIABLES);
  for (const [key, value] of Object.entries(input.messageTitles ?? {})) {
    if (!Object.hasOwn(DEFAULT_MESSAGES, key) || !value.trim() || value.length > 80) throw fail("메시지 제목은 지원하는 항목에 1~80자로 입력해 주세요.");
  }
  for (const [key, value] of Object.entries(input.messages ?? {})) {
    if (!Object.hasOwn(DEFAULT_MESSAGES, key)) throw fail("지원하지 않는 메시지 유형입니다.");
    if (!value.trim()) throw fail("기본 메시지는 빈 내용으로 저장할 수 없습니다.");
    for (const match of value.matchAll(/\{([^{}]+)\}/g)) if (!known.has(match[1]!)) throw fail(`지원하지 않는 치환 변수입니다: ${match[1]}`);
  }
  return transaction(state => {
    if (input.settingsRevision !== undefined && input.settingsRevision !== (state.settings.settingsRevision ?? 0)) throw fail("다른 화면에서 설정이 변경되었습니다. 최신 설정을 불러온 뒤 입력 내용을 다시 저장해 주세요.", 409);
    const revision = (state.settings.settingsRevision ?? 0) + 1;
    tagSettings(state, input);
    numberTagSettings(state, input);
    state.settings = settingsDefaults({ ...state.settings, ...input, settingsRevision: revision, videos: { ...state.settings.videos, ...input.videos }, messages: {...state.settings.messages,...input.messages}, messageTitles: input.messageTitles ? { ...state.settings.messageTitles, ...input.messageTitles } : state.settings.messageTitles });
    return state.settings;
  });
}

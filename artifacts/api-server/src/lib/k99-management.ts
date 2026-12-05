import { createHash, randomUUID } from "node:crypto";
import type { CatalogEntryInput, CustomerProfileInput, CustomerImportInput, CustomerImportSummary, MessageHistoryInput } from "@workspace/api-zod";
import { catalogEntries, catalogIdentity, effectiveCatalog } from "./k99-catalog";
import { findOrder, transaction, readState } from "./k99-store";
import { fail, type Customer } from "./k99-types";
import { importPhone } from "@workspace/k99-core/import-values";
import { importCustomerHistory } from "./k99-customer-history";
import { customerCommonNote } from "./k99-customer-notes";

const digits = (s: string) => s.replace(/\D/g, "");
export const profileFingerprint = (c: { name: string; phone: string; address?: string; note?: string }) =>
  JSON.stringify([c.name, c.phone, c.address ?? "", c.note ?? ""]);
function profile(input: CustomerProfileInput) {
  const name = input.name.normalize("NFC").trim(), phone = input.phone.trim().replace(/^'/, "").replace(/[\s().-]/g, "");
  if (!name || name.length > 60 || !/^0\d{8,10}$/.test(phone)) throw fail("고객 이름과 0으로 시작하는 전화번호를 확인하세요.");
  if (input.address.length > 300 || input.note.length > 100000) throw fail("주소 또는 특이사항이 너무 깁니다.");
  return { name, phone: phone.length === 11 ? phone.replace(/(\d{3})(\d{4})(\d{4})/, "$1-$2-$3") : phone,
    address: input.address.normalize("NFC").trim(), note: input.note.normalize("NFC").trim() };
}
export function saveCatalogItem(id: string, input: CatalogEntryInput) {
  return transaction(state => {
    const entries = catalogEntries(state), list = effectiveCatalog(state), existing = entries.find(c => c.id === id);
    if (existing?.deletedAt) throw fail("삭제된 품목입니다. 새로고침 후 새 품목으로 등록하세요.", 409);
    if ((existing?.revision ?? 0) !== input.expectedRevision) throw fail("가격표가 다른 작업에서 변경되었습니다. 새로고침 후 다시 확인하세요.", 409);
    const name = input.name.normalize("NFC").trim(), category = input.category.trim();
    if (!name || !category || [input.price, input.premiumPrice].some(p => !Number.isSafeInteger(p) || p < 0 || p > 10000000))
      throw fail("품목명·분류와 0~1,000만 원의 정수 금액을 확인하세요.");
    if (list.some(c => c.id !== id && catalogIdentity(c) === catalogIdentity({ name, category }))) throw fail("같은 분류에 동일한 품목명이 있습니다.", 409);
    const item = { id, name, category, price: input.price, premiumPrice: input.premiumPrice,
      icon: /운동화|신발/.test(category) ? "shoe" : existing?.icon ?? "shirt",
      revision: (existing?.revision ?? 0) + 1, source: "관리자 수정 · 새 접수부터 적용" };
    const overrides = state.catalogOverrides ??= [];
    const at = overrides.findIndex(c => c.id === id);
    if (at >= 0) overrides[at] = item; else overrides.push(item);
    return item;
  });
}
export function deleteCatalogItem(id: string, expectedRevision: number) {
  return transaction(state => {
    const existing = effectiveCatalog(state).find(c => c.id === id);
    if (!existing) throw fail("이미 삭제되었거나 목록이 변경된 품목입니다. 새로고침 후 확인하세요.", 409);
    if ((existing.revision ?? 0) !== expectedRevision) throw fail("가격표가 다른 작업에서 변경되었습니다. 새로고침 후 다시 확인하세요.", 409);
    const key = catalogIdentity(existing), deletedAt = new Date().toISOString();
    const overrides = state.catalogOverrides ??= [];
    for (const item of catalogEntries(state).filter(c => !c.deletedAt && catalogIdentity(c) === key)) {
      const removed = { ...item, deletedAt, revision: (item.revision ?? 0) + 1 };
      const at = overrides.findIndex(c => c.id === item.id);
      if (at >= 0) overrides[at] = removed; else overrides.push(removed);
    }
    return { id };
  });
}
export function saveCustomerProfile(id: string, input: CustomerProfileInput) {
  const clean = profile(input);
  return transaction(state => {
    const customer = state.customers.find(c => c.id === id);
    if (!customer) throw fail("고객을 찾을 수 없습니다.", 404);
    if (input.expectedProfile !== profileFingerprint({ ...customer, note: customerCommonNote(customer, state.orders) })) throw fail("고객 정보가 변경되었습니다. 최신 명부를 다시 불러오세요.", 409);
    if (state.customers.some(c => c.id !== id && digits(c.phone) === digits(clean.phone))) throw fail("이미 등록된 전화번호입니다.", 409);
    Object.assign(customer, clean, { commonNoteManaged: true });
    return customer;
  });
}
export function importCustomerProfiles(input: CustomerImportInput): CustomerImportSummary {
  const importKey = (value: string) => { try { return importPhone(value); } catch { return digits(value); } };
  if (!input.rows.length || input.rows.length > 10000) throw fail("고객 명부는 1~10,000행씩 등록하세요.");
  if (input.rows.some(row => row.history)) return importCustomerHistory(input, profile);
  const rows = input.rows.map(row => profile({ ...row, phone: importPhone(row.phone) }));
  if (new Set(rows.map(r => importKey(r.phone))).size !== rows.length) throw fail("파일 안에 중복 전화번호가 있습니다. 중복 행을 정리하세요.");
  const hash = createHash("sha256").update(JSON.stringify([input.updateExisting === true, input.rows])).digest("hex");
  return transaction(state => {
    const done = state.customerImports?.find(r => r.requestId === input.requestId);
    if (done) {
      if (done.hash !== hash) throw fail("다른 파일에 사용된 요청 번호입니다.", 409);
      return done.result;
    }
    const result = { created: 0, updated: 0, unchanged: 0 };
    rows.forEach((row, index) => {
      const matches = state.customers.filter(c => importKey(c.phone) === importKey(row.phone));
      if (matches.length > 1) throw fail(`${index + 2}행: 기존 명부에 같은 번호가 여러 개 있어 자동 선택할 수 없습니다.`, 409);
      const customer = matches[0], expected = input.rows[index]!;
      if (customer) {
        if (input.updateExisting !== true) { result.unchanged++; return; }
        const visible = { ...customer, note: customerCommonNote(customer, state.orders) };
        if (expected.expectedId !== customer.id || expected.expectedProfile !== profileFingerprint(visible))
          throw fail(`${index + 2}행: 미리보기 이후 고객 정보가 변경되었습니다. 파일을 다시 미리보기 하세요.`, 409);
        const merged = { ...row, address: row.address || customer.address || "", note: row.note || visible.note };
        if (profileFingerprint(visible) === profileFingerprint(merged)) result.unchanged++;
        else { Object.assign(customer, merged, { commonNoteManaged: true }); result.updated++; }
      } else {
        if (expected.expectedId) throw fail("미리보기 이후 기존 고객이 변경되었습니다.", 409);
        const added: Customer = { id: randomUUID(), ...row, visits: 0, balance: 0, lastVisit: "", voucherHistoryComplete: true };
        state.customers.push(added); result.created++;
      }
    });
    (state.customerImports ??= []).push({ requestId: input.requestId, hash, result });
    return result;
  });
}
export function getMessageHistory() { return readState().messageHistory ?? []; }
export function recordMessageHistory(input: MessageHistoryInput) {
  if (input.confirmed !== true || !input.text.trim() || input.text.length > 5000 || /\{[^{}]+\}|\[[^\]]*입력[^\]]*\]/.test(input.text))
    throw fail("실제 발송한 안내문과 작업자의 완료 확인이 필요합니다.");
  return transaction(state => {
    const history = state.messageHistory ??= [];
    const previous = history.find(r => r.requestId === input.requestId);
    if (previous) {
      if (["orderId", "kind", "channel", "text", "recipient"].some(k => previous[k as keyof typeof previous] !== input[k as keyof typeof input]))
        throw fail("이미 다른 발송 확인에 사용된 요청 번호입니다.", 409);
      return previous;
    }
    const order = findOrder(state, input.orderId);
    if (!["ready", "delivered"].includes(order.status) || order.archivedAt || order.inspectionErrorAt) throw fail("현재 출고 안내를 기록할 수 없는 접수 상태입니다.", 409);
    const customer = state.customers.find(c => c.id === order.customerId);
    if (![order.customerPhone, customer?.phone].some(p => p && digits(p) === digits(input.recipient))) throw fail("고객 수신 번호가 일치하지 않습니다.", 409);
    const record = { id: randomUUID(), requestId: input.requestId, orderId: order.id, kind: input.kind,
      channel: input.channel, text: input.text, recipient: input.recipient, at: new Date().toISOString() };
    history.unshift(record);
    return record;
  });
}

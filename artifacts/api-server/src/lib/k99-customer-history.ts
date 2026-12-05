import { createHash, randomUUID } from "node:crypto";
import { importDate, importPhone } from "@workspace/k99-core/import-values";
import type { CustomerImportInput, CustomerProfileInput } from "@workspace/api-zod";
import { transaction } from "./k99-store";
import { fail, type Customer, type Order } from "./k99-types";
import { customerCommonNote } from "./k99-customer-notes";

type CleanProfile = Pick<Customer, "name" | "phone" | "address" | "note">;
const hashOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const digits = (value: string) => { try { return importPhone(value); } catch { return value.replace(/\D/g, ""); } };
const fingerprint = (c: CleanProfile) => JSON.stringify([c.name, c.phone, c.address ?? "", c.note ?? ""]);

/** 과거 이력은 접수 카드로 보존하되 신규 수납·정액권·기존 매출로 전기하지 않는다. */
export function importCustomerHistory(input: CustomerImportInput, cleanProfile: (row: CustomerProfileInput) => CleanProfile) {
  const hash = hashOf([input.updateExisting === true, input.rows]);
  return transaction(state => {
    const done = state.customerImports?.find(r => r.requestId === input.requestId);
    if (done) {
      if (done.hash !== hash) throw fail("다른 파일에 사용된 요청 번호입니다.", 409);
      return done.result;
    }
    const result = { created: 0, updated: 0, unchanged: 0, ordersCreated: 0, ordersSkipped: 0 };
    const resolved = new Map<string, Customer>();
    const profiles = new Map<string, string>();
    const groups = new Map<string, { customer: Customer; history: NonNullable<(typeof input.rows)[number]["history"]>; rows: NonNullable<(typeof input.rows)[number]["history"]>[]; createdAt: string; readyAt?: string; deliveredAt?: string }>();
    for (const row of input.rows) {
      const clean = cleanProfile({ ...row, phone: importPhone(row.phone) });
      const phone = digits(clean.phone);
      if (profiles.has(phone) && profiles.get(phone) !== fingerprint(clean)) throw fail("같은 전화번호의 이름·주소·특이사항이 서로 다릅니다. 원본 행을 확인하세요.", 409);
      profiles.set(phone, fingerprint(clean));
      let customer = resolved.get(phone);
      if (!customer) {
        const matches = state.customers.filter(c => digits(c.phone) === phone);
        if (matches.length > 1) throw fail("기존 명부에 중복 전화번호가 있어 자동 연결할 수 없습니다.", 409);
        customer = matches[0];
        if (customer) {
          if (input.updateExisting) {
            const visible = { ...customer, note: customerCommonNote(customer, state.orders) };
            if (row.expectedId !== customer.id || row.expectedProfile !== fingerprint(visible)) throw fail("미리보기 이후 고객 정보가 변경되었습니다. 다시 미리보기 하세요.", 409);
            const merged = { ...clean, address: clean.address || customer.address, note: clean.note || visible.note };
            if (fingerprint(merged) !== fingerprint(visible)) { Object.assign(customer, merged, { commonNoteManaged: true }); result.updated++; }
            else result.unchanged++;
          } else {
            if (clean.name !== customer.name) throw fail("같은 전화번호의 기존 고객 이름이 다릅니다. 명부를 확인하거나 갱신을 명시적으로 선택하세요.", 409);
            result.unchanged++;
          }
        } else {
          if (row.expectedId) throw fail("미리보기 이후 고객 명부가 변경되었습니다.", 409);
          customer = { id: randomUUID(), ...clean, balance: 0, visits: 0, lastVisit: "", voucherHistoryComplete: false };
          state.customers.push(customer); result.created++;
        }
        resolved.set(phone, customer);
      }
      const h = row.history;
      if (!h) continue;
      const created = importDate(h.createdAt), ready = importDate(h.readyAt), delivered = importDate(h.deliveredAt);
      if (!created && !ready && !delivered) throw fail("접수일·방문일·완성일 중 날짜를 입력한 뒤 반영하세요.");
      const status = h.status ?? "ready";
      if (!created && !ready && status !== "delivered") throw fail("완성 대기·접수 이력은 접수일·방문일·완성일을 입력한 뒤 반영하세요.");
      if (status === "delivered" && !delivered) throw fail("출고 완료 이력에는 출고일이 필요합니다. 날짜를 임의로 추정하지 않습니다.");
      if (created && ready && ready < created || ready && delivered && delivered < ready || created && delivered && delivered < created) throw fail("접수일·완성일·출고일의 순서를 확인하세요.");
      const createdAt = created ?? ready ?? delivered!;
      const normalized = { reference: h.reference?.trim() || "", status, sourceStatus: h.sourceStatus ?? "", createdAt: created, readyAt: ready, deliveredAt: delivered,
        itemName: h.itemName?.trim() || "", quantity: h.quantity ?? 1, unitPrice: h.unitPrice, amount: h.amount, orderTotal: h.orderTotal, paymentMethod: h.paymentMethod, visits: h.visits, visitHistory: h.visitHistory?.trim() || "" };
      const key = hashOf([phone, h.reference?.trim() || createdAt]);
      const group = groups.get(key);
      if (group) {
        if (group.createdAt !== createdAt || group.readyAt !== ready || group.deliveredAt !== delivered || (group.history.status ?? "ready") !== status || group.history.paymentMethod !== h.paymentMethod)
          throw fail("같은 접수번호·날짜의 상태 또는 결제 정보가 다릅니다. 서로 다른 접수라면 접수번호를 구분하세요.");
        group.rows.push(normalized);
      } else groups.set(key, { customer, history: normalized, rows: [normalized], createdAt, readyAt: ready, deliveredAt: delivered });
    }
    for (const [key, group] of groups) {
      const rows = [...group.rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      if (rows.length > 200) throw fail("한 접수의 품목은 200행 이내로 나누세요.");
      const contentHash = hashOf(rows);
      const previous = state.orders.find(o => o.historyImport?.key === key);
      if (previous) {
        if (previous.customerId !== group.customer.id) throw fail("기존 이력의 고객 연결이 달라졌습니다. 고객 명부를 확인한 뒤 다시 가져오세요.", 409);
        if (previous.historyImport!.fingerprint !== contentHash) throw fail("이미 가져온 접수의 내용이 달라 덮어쓰지 않았습니다. 기존 카드와 원본 접수번호를 확인하세요.", 409);
        result.ordersSkipped++; continue;
      }
      const totals = [...new Set(rows.flatMap(r => r.orderTotal === undefined ? [] : [r.orderTotal]))];
      if (totals.length > 1) throw fail("같은 접수의 총금액이 서로 다릅니다.");
      const items = rows.map(r => {
        const quantity = r.quantity ?? 1;
        const price = r.unitPrice ?? (r.amount === undefined ? 0 : r.amount / quantity);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 200 || !Number.isSafeInteger(price) || price < 0 || price > 10000000
          || r.amount !== undefined && r.amount !== price * quantity) throw fail("품목의 수량·단가·품목금액이 일치하는지 확인하세요.");
        return { id: randomUUID(), name: r.itemName?.trim() || "품목 미기재", quantity, price, category: "엑셀 이력", note: r.itemName?.trim() ? "" : "원본에 품목명 없음", material: "", color: "", amountClass: "general" as const };
      });
      const subtotal = items.reduce((n, i) => n + i.price * i.quantity, 0), total = totals[0] ?? subtotal;
      if (!Number.isSafeInteger(total) || total < 0 || total > 100000000 || subtotal > 100000000) throw fail("접수 금액은 0~1억 원의 정수로 확인하세요.");
      const sourceVisits = rows.flatMap(r => r.visits === undefined ? [] : [r.visits]);
      const visits = sourceVisits.length ? Math.max(...sourceVisits) : undefined;
      const visitNotes = [...new Set(rows.map(r => r.visitHistory).filter(Boolean))].join("\n");
      const h = group.history;
      // 자동 미출고 가져오기도 기존 일반 접수를 복제하거나 출고 상태를 되돌리지 않는다.
      if (h.sourceStatus === "미출고(미수거)") {
        const itemKey = (list: { name: string; quantity: number; price: number }[]) =>
          JSON.stringify(list.map(i => [i.name.trim().normalize("NFC"), i.quantity, i.price]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
        const day = (value: string) => {
          const time = new Date(value).getTime();
          return Number.isFinite(time) ? new Date(time + 9 * 3600000).toISOString().slice(0, 10) : "";
        };
        const existing = state.orders.filter(o => !o.historyImport && o.customerId === group.customer.id
          && (h.reference ? o.number === h.reference : day(o.createdAt) === day(group.createdAt)
            && o.total === total && itemKey(o.items) === itemKey(items)));
        if (existing.length > 1) throw fail("기존 일반 접수 중 같은 날짜·품목·금액 후보가 여러 개여서 카드만 보류했습니다. 접수번호를 확인하세요.", 409);
        if (existing.length === 1) { result.ordersSkipped++; continue; }
      }
      if (h.reference && state.orders.some(o => !o.historyImport && o.number === h.reference))
        throw fail("원본 접수번호가 기존 일반 접수와 겹칩니다. 이력을 중복 생성하거나 기존 접수를 덮어쓰지 않았습니다.", 409);
      const order: Order = {
        id: randomUUID(), number: h.reference?.trim() || `엑셀-${key.slice(0, 16)}`,
        customerId: group.customer.id, customerName: group.customer.name, customerPhone: group.customer.phone,
        items, status: h.status ?? "ready", paymentMethod: h.paymentMethod ?? "unpaid", total, subtotal,
        discountAmount: Math.max(0, subtotal - total), createdAt: group.createdAt,
        readyAt: h.sourceStatus === "미출고(미수거)" ? group.readyAt
          : (h.status ?? "ready") === "ready" || h.status === "delivered" ? group.readyAt ?? group.createdAt : group.readyAt,
        deliveredAt: group.deliveredAt, photos: [], voucherCharged: 0,
        note: `엑셀 과거 이력 · 조회용·정산 제외${h.sourceStatus ? ` · 원본 상태: ${h.sourceStatus}` : ""}${h.itemName ? "" : " · 품목명 미기재"}${rows.some(r => r.unitPrice === undefined && r.amount === undefined) ? " · 품목금액 미기재 행은 0원으로 표시(정산 제외)" : ""}${!h.createdAt ? " · 원접수일 미기재" : ""}${total !== subtotal ? ` · 원본 총액과 품목합계 차이 ${total - subtotal}원` : ""}`,
        historyImport: { key, fingerprint: contentHash, paymentKnown: !!h.paymentMethod, visits, receiptDateKnown: !!h.createdAt },
      };
      if (visitNotes) order.note += `\n원본 방문 이력: ${visitNotes}`;
      state.orders.unshift(order); result.ordersCreated++;
      // 기존 일반 접수의 방문 집계는 유지하고, 이력 전용 명부에 원본 방문수를 연결한다.
      if (!state.orders.some(o => o.id !== order.id && o.customerId === group.customer.id && !o.historyImport)) {
        group.customer.visits = Math.max(group.customer.visits, visits ?? 0, state.orders.filter(o => o.customerId === group.customer.id && !!o.historyImport).length);
        if (!group.customer.lastVisit || group.customer.lastVisit < group.createdAt) group.customer.lastVisit = group.createdAt;
      }
    }
    (state.customerImports ??= []).push({ requestId: input.requestId, hash, result });
    return result;
  });
}

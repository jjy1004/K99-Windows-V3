import { importDate } from "@workspace/k99-core/import-values";
import type { CustomerReceiptImportInput } from "@workspace/api-client-react";
import { normalizeImportHeader } from "./customer-import-columns";

export const HISTORY_COLUMN_ALIASES = {
  reference: ["접수번호", "접수번호원본", "원접수번호", "거래번호"],
  status: ["상태", "진행상태", "세탁상태", "출고상태", "구분"],
  createdAt: ["접수일", "접수일자", "접수날짜", "방문일", "방문일자", "방문날짜", "최근접수일", "최근방문일", "최종접수일", "최종방문일"],
  readyAt: ["완성일", "완성일자", "완료일", "완료일자", "세탁완료일", "세탁완료일자"],
  deliveredAt: ["출고일", "출고일자", "수령일"],
  itemName: ["품목", "품목명", "세탁물", "세탁물명"],
  quantity: ["수량", "점수", "벌수"],
  unitPrice: ["단가", "품목단가"],
  amount: ["금액", "품목금액", "품목합계", "세탁비"],
  orderTotal: ["접수총액", "총금액", "총합계", "합계금액"],
  paymentMethod: ["결제", "결제방법", "결제수단", "결제구분", "결제상태"],
  visits: ["방문수", "방문횟수", "이용횟수", "세탁건수", "누적세탁건수", "이용건수"],
  visitHistory: ["방문이력", "방문내역", "이용이력", "이력", "방문메모"],
};
const aliases = HISTORY_COLUMN_ALIASES;
const compact = normalizeImportHeader;
export type HistoryColumnKey = keyof typeof aliases;
export const HISTORY_HEADERS = ["접수번호", "상태", "접수일", "완성일", "출고일", "품목", "수량", "단가", "품목금액", "접수총액", "결제방법", "방문수", "방문이력"];
export function hasHistoryColumns(header: string[]) {
  return Object.entries(aliases).some(([key, names]) => !["reference", "status", "paymentMethod", "quantity"].includes(key) && header.some(h => names.includes(compact(h))));
}
export function historyFromRow(header: string[], row: string[], date1904 = false, mapping?: Partial<Record<HistoryColumnKey, number>>, requireComplete = false): CustomerReceiptImportInput {
  const value = (key: keyof typeof aliases) => {
    const indices = mapping && Object.hasOwn(mapping, key) ? [mapping[key] ?? -1] : header.flatMap((h, i) => aliases[key].includes(compact(h)) ? [i] : []);
    if (indices.length > 1) throw Error(`${aliases[key][0]}에 대응하는 열이 여러 개입니다. 하나만 남겨 주세요.`);
    const text = row[indices[0] ?? -1]?.trim() ?? "";
    const limit = key === "visitHistory" ? 2000 : key === "itemName" ? 80 : key === "reference" || key === "status" ? 100 : undefined;
    if (limit && text.length > limit) throw Error(`${aliases[key][0]}은 ${limit}자 이내로 입력하세요.`);
    return text;
  };
  const number = (key: "quantity" | "unitPrice" | "amount" | "orderTotal" | "visits") => {
    const raw = value(key);
    if (!raw) return undefined;
    const n = Number(raw.replace(/[,₩원\s]/g, ""));
    if (!Number.isFinite(n)) throw Error(key === "quantity" || key === "visits"
      ? `${aliases[key][0]}은 단위를 빼고 숫자로 입력하세요. 예: 3벌·3개·3회 → 3. 원본 행은 반영하지 않았습니다.`
      : `${aliases[key][0]}은 숫자로 입력하세요. 쉼표·원·₩ 표시는 지원하지만 만·만원 등은 자동 환산하지 않습니다. 예: 1만원 → 10000.`);
    if (!Number.isSafeInteger(n) || n < (key === "quantity" ? 1 : 0) || n > (key === "quantity" ? 200 : key === "visits" ? 1000000 : key === "unitPrice" ? 10000000 : 100000000))
      throw Error(`${aliases[key][0]}은 지원 범위의 0 이상 정수로 확인하세요.`);
    return n;
  };
  const createdAt = importDate(value("createdAt"), date1904), readyAt = importDate(value("readyAt"), date1904), deliveredAt = importDate(value("deliveredAt"), date1904);
  if (!createdAt && !readyAt && !deliveredAt) throw Error("접수일·방문일·완성일을 입력한 뒤 반영하세요. 날짜 없는 이력은 등록하지 않습니다.");
  const sourceStatus = value("status") || (requireComplete ? "확인 불가" : ""), state = compact(sourceStatus);
  const status: CustomerReceiptImportInput["status"] =
    ["가접수", "draft"].includes(state) ? "draft" :
    ["세탁전", "접수", "검수", "검수대기", "세탁검수", "세탁·검수", "접수완료", "received"].includes(state) ? "received" :
    ["세탁중", "세탁", "washing"].includes(state) ? "washing" :
    ["출고", "출고완료", "수령완료", "delivered"].includes(state) ? "delivered" : "ready";
  if (!createdAt && !readyAt && status !== "delivered") throw Error("완성 대기·접수 이력은 접수일·방문일·완성일을 입력하세요.");
  if (status === "delivered" && !deliveredAt) throw Error("출고 완료 이력에는 출고일을 입력하세요.");
  if (createdAt && readyAt && readyAt < createdAt || readyAt && deliveredAt && deliveredAt < readyAt || createdAt && deliveredAt && deliveredAt < createdAt) throw Error("접수일·완성일·출고일 순서를 확인하세요.");
  const sourceQuantity = number("quantity"), unitPrice = number("unitPrice"), amount = number("amount");
  if (requireComplete && (!value("itemName") || sourceQuantity === undefined || unitPrice === undefined && amount === undefined))
    throw Error("품목·수량·금액 확인 불가: 명부는 등록하고 이력은 보류합니다. 0원·1점으로 임의 확정하지 않습니다.");
  const quantity = sourceQuantity ?? 1;
  if (unitPrice !== undefined && amount !== undefined && unitPrice * quantity !== amount || unitPrice === undefined && amount !== undefined && !Number.isInteger(amount / quantity))
    throw Error("수량·단가·품목금액이 일치하지 않습니다. 할인 후 총액은 접수총액 열에 입력하세요.");
  const pay = compact(value("paymentMethod"));
  const methods: Record<string, NonNullable<CustomerReceiptImportInput["paymentMethod"]>> = { 카드: "card", 현금: "cash", 계좌이체: "transfer", 이체: "transfer", 정액권: "voucher", 미수: "unpaid", 후불: "unpaid", 미결제: "unpaid", card: "card", cash: "cash", transfer: "transfer", voucher: "voucher", unpaid: "unpaid" };
  if (pay && !methods[pay] && !requireComplete) throw Error("결제방법이 불명확합니다. 카드·현금·계좌이체·정액권·미수 또는 빈칸으로 확인하세요.");
  return { reference: value("reference"), sourceStatus, status, createdAt, readyAt, deliveredAt, itemName: value("itemName"), quantity, unitPrice, amount, orderTotal: number("orderTotal"), paymentMethod: methods[pay], visits: number("visits"), visitHistory: value("visitHistory") };
}

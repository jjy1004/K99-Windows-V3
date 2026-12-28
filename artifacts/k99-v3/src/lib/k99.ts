import type { Customer, Order, StoreSettings, LaundryItem } from "@workspace/api-client-react";
import { renderTagHtml } from "@workspace/k99-core/tags";
import { koreanSystemMessage } from "./korean-system-message";
import { DEFAULT_MESSAGES, messageTitle, messageValues, renderMessage } from "@workspace/k99-core/policies";

export const won = (n: number) => `${Math.round(n || 0).toLocaleString("ko-KR")}원`;

export const STATUS_LABEL: Record<string, string> = {
  draft: "가접수",
  received: "접수",
  washing: "세탁중",
  ready: "완성",
  delivered: "출고",
};
export const STATUS_TONE: Record<string, string> = {
  draft: "bg-[hsl(38_60%_88%)] text-[hsl(30_60%_28%)]",
  received: "bg-[hsl(224_40%_90%)] text-[hsl(224_44%_26%)]",
  washing: "bg-[hsl(190_35%_88%)] text-[hsl(190_50%_24%)]",
  ready: "bg-[hsl(160_32%_86%)] text-[hsl(165_45%_22%)]",
  delivered: "bg-muted text-muted-foreground",
};
export const PAY_LABEL: Record<string, string> = {
  card: "카드",
  cash: "현금",
  transfer: "계좌이체",
  voucher: "정액권",
  unpaid: "미수",
};

export const MATERIALS = ["면", "울", "캐시미어", "실크", "린넨", "폴리에스터", "나일론", "가죽", "스웨이드", "다운", "니트", "데님", "합성피혁", "메쉬", "기타"];
export const COLORS: { name: string; hex: string }[] = [
  { name: "흰색", hex: "#fbfaf6" },
  { name: "아이보리", hex: "#efe7d3" },
  { name: "베이지", hex: "#d6c3a0" },
  { name: "회색", hex: "#9a9b9d" },
  { name: "검정", hex: "#1f1f22" },
  { name: "남색", hex: "#1f2c4f" },
  { name: "파랑", hex: "#3c64a8" },
  { name: "하늘", hex: "#9cc3e0" },
  { name: "초록", hex: "#3f6b4e" },
  { name: "카키", hex: "#76704a" },
  { name: "빨강", hex: "#a8322f" },
  { name: "분홍", hex: "#e4a9b3" },
  { name: "노랑", hex: "#e2c044" },
  { name: "갈색", hex: "#6b4a32" },
  { name: "다색", hex: "linear-gradient(135deg,#a8322f,#e2c044,#3c64a8)" },
];

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `i-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const fmtDate = (s?: string) => {
  if (!s) return "-";
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
export const isToday = (s?: string) => {
  if (!s) return false;
  const d = new Date(s);
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
};
export const last4 = (p: string) => p.replace(/\D/g, "").slice(-4);
export const fmtPhone = (p: string) => {
  const d = p.replace(/\D/g, "");
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return p;
};

export function errMsg(e: unknown) {
  if (e instanceof Error) {
    return koreanSystemMessage(e.message);
  }
  return "알 수 없는 오류가 발생했습니다.";
}

export function download(filename: string, content: BlobPart, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** 수식 주입 방어 + 따옴표 이스케이프 */
export function csvCell(v: unknown) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
export function downloadCsv(filename: string, header: string[], rows: unknown[][]) {
  const body = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  download(filename, "\uFEFF" + body, "text/csv;charset=utf-8");
}

export async function downloadCustomerHistory(customers: Customer[], orders: Order[]) {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  book.creator = "K99 스마트 접수 V3";
  book.created = new Date();
  const customerSheet = book.addWorksheet("고객 목록");
  customerSheet.addRow(["고객명", "전화번호", "방문 횟수", "정액권 잔액", "최근 방문", "고객 메모"]);
  for (const c of customers) customerSheet.addRow([c.name, c.phone, c.visits, c.balance, c.lastVisit, c.note]);
  const historySheet = book.addWorksheet("고객 접수 이력");
  historySheet.addRow(["고객명", "전화번호", "접수번호", "접수 일시", "상태", "결제 구분", "품목", "수량", "단가", "품목 금액", "소재", "색상", "품목 특이사항", "접수 메모", "사진 수"]);
  for (const o of orders) for (const item of o.items) {
    historySheet.addRow([o.customerName, o.customerPhone, o.number, o.createdAt,
      STATUS_LABEL[o.status], PAY_LABEL[o.paymentMethod], item.name, item.quantity, item.price,
      item.quantity * item.price, item.material, item.color, item.note, o.note,
      o.photos.filter(p => p.itemId === item.id).length]);
  }
  for (const sheet of [customerSheet, historySheet]) {
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rowCount, column: sheet.columnCount } };
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF223350" } };
    sheet.columns.forEach(column => { column.width = 21; });
  }
  customerSheet.getColumn(4).numFmt = '#,##0"원"';
  historySheet.getColumn(9).numFmt = '#,##0"원"';
  historySheet.getColumn(10).numFmt = '#,##0"원"';
  // ExcelJS treats strings as strings; no user cell is constructed as a formula.
  const buffer = await book.xlsx.writeBuffer();
  download(`고객이력_${new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date())}.xlsx`,
    new Uint8Array(buffer), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

export function downloadVcard(c: Customer, storeName: string) {
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");
  const v = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${esc(c.name)}`,
    `N:${esc(c.name)};;;;`,
    `TEL;TYPE=CELL:${c.phone}`,
    `NOTE:${esc(`${storeName} 고객${c.note ? ` · ${c.note}` : ""}`)}`,
    "END:VCARD",
  ].join("\r\n");
  download(`${c.name}_연락처.vcf`, v, "text/vcard;charset=utf-8");
}

export function safeHttps(url?: string) {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

const h = (s: string) => s.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]!);

export const CARD_TITLE = { receipt: "접수증", estimate: "세탁비 견적 안내" } as const;
export type CardKind = keyof typeof CARD_TITLE;
export const ESTIMATE_NOTICE = "예상 견적이며 검품·소재 확인 후 변동될 수 있습니다.";

/** 접수증과 수거 견적 안내가 함께 쓰는 카드. 종류에 따라 제목·안내 문구가 달라지고, 견적에는 접수번호·상태·결제를 싣지 않는다. */
export function receiptHtml(o: {
  number: string;
  customerName: string;
  customerPhone: string;
  items: LaundryItem[];
  total: number;
  subtotal?: number;
  discountAmount?: number;
  discountRate?: number;
  paymentMethod: string;
  status: string;
  createdAt: string;
  note: string;
}, settings: StoreSettings, unsaved = false, kind: CardKind = "receipt") {
  const estimate = kind === "estimate";
  const rows = o.items
    .map(
      (i, n) =>
        `<tr><td>${n + 1}</td><td>${h(i.name)}<div class="sub">${h([i.category, i.material, i.color].filter(Boolean).join(" · "))}${i.note ? `<br>특이: ${h(i.note)}` : ""}</div></td><td class="r">${i.quantity}</td><td class="r">${(i.price * i.quantity).toLocaleString("ko-KR")}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${CARD_TITLE[kind]} ${h(estimate ? o.customerName : o.number)}</title>
<style>body{font-family:'IBM Plex Sans KR','Apple SD Gothic Neo',sans-serif;background:#efebe3;margin:0;padding:24px;color:#1c2333}
.p{max-width:360px;margin:auto;background:#fcfbf7;padding:24px 22px;border:1px solid #d9d2c3}
h1{font-size:18px;margin:0}h2{font-size:24px;text-align:center;margin:0 0 14px;padding-bottom:10px;border-bottom:3px solid #1c2a4a}.m{font-size:12px;color:#666}.no{font-family:monospace;font-size:20px;letter-spacing:.05em;margin:12px 0;border-top:1px dashed #999;border-bottom:1px dashed #999;padding:8px 0;text-align:center}
table{width:100%;border-collapse:collapse;font-size:12px}td{padding:6px 2px;border-bottom:1px solid #eee;vertical-align:top}.r{text-align:right;font-family:monospace}.sub{color:#777;font-size:11px}
.t{display:flex;justify-content:space-between;font-weight:700;font-size:15px;margin-top:10px}.warn{background:#f6e7c8;padding:6px 8px;font-size:11px;margin-bottom:10px}
.bar{max-width:360px;margin:0 auto 12px;text-align:right}button{font:inherit;font-size:12px;padding:6px 12px;border:1px solid #1c2a4a;background:#1c2a4a;color:#fff;border-radius:4px;cursor:pointer}
@media print{body{background:#fff;padding:0}.bar{display:none}.p{border:0}}</style></head><body>
<div class="bar"><button onclick="window.print()">인쇄 대화상자 열기</button></div>
<div class="p">${unsaved ? '<div class="warn">저장 전 미리보기입니다. 장부에 기록되지 않았습니다.</div>' : ""}
<h2>${CARD_TITLE[kind]}</h2>
<h1>${h(settings.storeName)}</h1><div class="m">${h(settings.phone || "")} · K99 스마트 접수 V3</div>
${estimate ? "" : `<div class="no">${h(o.number)}</div>\n`}<div class="m">고객 ${h(o.customerName)} (${h(o.customerPhone)})<br>일시 ${h(fmtDate(o.createdAt))}${estimate ? "" : ` · 상태 ${h(STATUS_LABEL[o.status] ?? "상태 확인 필요")}`}</div>
<table style="margin-top:10px"><tr><td>#</td><td>품목</td><td class="r">수량</td><td class="r">금액</td></tr>${rows}</table>
${o.discountAmount ? `<div class="m">할인 전 ${(o.subtotal ?? o.total + o.discountAmount).toLocaleString("ko-KR")}원 · 정책 할인${o.discountRate !== undefined ? ` ${o.discountRate}%` : ""} −${o.discountAmount.toLocaleString("ko-KR")}원</div>` : ""}
<div class="t"><span>합계</span><span class="r">${o.total.toLocaleString("ko-KR")}원</span></div>
${estimate ? "" : `<div class="m" style="margin-top:4px">결제 ${h(PAY_LABEL[o.paymentMethod] ?? "결제 방식 확인 필요")}</div>`}
${o.note ? `<div class="m" style="margin-top:8px">메모: ${h(o.note)}</div>` : ""}
<div class="m" style="margin-top:14px;text-align:center">${estimate ? ESTIMATE_NOTICE : "세탁물은 완성 후 보관 기간 안에 찾아가 주세요."}</div></div></body></html>`;
}

export function openHtml(html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const w = window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return !!w;
}

export function messageTemplates(name: string, store: string, phone: string, number?: string, settings?: StoreSettings, amount?: number) {
  return (Object.keys(DEFAULT_MESSAGES) as (keyof typeof DEFAULT_MESSAGES)[]).map(key => ({
    key, label: messageTitle(settings, key),
    ...renderMessage(settings?.messages?.[key] ?? DEFAULT_MESSAGES[key],
      messageValues({ ...settings, storeName: settings?.storeName ?? store, phone: settings?.phone ?? phone }, { name, number, amount })),
  }));
}

export function fileToDataUrl(f: File) {
  return new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("파일을 읽지 못했습니다."));
    r.readAsDataURL(f);
  });
}

export type Draft = Pick<Order, "id">;

/** 30mm 세탁 태그 문서 (화면/인쇄용 HTML · 장비 출력 아님) */
export function tagHtml(o: { number: string; customerName: string; customerPhone: string; items: LaundryItem[]; createdAt: string }, settings: StoreSettings) {
  return renderTagHtml(o, settings);
}

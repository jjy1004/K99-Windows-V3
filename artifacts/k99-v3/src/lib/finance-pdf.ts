import type { FinanceAnalysis, FinanceFilterInput, FinanceItemBreakdown, FinanceReport, FinanceVipCustomer } from "@workspace/api-client-react";
import type { jsPDF } from "jspdf";
import fontUrl from "../../../../docs/manuals/fonts/Regular.ttf?url";
import fontLicense from "../../../../docs/manuals/fonts/OFL.txt?raw";
import { financeModeLabel, formatFinancePeriod, weekRangeOfDay } from "./finance-period";
import { STATUS_LABEL } from "./k99";

export type FinancePdfScope = "all" | "sales" | "popular" | "vip" | "revisit";
const titles: Record<FinancePdfScope, string> = { all: "전체 정산·매출 분석", sales: "매출·단가", popular: "인기 품목", vip: "VIP 1~10위", revisit: "재방문·관리" };
const sections: Record<FinancePdfScope, string[]> = {
  all: [], sales: ["summary", "comparison", "unit-price"], popular: ["popular-top", "popular-change"],
  vip: ["vip-rank", "vip-items", "vip-change"], revisit: ["revisit-summary", "revisit-change"],
};
const detailTitles: Record<string, string> = { summary: "핵심 요약", comparison: "기간 비교", "unit-price": "점당·고객당 세탁비",
  "popular-top": "인기 품목 상위 5종", "popular-change": "인기 품목 기간 변화", "vip-rank": "고객 순위",
  "vip-items": "고객별 품목 구성", "vip-change": "기여도 변동", "revisit-summary": "이용 현황", "revisit-change": "재방문 비교" };
const n = (value: number) => new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 }).format(value);
const value = (v: number | null | undefined, unit = "") => v === null || v === undefined || !Number.isFinite(v) ? "계산 불가" : `${n(v)}${unit}`;
const money = (v: number | null | undefined) => value(v, "원");
const signed = (v: number | null | undefined, unit = "") => v === null || v === undefined ? "계산 불가" : `${v > 0 ? "+" : ""}${value(v, unit)}`;
const itemName = (i: FinanceItemBreakdown) => `${i.name} · ${i.category}${i.amountClass === "premium" ? " · 명품" : ""}`;
let fontPromise: Promise<string> | undefined;
async function loadFont() {
  if (!fontPromise) fontPromise = (async () => {
    const response = await fetch(fontUrl);
    if (!response.ok) throw new Error("PDF 한글 글꼴을 불러오지 못했습니다. 프로그램 연결을 확인한 뒤 다시 시도해 주세요.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(binary);
  })().catch(e => { fontPromise = undefined; throw e; });
  return fontPromise;
}

/** 벡터 글자·도형과 포함된 한글 글꼴을 사용한다. 고객 암호·연락처·사진 파일은 읽거나 내보내지 않는다. */
class ReportWriter {
  y = 26;
  readonly width = 269;
  constructor(readonly doc: jsPDF, readonly heading: string) { this.header(); }
  header() {
    this.doc.setFont("K99Korean"); this.doc.setTextColor(29, 35, 64); this.doc.setFontSize(17);
    this.doc.text(this.heading, 14, 15); this.doc.setDrawColor(175, 183, 190); this.doc.line(14, 19, 283, 19);
  }
  room(height: number) { if (this.y + height > 192) { this.doc.addPage(); this.y = 28; this.header(); } }
  text(text: string, size = 12) {
    this.doc.setFontSize(size);
    const lines = this.doc.splitTextToSize(text, this.width) as string[];
    for (const line of lines) { this.room(6); this.doc.setFontSize(size); this.doc.text(line, 14, this.y); this.y += 6; }
    this.y += 2;
  }
  title(text: string) { this.room(18); this.y += 4; this.text(text, 16); }
  table(headers: string[], rows: string[][], widths?: number[]) {
    const cols = widths ?? headers.map(() => this.width / headers.length);
    const paintRow = (cells: string[], header: boolean) => {
      this.doc.setFontSize(12);
      const lines = cells.map((cell, i) => this.doc.splitTextToSize(cell, cols[i]! - 5) as string[]);
      const maxLines = Math.max(...lines.map(l => l.length), 1);
      let offset = 0;
      while (offset < maxLines) {
        if (this.y + 10.5 > 192) {
          this.doc.addPage(); this.y = 28; this.header();
          if (!header) paintRow(headers, true);
        }
        const count = Math.min(maxLines - offset, Math.max(1, Math.floor((192 - this.y - 5) / 5.5)));
        const height = count * 5.5 + 5;
        let x = 14;
        this.doc.setFontSize(12);
        if (header) { this.doc.setFillColor(233, 238, 242); this.doc.rect(14, this.y, this.width, height, "F"); }
        lines.forEach((cell, i) => {
          const part = cell.slice(offset, offset + count);
          if (part.length) this.doc.text(part, x + 2, this.y + 6);
          x += cols[i]!;
        });
        this.y += height; this.doc.setDrawColor(210, 215, 220); this.doc.line(14, this.y, 283, this.y);
        offset += count;
      }
    };
    paintRow(headers, true);
    if (!rows.length) paintRow(["선택 조건에 해당하는 자료가 없습니다.", ...headers.slice(1).map(() => "")], false);
    for (const row of rows) paintRow(row, false);
    this.y += 5;
  }
  bars(title: string, rows: { name: string; value: number | null }[], unit: string) {
    const available = rows.filter((r): r is { name: string; value: number } => r.value !== null && Number.isFinite(r.value));
    this.doc.setFontSize(11);
    const height = available.reduce((sum, r) => sum + Math.max(17, (this.doc.splitTextToSize(r.name, 87) as string[]).length * 5 + 3), 16);
    this.room(Math.min(164, height));
    this.title(`${title} (${unit})`);
    if (!available.length) { this.text("그래프로 표시할 값이 없습니다."); return; }
    const lo = Math.min(0, ...available.map(r => r.value)), hi = Math.max(0, ...available.map(r => r.value));
    const scale = (v: number) => 107 + (hi === lo ? 0 : (v - lo) / (hi - lo) * 125);
    for (const [i, row] of available.entries()) {
      this.doc.setFontSize(11);
      const name = this.doc.splitTextToSize(row.name, 87) as string[];
      const height = Math.max(17, name.length * 5 + 3);
      this.room(height);
      this.doc.setFontSize(11);
      this.doc.text(name, 14, this.y + 4);
      this.doc.setDrawColor(130, 140, 150); this.doc.line(scale(0), this.y, scale(0), this.y + 10);
      if (i === 0) this.doc.setFillColor(34, 112, 94); else this.doc.setFillColor(69, 116, 153);
      this.doc.rect(Math.min(scale(0), scale(row.value)), this.y + 1, Math.abs(scale(row.value) - scale(0)), 8, "F");
      this.doc.text(value(row.value, unit), 238, this.y + 7); this.y += height;
    }
    const missing = rows.filter(r => r.value === null).map(r => r.name);
    if (missing.length) this.text(`계산 불가: ${missing.join(", ")}`);
  }
  finish() {
    const pages = this.doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      this.doc.setPage(page); this.doc.setFontSize(10); this.doc.setTextColor(90, 100, 110);
      this.doc.text(`${page} / ${pages}쪽 · 확정 접수 금액 기준 / 실제 수납액 아님`, 14, 202);
    }
    return new Uint8Array(this.doc.output("arraybuffer"));
  }
}

function comparison(w: ReportWriter, a: FinanceAnalysis, keys: string[]) {
  for (const c of a.comparisons) {
    w.title(`${c.label} 비교 · ${c.period}`);
    const changes = c.changes.filter(m => keys.includes(m.key));
    w.table(["지표", "선택 기간", `${c.label} 값`, "증감 · 증감률"], changes.map(m => [
      m.label, value(m.current, m.unit === "%p" ? "%" : m.unit), value(m.previous, m.unit === "%p" ? "%" : m.unit),
      `${signed(m.amount, m.unit)} / ${signed(m.percent, "%")}`,
    ]), [77, 54, 54, 84]);
  }
}
function metricBars(w: ReportWriter, a: FinanceAnalysis, key: keyof FinanceAnalysis["current"], label: string, unit: string, period: string) {
  w.bars(label, [{ name: `선택 기간 ${period}`, value: a.current[key] ?? null },
    ...a.comparisons.map(c => ({ name: `${c.label} ${c.period}`, value: c.metrics[key] ?? null }))], unit);
}
function customerTable(w: ReportWriter, rows: FinanceVipCustomer[]) {
  w.table(["순위 · 고객", "세탁 금액", "접수", "방문", "세탁물", "점당 가격", "기여도"], rows.map(c => [
    `${c.rank ?? "순위 없음"} · ${c.name}`, money(c.total), value(c.orderCount, "건"), value(c.visits, "회"), value(c.itemCount, "점"),
    money(c.averageItemPrice), value(c.share, "%"),
  ]), [64, 49, 25, 25, 25, 43, 38]);
}
function customerComparisons(w: ReportWriter, c: FinanceVipCustomer) {
  w.title(`${c.name} · 기간별 비교`);
  w.table(["기간", "세탁 금액", "접수", "방문", "세탁물", "점당 가격"],
    [["선택 기간", money(c.total), value(c.orderCount, "건"), value(c.visits, "회"), value(c.itemCount, "점"), money(c.averageItemPrice)],
      ...c.comparisons.map(p => [`${p.label} ${p.period}`, money(p.total), value(p.orderCount, "건"), value(p.visits, "회"), value(p.itemCount, "점"), money(p.averageItemPrice)])]);
  w.table(["비교 기준", "매출 증감", "증감률", "기여도 변화", "기여도 영향"],
    c.comparisons.map(p => [`${p.label} ${p.period}`, signed(p.amount, "원"), signed(p.percent, "%"),
      signed(p.shareChange, "%p"), signed(p.contributionImpact, "%p")]));
}

export async function createFinancePdf(data: FinanceReport, filter: FinanceFilterInput, scope: FinancePdfScope, detail?: string, customerId?: string): Promise<Uint8Array> {
  if (!data.analysis) throw new Error("연결된 서버가 분석 PDF 자료를 제공하지 않습니다. 다시 조회해 주세요.");
  if ((scope === "all" || scope === "popular" || scope === "vip") && !data.analysis.details)
    throw new Error("연결된 서버에 인기 품목·VIP 상세 분석이 없습니다. 프로그램을 업데이트한 뒤 다시 조회해 주세요.");
  if (detail && !sections[scope].includes(detail)) throw new Error("PDF 분석 항목을 다시 선택해 주세요.");
  if (customerId && (scope !== "vip" || detail !== "vip-items" || !data.analysis.details?.vipCustomers.some(c => c.customerId === customerId)))
    throw new Error("PDF에 담을 고객을 다시 선택해 주세요.");
  const [{ jsPDF: Pdf }, font] = await Promise.all([import("jspdf"), loadFont()]);
  const doc = new Pdf({ orientation: "landscape", unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
  doc.addFileToVFS("K99Korean.ttf", font); doc.addFont("K99Korean.ttf", "K99Korean", "normal"); doc.setFont("K99Korean");
  const periodLabel = formatFinancePeriod(filter.period, filter.mode);
  doc.setProperties({ title: `K99 ${titles[scope]} · ${periodLabel}`, author: "K99 스마트 접수 V3", subject: fontLicense });
  const w = new ReportWriter(doc, `K99 · ${titles[scope]} · ${periodLabel}`);
  const a = data.analysis, current = a.current, d = a.details;
  const include = (section: FinancePdfScope, id: string) => scope === "all" || (scope === section && (!detail || detail === id));
  if (detail) w.text(`세부 분석: ${detailTitles[detail]}`);
  w.text(`집계: ${financeModeLabel(filter.mode)} ${periodLabel} · 한국 날짜 기준`);
  w.text(`고객: ${filter.customer || "전체"} · 접수번호: ${filter.number || "전체"} · 상태: ${filter.status ? STATUS_LABEL[filter.status] : "전체"} · 접수 구분: ${filter.payment === "voucher" ? "정액권" : filter.payment === "unpaid" ? "미수" : "전체"}`);
  w.text("확정 접수 금액 분석입니다. 가접수·가져온 과거 접수는 제외하며 정액권 충전액·보너스는 세탁 매출에 더하지 않습니다.");
  if (!data.orders.length) w.text("선택 조건에 해당하는 확정 접수가 없습니다. 0인 값과 계산 불가인 값은 구분해 표시합니다.");
  if (include("sales", "summary")) {
    w.title("매출·단가 · 핵심 요약");
    w.table(["항목", "값", "항목", "값"], [
      ["총 세탁 금액", money(current.total), "이용 고객", value(current.customerCount, "명")],
      ["접수", value(current.orderCount, "건"), "세탁물", value(current.itemCount, "점")],
      ["점당 평균 세탁비", money(current.averageItemPrice), "고객당 세탁비", money(current.averageCustomerSpend)],
      ["재방문율", value(current.revisitRate, "%"), "평균 재방문 간격", value(current.averageRevisitDays, "일")],
      ["신규 고객", value(current.newCustomerCount, "명"), "재방문 고객", value(current.returningCustomerCount, "명")],
      ["내점 접수", money(current.walkInTotal), "수거·배달", money(current.deliveryTotal)],
      ["정액권 결제", money(current.voucherTotal), "그 외 결제", money(current.nonVoucherTotal)],
    ]);
    metricBars(w, a, "total", "총 세탁 금액 비교", "원", filter.period);
  }
  if (include("sales", "comparison")) {
    w.title(`${a.comparisons.map(c => c.label).join(" · ")} 비교`);
    comparison(w, a, ["total", "customerCount", "itemCount", "orderCount", "averageItemPrice", "averageCustomerSpend", "newCustomerCount", "returningCustomerCount", "revisitRate", "averageRevisitDays"]);
    metricBars(w, a, "itemCount", "세탁물 점수 비교", "점", filter.period);
    metricBars(w, a, "orderCount", "접수 건수 비교", "건", filter.period);
    metricBars(w, a, "customerCount", "이용 고객 비교", "명", filter.period);
  }
  if (include("sales", "unit-price")) {
    w.title("점당 · 고객당 평균 세탁비");
    w.text(`점당 평균 = 확정 금액 ÷ 세탁물 점수 / 고객당 평균 = 확정 금액 ÷ 중복을 뺀 이용 고객 수`);
    comparison(w, a, ["averageItemPrice", "averageCustomerSpend"]);
    metricBars(w, a, "averageItemPrice", "점당 평균 세탁비 비교", "원", filter.period);
    metricBars(w, a, "averageCustomerSpend", "고객당 평균 세탁비 비교", "원", filter.period);
  }
  if (include("popular", "popular-top") && d) {
    w.title("인기 품목 TOP 5 · 세탁물 점수순");
    w.table(["순위 · 품목", "세탁물", "배분 매출", "점당 가격"], d.popularItems.map(p => [
      `${p.rank} · ${itemName(p.item)}`, value(p.item.itemCount, "점"), money(p.item.revenue), money(p.item.averageItemPrice),
    ]), [118, 41, 55, 55]);
    w.bars("인기 품목 TOP 5", d.popularItems.map(p => ({ name: `${p.rank} · ${p.item.name}${p.item.amountClass === "premium" ? " · 명품" : ""}`, value: p.item.itemCount })), "점");
    w.bars("인기 품목 TOP 5 · 배분 매출", d.popularItems.map(p => ({ name: `${p.rank} · ${p.item.name}${p.item.amountClass === "premium" ? " · 명품" : ""}`, value: p.item.revenue })), "원");
  }
  if (include("popular", "popular-change") && d) {
    for (const p of d.popularItems) {
      w.title(`${p.rank}위 ${itemName(p.item)} · 기간 변화`);
      w.table(["기간", "세탁물", "배분 매출", "점당 가격", "점수 증감", "매출 증감"], [
        ["선택 기간", value(p.item.itemCount, "점"), money(p.item.revenue), money(p.item.averageItemPrice), "-", "-"],
        ...p.comparisons.map(c => [`${c.label} ${c.period}`, value(c.itemCount, "점"), money(c.revenue), money(c.averageItemPrice),
          `${signed(c.itemCountChange, "점")} / ${signed(c.itemCountPercent, "%")}`, `${signed(c.revenueChange, "원")} / ${signed(c.revenuePercent, "%")}`]),
      ], [49, 30, 45, 42, 48, 55]);
      w.bars(`${p.item.name} 점수 비교`, [{ name: "선택 기간", value: p.item.itemCount },
        ...p.comparisons.map(c => ({ name: `${c.label} ${c.period}`, value: c.itemCount }))], "점");
    }
    if (!d.popularItems.length) w.text("인기 품목 비교 자료가 없습니다.");
  }
  if (include("vip", "vip-rank") && d) {
    w.title("VIP 1~10위 · 기간 세탁 금액순"); customerTable(w, d.vipCustomers);
    w.bars("VIP 세탁 금액", d.vipCustomers.map(c => ({ name: `${c.rank}위 ${c.name}`, value: c.total })), "원");
    for (const c of d.vipCustomers) customerComparisons(w, c);
  }
  if (include("vip", "vip-items") && d) {
    const selectedCustomers = customerId ? d.vipCustomers.filter(c => c.customerId === customerId) : d.vipCustomers;
    for (const c of selectedCustomers) {
      w.title(`${c.rank}위 ${c.name} · 세탁물 구성 전체`);
      w.table(["품목 · 구분", "세탁물", "배분 매출", "점당 가격"], c.items.map(i => [
        itemName(i), value(i.itemCount, "점"), money(i.revenue), money(i.averageItemPrice),
      ]), [118, 41, 55, 55]);
      w.bars(`${c.name} 품목 구성`, c.items.map(i => ({ name: `${i.name}${i.amountClass === "premium" ? " · 명품" : ""}`, value: i.itemCount })), "점");
      customerComparisons(w, c);
    }
    if (!d.vipCustomers.length) w.text("VIP 품목 구성 자료가 없습니다.");
  }
  if (include("vip", "vip-change") && d) {
    w.title("기여도 변동 고객 · 첫 비교 기간 대비 증감액 절대값 상위 10명");
    customerTable(w, d.changingCustomers);
    for (const [index, p] of a.comparisons.entries()) {
      w.bars(`고객별 세탁 금액 증감 · ${p.label} ${p.period}`, d.changingCustomers.map(c => ({
        name: c.name, value: c.comparisons[index]?.amount ?? null,
      })), "원");
    }
    for (const c of d.changingCustomers) customerComparisons(w, c);
  }
  if (include("revisit", "revisit-summary")) {
    w.title("재방문·관리 · 이용 현황");
    w.table(["항목", "선택 기간"], [["이용 고객", value(current.customerCount, "명")], ["신규 고객", value(current.newCustomerCount, "명")],
      ["재방문 고객", value(current.returningCustomerCount, "명")], ["재방문율", value(current.revisitRate, "%")],
      ["평균 재방문 간격", value(current.averageRevisitDays, "일")]]);
    w.bars("신규 · 재방문 고객", [{ name: "신규 고객", value: current.newCustomerCount }, { name: "재방문 고객", value: current.returningCustomerCount }], "명");
  }
  if (include("revisit", "revisit-change")) {
    w.title("재방문 비교");
    comparison(w, a, ["newCustomerCount", "returningCustomerCount", "revisitRate", "averageRevisitDays"]);
    w.bars("신규 · 재방문 고객 수 비교", [
      { name: "선택 기간 신규", value: current.newCustomerCount }, { name: "선택 기간 재방문", value: current.returningCustomerCount },
      ...a.comparisons.flatMap(p => [{ name: `${p.label} 신규`, value: p.metrics.newCustomerCount }, { name: `${p.label} 재방문`, value: p.metrics.returningCustomerCount }]),
    ], "명");
    metricBars(w, a, "revisitRate", "재방문율 비교", "%", filter.period);
    metricBars(w, a, "averageRevisitDays", "평균 재방문 간격 비교", "일", filter.period);
  }
  if (scope === "all") {
    w.title("선택 조건 세부 장부 · 원본 금액 보존");
    w.table(["구분", "금액"], [["할인 전 금액", money(data.subtotal)], ["할인액", money(data.discount)], ["최종 금액", money(data.total)],
      ["현재 미수 기록", money(data.unpaid)], ["선택 접수의 현재 정액권 사용", money(data.voucherCharged)]]);
    w.table(["접수번호 · 고객", "매출일 · 상태", "품목 · 수량", "접수 구분 · 최종 금액"], data.orders.map(o => [
      `${o.number} · ${o.customerName}${o.archivedAt ? " (삭제 보관 원본)" : ""}`,
      `${o.salesDate || new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date(o.createdAt))} · ${STATUS_LABEL[o.status]}`,
      o.items.map(i => `${i.name}${i.amountClass === "premium" ? " (명품)" : ""} ${i.quantity}점`).join(", "),
      `${o.paymentMethod === "voucher" ? "정액권" : o.paymentMethod === "unpaid" ? "미수" : "일반 접수"} · ${money(o.total)}`,
    ]), [64, 56, 94, 55]);
    w.title("별도 정액권 장부 · 세탁 금액에 합산하지 않음");
    w.text("기간·고객 검색만 적용합니다. 접수번호·상태·결제 필터는 적용하지 않습니다. 실제 은행 수납 대사가 아닙니다.");
    w.table(["장부 항목", "기록"], [["기록된 구매액", money(data.paidAmount)], ["보너스", money(data.bonusAmount)],
      ["차감 기록 (취소 상계 전)", money(data.ledgerDebits)], ["구매·환급 구분 불가 증가 기록", money(data.unknownCredits)],
      ["과거 이력", data.historyComplete && !data.unknownCredits ? "기록된 범위 조회" : "불완전 · 순수납·순사용액 확정 불가"]]);
  }
  w.title("집계 기준");
  for (const note of a.notes) w.text(note);
  return w.finish();
}

export async function downloadFinancePdf(data: FinanceReport, filter: FinanceFilterInput, scope: FinancePdfScope, detail?: string, customerId?: string): Promise<void> {
  const bytes = await createFinancePdf(data, filter, scope, detail, customerId);
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
  const a = document.createElement("a");
  const selectedName = customerId ? data.analysis?.details?.vipCustomers.find(c => c.customerId === customerId)?.name : undefined;
  const customerSuffix = selectedName ? `-${selectedName.replace(/[\\/:*?"<>|]/g, "_").slice(0, 40)}` : "";
  const weekRange = filter.mode === "week" ? weekRangeOfDay(filter.period) : null;
  const filePeriod = weekRange ? `${weekRange.start}_${weekRange.end}` : filter.period;
  a.href = url; a.download = `K99-${titles[scope]}-${detail ? detailTitles[detail] : "전체"}${customerSuffix}-${filePeriod}.pdf`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}

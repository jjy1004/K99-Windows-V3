import type { CSSProperties, ReactNode } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Search, Trash2 } from "lucide-react";
import type { Order } from "@workspace/api-client-react";
import { orderCardStyle, OrderPaymentBadge } from "@/components/order-payment";
import { fmtPhone } from "@/lib/k99";
import { ManualTagItems, manualTagHeaderLabel } from "@/components/manual-tag-numbers";
import { StorageLocationBadge } from "@/components/storage-location-badge";
import { itemLocation } from "@/lib/storage-location";
import { normalizeFullwidth, normalizeLookupText } from "@workspace/k99-core/import-values";

export const PAGE_SIZE = 32;
export type SortKey = "name" | "date";
const digits = (s: string) => normalizeFullwidth(s).replace(/\D/g, "");

export function krDate6(iso?: string) {
  if (!iso) return "------";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "------";
  const p = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "2-digit", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => p.find(x => x.type === t)?.value ?? "";
  return `${g("year")}${g("month")}${g("day")}`;
}

export function matchOrder(o: Order, q: string) {
  const s = normalizeLookupText(q).toLocaleLowerCase("ko-KR");
  if (!s) return false;
  if (o.items.some(item => itemLocation(item).toLocaleLowerCase("ko-KR") === s)) return true;
  const d = digits(s);
  if (/^[+\d()\s.-]+$/.test(s) && d.length >= 2) { const ph = digits(o.customerPhone); return d.length <= 4 ? ph.endsWith(d) || ph.includes(d) : ph.includes(d); }
  const texts = [o.customerName, ...o.items.map(item => item.name), ...o.items.map(itemLocation).filter(Boolean)].map(text => normalizeLookupText(text).toLocaleLowerCase("ko-KR"));
  if (texts.some(text => text.includes(s))) return true;
  const parts = s.match(/\d+|[^\d\s]+/gu) ?? [];
  return /\d/.test(s) && parts.length > 1 && parts.every(part =>
    texts.some(text => text.includes(part)) || (/^\d+$/.test(part) && digits(o.customerPhone).includes(part)));
}

export function sortOrders(list: Order[], sort: SortKey) {
  return [...list].sort((a, b) => sort === "name" ? a.customerName.localeCompare(b.customerName, "ko") || b.createdAt.localeCompare(a.createdAt) : b.createdAt.localeCompare(a.createdAt));
}

export function BackButton({ onClick, label = "뒤로", testId = "button-back" }: { onClick: () => void; label?: string; testId?: string }) {
  return <button type="button" className="kg-back" onClick={onClick} data-testid={testId}><ArrowLeft className="w-4 h-4" />{label}</button>;
}

export function GridToolbar({ search, onSearch, sort, onSort, children, idPrefix }: { search: string; onSearch: (v: string) => void; sort: SortKey; onSort: (s: SortKey) => void; children?: ReactNode; idPrefix: string }) {
  return <div className="kg-toolbar">
    <div className="kg-seg" role="group" aria-label="정렬">
      <button type="button" data-on={sort === "name"} onClick={() => onSort("name")} data-testid={`${idPrefix}-sort-name`}>이름순</button>
      <button type="button" data-on={sort === "date"} onClick={() => onSort("date")} data-testid={`${idPrefix}-sort-date`}>날짜순</button>
    </div>
    <label className="kg-search"><Search className="w-4 h-4" /><input type="search" value={search} onChange={e => onSearch(e.target.value)} placeholder="이름 · 전화 · 뒷번호 · 위치" data-testid={`${idPrefix}-search`} /></label>
    {children}
  </div>;
}

export function Pager({ page, total, onPage, idPrefix }: { page: number; total: number; onPage: (p: number) => void; idPrefix: string }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return <p className="kg-pageinfo num">{total}건</p>;
  return <div className="kg-pager">
    <button type="button" className="chip" disabled={page <= 0} onClick={() => onPage(page - 1)} data-testid={`${idPrefix}-prev`}><ChevronLeft className="w-4 h-4" /></button>
    {Array.from({ length: pages }, (_, i) => <button key={i} type="button" className="chip num" data-on={i === page} onClick={() => onPage(i)} data-testid={`${idPrefix}-page-${i + 1}`}>{i + 1}</button>)}
    <button type="button" className="chip" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} data-testid={`${idPrefix}-next`}><ChevronRight className="w-4 h-4" /></button>
    <span className="kg-pageinfo num">{total}건</span>
  </div>;
}

export function OrderGrid({ orders, page, emptyText, render }: { orders: Order[]; page: number; emptyText: string; render: (o: Order) => ReactNode }) {
  const slice = orders.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  if (!orders.length) return <div className="kg-empty">{emptyText}</div>;
  return <div className="kg-scroll"><ul className="kg-grid">{slice.map(o => <li key={o.id}>{render(o)}</li>)}</ul></div>;
}

export function OrderGridCard({ order, flash, busy, onOpen, onDelete, sub, actions, openLabel, emphasize = false, subFullWidth = false, paymentColors = false, highlight = false, onPick }: { order: Order; flash: boolean; busy: boolean; onOpen: () => void; onDelete?: () => void; sub?: ReactNode; actions: ReactNode; openLabel?: string; emphasize?: boolean; subFullWidth?: boolean; paymentColors?: boolean; highlight?: boolean; onPick?: () => void }) {
  const count = order.items.reduce((n, i) => n + i.quantity, 0);
  const colors = orderCardStyle(paymentColors ? { ...order, delivery: false } : order);
  const cardStyle = emphasize ? { ...colors, borderWidth: "3px", ...(order.delivery ? { borderColor: "#b18400" } : order.paymentMethod !== "unpaid" ? { borderColor: "#214f91" } : {}) } : colors;
  // 검색 강조 중에는 카드 색상의 테두리 지정을 빼야 빨간 외곽선과 깜빡임이 그대로 보인다.
  const { borderColor: _color, borderWidth: _width, ...plainStyle }: CSSProperties = cardStyle;
  return <article className={`kg-card${highlight ? " kg-search-hit" : flash ? " kg-flash" : ""}`} style={highlight ? plainStyle : cardStyle} onClickCapture={onPick} aria-busy={busy} data-testid={`card-order-${order.id}`}>
    <button type="button" className="kg-open" onClick={onOpen} data-testid={`button-open-${order.id}`} aria-label={openLabel ?? `${order.customerName} 고객 상세`}>
      <span className="num kg-date">{krDate6(order.createdAt)}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-1"><strong className="kg-name">{order.customerName}</strong>{order.status !== "delivered" && <StorageLocationBadge order={order} />}</span>
      {order.manualTag && <span className="num block text-sm font-semibold break-words" data-testid={`manual-tag-number-${order.id}`}>{manualTagHeaderLabel(order)}</span>}
      <span className="num kg-phone">{fmtPhone(order.customerPhone)}</span>
      <span className="kg-row"><OrderPaymentBadge order={order} /><span className="num kg-count">총 {count}벌</span></span>
      {order.manualTag ? <ManualTagItems order={order} /> : <span className="kg-items">{order.items.map(i => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}</span>}
      {sub && <span className={`kg-sub${subFullWidth ? " w-full min-w-0" : ""}`}>{sub}</span>}
    </button>
    {onDelete && <button type="button" className="kg-del" disabled={busy} title="삭제보관함으로" onClick={e => { e.stopPropagation(); onDelete(); }} data-testid={`button-delete-${order.id}`}><Trash2 className="w-3.5 h-3.5" /></button>}
    <div className="kg-actions" onClick={e => e.stopPropagation()}>{actions}</div>
  </article>;
}

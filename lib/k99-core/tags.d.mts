export interface TagItem {
  id?: string; name: string; quantity: number; material?: string; color?: string;
}
export interface TagOrder {
  number: string; customerName: string; customerPhone?: string; items: TagItem[];
}
export function tagQrPayload(order: Pick<TagOrder, "number">, item: TagItem): string;
export interface ZoneQrMatrix {
  size: number;
  rows: string[];
  payload: string;
}
export interface ZoneQrMeta {
  code: "A" | "B" | "C" | "D";
  title: string;
  color: string;
  bg: string;
}
export const ZONE_QR_ITEMS: ZoneQrMeta[];
export function zoneQrPayload(zone: "A" | "B" | "C" | "D"): string;
export function zoneQrMatrix(zone: "A" | "B" | "C" | "D"): ZoneQrMatrix;
export function renderZoneQrSheetHtml(storeName?: string, sets?: number): string;
export function renderTagHtml(order: TagOrder, settings: { storeName: string; labelPrinter?: string; tagMode?: string }): string;
export function tagDocument(input: { enabled: boolean; customerName: string; orderNumber: string; items: TagItem[] }): string;

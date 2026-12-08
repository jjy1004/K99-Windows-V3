export interface TagItem {
  id?: string; name: string; quantity: number; material?: string; color?: string;
}
export interface TagOrder {
  number: string; customerName: string; customerPhone?: string; items: TagItem[];
}
export function tagQrPayload(order: Pick<TagOrder, "number">, item: TagItem): string;
export function zoneQrPayload(zone: "A" | "B" | "C" | "D"): string;
export function renderZoneQrSheetHtml(storeName?: string): string;
export function renderTagHtml(order: TagOrder, settings: { storeName: string; labelPrinter?: string; tagMode?: string }): string;
export function tagDocument(input: { enabled: boolean; customerName: string; orderNumber: string; items: TagItem[] }): string;

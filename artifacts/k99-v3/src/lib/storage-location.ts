import { isZoneCode, ZONE_STYLE } from "./qr-scanner";

export const LOCATION_MAX = 20;
type Placed = { name: string; storageZone?: string; storageLocation?: string };

/** 자유 위치가 없으면 기존 A~D 구역 값을 위치로 본다. */
export const itemLocation = (item: Placed) => item.storageLocation ?? item.storageZone ?? "";

export const normalizeLocation = (raw: string) =>
  raw.normalize("NFC").replace(/\s+/g, " ").trim().replace(/[a-z]/g, c => c.toUpperCase());

export const locationLabel = (location: string) => isZoneCode(location) ? `${location}구역` : location;

export function locationTone(location: string) {
  const zone = /^([ABCD])(?:-|$)/.exec(location)?.[1];
  return zone && isZoneCode(zone) ? ZONE_STYLE[zone].badge : "bg-slate-100 text-slate-900 border-slate-700";
}

/** 이름 옆 배지용 요약. 위치가 하나도 없으면 null. */
export function locationSummary(items: Placed[]) {
  const places = [...new Set(items.map(itemLocation).filter(Boolean))];
  if (!places.length) return null;
  const partial = items.some(item => !itemLocation(item));
  return {
    first: places[0]!,
    label: locationLabel(places[0]!) + (places.length > 1 ? ` 외 ${places.length - 1}` : partial ? " · 일부" : ""),
    detail: items.map(item => `${item.name}: ${itemLocation(item) ? locationLabel(itemLocation(item)) : "미지정"}`).join("\n"),
  };
}

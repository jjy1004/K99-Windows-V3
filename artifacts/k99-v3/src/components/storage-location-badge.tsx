import { MapPin } from "lucide-react";
import type { Order } from "@workspace/api-client-react";
import { locationSummary, locationTone } from "@/lib/storage-location";

export function StorageLocationBadge({ order, className = "text-[13px]" }: { order: Pick<Order, "id" | "items">; className?: string }) {
  const summary = locationSummary(order.items);
  if (!summary) return null;
  return <span title={summary.detail} aria-label={`보관 위치 ${summary.detail}`} data-testid={`badge-location-${order.id}`}
    className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border-2 px-1.5 py-0.5 font-black leading-tight ${locationTone(summary.first)} ${className}`}>
    <MapPin className="h-3.5 w-3.5 shrink-0" />{summary.label}
  </span>;
}

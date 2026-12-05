export const DEFAULT_MESSAGES: Record<"inspection" | "ready" | "delivery" | "pickup" | "day7" | "day12" | "transfer" | "surcharge" | "exemption" | "combined" | "collection" | "deliveryPlan" | "storage7" | "storage12" | "storage16" | "pickupEstimate" | "bankTransfer", string>;
export const DEFAULT_MESSAGE_TITLES: typeof DEFAULT_MESSAGES;
export const MESSAGE_VARIABLES: string[];
export function messageTitle(settings: { messageTitles?: Record<string, string> } | undefined, key: string): string;
export interface MessageContext { orderId?: string; name?: string; recipient?: string; number?: string; amount?: number; subtotal?: number; createdAt?: string; address?: string; paymentMethod?: string; pricing?: { total: number; discountAmount?: number; discountRate?: number; discountMinTotal?: number; discountPolicy?: import("./pricing.mjs").DiscountPolicy }; items?: {name: string; price: number; quantity: number}[] }
export type MessageStoreSettings = import("./pricing.mjs").DiscountSettings & { storeName?: string; phone?: string; bankName?: string; bankAccount?: string; bankHolder?: string; messageOperatingHours?: string };
export function messageValues(settings: MessageStoreSettings | undefined, context?: MessageContext): Record<string, string | number | undefined>;
export function messagePricingWarnings(text: string, settings?: MessageStoreSettings, context?: MessageContext): string[];
export const VOUCHER_GUIDANCE: string;
export function hasMessagePlaceholders(text: string): boolean;
export function renderMessage(template: string, values: Record<string, string | number | undefined>): { text: string; unresolved: string[] };
export function priceTotal(subtotal: number, rate?: number, threshold?: number): { subtotal: number; discountAmount: number; total: number };
export function elapsedDays(createdAt: string, readyAt?: string, now?: number): number;
export function isRecentDelivery(deliveredAt?: string, now?: number): boolean;
export function isArchiveExpired(archivedAt?: string, now?: number): boolean;
export const AGE_BUCKETS: { id: string; label: string; min: number; max: number }[];

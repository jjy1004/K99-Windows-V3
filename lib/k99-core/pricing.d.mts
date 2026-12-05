export interface DiscountTier { minTotal: number; percent: number }
export interface DiscountPolicy { enabled: boolean; tiers: DiscountTier[] }
export interface DiscountSettings {
  discountEnabled?: boolean; discountMinTotal?: number; discountPercent?: number; discountTiers?: DiscountTier[];
}
export const DEFAULT_DISCOUNT_TIERS: readonly Readonly<DiscountTier>[];
export function resolveDiscountPolicy(settings?: DiscountSettings): DiscountPolicy;
export function validDiscountTiers(tiers: unknown): tiers is DiscountTier[];
export function calculatePrice(subtotal: number, settings: DiscountSettings, paymentMethod?: string): {
  subtotal: number; discountAmount: number; total: number; discountRate: number; discountMinTotal: number;
  discountPolicy: DiscountPolicy; pricingVersion: number;
};

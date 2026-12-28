import { DEFAULT_PRICING_URL } from "./ecosystem-links";

export type LuxuryCategory = "clothing" | "shoes";

export type LuxuryTechnicalService =
  | "none"
  | "heavy_soil"
  | "partial_yellowing"
  | "suede_recolor"
  | "severe_restoration";

export type LuxuryTechnicalServiceOption = {
  value: LuxuryTechnicalService;
  label: string;
  min: number;
  max: number;
  hint: string;
};

export const LUXURY_TECHNICAL_SERVICES: LuxuryTechnicalServiceOption[] = [
  { value: "none", label: "기술 작업 없음", min: 0, max: 0, hint: "추가 기술료 없음" },
  { value: "heavy_soil", label: "오염 심함", min: 10_000, max: 20_000, hint: "10,000원–20,000원" },
  { value: "partial_yellowing", label: "부분 황변·변색 복원", min: 20_000, max: 40_000, hint: "20,000원–40,000원" },
  { value: "suede_recolor", label: "스웨이드 부분 재염색", min: 30_000, max: 50_000, hint: "30,000원–50,000원" },
  { value: "severe_restoration", label: "심한 이염·전체 복원", min: 0, max: 0, hint: "별도 견적 · 자동 청구 없음" },
];

export const LUXURY_WAIVER_TERMS: { title: string; body: string }[] = [
  {
    title: "1. 신고가격 관리비 면제",
    body: "이 선택은 해당 품목의 신고가격 관리비를 면제합니다. 관리비는 구입가격 100만원 이상일 때 의류 3%, 신발 2%로 계산하며 상한은 200,000원입니다.",
  },
  {
    title: "2. 세탁 과정의 특성 및 주의사항",
    body: "오래된 얼룩, 기존 변색, 약해진 원단, 프린트·코팅·접착 부위 및 장식물 등은 소재 특성에 따라 색상·형태·질감 변화가 발생할 수 있으며, 모든 문제가 완전히 개선되는 것은 아닙니다. 변색 또는 변형으로 인한 손상 등에 대한 면책에 동의합니다.",
  },
  {
    title: "3. 맞춤 케어 공정 동의",
    body: "본인은 위 내용을 안내받았으며, 고객의 요청 사항 및 세탁물 상태 개선을 위해 케어라벨의 세탁 방법과 다른 맞춤 케어 공정이 일부 적용될 수 있음에 동의합니다.",
  },
];

export type LuxuryPresetItem = {
  id: string;
  category: LuxuryCategory;
  name: string;
  basePrice: number;
  note?: string;
};

/** 구입 가격(신고가격) 100만 원 이상부터 신고가격 관리비 적용 */
export const DECLARED_CARE_FEE_THRESHOLD = 1_000_000;
/** 신고가격 관리비 1점당 상한 (200,000원) */
export const DECLARED_CARE_FEE_CAP = 200_000;
/** 분류별 신고가격 관리비 비율: 의류 3%, 신발 2% */
export const DECLARED_CARE_FEE_RATE: Record<LuxuryCategory, number> = {
  clothing: 0.03,
  shoes: 0.02,
};

export const LUXURY_PRESET_ITEMS: LuxuryPresetItem[] = [
  // 명품 의류 (관리비 3% — 기존 품목별 세탁비 기준 유지)
  { id: "cloth-shirt", category: "clothing", name: "명품 셔츠 · 티셔츠", basePrice: 40_000 },
  { id: "cloth-pants", category: "clothing", name: "명품 바지 · 스커트", basePrice: 45_000 },
  { id: "cloth-knit", category: "clothing", name: "명품 니트 · 블라우스", basePrice: 50_000 },
  { id: "cloth-dress", category: "clothing", name: "명품 원피스", basePrice: 60_000 },
  { id: "cloth-jacket", category: "clothing", name: "명품 재킷", basePrice: 70_000 },
  { id: "cloth-coat", category: "clothing", name: "명품 코트", basePrice: 80_000 },
  { id: "cloth-padding", category: "clothing", name: "명품 패딩", basePrice: 80_000 },
  // 명품 신발 (관리비 2%)
  { id: "shoe-sneaker", category: "shoes", name: "명품 일반 소재 운동화", basePrice: 59_000 },
  { id: "shoe-leather-sneaker", category: "shoes", name: "명품 천연가죽 운동화", basePrice: 79_000 },
  { id: "shoe-suede-nubuck", category: "shoes", name: "명품 스웨이드 · 누벅 운동화", basePrice: 89_000 },
  { id: "shoe-mixed", category: "shoes", name: "명품 복합소재 운동화", basePrice: 89_000 },
  { id: "shoe-loafer", category: "shoes", name: "명품 로퍼 · 구두", basePrice: 40_000 },
  { id: "shoe-boots", category: "shoes", name: "명품 부츠 · 워커", basePrice: 55_000 },
];

export type LuxuryPricingInput = {
  category: LuxuryCategory;
  itemId: string;
  itemName: string;
  brand?: string;
  material?: string;
  basePrice: number;
  purchasePrice: number;
  quantity: number;
  technicalService?: LuxuryTechnicalService;
  technicalFee?: number;
  customerConsent?: boolean;
  waiveCareFee: boolean;
  waiverTermsViewed?: boolean;
  waiverModalOpen?: boolean;
};

/**
 * 접수창(점주 조작)과 고객창(보조 모니터 미러)이 BroadcastChannel로 실시간 공유하는 직렬화 가능 상태.
 * 계산 결과 및 '신고가격 관리비 면제 안내' 팝업 열림 상태까지 함께 공유한다.
 */
export type LuxuryPricingState = {
  version: 1;
  category: LuxuryCategory;
  itemId: string;
  itemName: string;
  brand: string;
  material: string;
  basePrice: number;
  purchasePrice: number;
  quantity: number;
  technicalService: LuxuryTechnicalService;
  technicalFee: number;
  customerConsent: boolean;
  waiveCareFee: boolean;
  waiverTermsViewed: boolean;
  waiverModalOpen: boolean;
  careFeeRate: number;
  careFeeCapped: boolean;
  unitCareFeeRaw: number;
  unitCareFee: number;
  totalBasePrice: number;
  totalTechnicalFee: number;
  totalCareFee: number;
  estimatedTotal: number;
  updatedAt: number;
};

const clampNonNegativeInt = (v: unknown, max = 100_000_000): number => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(max, Math.round(n));
};

const clampQuantity = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(30, Math.floor(n));
};

export function computeLuxuryPricing(input: LuxuryPricingInput, updatedAt = Date.now()): LuxuryPricingState {
  const category: LuxuryCategory = input.category === "shoes" ? "shoes" : "clothing";
  const basePrice = clampNonNegativeInt(input.basePrice, 10_000_000);
  const purchasePrice = clampNonNegativeInt(input.purchasePrice, 1_000_000_000);
  const quantity = clampQuantity(input.quantity);
  const technicalService: LuxuryTechnicalService = LUXURY_TECHNICAL_SERVICES.some(
    (s) => s.value === input.technicalService,
  )
    ? (input.technicalService as LuxuryTechnicalService)
    : "none";
  const technicalFee =
    technicalService === "none" || technicalService === "severe_restoration"
      ? 0
      : clampNonNegativeInt(input.technicalFee ?? 0, 10_000_000);
  const customerConsent = Boolean(input.customerConsent);
  const waiveCareFee = Boolean(input.waiveCareFee);
  const waiverTermsViewed = Boolean(input.waiverTermsViewed);
  const waiverModalOpen = Boolean(input.waiverModalOpen);

  const appliesCareFee = purchasePrice >= DECLARED_CARE_FEE_THRESHOLD;
  const careFeeRate = appliesCareFee ? DECLARED_CARE_FEE_RATE[category] : 0;
  const rawBeforeCap = appliesCareFee ? Math.round(purchasePrice * careFeeRate) : 0;
  const careFeeCapped = rawBeforeCap > DECLARED_CARE_FEE_CAP;
  const unitCareFeeRaw = Math.min(DECLARED_CARE_FEE_CAP, rawBeforeCap);
  const unitCareFee = waiveCareFee ? 0 : unitCareFeeRaw;

  const totalBasePrice = basePrice * quantity;
  const totalTechnicalFee = technicalFee * quantity;
  const totalCareFee = unitCareFee * quantity;
  const estimatedTotal = totalBasePrice + totalTechnicalFee + totalCareFee;

  return {
    version: 1,
    category,
    itemId: String(input.itemId || ""),
    itemName: String(input.itemName || "").trim() || "명품 세탁물",
    brand: String(input.brand ?? "").slice(0, 80),
    material: String(input.material ?? "").slice(0, 80),
    basePrice,
    purchasePrice,
    quantity,
    technicalService,
    technicalFee,
    customerConsent,
    waiveCareFee,
    waiverTermsViewed,
    waiverModalOpen,
    careFeeRate,
    careFeeCapped,
    unitCareFeeRaw,
    unitCareFee,
    totalBasePrice,
    totalTechnicalFee,
    totalCareFee,
    estimatedTotal,
    updatedAt,
  };
}

export function createInitialLuxuryPricingState(): LuxuryPricingState {
  const first = LUXURY_PRESET_ITEMS[0]!;
  return computeLuxuryPricing({
    category: first.category,
    itemId: first.id,
    itemName: first.name,
    brand: "",
    material: "",
    basePrice: first.basePrice,
    purchasePrice: 0,
    quantity: 1,
    technicalService: "none",
    technicalFee: 0,
    customerConsent: false,
    waiveCareFee: false,
    waiverTermsViewed: false,
    waiverModalOpen: false,
  });
}

function normalizeUrlForCompare(raw: string): string {
  return raw.trim().replace(/\/+$/, "").toLowerCase();
}

/**
 * 매장설정에 기본 계산기(DEFAULT_PRICING_URL)와 다른 별도 커스텀 외부 HTTPS 주소가
 * 명시적으로 지정된 경우에만 true를 반환해 기존 <iframe> 폴백을 유지한다.
 */
export function isCustomExternalPricingUrl(url: string | undefined): boolean {
  const trimmed = (url ?? "").trim();
  if (!trimmed) return false;
  return normalizeUrlForCompare(trimmed) !== normalizeUrlForCompare(DEFAULT_PRICING_URL);
}

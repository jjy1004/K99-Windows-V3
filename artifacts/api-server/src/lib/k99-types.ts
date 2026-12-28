import type { ComparisonDraft, CatalogItem, MessageHistoryRecord, CustomerImportSummary, ManualTagSheet, ImportedHistoryInfo } from "@workspace/api-zod";

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  note: string;
  /** 고객 공통 편집을 명시적으로 저장한 뒤에는 과거 접수 메모를 재합성하지 않는다. */
  commonNoteManaged?: boolean;
  visits: number;
  balance: number;
  lastVisit: string;
  /** V3 신규 등록부터 정액권 이력을 빠짐없이 기록한 고객만 표시한다. */
  voucherHistoryComplete?: boolean;
}
export interface LaundryItem {
  id: string;
  name: string;
  category: string;
  amountClass?: "general" | "premium";
  quantity: number;
  price: number;
  note: string;
  material: string;
  color: string;
  storageZone?: "A" | "B" | "C" | "D";
  storageZoneUpdatedAt?: string;
  /** 자유 보관 위치(예: A-03). 없으면 storageZone 을 위치로 본다. */
  storageLocation?: string;
}
export interface Photo {
  id: string;
  itemId: string;
  url: string;
  archivePath: string;
  createdAt: string;
  kind?: "intake" | "comparison";
  material?: string;
  color?: string;
  quarantinedAt?: string;
  annotations?: Annotation[];
  comparisonDraft?: ComparisonDraft;
  comparisonCopies?: string[];
  comparisonRequestId?: string;
  comparisonFingerprint?: string;
}
export interface Annotation { kind: "rectangle" | "ellipse" | "arrow" | "text"; x: number; y: number; w: number; h: number; text: string; fontSize: number; color: string }
export interface Order {
  id: string;
  number: string;
  manualTag?: ManualTagSheet;
  historyImport?: ImportedHistoryInfo;
  customerId: string;
  customerName: string;
  customerPhone: string;
  items: LaundryItem[];
  status: "draft" | "received" | "washing" | "ready" | "delivered";
  paymentMethod: "card" | "cash" | "transfer" | "voucher" | "unpaid";
  total: number;
  createdAt: string;
  note: string;
  photos: Photo[];
  voucherCharged: number;
  voucherDraftPaid?: boolean;
  requestId?: string;
  requestFingerprint?: string;
  delivery?: boolean;
  readyAt?: string;
  deliveredAt?: string;
  deliveryEventId?: string;
  deliveryHistory?: { action: "delivered" | "restored"; at: string; deliveredAt: string; eventId: string }[];
  archivedAt?: string;
  inspectionErrorAt?: string;
  subtotal?: number;
  discountAmount?: number;
  discountRate?: number;
  discountMinTotal?: number;
  discountPolicy?: { enabled: boolean; tiers: { minTotal: number; percent: number }[] };
  pricingVersion?: number;
  confirmedAt?: string;
  salesDate?: string;
  salesMonth?: string;
  salesYear?: string;
  voucherBalanceBefore?: number;
  voucherBalanceAfter?: number;
  voucherTransactionAmount?: number;
}
export interface StoreSettings {
  settingsRevision?: number;
  storeName: string;
  phone: string;
  archiveRoot: string;
  tagEnabled: boolean;
  footswitchKey: "F8" | "F9" | "Space";
  prescriptionUrl?: string;
  pricingUrl?: string;
  diaryUrl?: string;
  videoUrl?: string;
  bandUrl?: string;
  kakaoExecutablePath?: string;
  videos?: { laundry?: string; dry?: string; pricing?: string; sneakers?: string; waiting?: string };
  labelPrinter?: "TSC" | "Xprinter XP-TT374B" | "Xprinter XP-424B";
  xprinter424bTransport?: "windows-spooler" | "raw-tspl";
  xprinter424bAutoFallback?: boolean;
  xprinter424bDpi?: 203 | 300;
  xprinter424bScalePercent?: number;
  xprinter424bQueueName?: string;
  customerMonitorMode?: "auto" | "monitor-1" | "monitor-2";
  customerMonitorDisplayId?: string;
  iriunAutoStart?: boolean;
  tagMode?: "document" | "print-dialog";
  laundryTagMode?: "label" | "manual" | "number" | "none";
  manualTagNextNumber?: number;
  manualTagNumbersExhausted?: boolean;
  numberTagNextNumber?: number;
  captureZoomStep?: number;
  captureZoomKey?: "F6" | "F11";
  captureNextKey?: "F7" | "F10";
  intakePhotoPath?: string;
  comparisonPhotoPath?: string;
  photoRetentionDays?: 30 | 60 | 90;
  introduction?: string;
  storeDiscountNotice?: string;
  messageTitles?: Record<string, string>;
  messageOperatingHours?: string;
  bankAccount?: string;
  bankName?: string;
  bankHolder?: string;
  messages?: Partial<Record<"inspection" | "ready" | "delivery" | "pickup" | "day7" | "day12" | "transfer" | "surcharge" | "exemption" | "combined" | "collection" | "deliveryPlan" | "storage7" | "storage12" | "storage16" | "pickupEstimate" | "bankTransfer", string>>;
  discountEnabled?: boolean;
  discountMinTotal?: number;
  discountPercent?: number;
  discountTiers?: { minTotal: number; percent: number }[];
  backupEnabled?: boolean;
  backupHours?: number;
  backupPath?: string;
  backupIncludePhotos?: boolean;
}
export interface VoucherEntry {
  orderId?: string;
  balanceBefore?: number;
  balanceAfter?: number;
  customerId: string;
  amount: number;
  reason: string;
  at: string;
  paidAmount?: number;
  bonusAmount?: number;
  firstPurchaseVerified?: boolean;
  requestId?: string;
  requestAmount?: number;
}
export interface PreviewState {
  catalogOverrides?: (CatalogItem & { deletedAt?: string })[];
  messageHistory?: MessageHistoryRecord[];
  customerImports?: { requestId: string; hash: string; result: CustomerImportSummary }[];
  customers: Customer[];
  orders: Order[];
  settings: StoreSettings;
  voucherLedger: VoucherEntry[];
  photoFiles: Record<string, { path: string; mime: string }>;
  sequence: number;
  autoTags?: AutoTagRecord[];
  manualTagRegistry?: {
    customers: Record<string, { number: number; nextItem: number }>;
    orders: Record<string, { customerId: string; items: Record<string, number[]>; number?: number; nextItem?: number }>;
  };
  numberTagRegistry?: {
    orders: Record<string, { customerId: string; startNumber: number; items: Record<string, number[]> }>;
  };
  backupStatus?: { lastSuccess?: string; lastAttempt?: string; lastFailure?: string; error?: string };
}
export interface AutoTagRecord {
  id: string; orderId: string; itemId: string; firstPhotoId: string;
  orderNumber: string; itemName: string; material: string; color: string;
  createdAt: string; autoRequestedAt?: string;
}
export const fail = (message: string, status = 400) =>
  Object.assign(new Error(message), { status });

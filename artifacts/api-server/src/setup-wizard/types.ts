/**
 * K99 스마트 접수 V3 반응형 초기 세팅 마법사 (본 구현 타입 정의)
 *
 * - 공식 명칭: K99 스마트 접수 V3 반응형 초기 세팅 마법사
 * - 화면 표기명: K99 스마트 접수 초기 설정 도우미
 * - 내부 식별자: K99-V3-Setup-Wizard
 */

export const SETUP_WIZARD_OFFICIAL_NAME = "K99 스마트 접수 V3 반응형 초기 세팅 마법사" as const;
export const SETUP_WIZARD_DISPLAY_NAME = "K99 스마트 접수 초기 설정 도우미" as const;
export const SETUP_WIZARD_ID = "K99-V3-Setup-Wizard" as const;
export const SETUP_WIZARD_STATE_VERSION = 1 as const;
export const SETUP_WIZARD_API_PREFIX = "/api/setup-wizard" as const;
export const SETUP_WIZARD_ROUTE_PATH = "/setup-wizard" as const;

/** 원격 지원 안내용 기본 연락처 정보 */
export const REMOTE_SUPPORT_CONTACT = {
  teamName: "K99 스마트 접수 원격 지원센터",
  hours: "평일 09:30 ~ 18:00 (점심 12:30 ~ 13:30)",
  guide: "아래 [진단 요약 복사]를 누른 뒤 카카오톡 또는 전화로 멈춘 단계 코드를 알려 주시면 바로 도와드립니다.",
} as const;

/** 5대 표준 폴더 명세 (P1 매장 기본 폴더 — 기존 02_세탁전후사진은 보존, 영상 표준은 02_모니터 영상) */
export const STANDARD_FOLDER_SPECS = [
  { key: "intakePhotos", folderName: "01_접수사진", label: "01_접수사진" },
  { key: "comparisonPhotos", folderName: "02_세탁전후사진", label: "02_세탁전후사진" },
  { key: "storeVideos", folderName: "02_모니터 영상", label: "02_모니터 영상" },
  { key: "dataBackups", folderName: "04_백업", label: "04_백업" },
  { key: "etc", folderName: "05_기타", label: "05_기타" },
] as const;

/** 기초 진단 8문 8답 응답 값 */
export type WindowsVersionAnswer = "win11" | "win10" | "win_legacy" | "other" | "unknown";
export type StoreInfoEnteredAnswer = "done" | "needed" | "unknown";
export type NaverMailAnswer = "yes" | "no" | "unknown";
export type CapturePhoneModeAnswer = "dedicated" | "personal" | "usb" | "wifi" | "both" | "none" | "unknown";
export type PhoneModelAnswer = "galaxy" | "other_android" | "iphone" | "other" | "unknown";
export type SameWifiAnswer = "yes" | "no" | "unknown";
export type BulkContactsKakaoAnswer = "yes" | "later" | "no" | "unknown";
export type PrinterCheckAnswer = "tsc" | "xprinter" | "manual-or-number" | "skip" | "unknown";

export interface SetupDiagnosisAnswers {
  /** 1. Windows 버전 */
  windowsVersion?: WindowsVersionAnswer;
  /** 2. 매장 기본정보 입력 여부 */
  storeInfoEntered?: StoreInfoEnteredAnswer;
  /** 3. 네이버 메일 보유 여부 */
  hasNaverMail?: NaverMailAnswer;
  /** 4. 촬영용 휴대폰 사용 방식 (전용폰 / 겸용폰 / 미사용 등) */
  capturePhoneMode?: CapturePhoneModeAnswer;
  /** 5. 휴대폰 기종 */
  phoneModel?: PhoneModelAnswer;
  /** 6. 동일 와이파이 연결 여부 */
  sameWifiConnected?: SameWifiAnswer;
  /** 7. 고객 연락처·카톡 일괄 등록 여부 */
  bulkContactsKakao?: BulkContactsKakaoAnswer;
  /** 8. 프린터 점검 여부 */
  printerCheckNeeded?: PrinterCheckAnswer;
}

export type SetupWizardPhase = "diagnosis" | "primary" | "secondary" | "completed";
export type SetupStepTier = "primary" | "secondary";
export type SetupStepStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "skipped"
  | "needs_remote_support"
  | "failed";

export interface SetupStepProgress {
  stepId: string;
  tier: SetupStepTier;
  status: SetupStepStatus;
  recoveryAttempts: number;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  skippedReason?: string;
  remoteSupportRequestedAt?: string;
  updatedAt: string;
}

/** 데이터 전송용 USB 연결 감지 상태 */
export type UsbDetectionState =
  | "idle"
  | "waiting"
  | "charging_only_suspected"
  | "data_connected"
  | "timeout"
  | "unsupported_environment"
  | "error";

export interface UsbDetectionSnapshot {
  state: UsbDetectionState;
  deviceLabel?: string;
  transportKind?: "mtp" | "adb" | "apple_usbmux" | "unknown";
  chargingOnlyHint?: boolean;
  message: string;
  checkedAt: string;
}

/** 5대 표준 폴더 자동 점검/생성 결과 */
export interface StandardFolderItemResult {
  key: string;
  label: string;
  folderName: string;
  fullPath: string;
  status: "existed" | "created" | "failed" | "local_required";
}

export interface StandardFoldersResult {
  state: "ready" | "local_required" | "partial" | "failed";
  driveFallbackUsed: boolean;
  fallbackKind?: "none" | "c_drive" | "local_appdata";
  resolvedRoot: string;
  message: string;
  folders: StandardFolderItemResult[];
  checkedAt: string;
}

/** StoreSettings 안전 반영 결과 */
export interface SafeStoreInfoPatch {
  storeName?: string;
  phone?: string;
  bankName?: string;
  bankAccount?: string;
  bankHolder?: string;
  introduction?: string;
  messageOperatingHours?: string;
  storeDiscountNotice?: string;
  archiveRoot?: string;
  applyMode?: "fill_empty_only" | "confirm_overwrite";
  expectedRevision?: number;
}

export interface SafeStoreInfoResult {
  saved: boolean;
  revision: number;
  appliedFields: string[];
  preservedFields: string[];
  message: string;
}

/** P4 명품 세탁비 계산 기준 (명품 관리비 보험 성격 포함) */
export interface LuxuryPricingCriteria {
  pricingUrl: string;
  baseLaundryPrice: number;
  specialCareRatioPercent: number;
  leatherCareRatioPercent: number;
  /** 명품 의류 관리비 비율 (기본 3% — 100만 원 기준 3만 원) */
  clothingCareFeePercent: number;
  /** 명품 운동화 관리비 비율 (기본 2% — 100만 원 기준 2만 원) */
  shoesCareFeePercent: number;
  discountEnabled: boolean;
  discountTiers: { minTotal: number; percent: number }[];
  note: string;
  updatedAt: string;
}

/** P5 고객 안내 기본 메시지 안전 반영 */
export interface SafeMessagesPatch {
  messages?: Record<string, string>;
  messageTitles?: Record<string, string>;
  messageOperatingHours?: string;
  storeDiscountNotice?: string;
  applyMode?: "fill_empty_only" | "confirm_overwrite";
  expectedRevision?: number;
}

/** P7 기존 V3 무결성 비파괴 점검 결과 */
export interface V3HealthCheckItem {
  key: string;
  label: string;
  status: "ok" | "warning";
  detail: string;
}

export interface V3HealthCheckResult {
  allOk: boolean;
  checkedAt: string;
  summary: string;
  items: V3HealthCheckItem[];
}

/** 1차 자동 복구 -> 2차 원격 지원 / 임시 건너뛰기 안전장치 */
export type SafetyGuardStage = "ready" | "auto_recovering" | "fallback_available" | "resolved";
export type SafetyFallbackAction = "remote_support" | "temporary_skip";

export interface RecoveryAttemptResult {
  stepId: string;
  stepCode: string;
  attempted: boolean;
  recovered: boolean;
  attemptCount: number;
  nextStage: SafetyGuardStage;
  message: string;
  checkedAt: string;
}

export interface RemoteSupportDiagnosticSummary {
  stepId: string;
  stepCode: string;
  wizardId: typeof SETUP_WIZARD_ID;
  displayName: typeof SETUP_WIZARD_DISPLAY_NAME;
  platform: string;
  isLocalWindows: boolean;
  phase: SetupWizardPhase;
  recoveryAttempts: number;
  diagnosis: SetupDiagnosisAnswers;
  contact: typeof REMOTE_SUPPORT_CONTACT;
  copyableText: string;
  generatedAt: string;
}

export interface FallbackActionResult {
  stepId: string;
  stepCode: string;
  action: SafetyFallbackAction;
  accepted: boolean;
  message: string;
  diagnosticSummary?: RemoteSupportDiagnosticSummary;
  recordedAt: string;
}

/** 중간 저장·이어하기용 독립 상태 파일 스키마 */
export interface SetupWizardPersistedState {
  wizardId: typeof SETUP_WIZARD_ID;
  schemaVersion: typeof SETUP_WIZARD_STATE_VERSION;
  officialName: typeof SETUP_WIZARD_OFFICIAL_NAME;
  displayName: typeof SETUP_WIZARD_DISPLAY_NAME;
  phase: SetupWizardPhase;
  currentStepId: string | null;
  diagnosis: SetupDiagnosisAnswers;
  steps: Record<string, SetupStepProgress>;
  luxuryCriteria?: LuxuryPricingCriteria;
  bannerDismissedAt: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface LocalExecutionContext {
  platform: string;
  isLoopback: boolean;
}

/** USB 감지 핸들러 인터페이스 */
export interface UsbDetectorHandler {
  getStatus(ctx?: LocalExecutionContext, phoneModel?: PhoneModelAnswer): Promise<UsbDetectionSnapshot>;
  startWaiting(options?: {
    timeoutMs?: number;
    ctx?: LocalExecutionContext;
    phoneModel?: PhoneModelAnswer;
  }): Promise<UsbDetectionSnapshot>;
  stopWaiting(): Promise<UsbDetectionSnapshot>;
}

/** 1차 자동 복구 -> 2차 원격 지원·임시 건너뛰기 핸들러 인터페이스 */
export interface SafetyGuardHandler {
  runAutoRecovery(
    stepId: string,
    context?: { errorCode?: string; attemptCount?: number; ctx?: LocalExecutionContext },
  ): Promise<RecoveryAttemptResult>;
  requestRemoteSupport(
    stepId: string,
    context?: { note?: string; ctx?: LocalExecutionContext },
  ): Promise<FallbackActionResult>;
  temporarySkip(stepId: string, context?: { reason?: string }): Promise<FallbackActionResult>;
}

/**
 * K99 스마트 접수 V3 반응형 초기 세팅 마법사 (60~70대 고령 점주님 눈높이 문구 및 맞춤형 단계 규칙)
 */

export const SETUP_WIZARD_OFFICIAL_NAME = "K99 스마트 접수 V3 반응형 초기 세팅 마법사" as const;
export const SETUP_WIZARD_DISPLAY_NAME = "K99 스마트 접수 초기 설정 도우미" as const;
export const SETUP_WIZARD_ID = "K99-V3-Setup-Wizard" as const;
export const SETUP_WIZARD_ROUTE_PATH = "/setup-wizard" as const;
export const SETUP_WIZARD_STORAGE_KEY = `k99:setup-wizard:${SETUP_WIZARD_ID}:v1` as const;

export type WindowsVersionAnswer = "win11" | "win10" | "win_legacy" | "other" | "unknown";
export type StoreInfoEnteredAnswer = "done" | "needed" | "unknown";
export type NaverMailAnswer = "yes" | "no" | "unknown";
export type CapturePhoneModeAnswer = "dedicated" | "personal" | "usb" | "wifi" | "both" | "none" | "unknown";
export type PhoneModelAnswer = "galaxy" | "other_android" | "iphone" | "other" | "unknown";
export type SameWifiAnswer = "yes" | "no" | "unknown";
export type BulkContactsKakaoAnswer = "yes" | "later" | "no" | "unknown";
export type PrinterCheckAnswer = "tsc" | "xprinter" | "manual-or-number" | "skip" | "unknown";

export interface SetupDiagnosisAnswers {
  windowsVersion?: WindowsVersionAnswer;
  storeInfoEntered?: StoreInfoEnteredAnswer;
  hasNaverMail?: NaverMailAnswer;
  capturePhoneMode?: CapturePhoneModeAnswer;
  phoneModel?: PhoneModelAnswer;
  sameWifiConnected?: SameWifiAnswer;
  bulkContactsKakao?: BulkContactsKakaoAnswer;
  printerCheckNeeded?: PrinterCheckAnswer;
}

export type DiagnosisQuestionKey = keyof SetupDiagnosisAnswers;

export interface DiagnosisQuestionDefinition {
  order: number;
  key: DiagnosisQuestionKey;
  title: string;
  helperText: string;
  options: readonly { value: string; label: string; hint?: string }[];
}

/** 기초 질문 8개 (간결한 문구) */
export const DIAGNOSIS_QUESTIONS: readonly DiagnosisQuestionDefinition[] = [
  {
    order: 1,
    key: "windowsVersion",
    title: "매장 컴퓨터의 윈도우 버전은 무엇인가요?",
    helperText: "",
    options: [
      { value: "win11", label: "윈도우 11" },
      { value: "win10", label: "윈도우 10" },
      { value: "win_legacy", label: "윈도우 7 · 8 등 이전 버전" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 2,
    key: "storeInfoEntered",
    title: "매장 이름, 전화번호, 계좌번호를 이미 입력하셨나요?",
    helperText: "",
    options: [
      { value: "done", label: "예, 이미 입력함" },
      { value: "needed", label: "아니오, 아직 안 적음" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 3,
    key: "hasNaverMail",
    title: "매장에서 쓰는 네이버 메일 계정이 있으신가요?",
    helperText: "",
    options: [
      { value: "yes", label: "예, 있음" },
      { value: "no", label: "아니오, 없음" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 4,
    key: "capturePhoneMode",
    title: "세탁물 사진을 찍을 휴대폰은 어떻게 사용하시나요?",
    helperText: "",
    options: [
      { value: "dedicated", label: "매장 전용 거치폰 사용" },
      { value: "personal", label: "본인 휴대폰 사용" },
      { value: "both", label: "전용 거치폰 + 본인 휴대폰 모두 사용" },
      { value: "none", label: "휴대폰 촬영 사용 안 함" },
    ],
  },
  {
    order: 5,
    key: "phoneModel",
    title: "연결할 휴대폰 종류는 무엇인가요?",
    helperText: "",
    options: [
      { value: "galaxy", label: "삼성 갤럭시" },
      { value: "other_android", label: "기타 안드로이드" },
      { value: "iphone", label: "애플 아이폰" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 6,
    key: "sameWifiConnected",
    title: "매장 컴퓨터와 휴대폰이 같은 와이파이에 연결되어 있나요?",
    helperText: "",
    options: [
      { value: "yes", label: "예, 같은 와이파이 연결됨" },
      { value: "no", label: "아니오, 다르거나 유선 연결" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 7,
    key: "bulkContactsKakao",
    title: "기존 연락처 데이터를 한 번에 옮겨 두실 건가요?",
    helperText: "",
    options: [
      { value: "yes", label: "예, 옮겨 두기" },
      { value: "later", label: "나중에 하기" },
      { value: "no", label: "사용 안 함" },
    ],
  },
  {
    order: 8,
    key: "printerCheckNeeded",
    title: "세탁 태그 프린터 또는 수기택·번호택 점검이 필요하신가요?",
    helperText: "",
    options: [
      { value: "tsc", label: "TSC 라벨 프린터" },
      { value: "xprinter", label: "Xprinter 라벨 프린터" },
      { value: "manual-or-number", label: "수기택 · 번호택" },
      { value: "skip", label: "건너뛰기" },
    ],
  },
] as const;

export type SetupWizardPhase = "diagnosis" | "primary" | "secondary" | "completed";
export type SetupStepTier = "primary" | "secondary";
export type SetupStepStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "skipped"
  | "needs_remote_support"
  | "failed";

export interface SetupStepDefinition {
  id: string;
  priority: "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7";
  tier: SetupStepTier;
  title: string;
  summary: string;
  usesUsbDetector?: boolean;
  isApplicable: (answers: SetupDiagnosisAnswers) => boolean;
  hiddenReason?: (answers: SetupDiagnosisAnswers) => string;
}

export const WIZARD_STEP_DEFINITIONS: readonly SetupStepDefinition[] = [
  {
    id: "p1-store-and-folders",
    priority: "P1",
    tier: "primary",
    title: "매장 기본 정보 입력",
    summary: "매장 이름, 전화번호, 영업시간 등 매장 기본 정보를 입력합니다.",
    isApplicable: () => true,
  },
  {
    id: "p1-folders-setup",
    priority: "P1",
    tier: "primary",
    title: "5대 보관 폴더 자동 만들기",
    summary: "매장 5대 보관 폴더를 자동으로 생성하고 경로를 연결합니다.",
    isApplicable: () => true,
  },
  {
    id: "p1-wait-videos",
    priority: "P1",
    tier: "primary",
    title: "영상 입력",
    summary: "고객 모니터 대기 영상 및 개별 안내 영상 5종을 지정 폴더에 자동 배치합니다.",
    isApplicable: () => true,
  },
  {
    id: "p2-device-and-connection",
    priority: "P2",
    tier: "primary",
    title: "기기 · 연결 변수 세팅",
    summary: "기기 및 연결 변수를 확인하고 세팅합니다.",
    usesUsbDetector: true,
    isApplicable: () => true,
  },
  {
    id: "p3-general-pricing",
    priority: "P3",
    tier: "primary",
    title: "일반 세탁비 수정",
    summary: "일반 · 프리미엄 세탁비를 확인하고 수정합니다.",
    isApplicable: () => true,
  },
  {
    id: "p4-luxury-pricing",
    priority: "P4",
    tier: "primary",
    title: "명품 세탁비 계산 기준 수정",
    summary: "명품 세탁비 계산 기준을 확인하고 수정합니다.",
    isApplicable: () => true,
  },
  {
    id: "p5-customer-messages",
    priority: "P5",
    tier: "secondary",
    title: "기본 메시지 입력 · 수정",
    summary: "기본 안내 메시지를 확인하고 수정합니다.",
    isApplicable: () => true,
  },
  {
    id: "p6-customer-migration",
    priority: "P6",
    tier: "secondary",
    title: "기존 데이터 이관 · 검색 확인",
    summary: "기존 목록을 불러와 등록하고 검색으로 확인합니다.",
    isApplicable: (a) => a.bulkContactsKakao !== "no",
    hiddenReason: () => "사용 안 함 선택으로 숨김",
  },
  {
    id: "p7-final-check",
    priority: "P7",
    tier: "secondary",
    title: "최종 점검 및 운영 시작",
    summary: "설정 반영 내용을 최종 점검하고 운영을 시작합니다.",
    isApplicable: () => true,
  },
] as const;

export function getStepTitleById(stepId: string | null | undefined): string {
  if (!stepId) return "기초 질문";
  return WIZARD_STEP_DEFINITIONS.find((s) => s.id === stepId)?.title ?? "초기 설정 단계";
}

export function evaluateWizardSteps(answers: SetupDiagnosisAnswers) {
  const activePrimary: SetupStepDefinition[] = [];
  const activeSecondary: SetupStepDefinition[] = [];
  const hiddenSteps: { step: SetupStepDefinition; reason: string }[] = [];

  for (const step of WIZARD_STEP_DEFINITIONS) {
    if (step.isApplicable(answers)) {
      if (step.tier === "primary") activePrimary.push(step);
      else activeSecondary.push(step);
    } else {
      hiddenSteps.push({
        step,
        reason: step.hiddenReason?.(answers) ?? "선택하신 내용에 따라 자동으로 숨겼습니다",
      });
    }
  }

  return { activePrimary, activeSecondary, hiddenSteps };
}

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

export interface SetupWizardState {
  wizardId: typeof SETUP_WIZARD_ID;
  schemaVersion: 1;
  phase: SetupWizardPhase;
  currentStepId: string | null;
  diagnosis: SetupDiagnosisAnswers;
  steps: Record<string, SetupStepProgress>;
  bannerDismissedAt: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface WizardEnvironmentInfo {
  platform: string;
  isLocalLoopback: boolean;
  canRunLocalChecks: boolean;
}

export interface WizardStoreSnapshot {
  settingsRevision: number;
  storeName: string;
  phone: string;
  bankName: string;
  bankAccount: string;
  bankHolder: string;
  introduction?: string;
  messageOperatingHours?: string;
  storeDiscountNotice?: string;
  archiveRoot: string;
  labelPrinter: string;
  laundryTagMode: string;
  pricingUrl?: string;
  customerCount?: number;
  catalogCount?: number;
}

export interface WizardCatalogItem {
  id: string;
  name: string;
  category: string;
  price: number;
  premiumPrice: number;
  revision?: number;
  source?: string;
}

export interface LuxuryPricingCriteria {
  pricingUrl: string;
  baseLaundryPrice: number;
  specialCareRatioPercent: number;
  leatherCareRatioPercent: number;
  clothingCareFeePercent: number;
  shoesCareFeePercent: number;
  discountEnabled: boolean;
  discountTiers: { minTotal: number; percent: number }[];
  note: string;
  updatedAt: string;
}

export interface WizardMessageTemplate {
  key: string;
  title: string;
  defaultTitle: string;
  body: string;
  defaultBody: string;
  isCustomized: boolean;
}

export interface WizardCustomerSearchItem {
  id: string;
  name: string;
  phone: string;
  address: string;
  note: string;
  visits: number;
  lastVisit: string;
}

export interface V3HealthCheckResult {
  allOk: boolean;
  checkedAt: string;
  summary: string;
  items: {
    key: string;
    label: string;
    status: "ok" | "warning";
    detail: string;
  }[];
}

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

export interface DeviceConnectionGuidance {
  captureModeLabel: string;
  phoneModelLabel: string;
  recommendedChannel: "usb" | "wifi" | "both" | "none";
  recommendedTitle: string;
  recommendedDetail: string;
  usbPopupGuide: string;
  chargingCableTips: string[];
  showUsbSection: boolean;
  usbIsOptional: boolean;
}

/**
 * 휴대폰 기종 · 촬영폰 방식 · 동일 와이파이 · OS 조합에 따라 모순 없는 단일 추천 연결 가이드를 계산한다.
 */
export function buildDeviceConnectionGuidance(d: SetupDiagnosisAnswers): DeviceConnectionGuidance {
  const mode = d.capturePhoneMode ?? "dedicated";
  const phone = d.phoneModel ?? "unknown";
  const sameWifi = d.sameWifiConnected === "yes";

  const captureModeLabel =
    mode === "dedicated"
      ? "매장 전용 거치폰"
      : mode === "personal"
        ? "내 휴대폰 겸용"
        : mode === "both"
          ? "둘 다 사용 (전용 거치폰 + 내 휴대폰)"
          : mode === "none"
            ? "휴대폰 촬영 안 씀"
            : "촬영 휴대폰";

  const phoneModelLabel =
    phone === "galaxy"
      ? "삼성 갤럭시"
      : phone === "other_android"
        ? "기타 안드로이드"
        : phone === "iphone"
          ? "애플 아이폰"
          : "휴대폰";

  const usbPopupGuide =
    phone === "iphone"
      ? "아이폰은 정품 라이트닝/USB-C 선을 꽂은 뒤 화면에 뜨는 [이 컴퓨터 신뢰]를 누르고 암호를 입력해 주세요. (USB 디버깅 설정은 필요하지 않습니다.)"
      : phone === "other_android"
        ? "기타 안드로이드 휴대폰은 선을 꽂은 뒤 화면 맨 위 알림바를 내려 [USB 충전 중] → [파일 전송(MTP)]으로 바꿔 주세요."
        : "삼성 갤럭시는 선을 꽂으면 화면에 뜨는 [허용] 또는 [파일 전송] 버튼을 한 번 눌러 주세요.";

  const chargingCableTips =
    phone === "iphone"
      ? [
          "보조배터리용 얇은 충전 전용선은 사진 전송이 안 됩니다. 아이폰 정품/데이터 전송 선으로 바꿔 꽂아 주세요.",
          "같은 와이파이를 쓰시면 USB 선 없이 이리운(Iriun) 무선 연결이 아이폰에서 가장 간편합니다.",
          "아이폰을 USB로 꼭 쓰시려면 윈도우에 iTunes(Apple 기기 드라이버)가 설치되어 있어야 합니다.",
        ]
      : [
          "보조배터리용·차량용 얇은 선은 충전만 됩니다. 휴대폰 정품 데이터 선으로 바꿔 꽂아 주세요.",
          "컴퓨터 앞면보다 본체 뒷면 메인보드 USB 단자에 직접 꽂으면 인식이 훨씬 잘 됩니다.",
          phone === "other_android"
            ? "선을 꽂은 뒤 휴대폰 상단 알림창에서 [파일 전송(MTP)]이 선택되어 있는지 확인해 주세요."
            : "선을 꽂은 뒤 휴대폰 화면의 [허용] 버튼을 눌렀는지 확인해 주세요.",
        ];

  if (mode === "none") {
    return {
      captureModeLabel,
      phoneModelLabel,
      recommendedChannel: "none",
      recommendedTitle: "휴대폰 촬영 미사용 — 카메라·USB 연결 단계를 자동으로 숨겼습니다",
      recommendedDetail: "아래 윈도우 연결 방법과 프린터 확인만 가볍게 살펴보시면 됩니다.",
      usbPopupGuide,
      chargingCableTips,
      showUsbSection: false,
      usbIsOptional: true,
    };
  }

  // 아이폰 + 동일 와이파이 + (겸용 또는 미지정): 무선 와이파이 1순위, USB는 선택
  if (phone === "iphone" && sameWifi && mode !== "dedicated") {
    return {
      captureModeLabel,
      phoneModelLabel,
      recommendedChannel: "wifi",
      recommendedTitle: "추천 연결: 같은 와이파이 무선(Iriun Wi-Fi) 연결 (아이폰 맞춤)",
      recommendedDetail:
        "아이폰과 매장 컴퓨터가 같은 와이파이에 연결되어 있어 선을 꽂지 않고도 이리운 앱만 켜면 바로 촬영됩니다. USB 선 확인은 필요할 때만 선택해 쓰세요.",
      usbPopupGuide,
      chargingCableTips,
      showUsbSection: true,
      usbIsOptional: true,
    };
  }

  // 내 휴대폰 겸용 + 동일 와이파이: 무선 1순위, USB는 선택
  if (mode === "personal" && sameWifi) {
    return {
      captureModeLabel,
      phoneModelLabel,
      recommendedChannel: "wifi",
      recommendedTitle: "추천 연결: 같은 와이파이 무선 연결 (내 휴대폰 겸용 맞춤)",
      recommendedDetail:
        "사장님 본인 휴대폰을 수시로 들고 쓰시므로 같은 와이파이에서 이리운(Iriun) 무선 연결이 가장 편합니다. 화면이 끊길 때만 아래 USB 선 연결을 쓰세요.",
      usbPopupGuide,
      chargingCableTips,
      showUsbSection: true,
      usbIsOptional: true,
    };
  }

  // 둘 다 사용: 역할 분리 명확 안내
  if (mode === "both") {
    return {
      captureModeLabel,
      phoneModelLabel,
      recommendedChannel: "both",
      recommendedTitle: "추천 연결: 전용 거치폰은 USB 상시 연결 · 내 휴대폰은 문자/카톡·보조 촬영",
      recommendedDetail:
        "세탁물 접수 사진은 거치대에 고정한 전용폰(정품 USB 데이터선)으로 안정적으로 찍고, 사장님 휴대폰은 고객 문자·카카오톡 안내에 쓰시면 가장 편합니다.",
      usbPopupGuide,
      chargingCableTips,
      showUsbSection: true,
      usbIsOptional: false,
    };
  }

  // 매장 전용 거치폰 또는 와이파이 다름/유선 PC: 정품 USB 데이터선 1순위
  return {
    captureModeLabel,
    phoneModelLabel,
    recommendedChannel: "usb",
    recommendedTitle:
      mode === "dedicated"
        ? "추천 연결: 정품 데이터 USB 선 상시 연결 (매장 전용 거치폰 맞춤)"
        : "추천 연결: 정품 데이터 USB 선 직접 연결 (와이파이 다름 · 유선 PC 맞춤)",
    recommendedDetail:
      mode === "dedicated"
        ? "매장 전용 거치폰은 충전과 사진 전송이 동시에 되는 정품 USB 선을 꽂아 두시면 배터리 걱정이나 와이파이 끊김 없이 하루 종일 안정적으로 작동합니다."
        : "컴퓨터와 휴대폰의 와이파이가 다르거나 컴퓨터가 유선입니다. 정품 USB 데이터선으로 직접 꽂으시면 끊김 없이 바로 촬영됩니다.",
    usbPopupGuide,
    chargingCableTips,
    showUsbSection: true,
    usbIsOptional: false,
  };
}

/**
 * 진단 응답 변경 시 이전 분기의 단계 상태와 숨겨진 currentStepId를 정리한다.
 */
export function reconcileClientWizardState(
  prev: SetupWizardState,
  incoming: SetupDiagnosisAnswers,
  options?: { phase?: SetupWizardPhase; currentStepId?: string | null },
): SetupWizardState {
  const nextDiag: SetupDiagnosisAnswers = { ...prev.diagnosis, ...incoming };
  const nextSteps = { ...prev.steps };

  const deviceKeys: (keyof SetupDiagnosisAnswers)[] = [
    "windowsVersion",
    "phoneModel",
    "capturePhoneMode",
    "sameWifiConnected",
    "hasNaverMail",
    "printerCheckNeeded",
  ];
  const deviceChanged = deviceKeys.some((k) => incoming[k] !== undefined && incoming[k] !== prev.diagnosis[k]);
  if (deviceChanged && nextSteps["p2-device-and-connection"]) {
    delete nextSteps["p2-device-and-connection"];
  }

  if (
    incoming.storeInfoEntered !== undefined &&
    incoming.storeInfoEntered !== prev.diagnosis.storeInfoEntered &&
    nextSteps["p1-store-and-folders"]?.status === "failed"
  ) {
    delete nextSteps["p1-store-and-folders"];
  }

  if (incoming.bulkContactsKakao === "no" && nextSteps["p6-customer-migration"]) {
    delete nextSteps["p6-customer-migration"];
  }

  const nextPhase = options?.phase ?? prev.phase;
  let nextCurrentStepId = options?.currentStepId !== undefined ? options.currentStepId : prev.currentStepId;
  if (nextCurrentStepId === "p6-customer-migration" && nextDiag.bulkContactsKakao === "no") {
    nextCurrentStepId = "p7-final-check";
  }

  return {
    ...prev,
    diagnosis: nextDiag,
    phase: nextPhase,
    currentStepId: nextCurrentStepId,
    completedAt: nextPhase === "completed" ? (prev.completedAt ?? new Date().toISOString()) : null,
    steps: nextSteps,
    updatedAt: new Date().toISOString(),
  };
}

export type UsbDetectionState =
  | "idle"
  | "waiting"
  | "charging_only_suspected"
  | "data_connected"
  | "timeout"
  | "unsupported_environment"
  | "error";

export const USB_STATE_KOREAN_LABEL: Record<UsbDetectionState, { label: string; tone: string }> = {
  idle: { label: "확인 전", tone: "bg-muted text-foreground border-border" },
  waiting: { label: "연결선 기다리는 중", tone: "bg-blue-50 text-blue-900 border-blue-300" },
  charging_only_suspected: { label: "충전 전용선 확인 필요", tone: "bg-amber-50 text-amber-950 border-amber-400" },
  data_connected: { label: "연결 완료", tone: "bg-emerald-50 text-emerald-900 border-emerald-400" },
  timeout: { label: "시간 초과 (다시 확인)", tone: "bg-amber-50 text-amber-950 border-amber-400" },
  unsupported_environment: { label: "매장 컴퓨터에서 확인 필요", tone: "bg-amber-50 text-amber-950 border-amber-400" },
  error: { label: "다시 확인 필요", tone: "bg-amber-50 text-amber-950 border-amber-400" },
};

export interface UsbDetectionSnapshot {
  state: UsbDetectionState;
  deviceLabel?: string;
  transportKind?: "mtp" | "adb" | "apple_usbmux" | "unknown";
  chargingOnlyHint?: boolean;
  message: string;
  checkedAt: string;
}

export type SafetyGuardStage = "ready" | "auto_recovering" | "fallback_available" | "resolved";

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
  contact: {
    teamName: string;
    hours: string;
    guide: string;
  };
  copyableText: string;
  generatedAt: string;
}

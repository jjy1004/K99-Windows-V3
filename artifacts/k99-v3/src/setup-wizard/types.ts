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

/** 기초 진단 8문 8답 (컴퓨터를 전혀 모르는 60~70대 점주님 기준 쉬운 일상어) */
export const DIAGNOSIS_QUESTIONS: readonly DiagnosisQuestionDefinition[] = [
  {
    order: 1,
    key: "windowsVersion",
    title: "지금 쓰시는 매장 컴퓨터는 어떤 윈도우인가요?",
    helperText: "잘 모르셔도 괜찮습니다. [잘 모르겠음]을 누르시면 가장 안전한 방법으로 안내해 드립니다.",
    options: [
      { value: "win11", label: "윈도우 11 (최신 컴퓨터)" },
      { value: "win10", label: "윈도우 10 (보통 매장 컴퓨터)" },
      { value: "win_legacy", label: "예전 윈도우 (윈도우 7 · 8 등)" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 2,
    key: "storeInfoEntered",
    title: "매장 이름, 전화번호, 계좌번호를 이미 적어 두셨나요?",
    helperText: "이미 적어 두셨다면 이 단계는 자동으로 건너뛰고 기존 내용을 그대로 지켜 드립니다.",
    options: [
      { value: "done", label: "예, 이미 적어 두었습니다 (건너뛰기)" },
      { value: "needed", label: "아니오, 아직 안 적었습니다" },
      { value: "unknown", label: "잘 모르겠음 (확인해 보기)" },
    ],
  },
  {
    order: 3,
    key: "hasNaverMail",
    title: "매장에서 쓰는 네이버 메일 계정이 이미 있으신가요?",
    helperText: "이미 있으시면 네이버 메일 준비 단계는 자동으로 건너뜁니다.",
    options: [
      { value: "yes", label: "예, 이미 있습니다 (자동 건너뛰기)" },
      { value: "no", label: "아니오, 없습니다 (안내 필요)" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 4,
    key: "capturePhoneMode",
    title: "세탁물 사진을 찍을 휴대폰은 어떻게 쓰실 건가요?",
    helperText: "매장에 고정해 두는 전용 거치폰인지, 본인 휴대폰을 같이 쓰시는지, 둘 다 쓰시는지 골라 주세요.",
    options: [
      { value: "dedicated", label: "매장 전용 거치폰을 씁니다" },
      { value: "personal", label: "내 휴대폰을 같이 씁니다 (겸용)" },
      { value: "both", label: "둘 다 씁니다 (전용 거치폰 + 내 휴대폰)" },
      { value: "none", label: "휴대폰 촬영은 안 씁니다 (촬영 단계 숨김)" },
    ],
  },
  {
    order: 5,
    key: "phoneModel",
    title: "매장에서 연결해 쓰실 휴대폰은 어떤 종류인가요?",
    helperText: "갤럭시·기타 안드로이드·아이폰에 따라 화면에 뜨는 허용 버튼과 추천 연결 방법이 다릅니다.",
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
    title: "매장 컴퓨터와 휴대폰이 같은 와이파이(인터넷 공유기)에 연결되어 있나요?",
    helperText: "같은 와이파이라면 무선 연결이 가능하고, 다르거나 유선 컴퓨터라면 정품 연결선(데이터선)을 추천합니다.",
    options: [
      { value: "yes", label: "예, 같은 와이파이에 연결됨" },
      { value: "no", label: "아니오, 다르거나 컴퓨터가 유선임" },
      { value: "unknown", label: "잘 모르겠음" },
    ],
  },
  {
    order: 7,
    key: "bulkContactsKakao",
    title: "기존 고객 전화번호를 휴대폰과 카카오톡에 한 번에 옮겨 두실 건가요?",
    helperText: "원하시면 저장된 고객 명부를 안전하게 확인해 휴대폰 연락처 파일로 만들어 드립니다.",
    options: [
      { value: "yes", label: "예, 같이 옮겨 두겠습니다" },
      { value: "later", label: "나중에 천천히 하겠습니다" },
      { value: "no", label: "필요 없습니다 (단계 숨김)" },
    ],
  },
  {
    order: 8,
    key: "printerCheckNeeded",
    title: "세탁 태그를 뽑는 프린터나 수기택·번호택 점검이 필요하신가요?",
    helperText: "지금 쓰시는 인쇄 설정은 건드리지 않고, 고르신 방식이 잘 준비되었는지만 확인합니다.",
    options: [
      { value: "tsc", label: "TSC 라벨 프린터 점검" },
      { value: "xprinter", label: "Xprinter 라벨 프린터 점검" },
      { value: "manual-or-number", label: "수기택 · 번호택 사용" },
      { value: "skip", label: "지금은 건너뛰기" },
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
    title: "P1. 매장 기본 정보 입력 · 5대 보관 폴더",
    summary: "매장 이름·연락처·주소·영업시간을 안전하게 채우고 5개 표준 폴더(1. 세탁 접수 사진 ~ 5. 기타)를 자동으로 만듭니다.",
    isApplicable: () => true,
  },
  {
    id: "p2-device-and-connection",
    priority: "P2",
    tier: "primary",
    title: "P2. 기기 · 연결 변수 세팅",
    summary: "컴퓨터 윈도우 버전과 휴대폰 종류에 맞춰 와이파이, 이리운 카메라 시험 촬영, 휴대폰 연결 방법을 안내합니다.",
    usesUsbDetector: true,
    isApplicable: () => true,
  },
  {
    id: "p3-general-pricing",
    priority: "P3",
    tier: "primary",
    title: "P3. 일반 세탁비 수정",
    summary: "매장 기본 세탁 요금(일반 · 프리미엄)을 큰 글씨로 확인하고 수정해 V3 요금표에 바로 반영합니다.",
    isApplicable: () => true,
  },
  {
    id: "p4-luxury-pricing",
    priority: "P4",
    tier: "primary",
    title: "P4. 명품 세탁비 계산 기준 수정",
    summary: "명품 세탁비 계산기와 연동되는 기본 세탁비·특수케어 비율·매장 할인 기준을 확인하고 V3와 맞춥니다.",
    isApplicable: () => true,
  },
  {
    id: "p5-customer-messages",
    priority: "P5",
    tier: "secondary",
    title: "P5. 고객 안내 기본 메시지 입력 · 수정",
    summary: "접수·출고·할인·매장 안내 문구를 확인하고 수정합니다. 이미 적어 두신 기존 문구는 임의로 덮어쓰지 않습니다.",
    isApplicable: () => true,
  },
  {
    id: "p6-customer-migration",
    priority: "P6",
    tier: "secondary",
    title: "P6. 기존 고객 데이터 심기(이관) · 검색 확인",
    summary: "기존 고객 이름·전화번호·방문 메모를 안전하게 불러와 V3 고객 목록에 등록하고 검색으로 바로 확인합니다.",
    isApplicable: (a) => a.bulkContactsKakao !== "no",
    hiddenReason: () => "기존 고객 데이터 등록을 사용하지 않으시므로 자동으로 숨겼습니다",
  },
  {
    id: "p7-final-check",
    priority: "P7",
    tier: "secondary",
    title: "P7. 최종 점검 및 운영 시작",
    summary: "P1~P6 반영 내용과 기존 V3 기능(접수·결제·태그 발행·SQLite DB·이중 모니터) 정상 여부를 확인하고 영업을 시작합니다.",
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

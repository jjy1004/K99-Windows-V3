import { loadWizardState, saveWizardState } from "./storage";
import {
  REMOTE_SUPPORT_CONTACT,
  SETUP_WIZARD_DISPLAY_NAME,
  SETUP_WIZARD_ID,
  type FallbackActionResult,
  type LocalExecutionContext,
  type RecoveryAttemptResult,
  type RemoteSupportDiagnosticSummary,
  type SafetyGuardHandler,
  type UsbDetectionSnapshot,
  type UsbDetectorHandler,
} from "./types";
import {
  checkIriunForWizard,
  detectUsbDataConnection,
  ensureStandardFolders,
  isLocalWindowsContext,
  previewCustomerContactsForVcf,
} from "./windows-ops";

const DIAGNOSIS_LABEL: Record<string, string> = {
  win11: "윈도우 11",
  win10: "윈도우 10",
  win_legacy: "윈도우 7·8 등 구형",
  other: "기타",
  unknown: "잘 모르겠음",
  done: "이미 입력함",
  needed: "아직 입력 전",
  yes: "예",
  no: "아니오",
  later: "나중에 진행",
  dedicated: "매장 전용 거치폰 사용",
  personal: "내 휴대폰 겸용 사용",
  both: "둘 다 사용 (전용 거치폰 + 내 휴대폰)",
  none: "촬영폰 사용 안 함",
  galaxy: "삼성 갤럭시",
  other_android: "기타 안드로이드",
  iphone: "애플 아이폰",
  tsc: "TSC 라벨 프린터",
  xprinter: "Xprinter 라벨 프린터",
  "manual-or-number": "수기택·번호택 사용",
  skip: "지금은 건너뛰기",
};

const STEP_TITLE_MAP: Record<string, string> = {
  "p1-store-and-folders": "P1. 매장 기본 정보 입력 · 5대 보관 폴더",
  "p2-device-and-connection": "P2. 기기 · 연결 변수 세팅",
  "p3-general-pricing": "P3. 일반 세탁비 수정",
  "p4-luxury-pricing": "P4. 명품 세탁비 계산 기준 수정",
  "p5-customer-messages": "P5. 고객 안내 기본 메시지 입력 · 수정",
  "p6-customer-migration": "P6. 기존 고객 데이터 심기(이관)",
  "p7-final-check": "P7. 최종 점검 및 운영 시작",
  "primary-store-info": "매장 기본정보 입력",
  "primary-folders": "5개 기본 보관 폴더 만들기",
  "primary-capture-phone": "촬영용 휴대폰 선 연결 확인",
  "primary-iriun-test": "카메라 화면 확인 및 시험 촬영",
  "primary-printer-check": "세탁 태그 프린터 확인",
  "secondary-naver-mail": "네이버 메일 준비",
  "secondary-phone-link": "컴퓨터와 휴대폰 연결 안내",
  "secondary-contacts-vcf": "고객 연락처 옮기기 및 카카오톡 친구 추가",
};

function koreanLabel(value: string | undefined): string {
  if (!value) return "아직 선택 안 함";
  return DIAGNOSIS_LABEL[value] ?? value;
}

export function formatWizardStepCode(stepId: string): string {
  const normalized = stepId.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `K99-SW-${normalized || "GENERAL"}`;
}

export function buildDiagnosticSummary(options: {
  stepId: string;
  baseDataRoot?: string;
  ctx?: LocalExecutionContext;
  note?: string;
}): RemoteSupportDiagnosticSummary {
  const loaded = loadWizardState(options.baseDataRoot);
  const stepCode = formatWizardStepCode(options.stepId);
  const stepName = STEP_TITLE_MAP[options.stepId] ?? "초기 설정 확인";
  const step = loaded.state.steps[options.stepId];
  const platform = options.ctx?.platform ?? process.platform;
  const isLocalWindows = isLocalWindowsContext(options.ctx);
  const generatedAt = new Date().toISOString();

  const diagnosisLines = [
    `1) 윈도우 버전: ${koreanLabel(loaded.state.diagnosis.windowsVersion)}`,
    `2) 매장 기본정보: ${koreanLabel(loaded.state.diagnosis.storeInfoEntered)}`,
    `3) 네이버 메일: ${koreanLabel(loaded.state.diagnosis.hasNaverMail)}`,
    `4) 촬영폰 방식: ${koreanLabel(loaded.state.diagnosis.capturePhoneMode)}`,
    `5) 휴대폰 종류: ${koreanLabel(loaded.state.diagnosis.phoneModel)}`,
    `6) 같은 와이파이: ${koreanLabel(loaded.state.diagnosis.sameWifiConnected)}`,
    `7) 고객 연락처·카톡 등록: ${koreanLabel(loaded.state.diagnosis.bulkContactsKakao)}`,
    `8) 프린터 점검: ${koreanLabel(loaded.state.diagnosis.printerCheckNeeded)}`,
  ];

  const copyableText = [
    `[${SETUP_WIZARD_DISPLAY_NAME} 도움 요청 요약]`,
    `• 멈춘 단계 번호: ${stepCode}`,
    `• 멈춘 단계 이름: ${stepName}`,
    `• 실행 위치: ${isLocalWindows ? "매장 윈도우 컴퓨터" : "미리보기 화면"}`,
    `• 자동 해결 시도 횟수: ${step?.recoveryAttempts ?? 0}회`,
    step?.lastErrorMessage ? `• 화면 안내 내용: ${step.lastErrorMessage}` : null,
    options.note ? `• 점주님 메모: ${options.note}` : null,
    `• 기초 질문 선택 내용:`,
    ...diagnosisLines,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    stepId: options.stepId,
    stepCode,
    wizardId: SETUP_WIZARD_ID,
    displayName: SETUP_WIZARD_DISPLAY_NAME,
    platform,
    isLocalWindows,
    phase: loaded.state.phase,
    recoveryAttempts: step?.recoveryAttempts ?? 0,
    diagnosis: loaded.state.diagnosis,
    contact: REMOTE_SUPPORT_CONTACT,
    copyableText,
    generatedAt,
  };
}

export function createUsbDetectorHandler(options: {
  detect?: typeof detectUsbDataConnection;
} = {}): UsbDetectorHandler {
  const detect = options.detect ?? detectUsbDataConnection;
  let waiting = false;
  let waitAttempts = 0;

  return {
    async getStatus(ctx, phoneModel): Promise<UsbDetectionSnapshot> {
      if (!isLocalWindowsContext(ctx)) {
        return detect({ ctx, waitAttempts, phoneModel });
      }
      if (!waiting) {
        return {
          state: "idle",
          message: "아직 확인을 시작하지 않았습니다. 휴대폰을 선으로 꽂은 뒤 [휴대폰 연결 확인 시작]을 눌러 주세요.",
          checkedAt: new Date().toISOString(),
        };
      }
      waitAttempts++;
      return detect({ ctx, waitAttempts, phoneModel });
    },

    async startWaiting(opts): Promise<UsbDetectionSnapshot> {
      waiting = true;
      waitAttempts = 1;
      return detect({ ctx: opts?.ctx, waitAttempts, phoneModel: opts?.phoneModel });
    },

    async stopWaiting(): Promise<UsbDetectionSnapshot> {
      waiting = false;
      waitAttempts = 0;
      return {
        state: "idle",
        message: "휴대폰 연결 확인을 잠시 멈추었습니다.",
        checkedAt: new Date().toISOString(),
      };
    },
  };
}

export function createSafetyGuardHandler(options: {
  baseDataRoot?: string;
} = {}): SafetyGuardHandler {
  return {
    async runAutoRecovery(stepId, context): Promise<RecoveryAttemptResult> {
      const checkedAt = new Date().toISOString();
      const stepCode = formatWizardStepCode(stepId);
      const loaded = loadWizardState(options.baseDataRoot);
      const prev = loaded.state.steps[stepId];
      const attemptCount = (context?.attemptCount ?? prev?.recoveryAttempts ?? 0) + 1;

      let recovered = false;
      let message =
        "괜찮습니다! 자동으로 바로 해결되지 않았습니다. 아래 [원격 도움 요청 보기]를 누르시거나 [나중에 설정하고 바로 시작하기]로 접수 업무를 먼저 시작하실 수 있습니다.";

      if (stepId === "primary-folders" || stepId === "p1-store-and-folders") {
        const folderResult = ensureStandardFolders({ ctx: context?.ctx });
        recovered = folderResult.state === "ready";
        message = recovered
          ? `자동으로 해결되었습니다! ${folderResult.message}`
          : `다시 확인한 결과: ${folderResult.message}`;
      } else if (stepId === "primary-capture-phone" || stepId === "p2-device-and-connection") {
        const usbResult = await detectUsbDataConnection({
          ctx: context?.ctx,
          waitAttempts: attemptCount,
          phoneModel: loaded.state.diagnosis.phoneModel,
        });
        recovered = usbResult.state === "data_connected";
        message = recovered
          ? `자동으로 해결되었습니다! ${usbResult.message}`
          : `다시 확인한 결과: ${usbResult.message}`;
      } else if (stepId === "primary-iriun-test") {
        const iriunResult = await checkIriunForWizard(context?.ctx);
        recovered = iriunResult.state === "running" || iriunResult.state === "started";
        message = recovered
          ? `자동으로 해결되었습니다! ${iriunResult.message}`
          : `다시 확인한 결과: ${iriunResult.message}`;
      } else if (stepId === "secondary-contacts-vcf" || stepId === "p6-customer-migration") {
        const preview = previewCustomerContactsForVcf(options.baseDataRoot);
        recovered = preview.ok;
        message = preview.ok
          ? `자동으로 해결되었습니다! ${preview.message}`
          : `다시 확인한 결과: ${preview.message}`;
      }

      saveWizardState(
        {
          ...loaded.state,
          steps: {
            ...loaded.state.steps,
            [stepId]: {
              stepId,
              tier: prev?.tier ?? (stepId.startsWith("secondary-") ? "secondary" : "primary"),
              status: recovered ? "completed" : "failed",
              recoveryAttempts: attemptCount,
              lastErrorCode: recovered ? undefined : stepCode,
              lastErrorMessage: recovered ? undefined : message,
              updatedAt: checkedAt,
            },
          },
        },
        options.baseDataRoot,
      );

      return {
        stepId,
        stepCode,
        attempted: true,
        recovered,
        attemptCount,
        nextStage: recovered ? "resolved" : "fallback_available",
        message,
        checkedAt,
      };
    },

    async requestRemoteSupport(stepId, context): Promise<FallbackActionResult> {
      const recordedAt = new Date().toISOString();
      const stepCode = formatWizardStepCode(stepId);
      const loaded = loadWizardState(options.baseDataRoot);
      const prev = loaded.state.steps[stepId];

      saveWizardState(
        {
          ...loaded.state,
          steps: {
            ...loaded.state.steps,
            [stepId]: {
              stepId,
              tier: prev?.tier ?? (stepId.startsWith("secondary-") ? "secondary" : "primary"),
              status: "needs_remote_support",
              recoveryAttempts: prev?.recoveryAttempts ?? 0,
              lastErrorCode: stepCode,
              lastErrorMessage: prev?.lastErrorMessage,
              remoteSupportRequestedAt: recordedAt,
              updatedAt: recordedAt,
            },
          },
        },
        options.baseDataRoot,
      );

      const diagnosticSummary = buildDiagnosticSummary({
        stepId,
        baseDataRoot: options.baseDataRoot,
        ctx: context?.ctx,
        note: context?.note,
      });

      return {
        stepId,
        stepCode,
        action: "remote_support",
        accepted: true,
        message: "도움 요청 내용을 준비했습니다. 아래 큰 번호와 내용을 복사해 지원센터에 알려 주시면 바로 도와드립니다.",
        diagnosticSummary,
        recordedAt,
      };
    },

    async temporarySkip(stepId, context): Promise<FallbackActionResult> {
      const recordedAt = new Date().toISOString();
      const stepCode = formatWizardStepCode(stepId);
      const loaded = loadWizardState(options.baseDataRoot);
      const prev = loaded.state.steps[stepId];

      saveWizardState(
        {
          ...loaded.state,
          steps: {
            ...loaded.state.steps,
            [stepId]: {
              stepId,
              tier: prev?.tier ?? (stepId.startsWith("secondary-") ? "secondary" : "primary"),
              status: "skipped",
              recoveryAttempts: prev?.recoveryAttempts ?? 0,
              skippedReason: context?.reason ?? "나중에 설정하고 바로 시작하기",
              updatedAt: recordedAt,
            },
          },
        },
        options.baseDataRoot,
      );

      return {
        stepId,
        stepCode,
        action: "temporary_skip",
        accepted: true,
        message: "이 단계는 나중에 하도록 저장했습니다. 지금 바로 접수 화면을 사용하실 수 있습니다.",
        recordedAt,
      };
    },
  };
}

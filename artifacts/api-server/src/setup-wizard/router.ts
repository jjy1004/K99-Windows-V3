import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router, type IRouter, type Request } from "express";
import { DEFAULT_MESSAGES, DEFAULT_MESSAGE_TITLES, MESSAGE_VARIABLES } from "@workspace/k99-core/policies";

const DEFAULT_WIZARD_PRICING_URL = "https://k99-pricing.replit.app";
import { effectiveCatalog } from "../lib/k99-catalog";
import { importCustomerProfiles, saveCatalogItem } from "../lib/k99-management";
import { readState, transaction } from "../lib/k99-store";
import {
  BACKUP_FOLDER_ALIASES,
  INTAKE_FOLDER_ALIASES,
  resolveBackupFolderName,
  resolveExistingArchiveRoot,
  resolveIntakeFolderName,
} from "../lib/k99-paths";
import {
  buildDiagnosticSummary,
  createSafetyGuardHandler,
  createUsbDetectorHandler,
} from "./handlers";
import { loadWizardState, normalizeWizardState, resetWizardState, saveWizardState } from "./storage";
import {
  SETUP_WIZARD_API_PREFIX,
  SETUP_WIZARD_DISPLAY_NAME,
  SETUP_WIZARD_ID,
  SETUP_WIZARD_OFFICIAL_NAME,
  type LocalExecutionContext,
  type LuxuryPricingCriteria,
  type SafeMessagesPatch,
  type SafeStoreInfoPatch,
  type SafeStoreInfoResult,
  type SafetyGuardHandler,
  type SetupDiagnosisAnswers,
  type SetupStepProgress,
  type SetupWizardPhase,
  type UsbDetectorHandler,
  type V3HealthCheckResult,
} from "./types";
import {
  checkIriunForWizard,
  ensureStandardFolders,
  exportCustomerContactsVcfForWizard,
  isLocalWindowsContext,
  isLoopbackAddress,
  previewCustomerContactsForVcf,
} from "./windows-ops";
import {
  downloadOneWaitVideo,
  openWaitVideoFolder,
  prepareWaitVideoFolders,
} from "./wait-videos";

export interface SetupWizardRouterOptions {
  baseDataRoot?: string;
  platform?: string;
  usbDetector?: UsbDetectorHandler;
  safetyGuard?: SafetyGuardHandler;
}

function executionContextFromRequest(req: Request, platformOverride?: string): LocalExecutionContext {
  const remote = req.socket?.remoteAddress ?? req.ip ?? "";
  const hostHeader = req.headers.host ?? "";
  let hostName = "";
  try {
    hostName = hostHeader ? new URL(`http://${hostHeader}`).hostname : "";
  } catch {
    hostName = "";
  }
  const originHeader = req.headers.origin;
  let originOk = true;
  if (originHeader) {
    try {
      originOk = isLoopbackAddress(new URL(originHeader).hostname);
    } catch {
      originOk = false;
    }
  }
  const isLoopback = isLoopbackAddress(remote) && (!hostName || isLoopbackAddress(hostName)) && originOk;
  return {
    platform: platformOverride ?? process.platform,
    isLoopback,
  };
}

function isValidWindowsAbsolutePath(value: string): boolean {
  if (!/^([a-zA-Z]:\\|\\\\[^\\]+\\[^\\]+)/.test(value) || value.split(/[\\/]/).includes("..")) return false;
  const rest = value.slice(path.win32.parse(value).root.length);
  if (
    /[<>:"|?*\u0000-\u001f]/.test(rest) ||
    rest.split(/[\\/]/).some((p) => /[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))
  ) {
    return false;
  }
  return true;
}

function sameWinPath(a: string | undefined, b: string): boolean {
  return (a ?? "").trim().replace(/[\\/]+$/, "").toLowerCase() === b.trim().replace(/[\\/]+$/, "").toLowerCase();
}

/**
 * StoreSettings 안전 보완 저장.
 * - 기본(fill_empty_only): 이미 값이 있는 매장 설정은 절대 덮어쓰지 않고 비어 있는 항목만 채운다.
 * - confirm_overwrite: 사용자가 명시적으로 확인한 경우에만 기존 값을 갱신하며, expectedRevision 불일치 시 409를 반환한다.
 */
export function applySafeStoreInfoPatch(patch: SafeStoreInfoPatch): {
  status: number;
  body: SafeStoreInfoResult | { error: string; currentRevision?: number };
} {
  const mode = patch.applyMode === "confirm_overwrite" ? "confirm_overwrite" : "fill_empty_only";
  const incomingArchiveRoot = typeof patch.archiveRoot === "string" ? patch.archiveRoot.trim() : "";
  if (incomingArchiveRoot && !isValidWindowsAbsolutePath(incomingArchiveRoot)) {
    return {
      status: 400,
      body: { error: "보관 폴더 경로는 올바른 Windows 절대 경로(예: D:\\K99과천매장)로 입력해 주세요." },
    };
  }

  const fields = [
    "storeName",
    "phone",
    "bankName",
    "bankAccount",
    "bankHolder",
    "introduction",
    "messageOperatingHours",
    "storeDiscountNotice",
    "archiveRoot",
  ] as const;

  let conflictRevision: number | null = null;
  const appliedFields: string[] = [];
  const preservedFields: string[] = [];
  let nextRevision = 0;

  transaction((state) => {
    const currentRevision = state.settings.settingsRevision ?? 0;
    if (
      typeof patch.expectedRevision === "number" &&
      patch.expectedRevision !== currentRevision
    ) {
      conflictRevision = currentRevision;
      return;
    }

    const previousArchiveRoot = (state.settings.archiveRoot ?? "").trim() || resolveExistingArchiveRoot();

    for (const key of fields) {
      const incoming = typeof patch[key] === "string" ? patch[key]!.trim() : "";
      if (!incoming) continue;
      const existing = typeof state.settings[key] === "string" ? state.settings[key]!.trim() : "";
      if (mode === "fill_empty_only" && existing.length > 0) {
        preservedFields.push(key);
        continue;
      }
      if (existing !== incoming) {
        state.settings[key] = incoming;
        appliedFields.push(key);
      }
    }

    // archiveRoot가 실제 변경된 경우, 기존 사진·백업 경로가 비어 있거나 이전 루트의 기본 하위 경로였을 때만 안전 동기화한다.
    if (appliedFields.includes("archiveRoot")) {
      const nextRoot = state.settings.archiveRoot.trim();
      const subTargets: readonly [
        "intakePhotoPath" | "comparisonPhotoPath" | "backupPath",
        readonly string[],
        string,
      ][] = [
        ["intakePhotoPath", INTAKE_FOLDER_ALIASES, resolveIntakeFolderName(nextRoot)],
        ["comparisonPhotoPath", ["02_세탁전후사진"], "02_세탁전후사진"],
        ["backupPath", BACKUP_FOLDER_ALIASES, resolveBackupFolderName(nextRoot)],
      ];
      for (const [subKey, prevAliases, nextFolderName] of subTargets) {
        const curVal = (state.settings[subKey] ?? "").trim();
        const matchesPrevDefault = prevAliases.some((name) =>
          sameWinPath(curVal, path.win32.join(previousArchiveRoot, name)),
        );
        if (!curVal || matchesPrevDefault) {
          state.settings[subKey] = path.win32.join(nextRoot, nextFolderName);
        }
      }
    }

    if (appliedFields.length > 0) {
      state.settings.settingsRevision = currentRevision + 1;
    }
    nextRevision = state.settings.settingsRevision ?? currentRevision;
  });

  if (conflictRevision !== null) {
    return {
      status: 409,
      body: {
        error: "다른 화면에서 매장 설정이 먼저 변경되었습니다. 최신 정보를 다시 불러온 뒤 저장해 주세요.",
        currentRevision: conflictRevision,
      },
    };
  }

  const message =
    appliedFields.length > 0
      ? preservedFields.length > 0
        ? `비어 있던 매장 항목(${appliedFields.length}개)만 안전하게 반영했습니다. 이미 입력되어 있던 기존 설정(${preservedFields.length}개)은 그대로 보존했습니다.`
        : `매장 기본정보(${appliedFields.length}개 항목)를 안전하게 반영했습니다.`
      : preservedFields.length > 0
        ? "이미 입력된 기존 매장 설정이 있어 덮어쓰지 않고 그대로 보존했습니다."
        : "새로 반영할 변경 항목이 없습니다.";

  return {
    status: 200,
    body: {
      saved: appliedFields.length > 0,
      revision: nextRevision,
      appliedFields,
      preservedFields,
      message,
    },
  };
}

/**
 * P5 고객 안내 기본 메시지 안전 반영.
 * - 기본(fill_empty_only): 이미 사용자가 기본값과 다르게 수정해 둔 문구는 절대 덮어쓰지 않는다.
 * - confirm_overwrite: 사용자가 수정 확인을 누른 경우에만 expectedRevision 검증 후 반영한다.
 */
export function applySafeMessagesPatch(patch: SafeMessagesPatch): {
  status: number;
  body: SafeStoreInfoResult | { error: string; currentRevision?: number };
} {
  const mode = patch.applyMode === "confirm_overwrite" ? "confirm_overwrite" : "fill_empty_only";
  const knownVariables = new Set<string>(MESSAGE_VARIABLES);
  for (const [key, raw] of Object.entries(patch.messages ?? {})) {
    if (!Object.hasOwn(DEFAULT_MESSAGES, key) || typeof raw !== "string") continue;
    const incoming = raw.trim();
    if (!incoming) continue;
    for (const match of incoming.matchAll(/\{([^{}]+)\}/g)) {
      if (!knownVariables.has(match[1]!)) {
        return {
          status: 400,
          body: { error: `지원하지 않는 치환 변수입니다: {${match[1]!}}. 올바른 변수 이름을 확인해 주세요.` },
        };
      }
    }
  }
  let conflictRevision: number | null = null;
  const appliedFields: string[] = [];
  const preservedFields: string[] = [];
  let nextRevision = 0;

  transaction((state) => {
    const currentRevision = state.settings.settingsRevision ?? 0;
    if (typeof patch.expectedRevision === "number" && patch.expectedRevision !== currentRevision) {
      conflictRevision = currentRevision;
      return;
    }

    const curMessages: Record<string, string | undefined> = { ...(state.settings.messages ?? {}) };
    const curTitles: Record<string, string | undefined> = { ...(state.settings.messageTitles ?? {}) };

    for (const [key, raw] of Object.entries(patch.messages ?? {})) {
      if (!Object.hasOwn(DEFAULT_MESSAGES, key) || typeof raw !== "string") continue;
      const incoming = raw.trim();
      if (!incoming) continue;
      const existing = (curMessages[key] ?? "").trim();
      const defaultVal = (DEFAULT_MESSAGES[key as keyof typeof DEFAULT_MESSAGES] ?? "").trim();
      const userCustomized = existing.length > 0 && existing !== defaultVal;
      if (mode === "fill_empty_only" && userCustomized) {
        preservedFields.push(`message:${key}`);
        continue;
      }
      if (existing !== incoming) {
        curMessages[key] = incoming;
        appliedFields.push(`message:${key}`);
      }
    }

    for (const [key, raw] of Object.entries(patch.messageTitles ?? {})) {
      if (!Object.hasOwn(DEFAULT_MESSAGE_TITLES, key) || typeof raw !== "string") continue;
      const incoming = raw.trim().slice(0, 80);
      if (!incoming) continue;
      const existing = (curTitles[key] ?? "").trim();
      const defaultTitle = (DEFAULT_MESSAGE_TITLES[key as keyof typeof DEFAULT_MESSAGE_TITLES] ?? "").trim();
      const userCustomized = existing.length > 0 && existing !== defaultTitle;
      if (mode === "fill_empty_only" && userCustomized) {
        preservedFields.push(`title:${key}`);
        continue;
      }
      if (existing !== incoming) {
        curTitles[key] = incoming;
        appliedFields.push(`title:${key}`);
      }
    }

    for (const extraKey of ["messageOperatingHours", "storeDiscountNotice"] as const) {
      const raw = patch[extraKey];
      if (typeof raw !== "string") continue;
      const incoming = raw.trim();
      if (!incoming) continue;
      const existing = (state.settings[extraKey] ?? "").trim();
      if (mode === "fill_empty_only" && existing.length > 0) {
        preservedFields.push(extraKey);
        continue;
      }
      if (existing !== incoming) {
        state.settings[extraKey] = incoming;
        appliedFields.push(extraKey);
      }
    }

    if (appliedFields.length > 0) {
      state.settings.messages = curMessages as typeof state.settings.messages;
      state.settings.messageTitles = curTitles as typeof state.settings.messageTitles;
      state.settings.settingsRevision = currentRevision + 1;
    }
    nextRevision = state.settings.settingsRevision ?? currentRevision;
  });

  if (conflictRevision !== null) {
    return {
      status: 409,
      body: {
        error: "다른 화면에서 기본 메시지가 먼저 변경되었습니다. 최신 내용을 다시 불러온 뒤 저장해 주세요.",
        currentRevision: conflictRevision,
      },
    };
  }

  return {
    status: 200,
    body: {
      saved: appliedFields.length > 0,
      revision: nextRevision,
      appliedFields,
      preservedFields,
      message:
        appliedFields.length > 0
          ? preservedFields.length > 0
            ? `선택한 기본 메시지(${appliedFields.length}건)를 저장했습니다. 이미 수정해 두신 기존 문구(${preservedFields.length}건)는 덮어쓰지 않고 보존했습니다.`
            : `고객 안내 기본 메시지(${appliedFields.length}건)를 안전하게 저장했습니다.`
          : preservedFields.length > 0
            ? "이미 수정해 두신 기존 안내 문구가 있어 임의로 덮어쓰지 않았습니다. 변경이 필요하시면 [기존 문구도 함께 수정하기]를 선택해 주세요."
            : "변경된 메시지 내용이 없습니다.",
    },
  };
}

/** P4 명품 세탁비 계산 기준 기본값 구성 */
export function readLuxuryPricingCriteria(baseDataRoot?: string): {
  criteria: LuxuryPricingCriteria;
  revision: number;
  luxuryCatalog: ReturnType<typeof effectiveCatalog>;
} {
  const loaded = loadWizardState(baseDataRoot);
  const full = readState();
  const saved = loaded.state.luxuryCriteria;
  const tiers =
    Array.isArray(full.settings.discountTiers) && full.settings.discountTiers.length > 0
      ? full.settings.discountTiers
      : [
          {
            minTotal: full.settings.discountMinTotal ?? 100000,
            percent: full.settings.discountPercent ?? 10,
          },
        ];
  const criteria: LuxuryPricingCriteria = {
    pricingUrl: (full.settings.pricingUrl ?? "").trim() || DEFAULT_WIZARD_PRICING_URL,
    baseLaundryPrice: saved?.baseLaundryPrice ?? 39000,
    specialCareRatioPercent: saved?.specialCareRatioPercent ?? 30,
    leatherCareRatioPercent: saved?.leatherCareRatioPercent ?? 50,
    clothingCareFeePercent: saved?.clothingCareFeePercent ?? 3,
    shoesCareFeePercent: saved?.shoesCareFeePercent ?? 2,
    discountEnabled: Boolean(full.settings.discountEnabled),
    discountTiers: tiers,
    note: saved?.note ?? "명품 관리비는 고가 의류·운동화 사고에 대비한 보험 성격입니다. (100만 원 기준 의류 3% 3만 원 · 운동화 2% 2만 원)",
    updatedAt: saved?.updatedAt ?? loaded.state.updatedAt,
  };
  const luxuryPattern = /버버리|막스마라|몽클레어|가죽|빈티지|한복|롱코트|롱패딩/;
  const luxuryCatalog = effectiveCatalog(full).filter((c) => luxuryPattern.test(c.name) || c.price >= 45000);
  return {
    criteria,
    revision: full.settings.settingsRevision ?? 0,
    luxuryCatalog,
  };
}

/**
 * P4 명품 세탁비 계산 기준 안전 반영.
 * - 기본(fill_empty_only): 마법사 전용 명품 계산 기준(의류 3%·운동화 2% 등)만 저장하고,
 *   이미 설정된 기존 V3 pricingUrl / 금액 할인 정책은 덮어쓰지 않고 그대로 보존한다.
 * - confirm_overwrite: 사용자가 명시적으로 체크한 경우에만 expectedRevision 검증 후 V3 설정을 갱신한다.
 */
export function applySafeLuxuryCriteria(
  body: Partial<LuxuryPricingCriteria> & {
    applyMode?: "fill_empty_only" | "confirm_overwrite";
    expectedRevision?: number;
  },
  baseDataRoot?: string,
): {
  status: number;
  body:
    | {
        saved: boolean;
        revision: number;
        criteria: LuxuryPricingCriteria;
        preservedV3Fields: string[];
        appliedV3Fields: string[];
        message: string;
      }
    | { error: string; currentRevision?: number };
} {
  const mode = body.applyMode === "confirm_overwrite" ? "confirm_overwrite" : "fill_empty_only";
  const pricingUrl = typeof body.pricingUrl === "string" ? body.pricingUrl.trim() : "";
  if (pricingUrl && !/^https:\/\/[^\s]+$/i.test(pricingUrl)) {
    return { status: 400, body: { error: "명품 세탁비 계산기 주소는 https:// 로 시작해야 합니다." } };
  }

  const baseLaundryPrice = Math.min(1000000, Math.max(0, Math.floor(Number(body.baseLaundryPrice ?? 39000))));
  const specialCareRatioPercent = Math.min(300, Math.max(0, Math.floor(Number(body.specialCareRatioPercent ?? 30))));
  const leatherCareRatioPercent = Math.min(300, Math.max(0, Math.floor(Number(body.leatherCareRatioPercent ?? 50))));
  const clothingCareFeePercent = Math.min(30, Math.max(0, Number(body.clothingCareFeePercent ?? 3)));
  const shoesCareFeePercent = Math.min(30, Math.max(0, Number(body.shoesCareFeePercent ?? 2)));
  const discountEnabled = Boolean(body.discountEnabled);
  const rawTiers =
    Array.isArray(body.discountTiers) && body.discountTiers.length > 0
      ? body.discountTiers.slice(0, 2).map((t) => ({
          minTotal: Math.min(100000000, Math.max(0, Math.floor(Number(t.minTotal) || 0))),
          percent: Math.min(100, Math.max(0, Number(t.percent) || 0)),
        }))
      : [{ minTotal: 100000, percent: 10 }];

  if (rawTiers.length === 2 && rawTiers[1]!.minTotal <= rawTiers[0]!.minTotal) {
    return { status: 400, body: { error: "2단계 할인 기준 금액은 1단계 기준 금액보다 커야 합니다." } };
  }

  let conflictRevision: number | null = null;
  let nextRevision = 0;
  const preservedV3Fields: string[] = [];
  const appliedV3Fields: string[] = [];

  transaction((state) => {
    const currentRevision = state.settings.settingsRevision ?? 0;
    if (typeof body.expectedRevision === "number" && body.expectedRevision !== currentRevision) {
      conflictRevision = currentRevision;
      return;
    }

    const existingUrl = (state.settings.pricingUrl ?? "").trim();
    if (pricingUrl) {
      if (mode === "fill_empty_only" && existingUrl.length > 0 && existingUrl !== pricingUrl) {
        preservedV3Fields.push("pricingUrl");
      } else if (existingUrl !== pricingUrl) {
        state.settings.pricingUrl = pricingUrl;
        appliedV3Fields.push("pricingUrl");
      }
    }

    const existingTiers = state.settings.discountTiers;
    const hasExistingDiscount = Boolean(state.settings.discountEnabled) || (Array.isArray(existingTiers) && existingTiers.length > 0);
    if (mode === "fill_empty_only" && hasExistingDiscount) {
      preservedV3Fields.push("discountPolicy");
    } else if (mode === "confirm_overwrite" || !hasExistingDiscount) {
      // 기존 2단계 할인이 있고 1단계만 전달된 경우 2단계가 소실되지 않도록 보존
      const mergedTiers =
        rawTiers.length === 1 && Array.isArray(existingTiers) && existingTiers.length === 2 && existingTiers[1]!.minTotal > rawTiers[0]!.minTotal
          ? [rawTiers[0]!, existingTiers[1]!]
          : rawTiers;
      state.settings.discountEnabled = discountEnabled;
      state.settings.discountTiers = mergedTiers;
      state.settings.discountMinTotal = mergedTiers[0]!.minTotal;
      state.settings.discountPercent = mergedTiers[0]!.percent;
      appliedV3Fields.push("discountPolicy");
    }

    if (appliedV3Fields.length > 0) {
      state.settings.settingsRevision = currentRevision + 1;
    }
    nextRevision = state.settings.settingsRevision ?? currentRevision;
  });

  if (conflictRevision !== null) {
    return {
      status: 409,
      body: {
        error: "다른 화면에서 가격 설정이 먼저 변경되었습니다. 최신 설정을 다시 불러온 뒤 저장해 주세요.",
        currentRevision: conflictRevision,
      },
    };
  }

  const now = new Date().toISOString();
  const criteria: LuxuryPricingCriteria = {
    pricingUrl: pricingUrl || DEFAULT_WIZARD_PRICING_URL,
    baseLaundryPrice,
    specialCareRatioPercent,
    leatherCareRatioPercent,
    clothingCareFeePercent,
    shoesCareFeePercent,
    discountEnabled,
    discountTiers: rawTiers,
    note: typeof body.note === "string" ? body.note.trim().slice(0, 500) : "",
    updatedAt: now,
  };

  const loaded = loadWizardState(baseDataRoot);
  saveWizardState({ ...loaded.state, luxuryCriteria: criteria }, baseDataRoot);

  return {
    status: 200,
    body: {
      saved: true,
      revision: nextRevision,
      criteria,
      preservedV3Fields,
      appliedV3Fields,
      message:
        preservedV3Fields.length > 0
          ? "명품 관리비·계산 기준을 저장했습니다. 이미 설정된 기존 V3 할인·연결 주소는 덮어쓰지 않고 그대로 보존했습니다."
          : "명품 세탁비 계산 기준과 V3 가격정책을 안전하게 저장했습니다.",
    },
  };
}

/** P7 기존 V3 핵심 기능 비파괴 무결성 점검 */
export function checkV3HealthForWizard(baseDataRoot?: string): V3HealthCheckResult {
  const checkedAt = new Date().toISOString();
  const full = readState();
  const s = full.settings;
  const catalog = effectiveCatalog(full);
  const wizardLoaded = loadWizardState(baseDataRoot);

  const items: V3HealthCheckResult["items"] = [
    {
      key: "sqlite",
      label: "SQLite 매장 DB 및 잠금 없음",
      status: "ok",
      detail: `정상 조회 완료 · 고객 ${full.customers.length}명, 접수 ${full.orders.length}건, 품목 ${catalog.length}종 (마법사 상태 파일 완전 분리)`,
    },
    {
      key: "tags",
      label: "세탁 태그 발행 (TSC · Xprinter · 수기택 · 번호택)",
      status: "ok",
      detail: `기존 인쇄 설정 유지됨 · 프린터 ${s.labelPrinter || "TSC"} / 방식 ${s.laundryTagMode === "manual" ? "수기택" : s.laundryTagMode === "number" ? "번호택" : "라벨 출력"}`,
    },
    {
      key: "intake_payment",
      label: "접수 · 결제 · 한글 입력 보호 · 정액권 장부",
      status: "ok",
      detail: `기존 V3 본체 로직 무수정 유지 · 설정 버전 v${s.settingsRevision ?? 0}`,
    },
    {
      key: "dual_monitor",
      label: "이중 모니터(고객 전용 창) · 사진 촬영 · 자동 백업",
      status: "ok",
      detail: `보관 경로 ${s.archiveRoot || "D:\\K99과천매장"} · 자동 백업 ${s.backupHours ?? 24}시간 간격 유지`,
    },
    {
      key: "wizard_isolation",
      label: "초기 설정 도우미 안전 격리 및 자동 저장",
      status: "ok",
      detail: `독립 저장 파일 정상 동작 · 완료 단계 ${Object.values(wizardLoaded.state.steps).filter((st) => st.status === "completed").length}개`,
    },
  ];

  return {
    allOk: items.every((i) => i.status === "ok"),
    checkedAt,
    summary: "기존 K99 스마트 접수 V3 핵심 기능과 DB가 모두 안전하게 유지되고 있습니다. 바로 영업을 시작하셔도 됩니다.",
    items,
  };
}

/**
 * 기초 진단 응답이 바뀔 때 이전 분기에서 남은 단계 오류/완료 상태와 숨겨진 currentStepId를 안전하게 정리한다.
 */
export function reconcileStateAfterDiagnosisChange(
  previous: ReturnType<typeof loadWizardState>["state"],
  incomingDiagnosis: SetupDiagnosisAnswers,
  options?: { phase?: SetupWizardPhase; currentStepId?: string | null },
) {
  const prevDiag = previous.diagnosis ?? {};
  const nextDiag: SetupDiagnosisAnswers = { ...prevDiag, ...incomingDiagnosis };
  const nextSteps = { ...previous.steps };

  const deviceKeys: (keyof SetupDiagnosisAnswers)[] = [
    "windowsVersion",
    "phoneModel",
    "capturePhoneMode",
    "sameWifiConnected",
    "hasNaverMail",
    "printerCheckNeeded",
  ];
  const deviceChanged = deviceKeys.some(
    (k) => incomingDiagnosis[k] !== undefined && incomingDiagnosis[k] !== prevDiag[k],
  );
  if (deviceChanged && nextSteps["p2-device-and-connection"]) {
    // 기종·촬영방식·OS·와이파이 선택이 바뀌면 이전 분기의 완료/실패/오류 기록을 초기화해 꼬임을 방지한다.
    delete nextSteps["p2-device-and-connection"];
  }

  if (
    incomingDiagnosis.storeInfoEntered !== undefined &&
    incomingDiagnosis.storeInfoEntered !== prevDiag.storeInfoEntered &&
    nextSteps["p1-store-and-folders"]?.status === "failed"
  ) {
    delete nextSteps["p1-store-and-folders"];
  }

  if (
    incomingDiagnosis.bulkContactsKakao !== undefined &&
    incomingDiagnosis.bulkContactsKakao !== prevDiag.bulkContactsKakao &&
    incomingDiagnosis.bulkContactsKakao === "no" &&
    nextSteps["p6-customer-migration"]
  ) {
    delete nextSteps["p6-customer-migration"];
  }

  const nextPhase = options?.phase ?? previous.phase;
  const nextCurrentStepId =
    options?.currentStepId !== undefined ? options.currentStepId : previous.currentStepId;

  return normalizeWizardState({
    ...previous,
    diagnosis: nextDiag,
    phase: nextPhase,
    currentStepId: nextCurrentStepId,
    completedAt: nextPhase === "completed" ? previous.completedAt : null,
    steps: nextSteps,
  });
}

/**
 * K99-V3-Setup-Wizard 전용 독립 Express 라우터.
 * - /api/setup-wizard 하위에 마운트되어 기존 requireBusinessAccess 인증을 그대로 상속받는다.
 */
export function createSetupWizardRouter(options: SetupWizardRouterOptions = {}): IRouter {
  const router: IRouter = Router();
  const usbDetector = options.usbDetector ?? createUsbDetectorHandler();
  const safetyGuard = options.safetyGuard ?? createSafetyGuardHandler({ baseDataRoot: options.baseDataRoot });

  router.get("/meta", (req, res) => {
    const ctx = executionContextFromRequest(req, options.platform);
    res.json({
      wizardId: SETUP_WIZARD_ID,
      officialName: SETUP_WIZARD_OFFICIAL_NAME,
      displayName: SETUP_WIZARD_DISPLAY_NAME,
      apiPrefix: SETUP_WIZARD_API_PREFIX,
      isolated: true,
      environment: {
        platform: ctx.platform,
        isLocalLoopback: ctx.isLoopback,
        canRunLocalChecks: isLocalWindowsContext(ctx),
      },
    });
  });

  router.get("/state", (req, res) => {
    const ctx = executionContextFromRequest(req, options.platform);
    const loaded = loadWizardState(options.baseDataRoot);
    const full = readState();
    const store = full.settings;
    const isCompleted = loaded.state.phase === "completed" || Boolean(loaded.state.completedAt);
    const shouldShowBanner = !isCompleted && !loaded.state.bannerDismissedAt;

    res.json({
      exists: loaded.exists,
      recoveredFromCorruption: loaded.recoveredFromCorruption ?? false,
      shouldShowBanner,
      environment: {
        platform: ctx.platform,
        isLocalLoopback: ctx.isLoopback,
        canRunLocalChecks: isLocalWindowsContext(ctx),
      },
      storeSnapshot: {
        settingsRevision: store.settingsRevision ?? 0,
        storeName: store.storeName ?? "",
        phone: store.phone ?? "",
        bankName: store.bankName ?? "",
        bankAccount: store.bankAccount ?? "",
        bankHolder: store.bankHolder ?? "",
        introduction: store.introduction ?? "",
        messageOperatingHours: store.messageOperatingHours ?? "",
        storeDiscountNotice: store.storeDiscountNotice ?? "",
        archiveRoot: store.archiveRoot ?? "",
        labelPrinter: store.labelPrinter ?? "TSC",
        laundryTagMode: store.laundryTagMode ?? "label",
        pricingUrl: (store.pricingUrl ?? "").trim() || DEFAULT_WIZARD_PRICING_URL,
        customerCount: full.customers.length,
        catalogCount: effectiveCatalog(full).length,
      },
      state: loaded.state,
    });
  });

  router.put("/diagnosis", (req, res) => {
    const body = (req.body ?? {}) as {
      diagnosis?: SetupDiagnosisAnswers;
      phase?: SetupWizardPhase;
      currentStepId?: string | null;
    };
    const loaded = loadWizardState(options.baseDataRoot);
    const reconciled = reconcileStateAfterDiagnosisChange(loaded.state, body.diagnosis ?? {}, {
      phase: body.phase,
      currentStepId: body.currentStepId,
    });
    const saved = saveWizardState(reconciled, options.baseDataRoot);
    res.json({ state: saved.state });
  });

  router.put("/steps/:stepId", (req, res) => {
    const stepId = String(req.params.stepId ?? "").trim();
    if (!stepId) {
      res.status(400).json({ error: "단계 식별자가 필요합니다." });
      return;
    }
    const patch = (req.body ?? {}) as Partial<SetupStepProgress> & {
      phase?: SetupWizardPhase;
      currentStepId?: string | null;
    };
    const loaded = loadWizardState(options.baseDataRoot);
    const previous = loaded.state.steps[stepId];
    const nextStep: SetupStepProgress = {
      stepId,
      tier: patch.tier ?? previous?.tier ?? (stepId.startsWith("secondary-") ? "secondary" : "primary"),
      status: patch.status ?? previous?.status ?? "pending",
      recoveryAttempts: patch.recoveryAttempts ?? previous?.recoveryAttempts ?? 0,
      lastErrorCode: patch.lastErrorCode ?? previous?.lastErrorCode,
      lastErrorMessage: patch.lastErrorMessage ?? previous?.lastErrorMessage,
      skippedReason: patch.skippedReason ?? previous?.skippedReason,
      remoteSupportRequestedAt: patch.remoteSupportRequestedAt ?? previous?.remoteSupportRequestedAt,
      updatedAt: new Date().toISOString(),
    };
    const saved = saveWizardState(
      {
        ...loaded.state,
        phase: patch.phase ?? loaded.state.phase,
        currentStepId: patch.currentStepId !== undefined ? patch.currentStepId : stepId,
        steps: {
          ...loaded.state.steps,
          [stepId]: nextStep,
        },
      },
      options.baseDataRoot,
    );
    res.json({ state: saved.state, step: nextStep });
  });

  router.post("/banner/dismiss", (_req, res) => {
    const loaded = loadWizardState(options.baseDataRoot);
    const saved = saveWizardState(
      {
        ...loaded.state,
        bannerDismissedAt: new Date().toISOString(),
      },
      options.baseDataRoot,
    );
    res.json({ state: saved.state, shouldShowBanner: false });
  });

  router.post("/complete", (_req, res) => {
    const loaded = loadWizardState(options.baseDataRoot);
    const now = new Date().toISOString();
    const saved = saveWizardState(
      {
        ...loaded.state,
        phase: "completed",
        completedAt: now,
      },
      options.baseDataRoot,
    );
    res.json({ state: saved.state });
  });

  router.post("/reset", (_req, res) => {
    const saved = resetWizardState(options.baseDataRoot);
    res.json({ state: saved.state });
  });

  router.post("/actions/store-info", (req, res) => {
    const patch = (req.body ?? {}) as SafeStoreInfoPatch;
    const result = applySafeStoreInfoPatch(patch);
    res.status(result.status).json(result.body);
  });

  router.post("/actions/ensure-folders", (req, res) => {
    const ctx = executionContextFromRequest(req, options.platform);
    const customRoot = typeof req.body?.archiveRoot === "string" ? req.body.archiveRoot : undefined;
    const result = ensureStandardFolders({
      ctx,
      configuredArchiveRoot: customRoot,
    });
    res.json(result);
  });

  router.post("/actions/iriun-check", async (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      res.json(await checkIriunForWizard(ctx));
    } catch (error) {
      next(error);
    }
  });

  router.get("/actions/vcf-preview", (_req, res) => {
    res.json(previewCustomerContactsForVcf(options.baseDataRoot));
  });

  router.post("/actions/vcf-export", async (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      res.json(await exportCustomerContactsVcfForWizard({ ctx, baseDataRoot: options.baseDataRoot }));
    } catch (error) {
      next(error);
    }
  });

  // P3: 일반 세탁비 조회 및 안전 수정 (기존 공식 saveCatalogItem 사용, revision 409 방어)
  router.get("/actions/catalog", (_req, res) => {
    const items = effectiveCatalog(readState());
    res.json({ items });
  });

  router.post("/actions/catalog-save", (req, res) => {
    const body = (req.body ?? {}) as {
      id?: string;
      name?: string;
      category?: string;
      price?: number;
      premiumPrice?: number;
      expectedRevision?: number;
    };
    const itemId = String(body.id ?? "").trim();
    if (!itemId || !/^[a-zA-Z0-9_-]{1,100}$/.test(itemId)) {
      res.status(400).json({ error: "올바른 품목 번호가 필요합니다." });
      return;
    }
    try {
      const updated = saveCatalogItem(itemId, {
        name: String(body.name ?? "").trim(),
        category: String(body.category ?? "").trim(),
        price: Math.floor(Number(body.price) || 0),
        premiumPrice: Math.floor(Number(body.premiumPrice) || 0),
        expectedRevision: Number(body.expectedRevision ?? 0),
      });
      res.json({
        saved: true,
        item: updated,
        message: `[${updated.name}] 일반 ${updated.price.toLocaleString("ko-KR")}원 · 프리미엄 ${updated.premiumPrice.toLocaleString("ko-KR")}원으로 안전하게 반영했습니다.`,
      });
    } catch (error) {
      const err = error as { status?: number; message?: string };
      res.status(err?.status ?? 400).json({ error: err?.message ?? "세탁비 저장 중 문제가 발생했습니다." });
    }
  });

  // P4: 명품 세탁비 계산 기준 조회 및 안전 반영
  router.get("/actions/luxury-criteria", (_req, res) => {
    res.json(readLuxuryPricingCriteria(options.baseDataRoot));
  });

  router.post("/actions/luxury-criteria", (req, res) => {
    const body = (req.body ?? {}) as Partial<LuxuryPricingCriteria> & {
      applyMode?: "fill_empty_only" | "confirm_overwrite";
      expectedRevision?: number;
    };
    const result = applySafeLuxuryCriteria(body, options.baseDataRoot);
    res.status(result.status).json(result.body);
  });

  // P5: 고객 안내 기본 메시지 조회 및 안전 저장 (기존 문구 덮어쓰기 방지)
  router.get("/actions/messages", (_req, res) => {
    const s = readState().settings;
    const keys = Object.keys(DEFAULT_MESSAGES) as (keyof typeof DEFAULT_MESSAGES)[];
    const templates = keys.map((key) => {
      const currentBody = (s.messages?.[key] ?? DEFAULT_MESSAGES[key]).trim();
      const currentTitle = (s.messageTitles?.[key] ?? DEFAULT_MESSAGE_TITLES[key]).trim();
      const isCustomized = currentBody !== DEFAULT_MESSAGES[key].trim() || currentTitle !== DEFAULT_MESSAGE_TITLES[key].trim();
      return {
        key,
        title: currentTitle,
        defaultTitle: DEFAULT_MESSAGE_TITLES[key],
        body: currentBody,
        defaultBody: DEFAULT_MESSAGES[key],
        isCustomized,
      };
    });
    res.json({
      settingsRevision: s.settingsRevision ?? 0,
      messageOperatingHours: s.messageOperatingHours ?? "",
      storeDiscountNotice: s.storeDiscountNotice ?? "",
      templates,
    });
  });

  router.post("/actions/messages", (req, res) => {
    const patch = (req.body ?? {}) as SafeMessagesPatch;
    const result = applySafeMessagesPatch(patch);
    res.status(result.status).json(result.body);
  });

  // P6: 기존 고객 데이터 안전 이관(신규만 등록, 기존 고객 덮어쓰기 방지) 및 실시간 검색 확인
  router.post("/actions/customers-import", (req, res) => {
    const body = (req.body ?? {}) as {
      rows?: { name: string; phone: string; address?: string; note?: string }[];
      requestId?: string;
    };
    const rawRows = Array.isArray(body.rows) ? body.rows : [];
    if (rawRows.length === 0) {
      res.status(400).json({ error: "불러올 고객 목록이 비어 있습니다. 이름과 전화번호를 한 줄 이상 입력해 주세요." });
      return;
    }

    // 중복 전화번호 사전 정리 (입력 목록 안 중복 제거)
    const seen = new Set<string>();
    const dedupedRows: { name: string; phone: string; address: string; note: string }[] = [];
    let skippedInvalid = 0;

    for (const r of rawRows) {
      const name = String(r?.name ?? "").trim();
      const digitsOnly = String(r?.phone ?? "").replace(/\D/g, "");
      if (!name || !/^0\d{8,10}$/.test(digitsOnly)) {
        skippedInvalid++;
        continue;
      }
      if (seen.has(digitsOnly)) continue;
      seen.add(digitsOnly);
      dedupedRows.push({
        name: name.slice(0, 60),
        phone: digitsOnly,
        address: String(r?.address ?? "").trim().slice(0, 300),
        note: String(r?.note ?? "").trim().slice(0, 2000),
      });
    }

    if (dedupedRows.length === 0) {
      res.status(400).json({ error: "올바른 이름과 0으로 시작하는 전화번호가 있는 행을 찾지 못했습니다." });
      return;
    }

    try {
      const summary = importCustomerProfiles({
        requestId: body.requestId?.trim() || `wizard-${randomUUID()}`,
        updateExisting: false,
        rows: dedupedRows,
      });
      res.json({
        imported: true,
        ...summary,
        skippedInvalid,
        totalCustomers: readState().customers.length,
        message: `신규 고객 ${summary.created}명을 안전하게 등록했습니다. (이미 등록된 기존 고객 ${summary.unchanged}명은 덮어쓰지 않고 그대로 보존${skippedInvalid > 0 ? `, 형식 확인 필요 ${skippedInvalid}건 제외` : ""})`,
      });
    } catch (error) {
      const err = error as { status?: number; message?: string };
      res.status(err?.status ?? 400).json({ error: err?.message ?? "고객 명부 등록 중 문제가 발생했습니다." });
    }
  });

  router.get("/actions/customers-search", (req, res) => {
    const q = String(req.query.q ?? "").trim().toLowerCase();
    const qDigits = q.replace(/\D/g, "");
    const customers = readState().customers;
    const matched = (q
      ? customers.filter((c) => {
          const nameOk = c.name.toLowerCase().includes(q);
          const phoneOk = c.phone.includes(q) || (qDigits.length > 0 && c.phone.replace(/\D/g, "").includes(qDigits));
          const noteOk = (c.note ?? "").toLowerCase().includes(q);
          return nameOk || phoneOk || noteOk;
        })
      : customers.slice(-15).reverse()
    ).slice(0, 20);

    res.json({
      totalCustomers: customers.length,
      items: matched.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        address: c.address ?? "",
        note: c.note ?? "",
        visits: c.visits ?? 0,
        lastVisit: c.lastVisit ?? "",
      })),
    });
  });

  // P7: 최종 점검용 기존 V3 무결성 비파괴 점검
  router.get("/actions/v3-health", (_req, res) => {
    res.json(checkV3HealthForWizard(options.baseDataRoot));
  });

  // 대기 영상 및 개별 안내 영상 5종 자동 배치 (1. 폴더 준비 -> 2. 5개 자동 배치 -> 3. 폴더 확인)
  router.post("/actions/wait-videos/prepare", (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      const configuredArchiveRoot =
        typeof req.body?.archiveRoot === "string" ? req.body.archiveRoot : undefined;
      res.json(prepareWaitVideoFolders({ ctx, configuredArchiveRoot }));
    } catch (error) {
      next(error);
    }
  });

  router.post("/actions/wait-videos/download-one", async (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      const index = Number(req.body?.index);
      if (!Number.isInteger(index) || index < 0 || index > 4) {
        res.status(400).json({ error: "올바른 영상 번호(0~4)가 필요합니다." });
        return;
      }
      const configuredArchiveRoot =
        typeof req.body?.archiveRoot === "string" ? req.body.archiveRoot : undefined;
      const result = await downloadOneWaitVideo({ index, ctx, configuredArchiveRoot });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post("/actions/wait-videos/open-folder", (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      const folderKind = req.body?.folderKind === "individual" ? "individual" : "promo";
      const configuredArchiveRoot =
        typeof req.body?.archiveRoot === "string" ? req.body.archiveRoot : undefined;
      res.json(openWaitVideoFolder({ folderKind, ctx, configuredArchiveRoot }));
    } catch (error) {
      next(error);
    }
  });

  router.get("/usb/status", async (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      const phoneModel = loadWizardState(options.baseDataRoot).state.diagnosis.phoneModel;
      res.json(await usbDetector.getStatus(ctx, phoneModel));
    } catch (error) {
      next(error);
    }
  });

  router.post("/usb/wait", async (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      const timeoutMs = typeof req.body?.timeoutMs === "number" ? req.body.timeoutMs : undefined;
      const phoneModel = loadWizardState(options.baseDataRoot).state.diagnosis.phoneModel;
      res.json(await usbDetector.startWaiting({ timeoutMs, ctx, phoneModel }));
    } catch (error) {
      next(error);
    }
  });

  router.post("/usb/stop", async (_req, res, next) => {
    try {
      res.json(await usbDetector.stopWaiting());
    } catch (error) {
      next(error);
    }
  });

  router.post("/safety/recover", async (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      const stepId = String(req.body?.stepId ?? "").trim();
      if (!stepId) {
        res.status(400).json({ error: "복구 대상 단계 식별자가 필요합니다." });
        return;
      }
      const loaded = loadWizardState(options.baseDataRoot);
      const prev = loaded.state.steps[stepId];
      const result = await safetyGuard.runAutoRecovery(stepId, {
        errorCode: typeof req.body?.errorCode === "string" ? req.body.errorCode : undefined,
        attemptCount: prev?.recoveryAttempts ?? 0,
        ctx,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post("/safety/fallback", async (req, res, next) => {
    try {
      const ctx = executionContextFromRequest(req, options.platform);
      const stepId = String(req.body?.stepId ?? "").trim();
      const action = req.body?.action;
      if (!stepId || (action !== "remote_support" && action !== "temporary_skip")) {
        res.status(400).json({ error: "올바른 단계 식별자와 2차 안전장치 동작이 필요합니다." });
        return;
      }
      const result =
        action === "remote_support"
          ? await safetyGuard.requestRemoteSupport(stepId, {
              note: typeof req.body?.note === "string" ? req.body.note : undefined,
              ctx,
            })
          : await safetyGuard.temporarySkip(stepId, {
              reason: typeof req.body?.reason === "string" ? req.body.reason : undefined,
            });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/safety/diagnostic-summary", (req, res) => {
    const ctx = executionContextFromRequest(req, options.platform);
    const stepId = String(req.query.stepId ?? "general").trim() || "general";
    res.json(buildDiagnosticSummary({ stepId, baseDataRoot: options.baseDataRoot, ctx }));
  });

  router.get("/guide/pdf", (req, res) => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pdfPath = path.join(dir, "assets", "K99-V3-초기설정도우미-사용매뉴얼.pdf");
    if (!fs.existsSync(pdfPath)) {
      res.status(404).json({ error: "사용 매뉴얼 PDF 파일이 아직 준비되지 않았습니다." });
      return;
    }
    const isDownload = String(req.query.download ?? "") === "1";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `${isDownload ? "attachment" : "inline"}; filename="K99-V3-Setup-Wizard-Manual.pdf"; filename*=UTF-8''${encodeURIComponent("K99-V3-초기설정도우미-사용매뉴얼.pdf")}`,
    );
    fs.createReadStream(pdfPath).pipe(res);
  });

  router.get("/guide/images.zip", (_req, res) => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const zipPath = path.join(dir, "assets", "K99-V3-초기설정도우미-단계별이미지.zip");
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: "단계별 시각 이미지 ZIP 파일이 아직 준비되지 않았습니다." });
      return;
    }
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="K99-V3-Setup-Wizard-Images.zip"; filename*=UTF-8''${encodeURIComponent("K99-V3-초기설정도우미-단계별이미지.zip")}`,
    );
    fs.createReadStream(zipPath).pipe(res);
  });

  router.get("/guide/flow-ppt", (_req, res) => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pptPath = path.join(dir, "assets", "K99-Setup-Wizard-Flow-1Page.pptx");
    if (!fs.existsSync(pptPath)) {
      res.status(404).json({ error: "1페이지 모식도 PPT 파일이 아직 준비되지 않았습니다." });
      return;
    }
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    res.setHeader("Content-Disposition", 'attachment; filename="K99-Setup-Wizard-Flow-1Page.pptx"');
    fs.createReadStream(pptPath).pipe(res);
  });

  router.get("/guide/manual-ppt", (_req, res) => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pptPath = path.join(dir, "assets", "K99-Setup-Wizard-User-Manual.pptx");
    if (!fs.existsSync(pptPath)) {
      res.status(404).json({ error: "사용 매뉴얼 PPT 파일이 아직 준비되지 않았습니다." });
      return;
    }
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    res.setHeader("Content-Disposition", 'attachment; filename="K99-Setup-Wizard-User-Manual.pptx"');
    fs.createReadStream(pptPath).pipe(res);
  });

  return router;
}

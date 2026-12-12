import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { dataRoot } from "../lib/k99-store";
import {
  SETUP_WIZARD_DISPLAY_NAME,
  SETUP_WIZARD_ID,
  SETUP_WIZARD_OFFICIAL_NAME,
  SETUP_WIZARD_STATE_VERSION,
  type SetupWizardPersistedState,
} from "./types";

const SETUP_WIZARD_DIR_NAME = "setup-wizard";
const SETUP_WIZARD_STATE_FILE = `${SETUP_WIZARD_ID}.state.json`;

/**
 * 마법사 전용 상태 파일 경로.
 * - 기존 preview.sqlite, StoreSettings, 자동 업데이트(program-owner.json 등)와 완전히 분리된 경로만 사용한다.
 */
export function getWizardStateFilePath(baseDataRoot: string = dataRoot): string {
  return path.join(baseDataRoot, SETUP_WIZARD_DIR_NAME, SETUP_WIZARD_STATE_FILE);
}

export function createInitialWizardState(now: string = new Date().toISOString()): SetupWizardPersistedState {
  return {
    wizardId: SETUP_WIZARD_ID,
    schemaVersion: SETUP_WIZARD_STATE_VERSION,
    officialName: SETUP_WIZARD_OFFICIAL_NAME,
    displayName: SETUP_WIZARD_DISPLAY_NAME,
    phase: "diagnosis",
    currentStepId: null,
    diagnosis: {},
    steps: {},
    bannerDismissedAt: null,
    startedAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

const LEGACY_STEP_ID_MAP: Record<string, string> = {
  "primary-store-info": "p1-store-and-folders",
  "primary-folders": "p1-store-and-folders",
  "primary-capture-phone": "p2-device-and-connection",
  "primary-iriun-test": "p2-device-and-connection",
  "primary-printer-check": "p2-device-and-connection",
  "secondary-naver-mail": "p2-device-and-connection",
  "secondary-phone-link": "p2-device-and-connection",
  "secondary-contacts-vcf": "p6-customer-migration",
};

const VALID_STEP_IDS = new Set([
  "p1-store-and-folders",
  "p2-device-and-connection",
  "p3-general-pricing",
  "p4-luxury-pricing",
  "p5-customer-messages",
  "p6-customer-migration",
  "p7-final-check",
]);

/**
 * 구버전 단계 ID 마이그레이션 및 진단 응답과 어긋난 currentStepId 안전 보정.
 */
export function normalizeWizardState(state: SetupWizardPersistedState): SetupWizardPersistedState {
  const nextSteps: SetupWizardPersistedState["steps"] = {};
  for (const [rawId, prog] of Object.entries(state.steps ?? {})) {
    const mappedId = LEGACY_STEP_ID_MAP[rawId] ?? rawId;
    if (!VALID_STEP_IDS.has(mappedId)) continue;
    const prev = nextSteps[mappedId];
    if (!prev || (prog.updatedAt && prog.updatedAt >= prev.updatedAt)) {
      nextSteps[mappedId] = {
        ...prog,
        stepId: mappedId,
        tier: mappedId.startsWith("p5-") || mappedId.startsWith("p6-") || mappedId.startsWith("p7-") ? "secondary" : "primary",
      };
    }
  }

  let currentStepId = state.currentStepId ? (LEGACY_STEP_ID_MAP[state.currentStepId] ?? state.currentStepId) : null;
  if (currentStepId && !VALID_STEP_IDS.has(currentStepId)) {
    currentStepId = null;
  }
  // P6(기존 고객 이관)가 숨김 상태인데 currentStepId가 P6를 가리키면 P7로 안전 보정
  if (currentStepId === "p6-customer-migration" && state.diagnosis?.bulkContactsKakao === "no") {
    currentStepId = "p7-final-check";
  }

  return {
    ...state,
    currentStepId,
    steps: nextSteps,
  };
}

/**
 * 중간 저장된 상태 읽기.
 * - 파일이 없거나 중간 종료 등으로 JSON이 손상된 경우에도 예외로 중단하지 않고
 *   손상 파일을 백업한 뒤 안전한 초기 상태로 복구한다.
 */
export function loadWizardState(baseDataRoot: string = dataRoot): {
  exists: boolean;
  recoveredFromCorruption?: boolean;
  filePath: string;
  state: SetupWizardPersistedState;
} {
  const filePath = getWizardStateFilePath(baseDataRoot);
  if (!fs.existsSync(filePath)) {
    return { exists: false, filePath, state: createInitialWizardState() };
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<SetupWizardPersistedState>;
    if (!parsed || typeof parsed !== "object") {
      throw new Error("invalid wizard state");
    }
    const fallback = createInitialWizardState();
    const merged: SetupWizardPersistedState = {
      ...fallback,
      ...parsed,
      wizardId: SETUP_WIZARD_ID,
      schemaVersion: SETUP_WIZARD_STATE_VERSION,
      officialName: SETUP_WIZARD_OFFICIAL_NAME,
      displayName: SETUP_WIZARD_DISPLAY_NAME,
      bannerDismissedAt: typeof parsed.bannerDismissedAt === "string" ? parsed.bannerDismissedAt : null,
      completedAt: typeof parsed.completedAt === "string" ? parsed.completedAt : null,
      diagnosis: { ...(parsed.diagnosis ?? {}) },
      steps: { ...(parsed.steps ?? {}) },
    };
    return {
      exists: true,
      filePath,
      state: normalizeWizardState(merged),
    };
  } catch {
    try {
      const backup = `${filePath}.corrupted.${Date.now()}.bak`;
      fs.renameSync(filePath, backup);
    } catch {
      // 손상 파일 백업 실패는 초기 상태 복구를 막지 않는다.
    }
    return {
      exists: false,
      recoveredFromCorruption: true,
      filePath,
      state: createInitialWizardState(),
    };
  }
}

/** 원자적 쓰기(임시 파일 -> rename)로 중간 저장 상태를 보존한다. */
export function saveWizardState(
  state: SetupWizardPersistedState,
  baseDataRoot: string = dataRoot,
): { filePath: string; state: SetupWizardPersistedState } {
  const filePath = getWizardStateFilePath(baseDataRoot);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const nextState: SetupWizardPersistedState = {
    ...state,
    wizardId: SETUP_WIZARD_ID,
    schemaVersion: SETUP_WIZARD_STATE_VERSION,
    officialName: SETUP_WIZARD_OFFICIAL_NAME,
    displayName: SETUP_WIZARD_DISPLAY_NAME,
    updatedAt: new Date().toISOString(),
  };

  const tempFile = `${filePath}.${randomUUID()}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(nextState, null, 2), { flag: "wx", mode: 0o600 });
  try {
    fs.renameSync(tempFile, filePath);
  } catch (error) {
    try {
      fs.unlinkSync(tempFile);
    } catch {
      // 임시 파일 정리 실패는 원본 오류를 가리지 않는다.
    }
    throw error;
  }

  return { filePath, state: nextState };
}

/** 마법사 전용 상태 파일만 초기화한다. 기존 V3 데이터는 건드리지 않는다. */
export function resetWizardState(baseDataRoot: string = dataRoot): {
  filePath: string;
  state: SetupWizardPersistedState;
} {
  const fresh = createInitialWizardState();
  return saveWizardState(fresh, baseDataRoot);
}

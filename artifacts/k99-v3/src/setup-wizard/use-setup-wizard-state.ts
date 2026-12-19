import { useCallback, useEffect, useMemo, useState } from "react";
import { setupWizardApi } from "./api";
import {
  DIAGNOSIS_QUESTIONS,
  SETUP_WIZARD_ID,
  SETUP_WIZARD_STORAGE_KEY,
  evaluateWizardSteps,
  reconcileClientWizardState,
  type DiagnosisQuestionKey,
  type SetupDiagnosisAnswers,
  type SetupStepProgress,
  type SetupStepStatus,
  type SetupStepTier,
  type SetupWizardPhase,
  type SetupWizardState,
  type WizardEnvironmentInfo,
  type WizardStoreSnapshot,
} from "./types";

function createInitialState(): SetupWizardState {
  const now = new Date().toISOString();
  return {
    wizardId: SETUP_WIZARD_ID,
    schemaVersion: 1,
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

function readLocalState(): { hasSavedSession: boolean; state: SetupWizardState } {
  if (typeof window === "undefined") {
    return { hasSavedSession: false, state: createInitialState() };
  }
  try {
    const raw = window.localStorage.getItem(SETUP_WIZARD_STORAGE_KEY);
    if (!raw) return { hasSavedSession: false, state: createInitialState() };
    const parsed = JSON.parse(raw) as Partial<SetupWizardState>;
    const base = createInitialState();
    return {
      hasSavedSession: true,
      state: {
        ...base,
        ...parsed,
        wizardId: SETUP_WIZARD_ID,
        schemaVersion: 1,
        bannerDismissedAt: typeof parsed.bannerDismissedAt === "string" ? parsed.bannerDismissedAt : null,
        completedAt: typeof parsed.completedAt === "string" ? parsed.completedAt : null,
        diagnosis: { ...(parsed.diagnosis ?? {}) },
        steps: { ...(parsed.steps ?? {}) },
      },
    };
  } catch {
    return { hasSavedSession: false, state: createInitialState() };
  }
}

function writeLocalState(state: SetupWizardState) {
  if (typeof window === "undefined") return;
  try {
    const existingRaw = window.localStorage.getItem(SETUP_WIZARD_STORAGE_KEY);
    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as Partial<SetupWizardState>;
      const existingTime = typeof existing.updatedAt === "string" ? Date.parse(existing.updatedAt) : NaN;
      const nextTime = typeof state.updatedAt === "string" ? Date.parse(state.updatedAt) : NaN;
      if (Number.isFinite(existingTime) && Number.isFinite(nextTime) && existingTime > nextTime) {
        return;
      }
    }
    window.localStorage.setItem(SETUP_WIZARD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 브라우저 저장소 제한 환경에서도 서버 파일 저장과 화면 동작은 유지한다.
  }
}

/**
 * 전용 상태 파일(K99-V3-Setup-Wizard.state.json) + localStorage 이중 중간 저장·이어하기 훅.
 */
export function useSetupWizardState() {
  const initial = useMemo(() => readLocalState(), []);
  const [state, setState] = useState<SetupWizardState>(initial.state);
  const [hasSavedSession, setHasSavedSession] = useState<boolean>(initial.hasSavedSession);
  const [serverLoaded, setServerLoaded] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [environment, setEnvironment] = useState<WizardEnvironmentInfo>({
    platform: "unknown",
    isLocalLoopback: false,
    canRunLocalChecks: false,
  });
  const [storeSnapshot, setStoreSnapshot] = useState<WizardStoreSnapshot | null>(null);

  const reloadFromServer = useCallback(async () => {
    try {
      const res = await setupWizardApi.getState();
      setEnvironment(res.environment);
      setStoreSnapshot(res.storeSnapshot);
      if (res.exists) {
        setState(res.state);
        setHasSavedSession(true);
        writeLocalState(res.state);
      }
      if (res.recoveredFromCorruption) {
        setSyncNotice("이전 저장 파일이 비정상 종료로 손상되어 안전한 초기 상태로 자동 복구했습니다.");
      }
      setServerLoaded(true);
    } catch {
      setServerLoaded(true);
      setSyncNotice("서버 상태 파일을 불러오지 못해 브라우저 임시 저장 내용으로 이어합니다.");
    }
  }, []);

  useEffect(() => {
    void reloadFromServer();
  }, [reloadFromServer]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SETUP_WIZARD_STORAGE_KEY || !e.newValue) return;
      const latest = readLocalState();
      if (!latest.hasSavedSession) return;
      setState((prev) => {
        const prevTime = Date.parse(prev.updatedAt);
        const latestTime = Date.parse(latest.state.updatedAt);
        return Number.isFinite(latestTime) && (!Number.isFinite(prevTime) || latestTime > prevTime)
          ? latest.state
          : prev;
      });
      setHasSavedSession(true);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setDiagnosisAnswer = useCallback(
    <K extends DiagnosisQuestionKey>(key: K, value: SetupDiagnosisAnswers[K]) => {
      setState((prev) => {
        const next = reconcileClientWizardState(prev, { [key]: value });
        writeLocalState(next);
        setHasSavedSession(true);
        void setupWizardApi.saveDiagnosis(next.diagnosis, next.phase, next.currentStepId).catch(() => {});
        return next;
      });
    },
    [],
  );

  const setPhase = useCallback((phase: SetupWizardPhase, currentStepId?: string | null) => {
    setState((prev) => {
      const next = reconcileClientWizardState(prev, {}, { phase, currentStepId });
      writeLocalState(next);
      setHasSavedSession(true);
      if (phase === "completed") {
        void setupWizardApi.completeWizard().catch(() => {});
      } else {
        void setupWizardApi.saveDiagnosis(next.diagnosis, next.phase, next.currentStepId).catch(() => {});
      }
      return next;
    });
  }, []);

  const updateStepStatus = useCallback(
    (
      stepId: string,
      tier: SetupStepTier,
      status: SetupStepStatus,
      extra?: Partial<
        Pick<SetupStepProgress, "recoveryAttempts" | "lastErrorCode" | "lastErrorMessage" | "skippedReason" | "remoteSupportRequestedAt">
      >,
    ) => {
      setState((prev) => {
        const current = prev.steps[stepId];
        const nextStep: SetupStepProgress = {
          stepId,
          tier,
          status,
          recoveryAttempts: extra?.recoveryAttempts ?? current?.recoveryAttempts ?? 0,
          lastErrorCode: extra?.lastErrorCode ?? current?.lastErrorCode,
          lastErrorMessage: extra?.lastErrorMessage ?? current?.lastErrorMessage,
          skippedReason: extra?.skippedReason ?? current?.skippedReason,
          remoteSupportRequestedAt: extra?.remoteSupportRequestedAt ?? current?.remoteSupportRequestedAt,
          updatedAt: new Date().toISOString(),
        };
        const next: SetupWizardState = {
          ...prev,
          currentStepId: stepId,
          steps: { ...prev.steps, [stepId]: nextStep },
          updatedAt: new Date().toISOString(),
        };
        writeLocalState(next);
        setHasSavedSession(true);
        void setupWizardApi
          .saveStep(stepId, {
            ...nextStep,
            phase: next.phase,
            currentStepId: stepId,
          })
          .catch(() => {});
        return next;
      });
    },
    [],
  );

  const resetWizard = useCallback(async () => {
    const fresh = createInitialState();
    setState(fresh);
    setHasSavedSession(false);
    setSyncNotice(null);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(SETUP_WIZARD_STORAGE_KEY);
      } catch {
        // 무시
      }
    }
    try {
      const res = await setupWizardApi.resetWizard();
      setState(res.state);
    } catch {
      // 로컬 초기화 유지
    }
  }, []);

  const answeredDiagnosisCount = useMemo(
    () => DIAGNOSIS_QUESTIONS.filter((q) => Boolean(state.diagnosis[q.key])).length,
    [state.diagnosis],
  );

  const evaluated = useMemo(() => evaluateWizardSteps(state.diagnosis), [state.diagnosis]);

  return {
    state,
    hasSavedSession,
    serverLoaded,
    syncNotice,
    environment,
    storeSnapshot,
    answeredDiagnosisCount,
    totalDiagnosisCount: DIAGNOSIS_QUESTIONS.length,
    primarySteps: evaluated.activePrimary,
    secondarySteps: evaluated.activeSecondary,
    hiddenSteps: evaluated.hiddenSteps,
    setDiagnosisAnswer,
    setPhase,
    updateStepStatus,
    resetWizard,
    reloadFromServer,
  };
}

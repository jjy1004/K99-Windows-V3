import { useCallback, useState } from "react";
import { setupWizardApi } from "./api";
import type { RemoteSupportDiagnosticSummary, SafetyGuardStage } from "./types";

/**
 * 1차 자동 해결 -> 2차 원격 도움 요청(요약 표시·복사) / [나중에 설정하고 바로 시작하기] 안전장치 훅.
 */
export function useSafetyGuard() {
  const [stage, setStage] = useState<SafetyGuardStage>("ready");
  const [attemptCount, setAttemptCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [lastStepCode, setLastStepCode] = useState<string | null>(null);
  const [lastMessage, setLastMessage] = useState<string>(
    "잘 안 되거나 막히셔도 괜찮습니다. 먼저 [1단계: 자동 해결 시도]를 눌러 보시고, 그래도 안 되면 원격 도움을 받거나 나중에 설정하고 바로 접수를 시작하실 수 있습니다.",
  );
  const [diagnosticSummary, setDiagnosticSummary] = useState<RemoteSupportDiagnosticSummary | null>(null);

  const runAutoRecovery = useCallback(async (stepId: string) => {
    setBusy(true);
    setStage("auto_recovering");
    try {
      const result = await setupWizardApi.runAutoRecovery(stepId);
      setAttemptCount(result.attemptCount);
      setLastStepCode(result.stepCode);
      setStage(result.nextStage);
      setLastMessage(result.message);
      return result;
    } catch {
      setAttemptCount((c) => c + 1);
      setStage("fallback_available");
      const message =
        "괜찮습니다! 자동으로 바로 해결되지 않았습니다. 아래 [2단계: 원격 도움 요청 보기]를 누르시거나 [나중에 설정하고 바로 시작하기]를 눌러 바로 업무를 보실 수 있습니다.";
      setLastMessage(message);
      return { recovered: false, message };
    } finally {
      setBusy(false);
    }
  }, []);

  const requestRemoteSupport = useCallback(async (stepId: string, note?: string) => {
    setBusy(true);
    try {
      const result = await setupWizardApi.requestFallback(stepId, "remote_support", { note });
      setLastStepCode(result.stepCode);
      setLastMessage(result.message);
      if (result.diagnosticSummary) {
        setDiagnosticSummary(result.diagnosticSummary);
      }
      return result;
    } catch {
      const message = "도움 요청 화면을 잠시 불러오지 못했습니다. 지금 보고 계신 단계 이름을 지원센터에 알려 주시면 바로 도와드립니다.";
      setLastMessage(message);
      return { accepted: false, message };
    } finally {
      setBusy(false);
    }
  }, []);

  const temporarySkip = useCallback(async (stepId: string, reason = "나중에 설정하고 바로 시작하기") => {
    setBusy(true);
    try {
      const result = await setupWizardApi.requestFallback(stepId, "temporary_skip", { reason });
      setLastStepCode(result.stepCode);
      setStage("resolved");
      setLastMessage(result.message);
      return result;
    } catch {
      const message = "이 단계는 나중에 하도록 저장했습니다. 지금 바로 접수 화면을 사용하실 수 있습니다.";
      setStage("resolved");
      setLastMessage(message);
      return { accepted: true, message };
    } finally {
      setIsBusyFallback();
    }
  }, []);

  function setIsBusyFallback() {
    setBusy(false);
  }

  const closeDiagnosticSummary = useCallback(() => {
    setDiagnosticSummary(null);
  }, []);

  const resetSafetyGuard = useCallback(() => {
    setStage("ready");
    setAttemptCount(0);
    setLastStepCode(null);
    setDiagnosticSummary(null);
    setLastMessage("도움말 상태를 처음으로 되돌렸습니다.");
  }, []);

  return {
    stage,
    attemptCount,
    busy,
    lastStepCode,
    lastMessage,
    diagnosticSummary,
    canUseFallback: stage === "fallback_available" || attemptCount > 0,
    runAutoRecovery,
    requestRemoteSupport,
    temporarySkip,
    closeDiagnosticSummary,
    resetSafetyGuard,
  };
}

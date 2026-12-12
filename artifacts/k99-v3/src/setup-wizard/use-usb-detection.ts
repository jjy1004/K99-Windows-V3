import { useCallback, useEffect, useRef, useState } from "react";
import { setupWizardApi } from "./api";
import type { UsbDetectionSnapshot } from "./types";

/**
 * 휴대폰 선 연결 확인 대기 훅.
 * - 매장 윈도우 컴퓨터에서는 3초 간격으로 사진 전송 가능한 선인지 확인한다.
 * - 미리보기 화면에서는 오류를 내지 않고 안전하게 안내한다.
 */
const MAX_POLL_ATTEMPTS = 12;

export function useUsbDetection() {
  const [snapshot, setSnapshot] = useState<UsbDetectionSnapshot>({
    state: "idle",
    message: "휴대폰을 선으로 컴퓨터에 꽂으신 뒤, 아래 [휴대폰 연결선 확인 시작] 버튼을 눌러 주세요.",
    checkedAt: new Date().toISOString(),
  });
  const [isBusy, setIsBusy] = useState(false);
  const [polling, setPolling] = useState(false);
  const timerRef = useRef<number | null>(null);
  const pollCountRef = useRef(0);
  const inFlightRef = useRef(false);
  const pollingRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const resetSnapshot = useCallback(() => {
    pollingRef.current = false;
    setPolling(false);
    clearTimer();
    pollCountRef.current = 0;
    setSnapshot({
      state: "idle",
      message: "선택하신 휴대폰 기종에 맞춰 다시 확인합니다. 필요 시 [휴대폰 연결선 확인 시작]을 눌러 주세요.",
      checkedAt: new Date().toISOString(),
    });
  }, [clearTimer]);

  const pollStatus = useCallback(async () => {
    if (inFlightRef.current) return undefined;
    pollCountRef.current += 1;
    if (pollCountRef.current > MAX_POLL_ATTEMPTS) {
      pollingRef.current = false;
      setPolling(false);
      clearTimer();
      const timedOut: UsbDetectionSnapshot = {
        state: "timeout",
        chargingOnlyHint: true,
        message:
          "연결 확인 시간이 지나 잠시 멈추었습니다. 충전 전용선인지 확인하시거나, 같은 와이파이라면 무선 연결로 바로 진행해 주세요.",
        checkedAt: new Date().toISOString(),
      };
      setSnapshot(timedOut);
      return timedOut;
    }
    inFlightRef.current = true;
    setIsBusy(true);
    try {
      const next = await setupWizardApi.usbStatus();
      setSnapshot(next);
      if (next.state === "data_connected" || next.state === "unsupported_environment" || next.state === "idle") {
        pollingRef.current = false;
        setPolling(false);
        clearTimer();
      }
      return next;
    } catch {
      const fallback: UsbDetectionSnapshot = {
        state: "error",
        chargingOnlyHint: true,
        message: "잠시 연결 상태를 확인하지 못했습니다. 선을 뺐다가 다시 꽂은 뒤 다시 눌러 주세요.",
        checkedAt: new Date().toISOString(),
      };
      setSnapshot(fallback);
      pollingRef.current = false;
      setPolling(false);
      clearTimer();
      return fallback;
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [clearTimer]);

  const startWaiting = useCallback(async () => {
    setIsBusy(true);
    clearTimer();
    pollCountRef.current = 0;
    try {
      const next = await setupWizardApi.usbStartWait();
      setSnapshot(next);
      if (next.state === "waiting" || next.state === "charging_only_suspected") {
        pollingRef.current = true;
        setPolling(true);
      } else {
        pollingRef.current = false;
        setPolling(false);
      }
    } catch {
      setSnapshot({
        state: "error",
        chargingOnlyHint: true,
        message: "연결 확인을 시작하지 못했습니다. 매장 윈도우 컴퓨터에서 실행 중인지 확인해 주세요.",
        checkedAt: new Date().toISOString(),
      });
      pollingRef.current = false;
      setPolling(false);
    } finally {
      setIsBusy(false);
    }
  }, [clearTimer]);

  const stopWaiting = useCallback(async () => {
    pollingRef.current = false;
    setPolling(false);
    clearTimer();
    pollCountRef.current = 0;
    setIsBusy(true);
    try {
      const next = await setupWizardApi.usbStopWait();
      setSnapshot(next);
    } catch {
      setSnapshot({
        state: "idle",
        message: "휴대폰 연결 확인을 잠시 멈추었습니다.",
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setIsBusy(false);
    }
  }, [clearTimer]);

  // 이전 USB 조회 응답이 완전히 끝난 뒤 3초 후 다음 확인을 예약해 PowerShell 중첩을 방지한다.
  useEffect(() => {
    if (!polling) {
      clearTimer();
      return;
    }
    let cancelled = false;
    const scheduleNext = () => {
      timerRef.current = window.setTimeout(() => {
        void pollStatus().then(() => {
          if (!cancelled && pollingRef.current) {
            scheduleNext();
          }
        });
      }, 3000);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      clearTimer();
    };
  }, [clearTimer, pollStatus, polling]);

  // 마법사 화면을 벗어날 때 서버 USB 대기 상태가 남아 있지 않도록 자동 해제한다.
  useEffect(() => {
    return () => {
      clearTimer();
      if (pollingRef.current) {
        pollingRef.current = false;
        void setupWizardApi.usbStopWait().catch(() => {});
      }
    };
  }, [clearTimer]);

  return {
    snapshot,
    isBusy,
    polling,
    startWaiting,
    pollStatus,
    stopWaiting,
    resetSnapshot,
  };
}

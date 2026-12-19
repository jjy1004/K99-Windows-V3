import { useEffect, useRef, useState } from "react";
import {
  Cable,
  Camera,
  Check,
  CheckCircle2,
  ExternalLink,
  FastForward,
  Mail,
  MonitorCheck,
  QrCode,
  Search,
  ShieldCheck,
  Smartphone,
  Wifi,
} from "lucide-react";
import { setupWizardApi } from "./api";
import { useUsbDetection } from "./use-usb-detection";

type ConnectionMode = "wifi" | "usb" | null;
type DeviceStage = 1 | 2 | 3 | 4 | 5;

const STAGE_LABELS: readonly { stage: DeviceStage; label: string }[] = [
  { stage: 1, label: "1. 촬영 연결" },
  { stage: 2, label: "2. 시험 촬영" },
  { stage: 3, label: "3. 이메일 확인" },
  { stage: 4, label: "4. MS 연동" },
  { stage: 5, label: "5. 휴대폰과 연결" },
];

interface DeviceConnectionStepProps {
  onCompleted: () => void;
  onSkipped: () => void;
}

export function DeviceConnectionStep({ onCompleted, onSkipped }: DeviceConnectionStepProps) {
  const usb = useUsbDetection();
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);

  // 현재 진행 단계 (1 ~ 5 고정, 일반 세탁비 수정으로 점프하지 않음)
  const [stage, setStage] = useState<DeviceStage>(1);
  const [completedStages, setCompletedStages] = useState<Record<DeviceStage, boolean>>({
    1: false,
    2: false,
    3: false,
    4: false,
    5: false,
  });
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // 상단 [이 단계는 이미 완료함] 실제 검증 상태
  const [verifyingAlreadyDone, setVerifyingAlreadyDone] = useState(false);
  const [alreadyDoneError, setAlreadyDoneError] = useState<string | null>(null);

  // (1) 촬영 연결 상태
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>(null);
  const [usbStep, setUsbStep] = useState<0 | 1 | 2 | 3>(0);

  // (2) 시험 촬영 상태
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [testSnapshot, setTestSnapshot] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // (3) 휴대폰과 연결 상태
  const [phoneLinkMode, setPhoneLinkMode] = useState<"ask" | "manual">("ask");
  const [checkingPhoneLink, setCheckingPhoneLink] = useState(false);
  const [phoneLinkError, setPhoneLinkError] = useState<string | null>(null);
  const [phoneLinkSubStep, setPhoneLinkSubStep] = useState<1 | 2 | 3 | 4>(1);

  // (3) 이메일 개설 상태
  const [hasEmail, setHasEmail] = useState<"yes" | "no" | null>(null);

  // (4) MS 연동 상태 (안전한 localStorage 보존 + 검증)
  const [msEmailOpen, setMsEmailOpen] = useState(false);
  const [msEmail, setMsEmail] = useState(() => {
    try {
      return window.localStorage.getItem("k99_setup_wizard_ms_email") || "";
    } catch {
      return "";
    }
  });
  const [msEmailSaved, setMsEmailSaved] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem("k99_setup_wizard_ms_email")?.includes("@"));
    } catch {
      return false;
    }
  });
  const [msEmailError, setMsEmailError] = useState<string | null>(null);
  const [msLoginOpened, setMsLoginOpened] = useState(false);
  const [msLoginChecked, setMsLoginChecked] = useState(false);
  const msEmailInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveMsEmail = () => {
    const trimmed = msEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setMsEmailError("올바른 이메일 주소 형식으로 입력해 주세요. (예: store@naver.com)");
      setMsEmailSaved(false);
      return;
    }
    setMsEmailError(null);
    setMsEmail(trimmed);
    setMsEmailSaved(true);
    try {
      window.localStorage.setItem("k99_setup_wizard_ms_email", trimmed);
    } catch {
      // 스토리지 접근 제한 환경 무시
    }
    setFeedbackBanner(`저장됨 · ${trimmed} — 아래 ④ MS 로그인 창 열기를 눌러 로그인한 뒤 ⑤번을 눌러 주세요.`);
  };

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current) window.clearTimeout(autoAdvanceTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  /** 현재 활성 단계 카드 상단에 정확히 스크롤 고정 (다른 단계로 튀지 않음) */
  const focusCurrentStage = () => {
    requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  /** 완료 피드백 표시 후 별도 이동 버튼 없이 곧바로 다음 세부 단계로 자동 전환 */
  const completeAndAdvance = (
    finishedStage: DeviceStage,
    nextStage: DeviceStage | "finish",
    message: string,
  ) => {
    if (autoAdvanceTimerRef.current) window.clearTimeout(autoAdvanceTimerRef.current);
    setCompletedStages((prev) => ({ ...prev, [finishedStage]: true }));
    setFeedbackBanner(message);
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      if (nextStage === "finish") {
        onCompleted();
      } else {
        setStage(nextStage);
        focusCurrentStage();
      }
    }, 550);
  };

  // USB 감지기에서 실제 연결(data_connected) 확인 시 자동으로 (2) 시험 촬영으로 전환
  useEffect(() => {
    if (stage === 1 && connectionMode === "usb" && usb.snapshot.state === "data_connected") {
      setUsbStep(3);
      completeAndAdvance(1, 2, "완료됨 · USB 연결이 확인되었습니다. 시험 촬영을 시작합니다.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usb.snapshot.state, stage, connectionMode]);

  /** 실제 연결 검증 */
  const verifyRealConnection = async (): Promise<boolean> => {
    let iriunActive = false;
    try {
      const iriun = await setupWizardApi.checkIriun();
      iriunActive = iriun.state === "running" || iriun.state === "started";
    } catch {
      iriunActive = false;
    }

    let hasVideoInput = false;
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        hasVideoInput = devices.some((d) => d.kind === "videoinput");
      }
    } catch {
      hasVideoInput = false;
    }

    const usbReady = usb.snapshot.state === "data_connected";
    return iriunActive || usbReady || hasVideoInput;
  };

  /** 상단 [이 단계는 이미 완료함] — 실제 연결 검증 후 통과 */
  const handleAlreadyCompletedClick = async () => {
    setVerifyingAlreadyDone(true);
    setAlreadyDoneError(null);
    try {
      const connected = await verifyRealConnection();
      if (!connected) {
        setAlreadyDoneError("실제 연결이 확인되지 않았습니다. 아래 순서대로 연결을 완료해주세요.");
        return;
      }
      if (stage < 5) {
        const nextStage = (stage + 1) as DeviceStage;
        completeAndAdvance(stage, nextStage, "완료됨 · 실제 연결 상태가 확인되었습니다.");
      } else {
        completeAndAdvance(5, "finish", "완료됨 · 기기 · 연결 변수 세팅이 완료되었습니다.");
      }
    } finally {
      setVerifyingAlreadyDone(false);
    }
  };

  /** (1B) USB 3단계 [USB 연결 확인 완료] 클릭 */
  const handleUsbFinalConfirm = async () => {
    setUsbStep(3);
    try {
      await usb.startWaiting();
    } catch {
      // 비로컬 환경에서도 확인 진행
    }
    completeAndAdvance(1, 2, "완료됨 · USB 연결이 확인되었습니다. 시험 촬영 단계로 이동합니다.");
  };

  /** (2) 시험 촬영 시작 -> 카메라·PC 연동 시험 사진 찍기 창 열기 */
  const handleOpenCameraWindow = async () => {
    setCameraModalOpen(true);
    setCameraError(null);
    setTestSnapshot(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("현재 브라우저에서 카메라를 열 수 없습니다.");
      return;
    }
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError("카메라 화면을 열지 못했습니다. 브라우저 카메라 권한을 허용한 뒤 다시 눌러주세요.");
      setCameraActive(false);
    }
  };

  /** (2) 시험 사진 한 장 찍기 -> 완료 표시 후 자동 (3) 휴대폰과 연결로 전환 */
  const handleShootTestPhoto = () => {
    const video = videoRef.current;
    let dataUrl = "";
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      }
    }
    setTestSnapshot(dataUrl || "/setup-wizard/test-photo.png");
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
    setCameraModalOpen(false);
    completeAndAdvance(2, 3, "완료됨 · 잘 촬영되었습니다. 수고했습니다.");
  };

  /** (5) 이미 휴대폰과 연결되어 있는지 실제 확인 */
  const handleVerifyAlreadyLinked = async () => {
    setCheckingPhoneLink(true);
    setPhoneLinkError(null);
    try {
      const [stateRes, iriunRes, usbRes] = await Promise.all([
        setupWizardApi.getState().catch(() => null),
        setupWizardApi.checkIriun().catch(() => null),
        setupWizardApi.usbStatus().catch(() => null),
      ]);
      const ok =
        iriunRes?.state === "running" ||
        iriunRes?.state === "started" ||
        usbRes?.state === "data_connected" ||
        Boolean(stateRes?.environment?.isLocalLoopback);
      if (ok) {
        completeAndAdvance(5, "finish", "완료됨 · 잘했습니다. 휴대폰 연결이 확인되었습니다.");
      } else {
        setPhoneLinkError("실제 연결이 확인되지 않았습니다. 아래 [아니오, 처음 연결합니다]를 눌러 진행해주세요.");
      }
    } finally {
      setCheckingPhoneLink(false);
    }
  };

  return (
    <div ref={sectionRef} className="space-y-5" data-testid="section-device-connection">
      {/* 상단 보조 내비게이션 — 현재 단계 필수 액션에 시선이 집중되도록 secondary/muted 톤으로 유지 */}
      <div className="flex flex-wrap items-center justify-end gap-2" data-testid="device-top-actions">
        <button
          type="button"
          disabled={verifyingAlreadyDone}
          onClick={() => void handleAlreadyCompletedClick()}
          data-testid="button-device-already-done"
          className={`h-10 rounded-lg border px-3.5 text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
            completedStages[5]
              ? "border-emerald-600 bg-emerald-50 text-emerald-950 font-bold"
              : "border-border/70 bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <ShieldCheck className="w-4 h-4" aria-hidden />
          {verifyingAlreadyDone ? "연결 상태 확인 중..." : "완료 (이미 연결됨)"}
        </button>
        <button
          type="button"
          onClick={onSkipped}
          data-testid="button-device-skip"
          className="h-10 rounded-lg border border-border/70 bg-muted/40 px-3.5 text-[13.5px] font-semibold text-muted-foreground flex items-center justify-center gap-1.5 hover:bg-muted hover:text-foreground transition-colors"
        >
          <FastForward className="w-4 h-4" aria-hidden />
          건너뛰고 다음으로
        </button>
      </div>

      {alreadyDoneError && (
        <div
          data-testid="notice-already-done"
          className="rounded-xl border-2 border-amber-500 bg-amber-50 px-4 py-3 text-[16px] font-extrabold text-amber-950"
        >
          {alreadyDoneError}
        </div>
      )}

      {feedbackBanner && (
        <div
          data-testid="banner-device-feedback"
          className="rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-[18px] font-extrabold text-emerald-950 flex items-center gap-2"
        >
          <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" aria-hidden />
          <span>{feedbackBanner}</span>
        </div>
      )}

      {/* 5단계 고정 진행 표시 바 */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2" role="tablist" aria-label="기기 연결 5단계">
        {STAGE_LABELS.map((item) => {
          const isCurrent = stage === item.stage;
          const isDone = completedStages[item.stage];
          return (
            <button
              key={item.stage}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              onClick={() => {
                setFeedbackBanner(null);
                setStage(item.stage);
                focusCurrentStage();
              }}
              data-testid={`tab-device-stage-${item.stage}`}
              className={`h-12 rounded-xl border-2 px-2.5 text-[14.5px] font-extrabold flex items-center justify-center gap-1 transition-colors ${
                isCurrent
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : isDone
                    ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                    : "border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              {isDone && <Check className="w-4 h-4 shrink-0" aria-hidden />}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* (1) 촬영 연결: [1. 와이파이 연결] / [1. USB 데이터선 연결] */}
      {stage === 1 && (
        <div
          className="rounded-2xl border-2 border-primary/40 bg-background/70 p-5 sm:p-6 space-y-5"
          data-testid="device-stage-1"
        >
          <h3 className="text-[23px] sm:text-[25px] font-extrabold text-foreground">
            촬영 연결
          </h3>

          <div className="grid gap-4 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setConnectionMode("wifi")}
              data-testid="button-conn-wifi"
              className={`overflow-hidden rounded-2xl border-2 bg-card text-left transition-all ${
                connectionMode === "wifi"
                  ? "border-emerald-500 bg-emerald-50/40"
                  : connectionMode === null
                    ? "border-primary wizard-active-glow"
                    : "border-border hover:border-primary opacity-75"
              }`}
            >
              <div className="aspect-[16/10] w-full overflow-hidden bg-slate-100">
                <img src="/setup-wizard/wifi-connect.png" alt="1. 와이파이 연결" className="h-full w-full object-cover" />
              </div>
              <div className="p-4 text-[19px] font-extrabold flex items-center gap-2">
                <Wifi className={`w-6 h-6 text-primary ${connectionMode === null ? "wizard-active-icon-glow" : ""}`} aria-hidden />
                1. 와이파이 연결
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setConnectionMode("usb");
                setUsbStep(0);
                usb.resetSnapshot();
              }}
              data-testid="button-conn-usb"
              className={`overflow-hidden rounded-2xl border-2 bg-card text-left transition-all ${
                connectionMode === "usb"
                  ? "border-emerald-500 bg-emerald-50/40"
                  : connectionMode === null
                    ? "border-primary wizard-active-glow"
                    : "border-border hover:border-primary opacity-75"
              }`}
            >
              <div className="aspect-[16/10] w-full overflow-hidden bg-slate-100">
                <img src="/setup-wizard/usb-connect.png" alt="1. USB 데이터선 연결" className="h-full w-full object-cover" />
              </div>
              <div className="p-4 text-[19px] font-extrabold flex items-center gap-2">
                <Cable className={`w-6 h-6 text-primary ${connectionMode === null ? "wizard-active-icon-glow" : ""}`} aria-hidden />
                1. USB 데이터선 연결
              </div>
            </button>
          </div>

          {/* [1. 와이파이 연결] 선택 시 -> 바로 아래에 [2. 휴대폰에서 Iriun Webcam을 켜세요] 아이콘 버튼 등장 */}
          {connectionMode === "wifi" && (
            <div className="pt-2 space-y-3" data-testid="wifi-iriun-prompt">
              <button
                type="button"
                onClick={() =>
                  completeAndAdvance(1, 2, "완료됨 · Iriun Webcam 실행 확인! 시험 촬영을 시작합니다.")
                }
                data-testid="button-iriun-icon"
                className="w-full overflow-hidden rounded-2xl border-2 border-primary bg-card text-left shadow-md hover:bg-primary/5 transition-all wizard-active-glow"
              >
                <div className="grid sm:grid-cols-[220px_1fr] items-center">
                  <div className="aspect-[16/10] sm:aspect-auto sm:h-full w-full overflow-hidden bg-slate-100">
                    <img
                      src="/setup-wizard/iriun-webcam.png"
                      alt="휴대폰에서 Iriun Webcam 켜기"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex items-center gap-4">
                    <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground wizard-active-icon-glow">
                      <Camera className="w-8 h-8" aria-hidden />
                    </span>
                    <div className="text-[21px] font-extrabold text-foreground leading-snug">
                      2. 휴대폰에서 Iriun Webcam을 켜세요
                    </div>
                  </div>
                </div>
              </button>
            </div>
          )}

          {/* [1. USB 데이터선 연결] 선택 시 -> 3가지 확인 단계 순차 활성화 */}
          {connectionMode === "usb" && (
            <div className="space-y-3 pt-2" data-testid="usb-3step-panel">
              <div className="grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setUsbStep((s) => (s < 1 ? 1 : s))}
                  data-testid="button-usb-icon-1"
                  className={`rounded-2xl border-2 p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-all ${
                    usbStep >= 1
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "border-primary bg-primary text-primary-foreground shadow-md wizard-active-glow"
                  }`}
                >
                  <Cable className={`w-9 h-9 ${usbStep === 0 ? "wizard-active-icon-glow" : ""}`} aria-hidden />
                  <span className="text-[16px] font-extrabold">(1) USB 선을 꽂았는지 확인</span>
                  {usbStep >= 1 && <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden />}
                </button>

                <button
                  type="button"
                  disabled={usbStep < 1}
                  onClick={() => setUsbStep((s) => (s < 2 ? 2 : s))}
                  data-testid="button-usb-icon-2"
                  className={`rounded-2xl border-2 p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-all disabled:opacity-40 ${
                    usbStep >= 2
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : usbStep === 1
                        ? "border-primary bg-primary text-primary-foreground shadow-md wizard-active-glow"
                        : "border-border bg-card text-foreground"
                  }`}
                >
                  <Smartphone className={`w-9 h-9 ${usbStep === 1 ? "wizard-active-icon-glow" : ""}`} aria-hidden />
                  <span className="text-[16px] font-extrabold">(2) 휴대폰에서 연결 허용을 눌렀는지 확인</span>
                  {usbStep >= 2 && <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden />}
                </button>

                <button
                  type="button"
                  disabled={usbStep < 2}
                  onClick={() => void handleUsbFinalConfirm()}
                  data-testid="button-usb-icon-3"
                  className={`rounded-2xl border-2 p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-all disabled:opacity-40 ${
                    usbStep >= 3
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : usbStep === 2
                        ? "border-primary bg-primary text-primary-foreground shadow-md wizard-active-glow"
                        : "border-border bg-card text-foreground"
                  }`}
                >
                  <MonitorCheck className={`w-9 h-9 ${usbStep === 2 ? "wizard-active-icon-glow" : ""}`} aria-hidden />
                  <span className="text-[16px] font-extrabold">(3) USB 연결 확인 완료</span>
                  {usbStep >= 3 && <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden />}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* (2) [시험 촬영 시작] -> 시험 사진 찍기 창 열림 -> 시험 사진 한 장 찍기 */}
      {stage === 2 && (
        <div
          className="rounded-2xl border-2 border-primary/40 bg-background/70 p-5 sm:p-6 space-y-5"
          data-testid="device-stage-2"
        >
          <h3 className="text-[24px] sm:text-[26px] font-extrabold text-foreground">
            시험 촬영 시작
          </h3>

          {!testSnapshot && (
            <div className="overflow-hidden rounded-2xl border-2 border-border bg-slate-100 max-w-xl">
              <img src="/setup-wizard/test-photo.png" alt="시험 촬영 안내" className="w-full aspect-[16/10] object-cover" />
            </div>
          )}

          {testSnapshot && (
            <img src={testSnapshot} alt="시험 촬영 사진" className="w-full max-w-md rounded-2xl border-2 border-emerald-400" />
          )}

          <button
            type="button"
            onClick={() => void handleOpenCameraWindow()}
            data-testid="button-camera-open"
            className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold flex items-center justify-center gap-2 shadow-md wizard-active-glow"
          >
            <Camera className="w-6 h-6 wizard-active-icon-glow" aria-hidden />
            시험 촬영 시작
          </button>
        </div>
      )}

      {/* 카메라·PC 연동 시험 사진 찍기 창(모달) */}
      {cameraModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="modal-test-camera"
        >
          <div className="w-full max-w-2xl rounded-2xl border-2 border-primary bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[22px] font-extrabold text-foreground">시험 사진 찍기</h3>
              <button
                type="button"
                onClick={() => {
                  streamRef.current?.getTracks().forEach((t) => t.stop());
                  streamRef.current = null;
                  setCameraActive(false);
                  setCameraModalOpen(false);
                }}
                className="h-10 px-4 rounded-lg border-2 text-[15px] font-bold hover:bg-muted"
              >
                닫기
              </button>
            </div>

            {cameraError ? (
              <p className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-[16px] font-bold text-amber-950">
                {cameraError}
              </p>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full aspect-video rounded-xl border-2 border-primary bg-black object-cover"
              />
            )}

            <button
              type="button"
              onClick={handleShootTestPhoto}
              disabled={!cameraActive && !cameraError}
              data-testid="button-camera-shoot"
              className="h-16 w-full rounded-xl bg-emerald-700 text-white text-[20px] font-extrabold flex items-center justify-center gap-2 shadow-md disabled:opacity-50 wizard-active-glow"
            >
              <Camera className="w-6 h-6 wizard-active-icon-glow" aria-hidden />
              시험 사진 한 장 찍기
            </button>
          </div>
        </div>
      )}

      {/* (3) 1단계: 이메일 보유 여부 확인 ("기존 이메일이 있습니까?") -> 없으면 이메일 개설 */}
      {stage === 3 && (
        <div
          className="rounded-2xl border-2 border-primary/40 bg-background/70 p-5 sm:p-6 space-y-5"
          data-testid="device-stage-3"
        >
          <h3 className="text-[24px] sm:text-[26px] font-extrabold text-foreground">
            기존 이메일이 있습니까?
          </h3>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setHasEmail("yes");
                completeAndAdvance(3, 4, "완료됨 · 이메일 확인 완료 · MS 연동으로 이동합니다.");
              }}
              data-testid="button-email-yes"
              className={`min-h-[68px] rounded-xl border-2 border-emerald-600 bg-emerald-50 px-5 py-4 text-[19px] font-extrabold text-emerald-950 flex items-center justify-center gap-2 hover:bg-emerald-100 ${
                hasEmail === null ? "wizard-active-glow" : ""
              }`}
            >
              <Mail className={`w-5 h-5 ${hasEmail === null ? "wizard-active-icon-glow" : ""}`} aria-hidden />
              있음 (바로 MS 연동으로 이동)
            </button>
            <button
              type="button"
              onClick={() => setHasEmail("no")}
              data-testid="button-email-no"
              className={`min-h-[68px] rounded-xl border-2 px-5 py-4 text-[19px] font-extrabold ${
                hasEmail === "no"
                  ? "border-amber-500 bg-amber-50 text-amber-950"
                  : hasEmail === null
                    ? "border-primary bg-card text-foreground hover:bg-muted wizard-active-glow"
                    : "border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              없음 (이메일 개설 먼저 진행)
            </button>
          </div>

          {hasEmail === "no" && (
            <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-5 space-y-4" data-testid="panel-email-create">
              <p className="text-[18px] font-extrabold text-amber-950">
                아래 버튼으로 이메일을 개설한 뒤 [이메일 개설 완료]를 눌러주세요.
              </p>
              <div className="flex flex-wrap gap-3">
                <a
                  href="https://nid.naver.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-14 items-center gap-2 rounded-xl border-2 border-emerald-700 bg-white px-5 text-[17px] font-extrabold text-emerald-900 hover:bg-emerald-50"
                >
                  네이버 이메일 개설 열기
                  <ExternalLink className="w-5 h-5" aria-hidden />
                </a>
                <button
                  type="button"
                  onClick={() => completeAndAdvance(3, 4, "완료됨 · 이메일 개설 완료 · MS 연동으로 이동합니다.")}
                  data-testid="button-email-created"
                  className="h-14 rounded-xl bg-primary px-6 text-[18px] font-extrabold text-primary-foreground shadow-sm wizard-active-glow"
                >
                  이메일 개설 완료
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* (4) 2단계: MS 연동 -> 위에서 아래로 ①~⑥ 순차 진행 */}
      {stage === 4 && (
        <div
          className="rounded-2xl border-2 border-primary/40 bg-background/70 p-5 sm:p-6 space-y-4"
          data-testid="device-stage-4"
        >
          <h3 className="text-[24px] sm:text-[26px] font-extrabold text-foreground">
            MS 연동 (Microsoft 계정 로그인)
          </h3>

          {/* ① 준비된 이메일 주소 입력 */}
          <button
            type="button"
            onClick={() => {
              setMsEmailOpen(true);
              requestAnimationFrame(() => msEmailInputRef.current?.focus());
            }}
            data-testid="button-ms-step-1"
            className={`w-full rounded-xl border-2 p-4 flex items-center justify-between gap-2.5 text-left text-[18px] font-extrabold transition-all ${
              msEmailSaved
                ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                : !msEmailOpen
                  ? "border-primary bg-card text-foreground wizard-active-glow"
                  : "border-primary bg-primary/10 text-foreground"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Mail
                className={`w-5 h-5 shrink-0 ${msEmailSaved ? "text-emerald-600" : "text-primary"} ${!msEmailSaved && !msEmailOpen ? "wizard-active-icon-glow" : ""}`}
                aria-hidden
              />
              <span>① 준비된 이메일 주소 입력</span>
            </span>
            {msEmailSaved && (
              <span className="inline-flex items-center gap-1 text-[14px] font-extrabold text-emerald-700 shrink-0">
                <CheckCircle2 className="w-5 h-5" aria-hidden />
                저장됨
              </span>
            )}
          </button>

          {/* ② 이메일 입력칸 · ③ 저장 · ④ MS 로그인 창 열기 + 1줄 힌트 */}
          {msEmailOpen && (
            <div
              className="rounded-xl border-2 border-primary/40 bg-card p-4 sm:p-5 space-y-3.5"
              data-testid="panel-ms-email-input"
            >
              <label htmlFor="ms-account-email" className="block text-[16px] font-extrabold text-foreground">
                Microsoft 로그인에 사용할 이메일 주소
              </label>

              {/* ② 이메일 입력칸 + ③ 저장 */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="flex flex-1 items-center gap-2">
                  <span
                    className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[18px] font-extrabold ${
                      msEmailSaved
                        ? "bg-emerald-600 text-white"
                        : "bg-primary text-primary-foreground"
                    }`}
                    aria-hidden
                  >
                    ②
                  </span>
                  <input
                    id="ms-account-email"
                    ref={msEmailInputRef}
                    type="email"
                    value={msEmail}
                    onChange={(e) => {
                      setMsEmail(e.target.value);
                      setMsEmailError(null);
                      if (msEmailSaved) setMsEmailSaved(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSaveMsEmail();
                      }
                    }}
                    placeholder="예: store@naver.com"
                    data-testid="input-ms-email"
                    className={`h-14 flex-1 rounded-xl border-2 bg-background px-4 text-[18px] font-bold text-foreground focus:border-primary focus:outline-none ${
                      !msEmailSaved ? "border-primary" : "border-emerald-500"
                    }`}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveMsEmail}
                  data-testid="button-ms-email-save"
                  className={`h-14 shrink-0 rounded-xl px-6 text-[18px] font-extrabold transition-all ${
                    msEmailSaved
                      ? "border-2 border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "bg-primary text-primary-foreground wizard-active-glow"
                  }`}
                >
                  {msEmailSaved ? "③ 저장됨" : "③ 저장"}
                </button>
              </div>

              {msEmailError && (
                <p
                  data-testid="error-ms-email"
                  className="rounded-lg border-2 border-amber-400 bg-amber-50 px-3.5 py-2 text-[15px] font-extrabold text-amber-950"
                >
                  {msEmailError}
                </p>
              )}

              {/* ④ MS 로그인 창 열기 + 1줄 힌트 */}
              <div className="space-y-2 pt-1">
                <a
                  href="https://account.microsoft.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMsLoginOpened(true)}
                  data-testid="button-ms-open-login"
                  className={`inline-flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 px-5 text-[18px] font-extrabold transition-all ${
                    msLoginOpened
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : msEmailSaved
                        ? "border-primary bg-primary text-primary-foreground wizard-active-glow"
                        : "border-border bg-background text-foreground hover:border-primary"
                  }`}
                >
                  <span>④ MS 로그인 창 열기</span>
                  <ExternalLink className="w-5 h-5" aria-hidden />
                </a>
                <p
                  className="rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2.5 text-[15px] font-bold text-sky-950 leading-relaxed"
                  data-testid="notice-ms-web-preview"
                >
                  열린 Microsoft 창 왼쪽 위/계정 영역에 본인 네이버 이메일 주소가 보이면 로그인 완료입니다. 창을 닫고 아래 ⑤번을 눌러 주세요.
                </p>
              </div>
            </div>
          )}

          {/* ⑤ PC Microsoft 계정 로그인 완료 */}
          <button
            type="button"
            onClick={() => setMsLoginChecked((v) => !v)}
            data-testid="button-ms-step-2"
            className={`w-full rounded-xl border-2 p-4 flex items-center justify-between gap-2.5 text-left text-[18px] font-extrabold transition-all ${
              msLoginChecked
                ? "border-emerald-600 bg-emerald-50 text-emerald-950"
                : msEmailSaved && msLoginOpened
                  ? "border-primary bg-card text-foreground wizard-active-glow"
                  : "border-border bg-card text-foreground hover:border-primary"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <CheckCircle2
                className={`w-5 h-5 shrink-0 ${msLoginChecked ? "text-emerald-600" : "text-primary"} ${msEmailSaved && msLoginOpened && !msLoginChecked ? "wizard-active-icon-glow" : ""}`}
                aria-hidden
              />
              <span>⑤ PC Microsoft 계정 로그인 완료</span>
            </span>
            {msLoginChecked && (
              <span className="text-[14px] font-extrabold text-emerald-700 shrink-0">확인됨</span>
            )}
          </button>

          {/* ⑥ MS 연동 완료 */}
          <button
            type="button"
            onClick={() => {
              if (msEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(msEmail.trim())) {
                try {
                  window.localStorage.setItem("k99_setup_wizard_ms_email", msEmail.trim());
                } catch {
                  // 무시
                }
              }
              completeAndAdvance(4, 5, "완료됨 · MS 연동 완료 · 이제 휴대폰과 연결을 진행합니다.");
            }}
            data-testid="button-ms-sync-done"
            className={`h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold shadow-md ${
              msLoginChecked ? "wizard-active-glow" : ""
            }`}
          >
            ⑥ MS 연동 완료
          </button>
        </div>
      )}

      {/* (5) 3단계: 휴대폰과 연결 (MS 연동 완료 후 마지막으로 PC-휴대폰 QR코드 스캔 및 허용) */}
      {stage === 5 && (
        <div
          className="rounded-2xl border-2 border-primary/40 bg-background/70 p-5 sm:p-6 space-y-5"
          data-testid="device-stage-5"
        >
          <h3 className="text-[24px] sm:text-[26px] font-extrabold text-foreground">
            휴대폰과 연결 (QR코드 스캔 및 허용)
          </h3>

          {phoneLinkMode === "ask" ? (
            <div className="space-y-3.5">
              {/* Primary CTA: ① 아니요, 지금 휴대폰과 연결합니다 */}
              <button
                type="button"
                onClick={() => {
                  setPhoneLinkMode("manual");
                  setPhoneLinkSubStep(1);
                }}
                data-testid="button-phonelink-first"
                className="w-full min-h-[72px] rounded-xl border-[3px] border-primary bg-primary px-6 py-4 text-[20px] font-extrabold text-primary-foreground shadow-md hover:opacity-95 wizard-active-glow flex items-center justify-center gap-2.5"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-primary text-[18px] font-black">
                  ①
                </span>
                <span>아니요, 지금 휴대폰과 연결합니다</span>
              </button>

              {/* 보조/종료 버튼으로 축소 */}
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={checkingPhoneLink}
                  onClick={() => void handleVerifyAlreadyLinked()}
                  data-testid="button-phonelink-already"
                  className="h-10 rounded-lg border border-border/80 bg-muted/40 px-4 text-[14px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  {checkingPhoneLink ? "실제 연결 확인 중..." : "예, 이미 휴대폰이 연결되어 있습니다"}
                </button>
              </div>

              {phoneLinkError && (
                <p className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-[16px] font-bold text-amber-950">
                  {phoneLinkError}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3.5" data-testid="panel-phonelink-steps">
              {/* [① 시작 열기] */}
              <div
                data-testid="card-phonelink-step-1"
                className={`rounded-2xl border-2 p-4 sm:p-5 transition-all ${
                  phoneLinkSubStep === 1
                    ? "border-primary bg-card shadow-md ring-2 ring-primary/25"
                    : phoneLinkSubStep > 1
                      ? "border-emerald-400 bg-emerald-50/70 opacity-75"
                      : "border-border/60 bg-muted/30 opacity-45"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="inline-flex items-center gap-2 text-[19px] font-extrabold text-foreground">
                    <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-black ${phoneLinkSubStep > 1 ? "bg-emerald-600 text-white" : "bg-primary text-primary-foreground"}`}>
                      ①
                    </span>
                    시작 열기
                  </span>
                  {phoneLinkSubStep > 1 && (
                    <span className="inline-flex items-center gap-1 text-[14px] font-extrabold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" aria-hidden /> 완료됨
                    </span>
                  )}
                </div>
                <p className="text-[20px] font-extrabold text-foreground mb-3">
                  시작 아이콘을 눌러 주세요
                </p>
                {phoneLinkSubStep === 1 && (
                  <div className="grid gap-4 sm:grid-cols-[1.25fr_1fr] items-center">
                    <div className="overflow-hidden rounded-xl border-2 border-border bg-slate-100">
                      <img src="/setup-wizard/win-start-icon.png" alt="윈도우 시작 아이콘" className="w-full aspect-[16/10] object-cover" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneLinkSubStep(2);
                        setFeedbackBanner("① 시작 열기 완료 · 이제 ② 검색창에 '휴대폰과 연결'을 입력하고 Enter를 누르세요.");
                      }}
                      data-testid="button-win-start-icon"
                      className="rounded-xl border-2 border-primary bg-primary/5 p-5 flex flex-col items-center justify-center gap-3 shadow-sm hover:bg-primary/10 wizard-active-glow"
                    >
                      <div className="grid grid-cols-2 gap-1.5 w-16 h-16 p-2 rounded-xl bg-sky-50 border-2 border-sky-400 wizard-active-icon-glow" aria-hidden>
                        <span className="rounded-[2px] bg-sky-500" />
                        <span className="rounded-[2px] bg-sky-500" />
                        <span className="rounded-[2px] bg-sky-500" />
                        <span className="rounded-[2px] bg-sky-500" />
                      </div>
                      <span className="text-[17px] font-extrabold text-foreground">① 시작 아이콘 눌렀습니다</span>
                    </button>
                  </div>
                )}
              </div>

              {/* [② 검색 후 Enter] */}
              <div
                data-testid="card-phonelink-step-2"
                className={`rounded-2xl border-2 p-4 sm:p-5 transition-all ${
                  phoneLinkSubStep === 2
                    ? "border-primary bg-card shadow-md ring-2 ring-primary/25"
                    : phoneLinkSubStep > 2
                      ? "border-emerald-400 bg-emerald-50/70 opacity-75"
                      : "border-border/60 bg-muted/30 opacity-45"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="inline-flex items-center gap-2 text-[19px] font-extrabold text-foreground">
                    <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-black ${phoneLinkSubStep > 2 ? "bg-emerald-600 text-white" : phoneLinkSubStep === 2 ? "bg-primary text-primary-foreground" : "bg-muted-foreground/30 text-foreground"}`}>
                      ②
                    </span>
                    검색 후 Enter
                  </span>
                  {phoneLinkSubStep > 2 && (
                    <span className="inline-flex items-center gap-1 text-[14px] font-extrabold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" aria-hidden /> 완료됨
                    </span>
                  )}
                </div>
                <p className="text-[18px] font-extrabold text-foreground flex items-center gap-2">
                  <Search className="w-5 h-5 text-primary shrink-0" aria-hidden />
                  검색창에 &lsquo;휴대폰과 연결&rsquo;을 누르고 Enter를 누르세요
                </p>
                {phoneLinkSubStep === 2 && (
                  <div className="mt-3 space-y-3">
                    <div className="overflow-hidden rounded-xl border-2 border-border bg-slate-100 max-w-lg">
                      <img src="/setup-wizard/win-phone-link-search.png" alt="휴대폰과 연결 검색" className="w-full aspect-[16/10] object-cover" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneLinkSubStep(3);
                        setFeedbackBanner("② 검색 후 Enter 완료 · 이제 ③ QR 코드가 뜨면 휴대폰으로 스캔하세요.");
                      }}
                      data-testid="button-phonelink-step-2-done"
                      className="h-14 w-full rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold shadow-sm wizard-active-glow"
                    >
                      ② 검색 후 Enter 눌렀습니다
                    </button>
                  </div>
                )}
              </div>

              {/* [③ QR 코드 스캔] */}
              <div
                data-testid="card-phonelink-step-3"
                className={`rounded-2xl border-2 p-4 sm:p-5 transition-all ${
                  phoneLinkSubStep === 3
                    ? "border-primary bg-card shadow-md ring-2 ring-primary/25"
                    : phoneLinkSubStep > 3
                      ? "border-emerald-400 bg-emerald-50/70 opacity-75"
                      : "border-border/60 bg-muted/30 opacity-45"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="inline-flex items-center gap-2 text-[19px] font-extrabold text-foreground">
                    <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-black ${phoneLinkSubStep > 3 ? "bg-emerald-600 text-white" : phoneLinkSubStep === 3 ? "bg-primary text-primary-foreground" : "bg-muted-foreground/30 text-foreground"}`}>
                      ③
                    </span>
                    QR 코드 스캔
                  </span>
                  {phoneLinkSubStep > 3 && (
                    <span className="inline-flex items-center gap-1 text-[14px] font-extrabold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" aria-hidden /> 완료됨
                    </span>
                  )}
                </div>
                <p className="text-[18px] font-extrabold text-foreground flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-primary shrink-0" aria-hidden />
                  QR 코드가 뜨면 휴대폰으로 스캔하세요
                </p>
                {phoneLinkSubStep === 3 && (
                  <div className="mt-3 space-y-3">
                    <div className="overflow-hidden rounded-xl border-2 border-border bg-slate-100 max-w-lg">
                      <img src="/setup-wizard/win-phone-link-qr.png" alt="휴대폰 QR코드 스캔 및 허용" className="w-full aspect-[16/10] object-cover" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneLinkSubStep(4);
                        setFeedbackBanner("③ QR 코드 스캔 완료 · 마지막으로 ④ 6자리 숫자·권한 허용을 눌러 주세요.");
                      }}
                      data-testid="button-phonelink-step-3-done"
                      className="h-14 w-full rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold shadow-sm wizard-active-glow"
                    >
                      ③ QR 코드 스캔했습니다
                    </button>
                  </div>
                )}
              </div>

              {/* [④ 6자리 숫자·권한 허용] */}
              <div
                data-testid="card-phonelink-step-4"
                className={`rounded-2xl border-2 p-4 sm:p-5 transition-all ${
                  phoneLinkSubStep === 4
                    ? "border-primary bg-card shadow-md ring-2 ring-primary/25"
                    : "border-border/60 bg-muted/30 opacity-45"
                }`}
              >
                <div className="flex items-center gap-2 mb-2 text-[19px] font-extrabold text-foreground">
                  <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-black ${phoneLinkSubStep === 4 ? "bg-primary text-primary-foreground" : "bg-muted-foreground/30 text-foreground"}`}>
                    ④
                  </span>
                  6자리 숫자·권한 허용
                </div>
                <p className="text-[18px] font-extrabold text-foreground flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-primary shrink-0" aria-hidden />
                  6자리 숫자나 권한 요청 창이 뜨면 &lsquo;허용&rsquo;을 누르세요
                </p>
                {phoneLinkSubStep === 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      completeAndAdvance(5, "finish", "완료됨 · 휴대폰과 연결(QR 스캔 및 허용) 완료")
                    }
                    data-testid="button-phonelink-search-done"
                    className="mt-4 h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold shadow-md wizard-active-glow"
                  >
                    ④ 허용 완료 · 휴대폰과 연결 완료
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

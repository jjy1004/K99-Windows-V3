import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { getGetWorkspaceQueryKey } from "@workspace/api-client-react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCopy,
  FolderCheck,
  HardDrive,
  LifeBuoy,
  Printer,
  RefreshCw,
  ShieldCheck,
  SkipForward,
  Smartphone,
  Usb,
  Users,
} from "lucide-react";
import { setupWizardApi } from "./api";
import {
  StepP3GeneralPricing,
  StepP4LuxuryPricing,
  StepP5CustomerMessages,
  StepP6CustomerMigration,
  StepP7FinalCheck,
} from "./PriorityStepsP3ToP7";
import {
  DIAGNOSIS_QUESTIONS,
  SETUP_WIZARD_DISPLAY_NAME,
  SETUP_WIZARD_ID,
  SETUP_WIZARD_OFFICIAL_NAME,
  USB_STATE_KOREAN_LABEL,
  buildDeviceConnectionGuidance,
  getStepTitleById,
  type SetupStepStatus,
  type SetupWizardPhase,
  type StandardFoldersResult,
} from "./types";
import { useSafetyGuard } from "./use-safety-guard";
import { useSetupWizardState } from "./use-setup-wizard-state";
import { useUsbDetection } from "./use-usb-detection";

const PHASE_TABS: readonly { id: SetupWizardPhase; label: string }[] = [
  { id: "diagnosis", label: "1. 기초 질문 (8개)" },
  { id: "primary", label: "2. 꼭 필요한 설정" },
  { id: "secondary", label: "3. 추가 편리 설정" },
  { id: "completed", label: "4. 설정 마무리" },
];

const STATUS_BADGE: Record<SetupStepStatus, { label: string; tone: string }> = {
  pending: { label: "아직 전", tone: "bg-muted text-foreground border-border" },
  in_progress: { label: "진행 중", tone: "bg-blue-50 text-blue-900 border-blue-300" },
  completed: { label: "완료됨", tone: "bg-emerald-50 text-emerald-900 border-emerald-400" },
  skipped: { label: "나중에 하기", tone: "bg-amber-50 text-amber-950 border-amber-400" },
  needs_remote_support: { label: "도움 요청됨", tone: "bg-amber-50 text-amber-950 border-amber-400" },
  failed: { label: "다시 확인 필요", tone: "bg-amber-50 text-amber-950 border-amber-400" },
};

/**
 * K99 스마트 접수 초기 설정 도우미 (60~70대 컴퓨터 비숙련 점주님 기준 UI/UX)
 * - 한 화면 한 동작 집중 모드(기초 질문 1개씩 / 설정 단계 1개씩)
 * - 노안 친화적 큰 글씨(17~26px), 큰 버튼(h-14), 높은 대비
 * - 영어·IT 전문 용어 제거, 실수 초기화 방지, 심리적 안심 안내
 */
export function SetupWizardPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const wizard = useSetupWizardState();
  const usb = useUsbDetection();
  const safety = useSafetyGuard();

  // 기초 질문: 1개씩 집중 모드(기본) vs 8개 전체 보기
  const [diagIndex, setDiagIndex] = useState(0);
  const [showAllDiagnosis, setShowAllDiagnosis] = useState(false);

  // 초기화 오클릭 방지 확인 상태
  const [confirmReset, setConfirmReset] = useState(false);
  const [fontScale, setFontScale] = useState<"normal" | "large" | "xlarge">(() => {
    try {
      const saved = window.localStorage.getItem("k99_setup_wizard_font_scale");
      if (saved === "large" || saved === "xlarge") return saved;
    } catch {
      /* ignore */
    }
    return "normal";
  });
  const handleFontScaleChange = (next: "normal" | "large" | "xlarge") => {
    setFontScale(next);
    try {
      window.localStorage.setItem("k99_setup_wizard_font_scale", next);
    } catch {
      /* ignore */
    }
  };
  const phoneCallSummary = {
    os:
      wizard.state.diagnosis.windowsVersion === "win11"
        ? "윈도우 11 컴퓨터"
        : wizard.state.diagnosis.windowsVersion === "win10"
          ? "윈도우 10 컴퓨터"
          : "확인 필요 (윈도우 PC)",
    phone:
      wizard.state.diagnosis.phoneModel === "galaxy"
        ? "삼성 갤럭시"
        : wizard.state.diagnosis.phoneModel === "iphone"
          ? "애플 아이폰"
          : wizard.state.diagnosis.phoneModel === "other_android"
            ? "기타 안드로이드"
            : "아직 선택 전",
  };

  // 매장 기본정보 안전 보완 폼 상태 (P1)
  const [storeForm, setStoreForm] = useState({
    storeName: "",
    phone: "",
    bankName: "",
    bankAccount: "",
    bankHolder: "",
    introduction: "",
    messageOperatingHours: "",
    archiveRoot: "",
  });
  const [allowOverwrite, setAllowOverwrite] = useState(false);
  const [storeMsg, setStoreMsg] = useState<string | null>(null);
  const [storeBusy, setStoreBusy] = useState(false);
  const [showStoreFormEvenIfDone, setShowStoreFormEvenIfDone] = useState(false);

  // 5개 기본 폴더 점검 상태
  const [folderResult, setFolderResult] = useState<StandardFoldersResult | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);

  // 휴대폰 카메라 연결(이리운) 점검 및 시험 사진 촬영 상태
  const [iriunResult, setIriunResult] = useState<{ state: string; message: string } | null>(null);
  const [iriunBusy, setIriunBusy] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [testSnapshot, setTestSnapshot] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // 고객 연락처 파일 만들기 상태
  const [vcfPreview, setVcfPreview] = useState<{ ok: boolean; exportableCount: number; message: string } | null>(null);
  const [vcfExportMsg, setVcfExportMsg] = useState<string | null>(null);
  const [vcfBusy, setVcfBusy] = useState(false);

  // 도움 요청 요약 복사 완료 표시
  const [copiedSummary, setCopiedSummary] = useState(false);

  useEffect(() => {
    if (!wizard.storeSnapshot) return;
    setStoreForm((prev) => ({
      storeName: prev.storeName || wizard.storeSnapshot?.storeName || "",
      phone: prev.phone || wizard.storeSnapshot?.phone || "",
      bankName: prev.bankName || wizard.storeSnapshot?.bankName || "",
      bankAccount: prev.bankAccount || wizard.storeSnapshot?.bankAccount || "",
      bankHolder: prev.bankHolder || wizard.storeSnapshot?.bankHolder || "",
      introduction: prev.introduction || wizard.storeSnapshot?.introduction || "",
      messageOperatingHours: prev.messageOperatingHours || wizard.storeSnapshot?.messageOperatingHours || "",
      archiveRoot: prev.archiveRoot || wizard.storeSnapshot?.archiveRoot || "",
    }));
  }, [wizard.storeSnapshot]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  // 현재 구간의 단계 목록과 현재 선택된 1개 단계 계산 (한 화면 한 동작)
  const currentSteps =
    wizard.state.phase === "secondary"
      ? wizard.secondarySteps
      : wizard.state.phase === "primary"
        ? wizard.primarySteps
        : [];

  const activeStepIndex = Math.max(
    0,
    currentSteps.findIndex((s) => s.id === wizard.state.currentStepId),
  );
  const activeStep = currentSteps[activeStepIndex] ?? currentSteps[0] ?? null;
  const activeStepId = activeStep?.id ?? wizard.primarySteps[0]?.id ?? "p1-store-and-folders";
  const activeStepTitle = getStepTitleById(activeStepId);
  const deviceGuidance = buildDeviceConnectionGuidance(wizard.state.diagnosis);

  // 기종·촬영 방식·와이파이 선택이 바뀌면 이전 USB/카메라 감지 결과를 즉시 초기화해 상태 꼬임을 방지한다.
  useEffect(() => {
    usb.resetSnapshot();
    setIriunResult(null);
    setCameraError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    wizard.state.diagnosis.phoneModel,
    wizard.state.diagnosis.capturePhoneMode,
    wizard.state.diagnosis.sameWifiConnected,
  ]);

  const usbLabel = USB_STATE_KOREAN_LABEL[usb.snapshot.state] ?? USB_STATE_KOREAN_LABEL.idle;

  const handleSelectDiagnosisOption = (key: (typeof DIAGNOSIS_QUESTIONS)[number]["key"], value: string, index: number) => {
    wizard.setDiagnosisAnswer(key, value as never);
    if (!showAllDiagnosis && index < DIAGNOSIS_QUESTIONS.length - 1) {
      window.setTimeout(() => {
        setDiagIndex((prev) => (prev === index ? index + 1 : prev));
      }, 180);
    }
  };

  const handleMoveStep = (direction: -1 | 1) => {
    if (wizard.state.phase === "primary") {
      const nextIdx = activeStepIndex + direction;
      if (nextIdx >= 0 && nextIdx < wizard.primarySteps.length) {
        wizard.setPhase("primary", wizard.primarySteps[nextIdx]!.id);
      } else if (direction === -1) {
        wizard.setPhase("diagnosis", null);
      } else {
        wizard.setPhase("secondary", wizard.secondarySteps[0]?.id ?? null);
      }
      return;
    }
    if (wizard.state.phase === "secondary") {
      const nextIdx = activeStepIndex + direction;
      if (nextIdx >= 0 && nextIdx < wizard.secondarySteps.length) {
        wizard.setPhase("secondary", wizard.secondarySteps[nextIdx]!.id);
      } else if (direction === -1) {
        const lastPrimary = wizard.primarySteps[wizard.primarySteps.length - 1]?.id ?? null;
        wizard.setPhase("primary", lastPrimary);
      } else {
        wizard.setPhase("completed", null);
      }
    }
  };

  const handleSaveStoreInfo = async () => {
    setStoreBusy(true);
    setStoreMsg(null);
    try {
      const res = await setupWizardApi.saveSafeStoreInfo({
        ...storeForm,
        applyMode: allowOverwrite ? "confirm_overwrite" : "fill_empty_only",
        expectedRevision: wizard.storeSnapshot?.settingsRevision,
      });
      setStoreMsg(res.message);
      wizard.updateStepStatus("p1-store-and-folders", "primary", "completed");
      await queryClient.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
      await wizard.reloadFromServer();
    } catch (error) {
      const message = error instanceof Error ? error.message : "잠시 저장이 되지 않았습니다. 다시 한 번 눌러 주세요.";
      setStoreMsg(message);
      wizard.updateStepStatus("p1-store-and-folders", "primary", "failed", { lastErrorMessage: message });
    } finally {
      setStoreBusy(false);
    }
  };

  const handleEnsureFolders = async () => {
    setFolderBusy(true);
    try {
      const res = await setupWizardApi.ensureStandardFolders(storeForm.archiveRoot || wizard.storeSnapshot?.archiveRoot);
      setFolderResult(res);
      if (res.resolvedRoot) {
        setStoreForm((p) => ({ ...p, archiveRoot: res.resolvedRoot }));
      }
      if (res.state === "ready") {
        // 기존 V3 archiveRoot가 이미 설정되어 있으면 절대 자동 덮어쓰지 않고, 비어 있을 때만 안전 연결한다.
        await setupWizardApi
          .saveSafeStoreInfo({
            archiveRoot: res.resolvedRoot,
            applyMode: "fill_empty_only",
            expectedRevision: wizard.storeSnapshot?.settingsRevision,
          })
          .catch(() => undefined);
        wizard.updateStepStatus("p1-store-and-folders", "primary", "completed");
        await queryClient.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
        await wizard.reloadFromServer();
      } else if (res.state === "local_required") {
        wizard.updateStepStatus("p1-store-and-folders", "primary", "in_progress", { lastErrorMessage: res.message });
      } else {
        wizard.updateStepStatus("p1-store-and-folders", "primary", "failed", { lastErrorMessage: res.message });
      }
    } catch {
      const message = "폴더를 확인하는 중 잠시 문제가 생겼습니다. 다시 한 번 눌러 주세요.";
      wizard.updateStepStatus("p1-store-and-folders", "primary", "failed", { lastErrorMessage: message });
    } finally {
      setFolderBusy(false);
    }
  };

  const handleCheckIriun = async () => {
    setIriunBusy(true);
    try {
      const res = await setupWizardApi.checkIriun();
      setIriunResult(res);
      if (res.state === "running" || res.state === "started") {
        wizard.updateStepStatus("p2-device-and-connection", "primary", "in_progress");
      }
    } catch {
      setIriunResult({
        state: "failed",
        message: "휴대폰 카메라 연결 프로그램(이리운) 상태를 확인하지 못했습니다. 컴퓨터에서 직접 켜신 뒤 다시 눌러 주세요.",
      });
    } finally {
      setIriunBusy(false);
    }
  };

  const startTestCamera = async () => {
    setCameraError(null);
    setTestSnapshot(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("지금 열려 있는 인터넷 창에서는 카메라 화면을 띄울 수 없습니다. 매장 컴퓨터의 기본 인터넷 창에서 확인해 주세요.");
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
      setCameraError(
        "카메라 화면이 아직 열리지 않았습니다. 휴대폰과 컴퓨터에서 카메라 연결 프로그램(이리운)이 켜져 있는지, 위쪽에 뜬 [카메라 허용] 버튼을 누르셨는지 확인해 주세요.",
      );
      setCameraActive(false);
    }
  };

  const captureTestPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setTestSnapshot(canvas.toDataURL("image/jpeg", 0.82));
    wizard.updateStepStatus("p2-device-and-connection", "primary", "completed");
  };

  const stopTestCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  const handlePreviewVcf = async () => {
    setVcfBusy(true);
    try {
      const res = await setupWizardApi.previewVcf();
      setVcfPreview(res);
    } catch {
      setVcfPreview({ ok: false, exportableCount: 0, message: "고객 명부를 잠시 확인하지 못했습니다. 다시 눌러 주세요." });
    } finally {
      setVcfBusy(false);
    }
  };

  const handleExportVcf = async () => {
    setVcfBusy(true);
    setVcfExportMsg(null);
    try {
      const res = await setupWizardApi.exportVcf();
      setVcfExportMsg(res.message);
      if (res.state === "prepared") {
        wizard.updateStepStatus("p6-customer-migration", "secondary", "completed");
      }
    } catch (error) {
      setVcfExportMsg(
        error instanceof Error ? error.message : "휴대폰 연락처 파일을 만들지 못했습니다. 다시 한 번 눌러 주세요.",
      );
    } finally {
      setVcfBusy(false);
    }
  };

  const handleCopySummary = async () => {
    if (!safety.diagnosticSummary) return;
    const text = safety.diagnosticSummary.copyableText;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("clipboard-api-unavailable");
      }
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        setCopiedSummary(ok);
        if (ok) window.setTimeout(() => setCopiedSummary(false), 2500);
      } catch {
        setCopiedSummary(false);
      }
    }
  };

  const handleSkipAndStart = async () => {
    await safety.temporarySkip(activeStepId, "나중에 설정하고 바로 시작하기");
    wizard.updateStepStatus(
      activeStepId,
      activeStepId.startsWith("secondary-") ? "secondary" : "primary",
      "skipped",
      { skippedReason: "나중에 설정하고 바로 시작하기" },
    );
    setLocation("/");
  };

  const handleConfirmReset = async () => {
    setConfirmReset(false);
    setDiagIndex(0);
    setShowAllDiagnosis(false);
    await wizard.resetWizard();
  };

  const isLegacyWindows = wizard.state.diagnosis.windowsVersion === "win_legacy";
  const isDedicatedPhone = wizard.state.diagnosis.capturePhoneMode === "dedicated";
  const isDifferentWifi = wizard.state.diagnosis.sameWifiConnected === "no";
  const isIphone = wizard.state.diagnosis.phoneModel === "iphone";
  const currentQuestion = DIAGNOSIS_QUESTIONS[diagIndex] ?? DIAGNOSIS_QUESTIONS[0]!;

  return (
    <div
      className="k99-wizard-root mx-auto w-full max-w-4xl px-3 py-5 sm:px-6 space-y-6 text-[17px] leading-relaxed text-foreground break-keep"
      data-wizard-id={SETUP_WIZARD_ID}
      data-official-name={SETUP_WIZARD_OFFICIAL_NAME}
      data-testid="page-setup-wizard"
      data-font-scale={fontScale}
    >
      <style>{`
        .k99-wizard-root[data-font-scale="large"] { font-size: 19px; line-height: 1.65; }
        .k99-wizard-root[data-font-scale="large"] p,
        .k99-wizard-root[data-font-scale="large"] span,
        .k99-wizard-root[data-font-scale="large"] label,
        .k99-wizard-root[data-font-scale="large"] button,
        .k99-wizard-root[data-font-scale="large"] a { font-size: max(1rem, 1.07em); }
        .k99-wizard-root[data-font-scale="xlarge"] { font-size: 21px; line-height: 1.7; }
        .k99-wizard-root[data-font-scale="xlarge"] p,
        .k99-wizard-root[data-font-scale="xlarge"] span,
        .k99-wizard-root[data-font-scale="xlarge"] label,
        .k99-wizard-root[data-font-scale="xlarge"] button,
        .k99-wizard-root[data-font-scale="xlarge"] a { font-size: max(1.12rem, 1.13em); }
        .k99-wizard-root[data-font-scale="xlarge"] button,
        .k99-wizard-root[data-font-scale="xlarge"] a { height: auto !important; min-height: 52px; padding-top: 0.65rem; padding-bottom: 0.65rem; white-space: normal; }
      `}</style>
      {/* 상단 헤더 */}
      <header className="rounded-2xl border-2 border-primary/30 bg-card p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-[26px] sm:text-[28px] font-extrabold tracking-tight text-foreground">
              {SETUP_WIZARD_DISPLAY_NAME}
            </h1>
            <p className="text-[16px] text-foreground/80 mt-1">
              한 단계씩 천천히 따라 하실 수 있습니다. 지금 창을 닫아도 지금까지 누른 내용은 자동으로 저장됩니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="h-12 px-4 rounded-xl border-2 bg-background text-[15px] font-bold hover:bg-muted"
            >
              처음부터 다시
            </button>
            <button
              type="button"
              onClick={() => setLocation("/")}
              className="h-12 px-5 rounded-xl border-2 border-primary bg-card text-primary text-[15px] font-extrabold hover:bg-primary/5"
            >
              접수 화면으로 나가기
            </button>
          </div>
        </div>

        {/* 상단 고령자 편의 바: 글자 크기 3단계 원터치 토글 + 큰 글씨 PDF 사용 매뉴얼 바로 열기·인쇄 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-blue-200 bg-blue-50/60 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="글자 크기 조절">
            <span className="text-[15px] font-extrabold text-slate-900">글자 크기:</span>
            {(
              [
                { id: "normal", label: "보통" },
                { id: "large", label: "크게" },
                { id: "xlarge", label: "아주 크게" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleFontScaleChange(opt.id)}
                data-testid={`btn-font-scale-${opt.id}`}
                className={`min-h-[42px] rounded-lg border-2 px-3.5 text-[15px] font-extrabold transition ${
                  fontScale === opt.id
                    ? "border-blue-700 bg-blue-700 text-white"
                    : "border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/k99/setup-wizard/guide/pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border-2 border-emerald-700 bg-emerald-700 px-3.5 text-[14.5px] font-extrabold text-white hover:bg-emerald-800"
            >
              큰 글씨 매뉴얼 보기 · 인쇄
            </a>
            <a
              href="/api/k99/setup-wizard/guide/pdf?download=1"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border-2 border-emerald-600 bg-white px-3.5 text-[14.5px] font-extrabold text-emerald-900 hover:bg-emerald-50"
            >
              매뉴얼 PDF 저장
            </a>
            <a
              href="/api/k99/setup-wizard/guide/images.zip"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border-2 border-slate-400 bg-white px-3.5 text-[14.5px] font-extrabold text-slate-800 hover:bg-slate-50"
            >
              단계별 그림 ZIP
            </a>
            <a
              href="/api/k99/setup-wizard/guide/flow-ppt"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border-2 border-blue-600 bg-white px-3.5 text-[14.5px] font-extrabold text-blue-900 hover:bg-blue-50"
            >
              1페이지 모식도 PPT
            </a>
            <a
              href="/api/k99/setup-wizard/guide/manual-ppt"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border-2 border-blue-600 bg-white px-3.5 text-[14.5px] font-extrabold text-blue-900 hover:bg-blue-50"
            >
              사용 매뉴얼 PPT
            </a>
          </div>
        </div>

        {/* 실수 초기화 방지 2단계 확인창 */}
        {confirmReset && (
          <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[16px] font-bold text-amber-950">
              지금까지 고른 내용을 모두 지우고 처음부터 다시 시작할까요?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleConfirmReset()}
                className="h-11 px-4 rounded-lg bg-amber-700 text-white text-[15px] font-bold"
              >
                예, 처음부터 다시
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="h-11 px-4 rounded-lg border-2 bg-card text-[15px] font-bold"
              >
                아니오, 계속하기
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <span className="rounded-lg border-2 px-3 py-1.5 bg-muted/40 font-bold">
            기초 질문 {wizard.answeredDiagnosisCount} / {wizard.totalDiagnosisCount}개 선택됨
          </span>
          <span className="rounded-lg border-2 px-3 py-1.5 bg-muted/40 font-bold">
            꼭 필요한 설정 {wizard.primarySteps.length}개 · 추가 설정 {wizard.secondarySteps.length}개
          </span>
          {wizard.hiddenSteps.length > 0 && (
            <span className="rounded-lg border-2 border-emerald-400 bg-emerald-50 text-emerald-950 px-3 py-1.5 font-bold">
              안 써도 되는 {wizard.hiddenSteps.length}개 자동 건너뜀
            </span>
          )}
          <span
            className={`rounded-lg border-2 px-3 py-1.5 font-bold ${
              wizard.environment.canRunLocalChecks
                ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                : "border-amber-400 bg-amber-50 text-amber-950"
            }`}
          >
            {wizard.environment.canRunLocalChecks
              ? "매장 윈도우 컴퓨터 연결됨"
              : "미리보기 화면 (실제 매장 컴퓨터에서 자동 확인됨)"}
          </span>
        </div>

        {wizard.syncNotice && (
          <div className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-[15px] font-semibold text-amber-950">
            {wizard.syncNotice}
          </div>
        )}

        {wizard.hasSavedSession && wizard.state.phase !== "completed" && wizard.answeredDiagnosisCount > 0 && (
          <div className="rounded-xl border-2 border-primary/40 bg-primary/5 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-[16px]">
            <div>
              <strong>이전에 하시던 기록이 그대로 남아 있습니다.</strong> 하시던 곳부터 바로 이어서 하실 수 있습니다.
            </div>
            {wizard.state.phase === "diagnosis" && (
              <button
                type="button"
                onClick={() => wizard.setPhase("primary", wizard.state.currentStepId ?? wizard.primarySteps[0]?.id ?? null)}
                className="h-12 px-5 rounded-xl bg-primary text-primary-foreground text-[16px] font-bold"
              >
                하던 곳부터 이어하기 →
              </button>
            )}
          </div>
        )}
      </header>

      {/* 상단 4단계 큰 탭 */}
      <nav aria-label="초기 설정 큰 순서" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {PHASE_TABS.map((tab) => {
          const active = wizard.state.phase === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === "primary") wizard.setPhase("primary", wizard.primarySteps[0]?.id ?? null);
                else if (tab.id === "secondary") wizard.setPhase("secondary", wizard.secondarySteps[0]?.id ?? null);
                else wizard.setPhase(tab.id);
              }}
              aria-current={active ? "step" : undefined}
              data-testid={`tab-wizard-${tab.id}`}
              className={`h-14 rounded-xl border-2 px-3 text-[17px] font-extrabold transition-colors ${
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* 1. 기초 질문 8개 (기본: 1문항 집중 모드 / 전체 보기 전환 가능) */}
      {wizard.state.phase === "diagnosis" && (
        <section className="rounded-2xl border-2 bg-card p-5 sm:p-6 space-y-5" data-testid="section-wizard-diagnosis">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[22px] font-extrabold">기초 질문 8가지</h2>
              <p className="text-[16px] text-foreground/80">
                우리 매장에 맞는 버튼을 하나씩 눌러 주세요. 필요 없는 설정은 자동으로 빼 드립니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAllDiagnosis((v) => !v)}
              className="h-12 px-4 rounded-xl border-2 bg-background text-[15px] font-bold hover:bg-muted"
            >
              {showAllDiagnosis ? "하나씩 크게 보기" : "질문 8개 한눈에 보기"}
            </button>
          </div>

          {!showAllDiagnosis ? (
            <div className="rounded-2xl border-2 border-primary/30 bg-background/60 p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between text-[15px] font-bold text-primary">
                <span>
                  질문 {currentQuestion.order} / {DIAGNOSIS_QUESTIONS.length}
                </span>
                <span>누르시면 다음 질문으로 넘어갑니다</span>
              </div>

              <h3 className="text-[22px] sm:text-[24px] font-extrabold text-foreground">
                {currentQuestion.order}. {currentQuestion.title}
              </h3>
              <p className="text-[16px] text-foreground/80">{currentQuestion.helperText}</p>

              <div className="grid gap-3 sm:grid-cols-2 pt-2">
                {currentQuestion.options.map((opt) => {
                  const on = wizard.state.diagnosis[currentQuestion.key] === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelectDiagnosisOption(currentQuestion.key, opt.value, diagIndex)}
                      data-testid={`diag-${currentQuestion.key}-${opt.value}`}
                      className={`min-h-16 rounded-xl border-2 px-4 py-3 text-[18px] font-extrabold text-left transition-colors ${
                        on
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border bg-card text-foreground hover:border-primary hover:bg-muted"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t">
                <button
                  type="button"
                  disabled={diagIndex === 0}
                  onClick={() => setDiagIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-2 h-14 px-5 rounded-xl border-2 bg-card text-[17px] font-bold disabled:opacity-40 hover:bg-muted"
                >
                  <ArrowLeft className="w-5 h-5" aria-hidden />
                  이전 질문
                </button>

                {diagIndex < DIAGNOSIS_QUESTIONS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setDiagIndex((i) => Math.min(DIAGNOSIS_QUESTIONS.length - 1, i + 1))}
                    className="inline-flex items-center gap-2 h-14 px-6 rounded-xl bg-primary text-primary-foreground text-[17px] font-extrabold hover:opacity-90"
                  >
                    다음 질문
                    <ArrowRight className="w-5 h-5" aria-hidden />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => wizard.setPhase("primary", wizard.primarySteps[0]?.id ?? null)}
                    data-testid="button-go-primary"
                    className="inline-flex items-center gap-2 h-14 px-6 rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold hover:opacity-90"
                  >
                    꼭 필요한 설정 시작하기
                    <ArrowRight className="w-5 h-5" aria-hidden />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                {DIAGNOSIS_QUESTIONS.map((q, idx) => {
                  const selected = wizard.state.diagnosis[q.key];
                  return (
                    <div key={q.key} className="rounded-xl border-2 p-4 space-y-3 bg-background/60">
                      <div className="text-[18px] font-extrabold text-foreground">
                        {q.order}. {q.title}
                      </div>
                      <p className="text-[15px] text-foreground/80">{q.helperText}</p>
                      <div className="grid grid-cols-1 gap-2 pt-1">
                        {q.options.map((opt) => {
                          const on = selected === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => handleSelectDiagnosisOption(q.key, opt.value, idx)}
                              data-testid={`diag-${q.key}-${opt.value}`}
                              className={`min-h-12 rounded-xl border-2 px-3.5 py-2.5 text-[16px] font-bold text-left transition-colors ${
                                on
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card text-foreground hover:border-primary hover:bg-muted"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => wizard.setPhase("primary", wizard.primarySteps[0]?.id ?? null)}
                  data-testid="button-go-primary"
                  className="inline-flex items-center gap-2 h-14 px-6 rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold hover:opacity-90"
                >
                  꼭 필요한 설정 시작하기
                  <ArrowRight className="w-5 h-5" aria-hidden />
                </button>
              </div>
            </div>
          )}

          {wizard.hiddenSteps.length > 0 && (
            <div className="rounded-xl border-2 border-emerald-400 bg-emerald-50/80 p-4 space-y-2">
              <div className="text-[16px] font-extrabold text-emerald-950">
                사장님 선택에 따라 자동으로 건너뛴 단계 ({wizard.hiddenSteps.length}개)
              </div>
              <ul className="space-y-1 text-[15px] text-emerald-950">
                {wizard.hiddenSteps.map(({ step, reason }) => (
                  <li key={step.id}>
                    • <strong>{step.title}</strong> — {reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* 2. 꼭 필요한 설정 / 3. 추가 편리 설정 — 한 화면 한 단계 집중 표시 */}
      {(wizard.state.phase === "primary" || wizard.state.phase === "secondary") && activeStep && (
        <section
          className="space-y-4"
          data-testid={wizard.state.phase === "primary" ? "section-wizard-primary" : "section-wizard-secondary"}
        >
          {/* 단계 선택 칩 바 */}
          <div className="rounded-xl border-2 bg-card p-3.5 flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-extrabold text-primary mr-1">
              {wizard.state.phase === "primary" ? "꼭 필요한 설정" : "추가 편리 설정"} ({activeStepIndex + 1} /{" "}
              {currentSteps.length})
            </span>
            {currentSteps.map((s, i) => {
              const st = wizard.state.steps[s.id]?.status;
              const isCurrent = s.id === activeStep.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => wizard.setPhase(wizard.state.phase, s.id)}
                  className={`h-11 px-3.5 rounded-lg border-2 text-[15px] font-bold transition-colors ${
                    isCurrent
                      ? "border-primary bg-primary text-primary-foreground"
                      : st === "completed"
                        ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                        : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  {i + 1}. {s.title}
                </button>
              );
            })}
          </div>

          {/* 현재 1개 단계 집중 카드 */}
          <article className="rounded-2xl border-2 border-primary bg-card p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground text-[18px] font-extrabold shrink-0">
                  {activeStepIndex + 1}
                </span>
                <h2 className="text-[22px] sm:text-[24px] font-extrabold">{activeStep.title}</h2>
              </div>
              <span
                className={`rounded-lg border-2 px-3.5 py-1.5 text-[15px] font-extrabold ${
                  STATUS_BADGE[wizard.state.steps[activeStep.id]?.status ?? "pending"].tone
                }`}
              >
                {STATUS_BADGE[wizard.state.steps[activeStep.id]?.status ?? "pending"].label}
              </span>
            </div>

            <p className="text-[17px] text-foreground/85">{activeStep.summary}</p>

            {/* 이미 완료한 단계 체크 스킵 바 (P1~P6 공통 — 이후 단계 순서·필수값 검증과 완전히 독립) */}
            {activeStep.priority !== "P7" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-slate-200 bg-slate-50 px-4 py-2.5">
                <span className="text-[14.5px] font-semibold text-slate-700">
                  이미 이 설정을 마치셨다면 체크하고 바로 다음 단계로 넘어가셔도 뒤 단계가 전혀 꼬이지 않습니다.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    wizard.updateStepStatus(activeStep.id, activeStep.tier, "skipped", {
                      skippedReason: "이미 완료된 단계로 체크해 건너뜀",
                    });
                    handleMoveStep(1);
                  }}
                  className="inline-flex h-11 items-center gap-1.5 rounded-lg border-2 border-emerald-600 bg-white px-4 text-[14.5px] font-extrabold text-emerald-900 hover:bg-emerald-50"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  이미 완료함 · 건너뛰고 다음으로
                </button>
              </div>
            )}

            {/* P1. 매장 기본 정보 입력 + 5대 표준 폴더 생성 및 경로 연결 */}
            {activeStep.id === "p1-store-and-folders" && (
              <div className="space-y-5">
                {wizard.state.diagnosis.storeInfoEntered === "done" && !showStoreFormEvenIfDone ? (
                  <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-[16px] font-bold text-emerald-950">
                      매장 기본 정보는 이미 적어 두셨으므로 자동으로 건너뛰고 기존 설정을 보존합니다.
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowStoreFormEvenIfDone(true)}
                      className="h-11 px-4 rounded-lg border-2 border-emerald-600 bg-white text-[15px] font-bold text-emerald-900 hover:bg-emerald-50"
                    >
                      매장 정보 펼쳐서 확인하기
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border-2 bg-background/60 p-5 space-y-4">
                    <div className="text-[18px] font-extrabold">1) 매장 기본 정보 입력</div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="space-y-1.5">
                        <span className="text-[16px] font-extrabold">매장 이름</span>
                        <input
                          type="text"
                          data-korean-text="true"
                          lang="ko"
                          inputMode="text"
                          value={storeForm.storeName}
                          onChange={(e) => setStoreForm((p) => ({ ...p, storeName: e.target.value }))}
                          placeholder="예: K99 명품 세탁"
                          className="w-full h-14 rounded-xl border-2 px-4 text-[18px] bg-card"
                        />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[16px] font-extrabold">매장 전화번호</span>
                        <input
                          type="text"
                          data-numeric="true"
                          inputMode="tel"
                          value={storeForm.phone}
                          onChange={(e) => setStoreForm((p) => ({ ...p, phone: e.target.value }))}
                          placeholder="예: 02-1234-5678"
                          className="w-full h-14 rounded-xl border-2 px-4 text-[18px] bg-card"
                        />
                      </label>
                      <label className="space-y-1.5 sm:col-span-2">
                        <span className="text-[16px] font-extrabold">매장 영업시간 안내</span>
                        <input
                          type="text"
                          data-korean-text="true"
                          lang="ko"
                          inputMode="text"
                          value={storeForm.messageOperatingHours}
                          onChange={(e) => setStoreForm((p) => ({ ...p, messageOperatingHours: e.target.value }))}
                          placeholder="예: 평일 09:30~19:30 / 토요일 10:00~17:00 / 일요일 휴무"
                          className="w-full h-14 rounded-xl border-2 px-4 text-[17px] bg-card"
                        />
                      </label>
                      <label className="space-y-1.5 sm:col-span-2">
                        <span className="text-[16px] font-extrabold">매장 주소 · 소개</span>
                        <textarea
                          rows={2}
                          data-korean-text="true"
                          lang="ko"
                          inputMode="text"
                          value={storeForm.introduction}
                          onChange={(e) => setStoreForm((p) => ({ ...p, introduction: e.target.value }))}
                          placeholder="예: 경기도 과천시 ... (매장 위치와 소개 문구)"
                          className="w-full rounded-xl border-2 p-3.5 text-[16px] bg-card"
                        />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[16px] font-extrabold">입금 은행 (선택)</span>
                        <input
                          type="text"
                          data-korean-text="true"
                          lang="ko"
                          inputMode="text"
                          value={storeForm.bankName}
                          onChange={(e) => setStoreForm((p) => ({ ...p, bankName: e.target.value }))}
                          placeholder="예: 국민은행"
                          className="w-full h-14 rounded-xl border-2 px-4 text-[18px] bg-card"
                        />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[16px] font-extrabold">계좌번호 (선택)</span>
                        <input
                          type="text"
                          data-numeric="true"
                          inputMode="numeric"
                          value={storeForm.bankAccount}
                          onChange={(e) => setStoreForm((p) => ({ ...p, bankAccount: e.target.value }))}
                          placeholder="예: 123-45-67890"
                          className="w-full h-14 rounded-xl border-2 px-4 text-[18px] bg-card"
                        />
                      </label>
                      <label className="space-y-1.5 sm:col-span-2">
                        <span className="text-[16px] font-extrabold">예금주 (선택)</span>
                        <input
                          type="text"
                          data-korean-text="true"
                          lang="ko"
                          inputMode="text"
                          value={storeForm.bankHolder}
                          onChange={(e) => setStoreForm((p) => ({ ...p, bankHolder: e.target.value }))}
                          placeholder="예: 홍길동"
                          className="w-full h-14 rounded-xl border-2 px-4 text-[18px] bg-card"
                        />
                      </label>
                    </div>

                    <label className="flex items-center gap-3 rounded-xl border-2 bg-card p-3.5 text-[15px] font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowOverwrite}
                        onChange={(e) => setAllowOverwrite(e.target.checked)}
                        className="h-5 w-5"
                      />
                      이미 적혀 있는 기존 매장 정보도 지금 입력한 내용으로 함께 바꾸기 (체크 안 하면 빈 칸만 채움)
                    </label>

                    <button
                      type="button"
                      disabled={storeBusy}
                      onClick={() => void handleSaveStoreInfo()}
                      className="h-14 px-6 rounded-xl bg-primary text-primary-foreground text-[17px] font-extrabold disabled:opacity-50"
                    >
                      {storeBusy ? "저장하는 중..." : "매장 기본 정보 안전하게 저장"}
                    </button>

                    {storeMsg && (
                      <p className="rounded-xl border-2 border-emerald-400 bg-emerald-50 px-4 py-3 text-[16px] font-bold text-emerald-950">
                        {storeMsg}
                      </p>
                    )}
                  </div>
                )}

                <div className="rounded-xl border-2 border-blue-200 bg-blue-50/50 p-5 space-y-4">
                  <div className="text-[18px] font-extrabold">2) 5대 표준 보관 폴더 자동 만들기 · 경로 연결</div>
                  <p className="text-[15.5px] text-foreground/85">
                    버튼을 한 번 누르면 <strong>1. 세탁 접수 사진 / 2. 세탁 전후 사진 / 3. 영상 정보 / 4. 백업 정보 / 5. 기타</strong> 5개 폴더를 자동으로 만들고 V3 보관 경로에 연결합니다.
                    (D드라이브가 없으면 C드라이브, 권한이 막혀 있으면 사용자 안전 폴더로 자동 전환됩니다.)
                  </p>
                  <button
                    type="button"
                    disabled={folderBusy}
                    onClick={() => void handleEnsureFolders()}
                    className="inline-flex items-center gap-2.5 h-14 px-6 rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold disabled:opacity-50"
                  >
                    <FolderCheck className="w-6 h-6" aria-hidden />
                    {folderBusy ? "5대 표준 폴더 만드는 중..." : "5대 표준 보관 폴더 자동 만들기"}
                  </button>

                  {folderResult && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {folderResult.fallbackKind === "c_drive" && (
                          <span className="rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-1 text-[13.5px] font-extrabold text-amber-950">
                            D드라이브 없음 → C드라이브 자동 전환
                          </span>
                        )}
                        {folderResult.fallbackKind === "local_appdata" && (
                          <span className="rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-1 text-[14px] font-extrabold text-amber-950">
                            권한 제한 → 내 컴퓨터 안전 폴더로 자동 저장
                          </span>
                        )}
                      </div>
                      <div className="rounded-lg border border-blue-200 bg-white px-3.5 py-2 text-[13.5px] text-slate-700 break-all">
                        <strong className="text-blue-900">실제 저장 폴더 위치:</strong> {folderResult.resolvedRoot}
                      </div>
                      <p className="rounded-xl border-2 bg-card px-4 py-3 text-[16px] font-bold">
                        {folderResult.message}
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {folderResult.folders.map((f) => (
                          <div key={f.key} className="rounded-xl border-2 bg-card px-3.5 py-2.5 text-[15px]">
                            <div className="font-extrabold">{f.label}</div>
                            <div className="text-[13.5px] text-muted-foreground break-all">{f.fullPath}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* P2. 기기·연결 변수 세팅 (OS, 휴대폰 기종, 전용/겸용/둘다, 와이파이, Iriun, 네이버 메일, 프린터 자동 분기) */}
            {activeStep.id === "p2-device-and-connection" && (
              <div className="space-y-5">
                {/* 변수 1: 기종 × 촬영 방식 × 와이파이 단일 추천 연결 카드 (모순 없는 분기) */}
                <div className="rounded-xl border-2 border-blue-300 bg-blue-50/70 p-4 text-[15.5px] space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-blue-700 px-3 py-0.5 text-[13px] font-extrabold text-white">
                      {deviceGuidance.captureModeLabel}
                    </span>
                    <span className="rounded-full border border-blue-300 bg-white px-3 py-0.5 text-[13px] font-extrabold text-blue-900">
                      {deviceGuidance.phoneModelLabel}
                    </span>
                  </div>
                  <div className="font-extrabold text-[17.5px] text-slate-900">{deviceGuidance.recommendedTitle}</div>
                  <p className="text-slate-800">{deviceGuidance.recommendedDetail}</p>
                  {deviceGuidance.showUsbSection && (
                    <p className="rounded-lg border border-blue-200 bg-white px-3.5 py-2 text-[14.5px] font-semibold text-slate-800">
                      • <strong>선 연결 시 화면 안내:</strong> {deviceGuidance.usbPopupGuide}
                    </p>
                  )}
                </div>

                {/* 변수 2: 촬영폰 사용 시에만 USB + 이리운 시험 촬영 표시 (미사용이면 자동 숨김) */}
                {deviceGuidance.showUsbSection ? (
                  <div className="rounded-xl border-2 bg-background/60 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[18px] font-extrabold">
                        1) 촬영 연결 확인 & 이리운(Iriun) 시험 사진 찍기{" "}
                        {deviceGuidance.usbIsOptional && (
                          <span className="ml-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[13px] font-bold text-emerald-900">
                            와이파이 무선 우선 · USB 선은 선택
                          </span>
                        )}
                      </div>
                      <span className={`rounded-lg border-2 px-3 py-1 text-[14px] font-extrabold ${usbLabel.tone}`}>
                        {usbLabel.label}
                      </span>
                    </div>
                    <p className="text-[15.5px]">{usb.snapshot.message}</p>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        disabled={usb.isBusy || usb.polling}
                        onClick={() => void usb.startWaiting()}
                        className="h-14 px-5 rounded-xl bg-primary text-primary-foreground text-[16px] font-extrabold disabled:opacity-50"
                      >
                        {usb.isBusy || usb.polling
                          ? "연결선 찾는 중..."
                          : deviceGuidance.usbIsOptional
                            ? "USB 연결선 확인 (필요 시)"
                            : "휴대폰 연결선 확인 시작"}
                      </button>
                      {usb.polling && (
                        <button
                          type="button"
                          onClick={() => void usb.stopWaiting()}
                          className="h-14 px-4 rounded-xl border-2 border-amber-500 bg-amber-50 text-[15px] font-extrabold text-amber-950"
                        >
                          확인 멈추기
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={iriunBusy}
                        onClick={() => void handleCheckIriun()}
                        className="inline-flex items-center gap-2 h-14 px-5 rounded-xl border-2 bg-card text-[16px] font-extrabold hover:bg-muted disabled:opacity-50"
                      >
                        <Camera className="w-5 h-5" aria-hidden />
                        {iriunBusy ? "이리운 확인 중..." : "이리운(Iriun) 웹캠 켜기 확인"}
                      </button>
                      {!cameraActive ? (
                        <button
                          type="button"
                          onClick={() => void startTestCamera()}
                          className="h-14 px-5 rounded-xl border-2 border-emerald-600 bg-emerald-50 text-emerald-950 text-[16px] font-extrabold hover:bg-emerald-100"
                        >
                          카메라 화면 켜고 시험 사진 찍기
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={captureTestPhoto}
                            className="h-14 px-5 rounded-xl bg-emerald-700 text-white text-[16px] font-extrabold"
                          >
                            시험 사진 1장 찍기
                          </button>
                          <button
                            type="button"
                            onClick={stopTestCamera}
                            className="h-14 px-4 rounded-xl border-2 bg-card text-[15px] font-bold"
                          >
                            카메라 끄기
                          </button>
                        </>
                      )}
                    </div>

                    {(usb.snapshot.state === "charging_only_suspected" || usb.snapshot.state === "timeout") && (
                      <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 space-y-1.5 text-[14.5px] text-amber-950">
                        <div className="font-extrabold text-[16px]">충전 전용선 · 연결 안 됨 점검 ({deviceGuidance.phoneModelLabel})</div>
                        {deviceGuidance.chargingCableTips.map((tip, idx) => (
                          <p key={idx}>• {tip}</p>
                        ))}
                      </div>
                    )}

                    {iriunResult && (
                      <p className="rounded-xl border-2 bg-card px-4 py-3 text-[15.5px] font-bold">{iriunResult.message}</p>
                    )}
                    {cameraError && (
                      <p className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-[15.5px] font-bold text-amber-950">
                        {cameraError}
                      </p>
                    )}
                    {cameraActive && (
                      <video ref={videoRef} autoPlay playsInline muted className="w-full max-w-md rounded-xl border-2 bg-black" />
                    )}
                    {testSnapshot && (
                      <div className="space-y-2">
                        <p className="text-[15.5px] font-extrabold text-emerald-800">시험 사진 1장이 정상 촬영되었습니다!</p>
                        <img src={testSnapshot} alt="시험 촬영 사진" className="w-full max-w-sm rounded-xl border-2 border-emerald-400" />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border-2 border-slate-200 bg-slate-50 p-4 text-[15.5px] font-semibold text-slate-700">
                    기초 질문에서 [휴대폰 촬영 안 씀]을 선택하셔서 USB 연결 및 이리운 카메라 시험 촬영 단계를 자동으로 숨겼습니다.
                  </div>
                )}

                {/* 변수 3: Windows 버전별 휴대폰 연결 안내 */}
                <div className="rounded-xl border-2 bg-background/60 p-5 space-y-2.5">
                  <div className="text-[18px] font-extrabold">2) 윈도우 버전별 컴퓨터-휴대폰 연결 방법</div>
                  {wizard.state.diagnosis.windowsVersion === "win_legacy" ? (
                    <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-[15.5px] space-y-1.5">
                      <div className="font-extrabold text-amber-950">예전 윈도우(7 · 8 등) 맞춤 쉬운 우회 방법</div>
                      <p>1. 윈도우 기본 [휴대폰과 연결] 대신 <strong>컴퓨터용 카카오톡</strong>으로 고객 안내 메시지를 보내시면 편리합니다.</p>
                      <p>2. 고객 연락처 파일이나 사진은 정품 USB 선으로 휴대폰에 바로 옮겨 쓰실 수 있습니다.</p>
                    </div>
                  ) : (
                    <div className="rounded-xl border-2 border-blue-200 bg-card p-4 text-[15.5px] space-y-1.5">
                      <div className="font-extrabold text-blue-900">
                        {wizard.state.diagnosis.windowsVersion === "win11" ? "윈도우 11" : "윈도우 10"} 표준 [휴대폰과 연결] 안내
                      </div>
                      <p>1. 컴퓨터 왼쪽 아래 [시작] → <strong>[휴대폰과 연결]</strong> 앱을 열어 주세요.</p>
                      <p>2. 화면에 나오는 안내대로 매장 휴대폰을 연결하면 문자·접수 안내를 바로 보내실 수 있습니다.</p>
                    </div>
                  )}
                </div>

                {/* 변수 4: 네이버 메일 (이미 있으면 자동 숨김) */}
                {wizard.state.diagnosis.hasNaverMail !== "yes" && (
                  <div className="rounded-xl border-2 bg-background/60 p-5 space-y-2.5">
                    <div className="text-[18px] font-extrabold">3) 네이버 메일 준비 (필요 시)</div>
                    <p className="text-[15.5px]">
                      매장 계정 관리나 백업 안내를 위해 네이버 메일이 없으시면 아래 버튼으로 간편하게 만드실 수 있습니다.
                    </p>
                    <a
                      href="https://nid.naver.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 h-12 px-5 rounded-xl border-2 bg-card text-[15.5px] font-bold hover:bg-muted"
                    >
                      네이버 로그인 · 회원가입 화면 열기 →
                    </a>
                  </div>
                )}

                {/* 변수 5: 세탁 태그 프린터 확인 (건너뛰기 선택 시 자동 숨김, 기존 설정 무수정) */}
                {wizard.state.diagnosis.printerCheckNeeded && wizard.state.diagnosis.printerCheckNeeded !== "skip" && (
                  <div className="rounded-xl border-2 bg-background/60 p-5 space-y-2">
                    <div className="text-[18px] font-extrabold">4) 세탁 태그 발행 방식 확인 (기존 설정 유지)</div>
                    <p className="text-[15.5px]">
                      현재 V3 설정: 프린터 <strong>{wizard.storeSnapshot?.labelPrinter || "TSC"}</strong> · 방식{" "}
                      <strong>
                        {wizard.storeSnapshot?.laundryTagMode === "manual"
                          ? "수기택"
                          : wizard.storeSnapshot?.laundryTagMode === "number"
                            ? "번호택"
                            : "라벨 출력"}
                      </strong>
                      (초기 설정 도우미는 기존 태그 인쇄 형식을 절대 변경하지 않습니다.)
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => wizard.updateStepStatus("p2-device-and-connection", "primary", "completed")}
                  className="h-14 px-6 rounded-xl bg-primary text-primary-foreground text-[17px] font-extrabold"
                >
                  P2 기기 · 연결 확인 완료 표시
                </button>
              </div>
            )}

            {/* P3. 일반 세탁비 수정 */}
            {activeStep.id === "p3-general-pricing" && (
              <StepP3GeneralPricing
                onCompleted={() => wizard.updateStepStatus("p3-general-pricing", "primary", "completed")}
              />
            )}

            {/* P4. 명품 세탁비 계산 기준 수정 */}
            {activeStep.id === "p4-luxury-pricing" && (
              <StepP4LuxuryPricing
                onCompleted={() => wizard.updateStepStatus("p4-luxury-pricing", "primary", "completed")}
              />
            )}

            {/* P5. 고객 안내 기본 메시지 입력·수정 */}
            {activeStep.id === "p5-customer-messages" && (
              <StepP5CustomerMessages
                onCompleted={() => wizard.updateStepStatus("p5-customer-messages", "secondary", "completed")}
              />
            )}

            {/* P6. 기존 고객 데이터 심기(이관) · 검색 확인 */}
            {activeStep.id === "p6-customer-migration" && (
              <StepP6CustomerMigration
                onCompleted={() => wizard.updateStepStatus("p6-customer-migration", "secondary", "completed")}
              />
            )}

            {/* P7. 최종 점검 및 운영 시작 */}
            {activeStep.id === "p7-final-check" && (
              <StepP7FinalCheck
                activeSteps={[...wizard.primarySteps, ...wizard.secondarySteps]}
                stepStates={wizard.state.steps}
                onCompleteAndStart={() => {
                  void setupWizardApi
                    .completeWizard()
                    .catch(() => undefined)
                    .finally(() => {
                      wizard.setPhase("completed", null);
                      setLocation("/");
                    });
                }}
              />
            )}

            {/* 하단 큰 이전/다음 이동 버튼 */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t-2">
              <button
                type="button"
                onClick={() => handleMoveStep(-1)}
                className="inline-flex items-center gap-2 h-14 px-6 rounded-xl border-2 bg-background text-[17px] font-bold hover:bg-muted"
              >
                <ArrowLeft className="w-5 h-5" aria-hidden />
                이전 단계
              </button>
              <button
                type="button"
                onClick={() => handleMoveStep(1)}
                className="inline-flex items-center gap-2 h-14 px-7 rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold hover:opacity-90"
              >
                {wizard.state.phase === "secondary" && activeStepIndex === currentSteps.length - 1
                  ? "설정 마무리하기"
                  : "다음 단계로"}
                <ArrowRight className="w-5 h-5" aria-hidden />
              </button>
            </div>
          </article>
        </section>
      )}

      {/* 4. 완료 요약 */}
      {wizard.state.phase === "completed" && (
        <section className="rounded-2xl border-2 border-emerald-500 bg-card p-6 sm:p-8 space-y-5" data-testid="section-wizard-completed">
          <div className="flex items-start gap-4">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 shrink-0 mt-1" aria-hidden />
            <div className="space-y-1.5">
              <h2 className="text-[24px] font-extrabold">초기 설정 안내를 모두 마쳤습니다!</h2>
              <p className="text-[17px] text-foreground/85">
                고생하셨습니다. 나중에 건너뛴 항목을 다시 설정하고 싶으시면 언제든 [매장 맞춤 설정]이나 [도움말]에서 다시 여실 수 있습니다.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => setLocation("/")}
              className="h-14 px-7 rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold"
            >
              스마트 접수 바로 시작하기
            </button>
            <button
              type="button"
              onClick={() => wizard.setPhase("diagnosis")}
              className="h-14 px-5 rounded-xl border-2 bg-card text-[16px] font-bold hover:bg-muted"
            >
              기초 질문 다시 보기
            </button>
            <a
              href="/api/k99/setup-wizard/guide/pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-14 items-center px-5 rounded-xl border-2 border-emerald-700 bg-emerald-50 text-[16px] font-extrabold text-emerald-950 hover:bg-emerald-100"
            >
              큰 글씨 매뉴얼 PDF 열기 · 인쇄
            </a>
            <a
              href="/api/k99/setup-wizard/guide/images.zip"
              className="inline-flex h-14 items-center px-5 rounded-xl border-2 border-slate-400 bg-white text-[16px] font-extrabold text-slate-800 hover:bg-slate-50"
            >
              단계별 그림 ZIP 다운로드
            </a>
          </div>
        </section>
      )}

      {/* 막혔을 때 안전장치 바 (심리적 안심 톤 + 전화 불러주기용 3줄 요약 카드) */}
      <footer className="rounded-2xl border-2 border-amber-400/70 bg-amber-50/40 p-5 sm:p-6 space-y-4" data-testid="section-safety-guard">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-[19px] font-extrabold text-foreground">
            <ShieldCheck className="w-6 h-6 text-primary shrink-0" aria-hidden />
            잘 안 되거나 막히셔도 걱정하지 마세요
          </div>
          <span className="rounded-lg border bg-card px-3 py-1 text-[14px] font-bold text-foreground/85">
            현재 단계: {activeStepTitle}
          </span>
        </div>

        {/* 전화 지원 시 그대로 읽어주는 3줄 요약 카드 */}
        <div
          className="rounded-xl border-2 border-blue-300 bg-white p-4 space-y-1.5"
          data-testid="card-remote-support-3line"
        >
          <div className="text-[15px] font-extrabold text-blue-900">
            전화로 도움을 받으실 때 아래 3줄만 그대로 읽어 주세요
          </div>
          <div className="grid gap-1.5 sm:grid-cols-3 text-[15.5px] font-bold text-slate-900">
            <div className="rounded-lg bg-slate-50 px-3 py-2">① 매장 PC 종류: {phoneCallSummary.os}</div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">② 현재 막힌 단계: {activeStepTitle}</div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">③ 휴대폰 종류: {phoneCallSummary.phone}</div>
          </div>
        </div>

        <p className="text-[16px] text-foreground/90">{safety.lastMessage}</p>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={safety.busy}
            onClick={() => void safety.runAutoRecovery(activeStepId)}
            data-testid="button-safety-recover"
            className="inline-flex items-center gap-2 h-14 px-5 rounded-xl bg-primary text-primary-foreground text-[16px] font-extrabold disabled:opacity-50"
          >
            <RefreshCw className={`w-5 h-5 ${safety.busy ? "animate-spin" : ""}`} aria-hidden />
            1단계: 자동 해결 시도
          </button>

          <button
            type="button"
            disabled={safety.busy || !safety.canUseFallback}
            onClick={() => void safety.requestRemoteSupport(activeStepId)}
            data-testid="button-safety-remote"
            className="inline-flex items-center gap-2 h-14 px-5 rounded-xl border-2 border-amber-600 bg-amber-100 text-amber-950 text-[16px] font-extrabold disabled:opacity-45"
          >
            <LifeBuoy className="w-5 h-5" aria-hidden />
            2단계: 원격 도움 요청 보기
          </button>

          <button
            type="button"
            disabled={safety.busy}
            onClick={() => void handleSkipAndStart()}
            data-testid="button-safety-skip-start"
            className="inline-flex items-center gap-2 h-14 px-5 rounded-xl border-2 bg-card text-[16px] font-extrabold hover:bg-muted ml-auto"
          >
            <SkipForward className="w-5 h-5" aria-hidden />
            나중에 설정하고 바로 시작하기
          </button>
        </div>

        {/* 2단계 원격 도움 요청 요약 패널 */}
        {safety.diagnosticSummary && (
          <div
            className="rounded-2xl border-2 border-amber-500 bg-card p-5 space-y-4 shadow-sm"
            data-testid="panel-remote-support-summary"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[15px] font-bold text-amber-900">
                  상담 시 알려 주실 멈춘 단계 번호 (이 글자만 읽어 주셔도 됩니다)
                </div>
                <div className="text-[28px] sm:text-[32px] font-extrabold tracking-wide text-foreground select-all mt-1">
                  {safety.diagnosticSummary.stepCode}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  className="inline-flex items-center gap-2 h-14 px-6 rounded-xl bg-primary text-primary-foreground text-[17px] font-extrabold hover:opacity-90"
                >
                  <ClipboardCopy className="w-5 h-5" aria-hidden />
                  {copiedSummary ? "복사되었습니다!" : "도움 요청 내용 복사"}
                </button>
                <button
                  type="button"
                  onClick={safety.closeDiagnosticSummary}
                  className="h-14 px-5 rounded-xl border-2 bg-background text-[16px] font-bold"
                >
                  닫기
                </button>
              </div>
            </div>

            <div className="rounded-xl border-2 bg-amber-50/70 p-4 text-[16px] space-y-1">
              <div className="font-extrabold text-[17px]">{safety.diagnosticSummary.contact.teamName}</div>
              <div className="font-semibold">운영 시간: {safety.diagnosticSummary.contact.hours}</div>
              <div>{safety.diagnosticSummary.contact.guide}</div>
            </div>

            <pre className="rounded-xl border-2 bg-muted/30 p-4 text-[15px] whitespace-pre-wrap break-words font-sans leading-relaxed">
              {safety.diagnosticSummary.copyableText}
            </pre>
          </div>
        )}
      </footer>
    </div>
  );
}

export default SetupWizardPage;

import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { getGetWorkspaceQueryKey } from "@workspace/api-client-react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FolderCheck,
  Save,
} from "lucide-react";
import { setupWizardApi } from "./api";
import { DeviceConnectionStep } from "./DeviceConnectionStep";
import { WaitVideosStep } from "./WaitVideosStep";
import "./wizard-glow.css";
import {
  StepP3GeneralPricing,
  StepP4LuxuryPricing,
  StepP5CustomerMessages,
  StepP6CustomerMigration,
  StepP7FinalCheck,
} from "./PriorityStepsP3ToP7";
import {
  DIAGNOSIS_QUESTIONS,
  SETUP_WIZARD_ID,
  SETUP_WIZARD_OFFICIAL_NAME,
  type SetupStepStatus,
  type SetupWizardPhase,
  type StandardFoldersResult,
} from "./types";
import { useSetupWizardState } from "./use-setup-wizard-state";

const PHASE_TABS: readonly { id: SetupWizardPhase; label: string }[] = [
  { id: "diagnosis", label: "1. 기초 질문 (8개)" },
  { id: "primary", label: "2. 기본 설정" },
  { id: "secondary", label: "3. 추가 설정" },
  { id: "completed", label: "4. 완료" },
];

const STATUS_BADGE: Record<SetupStepStatus, { label: string; tone: string }> = {
  pending: { label: "대기", tone: "bg-muted text-foreground border-border" },
  in_progress: { label: "진행 중", tone: "bg-blue-50 text-blue-900 border-blue-300" },
  completed: { label: "완료", tone: "bg-emerald-50 text-emerald-900 border-emerald-400" },
  skipped: { label: "건너뜀", tone: "bg-amber-50 text-amber-950 border-amber-400" },
  needs_remote_support: { label: "확인 필요", tone: "bg-amber-50 text-amber-950 border-amber-400" },
  failed: { label: "다시 확인", tone: "bg-amber-50 text-amber-950 border-amber-400" },
};

interface GuideModalState {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel?: () => void;
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/** 숫자만 입력해도 세 자리·네 자리 뒤 슬러시(/)를 자동 표시 */
function formatPhoneWithSlash(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 11);
  if (!digits) return "";
  if (digits.startsWith("02")) {
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
    if (digits.length <= 9) return `${digits.slice(0, 2)}/${digits.slice(2, 5)}/${digits.slice(5)}`;
    return `${digits.slice(0, 2)}/${digits.slice(2, 6)}/${digits.slice(6, 10)}`;
  }
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}/${digits.slice(3)}`;
  if (digits.length <= 10) return `${digits.slice(0, 3)}/${digits.slice(3, 6)}/${digits.slice(6)}`;
  return `${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7)}`;
}

interface OperatingHoursFields {
  weekday: string;
  saturday: string;
  holiday: string;
  sunday: string;
}

function parseOperatingHours(raw: string): OperatingHoursFields {
  const result: OperatingHoursFields = {
    weekday: "",
    saturday: "",
    holiday: "휴무",
    sunday: "휴무",
  };
  if (!raw.trim()) return result;
  const parts = raw.split(/\s*\/\s*/);
  for (const part of parts) {
    const t = part.trim();
    if (t.startsWith("평일")) result.weekday = t.replace(/^평일\s*/, "").trim();
    else if (t.startsWith("토요일")) result.saturday = t.replace(/^토요일\s*/, "").trim();
    else if (t.startsWith("공휴일")) result.holiday = t.replace(/^공휴일\s*/, "").trim() || "휴무";
    else if (t.startsWith("일요일")) result.sunday = t.replace(/^일요일\s*/, "").trim() || "휴무";
  }
  if (!result.weekday && !result.saturday) {
    result.weekday = raw.trim();
  }
  return result;
}

function combineOperatingHours(h: OperatingHoursFields): string {
  const segments: string[] = [];
  if (h.weekday.trim()) segments.push(`평일 ${h.weekday.trim()}`);
  if (h.saturday.trim()) segments.push(`토요일 ${h.saturday.trim()}`);
  segments.push(`공휴일 ${h.holiday.trim() || "휴무"}`);
  segments.push(`일요일 ${h.sunday.trim() || "휴무"}`);
  return segments.join(" / ");
}

export function SetupWizardPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const wizard = useSetupWizardState();

  // 기초 질문 1개씩 순차 진행 인덱스
  const [diagIndex, setDiagIndex] = useState(0);
  const [diagAllPrompted, setDiagAllPrompted] = useState(false);

  // 반응형 가이드 배너 및 단계 전환 팝업
  const [guideBanner, setGuideBanner] = useState<string | null>(null);
  const [guideModal, setGuideModal] = useState<GuideModalState | null>(null);

  // 매장 기본 정보 폼 상태 (전화번호 자동 슬러시 + 영업 시간 4칸 분리)
  const [storeForm, setStoreForm] = useState({
    storeName: "",
    phone: "",
    bankName: "",
    bankAccount: "",
    bankHolder: "",
    introduction: "",
    archiveRoot: "",
  });
  const [hoursForm, setHoursForm] = useState<OperatingHoursFields>({
    weekday: "09:30~19:30",
    saturday: "10:00~17:00",
    holiday: "휴무",
    sunday: "휴무",
  });
  const [weekdayAppliedNotice, setWeekdayAppliedNotice] = useState(false);
  const [storeMsg, setStoreMsg] = useState<string | null>(null);
  const [storeBusy, setStoreBusy] = useState(false);

  // 5대 보관 폴더 상태
  const [folderResult, setFolderResult] = useState<StandardFoldersResult | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);

  const diagSaveRef = useRef<HTMLButtonElement | null>(null);
  const storeSaveRef = useRef<HTMLButtonElement | null>(null);
  const activeCardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!wizard.storeSnapshot) return;
    setStoreForm((prev) => ({
      storeName: prev.storeName || wizard.storeSnapshot?.storeName || "",
      phone: prev.phone || formatPhoneWithSlash(wizard.storeSnapshot?.phone || ""),
      bankName: prev.bankName || wizard.storeSnapshot?.bankName || "",
      bankAccount: prev.bankAccount || wizard.storeSnapshot?.bankAccount || "",
      bankHolder: prev.bankHolder || wizard.storeSnapshot?.bankHolder || "",
      introduction: prev.introduction || wizard.storeSnapshot?.introduction || "",
      archiveRoot: prev.archiveRoot || wizard.storeSnapshot?.archiveRoot || "",
    }));
    if (wizard.storeSnapshot.messageOperatingHours) {
      setHoursForm(parseOperatingHours(wizard.storeSnapshot.messageOperatingHours));
    }
  }, [wizard.storeSnapshot]);

  // 단계·구간 전환 시 활성 단계 카드 상단에 정확히 고정
  useEffect(() => {
    requestAnimationFrame(() => {
      if (activeCardRef.current) {
        activeCardRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        scrollToTop();
      }
    });
  }, [wizard.state.phase, wizard.state.currentStepId]);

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

  const allDiagnosisAnswered = wizard.answeredDiagnosisCount >= DIAGNOSIS_QUESTIONS.length;
  const currentQuestion = DIAGNOSIS_QUESTIONS[diagIndex] ?? DIAGNOSIS_QUESTIONS[0]!;

  // 8개 답변 완료 시 하단 [저장] 버튼 클릭 지시 팝업·가이드 표시
  useEffect(() => {
    if (wizard.state.phase !== "diagnosis") return;
    if (allDiagnosisAnswered && !diagAllPrompted) {
      setDiagAllPrompted(true);
      setGuideBanner("8개 질문 답변이 모두 완료되었습니다. 아래 [저장] 버튼을 눌러주세요.");
      setGuideModal({
        title: "기초 질문 8개 완료",
        message: "여덟 개 질문에 모두 답하셨습니다. 아래 [저장] 버튼을 눌러 다음 단계로 진행해주세요.",
        confirmLabel: "확인",
        onConfirm: () => {
          setGuideModal(null);
          diagSaveRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        },
      });
    }
  }, [allDiagnosisAnswered, diagAllPrompted, wizard.state.phase]);

  const handleSelectDiagnosisOption = (
    key: (typeof DIAGNOSIS_QUESTIONS)[number]["key"],
    value: string,
    index: number,
  ) => {
    wizard.setDiagnosisAnswer(key, value as never);
    if (index < DIAGNOSIS_QUESTIONS.length - 1) {
      window.setTimeout(() => {
        setDiagIndex((prev) => (prev === index ? index + 1 : prev));
      }, 180);
    }
  };

  const handleSaveDiagnosis = () => {
    if (!allDiagnosisAnswered) {
      const firstUnanswered = DIAGNOSIS_QUESTIONS.findIndex((q) => !wizard.state.diagnosis[q.key]);
      if (firstUnanswered >= 0) setDiagIndex(firstUnanswered);
      setGuideBanner("아직 답하지 않은 질문이 있습니다. 남은 질문에 답한 뒤 [저장] 버튼을 눌러주세요.");
      return;
    }
    setGuideBanner("기초 질문이 저장되었습니다.");
    setGuideModal({
      title: "기본 설정을 하시겠습니까?",
      message: "매장 기본 정보 입력 및 5대 보관 폴더 설정을 이어서 진행하시겠습니까?",
      confirmLabel: "예, 기본 설정 시작",
      cancelLabel: "기기 · 연결 변수 세팅으로 이동",
      onConfirm: () => {
        setGuideModal(null);
        setGuideBanner("기본 설정 항목을 입력한 뒤 아래 [저장] 버튼을 눌러주세요.");
        wizard.setPhase("primary", "p1-store-and-folders");
        scrollToTop();
      },
      onCancel: () => {
        setGuideModal(null);
        setGuideBanner("기기 · 연결 변수 세팅을 진행해주세요.");
        wizard.setPhase("primary", "p2-device-and-connection");
        scrollToTop();
      },
    });
  };

  const handleMoveStep = (direction: -1 | 1) => {
    if (wizard.state.phase === "primary") {
      const nextIdx = activeStepIndex + direction;
      if (nextIdx >= 0 && nextIdx < wizard.primarySteps.length) {
        const nextStep = wizard.primarySteps[nextIdx]!;
        wizard.setPhase("primary", nextStep.id);
        setGuideBanner(`다음 단계: ${nextStep.title}`);
      } else if (direction === -1) {
        wizard.setPhase("diagnosis", null);
        setGuideBanner(null);
      } else {
        const firstSecondary = wizard.secondarySteps[0];
        wizard.setPhase("secondary", firstSecondary?.id ?? null);
        if (firstSecondary) setGuideBanner(`다음 단계: ${firstSecondary.title}`);
      }
      scrollToTop();
      return;
    }
    if (wizard.state.phase === "secondary") {
      const nextIdx = activeStepIndex + direction;
      if (nextIdx >= 0 && nextIdx < wizard.secondarySteps.length) {
        const nextStep = wizard.secondarySteps[nextIdx]!;
        wizard.setPhase("secondary", nextStep.id);
        setGuideBanner(`다음 단계: ${nextStep.title}`);
      } else if (direction === -1) {
        const lastPrimary = wizard.primarySteps[wizard.primarySteps.length - 1];
        wizard.setPhase("primary", lastPrimary?.id ?? null);
        if (lastPrimary) setGuideBanner(`이전 단계: ${lastPrimary.title}`);
      } else {
        wizard.setPhase("completed", null);
        setGuideBanner("모든 설정이 완료되었습니다.");
      }
      scrollToTop();
    }
  };

  const handleSaveStoreInfo = async () => {
    setStoreBusy(true);
    setStoreMsg(null);
    try {
      const messageOperatingHours = combineOperatingHours(hoursForm);
      await setupWizardApi.saveSafeStoreInfo({
        ...storeForm,
        messageOperatingHours,
        applyMode: "confirm_overwrite",
        expectedRevision: wizard.storeSnapshot?.settingsRevision,
      });
      setStoreMsg("저장 완료 · 5대 보관 폴더 자동 만들기 단계로 이동합니다.");
      setGuideBanner("저장 완료 · '5대 보관 폴더 자동 만들기' 단계로 이동합니다.");
      wizard.updateStepStatus("p1-store-and-folders", "primary", "completed");
      void queryClient.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
      window.setTimeout(() => {
        wizard.setPhase("primary", "p1-folders-setup");
      }, 400);
    } catch (error) {
      const message = error instanceof Error ? error.message : "저장 중 오류가 발생했습니다. 다시 눌러주세요.";
      setStoreMsg(message);
      wizard.updateStepStatus("p1-store-and-folders", "primary", "failed", { lastErrorMessage: message });
    } finally {
      setStoreBusy(false);
    }
  };

  const handleEnsureFolders = async () => {
    setFolderBusy(true);
    setStoreMsg(null);
    try {
      const res = await setupWizardApi.ensureStandardFolders(
        storeForm.archiveRoot || wizard.storeSnapshot?.archiveRoot,
      );
      setFolderResult(res);
      if (res.resolvedRoot) {
        setStoreForm((p) => ({ ...p, archiveRoot: res.resolvedRoot }));
      }
      await setupWizardApi
        .saveSafeStoreInfo({
          archiveRoot: res.resolvedRoot || storeForm.archiveRoot,
          applyMode: "fill_empty_only",
          expectedRevision: wizard.storeSnapshot?.settingsRevision,
        })
        .catch(() => undefined);

      if (res.state === "ready" || res.state === "local_required") {
        wizard.updateStepStatus("p1-folders-setup", "primary", "completed");
        setGuideBanner("완료됨 · 5대 보관 폴더가 준비되었습니다. '영상 입력' 단계로 이동합니다.");
        void queryClient.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
        window.setTimeout(() => {
          wizard.setPhase("primary", "p1-wait-videos");
        }, 400);
      } else {
        wizard.updateStepStatus("p1-folders-setup", "primary", "failed", { lastErrorMessage: res.message });
      }
    } catch {
      const message = "폴더 확인 중 오류가 발생했습니다. 다시 눌러주세요.";
      setGuideBanner(message);
      wizard.updateStepStatus("p1-folders-setup", "primary", "failed", { lastErrorMessage: message });
    } finally {
      setFolderBusy(false);
    }
  };

  const handleCompleteDeviceStep = () => {
    wizard.updateStepStatus("p2-device-and-connection", "primary", "completed");
    handleMoveStep(1);
  };

  const handleSkipDeviceStep = () => {
    wizard.updateStepStatus("p2-device-and-connection", "primary", "skipped");
    handleMoveStep(1);
  };

  return (
    <div
      className="k99-wizard-root mx-auto w-full max-w-4xl px-3 py-5 sm:px-6 space-y-5 text-[17px] leading-relaxed text-foreground break-keep"
      data-wizard-id={SETUP_WIZARD_ID}
      data-official-name={SETUP_WIZARD_OFFICIAL_NAME}
      data-testid="page-setup-wizard"
    >
      {/* 상단 4단계 탭 */}
      <nav aria-label="초기 설정 순서" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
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
                scrollToTop();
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

      {/* 반응형 다음 행동 안내 배너 */}
      {guideBanner && (
        <div
          className="rounded-xl border-2 border-blue-500 bg-blue-50 px-4 py-3 text-[16px] font-extrabold text-blue-950"
          data-testid="banner-wizard-guide"
        >
          {guideBanner}
        </div>
      )}

      {/* 1. 기초 질문 8개 (1문항씩 크게 순차 진행 + 진행 상태 표시 + 하단 [저장]) */}
      {wizard.state.phase === "diagnosis" && (
        <section
          className="rounded-2xl border-2 bg-card p-5 sm:p-7 space-y-6 shadow-sm"
          data-testid="section-wizard-diagnosis"
        >
          <p className="text-[22px] sm:text-[24px] font-extrabold text-foreground" data-testid="text-diagnosis-headline">
            아래 여덟 개 질문에 답해주세요.
          </p>

          {/* 1~8 진행 상태 표시 바 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[15px] font-bold text-primary">
              <span>
                진행 상태: {wizard.answeredDiagnosisCount} / {DIAGNOSIS_QUESTIONS.length} 완료
              </span>
              <span>
                현재 {currentQuestion.order}번 질문
              </span>
            </div>
            <div className="grid grid-cols-8 gap-1.5" role="list" aria-label="기초 질문 진행 상태">
              {DIAGNOSIS_QUESTIONS.map((q, idx) => {
                const answered = Boolean(wizard.state.diagnosis[q.key]);
                const isCurrent = idx === diagIndex;
                return (
                  <button
                    key={q.key}
                    type="button"
                    onClick={() => setDiagIndex(idx)}
                    data-testid={`diag-progress-${q.order}`}
                    className={`h-11 rounded-lg border-2 flex items-center justify-center gap-1 text-[15px] font-extrabold transition-colors ${
                      isCurrent
                        ? "border-primary bg-primary text-primary-foreground"
                        : answered
                          ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                          : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {answered && <Check className="w-4 h-4 shrink-0" aria-hidden />}
                    <span>{q.order}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 현재 질문 1개 크게 표시 */}
          <div className="rounded-2xl border-2 border-primary/40 bg-background/70 p-6 sm:p-7 space-y-6">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-1 text-[15px] font-extrabold text-primary">
                질문 {currentQuestion.order} / {DIAGNOSIS_QUESTIONS.length}
              </span>
              {wizard.state.diagnosis[currentQuestion.key] && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-1 text-[14px] font-extrabold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4" aria-hidden />
                  답변 완료
                </span>
              )}
            </div>

            <h2 className="text-[24px] sm:text-[28px] font-extrabold text-foreground leading-snug">
              {currentQuestion.order}. {currentQuestion.title}
            </h2>

            <div className="grid gap-3.5 sm:grid-cols-2">
              {currentQuestion.options.map((opt) => {
                const on = wizard.state.diagnosis[currentQuestion.key] === opt.value;
                const currentAnswered = Boolean(wizard.state.diagnosis[currentQuestion.key]);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleSelectDiagnosisOption(currentQuestion.key, opt.value, diagIndex)}
                    data-testid={`diag-${currentQuestion.key}-${opt.value}`}
                    className={`min-h-[68px] rounded-xl border-2 px-5 py-3.5 text-[19px] font-extrabold text-left flex items-center justify-between gap-2 transition-colors ${
                      on
                        ? "border-emerald-600 bg-emerald-50 text-emerald-950 shadow-sm"
                        : !currentAnswered
                          ? "border-primary bg-card text-foreground hover:bg-primary/5 wizard-active-glow"
                          : "border-border bg-card text-foreground hover:border-primary hover:bg-muted"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {on && <Check className="w-6 h-6 text-emerald-600 shrink-0" aria-hidden />}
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

              {diagIndex < DIAGNOSIS_QUESTIONS.length - 1 && (
                <button
                  type="button"
                  onClick={() => setDiagIndex((i) => Math.min(DIAGNOSIS_QUESTIONS.length - 1, i + 1))}
                  className="inline-flex items-center gap-2 h-14 px-6 rounded-xl border-2 border-primary bg-card text-primary text-[17px] font-extrabold hover:bg-primary/5"
                >
                  다음 질문
                  <ArrowRight className="w-5 h-5" aria-hidden />
                </button>
              )}
            </div>
          </div>

          {/* 하단 [저장] 버튼 */}
          <div className="space-y-2.5">
            {allDiagnosisAnswered && (
              <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-[16px] font-extrabold text-emerald-950">
                8개 답변이 모두 완료되었습니다. 아래 [저장] 버튼을 눌러주세요.
              </div>
            )}
            <button
              ref={diagSaveRef}
              type="button"
              onClick={handleSaveDiagnosis}
              data-testid="button-diagnosis-save"
              className={`w-full h-16 rounded-xl text-[20px] font-extrabold flex items-center justify-center gap-2 transition-colors ${
                allDiagnosisAnswered
                  ? "bg-primary text-primary-foreground shadow-md hover:opacity-95 wizard-active-glow"
                  : "border-2 border-border bg-muted text-muted-foreground hover:bg-muted/80"
              }`}
            >
              <Save className={`w-6 h-6 ${allDiagnosisAnswered ? "wizard-active-icon-glow" : ""}`} aria-hidden />
              저장
            </button>
          </div>
        </section>
      )}

      {/* 2. 기본 설정 / 3. 추가 설정 */}
      {(wizard.state.phase === "primary" || wizard.state.phase === "secondary") && activeStep && (
        <section
          className="space-y-4"
          data-testid={wizard.state.phase === "primary" ? "section-wizard-primary" : "section-wizard-secondary"}
        >
          {/* 단계 선택 칩 바 (P1~P7 접두어 제거) */}
          <div className="rounded-xl border-2 bg-card p-3.5 flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-extrabold text-primary mr-1">
              {wizard.state.phase === "primary" ? "기본 설정" : "추가 설정"} ({activeStepIndex + 1} /{" "}
              {currentSteps.length})
            </span>
            {currentSteps.map((s, i) => {
              const st = wizard.state.steps[s.id]?.status;
              const isCurrent = s.id === activeStep.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    wizard.setPhase(wizard.state.phase, s.id);
                    scrollToTop();
                  }}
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

          {/* 현재 단계 집중 카드 */}
          <article
            ref={activeCardRef}
            className="rounded-2xl border-2 border-primary bg-card p-5 sm:p-6 shadow-sm space-y-5"
          >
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

            {activeStep.id !== "p2-device-and-connection" && (
              <p className="text-[17px] text-foreground/85">{activeStep.summary}</p>
            )}

            {/* 1. 매장 기본 정보 입력 · 5대 보관 폴더 */}
            {activeStep.id === "p1-store-and-folders" && (
              <div className="space-y-5">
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
                        data-testid="input-store-phone"
                        inputMode="tel"
                        value={storeForm.phone}
                        onChange={(e) =>
                          setStoreForm((p) => ({ ...p, phone: formatPhoneWithSlash(e.target.value) }))
                        }
                        placeholder="숫자만 입력 (예: 01024566905)"
                        className="w-full h-14 rounded-xl border-2 px-4 text-[18px] bg-card"
                      />
                    </label>

                    {/* 영업 시간 4칸 분리: [평일], [토요일], [공휴일], [일요일] */}
                    <div className="sm:col-span-2 space-y-3 rounded-xl border-2 bg-card p-4">
                      <div className="text-[16px] font-extrabold">매장 영업시간</div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5 sm:col-span-2">
                          <span className="text-[15px] font-extrabold">평일</span>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              data-testid="input-hours-weekday"
                              value={hoursForm.weekday}
                              onChange={(e) => {
                                setHoursForm((h) => ({ ...h, weekday: e.target.value }));
                                setWeekdayAppliedNotice(false);
                              }}
                              placeholder="예: 09:30~19:30"
                              className="flex-1 min-w-[180px] h-13 rounded-xl border-2 px-3.5 text-[17px] bg-background"
                            />
                            <button
                              type="button"
                              data-testid="button-apply-weekday-hours"
                              onClick={() => {
                                setHoursForm((h) => ({
                                  ...h,
                                  weekday: h.weekday.trim() || "09:30~19:30",
                                }));
                                setWeekdayAppliedNotice(true);
                              }}
                              className="h-13 px-4 rounded-xl border-2 border-primary bg-primary text-primary-foreground text-[15px] font-extrabold"
                            >
                              {weekdayAppliedNotice ? "평일 시간 적용됨" : "평일 시간 적용"}
                            </button>
                          </div>
                        </div>

                        <label className="space-y-1.5">
                          <span className="text-[15px] font-extrabold">토요일</span>
                          <input
                            type="text"
                            data-testid="input-hours-saturday"
                            value={hoursForm.saturday}
                            onChange={(e) => setHoursForm((h) => ({ ...h, saturday: e.target.value }))}
                            placeholder="예: 10:00~17:00"
                            className="w-full h-13 rounded-xl border-2 px-3.5 text-[17px] bg-background"
                          />
                        </label>

                        <div className="space-y-1.5">
                          <span className="text-[15px] font-extrabold">공휴일</span>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              data-testid="input-hours-holiday"
                              value={hoursForm.holiday}
                              onChange={(e) => setHoursForm((h) => ({ ...h, holiday: e.target.value }))}
                              placeholder="휴무"
                              className="flex-1 h-13 rounded-xl border-2 px-3.5 text-[17px] bg-background"
                            />
                            <button
                              type="button"
                              onClick={() => setHoursForm((h) => ({ ...h, holiday: "휴무" }))}
                              className="h-13 px-3.5 rounded-xl border-2 bg-card text-[14px] font-extrabold hover:bg-muted"
                            >
                              휴무
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5 sm:col-span-2">
                          <span className="text-[15px] font-extrabold">일요일</span>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              data-testid="input-hours-sunday"
                              value={hoursForm.sunday}
                              onChange={(e) => setHoursForm((h) => ({ ...h, sunday: e.target.value }))}
                              placeholder="휴무"
                              className="flex-1 h-13 rounded-xl border-2 px-3.5 text-[17px] bg-background"
                            />
                            <button
                              type="button"
                              onClick={() => setHoursForm((h) => ({ ...h, sunday: "휴무" }))}
                              className="h-13 px-3.5 rounded-xl border-2 bg-card text-[14px] font-extrabold hover:bg-muted"
                            >
                              휴무
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <label className="space-y-1.5 sm:col-span-2">
                      <span className="text-[16px] font-extrabold">매장 주소 · 소개</span>
                      <textarea
                        rows={2}
                        data-korean-text="true"
                        lang="ko"
                        inputMode="text"
                        value={storeForm.introduction}
                        onChange={(e) => setStoreForm((p) => ({ ...p, introduction: e.target.value }))}
                        placeholder="매장 주소 입력"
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
                </div>

                <button
                  ref={storeSaveRef}
                  type="button"
                  disabled={storeBusy}
                  onClick={() => void handleSaveStoreInfo()}
                  data-testid="button-store-save"
                  className={`w-full h-16 rounded-xl text-[19px] font-extrabold flex items-center justify-center gap-2 disabled:opacity-50 ${
                    wizard.state.steps["p1-store-and-folders"]?.status === "completed"
                      ? "border-2 border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "bg-primary text-primary-foreground wizard-active-glow"
                  }`}
                >
                  {wizard.state.steps["p1-store-and-folders"]?.status === "completed" ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600" aria-hidden />
                  ) : (
                    <Save className="w-6 h-6 wizard-active-icon-glow" aria-hidden />
                  )}
                  {storeBusy
                    ? "저장 중..."
                    : wizard.state.steps["p1-store-and-folders"]?.status === "completed"
                      ? "저장 완료 (다시 저장)"
                      : "저장"}
                </button>

                {storeMsg && (
                  <p
                    data-testid="message-store-saved"
                    className="rounded-xl border-2 border-emerald-400 bg-emerald-50 px-4 py-3 text-[16px] font-bold text-emerald-950"
                  >
                    {storeMsg}
                  </p>
                )}
              </div>
            )}

            {/* 2. 5대 보관 폴더 자동 만들기 (독립 단계) */}
            {activeStep.id === "p1-folders-setup" && (
              <div className="space-y-5" data-testid="step-folders-setup">
                <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/50 p-6 space-y-4">
                  <button
                    type="button"
                    disabled={folderBusy}
                    onClick={() => void handleEnsureFolders()}
                    data-testid="button-ensure-folders"
                    className={`inline-flex items-center justify-center gap-2.5 h-16 w-full px-6 rounded-xl text-[20px] font-extrabold shadow-md disabled:opacity-50 ${
                      wizard.state.steps["p1-folders-setup"]?.status === "completed"
                        ? "border-2 border-emerald-500 bg-emerald-50 text-emerald-950"
                        : "bg-primary text-primary-foreground wizard-active-glow"
                    }`}
                  >
                    {wizard.state.steps["p1-folders-setup"]?.status === "completed" ? (
                      <CheckCircle2 className="w-6 h-6 text-emerald-600" aria-hidden />
                    ) : (
                      <FolderCheck className="w-6 h-6 wizard-active-icon-glow" aria-hidden />
                    )}
                    {folderBusy
                      ? "5대 보관 폴더 생성 중..."
                      : wizard.state.steps["p1-folders-setup"]?.status === "completed"
                        ? "완료됨 · 5대 보관 폴더 준비됨"
                        : "5대 보관 폴더 자동 만들기"}
                  </button>

                  {folderResult && (
                    <div className="space-y-2.5">
                      <div className="rounded-lg border border-blue-200 bg-white px-4 py-2.5 text-[15px] text-slate-700 break-all">
                        <strong className="text-blue-900">저장 위치:</strong> {folderResult.resolvedRoot}
                      </div>
                      <p className="rounded-xl border-2 border-emerald-400 bg-emerald-50 px-4 py-3 text-[17px] font-extrabold text-emerald-950">
                        {folderResult.message}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 3. 영상 입력 (독립 단계 — 대기·안내 영상 5종 자동 배치) */}
            {activeStep.id === "p1-wait-videos" && (
              <div data-testid="step-wait-videos">
                <WaitVideosStep
                  onCompleted={() => {
                    wizard.updateStepStatus("p1-wait-videos", "primary", "completed");
                    setGuideBanner("완료됨 · '기기 · 연결 변수 세팅'으로 이동합니다.");
                    window.setTimeout(() => {
                      wizard.setPhase("primary", "p2-device-and-connection");
                    }, 400);
                  }}
                />
              </div>
            )}

            {/* 2. 기기 · 연결 변수 세팅 */}
            {activeStep.id === "p2-device-and-connection" && (
              <DeviceConnectionStep
                onCompleted={handleCompleteDeviceStep}
                onSkipped={handleSkipDeviceStep}
              />
            )}

            {/* 3. 일반 세탁비 수정 */}
            {activeStep.id === "p3-general-pricing" && (
              <StepP3GeneralPricing
                onCompleted={() => {
                  wizard.updateStepStatus("p3-general-pricing", "primary", "completed");
                  setGuideBanner("일반 세탁비가 저장되었습니다. 아래 [다음 단계로]를 눌러 진행하세요.");
                }}
              />
            )}

            {/* 4. 명품 세탁비 계산 기준 수정 */}
            {activeStep.id === "p4-luxury-pricing" && (
              <StepP4LuxuryPricing
                onCompleted={() => {
                  wizard.updateStepStatus("p4-luxury-pricing", "primary", "completed");
                  setGuideBanner("명품 세탁비 기준이 저장되었습니다. 아래 [다음 단계로]를 눌러 진행하세요.");
                }}
              />
            )}

            {/* 5. 기본 메시지 입력·수정 */}
            {activeStep.id === "p5-customer-messages" && (
              <StepP5CustomerMessages
                onCompleted={() => {
                  wizard.updateStepStatus("p5-customer-messages", "secondary", "completed");
                  setGuideBanner("기본 메시지가 저장되었습니다. 아래 [다음 단계로]를 눌러 진행하세요.");
                }}
              />
            )}

            {/* 6. 기존 데이터 이관 · 검색 확인 */}
            {activeStep.id === "p6-customer-migration" && (
              <StepP6CustomerMigration
                onCompleted={() => {
                  wizard.updateStepStatus("p6-customer-migration", "secondary", "completed");
                  setGuideBanner("데이터 이관이 완료되었습니다. 아래 [다음 단계로]를 눌러 진행하세요.");
                }}
              />
            )}

            {/* 7. 최종 점검 및 운영 시작 */}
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

            {/* 하단 이전/다음 이동 버튼 (자동 전환 단계에서는 중복 '다음 단계로' 버튼 제거) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t-2">
              <button
                type="button"
                onClick={() => handleMoveStep(-1)}
                className="inline-flex items-center gap-2 h-14 px-6 rounded-xl border-2 bg-background text-[17px] font-bold hover:bg-muted"
              >
                <ArrowLeft className="w-5 h-5" aria-hidden />
                이전 단계
              </button>
              {!["p1-store-and-folders", "p1-folders-setup", "p1-wait-videos", "p2-device-and-connection"].includes(
                activeStep.id,
              ) && (
                <button
                  type="button"
                  onClick={() => handleMoveStep(1)}
                  className={`inline-flex items-center gap-2 h-14 px-7 rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold hover:opacity-90 ${
                    wizard.state.steps[activeStep.id]?.status === "completed" ? "wizard-active-glow" : ""
                  }`}
                >
                  {wizard.state.phase === "secondary" && activeStepIndex === currentSteps.length - 1
                    ? "완료하기"
                    : "다음 단계로"}
                  <ArrowRight className="w-5 h-5" aria-hidden />
                </button>
              )}
            </div>
          </article>
        </section>
      )}

      {/* 4. 완료 화면 */}
      {wizard.state.phase === "completed" && (
        <section
          className="rounded-2xl border-2 border-emerald-500 bg-card p-6 sm:p-8 space-y-5"
          data-testid="section-wizard-completed"
        >
          <div className="flex items-start gap-4">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 shrink-0 mt-1" aria-hidden />
            <div className="space-y-1.5">
              <h2 className="text-[24px] font-extrabold">초기 설정이 완료되었습니다.</h2>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => setLocation("/")}
              className="h-14 px-7 rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold"
            >
              스마트 접수 시작하기
            </button>
            <button
              type="button"
              onClick={() => {
                wizard.setPhase("diagnosis");
                setDiagIndex(0);
                setDiagAllPrompted(false);
                scrollToTop();
              }}
              className="h-14 px-5 rounded-xl border-2 bg-card text-[16px] font-bold hover:bg-muted"
            >
              기초 질문 다시 보기
            </button>
          </div>
        </section>
      )}

      {/* 단계 전환 / 다음 행동 지시 팝업 모달 */}
      {guideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="modal-wizard-guide"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-primary bg-card p-6 shadow-xl space-y-5">
            <h3 className="text-[22px] font-extrabold text-foreground">{guideModal.title}</h3>
            <p className="text-[17px] text-foreground/85 leading-relaxed">{guideModal.message}</p>
            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={guideModal.onConfirm}
                data-testid="modal-wizard-confirm"
                className="h-14 w-full rounded-xl bg-primary text-primary-foreground text-[18px] font-extrabold hover:opacity-95 wizard-active-glow"
              >
                {guideModal.confirmLabel}
              </button>
              {guideModal.cancelLabel && guideModal.onCancel && (
                <button
                  type="button"
                  onClick={guideModal.onCancel}
                  data-testid="modal-wizard-cancel"
                  className="h-14 w-full rounded-xl border-2 bg-background text-foreground text-[17px] font-bold hover:bg-muted"
                >
                  {guideModal.cancelLabel}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

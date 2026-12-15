import { useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Mail,
  QrCode,
  Search,
  Smartphone,
} from "lucide-react";
import { setupWizardApi } from "./api";

type PhoneLinkView = "ask" | "guide";
type GuideSubStep = 1 | 2 | 3 | 4;

interface PhoneLinkStepProps {
  onCompleted: () => void;
}

export function PhoneLinkStep({ onCompleted }: PhoneLinkStepProps) {
  const [view, setView] = useState<PhoneLinkView>("ask");
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [existingVerified, setExistingVerified] = useState(false);
  const [existingError, setExistingError] = useState<string | null>(null);

  // 처음 연결 1~4단계 상태
  const [subStep, setSubStep] = useState<GuideSubStep>(1);
  const [hasEmail, setHasEmail] = useState<"yes" | "no" | null>(null);
  const [step1Done, setStep1Done] = useState(false);
  const [step2Done, setStep2Done] = useState(false);
  const [step3Done, setStep3Done] = useState(false);
  const [step4Done, setStep4Done] = useState(false);

  /** "이미 연결되어 있나요?" -> 실제 연결 확인 후 "잘했습니다. 연결이 확인되었습니다." 출력 */
  const handleVerifyAlreadyLinked = async () => {
    setCheckingExisting(true);
    setExistingError(null);
    try {
      const [stateRes, iriunRes, usbRes] = await Promise.all([
        setupWizardApi.getState().catch(() => null),
        setupWizardApi.checkIriun().catch(() => null),
        setupWizardApi.usbStatus().catch(() => null),
      ]);
      const iriunOk = iriunRes?.state === "running" || iriunRes?.state === "started";
      const usbOk = usbRes?.state === "data_connected";
      const isWinLocal = Boolean(stateRes?.environment?.isLocalLoopback);

      if (iriunOk || usbOk || isWinLocal) {
        setExistingVerified(true);
      } else {
        setExistingError("실제 연결이 확인되지 않았습니다. 아래 [아니오, 처음 연결합니다]를 눌러 순서대로 연결해주세요.");
      }
    } finally {
      setCheckingExisting(false);
    }
  };

  const progressSteps: { step: GuideSubStep; label: string; done: boolean }[] = [
    { step: 1, label: "1. 이메일 확인", done: step1Done },
    { step: 2, label: "2. 시작 아이콘", done: step2Done },
    { step: 3, label: "3. 휴대폰과 연결", done: step3Done },
    { step: 4, label: "4. QR 스캔·연동", done: step4Done },
  ];

  return (
    <div
      className="rounded-2xl border-2 border-primary/40 bg-background/70 p-5 sm:p-6 space-y-5"
      data-testid="section-phone-link"
    >
      <div className="text-[19px] font-extrabold text-primary">
        ② 윈도우 PC &lsquo;휴대폰과 연결&rsquo;
      </div>

      {/* 초기 질문: 이 컴퓨터에 내 휴대폰이 이미 연결되어 있나요? */}
      {view === "ask" && (
        <div className="space-y-5" data-testid="phonelink-ask">
          <h3 className="text-[24px] sm:text-[26px] font-extrabold text-foreground leading-snug">
            이 컴퓨터에 내 휴대폰이 이미 연결되어 있나요?
          </h3>

          {!existingVerified ? (
            <div className="grid gap-3.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={checkingExisting}
                onClick={() => void handleVerifyAlreadyLinked()}
                data-testid="button-phonelink-already"
                className="min-h-[68px] rounded-xl border-2 border-emerald-600 bg-emerald-50 px-5 py-4 text-[19px] font-extrabold text-emerald-950 hover:bg-emerald-100 disabled:opacity-60"
              >
                {checkingExisting ? "실제 연결 확인 중..." : "예, 이미 연결되어 있습니다"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setView("guide");
                  setSubStep(1);
                }}
                data-testid="button-phonelink-first"
                className="min-h-[68px] rounded-xl border-2 border-primary bg-primary px-5 py-4 text-[19px] font-extrabold text-primary-foreground shadow-sm hover:opacity-95"
              >
                아니오, 처음 연결합니다
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                data-testid="message-phonelink-verified"
                className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-[20px] font-extrabold text-emerald-950 flex items-center gap-2.5"
              >
                <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" aria-hidden />
                잘했습니다. 연결이 확인되었습니다.
              </div>
              <button
                type="button"
                onClick={onCompleted}
                data-testid="button-phonelink-next-after-verified"
                className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold flex items-center justify-center gap-2 shadow-md ring-4 ring-primary/20"
              >
                다음 단계로 이동
                <ArrowRight className="w-6 h-6" aria-hidden />
              </button>
            </div>
          )}

          {existingError && (
            <p className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-[16px] font-bold text-amber-950">
              {existingError}
            </p>
          )}
        </div>
      )}

      {/* 처음 연결 4단계 (실사/아이콘 중심) */}
      {view === "guide" && (
        <div className="space-y-5" data-testid="phonelink-guide">
          {/* 4단계 진행 바 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {progressSteps.map((item) => {
              const isCurrent = subStep === item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => {
                    if (item.done || item.step <= subStep) setSubStep(item.step);
                  }}
                  className={`h-12 rounded-xl border-2 px-3 text-[15px] font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                    isCurrent
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : item.done
                        ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                        : "border-border bg-background text-muted-foreground"
                  }`}
                >
                  {item.done && <Check className="w-4 h-4 shrink-0" aria-hidden />}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* 1) 이메일 주소(네이버 등) 보유 여부 확인 */}
          {subStep === 1 && (
            <div className="space-y-4" data-testid="phonelink-step-1">
              <h3 className="text-[22px] sm:text-[24px] font-extrabold text-foreground">
                1) 네이버 등 사용 중인 이메일 주소가 있으신가요?
              </h3>
              <div className="grid gap-3.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setHasEmail("yes");
                    setStep1Done(true);
                  }}
                  data-testid="button-email-yes"
                  className={`min-h-[64px] rounded-xl border-2 px-5 py-3 text-[18px] font-extrabold flex items-center justify-center gap-2 ${
                    hasEmail === "yes"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "border-primary bg-card text-foreground hover:bg-muted"
                  }`}
                >
                  <Mail className="w-5 h-5" aria-hidden />
                  예, 이메일이 있습니다
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHasEmail("no");
                    setStep1Done(false);
                  }}
                  data-testid="button-email-no"
                  className={`min-h-[64px] rounded-xl border-2 px-5 py-3 text-[18px] font-extrabold flex items-center justify-center gap-2 ${
                    hasEmail === "no"
                      ? "border-amber-500 bg-amber-50 text-amber-950"
                      : "border-border bg-card text-foreground hover:bg-muted"
                  }`}
                >
                  아니오, 없습니다 (이메일 먼저 만들기)
                </button>
              </div>

              {hasEmail === "no" && (
                <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 space-y-3">
                  <p className="text-[17px] font-extrabold text-amber-950">
                    먼저 네이버 이메일을 개설한 뒤 아래 완료 버튼을 눌러주세요.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <a
                      href="https://nid.naver.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-12 items-center gap-2 rounded-xl border-2 border-emerald-700 bg-white px-5 text-[16px] font-extrabold text-emerald-900 hover:bg-emerald-50"
                    >
                      네이버 이메일 개설 열기
                      <ExternalLink className="w-4 h-4" aria-hidden />
                    </a>
                    <button
                      type="button"
                      onClick={() => setStep1Done(true)}
                      data-testid="button-email-created"
                      className="h-12 rounded-xl bg-primary px-5 text-[16px] font-extrabold text-primary-foreground"
                    >
                      이메일 개설 완료
                    </button>
                  </div>
                </div>
              )}

              {step1Done && (
                <div className="space-y-3">
                  <div
                    data-testid="message-phonelink-step1-done"
                    className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-[20px] font-extrabold text-emerald-950 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" aria-hidden />
                    잘했습니다.
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubStep(2)}
                    data-testid="button-phonelink-go-2"
                    className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold flex items-center justify-center gap-2 shadow-md ring-4 ring-primary/20"
                  >
                    다음: 시작 아이콘 누르기
                    <ArrowRight className="w-6 h-6" aria-hidden />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 2) 화면 왼쪽 아래 '시작' 옆 정사각형 4개 시작 아이콘 그림 표시 -> 누르면 "잘했습니다." */}
          {subStep === 2 && (
            <div className="space-y-4" data-testid="phonelink-step-2">
              <h3 className="text-[22px] sm:text-[24px] font-extrabold text-foreground">
                2) 화면 왼쪽 아래 &lsquo;시작&rsquo; 옆 정사각형 4개 시작 아이콘을 눌러주세요.
              </h3>

              <div className="grid gap-4 sm:grid-cols-[1.3fr_1fr] items-center">
                <div className="overflow-hidden rounded-2xl border-2 border-border bg-slate-100">
                  <img
                    src="/setup-wizard/win-start-icon.png"
                    alt="윈도우 화면 왼쪽 아래 정사각형 4개 시작 아이콘"
                    className="w-full aspect-[16/10] object-cover"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setStep2Done(true)}
                  data-testid="button-win-start-icon"
                  className={`rounded-2xl border-2 p-6 flex flex-col items-center justify-center gap-3 transition-all ${
                    step2Done
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "border-primary bg-card hover:bg-primary/5 shadow-md ring-4 ring-primary/20"
                  }`}
                >
                  {/* 정사각형 4개 윈도우 시작 아이콘 그림 */}
                  <div className="grid grid-cols-2 gap-1.5 w-16 h-16 p-2 rounded-xl bg-sky-50 border border-sky-200" aria-hidden>
                    <span className="rounded-[2px] bg-sky-500" />
                    <span className="rounded-[2px] bg-sky-500" />
                    <span className="rounded-[2px] bg-sky-500" />
                    <span className="rounded-[2px] bg-sky-500" />
                  </div>
                  <span className="text-[18px] font-extrabold">시작 아이콘 눌렀습니다</span>
                </button>
              </div>

              {step2Done && (
                <div className="space-y-3">
                  <div
                    data-testid="message-phonelink-step2-done"
                    className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-[20px] font-extrabold text-emerald-950 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" aria-hidden />
                    잘했습니다.
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubStep(3)}
                    data-testid="button-phonelink-go-3"
                    className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold flex items-center justify-center gap-2 shadow-md ring-4 ring-primary/20"
                  >
                    다음: &lsquo;휴대폰과 연결&rsquo; 검색
                    <ArrowRight className="w-6 h-6" aria-hidden />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 3) 상단 검색창에 '휴대폰과 연결' 입력 -> 검색 결과 '휴대폰과 연결' 아이콘 클릭 */}
          {subStep === 3 && (
            <div className="space-y-4" data-testid="phonelink-step-3">
              <h3 className="text-[22px] sm:text-[24px] font-extrabold text-foreground">
                3) 상단 검색창에 &lsquo;휴대폰과 연결&rsquo;을 입력하고 검색 결과 아이콘을 눌러주세요.
              </h3>

              <div className="overflow-hidden rounded-2xl border-2 border-border bg-slate-100 max-w-xl">
                <img
                  src="/setup-wizard/win-phone-link-search.png"
                  alt="상단 검색창 휴대폰과 연결 검색 결과 아이콘"
                  className="w-full aspect-[16/10] object-cover"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 bg-card px-4 py-3 text-[17px] font-extrabold">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-blue-900">
                  <Search className="w-5 h-5" aria-hidden />
                  휴대폰과 연결
                </span>
                <ArrowRight className="w-5 h-5 text-muted-foreground" aria-hidden />
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-sky-900">
                  <Smartphone className="w-5 h-5" aria-hidden />
                  휴대폰과 연결 아이콘 클릭
                </span>
              </div>

              {!step3Done ? (
                <button
                  type="button"
                  onClick={() => setStep3Done(true)}
                  data-testid="button-phonelink-search-done"
                  className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold shadow-md ring-4 ring-primary/20"
                >
                  &lsquo;휴대폰과 연결&rsquo; 아이콘을 눌렀습니다
                </button>
              ) : (
                <div className="space-y-3">
                  <div
                    data-testid="message-phonelink-step3-done"
                    className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-[20px] font-extrabold text-emerald-950 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" aria-hidden />
                    잘했습니다.
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubStep(4)}
                    data-testid="button-phonelink-go-4"
                    className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold flex items-center justify-center gap-2 shadow-md ring-4 ring-primary/20"
                  >
                    다음: MS 로그인 · QR 코드 스캔
                    <ArrowRight className="w-6 h-6" aria-hidden />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 4) PC 이메일로 MS 계정 로그인 -> 휴대폰 'Windows와 연결' QR 스캔 · 6자리 숫자 확인 · 권한 허용 */}
          {subStep === 4 && (
            <div className="space-y-4" data-testid="phonelink-step-4">
              <h3 className="text-[22px] sm:text-[24px] font-extrabold text-foreground">
                4) PC MS 계정 로그인 후 휴대폰 &lsquo;Windows와 연결&rsquo;로 QR 코드를 스캔하세요.
              </h3>

              <div className="overflow-hidden rounded-2xl border-2 border-border bg-slate-100 max-w-xl">
                <img
                  src="/setup-wizard/win-phone-link-qr.png"
                  alt="휴대폰으로 PC 화면 QR 코드 스캔 실사 이미지"
                  className="w-full aspect-[16/10] object-cover"
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3 text-[16px] font-extrabold">
                <div className="rounded-xl border-2 bg-card p-3.5 flex items-center gap-2">
                  <Mail className="w-5 h-5 text-primary shrink-0" aria-hidden />
                  ① PC 이메일로 MS 로그인
                </div>
                <div className="rounded-xl border-2 bg-card p-3.5 flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-primary shrink-0" aria-hidden />
                  ② 휴대폰 QR 코드 스캔
                </div>
                <div className="rounded-xl border-2 bg-card p-3.5 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-primary shrink-0" aria-hidden />
                  ③ 6자리 숫자 · 권한 허용
                </div>
              </div>

              {!step4Done ? (
                <button
                  type="button"
                  onClick={() => setStep4Done(true)}
                  data-testid="button-phonelink-qr-done"
                  className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold shadow-md ring-4 ring-primary/20"
                >
                  연동 완료
                </button>
              ) : (
                <div className="space-y-3">
                  <div
                    data-testid="message-phonelink-step4-done"
                    className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-[20px] font-extrabold text-emerald-950 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" aria-hidden />
                    잘했습니다.
                  </div>
                  <button
                    type="button"
                    onClick={onCompleted}
                    data-testid="button-phonelink-finish"
                    className="h-16 w-full rounded-xl bg-primary text-primary-foreground text-[20px] font-extrabold flex items-center justify-center gap-2 shadow-md ring-4 ring-primary/20"
                  >
                    다음 단계로 이동
                    <ArrowRight className="w-6 h-6" aria-hidden />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

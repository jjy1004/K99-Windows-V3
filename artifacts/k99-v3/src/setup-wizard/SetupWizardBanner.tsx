import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Sparkles, X } from "lucide-react";
import { setupWizardApi } from "./api";
import { SETUP_WIZARD_DISPLAY_NAME, SETUP_WIZARD_ID, SETUP_WIZARD_ROUTE_PATH } from "./types";

const BANNER_DISMISSED_SESSION_KEY = `k99:setup-wizard-banner-dismissed:${SETUP_WIZARD_ID}`;
let dismissedInMemory = false;
let cachedBannerStatus: { visible: boolean; hasProgress: boolean } | null = null;

/**
 * 초기 설정 미완료 상태일 때만 표시되는 비강제 상단 안내 배너.
 * - 자동 강제 팝업을 띄우지 않으며 windows-validation, ensureIriun, DesktopInstallerGuard와 충돌하지 않는다.
 * - 앱 세션당 최초 1회만 서버 상태를 조회해 일상 업무 탭 이동 시 중복 API·DB 조회를 방지한다.
 * - [나중에] 클릭 시 메모리·sessionStorage·서버 파일에 동시 반영해 탭 이동 중 재깜빡임을 방지한다.
 * - 상단 '초기 설정 도우미' 버튼으로 forceShowSeq가 증가하면 완료/건너뛰기 여부와 무관하게 기존 데이터를 유지한 채 배너를 다시 표시한다.
 */
export function SetupWizardBanner({ forceShowSeq = 0 }: { forceShowSeq?: number }) {
  const [loc] = useLocation();
  const [visible, setVisible] = useState(() => Boolean(cachedBannerStatus?.visible && !dismissedInMemory));
  const [hasProgress, setHasProgress] = useState(() => Boolean(cachedBannerStatus?.hasProgress));
  const [manuallyOpened, setManuallyOpened] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (forceShowSeq <= 0) return;
    dismissedInMemory = false;
    try {
      window.sessionStorage.removeItem(BANNER_DISMISSED_SESSION_KEY);
    } catch {
      // 무시
    }
    cachedBannerStatus = { visible: true, hasProgress: cachedBannerStatus?.hasProgress ?? false };
    setManuallyOpened(true);
    setVisible(true);
    requestAnimationFrame(() => {
      bannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }, [forceShowSeq]);

  useEffect(() => {
    if (manuallyOpened) return;
    if (dismissedInMemory || (typeof window !== "undefined" && window.sessionStorage.getItem(BANNER_DISMISSED_SESSION_KEY) === "1")) {
      dismissedInMemory = true;
      cachedBannerStatus = { visible: false, hasProgress: false };
      setVisible(false);
      return;
    }
    if (cachedBannerStatus !== null) {
      setVisible(cachedBannerStatus.visible);
      setHasProgress(cachedBannerStatus.hasProgress);
      return;
    }
    let cancelled = false;
    void setupWizardApi
      .getState()
      .then((res) => {
        if (cancelled) return;
        if (dismissedInMemory) {
          cachedBannerStatus = { visible: false, hasProgress: false };
          setVisible(false);
          return;
        }
        const next = {
          visible: Boolean(res.shouldShowBanner),
          hasProgress: Boolean(res.exists && Object.keys(res.state.diagnosis ?? {}).length > 0),
        };
        cachedBannerStatus = next;
        setVisible(next.visible);
        setHasProgress(next.hasProgress);
      })
      .catch(() => {
        if (!cancelled) setVisible(false);
      });
    return () => {
      cancelled = true;
    };
  }, [manuallyOpened]);

  if (!visible || loc === SETUP_WIZARD_ROUTE_PATH || loc === "/customer-display") {
    return null;
  }

  const dismiss = () => {
    dismissedInMemory = true;
    cachedBannerStatus = { visible: false, hasProgress: false };
    try {
      window.sessionStorage.setItem(BANNER_DISMISSED_SESSION_KEY, "1");
    } catch {
      // 무시
    }
    setManuallyOpened(false);
    setVisible(false);
    void setupWizardApi.dismissBanner().catch(() => {});
  };

  return (
    <div
      ref={bannerRef}
      role="region"
      aria-label="초기 설정 안내"
      data-testid="banner-setup-wizard"
      className="mb-4 rounded-xl border-2 border-primary/35 bg-primary/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Sparkles className="w-5 h-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-bold text-foreground">
            {manuallyOpened
              ? `${SETUP_WIZARD_DISPLAY_NAME} — 기존 저장 정보는 그대로 유지됩니다.`
              : `${SETUP_WIZARD_DISPLAY_NAME}가 아직 완료되지 않았습니다.`}
          </p>
          <p className="text-[14px] text-foreground/80">
            {manuallyOpened
              ? "저장된 매장 정보·영업시간·폴더 경로·고객 데이터를 그대로 불러와 필요한 설정만 다시 확인할 수 있습니다."
              : hasProgress
                ? "이전에 하시던 위치부터 바로 이어서 설정을 마무리하실 수 있습니다."
                : "쉬운 질문 8가지로 우리 매장에 꼭 필요한 설정만 한 단계씩 안내해 드립니다."}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Link
          href={SETUP_WIZARD_ROUTE_PATH}
          data-testid="link-banner-open-setup-wizard"
          className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-primary text-primary-foreground text-[14px] font-bold hover:opacity-90"
        >
          {manuallyOpened || !hasProgress ? "초기 설정 시작" : "이어서 설정하기"}
        </Link>
        <button
          type="button"
          onClick={dismiss}
          aria-label="초기 설정 안내 닫기"
          data-testid="button-banner-dismiss-setup-wizard"
          className="inline-flex items-center justify-center h-10 px-3 rounded-lg border bg-card text-[13px] font-medium hover:bg-muted"
        >
          <X className="w-4 h-4 mr-1" aria-hidden />
          나중에
        </button>
      </div>
    </div>
  );
}

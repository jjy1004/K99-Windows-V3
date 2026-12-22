import { useEffect, useRef, useState } from "react";
import { Calculator, ExternalLink, GripHorizontal, Maximize2, Minimize2, Monitor, X } from "lucide-react";
import {
  OWNER_WINDOW_PRESETS,
  clampOwnerWindowRect,
  computeInitialOwnerWindowRect,
  openOwnerPricingPopup,
  type OwnerWindowPresetKey,
  type OwnerWindowRect,
} from "@/lib/owner-pricing-window";
import { isCustomExternalPricingUrl, type LuxuryPricingState } from "@/lib/luxury-pricing";
import { LuxuryPricingPanel } from "@/components/luxury-pricing-panel";

type Props = {
  url: string;
  title: string;
  storeName?: string;
  focusSeq: number;
  customerOpened: boolean;
  pricingState: LuxuryPricingState;
  onChangePricing: (next: LuxuryPricingState) => void;
  onReopenCustomer: () => void;
  onClose: () => void;
};

/**
 * 점주 측(주 모니터) 전용 명품 세탁비 계산 조작 창.
 * - 기본 연결은 V3 내부 단일 공용 컴포넌트(LuxuryPricingPanel)를 렌더링해 고객창과 실시간 미러링한다.
 * - 매장설정에 별도 커스텀 외부 HTTPS 주소가 지정된 경우에만 기존 <iframe> 폴백을 유지한다.
 */
export function OwnerPricingWindow({
  url,
  title,
  storeName,
  focusSeq,
  customerOpened,
  pricingState,
  onChangePricing,
  onReopenCustomer,
  onClose,
}: Props) {
  const useExternalIframe = isCustomExternalPricingUrl(url);
  const [rect, setRect] = useState<OwnerWindowRect>(() =>
    computeInitialOwnerWindowRect(window.innerWidth, window.innerHeight),
  );
  const [minimized, setMinimized] = useState(false);
  const [dragging, setDragging] = useState<"move" | "resize" | null>(null);
  const dragRef = useRef<{ mode: "move" | "resize"; startX: number; startY: number; origin: OwnerWindowRect } | null>(null);

  // 버튼 재클릭(중복 호출) 시 새 창을 만들지 않고 접힘 해제 + 화면 안으로 안전 복귀
  useEffect(() => {
    setMinimized(false);
    setRect((prev) => clampOwnerWindowRect(prev, window.innerWidth, window.innerHeight));
  }, [focusSeq, url]);

  // 해상도·브라우저 창 크기 변경 시 화면 밖 이탈 방지
  useEffect(() => {
    const onResize = () => {
      setRect((prev) => clampOwnerWindowRect(prev, window.innerWidth, window.innerHeight));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 드래그 이동 / 우하단 크기 조절 포인터 추적
  useEffect(() => {
    if (!dragging) return;
    const onPointerMove = (e: PointerEvent) => {
      const state = dragRef.current;
      if (!state) return;
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      if (state.mode === "move") {
        setRect(clampOwnerWindowRect({ ...state.origin, x: state.origin.x + dx, y: state.origin.y + dy }, window.innerWidth, window.innerHeight));
      } else {
        setRect(clampOwnerWindowRect({ ...state.origin, width: state.origin.width + dx, height: state.origin.height + dy }, window.innerWidth, window.innerHeight));
      }
    };
    const onPointerUp = () => {
      dragRef.current = null;
      setDragging(null);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [dragging]);

  const startDrag = (mode: "move" | "resize", e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, origin: rect };
    setDragging(mode);
  };

  const applyPreset = (key: OwnerWindowPresetKey) => {
    const preset = OWNER_WINDOW_PRESETS[key];
    setMinimized(false);
    setRect((prev) =>
      clampOwnerWindowRect({ ...prev, width: preset.width, height: preset.height }, window.innerWidth, window.innerHeight),
    );
  };

  if (minimized) {
    return (
      <div
        className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-xl border-2 border-primary bg-card px-3 py-2 shadow-2xl"
        data-testid="owner-pricing-minimized"
      >
        <Calculator className="w-4 h-4 text-primary shrink-0" />
        <span className="text-sm font-bold">{title} (점주 조작창)</span>
        <button
          type="button"
          className="h-8 px-2.5 rounded-md border bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-1"
          onClick={() => setMinimized(false)}
          data-testid="button-owner-pricing-restore"
        >
          <Maximize2 className="w-3.5 h-3.5" />펼치기
        </button>
        <button
          type="button"
          className="h-8 px-2 rounded-md border hover:bg-muted text-xs font-semibold inline-flex items-center"
          onClick={onClose}
          aria-label="점주 계산창 닫기"
          data-testid="button-owner-pricing-close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label={`${title} 점주 조작창`}
      className="fixed z-40 flex flex-col rounded-xl border-2 border-primary/80 bg-card shadow-2xl overflow-hidden"
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      data-testid="owner-pricing-window"
    >
      {/* 상단 드래그 바 + 크기 프리셋 + 고객창 연동 + 닫기 */}
      <header
        className="flex items-center gap-1.5 px-2.5 py-2 bg-primary text-primary-foreground select-none cursor-move shrink-0"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          startDrag("move", e);
        }}
        data-testid="owner-pricing-header"
      >
        <GripHorizontal className="w-4 h-4 opacity-80 shrink-0" />
        <Calculator className="w-4 h-4 shrink-0" />
        <span className="text-sm font-bold truncate mr-auto">{title} · 점주 조작창</span>

        <div className="hidden sm:flex items-center gap-1 mr-1" aria-label="창 크기 조절">
          {(Object.keys(OWNER_WINDOW_PRESETS) as OwnerWindowPresetKey[]).map((key) => (
            <button
              key={key}
              type="button"
              className="h-7 px-2 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold"
              onClick={() => applyPreset(key)}
              data-testid={`button-owner-pricing-size-${key}`}
            >
              {OWNER_WINDOW_PRESETS[key].label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="h-7 px-2 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold inline-flex items-center gap-1"
          onClick={onReopenCustomer}
          title="고객 보조 모니터 큰 화면 다시 열기"
          data-testid="button-owner-pricing-reopen-customer"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{customerOpened ? "고객창" : "고객창 열기"}</span>
        </button>

        {useExternalIframe && (
          <button
            type="button"
            className="h-7 px-2 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold inline-flex items-center gap-1"
            onClick={() => openOwnerPricingPopup(url)}
            title="별도 독립 창으로 열기"
            data-testid="button-owner-pricing-popup"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          className="h-7 w-7 rounded bg-white/15 hover:bg-white/25 inline-flex items-center justify-center"
          onClick={() => setMinimized(true)}
          title="접기"
          aria-label="점주 계산창 접기"
          data-testid="button-owner-pricing-minimize"
        >
          <Minimize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          className="h-7 w-7 rounded bg-white/20 hover:bg-destructive hover:text-white inline-flex items-center justify-center"
          onClick={onClose}
          title="닫기 (고객창도 이전 화면으로 복귀)"
          aria-label="점주 계산창 닫기"
          data-testid="button-owner-pricing-close"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* 상태 안내 바 */}
      <div className="px-3 py-1 bg-muted/70 border-b text-[11.5px] text-muted-foreground flex items-center justify-between gap-2 shrink-0">
        <span>상단 바를 끌어 이동하고, 오른쪽 아래 모서리로 크기를 조절할 수 있습니다.</span>
        <span className="font-semibold text-foreground shrink-0">
          {customerOpened ? "고객 모니터 큰 화면 연동 중" : "점주창 단독 표시 중"}
        </span>
      </div>

      {/* 계산기 본문: 기본은 V3 단일 공용 컴포넌트, 커스텀 외부 URL만 <iframe> 폴백 */}
      <div className="relative flex-1 min-h-0 bg-white">
        {useExternalIframe ? (
          <iframe
            src={url}
            title={`${title} 점주 조작창`}
            className={`w-full h-full border-0 bg-white ${dragging ? "pointer-events-none" : ""}`}
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
            referrerPolicy="no-referrer"
            data-testid="owner-pricing-frame"
          />
        ) : (
          <LuxuryPricingPanel
            mode="owner"
            state={pricingState}
            storeName={storeName}
            onChange={onChangePricing}
          />
        )}
        {dragging && <div className="absolute inset-0 z-10 cursor-grabbing bg-transparent" />}
      </div>

      {/* 우하단 크기 조절 핸들 */}
      <div
        role="separator"
        aria-label="점주 계산창 크기 조절"
        className="absolute right-0 bottom-0 w-5 h-5 cursor-nwse-resize z-20 flex items-end justify-end p-0.5 text-muted-foreground hover:text-primary"
        onPointerDown={(e) => startDrag("resize", e)}
        data-testid="owner-pricing-resize-handle"
      >
        <span className="block w-3 h-3 border-r-2 border-b-2 border-current rounded-br-sm" />
      </div>
    </section>
  );
}

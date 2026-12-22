import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Minimize2, Monitor, Play } from "lucide-react";
import { DISPLAY_CHANNEL, classifyVideo, safeComparisonPhotoUrl, type DisplayMsg, type DisplayPayload, type VideoStatus } from "@/lib/customer-display";
import { CUSTOMER_LIFECYCLE_CHANNEL, CUSTOMER_WINDOW_TITLE, placeCustomerWindowNow, positionCustomerWindow } from "@/lib/customer-window";
import { monitorVideo } from "@/lib/customer-monitor";
import { applyMonitorVideoAudio, monitorEmbedSource, monitorVideoAudio } from "@/lib/monitor-video-audio";
import { CustomerPriceGuide } from "@/components/customer-price-guide";
import { LuxuryPricingPanel } from "@/components/luxury-pricing-panel";
import { isCustomExternalPricingUrl } from "@/lib/luxury-pricing";
import { safeHttps } from "@/lib/k99";

/** 고객 전용 창. 업무 API를 조회하지 않고 BroadcastChannel로 받은 공개용 데이터만 표시한다. */
export default function CustomerDisplay() {
  const [p, setP] = useState<DisplayPayload | null>(null);
  const [vStatus, setVStatus] = useState<VideoStatus | null>(null);
  const chRef = useRef<BroadcastChannel | null>(null);
  const last = useRef({ ts: 0, seq: -1 });
  const lastVideo = useRef<string | undefined>(undefined);
  const videoRef = useRef<HTMLVideoElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [endedPlayId, setEndedPlayId] = useState<string | null>(null);
  const [comparisonIdx, setComparisonIdx] = useState(0);
  const [comparisonImgError, setComparisonImgError] = useState(false);
  const [movingMonitor, setMovingMonitor] = useState(false);
  const [moveFeedback, setMoveFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const moveFeedbackTimer = useRef<number | null>(null);
  const supported = typeof BroadcastChannel !== "undefined";

  useEffect(() => {
    document.title = CUSTOMER_WINDOW_TITLE;
    // 페이지 타이틀이 "고객화면"으로 확정된 직후 서버 DisplayManager에 단 1회 배치를 요청한다.
    // (기존 부모 창 동기 moveTo/resizeTo + 350ms 중복 타이머 경합 제거)
    const settleTimer = window.setTimeout(() => { void positionCustomerWindow(window, window, { requestFullscreen: false }); }, 150);
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && document.fullscreenElement && typeof document.exitFullscreen === "function") {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    if (!supported) return () => { window.clearTimeout(settleTimer); window.removeEventListener("keydown", onKeyDown); };
    const channel = new URLSearchParams(window.location.search).get("channel");
    const ch = new BroadcastChannel(channel?.startsWith(`${DISPLAY_CHANNEL}-`) ? channel : DISPLAY_CHANNEL);
    chRef.current = ch;
    ch.onmessage = (e: MessageEvent<DisplayMsg>) => {
      const m = e.data;
      if (!m || m.type !== "state") return;
      const { ts, seq } = m.payload;
      // 이전 작업(오래된 메시지) 재생 방지
      if (ts < last.current.ts || (ts === last.current.ts && seq <= last.current.seq)) return;
      last.current = { ts, seq };
      if (m.payload.mode === "order" || m.payload.mode === "comparison") videoRef.current?.pause();
      if (m.payload.mode === "comparison" && m.payload.comparison) {
        setComparisonIdx(Math.max(0, Math.min(m.payload.comparison.photos.length - 1, m.payload.comparison.index ?? 0)));
        setComparisonImgError(false);
      }
      setP(m.payload);
      const nextVideo = m.payload.mode === "video" ? m.payload.video?.url : undefined;
      if (nextVideo !== lastVideo.current) setVStatus(null);
      lastVideo.current = nextVideo;
    };
    ch.postMessage({ type: "hello" } satisfies DisplayMsg);

    // 메인 접수 창 종료 시 고객 영상 창 자동 종료 (새로고침 F5·내부 메뉴 이동 시에는 heartbeat 재개로 유지)
    const hadOpener = (() => { try { return Boolean(window.opener && !window.opener.closed); } catch { return false; } })();
    let lastHeartbeatAt = Date.now();
    let closingAt: number | null = null;
    let lifecycleCh: BroadcastChannel | null = null;
    try {
      lifecycleCh = new BroadcastChannel(CUSTOMER_LIFECYCLE_CHANNEL);
      lifecycleCh.onmessage = (ev: MessageEvent<{ type?: string; at?: number }>) => {
        if (ev.data?.type === "heartbeat") {
          lastHeartbeatAt = Date.now();
          closingAt = null;
        } else if (ev.data?.type === "closing") {
          closingAt = Date.now();
        }
      };
    } catch { /* ignore */ }
    const lifecycleTimer = window.setInterval(() => {
      const now = Date.now();
      const openerGone = hadOpener && (() => { try { return !window.opener || window.opener.closed; } catch { return false; } })();
      const closingExpired = closingAt !== null && now - closingAt >= 1800 && lastHeartbeatAt < closingAt;
      if ((openerGone && now - lastHeartbeatAt >= 1800) || closingExpired) {
        try { window.close(); } catch { /* ignore */ }
      }
    }, 800);

    return () => {
      window.clearTimeout(settleTimer);
      window.clearInterval(lifecycleTimer);
      window.removeEventListener("keydown", onKeyDown);
      try { lifecycleCh?.close(); } catch { /* ignore */ }
      ch.close();
      chRef.current = null;
    };
  }, [supported]);

  const report = (status: VideoStatus, detail?: string) => {
    setVStatus(status);
    if (video) chRef.current?.postMessage({ type: "status", key: video.key, status, detail } satisfies DisplayMsg);
  };

  const video = monitorVideo(p, endedPlayId);
  const programUrl = p?.mode === "program" ? safeHttps(p.program?.url) : null;
  const comparisonPhotos = p?.mode === "comparison" ? (p.comparison?.photos ?? []) : [];
  const activeComparison = comparisonPhotos[Math.max(0, Math.min(comparisonPhotos.length - 1, comparisonIdx))];
  const activeComparisonUrl = safeComparisonPhotoUrl(activeComparison?.url);
  const kind = video ? classifyVideo(video.url) : null;
  const waiting = video?.key === "waiting";
  const audio = video ? monitorVideoAudio(video.key) : undefined;
  const embedSource = kind?.kind === "embed" && video ? monitorEmbedSource(kind.src, video.key) : undefined;
  const syncEmbeddedAudio = () => {
    if (!embedSource || !audio) return;
    const frame = iframeRef.current?.contentWindow, origin = new URL(embedSource).origin;
    if (origin === "https://player.vimeo.com") {
      frame?.postMessage(JSON.stringify({ method: "setMuted", value: audio.muted }), origin);
      frame?.postMessage(JSON.stringify({ method: "setVolume", value: audio.muted ? 0 : audio.volume }), origin);
    } else {
      frame?.postMessage(JSON.stringify({ event: "command", func: audio.muted ? "mute" : "unMute", args: [] }), origin);
      if (!audio.muted) frame?.postMessage(JSON.stringify({ event: "command", func: "setVolume", args: [100] }), origin);
    }
  };

  const ended = () => {
    if (!video || waiting) return;
    setEndedPlayId(video.playId ?? video.url);
    chRef.current?.postMessage({ type: "ended", playId: video.playId, url: video.url } satisfies DisplayMsg);
  };

  useEffect(() => {
    if (!embedSource) return;
    const receive = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow || e.origin !== new URL(embedSource).origin) return;
      let data = e.data;
      try { if (typeof data === "string") data = JSON.parse(data); } catch { return; }
      if (data?.event === "ready" || data?.event === "onReady") syncEmbeddedAudio();
      if (data?.event === "finish" || data?.event === "ended" || (data?.event === "onStateChange" && data.info === 0) || (data?.event === "infoDelivery" && data.info?.playerState === 0)) ended();
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [embedSource, video?.playId]);

  useEffect(() => {
    if (!video || !kind) return;
    if (kind.kind === "embed") report("embed");
    if (kind.kind === "page") report("link");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video?.url, kind?.kind]);

  const manualPlay = () => {
    const v = videoRef.current;
    if (!v || !video) return;
    applyMonitorVideoAudio(v, video.key);
    v.play().catch(() => report("manual", "브라우저가 재생을 허용하지 않았습니다. 고객창의 재생 버튼을 다시 눌러 주세요."));
  };

  const exitToNormalWindow = () => {
    if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
      void document.exitFullscreen().catch(() => undefined);
    }
    try {
      const w = Math.max(720, Math.round((window.screen?.availWidth || 1280) * 0.7));
      const h = Math.max(520, Math.round((window.screen?.availHeight || 800) * 0.7));
      window.resizeTo(w, h);
    } catch { /* ignore */ }
  };

  const handleMoveToMonitor2 = async () => {
    if (movingMonitor) return;
    setMovingMonitor(true);
    try {
      const res = await placeCustomerWindowNow("monitor-2", window, undefined, { persist: true });
      setMoveFeedback({ ok: res.placed && res.verified, text: res.message });
      if (moveFeedbackTimer.current) window.clearTimeout(moveFeedbackTimer.current);
      moveFeedbackTimer.current = window.setTimeout(() => setMoveFeedback(null), 6000);
    } finally {
      setMovingMonitor(false);
    }
  };

  return (
    <div className="h-[100dvh] overflow-hidden flex flex-col bg-[hsl(222_34%_15%)] text-[hsl(40_24%_94%)]" data-testid="page-customer-display">
      <header className="px-6 h-16 shrink-0 flex items-center gap-3 border-b border-white/10">
        <span className="num font-semibold text-[20px] text-[hsl(var(--brass))]">K99</span>
        <span className="text-[18px] font-semibold">{p?.storeName ?? "고객화면"}</span>
        <div className="ml-auto flex items-center gap-2">
          {moveFeedback && (
            <span
              role="status"
              data-testid="status-display-move-feedback"
              className={`max-w-[360px] truncate rounded-md border px-2.5 py-1 text-[12px] font-semibold ${
                moveFeedback.ok
                  ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-100"
                  : "border-amber-400/50 bg-amber-500/20 text-amber-100"
              }`}
              title={moveFeedback.text}
            >
              {moveFeedback.text}
            </span>
          )}
          <button
            type="button"
            disabled={movingMonitor}
            onClick={() => { void handleMoveToMonitor2(); }}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-white/10 px-2.5 py-1 text-[12px] font-semibold hover:bg-white/20 disabled:opacity-50"
            title="고객 화면을 2번 보조 모니터로 즉시 이동하고 선호 모니터로 저장합니다"
            data-testid="button-display-move-monitor-2"
          >
            <Monitor className="w-3.5 h-3.5" />
            {movingMonitor ? "이동·검증 중..." : "2번 모니터로 이동"}
          </button>
          <button
            type="button"
            onClick={exitToNormalWindow}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-white/10 px-2.5 py-1 text-[12px] font-semibold hover:bg-white/20"
            title="전체화면 해제 및 일반 창 크기(Esc)"
            data-testid="button-display-normal-window"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            일반 창 (Esc)
          </button>
        </div>
      </header>
      {!supported ? (
        <Center title="이 브라우저는 고객화면 동기화를 지원하지 않습니다" sub="최신 Chrome 또는 Edge에서 열어 주세요." />
      ) : p?.mode === "comparison" ? (
        <section className="flex-1 min-h-0 flex flex-col p-3 gap-2" data-testid="customer-comparison">
          <div className="flex items-center justify-between gap-3 px-1 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-xl font-bold tracking-tight truncate">{p.comparison?.title ?? "세탁 전후 비교 사진"}</h1>
              {activeComparison?.itemName && <span className="rounded-md bg-white/10 px-2.5 py-0.5 text-sm font-semibold">{activeComparison.itemName}</span>}
            </div>
            {comparisonPhotos.length > 1 && (
              <div className="flex items-center gap-2 shrink-0" data-testid="customer-comparison-pager">
                <button type="button" onClick={() => { setComparisonImgError(false); setComparisonIdx(i => (i - 1 + comparisonPhotos.length) % comparisonPhotos.length); }} className="inline-flex items-center gap-1 h-9 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-semibold" data-testid="button-customer-comparison-prev"><ChevronLeft className="w-4 h-4" />이전</button>
                <span className="num text-sm font-semibold px-1">{Math.min(comparisonIdx + 1, comparisonPhotos.length)} / {comparisonPhotos.length}</span>
                <button type="button" onClick={() => { setComparisonImgError(false); setComparisonIdx(i => (i + 1) % comparisonPhotos.length); }} className="inline-flex items-center gap-1 h-9 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-semibold" data-testid="button-customer-comparison-next">다음<ChevronRight className="w-4 h-4" /></button>
              </div>
            )}
          </div>
          <div className="flex-1 min-h-0 relative rounded-xl overflow-hidden bg-black/50 flex items-center justify-center p-2">
            {activeComparisonUrl && !comparisonImgError ? (
              <img
                key={activeComparisonUrl}
                src={activeComparisonUrl}
                alt="세탁 전후 비교 사진"
                onError={() => setComparisonImgError(true)}
                className="max-w-full max-h-full w-full h-full object-contain"
                data-testid="img-customer-comparison"
              />
            ) : (
              <Center title="비교 사진을 불러오지 못했습니다" sub="매장 PC의 세탁 전후 사진 파일 상태를 확인해 주세요." />
            )}
          </div>
        </section>
      ) : p?.mode === "program" ? (
        <section className="flex-1 min-h-0 flex flex-col p-2 gap-1.5" data-testid="customer-program">
          {!isCustomExternalPricingUrl(p.program?.url) && p.luxuryPricing ? (
            <div className="flex-1 min-h-0 rounded-xl overflow-hidden bg-white shadow-inner">
              <LuxuryPricingPanel mode="customer" state={p.luxuryPricing} storeName={p.storeName} />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-1 shrink-0">
                <h1 className="text-xl font-bold tracking-tight">{p.program?.title ?? "K99 명품 세탁비 프로그램"}</h1>
                <span className="text-xs opacity-70">고객 안내용 큰 화면</span>
              </div>
              {programUrl ? <iframe src={programUrl} title={p.program?.title ?? "K99 명품 세탁비 프로그램"} className="flex-1 min-h-0 w-full h-full border-0 bg-white rounded-xl" sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" referrerPolicy="no-referrer" data-testid="customer-program-frame" />
                : <Center title="계산기 주소를 확인해 주세요" sub="기존 매장설정에 등록된 HTTPS 주소만 고객창에 표시합니다." />}
            </>
          )}
        </section>
      ) : video && kind ? (
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-2">
          <div className="text-[15px] font-semibold">{video.label}</div>
          <div className="flex-1 min-h-0 relative rounded-xl overflow-hidden bg-black/40">
            {kind.kind === "file" && (
              <video key={`${video.key}-${kind.src}-${video.playId ?? "waiting"}`} ref={videoRef} src={kind.src} className="absolute inset-0 w-full h-full object-contain" autoPlay muted={audio?.muted} playsInline controls={!waiting} loop={waiting}
                onEnded={ended}
                onPlay={e => applyMonitorVideoAudio(e.currentTarget, video.key)}
                onVolumeChange={e => applyMonitorVideoAudio(e.currentTarget, video.key)}
                onLoadedMetadata={e => applyMonitorVideoAudio(e.currentTarget, video.key)}
                onPlaying={() => report("playing")}
                onError={e => report("error", ({ 1: "영상 읽기가 중단되었습니다", 2: "네트워크·파일 주소 연결 오류입니다", 3: "영상 디코딩 오류입니다. 코덱을 확인하세요", 4: "지원하지 않는 영상 형식 또는 잘못된 파일 주소입니다" } as Record<number, string>)[e.currentTarget.error?.code ?? 0] ?? "영상 파일을 불러오지 못했습니다")}
                onLoadedData={e => {
                  applyMonitorVideoAudio(e.currentTarget, video.key);
                  e.currentTarget.play().catch(() => report("manual", "소리 있는 자동 재생이 차단되면 고객창의 소리 켜고 재생 버튼을 눌러 주세요."));
                }}
                data-testid="video-player" />
            )}
            {kind.kind === "embed" && (
              <iframe key={`${embedSource}-${video.playId ?? "waiting"}`} ref={iframeRef} src={embedSource} title={video.label} className="absolute inset-0 w-full h-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" data-testid="iframe-video"
                onLoad={() => {
                  if (!embedSource) return;
                  const frame = iframeRef.current?.contentWindow, origin = new URL(embedSource).origin;
                  frame?.postMessage(JSON.stringify({ event: "listening" }), origin);
                  frame?.postMessage(JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }), origin);
                  frame?.postMessage(JSON.stringify({ method: "addEventListener", value: "ended" }), origin);
                  syncEmbeddedAudio();
                }} />
            )}
            {kind.kind === "page" && (
              <div className="text-center p-8 max-w-lg">
                <p className="text-[16px] font-semibold">이 주소는 창 안에서 바로 재생할 수 없습니다</p>
                <p className="text-[13px] opacity-70 mt-2">영상 파일(mp4·webm) 또는 YouTube·Vimeo 주소가 아니어서 임베드하지 않았습니다. 원문 링크로 열어 주세요.</p>
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 text-[12.5px]">
            {kind.kind === "file" && vStatus === "playing" && <span className="opacity-70">재생 중</span>}
            {kind.kind === "file" && vStatus === "error" && <span className="text-[hsl(356_70%_70%)]">영상을 재생하지 못했습니다. 주소 또는 파일 형식을 확인하세요.</span>}
            {kind.kind === "file" && (vStatus === "manual" || vStatus === null) && (
              <button className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[hsl(var(--brass))] text-[hsl(222_34%_12%)] font-semibold" onClick={manualPlay} data-testid="button-manual-play"><Play className="w-4 h-4" />{waiting ? "재생" : "소리 켜고 재생"}</button>
            )}
            {kind.kind === "embed" && <span className="opacity-70">외부 영상 플레이어 표시 중 · 제공 사이트의 임베드 제한으로 재생되지 않을 수 있습니다. 재생 여부는 화면에서 확인하세요.</span>}
            <a href={video.url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1.5 h-9 px-4 rounded-md border border-white/20 hover:bg-white/10" data-testid="link-video-original">원문 링크 열기<ExternalLink className="w-4 h-4" /></a>
          </div>
        </div>
      ) : p?.mode === "order" ? <CustomerPriceGuide items={p.items} summary={{
        subtotal: p.subtotal ?? p.general + p.premium, discountAmount: p.discountAmount ?? 0,
        total: p.total, amountsComplete: p.amountsComplete,
      }} benefits={{ discountRate: p.discountRate, discountMinTotal: p.discountMinTotal, celebrationKey: p.celebrationKey ?? "이전-가격안내", voucher: p.voucher }} /> : (
        <Center title="어서 오세요" sub="대기 홍보 영상이 연결되면 이 큰 화면에서 무음으로 반복 재생됩니다." />
      )}
    </div>
  );
}

function Center({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex-1 grid place-items-center text-center p-10">
      <div>
        <p className="text-[30px] font-semibold">{title}</p>
        <p className="text-[15px] opacity-65 mt-3">{sub}</p>
      </div>
    </div>
  );
}

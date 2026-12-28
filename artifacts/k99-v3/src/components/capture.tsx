import "./capture-layout.css";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { Camera, ZoomIn, ZoomOut, SkipForward, QrCode, Upload, X, Loader2, CameraOff, Check } from "lucide-react";
import { useSaveCapture, useCreateMobileSession, useGetCaptureStorage, useUpdateOrder, getGetCaptureStorageQueryKey, getGetPendingAutoTagsQueryKey, type Order, type Photo } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { useCaptureFootswitch } from "@/hooks/use-capture-footswitch";
import { CaptureInputSignal } from "./capture-input-signal";
import { CaptureTroubleshooting } from "@/components/capture-troubleshooting";
import { AutoTagHistory } from "@/components/auto-tag-delivery";
import { TagRecoveryButton } from "@/components/tag-recovery";
import { CaptureCompletionControl } from "@/components/capture-completion-control";
import { MobileQrDoctorSidecar } from "@/components/mobile-qr-doctor-sidecar";
import { photoSrc } from "@/components/photo-manager";
import { finishCaptureIntake } from "@/lib/capture-completion";
import { iriunConfirmed, isIriunRunning, openPreferredCamera, openRememberedCamera, requestIriun } from "@/lib/iriun";
import type { IriunLaunchStatus } from "@workspace/api-client-react";
import { errMsg, fileToDataUrl, fmtDate } from "@/lib/k99";
import { mobileCaptureUrl } from "@/lib/mobile-capture-url";
import { AUTO_TAG_READY_EVENT, isXprinterLabelPrinter } from "@/lib/silent-tag-image";

const MATERIALS = ["면", "울", "실크", "나일론", "가죽", "폴리에스테르"];
const COLORS = [{ name: "흰색", hex: "#fff" }, { name: "유색", hex: "#31539a" }];

export type CaptureTarget = { itemId: string; material: string; color: string; autoShoot?: boolean; kind?: "intake" | "comparison" };

const SLOW_CAMERA_MS = 10000;
const AUTO_SHOT_LIMIT_MS = 30000;
const STABLE_FRAMES = 8, STABLE_MS = 600, FRAME_GAP_MS = 500;

/** 검은 화면 판별: 축소한 화면에서 밝은 점이 10% 이상일 때만 영상이 있다고 본다. */
function hasPicture(video: HTMLVideoElement, canvas = document.createElement("canvas")) {
  if (!video.videoWidth) return false;
  canvas.width = 32; canvas.height = 18;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return false;
  context.drawImage(video, 0, 0, 32, 18);
  const pixels = context.getImageData(0, 0, 32, 18).data;
  let bright = 0;
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i]! * 0.299 + pixels[i + 1]! * 0.587 + pixels[i + 2]! * 0.114 > 32) bright++;
  return bright >= 32 * 18 * 0.1;
}
let captureRequestedAt: number | null = null;
/** 촬영 버튼·페달을 누른 시각. 저장부터 창 표시까지의 시간 측정에만 쓴다. */
export function markCaptureRequest() { captureRequestedAt = performance.now(); }
function logCaptureTiming(stage: string, from: number) {
  console.info(`[K99 촬영 시간] ${stage}: ${Math.round(performance.now() - from)}ms`);
}

// 촬영창이 화면에서 사라져도 저장이 끝날 때까지 세어야 하므로 창 바깥에서 관리한다.
let pendingPhotoWork = 0;
function trackPhotoWork(delta: 1 | -1) { pendingPhotoWork = Math.max(0, pendingPhotoWork + delta); }
if (typeof window !== "undefined") window.addEventListener("beforeunload", event => {
  if (!pendingPhotoWork) return;
  // 브라우저의 ‘나가기 / 취소’ 확인창을 띄운다.
  event.preventDefault();
  event.returnValue = "";
});

function useCaptureStorage(open: boolean) {
  return useGetCaptureStorage({ query: { queryKey: getGetCaptureStorageQueryKey(), enabled: open, staleTime: 0, refetchInterval: open ? 10000 : false } });
}

function Swatch({ hex }: { hex: string }) {
  return <span className="inline-block w-3.5 h-3.5 rounded-full border border-black/15" style={{ background: hex }} />;
}

export function MaterialColorPicker({ material, color, onMaterial, onColor }: { material: string; color: string; onMaterial: (v: string) => void; onColor: (v: string) => void }) {
  return (
    <div className="space-y-3">
      <div>
        <div className="label mb-1.5">섬유 소재</div>
        <div className="flex flex-wrap gap-1.5">
          {MATERIALS.map((m) => (
            <button type="button" key={m} className="chip inline-flex items-center gap-1" aria-pressed={material === m} data-on={material === m} onClick={() => onMaterial(material === m ? "" : m)} data-testid={`chip-material-${m}`}>{material === m && <Check className="w-4 h-4" />}{m}</button>
          ))}
        </div>
      </div>
      <div>
        <div className="label mb-1.5">색상</div>
        <div className="flex flex-wrap gap-1.5">
          {COLORS.map((c) => (
            <button type="button" key={c.name} className="chip inline-flex items-center gap-1.5" aria-pressed={color === c.name} data-on={color === c.name} onClick={() => onColor(color === c.name ? "" : c.name)} data-testid={`chip-color-${c.name}`}>
              {color === c.name && <Check className="w-4 h-4" />}
              <Swatch hex={c.hex} />
              {c.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CaptureSetupDialog({ order, open, onOpenChange, onStart, busy, footKey, selectedItemId, defaultKind = "intake" }: { order: Order | null; open: boolean; onOpenChange: (v: boolean) => void; onStart: (t: CaptureTarget) => void; busy?: boolean; footKey: string; selectedItemId?: string | null; defaultKind?: "intake" | "comparison" }) {
  const starting = useRef(false);
  const { toast } = useToast();
  // 중간 선택창 없이 기존 촬영창으로 연결한다. 촬영·저장·장치 처리는 촬영창이 그대로 담당한다.
  useEffect(() => {
    if (!open) { starting.current = false; return; }
    if (!order || busy || starting.current) return;
    const first = order.items.find(i => i.id === selectedItemId) ?? order.items[0];
    starting.current = true;
    if (!first) {
      onOpenChange(false);
      toast({ title: "촬영할 품목을 먼저 추가하세요" });
      return;
    }
    onStart({ itemId: first.id, material: first.material || "", color: first.color || "", autoShoot: false, kind: defaultKind });
  }, [open, order, busy, selectedItemId, defaultKind, onStart, onOpenChange, toast]);
  return null;
}

export function CaptureStudio({ order, initial, footKey, open, onClose, onComplete }: { order: Order; initial: CaptureTarget; footKey: string; open: boolean; onClose: (target: CaptureTarget) => void; onComplete?: (order: Order) => void }) {
  const preferences = useWorkspace().data?.settings;
  const zoomStep = preferences?.captureZoomStep ?? 0.25;
  const zoomIn = () => setZoom(z => z >= 4 ? 1 : Math.min(4, +(z + zoomStep).toFixed(2)));
  const [notice, setNotice] = useState<{ title: string; description?: string; variant?: "destructive"; itemId?: string } | null>(null);
  const notify = useCallback((value: NonNullable<typeof notice>) => setNotice(value), []);
  const refresh = useRefresh();
  const tagQueries = useQueryClient();
  const save = useSaveCapture();
  const updateMetadata = useUpdateOrder();
  const orderRef = useRef(order);
  const receivedOrder = useRef(order);
  if (receivedOrder.current !== order) {
    receivedOrder.current = order;
    orderRef.current = order;
  }
  const metadata = useRef(new Map<string, { material: string; color: string }>());
  const mobile = useCreateMobileSession();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const studioRef = useRef<HTMLDivElement>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const queued = useRef(0);
  const finishing = useRef(false), readingFiles = useRef(0);
  const autoCompletedRef = useRef(false);
  const capturedIntakeItemsRef = useRef(new Set<string>());
  const autoShot = useRef(false);
  const autoCompleteBlocked = useRef(false);
  const [stable, setStable] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const storage = useCaptureStorage(open);
  const [camState, setCamState] = useState<"starting" | "live" | "unavailable">("starting");
  const [camError, setCamError] = useState("");
  const [iriunStatus, setIriunStatus] = useState<IriunLaunchStatus | null>(null);
  const [cameraInfo, setCameraInfo] = useState<{ label: string; iriun: boolean } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [target, setTarget] = useState<CaptureTarget>(initial);
  const targetRef = useRef<CaptureTarget>(initial);
  const selectTarget = useCallback((value: CaptureTarget) => {
    // 키 입력 직후 React가 다시 그리기 전에도 촬영은 새 품목을 참조한다.
    targetRef.current = value;
    setTarget(value);
  }, []);
  const [saved, setSaved] = useState<Photo[]>([]);
  const [flash, setFlash] = useState(0);
  const [retry, setRetry] = useState(0);
  const [slow, setSlow] = useState(false);
  const skipIriunWait = useRef(false);
  const fullCheckNext = useRef(false);
  const openedAt = useRef(0);
  const [qr, setQr] = useState<{ img: string; url: string; expiresAt: string; label: string } | null>(null);
  const [qrFailedSeq, setQrFailedSeq] = useState(0);

  useEffect(() => {
    if (!open) return;
    openedAt.current = performance.now();
    // 30초보다 오래된 기록은 저장 실패 등으로 남은 값이므로 쓰지 않는다.
    if (captureRequestedAt !== null && openedAt.current - captureRequestedAt < 30000) logCaptureTiming("저장 → 창 표시", captureRequestedAt);
    captureRequestedAt = null;
  }, [open]);

  const waiting = camState === "starting" || (camState === "live" && !frameReady);
  useEffect(() => {
    setSlow(false);
    if (!open || !waiting) return;
    const timer = setTimeout(() => {
      console.warn(`[K99 촬영 시간] 카메라 영상 대기 ${SLOW_CAMERA_MS / 1000}초 초과`);
      setSlow(true);
    }, SLOW_CAMERA_MS);
    return () => clearTimeout(timer);
  }, [open, retry, waiting]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const startedAt = performance.now();
    const skipIriun = skipIriunWait.current;
    skipIriunWait.current = false;
    const fullCheck = fullCheckNext.current;
    fullCheckNext.current = false;
    let openedEarly = false;
    setCamState("starting");
    setFrameReady(false);
    setCameraInfo(null);
    setIriunStatus(null);
    void (async () => {
        const check = requestIriun().then(result => {
          if (cancelled) return;
          logCaptureTiming("Iriun 확인", startedAt);
          setIriunStatus(result);
          // 먼저 연 뒤에 Iriun이 새로 실행됐다면 앞의 영상은 믿지 않고 기존 순서로 다시 연다.
          if (openedEarly && result.state === "started") {
            fullCheckNext.current = true;
            setRetry(v => v + 1);
          }
        }, () => {
          if (cancelled) return;
          logCaptureTiming("Iriun 확인 실패", startedAt);
          setIriunStatus({ state: "failed", positioned: false, message: "Iriun 실행 상태 요청에 실패했습니다. 로컬 서버 연결과 PC 프로그램을 확인해 주세요." });
        });
        // 이번 실행에서 확인에 성공했고 지금도 Iriun이 켜져 있으면 기억한 카메라를 먼저 연다.
        let camera: Awaited<ReturnType<typeof openRememberedCamera>> = null;
        if (!skipIriun && !fullCheck && iriunConfirmed() && navigator.mediaDevices && await isIriunRunning()) {
          if (cancelled) return;
          camera = await openRememberedCamera(navigator.mediaDevices, () => cancelled);
          openedEarly = !!camera;
          if (camera) logCaptureTiming("기억한 카메라 선오픈", startedAt);
        }
        // 연결 중 재연결을 누른 경우에는 끝나지 않는 확인을 기다리지 않고 카메라를 바로 연다.
        if (!camera && !skipIriun) await check;
        if (cancelled) return;
        if (!navigator.mediaDevices?.getUserMedia) {
          setCamState("unavailable");
          setCamError("이 브라우저 또는 접속 환경(HTTPS 아님)에서는 카메라를 사용할 수 없습니다.");
          return;
        }
        camera ??= await openPreferredCamera(navigator.mediaDevices, () => cancelled);
        if (cancelled) { camera.stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = camera.stream;
        setCameraInfo({ label: camera.label, iriun: camera.iriun });
        if (videoRef.current) { videoRef.current.srcObject = camera.stream; void videoRef.current.play().catch(() => undefined); }
        logCaptureTiming("카메라 열림", startedAt);
        setCamState("live");
      })()
      .catch((e: unknown) => {
        if (cancelled) return;
        logCaptureTiming("카메라 연결 실패", startedAt);
        const name = e instanceof DOMException ? e.name : "";
        setCamState("unavailable");
        setCamError(
          name === "NotAllowedError" ? "카메라 권한이 거부되었습니다. 브라우저 주소창의 권한 설정에서 허용해 주세요."
          : name === "NotFoundError" ? "연결된 카메라를 찾지 못했습니다."
          : name === "NotReadableError" ? "다른 프로그램이 카메라를 사용 중입니다."
          : "카메라를 시작하지 못했습니다. Iriun 휴대폰·PC 연결을 확인한 뒤 카메라를 다시 켜 주세요.",
        );
      });
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [open, retry]);

  const item = order.items.find((i) => i.id === target.itemId);
  const idx = order.items.findIndex((i) => i.id === target.itemId);
  const allPhotos = useMemo(() => {
    const map = new Map<string, Photo>();
    [...order.photos, ...saved].forEach((p) => map.set(p.id, p));
    return [...map.values()];
  }, [order.photos, saved]);
  const photos = allPhotos.filter((p) => {
    if (p.itemId !== target.itemId || p.comparisonDraft) return false;
    return target.kind === "comparison" ? p.kind === "comparison" : p.kind !== "comparison";
  });
  const targetReady = !!(target.material && target.color);
  // 대상이 바뀌면 이전 QR은 폐기
  useEffect(() => { setQr(null); }, [target.itemId, target.material, target.color, target.kind]);
  const goItem = useCallback((id: string) => {
    const n = orderRef.current.items.find((i) => i.id === id);
    if (!n) return;
    selectTarget({ itemId: n.id, ...(metadata.current.get(n.id) ?? { material: n.material || "", color: n.color || "" }), kind: targetRef.current.kind ?? "intake" });
    return n;
  }, [selectTarget]);

  const changeMetadata = (patch: Partial<Pick<CaptureTarget, "material" | "color">>) => {
    if (finishing.current) return;
    const next = { ...targetRef.current, ...patch };
    selectTarget(next);
    const values = { material: next.material, color: next.color };
    metadata.current.set(next.itemId, values);
    queued.current++;
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        const result = await updateMetadata.mutateAsync({ id: order.id, data: {
          items: orderRef.current.items.map(i => i.id === next.itemId ? { ...i, ...values } : i),
        } });
        orderRef.current = result;
        await refresh();
      } catch (e) {
        notify({ variant: "destructive", itemId: next.itemId, title: "소재·색상 저장 실패", description: `${errMsg(e)} · 선택값은 유지했습니다. 다시 선택해 저장해 주세요.` });
      } finally { queued.current--; }
    });
  };

  const upload = useCallback(
    async (dataUrl: string, capturedTarget: CaptureTarget = targetRef.current) => {
      if (finishing.current) return;
      if (!storage.data?.ready || storage.isError) {
        notify({ title: "사진을 저장하지 않았습니다", description: storage.data?.message ?? "저장 경로를 확인한 뒤 다시 시도해 주세요." });
        return;
      }
      if (!orderRef.current.items.some(i => i.id === capturedTarget.itemId)) {
        notify({ title: "촬영 품목을 확인해 주세요", description: "선택한 품목을 찾을 수 없어 저장하지 않았습니다. 다른 품목으로 바꾸어 저장하지 않습니다." });
        return;
      }
      if (queued.current >= 5) { notify({ title: "사진 저장을 처리 중입니다", description: "대기 사진 5장을 저장한 뒤 다시 촬영해 주세요." }); return; }
      const isXprinter = isXprinterLabelPrinter(preferences?.labelPrinter);
      const itemKey = `${order.id}:${capturedTarget.itemId}`;
      // 대기 저장 중 다른 품목으로 이동해도 촬영 순간의 대상은 바뀌지 않는다.
      const request = { id: order.id, data: { itemId: capturedTarget.itemId, dataUrl, material: capturedTarget.material, color: capturedTarget.color, kind: capturedTarget.kind ?? "intake" } };
      queued.current++;
      trackPhotoWork(1);
      // 경고 대상은 사진 전송까지다. 뒤이은 화면 새로고침·검수 이동이 늦어도 사진은 이미 저장돼 있다.
      let unsent = true;
      const sent = () => { if (unsent) { unsent = false; trackPhotoWork(-1); } };
      const task = saveQueue.current.then(async () => {
        try {
            const hadIntakePhotoBefore = capturedTarget.kind !== "comparison"
              && (capturedIntakeItemsRef.current.has(itemKey)
                || orderRef.current.photos.some(p => p.itemId === capturedTarget.itemId && !p.comparisonDraft && p.kind !== "comparison"));
            const p = await save.mutateAsync(request);
            sent();
            setSaved((s) => [...s, p]);
            if (capturedTarget.kind !== "comparison") {
              capturedIntakeItemsRef.current.add(itemKey);
              if (isXprinter) {
                if (!hadIntakePhotoBefore) {
                  void tagQueries.invalidateQueries({ queryKey: getGetPendingAutoTagsQueryKey() })
                    .catch(error => console.warn("K99 촬영 태그 목록 갱신 실패", errMsg(error)));
                  window.dispatchEvent(new CustomEvent(AUTO_TAG_READY_EVENT));
                }
              } else {
                void tagQueries.invalidateQueries({ queryKey: getGetPendingAutoTagsQueryKey() })
                  .catch(error => console.warn("K99 촬영 태그 목록 갱신 실패", errMsg(error)));
              }
            }
            await refresh();
            // 모든 품목의 접수 사진 촬영이 100% 완료된 경우에만 멱등·스탬프 가드를 거쳐 [세탁·검수]로 자동 전환
            // (일부만 촬영된 상태, 이미 이관된 건, 비교 사진, 단순 이탈 시에는 자동 전환 금지)
            if (
              capturedTarget.kind !== "comparison"
              && onComplete
              && !autoCompletedRef.current
              && !autoCompleteBlocked.current
              && !finishing.current
              && queued.current === 1
              && readingFiles.current === 0
              && !updateMetadata.isPending
              && orderRef.current.status === "draft"
              && orderRef.current.items.length > 0
            ) {
              const allItemsCaptured = orderRef.current.items.every(it =>
                capturedIntakeItemsRef.current.has(`${order.id}:${it.id}`)
                || orderRef.current.photos.some(photo => photo.itemId === it.id && !photo.comparisonDraft && photo.kind !== "comparison")
                || it.id === capturedTarget.itemId,
              );
              if (allItemsCaptured) {
                autoCompletedRef.current = true;
                finishing.current = true;
                try {
                  // 서버 최신 스탬프 기준 완료(방금 촬영 시 저장된 material/color와 stale props 간 오차로 실패하지 않도록 undefined 전달)
                  const completed = await finishCaptureIntake(order.id, "button");
                  if (completed) {
                    await refresh();
                    onComplete(completed);
                  } else {
                    autoCompletedRef.current = false;
                  }
                } catch {
                  autoCompletedRef.current = false;
                } finally {
                  finishing.current = false;
                }
              }
            }
        } catch (e) {
        notify({ variant: "destructive", itemId: capturedTarget.itemId, title: "사진 저장 실패", description: errMsg(e) });
        } finally {
          queued.current--;
          sent();
          if (studioRef.current?.isConnected) studioRef.current.focus({ preventScroll: true });
        }
      });
      saveQueue.current = task;
      await task;
    },
    [save, order.id, refresh, notify, storage.data, storage.isError, tagQueries, preferences?.labelPrinter, onComplete],
  );

  const shoot = useCallback(() => {
    if (finishing.current) return;
    if (!storage.data?.ready || storage.isError) {
      notify({ title: "로컬 저장 실행 안내", description: storage.data?.message ?? "저장 경로를 확인하고 있습니다. 확인 후 다시 촬영해 주세요." });
      studioRef.current?.focus({ preventScroll: true });
      return;
    }
    const v = videoRef.current;
    if (camState !== "live" || !v || !v.videoWidth) {
      notify({ title: "촬영할 수 없습니다", description: "카메라 영상이 아직 없습니다. 사진 업로드를 이용하세요." });
      return;
    }
    const w = v.videoWidth / zoom, hgt = v.videoHeight / zoom;
    const c = document.createElement("canvas");
    c.width = Math.round(w); c.height = Math.round(hgt);
    c.getContext("2d")!.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - hgt) / 2, w, hgt, 0, 0, c.width, c.height);
    setFlash((f) => f + 1);
    const capturedTarget = { ...targetRef.current };
    // 확인되지 않은 영상이 한 번이라도 저장되면 이 촬영창에서는 검수로 자동 전환하지 않는다.
    if (capturedTarget.kind !== "comparison" && !(cameraInfo?.iriun && stable && hasPicture(v))) {
      autoCompleteBlocked.current = true;
      if (onComplete) notify({ title: "Iriun 영상 확인 전 사진입니다", description: "검수로 자동 이동하지 않습니다. 사진을 확인한 뒤 ‘접수 완료’를 눌러 주세요." });
    }
    void upload(c.toDataURL("image/jpeg", 0.88), capturedTarget);
  }, [camState, zoom, upload, save.isPending, notify, storage.data, storage.isError, cameraInfo, stable, onComplete]);

  const next = useCallback(() => {
    const items = orderRef.current.items;
    const index = items.findIndex(i => i.id === targetRef.current.itemId);
    if (index < 0) {
      notify({ title: "촬영 품목을 확인해 주세요", description: "현재 품목을 찾을 수 없습니다. 품목 목록에서 직접 선택해 주세요." });
      return;
    }
    goItem(items[(index + 1) % items.length].id);
  }, [goItem, notify]);

  const cancelAutoShot = useCallback((reason?: string) => {
    if (!initial.autoShoot || autoShot.current) return;
    autoShot.current = true;
    autoCompleteBlocked.current = !!reason || autoCompleteBlocked.current;
    if (reason) notify({ title: "자동 촬영을 하지 않았습니다", description: `${reason} 화면을 확인한 뒤 촬영 버튼이나 페달을 눌러 주세요.` });
  }, [initial.autoShoot, notify]);
  // 사람이 직접 촬영하면 대기 중인 자동 촬영은 취소한다.
  const manualShoot = () => { cancelAutoShot(); shoot(); };

  // 조치 창이 떠 있는 동안에는 페달·단축키로 촬영하지 않는다.
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const footActive = open && !recoveryOpen;
  useCaptureFootswitch(footActive, "shoot", footKey, manualShoot);
  useCaptureFootswitch(footActive, "zoom", preferences?.captureZoomKey ?? "F6", zoomIn);
  useCaptureFootswitch(footActive, "next", preferences?.captureNextKey ?? "F7", () => { cancelAutoShot(); next(); });

  // 첫 프레임 뒤에도 검지 않은 프레임이 끊김 없이 이어져야 안정된 영상으로 본다.
  useEffect(() => {
    setStable(false);
    const video = videoRef.current;
    if (!open || camState !== "live" || !frameReady || !cameraInfo?.iriun || !video?.requestVideoFrameCallback) return;
    const canvas = document.createElement("canvas");
    let handle = 0, count = 0, since = 0, last = 0;
    const tick = (now: number) => {
      if (!hasPicture(video, canvas)) count = 0;
      else {
        if (count === 0 || now - last > FRAME_GAP_MS) { count = 0; since = now; }
        count++;
      }
      last = now;
      if (count >= STABLE_FRAMES && now - since >= STABLE_MS) { setStable(true); return; }
      handle = video.requestVideoFrameCallback(tick);
    };
    handle = video.requestVideoFrameCallback(tick);
    return () => video.cancelVideoFrameCallback(handle);
  }, [open, camState, frameReady, cameraInfo, retry]);

  const storageReady = !!storage.data?.ready && !storage.isError;
  const waitReason = useRef("");
  waitReason.current = !storageReady ? "사진 저장 경로가 준비되지 않았습니다." : "Iriun 영상이 안정되지 않았습니다.";
  useEffect(() => {
    if (!open || !initial.autoShoot) return;
    const timer = setTimeout(() => cancelAutoShot(waitReason.current), AUTO_SHOT_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [open, initial.autoShoot, cancelAutoShot]);

  useEffect(() => {
    if (!open || !initial.autoShoot || autoShot.current) return;
    if (camState === "unavailable") { cancelAutoShot("카메라를 열지 못했습니다."); return; }
    if (camState === "live" && cameraInfo && !cameraInfo.iriun) { cancelAutoShot("Iriun이 아닌 카메라가 선택되었습니다."); return; }
    if ((storage.data && !storage.data.ready) || storage.isError) {
      notify({ title: "자동 촬영 대기 중", description: "사진 저장 경로가 준비되면 자동으로 촬영합니다. 30초 안에 준비되지 않으면 취소합니다." });
      return;
    }
    if (camState === "live" && cameraInfo?.iriun && stable && storageReady) {
      autoShot.current = true;
      setNotice(null);
      shoot();
    }
  }, [open, initial.autoShoot, camState, cameraInfo, stable, storageReady, storage.data, storage.isError, cancelAutoShot, notify, shoot]);

  const connectPhone = () => {
    if (!storage.data?.ready || storage.isError) { notify({ title: "로컬 실행이 필요합니다", description: storage.data?.message }); return; }
    const current = targetRef.current;
    const snap = { ...current, name: orderRef.current.items.find(i => i.id === current.itemId)?.name ?? "" };
    mobile.mutate(
      { id: order.id, data: { itemId: current.itemId, material: current.material, color: current.color, kind: current.kind ?? "intake" } },
      {
        onSuccess: async (s) => {
          try {
            const url = mobileCaptureUrl(s.path, location.origin);
            const img = await QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: "#1c2a4a", light: "#fcfbf7" } });
            setQr({ img, url, expiresAt: s.expiresAt, label: [snap.name, snap.material, snap.color].filter(Boolean).join(" · ") });
            setQrFailedSeq(0);
          } catch (e) { setQrFailedSeq((n) => n + 1); notify({ variant: "destructive", title: "휴대폰 연결 주소를 확인해 주세요", description: errMsg(e) }); }
        },
        onError: (e) => { setQrFailedSeq((n) => n + 1); notify({ variant: "destructive", title: "휴대폰 연결 실패", description: errMsg(e) }); },
      },
    );
  };

  const onFiles = async (files: FileList | null) => {
    if (!files || finishing.current) return;
    const capturedTarget = { ...targetRef.current };
    readingFiles.current++;
    trackPhotoWork(1);
    try { for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) { notify({ variant: "destructive", title: "이미지 파일만 올릴 수 있습니다" }); continue; }
      await upload(await fileToDataUrl(f), capturedTarget);
    } } finally { readingFiles.current--; trackPhotoWork(-1); }
    if (fileRef.current) fileRef.current.value = "";
  };
  // 확인창에서 ‘취소’를 누른 뒤에도 이유를 알 수 있게 촬영창에 안내를 남긴다.
  useEffect(() => {
    if (!open) return;
    const explain = () => { if (pendingPhotoWork) notify({ title: "사진을 저장하는 중입니다", description: "저장이 끝난 뒤 창을 닫아 주세요. 지금 나가면 사진이 저장되지 않을 수 있습니다." }); };
    window.addEventListener("beforeunload", explain);
    return () => window.removeEventListener("beforeunload", explain);
  }, [open, notify]);
  const closeStudio = () => {
    if (finishing.current) return;
    if (queued.current > 0 || readingFiles.current > 0) { notify({ title: "사진을 자동 저장 중입니다", description: "대기 사진 저장이 끝난 뒤 촬영창을 닫아 주세요." }); return; }
    onClose(targetRef.current);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeStudio()}>
      <DialogContent ref={studioRef} showCloseButton={false} tabIndex={-1} onOpenAutoFocus={e => { e.preventDefault(); studioRef.current?.focus({ preventScroll: true }); }} className="k99-capture-studio p-0 bg-[hsl(222_30%_12%)] text-[hsl(40_24%_92%)] border-[hsl(222_25%_22%)] flex flex-col gap-0 [&>button]:hidden">
        <DialogTitle className="sr-only">촬영창</DialogTitle>
        <DialogDescription className="sr-only">세탁물 촬영 및 저장</DialogDescription>
        <p className="px-4 py-1.5 bg-white/5 text-xs" data-testid="capture-kind-status">{target.kind === "comparison" ? "완성·세탁 후 사진 → 세탁전후사진 폴더" : "접수·세탁 전 사진 → 고객세탁사진 폴더"} · 3/C/F7/F9 촬영 · 1/A/F6 확대 · 2/B/F8 다음 품목 · 기본키 우선</p>
        <CaptureInputSignal open={open} />
        <div className="flex items-center gap-3 px-4 h-12 border-b border-white/10 text-[12.5px]">
          <span className="num text-[hsl(var(--brass))]">{order.number}</span>
          <span>{order.customerName}</span>
          <span className="opacity-40">|</span>
          <span className="font-semibold">{item?.name ?? "품목 없음"}</span>
          <span className={targetReady ? "opacity-70" : "text-[hsl(var(--brass))]"}>{target.material || "소재 미선택"} · {target.color || "색상 미선택"}</span>
          <span className="num opacity-60">품목 {idx + 1}/{order.items.length}</span>
          <span className="ml-auto opacity-70">기본 촬영키 <kbd className="num px-1.5 py-0.5 rounded bg-white/10">F7 / F9</kbd> · {storage.data?.ready ? "로컬 자동 저장" : "로컬 저장 미연결"}</span>
          <CaptureTroubleshooting />
          <button onClick={closeStudio} aria-label="촬영창 닫기" className="k99-studio-close p-1.5 rounded hover:bg-white/10" data-testid="button-close-studio"><X className="w-[18px] h-[18px]" /></button>
        </div>
        <details className="k99-studio-connection">
          <summary className="flex min-w-0 items-center gap-3">
            <span className="shrink-0">장치·저장 안내 펼치기</span>
            <span className="min-w-0 truncate font-semibold" data-testid="capture-save-location"
              title={target.kind === "comparison" ? storage.data?.comparisonPath : storage.data?.intakePath}>
              사진 저장 장소: {(target.kind === "comparison" ? storage.data?.comparisonPath : storage.data?.intakePath) || "경로 확인 중"}
              {!storage.data?.ready && " · 매장 PC 연결 미확인"}
            </span>
          </summary>
          <div className="k99-studio-connection-details">
            <div role="status" data-testid="studio-storage-status" className="px-3 py-2 text-[12px] bg-amber-100/10">
              {storage.isError ? "사진 저장 상태 확인 실패 · 서버 연결을 확인하세요. 저장하지 않습니다." : koreanSystemMessage(storage.data?.message ?? "사진 자동 저장 경로 확인 중", "사진 저장 상태를 확인해 주세요.")}
            </div>
            <div role="status" data-testid="studio-iriun-status" className="px-3 py-2 text-[11px] bg-white/5 space-y-1">
              <p>{koreanSystemMessage(iriunStatus?.message ?? "Iriun PC 프로그램 실행 상태 확인 중", "촬영 장치 실행 상태를 확인해 주세요.")}</p>
              {cameraInfo && <p className={cameraInfo.iriun ? "text-emerald-200" : "text-amber-200"}>현재 영상 장치: {cameraInfo.label}{!cameraInfo.iriun && " · Iriun이 선택되지 않았습니다. 현재 기본 카메라 영상을 사용합니다."}</p>}
            </div>
          </div>
        </details>
        {notice && (!notice.itemId || notice.itemId === target.itemId) && <div role="alert" data-testid="studio-capture-notice" className="px-4 py-2 border-2 border-amber-300 bg-amber-100 text-amber-950 flex items-start justify-between gap-3">
          <div><strong>{koreanSystemMessage(notice.title, "촬영 상태를 확인해 주세요.")}</strong>{notice.description && <p>{koreanSystemMessage(notice.description)}</p>}</div>
          <button type="button" className="shrink-0 underline" onClick={() => setNotice(null)}>안내 닫기</button>
        </div>}
        <div className="k99-studio-main flex-1 min-h-0">
          <div className="k99-studio-work" data-testid="studio-work">
          <div className="k99-studio-preview relative overflow-hidden bg-black/60 flex items-center justify-center" data-testid="studio-preview">
            <video ref={videoRef} onLoadedData={() => { logCaptureTiming("창 표시 → 첫 프레임", openedAt.current); setFrameReady(true); }} playsInline muted className={`w-full h-full object-contain max-w-full max-h-full transition-transform duration-200 ${camState === "live" ? "opacity-100" : "opacity-0 pointer-events-none absolute inset-0"}`} style={{ transform: `scale(${zoom})` }} />
            {camState === "starting" && <div className="flex items-center gap-2 opacity-70 text-[13px]"><Loader2 className="w-4 h-4 animate-spin" />카메라 연결 중</div>}
            {slow && waiting && <p role="alert" data-testid="capture-slow-notice" className="absolute bottom-3 inset-x-3 rounded bg-amber-100 text-amber-950 px-3 py-2 text-[13px] text-center">카메라 영상이 10초 넘게 나오지 않습니다. 휴대폰과 PC의 Iriun 연결을 확인하고 ‘카메라 재연결’을 눌러 주세요.</p>}
            {camState === "unavailable" && (
              <div className="max-w-md text-center px-6">
                <CameraOff className="w-10 h-10 mx-auto opacity-60" />
                <p className="mt-3 font-semibold">카메라를 사용할 수 없습니다</p>
                <p className="text-[12.5px] opacity-70 mt-1">{camError}</p>
                <p className="text-[12px] opacity-60 mt-3">{storage.data?.ready ? "대신 사진 파일을 올리거나, QR로 휴대폰을 연결해 촬영할 수 있습니다." : "사진 자동 저장은 매장 Windows PC에서 로컬 백엔드를 실행한 뒤 사용할 수 있습니다."}</p>
                <button disabled={!storage.data?.ready || storage.isError} onClick={() => fileRef.current?.click()} className="mt-4 h-9 px-4 rounded-md bg-[hsl(var(--brass))] text-[hsl(222_34%_12%)] text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-40" data-testid="button-upload-fallback"><Upload className="w-[18px] h-[18px]" />사진 업로드</button>
              </div>
            )}
            {flash > 0 && <div key={flash} className="absolute inset-0 bg-white pointer-events-none shutter-flash" />}
            {save.isPending && <div className="absolute top-3 left-3 text-[12px] bg-black/60 px-2 py-1 rounded inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" />저장 중</div>}
          </div>
          <div className="k99-studio-bottom" data-testid="studio-progress">
            <section className="k99-studio-items" data-testid="studio-item-picker">
              <h3 className="font-semibold mb-2">품목 선택 · {item?.name}</h3>
              <div className="k99-studio-item-list">
                {order.items.map((it) => (
                  <button key={it.id} onClick={() => { cancelAutoShot(); goItem(it.id); }} title={it.name} aria-pressed={it.id === target.itemId}
                    className={`text-left px-2.5 py-1.5 rounded text-[12.5px] flex justify-between gap-2 transition-colors ${it.id === target.itemId ? "bg-white/12 ring-1 ring-[hsl(var(--brass))]" : "hover:bg-white/5"}`}>
                    <span className="truncate">{it.name}</span>
                    <span className="num opacity-60">{allPhotos.filter((p) => p.itemId === it.id).length}</span>
                  </button>
                ))}
              </div>
            </section>
            <div className="k99-studio-controls flex items-center gap-2" data-kind={target.kind ?? "intake"} data-testid="studio-controls">
              <button className="p-2 rounded-full hover:bg-white/10 disabled:opacity-30" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, +(z - zoomStep).toFixed(2)))} data-testid="button-zoom-out"><ZoomOut className="w-[18px] h-[18px]" /></button>
              <span className="num text-[12px] w-12 text-center">{zoom.toFixed(2)}x</span>
              <button className="p-2 rounded-full hover:bg-white/10 disabled:opacity-30" disabled={zoom >= 4} onClick={zoomIn} data-testid="button-zoom-in"><ZoomIn className="w-[18px] h-[18px]" /></button>
              <button onClick={manualShoot} disabled={camState !== "live" || save.isPending} data-testid="button-shoot" aria-label="사진 촬영 · 기본 F7 / F9"
                className="mx-2 w-14 h-14 rounded-full bg-[hsl(40_30%_96%)] ring-4 ring-white/25 text-[hsl(222_34%_14%)] grid place-items-center active:scale-90 transition-transform disabled:opacity-40"><Camera className="w-[18px] h-[18px]" /><span className="text-[12px] leading-none">촬영</span></button>
              <button className="k99-studio-next inline-flex items-center justify-center gap-2 rounded-lg border-2 border-white/40 px-3 py-3 text-xl font-bold hover:bg-white/10" onClick={() => { cancelAutoShot(); next(); }} data-testid="button-next-item"><SkipForward aria-hidden="true" className="h-8 w-8 shrink-0" />다음 품목</button>
              {open && onComplete && initial.kind !== "comparison" && <CaptureCompletionControl order={order}
                canFinish={() => queued.current === 0 && readingFiles.current === 0}
                setFinishing={value => { finishing.current = value; }} onComplete={onComplete} />}
            </div>
          </div>
            <section className="k99-studio-photos" data-testid="studio-photos">
              <div className="k99-studio-photo-actions">
                <h3 className="font-semibold">촬영 사진 <span className="num">{photos.length}</span>장</h3>
                <div className="flex flex-wrap gap-2">
                  <button disabled={!storage.data?.ready || storage.isError || save.isPending} onClick={() => fileRef.current?.click()} className="rounded-md border border-white/15 hover:bg-white/5 text-[11.5px] inline-flex items-center justify-center gap-1 disabled:opacity-40" data-testid="button-upload"><Upload className="w-[18px] h-[18px]" />사진 업로드</button>
                  <button onClick={connectPhone} disabled={mobile.isPending || !storage.data?.ready || storage.isError} className="rounded-md border border-white/15 hover:bg-white/5 text-[11.5px] inline-flex items-center justify-center gap-1 disabled:opacity-40" data-testid="button-qr"><QrCode className="w-[18px] h-[18px]" />휴대폰 QR</button>
                  <button onClick={() => {
                    // 사람이 다시 연결하면 대기 중이던 자동 촬영은 취소해 예상 밖 저장을 막는다.
                    cancelAutoShot();
                    if (camState === "starting") skipIriunWait.current = true;
                    setRetry((r) => r + 1);
                  }} className="rounded-md border border-white/15 hover:bg-white/5 text-[12px]" data-testid="button-camera-on">{camState === "unavailable" ? "카메라 다시 켜기" : "카메라 재연결"}</button>
                </div>
              </div>
              {photos.length === 0 ? (
                <div className="k99-studio-photos-empty rounded border border-dashed border-white/15 grid place-items-center text-[12px] opacity-50">아직 저장된 사진이 없습니다</div>
              ) : (
                <div className="k99-studio-photo-list">
                  {photos.map((p) => (
                    <a key={p.id} href={photoSrc(p.url)} target="_blank" rel="noreferrer" className="relative aspect-square rounded overflow-hidden border border-white/10 group" title={`${p.archivePath} · ${fmtDate(p.createdAt)}`}>
                      <img src={photoSrc(p.url)} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                      <Check className="absolute right-1 bottom-1 w-3.5 h-3.5 text-[hsl(160_50%_60%)]" />
                    </a>
                  ))}
                </div>
              )}
            </section>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
          </div>
          <aside className="k99-studio-classification" data-testid="studio-classification">
            <h3 className="font-semibold">분류 · 태그</h3>
            <div className="rounded-md bg-[hsl(42_33%_98%)] text-[hsl(222_32%_15%)] p-3 rise" data-testid="panel-pick-material">
              <p className="text-[12px] font-semibold mb-2">소재·색상 (선택)</p>
              <MaterialColorPicker material={target.material} color={target.color} onMaterial={(m) => changeMetadata({ material: m === targetRef.current.material ? "" : m })} onColor={(c) => changeMetadata({ color: c === targetRef.current.color ? "" : c })} />
            </div>
            <AutoTagHistory orderId={order.id} itemId={target.itemId} open={open} />
            <TagRecoveryButton orderId={order.id} className="rounded-md border-2 border-white/40 px-3 py-3 text-[14px] hover:bg-white/10"
              onOpenChange={next => { if (next) cancelAutoShot(); setRecoveryOpen(next); }} />
            {qr && (
              <div className="rounded-md bg-[hsl(42_33%_98%)] text-[hsl(222_32%_15%)] p-3 text-center rise">
                <img src={qr.img} alt="휴대폰 연결 QR" className="mx-auto w-32 h-32" data-testid="img-qr" />
                <p className="text-[11.5px] mt-1 font-semibold">QR 대상: {qr.label}</p>
                <p className="text-[11px] mt-0.5">품목·소재·색상 변경 시 QR을 다시 연결하세요.</p>
                <details className="mt-2">
                  <summary>연결 주소·만료</summary>
                  <p className="text-[10.5px] text-muted-foreground mt-1 break-all num">{qr.url}</p>
                  <p className="text-[10.5px] text-muted-foreground">만료 {fmtDate(qr.expiresAt)}</p>
                </details>
              </div>
            )}
            <MobileQrDoctorSidecar failureSeq={qrFailedSeq} orderId={order.id} kind={target.kind ?? "intake"} onRecovered={connectPhone} />
            <p className="text-[10.5px] opacity-50 mt-auto leading-relaxed">{storage.data?.ready && !storage.isError
              ? "촬영 사진은 설정 경로에 자동 저장됩니다."
              : "로컬 저장 미연결 · 매장 PC의 저장 경로를 확인하세요. 대체 저장은 하지 않습니다."}</p>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}

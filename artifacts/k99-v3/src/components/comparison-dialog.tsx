import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Camera, Circle, Columns2, FolderInput, Images, Maximize2, Minus, Plus,
  RefreshCw, Save, Square, Trash2, Type, Undo2,
} from "lucide-react";
import {
  getGetCaptureStorageQueryKey, getGetComparisonSourcesQueryKey, useGetCaptureStorage, useGetComparisonSources,
  useImportComparisonSources, useSaveComparison,
  type ComparisonMark, type ComparisonMarkColor, type ComparisonMarkKind, type ManagedPhoto, type Order, type Photo,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { useToast } from "@/hooks/use-toast";
import { errMsg, fmtPhone } from "@/lib/k99";
import { openCustomerComparison } from "@/lib/customer-display";
import { photoSrc } from "@/components/photo-manager";
import { MessageActions } from "@/components/message-actions";
import { CaptureSetupDialog, CaptureStudio, type CaptureTarget } from "@/components/capture";
import { ComparisonEditorStage } from "@/components/comparison-editor-stage";
import {
  BLACK, BLUE, CH, CW, DEFAULT_PHOTO_TRANSFORM, DEFAULT_TEXT_FONT_SIZE, EDITOR_AFTER_BOX,
  MAX_MARKS, MAX_TEXT_FONT_SIZE, MIN_TEXT_FONT_SIZE, RED, TEXT_FONT_OPTIONS, TEXT_FONT_STEP,
  clampMark, clampPhotoTransform, clampTextFontSize, exportComparisonEditorPng, loadImage, textFontCss,
  type ComparisonLayout, type PhotoTransform, type TextColorSpan, type TextFontFamily, type TextSizeSpan,
} from "@/lib/comparison-editor-render";

type ImgState = { id: string; img: HTMLImageElement | null; error: boolean };
const sig = (o: unknown) => JSON.stringify(o);
const newId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

function useSourceImage(p: ManagedPhoto | undefined): ImgState | null {
  const [s, setS] = useState<ImgState | null>(null);
  useEffect(() => {
    if (!p) { setS(null); return; }
    let live = true; setS({ id: p.id, img: null, error: false });
    loadImage(photoSrc(p.url)).then(img => live && setS({ id: p.id, img, error: false }), () => live && setS({ id: p.id, img: null, error: true }));
    return () => { live = false; };
  }, [p?.id, p?.url]);
  return s && p && s.id === p.id ? s : null;
}

const defaultMessage = (o: Order, item: string, store: string) =>
  `${o.customerName} 고객님, 안녕하세요. ${store}입니다.\n맡겨 주신 ${item || "세탁물"} 세탁을 마쳤습니다.\n왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.\n궁금하신 점은 언제든 편하게 연락 주세요. 감사합니다.`;

const luxuryPaddingTemplate = (o: Order, store: string) =>
  `${o.customerName} 고객님, 안녕하세요. ${store}입니다.\n[명품 패딩 세탁비 책정 관련 안내]\n명품 패딩은 원단·충전재·부자재 보호를 위해 전용 공정이 적용되며, 기본 세탁비와 함께 구입 가격 100만 원 이상 품목의 경우 신고가격 관리비가 안내 기준에 따라 책정됩니다.\n세탁 전후 상태를 사진으로 확인해 보시고 궁금하신 점은 편하게 말씀해 주세요. 감사합니다.`;

export function ComparisonDialog({ order: orderProp, onClose }: { order: Order; onClose: () => void }) {
  const ws = useWorkspace();
  const order = ws.data?.orders.find(o => o.id === orderProp.id) ?? orderProp;
  const settings = ws.data?.settings;
  const store = settings?.storeName?.trim() || "K99 과천";
  const { toast } = useToast();
  const qc = useQueryClient();
  const refresh = useRefresh();
  const srcKey = getGetComparisonSourcesQueryKey(order.id);
  const sources = useGetComparisonSources(order.id, { query: { queryKey: srcKey, staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 5000 } });
  const storage = useGetCaptureStorage({ query: { queryKey: getGetCaptureStorageQueryKey(), staleTime: 0, refetchInterval: 15000 } });
  const importer = useImportComparisonSources();
  const saver = useSaveComparison();

  const [beforeId, setBeforeId] = useState("");
  const [afterId, setAfterId] = useState("");
  const [itemId, setItemId] = useState(order.items[0]?.id ?? "");
  /** 세탁 전/후 단일 활성 슬롯 (썸네일·캔버스·파일 불러오기 통합) */
  const [activeSlot, setActiveSlot] = useState<"before" | "after">("after");
  const [marks, setMarks] = useState<ComparisonMark[]>([]);
  const [message, setMessage] = useState(() => defaultMessage(order, order.items[0]?.name ?? "", "K99 과천"));
  const [history, setHistory] = useState<ComparisonMark[][]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [color, setColor] = useState<ComparisonMarkColor>(RED);
  const [overflow, setOverflow] = useState<string[]>([]);
  const [baseline, setBaseline] = useState("");
  const [saved, setSaved] = useState<{ photo: Photo; sig: string } | null>(null);
  const [saveError, setSaveError] = useState("");
  const [setup, setSetup] = useState(false);
  const [studio, setStudio] = useState<CaptureTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [syncingFolder, setSyncingFolder] = useState(false);
  const autoSyncedRef = useRef(false);
  const preCaptureIdsRef = useRef<Set<string>>(new Set());
  const [recentCapturedIds, setRecentCapturedIds] = useState<string[]>([]);
  const [allBefore, setAllBefore] = useState(false);
  const [allAfter, setAllAfter] = useState(false);
  const [localPhotos, setLocalPhotos] = useState<ManagedPhoto[]>([]);
  const localUrls = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const markTextRef = useRef<HTMLTextAreaElement>(null);
  const [layout, setLayout] = useState<ComparisonLayout>("split");
  const [splitRatio, setSplitRatio] = useState<number | undefined>();
  const [beforeTransform, setBeforeTransform] = useState<PhotoTransform>(DEFAULT_PHOTO_TRANSFORM);
  const [afterTransform, setAfterTransform] = useState<PhotoTransform>(DEFAULT_PHOTO_TRANSFORM);
  const [fontFamily, setFontFamily] = useState<TextFontFamily>("gothic");
  const [markFonts, setMarkFonts] = useState<Record<string, TextFontFamily>>({});
  const [markColorSpans, setMarkColorSpans] = useState<Record<string, TextColorSpan[]>>({});
  const [markSizeSpans, setMarkSizeSpans] = useState<Record<string, TextSizeSpan[]>>({});
  const [textSelection, setTextSelection] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  useEffect(() => { setTextSelection({ start: 0, end: 0 }); }, [selId]);
  const [showBeforeBadge, setShowBeforeBadge] = useState(true);
  const [showAfterBadge, setShowAfterBadge] = useState(true);
  const [defaultFontSize, setDefaultFontSize] = useState<number>(DEFAULT_TEXT_FONT_SIZE);
  const [draftMarkText, setDraftMarkText] = useState("");

  useEffect(() => () => { localUrls.current.forEach(url => URL.revokeObjectURL(url)); }, []);
  const pending = useRef<{ sig: string; requestId: string; dataUrl: string } | null>(null);

  // 로컬 저장소 준비 시 01_고객세탁사진·02_세탁전후사진 폴더를 1회 자동 동기화한다(원본 변경 없음).
  const syncLocalFolder = useCallback(async (silent: boolean) => {
    if (!storage.data?.ready || syncingFolder) return;
    setSyncingFolder(true);
    try {
      const next = await importer.mutateAsync({ id: order.id });
      qc.setQueryData(srcKey, next);
      setBeforeId(cur => {
        if (cur) return cur;
        const candidates = next.filter(p => !p.comparisonDraft && p.kind !== "comparison" && !p.quarantinedAt);
        const picked = candidates.find(p => p.orderId === order.id) ?? candidates[0];
        return picked && picked.id !== afterId ? picked.id : cur;
      });
      if (!silent) toast({ title: "고객 사진 폴더를 동기화했습니다", description: `총 ${next.length}장의 원본 사진을 확인했습니다.` });
    } catch (e) {
      if (!silent) toast({ variant: "destructive", title: "폴더 동기화에 실패했습니다", description: errMsg(e) });
    } finally {
      setSyncingFolder(false);
    }
  }, [afterId, importer, order.id, qc, srcKey, storage.data?.ready, syncingFolder, toast]);

  useEffect(() => {
    if (!storage.data?.ready || autoSyncedRef.current) return;
    autoSyncedRef.current = true;
    void syncLocalFolder(true);
  }, [storage.data?.ready, syncLocalFolder]);

  const list = [...(sources.data ?? []), ...localPhotos];
  const pool = list.filter(p => !p.comparisonDraft);
  const beforeList = allBefore ? pool : pool.filter(p => p.kind !== "comparison");
  const afterList = allAfter ? pool : pool.filter(p => p.kind === "comparison");
  const before = list.find(p => p.id === beforeId);
  const after = list.find(p => p.id === afterId);
  const bImg = useSourceImage(before), aImg = useSourceImage(after);
  const reopenable = useMemo(() => order.photos.filter(p => p.comparisonDraft && !p.quarantinedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [order.photos]);
  const itemName = order.items.find(i => i.id === itemId)?.name ?? "";

  // 첫 진입 시 기본 선택 (1회)
  const inited = useRef(false);
  useEffect(() => {
    if (inited.current || !sources.data) return;
    inited.current = true;
    const b = beforeList.find(p => p.orderId === order.id) ?? beforeList[0];
    const a = afterList.find(p => p.orderId === order.id) ?? afterList[0];
    if (b) setBeforeId(b.id); if (a && a.id !== b?.id) setAfterId(a.id);
    const valid = (id?: string) => !!id && order.items.some(i => i.id === id);
    const item = valid(a?.itemId) ? a!.itemId : valid(itemId) ? itemId : order.items[0]?.id ?? "";
    const name = order.items.find(i => i.id === item)?.name ?? "";
    const caption = b && (!a || a.id === b.id) ? "세탁 전 사진입니다. 표시한 부분을 중심으로 확인해 주세요."
      : !b && a ? "세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요."
      : "왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.";
    const msg = defaultMessage(order, name, store).replace("왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.", caption);
    setItemId(item); setMessage(msg);
    setBaseline(sig({ b: b?.id ?? "", a: a && a.id !== b?.id ? a.id : "", m: [], msg, i: item, layout: "split", splitRatio: undefined, bt: DEFAULT_PHOTO_TRANSFORM, at: DEFAULT_PHOTO_TRANSFORM }));
  }, [sources.data]);

  const current = { b: beforeId, a: afterId, m: marks, msg: message, i: itemId, layout, splitRatio, bt: beforeTransform, at: afterTransform, sb: showBeforeBadge, sa: showAfterBadge, f: fontFamily, mf: markFonts, mc: markColorSpans, ms: markSizeSpans };
  const curSig = sig(current);
  const initialSig = useRef(curSig);
  const dirty = curSig !== (baseline || initialSig.current);
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);
  const curSigRef = useRef(curSig); curSigRef.current = curSig;
  const savedFresh = !!saved && saved.sig === curSig;

  const header = `${store} · ${order.customerName} 고객님`;
  const input = useMemo(() => ({
    before: bImg?.img ?? null,
    after: aImg?.img ?? null,
    marks,
    header,
    layout,
    splitRatio,
    beforeTransform,
    afterTransform,
    fontFamily,
    markFonts,
    markColorSpans,
    markSizeSpans,
    showBeforeBadge,
    showAfterBadge,
  }), [bImg, aImg, marks, header, layout, splitRatio, beforeTransform, afterTransform, fontFamily, markFonts, markColorSpans, markSizeSpans, showBeforeBadge, showAfterBadge]);

  const photoCaption = layout === "before" || (before && !after) ? "세탁 전 사진입니다. 표시한 부분을 중심으로 확인해 주세요."
    : layout === "after" || (after && !before) ? "세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요."
    : "왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.";
  useEffect(() => {
    const captions = ["왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.",
      "세탁 전 사진입니다. 표시한 부분을 중심으로 확인해 주세요.", "세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요."];
    setMessage(msg => msg.split("\n").map(line => captions.includes(line) ? photoCaption : line).join("\n"));
  }, [photoCaption]);

  const handleStageTransform = useCallback((side: "before" | "after", next: PhotoTransform) => {
    if (side === "before") setBeforeTransform(clampPhotoTransform(next));
    else setAfterTransform(clampPhotoTransform(next));
  }, []);

  const resetDefaultLayout = () => {
    setLayout("split");
    setSplitRatio(undefined);
    setBeforeTransform(DEFAULT_PHOTO_TRANSFORM);
    setAfterTransform(DEFAULT_PHOTO_TRANSFORM);
  };

  const sel = marks.find(m => m.id === selId) ?? null;
  const pushHist = useCallback(() => setHistory(h => [...h.slice(-49), marks]), [marks]);
  const patchSel = (p: Partial<ComparisonMark>, record = false) => {
    if (!sel) return;
    if (record) pushHist();
    setMarks(ms => ms.map(m => m.id === sel.id ? clampMark({ ...m, ...p }) : m));
  };

  const addShape = (kind: Exclude<ComparisonMarkKind, "text">) => {
    if (marks.length >= MAX_MARKS) { toast({ title: `표시는 최대 ${MAX_MARKS}개까지입니다` }); return; }
    const ax = (EDITOR_AFTER_BOX.x + EDITOR_AFTER_BOX.w / 2) / CW;
    const ay = (EDITOR_AFTER_BOX.y + EDITOR_AFTER_BOX.h / 2) / CH;
    const m: ComparisonMark = { id: newId(), kind, color: sel?.color ?? color, text: "", fontSize: DEFAULT_TEXT_FONT_SIZE, x: ax - 0.08, y: ay - 0.1, w: 0.16, h: 0.2 };
    pushHist(); setMarks(ms => [...ms, clampMark(m)]); setSelId(m.id);
  };

  const addText = (initialText?: string) => {
    if (marks.length >= MAX_MARKS) { toast({ title: `표시는 최대 ${MAX_MARKS}개까지입니다` }); return; }
    const content = (initialText ?? draftMarkText).trim() || "얼룩 제거 완료";
    const id = newId();
    const m: ComparisonMark = {
      id,
      kind: "text",
      color: sel?.color ?? color,
      text: content,
      fontSize: defaultFontSize,
      x: 0.25,
      y: 0.42,
      w: 0.5,
      h: 0.14,
    };
    pushHist();
    setMarks(ms => [...ms, clampMark(m)]);
    setMarkFonts(prev => ({ ...prev, [id]: fontFamily }));
    setSelId(m.id);
    setDraftMarkText("");
    requestAnimationFrame(() => markTextRef.current?.focus());
  };

  const applyFontFamily = (next: TextFontFamily) => {
    setFontFamily(next);
    if (sel?.kind === "text") {
      setMarkFonts(prev => ({ ...prev, [sel.id]: next }));
    }
  };

  /** 선택된 텍스트 구간이 있으면 해당 문구만 무음 즉시 부분 색상 적용, 없으면 마크 전체 색상 적용 */
  const applyColor = (nextColor: ComparisonMarkColor) => {
    setColor(nextColor);
    if (!sel) return;
    if (sel.kind === "text" && markTextRef.current) {
      const start = markTextRef.current.selectionStart ?? 0;
      const end = markTextRef.current.selectionEnd ?? 0;
      if (end > start) {
        setMarkColorSpans(prev => ({
          ...prev,
          [sel.id]: [...(prev[sel.id] ?? []), { start, end, color: nextColor }],
        }));
        return;
      }
    }
    patchSel({ color: nextColor }, true);
  };

  const getSelectionFontSize = (mark: ComparisonMark, start: number) => {
    const spans = markSizeSpans[mark.id] ?? [];
    let size = clampTextFontSize(mark.fontSize);
    for (const sp of spans) {
      if (start >= sp.start && start < sp.end) size = clampTextFontSize(sp.fontSize);
    }
    return size;
  };

  /** 선택된 구간이 있으면 해당 글자(run/span)만 개별 크기 조절, 미선택 시 텍스트 상자 기본 크기 조절 */
  const stepFontSize = (delta: number) => {
    if (sel && sel.kind === "text") {
      const el = markTextRef.current;
      const start = el?.selectionStart ?? textSelection.start;
      const end = el?.selectionEnd ?? textSelection.end;
      if (end > start && end <= sel.text.length) {
        const baseSize = getSelectionFontSize(sel, start);
        const nextSize = clampTextFontSize(baseSize + delta);
        if (nextSize === baseSize) return;
        setMarkSizeSpans(prev => ({
          ...prev,
          [sel.id]: [...(prev[sel.id] ?? []), { start, end, fontSize: nextSize }],
        }));
        return;
      }
      const nextSize = clampTextFontSize(sel.fontSize + delta);
      if (nextSize === sel.fontSize) return;
      setDefaultFontSize(nextSize);
      patchSel({ fontSize: nextSize }, true);
      return;
    }
    setDefaultFontSize(prev => clampTextFontSize(prev + delta));
  };

  const remove = () => { if (!sel) return; pushHist(); setMarks(ms => ms.filter(m => m.id !== sel.id)); setSelId(null); };
  const undo = () => { const last = history[history.length - 1]; if (!last) return; setHistory(h => h.slice(0, -1)); setMarks(last); if (!last.some(m => m.id === selId)) setSelId(null); };

  const reopen = (p: Photo) => {
    const d = p.comparisonDraft!;
    if (savingRef.current) return;
    if (dirty && !window.confirm("저장하지 않은 수정이 있습니다. 버리고 저장된 결과를 불러올까요?")) return;
    const s = { b: d.beforePhotoId, a: d.afterPhotoId, m: d.marks, msg: d.message.split("\n").filter(line => line.trim() !== `접수번호 ${order.number}`).join("\n"), i: p.itemId, layout: d.layout ?? "split" as ComparisonLayout, splitRatio: d.splitRatio, bt: DEFAULT_PHOTO_TRANSFORM, at: DEFAULT_PHOTO_TRANSFORM };
    setBeforeId(s.b); setAfterId(s.a); setMarks(s.m); setMessage(s.msg); setItemId(s.i); setHistory([]); setSelId(null);
    setLayout(s.layout); setSplitRatio(s.splitRatio); setBeforeTransform(DEFAULT_PHOTO_TRANSFORM); setAfterTransform(DEFAULT_PHOTO_TRANSFORM);
    setBaseline(sig(s)); setSaved(null); pending.current = null;
    toast({ title: "저장된 비교 결과를 불러왔습니다", description: "번호 없는 새 비교 사진으로 저장한 뒤 발송해 주세요. 기존 결과는 보존됩니다." });
    if ([s.b, s.a].some(id => id.startsWith("local:") && !localPhotos.some(lp => lp.id === id)))
      toast({ title: "폴더에서 선택한 원본을 다시 불러와 주세요", description: "원본 파일을 보관하거나 변경하지 않으므로 다시 편집하려면 사진을 선택해 주세요." });
  };

  // 안내 배너용 사유 (저장 버튼 자체는 saving 외에는 과도하게 잠그지 않는다)
  const lock = (() => {
    if (storage.isError) return "저장 상태를 확인하지 못했습니다. 서버 연결을 확인해 주세요.";
    if (storage.data && !storage.data.ready) {
      return storage.data.state === "path-unavailable"
        ? `${storage.data.message} D드라이브가 없는 PC는 매장 맞춤 설정에서 C:\\K99과천매장 경로로 변경해 주세요.`
        : `${storage.data.message} 매장 Windows PC에서 D드라이브가 없으면 매장 맞춤 설정의 C:\\K99과천매장 경로를 확인해 주세요.`;
    }
    if (sources.isError) return "원본 사진 목록을 불러오지 못했습니다.";
    if ((beforeId && !before) || (afterId && !after)) return "폴더에서 선택한 원본을 다시 불러오거나 해당 사진 선택을 해제해 주세요.";
    if (before && after && before.id === after.id) return "같은 사진을 전후에 함께 쓸 수 없습니다.";
    if (before?.quarantinedAt || after?.quarantinedAt) return "격리된 사진이 선택되어 있습니다. 다른 사진을 선택해 주세요.";
    if (bImg?.error || aImg?.error) return "선택한 원본 사진 파일을 찾지 못했습니다. 01 새로고침 또는 파일 불러오기로 확인해 주세요.";
    if (overflow.length) return "일부 글자가 상자를 넘겼습니다. 상자를 드래그해 키우거나 글자 크기를 줄여 주세요(저장은 가능).";
    return "";
  })();

  const downloadAndCopyFallback = async (dataUrl: string) => {
    const safeName = (order.customerName || "고객").normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "") || "고객";
    const phoneSuffix = (order.customerPhone || "").replace(/\D/g, "").slice(-4) || "0000";
    const orderDate = new Date(order.createdAt);
    const kstDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" })
      .format(Number.isNaN(orderDate.getTime()) ? new Date() : orderDate)
      .replace(/-/g, "");
    const kstTime = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Seoul",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date()).replace(/:/g, "");
    const filename = `${kstDay}_${safeName}_${phoneSuffix}_세탁전후_${kstTime}.png`;
    let downloaded = false;
    try {
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      downloaded = true;
    } catch { /* 다운로드 불가 환경 무시 */ }
    let copied = false;
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        copied = true;
      }
    } catch { /* 클립보드 권한 미허용 시 무시 */ }
    return { filename, downloaded, copied };
  };

  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true; setSaving(true);
    setSaveError("");
    const snap = curSig;
    const effectiveItemId = order.items.some(i => i.id === itemId) ? itemId : (order.items[0]?.id ?? itemId);
    const cleanMarks = marks
      .filter(m => m.kind !== "text" || m.text.trim().length > 0)
      .map(m => ({ ...m, text: m.kind === "text" ? m.text.slice(0, 300) : "" }));
    const draft = {
      beforePhotoId: beforeId,
      afterPhotoId: afterId,
      layout: (layout === "before" && !before) || (layout === "after" && !after) ? "split" : layout,
      splitRatio,
      marks: cleanMarks,
      message: (message.trim() ? message : defaultMessage(order, itemName, store)).slice(0, 3000),
    };
    let generatedDataUrl = "";
    try {
      const renderInput = { ...input, marks: cleanMarks };
      // 저장·복사 이미지에는 파란색 중앙 분할선·선택 사각형·핸들이 포함되지 않은 순수 캔버스 PNG를 생성한다.
      generatedDataUrl = await exportComparisonEditorPng(renderInput);
      // 재저장 시 409 충돌을 피하기 위해 매 저장 요청마다 고유 requestId를 발급한다.
      const requestId = newId();
      pending.current = { sig: snap, requestId, dataUrl: generatedDataUrl };

      // 비-Windows/웹 미리보기 환경(로컬 저장소 미준비)은 즉시 브라우저 PNG 다운로드·클립보드 복사 폴백 수행
      if (storage.data && !storage.data.ready) {
        const fb = await downloadAndCopyFallback(generatedDataUrl);
        pending.current = null;
        setBaseline(snap);
        toast({
          title: fb.copied ? "PNG 다운로드 및 클립보드 복사를 완료했습니다" : "PNG 파일을 브라우저로 다운로드했습니다",
          description: `${fb.filename} (웹 미리보기 환경 폴백 저장)`,
        });
        return;
      }

      const photo = await saver.mutateAsync({ id: order.id, data: { requestId, itemId: effectiveItemId, dataUrl: generatedDataUrl, draft } });
      pending.current = null;
      setSaved({ photo, sig: snap }); setBaseline(snap);
      const isTextOnly = !before && !after;
      toast({
        title: isTextOnly ? "고객 안내 이미지와 문구를 저장했습니다" : "비교 사진을 새 파일로 저장했습니다",
        description: photo.archivePath,
      });
      try { await Promise.all([refresh(), qc.invalidateQueries({ queryKey: srcKey })]); }
      catch { toast({ title: "저장은 완료되었습니다", description: "목록 새로 고침만 실패했습니다. 잠시 후 목록을 확인해 주세요." }); }
    } catch (e) {
      if (generatedDataUrl) {
        const fb = await downloadAndCopyFallback(generatedDataUrl);
        pending.current = null;
        if (fb.downloaded || fb.copied) {
          toast({
            title: fb.copied ? "로컬 저장 대신 PNG 다운로드·클립보드 복사를 완료했습니다" : "로컬 저장 대신 PNG 파일을 다운로드했습니다",
            description: `${fb.filename} (${errMsg(e)})`,
          });
          return;
        }
      }
      const friendly = `${errMsg(e)} 같은 내용으로 다시 저장하면 중복 없이 재시도합니다.`;
      setSaveError(friendly);
      toast({ variant: "destructive", title: "전후 사진 저장 실패", description: friendly });
    } finally { savingRef.current = false; setSaving(false); }
  };

  const doImport = () => fileInput.current?.click();
  const loadFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const added: ManagedPhoto[] = [];
    for (const file of Array.from(files).slice(0, 30)) {
      if (!/\.(png|jpe?g|webp)$/i.test(file.name) || !["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 20 * 1024 * 1024) {
        toast({ variant: "destructive", title: "사진을 불러오지 못했습니다", description: `${file.name}: 20MB 이하의 PNG·JPG·WEBP 사진을 선택해 주세요.` }); continue;
      }
      const url = URL.createObjectURL(file); localUrls.current.push(url);
      added.push({ id: `local:${newId()}`, itemId, url, archivePath: "", createdAt: new Date().toISOString(),
        kind: activeSlot === "before" ? "intake" : "comparison", orderId: order.id, orderNumber: order.number, customerName: order.customerName, itemName: file.name });
    }
    setLocalPhotos(p => [...p, ...added]);
    if (added[0]) {
      if (activeSlot === "before") setBeforeId(added[0].id); else setAfterId(added[0].id);
      if ((layout === "before" && activeSlot === "after") || (layout === "after" && activeSlot === "before")) setLayout("split");
      toast({ title: `${activeSlot === "before" ? "세탁 전" : "세탁 후"} 사진을 불러왔습니다`, description: `${added.length}장 · 원본은 읽기만 합니다.` });
    }
  };

  const savedRef = useRef(saved); savedRef.current = saved;
  const inputRef = useRef(input); inputRef.current = input;
  const savedImage = useCallback(async () => {
    const s = savedRef.current;
    if (s && s.sig === curSigRef.current) {
      const res = await fetch(photoSrc(`/api/photos/${s.photo.id}`), { credentials: "include" });
      if (res.ok) {
        const blob = await res.blob();
        if (s.sig === curSigRef.current) {
          return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
        }
      }
    }
    // 서버 저장 전 또는 사진 0장 텍스트 단독 상태에서도 현재 캔버스 미리보기 PNG를 바로 복사·전송할 수 있게 지원
    const dataUrl = await exportComparisonEditorPng(inputRef.current);
    const res = await fetch(dataUrl);
    return await res.blob();
  }, []);

  const tryClose = () => {
    if (savingRef.current) { toast({ title: "저장 중에는 닫을 수 없습니다" }); return; }
    if (dirty && !window.confirm("저장하지 않은 변경 사항이 있습니다. 버리고 고객 카드로 돌아갈까요?")) return;
    onClose();
  };

  const openOnCustomerScreen = () => {
    const photos: { url: string; itemName?: string; createdAt?: string }[] = [];
    const seen = new Set<string>();
    const pushPhoto = (p: Photo) => {
      if (seen.has(p.id) || p.quarantinedAt) return;
      seen.add(p.id);
      photos.push({
        url: photoSrc(p.url),
        itemName: order.items.find(i => i.id === p.itemId)?.name ?? "",
        createdAt: p.createdAt,
      });
    };
    if (saved?.photo) pushPhoto(saved.photo);
    reopenable.forEach(pushPhoto);
    if (photos.length === 0) {
      toast({ variant: "destructive", title: "먼저 전후 사진을 저장해 주세요", description: "저장된 비교 사진이 있어야 고객 전용 창에 출력할 수 있습니다." });
      return;
    }
    const ok = openCustomerComparison(photos, store, { index: 0, title: "세탁 전후 비교 사진" });
    toast({
      variant: ok ? "default" : "destructive",
      title: ok ? "고객 전용 창에 세탁 전후 사진을 표시했습니다" : "고객 전용 창을 열지 못했습니다",
      description: ok ? "보조 모니터 큰 화면으로 전송했습니다." : "브라우저 팝업 차단을 허용한 뒤 다시 눌러 주세요.",
    });
  };

  const handleCaptureClose = async () => {
    setStudio(null);
    const res = await sources.refetch();
    const fresh = (res.data ?? []).filter(p => !p.comparisonDraft && p.kind === "comparison" && !p.quarantinedAt);
    const added = fresh.filter(p => !preCaptureIdsRef.current.has(p.id));
    if (added.length > 0) {
      const sortedAdded = [...added].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setRecentCapturedIds(prev => [...new Set([...sortedAdded.map(p => p.id), ...prev])]);
      const newest = sortedAdded[0]!;
      setAfterId(newest.id);
      setActiveSlot("after");
      if (order.items.some(i => i.id === newest.itemId)) setItemId(newest.itemId);
      toast({
        title: `세탁 후 사진 ${added.length}장이 추가되었습니다`,
        description: "방금 촬영한 최신 사진을 [세탁 후] 비교 창에 자동으로 반영했습니다.",
      });
    }
  };

  const renderThumbs = ({ slot, items, value, other, onPick, label, tid, all, setAll, highlightIds, badgeClass, activeRing }: {
    slot: "before" | "after";
    items: ManagedPhoto[]; value: string; other: string; onPick: (id: string) => void; label: string;
    tid: string; all: boolean; setAll: (v: boolean) => void; highlightIds?: Set<string>; badgeClass: string; activeRing: string;
  }) => {
    const isActive = activeSlot === slot;
    return (
      <fieldset
        onClick={() => { setActiveSlot(slot); setSelId(null); }}
        className={`k99-comparison-thumb-slot min-w-0 rounded-lg border bg-white/95 p-1 transition-all cursor-pointer ${isActive ? activeRing : "border-slate-200 hover:border-slate-300"}`}
        aria-label={label}
        data-testid={`list-${tid}`}
      >
        <legend className="sr-only">{label}</legend>
        <div className="k99-thumb-header shrink-0 mb-1.5 flex flex-nowrap items-center gap-1 overflow-hidden">
          <span className={`k99-thumb-badge inline-flex items-center rounded font-extrabold text-white whitespace-nowrap shrink-0 ${badgeClass}`}>{label}</span>
          <button
            type="button"
            className="chip shrink-0 whitespace-nowrap"
            disabled={!value || saving}
            onClick={e => { e.stopPropagation(); onPick(""); setLayout("split"); }}
            data-testid={`button-${tid}-clear`}
          >
            해제
          </button>
          <label
            className="k99-thumb-all ml-auto inline-flex items-center gap-1 text-slate-800 font-bold whitespace-nowrap shrink-0 cursor-pointer"
            onClick={e => e.stopPropagation()}
          >
            <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} data-testid={`toggle-${tid}-all`} />
            <span>전체</span>
          </label>
        </div>
        {sources.isLoading ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 gap-1.5 content-start">{[0, 1].map(i => <div key={i} className="h-24 rounded bg-muted animate-pulse" />)}</div>
        ) : items.length === 0 ? (
          <div className="flex-1 min-h-0 grid place-items-center text-[12px] text-muted-foreground px-1 text-center">사진 없음</div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 gap-1.5 content-start pr-0.5">
            {items.map((p, index) => {
              const dis = p.id === other || !!p.quarantinedAt;
              const isRecent = highlightIds?.has(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  disabled={dis}
                  onClick={e => { e.stopPropagation(); setActiveSlot(slot); setSelId(null); onPick(p.id); }}
                  aria-pressed={value === p.id}
                  aria-label={`${label} ${p.itemName} ${index + 1}`}
                  data-testid={`button-${tid}-${p.id}`}
                  className={`relative w-full text-left rounded-md overflow-hidden border bg-card transition-all disabled:opacity-35 ${value === p.id ? "ring-2 ring-blue-600 border-transparent" : "hover:border-primary/50"}`}
                >
                  <img src={photoSrc(p.url)} alt="" loading="lazy" className="h-24 w-full object-cover bg-muted" />
                  {isRecent && <span className="absolute top-0 right-0 rounded-bl bg-blue-600 px-1.5 py-0.5 text-[9px] font-bold text-white">NEW</span>}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>
    );
  };

  const recentSet = useMemo(() => new Set(recentCapturedIds), [recentCapturedIds]);
  const hasAnySavedComparison = Boolean(saved?.photo || reopenable.length > 0);
  const activeHasPhoto = activeSlot === "before" ? Boolean(before) : Boolean(after);
  const isSingleView = layout !== "split";
  const toggleViewMode = () => {
    if (isSingleView) {
      resetDefaultLayout();
    } else if (activeHasPhoto) {
      setLayout(activeSlot);
    }
  };
  const hasActiveTextSelection = sel?.kind === "text" && textSelection.end > textSelection.start && textSelection.end <= sel.text.length;
  const currentFontSize = sel?.kind === "text"
    ? (hasActiveTextSelection ? getSelectionFontSize(sel, textSelection.start) : clampTextFontSize(sel.fontSize))
    : defaultFontSize;
  const activeFontFamily: TextFontFamily = sel?.kind === "text" ? (markFonts[sel.id] ?? fontFamily) : fontFamily;
  const activeFontCss = textFontCss(activeFontFamily);

  return (
    <Dialog open onOpenChange={o => { if (!o) tryClose(); }}>
      <DialogContent
        className="k99-comparison-dialog bg-[hsl(40_30%_96%)]"
        data-testid="dialog-comparison"
      >
        {/* 상단 컴팩트 헤더 */}
        <div className="shrink-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-slate-300/80 pb-1 pr-10">
          <DialogTitle className="text-[15px] font-extrabold leading-tight tracking-tight text-slate-900">세탁 전후 비교 편집</DialogTitle>
          <DialogDescription className="sr-only">원본 사진은 바꾸지 않고 02_세탁전후사진에 새 비교 사진 파일을 저장합니다.</DialogDescription>
          <div className="inline-flex items-center gap-1.5 text-[11.5px] rounded bg-white border px-2 py-0.5" data-testid="text-comparison-customer">
            <span className="font-bold">{order.customerName}</span>
            <span className="num text-muted-foreground">{fmtPhone(order.customerPhone)}</span>
          </div>
          <select className="field !h-6 !py-0 !text-[11.5px] !w-auto max-w-[180px]" value={itemId} onChange={e => setItemId(e.target.value)} aria-label="품목 선택" data-testid="select-comparison-item">
            {order.items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <span className="text-[11px] text-slate-600 leading-snug">원본 보존 · 02_세탁전후사진</span>
          <button
            type="button"
            disabled={!hasAnySavedComparison || saving}
            onClick={openOnCustomerScreen}
            className="ml-auto rounded border border-blue-700 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-950 inline-flex items-center gap-1 hover:bg-blue-100 disabled:opacity-45"
            data-testid="button-comparison-customer-display"
          >
            <Images className="w-3.5 h-3.5 shrink-0" />고객창
          </button>
          {saved && (
            <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${savedFresh ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
              {savedFresh ? "저장 완료" : "수정됨 · 재저장 필요"}
            </span>
          )}
        </div>

        {/* 잠금/오류 1줄 즉시 안내 (글자 N개 상자 초과 배지 제거) */}
        {(lock || saveError || sources.isError) && (
          <div className="shrink-0 flex flex-wrap items-center gap-1.5 text-[11px]">
            {lock && <p role="status" className="flex-1 min-w-0 truncate rounded bg-amber-100/80 px-2 py-0.5 text-amber-950 font-semibold" title={lock} data-testid="text-save-lock">안내: {lock}</p>}
            {saveError && <p role="alert" className="rounded bg-destructive/10 px-2 py-0.5 text-destructive font-semibold" data-testid="text-save-error">{saveError}</p>}
            {sources.isError && <div role="alert" className="rounded border border-destructive/40 px-2 py-0.5">목록 오류 <button type="button" className="chip !min-h-5 ml-1 !text-[11px]" onClick={() => sources.refetch()} data-testid="button-sources-retry">재시도</button></div>}
          </div>
        )}

        {/* 본문 2/3 (세탁 전후 사진 편집 섹터 — 파란 외곽·#eef2f7 바탕 작업 그룹) : 1/3 (상단 각진 흰색 [안내 문구 전송] + 하단 작업 그룹 [도구 모음 및 안내문 편집]) */}
        <div className="k99-comparison-body">
          {/* ─── 좌측 2/3: 세탁 전후 사진 편집 섹터 (작업 그룹) ─── */}
          <section className="k99-comparison-work-group min-h-0 flex flex-col gap-1 p-1.5 overflow-hidden" data-testid="sector-comparison-editor">
            <div
              className="flex-1 min-h-0 flex flex-col gap-1 rounded-md border border-blue-200/80 bg-white/95 p-1 overflow-hidden"
              data-testid="box-comparison-canvas"
            >
              {/* 상단 제어 바: [크게 보기 / 두 장 보기] 아이콘 + 세탁 전/후 라벨 삭제·복원 + 촬영/새로고침/[파일 불러오기] 아이콘 */}
              <div className="shrink-0 flex flex-wrap items-center gap-1" data-testid="box-comparison-photo-controls">
                <button
                  type="button"
                  className="chip !min-h-7 !px-2.5 !text-[11.5px] font-bold inline-flex items-center gap-1.5"
                  disabled={!isSingleView && !activeHasPhoto}
                  aria-pressed={isSingleView}
                  onClick={toggleViewMode}
                  data-testid="button-photo-view-toggle"
                >
                  {isSingleView ? <Columns2 className="w-4 h-4 shrink-0 text-blue-700" aria-hidden="true" /> : <Maximize2 className="w-4 h-4 shrink-0 text-blue-700" aria-hidden="true" />}
                  <span>{isSingleView ? "두 장 보기" : "크게 보기"}</span>
                </button>
                <button
                  type="button"
                  className={`chip !min-h-7 !px-2 !text-[11px] font-bold inline-flex items-center gap-1 ${showBeforeBadge ? "!bg-neutral-900 !text-white !border-neutral-900" : "!bg-white !text-neutral-800 !border-dashed !border-neutral-500"}`}
                  onClick={() => setShowBeforeBadge(v => !v)}
                  title={showBeforeBadge ? "캔버스와 저장 결과물에서 '세탁 전' 라벨을 삭제합니다" : "'세탁 전' 라벨을 다시 표시합니다"}
                  data-testid="button-toggle-before-badge"
                >
                  {showBeforeBadge ? "세탁 전 라벨 ×" : "+ 세탁 전 라벨"}
                </button>
                <button
                  type="button"
                  className={`chip !min-h-7 !px-2 !text-[11px] font-bold inline-flex items-center gap-1 ${showAfterBadge ? "!bg-red-600 !text-white !border-red-700" : "!bg-white !text-red-700 !border-dashed !border-red-500"}`}
                  onClick={() => setShowAfterBadge(v => !v)}
                  title={showAfterBadge ? "캔버스와 저장 결과물에서 '세탁 후' 라벨을 삭제합니다" : "'세탁 후' 라벨을 다시 표시합니다"}
                  data-testid="button-toggle-after-badge"
                >
                  {showAfterBadge ? "세탁 후 라벨 ×" : "+ 세탁 후 라벨"}
                </button>
                <div className="ml-auto flex flex-wrap items-center gap-1">
                  <button type="button" className="chip !min-h-7 !px-2 !text-[11px] inline-flex items-center gap-1" onClick={() => { preCaptureIdsRef.current = new Set(afterList.map(p => p.id)); setSetup(true); }} data-testid="button-comparison-capture"><Camera className="w-3.5 h-3.5 text-sky-600" />세탁 후 촬영</button>
                  <button type="button" className="chip !min-h-7 !px-2 !text-[11px] inline-flex items-center gap-1" disabled={!storage.data?.ready || syncingFolder} onClick={() => void syncLocalFolder(false)} data-testid="button-comparison-sync-folder"><RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${syncingFolder ? "animate-spin" : ""}`} />01 새로고침</button>
                  <button type="button" className="chip !min-h-7 !px-2 !text-[11px] inline-flex items-center gap-1.5 font-bold" disabled={saving} onClick={doImport} data-testid="button-comparison-import"><FolderInput className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" /><span>파일 불러오기</span></button>
                  <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e => { loadFiles(e.target.files); e.target.value = ""; }} data-testid="input-comparison-files" />
                </div>
              </div>

              {/* 내부 4:1 동일 높이 구도: 좌측 4/5 비교 캔버스 + 우측 1/5 세탁 전/후 썸네일 기둥 */}
              <div className="k99-comparison-editor-4-1">
                <div className="min-h-0 h-full w-full flex items-center justify-center rounded-md bg-slate-100/60 overflow-hidden" data-testid="comparison-stage-fixed-frame">
                  <ComparisonEditorStage
                    input={input}
                    selectedId={selId}
                    onSelect={setSelId}
                    onBegin={pushHist}
                    onLive={setMarks}
                    activeSlot={activeSlot}
                    onSlotSelect={side => setActiveSlot(side)}
                    onSplit={ratio => { setSplitRatio(ratio); setLayout("split"); }}
                    onTransformChange={handleStageTransform}
                    onOverflow={ids => setOverflow(o => sig(o) === sig(ids) ? o : ids)}
                    hideOverlays={saving}
                  />
                </div>
                <div className="k99-comparison-thumb-col" data-testid="comparison-thumb-column">
                  {renderThumbs({
                    slot: "before",
                    items: beforeList,
                    value: beforeId,
                    other: afterId,
                    onPick: setBeforeId,
                    label: "세탁 전",
                    tid: "before",
                    all: allBefore,
                    setAll: setAllBefore,
                    badgeClass: "bg-neutral-900",
                    activeRing: "ring-2 ring-neutral-900 border-neutral-900",
                  })}
                  {renderThumbs({
                    slot: "after",
                    items: afterList,
                    value: afterId,
                    other: beforeId,
                    onPick: id => {
                      setAfterId(id);
                      const p = list.find(x => x.id === id);
                      if (p && order.items.some(i => i.id === p.itemId)) setItemId(p.itemId);
                    },
                    label: "세탁 후",
                    tid: "after",
                    all: allAfter,
                    setAll: setAllAfter,
                    highlightIds: recentSet,
                    badgeClass: "bg-red-600",
                    activeRing: "ring-2 ring-red-600 border-red-600",
                  })}
                  {reopenable.length > 0 && (
                    <div className="shrink-0 rounded-md border bg-slate-50 px-1.5 py-1 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-bold text-slate-700">저장본</span>
                      {reopenable.slice(0, 3).map((p, index) => (
                        <button type="button" key={p.id} onClick={() => reopen(p)} disabled={saving} className="chip !min-h-5 !px-1 !py-0 !text-[9.5px]" data-testid={`button-reopen-${p.id}`}>
                          #{index + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* ─── 우측 1/3: 2단 블록 (상단: 각진 흰색 [안내 문구 전송] / 하단: 작업 그룹 [도구 모음 및 안내문 편집]) ─── */}
          <aside className="min-h-0 flex flex-col gap-2 overflow-hidden" data-testid="sector-comparison-sidebar">
            {/* 상단 블록: [안내 문구 전송] (독립 각진 사각형 · 2.5px #1e293b 테두리 · #ffffff 배경) */}
            <section className="k99-comparison-send-box shrink-0 flex flex-col gap-1.5 p-2.5" data-testid="box-comparison-message-send">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[13.5px] font-extrabold text-slate-950">안내 문구 전송</span>
                <span className="num text-[12px] font-bold text-slate-800" data-testid="text-comparison-recipient">
                  수신 {fmtPhone(order.customerPhone)}
                </span>
              </div>

              <textarea
                rows={4}
                className="field shrink-0 w-full bg-white resize-none overflow-y-auto"
                data-korean-text="true"
                lang="ko"
                inputMode="text"
                value={message}
                onChange={e => setMessage(e.target.value)}
                aria-label="고객 안내 문구"
                data-testid="input-comparison-message"
              />

              <MessageActions
                compact
                draftActions
                recipient={order.customerPhone}
                text={message}
                image={savedImage}
                disabled={saving}
              />
            </section>

            {/* 하단 블록: [도구 모음 및 안내문 편집] (좌측 캔버스와 동일한 파란 테두리·#eef2f7 작업 그룹) */}
            <section className="k99-comparison-work-group flex-1 min-h-0 flex flex-col gap-1.5 p-2.5 overflow-y-auto" data-testid="comparison-mark-toolbar">
              <div className="shrink-0 flex items-center justify-between gap-1">
                <span className="text-[13.5px] font-extrabold text-blue-950">도구 모음 및 안내문 편집</span>
                <span className="num text-[11.5px] font-bold text-blue-800">{marks.length}/{MAX_MARKS}</span>
              </div>

              {/* 도형 / 글자 도구 + 전체·선택 문구 색상 아이콘 */}
              <div className="shrink-0 flex flex-wrap items-center gap-1">
                {[RED, BLUE, BLACK].map(c => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c === RED ? "빨강 (선택 문구 또는 전체)" : c === BLUE ? "파랑 (선택 문구 또는 전체)" : "검은색 (선택 문구 또는 전체)"}
                    title="글자를 드래그 선택한 뒤 누르면 선택 문구만, 미선택 시 전체 색상이 바뀝니다"
                    aria-pressed={(sel?.color ?? color) === c}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => applyColor(c)}
                    className="rounded-full border-[3px] bg-transparent shrink-0"
                    style={{
                      background: c === BLACK ? BLACK : undefined,
                      borderColor: c === BLACK ? "#ffffff" : c,
                      boxShadow: c === BLACK
                        ? (sel?.color ?? color) === c ? "0 0 0 2px #111111, 0 0 0 4px #f59e0b" : "0 0 0 1px #64748b"
                        : (sel?.color ?? color) === c ? "0 0 0 2px hsl(var(--ring))" : undefined,
                    }}
                    data-testid={`button-color-${c === RED ? "red" : c === BLUE ? "blue" : "black"}`}
                  />
                ))}
                {sel?.kind === "text" && (markColorSpans[sel.id]?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    className="chip !min-h-7 !px-2 !text-[11px] font-bold"
                    onClick={() => setMarkColorSpans(prev => ({ ...prev, [sel.id]: [] }))}
                    data-testid="button-clear-color-spans"
                  >
                    부분색 초기화
                  </button>
                )}
                <button type="button" className="chip inline-flex items-center gap-1 shrink-0" onClick={() => addShape("ellipse")} data-testid="button-add-ellipse"><Circle className="text-red-600" />원·타원</button>
                <button type="button" className="chip inline-flex items-center gap-1 shrink-0" onClick={() => addShape("rectangle")} data-testid="button-add-rectangle"><Square className="text-blue-600" />사각형</button>
                <button type="button" className="chip font-bold inline-flex items-center gap-1 shrink-0 !border-indigo-300 !bg-indigo-50 text-indigo-950 hover:!bg-indigo-100" onClick={() => addText()} data-testid="button-add-text"><Type className="text-indigo-700" />글자 입력</button>
                <button type="button" className="chip inline-flex items-center gap-1 shrink-0" disabled={!history.length} onClick={undo} data-testid="button-comparison-undo"><Undo2 />되돌리기</button>
                <button type="button" className="chip inline-flex items-center gap-1 shrink-0 text-destructive" disabled={!sel} onClick={remove} data-testid="button-comparison-delete"><Trash2 />삭제</button>
              </div>

              {/* 서체 3종([고딕], [신명조], [필기체]) + 글자 크기(- / 숫자 / +) */}
              <div className="shrink-0 flex flex-wrap items-center gap-1" data-testid="panel-font-controls">
                {TEXT_FONT_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={activeFontFamily === opt.id}
                    onClick={() => applyFontFamily(opt.id)}
                    style={{ fontFamily: opt.cssFamily }}
                    className={`chip !min-h-8 !px-2.5 !text-[13px] font-bold ${activeFontFamily === opt.id ? "ki-chip-ok !border-blue-700 !bg-blue-100 !text-blue-950" : ""}`}
                    data-testid={`button-font-family-${opt.id}`}
                  >
                    {opt.label}
                  </button>
                ))}
                <div className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white p-0.5">
                  <button
                    type="button"
                    className="chip !min-h-7 !w-7 !p-0 inline-flex items-center justify-center"
                    disabled={currentFontSize <= MIN_TEXT_FONT_SIZE}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => stepFontSize(-TEXT_FONT_STEP)}
                    aria-label="글자 크기 줄이기"
                    title="글자를 드래그 선택한 뒤 누르면 선택 구간만, 미선택 시 전체 글자 크기가 줄어듭니다"
                    data-testid="button-font-decrease"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="num min-w-[28px] text-center text-[13px] font-extrabold text-slate-900" data-testid="text-font-size">
                    {currentFontSize}
                  </span>
                  <button
                    type="button"
                    className="chip !min-h-7 !w-7 !p-0 inline-flex items-center justify-center"
                    disabled={currentFontSize >= MAX_TEXT_FONT_SIZE}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => stepFontSize(TEXT_FONT_STEP)}
                    aria-label="글자 크기 키우기"
                    title="글자를 드래그 선택한 뒤 누르면 선택 구간만, 미선택 시 전체 글자 크기가 커집니다"
                    data-testid="button-font-increase"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {sel?.kind === "text" && (markSizeSpans[sel.id]?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    className="chip !min-h-7 !px-2 !text-[11px] font-bold"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => setMarkSizeSpans(prev => ({ ...prev, [sel.id]: [] }))}
                    data-testid="button-clear-size-spans"
                  >
                    부분크기 초기화
                  </button>
                )}
              </div>

              {/* 템플릿 및 기본 문구 적용 */}
              <div className="shrink-0 flex flex-wrap items-center gap-1" data-testid="panel-message-templates">
                <button
                  type="button"
                  className="chip !min-h-8 !px-2 !text-[12px] font-bold !border-amber-600 !bg-amber-50 !text-amber-950"
                  onClick={() => setMessage(luxuryPaddingTemplate(order, store))}
                  data-testid="button-template-luxury-padding"
                >
                  명품 패딩 세탁비 책정 관련 안내
                </button>
                <button
                  type="button"
                  className="chip !min-h-8 !px-2 !text-[12px] font-bold"
                  onClick={() => setMessage(defaultMessage(order, itemName, store).replace("왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.", photoCaption))}
                  data-testid="button-apply-default-message"
                >
                  기본 문구 적용
                </button>
              </div>

              {/* 글자 수 제한 없는 스크롤 입력란 (선택된 캔버스 텍스트 실시간 편집 / 미선택 시 새 글자 초안 입력) */}
              <div className="flex-1 min-h-[88px] flex flex-col gap-1" data-testid="panel-selected-mark">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                  <span>{sel?.kind === "text" ? "선택한 캔버스 글자 편집 (드래그 이동·모서리 크기 조절)" : "캔버스에 올릴 글자 입력 (글자 수 제한 없음)"}</span>
                  {sel?.kind !== "text" && draftMarkText.trim() && (
                    <button type="button" className="text-blue-700 underline" onClick={() => addText(draftMarkText)}>
                      캔버스에 올리기
                    </button>
                  )}
                </div>
                <textarea
                  ref={markTextRef}
                  rows={3}
                  className="field flex-1 min-h-[72px] w-full !py-1.5 !px-2.5 text-[14px] leading-snug bg-white resize-none overflow-y-auto"
                  style={{ fontFamily: activeFontCss }}
                  data-korean-text="true"
                  lang="ko"
                  value={sel?.kind === "text" ? sel.text : draftMarkText}
                  onFocus={() => { if (sel?.kind === "text") pushHist(); }}
                  onSelect={e => {
                    const el = e.currentTarget;
                    setTextSelection({ start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
                  }}
                  onKeyUp={e => {
                    const el = e.currentTarget;
                    setTextSelection({ start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
                  }}
                  onMouseUp={e => {
                    const el = e.currentTarget;
                    setTextSelection({ start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
                  }}
                  onChange={e => {
                    const el = e.currentTarget;
                    setTextSelection({ start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
                    if (sel?.kind === "text") patchSel({ text: e.target.value });
                    else setDraftMarkText(e.target.value);
                  }}
                  placeholder={sel?.kind === "text" ? "사진 위 글자를 입력하세요 (마우스 드래그로 이동·모서리로 크기 조절)" : "여기에 글자를 입력한 뒤 [글자 입력]을 누르거나 캔버스 글자를 클릭해 편집하세요"}
                  aria-label="표시 글자"
                  data-testid="input-mark-text"
                />
              </div>
            </section>
          </aside>
        </div>

        {/* 최하단 전체 폭 저장 바: [← 고객 카드로 돌아가기] + 편집창 나머지 전체 폭 빨간색(#dc2626) [전후 사진 저장] */}
        <div className="shrink-0 flex items-center gap-2 pt-1" data-testid="comparison-bottom-actions">
          <button
            type="button"
            onClick={tryClose}
            disabled={saving}
            data-testid="button-comparison-close"
            className="shrink-0 rounded-lg border-2 border-slate-600 bg-white hover:bg-slate-100 text-slate-900 font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-45"
          >
            <ArrowLeft className="shrink-0" />
            <span>고객 카드로 돌아가기</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            data-testid="button-comparison-save"
            className="flex-1 rounded-lg border-2 border-red-900 bg-red-600 hover:bg-red-700 text-white font-extrabold shadow-md inline-flex items-center justify-center gap-2 disabled:opacity-45 active:scale-[.99] transition-transform"
          >
            <Save className="shrink-0" />
            <span>{saving ? "저장 중..." : "전후 사진 저장"}</span>
          </button>
        </div>
      </DialogContent>
      {settings && <>
        <CaptureSetupDialog order={order} open={setup} onOpenChange={setSetup} footKey={settings.footswitchKey} selectedItemId={itemId} defaultKind="comparison" onStart={t => { setSetup(false); setStudio(t); }} />
        {studio && <CaptureStudio order={order} initial={studio} footKey={settings.footswitchKey} open onClose={() => { void handleCaptureClose(); }} />}
      </>}
    </Dialog>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Circle, FolderInput, GripHorizontal, Images, RefreshCw, Save, Square, Trash2, Type, Undo2 } from "lucide-react";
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
import { ComparisonStage } from "@/components/comparison-stage";
import { AFTER_BOX, BLACK, BLUE, CH, CW, MAX_MARKS, RED, clampMark, exportComparisonPng, loadImage, type ComparisonLayout } from "@/lib/comparison-render";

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
  const [selectedPhoto, setSelectedPhoto] = useState<"before" | "after">("after");
  const [layout, setLayout] = useState<ComparisonLayout>("split");
  const [splitRatio, setSplitRatio] = useState<number | undefined>();
  const [stageHeightVh, setStageHeightVh] = useState<number>(52);
  const startVerticalResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startVh = stageHeightVh;
    const vhPx = Math.max(400, window.innerHeight) / 100;
    const onMove = (ev: PointerEvent) => {
      const next = Math.round(Math.min(76, Math.max(28, startVh + (ev.clientY - startY) / vhPx)));
      setStageHeightVh(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  useEffect(() => () => { localUrls.current.forEach(url => URL.revokeObjectURL(url)); }, []);
  const pending = useRef<{ sig: string; requestId: string; dataUrl: string } | null>(null);

  // 로컬 저장소 준비 시 01_고객세탁사진·02_세탁전후사진 폴더를 1회 자동 동기화한다(원본 변경 없음).
  const syncLocalFolder = useCallback(async (silent: boolean) => {
    if (!storage.data?.ready || syncingFolder) return;
    setSyncingFolder(true);
    try {
      const next = await importer.mutateAsync({ id: order.id });
      qc.setQueryData(srcKey, next);
      // DB가 비어 있던 주문에서 01_고객세탁사진 폴더 동기화로 처음 사진이 들어온 경우 세탁 전 1장을 자동 미리보기 선택한다.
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
  }, [importer, order.id, qc, srcKey, storage.data?.ready, syncingFolder, toast]);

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
    setBaseline(sig({ b: b?.id ?? "", a: a && a.id !== b?.id ? a.id : "", m: [], msg, i: item, layout: "split", splitRatio: undefined }));
  }, [sources.data]);

  const current = { b: beforeId, a: afterId, m: marks, msg: message, i: itemId, layout, splitRatio };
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
  const input = useMemo(() => ({ before: bImg?.img ?? null, after: aImg?.img ?? null, marks, header, layout, splitRatio }), [bImg, aImg, marks, header, layout, splitRatio]);
  const photoCaption = layout === "before" || (before && !after) ? "세탁 전 사진입니다. 표시한 부분을 중심으로 확인해 주세요."
    : layout === "after" || (after && !before) ? "세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요."
    : "왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.";
  useEffect(() => {
    const captions = ["왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.",
      "세탁 전 사진입니다. 표시한 부분을 중심으로 확인해 주세요.", "세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요."];
    setMessage(msg => msg.split("\n").map(line => captions.includes(line) ? photoCaption : line).join("\n"));
  }, [photoCaption]);

  const sel = marks.find(m => m.id === selId) ?? null;
  const pushHist = useCallback(() => setHistory(h => [...h.slice(-49), marks]), [marks]);
  const patchSel = (p: Partial<ComparisonMark>, record = false) => {
    if (!sel) return;
    if (record) pushHist();
    setMarks(ms => ms.map(m => m.id === sel.id ? clampMark({ ...m, ...p }) : m));
  };
  const add = (kind: ComparisonMarkKind, place: "photo" | "top" | "bottom" = "photo") => {
    if (marks.length >= MAX_MARKS) { toast({ title: `표시는 최대 ${MAX_MARKS}개까지입니다` }); return; }
    const ax = (AFTER_BOX.x + AFTER_BOX.w / 2) / CW, ay = (AFTER_BOX.y + AFTER_BOX.h / 2) / CH;
    let m: ComparisonMark = { id: newId(), kind, color: sel?.color ?? color, text: "", fontSize: 28, x: ax - 0.08, y: ay - 0.1, w: 0.16, h: 0.2 };
    if (kind === "text") {
      const text = place === "photo" ? "얼룩 제거 완료" : "꼼꼼하게 세탁을 마쳤습니다";
      m = place === "top" ? { ...m, text, x: 0.57, y: 0.02, w: 0.4, h: 0.07, fontSize: 24 }
        : place === "bottom" ? { ...m, text, x: 0.033, y: 0.865, w: 0.93, h: 0.11, fontSize: 30 }
          : { ...m, text, x: ax - 0.15, y: 0.72, w: 0.3, h: 0.06 };
    }
    pushHist(); setMarks(ms => [...ms, clampMark(m)]); setSelId(m.id);
  };
  const remove = () => { if (!sel) return; pushHist(); setMarks(ms => ms.filter(m => m.id !== sel.id)); setSelId(null); };
  const undo = () => { const last = history[history.length - 1]; if (!last) return; setHistory(h => h.slice(0, -1)); setMarks(last); if (!last.some(m => m.id === selId)) setSelId(null); };

  const reopen = (p: Photo) => {
    const d = p.comparisonDraft!;
    if (savingRef.current) return;
    if (dirty && !window.confirm("저장하지 않은 수정이 있습니다. 버리고 저장된 결과를 불러올까요?")) return;
    const s = { b: d.beforePhotoId, a: d.afterPhotoId, m: d.marks, msg: d.message.split("\n").filter(line => line.trim() !== `접수번호 ${order.number}`).join("\n"), i: p.itemId, layout: d.layout ?? "split" as ComparisonLayout, splitRatio: d.splitRatio };
    setBeforeId(s.b); setAfterId(s.a); setMarks(s.m); setMessage(s.msg); setItemId(s.i); setHistory([]); setSelId(null);
    setLayout(s.layout); setSplitRatio(s.splitRatio);
    // 이전 이미지에 접수번호가 남을 수 있어 번호 없는 새 사본 저장 후 발송한다.
    setBaseline(sig(s)); setSaved(null); pending.current = null;
    toast({ title: "저장된 비교 결과를 불러왔습니다", description: "번호 없는 새 비교 사진으로 저장한 뒤 발송해 주세요. 기존 결과는 보존됩니다." });
    if ([s.b, s.a].some(id => id.startsWith("local:") && !localPhotos.some(p => p.id === id)))
      toast({ title: "폴더에서 선택한 원본을 다시 불러와 주세요", description: "원본 파일을 보관하거나 변경하지 않으므로 다시 편집하려면 사진을 선택해 주세요. 저장된 완성 사진은 그대로 남아 있습니다." });
  };

  // 잠금 사유
  const lock = (() => {
    if (storage.isError) return "저장 상태를 확인하지 못했습니다. 서버 연결을 확인해 주세요.";
    if (storage.data && !storage.data.ready) return `${storage.data.message} 저장은 매장 Windows PC의 로컬 실행에서만 가능합니다.`;
    if (!storage.data) return "저장 경로를 확인하는 중입니다.";
    if (sources.isError) return "원본 사진 목록을 불러오지 못했습니다.";
    if ((beforeId && !before) || (afterId && !after)) return "폴더에서 선택한 원본을 다시 불러오거나 해당 사진 선택을 해제해 주세요.";
    if (!before && !after) return "세탁 전 또는 세탁 후 사진을 한 장 이상 선택해 주세요.";
    if (before && after && before.id === after.id) return "같은 사진을 전후에 함께 쓸 수 없습니다.";
    if ((layout === "before" && !before) || (layout === "after" && !after)) return "전체로 표시할 사진을 선택하거나 두 장 보기로 바꿔 주세요.";
    if (before?.quarantinedAt || after?.quarantinedAt) return "격리된 사진이 선택되어 있습니다. 다른 사진을 선택해 주세요.";
    if (bImg?.error || aImg?.error) return "선택한 원본 사진 파일을 찾지 못했습니다. 폴더 불러오기로 확인하거나 다른 사진을 선택해 주세요.";
    if ((before && !bImg?.img) || (after && !aImg?.img)) return "원본 사진을 불러오는 중입니다.";
    if (!order.items.some(i => i.id === itemId)) return "이 접수의 품목을 선택해 주세요.";
    if (overflow.length) return "상자를 넘는 글자가 있습니다. 상자를 키우거나 글자를 줄여 주세요.";
    if (marks.some(m => m.kind === "text" && !m.text.trim())) return "비어 있는 글자 표시가 있습니다.";
    if (!message.trim()) return "안내 문구를 입력해 주세요.";
    return "";
  })();

  const save = async () => {
    if (lock || savingRef.current) return;
    savingRef.current = true; setSaving(true);
    setSaveError("");
    const snap = curSig;
    const draft = { beforePhotoId: beforeId, afterPhotoId: afterId, layout, splitRatio, marks: marks.map(m => ({ ...m, text: m.kind === "text" ? m.text.slice(0, 300) : "" })), message: message.slice(0, 3000) };
    try {
      if (!pending.current || pending.current.sig !== snap) pending.current = { sig: snap, requestId: newId(), dataUrl: await exportComparisonPng(input) };
      const p = pending.current;
      const photo = await saver.mutateAsync({ id: order.id, data: { requestId: p.requestId, itemId, dataUrl: p.dataUrl, draft } });
      pending.current = null;
      setSaved({ photo, sig: snap }); setBaseline(snap);
      toast({ title: "비교 사진을 새 파일로 저장했습니다", description: photo.archivePath });
      try { await Promise.all([refresh(), qc.invalidateQueries({ queryKey: srcKey })]); }
      catch { toast({ title: "저장은 완료되었습니다", description: "목록 새로 고침만 실패했습니다. 다시 저장하지 말고 잠시 후 목록을 확인해 주세요." }); }
    } catch (e) {
      setSaveError(`${errMsg(e)} 같은 내용으로 다시 저장하면 중복 없이 재시도합니다.`);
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
        kind: selectedPhoto === "before" ? "intake" : "comparison", orderId: order.id, orderNumber: order.number, customerName: order.customerName, itemName: file.name });
    }
    setLocalPhotos(p => [...p, ...added]);
    if (added[0]) {
      if (selectedPhoto === "before") setBeforeId(added[0].id); else setAfterId(added[0].id);
      if ((layout === "before" && selectedPhoto === "after") || (layout === "after" && selectedPhoto === "before")) setLayout("split");
      toast({ title: `${selectedPhoto === "before" ? "세탁 전" : "세탁 후"} 사진을 불러왔습니다`, description: `${added.length}장 · 원본은 읽기만 하며 저장·이동하지 않습니다.` });
    }
  };

  const savedRef = useRef(saved); savedRef.current = saved;
  const savedImage = useCallback(async () => {
    const s = savedRef.current;
    if (!s || s.sig !== curSigRef.current) throw new Error("저장 후 수정된 내용이 있습니다. 다시 저장한 뒤 보내 주세요.");
    const res = await fetch(photoSrc(`/api/photos/${s.photo.id}`), { credentials: "include" });
    if (!res.ok) throw new Error("저장된 비교 사진을 서버에서 불러오지 못했습니다.");
    const blob = await res.blob();
    if (s.sig !== curSigRef.current) throw new Error("전송 준비 중 내용이 바뀌었습니다. 다시 저장해 주세요.");
    return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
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
      if (!afterId) {
        const newest = sortedAdded[0]!;
        setAfterId(newest.id);
        if (order.items.some(i => i.id === newest.itemId)) setItemId(newest.itemId);
      }
      toast({
        title: `세탁 후 사진 ${added.length}장이 추가되었습니다`,
        description: afterId ? "오른쪽 상단 [세탁 후] 목록에서 원하는 1장을 클릭해 교체하세요." : "가장 최근 촬영한 1장을 미리보기에 자동 선택했습니다.",
      });
    }
  };

  const renderThumbs = ({ items, value, other, onPick, label, tid, all, setAll, highlightIds }: { items: ManagedPhoto[]; value: string; other: string; onPick: (id: string) => void; label: string; tid: string; all: boolean; setAll: (v: boolean) => void; highlightIds?: Set<string> }) => (
    <fieldset className="min-w-0 rounded-lg border bg-card/85 p-2" aria-label={label} data-testid={`list-${tid}`}>
      <legend className="sr-only">{label}</legend>
      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[12px]">
        <span className="font-bold">{label}</span>
        <span className="num text-muted-foreground">{items.length}장</span>
        <button type="button" className="chip !min-h-6 !px-1.5 !py-0 !text-[11px]" disabled={!value || saving} onClick={() => { onPick(""); setLayout("split"); }} data-testid={`button-${tid}-clear`}>해제</button>
        <label className="ml-auto inline-flex items-center gap-1 text-[11px] font-normal text-muted-foreground"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} data-testid={`toggle-${tid}-all`} />전체 원본</label>
      </div>
      {sources.isLoading ? <div className="flex gap-1.5">{[0, 1, 2].map(i => <div key={i} className="h-14 w-20 shrink-0 rounded bg-muted animate-pulse" />)}</div>
        : items.length === 0 ? <p className="rounded border border-dashed px-2 py-2 text-[11.5px] text-muted-foreground">사진 없음 · 촬영하거나 폴더 불러오기를 눌러 주세요.</p>
          : <div className="flex gap-1.5 overflow-x-auto pb-0.5">{items.map((p, index) => {
            const dis = p.id === other || !!p.quarantinedAt;
            const isRecent = highlightIds?.has(p.id);
            return <button type="button" key={p.id} disabled={dis} onClick={() => onPick(p.id)} aria-pressed={value === p.id} aria-label={`${label} ${p.itemName} ${index + 1}`} data-testid={`button-${tid}-${p.id}`}
              className={`relative w-[88px] shrink-0 text-left rounded-md overflow-hidden border bg-card transition-all disabled:opacity-35 ${value === p.id ? "ring-2 ring-[hsl(var(--brass))] border-transparent" : "hover:border-primary/50"}`}>
              <img src={photoSrc(p.url)} alt="" loading="lazy" className="h-12 w-full object-cover bg-muted" />
              {isRecent && <span className="absolute top-0.5 right-0.5 rounded bg-blue-600 px-1 py-0.2 text-[9px] font-bold text-white">방금 촬영</span>}
              <span className="block px-1 py-0.5 text-[10px] leading-tight truncate">{p.itemName}</span>
            </button>;
          })}</div>}
    </fieldset>
  );

  const recentSet = useMemo(() => new Set(recentCapturedIds), [recentCapturedIds]);
  const hasAnySavedComparison = Boolean(saved?.photo || reopenable.length > 0);

  return (
    <Dialog open onOpenChange={o => { if (!o) tryClose(); }}>
      <DialogContent className="max-w-[min(1480px,98vw)] w-[calc(100vw-16px)] h-[92dvh] max-h-[92dvh] flex flex-col overflow-hidden bg-[hsl(40_30%_96%)] p-3 sm:p-4 gap-2" data-testid="dialog-comparison">
        {/* 상단 헤더 (닫기 X 버튼과 충분한 우측 여백 pr-14 확보) */}
        <div className="shrink-0 flex flex-wrap items-center gap-2 border-b pb-2 pr-14">
          <div className="min-w-0 mr-1">
            <DialogTitle className="text-[18px] font-bold leading-tight tracking-tight">세탁 전후 비교 편집</DialogTitle>
            <DialogDescription className="sr-only">원본 사진은 바꾸지 않고, 저장할 때마다 02_세탁전후사진에 새 비교 사진 파일을 만듭니다.</DialogDescription>
          </div>
          <div className="flex items-center gap-1.5 text-[13px] rounded-md bg-card border px-2.5 py-1" data-testid="text-comparison-customer">
            <span className="font-bold">{order.customerName}</span>
            <span className="num text-muted-foreground">{fmtPhone(order.customerPhone)}</span>
          </div>
          <select className="field !h-9 !py-1 !text-[13px] !w-auto max-w-[200px]" value={itemId} onChange={e => setItemId(e.target.value)} aria-label="품목 선택" data-testid="select-comparison-item">
            {order.items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </div>

        {/* 잠금 사유 / 오류 1줄 즉시 안내 */}
        {(lock || saveError || sources.isError) && (
          <div className="shrink-0 flex flex-wrap items-center gap-2 text-[12px]">
            {lock && <p role="status" className="flex-1 min-w-0 truncate rounded-md bg-accent px-2.5 py-1 text-[hsl(30_60%_26%)] font-medium" title={lock} data-testid="text-save-lock">저장 안내: {lock}</p>}
            {saveError && <p role="alert" className="rounded-md bg-destructive/10 px-2.5 py-1 text-destructive font-medium" data-testid="text-save-error">{saveError}</p>}
            {sources.isError && <div role="alert" className="rounded-md border border-destructive/40 px-2.5 py-1">원본 사진 목록 오류 <button className="chip !min-h-6 ml-1" onClick={() => sources.refetch()} data-testid="button-sources-retry">다시 시도</button></div>}
          </div>
        )}

        {/* 본문 좌우 2단 고정 레이아웃 (4개 카테고리 박스 구조) */}
        <div className="flex-1 min-h-0 grid gap-3 lg:grid-cols-[minmax(0,60%)_minmax(0,40%)] overflow-y-auto lg:overflow-hidden">
          {/* 카테고리 박스 1: [비교 캔버스 박스] */}
          <section className="flex flex-col min-h-0 gap-2 rounded-xl border-2 border-slate-300 bg-card/90 p-2.5" data-testid="box-comparison-canvas">
            {/* 소제목 박스: 사진 선택 · 불러오기 · 배치 */}
            <div className="shrink-0 rounded-lg border border-slate-200 bg-slate-50/70 p-2 space-y-2" data-testid="box-comparison-photo-controls">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[12px] font-bold text-slate-900">사진 선택 · 불러오기 · 배치</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button type="button" className="chip !min-h-8 !px-2.5 !text-[12px] inline-flex items-center gap-1" onClick={() => { preCaptureIdsRef.current = new Set(afterList.map(p => p.id)); setSetup(true); }} data-testid="button-comparison-capture"><Camera className="w-3.5 h-3.5 text-sky-600" />세탁 후 촬영</button>
                  <button type="button" className="chip !min-h-8 !px-2.5 !text-[12px] inline-flex items-center gap-1" disabled={!storage.data?.ready || syncingFolder} onClick={() => void syncLocalFolder(false)} title="01_고객세탁사진·02_세탁전후사진 폴더에서 최신 원본 다시 불러오기" data-testid="button-comparison-sync-folder"><RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${syncingFolder ? "animate-spin" : ""}`} />01 폴더 새로고침</button>
                  <div className="inline-flex items-center gap-1">
                    <select className="field !h-8 !py-0.5 !text-[12px] !w-auto" value={selectedPhoto} onChange={e => setSelectedPhoto(e.target.value as "before" | "after")} aria-label="불러올 사진 위치" data-testid="select-comparison-import-side"><option value="before">세탁 전으로</option><option value="after">세탁 후로</option></select>
                    <button type="button" className="chip !min-h-8 !px-2.5 !text-[12px] inline-flex items-center gap-1" disabled={saving} onClick={doImport} data-testid="button-comparison-import"><FolderInput className="w-3.5 h-3.5 text-amber-600" />파일 불러오기</button>
                    <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e => { loadFiles(e.target.files); e.target.value = ""; }} data-testid="input-comparison-files" />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {renderThumbs({ items: beforeList, value: beforeId, other: afterId, onPick: setBeforeId, label: "세탁 전 (왼쪽)", tid: "before", all: allBefore, setAll: setAllBefore })}
                {renderThumbs({ items: afterList, value: afterId, other: beforeId, onPick: id => { setAfterId(id); const p = list.find(x => x.id === id); if (p && order.items.some(i => i.id === p.itemId)) setItemId(p.itemId); }, label: "세탁 후 (오른쪽)", tid: "after", all: allAfter, setAll: setAllAfter, highlightIds: recentSet })}
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="사진 표시 방법">
                {(["before", "after"] as const).map(side => <button key={side} type="button" className="chip !min-h-8 !px-2.5 !text-[12.5px] font-bold" style={{ border: selectedPhoto === side ? "2px solid #2563eb" : undefined }} aria-pressed={selectedPhoto === side} onClick={() => { setSelectedPhoto(side); setSelId(null); }} data-testid={`button-select-photo-${side}`}>{side === "before" ? "세탁 전" : "세탁 후"}{selectedPhoto === side ? " ✓" : ""}</button>)}
                <button type="button" className="chip !min-h-8 !px-2.5 !text-[12.5px] font-bold" disabled={!input[selectedPhoto]} aria-pressed={layout === selectedPhoto} onClick={() => setLayout(l => l === selectedPhoto ? "split" : selectedPhoto)} data-testid="button-photo-expand">{layout === selectedPhoto ? "두 장 보기" : "선택 사진 크게"}</button>
                <button type="button" className="chip !min-h-8 !px-2.5 !text-[12px]" onClick={() => { setLayout("split"); setSplitRatio(undefined); }} data-testid="button-photo-split-reset">기본 배치</button>
                <span role="status" className="ml-auto text-[11.5px] text-muted-foreground truncate" data-testid="text-comparison-layout">{layout === "before" || (before && !after) ? "세탁 전 한 장" : layout === "after" || (after && !before) ? "세탁 후 한 장" : "두 장 보기 · 경계 드래그로 좌우 조절"}</span>
              </div>
            </div>

            {/* 중앙 가변 캔버스 (좌우 + 상하 리사이즈 지원, 내부 3:2 정규화 좌표 보존) */}
            <div className="flex-1 min-h-[160px] flex flex-col items-center justify-center overflow-auto rounded-lg bg-black/5 p-1.5">
              <div className="w-full transition-[max-width] duration-75" style={{ maxWidth: `min(100%, calc(${stageHeightVh}dvh * 1.5))` }} data-testid="comparison-stage-resizable">
                <ComparisonStage input={input} selectedId={selId} onSelect={setSelId} onBegin={pushHist} onLive={setMarks} selectedPhoto={selectedPhoto} onPhotoSelect={side => setSelectedPhoto(side)} onSplit={(ratio, full) => { setSplitRatio(ratio); setLayout(full ?? "split"); if (full) setSelectedPhoto(full); }} onOverflow={ids => setOverflow(o => sig(o) === sig(ids) ? o : ids)} />
              </div>
              <div className="mt-1.5 flex flex-wrap w-full items-center justify-center gap-2">
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="사진 상하 크기 조절 핸들"
                  title="위아래로 드래그해 사진 상하 크기를 조절하세요"
                  onPointerDown={startVerticalResize}
                  data-testid="handle-comparison-vertical-resize"
                  className="flex-1 min-w-[160px] max-w-[230px] h-6 rounded-full border bg-card hover:bg-accent cursor-ns-resize flex items-center justify-center gap-1 text-[11.5px] font-semibold text-foreground select-none touch-none"
                >
                  <GripHorizontal className="w-4 h-4 shrink-0" />
                  <span>상하 드래그 ({stageHeightVh}%)</span>
                </div>
                <input
                  type="range"
                  min={28}
                  max={76}
                  value={stageHeightVh}
                  onChange={e => setStageHeightVh(Number(e.target.value))}
                  aria-label="사진 상하 높이 슬라이더"
                  data-testid="slider-comparison-height"
                  className="w-24 accent-primary"
                />
                <button type="button" className="chip !min-h-7 !px-2 !text-[11.5px]" onClick={() => setStageHeightVh(v => Math.max(28, v - 8))} data-testid="button-stage-height-dec">축소</button>
                <button type="button" className="chip !min-h-7 !px-2 !text-[11.5px]" onClick={() => setStageHeightVh(52)} data-testid="button-stage-height-reset">기본</button>
                <button type="button" className="chip !min-h-7 !px-2 !text-[11.5px]" onClick={() => setStageHeightVh(v => Math.min(76, v + 8))} data-testid="button-stage-height-inc">확대</button>
              </div>
            </div>

            {(bImg?.error || aImg?.error) && <p role="alert" className="shrink-0 text-[11.5px] text-destructive" data-testid="text-source-error">선택한 원본 파일을 열 수 없습니다. 다른 사진을 선택하거나 01 폴더 새로고침을 눌러 주세요.</p>}
            {overflow.length > 0 && <p role="alert" className="shrink-0 text-[11.5px] text-destructive" data-testid="text-overflow">글자 {overflow.length}개가 상자를 넘습니다. 상자를 키우거나 글자 크기를 줄여 주세요.</p>}
          </section>

          {/* 우측 패널: 카테고리 박스 2(도구 모음) → 박스 3(안내 문구·전송) → 박스 4(저장·복귀 하단 바) */}
          <aside className="flex flex-col min-h-0 gap-2.5 lg:overflow-y-auto pr-0.5" data-testid="comparison-message-panel">
            {/* 카테고리 박스 2: [도구 모음 박스 — 기본 문구 위 상단 배치] */}
            <div className="shrink-0 rounded-xl border-2 border-blue-200 bg-blue-50/40 p-2.5 space-y-2" data-testid="comparison-mark-toolbar">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-bold text-blue-950">도구 모음</span>
                <span className="text-[11.5px] font-semibold text-blue-900 num">{marks.length}/{MAX_MARKS}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="label text-[11.5px]">색</span>
                {[RED, BLUE, BLACK].map(c => <button key={c} type="button" aria-label={c === RED ? "빨강" : c === BLUE ? "파랑" : "검은색"} aria-pressed={(sel?.color ?? color) === c} onClick={() => { setColor(c); if (sel) patchSel({ color: c }, true); }} className="w-6 h-6 rounded-full border-[3px] bg-transparent" style={{ background: c === BLACK ? BLACK : undefined, borderColor: c === BLACK ? "#ffffff" : c, boxShadow: c === BLACK ? (sel?.color ?? color) === c ? "0 0 0 2px #111111, 0 0 0 4px #f59e0b" : "0 0 0 1px #64748b" : (sel?.color ?? color) === c ? "0 0 0 2px hsl(var(--ring))" : undefined }} data-testid={`button-color-${c === RED ? "red" : c === BLUE ? "blue" : "black"}`} />)}
                <button type="button" className="chip !min-h-8 !px-2 !text-[12px] inline-flex items-center gap-1" onClick={() => add("ellipse")} data-testid="button-add-ellipse"><Circle className="w-3.5 h-3.5 text-red-600" />원·타원</button>
                <button type="button" className="chip !min-h-8 !px-2 !text-[12px] inline-flex items-center gap-1" onClick={() => add("rectangle")} data-testid="button-add-rectangle"><Square className="w-3.5 h-3.5 text-blue-600" />사각형</button>
                <button type="button" className="chip !min-h-8 !px-2 !text-[12px] inline-flex items-center gap-1" onClick={() => add("text", "top")} data-testid="button-add-text-top"><Type className="w-3.5 h-3.5 text-indigo-600" />상단 글자</button>
                <button type="button" className="chip !min-h-8 !px-2 !text-[12px] inline-flex items-center gap-1" onClick={() => add("text", "bottom")} data-testid="button-add-text-bottom"><Type className="w-3.5 h-3.5 text-teal-600" />하단 글자</button>
                <button type="button" className="chip !min-h-8 !px-2 !text-[12px] inline-flex items-center gap-1" onClick={() => add("text", "photo")} data-testid="button-add-text-photo"><Type className="w-3.5 h-3.5 text-amber-700" />사진 글자</button>
                <button type="button" className="chip !min-h-8 !px-2 !text-[12px] inline-flex items-center gap-1" disabled={!history.length} onClick={undo} data-testid="button-comparison-undo"><Undo2 className="w-3.5 h-3.5" />되돌리기</button>
                <button type="button" className="chip !min-h-8 !px-2 !text-[12px] inline-flex items-center gap-1 text-destructive" disabled={!sel} onClick={remove} data-testid="button-comparison-delete"><Trash2 className="w-3.5 h-3.5" />삭제</button>
              </div>
              {sel?.kind === "text" && (
                <div className="rounded-lg border-2 border-primary/35 bg-card p-2 space-y-1.5" data-testid="panel-selected-mark">
                  <span className="label text-[11.5px]">선택된 사진 위 글자 수정</span>
                  <textarea className="field !text-[13px]" rows={2} maxLength={300} data-korean-text="true" lang="ko" inputMode="text" value={sel.text} onFocus={pushHist} onChange={e => patchSel({ text: e.target.value })} aria-label="표시 글자" data-testid="input-mark-text" />
                  <Slider label="글자 크기" v={sel.fontSize} min={8} max={96} on={v => patchSel({ fontSize: v })} start={pushHist} tid="font-size" />
                  {overflow.includes(sel.id) && <p className="text-[11px] text-destructive">글자가 상자를 넘습니다.</p>}
                </div>
              )}
            </div>

            {/* 카테고리 박스 3: [안내 문구 · 전송 박스] */}
            <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50/35 p-2.5 space-y-2.5" data-testid="box-comparison-message-send">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-bold text-emerald-950">안내 문구 · 전송</span>
                <button type="button" className="chip !min-h-7 !px-2.5 !text-[11.5px]" onClick={() => setMessage(defaultMessage(order, itemName, store).replace("왼쪽은 세탁 전, 오른쪽은 세탁 후 사진입니다. 표시한 부분을 중심으로 확인해 주세요.", photoCaption))} data-testid="button-message-default">기본 문구</button>
              </div>
              <textarea className="field text-[13px] leading-relaxed bg-card" rows={4} maxLength={3000} data-korean-text="true" lang="ko" inputMode="text" value={message} onChange={e => setMessage(e.target.value)} aria-label="고객 안내 문구" data-testid="input-comparison-message" />
              <div className="rounded-lg border bg-card p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="font-semibold text-foreground">저장 위치: 02_세탁전후사진 (원본 보존)</span>
                  {saved && <span className={`rounded px-1.5 py-0.5 font-bold ${savedFresh ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>{savedFresh ? "저장 완료" : "수정됨·재저장 필요"}</span>}
                </div>
                {saved && <p className="text-[11px] text-muted-foreground break-all" data-testid="text-saved-path">{saved.photo.archivePath}</p>}
                <button
                  type="button"
                  disabled={!hasAnySavedComparison || saving}
                  onClick={openOnCustomerScreen}
                  className="w-full min-h-10 rounded-md border-2 border-blue-700 bg-blue-50 text-blue-950 text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 hover:bg-blue-100 disabled:opacity-45"
                  data-testid="button-comparison-customer-display"
                >
                  <Images className="w-4 h-4 shrink-0" />고객 전용 창 큰 화면으로 보기
                </button>
              </div>
              <MessageActions recipient={order.customerPhone} text={saved?.photo.comparisonDraft?.message ?? message} image={savedImage} disabled={!savedFresh || saving} />
              {reopenable.length > 0 && (
                <div className="rounded-lg border bg-card/80 p-2">
                  <div className="label mb-1 text-[11.5px]">저장된 비교 결과 다시 열기 ({reopenable.length}건)</div>
                  <div className="flex flex-wrap gap-1">{reopenable.map((p, index) => <button type="button" key={p.id} onClick={() => reopen(p)} disabled={saving} className="chip !min-h-7 !px-2 !text-[11.5px]" aria-label={`저장된 비교 결과 ${index + 1} 열기`} data-testid={`button-reopen-${p.id}`}>저장본 {index + 1}</button>)}</div>
                </div>
              )}
            </div>

            {/* 카테고리 박스 4: [저장 · 복귀 하단 바] */}
            <div className="mt-auto shrink-0 rounded-xl border-2 border-slate-300 bg-card p-2.5 flex items-center gap-2.5" data-testid="comparison-bottom-actions">
              <button type="button" className="chip flex-1 !min-h-12 !px-3 !text-[14px] font-bold" onClick={tryClose} disabled={saving} data-testid="button-comparison-close">고객 카드로 돌아가기</button>
              <button
                type="button"
                disabled={!!lock || saving}
                onClick={() => void save()}
                className="flex-[2] min-h-12 px-6 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[16px] font-extrabold shadow-md ring-2 ring-emerald-600/30 inline-flex items-center justify-center gap-2 disabled:opacity-45 active:scale-[.98] transition-transform"
                data-testid="button-comparison-save"
              >
                <Save className="w-5 h-5 shrink-0" />
                <span>{saving ? "저장 중..." : "전후 사진 저장"}</span>
              </button>
            </div>
          </aside>
        </div>
      </DialogContent>
      {settings && <>
        <CaptureSetupDialog order={order} open={setup} onOpenChange={setSetup} footKey={settings.footswitchKey} defaultKind="comparison" onStart={t => { setSetup(false); setStudio(t); }} />
        {studio && <CaptureStudio order={order} initial={studio} footKey={settings.footswitchKey} open onClose={() => { void handleCaptureClose(); }} />}
      </>}
    </Dialog>
  );
}

function Slider({ label, v, min, max, on, start, tid }: { label: string; v: number; min: number; max: number; on: (v: number) => void; start: () => void; tid: string }) {
  return <label className="flex items-center gap-2 text-[12px]"><span className="w-16 shrink-0 text-muted-foreground">{label}</span>
    <input type="range" min={min} max={max} value={v} onPointerDown={start} onKeyDown={start} onChange={e => on(Number(e.target.value))} className="flex-1 accent-[hsl(var(--primary))]" aria-label={label} data-testid={`input-mark-${tid}`} />
    <span className="num w-9 text-right">{v}</span></label>;
}

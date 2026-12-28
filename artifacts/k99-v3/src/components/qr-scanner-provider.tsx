import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useAssignStorageLocation, useOpenOrderPhotoFolder, useUpdateOrder, type Order } from "@workspace/api-client-react";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/k99";
import {
  classifyGarmentScanAction,
  isEditableElement,
  keyEventToAscii,
  parseQrScanPayload,
  QR_AUTO_READY_DELAY_MS,
  QR_FOCUS_READY_CUSTOMER_EVENT,
  QR_READY_FOCUS_STORAGE_KEY,
  restoreEditableValue,
  type QrScanEvent,
} from "@/lib/qr-scanner";
import { itemLocation, locationLabel, locationTone } from "@/lib/storage-location";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ArrowRight, FolderOpen, Images, PackageCheck, Trash2 } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export interface PendingZoneScan {
  scanId: string;
  receipt: string;
  item: string;
  orderId?: string;
  customerName?: string;
  itemName?: string;
  currentLocation?: string;
}

export interface OrderScanCheck {
  totalScanned: number;
  byItem: Record<string, number>;
}

interface QrScannerContextValue {
  pendingBatch: PendingZoneScan[];
  clearPendingBatch: () => void;
  registerLookupDialog: (closeFn: () => void) => () => void;
  registerActiveOrderDialog: (orderId: string) => () => void;
  /** 고객 카드의 위치 지정 모드. 켜져 있는 동안 모든 스캔을 넘겨받는다. */
  registerLocationMode: (handler: (event: QrScanEvent) => void) => () => void;
  getOrderScanCheck: (orderId: string) => OrderScanCheck | undefined;
  clearOrderScanCheck: (orderId: string) => void;
  processScanPayload: (raw: string, allowBareZone?: boolean) => void;
}

const QrScannerContext = createContext<QrScannerContextValue | null>(null);

export function useQrScanner() {
  const ctx = useContext(QrScannerContext);
  if (!ctx) throw new Error("useQrScanner는 QrScannerProvider 안에서만 사용할 수 있습니다.");
  return ctx;
}

function findMatchingOrder(orders: Order[], receipt: string): Order | undefined {
  const normalized = receipt.trim();
  const active = orders.find(o => !o.archivedAt && (o.number === normalized || o.id === normalized));
  return active ?? orders.find(o => o.number === normalized || o.id === normalized);
}

function findMatchingItem(order: Order, itemKey: string) {
  const normalized = itemKey.trim();
  if (!normalized) return order.items[0];
  return order.items.find(i => i.id === normalized) ?? order.items.find(i => i.name === normalized);
}

export function QrScannerProvider({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const refresh = useRefresh();
  const [, setLocation] = useLocation();
  const assignLocation = useAssignStorageLocation();
  const locationModeRef = useRef<((event: QrScanEvent) => void) | null>(null);
  const updateOrder = useUpdateOrder();
  const openFolder = useOpenOrderPhotoFolder();
  const { toast } = useToast();

  const [pendingBatch, setPendingBatch] = useState<PendingZoneScan[]>([]);
  const [scanChecks, setScanChecks] = useState<Record<string, OrderScanCheck>>({});
  const [photoViewer, setPhotoViewer] = useState<{ orderId: string; itemId?: string } | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);

  const lookupCloseRef = useRef<(() => void) | null>(null);
  const activeOrderIdRef = useRef<string | null>(null);
  const pendingBatchRef = useRef<PendingZoneScan[]>([]);
  pendingBatchRef.current = pendingBatch;
  const ordersRef = useRef<Order[]>([]);
  ordersRef.current = ws.data?.orders ?? [];
  const zoneAssigningRef = useRef(false);
  const autoReadyTimersRef = useRef(new Map<string, number>());
  const autoReadyInFlightRef = useRef(new Set<string>());

  const cancelAutoReadyTimer = useCallback((orderId: string) => {
    const existing = autoReadyTimersRef.current.get(orderId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      autoReadyTimersRef.current.delete(orderId);
    }
  }, []);

  useEffect(() => () => {
    autoReadyTimersRef.current.forEach(timer => window.clearTimeout(timer));
    autoReadyTimersRef.current.clear();
  }, []);

  const scheduleAutoReady = useCallback((orderId: string, delayMs = QR_AUTO_READY_DELAY_MS) => {
    // 같은 주문의 추가 태그 스캔 시 기존 4초 타이머를 리셋해 연속 스캔·장소 QR 입력 여유를 확보한다.
    cancelAutoReadyTimer(orderId);
    const timer = window.setTimeout(async () => {
      autoReadyTimersRef.current.delete(orderId);
      // 장소 QR 일괄 저장이 진행 중이면 SQLite 경합을 피하기 위해 잠시 뒤로 재예약
      if (zoneAssigningRef.current) {
        scheduleAutoReady(orderId, 600);
        return;
      }
      const latest = ordersRef.current.find(o => o.id === orderId);
      if (!latest || classifyGarmentScanAction(latest) !== "auto-ready") return;
      if (autoReadyInFlightRef.current.has(orderId)) return;
      autoReadyInFlightRef.current.add(orderId);
      try {
        await updateOrder.mutateAsync({ id: orderId, data: { status: "ready" } });
        await refresh();
        toast({
          title: `${latest.customerName} · 완성 출고 대기로 자동 전환`,
          description: `${latest.number} 주문이 세탁·검수에서 완성 출고 대기로 이동했습니다.`,
        });
      } catch (error) {
        toast({
          variant: "destructive",
          title: "완성 출고 대기 자동 전환 실패",
          description: errMsg(error),
        });
      } finally {
        autoReadyInFlightRef.current.delete(orderId);
      }
    }, delayMs);
    autoReadyTimersRef.current.set(orderId, timer);
  }, [cancelAutoReadyTimer, refresh, toast, updateOrder]);

  const registerLookupDialog = useCallback((closeFn: () => void) => {
    lookupCloseRef.current = closeFn;
    return () => {
      if (lookupCloseRef.current === closeFn) lookupCloseRef.current = null;
    };
  }, []);

  const registerActiveOrderDialog = useCallback((orderId: string) => {
    activeOrderIdRef.current = orderId;
    return () => {
      if (activeOrderIdRef.current === orderId) activeOrderIdRef.current = null;
    };
  }, []);

  const registerLocationMode = useCallback((handler: (event: QrScanEvent) => void) => {
    locationModeRef.current = handler;
    setPendingBatch([]);
    setPhotoViewer(null);
    return () => {
      if (locationModeRef.current === handler) locationModeRef.current = null;
    };
  }, []);

  const clearPendingBatch = useCallback(() => setPendingBatch([]), []);
  const clearOrderScanCheck = useCallback((orderId: string) => {
    setScanChecks(prev => {
      if (!prev[orderId]) return prev;
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  }, []);

  const getOrderScanCheck = useCallback((orderId: string) => scanChecks[orderId], [scanChecks]);

  const recordOrderScan = useCallback((order: Order, itemKey: string) => {
    const matchedItem = findMatchingItem(order, itemKey);
    const totalPieces = order.items.reduce((sum, i) => sum + i.quantity, 0);
    setScanChecks(prev => {
      const current = prev[order.id] ?? { totalScanned: 0, byItem: {} };
      const id = matchedItem?.id ?? itemKey;
      const prevForItem = current.byItem[id] ?? 0;
      const maxForItem = matchedItem?.quantity ?? 1;
      if (prevForItem >= maxForItem) {
        toast({
          title: `${order.customerName} · 이미 확인 완료된 품목입니다`,
          description: matchedItem
            ? `${matchedItem.name} (${prevForItem}/${maxForItem}벌 확인됨)`
            : order.number,
        });
        return prev;
      }
      const nextByItem = { ...current.byItem, [id]: prevForItem + 1 };
      const nextTotal = Math.min(
        totalPieces,
        order.items.reduce((sum, item) => sum + Math.min(item.quantity, nextByItem[item.id] ?? 0), 0)
          + (matchedItem ? 0 : 1),
      );
      const remaining = Math.max(0, totalPieces - nextTotal);
      toast({
        title: remaining === 0
          ? `${order.customerName} · 전체 ${totalPieces}벌 모두 확인 완료`
          : `${order.customerName} · 전체 ${totalPieces}벌 중 ${nextTotal}벌 확인 (${remaining}벌 남음)`,
        description: matchedItem
          ? `${matchedItem.name}${itemLocation(matchedItem) ? ` · ${locationLabel(itemLocation(matchedItem))}` : ""}`
          : order.number,
      });
      return { ...prev, [order.id]: { totalScanned: nextTotal, byItem: nextByItem } };
    });
  }, [toast]);

  const handleZoneAssign = useCallback(async (location: string) => {
    const label = locationLabel(location);
    const batch = pendingBatchRef.current;
    if (!batch.length) {
      toast({
        title: `${label} 스캔됨`,
        description: "먼저 의류 태그를 1벌 이상 스캔한 뒤 위치 바코드를 찍어 주세요.",
      });
      return;
    }

    // 대기 목록 전체가 이미 같은 구역에 배정되어 있으면 불필요한 중복 저장을 막고 안내
    const alreadySameAll = batch.every(entry => entry.currentLocation === location);
    if (alreadySameAll) {
      setPendingBatch([]);
      toast({
        title: `이미 ${label}에 보관 중인 의류입니다`,
        description: "다른 위치로 옮기려면 의류 태그 스캔 후 옮길 위치 바코드를 스캔해 주세요.",
      });
      return;
    }

    const movedEntries = batch.filter(entry => entry.currentLocation && entry.currentLocation !== location);
    // 장소 QR 저장 중 4초 완성 전환 타이머와 동시 쓰기 충돌을 막기 위해 해당 주문 타이머를 잠시 정지
    const affectedOrderIds = [...new Set(batch.map(entry => entry.orderId).filter((id): id is string => Boolean(id)))];
    const pausedAutoReadyIds = affectedOrderIds.filter(id => autoReadyTimersRef.current.has(id));
    pausedAutoReadyIds.forEach(cancelAutoReadyTimer);
    zoneAssigningRef.current = true;
    try {
      const result = await assignLocation.mutateAsync({
        data: {
          location,
          items: batch.map(entry => ({ receipt: entry.receipt, item: entry.item })),
        },
      });
      await refresh();
      setPendingBatch([]);

      if (movedEntries.length > 0) {
        const prevLabels = [...new Set(movedEntries.map(e => locationLabel(e.currentLocation!)))].join("·");
        toast({
          title: `보관 위치 이동 완료 (${prevLabels} → ${label} · ${result.updatedCount}벌)`,
          description: result.notFound.length
            ? `${result.updatedCount}벌 변경됨 · 미일치 ${result.notFound.length}건 제외`
            : `${prevLabels}에서 ${label} 위치로 보관 위치가 변경되었습니다.`,
        });
      } else {
        toast({
          title: `${label} 일괄 저장 완료 (${result.updatedCount}벌)`,
          description: result.notFound.length
            ? `${result.updatedCount}벌 저장됨 · 미일치 ${result.notFound.length}건 제외`
            : `대기 목록 ${result.updatedCount}벌이 모두 ${label}에 저장되었습니다.`,
        });
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: `${label} 저장 실패`,
        description: errMsg(error),
      });
    } finally {
      zoneAssigningRef.current = false;
      // 보관 위치 저장 완료 후 세탁·검수 상태인 주문들의 4초 완성 전환 타이머를 안전하게 재가동
      for (const orderId of pausedAutoReadyIds) {
        const current = ordersRef.current.find(o => o.id === orderId);
        if (current && classifyGarmentScanAction(current) === "auto-ready") {
          scheduleAutoReady(orderId);
        }
      }
    }
  }, [assignLocation, cancelAutoReadyTimer, refresh, scheduleAutoReady, toast]);

  const handleParsedEvent = useCallback((event: QrScanEvent) => {
    if (locationModeRef.current) {
      locationModeRef.current(event);
      return;
    }
    if (event.kind !== "garment") {
      void handleZoneAssign(event.kind === "zone" ? event.zone : event.location);
      return;
    }

    const orders = ordersRef.current;
    const matchedOrder = findMatchingOrder(orders, event.receipt);

    // 1) 검수·출고 고객 카드가 직접 열려 있고 같은 접수의 의류 태그를 연속 스캔한 경우: 출고/확인 수량 누적
    if (activeOrderIdRef.current && matchedOrder && matchedOrder.id === activeOrderIdRef.current) {
      recordOrderScan(matchedOrder, event.item);
      return;
    }

    if (!matchedOrder) {
      toast({
        variant: "destructive",
        title: "일치하는 접수를 찾지 못했습니다",
        description: `접수번호 ${event.receipt}`,
      });
      return;
    }

    const matchedItem = findMatchingItem(matchedOrder, event.item);
    const itemKey = matchedItem?.id ?? event.item;
    const action = classifyGarmentScanAction(matchedOrder);

    // 2) 의류 태그 스캔 시 Windows 사진 폴더는 자동으로 열지 않는다.
    //    - 완성 출고 대기(ready) 상태 태그 스캔: 접수창(/)으로 이동·활성화하고 해당 고객 카드를 포커스/오픈
    //    - 세탁·검수(received|washing) 상태 태그 스캔: 4초 타이머 후 완성 출고 대기(ready)로 자동 전환 예약
    if (action === "open-ready-intake") {
      setPhotoViewer(null);
      const focusDetail = { customerId: matchedOrder.customerId, orderId: matchedOrder.id, at: Date.now() };
      try {
        window.sessionStorage.setItem(QR_READY_FOCUS_STORAGE_KEY, JSON.stringify(focusDetail));
      } catch { /* ignore */ }
      setLocation("/");
      window.dispatchEvent(new CustomEvent(QR_FOCUS_READY_CUSTOMER_EVENT, { detail: focusDetail }));
    } else {
      setPhotoViewer({ orderId: matchedOrder.id, itemId: matchedItem?.id });
      if (action === "auto-ready") {
        scheduleAutoReady(matchedOrder.id);
      }
    }

    // 3) 절대 보존: 단건·다수 누적 스캔 후 장소(A·B·C·D) QR 스캔 시 보관 위치 일괄 저장·이동 대기 목록 유지
    const entry: PendingZoneScan = {
      scanId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      receipt: event.receipt,
      item: itemKey,
      orderId: matchedOrder.id,
      customerName: matchedOrder.customerName,
      itemName: matchedItem?.name ?? itemKey,
      currentLocation: matchedItem ? itemLocation(matchedItem) || undefined : undefined,
    };

    setPendingBatch(prev => {
      const duplicated = prev.some(
        existing => existing.receipt === entry.receipt && existing.item === entry.item,
      );
      if (duplicated) {
        toast({
          title: "이미 보관 위치 대기 목록에 있습니다",
          description: `${entry.customerName ? `${entry.customerName} · ` : ""}${entry.itemName}${entry.currentLocation ? ` (현재 ${locationLabel(entry.currentLocation)})` : ""} — 옮길 위치 바코드를 스캔해 주세요.`,
        });
        return prev;
      }
      const next = [...prev, entry];
      toast({
        title: entry.currentLocation
          ? `보관 위치 이동 대기 · ${next.length}벌 (현재 ${locationLabel(entry.currentLocation)})`
          : `보관 위치 대기 · ${next.length}벌 스캔됨`,
        description: action === "auto-ready"
          ? `${entry.customerName ? `${entry.customerName} · ` : ""}${entry.itemName} — 위치 바코드로 일괄 저장 가능 · 4초 후 완성 출고 대기로 자동 전환`
          : action === "open-ready-intake"
            ? `${entry.customerName ? `${entry.customerName} · ` : ""}${entry.itemName} — 완성 출고 대기 고객 카드를 접수창에 열었습니다.`
            : `${entry.customerName ? `${entry.customerName} · ` : ""}${entry.itemName} — 위치 바코드를 스캔하면 ${entry.currentLocation ? "새 위치로 변경" : "일괄 저장"}됩니다.`,
      });
      return next;
    });
  }, [handleZoneAssign, recordOrderScan, scheduleAutoReady, setLocation, toast]);

  const processScanPayload = useCallback((raw: string, allowBareZone = true) => {
    const parsed = parseQrScanPayload(raw, { allowBareZone });
    if (parsed) handleParsedEvent(parsed);
  }, [handleParsedEvent]);

  // 전역 NETUM 무선 QR 스캐너 HID 키보드 리스너 (한글/영문 키보드 상태 무관 + 입력칸 깨진 글자 복원)
  useEffect(() => {
    let buffer = "";
    let lastAt = 0;
    let jsonMode = false;
    let startedAt = 0;
    let editableTarget: EventTarget | null = null;
    let editableSnapshot = "";

    const reset = () => {
      buffer = "";
      lastAt = 0;
      jsonMode = false;
      startedAt = 0;
      editableTarget = null;
      editableSnapshot = "";
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Shift" || e.key === "CapsLock" || e.key === "HangulMode") return;

      const now = Date.now();
      const editable = isEditableElement(e.target);

      // 입력창에서 한글 IME 조합 중일 때는 전역 스캐너 리스너가 키 이벤트를 가로채지 않는다.
      if (editable && !jsonMode && (e.isComposing || e.keyCode === 229 || e.key === "Process")) return;

      const timeoutMs = jsonMode ? 350 : 180;
      if (buffer && now - lastAt > timeoutMs) {
        reset();
      }

      const isEnter = e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter";
      if (isEnter) {
        const elapsed = now - startedAt;
        const candidate = buffer;
        const wasJson = jsonMode;
        const snapTarget = editableTarget;
        const snapValue = editableSnapshot;
        reset();

        if (candidate) {
          const parsed = parseQrScanPayload(candidate, { allowBareZone: !editable && elapsed <= 250 });
          if (parsed) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (snapTarget) restoreEditableValue(snapTarget, snapValue);
            else if (editable) restoreEditableValue(e.target, "");
            handleParsedEvent(parsed);
            return;
          }
          if (wasJson) {
            e.preventDefault();
            if (snapTarget) restoreEditableValue(snapTarget, snapValue);
            return;
          }
        }

        // 한글 IME 조합으로 keydown 가로채기를 빠져나가 입력칸에 직접 깨진 JSON/QR 문자열이 들어간 경우에도 복구·파싱
        if (editable && (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          const fieldValue = e.target.value;
          if (fieldValue && fieldValue.includes("{") && fieldValue.includes("}")) {
            const start = fieldValue.lastIndexOf("{");
            const end = fieldValue.lastIndexOf("}");
            if (start >= 0 && end > start) {
              const maybeQr = fieldValue.slice(start, end + 1);
              const parsedFromField = parseQrScanPayload(maybeQr, { allowBareZone: false });
              if (parsedFromField) {
                e.preventDefault();
                e.stopImmediatePropagation();
                const prefix = fieldValue.slice(0, start);
                restoreEditableValue(e.target, prefix);
                handleParsedEvent(parsedFromField);
                return;
              }
            }
          }
        }
        return;
      }

      const ch = keyEventToAscii(e);
      if (!ch) return;

      // '{'로 시작하는 JSON 스캔은 입력칸 포커스 여부와 무관하게 즉시 가로채고 직전 입력칸 값 보관
      if (!buffer && ch === "{") {
        buffer = "{";
        jsonMode = true;
        startedAt = now;
        lastAt = now;
        if (editable && (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          editableTarget = e.target;
          editableSnapshot = e.target.value;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      if (jsonMode) {
        buffer += ch;
        lastAt = now;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (buffer.length > 512) reset();
        return;
      }

      if (!editable) {
        if (!buffer) startedAt = now;
        buffer += ch;
        lastAt = now;
        if (buffer.length > 64) reset();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [handleParsedEvent]);

  const viewerOrder = photoViewer ? ws.data?.orders.find(o => o.id === photoViewer.orderId) : undefined;
  const viewerItem = viewerOrder && photoViewer?.itemId
    ? viewerOrder.items.find(i => i.id === photoViewer.itemId)
    : undefined;
  const viewerPhotos = viewerOrder
    ? [...viewerOrder.photos].sort((a, b) => {
        if (photoViewer?.itemId) {
          const aMatch = a.itemId === photoViewer.itemId ? 0 : 1;
          const bMatch = b.itemId === photoViewer.itemId ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }
        return b.createdAt.localeCompare(a.createdAt);
      })
    : [];

  return (
    <QrScannerContext.Provider
      value={{
        pendingBatch,
        clearPendingBatch,
        registerLookupDialog,
        registerActiveOrderDialog,
        registerLocationMode,
        getOrderScanCheck,
        clearOrderScanCheck,
        processScanPayload,
      }}
    >
      {children}

      {/* 의류 태그 QR 1회 스캔 시 즉시 열리는 고객 세탁 사진 전면 보기 창 (구역 QR 스캔과 충돌 없음) */}
      {viewerOrder && (
        <Dialog open onOpenChange={open => { if (!open) setPhotoViewer(null); }}>
          <DialogContent
            className="w-[96vw] max-w-5xl max-h-[92dvh] overflow-y-auto bg-card p-4 sm:p-5"
            data-testid="dialog-qr-photo-viewer"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <div>
                <DialogTitle className="flex flex-wrap items-center gap-2 text-xl font-black">
                  <Images className="h-5 w-5 text-blue-800" />
                  <span>{viewerOrder.customerName} 님 세탁 사진</span>
                  <span className="num text-base font-bold text-muted-foreground">({viewerOrder.number})</span>
                  {viewerItem && itemLocation(viewerItem) && (
                    <span
                      data-testid="badge-viewer-storage-zone"
                      className={`inline-flex items-center rounded border px-2 py-0.5 text-sm font-black ${locationTone(itemLocation(viewerItem))}`}
                    >
                      현재 {locationLabel(itemLocation(viewerItem))}
                    </span>
                  )}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-sm font-semibold">
                  {viewerItem ? `스캔 품목: ${viewerItem.name} · ` : ""}
                  뒤이어 위치 바코드(구역 QR 포함)를 스캔하면 이 창을 닫지 않고도 바로 위치가 지정·변경됩니다.
                </DialogDescription>
              </div>
              <button
                type="button"
                className="chip inline-flex items-center gap-1.5"
                disabled={folderBusy}
                data-testid="button-viewer-open-folder"
                onClick={async () => {
                  setFolderBusy(true);
                  try {
                    const r = await openFolder.mutateAsync({ id: viewerOrder.id });
                    const ok = r.state === "opened" || r.state === "prepared";
                    toast({
                      variant: ok ? "default" : "destructive",
                      title: ok ? "사진 폴더를 열었습니다" : r.state === "local-required" ? "매장 PC에서만 폴더를 열 수 있습니다" : "사진 폴더를 열지 못했습니다",
                      description: r.message,
                    });
                  } catch (e) {
                    toast({ variant: "destructive", title: "사진 폴더를 열지 못했습니다", description: errMsg(e) });
                  } finally {
                    setFolderBusy(false);
                  }
                }}
              >
                <FolderOpen className="h-4 w-4 text-amber-900" />
                {folderBusy ? "여는 중" : "PC 사진 폴더 열기"}
              </button>
            </div>

            {viewerPhotos.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2" data-testid="grid-qr-viewer-photos">
                {viewerPhotos.map(photo => (
                  <figure key={photo.id} className="overflow-hidden rounded-lg border bg-black/5">
                    <img
                      src={`${BASE}/api/photos/${encodeURIComponent(photo.id)}`}
                      alt={`${viewerOrder.customerName} ${photo.kind === "comparison" ? "비교" : "접수"} 사진`}
                      className="max-h-[56vh] w-full object-contain bg-slate-950"
                    />
                    <figcaption className="flex items-center justify-between px-3 py-1.5 text-xs font-semibold text-muted-foreground">
                      <span>{photo.kind === "comparison" ? "완성·비교 사진" : "접수 사진"}</span>
                      <span className="num">{photo.createdAt.slice(0, 16).replace("T", " ")}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border-2 border-dashed p-8 text-center text-base font-bold text-muted-foreground">
                이 접수에 저장된 사진이 아직 없습니다. 매장 PC에 저장된 폴더가 있다면 위의 [PC 사진 폴더 열기] 버튼으로 바로 확인할 수 있습니다.
              </div>
            )}

            <div className="flex justify-end">
              <button type="button" className="chip" onClick={() => setPhotoViewer(null)}>닫기</button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* 평소에는 숨김(새 아이콘 없음). 의류 태그를 1벌 이상 스캔했을 때만 대기 목록 패널 표시 */}
      {pendingBatch.length > 0 && (
        <aside
          role="status"
          aria-live="polite"
          data-testid="panel-qr-zone-batch"
          className="fixed bottom-4 right-4 z-[85] w-[min(92vw,440px)] rounded-xl border-4 border-blue-900 bg-white p-4 shadow-2xl text-slate-950"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-lg font-black text-blue-950">
              <PackageCheck className="h-6 w-6 shrink-0 text-blue-800" />
              보관 위치 지정·이동 대기 · <span className="num">{pendingBatch.length}</span>벌
            </p>
            <button
              type="button"
              onClick={clearPendingBatch}
              data-testid="button-clear-qr-batch"
              className="chip !min-h-9 !px-2.5 !text-sm inline-flex items-center gap-1"
            >
              <Trash2 className="h-4 w-4" />비우기
            </button>
          </div>
          <p className="mt-1 text-sm font-bold text-slate-700">
            행거의 <strong>위치 바코드(A~D 구역 QR 포함)</strong>를 1회 스캔하면 아래 의류가 일괄 저장·이동됩니다.
          </p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm">
            {pendingBatch.map((item, idx) => (
              <li key={item.scanId} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                  <span className="truncate">
                    {idx + 1}. {item.customerName ? `${item.customerName} · ` : ""}{item.itemName}
                  </span>
                  {item.currentLocation && (
                    <span className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-0.5 text-[11px] font-black ${locationTone(item.currentLocation)}`}>
                      {locationLabel(item.currentLocation)}
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  )}
                </span>
                <span className="num shrink-0 text-xs text-slate-600">{item.receipt}</span>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </QrScannerContext.Provider>
  );
}

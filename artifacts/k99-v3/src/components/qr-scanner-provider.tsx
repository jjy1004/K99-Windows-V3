import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useAssignStorageZones, type Order } from "@workspace/api-client-react";
import { useRefresh, useWorkspace } from "@/hooks/use-k99";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/k99";
import {
  isEditableElement,
  keyEventToAscii,
  parseQrScanPayload,
  ZONE_STYLE,
  type QrScanEvent,
  type StorageZone,
} from "@/lib/qr-scanner";
import { PackageCheck, Trash2 } from "lucide-react";

export interface PendingZoneScan {
  scanId: string;
  receipt: string;
  item: string;
  orderId?: string;
  customerName?: string;
  itemName?: string;
  currentZone?: StorageZone;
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
  return order.items.find(i => i.id === normalized) ?? order.items.find(i => i.name === normalized);
}

export function QrScannerProvider({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const refresh = useRefresh();
  const assignZones = useAssignStorageZones();
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [pendingBatch, setPendingBatch] = useState<PendingZoneScan[]>([]);
  const [scanChecks, setScanChecks] = useState<Record<string, OrderScanCheck>>({});

  const lookupCloseRef = useRef<(() => void) | null>(null);
  const activeOrderIdRef = useRef<string | null>(null);
  const pendingBatchRef = useRef<PendingZoneScan[]>([]);
  pendingBatchRef.current = pendingBatch;
  const ordersRef = useRef<Order[]>([]);
  ordersRef.current = ws.data?.orders ?? [];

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
          ? `${matchedItem.name}${matchedItem.storageZone ? ` · ${ZONE_STYLE[matchedItem.storageZone].label}` : ""}`
          : order.number,
      });
      return { ...prev, [order.id]: { totalScanned: nextTotal, byItem: nextByItem } };
    });
  }, [toast]);

  const handleZoneAssign = useCallback(async (zone: StorageZone) => {
    const batch = pendingBatchRef.current;
    if (!batch.length) {
      toast({
        title: `${ZONE_STYLE[zone].label} 스캔됨`,
        description: "먼저 의류 태그 QR을 1벌 이상 스캔한 뒤 구역 QR을 찍어 주세요.",
      });
      return;
    }
    try {
      const result = await assignZones.mutateAsync({
        data: {
          zone,
          items: batch.map(entry => ({ receipt: entry.receipt, item: entry.item })),
        },
      });
      await refresh();
      setPendingBatch([]);
      toast({
        title: `${ZONE_STYLE[zone].label} 일괄 저장 완료 (${result.updatedCount}벌)`,
        description: result.notFound.length
          ? `${result.updatedCount}벌 저장됨 · 미일치 ${result.notFound.length}건 제외`
          : `대기 목록 ${result.updatedCount}벌이 모두 ${ZONE_STYLE[zone].label}에 저장되었습니다.`,
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: `${ZONE_STYLE[zone].label} 저장 실패`,
        description: errMsg(error),
      });
    }
  }, [assignZones, refresh, toast]);

  const handleParsedEvent = useCallback((event: QrScanEvent) => {
    if (event.kind === "zone") {
      void handleZoneAssign(event.zone);
      return;
    }

    const orders = ordersRef.current;
    const matchedOrder = findMatchingOrder(orders, event.receipt);

    // 1) '고객 접수 조회'가 열린 상태: 주문 상태에 따라 세탁 검수 또는 완성 의류 출고 고객 카드 자동 열기
    if (lookupCloseRef.current) {
      if (!matchedOrder) {
        toast({
          variant: "destructive",
          title: "일치하는 접수를 찾지 못했습니다",
          description: `접수번호 ${event.receipt}`,
        });
        return;
      }
      const matchedItem = findMatchingItem(matchedOrder, event.item);
      if (matchedOrder.status === "draft") {
        toast({
          title: `${matchedOrder.customerName} · 가접수 상태`,
          description: `접수번호 ${matchedOrder.number}는 아직 가접수 상태입니다. 접수 완료 후 검수·출고에서 열 수 있습니다.`,
        });
        return;
      }
      const closeLookup = lookupCloseRef.current;
      closeLookup();
      recordOrderScan(matchedOrder, event.item);
      const itemQuery = matchedItem ? `&scannedItem=${encodeURIComponent(matchedItem.id)}` : "";
      if (matchedOrder.status === "received" || matchedOrder.status === "washing") {
        setLocation(`/inspection?focus=${encodeURIComponent(matchedOrder.id)}${itemQuery}`);
      } else if (matchedOrder.status === "ready") {
        setLocation(`/delivery?focus=${encodeURIComponent(matchedOrder.id)}${itemQuery}`);
      } else {
        setLocation(`/delivery?view=history&focus=${encodeURIComponent(matchedOrder.id)}${itemQuery}`);
      }
      return;
    }

    // 2) 검수·출고 고객 카드가 열려 있고, 같은 접수의 의류 태그를 연속 스캔한 경우: 출고/확인 수량 누적
    if (activeOrderIdRef.current && matchedOrder && matchedOrder.id === activeOrderIdRef.current) {
      recordOrderScan(matchedOrder, event.item);
      return;
    }

    // 3) 평소 화면: 보관 구역 지정 대기 목록에 누적 (1벌 이상 연속 스캔 → A·B·C·D 구역 QR 1회 스캔으로 일괄 저장)
    const matchedItem = matchedOrder ? findMatchingItem(matchedOrder, event.item) : undefined;
    const entry: PendingZoneScan = {
      scanId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      receipt: event.receipt,
      item: event.item,
      orderId: matchedOrder?.id,
      customerName: matchedOrder?.customerName,
      itemName: matchedItem?.name ?? event.item,
      currentZone: matchedItem?.storageZone,
    };
    setPendingBatch(prev => {
      const duplicated = prev.some(
        existing => existing.receipt === entry.receipt && existing.item === entry.item,
      );
      if (duplicated) {
        toast({
          title: "이미 보관 구역 대기 목록에 있습니다",
          description: `${entry.customerName ? `${entry.customerName} · ` : ""}${entry.itemName} (현재 ${prev.length}벌 대기 중)`,
        });
        return prev;
      }
      const next = [...prev, entry];
      toast({
        title: `보관 구역 대기 ${next.length}벌 스캔됨`,
        description: `${entry.customerName ? `${entry.customerName} · ` : ""}${entry.itemName} — A·B·C·D 구역 QR을 스캔하면 일괄 저장됩니다.`,
      });
      return next;
    });
  }, [handleZoneAssign, recordOrderScan, setLocation, toast]);

  const processScanPayload = useCallback((raw: string, allowBareZone = true) => {
    const parsed = parseQrScanPayload(raw, { allowBareZone });
    if (parsed) handleParsedEvent(parsed);
  }, [handleParsedEvent]);

  // 전역 NETUM 무선 QR 스캐너 HID 키보드 리스너
  useEffect(() => {
    let buffer = "";
    let lastAt = 0;
    let jsonMode = false;
    let startedAt = 0;

    const reset = () => {
      buffer = "";
      lastAt = 0;
      jsonMode = false;
      startedAt = 0;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Shift" || e.key === "CapsLock" || e.key === "HangulMode" || e.key === "Process") {
        // IME Process 상태에서도 e.code로 영문/기호 복원 시도
        if (e.key !== "Process") return;
      }

      const now = Date.now();
      const editable = isEditableElement(e.target);

      // 입력 간격이 길면 이전 버퍼 초기화 (JSON 스캔 중에는 무선 지터를 고려해 350ms 허용)
      const timeoutMs = jsonMode ? 350 : 180;
      if (buffer && now - lastAt > timeoutMs) {
        reset();
      }

      const isEnter = e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter";
      if (isEnter) {
        if (!buffer) return;
        const elapsed = now - startedAt;
        const candidate = buffer;
        const wasJson = jsonMode;
        reset();

        const parsed = parseQrScanPayload(candidate, { allowBareZone: !editable && elapsed <= 250 });
        if (parsed) {
          e.preventDefault();
          e.stopImmediatePropagation();
          handleParsedEvent(parsed);
        } else if (wasJson) {
          e.preventDefault();
        }
        return;
      }

      const ch = keyEventToAscii(e);
      if (!ch) return;

      // '{'로 시작하는 JSON 스캔은 입력칸 포커스 여부와 무관하게 즉시 가로채 일반 입력칸 타이핑 차단
      if (!buffer && ch === "{") {
        buffer = "{";
        jsonMode = true;
        startedAt = now;
        lastAt = now;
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

      // 일반 입력칸에 포커스가 없는 상태에서는 비-JSON 구역 QR(K99-ZONE-A, A~D 등)도 버퍼링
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

  return (
    <QrScannerContext.Provider
      value={{
        pendingBatch,
        clearPendingBatch,
        registerLookupDialog,
        registerActiveOrderDialog,
        getOrderScanCheck,
        clearOrderScanCheck,
        processScanPayload,
      }}
    >
      {children}
      {/* 평소에는 숨김(새 아이콘 없음). 의류 태그를 1벌 이상 스캔했을 때만 대기 목록 패널 표시 */}
      {pendingBatch.length > 0 && (
        <aside
          role="status"
          aria-live="polite"
          data-testid="panel-qr-zone-batch"
          className="fixed bottom-4 right-4 z-[85] w-[min(92vw,420px)] rounded-xl border-4 border-blue-900 bg-white p-4 shadow-2xl text-slate-950"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-lg font-black text-blue-950">
              <PackageCheck className="h-6 w-6 shrink-0 text-blue-800" />
              보관 구역 지정 대기 · <span className="num">{pendingBatch.length}</span>벌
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
            행거의 <strong>A · B · C · D 구역 QR</strong>을 1회 스캔하면 아래 의류가 한꺼번에 저장됩니다.
          </p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm">
            {pendingBatch.map((item, idx) => (
              <li key={item.scanId} className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold">
                  {idx + 1}. {item.customerName ? `${item.customerName} · ` : ""}{item.itemName}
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

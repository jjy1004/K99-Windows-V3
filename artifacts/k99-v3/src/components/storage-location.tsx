import { useEffect, useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { useAssignStorageLocation, type Order } from "@workspace/api-client-react";
import { useRefresh } from "@/hooks/use-k99";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/k99";
import { useQrScanner } from "@/components/qr-scanner-provider";
import { parseQrScanPayload, type QrScanEvent } from "@/lib/qr-scanner";
import { itemLocation, LOCATION_MAX, locationLabel, locationTone, normalizeLocation } from "@/lib/storage-location";

type Notice = { warn: boolean; text: string };

/** 고객 카드의 보관 위치 입력·선택·스캔 상태. active 가 false 이면 스캐너를 넘겨받지 않는다. */
export function useLocationEditor(order: Order | undefined, active: boolean) {
  const [scanMode, setScanMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const selectedRef = useRef<string[]>([]);
  const savingRef = useRef(false);
  const assign = useAssignStorageLocation(), refresh = useRefresh(), { toast } = useToast();
  const { registerLocationMode } = useQrScanner();
  const canEdit = !!order && !order.archivedAt && order.status !== "delivered";

  const select = (next: string[]) => { selectedRef.current = next; setSelected(next); };
  const say = (text: string, warn = false) => {
    setNotice({ text, warn });
    if (warn) toast({ variant: "destructive", title: "보관 위치", description: text });
  };

  const save = async (raw: string, itemIds: string[]) => {
    if (!order || !canEdit || savingRef.current || !itemIds.length) return false;
    // 입력칸에 위치 바코드를 찍은 경우 접두어를 떼고 저장한다.
    const scanned = parseQrScanPayload(raw);
    const location = scanned?.kind === "location" ? scanned.location : scanned?.kind === "zone" ? scanned.zone : normalizeLocation(raw);
    if (location.length > LOCATION_MAX) { say(`위치는 ${LOCATION_MAX}자 이내로 입력해 주세요.`, true); return false; }
    savingRef.current = true; setSaving(true);
    try {
      const result = await assign.mutateAsync({ data: { location, items: itemIds.map(item => ({ receipt: order.id, item })) } });
      await refresh();
      select([]);
      say(location ? `${locationLabel(location)}에 ${result.updatedCount}개 품목을 저장했습니다.` : `${result.updatedCount}개 품목의 위치를 해제했습니다.`);
      return true;
    } catch (error) {
      say(`위치를 저장하지 못했습니다. ${errMsg(error)}`, true);
      return false;
    } finally { savingRef.current = false; setSaving(false); }
  };

  const warnNoSelection = () => say("먼저 의류 태그를 스캔하거나 품목을 선택해 주세요.", true);

  const onScan = (event: QrScanEvent) => {
    if (!order) return;
    if (event.kind !== "garment") {
      if (!selectedRef.current.length) { warnNoSelection(); return; }
      void save(event.kind === "zone" ? event.zone : event.location, selectedRef.current);
      return;
    }
    if (event.receipt !== order.number && event.receipt !== order.id) {
      say(`다른 접수번호(${event.receipt})의 태그입니다. 선택하지 않았습니다.`, true); return;
    }
    const byName = order.items.filter(i => i.name === event.item);
    const item = order.items.find(i => i.id === event.item) ?? (byName.length === 1 ? byName[0] : undefined)
      ?? (!event.item && order.items.length === 1 ? order.items[0] : undefined);
    if (!item) { say("이 접수에서 태그의 품목을 찾지 못했습니다.", true); return; }
    if (selectedRef.current.includes(item.id)) { say(`이미 선택한 태그입니다: ${item.name}`); return; }
    select([...selectedRef.current, item.id]);
    say(`${item.name} 선택${item.quantity > 1 ? ` (같은 품목 ${item.quantity}벌은 함께 저장)` : ""}`);
  };
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const scanning = scanMode && active && canEdit;
  useEffect(() => scanning ? registerLocationMode(event => onScanRef.current(event)) : undefined, [scanning, registerLocationMode]);
  useEffect(() => { select([]); setScanMode(false); setNotice(null); }, [order?.id]);

  return {
    canEdit, saving, notice, selected, scanMode, save, warnNoSelection,
    toggle: (id: string) => select(selectedRef.current.includes(id) ? selectedRef.current.filter(x => x !== id) : [...selectedRef.current, id]),
    clearSelection: () => { select([]); setNotice(null); },
    setScanMode: (on: boolean) => { select([]); setNotice(null); setScanMode(on); },
    /** 선택한 품목이 있으면 그 품목, 없으면 접수 전체. 위치 지정 모드에서는 전체로 넓히지 않는다. */
    targets: selected.length || scanMode ? selected : order?.items.map(i => i.id) ?? [],
  };
}
type Editor = ReturnType<typeof useLocationEditor>;

/** 이름 옆 직접 입력칸 · 위치 지정 모드 */
export function LocationControls({ editor }: { editor: Editor }) {
  const [draft, setDraft] = useState("");
  if (!editor.canEdit) return null;
  const scope = editor.selected.length || editor.scanMode ? `선택 ${editor.selected.length}개` : "전체";
  const submit = async () => {
    if (!draft.trim()) return;
    if (!editor.targets.length) { editor.warnNoSelection(); setDraft(""); return; }
    if (await editor.save(draft, editor.targets)) setDraft("");
  };
  return <div className="space-y-2 rounded-lg border-2 border-slate-400 bg-slate-50 p-2.5" data-testid="box-storage-location">
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[14px] font-black">보관 위치</span>
      <input className="field !h-10 !min-h-10 !w-[150px] font-bold" value={draft} maxLength={40} placeholder="예: A-03" aria-label="보관 위치 직접 입력" data-testid="input-location"
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }} />
      <button type="button" className="chip ki-chip-ok !min-h-10 font-bold" disabled={editor.saving || !draft.trim() || !editor.targets.length} onClick={() => void submit()} data-testid="button-save-location">{scope} 저장</button>
      <button type="button" className="chip !min-h-10" disabled={editor.saving || !editor.targets.length} onClick={() => void editor.save("", editor.targets)} data-testid="button-clear-location">{scope} 위치 해제</button>
      <button type="button" className={`chip !min-h-10 ml-auto inline-flex items-center gap-1 font-bold ${editor.scanMode ? "!border-blue-900 !bg-blue-800 !text-white" : ""}`}
        aria-pressed={editor.scanMode} onClick={event => { event.currentTarget.blur(); editor.setScanMode(!editor.scanMode); }} data-testid="button-location-mode">
        <ScanLine className="h-4 w-4" />{editor.scanMode ? "위치 지정 모드 끄기" : "위치 지정 모드(스캔)"}
      </button>
    </div>
    {editor.scanMode && <div className="flex flex-wrap items-center gap-2 rounded-md border-2 border-blue-800 bg-blue-50 p-2 text-[13px] font-bold text-blue-950" data-testid="panel-location-mode">
      <span>① 의류 태그를 연속 스캔 → ② 위치 바코드를 스캔하면 저장 · 선택 <span className="num" data-testid="text-location-selected">{editor.selected.length}</span>개</span>
      <button type="button" className="chip !min-h-8 !px-2 !text-xs ml-auto" disabled={!editor.selected.length} onClick={editor.clearSelection} data-testid="button-clear-selection">선택 초기화</button>
    </div>}
    {editor.notice && <p role={editor.notice.warn ? "alert" : "status"} data-testid="text-location-notice"
      className={`text-[13px] font-bold ${editor.notice.warn ? "text-red-800" : "text-emerald-900"}`}>{editor.notice.text}</p>}
  </div>;
}

/** 품목 줄의 선택 상자·현재 위치·직접 입력 */
export function ItemLocationField({ editor, item }: { editor: Editor; item: Order["items"][number] }) {
  const saved = itemLocation(item);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved;
  const changed = draft !== null && normalizeLocation(draft) !== saved;
  const submit = async () => { if (changed && await editor.save(draft!, [item.id])) setDraft(null); };
  if (!editor.canEdit) return saved ? <span className={`mt-1 inline-block rounded border px-1.5 text-[12px] font-extrabold ${locationTone(saved)}`} data-testid={`badge-zone-${item.id}`}>{locationLabel(saved)}</span> : null;
  return <span className="mt-1 flex flex-wrap items-center gap-1.5">
    <label className="inline-flex items-center gap-1 text-[12px] font-bold">
      <input type="checkbox" className="h-5 w-5" checked={editor.selected.includes(item.id)} onChange={() => editor.toggle(item.id)} data-testid={`checkbox-location-${item.id}`} />선택
    </label>
    <input className={`field !h-8 !min-h-8 !w-[96px] !px-2 !py-0.5 font-extrabold ${saved ? locationTone(saved) : ""}`} value={value} maxLength={40} placeholder="위치" aria-label={`${item.name} 보관 위치`} data-testid={`input-item-location-${item.id}`}
      onChange={e => setDraft(e.target.value)}
      onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }} />
    {changed && <button type="button" className="chip !min-h-8 !px-2 !text-xs font-bold" disabled={editor.saving} onClick={() => void submit()} data-testid={`button-save-item-location-${item.id}`}>저장</button>}
  </span>;
}

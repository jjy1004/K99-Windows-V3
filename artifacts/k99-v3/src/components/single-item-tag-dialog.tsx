import { useRef, useState, type CSSProperties } from "react";
import { getWorkspace, getGetWorkspaceQueryKey, useUpdateOrder, usePrintSilentItemTag, useGetCaptureCompletion, getCaptureCompletion, completeCaptureIntake, type Order, type Workspace } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/k99";
import { silentTagPages } from "@/lib/silent-tag-image";
import { singleItemTagHtml, tagItemStamp } from "@/lib/single-item-tag";
import { Check } from "lucide-react";
import { TAG_COLORS, TAG_MATERIALS, tagItemOptions, validTagOptions, tagItemCardColors } from "@/lib/single-item-tag-options";
import { TagRecoveryButton } from "@/components/tag-recovery";
import { POWER_RESET, SLOW_PRINT_MS } from "@/lib/tag-recovery";
import "./single-item-tag-dialog.css";

const printable = (order: Order) => !order.archivedAt && !order.inspectionErrorAt && ["draft", "received", "washing"].includes(order.status);

export function SingleItemTagDialog({ initial, onUpdated, onComplete, onClose }: {
  initial: Order; onUpdated: (order: Order) => void; onComplete: (order: Order) => void; onClose: () => void;
}) {
  const [order, setOrder] = useState(initial);
  const [selected, setSelected] = useState(initial.items[0]?.id ?? "");
  const [material, setMaterial] = useState(() => tagItemOptions(initial.items[0]).material);
  const [color, setColor] = useState(() => tagItemOptions(initial.items[0]).color);
  const [unitIndex, setUnitIndex] = useState(1);
  const [touched, setTouched] = useState({ material: false, color: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const lock = useRef(false);
  const update = useUpdateOrder(), print = usePrintSilentItemTag(), client = useQueryClient();
  const item = order.items.find(candidate => candidate.id === selected);
  const completion = useGetCaptureCompletion(initial.id, { query: { refetchInterval: 2000, retry: false } });
  const units = completion.data?.tagUnits ?? [];
  const complete = completion.data?.allIssued === true;
  const selectedUnit = units.find(unit => unit.itemId === selected && unit.unitIndex === unitIndex);
  const selectedConfirmed = selectedUnit?.state === "submitted";
  const loaded = completion.isSuccess && !completion.isError && !!completion.data.tagUnits;
  const validSelection = validTagOptions(material, color);
  const locked = busy || !loaded;
  const loadConfirmations = () => { void completion.refetch(); };
  const adopt = (next: Order) => {
    setOrder(next);
    client.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? {
      ...old, orders: old.orders.some(candidate => candidate.id === next.id)
        ? old.orders.map(candidate => candidate.id === next.id ? next : candidate) : [next, ...old.orders],
    } : old);
    onUpdated(next);
  };
  const currentOrder = async () => {
    const workspace = await getWorkspace();
    const current = workspace.orders.find(candidate => candidate.id === initial.id);
    if (!current || current.customerId !== initial.customerId || !printable(current))
      throw new Error("현재 발행·검수 처리할 수 없는 접수입니다. 접수 상태를 다시 확인해 주세요.");
    return { workspace, current };
  };
  const transfer = async (prefetchedStatus?: Awaited<ReturnType<typeof getCaptureCompletion>>) => {
    const { current } = await currentOrder();
    adopt(current);
    const status = prefetchedStatus ?? await getCaptureCompletion(initial.id);
    if (!status.allIssued) throw new Error("전체 품목·수량의 태그 발행을 먼저 확인해 주세요. 접수는 그대로 유지했습니다.");
    const saved = await completeCaptureIntake(initial.id, { source: "tag-button", expectedOrderStamp: status.orderStamp });
    const latest = await getWorkspace(); client.setQueryData(getGetWorkspaceQueryKey(), latest);
    onComplete(saved);
  };
  const printSelected = async () => {
    if (lock.current || locked || !item || selectedUnit?.state !== "available") return;
    if (!validSelection) { setError("표시된 색상·소재 중에서 선택하거나 선택을 해제해 주세요."); return; }
    lock.current = true; setBusy(true); setError(""); setNotice("");
    const slow = window.setTimeout(() => setError(`${POWER_RESET} 출력 응답이 늦어지고 있습니다.`), SLOW_PRINT_MS);
    // 발행 단계의 실패만 전원 리셋을 먼저 안내한다.
    let sending = false;
    try {
      const { workspace, current } = await currentOrder();
      const source = current.items.find(candidate => candidate.id === selected);
      if (!source) { adopt(current); throw new Error("선택한 품목이 변경되었습니다. 다시 선택해 주세요."); }
      const saved = touched.material || touched.color ? await update.mutateAsync({ id: current.id, data: {
        items: current.items.map(candidate => candidate.id === selected ? { ...candidate,
          ...(touched.material ? { material } : {}), ...(touched.color ? { color } : {}) } : candidate),
      } }) : current;
      adopt(saved);
      const pages = await silentTagPages(singleItemTagHtml(saved, selected, workspace.settings), { labelPrinter: workspace.settings.labelPrinter });
      if (pages.length !== 1) throw new Error("세로 태그 한 장을 준비하지 못했습니다. 출력하지 않았습니다.");
      sending = true;
      const printed = await print.mutateAsync({ id: saved.id, itemId: selected, data: { silent: true, pages, itemStamp: tagItemStamp(saved.items.find(i => i.id === selected)!), unitIndex } });
      if (!["submitted", "already-submitted"].includes(printed.state)) throw new Error(printed.message);
      sending = false;
      window.clearTimeout(slow);
      setError("");
      setTouched({ material: false, color: false });
      // 인쇄 성공 확인 후 서버의 전체 발행 상태를 검증하고, 전량 발행이 끝났으면 기존 보안 가드(completeCaptureIntake)를 거쳐 자동 접수 완료·세탁 검수 이관
      const status = await getCaptureCompletion(saved.id);
      if (status.allIssued) {
        try {
          await transfer(status);
          return;
        } catch (transferError) {
          setError(`${errMsg(transferError)} · 태그 출력 기록은 유지되었으며 아래 「접수 완료」 버튼으로 다시 시도할 수 있습니다.`);
          return;
        }
      }
      const nextUnits = status.tagUnits ?? [];
      const nextSameItem = nextUnits.find(u => u.itemId === selected && u.state === "available");
      if (nextSameItem) {
        setUnitIndex(nextSameItem.unitIndex);
      } else {
        const nextOther = nextUnits.find(u => u.state === "available");
        if (nextOther) {
          const nextItem = saved.items.find(i => i.id === nextOther.itemId);
          setSelected(nextOther.itemId);
          setUnitIndex(nextOther.unitIndex);
          if (nextItem) {
            const opts = tagItemOptions(nextItem);
            setMaterial(opts.material); setColor(opts.color);
          }
        }
      }
      setNotice(`${unitIndex}번 태그를 발행했습니다. 남은 수량 발행을 마치면 자동으로 접수 완료·세탁 검수로 이관됩니다.`);
    } catch (e) { setError(sending ? `${POWER_RESET} ${errMsg(e)}` : errMsg(e)); }
    finally { window.clearTimeout(slow); void completion.refetch(); lock.current = false; setBusy(false); }
  };
  const retryTransfer = async () => {
    if (lock.current || locked || !complete) return;
    lock.current = true; setBusy(true); setError("");
    try { await transfer(); }
    catch (e) { setError(`${errMsg(e)} · 출력 확인은 유지됩니다.`); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="k99-single-item-tags max-w-3xl bg-card">
      <DialogTitle>품목별 태그 발행</DialogTitle>
      <DialogDescription>{order.customerName} · {order.number} · 첫 품목이 바로 선택됩니다. 색상·소재는 선택 사항이며 비워 두어도 30×45mm 세로 태그 1장을 발행할 수 있습니다.</DialogDescription>
      <p className="text-lg font-bold" data-testid="text-tag-progress">발행 완료 {units.filter(unit => unit.state === "submitted").length} / {order.items.reduce((sum, row) => sum + row.quantity, 0)}장</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2" aria-label="발행할 세탁물 품목">
          {order.items.map((candidate, index) => {
            const active = selected === candidate.id, colors = tagItemCardColors(index, active);
            return <button key={candidate.id} type="button" disabled={locked}
            className="k99-tag-item-card w-full rounded-md border-2 p-3 text-left disabled:opacity-60"
            style={{ "--tag-item-background": colors.background, "--tag-item-border": colors.border } as CSSProperties}
            aria-pressed={selected === candidate.id} data-testid={`button-tag-item-${candidate.id}`}
            onClick={() => {
              setSelected(candidate.id);
              const options = tagItemOptions(candidate);
              setMaterial(options.material); setColor(options.color);
              setUnitIndex(units.find(unit => unit.itemId === candidate.id && unit.state === "available")?.unitIndex ?? 1);
              setTouched({ material: false, color: false });
              setError(""); setNotice("");
            }}>
            <strong>{candidate.name}</strong><span className="ml-2">{candidate.quantity}점</span>
            {active && <span className="ml-2 font-extrabold" aria-label="현재 선택된 품목">✓ 선택됨</span>}
            <span className="block text-sm">{units.filter(unit => unit.itemId === candidate.id && unit.state === "submitted").length} / {candidate.quantity}장 발행</span>
          </button>; })}
        </div>
        <div className="space-y-3">
          {!item ? <p>발행할 품목 1개를 선택해 주세요.</p> : <>
            <p className="font-semibold">{item.name} · 이번 발행 {unitIndex}번 1장</p>
            <div className="grid max-h-40 grid-cols-3 gap-2 overflow-auto" aria-label="수량별 발행 상태">
              {Array.from({ length: item.quantity }, (_, i) => {
                const number = i + 1, row = units.find(unit => unit.itemId === item.id && unit.unitIndex === number);
                return <button key={number} type="button" className={`chip !h-12 font-bold ${unitIndex === number ? "!border-4 !border-primary" : ""}`}
                  aria-pressed={unitIndex === number} disabled={locked} onClick={() => setUnitIndex(number)} data-testid={`button-tag-unit-${number}`}>
                  {number}번 {row?.state === "submitted" ? "완료" : row?.state === "uncertain" ? "확인 필요" : "미발행"}
                </button>;
              })}
            </div>
            {(item.material && !TAG_MATERIALS.includes(item.material) || item.color && !TAG_COLORS.includes(item.color)) && <p>기존 소재·색상은 선택을 바꾸지 않으면 그대로 유지합니다.</p>}
            <fieldset disabled={locked || selectedConfirmed} data-testid="select-tag-color">
              <legend className="font-semibold">색상 · 선택 사항</legend>
              <div className="mt-1 grid grid-cols-2 gap-2">{TAG_COLORS.map(value => <label key={value}
                className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 p-2 font-bold ${color === value ? "border-primary bg-accent text-accent-foreground" : "border-border"}`}>
                <input type="radio" name={`tag-color-${order.id}`} value={value} checked={color === value} onChange={() => { setColor(value); setTouched(old => ({ ...old, color: true })); }} className="h-5 w-5 accent-primary" />{value}
              </label>)}</div>
              <button type="button" className="chip mt-2" disabled={!color} onClick={() => { setColor(""); setTouched(old => ({ ...old, color: true })); }} data-testid="button-clear-tag-color">색상 선택 해제</button>
            </fieldset>
            <fieldset disabled={locked || selectedConfirmed} data-testid="select-tag-material">
              <legend className="font-semibold">소재 · 선택 사항</legend>
              <div className="mt-1 grid grid-cols-2 gap-2">{TAG_MATERIALS.map(value => <label key={value}
                className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 p-2 font-bold ${material === value ? "border-primary bg-accent text-accent-foreground" : "border-border"}`}>
                <input type="radio" name={`tag-material-${order.id}`} value={value} checked={material === value} onChange={() => { setMaterial(value); setTouched(old => ({ ...old, material: true })); }} className="h-5 w-5 accent-primary" />{value}
              </label>)}</div>
              <button type="button" className="chip mt-2" disabled={!material} onClick={() => { setMaterial(""); setTouched(old => ({ ...old, material: true })); }} data-testid="button-clear-tag-material">소재 선택 해제</button>
            </fieldset>
            <button type="button" className="chip !h-12 w-full font-bold" disabled={locked || selectedUnit?.state !== "available" || !validSelection} onClick={() => void printSelected()} data-testid="button-print-single-tag">
              {busy ? "처리 중" : selectedConfirmed ? "발행 완료된 품목" : "선택 품목 태그 1장 발행"}
            </button>
            <button type="button" className="chip" disabled={busy} onClick={loadConfirmations}>촬영·사진 없는 발행 상태 다시 조회</button>
          </>}
        </div>
      </div>
      <button type="button" className="flex min-h-16 w-full items-center justify-center gap-3 rounded-xl bg-emerald-700 p-4 text-2xl font-black text-white disabled:opacity-40" disabled={locked || !complete} onClick={() => void retryTransfer()} data-testid="button-retry-tag-transfer"><Check className="h-8 w-8" />접수 완료</button>
      <TagRecoveryButton orderId={order.id} />
      {!loaded && <button type="button" className="chip" onClick={loadConfirmations}>발행 확인 기록 다시 읽기</button>}
      {error && <p role="alert" className="text-destructive" data-testid="text-single-tag-error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <p className="text-sm text-muted-foreground">수량 번호를 선택해 한 장씩 발행합니다. 전체 수량 발행 뒤 아래 「접수 완료」를 눌러야 세탁 검수로 이동합니다. 실제 출력물은 프린터에서 확인해 주세요.</p>
      <button type="button" className="chip" disabled={busy} onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}

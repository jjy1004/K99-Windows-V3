import { useEffect, useRef, useState, type CSSProperties } from "react";
import { getWorkspace, getGetWorkspaceQueryKey, useUpdateOrder, usePrintSilentItemTag, type Order, type Workspace } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/k99";
import { silentTagPages } from "@/lib/silent-tag-image";
import { issueSingleItemTag } from "@/lib/single-item-tag-silent";
import { allTagsConfirmed, readTagConfirmations, tagItemConfirmed, writeTagConfirmation, type TagConfirmations } from "@/lib/single-item-tag";
import { TAG_COLORS, TAG_MATERIALS, tagItemOptions, validTagOptions, tagItemCardColors } from "@/lib/single-item-tag-options";
import "./single-item-tag-dialog.css";

const printable = (order: Order) => !order.archivedAt && !order.inspectionErrorAt && ["draft", "received", "washing"].includes(order.status);

export function SingleItemTagDialog({ initial, onUpdated, onComplete, onClose }: {
  initial: Order; onUpdated: (order: Order) => void; onComplete: (order: Order) => void; onClose: () => void;
}) {
  const [order, setOrder] = useState(initial);
  const [selected, setSelected] = useState(initial.items[0]?.id ?? "");
  const [material, setMaterial] = useState(() => tagItemOptions(initial.items[0]).material);
  const [color, setColor] = useState(() => tagItemOptions(initial.items[0]).color);
  const [confirmed, setConfirmed] = useState<TagConfirmations>({});
  const [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const lock = useRef(false);
  const update = useUpdateOrder(), print = usePrintSilentItemTag(), client = useQueryClient();
  const item = order.items.find(candidate => candidate.id === selected);
  const complete = allTagsConfirmed(order.items, confirmed);
  const selectedConfirmed = !!item && tagItemConfirmed(item, confirmed);
  const validSelection = validTagOptions(material, color);
  const locked = busy || !loaded;
  const loadConfirmations = () => {
    try { setConfirmed(readTagConfirmations(window.localStorage, initial.id)); setLoaded(true); setError(""); }
    catch (e) { setError(errMsg(e)); setLoaded(false); }
  };
  useEffect(loadConfirmations, [initial.id]);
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
  const transfer = async (progress: TagConfirmations) => {
    const { current } = await currentOrder();
    adopt(current);
    if (!allTagsConfirmed(current.items, progress)) throw new Error("품목 정보가 변경되었거나 미확인 태그가 있습니다. 목록에서 확인해 주세요.");
    if (current.status === "draft") {
      try { await update.mutateAsync({ id: current.id, data: { status: "received" } }); }
      catch (e) {
        const recovered = await currentOrder();
        if (recovered.current.status === "draft") throw e;
        adopt(recovered.current);
      }
    }
    const latest = await getWorkspace();
    const saved = latest.orders.find(candidate => candidate.id === initial.id);
    if (!saved || saved.archivedAt || saved.inspectionErrorAt || !["received", "washing"].includes(saved.status) || !allTagsConfirmed(saved.items, progress))
      throw new Error("검수 이동 결과를 확인하지 못했습니다. 태그를 재인쇄하지 말고 이동을 다시 시도해 주세요.");
    client.setQueryData(getGetWorkspaceQueryKey(), latest);
    onComplete(saved);
  };
  const printSelected = async () => {
    if (lock.current || locked || !item || selectedConfirmed) return;
    if (!validSelection) { setError("표시된 색상·소재 중에서 선택하거나 선택을 해제해 주세요."); return; }
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const { workspace, current } = await currentOrder();
      const source = current.items.find(candidate => candidate.id === selected);
      if (!source) { adopt(current); throw new Error("선택한 품목이 변경되었습니다. 다시 선택해 주세요."); }
      const saved = await update.mutateAsync({ id: current.id, data: {
        items: current.items.map(candidate => candidate.id === selected ? { ...candidate, material, color } : candidate),
      } });
      adopt(saved);
      const progress = await issueSingleItemTag(saved, selected, workspace.settings, confirmed, {
        pages: silentTagPages, print: request => print.mutateAsync(request),
      });
      writeTagConfirmation(window.localStorage, initial.id, progress);
      setConfirmed(progress);
      if (allTagsConfirmed(saved.items, progress)) {
        try { await transfer(progress); }
        catch (e) { setError(`${errMsg(e)} · 대기열에 전달한 태그를 다시 인쇄하지 말고 검수 이동을 다시 시도해 주세요.`); }
      } else setNotice("선택 품목의 태그를 인쇄창 없이 대기열에 전달했습니다. 다음 품목을 선택해 주세요.");
    } catch (e) { setError(errMsg(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  const retryTransfer = async () => {
    if (lock.current || locked || !complete) return;
    lock.current = true; setBusy(true); setError("");
    try { await transfer(confirmed); }
    catch (e) { setError(`${errMsg(e)} · 출력 확인은 유지됩니다.`); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="k99-single-item-tags max-w-3xl bg-card">
      <DialogTitle>품목별 태그 발행</DialogTitle>
      <DialogDescription>{order.customerName} · {order.number} · 첫 품목이 바로 선택됩니다. 색상·소재는 선택 사항이며 비워 두어도 30×60mm 세로 태그 1장을 발행할 수 있습니다.</DialogDescription>
      <p className="text-sm font-semibold" data-testid="text-tag-progress">발행 완료 {order.items.filter(candidate => tagItemConfirmed(candidate, confirmed)).length} / {order.items.length}개</p>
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
              setError(""); setNotice("");
            }}>
            <strong>{candidate.name}</strong><span className="ml-2">{candidate.quantity}점</span>
            {active && <span className="ml-2 font-extrabold" aria-label="현재 선택된 품목">✓ 선택됨</span>}
            <span className="block text-sm">{tagItemConfirmed(candidate, confirmed) ? "발행 완료" : "미발행"}</span>
          </button>; })}
        </div>
        <div className="space-y-3">
          {!item ? <p>발행할 품목 1개를 선택해 주세요.</p> : <>
            <p className="font-semibold">{item.name} · 이번 발행 1장</p>
            <fieldset disabled={locked || selectedConfirmed} data-testid="select-tag-color">
              <legend className="font-semibold">색상 · 선택 사항</legend>
              <div className="mt-1 grid grid-cols-2 gap-2">{TAG_COLORS.map(value => <label key={value}
                className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 p-2 font-bold ${color === value ? "border-primary bg-accent text-accent-foreground" : "border-border"}`}>
                <input type="radio" name={`tag-color-${order.id}`} value={value} checked={color === value} onChange={() => setColor(value)} className="h-5 w-5 accent-primary" />{value}
              </label>)}</div>
              <button type="button" className="chip mt-2" disabled={!color} onClick={() => setColor("")} data-testid="button-clear-tag-color">색상 선택 해제</button>
            </fieldset>
            <fieldset disabled={locked || selectedConfirmed} data-testid="select-tag-material">
              <legend className="font-semibold">소재 · 선택 사항</legend>
              <div className="mt-1 grid grid-cols-2 gap-2">{TAG_MATERIALS.map(value => <label key={value}
                className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 p-2 font-bold ${material === value ? "border-primary bg-accent text-accent-foreground" : "border-border"}`}>
                <input type="radio" name={`tag-material-${order.id}`} value={value} checked={material === value} onChange={() => setMaterial(value)} className="h-5 w-5 accent-primary" />{value}
              </label>)}</div>
              <button type="button" className="chip mt-2" disabled={!material} onClick={() => setMaterial("")} data-testid="button-clear-tag-material">소재 선택 해제</button>
            </fieldset>
            <button type="button" className="chip !h-12 w-full font-bold" disabled={locked || selectedConfirmed || !validSelection} onClick={() => void printSelected()} data-testid="button-print-single-tag">
              {busy ? "처리 중" : selectedConfirmed ? "발행 완료된 품목" : "선택 품목 태그 1장 발행"}
            </button>
            {selectedConfirmed && <button type="button" className="chip" disabled={locked} data-testid="button-reset-tag-confirmation" onClick={() => {
              try { const progress = { ...confirmed }; delete progress[item.id]; writeTagConfirmation(window.localStorage, initial.id, progress); setConfirmed(progress); setNotice("발행 상태를 다시 확인할 수 있습니다. 이미 대기열에 전달한 태그는 중복 출력하지 않습니다."); }
              catch (e) { setError(errMsg(e)); }
            }}>선택 품목 발행 상태 다시 확인</button>}
          </>}
        </div>
      </div>
      {complete && <button type="button" className="chip !h-12 font-bold" disabled={locked} onClick={() => void retryTransfer()} data-testid="button-retry-tag-transfer">전체 발행 완료 · 검수 이동 다시 시도</button>}
      {!loaded && <button type="button" className="chip" onClick={loadConfirmations}>발행 확인 기록 다시 읽기</button>}
      {error && <p role="alert" className="text-destructive" data-testid="text-single-tag-error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <p className="text-sm text-muted-foreground">수량이 여러 점이어도 한 번 누르면 30×60mm 세로 태그 1장만 무인 출력합니다. 전체 품목을 인쇄 대기열에 전달하면 접수 완료 처리 후 세탁 검수로 이동합니다. 실제 출력물은 프린터에서 확인해 주세요.</p>
      <button type="button" className="chip" disabled={busy} onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}

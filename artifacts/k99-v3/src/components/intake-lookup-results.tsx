import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getWorkspace, updateCustomer, getGetWorkspaceQueryKey, type Customer, type Order, type Workspace } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { STATUS_LABEL, errMsg, fmtDate, fmtPhone, won } from "@/lib/k99";
import { appendLookupNote, intakeLookup, lookupNoteEntry } from "@/lib/intake-lookup";
import { CustomerPendingDetails } from "@/components/customer-pending-details";
import { manualTagHeaderLabel } from "@/components/manual-tag-numbers";

export type LookupNoteState = { dirty: boolean; saving: boolean };

export function AppendCaution({ customer, orderNumber, unavailable, close, saved, guardMemo, embedded = false, onStateChange }: {
  customer: Customer; orderNumber?: string; unavailable: boolean; close: () => void;
  saved: (customer: Customer, entry: string) => void;
  guardMemo: (id: string, entry: string) => void;
  embedded?: boolean; onStateChange?: (state: LookupNoteState) => void;
}) {
  const [text, setText] = useState(""), [error, setError] = useState(""), [saving, setSaving] = useState(false);
  const locked = useRef(false), pendingEntry = useRef<string | null>(null);
  const qc = useQueryClient();
  useEffect(() => { onStateChange?.({ dirty: !!text.trim(), saving }); }, [text, saving, onStateChange]);
  useEffect(() => () => onStateChange?.({ dirty: false, saving: false }), [onStateChange]);
  const requestClose = () => {
    if (locked.current) return;
    if (text.trim() && !window.confirm("입력한 특이사항을 저장하지 않고 닫을까요?")) return;
    close();
  };
  const save = async () => {
    if (locked.current || unavailable) return;
    locked.current = true; setSaving(true); setError("");
    try {
      const entry = pendingEntry.current ?? lookupNoteEntry(text, orderNumber);
      pendingEntry.current = entry;
      // 오래된 목록의 메모로 덮어쓰지 않고, 저장 직전 최신 고객 기록 뒤에 추가한다.
      const latest = (await getWorkspace({ signal: AbortSignal.timeout(15000) })).customers.find(c => c.id === customer.id);
      if (!latest) throw new Error("고객을 다시 조회해 주세요. 해당 고객을 찾지 못했습니다.");
      const note = appendLookupNote(latest.note, entry);
      guardMemo(customer.id, entry);
      const result = note === latest.note ? latest : await updateCustomer(customer.id, { note, expectedNote: latest.note }, { signal: AbortSignal.timeout(15000) });
      qc.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? { ...old, customers: old.customers.map(c => c.id === result.id ? { ...c, ...result } : c) } : old);
      void qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
      saved(result, entry);
    } catch (e) {
      setError(`${errMsg(e)} 입력은 유지했습니다. 응답이 끊겼다면 같은 내용으로 다시 저장해 확인하세요.`);
    } finally {
      locked.current = false; setSaving(false);
    }
  };
  const Title = embedded ? "h3" : DialogTitle, Description = embedded ? "p" : DialogDescription;
  const content = <>
      <Title className="font-bold">특이사항 추가 · {customer.name}</Title>
      <Description>{fmtPhone(customer.phone)} · 고객 공통 기록에 덧붙입니다. {orderNumber && `접수 ${orderNumber}에 관한 기록입니다. `}기존 내용과 접수·결제는 변경하지 않습니다.</Description>
      <div className="rounded-md border bg-accent/40 p-3">
        <p className="font-semibold">기존 특이사항</p>
        <p className="mt-1 whitespace-pre-wrap break-words max-h-44 overflow-y-auto" data-testid="lookup-note-history">{customer.note || "등록된 특이사항이 없습니다."}</p>
      </div>
      <label className="label" htmlFor="lookup-note-input">추가할 특이사항</label>
      <textarea id="lookup-note-input" className="field" rows={4} maxLength={2000} disabled={saving} value={text}
        onChange={e => { setText(e.target.value); pendingEntry.current = null; setError(""); }}
        placeholder="새로 남길 내용만 입력하세요." data-testid="input-lookup-note" />
      <p className="text-sm text-muted-foreground">기존 {customer.note.length.toLocaleString("ko-KR")}자 · 추가 입력 {text.length.toLocaleString("ko-KR")}자 / 날짜·접수번호 포함 총 2,000자 한도</p>
      {error && <p role="alert" className="text-destructive whitespace-pre-wrap" data-testid="error-lookup-note">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="chip" disabled={saving} onClick={requestClose}>{embedded ? "입력 닫기" : "닫기"}</button>
        <button type="button" className="chip ki-chip-ok" disabled={saving || unavailable || !text.trim()} onClick={() => void save()} data-testid="button-save-lookup-note">{saving ? "저장 중" : "특이사항 저장"}</button>
      </div>
  </>;
  if (embedded) return <section className="space-y-3 rounded-md border-2 border-amber-700 bg-amber-50 p-4" aria-label="고객 특이사항 누적 기록">{content}</section>;
  return <Dialog open onOpenChange={open => { if (!open) requestClose(); }}>
    <DialogContent className="max-w-lg bg-card max-h-[90dvh] overflow-y-auto"
      onEscapeKeyDown={e => { if (locked.current) e.preventDefault(); }}
      onPointerDownOutside={e => { if (locked.current || text.trim()) e.preventDefault(); }}>
      {content}
    </DialogContent>
  </Dialog>;
}

export function IntakeLookupResults({ open, query, customers, orders, unavailable, onClose, onPickOrder, onPickCustomer, onNoteSaved, guardMemo }: {
  open: boolean; query: string; customers: Customer[]; orders: Order[]; unavailable: boolean;
  onClose: () => void; onPickOrder: (order: Order) => void; onPickCustomer: (customer: Customer) => void;
  onNoteSaved: (customer: Customer, entry: string) => void;
  guardMemo: (id: string, entry: string) => void;
}) {
  const results = useMemo(() => intakeLookup(customers, orders, query), [customers, orders, query]);
  const [target, setTarget] = useState<{ id: string; number?: string } | null>(null);
  const [message, setMessage] = useState("");
  const targetCustomer = target ? customers.find(c => c.id === target.id) : undefined;
  return <>
    {open && !query.trim() && <p className="text-sm text-muted-foreground" role="status">이름·전화 뒷4자리·접수번호·품목명을 입력하세요.</p>}
    {open && query.trim() && <div className="space-y-2 border-t pt-2" data-testid="results-intake-lookup" aria-label="고객·접수 조회 결과">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">
          고객 {results.customers.length}{results.totalCustomers > results.customers.length ? `/${results.totalCustomers}` : ""} · 접수 {results.orders.length}{results.totalOrders > results.orders.length ? `/${results.totalOrders}` : ""}
        </p>
        <button type="button" className="chip shrink-0" onClick={onClose} data-testid="button-close-lookup">접기</button>
      </div>
      <p className="text-sm text-muted-foreground">
        {results.totalCustomers > results.customers.length || results.totalOrders > results.orders.length
          ? "검색 결과가 많아 상위 40건만 표시합니다. 동명이인이나 누락을 막으려면 이름 전체 또는 전화번호 뒷4자리를 더 입력해 주세요."
          : "각 최대 40건 · 특이사항은 고객 공통 기록에 추가합니다."}
      </p>
      {message && <p role="status" className="text-[hsl(160_45%_25%)]" data-testid="status-lookup-note">{message}</p>}
      <div className="max-h-[45dvh] overflow-y-auto space-y-3" data-testid="list-intake-lookup">
        {!results.customers.length && !results.orders.length && <p className="p-2">일치하는 고객·접수가 없습니다.</p>}
        {results.customers.length > 0 && <section aria-label="고객 조회 결과"><h3 className="font-semibold mb-1">고객</h3>
          <ul className="divide-y rounded-md border bg-card">{results.customers.map(c => <li key={c.id} className="p-2 space-y-2">
            <p><b>{c.name}</b> <span className="num">{fmtPhone(c.phone)}</span></p>
            <CustomerPendingDetails customer={c} orders={orders} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" onClick={() => onPickCustomer(c)} data-testid={`button-lookup-customer-${c.id}`}>고객 선택</button>
              <button type="button" className="chip ki-caution" onClick={() => { setMessage(""); setTarget({ id: c.id }); }} data-testid={`button-lookup-note-customer-${c.id}`}>특이사항 추가</button>
            </div>
          </li>)}</ul>
        </section>}
        {results.orders.length > 0 && <section aria-label="접수 조회 결과"><h3 className="font-semibold mb-1">접수·세탁 기록</h3>
          <ul className="divide-y rounded-md border bg-card">{results.orders.map(o => {
            const c = customers.find(row => row.id === o.customerId);
            return <li key={o.id} className="p-2 space-y-2">
              <p className="flex flex-wrap gap-x-2">{o.manualTag && <b className="num">{manualTagHeaderLabel(o)}</b>}<b className="num">{o.number}</b><span>{STATUS_LABEL[o.status]}</span><span>{o.customerName}</span></p>
              <p className="text-sm num">{fmtDate(o.createdAt)} · {fmtPhone(o.customerPhone)} · {won(o.total)}</p>
              <p className="text-sm break-words">{o.items.map(i => `${i.name}×${i.quantity}`).join(", ")}</p>
              {c?.note && <p className="text-sm whitespace-pre-wrap break-words rounded bg-accent/60 p-2">{c.note}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="chip" onClick={() => onPickOrder(o)} data-testid={`button-found-${o.id}`}>{o.status === "draft" ? "가접수 열기" : "접수 상세"}</button>
                <button type="button" className="chip ki-caution" disabled={!c} onClick={() => { setMessage(""); setTarget({ id: o.customerId, number: o.number }); }} data-testid={`button-lookup-note-order-${o.id}`}>특이사항 추가</button>
              </div>
            </li>;
          })}</ul>
        </section>}
      </div>
    </div>}
    {target && targetCustomer && <AppendCaution key={`${target.id}-${target.number ?? ""}`} customer={targetCustomer} orderNumber={target.number} unavailable={unavailable} close={() => setTarget(null)} guardMemo={guardMemo}
      saved={(c, entry) => { onNoteSaved(c, entry); setMessage(`${c.name} 고객 특이사항에 추가했습니다.`); setTarget(null); }} />}
  </>;
}

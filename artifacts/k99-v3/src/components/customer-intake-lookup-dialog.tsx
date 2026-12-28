import { useEffect, useMemo, useRef, useState } from "react";
import type { Customer, Order } from "@workspace/api-client-react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { customerReceptionLookup } from "@/lib/intake-lookup";
import { STATUS_LABEL, fmtDate, fmtPhone, won } from "@/lib/k99";
import { CustomerPendingDetails } from "@/components/customer-pending-details";
import { CustomerCommonNote, type CommonNoteState } from "@/components/customer-common-note";
import { manualTagHeaderLabel } from "@/components/manual-tag-numbers";
import { useQrScanner } from "@/components/qr-scanner-provider";
import { itemLocation, locationLabel, locationTone } from "@/lib/storage-location";
import { isKoreanComposition } from "@/lib/korean-input-policy";

/** 고객 접수 조회 + 고객 공통 특이사항(DB 동일 소스) 직접 입력·저장 */
export function CustomerIntakeLookupDialog({ customers, orders, unavailable, onClose }: {
  customers: Customer[]; orders: Order[]; unavailable: boolean; onClose: () => void;
}) {
  const { registerLookupDialog } = useQrScanner();
  const [input, setInput] = useState(""), [query, setQuery] = useState(""), [searched, setSearched] = useState(false);
  const [target, setTarget] = useState<{ id: string; number?: string } | null>(null);
  const [limit, setLimit] = useState(40);
  const [noteState, setNoteState] = useState<CommonNoteState>({ dirty: false, saving: false });
  const composing = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const result = useMemo(() => customerReceptionLookup(customers, orders, query), [customers, orders, query]);
  const active = target ? customers.find(c => c.id === target.id) : (result.customers.length === 1 ? result.customers[0] : undefined);
  const history = active ? result.orders.filter(o => o.customerId === active.id) : result.orders;
  const requestClose = () => {
    if (noteState.saving) return;
    if (noteState.dirty && !window.confirm("저장하지 않은 특이사항이 있습니다. 닫을까요?")) return;
    onClose();
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  useEffect(() => registerLookupDialog(() => requestCloseRef.current()), [registerLookupDialog]);
  const select = (id: string, number?: string) => {
    if (target?.id === id && target.number === number) return;
    if (noteState.dirty && !window.confirm("저장하지 않은 특이사항이 있습니다. 다른 고객으로 이동할까요?")) return;
    setTarget({ id, number });
  };
  const runSearch = (raw: string) => {
    if (unavailable) return;
    const next = raw.trim();
    setQuery(next);
    setSearched(true);
    setLimit(40);
    if (!next) {
      setTarget(null);
      return;
    }
    const found = customerReceptionLookup(customers, orders, next);
    const receipt = found.orders.find(order => order.number.toLocaleLowerCase() === next.toLocaleLowerCase()
      || (order.manualTag && (String(order.manualTag.customerNumber) === next || order.manualTag.items.some(i => i.numbers.includes(next)))));
    setTarget(found.customers.length === 1 ? { id: found.customers[0].id,
      number: receipt ? String(receipt.manualTag?.customerNumber ?? receipt.number) : undefined } : null);
  };
  return <Dialog open onOpenChange={open => { if (!open) requestClose(); }}>
    <DialogContent className="max-w-4xl bg-white text-slate-950 max-h-[92dvh] overflow-y-auto" data-testid="dialog-customer-intake-lookup">
      <DialogTitle>고객 접수 조회</DialogTitle>
      <DialogDescription>이름 전체·앞 두 글자, 전화번호 뒤 네 자리 또는 접수번호로 조회하세요. 조회는 현재 접수를 바꾸지 않습니다.</DialogDescription>
      <form className="flex flex-wrap gap-2" onSubmit={e => {
        e.preventDefault();
        if (composing.current) return;
        runSearch(inputRef.current?.value ?? input);
      }}>
        <label className="sr-only" htmlFor="customer-reception-query">고객명·전화 뒤 네 자리·접수번호</label>
        <input ref={inputRef} id="customer-reception-query" className="field min-w-0 flex-1" autoFocus value={input} lang="ko" inputMode="text" disabled={unavailable}
          onChange={e => setInput(e.target.value)}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={e => { composing.current = false; setInput(e.currentTarget.value); }}
          onKeyDown={e => {
            if (e.key !== "Enter") return;
            if (e.nativeEvent.isComposing || composing.current || isKoreanComposition(e)) return;
            e.preventDefault();
            runSearch(inputRef.current?.value ?? e.currentTarget.value);
          }}
          placeholder="고객 이름·전화 뒤 네 자리·접수번호" data-testid="input-customer-reception-query" />
        <button type="submit" className="chip ki-chip-ok inline-flex items-center gap-2" disabled={unavailable || !input.trim()} data-testid="button-search-customer-reception"><Search className="h-5 w-5" />조회</button>
      </form>
      {unavailable && <p role="alert" className="text-destructive">자료 연결을 확인해 주세요. 연결 오류 중에는 조회·저장할 수 없습니다.</p>}
      {searched && !query && <p role="status">검색어를 입력해 주세요.</p>}
      {searched && query && <>
        <p role="status" data-testid="status-customer-reception">고객 {result.customers.length}명 · 접수 {result.orders.length}건</p>
        {!result.customers.length && <p>일치하는 고객·접수가 없습니다.</p>}
        <div className="flex flex-wrap gap-2" aria-label="조회된 고객">
          {result.customers.slice(0, limit).map(c => <button type="button" className={`chip text-left ${target?.id === c.id ? "ki-chip-ok" : ""}`} key={c.id}
            aria-pressed={target?.id === c.id} onClick={() => select(c.id)}
            data-testid={`button-reception-customer-${c.id}`}><b>{c.name}</b> · {fmtPhone(c.phone)}</button>)}
        </div>
        {result.customers.length > 1 && !target && <p>동명이인·같은 끝번호가 있을 수 있습니다. 이름과 연락처를 확인하고 기록할 고객을 선택하세요.</p>}
        <section className="space-y-3" aria-label="조회 고객 정보와 미출고 사진">
          {(active ? [active] : result.customers.slice(0, limit)).map(c => <CustomerPendingDetails key={c.id} customer={c} orders={orders} />)}
        </section>
        {active ? (
          <CustomerCommonNote
            key={active.id}
            customer={active}
            unavailable={unavailable}
            onStateChange={setNoteState}
            idPrefix="lookup-customer-common-note"
          />
        ) : result.customers.length > 1 ? (
          <p className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 font-semibold text-amber-950">
            위 목록에서 고객을 선택하면 특이사항을 바로 입력하고 저장할 수 있습니다.
          </p>
        ) : null}
        <section className="space-y-2" aria-label="고객 접수 내역">
          <h3 className="font-bold">접수 내역 · {history.length}건</h3>
          {target && !history.length && <p>등록된 접수 이력이 없습니다.</p>}
          {history.slice(0, limit).map(order => <article key={order.id} className="rounded-md border bg-accent/30 p-3 space-y-1" data-testid={`reception-history-${order.id}`}>
            <p><b>{order.customerName}</b> · <b className="num">{manualTagHeaderLabel(order, true) ?? order.number}</b> · {STATUS_LABEL[order.status]}</p>
            <p className="num">{fmtDate(order.createdAt)} · {fmtPhone(order.customerPhone)} · {won(order.total)}</p>
            <p className="flex flex-wrap items-center gap-1.5 break-words">{order.items.map(item => (
              <span key={item.id} className="inline-flex items-center gap-1">
                <span>{item.name} × {item.quantity}</span>
                {itemLocation(item) && <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-extrabold ${locationTone(itemLocation(item))}`}>{locationLabel(itemLocation(item))}</span>}
              </span>
            ))}</p>
            {order.note && <p className="whitespace-pre-wrap break-words">당시 접수 메모: {order.note}</p>}
          </article>)}
          {(result.customers.length > limit || history.length > limit) && <button type="button" className="chip" onClick={() => setLimit(value => value + 40)}>내역 더 보기</button>}
        </section>
      </>}
      <button type="button" className="chip" onClick={requestClose}>조회 창 닫기</button>
    </DialogContent>
  </Dialog>;
}

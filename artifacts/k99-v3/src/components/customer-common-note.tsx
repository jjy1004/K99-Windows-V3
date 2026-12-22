import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetWorkspaceQueryKey, getWorkspace, updateCustomer, type Customer, type Workspace } from "@workspace/api-client-react";
import { isKoreanComposition } from "@/lib/korean-input-policy";
import { errMsg } from "@/lib/k99";

export type CommonNoteState = { dirty: boolean; saving: boolean };

/** 고객 단위 편집. 접수 저장/사진 촬영/결제에는 메모 수정 요청을 섞지 않는다. */
export function CustomerCommonNote({ customer, unavailable, onStateChange, idPrefix = "customer-common-note" }: {
  customer: Customer;
  unavailable: boolean;
  onStateChange?: (state: CommonNoteState) => void;
  idPrefix?: string;
}) {
  const [base, setBase] = useState(customer.note), [text, setText] = useState(customer.note);
  const [latest, setLatest] = useState<string | null>(null), [message, setMessage] = useState(""), [saving, setSaving] = useState(false);
  const lock = useRef(false), composing = useRef(false), ended = useRef(0);
  const qc = useQueryClient(), dirty = text !== base;
  useEffect(() => { onStateChange?.({ dirty, saving }); }, [dirty, saving, onStateChange]);
  useEffect(() => () => onStateChange?.({ dirty: false, saving: false }), [onStateChange]);
  useEffect(() => {
    if (customer.note === base || saving) return;
    if (dirty) setLatest(customer.note);
    else { setBase(customer.note); setText(customer.note); setLatest(null); }
  }, [customer.note, base, dirty, saving]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const save = async () => {
    if (lock.current || unavailable || composing.current || Date.now() - ended.current < 80) return;
    lock.current = true; setSaving(true); setMessage("");
    const sent = text;
    try {
      const result = await updateCustomer(customer.id, { note: sent, expectedNote: base, replaceNote: true }, { signal: AbortSignal.timeout(15000) });
      qc.setQueryData<Workspace>(getGetWorkspaceQueryKey(), old => old ? {
        ...old, customers: old.customers.map(c => c.id === result.id ? { ...c, ...result } : c),
      } : old);
      setBase(result.note); setText(result.note); setLatest(null);
      setMessage(result.note ? "고객 공통 특이사항을 저장했습니다." : "고객 공통 특이사항을 비웠습니다. 과거 접수 기록은 그대로 보존됩니다.");
      void qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() });
    } catch (error) {
      setMessage(`${errMsg(error)} 작성한 내용은 그대로 유지했습니다.`);
      try {
        const workspace = await getWorkspace({ signal: AbortSignal.timeout(10000) });
        qc.setQueryData(getGetWorkspaceQueryKey(), workspace);
        const current = workspace.customers.find(c => c.id === customer.id);
        if (current && current.note !== base && current.note !== sent) setLatest(current.note);
      } catch { /* 연결 복구 전에는 원문과 작성 내용을 그대로 유지한다. */ }
    } finally { lock.current = false; setSaving(false); }
  };
  return <section className="space-y-2 rounded-md border-2 border-amber-700 bg-amber-50 p-3" aria-label="고객 공통 특이사항" data-testid={idPrefix}>
    <label htmlFor={idPrefix} className="block text-lg font-bold text-amber-950">고객 특이사항</label>
    <p className="text-sm font-semibold text-slate-800">이 고객의 모든 접수에서 함께 확인하는 공통 주의사항입니다.</p>
    <textarea id={idPrefix} className="field !bg-white !text-slate-950 !text-lg !font-semibold" rows={4}
      lang="ko" inputMode="text" data-korean-text="true" value={text} disabled={saving || unavailable}
      onChange={e => { setText(e.target.value); setMessage(""); }}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={e => { composing.current = false; ended.current = Date.now(); setText(e.currentTarget.value); }}
      onKeyDown={e => { if (isKoreanComposition(e)) e.stopPropagation(); }}
      placeholder="예) 세탁물에 향이 남는 것을 싫어함" data-testid={`input-${idPrefix}`} />
    {latest !== null && <div role="alert" className="rounded border border-amber-800 bg-white p-2 space-y-2">
      <b>다른 창에서 저장된 최신 내용입니다. 작성 내용과 비교해 주세요.</b>
      <p className="whitespace-pre-wrap break-words">{latest || "특이사항 없음"}</p>
      <button type="button" className="chip" disabled={saving} onClick={() => {
        if (window.confirm("작성 내용은 유지하고, 위 최신 내용을 확인한 기준으로 다시 저장할까요?")) { setBase(latest); setLatest(null); setMessage("작성 내용은 유지했습니다. 내용을 확인하고 저장을 눌러 주세요."); }
      }}>최신 내용 확인 · 작성 내용 유지</button>
    </div>}
    {message && <p role="status" className="font-bold whitespace-pre-wrap" data-testid={`status-${idPrefix}`}>{message}</p>}
    {text.length > 100000 && <p role="alert">기존 기록은 자르지 않았습니다. 저장할 공통 특이사항을 100,000자 이내로 정리해 주세요. 과거 접수 원문은 보존됩니다.</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="chip ki-chip-ok" disabled={saving || unavailable || !dirty || latest !== null || text.length > 100000}
        onClick={() => void save()} data-testid={`button-save-${idPrefix}`}>{saving ? "저장 중" : "특이사항 저장"}</button>
      <button type="button" className="chip" disabled={saving || unavailable || !text} onClick={() => {
        if (window.confirm("고객 공통 특이사항을 비울까요? 저장을 누르면 반영됩니다. 과거 접수 기록은 삭제되지 않습니다.")) { setText(""); setMessage("입력란을 비웠습니다. 저장을 눌러 반영하세요."); }
      }} data-testid={`button-clear-${idPrefix}`}>내용 비우기</button>
    </div>
  </section>;
}

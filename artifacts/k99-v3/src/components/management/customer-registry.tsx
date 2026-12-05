import { useRef, useState } from "react";
import { useCreateCustomer, useImportCustomerProfiles, useSaveCustomerProfile, getWorkspace, type Customer, type Order, type CustomerProfileInput } from "@workspace/api-client-react";
import { useRefresh } from "@/hooks/use-k99";
import { downloadCsv, errMsg, fmtDate, PAY_LABEL, STATUS_LABEL, uid, won } from "@/lib/k99";
import { customerProfileFingerprint, exportCustomerWorkbook, readCustomerSource, previewCustomerSource, customerColumns, CUSTOMER_IMPORT_SLOTS, type CustomerSource } from "@/lib/customer-workbook";
import { runCustomerImport, type ImportReport, type ImportProgress } from "@/lib/customer-import-runner";
import { automaticCustomerPreview, skipMissingCustomerIdentities, undeliveredDisposition, type ImportOrigin } from "@/lib/customer-auto-import";
import { CUSTOMER_FILE_ACCEPT } from "@/lib/customer-file-reader";
import { CustomerPendingDetails } from "@/components/customer-pending-details";
import { CustomerImportNoticeButton } from "./customer-import-notice";
import { customerImportNotices, customerImportSummary, isCustomerImportApplied } from "@/lib/customer-import-notices";

const empty = { name: "", phone: "", address: "", note: "" };
export function CustomerRegistry({ customers, orders, onOpenOrder }: { customers: Customer[]; orders: Order[]; onOpenOrder: (id: string) => void }) {
  const create = useCreateCustomer(), edit = useSaveCustomerProfile(), upload = useImportCustomerProfiles(), refresh = useRefresh();
  const [search, setSearch] = useState(""), [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<CustomerProfileInput>(empty), [editing, setEditing] = useState(false), [status, setStatus] = useState(""), [reading, setReading] = useState(false);
  const [source, setSource] = useState<CustomerSource | null>(null), [sheet, setSheet] = useState(0), [cols, setCols] = useState<number[]>([]);
  const [preview, setPreview] = useState<ReturnType<typeof previewCustomerSource> | null>(null), [previewPage, setPreviewPage] = useState(0);
  const [chosen, setChosen] = useState<Set<number>>(new Set()), [updateExisting, setUpdateExisting] = useState(false);
  const [includeHistory, setIncludeHistory] = useState(false);
  const [importing, setImporting] = useState(false), [report, setReport] = useState<ImportReport | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [automatic, setAutomatic] = useState(true);
  const origins = useRef<ImportOrigin[]>([]);
  const importLock = useRef(false);
  const request = useRef(uid()), input = useRef<HTMLInputElement>(null);
  const busy = create.isPending || edit.isPending || upload.isPending || reading || importing;
  const filtered = customers.filter(c => !search.trim() || (/^\d{4}$/.test(search.trim())
    ? c.phone.replace(/\D/g, "").endsWith(search.trim()) : `${c.name} ${c.phone} ${c.phone.replace(/\D/g, "")}`.includes(search.trim())));
  const choose = (c?: Customer) => {
    setSelected(c?.id ?? null); setEditing(true); setStatus("");
    setForm(c ? { name: c.name, phone: c.phone, address: c.address ?? "", note: c.note, expectedProfile: customerProfileFingerprint(c) } : empty);
  };
  const save = async () => {
    if (busy) return;
    try {
      const saved = selected ? await edit.mutateAsync({ id: selected, data: form }) : await create.mutateAsync({ data: form });
      setSelected(saved.id); setForm({ name: saved.name, phone: saved.phone, address: saved.address ?? "", note: saved.note, expectedProfile: customerProfileFingerprint(saved) });
      setStatus("고객 기본 정보를 저장했습니다. 기존 접수 금액·정액권·장부는 변경하지 않았습니다."); await refresh();
    } catch (e) { setStatus(errMsg(e)); }
  };
  const read = async (file?: File) => {
    if (!file || busy || importLock.current) return;
    importLock.current = true;
    setReading(true); setStatus(""); setPreview(null); setReport(null); setProgress(null);
    setSource(null); origins.current = [];
    try {
      const s = await readCustomerSource(file);
      setSource(s); setSheet(0); setCols(customerColumns(s.sheets[0]?.table[0] ?? [], false)); request.current = uid();
      if (!automatic) { setIncludeHistory(false); return; }
      const plan = automaticCustomerPreview(s, customers);
      const selectedRows = new Set(plan.preview.rows.flatMap((_, i) => plan.preview.issues[i]!.length ? [] : [i]));
      origins.current = plan.origins;
      setPreview(plan.preview); setPreviewPage(0); setChosen(selectedRows); setIncludeHistory(true); setUpdateExisting(false);
      await processImport(plan.preview, selectedRows, true, false);
    }
    catch (e) { setStatus(errMsg(e)); }
    finally { importLock.current = false; setReading(false); if (input.current) input.current.value = ""; }
  };
  const makePreview = () => {
    if (!source) return;
    try {
      const p = previewCustomerSource(source, customers, sheet, cols, includeHistory);
      p.rows.forEach((row, i) => {
        const state = undeliveredDisposition(source.sheets[sheet]!.table[0]!, p.metadata[i]!.raw, source.sheets[sheet]!.date1904);
        if (state !== "undelivered") {
          delete row.history;
          p.metadata[i]!.cardDisposition = state === "conflict" ? "undelivered" : "not-undelivered";
          p.historyIssues[i] = state === "conflict" ? ["미출고·완료 표시 충돌 — 카드 보류"] : [];
        } else if (row.history) { row.history.status = "ready"; row.history.sourceStatus = "미출고(미수거)"; }
      });
      skipMissingCustomerIdentities(p);
      origins.current = p.lines.map(line => ({ sheet: source.sheets[sheet]!.name, header: source.sheets[sheet]!.table[0]!, line }));
      setPreview(p); setPreviewPage(0); request.current = uid(); setStatus(""); setReport(null); setProgress(null);
      setChosen(new Set(p.rows.flatMap((_, i) => !p.issues[i]?.length ? [i] : [])));
    } catch (e) { setStatus(errMsg(e)); }
  };
  const processImport = async (p: ReturnType<typeof previewCustomerSource>, selectedRows: Set<number>, history: boolean, update: boolean) => {
    setImporting(true); setReport(null);
    try {
      const r = await runCustomerImport(p, selectedRows, { requestId: request.current, updateExisting: update, includeHistory: history,
        submit: data => upload.mutateAsync({ data }), loadCustomers: async () => (await getWorkspace()).customers, progress: setProgress });
      setReport(r); setPreviewPage(0);
      setStatus(customerImportSummary(r));
      await refresh();
    } catch (e) { setStatus(`처리 결과 확인 필요: ${errMsg(e)}. 원본·미리보기는 유지했습니다.`); }
    finally { setImporting(false); }
  };
  const commit = async () => {
    if (!preview || busy || importLock.current || !window.confirm(`선택 ${chosen.size}행의 명부를 처리하고 명시적 미출고 중 날짜·품목·수량·금액이 확인된 카드만 추가할까요?\n${updateExisting && !automatic ? "선택한 기존 고객 갱신을 허용합니다." : "기존 고객은 유지합니다."}\n과거 금액은 정산 제외이며 새 수납·정액권 차감은 하지 않습니다.`)) return;
    importLock.current = true;
    try { await processImport(preview, chosen, includeHistory, !automatic && updateExisting); }
    finally { importLock.current = false; }
  };
  const visibleRows = preview?.rows.flatMap((row, index) => !report || isCustomerImportApplied(report.rows[index]?.roster) ? [{ row, index }] : []) ?? [];
  const notices = preview ? customerImportNotices(preview, report, origins.current, source?.notices) : [];
  const exportExcel = async (template = false) => { try { await exportCustomerWorkbook(customers, template); } catch (e) { setStatus(errMsg(e)); } };
  return <div className="space-y-4" data-testid="customer-registry">
    <section className="sector p-4 space-y-3">
      <h3 className="font-semibold">고객 명부 엑셀/CSV 다운로드 · 일괄 업로드</h3>
      <div className="flex flex-wrap gap-2">
        <button className="chip" onClick={() => void exportExcel()} data-testid="button-customer-xlsx">고객 명부 엑셀 다운로드</button>
        <button className="chip" onClick={() => downloadCsv("K99_고객명부.csv", ["이름", "전화번호", "주소", "특이사항"], customers.map(c => [c.name, c.phone, c.address ?? "", c.note]))} data-testid="button-customer-csv">고객 명부 CSV 다운로드</button>
        <button className="chip" onClick={() => void exportExcel(true)} data-testid="button-customer-template">표준 엑셀 양식 다운로드</button>
        <label className="chip inline-flex items-center cursor-pointer">{automatic ? "엑셀/CSV 넣고 바로 저장" : "고객 명부 엑셀/CSV 업로드"}<input ref={input} type="file" className="sr-only" accept={CUSTOMER_FILE_ACCEPT} disabled={busy} onChange={e => void read(e.target.files?.[0])} data-testid="input-customer-import" /></label>
      </div>
      <p className="text-sm text-muted-foreground">기본은 파일 선택 즉시 전체 시트를 자동 인식·저장합니다. 열 위치를 지정하지 않아도 이름·전체 전화번호가 확인된 명부부터 등록하며 기존 고객은 덮어쓰지 않습니다. 명시적 미출고·미수거 중 날짜·품목·수량·금액이 확인된 건만 완성 대기 출고 카드에 연결합니다. 완료·상태 공란은 카드 대상에서 제외하고 불완전한 이력은 원본과 함께 보류합니다. 10MB 이하 엑셀·CSV·TSV·ODS·XML·HTML 계열을 지원하며 수식·매크로·외부 링크는 실행하지 않습니다.</p>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={!automatic} disabled={busy} data-testid="checkbox-customer-import-manual" onChange={e => {
        setAutomatic(!e.target.checked); setPreview(null); setReport(null); setProgress(null); setStatus(""); origins.current = []; setIncludeHistory(false); setUpdateExisting(false);
      }} />고급: 자동 저장 대신 시트·열 대응을 수동 보완</label>
      {!preview && source?.notices?.map((notice, i) => <p className="text-sm" key={i} role="note">{notice}</p>)}
      {source && !automatic && <div className="space-y-3 rounded border p-3">
        <label className="block text-sm">가져올 시트<select className="field mt-1" disabled={busy} value={sheet} onChange={e => { const n = Number(e.target.value); setSheet(n); setCols(customerColumns(source.sheets[n]?.table[0] ?? [], false)); setIncludeHistory(false); setPreview(null); setReport(null); setProgress(null); }}>{source.sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={includeHistory} disabled={busy} onChange={e => { setIncludeHistory(e.target.checked); setPreview(null); setReport(null); setProgress(null); setStatus(""); }} data-testid="checkbox-customer-history-import" />접수·완성 출고 대기 이력도 가져오기</label>
        {includeHistory && <p className="text-sm" role="note">명시적인 미출고·미수거 중 실제 날짜·품목·수량·금액이 확인된 이력만 반영합니다. 날짜·0원·1점을 임의 생성하지 않습니다. 완료·미확인 상태는 카드 대상이 아니며 과거 금액은 정산 제외입니다.</p>}
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">{CUSTOMER_IMPORT_SLOTS.map((slot, i) => <label key={slot.label} className="text-sm font-semibold">{i + 1}. {slot.label}<select className="field mt-1" disabled={busy} value={cols[i] ?? -1} onChange={e => { setCols(c => c.map((v, n) => n === i ? Number(e.target.value) : v)); setPreview(null); setReport(null); setProgress(null); setStatus(""); }} data-testid={`select-customer-import-${i}`}><option value={-1}>{i < 2 ? "미선택·명부 보류" : "선택 안 함·건너뛰기"}</option>{source.sheets[sheet]?.table[0]?.map((h, c) => <option key={c} value={c}>{c + 1}열 · {h || "(제목 없음)"}</option>)}</select></label>)}</div>
        <button className="chip" disabled={busy} onClick={makePreview}>시트·열 대응 확인 · 미리보기</button>
        <label className="flex gap-2 items-center text-xs"><input type="checkbox" checked={updateExisting} disabled={busy} onChange={e => { setUpdateExisting(e.target.checked); setChosen(new Set()); setReport(null); setProgress(null); request.current = uid(); }} />기존 고객 갱신 허용(선택한 행만 · 빈 주소·특이사항 보존)</label>
      </div>}
      {preview && <div className="rounded border p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-lg font-bold" data-testid="text-import-preview">{report ? customerImportSummary(report) : busy ? `고객 자료 ${preview.rows.length}행을 처리하고 있습니다.` : `고객 자료 ${preview.rows.length}행을 확인했습니다.`}</p>
          <CustomerImportNoticeButton notices={notices} />
        </div>
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-base" aria-label={report ? "반영된 고객 목록" : "가져올 고객 미리보기"}>
            <thead><tr><th>{!automatic && !report ? "선택·행" : "원본 행"}</th><th>처리</th><th>이름</th><th>전화번호</th><th>{report ? "주소·최근 접수일" : "최근 접수일·상태 / 참고"}</th></tr></thead>
            <tbody>{visibleRows.slice(previewPage * 50, previewPage * 50 + 50).map(({ row: r, index: i }) => {
              const invalid = !!preview.issues[i]?.length, skipped = !!preview.metadata[i]!.skipMissingIdentity;
              const kept = report?.rows[i]?.roster === "기존 고객 유지" ? customers.find(customer => customer.id === r.expectedId) : undefined;
              return <tr className="border-t" key={i}>
                <td className="p-2 whitespace-nowrap" title={origins.current[i]?.sheet}><label>
                  {!automatic && !report && <input type="checkbox" aria-label={`${preview.lines[i]}행 선택`} checked={chosen.has(i)} disabled={busy || invalid || skipped} onChange={e => setChosen(s => { const next = new Set(s); if (e.target.checked) next.add(i); else next.delete(i); return next; })} />}
                  {!report && `${origins.current[i]?.sheet ?? ""} · `}{preview.lines[i]}행
                </label></td>
                <td className="p-2 whitespace-nowrap">{report ? report.rows[i]?.roster === "기존 고객 유지" ? "기존 유지" : "등록 완료" : skipped ? "건너뜀" : invalid ? "명부 보류" : r.expectedId ? updateExisting ? "갱신 선택 가능" : "기존 유지" : "신규 명부"}</td>
                <td className="p-2 whitespace-nowrap">{kept?.name ?? r.name}</td>
                <td className="p-2 whitespace-nowrap num">{kept?.phone ?? r.phone}</td>
                <td className="p-2 break-words">
                  {report ? <>{kept ? kept.address : r.address}<p className="num">최근 접수일: {preview.metadata[i]!.recentDate}</p></> : <>
                    <p>최근 접수일: {preview.metadata[i]!.recentDate} · 상태: {preview.metadata[i]!.sourceStatus}</p>{r.address}
                    <p className="whitespace-pre-line">{r.note}</p>
                    {r.history && <p>{STATUS_LABEL[r.history.status ?? "ready"]} · {r.history.itemName} ×{r.history.quantity} · {r.history.amount === undefined && r.history.unitPrice === undefined ? "금액 확인 불가" : won(r.history.amount ?? r.history.unitPrice! * r.history.quantity!)} · {r.history.paymentMethod ? PAY_LABEL[r.history.paymentMethod] : "결제 확인 불가"}</p>}
                  </>}
                </td>
              </tr>;
            })}</tbody>
          </table>
          {report && !visibleRows.length && <p className="p-3 text-base">이번 파일에서 반영된 고객이 없습니다. 미등록 고객 안내를 확인해 주세요.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {visibleRows.length > 50 && <><button type="button" className="chip" disabled={previewPage === 0} onClick={() => setPreviewPage(p => p - 1)}>이전</button><span className="text-base">{previewPage + 1} / {Math.ceil(visibleRows.length / 50)}</span><button type="button" className="chip" disabled={(previewPage + 1) * 50 >= visibleRows.length} onClick={() => setPreviewPage(p => p + 1)}>다음</button></>}
          {!automatic && !report && <button type="button" className="chip" disabled={busy} onClick={() => void commit()} data-testid="button-commit-customer-import">선택 {chosen.size}행 등록</button>}
        </div>
      </div>}
      {progress && busy && <div role="status" aria-live="polite" className="rounded border p-3 text-sm font-semibold" data-testid="customer-import-progress"><p>{progress.stage} · {progress.done}/{progress.total}</p><progress className="w-full" value={progress.done} max={Math.max(1, progress.total)} /></div>}
      {reading && <p role="status">파일 검증 중…</p>}{status && (!report || status !== customerImportSummary(report)) && <p role="status" className="rounded border p-3 text-sm">{status}</p>}
    </section>
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <section className="sector p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2"><input className="field flex-1 min-w-0" placeholder="고객명·전화번호·뒷번호 검색" aria-label="고객 명부 검색" value={search} onChange={e => setSearch(e.target.value)} /><button className="chip" onClick={() => choose()} data-testid="button-new-customer-profile">신규 고객 입력</button></div>
        <p className="text-xs">전체 {customers.length}명 · 검색 {filtered.length}명</p>
        {search.trim().length >= 2 && <section className="max-h-[60vh] overflow-y-auto space-y-3" aria-label="명부 검색 고객 정보와 미출고 사진" data-testid="registry-pending-results">
          {filtered.slice(0, 40).map(c => <CustomerPendingDetails key={c.id} customer={c} orders={orders} />)}
          {filtered.length > 40 && <p>고객 정보는 먼저 40명까지 표시합니다. 아래 명부에서 나머지 고객을 확인하거나 검색어를 더 입력하세요.</p>}
        </section>}
        <div className="max-h-[60vh] overflow-auto"><table className="w-full text-xs"><thead><tr><th>고객</th><th>전화번호</th><th>방문</th><th>정액권 잔액</th><th /></tr></thead><tbody>{filtered.map(c => <tr key={c.id} className="border-t"><td className="p-2">{c.name}</td><td>{c.phone}</td><td>{c.visits}</td><td>{won(c.balance)}</td><td><button className="chip" onClick={() => choose(c)} data-testid={`button-edit-profile-${c.id}`}>조회·수정</button></td></tr>)}</tbody></table></div>
      </section>
      {editing && <section className="sector p-4 space-y-3">
        <h3 className="font-semibold">{selected ? "고객 정보 수정 · 접수 이력 조회" : "신규 고객 정보 입력"}</h3>
        <form className="space-y-2" onSubmit={e => { e.preventDefault(); void save(); }}>
          <label className="block text-xs">고객명<input className="field mt-1" required maxLength={60} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} data-testid="input-profile-name" /></label>
          <label className="block text-xs">연락처<input className="field mt-1" required inputMode="tel" maxLength={30} value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} data-testid="input-profile-phone" /></label>
          <label className="block text-xs">주소<input className="field mt-1" maxLength={300} value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} data-testid="input-profile-address" /></label>
          <label className="block text-xs">고객 공통 특이사항<textarea className="field mt-1" maxLength={100000} rows={3} value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} data-testid="input-profile-note" /></label>
          <button type="submit" className="chip" disabled={busy} data-testid="button-save-customer-profile">고객 정보 저장</button>
        </form>
        {selected && <><h4 className="font-semibold text-sm">기존 접수 이력 · 금액 보존</h4><div className="max-h-80 overflow-auto space-y-2">{orders.filter(o => o.customerId === selected).map(o => <button key={o.id} className="w-full rounded border p-3 text-left text-xs" onClick={() => onOpenOrder(o.id)}>
          <b>{o.number}</b> · {fmtDate(o.createdAt)} · {STATUS_LABEL[o.status]}<br />{o.items.map(i => `${i.name} ${i.quantity}점 × ${won(i.price)}`).join(" / ")}<br />{o.historyImport ? `${o.historyImport.paymentKnown ? PAY_LABEL[o.paymentMethod] : "결제 정보 없음"} · 조회용·정산 제외 · 원본 방문수 ${o.historyImport.visits ?? "미기재"}` : PAY_LABEL[o.paymentMethod]} · {won(o.total)}{o.archivedAt && " · 삭제 보관 원본"}
        </button>)}</div></>}
      </section>}
    </div>
  </div>;
}

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getListLaundryDiaryQueryKey, getGetLaundryDiaryAiImportFileUrl, useCreateLaundryDiary, usePrepareLaundryDiaryAiImport, type LaundryDiaryAiImportFile } from "@workspace/api-client-react";
import { errMsg, uid } from "@/lib/k99";
import { isKoreanComposition } from "@/lib/korean-input-policy";
import { DIARY_LIMITS, seoulToday, validDate } from "./laundry-diary-utils";

export function useDiaryDraft() {
  const [date, setDateRaw] = useState(seoulToday);
  const [title, setTitleRaw] = useState("");
  const [body, setBodyRaw] = useState("");
  const [keywords, setKeywordsRaw] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState("");
  const [requestId, setRequestId] = useState(uid);
  const touch = () => setRequestId(uid());
  const dirty = !!(title.trim() || body.trim() || keywords.length || keywordInput.trim());
  return {
    date, title, body, keywords, keywordInput, requestId, dirty, setKeywordInput,
    setDate: (v: string) => { setDateRaw(v); touch(); },
    setTitle: (v: string) => { setTitleRaw(v); touch(); },
    setBody: (v: string) => { setBodyRaw(v); touch(); },
    setKeywords: (v: string[]) => { setKeywordsRaw(v); touch(); },
    reset: () => { setDateRaw(seoulToday()); setTitleRaw(""); setBodyRaw(""); setKeywordsRaw([]); setKeywordInput(""); setRequestId(uid()); },
  };
}
export type DiaryDraft = ReturnType<typeof useDiaryDraft>;

export function LaundryDiaryForm({ draft, onSavingChange }: { draft: DiaryDraft; onSavingChange: (v: boolean) => void }) {
  const create = useCreateLaundryDiary(), qc = useQueryClient();
  const prepare = usePrepareLaundryDiaryAiImport();
  const [aiImport, setAiImport] = useState<{ record: { id: string; title: string }; file?: LaundryDiaryAiImportFile; error?: string } | null>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const kwErr = (() => {
    const k = draft.keywordInput.normalize("NFC").trim();
    if (!k) return "";
    if (k.length > DIARY_LIMITS.keyword) return `키워드는 ${DIARY_LIMITS.keyword}자 이내로 입력해 주세요.`;
    if (draft.keywords.some(word => word.normalize("NFC").toLocaleLowerCase("ko-KR") === k.toLocaleLowerCase("ko-KR"))) return "이미 넣은 키워드입니다.";
    if (draft.keywords.length >= DIARY_LIMITS.keywords) return `키워드는 최대 ${DIARY_LIMITS.keywords}개입니다.`;
    return "";
  })();
  const addKeyword = () => {
    const k = draft.keywordInput.normalize("NFC").trim();
    if (!k || kwErr) return;
    setStatus(null);
    draft.setKeywords([...draft.keywords, k]);
    draft.setKeywordInput("");
  };
  const problems: string[] = [];
  if (!validDate(draft.date)) problems.push("날짜를 YYYY-MM-DD 형식으로 입력해 주세요.");
  if (!draft.title.trim()) problems.push("제목을 입력해 주세요.");
  if (draft.title.length > DIARY_LIMITS.title) problems.push(`제목은 ${DIARY_LIMITS.title}자 이내입니다.`);
  if (!draft.body.trim()) problems.push("본문을 입력해 주세요.");
  if (draft.body.length > DIARY_LIMITS.body) problems.push(`본문은 ${DIARY_LIMITS.body}자 이내입니다.`);
  if (draft.keywords.length < DIARY_LIMITS.minKeywords) problems.push(`서로 다른 키워드를 ${DIARY_LIMITS.minKeywords}개 이상 넣어 주세요. (현재 ${draft.keywords.length}개)`);
  if (draft.keywordInput.trim()) problems.push("입력 중인 키워드를 추가하거나 비운 뒤 저장해 주세요.");

  const prepareImport = async (record: { id: string; title: string }) => {
    setAiImport({ record });
    try {
      const file = await prepare.mutateAsync({ id: record.id });
      setAiImport({ record, file });
    } catch (e) {
      setAiImport({ record, error: errMsg(e) });
    }
  };
  const retryImport = async () => {
    if (savingRef.current || !aiImport) return;
    savingRef.current = true; setSaving(true); onSavingChange(true);
    try { await prepareImport(aiImport.record); }
    finally { savingRef.current = false; setSaving(false); onSavingChange(false); }
  };
  const save = async () => {
    if (savingRef.current) return;
    if (problems.length) { setStatus({ ok: false, text: problems[0] }); return; }
    savingRef.current = true; setSaving(true); onSavingChange(true); setStatus(null);
    try {
      const rec = await create.mutateAsync({ data: { requestId: draft.requestId, date: draft.date, title: draft.title.trim(), body: draft.body, keywords: draft.keywords } });
      await qc.invalidateQueries({ queryKey: getListLaundryDiaryQueryKey() });
      draft.reset();
      setStatus({ ok: true, text: `일기와 별도 백업 저장을 확인했습니다. (${rec.date} · ${rec.title})` });
      await prepareImport(rec);
    } catch (e) {
      setStatus({ ok: false, text: `저장·백업을 확인하지 못했습니다. 입력 내용은 그대로 있습니다. 같은 내용으로 다시 저장하면 중복 없이 처리됩니다. (${errMsg(e)})` });
    } finally {
      savingRef.current = false; setSaving(false); onSavingChange(false);
    }
  };

  return <section className="sector p-4 pl-5 space-y-3" style={{ ["--sec" as string]: "var(--sector-2)" }} aria-label="일기 쓰기" data-testid="section-diary-form">
    <h3 className="flex items-center gap-2 font-semibold text-[15px]"><span className="sector-badge">1</span>일기 쓰기</h3>
    <fieldset disabled={saving} className="space-y-3" onChange={() => setStatus(null)}>
      <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
        <label className="space-y-1 block"><span className="label">날짜 (한국 날짜)</span>
          <input type="date" className="field !h-11 !text-[15px] num" value={draft.date} onChange={e => draft.setDate(e.target.value)} data-testid="input-diary-date" /></label>
        <label className="space-y-1 block"><span className="label">제목 ({draft.title.length}/{DIARY_LIMITS.title})</span>
          <input className="field !h-11 !text-[15px]" maxLength={DIARY_LIMITS.title} value={draft.title} onChange={e => draft.setTitle(e.target.value)} placeholder="예: 울 코트 소매 보풀 처리" data-testid="input-diary-title" /></label>
      </div>
      <label className="space-y-1 block"><span className="label">본문 ({draft.body.length.toLocaleString("ko-KR")}/{DIARY_LIMITS.body.toLocaleString("ko-KR")})</span>
        <textarea className="field !text-[15px] leading-relaxed min-h-[160px]" maxLength={DIARY_LIMITS.body} value={draft.body} onChange={e => draft.setBody(e.target.value)} placeholder="작업 방법, 주의할 점, 결과를 직접 적어 주세요." data-testid="input-diary-body" /></label>
      <div className="space-y-1">
        <label className="label" htmlFor="diary-keyword-input">키워드 ({draft.keywords.length}/{DIARY_LIMITS.keywords}, 최소 {DIARY_LIMITS.minKeywords}개 · 각 {DIARY_LIMITS.keyword}자)</label>
        <div className="flex gap-2">
          <input id="diary-keyword-input" className="field !h-11 !text-[15px]" maxLength={DIARY_LIMITS.keyword + 1} value={draft.keywordInput}
            onChange={e => draft.setKeywordInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !isKoreanComposition(e)) { e.preventDefault(); addKeyword(); } }} placeholder="입력 후 추가 또는 Enter" data-testid="input-diary-keyword" />
          <button type="button" className="chip !h-11 !px-4 !text-[14px] font-semibold shrink-0 !whitespace-nowrap" onClick={addKeyword} disabled={!draft.keywordInput.trim() || !!kwErr} aria-label="키워드 추가" data-testid="button-diary-keyword-add">추가</button>
        </div>
        {kwErr && <p role="alert" className="text-[13px] text-destructive">{kwErr}</p>}
        {draft.keywords.length > 0 && <ul className="flex flex-wrap gap-2 pt-1" aria-label="넣은 키워드">
          {draft.keywords.map((k, i) => <li key={k}><button type="button" className="chip !h-9 !text-[13.5px]" data-on="true" onClick={() => { setStatus(null); draft.setKeywords(draft.keywords.filter(x => x !== k)); }} aria-label={`키워드 ${k} 빼기`} data-testid={`button-diary-keyword-remove-${i}`}>{k} &times;</button></li>)}
        </ul>}
      </div>
    </fieldset>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="ki-tool ki-tool-ok !w-auto !px-6" onClick={() => void save()} disabled={saving} aria-label="일기 저장" data-testid="button-diary-save">{saving ? (prepare.isPending ? "검토 파일 준비 중..." : "저장 중...") : "일기 저장"}</button>
      {!status && problems.length > 0 && <span className="text-[13px] text-muted-foreground" data-testid="text-diary-requirement">{problems[0]}</span>}
    </div>
    {status && <p role={status.ok ? "status" : "alert"} className={`rounded-md border p-3 text-[14px] ${status.ok ? "border-[hsl(var(--sector-2)/.5)] text-[hsl(168_40%_22%)]" : "border-destructive/40 text-destructive"}`} data-testid="status-diary-save">{status.text}</p>}
    {aiImport && <div className="rounded-md border p-3 text-[14px] space-y-2" data-testid="status-diary-ai-import">
      <p className="font-semibold break-words">최근 저장 일기: {aiImport.record.title}</p>
      {aiImport.file ? <>
        <p role="status">AI 관리자 검토용 JSON 파일 준비 완료</p>
        <p className="break-all num" data-testid="text-diary-ai-import-path">{aiImport.file.path}</p>
        <a className="chip !h-10 !px-4 inline-flex items-center" href={getGetLaundryDiaryAiImportFileUrl(aiImport.record.id)} download={aiImport.file.filename} data-testid="link-diary-ai-import-file">이 일기 검토 파일 받기</a>
        <p>AI 화면의 ‘스마트 접수 시스템의 일기 파일 불러오기’에서 선택한 뒤 검토·승인해 주세요.</p>
      </> : aiImport.error ? <>
        <p role="alert">일기·백업 저장은 완료됐습니다. AI 검토 파일 준비 실패: {aiImport.error}</p>
        <button type="button" className="chip !h-10 !px-4" onClick={() => void retryImport()} disabled={saving} data-testid="button-diary-ai-import-retry">검토 파일만 다시 준비</button>
      </> : <p role="status">AI 관리자 검토 파일 준비 중...</p>}
    </div>}
  </section>;
}

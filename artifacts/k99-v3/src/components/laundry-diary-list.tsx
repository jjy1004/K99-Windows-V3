import { useState } from "react";
import { getGetLaundryDiaryQueryKey, getGetLaundryDiaryAiImportFileUrl, useGetLaundryDiary, useListLaundryDiary, usePrepareLaundryDiaryAiImport } from "@workspace/api-client-react";
import { errMsg } from "@/lib/k99";
import { isKoreanComposition } from "@/lib/korean-input-policy";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Field = "all" | "title" | "keyword";
const FIELDS: { v: Field; label: string }[] = [{ v: "all", label: "전체" }, { v: "title", label: "제목" }, { v: "keyword", label: "키워드" }];

function DiaryDetail({ id, close }: { id: string; close: () => void }) {
  const q = useGetLaundryDiary(id, { query: { enabled: !!id, queryKey: getGetLaundryDiaryQueryKey(id) } });
  const prepare = usePrepareLaundryDiaryAiImport();
  const r = q.data;
  return <Dialog open onOpenChange={o => { if (!o) close(); }}>
    <DialogContent className="!max-w-3xl w-[94vw] max-h-[90dvh] overflow-y-auto" aria-describedby="diary-detail-desc">
      <DialogHeader><DialogTitle className="text-[18px]" data-testid="text-diary-detail-title">{r ? r.title : "일기 보기"}</DialogTitle>
        <DialogDescription id="diary-detail-desc">{r ? <span className="num">{r.date}</span> : "저장된 일기 전체 내용"}</DialogDescription></DialogHeader>
      {q.isLoading && <div className="space-y-2" role="status" aria-label="불러오는 중"><div className="h-5 w-2/3 rounded bg-muted animate-pulse" /><div className="h-24 rounded bg-muted animate-pulse" /></div>}
      {q.isError && <p role="alert" className="text-destructive text-[14px]">일기를 불러오지 못했습니다. ({errMsg(q.error)}) <button type="button" className="underline" onClick={() => void q.refetch()} data-testid="button-diary-detail-retry">다시 시도</button></p>}
      {r && <div className="space-y-4">
        <ul className="flex flex-wrap gap-2" aria-label="키워드">{r.keywords.map((k, i) => <li key={i} className="chip !h-8 inline-flex items-center !text-[13.5px]" data-testid={`text-diary-detail-keyword-${i}`}>{k}</li>)}</ul>
        <div className="whitespace-pre-wrap break-words text-[15.5px] leading-[1.8] rounded-md border bg-[hsl(42_40%_99%)] p-4" data-testid="text-diary-detail-body">{r.body}</div>
        <div className="space-y-2 text-[14px]">
          <button type="button" className="chip !h-10 !px-4" disabled={prepare.isPending} onClick={() => prepare.mutate({ id })} data-testid="button-diary-detail-ai-import">{prepare.isPending ? "검토 파일 준비 중..." : "이 일기 AI 검토 파일 준비"}</button>
          {prepare.isError && <p role="alert">일기는 그대로 보존됩니다. 검토 파일 준비 실패: {errMsg(prepare.error)}</p>}
          {prepare.data && <div className="space-y-2">
            <p className="break-all num">{prepare.data.path}</p>
            <a className="chip !h-10 !px-4 inline-flex items-center" href={getGetLaundryDiaryAiImportFileUrl(id)} download={prepare.data.filename} data-testid="link-diary-detail-ai-import-file">이 일기 검토 파일 받기</a>
            <p>AI 화면의 일기 파일 불러오기에서 선택한 뒤 검토·승인해 주세요.</p>
          </div>}
        </div>
        <button type="button" className="chip !h-10 !px-4" onClick={close} data-testid="button-diary-detail-close">닫기</button>
      </div>}
    </DialogContent>
  </Dialog>;
}

export function LaundryDiaryList() {
  const [input, setInput] = useState(""), [field, setField] = useState<Field>("all");
  const [applied, setApplied] = useState<{ q?: string; field?: Field } | undefined>(undefined);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useListLaundryDiary(applied);
  const data = list.data;
  const search = () => { const q = input.trim(); setApplied(q ? { q, field } : undefined); };

  return <section className="sector p-4 pl-5 space-y-3" style={{ ["--sec" as string]: "var(--sector-1)" }} aria-label="일기 찾기" data-testid="section-diary-list">
    <h3 className="flex items-center gap-2 font-semibold text-[15px]"><span className="sector-badge">2</span>일기 찾기</h3>
    <div className="flex flex-wrap gap-2" role="group" aria-label="검색 범위">
      {FIELDS.map(f => <button key={f.v} type="button" className="chip !h-10 !px-4 !text-[14px]" data-on={field === f.v} aria-pressed={field === f.v} onClick={() => setField(f.v)} data-testid={`button-diary-field-${f.v}`}>{f.label}</button>)}
    </div>
    <div className="flex gap-2">
      <label className="sr-only" htmlFor="diary-search">검색어</label>
      <input id="diary-search" type="search" className="field !h-11 !text-[15px]" value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !isKoreanComposition(e)) { e.preventDefault(); search(); } }} placeholder="검색어 입력 후 찾기 또는 Enter" data-testid="input-diary-search" />
      <button type="button" className="ki-tool !w-auto !px-5 shrink-0 !whitespace-nowrap" onClick={search} aria-label="일기 찾기" data-testid="button-diary-search">찾기</button>
      {applied && <button type="button" className="chip !h-11 !px-4 shrink-0 !whitespace-nowrap" onClick={() => { setInput(""); setApplied(undefined); }} data-testid="button-diary-search-clear">전체 보기</button>}
    </div>
    {data && <div className="space-y-2 text-[13px]">
      <p className="break-all" data-testid="text-diary-storage">저장 위치: <span className="num">{data.storagePath}</span></p>
      <p className="break-all" data-testid="text-diary-backup">백업 위치: <span className="num">{data.backupPath}</span></p>
      <p data-testid="text-diary-count">{applied ? `"${applied.q}" 검색 결과` : "전체"} {data.count.toLocaleString("ko-KR")}건{data.count > data.entries.length && <strong className="text-[hsl(30_60%_30%)]"> · 최근 {data.entries.length}개만 표시합니다. 검색어로 좁혀 주세요.</strong>}</p>
    </div>}
    {list.isLoading && <ul className="space-y-2" role="status" aria-label="일기 목록 불러오는 중">{[0, 1, 2].map(i => <li key={i} className="h-16 rounded-md bg-muted animate-pulse" />)}</ul>}
    {list.isError && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-destructive text-[14px]">일기 목록을 불러오지 못했습니다. ({errMsg(list.error)}) <button type="button" className="underline font-semibold" onClick={() => void list.refetch()} data-testid="button-diary-list-retry">다시 시도</button></p>}
    {data && data.entries.length === 0 && <div className="kg-empty !text-[14px]" data-testid="text-diary-empty">{applied ? "찾는 일기가 없습니다. 검색어나 범위를 바꿔 보세요." : "아직 저장한 일기가 없습니다. 위에서 첫 일기를 써 보세요."}</div>}
    {data && data.entries.length > 0 && <ul className="space-y-2 max-h-[46dvh] overflow-y-auto pr-1">
      {data.entries.map(e => <li key={e.id}><button type="button" className="kg-bucket w-full !py-3 space-y-1" onClick={() => setOpenId(e.id)} aria-label={`${e.date} ${e.title} 전체 보기`} data-testid={`button-diary-entry-${e.id}`}>
        <span className="flex gap-3 items-baseline"><span className="num text-[13px] text-muted-foreground shrink-0">{e.date}</span><span className="font-semibold text-[15px] break-words">{e.title}</span></span>
        <span className="block text-[13px] text-[hsl(222_20%_32%)] break-words">{e.keywords.join(" · ")}</span>
      </button></li>)}
    </ul>}
    {openId && <DiaryDetail id={openId} close={() => setOpenId(null)} />}
  </section>;
}

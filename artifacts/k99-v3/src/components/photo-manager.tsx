import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowUpRight, Circle, RotateCcw, Save, Search, Square, Trash2, Type, Undo2 } from "lucide-react";
import {
  getGetPhotoLibraryQueryKey, useGetPhotoLibrary, useQuarantinePhoto, useSavePhotoAnnotations,
  type ManagedPhoto, type PhotoAnnotation, type PhotoAnnotationKind,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { errMsg, fmtDate } from "@/lib/k99";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
export const photoSrc = (url: string) => (/^(https?:|data:|blob:)/.test(url) ? url : `${BASE}${url.startsWith("/") ? url : `/${url}`}`);

const TOOLS: { k: PhotoAnnotationKind; l: string; I: typeof Square }[] = [
  { k: "rectangle", l: "사각형", I: Square }, { k: "ellipse", l: "원", I: Circle }, { k: "arrow", l: "화살표", I: ArrowUpRight }, { k: "text", l: "글자", I: Type },
];
const PALETTE = ["#c0392b", "#d4a017", "#1f6f5c", "#1f3a68", "#222222", "#111111"];
const KIND_L: Record<string, string> = { rectangle: "사각형", ellipse: "원", arrow: "화살표", text: "글자" };
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ageDays = (s: string) => Math.floor((Date.now() - new Date(s).getTime()) / 86400000);

function is409(e: unknown) { return typeof e === "object" && e !== null && (e as { status?: number }).status === 409; }

export function PhotoManager({ orderId, retentionDays = 30, compact }: { orderId?: string; retentionDays?: number; compact?: boolean }) {
  const q = useGetPhotoLibrary({ query: { queryKey: getGetPhotoLibraryQueryKey() } });
  const [term, setTerm] = useState("");
  const [expiredOnly, setExpiredOnly] = useState(false);
  const [box, setBox] = useState<"active" | "quarantine">("active");
  const [selId, setSelId] = useState<string | null>(null);
  const editorState = useRef({ dirty: false, busy: false });
  const closeEditor = () => {
    if (editorState.current.busy) return;
    if (editorState.current.dirty && !window.confirm("아직 저장하지 않은 사진 표시가 있습니다. 변경을 버리고 닫을까요?")) return;
    setSelId(null); editorState.current = { dirty: false, busy: false };
  };

  const all = useMemo(() => (q.data ?? []).filter((p) => !orderId || p.orderId === orderId), [q.data, orderId]);
  const list = useMemo(() => {
    const t = term.trim().toLowerCase();
    return all.filter((p) => (box === "quarantine" ? !!p.quarantinedAt : !p.quarantinedAt))
      .filter((p) => !expiredOnly || ageDays(p.createdAt) >= retentionDays)
      .filter((p) => !t || [p.customerName, p.itemName, p.orderNumber, p.material, p.color].some((v) => v?.toLowerCase().includes(t)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [all, term, expiredOnly, box, retentionDays]);
  const qCount = all.filter((p) => p.quarantinedAt).length;
  const sel = all.find((p) => p.id === selId) ?? null;

  return (
    <div className="space-y-3" data-testid="photo-manager">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className="field !pl-8" placeholder="고객명 · 품목 · 접수번호 검색" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="input-photo-search" />
        </div>
        <button type="button" className="chip" data-on={expiredOnly} onClick={() => setExpiredOnly((v) => !v)} data-testid="chip-photo-expired">보관 {retentionDays}일 경과만</button>
        <div className="flex gap-1">
          <button type="button" className="chip" data-on={box === "active"} onClick={() => setBox("active")} data-testid="chip-photo-active">사용 중</button>
          <button type="button" className="chip inline-flex items-center gap-1" data-on={box === "quarantine"} onClick={() => setBox("quarantine")} data-testid="chip-photo-quarantine"><Archive className="w-3.5 h-3.5" />격리함 <span className="num">{qCount}</span></button>
        </div>
      </div>
      {box === "quarantine" && <p className="rounded-md bg-accent text-[hsl(30_60%_26%)] text-[12px] px-3 py-2">격리함은 목록에서만 분리한 사진입니다. 원본 파일은 그대로 남아 있어 저장 용량은 줄어들지 않으며, [복원]으로 언제든 되돌릴 수 있습니다.</p>}
      {q.isLoading ? (
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="aspect-[4/3] rounded-md bg-muted animate-pulse" />)}</div>
      ) : q.isError ? (
        <div className="rounded-md border p-4 text-[13px] flex items-center justify-between gap-3"><span>사진 목록을 불러오지 못했습니다.</span><button type="button" className="chip" onClick={() => q.refetch()} data-testid="button-photo-retry">다시 시도</button></div>
      ) : list.length === 0 ? (
        <div className="rounded-md border border-dashed p-8 text-center text-[13px] text-muted-foreground" data-testid="text-photo-empty">
          {box === "quarantine" ? "격리된 사진이 없습니다." : term || expiredOnly ? "조건에 맞는 사진이 없습니다. 검색어나 필터를 바꿔 보세요." : "아직 촬영된 사진이 없습니다. 접수 화면에서 촬영하면 이곳에 모입니다."}
        </div>
      ) : (
        <div className={`grid gap-2 grid-cols-2 sm:grid-cols-3 ${compact ? "" : "lg:grid-cols-4"}`}>
          {list.map((p) => {
            const old = ageDays(p.createdAt) >= retentionDays;
            return (
              <button type="button" key={p.id} onClick={() => setSelId(p.id)} className="text-left rounded-md border bg-card overflow-hidden hover:border-primary/50 active:scale-[.98] transition-all" data-testid={`card-photo-${p.id}`}>
                <div className="relative aspect-[4/3] bg-muted">
                  <img src={photoSrc(p.url)} alt={`${p.customerName} ${p.itemName}`} loading="lazy" className="w-full h-full object-cover" />
                  <span className="absolute left-1.5 top-1.5 text-[10.5px] px-1.5 py-0.5 rounded bg-[hsl(var(--sidebar))] text-[hsl(var(--sidebar-foreground))]">{p.kind === "comparison" ? "비교" : "접수"}</span>
                  {(p.annotations?.length ?? 0) > 0 && <span className="absolute right-1.5 top-1.5 text-[10.5px] px-1.5 py-0.5 rounded bg-[hsl(var(--brass))] text-white num">표시 {p.annotations?.length}</span>}
                </div>
                <div className="px-2 py-1.5">
                  <div className="text-[12.5px] font-semibold truncate">{p.customerName} · {p.itemName}</div>
                  <div className="text-[11px] text-muted-foreground num flex justify-between gap-1"><span className="truncate">{p.orderNumber}</span><span className={old ? "text-destructive" : ""}>{fmtDate(p.createdAt)}</span></div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      <Dialog open={!!sel} onOpenChange={(o) => !o && closeEditor()}>
        <DialogContent className="max-w-4xl w-[calc(100vw-24px)] max-h-[94dvh] overflow-y-auto bg-card">
          {sel && <PhotoEditor key={sel.id} photo={sel} onClose={closeEditor} onStatus={(dirty, busy) => { editorState.current = { dirty, busy }; }} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PhotoEditor({ photo, onClose, onStatus }: { photo: ManagedPhoto; onClose: () => void; onStatus: (dirty: boolean, busy: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const saveA = useSavePhotoAnnotations();
  const quar = useQuarantinePhoto();
  const [anns, setAnns] = useState<PhotoAnnotation[]>(photo.annotations ?? []);
  const initialText = photo.annotations?.findIndex(a => a.kind === "text") ?? -1;
  const [tool, setTool] = useState<PhotoAnnotationKind>(initialText >= 0 ? "text" : "rectangle");
  const [selectedAnn, setSelectedAnn] = useState<number | null>(initialText >= 0 ? initialText : null);
  const [color, setColor] = useState(PALETTE[0]);
  const [fontSize, setFontSize] = useState(photo.annotations?.[initialText]?.fontSize ?? 18);
  const [text, setText] = useState(photo.annotations?.[initialText]?.text || "얼룩");
  const [draft, setDraft] = useState<PhotoAnnotation | null>(null);
  const draftRef = useRef<PhotoAnnotation | null>(null);
  const [imageRatio, setImageRatio] = useState(4 / 3);
  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [confirmQ, setConfirmQ] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const busy = saveA.isPending || quar.isPending;
  const dirty = JSON.stringify(anns) !== JSON.stringify(photo.annotations ?? []);
  const selectAnnotation = (index: number) => {
    const a = anns[index]; if (!a) return;
    setSelectedAnn(index); setTool(a.kind); setColor(a.color);
    if (a.kind === "text") { setFontSize(a.fontSize); setText(a.text); }
  };
  const changeSize = (size: number) => {
    setFontSize(size);
    if (selectedAnn !== null) setAnns(list => list.map((a, i) => i === selectedAnn && a.kind === "text" ? {...a, fontSize: size} : a));
  };
  const changeText = (value: string) => {
    setText(value);
    if (selectedAnn !== null) setAnns(list => list.map((a, i) => i === selectedAnn && a.kind === "text" ? {...a, text: value} : a));
  };
  const removeAnnotation = (index: number) => {
    setAnns(list => list.filter((_, i) => i !== index));
    setSelectedAnn(i => i === index ? null : i !== null && i > index ? i - 1 : i);
  };
  useEffect(() => { onStatus(dirty, busy); }, [dirty, busy, onStatus]);
  useEffect(() => { setConfirmQ(false); }, [photo.id]);

  const pt = (e: RPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const down = (e: RPointerEvent<SVGSVGElement>) => {
    if (busy || !imageReady || anns.length >= 100) return;
    const p = pt(e);
    if (tool === "text") {
      if (!text.trim()) { toast({ variant: "destructive", title: "표시할 글자를 입력하세요" }); return; }
      setAnns((a) => [...a, { kind: "text", x: p.x, y: p.y, w: 0, h: 0, text: text.trim().slice(0, 300), fontSize, color }]);
      setSelectedAnn(anns.length);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = p;
    draftRef.current = { kind: tool, x: p.x, y: p.y, w: 0, h: 0, text: "", fontSize, color };
    setDraft(draftRef.current);
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (!start.current) return;
    const s = start.current, p = pt(e);
    const d = draftRef.current;
    if (!d) return;
    draftRef.current = tool === "arrow" ? { ...d, x: s.x, y: s.y, w: p.x, h: p.y }
      : { ...d, x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
    setDraft(draftRef.current);
  };
  const up = () => {
    if (!start.current) return;
    start.current = null;
    const d = draftRef.current;
    draftRef.current = null; setDraft(null);
    if (!d) return;
    let a = d;
    if (d.kind === "arrow") { if (Math.hypot(d.w - d.x, d.h - d.y) < 0.01) a = { ...d, w: clamp(d.x + 0.08), h: clamp(d.y - 0.08) }; }
    else if (d.w < 0.01 && d.h < 0.01) a = { ...d, w: Math.min(0.12, 1 - d.x), h: Math.min(0.12, 1 - d.y) };
    setAnns(list => [...list, a]);
  };
  const persist = () => {
    // 화살표는 x,y=시작점, w,h=끝점 좌표(0..1)로 저장
    const data = anns.map(strip);
    saveA.mutate({ id: photo.id, data: { annotations: data } }, {
      onSuccess: () => { qc.invalidateQueries({ queryKey: getGetPhotoLibraryQueryKey() }); toast({ title: "표시를 저장했습니다", description: "원본 사진 파일은 바꾸지 않고 표시 정보만 따로 저장됩니다." }); },
      onError: (e) => toast({ variant: "destructive", title: "표시 저장 실패", description: errMsg(e) }),
    });
  };
  const doQuar = (restore: boolean) => {
    quar.mutate({ id: photo.id, data: { restore } }, {
      onSuccess: () => { qc.invalidateQueries({ queryKey: getGetPhotoLibraryQueryKey() }); setConfirmQ(false); toast({ title: restore ? "사진을 복원했습니다" : "격리함으로 옮겼습니다", description: restore ? "다시 사용 중 목록에 표시됩니다." : "원본 파일은 남아 있으며 용량은 회수되지 않습니다." }); onClose(); },
      onError: (e) => toast({ variant: "destructive", title: is409(e) ? "이 환경에서는 격리할 수 없습니다" : "요청 실패", description: is409(e) ? "클라우드 미리보기 서버가 격리를 막았습니다. 매장 PC 로컬 실행에서 다시 시도해 주세요. 사진은 변경되지 않았습니다." : errMsg(e) }),
    });
  };
  const shown = [...anns, ...(draft ? [draft] : [])];

  return (
    <div className="space-y-3">
      <DialogTitle className="text-[17px]">{photo.customerName} · {photo.itemName}</DialogTitle>
      <DialogDescription className="text-[12px] num">{photo.orderNumber} · {photo.kind === "comparison" ? "비교 사진" : "접수 사진"} · {fmtDate(photo.createdAt)}{photo.material ? ` · ${photo.material}` : ""}{photo.color ? ` · ${photo.color}` : ""}{photo.quarantinedAt ? " · 격리됨" : ""}</DialogDescription>
      <div className="flex flex-wrap items-center gap-1.5">
        {TOOLS.map(({ k, l, I }) => <button type="button" key={k} className="chip inline-flex items-center gap-1" data-on={tool === k} onClick={() => { setTool(k); setSelectedAnn(null); }} data-testid={`chip-tool-${k}`}><I className="w-3.5 h-3.5" />{l}</button>)}
        <span className="w-px h-6 bg-border mx-1" />
        {PALETTE.map((c) => <button type="button" key={c} aria-label={c === "#111111" ? "검은색" : `색 ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} className="w-7 h-7 rounded-full border-2 transition-transform active:scale-90" style={{ background: c, borderColor: c === "#111111" ? "#ffffff" : color === c ? "hsl(var(--ring))" : "transparent", boxShadow: c === "#111111" ? color === c ? "0 0 0 2px #111111, 0 0 0 5px #f59e0b" : "0 0 0 1px #64748b" : undefined }} data-testid={`button-color-${c.slice(1)}`} />)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="label">글자 크기</label>
        <input type="range" min={8} max={48} value={fontSize} onChange={(e) => changeSize(Number(e.target.value))} className="w-32 accent-[hsl(var(--primary))]" data-testid="input-font-size" />
        <span className="num text-[12px] w-8">{fontSize}</span>
        {tool === "text" && <input className="field !w-48" maxLength={300} value={text} onChange={(e) => changeText(e.target.value)} placeholder="표시할 글자" data-testid="input-annotation-text" />}
        <span className="text-[11px] text-muted-foreground">{tool === "text" ? "사진을 눌러 글자를 놓습니다" : "사진 위를 끌어서 그립니다"}</span>
      </div>
      {imageError && <p role="alert" className="text-destructive text-sm">사진 원본을 불러오지 못했습니다. 파일 경로와 로컬 연결을 확인하세요. 표시 저장은 실행하지 않습니다.</p>}
      <div className="relative mx-auto w-full rounded-md overflow-hidden bg-[hsl(var(--sidebar))] select-none touch-none" style={{ aspectRatio: imageRatio, maxWidth: `${56 * imageRatio}dvh` }}>
        <img src={photoSrc(photo.url)} alt="" className="w-full h-full block" draggable={false} onLoad={e => { const img = e.currentTarget; setImageRatio(img.naturalWidth / img.naturalHeight); setImageReady(true); }} onError={() => { setImageError(true); setImageReady(false); }} />
        <svg ref={svgRef} className="absolute inset-0 w-full h-full cursor-crosshair" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="svg-annotation">
          <defs><marker id="k99-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke" /></marker></defs>
          {shown.map((a, i) => <Shape key={i} a={a} />)}
        </svg>
      </div>
      <p className="text-[11px] text-muted-foreground">사진 위치 기준으로 저장되므로 화면 크기가 달라도 같은 자리에 표시됩니다. 원본 사진 파일은 덮어쓰지 않습니다.</p>
      <p className="text-[11px] text-muted-foreground">기존 글자는 아래 표시 목록에서 선택한 뒤 내용과 크기를 조절하고 저장하세요. {selectedAnn !== null && anns[selectedAnn]?.kind === "text" ? "현재 선택한 글자에 적용합니다." : "현재 크기는 새 글자에 적용합니다."}</p>
      {anns.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {anns.map((a, i) => <li key={i} className={`inline-flex max-w-full items-center gap-1 min-h-7 pl-2 pr-1 rounded border text-[11.5px] ${selectedAnn === i ? "border-primary bg-primary/10" : ""}`}><span className="w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: a.color }} /><button className="min-w-0 text-left break-words [overflow-wrap:anywhere]" onClick={() => selectAnnotation(i)} aria-pressed={selectedAnn === i} data-testid={`button-select-annotation-${i}`}>{KIND_L[a.kind]}{a.kind === "text" ? ` "${a.text}"` : ""}</button><button type="button" aria-label="삭제" onClick={() => removeAnnotation(i)} className="shrink-0 p-1 hover:text-destructive" data-testid={`button-remove-annotation-${i}`}><Trash2 className="w-3 h-3" /></button></li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t">
        <button type="button" className="chip inline-flex items-center gap-1 mt-2" disabled={busy || anns.length === 0} onClick={() => removeAnnotation(anns.length - 1)} data-testid="button-annotation-undo"><Undo2 className="w-3.5 h-3.5" />되돌리기</button>
        <button type="button" className="chip mt-2" disabled={busy || !dirty} onClick={() => { setAnns(photo.annotations ?? []); setSelectedAnn(null); }} data-testid="button-annotation-reset">변경 취소</button>
        <div className="flex-1" />
        {photo.quarantinedAt ? (
          <button type="button" className="chip inline-flex items-center gap-1 mt-2" disabled={busy} onClick={() => doQuar(true)} data-testid="button-photo-restore"><RotateCcw className="w-3.5 h-3.5" />{quar.isPending ? "복원 중" : "복원"}</button>
        ) : confirmQ ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-[12px]">
            <span>목록에서만 격리합니다. 원본은 남고 용량은 회수되지 않습니다.</span>
            <button type="button" className="chip !bg-destructive !text-white !border-transparent" disabled={busy} onClick={() => doQuar(false)} data-testid="button-photo-quarantine-confirm">{quar.isPending ? "격리 중" : "격리 확인"}</button>
            <button type="button" className="chip" disabled={busy} onClick={() => setConfirmQ(false)} data-testid="button-photo-quarantine-cancel">취소</button>
          </div>
        ) : (
          <button type="button" className="chip inline-flex items-center gap-1 mt-2" disabled={busy} onClick={() => setConfirmQ(true)} data-testid="button-photo-quarantine"><Archive className="w-3.5 h-3.5" />격리함으로</button>
        )}
        <button type="button" className="h-[30px] px-3 mt-2 rounded-md bg-primary text-primary-foreground text-[12.5px] inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-[.97] transition-transform" disabled={busy || !dirty || !imageReady} onClick={persist} data-testid="button-annotation-save"><Save className="w-3.5 h-3.5" />{saveA.isPending ? "저장 중" : "표시 저장"}</button>
      </div>
    </div>
  );
}

function strip(a: PhotoAnnotation): PhotoAnnotation { return { kind: a.kind, x: a.x, y: a.y, w: a.w, h: a.h, text: a.text ?? "", fontSize: a.fontSize, color: a.color }; }

function Shape({ a }: { a: PhotoAnnotation }) {
  const pct = (n: number) => `${n * 100}%`;
  const sw = 3;
  if (a.kind === "rectangle") return <rect x={pct(a.x)} y={pct(a.y)} width={pct(a.w)} height={pct(a.h)} fill="none" stroke={a.color} strokeWidth={sw} rx={3} />;
  if (a.kind === "ellipse") return <ellipse cx={pct(a.x + a.w / 2)} cy={pct(a.y + a.h / 2)} rx={pct(a.w / 2)} ry={pct(a.h / 2)} fill="none" stroke={a.color} strokeWidth={sw} />;
  if (a.kind === "arrow") {
    return <line x1={pct(a.x)} y1={pct(a.y)} x2={pct(a.w)} y2={pct(a.h)} stroke={a.color} strokeWidth={sw} strokeLinecap="round" markerEnd="url(#k99-ah)" />;
  }
  return <text x={pct(a.x)} y={pct(a.y)} fill={a.color} fontSize={a.fontSize} fontWeight={700} dominantBaseline="middle" style={{ paintOrder: "stroke", stroke: "rgba(255,255,255,.85)", strokeWidth: 3 }}>{a.text}</text>;
}

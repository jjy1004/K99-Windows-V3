import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2, RefreshCw, ImageOff, FolderOpen } from "lucide-react";
import { PageTitle } from "@/components/shell";

type HelpImage = { name: string; title: string; url: string };
type HelpIndex = { folder: string; mode: "project" | "local" | "bundled"; images: HelpImage[] };

const PREFIX = "help-images/image/";
const TIMEOUT_MS = 10000;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const MODE_LABEL: Record<HelpIndex["mode"], string> = { project: "프로젝트 폴더", local: "매장 컴퓨터 폴더", bundled: "기본 제공" };

function helpTitle(value: string) {
  return value.replace(/\.png$/i, "").replace(/^(?:\d+_)+/, "").replace(/_/g, " ").trim();
}

function base() {
  const b = import.meta.env.BASE_URL || "/";
  return b.endsWith("/") ? b : b + "/";
}

function safeUrl(u: unknown): string | null {
  if (typeof u !== "string" || !u.startsWith(PREFIX)) return null;
  const rest = u.slice(PREFIX.length);
  const [file, query, extra] = rest.split("?");
  let name: string;
  try { name = decodeURIComponent(file); } catch { return null; }
  if (!name || name.length > 240 || name.startsWith(".") || /[\\/<>:"|?*\u0000-\u001f]/.test(name) || !/\.png$/i.test(name)
    || extra !== undefined || (query !== undefined && !/^v=[\d.-]+$/.test(query))) return null;
  return base() + u;
}

function parse(data: unknown): HelpIndex {
  const d = data as Partial<HelpIndex> | null;
  if (!d || typeof d !== "object" || !Array.isArray(d.images)) throw new Error("설명서 목록 형식이 올바르지 않습니다.");
  const images: HelpImage[] = [];
  for (const it of d.images) {
    if (!it || typeof it !== "object") continue;
    const url = safeUrl((it as HelpImage).url);
    if (!url) continue;
    const name = String((it as HelpImage).name ?? "");
    images.push({ name, title: helpTitle(String((it as HelpImage).title || name)), url });
  }
  const mode = d.mode === "project" || d.mode === "local" || d.mode === "bundled" ? d.mode : "project";
  return { folder: typeof d.folder === "string" ? d.folder : "", mode, images };
}

export default function HelpPage() {
  const [index, setIndex] = useState<HelpIndex | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [errMsg, setErrMsg] = useState("");
  const [sel, setSel] = useState(0);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [imgState, setImgState] = useState<"loading" | "ok" | "error">("loading");
  const [imgKey, setImgKey] = useState(0);
  const ctrlRef = useRef<AbortController | null>(null);
  const selNameRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    let timedOut = false;
    const t = window.setTimeout(() => { timedOut = true; ctrl.abort(); }, TIMEOUT_MS);
    setStatus("loading");
    try {
      const res = await fetch(base() + "help-images/index.json?t=" + Date.now(), { method: "GET", signal: ctrl.signal, cache: "no-store", credentials: "include" });
      if (!res.ok) throw new Error("서버 응답 오류 (" + res.status + ")");
      const data = parse(await res.json());
      if (ctrlRef.current !== ctrl) return;
      setImgState("loading");
      setIndex(data);
      const keep = data.images.findIndex((i) => i.name === selNameRef.current);
      setSel(keep >= 0 ? keep : 0);
      setImgKey((k) => k + 1);
      setStatus("ok");
    } catch (e) {
      if (ctrlRef.current !== ctrl) return;
      setErrMsg(timedOut ? "응답 시간이 초과되었습니다." : e instanceof Error && e.message.startsWith("서버") ? e.message : "설명서 목록을 불러오지 못했습니다.");
      setStatus("error");
    } finally {
      window.clearTimeout(t);
    }
  }, []);

  useEffect(() => { load(); return () => { ctrlRef.current?.abort(); ctrlRef.current = null; }; }, [load]);

  const images = index?.images ?? [];
  const cur = images[sel];
  useEffect(() => { selNameRef.current = cur?.name ?? null; }, [cur?.name]);
  useEffect(() => {
    if (!cur || imgState !== "loading") return;
    const timer = window.setTimeout(() => setImgState("error"), TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [cur?.url, imgState, imgKey]);

  const go = (i: number) => { if (i >= 0 && i < images.length) { if (i !== sel) setImgState("loading"); setSel(i); setZoom("fit"); } };
  const zoomStep = (dir: 1 | -1) => {
    const z = zoom === "fit" ? 1 : zoom;
    const idx = ZOOMS.findIndex((v) => v >= z);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (idx < 0 ? ZOOMS.length - 1 : idx) + dir))];
    setZoom(next);
  };
  const zVal = zoom === "fit" ? null : zoom;

  const btn = "inline-flex items-center justify-center gap-2 h-12 px-4 rounded-lg border bg-card text-[16px] font-semibold hover:border-primary/50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40 disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <section aria-label="도움말" className="space-y-4" data-testid="page-help">
      <PageTitle
        title="도움말"
        sub="사용 설명서 그림을 골라 크게 보실 수 있습니다."
        right={
          <button type="button" className={btn} onClick={load} disabled={status === "loading"} aria-label="설명서 목록 새로고침" data-testid="button-help-refresh">
            <RefreshCw className={"w-5 h-5 " + (status === "loading" ? "animate-spin" : "")} aria-hidden />
            목록 새로고침
          </button>
        }
      />

      <div className="flex flex-wrap gap-2" aria-label="매뉴얼 PDF 다운로드">
        <a className={btn} href={base() + "manuals/K99-PC-Guide.pdf"} download="K99-V3-PC-설치실행-안내.pdf" data-testid="download-pc-guide-pdf">PC 설치·실행 안내 PDF 받기</a>
        <a className={btn} href={base() + "manuals/K99-Education-Complete.pdf"} download="K99-V3-전체목차-리뉴얼-통합매뉴얼.pdf" data-testid="download-complete-manual-pdf">전체 목차·통합 매뉴얼 PDF 받기</a>
      </div>

      {index && (
        <div className="flex flex-wrap items-center gap-2 text-[15px] text-muted-foreground" data-testid="text-help-folder">
          <FolderOpen className="w-5 h-5" aria-hidden />
          <span>설명서 폴더 ({MODE_LABEL[index.mode]}):</span>
          <code className="num text-foreground bg-muted rounded px-2 py-0.5 break-all" translate="no" data-testid="text-help-folder-path">{index.folder || "-"}</code>
        </div>
      )}

      {status === "loading" && !index && (
        <div className="grid gap-4 md:grid-cols-[280px_1fr]" aria-busy="true" aria-label="설명서 목록을 불러오는 중" data-testid="status-help-loading">
          <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}</div>
          <div className="h-[420px] rounded-lg bg-muted animate-pulse" />
          <p className="sr-only">불러오는 중입니다.</p>
        </div>
      )}

      {status === "error" && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-card p-6 text-center space-y-3" data-testid="status-help-error">
          <ImageOff className="w-10 h-10 mx-auto text-destructive" aria-hidden />
          <p className="text-[19px] font-semibold">설명서 목록을 불러오지 못했습니다</p>
          <p className="text-[16px] text-muted-foreground" data-testid="text-help-error">{errMsg} 잠시 후 다시 시도해 주세요.</p>
          <button type="button" className={btn} onClick={load} data-testid="button-help-retry"><RefreshCw className="w-5 h-5" aria-hidden />다시 시도</button>
        </div>
      )}

      {status !== "error" && index && images.length === 0 && (
        <div role="status" className="rounded-lg border border-dashed bg-card p-8 text-center space-y-2" data-testid="status-help-empty">
          <p className="text-[19px] font-semibold">아직 등록된 설명서 그림이 없습니다</p>
          <p className="text-[16px] text-muted-foreground">위 설명서 폴더에 PNG 파일을 넣은 뒤 「목록 새로고침」을 눌러 주세요.</p>
        </div>
      )}

      {status !== "error" && index && images.length > 0 && (
        <div className="grid gap-4 md:grid-cols-[280px_minmax(0,1fr)]">
          <nav aria-label="설명서 목록" className="rounded-lg border bg-card p-2 md:max-h-[70dvh] overflow-y-auto" data-testid="list-help-images">
            <ul className="space-y-1">
              {images.map((im, i) => (
                <li key={im.name + i}>
                  <button
                    type="button"
                    aria-current={i === sel ? "page" : undefined}
                    aria-label={`설명서: ${im.title}`}
                    onClick={() => go(i)}
                    className={"w-full text-left flex items-center gap-3 min-h-14 px-3 py-2 rounded-md text-[16px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40 " + (i === sel ? "bg-primary text-primary-foreground font-semibold" : "hover:bg-muted")}
                    data-testid={`button-help-image-${i}`}
                  >
                    <span className="break-all">{im.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="rounded-lg border bg-card p-3 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="설명서 보기 도구">
              <button type="button" className={btn} onClick={() => go(sel - 1)} disabled={sel <= 0} aria-label="이전 설명서" data-testid="button-help-prev"><ChevronLeft className="w-5 h-5" aria-hidden />이전</button>
              <span className="num text-[17px] font-semibold px-2" aria-live="polite" data-testid="text-help-position">{sel + 1} / {images.length}</span>
              <button type="button" className={btn} onClick={() => go(sel + 1)} disabled={sel >= images.length - 1} aria-label="다음 설명서" data-testid="button-help-next">다음<ChevronRight className="w-5 h-5" aria-hidden /></button>
              <span className="mx-1 h-8 w-px bg-border" aria-hidden />
              <button type="button" className={btn} onClick={() => zoomStep(-1)} disabled={zVal !== null && zVal <= ZOOMS[0]} aria-label="축소" data-testid="button-help-zoom-out"><ZoomOut className="w-5 h-5" aria-hidden />축소</button>
              <button type="button" className={btn} onClick={() => zoomStep(1)} disabled={zVal !== null && zVal >= ZOOMS[ZOOMS.length - 1]} aria-label="확대" data-testid="button-help-zoom-in"><ZoomIn className="w-5 h-5" aria-hidden />확대</button>
              <button type="button" className={btn} onClick={() => setZoom("fit")} aria-pressed={zoom === "fit"} aria-label="화면에 맞춤" data-testid="button-help-zoom-fit"><Maximize2 className="w-5 h-5" aria-hidden />맞춤</button>
              <span className="num text-[15px] text-muted-foreground" data-testid="text-help-zoom">{zoom === "fit" ? "맞춤 보기" : Math.round(zoom * 100) + "%"}</span>
            </div>

            <h2 className="text-[19px] font-semibold break-all" data-testid="text-help-title">{cur?.title}</h2>

            <div
              className="relative h-[65dvh] min-h-[320px] overflow-auto rounded-md border bg-muted/50 overscroll-contain"
              tabIndex={0}
              role="region"
              aria-label="설명서 그림 영역. 확대 시 스크롤하여 보실 수 있습니다."
              data-testid="region-help-viewer"
            >
              {cur && imgState !== "error" && (
                <img
                  key={cur.url + imgKey}
                  src={cur.url}
                  alt={`설명서 그림: ${cur.title}`}
                  onLoad={() => setImgState("ok")}
                  onError={() => setImgState("error")}
                  draggable={false}
                  className={zoom === "fit" ? "block w-full h-full object-contain" : "block max-w-none mx-auto"}
                  style={zoom === "fit" ? undefined : { width: `${zoom * 100}%` }}
                  data-testid="img-help-current"
                />
              )}
              {imgState === "loading" && <div className="absolute inset-0 grid place-items-center text-[16px] text-muted-foreground pointer-events-none" role="status" data-testid="status-help-image-loading">그림을 불러오는 중입니다</div>}
              {imgState === "error" && (
                <div role="alert" className="absolute inset-0 grid place-items-center p-6 text-center" data-testid="status-help-image-error">
                  <div className="space-y-3">
                    <ImageOff className="w-10 h-10 mx-auto text-destructive" aria-hidden />
                    <p className="text-[18px] font-semibold">그림을 표시하지 못했습니다</p>
                    <p className="text-[15px] text-muted-foreground">파일이 바뀌었거나 삭제되었을 수 있습니다. 다시 시도하거나 목록을 새로고침해 주세요.</p>
                    <button type="button" className={btn} onClick={() => { setImgState("loading"); setImgKey((k) => k + 1); }} data-testid="button-help-image-retry"><RefreshCw className="w-5 h-5" aria-hidden />그림 다시 불러오기</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

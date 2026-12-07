import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { ComparisonMark } from "@workspace/api-client-react";
import { CH, CW, comparisonPanels, renderComparison, type RenderInput } from "@/lib/comparison-render";
import { comparisonHandles, dragComparisonMark, type ComparisonDrag } from "@/lib/comparison-geometry";

type Mode = ComparisonDrag;
const HANDLE_PX = 24, HIT_PX = 20;

export function ComparisonStage({ input, selectedId, onSelect, onBegin, onLive, onOverflow, selectedPhoto, onPhotoSelect, onSplit }: {
  input: RenderInput; selectedId: string | null; onSelect: (id: string | null) => void;
  onBegin: () => void; onLive: (marks: ComparisonMark[]) => void; onOverflow: (ids: string[]) => void;
  selectedPhoto?: "before" | "after"; onPhotoSelect?: (side: "before" | "after") => void;
  onSplit?: (ratio: number, full?: "before" | "after") => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; mode: Mode; sx: number; sy: number; orig: ComparisonMark } | null>(null);
  const resizing = useRef(false);
  const panels = comparisonPanels(input);
  const splitX = panels.before && panels.after ? (panels.before.x + panels.before.w + panels.after.x) / 2 : null;
  const overflowRef = useRef(onOverflow); overflowRef.current = onOverflow;
  const [scale, setScale] = useState(1); // 캔버스 단위 / 화면 px
  useEffect(() => {
    const el = svgRef.current; if (!el) return;
    const upd = () => { const w = el.getBoundingClientRect().width; if (w > 0) setScale(CW / w); };
    upd();
    const ro = new ResizeObserver(upd); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    let active = true;
    const draw = () => { if (active) overflowRef.current(renderComparison(ctx, input)); };
    draw();
    void document.fonts?.ready.then(draw);
    return () => { active = false; };
  }, [input]);

  const pt = (e: RPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const sel = input.marks.find(m => m.id === selectedId) ?? null;
  const down = (e: RPointerEvent<SVGSVGElement>) => {
    const p = pt(e);
    const r = svgRef.current!.getBoundingClientRect();
    const hs = Math.max(HIT_PX, HANDLE_PX / 2 + 8) * (CW / Math.max(1, r.width));
    let hit: { id: string; mode: Mode } | null = null;
    const handle = (e.target as Element).getAttribute("data-comparison-handle");
    if (sel && comparisonHandles(sel).some(([mode]) => mode === handle)) hit = { id: sel.id, mode: handle as Mode };
    if (sel && !hit) for (const [mode, cx, cy] of comparisonHandles(sel)) {
      if (Math.abs((p.x - cx) * CW) <= hs && Math.abs((p.y - cy) * CH) <= hs) { hit = { id: sel.id, mode }; break; }
    }
    if (!hit) for (let i = input.marks.length - 1; i >= 0; i--) {
      const m = input.marks[i], pad = Math.max(10, 8 * (CW / Math.max(1, r.width))) / CW;
      if (p.x >= m.x - pad && p.x <= m.x + m.w + pad && p.y >= m.y - pad && p.y <= m.y + m.h + pad) { hit = { id: m.id, mode: "move" }; break; }
    }
    if (!hit) {
      onSelect(null);
      if (splitX !== null && Math.abs(p.x * CW - splitX) < hs && onSplit) {
        resizing.current = true; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); return;
      }
      for (const side of ["before", "after"] as const) {
        const box = panels[side];
        if (box && input[side] && p.x * CW >= box.x && p.x * CW <= box.x + box.w && p.y * CH >= box.y && p.y * CH <= box.y + box.h) onPhotoSelect?.(side);
      }
      return;
    }
    const orig = input.marks.find(m => m.id === hit!.id)!;
    e.preventDefault();
    onSelect(hit.id); onBegin();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { ...hit, sx: p.x, sy: p.y, orig };
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (resizing.current) {
      const ratio = (pt(e).x * CW - 40) / 1120;
      onSplit?.(Math.max(0.15, Math.min(0.85, ratio)), ratio < 0.08 ? "after" : ratio > 0.92 ? "before" : undefined);
      return;
    }
    const d = drag.current; if (!d) return;
    const p = pt(e), dx = p.x - d.sx, dy = p.y - d.sy, o = d.orig;
    const n = dragComparisonMark(o, d.mode, dx, dy);
    onLive(input.marks.map(m => m.id === n.id ? n : m));
  };
  const up = () => { drag.current = null; resizing.current = false; };

  return (
    <div className="relative w-full select-none touch-none rounded-lg overflow-hidden ring-1 ring-[hsl(var(--border))] shadow-[0_18px_40px_-24px_hsl(222_30%_20%/.55)]" style={{ aspectRatio: `${CW} / ${CH}` }} data-testid="comparison-stage">
      <canvas ref={canvasRef} width={CW} height={CH} className="absolute inset-0 w-full h-full" aria-label="세탁 전후 비교 미리보기" role="img" data-testid="canvas-comparison-preview" />
      <svg ref={svgRef} viewBox={`0 0 ${CW} ${CH}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full cursor-move"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} aria-label="표시 선택 및 이동 영역" data-testid="svg-comparison-handles">
        {!sel && selectedPhoto && panels[selectedPhoto] && (() => {
          const b = panels[selectedPhoto]!;
          return <rect x={b.x - 6} y={b.y - 6} width={b.w + 12} height={b.h + 12} fill="none" stroke="#2563eb" strokeWidth={4 * scale} pointerEvents="none" />;
        })()}
        {splitX !== null && onSplit && <g style={{ cursor: "col-resize" }}>
          <rect x={splitX - 18 * scale} y={130} width={36 * scale} height={540} fill="transparent" />
          <rect x={splitX - 4 * scale} y={340} width={8 * scale} height={100} rx={4 * scale} fill="#2563eb" pointerEvents="none" />
        </g>}
        {sel && <g pointerEvents="none">
          <rect x={sel.x * CW - 4} y={sel.y * CH - 4} width={sel.w * CW + 8} height={sel.h * CH + 8} fill="none" stroke="#b8862f" strokeWidth={2 * scale} strokeDasharray={`${8 * scale} ${6 * scale}`} />
          {comparisonHandles(sel).map(([k, cx, cy]) => <rect key={k} data-comparison-handle={k} pointerEvents="all" style={{ cursor: `${k}-resize` }} x={cx * CW - HANDLE_PX * scale / 2} y={cy * CH - HANDLE_PX * scale / 2} width={HANDLE_PX * scale} height={HANDLE_PX * scale} rx={4 * scale} fill="#fdfbf6" stroke="#1d2840" strokeWidth={2.5 * scale} />)}
        </g>}
      </svg>
    </div>
  );
}

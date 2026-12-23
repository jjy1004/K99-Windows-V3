import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { ComparisonMark } from "@workspace/api-client-react";
import { comparisonHandles, dragComparisonMark, type ComparisonDrag } from "@/lib/comparison-geometry";
import {
  CH,
  CW,
  DEFAULT_PHOTO_TRANSFORM,
  TEXT_BOX_PAD,
  clampPhotoTransform,
  clampTextFontSize,
  computePhotoGeometry,
  editorPanels,
  measureAllTextMarkBounds,
  renderComparisonEditor,
  snapRotationDeg,
  type Box,
  type EditorRenderInput,
  type PhotoTransform,
} from "@/lib/comparison-editor-render";

type MarkMode = ComparisonDrag;
type CornerKey = "nw" | "ne" | "sw" | "se";

type ActiveDrag =
  | { kind: "split" }
  | { kind: "mark"; id: string; mode: MarkMode; sx: number; sy: number; orig: ComparisonMark }
  | { kind: "photo-pan"; side: "before" | "after"; sx: number; sy: number; boxW: number; boxH: number; orig: PhotoTransform }
  | { kind: "photo-resize"; side: "before" | "after"; cx: number; cy: number; startDist: number; orig: PhotoTransform }
  | { kind: "photo-rotate"; side: "before" | "after"; cx: number; cy: number; startAngle: number; orig: PhotoTransform };

const HANDLE_PX = 18;
/** 글자 마크 선택 네모·핸들은 텍스트를 가리지 않으면서 마우스로 쉽게 잡을 수 있는 크기(10x10)로 유지한다. */
const TEXT_HANDLE_PX = 10;

export function ComparisonEditorStage({
  input,
  selectedId,
  onSelect,
  onBegin,
  onLive,
  onOverflow,
  activeSlot,
  onSlotSelect,
  onSplit,
  onTransformChange,
  hideOverlays = false,
}: {
  input: EditorRenderInput;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onBegin: () => void;
  onLive: (marks: ComparisonMark[]) => void;
  onOverflow: (ids: string[]) => void;
  activeSlot?: "before" | "after";
  onSlotSelect?: (side: "before" | "after") => void;
  onSplit?: (ratio: number) => void;
  onTransformChange?: (side: "before" | "after", next: PhotoTransform) => void;
  hideOverlays?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const activeDrag = useRef<ActiveDrag | null>(null);
  const [rotatingDeg, setRotatingDeg] = useState<number | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [textBounds, setTextBounds] = useState<Record<string, Box>>({});
  const panels = editorPanels(input);
  const splitX = panels.before && panels.after ? (panels.before.x + panels.before.w + panels.after.x) / 2 : null;
  const overflowRef = useRef(onOverflow);
  overflowRef.current = onOverflow;
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const upd = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ratio = CW / CH;
      let w = rect.width;
      let h = w / ratio;
      if (h > rect.height) {
        h = rect.height;
        w = h * ratio;
      }
      setBoxSize({ w: Math.floor(w), h: Math.floor(h) });
      setScale(CW / Math.max(1, w));
    };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    let active = true;
    const draw = () => {
      if (!active) return;
      overflowRef.current(renderComparisonEditor(ctx, input));
      const measured = measureAllTextMarkBounds(ctx, input);
      setTextBounds(prev => (JSON.stringify(prev) === JSON.stringify(measured) ? prev : measured));
    };
    draw();
    void document.fonts?.ready.then(draw);
    return () => { active = false; };
  }, [input]);

  const toCanvasPt = (e: RPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const nx = (e.clientX - r.left) / Math.max(1, r.width);
    const ny = (e.clientY - r.top) / Math.max(1, r.height);
    return { nx, ny, cx: nx * CW, cy: ny * CH };
  };

  const captureOnSvg = (pointerId: number) => {
    try { svgRef.current?.setPointerCapture(pointerId); } catch { /* pointer capture 미지원 환경 무시 */ }
  };

  const sel = input.marks.find(m => m.id === selectedId) ?? null;

  const activeImg = activeSlot ? input[activeSlot] : null;
  const activePanel = activeSlot ? panels[activeSlot] : null;
  const activeTransform = activeSlot
    ? ((activeSlot === "before" ? input.beforeTransform : input.afterTransform) ?? DEFAULT_PHOTO_TRANSFORM)
    : DEFAULT_PHOTO_TRANSFORM;
  const activeGeom = !sel && activeSlot && activeImg && activePanel
    ? computePhotoGeometry(activeImg.naturalWidth, activeImg.naturalHeight, activePanel, activeTransform)
    : null;

  const startSplitDrag = (e: RPointerEvent) => {
    if (!onSplit) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect(null);
    activeDrag.current = { kind: "split" };
    captureOnSvg(e.pointerId);
  };

  const startPhotoPan = (side: "before" | "after", e: RPointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(null);
    onSlotSelect?.(side);
    const box = panels[side];
    if (!input[side] || !box || !onTransformChange) return;
    const p = toCanvasPt(e);
    const orig = (side === "before" ? input.beforeTransform : input.afterTransform) ?? DEFAULT_PHOTO_TRANSFORM;
    activeDrag.current = { kind: "photo-pan", side, sx: p.cx, sy: p.cy, boxW: box.w, boxH: box.h, orig };
    captureOnSvg(e.pointerId);
  };

  const startPhotoResize = (side: "before" | "after", e: RPointerEvent) => {
    if (!activeGeom || !onTransformChange) return;
    e.stopPropagation();
    e.preventDefault();
    const p = toCanvasPt(e);
    const startDist = Math.max(12, Math.hypot(p.cx - activeGeom.cx, p.cy - activeGeom.cy));
    activeDrag.current = { kind: "photo-resize", side, cx: activeGeom.cx, cy: activeGeom.cy, startDist, orig: activeTransform };
    captureOnSvg(e.pointerId);
  };

  const startPhotoRotate = (side: "before" | "after", e: RPointerEvent) => {
    if (!activeGeom || !onTransformChange) return;
    e.stopPropagation();
    e.preventDefault();
    const p = toCanvasPt(e);
    const startAngle = Math.atan2(p.cy - activeGeom.cy, p.cx - activeGeom.cx) * (180 / Math.PI);
    activeDrag.current = { kind: "photo-rotate", side, cx: activeGeom.cx, cy: activeGeom.cy, startAngle, orig: activeTransform };
    setRotatingDeg(activeTransform.rotation);
    captureOnSvg(e.pointerId);
  };

  const startMarkDrag = (m: ComparisonMark, mode: MarkMode, e: RPointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const p = toCanvasPt(e);
    onSelect(m.id);
    onBegin();
    let orig = m;
    if (m.kind === "text" && mode !== "move") {
      const tb = textBounds[m.id];
      if (tb) {
        orig = {
          ...m,
          w: Math.max(m.w, (tb.w - TEXT_BOX_PAD * 2) / CW),
          h: Math.max(m.h, (tb.h - TEXT_BOX_PAD * 2) / CH),
        };
      }
    }
    activeDrag.current = { kind: "mark", id: m.id, mode, sx: p.nx, sy: p.ny, orig };
    captureOnSvg(e.pointerId);
  };

  const handleSvgBackgroundDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.target === svgRef.current) onSelect(null);
  };

  const move = (e: RPointerEvent<SVGSVGElement>) => {
    const d = activeDrag.current;
    if (!d) return;
    const p = toCanvasPt(e);

    if (d.kind === "split") {
      const ratio = (p.cx - 14) / (CW - 28);
      onSplit?.(Math.max(0.2, Math.min(0.8, ratio)));
      return;
    }

    if (d.kind === "photo-pan" && onTransformChange) {
      const dx = p.cx - d.sx;
      const dy = p.cy - d.sy;
      onTransformChange(d.side, clampPhotoTransform({
        ...d.orig,
        panX: d.orig.panX + dx / d.boxW,
        panY: d.orig.panY + dy / d.boxH,
      }));
      return;
    }

    if (d.kind === "photo-resize" && onTransformChange) {
      const dist = Math.max(8, Math.hypot(p.cx - d.cx, p.cy - d.cy));
      const ratio = dist / d.startDist;
      onTransformChange(d.side, clampPhotoTransform({
        ...d.orig,
        scale: d.orig.scale * ratio,
      }));
      return;
    }

    if (d.kind === "photo-rotate" && onTransformChange) {
      const curAngle = Math.atan2(p.cy - d.cy, p.cx - d.cx) * (180 / Math.PI);
      const nextDeg = snapRotationDeg(d.orig.rotation + (curAngle - d.startAngle));
      setRotatingDeg(nextDeg);
      onTransformChange(d.side, clampPhotoTransform({
        ...d.orig,
        rotation: nextDeg,
      }));
      return;
    }

    if (d.kind === "mark") {
      const dx = p.nx - d.sx;
      const dy = p.ny - d.sy;
      const n = dragComparisonMark(d.orig, d.mode, dx, dy);
      if (d.orig.kind === "text" && d.mode !== "move" && d.orig.h > 0.01) {
        const scaleRatio = n.h / d.orig.h;
        n.fontSize = clampTextFontSize(d.orig.fontSize * scaleRatio);
      }
      onLive(input.marks.map(m => m.id === n.id ? n : m));
    }
  };

  const up = () => {
    activeDrag.current = null;
    setRotatingDeg(null);
  };

  const handleR = Math.max(9, (HANDLE_PX * scale) / 2);
  const strokeAccent = activeSlot === "after" ? "#dc2626" : "#111827";

  return (
    <div
      ref={hostRef}
      className="relative w-full h-full min-h-0 flex items-center justify-center select-none touch-none overflow-hidden"
      data-testid="comparison-stage-host"
    >
      <div
        className="relative select-none touch-none rounded-md overflow-hidden ring-1 ring-slate-300 shadow-sm"
        style={boxSize.w > 0 ? { width: `${boxSize.w}px`, height: `${boxSize.h}px` } : { width: "100%", height: "100%", visibility: "hidden" }}
        data-testid="comparison-stage"
      >
      <canvas
        ref={canvasRef}
        width={CW}
        height={CH}
        className="absolute inset-0 w-full h-full"
        aria-label="세탁 전후 비교 미리보기"
        role="img"
        data-testid="canvas-comparison-preview"
      />
      <svg
        ref={svgRef}
        viewBox={`0 0 ${CW} ${CH}`}
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full"
        onPointerDown={handleSvgBackgroundDown}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
        aria-label="사진 직접 조작 및 표시 편집 영역"
        data-testid="svg-comparison-handles"
      >
        {/* 1) 각 사진 패널 내부 이동(pan) 히트 영역 */}
        {(["before", "after"] as const).map(side => {
          const b = panels[side];
          if (!b) return null;
          return (
            <rect
              key={side}
              data-handle={`photo-pan-${side}`}
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              fill="transparent"
              style={{ cursor: input[side] ? "grab" : "pointer" }}
              onPointerDown={e => startPhotoPan(side, e)}
            />
          );
        })}

        {/* 2) 선택된 패널 외곽 강조선 */}
        {!hideOverlays && !sel && activeSlot && activePanel && (
          <rect
            x={activePanel.x + 2}
            y={activePanel.y + 2}
            width={activePanel.w - 4}
            height={activePanel.h - 4}
            rx={8}
            fill="none"
            stroke={strokeAccent}
            strokeWidth={3.5 * scale}
            pointerEvents="none"
          />
        )}

        {/* 3) 중앙 분할선 드래그 핸들 (저장/내보내기 중에는 숨겨 파란 가이드선 미노출 보장) */}
        {!hideOverlays && splitX !== null && onSplit && (
          <g data-handle="split-divider" style={{ cursor: "col-resize" }} onPointerDown={startSplitDrag}>
            <rect x={splitX - 16 * scale} y={64} width={32 * scale} height={740} fill="transparent" />
            <rect x={splitX - 4 * scale} y={370} width={8 * scale} height={100} rx={4 * scale} fill="#2563eb" pointerEvents="none" />
          </g>
        )}

        {/* 4) PPT/캔바 방식 사진 직접 조작 오버레이 (모서리 비율 확대/축소 + 상단 중앙 자유 회전) */}
        {!hideOverlays && activeGeom && activeSlot && (
          <g data-testid="photo-direct-controls">
            {/* 회전된 사진 바운딩 박스 */}
            <polygon
              points={[
                `${activeGeom.corners.nw.x},${activeGeom.corners.nw.y}`,
                `${activeGeom.corners.ne.x},${activeGeom.corners.ne.y}`,
                `${activeGeom.corners.se.x},${activeGeom.corners.se.y}`,
                `${activeGeom.corners.sw.x},${activeGeom.corners.sw.y}`,
              ].join(" ")}
              fill="none"
              stroke={strokeAccent}
              strokeWidth={2 * scale}
              strokeDasharray={`${7 * scale} ${5 * scale}`}
              pointerEvents="none"
            />
            {/* 상단 중앙 → 회전 핸들 연결선 */}
            <line
              x1={activeGeom.topCenter.x}
              y1={activeGeom.topCenter.y}
              x2={activeGeom.rotateHandle.x}
              y2={Math.max(20, Math.min(CH - 20, activeGeom.rotateHandle.y))}
              stroke={strokeAccent}
              strokeWidth={2 * scale}
              pointerEvents="none"
            />
            {/* 회전 핸들 (자유 회전 + 0°/90° 미세 스냅) */}
            <g
              data-handle="photo-rotate"
              data-testid="handle-photo-rotate"
              style={{ cursor: "grab" }}
              onPointerDown={e => startPhotoRotate(activeSlot, e)}
            >
              <circle
                cx={Math.max(20, Math.min(CW - 20, activeGeom.rotateHandle.x))}
                cy={Math.max(20, Math.min(CH - 20, activeGeom.rotateHandle.y))}
                r={handleR * 1.15}
                fill="#ffffff"
                stroke={strokeAccent}
                strokeWidth={2.5 * scale}
              />
              <circle
                cx={Math.max(20, Math.min(CW - 20, activeGeom.rotateHandle.x))}
                cy={Math.max(20, Math.min(CH - 20, activeGeom.rotateHandle.y))}
                r={handleR * 0.42}
                fill="none"
                stroke={strokeAccent}
                strokeWidth={2 * scale}
                pointerEvents="none"
              />
            </g>
            {/* 드래그 중 현재 회전 각도 표시 배지 */}
            {rotatingDeg !== null && (() => {
              const rx = Math.max(54, Math.min(CW - 54, activeGeom.rotateHandle.x));
              const ry = Math.max(46, Math.min(CH - 24, activeGeom.rotateHandle.y - 26 * scale));
              return (
                <g pointerEvents="none" data-testid="badge-rotation-angle">
                  <rect
                    x={rx - 34 * scale}
                    y={ry - 14 * scale}
                    width={68 * scale}
                    height={26 * scale}
                    rx={6 * scale}
                    fill="#111827"
                    fillOpacity={0.9}
                  />
                  <text
                    x={rx}
                    y={ry + 4 * scale}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={14 * scale}
                    fontWeight="700"
                  >
                    {Math.round(rotatingDeg)}°
                  </text>
                </g>
              );
            })()}
            {/* 4개 모서리 비율 유지 확대/축소 핸들 */}
            {(["nw", "ne", "sw", "se"] as CornerKey[]).map(corner => {
              const pt = activeGeom.corners[corner];
              const cx = Math.max(12, Math.min(CW - 12, pt.x));
              const cy = Math.max(12, Math.min(CH - 12, pt.y));
              return (
                <circle
                  key={corner}
                  data-handle={`photo-resize-${corner}`}
                  data-testid={`handle-photo-resize-${corner}`}
                  cx={cx}
                  cy={cy}
                  r={handleR}
                  fill="#ffffff"
                  stroke={strokeAccent}
                  strokeWidth={2.5 * scale}
                  style={{ cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize" }}
                  onPointerDown={e => startPhotoResize(activeSlot, e)}
                />
              );
            })}
          </g>
        )}

        {/* 5) 도형 및 글자 마크 본체 드래그 영역 (글자는 실제 줄바꿈·부분 확대가 반영된 전체 문단 바운딩 박스로 히트 판정) */}
        {input.marks.map(m => {
          const tb = m.kind === "text" ? textBounds[m.id] : undefined;
          const hx = tb ? tb.x : m.x * CW - 6;
          const hy = tb ? tb.y : m.y * CH - 6;
          const hw = tb ? tb.w : m.w * CW + 12;
          const hh = tb ? tb.h : m.h * CH + 12;
          return (
            <rect
              key={m.id}
              data-handle="mark-move"
              data-mark-id={m.id}
              x={hx}
              y={hy}
              width={hw}
              height={hh}
              fill="transparent"
              style={{ cursor: "move" }}
              onPointerDown={e => startMarkDrag(m, "move", e)}
            />
          );
        })}

        {/* 6) 선택된 도형/글자 외곽선 및 리사이즈 핸들 (글자는 실제 문단 전체 바운딩 박스 + 8px 패딩으로 동기화) */}
        {!hideOverlays && sel && (() => {
          const isText = sel.kind === "text";
          const tb = isText ? textBounds[sel.id] : undefined;
          const boxX = tb ? tb.x : sel.x * CW - (isText ? 1 : 4);
          const boxY = tb ? tb.y : sel.y * CH - (isText ? 1 : 4);
          const boxW = tb ? tb.w : sel.w * CW + (isText ? 2 : 8);
          const boxH = tb ? tb.h : sel.h * CH + (isText ? 2 : 8);
          const visualSize = (isText ? TEXT_HANDLE_PX : HANDLE_PX) * scale;
          const handles: [ComparisonDrag, number, number][] = isText
            ? [
                ["nw", boxX / CW, boxY / CH],
                ["ne", (boxX + boxW) / CW, boxY / CH],
                ["sw", boxX / CW, (boxY + boxH) / CH],
                ["se", (boxX + boxW) / CW, (boxY + boxH) / CH],
              ]
            : comparisonHandles(sel);
          return (
            <g data-testid={isText ? "selection-box-text" : "selection-box-shape"}>
              <rect
                x={boxX}
                y={boxY}
                width={boxW}
                height={boxH}
                fill="none"
                stroke="#b8862f"
                strokeOpacity={isText ? 0.75 : 1}
                strokeWidth={(isText ? 1.2 : 2) * scale}
                strokeDasharray={isText ? `${4 * scale} ${3 * scale}` : `${8 * scale} ${6 * scale}`}
                pointerEvents="none"
              />
              {handles.map(([k, cx, cy]) => (
                <g
                  key={k}
                  data-handle={`mark-resize-${k}`}
                  data-comparison-handle={k}
                  style={{ cursor: `${k}-resize` }}
                  onPointerDown={e => startMarkDrag(sel, k, e)}
                >
                  {isText && (
                    <rect
                      x={cx * CW - (12 * scale) / 2}
                      y={cy * CH - (12 * scale) / 2}
                      width={12 * scale}
                      height={12 * scale}
                      fill="transparent"
                    />
                  )}
                  <rect
                    x={cx * CW - visualSize / 2}
                    y={cy * CH - visualSize / 2}
                    width={visualSize}
                    height={visualSize}
                    rx={(isText ? 1.5 : 4) * scale}
                    fill="#fdfbf6"
                    stroke="#1d2840"
                    strokeWidth={(isText ? 1.2 : 2.5) * scale}
                    pointerEvents={isText ? "none" : "all"}
                  />
                </g>
              ))}
            </g>
          );
        })()}
      </svg>
      </div>
    </div>
  );
}

import type { ComparisonMark } from "@workspace/api-client-react";
import {
  BLACK,
  BLUE,
  CH,
  CW,
  MAX_MARKS,
  RED,
  clampMark,
  fitContain,
  loadImage,
  markFont,
  type Box,
  type ComparisonLayout,
} from "@/lib/comparison-render";

export { BLACK, BLUE, CH, CW, MAX_MARKS, RED, clampMark, loadImage, markFont, type Box, type ComparisonLayout };

/** 통합 글자 입력 크기 정책 (캔버스 기준 px) */
export const DEFAULT_TEXT_FONT_SIZE = 32;
export const MIN_TEXT_FONT_SIZE = 16;
export const MAX_TEXT_FONT_SIZE = 72;
export const TEXT_FONT_STEP = 4;

/** 캔버스 및 입력창 공용 서체 3종 */
export type TextFontFamily = "gothic" | "myeongjo" | "script";

export const TEXT_FONT_OPTIONS: { id: TextFontFamily; label: string; cssFamily: string }[] = [
  { id: "gothic", label: "고딕", cssFamily: '"IBM Plex Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif' },
  { id: "myeongjo", label: "신명조", cssFamily: '"Nanum Myeongjo", "Batang", "HCR Batang", Georgia, serif' },
  { id: "script", label: "필기체", cssFamily: '"Nanum Pen Script", "Nanum Brush Script", "Gungsuh", "Segoe Script", cursive' },
];

export function textFontCss(family: TextFontFamily = "gothic"): string {
  return TEXT_FONT_OPTIONS.find(f => f.id === family)?.cssFamily ?? TEXT_FONT_OPTIONS[0]!.cssFamily;
}

export function editorMarkFont(size: number, family: TextFontFamily = "gothic"): string {
  const weight = family === "script" ? "600" : "700";
  return `${weight} ${clampTextFontSize(size)}px ${textFontCss(family)}`;
}

export function clampTextFontSize(size: number): number {
  const rounded = Math.round(size);
  return Math.max(MIN_TEXT_FONT_SIZE, Math.min(MAX_TEXT_FONT_SIZE, rounded));
}

export interface PhotoTransform {
  /** 비율 유지 확대/축소 배율 (0.4 ~ 3.0, 기본 1) */
  scale: number;
  /** 패널 폭 대비 가로 이동 (-0.6 ~ 0.6, 기본 0) */
  panX: number;
  /** 패널 높이 대비 세로 이동 (-0.6 ~ 0.6, 기본 0) */
  panY: number;
  /** 자유 회전 각도 (도, -180 ~ 180, 기본 0) */
  rotation: number;
}

export const DEFAULT_PHOTO_TRANSFORM: PhotoTransform = {
  scale: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
};

export function normalizeRotationDeg(deg: number): number {
  let a = ((deg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return Math.round(a * 10) / 10;
}

/** 0° / ±90° / ±180° 근처(±3° 이내) 미세 스냅 */
export function snapRotationDeg(deg: number, threshold = 3): number {
  const n = normalizeRotationDeg(deg);
  for (const target of [-180, -90, 0, 90, 180]) {
    if (Math.abs(n - target) <= threshold) return target === -180 ? 180 : target;
  }
  return n;
}

export function clampPhotoTransform(t: PhotoTransform): PhotoTransform {
  return {
    scale: Math.round(Math.min(3.0, Math.max(0.4, t.scale)) * 100) / 100,
    panX: Math.round(Math.min(0.6, Math.max(-0.6, t.panX)) * 1000) / 1000,
    panY: Math.round(Math.min(0.6, Math.max(-0.6, t.panY)) * 1000) / 1000,
    rotation: normalizeRotationDeg(t.rotation),
  };
}

/** 1200x840 고급 컴팩트 프레임 (상단 헤더 40px, 좌우·하단 여백 최소화) */
const PAD_X = 8;
const PANEL_TOP = 44;
const PANEL_BOTTOM = 6;
const PANEL_GAP = 8;
const PANEL_H = CH - PANEL_TOP - PANEL_BOTTOM; // 790px
const FULL_W = CW - PAD_X * 2; // 1184px
const HALF_W = (FULL_W - PANEL_GAP) / 2; // 588px

export const EDITOR_BEFORE_BOX: Box = { x: PAD_X, y: PANEL_TOP, w: HALF_W, h: PANEL_H };
export const EDITOR_AFTER_BOX: Box = { x: PAD_X + HALF_W + PANEL_GAP, y: PANEL_TOP, w: HALF_W, h: PANEL_H };

const PAPER = "#f7f4ee";
const INK = "#1d2840";
const BRASS = "#b8862f";

/** 세탁 전/후 동일 규격 배지 (사진 안쪽 좌측 상단 모서리 고정) */
const BADGE_W = 124;
const BADGE_H = 38;
const BADGE_RADIUS = 8;
const BADGE_INSET = 12;
const BADGE_FONT_SIZE = 20;

/** 회전 핸들이 박스 상단 중앙에서 띄워지는 거리 (캔버스 px 기준) */
export const ROTATE_HANDLE_OFFSET = 38;

export interface Point2D {
  x: number;
  y: number;
}

export interface PhotoGeometry {
  cx: number;
  cy: number;
  drawW: number;
  drawH: number;
  rotation: number;
  rad: number;
  corners: {
    nw: Point2D;
    ne: Point2D;
    sw: Point2D;
    se: Point2D;
  };
  topCenter: Point2D;
  rotateHandle: Point2D;
}

function rotatePoint(cx: number, cy: number, dx: number, dy: number, rad: number): Point2D {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

/**
 * 미리보기(comparison-editor-stage.tsx)와 최종 PNG 저장(renderComparisonEditor)이
 * 100% 동일하게 참조하는 사진 변환 기하학 계산 함수.
 */
export function computePhotoGeometry(
  imgW: number,
  imgH: number,
  panelBox: Box,
  transform: PhotoTransform,
): PhotoGeometry {
  const t = clampPhotoTransform(transform);
  const base = fitContain(imgW, imgH, panelBox);
  const drawW = base.w * t.scale;
  const drawH = base.h * t.scale;
  const cx = panelBox.x + panelBox.w / 2 + t.panX * panelBox.w;
  const cy = panelBox.y + panelBox.h / 2 + t.panY * panelBox.h;
  const rad = (t.rotation * Math.PI) / 180;
  const hw = drawW / 2;
  const hh = drawH / 2;

  return {
    cx,
    cy,
    drawW,
    drawH,
    rotation: t.rotation,
    rad,
    corners: {
      nw: rotatePoint(cx, cy, -hw, -hh, rad),
      ne: rotatePoint(cx, cy, hw, -hh, rad),
      sw: rotatePoint(cx, cy, -hw, hh, rad),
      se: rotatePoint(cx, cy, hw, hh, rad),
    },
    topCenter: rotatePoint(cx, cy, 0, -hh, rad),
    rotateHandle: rotatePoint(cx, cy, 0, -hh - ROTATE_HANDLE_OFFSET, rad),
  };
}

export interface TextColorSpan {
  start: number;
  end: number;
  color: ComparisonMark["color"];
}

export interface TextSizeSpan {
  start: number;
  end: number;
  fontSize: number;
}

export interface EditorRenderInput {
  before: HTMLImageElement | null;
  after: HTMLImageElement | null;
  marks: ComparisonMark[];
  header: string;
  layout?: ComparisonLayout;
  splitRatio?: number;
  beforeTransform?: PhotoTransform;
  afterTransform?: PhotoTransform;
  fontFamily?: TextFontFamily;
  markFonts?: Record<string, TextFontFamily>;
  markColorSpans?: Record<string, TextColorSpan[]>;
  markSizeSpans?: Record<string, TextSizeSpan[]>;
  showBeforeBadge?: boolean;
  showAfterBadge?: boolean;
}

/**
 * 사진 1장만 선택되어도 layout === "split"일 때는 비교 창 전체를 강제 점유하지 않고
 * 좌(세탁 전) / 우(세탁 후) 2분할 비교 구도를 유지한다.
 */
export function editorPanels(
  input: Pick<EditorRenderInput, "layout" | "splitRatio">,
): { before: Box | null; after: Box | null } {
  const full: Box = { x: PAD_X, y: PANEL_TOP, w: FULL_W, h: PANEL_H };
  if (input.layout === "before") return { before: full, after: null };
  if (input.layout === "after") return { before: null, after: full };
  if (input.splitRatio === undefined) {
    return { before: EDITOR_BEFORE_BOX, after: EDITOR_AFTER_BOX };
  }
  const ratio = Math.max(0.2, Math.min(0.8, input.splitRatio));
  const beforeW = Math.round((FULL_W - PANEL_GAP) * ratio);
  const afterW = FULL_W - PANEL_GAP - beforeW;
  return {
    before: { x: PAD_X, y: PANEL_TOP, w: beforeW, h: PANEL_H },
    after: { x: PAD_X + beforeW + PANEL_GAP, y: PANEL_TOP, w: afterW, h: PANEL_H },
  };
}

function roundRectPath(ctx: CanvasRenderingContext2D, b: Box, r: number) {
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, r);
}

function drawPanel(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  b: Box,
  after: boolean,
  transform: PhotoTransform,
  showBadge = true,
) {
  ctx.save();
  roundRectPath(ctx, b, 10);
  ctx.fillStyle = img ? "#ffffff" : "#f1ede4";
  ctx.fill();
  ctx.clip();

  if (img) {
    const geom = computePhotoGeometry(img.naturalWidth, img.naturalHeight, b, transform);
    ctx.save();
    ctx.translate(geom.cx, geom.cy);
    ctx.rotate(geom.rad);
    ctx.drawImage(img, -geom.drawW / 2, -geom.drawH / 2, geom.drawW, geom.drawH);
    ctx.restore();
  } else {
    ctx.fillStyle = "#8a8275";
    ctx.font = markFont(20);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(after ? "세탁 후 사진을 선택해 주세요" : "세탁 전 사진을 선택해 주세요", b.x + b.w / 2, b.y + b.h / 2);
    ctx.textAlign = "start";
  }

  // 사진 안쪽 좌측 상단 모서리 동일 규격 배지 (수동 삭제/복원 상태 그대로 캔버스·저장 PNG에 반영)
  if (showBadge) {
    const badgeBox: Box = {
      x: b.x + BADGE_INSET,
      y: b.y + BADGE_INSET,
      w: BADGE_W,
      h: BADGE_H,
    };
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    roundRectPath(ctx, badgeBox, BADGE_RADIUS);
    ctx.fillStyle = after ? RED : BLACK;
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = markFont(BADGE_FONT_SIZE);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(after ? "세탁 후" : "세탁 전", badgeBox.x + badgeBox.w / 2, badgeBox.y + badgeBox.h / 2 + 1);
    ctx.textAlign = "start";
  }
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, b, 10);
  ctx.lineWidth = after ? 2.5 : 1.5;
  ctx.strokeStyle = after ? "#1e293b" : "#cbd5e1";
  ctx.stroke();
  ctx.restore();
}

function resolveCharSize(index: number, defaultSize: number, sizeSpans: TextSizeSpan[]): number {
  let size = defaultSize;
  for (const sp of sizeSpans) {
    if (index >= sp.start && index < sp.end) size = clampTextFontSize(sp.fontSize);
  }
  return size;
}

function resolveCharColor(index: number, defaultColor: string, colorSpans: TextColorSpan[]): string {
  let color = defaultColor;
  for (const sp of colorSpans) {
    if (index >= sp.start && index < sp.end) color = sp.color;
  }
  return color;
}

interface StyledLine {
  text: string;
  start: number;
  width: number;
  maxFontSize: number;
  lineH: number;
}

/** 글자 마크 선택 사각형·히트 영역 상하좌우 최소 패딩 (캔버스 px) */
export const TEXT_BOX_PAD = 8;

function layoutStyledText(
  ctx: CanvasRenderingContext2D,
  text: string,
  boxW: number,
  boxH: number,
  defaultSize: number,
  family: TextFontFamily,
  sizeSpans: TextSizeSpan[],
): { lines: StyledLine[]; maxLineW: number; totalH: number; overflow: boolean } {
  const maxW = Math.max(24, boxW);
  const lines: StyledLine[] = [];
  let cursor = 0;
  const paragraphs = text.split("\n");

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx]!;
    if (para.length === 0) {
      lines.push({ text: "", start: cursor, width: 0, maxFontSize: defaultSize, lineH: Math.round(defaultSize * 1.24) });
      cursor += 1;
      continue;
    }
    let lineStart = cursor;
    let lineText = "";
    let lineW = 0;
    let lineMaxSize = 0;

    for (let i = 0; i < para.length; i++) {
      const ch = para[i]!;
      const idx = cursor + i;
      const chSize = resolveCharSize(idx, defaultSize, sizeSpans);
      ctx.font = editorMarkFont(chSize, family);
      const chW = ctx.measureText(ch).width;
      if (lineText && lineW + chW > maxW) {
        const ms = lineMaxSize || defaultSize;
        lines.push({ text: lineText, start: lineStart, width: lineW, maxFontSize: ms, lineH: Math.round(ms * 1.24) });
        lineStart = idx;
        lineText = ch;
        lineW = chW;
        lineMaxSize = chSize;
      } else {
        lineText += ch;
        lineW += chW;
        if (chSize > lineMaxSize) lineMaxSize = chSize;
      }
    }
    const ms = lineMaxSize || defaultSize;
    lines.push({ text: lineText, start: lineStart, width: lineW, maxFontSize: ms, lineH: Math.round(ms * 1.24) });
    cursor += para.length + 1;
  }

  const maxLineW = lines.reduce((m, l) => Math.max(m, l.width), 0);
  const totalH = lines.reduce((sum, l) => sum + l.lineH, 0);
  return { lines, maxLineW, totalH, overflow: totalH > boxH + 4 };
}

/**
 * 실제 줄바꿈·부분 폰트 크기(run/span)·줄간격과 상하좌우 패딩(8px)을 반영해
 * 글자 마크 문단 전체를 감싸는 캔버스 좌표 바운딩 박스를 계산한다.
 */
export function measureTextMarkBounds(
  ctx: CanvasRenderingContext2D,
  m: ComparisonMark,
  input: Pick<EditorRenderInput, "fontFamily" | "markFonts" | "markSizeSpans">,
): Box {
  const x = m.x * CW;
  const y = m.y * CH;
  const w = m.w * CW;
  const h = m.h * CH;
  if (m.kind !== "text" || !m.text.trim()) {
    return { x, y, w, h };
  }
  const fontSize = clampTextFontSize(m.fontSize);
  const family = input.markFonts?.[m.id] ?? input.fontFamily ?? "gothic";
  const sizeSpans = input.markSizeSpans?.[m.id] ?? [];
  const lay = layoutStyledText(ctx, m.text, w, h, fontSize, family, sizeSpans);
  const strokeExtra = Math.ceil(Math.max(3, (lay.lines.reduce((mx, l) => Math.max(mx, l.maxFontSize), fontSize)) * 0.12));
  const contentW = Math.max(w, lay.maxLineW + strokeExtra);
  const contentH = Math.max(h, lay.totalH + strokeExtra);
  const bx = Math.max(2, x - TEXT_BOX_PAD);
  const by = Math.max(2, y - TEXT_BOX_PAD);
  const bw = Math.min(CW - bx - 2, contentW + TEXT_BOX_PAD * 2);
  const bh = Math.min(CH - by - 2, contentH + TEXT_BOX_PAD * 2);
  return { x: bx, y: by, w: Math.max(24, bw), h: Math.max(24, bh) };
}

export function measureAllTextMarkBounds(
  ctx: CanvasRenderingContext2D,
  input: Pick<EditorRenderInput, "marks" | "fontFamily" | "markFonts" | "markSizeSpans">,
): Record<string, Box> {
  const out: Record<string, Box> = {};
  ctx.save();
  for (const m of input.marks) {
    if (m.kind === "text") {
      out[m.id] = measureTextMarkBounds(ctx, m, input);
    }
  }
  ctx.restore();
  return out;
}

function drawStyledLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  lineStart: number,
  x: number,
  y: number,
  maxLineFontSize: number,
  defaultColor: string,
  defaultSize: number,
  family: TextFontFamily,
  colorSpans: TextColorSpan[],
  sizeSpans: TextSizeSpan[],
) {
  if (!colorSpans.length && !sizeSpans.length) {
    ctx.font = editorMarkFont(defaultSize, family);
    ctx.lineWidth = Math.max(3, defaultSize * 0.2);
    ctx.fillStyle = defaultColor;
    ctx.strokeText(line, x, y);
    ctx.fillText(line, x, y);
    return;
  }
  let curX = x;
  let seg = "";
  let segColor = defaultColor;
  let segSize = defaultSize;
  const flush = () => {
    if (!seg) return;
    ctx.font = editorMarkFont(segSize, family);
    ctx.lineWidth = Math.max(3, segSize * 0.2);
    ctx.fillStyle = segColor;
    // 같은 줄 안의 서로 다른 크기 글자들이 바닥선 기준으로 자연스럽게 정렬되도록 오프셋 보정
    const yOffset = (maxLineFontSize - segSize) * 0.85;
    ctx.strokeText(seg, curX, y + yOffset);
    ctx.fillText(seg, curX, y + yOffset);
    curX += ctx.measureText(seg).width;
    seg = "";
  };
  for (let i = 0; i < line.length; i++) {
    const idx = lineStart + i;
    const c = resolveCharColor(idx, defaultColor, colorSpans);
    const s = resolveCharSize(idx, defaultSize, sizeSpans);
    if (c !== segColor || s !== segSize) {
      flush();
      segColor = c;
      segSize = s;
    }
    seg += line[i]!;
  }
  flush();
}

export function renderComparisonEditor(ctx: CanvasRenderingContext2D, input: EditorRenderInput): string[] {
  ctx.save();
  ctx.clearRect(0, 0, CW, CH);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CW, CH);

  // 컴팩트 상단 브랜드 헤더 (높이 40px)
  ctx.fillStyle = BRASS;
  ctx.fillRect(PAD_X, 10, 5, 24);
  ctx.fillStyle = INK;
  ctx.font = markFont(20);
  ctx.textBaseline = "middle";
  ctx.fillText(input.header, PAD_X + 12, 22, 620);

  const isTextOnlyCard = !input.before && !input.after;
  if (isTextOnlyCard) {
    // 사진 0장 상태: 기본 '안내 문구 전송' 텍스트는 캔버스에 자동 노출하지 않고
    // 깨끗한 카드 바탕 위에 사용자가 직접 올린 글자·도형 마크와 선택된 라벨만 렌더링한다.
    const cardBox: Box = { x: PAD_X, y: PANEL_TOP, w: FULL_W, h: PANEL_H };
    ctx.save();
    roundRectPath(ctx, cardBox, 12);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#cbd5e1";
    ctx.stroke();
    ctx.restore();
  } else {
    const panels = editorPanels(input);
    if (panels.before) {
      drawPanel(ctx, input.before, panels.before, false, input.beforeTransform ?? DEFAULT_PHOTO_TRANSFORM, input.showBeforeBadge !== false);
    }
    if (panels.after) {
      drawPanel(ctx, input.after, panels.after, true, input.afterTransform ?? DEFAULT_PHOTO_TRANSFORM, input.showAfterBadge !== false);
    }
  }

  // 도형 및 글자 마크 렌더링 (정규화 좌표 0..1 및 부분 색상 구간 지원)
  const overflow: string[] = [];
  for (const m of input.marks) {
    const x = m.x * CW, y = m.y * CH, w = m.w * CW, h = m.h * CH;
    if (m.kind === "rectangle") {
      ctx.lineWidth = 5;
      ctx.strokeStyle = m.color;
      ctx.strokeRect(x, y, w, h);
    } else if (m.kind === "ellipse") {
      ctx.lineWidth = 5;
      ctx.strokeStyle = m.color;
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      if (!m.text.trim()) continue;
      const fontSize = clampTextFontSize(m.fontSize);
      const family = input.markFonts?.[m.id] ?? input.fontFamily ?? "gothic";
      const colorSpans = input.markColorSpans?.[m.id] ?? [];
      const sizeSpans = input.markSizeSpans?.[m.id] ?? [];
      ctx.textBaseline = "top";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(255,255,255,.94)";
      // 모든 글자 마크가 measureTextMarkBounds와 100% 동일한 layoutStyledText를 사용해
      // 줄바꿈·부분 폰트 크기·줄간격과 선택 사각형 바운딩 박스가 정확히 일치하도록 유지한다.
      const lay = layoutStyledText(ctx, m.text, w, h, fontSize, family, sizeSpans);
      if (lay.overflow) overflow.push(m.id);
      let curY = y;
      for (const l of lay.lines) {
        const ly = curY + (l.lineH - l.maxFontSize) / 2;
        drawStyledLine(ctx, l.text, l.start, x, ly, l.maxFontSize, m.color, fontSize, family, colorSpans, sizeSpans);
        curY += l.lineH;
      }
    }
  }
  ctx.restore();
  return overflow;
}

/** 저장용 1200x840 PNG 생성 (선택선/핸들 미포함, 사진 회전·비율 확대·이동·좌상단 통일 배지·글자 동일 반영) */
export async function exportComparisonEditorPng(input: EditorRenderInput): Promise<string> {
  try { await document.fonts.load(editorMarkFont(22, input.fontFamily ?? "gothic")); } catch { /* 기본 글꼴 사용 */ }
  const c = document.createElement("canvas");
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("이미지를 만들 수 없습니다.");
  renderComparisonEditor(ctx, input);
  const url = c.toDataURL("image/png");
  if ((url.length - 22) * 0.75 > 4 * 1024 * 1024) throw new Error("결과 이미지가 4MB를 넘습니다. 다른 사진을 선택해 주세요.");
  return url;
}

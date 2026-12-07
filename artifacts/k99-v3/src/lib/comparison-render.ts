import type { ComparisonMark } from "@workspace/api-client-react";

/** 결과 PNG 크기 (서버 계약: 정확히 1200x840) */
export const CW = 1200;
export const CH = 840;
export type Box = { x: number; y: number; w: number; h: number };
/** 세탁 전(왼쪽, 작게) / 세탁 후(오른쪽, 크게·강조) 프레임 */
export const BEFORE_BOX: Box = { x: 40, y: 116, w: 488, h: 576 };
export const AFTER_BOX: Box = { x: 560, y: 100, w: 600, h: 608 };
export const RED = "#dc2626" as const;
export const BLUE = "#2563eb" as const;
export const BLACK = "#111111" as const;
export const MAX_MARKS = 60;
const PAPER = "#f5efe3", INK = "#1d2840", BRASS = "#b8862f";

export type ComparisonLayout = "split" | "before" | "after";
export type RenderInput = { before: HTMLImageElement | null; after: HTMLImageElement | null; marks: ComparisonMark[]; header: string; layout?: ComparisonLayout; splitRatio?: number };

export function comparisonPanels(input: Pick<RenderInput, "before" | "after" | "layout" | "splitRatio">): { before: Box | null; after: Box | null } {
  const full = { x: 40, y: 100, w: 1120, h: 608 };
  if (input.layout === "before" || (input.before && !input.after)) return { before: full, after: null };
  if (input.layout === "after" || (input.after && !input.before)) return { before: null, after: full };
  if (input.splitRatio === undefined) return { before: BEFORE_BOX, after: AFTER_BOX };
  const edge = 40 + 1120 * Math.max(0.15, Math.min(0.85, input.splitRatio));
  return { before: { x: 40, y: 116, w: edge - 56, h: 576 }, after: { x: edge + 16, y: 100, w: 1144 - edge, h: 608 } };
}

export const markFont = (size: number) => `700 ${size}px 'IBM Plex Sans KR', 'Apple SD Gothic Neo', sans-serif`;

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("사진을 불러오지 못했습니다."));
    img.src = src;
  });
}

/** 비율 유지(contain) 배치. 왜곡·자르기 없음 */
export function fitContain(iw: number, ih: number, b: Box): Box {
  const s = Math.min(b.w / iw, b.h / ih);
  const w = iw * s, h = ih * s;
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
}

/** 글자 줄바꿈(한글은 글자 단위). 상자 높이를 넘으면 overflow=true */
export function layoutText(ctx: CanvasRenderingContext2D, m: ComparisonMark) {
  ctx.font = markFont(m.fontSize);
  const maxW = Math.max(m.fontSize, m.w * CW);
  const lines: string[] = [];
  let tooWide = false;
  for (const para of m.text.split("\n")) {
    let line = "";
    for (const ch of Array.from(para)) {
      const t = line + ch;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = ch === " " ? "" : ch; }
      else line = t;
      if (ctx.measureText(line).width > maxW) tooWide = true;
    }
    lines.push(line);
  }
  const lineH = Math.round(m.fontSize * 1.3);
  return { lines, lineH, overflow: tooWide || lines.length * lineH > m.h * CH + 0.5, needH: lines.length * lineH };
}

function rr(ctx: CanvasRenderingContext2D, b: Box, r: number) {
  ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, r);
}

function drawPanel(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, b: Box, after: boolean) {
  ctx.save();
  if (after) { ctx.shadowColor = "rgba(29,40,64,.28)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; }
  rr(ctx, { x: b.x - 10, y: b.y - 10, w: b.w + 20, h: b.h + 20 }, 14);
  ctx.fillStyle = after ? "#fdfbf6" : "#ebe4d6"; ctx.fill();
  ctx.restore();
  if (after) { ctx.lineWidth = 3; ctx.strokeStyle = INK; rr(ctx, { x: b.x - 10, y: b.y - 10, w: b.w + 20, h: b.h + 20 }, 14); ctx.stroke(); }
  if (img) { const f = fitContain(img.naturalWidth, img.naturalHeight, b); ctx.drawImage(img, f.x, f.y, f.w, f.h); }
  else { ctx.fillStyle = "#d9d0bf"; ctx.fillRect(b.x, b.y, b.w, b.h); }
  // 라벨
  const label = after ? "세탁 후 사진" : "세탁 전 사진";
  ctx.font = markFont(after ? 26 : 22);
  const tw = ctx.measureText(label).width + 28, lh = after ? 42 : 36;
  rr(ctx, { x: b.x - 10, y: b.y - 10 - lh / 2, w: tw, h: lh }, 8);
  ctx.fillStyle = after ? INK : "#7a7160"; ctx.fill();
  ctx.fillStyle = after ? "#f5efe3" : "#f5efe3"; ctx.textBaseline = "middle";
  ctx.fillText(label, b.x + 4, b.y - 10);
}

export function renderComparison(ctx: CanvasRenderingContext2D, input: RenderInput): string[] {
  ctx.save();
  ctx.clearRect(0, 0, CW, CH);
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, CW, CH);
  ctx.fillStyle = BRASS; ctx.fillRect(40, 30, 6, 34);
  ctx.fillStyle = INK; ctx.font = markFont(26); ctx.textBaseline = "middle";
  ctx.fillText(input.header, 58, 48, 600); // 상단 글자 기본 위치(x≥684)와 겹치지 않도록 폭 제한
  const panels = comparisonPanels(input);
  if (panels.before) drawPanel(ctx, input.before, panels.before, false);
  if (panels.after) drawPanel(ctx, input.after, panels.after, true);
  if (panels.before && panels.after) {
    const mid = (panels.before.x + panels.before.w + panels.after.x) / 2;
    ctx.fillStyle = BRASS; ctx.beginPath(); ctx.moveTo(mid - 6, 390); ctx.lineTo(mid + 10, 404); ctx.lineTo(mid - 6, 418); ctx.closePath(); ctx.fill();
  }
  const overflow: string[] = [];
  for (const m of input.marks) {
    const x = m.x * CW, y = m.y * CH, w = m.w * CW, h = m.h * CH;
    if (m.kind === "rectangle") { ctx.lineWidth = 5; ctx.strokeStyle = m.color; ctx.strokeRect(x, y, w, h); }
    else if (m.kind === "ellipse") { ctx.lineWidth = 5; ctx.strokeStyle = m.color; ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.stroke(); }
    else {
      const lay = layoutText(ctx, m);
      if (lay.overflow) overflow.push(m.id);
      ctx.font = markFont(m.fontSize); ctx.textBaseline = "top"; ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(3, m.fontSize * 0.2); ctx.strokeStyle = "rgba(255,255,255,.92)"; ctx.fillStyle = m.color;
      lay.lines.forEach((l, i) => { const ly = y + i * lay.lineH + (lay.lineH - m.fontSize) / 2; ctx.strokeText(l, x, ly); ctx.fillText(l, x, ly); });
    }
  }
  ctx.restore();
  return overflow;
}

/** 저장용 PNG 생성: 선택선/핸들은 포함되지 않음 */
export async function exportComparisonPng(input: RenderInput): Promise<string> {
  try { await document.fonts.load(markFont(24)); } catch { /* 기본 글꼴 사용 */ }
  const c = document.createElement("canvas");
  c.width = CW; c.height = CH;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("이미지를 만들 수 없습니다.");
  const over = renderComparison(ctx, input);
  if (over.length) throw new Error("상자를 넘는 글자가 있습니다. 글자 상자를 키우거나 글자 크기를 줄여 주세요.");
  const url = c.toDataURL("image/png");
  if ((url.length - 22) * 0.75 > 4 * 1024 * 1024) throw new Error("결과 이미지가 4MB를 넘습니다. 다른 사진을 선택해 주세요.");
  return url;
}

export const clampMark = (m: ComparisonMark): ComparisonMark => {
  const w = Math.min(1, Math.max(0.005, m.w)), h = Math.min(1, Math.max(0.005, m.h));
  return { ...m, w, h, x: Math.min(1 - w, Math.max(0, m.x)), y: Math.min(1 - h, Math.max(0, m.y)) };
};

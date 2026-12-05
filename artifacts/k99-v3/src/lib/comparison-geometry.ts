import type { ComparisonMark } from "@workspace/api-client-react";
import { clampMark } from "./comparison-render";

export type ComparisonResize = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export type ComparisonDrag = ComparisonResize | "move";

export function comparisonHandles(m: ComparisonMark): [ComparisonResize, number, number][] {
  return [
    ["nw", m.x, m.y], ["n", m.x + m.w / 2, m.y], ["ne", m.x + m.w, m.y],
    ["e", m.x + m.w, m.y + m.h / 2], ["se", m.x + m.w, m.y + m.h],
    ["s", m.x + m.w / 2, m.y + m.h], ["sw", m.x, m.y + m.h], ["w", m.x, m.y + m.h / 2],
  ];
}

export function dragComparisonMark(o: ComparisonMark, mode: ComparisonDrag, dx: number, dy: number): ComparisonMark {
  if (mode === "move") return clampMark({ ...o, x: o.x + dx, y: o.y + dy });
  let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
  if (mode.includes("w")) x1 = Math.min(x2 - 0.01, Math.max(0, o.x + dx));
  if (mode.includes("e")) x2 = Math.max(x1 + 0.01, Math.min(1, x2 + dx));
  if (mode.includes("n")) y1 = Math.min(y2 - 0.01, Math.max(0, o.y + dy));
  if (mode.includes("s")) y2 = Math.max(y1 + 0.01, Math.min(1, y2 + dy));
  return clampMark({ ...o, x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
}

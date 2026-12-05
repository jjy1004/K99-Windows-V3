import assert from "node:assert/strict";
import type { ComparisonMark } from "@workspace/api-client-react";
import { comparisonHandles, dragComparisonMark } from "./comparison-geometry";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
for (const kind of ["ellipse", "rectangle", "text"] as const) {
  const mark: ComparisonMark = { id: kind, kind, x: 0.2, y: 0.3, w: 0.25, h: 0.2, color: "#dc2626", text: "", fontSize: 28 };
  assert.deepEqual(comparisonHandles(mark).map(([mode]) => mode), ["nw", "n", "ne", "e", "se", "s", "sw", "w"]);
  for (const mode of ["n", "s"] as const) {
    const next = dragComparisonMark(mark, mode, 0.12, -0.05);
    near(next.x, mark.x); near(next.w, mark.w);
    near(next.h, mode === "n" ? 0.25 : 0.15);
  }
  for (const mode of ["w", "e"] as const) {
    const next = dragComparisonMark(mark, mode, -0.05, 0.12);
    near(next.y, mark.y); near(next.h, mark.h);
    near(next.w, mode === "w" ? 0.3 : 0.2);
  }
  for (const mode of ["nw", "ne", "se", "sw"] as const) {
    const next = dragComparisonMark(mark, mode, 0.05, -0.04);
    near(next.w, mode.includes("w") ? 0.2 : 0.3);
    near(next.h, mode.includes("n") ? 0.24 : 0.16);
  }
  for (const [mode] of comparisonHandles(mark)) for (const delta of [-10, 10]) {
    const next = dragComparisonMark(mark, mode, delta, delta);
    assert.ok(next.w >= 0.005 && next.h >= 0.005 && next.x >= 0 && next.y >= 0);
    assert.ok(next.x + next.w <= 1 + 1e-9 && next.y + next.h <= 1 + 1e-9);
  }
  const moved = dragComparisonMark(mark, "move", 0.1, 0.2);
  near(moved.x, 0.3); near(moved.y, 0.5); near(moved.w, mark.w); near(moved.h, mark.h);
}
console.info("통과: 원·타원·사각형·글자 이동 및 8방향 크기 조절·한 축 보존·경계 제한");

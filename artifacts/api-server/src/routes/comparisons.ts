import { Router, type IRouter } from "express";
import {
  GetComparisonSourcesParams, GetComparisonSourcesResponse,
  ImportComparisonSourcesParams, ImportComparisonSourcesResponse,
  SaveComparisonParams, SaveComparisonBody, SaveComparisonResponse,
} from "@workspace/api-zod";
import { comparisonSources, importComparisonSources, saveComparison } from "../lib/k99-comparisons";
import { assertDesktopCaller } from "../lib/k99-desktop";
import { fail } from "../lib/k99-types";

const router: IRouter = Router();
router.use("/orders/:id", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST" && process.platform === "win32")
    assertDesktopCaller(req.socket.remoteAddress ?? "", req.headers.origin, req.headers.host ?? "", req.headers["sec-fetch-site"] as string | undefined);
  next();
});
router.get("/orders/:id/comparison-sources", (req, res) => {
  const p = GetComparisonSourcesParams.parse(req.params);
  res.json(GetComparisonSourcesResponse.parse(comparisonSources(p.id)));
});
router.post("/orders/:id/comparison-sources", (req, res) => {
  const p = ImportComparisonSourcesParams.parse(req.params);
  res.json(ImportComparisonSourcesResponse.parse(importComparisonSources(p.id)));
});
router.post("/orders/:id/comparisons", (req, res) => {
  const p = SaveComparisonParams.parse(req.params), input = SaveComparisonBody.safeParse(req.body);
  if (!input.success) throw fail("사진 선택·도형·글자·비교 이미지 형식을 확인해 주세요.");
  res.json(SaveComparisonResponse.parse(saveComparison(p.id, input.data)));
});
export default router;

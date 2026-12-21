import { Router } from "express";
import { GetMonitorVideoLibraryResponse, RefreshMonitorVideoLibraryResponse, OpenMonitorVideoFolderResponse, OpenMonitorVideoFolderParams, GetMonitorVideoFileParams } from "@workspace/api-zod";
import { monitorVideoLibrary, openMonitorVideoFolder, resolveMonitorVideoFile } from "../lib/k99-monitor-videos";
import { fail } from "../lib/k99-types";
const router = Router();
router.get("/videos/library", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetMonitorVideoLibraryResponse.parse(monitorVideoLibrary(true)));
});
router.post("/videos/refresh", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(RefreshMonitorVideoLibraryResponse.parse(monitorVideoLibrary(true)));
});
router.post("/videos/folders/:kind", async (req, res) => {
  const params = OpenMonitorVideoFolderParams.safeParse(req.params);
  if (!params.success) throw fail("영상 폴더 구분이 올바르지 않습니다.");
  res.json(OpenMonitorVideoFolderResponse.parse(await openMonitorVideoFolder(params.data.kind)));
});
router.get("/videos/files/:slot/:version.mp4", (req, res) => {
  const params = GetMonitorVideoFileParams.safeParse(req.params);
  if (!params.success) throw fail("영상 번호·목록 버전이 올바르지 않습니다.");
  const file = resolveMonitorVideoFile(params.data.slot, params.data.version);
  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Cache-Control", "no-store");
  res.sendFile(file, { headers: { "Content-Type": "video/mp4", "Cache-Control": "no-store" } });
});
export default router;

import { Router, type IRouter } from "express";
import { diagnoseAndRepairMobileQr, openCapturePhotoFolderForDoctor } from "../lib/mobile-qr-doctor";

const router: IRouter = Router();

router.post("/mobile-qr-doctor/check", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await diagnoseAndRepairMobileQr());
});

router.post("/mobile-qr-doctor/open-folder", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const orderId = typeof req.body?.orderId === "string" ? req.body.orderId : undefined;
  const kind = req.body?.kind === "comparison" ? "comparison" : "intake";
  res.json(await openCapturePhotoFolderForDoctor(orderId, kind));
});

export default router;

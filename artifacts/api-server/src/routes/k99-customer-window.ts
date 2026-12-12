import { Router, type IRouter } from "express";
import { listWindowsScreens, placeCustomerWindowOnSecondaryMonitor } from "../lib/k99-customer-window";

const router: IRouter = Router();

router.get("/customer-window/screens", async (_req, res) => {
  const result = await listWindowsScreens();
  res.json(result);
});

router.post("/customer-window/place", async (req, res) => {
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as { titleMarker?: unknown; maximize?: unknown };
  const titleMarker = typeof body.titleMarker === "string" ? body.titleMarker : undefined;
  const maximize = body.maximize === true;
  const result = await placeCustomerWindowOnSecondaryMonitor({ titleMarker, maximize });
  res.json(result);
});

export default router;

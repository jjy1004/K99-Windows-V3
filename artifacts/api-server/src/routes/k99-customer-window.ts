import { Router, type IRouter } from "express";
import {
  listWindowsScreens,
  normalizeCustomerMonitorMode,
  placeCustomerWindowOnSecondaryMonitor,
} from "../lib/k99-customer-window";
import { readState } from "../lib/k99-store";

const router: IRouter = Router();

function configuredMonitorMode() {
  try {
    return normalizeCustomerMonitorMode(readState().settings.customerMonitorMode);
  } catch {
    return "auto" as const;
  }
}

router.get("/customer-window/screens", async (req, res) => {
  const mode = typeof req.query.mode === "string"
    ? normalizeCustomerMonitorMode(req.query.mode)
    : configuredMonitorMode();
  const result = await listWindowsScreens(process.platform, undefined, mode);
  res.json(result);
});

router.post("/customer-window/place", async (req, res) => {
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
    titleMarker?: unknown;
    maximize?: unknown;
    mode?: unknown;
  };
  const titleMarker = typeof body.titleMarker === "string" ? body.titleMarker : undefined;
  const maximize = body.maximize !== false;
  const mode = typeof body.mode === "string"
    ? normalizeCustomerMonitorMode(body.mode)
    : configuredMonitorMode();
  const result = await placeCustomerWindowOnSecondaryMonitor({ titleMarker, maximize, mode });
  res.json(result);
});

export default router;

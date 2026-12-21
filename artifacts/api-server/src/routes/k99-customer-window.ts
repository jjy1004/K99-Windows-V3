import { Router, type IRouter } from "express";
import { DisplayManager } from "../lib/display-manager";
import { readState, transaction } from "../lib/k99-store";
import { settingsDefaults } from "../lib/k99-settings";

const router: IRouter = Router();

function configuredPreference() {
  try {
    const s = readState().settings;
    return {
      mode: DisplayManager.normalizeMode(s.customerMonitorMode),
      preferredDisplayId: DisplayManager.normalizeDisplayId(s.customerMonitorDisplayId),
    };
  } catch {
    return { mode: "auto" as const, preferredDisplayId: "" };
  }
}

function persistDisplayPreference(next: { mode?: unknown; displayId?: unknown }) {
  try {
    return transaction((state) => {
      const currentMode = DisplayManager.normalizeMode(state.settings.customerMonitorMode);
      const currentId = DisplayManager.normalizeDisplayId(state.settings.customerMonitorDisplayId);
      const mode = next.mode !== undefined ? DisplayManager.normalizeMode(next.mode) : currentMode;
      const displayId = next.displayId !== undefined ? DisplayManager.normalizeDisplayId(next.displayId) : currentId;
      if (mode === currentMode && displayId === currentId) {
        return { mode, displayId, saved: false };
      }
      const revision = (state.settings.settingsRevision ?? 0) + 1;
      state.settings = settingsDefaults({
        ...state.settings,
        customerMonitorMode: mode,
        customerMonitorDisplayId: displayId,
        settingsRevision: revision,
      });
      return { mode, displayId, saved: true };
    });
  } catch {
    return { mode: "auto" as const, displayId: "", saved: false };
  }
}

router.get("/customer-window/screens", async (req, res) => {
  const pref = configuredPreference();
  const mode = typeof req.query.mode === "string"
    ? DisplayManager.normalizeMode(req.query.mode)
    : pref.mode;
  const preferredDisplayId = typeof req.query.preferredDisplayId === "string"
    ? DisplayManager.normalizeDisplayId(req.query.preferredDisplayId)
    : pref.preferredDisplayId;
  const result = await DisplayManager.listDisplays(process.platform, undefined, mode, preferredDisplayId);
  res.json(result);
});

router.post("/customer-window/preference", (req, res) => {
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
    mode?: unknown;
    displayId?: unknown;
  };
  const saved = persistDisplayPreference({ mode: body.mode, displayId: body.displayId });
  res.json(saved);
});

router.post("/customer-window/place", async (req, res) => {
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
    titleMarker?: unknown;
    maximize?: unknown;
    mode?: unknown;
    preferredDisplayId?: unknown;
    persist?: unknown;
  };
  const pref = configuredPreference();
  const titleMarker = typeof body.titleMarker === "string" ? body.titleMarker : undefined;
  const maximize = body.maximize !== false;
  const mode = typeof body.mode === "string"
    ? DisplayManager.normalizeMode(body.mode)
    : pref.mode;
  const preferredDisplayId = typeof body.preferredDisplayId === "string"
    ? DisplayManager.normalizeDisplayId(body.preferredDisplayId)
    : pref.preferredDisplayId;

  const result = await DisplayManager.placeCustomerWindow({
    titleMarker,
    maximize,
    mode,
    preferredDisplayId,
  });

  // 1) 명시적 persist=true(예: '2번 모니터로 이동' 버튼) 또는
  // 2) 구버전 마이그레이션: 선호 모니터 ID가 비어 있고 보조 모니터 배치 검증에 성공한 경우
  //    서버 SQLite 설정에 영구 저장해 재시작·업데이트 후에도 동일 보조 모니터로 복원한다.
  if (result.placed && result.verified && result.monitor && !result.fallbackToPrimary) {
    const actualId = result.actualDisplayId || result.monitor.deviceName;
    if (body.persist === true) {
      persistDisplayPreference({
        mode,
        displayId: result.monitor.isPrimary ? undefined : actualId,
      });
    } else if (!pref.preferredDisplayId && !result.monitor.isPrimary && actualId) {
      persistDisplayPreference({ displayId: actualId });
    }
  } else if (body.persist === true && typeof body.mode === "string") {
    persistDisplayPreference({ mode });
  }

  res.json(result);
});

export default router;

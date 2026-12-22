import type {
  LuxuryPricingCriteria,
  RemoteSupportDiagnosticSummary,
  SetupDiagnosisAnswers,
  SetupStepProgress,
  SetupWizardPhase,
  SetupWizardState,
  StandardFoldersResult,
  UsbDetectionSnapshot,
  V3HealthCheckResult,
  WizardCatalogItem,
  WizardCustomerSearchItem,
  WizardEnvironmentInfo,
  WizardMessageTemplate,
  WizardStoreSnapshot,
} from "./types";

const BASE_PREFIX = (
  (typeof import.meta !== "undefined" && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) ||
  "/"
).replace(/\/$/, "");
const API_BASE = `${BASE_PREFIX}/api/setup-wizard`;

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    cache: "no-store",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof (body as { error?: unknown }).error === "string"
        ? (body as { error: string }).error
        : "잠시 연결이 원활하지 않습니다. 걱정하지 마시고 다시 한 번 눌러 주세요.";
    const error = new Error(message) as Error & { status?: number; body?: unknown };
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body as T;
}

export interface WizardStateResponse {
  exists: boolean;
  recoveredFromCorruption?: boolean;
  shouldShowBanner: boolean;
  environment: WizardEnvironmentInfo;
  storeSnapshot: WizardStoreSnapshot;
  state: SetupWizardState;
}

export const setupWizardApi = {
  getState: () => requestJson<WizardStateResponse>("/state"),

  saveDiagnosis: (diagnosis: SetupDiagnosisAnswers, phase?: SetupWizardPhase, currentStepId?: string | null) =>
    requestJson<{ state: SetupWizardState }>("/diagnosis", {
      method: "PUT",
      body: JSON.stringify({ diagnosis, phase, currentStepId }),
    }),

  saveStep: (
    stepId: string,
    patch: Partial<SetupStepProgress> & { phase?: SetupWizardPhase; currentStepId?: string | null },
  ) =>
    requestJson<{ state: SetupWizardState; step: SetupStepProgress }>(`/steps/${encodeURIComponent(stepId)}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),

  dismissBanner: () =>
    requestJson<{ state: SetupWizardState; shouldShowBanner: boolean }>("/banner/dismiss", {
      method: "POST",
    }),

  completeWizard: () =>
    requestJson<{ state: SetupWizardState }>("/complete", { method: "POST" }),

  resetWizard: () =>
    requestJson<{ state: SetupWizardState }>("/reset", { method: "POST" }),

  saveSafeStoreInfo: (payload: {
    storeName?: string;
    phone?: string;
    bankName?: string;
    bankAccount?: string;
    bankHolder?: string;
    introduction?: string;
    messageOperatingHours?: string;
    storeDiscountNotice?: string;
    archiveRoot?: string;
    applyMode?: "fill_empty_only" | "confirm_overwrite";
    expectedRevision?: number;
  }) =>
    requestJson<{
      saved: boolean;
      revision: number;
      appliedFields: string[];
      preservedFields: string[];
      message: string;
    }>("/actions/store-info", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getCatalog: () => requestJson<{ items: WizardCatalogItem[] }>("/actions/catalog"),

  saveCatalogItem: (payload: {
    id: string;
    name: string;
    category: string;
    price: number;
    premiumPrice: number;
    expectedRevision: number;
  }) =>
    requestJson<{ saved: boolean; item: WizardCatalogItem; message: string }>("/actions/catalog-save", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getLuxuryCriteria: () =>
    requestJson<{ criteria: LuxuryPricingCriteria; revision: number; luxuryCatalog: WizardCatalogItem[] }>(
      "/actions/luxury-criteria",
    ),

  saveLuxuryCriteria: (
    payload: Partial<LuxuryPricingCriteria> & {
      applyMode?: "fill_empty_only" | "confirm_overwrite";
      expectedRevision?: number;
    },
  ) =>
    requestJson<{
      saved: boolean;
      revision: number;
      criteria: LuxuryPricingCriteria;
      preservedV3Fields?: string[];
      appliedV3Fields?: string[];
      message: string;
    }>("/actions/luxury-criteria", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getMessages: () =>
    requestJson<{
      settingsRevision: number;
      messageOperatingHours: string;
      storeDiscountNotice: string;
      templates: WizardMessageTemplate[];
    }>("/actions/messages"),

  saveMessages: (payload: {
    messages?: Record<string, string>;
    messageTitles?: Record<string, string>;
    messageOperatingHours?: string;
    storeDiscountNotice?: string;
    applyMode?: "fill_empty_only" | "confirm_overwrite";
    expectedRevision?: number;
  }) =>
    requestJson<{
      saved: boolean;
      revision: number;
      appliedFields: string[];
      preservedFields: string[];
      message: string;
    }>("/actions/messages", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  importCustomers: (rows: { name: string; phone: string; address?: string; note?: string }[]) =>
    requestJson<{
      imported: boolean;
      created: number;
      updated: number;
      unchanged: number;
      skippedInvalid: number;
      totalCustomers: number;
      message: string;
    }>("/actions/customers-import", {
      method: "POST",
      body: JSON.stringify({ rows }),
    }),

  searchCustomers: (query: string) =>
    requestJson<{ totalCustomers: number; items: WizardCustomerSearchItem[] }>(
      `/actions/customers-search?q=${encodeURIComponent(query)}`,
    ),

  getV3Health: () => requestJson<V3HealthCheckResult>("/actions/v3-health"),

  ensureStandardFolders: (archiveRoot?: string) =>
    requestJson<StandardFoldersResult>("/actions/ensure-folders", {
      method: "POST",
      body: JSON.stringify({ archiveRoot }),
    }),

  checkIriun: () =>
    requestJson<{ state: string; positioned: boolean; message: string }>("/actions/iriun-check", {
      method: "POST",
    }),

  previewVcf: () =>
    requestJson<{ ok: boolean; totalRows: number; exportableCount: number; message: string }>("/actions/vcf-preview"),

  exportVcf: () =>
    requestJson<{ state: string; count: number; opened: boolean; filename?: string; path?: string; message: string }>(
      "/actions/vcf-export",
      { method: "POST" },
    ),

  usbStatus: () => requestJson<UsbDetectionSnapshot>("/usb/status"),

  usbStartWait: (timeoutMs?: number) =>
    requestJson<UsbDetectionSnapshot>("/usb/wait", {
      method: "POST",
      body: JSON.stringify({ timeoutMs }),
    }),

  usbStopWait: () =>
    requestJson<UsbDetectionSnapshot>("/usb/stop", {
      method: "POST",
    }),

  prepareWaitVideos: (archiveRoot?: string) =>
    requestJson<{
      state: "ready" | "local_required" | "failed";
      resolvedRoot: string;
      promoFolderPath: string;
      individualFolderPath: string;
      allAlreadyExist: boolean;
      existingCount: number;
      totalCount: number;
      files: {
        index: number;
        targetFileName: string;
        folderKind: "promo" | "individual";
        folderName: string;
        fullPath: string;
        existsWithData: boolean;
        sizeBytes: number;
      }[];
      message: string;
    }>("/actions/wait-videos/prepare", {
      method: "POST",
      body: JSON.stringify({ archiveRoot }),
    }),

  downloadOneWaitVideo: (index: number, archiveRoot?: string) =>
    requestJson<{
      ok: boolean;
      index: number;
      totalCount: number;
      targetFileName: string;
      fullPath: string;
      skipped: boolean;
      sizeBytes: number;
      savedCount?: number;
      retryable?: boolean;
      failureCode?: string;
      message: string;
    }>("/actions/wait-videos/download-one", {
      method: "POST",
      body: JSON.stringify({ index, archiveRoot }),
    }),

  openWaitVideoFolder: (folderKind: "promo" | "individual", archiveRoot?: string) =>
    requestJson<{
      ok: boolean;
      previewSimulation?: boolean;
      folderKind: "promo" | "individual";
      folderPath: string;
      files?: { name: string; sizeBytes: number }[];
      message: string;
    }>("/actions/wait-videos/open-folder", {
      method: "POST",
      body: JSON.stringify({ folderKind, archiveRoot }),
    }),

  runAutoRecovery: (stepId: string, errorCode?: string) =>
    requestJson<{
      stepId: string;
      stepCode: string;
      attempted: boolean;
      recovered: boolean;
      attemptCount: number;
      nextStage: "ready" | "auto_recovering" | "fallback_available" | "resolved";
      message: string;
      checkedAt: string;
    }>("/safety/recover", {
      method: "POST",
      body: JSON.stringify({ stepId, errorCode }),
    }),

  requestFallback: (stepId: string, action: "remote_support" | "temporary_skip", extra?: { note?: string; reason?: string }) =>
    requestJson<{
      stepId: string;
      stepCode: string;
      action: "remote_support" | "temporary_skip";
      accepted: boolean;
      message: string;
      diagnosticSummary?: RemoteSupportDiagnosticSummary;
      recordedAt: string;
    }>("/safety/fallback", {
      method: "POST",
      body: JSON.stringify({ stepId, action, ...extra }),
    }),

  getDiagnosticSummary: (stepId: string) =>
    requestJson<RemoteSupportDiagnosticSummary>(`/safety/diagnostic-summary?stepId=${encodeURIComponent(stepId)}`),
};

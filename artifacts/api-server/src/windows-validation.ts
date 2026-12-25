// 검증용 실행 파일 전용 진입점. 기존 웹 서버·업무 로직은 변경하지 않는다.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import api from "./app";
import { dataRoot, readState, transaction } from "./lib/k99-store";
import { startAutomaticBackups } from "./lib/k99-backups";
import { disposeLocalImeWorker } from "./lib/k99-ime";
import { startMobileCaptureGateway } from "./lib/k99-mobile-gateway";
import { configureAccessRuntime } from "./lib/access-local";
import { configureGoogleContacts } from "./routes/google-contacts";
import { configureLocalUpdates } from "./lib/k99-local-update";
import { createHelpImageMiddleware, HELP_DIRECTORY_NAME } from "@workspace/k99-core/help-images";
import { ensureStartupIriun } from "./lib/k99-iriun";
import { resolveBackupFolderName, resolveExistingArchiveRoot, resolveIntakeFolderName } from "./lib/k99-paths";

interface Options { profileRoot: string; webRoot: string; sourceCommit: string; payloadId: string; smoke: boolean; firstLaunch: boolean;
  initialStorage?: { archiveRoot: string; intakePhotoPath: string; comparisonPhotoPath: string; backupPath: string };
  automatic?: Parameters<typeof configureLocalUpdates>[2] & { middleware(req: express.Request, res: express.Response, next: express.NextFunction): void } }
/** 준비 응답 뒤 자동 백업·Iriun 실행을 시작하기까지의 여유 시간 */
const DEFERRED_START_MS = 3000;
export async function startVerificationServer(options: Options) {
  configureLocalUpdates(options.sourceCommit, options.webRoot, options.automatic);
  configureAccessRuntime({ mode: "desktop", profileRoot: options.profileRoot });
  if (!options.smoke) configureGoogleContacts(options.profileRoot, () => readState().customers.map(({ name, phone }) => ({ name, phone })));
  const expectedDataRoot = path.join(options.profileRoot, "local-data", "k99-v3-preview");
  if (path.resolve(dataRoot) !== path.resolve(expectedDataRoot))
    throw new Error("검증 저장소 격리 경로가 일치하지 않아 실행을 중지했습니다.");
  if (!fs.existsSync(path.join(options.webRoot, "index.html"))) throw new Error("검증용 화면 파일이 없습니다.");
  // 새 검증 DB에서만 경로를 지정한다. 기존 검증 설정·매장 원본은 덮어쓰지 않는다.
  if (options.firstLaunch && process.platform === "win32") transaction(state => {
    if ((state.settings.settingsRevision ?? 0) !== 0) return;
    const root = resolveExistingArchiveRoot();
    const intakeFolder = resolveIntakeFolderName(root);
    const backupFolder = resolveBackupFolderName(root);
    state.settings = { ...state.settings,
      ...(options.initialStorage ?? { archiveRoot: root,
        intakePhotoPath: path.win32.join(root, intakeFolder),
        comparisonPhotoPath: path.win32.join(root, "02_세탁전후사진"),
        backupPath: path.win32.join(root, backupFolder, "V3_검증용") }),
      labelPrinter: "TSC", laundryTagMode: "label", tagEnabled: true, tagMode: "print-dialog", settingsRevision: 1 };
  });
  const app = express();
  let origin = "";
  let ready = false;
  app.use((req, res, next) => {
    const port = new URL(origin).port;
    const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
    const allowedOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`]);
    if (!req.headers.host || !allowedHosts.has(req.headers.host) || (req.headers.origin && !allowedOrigins.has(req.headers.origin))) {
      res.status(403).json({ error: "검증 프로그램에 표시된 로컬 주소에서만 접근할 수 있습니다." }); return;
    }
    next();
  });
  if (options.automatic) app.use(options.automatic.middleware);
  app.get("/__k99_validation/health", (_req, res) => res.json({
    application: "K99-Smart-Laundry-V3-Verification", payloadId: options.payloadId,
    sourceCommit: options.sourceCommit, originalV2Connected: false, ready, pid: process.pid,
  }));
  app.use(api);
  app.use((req, res, next) => {
    if (req.path === "/api" || req.path.startsWith("/api/")) { res.status(404).json({ error: "없는 API 경로입니다." }); return; }
    next();
  });
  app.use(createHelpImageMiddleware({
    root: path.join(options.webRoot, "help"),
    externalRoot: path.join(path.dirname(process.execPath), HELP_DIRECTORY_NAME),
  }));
  app.use(express.static(options.webRoot, { index: false, dotfiles: "deny" }));
  app.use((req, res) => {
    if (req.method === "GET" && req.accepts("html")) res.sendFile(path.join(options.webRoot, "index.html"));
    else res.sendStatus(404);
  });
  const server = app.listen(options.smoke ? 0 : 47993, "127.0.0.1");
  await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("검증 서버 주소를 확인하지 못했습니다.");
  origin = `http://127.0.0.1:${address.port}`;
  // 업데이트 도우미는 제한 시간 안의 준비 응답으로 성공을 판단한다. 부가 작업은 준비를 알린 뒤에 한다.
  ready = true;
  // 업무 서버는 계속 루프백 전용. 휴대폰에는 토큰 촬영 경로만 별도 제공한다.
  const mobile = !options.smoke && process.platform === "win32" ? startMobileCaptureGateway() : Promise.resolve(async () => {});
  let closed = false;
  let stopBackups: (() => void) | undefined;
  const deferred = options.smoke ? undefined : setTimeout(() => {
    if (closed) return;
    stopBackups = startAutomaticBackups();
    const autoStart = readState().settings.iriunAutoStart !== false;
    void ensureStartupIriun(autoStart);
  }, DEFERRED_START_MS);
  return {
    origin,
    close: async () => {
      closed = true;
      if (deferred) clearTimeout(deferred);
      stopBackups?.();
      disposeLocalImeWorker();
      await (await mobile)();
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
      });
    },
    async verify() {
      const stateHash = () => createHash("sha256").update(JSON.stringify(readState())).digest("hex");
      const before = stateHash();
      const workspace = await fetch(origin + "/api/workspace");
      const data = readState();
      const access = await fetch(origin + "/api/access/state");
      const accessState = await access.json() as { allowed: boolean; user: unknown; configured: boolean };
      const page = await fetch(origin + "/management");
      const html = await page.text();
      const script = html.match(/src="([^"]+\.js)"/)?.[1];
      const asset = script && script.startsWith("/assets/") ? await fetch(origin + script) : undefined;
      const blocked = await fetch(origin + "/api/workspace", { headers: { Origin: "https://example.invalid" } });
      const missing = await fetch(origin + "/api/없는검증경로");
      const settings = { archiveRoot: data.settings.archiveRoot, intakePhotoPath: data.settings.intakePhotoPath,
        comparisonPhotoPath: data.settings.comparisonPhotoPath, backupPath: data.settings.backupPath };
      const tagDefaults = { labelPrinter: data.settings.labelPrinter, laundryTagMode: data.settings.laundryTagMode,
        tagEnabled: data.settings.tagEnabled, tagMode: data.settings.tagMode };
      const root = resolveExistingArchiveRoot();
      const intakeFolder = resolveIntakeFolderName(root);
      const backupFolder = resolveBackupFolderName(root);
      const freshDefaultsValid = !options.firstLaunch || process.platform !== "win32"
        || (settings.archiveRoot === root && settings.intakePhotoPath === path.win32.join(root, intakeFolder)
          && settings.comparisonPhotoPath === path.win32.join(root, "02_세탁전후사진") && settings.backupPath === path.win32.join(root, backupFolder, "V3_검증용")
          && tagDefaults.labelPrinter === "TSC" && tagDefaults.laundryTagMode === "label" && tagDefaults.tagEnabled && tagDefaults.tagMode === "print-dialog");
      const passed = workspace.status === 401 && Array.isArray(data.customers) && access.status === 200 && !accessState.allowed && accessState.user === null
        && page.status === 200 && html.includes('<div id="root">') && asset?.status === 200
        && blocked.status === 403 && missing.status === 401 && before === stateHash() && freshDefaultsValid;
      if (!passed) throw new Error("실행 파일의 화면·API·외부 접근 차단·저장소 보존 검사에 실패했습니다.");
      return { passed, platform: process.platform, arch: process.arch, sourceCommit: options.sourceCommit,
        originalV2Connected: false, statePreserved: before === stateHash(), stateFingerprint: before, loopbackOnly: true,
        workspaceStatus: workspace.status, anonymousAccessBlocked: true, accessStatus: access.status, pageStatus: page.status, scriptStatus: asset.status,
        crossOriginBlocked: true, unknownApiStatus: missing.status, freshDefaultsValid, settings, tagDefaults };
    },
  };
}

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { readState } from "../lib/k99-store";
import { resolveExistingArchiveRoot } from "../lib/k99-paths";
import { inspectStoreFolderHealth, reconcileStoreFolders } from "./folder-reconcile";
import type { LocalExecutionContext } from "./types";
import { isLocalWindowsContext } from "./windows-ops";

export const WAIT_VIDEOS_RELEASE_BASE =
  "https://github.com/jjy1004/K99-wait-videos/releases/download/v1.0";

/** 정상 영상 최소 용량 하한 (1MB) — 오류 HTML·손상 소용량 파일 저장 원천 차단 */
export const MIN_VALID_VIDEO_BYTES = 1024 * 1024;
/** 단일 영상 다운로드 타임아웃 (5분) */
const WAIT_VIDEO_DOWNLOAD_TIMEOUT_MS = 300_000;

/** text/*, application/json, application/xml, HTML 오류 응답 차단 */
export function isBlockedVideoContentType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  const normalized = contentType.split(";")[0]!.trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized.startsWith("text/") ||
    normalized === "application/json" ||
    normalized === "application/xml" ||
    normalized === "application/xhtml+xml" ||
    normalized.includes("html") ||
    normalized.includes("+json") ||
    normalized.includes("+xml")
  );
}

/** ISO BMFF MP4 매직 헤더(offset 4~7 === "ftyp") 검증 */
export function hasMp4FtypHeader(filePath: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, header, 0, 12, 0);
    return bytesRead >= 8 && header.toString("ascii", 4, 8) === "ftyp";
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // 무시
      }
    }
  }
}

export const WAIT_VIDEO_PROMO_FOLDER = "02_모니터 영상";
export const WAIT_VIDEO_LEGACY_ALIAS_FOLDERS = ["03_고객모니터영상", "03_모니터영상"] as const;
export const WAIT_VIDEO_INDIVIDUAL_SUBFOLDER = "개별안내영상";
export const WAIT_VIDEO_INDIVIDUAL_FOLDER = `${WAIT_VIDEO_PROMO_FOLDER}/${WAIT_VIDEO_INDIVIDUAL_SUBFOLDER}`;

/** 기존 정상 매장(03_고객모니터영상 등)은 별칭으로 그대로 보존하고, 신규/복구 매장은 '02_모니터 영상'을 사용한다. */
function resolveActivePromoFolderName(
  root: string,
  pathModule: typeof path.win32 | typeof path.posix,
): string {
  const stdDir = pathModule.join(root, WAIT_VIDEO_PROMO_FOLDER);
  if (fs.existsSync(stdDir)) return WAIT_VIDEO_PROMO_FOLDER;
  for (const alias of WAIT_VIDEO_LEGACY_ALIAS_FOLDERS) {
    const aliasDir = pathModule.join(root, alias);
    if (fs.existsSync(aliasDir)) return alias;
  }
  return WAIT_VIDEO_PROMO_FOLDER;
}

function resolveSpecFolderPath(
  root: string,
  spec: Pick<WaitVideoSpec, "folderKind">,
  pathModule: typeof path.win32 | typeof path.posix,
): string {
  const promoDir = pathModule.join(root, resolveActivePromoFolderName(root, pathModule));
  return spec.folderKind === "promo"
    ? promoDir
    : pathModule.join(promoDir, WAIT_VIDEO_INDIVIDUAL_SUBFOLDER);
}

export interface WaitVideoSpec {
  index: number;
  sourceAssetName: string;
  folderKind: "promo" | "individual";
  folderName: string;
  /** 반드시 .mp4 확장자를 붙이지 않은 지정 한글 파일명 */
  targetFileName: string;
  /** GitHub 릴리스 에셋 기대 바이트 용량 (구버전 용량 불일치 감지 기준) */
  expectedBytes: number;
  downloadUrl: string;
}

export const WAIT_VIDEO_SPECS: readonly WaitVideoSpec[] = [
  {
    index: 0,
    sourceAssetName: "05_.2.mp4",
    folderKind: "promo",
    folderName: WAIT_VIDEO_PROMO_FOLDER,
    targetFileName: "05_대기 영상",
    expectedBytes: 84_175_606,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/05_.2.mp4`,
  },
  {
    index: 1,
    sourceAssetName: "01_.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "01_가격 정책",
    expectedBytes: 37_997_965,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/01_.mp4`,
  },
  {
    index: 2,
    sourceAssetName: "02_.1.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "02_세탁 방법",
    expectedBytes: 19_058_444,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/02_.1.mp4`,
  },
  {
    index: 3,
    sourceAssetName: "03_.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "03_드라이세탁",
    expectedBytes: 60_351_509,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/03_.mp4`,
  },
  {
    index: 4,
    sourceAssetName: "04_.1.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "04_운동화세탁",
    expectedBytes: 15_659_306,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/04_.1.mp4`,
  },
] as const;

export interface WaitVideoFileStatus {
  index: number;
  targetFileName: string;
  folderKind: "promo" | "individual";
  folderName: string;
  fullPath: string;
  existsWithData: boolean;
  sizeBytes: number;
  expectedBytes: number;
}

export interface WaitVideoPrepareResult {
  state: "ready" | "failed";
  previewSimulation: boolean;
  resolvedRoot: string;
  promoFolderPath: string;
  individualFolderPath: string;
  allAlreadyExist: boolean;
  existingCount: number;
  totalCount: number;
  files: WaitVideoFileStatus[];
  message: string;
}

export interface WaitVideoDownloadOneResult {
  ok: boolean;
  retryable?: boolean;
  previewSimulation: boolean;
  index: number;
  totalCount: number;
  targetFileName: string;
  fullPath: string;
  skipped: boolean;
  sizeBytes: number;
  message: string;
}

export interface WaitVideoOpenFolderResult {
  ok: boolean;
  previewSimulation: boolean;
  folderKind: "promo" | "individual";
  folderPath: string;
  files: { name: string; sizeBytes: number }[];
  message: string;
}

function resolveVideoWorkspaceRoot(options: {
  ctx?: LocalExecutionContext;
  configuredArchiveRoot?: string;
}): {
  isLocalWindows: boolean;
  root: string;
  pathModule: typeof path.win32 | typeof path.posix;
} {
  const isLocalWindows = isLocalWindowsContext(options.ctx);
  if (!isLocalWindows) {
    // Replit 웹 미리보기 환경: 매장 운영 데이터와 완전히 분리된 전용 테스트 폴더에서 실제 파일 배치 실테스트 지원
    const previewRoot = path.join(os.tmpdir(), "k99-setup-wizard-preview-videos");
    return {
      isLocalWindows: false,
      root: previewRoot,
      pathModule: path.posix,
    };
  }

  const configured = (options.configuredArchiveRoot ?? readState().settings.archiveRoot ?? "").trim();
  let resolved = configured || resolveExistingArchiveRoot();
  const driveMatch = /^([A-Za-z]):[\\/]/.exec(resolved);
  if (driveMatch) {
    const driveLetter = driveMatch[1]!.toUpperCase();
    if (driveLetter !== "C" && !fs.existsSync(`${driveLetter}:\\`)) {
      resolved = `C:${resolved.slice(2)}`;
    }
  } else if (!path.isAbsolute(resolved)) {
    resolved = resolveExistingArchiveRoot();
  }

  return {
    isLocalWindows: true,
    root: resolved,
    pathModule: process.platform === "win32" ? path.win32 : path.posix,
  };
}

function parsePositiveContentLength(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null;
}

/** 원격 HEAD 요청으로 실제 Content-Length를 조회하고, 조회 실패 시 spec.expectedBytes로 폴백한다. */
async function resolveExpectedBytes(spec: WaitVideoSpec): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(spec.downloadUrl, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": "K99-V3-Setup-Wizard" },
      signal: controller.signal,
    });
    if (res.ok) {
      const remoteBytes = parsePositiveContentLength(res.headers.get("content-length"));
      if (remoteBytes !== null) {
        return remoteBytes;
      }
    }
  } catch {
    // 네트워크 제한·타임아웃 시 로컬 기대 용량 기준으로 폴백
  } finally {
    clearTimeout(timer);
  }
  return spec.expectedBytes;
}

function inspectFileStatuses(
  root: string,
  pathModule: typeof path.win32 | typeof path.posix,
): WaitVideoFileStatus[] {
  return WAIT_VIDEO_SPECS.map((spec) => {
    const folderPath = resolveSpecFolderPath(root, spec, pathModule);
    const fullPath = pathModule.join(folderPath, spec.targetFileName);
    let sizeBytes = 0;
    let existsWithData = false;
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && stat.size === spec.expectedBytes) {
        sizeBytes = stat.size;
        existsWithData = true;
      } else if (stat.isFile() && stat.size > 0) {
        sizeBytes = stat.size;
      }
    } catch {
      // 파일 미존재
    }
    return {
      index: spec.index,
      targetFileName: spec.targetFileName,
      folderKind: spec.folderKind,
      folderName: spec.folderName,
      fullPath,
      existsWithData,
      sizeBytes,
      expectedBytes: spec.expectedBytes,
    };
  });
}

/** 1단계: 영상 폴더 준비 ([기준 경로]\02_모니터 영상 및 [기준 경로]\02_모니터 영상\개별안내영상 자동 생성, 꼬임 매장만 안전 복구) */
export function prepareWaitVideoFolders(options: {
  ctx?: LocalExecutionContext;
  configuredArchiveRoot?: string;
} = {}): WaitVideoPrepareResult {
  const { isLocalWindows, root, pathModule } = resolveVideoWorkspaceRoot(options);
  if (isLocalWindows && fs.existsSync(root)) {
    const health = inspectStoreFolderHealth(root);
    if (!health.isHealthy && (health.duplicateLegacyFolders.length > 0 || health.misplacedGuideVideosInPromo.length > 0)) {
      reconcileStoreFolders(root, { dryRun: false });
    }
  }
  const activePromoName = resolveActivePromoFolderName(root, pathModule);
  const promoFolderPath = pathModule.join(root, activePromoName);
  const individualFolderPath = pathModule.join(promoFolderPath, WAIT_VIDEO_INDIVIDUAL_SUBFOLDER);

  try {
    if (!fs.existsSync(promoFolderPath)) {
      fs.mkdirSync(promoFolderPath, { recursive: true });
    }
    if (!fs.existsSync(individualFolderPath)) {
      fs.mkdirSync(individualFolderPath, { recursive: true });
    }
  } catch {
    return {
      state: "failed",
      previewSimulation: !isLocalWindows,
      resolvedRoot: root,
      promoFolderPath,
      individualFolderPath,
      allAlreadyExist: false,
      existingCount: 0,
      totalCount: WAIT_VIDEO_SPECS.length,
      files: inspectFileStatuses(root, pathModule),
      message: "영상 폴더를 만들지 못했습니다. 드라이브 권한을 확인해주세요.",
    };
  }

  const files = inspectFileStatuses(root, pathModule);
  const existingCount = files.filter((f) => f.existsWithData).length;
  const allAlreadyExist = existingCount === WAIT_VIDEO_SPECS.length;

  return {
    state: "ready",
    previewSimulation: !isLocalWindows,
    resolvedRoot: root,
    promoFolderPath,
    individualFolderPath,
    allAlreadyExist,
    existingCount,
    totalCount: WAIT_VIDEO_SPECS.length,
    files,
    message: allAlreadyExist
      ? "영상 폴더가 준비되었고, 5개 영상이 이미 모두 저장되어 있습니다."
      : "영상 폴더 2개가 준비되었습니다.",
  };
}

/** 2단계: 지정 인덱스(0~4) 영상 1개 다운로드 및 .mp4 없는 지정 한글 파일명 저장 (4중 검증 + 실패 시 0건 저장·retryable 반환) */
export async function downloadOneWaitVideo(options: {
  index: number;
  ctx?: LocalExecutionContext;
  configuredArchiveRoot?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<WaitVideoDownloadOneResult> {
  const spec = WAIT_VIDEO_SPECS[options.index];
  if (!spec) {
    throw new Error("올바른 영상 번호(0~4)가 아닙니다.");
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? WAIT_VIDEO_DOWNLOAD_TIMEOUT_MS;
  const { isLocalWindows, root, pathModule } = resolveVideoWorkspaceRoot(options);
  const folderPath = resolveSpecFolderPath(root, spec, pathModule);
  const fullPath = pathModule.join(folderPath, spec.targetFileName);

  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
  }

  const failRetryable = (message: string): WaitVideoDownloadOneResult => ({
    ok: false,
    retryable: true,
    previewSimulation: !isLocalWindows,
    index: spec.index,
    totalCount: WAIT_VIDEO_SPECS.length,
    targetFileName: spec.targetFileName,
    fullPath,
    skipped: false,
    sizeBytes: 0,
    message,
  });

  // 기대 용량 기준: spec.expectedBytes와 원격 HEAD 중 더 큰 값 이상, 최소 MIN_VALID_VIDEO_BYTES(1MB) 보장
  // (응답 Content-Length로 기대치를 낮춰 덮어쓰는 우회 금지)
  const remoteHeadBytes = options.fetchImpl ? spec.expectedBytes : await resolveExpectedBytes(spec);
  const requiredMinBytes = Math.max(MIN_VALID_VIDEO_BYTES, spec.expectedBytes, remoteHeadBytes);

  try {
    const existing = fs.statSync(fullPath);
    if (existing.isFile() && existing.size >= requiredMinBytes && hasMp4FtypHeader(fullPath)) {
      return {
        ok: true,
        previewSimulation: !isLocalWindows,
        index: spec.index,
        totalCount: WAIT_VIDEO_SPECS.length,
        targetFileName: spec.targetFileName,
        fullPath,
        skipped: true,
        sizeBytes: existing.size,
        message: `${spec.targetFileName} 이미 정상 영상으로 저장됨`,
      };
    }
  } catch {
    // 새로 다운로드 진행
  }

  const tempPath = `${fullPath}.part`;
  const cleanupTemp = () => {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // 무시
    }
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(spec.downloadUrl, {
      redirect: "follow",
      headers: { "User-Agent": "K99-V3-Setup-Wizard" },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      cleanupTemp();
      return failRetryable(`${spec.targetFileName} 다운로드 실패 (HTTP ${response.status}). 다시 시도해 주세요.`);
    }

    // 1중 검증: Content-Type (text/*, application/json, application/xml, HTML 오류 응답 차단)
    const contentType = response.headers.get("content-type");
    if (isBlockedVideoContentType(contentType)) {
      cleanupTemp();
      return failRetryable(
        `${spec.targetFileName} 영상 파일이 아닌 응답(${contentType ?? "unknown"})이 감지되어 저장을 차단했습니다. 잠시 후 다시 시도해 주세요.`,
      );
    }

    // 헤더 Content-Length가 명시되어 있고 최소 용량 하한 미만이면 스트림 수신 전에 즉시 차단
    const headerLength = parsePositiveContentLength(response.headers.get("content-length"));
    if (headerLength !== null && headerLength < MIN_VALID_VIDEO_BYTES) {
      cleanupTemp();
      return failRetryable(
        `${spec.targetFileName} 응답 용량(${headerLength}B)이 최소 기준(${MIN_VALID_VIDEO_BYTES}B) 미만이라 저장을 차단했습니다.`,
      );
    }

    const nodeStream = Readable.fromWeb(
      response.body as unknown as import("node:stream/web").ReadableStream,
    );
    await pipeline(nodeStream, fs.createWriteStream(tempPath));

    // 2중 검증: 최소 용량 하한(MIN_VALID_VIDEO_BYTES) 및 기대 용량 기준 미달 차단
    const stat = fs.statSync(tempPath);
    if (!stat.isFile() || stat.size < MIN_VALID_VIDEO_BYTES || stat.size < requiredMinBytes) {
      cleanupTemp();
      return failRetryable(
        `${spec.targetFileName} 파일 크기 검증 실패 (수신: ${stat.size}B, 최소 기대: ${requiredMinBytes}B). 다시 시도해 주세요.`,
      );
    }

    // 3중 검증: .part 임시 파일의 ISO BMFF MP4 매직 헤더(offset 4~7 === "ftyp") 확인
    if (!hasMp4FtypHeader(tempPath)) {
      cleanupTemp();
      return failRetryable(
        `${spec.targetFileName} MP4 매직 헤더(ftyp)가 확인되지 않아 손상 파일 저장을 차단했습니다. 다시 시도해 주세요.`,
      );
    }

    fs.renameSync(tempPath, fullPath);
    return {
      ok: true,
      previewSimulation: !isLocalWindows,
      index: spec.index,
      totalCount: WAIT_VIDEO_SPECS.length,
      targetFileName: spec.targetFileName,
      fullPath,
      skipped: false,
      sizeBytes: stat.size,
      message: `${spec.targetFileName} 저장 완료`,
    };
  } catch (error) {
    // 4중 검증: 실패/타임아웃/예외 시 .part 즉시 삭제 → 목표 파일 0건 저장 및 retryable 응답 반환
    cleanupTemp();
    const isAbort = error instanceof Error && error.name === "AbortError";
    return failRetryable(
      isAbort
        ? `${spec.targetFileName} 다운로드 시간이 초과되었습니다. 네트워크 확인 후 다시 시도해 주세요.`
        : `${spec.targetFileName} 다운로드 중 오류가 발생했습니다(${error instanceof Error ? error.message : String(error)}). 다시 시도해 주세요.`,
    );
  } finally {
    clearTimeout(timer);
  }
}

/** 3단계: 폴더 확인 (윈도우 PC에서는 탐색기 바로 열기, Replit 미리보기에서는 실제 저장된 파일 목록 확인) */
export function openWaitVideoFolder(options: {
  folderKind: "promo" | "individual";
  ctx?: LocalExecutionContext;
  configuredArchiveRoot?: string;
}): WaitVideoOpenFolderResult {
  const { isLocalWindows, root, pathModule } = resolveVideoWorkspaceRoot(options);
  const folderPath = resolveSpecFolderPath(root, { folderKind: options.folderKind }, pathModule);

  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
  }

  const files = fs
    .readdirSync(folderPath)
    .filter((name) => !name.endsWith(".part"))
    .map((name) => {
      try {
        const st = fs.statSync(pathModule.join(folderPath, name));
        return { name, sizeBytes: st.isFile() ? st.size : 0 };
      } catch {
        return { name, sizeBytes: 0 };
      }
    });

  if (!isLocalWindows) {
    return {
      ok: true,
      previewSimulation: true,
      folderKind: options.folderKind,
      folderPath,
      files,
      message: `폴더 확인 완료 (${files.length}개 파일 저장됨 · 매장 Windows PC에서는 탐색기가 바로 열립니다)`,
    };
  }

  try {
    if (process.platform === "win32") {
      const child = spawn("explorer.exe", [folderPath], { detached: true, stdio: "ignore" });
      child.unref();
    } else if (process.platform === "darwin") {
      const child = spawn("open", [folderPath], { detached: true, stdio: "ignore" });
      child.unref();
    } else {
      const child = spawn("xdg-open", [folderPath], { detached: true, stdio: "ignore" });
      child.unref();
    }
    return {
      ok: true,
      previewSimulation: false,
      folderKind: options.folderKind,
      folderPath,
      files,
      message: "폴더를 열었습니다.",
    };
  } catch {
    return {
      ok: false,
      previewSimulation: false,
      folderKind: options.folderKind,
      folderPath,
      files,
      message: `폴더를 열지 못했습니다. 경로: ${folderPath}`,
    };
  }
}

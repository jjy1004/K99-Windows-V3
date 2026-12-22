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

export const WAIT_VIDEO_PROMO_FOLDER = "03_모니터영상";
export const WAIT_VIDEO_LEGACY_ALIAS_FOLDERS = ["03_고객모니터영상", "02_모니터 영상"] as const;
export const WAIT_VIDEO_INDIVIDUAL_SUBFOLDER = "개별안내영상";
export const WAIT_VIDEO_INDIVIDUAL_FOLDER = `${WAIT_VIDEO_PROMO_FOLDER}/${WAIT_VIDEO_INDIVIDUAL_SUBFOLDER}`;
/** 정상 MP4 최소 용량 하한 (1MiB 미만은 HTML/JSON/오류 본문으로 간주해 저장 차단) */
export const MIN_VALID_VIDEO_BYTES = 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 120_000;

/** 기존 정상 매장(03_고객모니터영상, 02_모니터 영상 등)이 이미 존재하면 그대로 보존하고, 신규는 '03_모니터영상'을 사용한다. */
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
  /** 1단계 설치·검증 기준 .mp4 확장자 포함 표준 파일명 */
  targetFileName: string;
  /** GitHub 릴리스 에셋 기대 바이트 용량 (구버전/오류 본문 감지 기준) */
  expectedBytes: number;
  downloadUrl: string;
}

export const WAIT_VIDEO_SPECS: readonly WaitVideoSpec[] = [
  {
    index: 0,
    sourceAssetName: "05_.2.mp4",
    folderKind: "promo",
    folderName: WAIT_VIDEO_PROMO_FOLDER,
    targetFileName: "05_대기영상2.mp4",
    expectedBytes: 84_175_606,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/05_.2.mp4`,
  },
  {
    index: 1,
    sourceAssetName: "01_.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "01_가격정책.mp4",
    expectedBytes: 37_997_965,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/01_.mp4`,
  },
  {
    index: 2,
    sourceAssetName: "02_.1.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "02_세탁방법1.mp4",
    expectedBytes: 19_058_444,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/02_.1.mp4`,
  },
  {
    index: 3,
    sourceAssetName: "03_.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "03_드라이세탁.mp4",
    expectedBytes: 60_351_509,
    downloadUrl: `${WAIT_VIDEOS_RELEASE_BASE}/03_.mp4`,
  },
  {
    index: 4,
    sourceAssetName: "04_.1.mp4",
    folderKind: "individual",
    folderName: WAIT_VIDEO_INDIVIDUAL_FOLDER,
    targetFileName: "04_운동화세탁.mp4",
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
  previewSimulation: boolean;
  index: number;
  totalCount: number;
  targetFileName: string;
  fullPath: string;
  skipped: boolean;
  sizeBytes: number;
  savedCount: number;
  retryable?: boolean;
  failureCode?:
    | "invalid_index"
    | "http_error"
    | "invalid_content_type"
    | "below_min_size"
    | "size_mismatch"
    | "invalid_mp4_header"
    | "network_error";
  message: string;
}

export interface WaitVideoStripSuffixItemResult {
  index: number;
  fromPath: string;
  toPath: string;
  status: "renamed" | "skipped_target_exists" | "source_missing" | "source_invalid";
}

export interface WaitVideoStripSuffixResult {
  executed: boolean;
  reason: string;
  renamedCount: number;
  skippedCount: number;
  items: WaitVideoStripSuffixItemResult[];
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
  let resolved = configured || (fs.existsSync("D:\\") ? "D:\\K99" : "C:\\K99");
  const driveMatch = /^([A-Za-z]):[\\/]/.exec(resolved);
  if (driveMatch) {
    const driveLetter = driveMatch[1]!.toUpperCase();
    if (driveLetter !== "C" && !fs.existsSync(`${driveLetter}:\\`)) {
      resolved = "C:\\K99";
    }
  } else if (!path.isAbsolute(resolved)) {
    resolved = fs.existsSync("D:\\") ? "D:\\K99" : "C:\\K99";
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

/** 허용된 영상 바이너리 Content-Type만 통과시키고 HTML/텍스트/JSON/XML 응답은 차단한다. */
export function isAllowedVideoContentType(raw: string | null): boolean {
  if (!raw) return false;
  const mime = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mime) return false;
  if (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    mime === "application/xhtml+xml" ||
    mime.endsWith("+json") ||
    mime.endsWith("+xml")
  ) {
    return false;
  }
  return (
    mime === "video/mp4" ||
    mime === "application/octet-stream" ||
    mime === "binary/octet-stream"
  );
}

/** text/*, application/json, application/xml, HTML 오류 응답 차단 여부 (단위 테스트 호환 export) */
export function isBlockedVideoContentType(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return !isAllowedVideoContentType(raw);
}

/** ISO Base Media / MP4 시그니처(4~8바이트 'ftyp') 존재 여부를 검증한다. */
export function hasValidMp4Header(filePath: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, header, 0, 12, 0);
    if (bytesRead < 12) return false;
    return header.subarray(4, 8).toString("ascii") === "ftyp";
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

/** hasValidMp4Header 호환 별칭 */
export const hasMp4FtypHeader = hasValidMp4Header;

/** 원격 HEAD 요청으로 실제 Content-Length를 조회하되, HTML/소용량 응답은 무시하고 spec.expectedBytes로 고정한다. */
async function resolveExpectedBytes(
  spec: WaitVideoSpec,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetchImpl(spec.downloadUrl, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": "K99-V3-Setup-Wizard" },
      signal: controller.signal,
    });
    if (res.ok && isAllowedVideoContentType(res.headers.get("content-type"))) {
      const remoteBytes = parsePositiveContentLength(res.headers.get("content-length"));
      if (remoteBytes !== null && remoteBytes >= MIN_VALID_VIDEO_BYTES) {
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
      if (
        stat.isFile() &&
        stat.size >= MIN_VALID_VIDEO_BYTES &&
        stat.size === spec.expectedBytes &&
        hasValidMp4Header(fullPath)
      ) {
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

/** 2단계: 지정 인덱스(0~4) 영상 1개를 .mp4로 다운로드하고 Content-Type·최소 용량·MP4(ftyp) 검증 후 저장 (실패 시 0건 저장) */
export async function downloadOneWaitVideo(options: {
  index: number;
  ctx?: LocalExecutionContext;
  configuredArchiveRoot?: string;
  fetchImpl?: typeof fetch;
  minBytesOverride?: number;
  expectedBytesOverride?: number;
}): Promise<WaitVideoDownloadOneResult> {
  const spec = WAIT_VIDEO_SPECS[options.index];
  if (!spec) {
    return {
      ok: false,
      previewSimulation: !isLocalWindowsContext(options.ctx),
      index: options.index,
      totalCount: WAIT_VIDEO_SPECS.length,
      targetFileName: "",
      fullPath: "",
      skipped: false,
      sizeBytes: 0,
      savedCount: 0,
      retryable: false,
      failureCode: "invalid_index",
      message: "올바른 영상 번호(0~4)가 아닙니다.",
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const minValidBytes = options.minBytesOverride ?? MIN_VALID_VIDEO_BYTES;
  const { isLocalWindows, root, pathModule } = resolveVideoWorkspaceRoot(options);
  const folderPath = resolveSpecFolderPath(root, spec, pathModule);
  const fullPath = pathModule.join(folderPath, spec.targetFileName);

  const makeFailure = (
    failureCode: NonNullable<WaitVideoDownloadOneResult["failureCode"]>,
    detail: string,
  ): WaitVideoDownloadOneResult => ({
    ok: false,
    previewSimulation: !isLocalWindows,
    index: spec.index,
    totalCount: WAIT_VIDEO_SPECS.length,
    targetFileName: spec.targetFileName,
    fullPath,
    skipped: false,
    sizeBytes: 0,
    savedCount: 0,
    retryable: true,
    failureCode,
    message: `${spec.targetFileName} 저장이 취소되었습니다(잘못된 파일 0건). ${detail} 인터넷 연결을 확인한 뒤 [다시 시도]를 눌러 주세요.`,
  });

  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
  }

  const expectedSize =
    options.expectedBytesOverride ?? (await resolveExpectedBytes(spec, fetchImpl));
  try {
    const existing = fs.statSync(fullPath);
    if (
      existing.isFile() &&
      existing.size >= minValidBytes &&
      existing.size === expectedSize &&
      hasValidMp4Header(fullPath)
    ) {
      return {
        ok: true,
        previewSimulation: !isLocalWindows,
        index: spec.index,
        totalCount: WAIT_VIDEO_SPECS.length,
        targetFileName: spec.targetFileName,
        fullPath,
        skipped: true,
        sizeBytes: existing.size,
        savedCount: 0,
        message: `${spec.targetFileName} 이미 정상 MP4로 저장됨`,
      };
    }
  } catch {
    // 새로 다운로드 진행
  }

  const tempPath = `${fullPath}.part`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

  try {
    const response = await fetchImpl(spec.downloadUrl, {
      redirect: "follow",
      headers: { "User-Agent": "K99-V3-Setup-Wizard" },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      return makeFailure("http_error", `다운로드 서버 응답 오류(HTTP ${response.status}).`);
    }

    const contentType = response.headers.get("content-type");
    if (!isAllowedVideoContentType(contentType)) {
      return makeFailure(
        "invalid_content_type",
        `영상 대신 비정상 응답(${contentType ?? "Content-Type 없음"})이 감지되었습니다.`,
      );
    }

    const responseContentLength = parsePositiveContentLength(response.headers.get("content-length"));
    if (responseContentLength !== null && responseContentLength < minValidBytes) {
      return makeFailure(
        "below_min_size",
        `응답 용량(${responseContentLength}B)이 최소 영상 크기 미만입니다.`,
      );
    }
    if (responseContentLength !== null && expectedSize > 0 && responseContentLength !== expectedSize) {
      return makeFailure(
        "size_mismatch",
        `응답 용량 불일치(응답: ${responseContentLength}B, 기대: ${expectedSize}B).`,
      );
    }

    const nodeStream = Readable.fromWeb(
      response.body as unknown as import("node:stream/web").ReadableStream,
    );
    await pipeline(nodeStream, fs.createWriteStream(tempPath));

    const stat = fs.statSync(tempPath);
    if (!stat.isFile() || stat.size < minValidBytes) {
      fs.rmSync(tempPath, { force: true });
      return makeFailure(
        "below_min_size",
        `저장 용량(${stat.size}B)이 최소 영상 크기 미만입니다.`,
      );
    }
    if (expectedSize > 0 && stat.size !== expectedSize) {
      fs.rmSync(tempPath, { force: true });
      return makeFailure(
        "size_mismatch",
        `파일 크기 불일치(수신: ${stat.size}B, 기대: ${expectedSize}B).`,
      );
    }
    if (!hasValidMp4Header(tempPath)) {
      fs.rmSync(tempPath, { force: true });
      return makeFailure(
        "invalid_mp4_header",
        "MP4(ftyp) 영상 헤더 검증에 실패했습니다.",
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
      savedCount: 1,
      message: `${spec.targetFileName} 검증 및 저장 완료`,
    };
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // 무시
    }
    const reason =
      error instanceof Error && error.name === "AbortError"
        ? "다운로드 응답 시간이 초과되었습니다."
        : error instanceof Error
          ? error.message
          : "네트워크 오류가 발생했습니다.";
    return makeFailure("network_error", reason);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * [별도 조건부 후처리] 실제 재생 불가가 확인된 경우에만 .mp4 접미사를 제거한다.
 * - 1단계 설치·검증에서는 호출하지 않는다.
 * - playbackFailed !== true 이면 0건으로 즉시 종료한다.
 * - 확장자 제거 대상 파일이 이미 존재하면 덮어쓰기·이동·삭제를 0건으로 건너뛴다.
 */
export function stripMp4SuffixIfPlaybackFailed(options: {
  playbackFailed: boolean;
  ctx?: LocalExecutionContext;
  configuredArchiveRoot?: string;
  minBytesOverride?: number;
}): WaitVideoStripSuffixResult {
  if (options.playbackFailed !== true) {
    return {
      executed: false,
      reason: "재생 불가가 확인되지 않아 .mp4 접미사 제거를 실행하지 않았습니다(변경 0건).",
      renamedCount: 0,
      skippedCount: 0,
      items: [],
    };
  }

  const minValidBytes = options.minBytesOverride ?? MIN_VALID_VIDEO_BYTES;
  const { root, pathModule } = resolveVideoWorkspaceRoot(options);
  const items: WaitVideoStripSuffixItemResult[] = [];
  let renamedCount = 0;
  let skippedCount = 0;

  for (const spec of WAIT_VIDEO_SPECS) {
    const folderPath = resolveSpecFolderPath(root, spec, pathModule);
    const fromPath = pathModule.join(folderPath, spec.targetFileName);
    const toPath = pathModule.join(folderPath, spec.targetFileName.replace(/\.mp4$/i, ""));

    // 대상 파일이 이미 존재하면 덮어쓰기·이동을 0건으로 건너뛴다.
    if (fs.existsSync(toPath)) {
      skippedCount++;
      items.push({ index: spec.index, fromPath, toPath, status: "skipped_target_exists" });
      continue;
    }

    if (!fs.existsSync(fromPath)) {
      skippedCount++;
      items.push({ index: spec.index, fromPath, toPath, status: "source_missing" });
      continue;
    }

    try {
      const stat = fs.statSync(fromPath);
      if (!stat.isFile() || stat.size < minValidBytes || !hasValidMp4Header(fromPath)) {
        skippedCount++;
        items.push({ index: spec.index, fromPath, toPath, status: "source_invalid" });
        continue;
      }
      fs.renameSync(fromPath, toPath);
      renamedCount++;
      items.push({ index: spec.index, fromPath, toPath, status: "renamed" });
    } catch {
      skippedCount++;
      items.push({ index: spec.index, fromPath, toPath, status: "source_invalid" });
    }
  }

  return {
    executed: true,
    reason:
      renamedCount > 0
        ? `재생 불가 확인 조건으로 ${renamedCount}개 파일의 .mp4 접미사를 제거했습니다(${skippedCount}개 건너뜀).`
        : `대상 파일이 이미 존재하거나 변경 대상이 없어 0건으로 건너뛰었습니다(${skippedCount}개 건너뜀).`,
    renamedCount,
    skippedCount,
    items,
  };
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

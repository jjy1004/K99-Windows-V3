import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dataRoot, readState } from "../lib/k99-store";
import { ensureIriun } from "../lib/k99-iriun";
import { contactsVcf, exportContactVcf, readVcfContacts } from "../lib/k99-contact-vcf";
import {
  BACKUP_LEGACY_HEALTHY_ALIASES,
  inspectStoreFolderHealth,
  INTAKE_LEGACY_HEALTHY_ALIASES,
  MONITOR_VIDEO_LEGACY_HEALTHY_ALIASES,
  reconcileStoreFolders,
} from "./folder-reconcile";
import {
  STANDARD_FOLDER_SPECS,
  type LocalExecutionContext,
  type PhoneModelAnswer,
  type StandardFolderItemResult,
  type StandardFoldersResult,
  type UsbDetectionSnapshot,
} from "./types";

const execFileAsync = promisify(execFile);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "::ffff:127.0.0.1"]);

export function isLoopbackAddress(value: string | undefined): boolean {
  if (!value) return false;
  return LOOPBACK_HOSTS.has(value.trim().toLowerCase());
}

export function isLocalWindowsContext(ctx?: LocalExecutionContext): boolean {
  const platform = ctx?.platform ?? process.platform;
  const loopback = ctx?.isLoopback ?? true;
  return platform === "win32" && loopback;
}

const USB_PNP_DETECT_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$devices = @()
if (Get-Command Get-PnpDevice -ErrorAction SilentlyContinue) {
  $devices = Get-PnpDevice -PresentOnly | Where-Object {
    $_.Status -eq 'OK' -and (
      $_.Class -eq 'WPD' -or
      $_.FriendlyName -match 'Android|ADB|Galaxy|Samsung|MTP|Apple Mobile Device|iPhone|iPad|Mobile'
    )
  } | Select-Object -First 8 FriendlyName, Class, InstanceId
}
$usbPresent = @()
if (Get-Command Get-PnpDevice -ErrorAction SilentlyContinue) {
  $usbPresent = Get-PnpDevice -PresentOnly -Class USB | Where-Object { $_.Status -eq 'OK' } | Select-Object -First 4 FriendlyName
}
[pscustomobject]@{
  dataDevices = @($devices)
  usbCount = @($usbPresent).Count
} | ConvertTo-Json -Depth 4 -Compress
`;

export async function detectUsbDataConnection(options: {
  ctx?: LocalExecutionContext;
  waitAttempts?: number;
  phoneModel?: PhoneModelAnswer;
  runScript?: () => Promise<string>;
} = {}): Promise<UsbDetectionSnapshot> {
  const now = new Date().toISOString();
  const phoneModel = options.phoneModel ?? "unknown";
  const promptHint =
    phoneModel === "iphone"
      ? "아이폰 화면에 뜨는 [이 컴퓨터 신뢰]를 누르고 잠금 암호를 입력해 주세요. (같은 와이파이라면 무선 연결이 더 간편합니다.)"
      : phoneModel === "other_android"
        ? "휴대폰 화면 위쪽 알림창을 내려 USB 설정을 [파일 전송(MTP)]으로 바꿔 주세요."
        : "휴대폰 화면에 뜨는 [허용] 또는 [파일 전송] 버튼을 눌러 주세요.";

  if (!isLocalWindowsContext(options.ctx)) {
    return {
      state: "unsupported_environment",
      message:
        "매장 컴퓨터에서 확인이 필요합니다. 지금은 미리보기 화면이라 휴대폰 연결선을 직접 확인하지 않습니다. 매장 윈도우 컴퓨터에서 이 버튼을 누르시면 연결 상태를 자동으로 찾아 드립니다.",
      checkedAt: now,
    };
  }

  try {
    const stdout = options.runScript
      ? await options.runScript()
      : (
          await execFileAsync(
            "powershell.exe",
            [
              "-NoProfile",
              "-NonInteractive",
              "-WindowStyle",
              "Hidden",
              "-EncodedCommand",
              Buffer.from(USB_PNP_DETECT_SCRIPT, "utf16le").toString("base64"),
            ],
            { windowsHide: true, timeout: 10000, maxBuffer: 65536, encoding: "utf8" },
          )
        ).stdout;

    const parsed = JSON.parse(stdout.trim().replace(/^\uFEFF/, "")) as {
      dataDevices?: { FriendlyName?: string; Class?: string; InstanceId?: string }[];
      usbCount?: number;
    };

    const dataDevices = Array.isArray(parsed.dataDevices) ? parsed.dataDevices : [];
    const matched = dataDevices.find((d) => Boolean(d?.FriendlyName));

    if (matched?.FriendlyName) {
      const name = matched.FriendlyName;
      const transportKind = /apple|iphone|ipad/i.test(name)
        ? "apple_usbmux"
        : /adb/i.test(name)
          ? "adb"
          : matched.Class === "WPD" || /mtp|galaxy|samsung|android/i.test(name)
            ? "mtp"
            : "unknown";
      return {
        state: "data_connected",
        deviceLabel: name,
        transportKind,
        chargingOnlyHint: false,
        message: `휴대폰(${name})이 사진 전송 가능한 선으로 잘 연결되었습니다! 다음 단계로 넘어가셔도 됩니다.`,
        checkedAt: now,
      };
    }

    const attempts = options.waitAttempts ?? 1;
    if (attempts >= 2) {
      return {
        state: "charging_only_suspected",
        chargingOnlyHint: true,
        message:
          phoneModel === "iphone"
            ? "아직 아이폰이 컴퓨터에 잡히지 않았습니다. 충전 전용 선이거나 아이폰 화면의 [신뢰] 버튼을 누르지 않으셨을 수 있습니다. 같은 와이파이라면 무선 연결로 바로 진행하실 수 있습니다."
            : `아직 휴대폰이 컴퓨터에 잡히지 않았습니다. 충전만 되는 선이거나 아직 허용하지 않으셨을 수 있습니다. ${promptHint}`,
        checkedAt: now,
      };
    }

    return {
      state: "waiting",
      chargingOnlyHint: false,
      message: `휴대폰 연결선을 기다리고 있습니다. 휴대폰을 컴퓨터에 꽂고, ${promptHint}`,
      checkedAt: now,
    };
  } catch {
    return {
      state: "error",
      chargingOnlyHint: true,
      message:
        "잠시 휴대폰 연결을 확인하지 못했습니다. 놀라지 마시고 선을 뺐다가 다시 꽂은 뒤, 아래 [1차 자동 복구 시도]를 눌러 주세요.",
      checkedAt: now,
    };
  }
}

export function ensureStandardFolders(options: {
  ctx?: LocalExecutionContext;
  configuredArchiveRoot?: string;
  localAppData?: string;
  driveExists?: (driveRoot: string) => boolean;
  fsApi?: Pick<typeof fs, "existsSync" | "mkdirSync">;
} = {}): StandardFoldersResult {
  const now = new Date().toISOString();
  const configured = (options.configuredArchiveRoot ?? readState().settings.archiveRoot ?? "").trim();

  if (!isLocalWindowsContext(options.ctx)) {
    const previewRoot = configured || "D:\\K99과천매장";
    return {
      state: "local_required",
      driveFallbackUsed: false,
      resolvedRoot: previewRoot,
      message:
        "매장 컴퓨터에서 실행해 주세요. 지금은 미리보기 화면이라 폴더를 실제로 만들지 않았습니다. 매장 윈도우 컴퓨터에서 이 버튼을 누르시면 5개 기본 보관 폴더가 자동으로 만들어집니다.",
      folders: STANDARD_FOLDER_SPECS.map((spec) => ({
        key: spec.key,
        label: spec.label,
        folderName: spec.folderName,
        fullPath: path.win32.join(previewRoot, spec.folderName),
        status: "local_required",
      })),
      checkedAt: now,
    };
  }

  const checkDrive = options.driveExists ?? ((drive: string) => fs.existsSync(drive));
  const fsApi = options.fsApi ?? fs;

  let resolvedRoot = configured;
  let driveFallbackUsed = false;

  if (!resolvedRoot) {
    const existingRoot = ["D:\\K99과천매장", "D:\\K99", "C:\\K99과천매장", "C:\\K99"].find((candidate) =>
      fsApi.existsSync(candidate),
    );
    if (existingRoot) {
      resolvedRoot = existingRoot;
    } else {
      const hasD = checkDrive("D:\\");
      resolvedRoot = hasD ? "D:\\K99과천매장" : "C:\\K99과천매장";
      driveFallbackUsed = !hasD;
    }
  } else {
    const driveMatch = /^([A-Za-z]):[\\/]/.exec(resolvedRoot);
    if (driveMatch) {
      const driveLetter = driveMatch[1]!.toUpperCase();
      const driveRoot = `${driveLetter}:\\`;
      if (driveLetter !== "C" && !checkDrive(driveRoot)) {
        resolvedRoot = `C:${resolvedRoot.slice(2)}`;
        driveFallbackUsed = true;
      }
    } else {
      const hasD = checkDrive("D:\\");
      resolvedRoot = hasD ? "D:\\K99과천매장" : "C:\\K99과천매장";
      driveFallbackUsed = !hasD;
    }
  }

  const healthyAliasesForKey: Partial<Record<(typeof STANDARD_FOLDER_SPECS)[number]["key"], readonly string[]>> = {
    intakePhotos: INTAKE_LEGACY_HEALTHY_ALIASES,
    storeVideos: MONITOR_VIDEO_LEGACY_HEALTHY_ALIASES,
    dataBackups: BACKUP_LEGACY_HEALTHY_ALIASES,
  };

  const createInRoot = (root: string) => {
    // 실제 디스크(기본 fs) 실행 시 중복/구버전 폴더가 감지된 꼬임 매장에 한해 안전 백업 후 표준 복구(정상 매장은 0건 무수정)
    if (!options.fsApi && fs.existsSync(root)) {
      const health = inspectStoreFolderHealth(root);
      if (!health.isHealthy && (health.duplicateLegacyFolders.length > 0 || health.misplacedGuideVideosInPromo.length > 0)) {
        reconcileStoreFolders(root, { dryRun: false });
      }
    }
    const list: StandardFolderItemResult[] = [];
    let failed = 0;
    for (const spec of STANDARD_FOLDER_SPECS) {
      const fullPath = path.win32.join(root, spec.folderName);
      const aliases = healthyAliasesForKey[spec.key] ?? [];
      const existingAlias = !fsApi.existsSync(fullPath)
        ? aliases.find((alt) => fsApi.existsSync(path.win32.join(root, alt)))
        : undefined;
      try {
        if (fsApi.existsSync(fullPath)) {
          list.push({ ...spec, fullPath, status: "existed" });
        } else if (existingAlias) {
          // 기존 운영 폴더(01_고객세탁사진, 03_데이터백업, 03_고객모니터영상 등)가 이미 존재하면 중복 생성·리네임 없이 그대로 보존한다.
          list.push({
            ...spec,
            folderName: existingAlias,
            label: existingAlias,
            fullPath: path.win32.join(root, existingAlias),
            status: "existed",
          });
        } else {
          fsApi.mkdirSync(fullPath, { recursive: true });
          list.push({ ...spec, fullPath, status: "created" });
        }
      } catch {
        failed++;
        list.push({ ...spec, fullPath, status: "failed" });
      }
    }
    return { list, failed };
  };

  let attempt = createInRoot(resolvedRoot);
  let usedLocalAppDataFallback = false;

  // C:\ 루트 쓰기 권한이 전부 또는 일부라도 제한된 PC에서는 %LOCALAPPDATA%\K99스마트접수로 2차 안전 폴백
  if (attempt.failed > 0) {
    const localAppData = (options.localAppData ?? process.env.LOCALAPPDATA ?? "").trim();
    if (localAppData) {
      const localRoot = path.win32.join(localAppData, "K99스마트접수");
      const fallbackAttempt = createInRoot(localRoot);
      if (fallbackAttempt.failed < attempt.failed) {
        resolvedRoot = localRoot;
        attempt = fallbackAttempt;
        driveFallbackUsed = true;
        usedLocalAppDataFallback = true;
      }
    }
  }

  const fallbackKind: StandardFoldersResult["fallbackKind"] = usedLocalAppDataFallback
    ? "local_appdata"
    : driveFallbackUsed
      ? "c_drive"
      : "none";

  if (attempt.failed === 0) {
    return {
      state: "ready",
      driveFallbackUsed,
      fallbackKind,
      resolvedRoot,
      message: usedLocalAppDataFallback
        ? `드라이브 직접 쓰기가 제한되어 사용자 안전 폴더(${resolvedRoot})에 5개 기본 보관 폴더를 만들어 두었습니다.`
        : driveFallbackUsed
          ? `이 컴퓨터에는 지정 드라이브(D:)가 없어 C드라이브(${resolvedRoot})에 5개 기본 보관 폴더를 안전하게 만들어 두었습니다.`
          : `${resolvedRoot} 위치에 5개 기본 보관 폴더를 모두 준비했습니다.`,
      folders: attempt.list,
      checkedAt: now,
    };
  }

  return {
    state: attempt.failed === attempt.list.length ? "failed" : "partial",
    driveFallbackUsed,
    fallbackKind,
    resolvedRoot,
    message: `${resolvedRoot} 위치에 일부 폴더(${attempt.failed}개)를 만들지 못했습니다. 아래 [1차 자동 복구 시도]를 누르시거나 지원센터에 도움을 요청해 주세요.`,
    folders: attempt.list,
    checkedAt: now,
  };
}

export async function checkIriunForWizard(ctx?: LocalExecutionContext) {
  if (!isLocalWindowsContext(ctx)) {
    return {
      state: "local-required" as const,
      positioned: false,
      message:
        "매장 컴퓨터에서 확인이 필요합니다. 매장 윈도우 컴퓨터에서 누르시면 휴대폰 카메라 연결 프로그램(이리운)이 켜져 있는지 자동으로 확인해 드립니다.",
    };
  }
  return ensureIriun();
}

export function previewCustomerContactsForVcf(baseDataRoot: string = dataRoot): {
  ok: boolean;
  totalRows: number;
  exportableCount: number;
  message: string;
} {
  const databaseFile = path.join(baseDataRoot, "preview.sqlite");
  if (!fs.existsSync(databaseFile)) {
    return {
      ok: true,
      totalRows: 0,
      exportableCount: 0,
      message: "아직 저장된 고객 명부가 없습니다. 나중에 고객이 등록되면 언제든 휴대폰 연락처 파일로 만들어 옮길 수 있습니다.",
    };
  }
  try {
    const rows = readVcfContacts(databaseFile);
    const { count } = contactsVcf(rows);
    return {
      ok: true,
      totalRows: rows.length,
      exportableCount: count,
      message:
        count > 0
          ? `기존 고객 명부를 안전하게 확인했습니다(원본 자료 변경 없음). 휴대폰으로 옮길 수 있는 고객이 ${count}명 있습니다.`
          : "기존 고객 명부를 안전하게 확인했지만 휴대전화번호가 적힌 고객이 아직 없습니다.",
    };
  } catch {
    return {
      ok: false,
      totalRows: 0,
      exportableCount: 0,
      message: "고객 명부를 잠시 확인하지 못했습니다. 걱정하지 마세요, 기존 고객 자료는 전혀 손대지 않았습니다.",
    };
  }
}

export async function exportCustomerContactsVcfForWizard(options: {
  ctx?: LocalExecutionContext;
  baseDataRoot?: string;
} = {}) {
  const databaseFile = path.join(options.baseDataRoot ?? dataRoot, "preview.sqlite");
  if (!isLocalWindowsContext(options.ctx)) {
    return {
      state: "local-required" as const,
      count: 0,
      opened: false,
      message:
        "매장 컴퓨터에서 실행해 주세요. 매장 윈도우 컴퓨터에서 누르시면 다운로드 폴더에 휴대폰 연락처 파일을 만들고 폴더 창을 바로 열어 드립니다.",
    };
  }
  return exportContactVcf(databaseFile, { platform: options.ctx?.platform ?? process.platform });
}

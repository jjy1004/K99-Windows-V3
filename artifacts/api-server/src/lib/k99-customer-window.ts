import { execFile } from "node:child_process";
import { promisify } from "node:util";

export type CustomerMonitorMode = "auto" | "monitor-1" | "monitor-2";

export type WindowsMonitorBounds = {
  deviceName: string;
  isPrimary: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
};

export type WindowsScreensResult = {
  local: boolean;
  screens: WindowsMonitorBounds[];
  secondary: WindowsMonitorBounds | null;
  selected: WindowsMonitorBounds | null;
  mode: CustomerMonitorMode;
  fallbackToPrimary?: boolean;
  reason?: string;
};

export type WindowsPlaceResult = {
  local: boolean;
  placed: boolean;
  monitor: WindowsMonitorBounds | null;
  rect?: { left: number; top: number; width: number; height: number };
  mode?: CustomerMonitorMode;
  fallbackToPrimary?: boolean;
  reason?: string;
};

export function normalizeCustomerMonitorMode(raw: unknown): CustomerMonitorMode {
  if (raw === "monitor-1" || raw === "monitor-2" || raw === "auto") return raw;
  return "auto";
}

function displayOrdinal(deviceName: string): number {
  const m = /(\d+)$/.exec(deviceName || "");
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

/** Windows 디스플레이 목록을 DISPLAY1 → DISPLAY2 순번 기준으로 일관 정렬한다. */
export function sortWindowsMonitors(screens: WindowsMonitorBounds[]): WindowsMonitorBounds[] {
  return [...screens].sort((a, b) => {
    const oa = displayOrdinal(a.deviceName);
    const ob = displayOrdinal(b.deviceName);
    if (oa !== ob) return oa - ob;
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return (a.deviceName || "").localeCompare(b.deviceName || "");
  });
}

// 요청에서 실행 경로나 명령을 받지 않는다. Windows 디스플레이 정보 조회와 고객화면 브라우저 창 위치 이동만 수행한다.
export const LIST_WINDOWS_SCREENS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
if ($sessionId -eq 0) {
  [pscustomobject]@{ ok=$false; reason='no-session'; screens=@() } | ConvertTo-Json -Compress -Depth 4
  exit
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace K99 -Name MonitorDpi -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetProcessDpiAwarenessContext(System.IntPtr value);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetProcessDPIAware();
'@
try {
  if (-not [K99.MonitorDpi]::SetProcessDpiAwarenessContext([System.IntPtr](-4))) {
    [void][K99.MonitorDpi]::SetProcessDPIAware()
  }
} catch {
  try { [void][K99.MonitorDpi]::SetProcessDPIAware() } catch {}
}
$list = @()
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
  $b = $s.Bounds
  $w = $s.WorkingArea
  $list += [pscustomobject]@{
    deviceName = [string]$s.DeviceName
    isPrimary = [bool]$s.Primary
    left = [int]$b.Left
    top = [int]$b.Top
    width = [int]$b.Width
    height = [int]$b.Height
    availLeft = [int]$w.Left
    availTop = [int]$w.Top
    availWidth = [int]$w.Width
    availHeight = [int]$w.Height
  }
}
[pscustomobject]@{ ok=$true; screens=$list } | ConvertTo-Json -Compress -Depth 4
`;

export const PLACE_CUSTOMER_WINDOW_SCRIPT = String.raw`
param(
  [string]$TitleMarker = '고객화면',
  [int]$Maximize = 1,
  [string]$Mode = 'auto'
)
$ErrorActionPreference = 'Stop'
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
if ($sessionId -eq 0) {
  [pscustomobject]@{ placed=$false; reason='no-session'; monitor=$null } | ConvertTo-Json -Compress -Depth 4
  exit
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace K99 -Name CustomerWin -MemberDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Native {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  public static IntPtr FindByTitle(string marker, int sessionId) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString();
      if (title.IndexOf(marker, StringComparison.OrdinalIgnoreCase) < 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      try {
        var proc = System.Diagnostics.Process.GetProcessById((int)pid);
        if (proc.SessionId != sessionId) return true;
      } catch { return true; }
      found = hWnd;
      return false;
    }, IntPtr.Zero);
    return found;
  }
}
'@
try {
  if (-not [K99.CustomerWin.Native]::SetProcessDpiAwarenessContext([System.IntPtr](-4))) {
    [void][K99.CustomerWin.Native]::SetProcessDPIAware()
  }
} catch {
  try { [void][K99.CustomerWin.Native]::SetProcessDPIAware() } catch {}
}

$all = @([System.Windows.Forms.Screen]::AllScreens | Sort-Object {
  if ($_.DeviceName -match '(\d+)$') { [int]$Matches[1] } else { 999 }
}, { -not $_.Primary })

$target = $null
$fallbackToPrimary = $false
if ($Mode -eq 'monitor-1' -and $all.Count -ge 1) {
  $target = $all[0]
} elseif ($Mode -eq 'monitor-2') {
  if ($all.Count -ge 2) {
    $target = $all[1]
  } elseif ($all.Count -ge 1) {
    $target = $all[0]
    $fallbackToPrimary = $true
  }
} else {
  $target = $all | Where-Object { -not $_.Primary } | Select-Object -First 1
}

if (-not $target) {
  [pscustomobject]@{ placed=$false; reason='no-secondary-monitor'; monitor=$null; fallbackToPrimary=$true } | ConvertTo-Json -Compress -Depth 4
  exit
}
$b = $target.Bounds
$w = $target.WorkingArea
$monObj = [pscustomobject]@{
  deviceName = [string]$target.DeviceName
  isPrimary = [bool]$target.Primary
  left = [int]$b.Left
  top = [int]$b.Top
  width = [int]$b.Width
  height = [int]$b.Height
  availLeft = [int]$w.Left
  availTop = [int]$w.Top
  availWidth = [int]$w.Width
  availHeight = [int]$w.Height
}

$hwnd = [IntPtr]::Zero
for ($i = 0; $i -lt 20; $i++) {
  $hwnd = [K99.CustomerWin.Native]::FindByTitle($TitleMarker, $sessionId)
  if ($hwnd -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 180
}
if ($hwnd -eq [IntPtr]::Zero) {
  [pscustomobject]@{ placed=$false; reason='window-not-found'; monitor=$monObj; fallbackToPrimary=$fallbackToPrimary } | ConvertTo-Json -Compress -Depth 4
  exit
}

# 1단계: 최대화/최소화 상태 해제 (주 모니터 복귀 방지)
[void][K99.CustomerWin.Native]::ShowWindow($hwnd, 9)
Start-Sleep -Milliseconds 60

# 2단계: 목표 모니터로 이동 (단일 모니터 주 모니터 폴백 시 접수창을 완전히 덮지 않도록 70% 일반 창 크기 유지)
$SWP_NOSIZE = 0x0001
$SWP_NOZORDER = 0x0004
$SWP_NOACTIVATE = 0x0010
$SWP_SHOWWINDOW = 0x0040
$targetLeft = [int]$w.Left
$targetTop = [int]$w.Top
$targetWidth = [int]$w.Width
$targetHeight = [int]$w.Height
$shouldMaximize = ($Maximize -eq 1) -and (-not $fallbackToPrimary) -and ((-not $target.Primary) -or ($Mode -eq 'monitor-1'))
if ($fallbackToPrimary) {
  $targetWidth = [int][Math]::Max(800, [Math]::Round($w.Width * 0.7))
  $targetHeight = [int][Math]::Max(540, [Math]::Round($w.Height * 0.7))
  $targetLeft = [int]($w.Left + [Math]::Round(($w.Width - $targetWidth) / 2))
  $targetTop = [int]($w.Top + [Math]::Round(($w.Height - $targetHeight) / 2))
}
[void][K99.CustomerWin.Native]::SetWindowPos($hwnd, [IntPtr]::Zero, $targetLeft, $targetTop, 0, 0, ($SWP_NOSIZE -bor $SWP_NOZORDER -bor $SWP_NOACTIVATE -bor $SWP_SHOWWINDOW))
Start-Sleep -Milliseconds 60

# 3단계: 목표 모니터 크기로 정확히 크기 조절 (음수 좌표 유지)
$moved = [K99.CustomerWin.Native]::SetWindowPos($hwnd, [IntPtr]::Zero, $targetLeft, $targetTop, $targetWidth, $targetHeight, ($SWP_NOZORDER -bor $SWP_NOACTIVATE -bor $SWP_SHOWWINDOW))

# 4단계: 보조 모니터(또는 명시적 1번 고정)일 때만 최대화(SW_MAXIMIZE = 3). 주 모니터 폴백은 이동/크기 조절 가능한 일반 창 유지.
if ($shouldMaximize) {
  Start-Sleep -Milliseconds 60
  [void][K99.CustomerWin.Native]::ShowWindow($hwnd, 3)
}

$rect = New-Object K99.CustomerWin.Native+RECT
[void][K99.CustomerWin.Native]::GetWindowRect($hwnd, [ref]$rect)
[pscustomobject]@{
  placed = [bool]$moved
  monitor = $monObj
  fallbackToPrimary = [bool]$fallbackToPrimary
  rect = [pscustomobject]@{
    left = [int]$rect.Left
    top = [int]$rect.Top
    width = [int]($rect.Right - $rect.Left)
    height = [int]($rect.Bottom - $rect.Top)
  }
} | ConvertTo-Json -Compress -Depth 4
`;

const execute = promisify(execFile);

export function pickSecondaryWindowsMonitor(screens: WindowsMonitorBounds[]): WindowsMonitorBounds | null {
  if (!Array.isArray(screens) || screens.length === 0) return null;
  const sorted = sortWindowsMonitors(screens);
  return sorted.find((s) => s.isPrimary === false) ?? null;
}

/**
 * 매장 설정(auto / monitor-1 / monitor-2)에 따라 목표 모니터를 선택한다.
 * - auto: 주 모니터(Primary)가 아닌 보조 모니터를 최우선 선택. 없으면 null(단일 모니터).
 * - monitor-1: 정렬된 1번 모니터 선택.
 * - monitor-2: 정렬된 2번 모니터 선택. 단일 모니터 PC에서는 예외 없이 1번(주 모니터)으로 안전 폴백.
 */
export function selectWindowsMonitor(
  screens: WindowsMonitorBounds[],
  mode: CustomerMonitorMode = "auto",
): { monitor: WindowsMonitorBounds | null; fallbackToPrimary: boolean } {
  const sorted = sortWindowsMonitors(Array.isArray(screens) ? screens : []);
  if (sorted.length === 0) return { monitor: null, fallbackToPrimary: false };
  if (mode === "monitor-1") return { monitor: sorted[0]!, fallbackToPrimary: false };
  if (mode === "monitor-2") {
    if (sorted.length >= 2) return { monitor: sorted[1]!, fallbackToPrimary: false };
    return { monitor: sorted[0]!, fallbackToPrimary: true };
  }
  const secondary = sorted.find((s) => s.isPrimary === false) ?? null;
  return { monitor: secondary, fallbackToPrimary: secondary === null };
}

async function runPowerShell(script: string, args: string[] = []): Promise<string> {
  if (args.length === 0) {
    const { stdout } = await execute(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { windowsHide: true, timeout: 12000, maxBuffer: 65536, encoding: "utf8" },
    );
    return stdout;
  }
  const wrapped = `& {\n${script}\n} ${args.join(" ")}`;
  const { stdout } = await execute(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(wrapped, "utf16le").toString("base64")],
    { windowsHide: true, timeout: 12000, maxBuffer: 65536, encoding: "utf8" },
  );
  return stdout;
}

function parseJsonLine<T>(raw: string): T {
  const cleaned = raw.trim().replace(/^\uFEFF/, "");
  return JSON.parse(cleaned) as T;
}

export async function listWindowsScreens(
  platform = process.platform as string,
  run: () => Promise<string> = () => runPowerShell(LIST_WINDOWS_SCREENS_SCRIPT),
  mode: CustomerMonitorMode = "auto",
): Promise<WindowsScreensResult> {
  const safeMode = normalizeCustomerMonitorMode(mode);
  if (platform !== "win32") {
    return { local: false, screens: [], secondary: null, selected: null, mode: safeMode, reason: "non-windows" };
  }
  try {
    const data = parseJsonLine<{ ok?: boolean; reason?: string; screens?: WindowsMonitorBounds | WindowsMonitorBounds[] }>(await run());
    const rawList = Array.isArray(data.screens) ? data.screens : data.screens ? [data.screens] : [];
    const screens = sortWindowsMonitors(rawList.filter((s) => Number.isFinite(s.availLeft) && Number.isFinite(s.availTop)));
    const secondary = pickSecondaryWindowsMonitor(screens);
    const picked = selectWindowsMonitor(screens, safeMode);
    return {
      local: true,
      screens,
      secondary,
      selected: picked.monitor,
      mode: safeMode,
      fallbackToPrimary: picked.fallbackToPrimary,
      reason: data.ok === false ? data.reason : undefined,
    };
  } catch {
    return { local: true, screens: [], secondary: null, selected: null, mode: safeMode, reason: "query-failed" };
  }
}

export async function placeCustomerWindowOnSecondaryMonitor(
  options: { titleMarker?: string; maximize?: boolean; mode?: CustomerMonitorMode } = {},
  platform = process.platform as string,
  run?: (titleMarker: string, maximize: boolean, mode: CustomerMonitorMode) => Promise<string>,
): Promise<WindowsPlaceResult> {
  const safeMode = normalizeCustomerMonitorMode(options.mode);
  if (platform !== "win32") {
    return { local: false, placed: false, monitor: null, mode: safeMode, reason: "non-windows" };
  }
  const rawMarker = (options.titleMarker ?? "고객화면").trim();
  // PowerShell 인자 안전화: 허용된 문자(한글·영문·숫자·공백·하이픈·밑줄)만 통과
  const safeMarker = rawMarker.replace(/[^가-힣a-zA-Z0-9 _-]/g, "").slice(0, 64) || "고객화면";
  const maximize = options.maximize !== false;
  const invoke =
    run ??
    ((marker, max, targetMode) =>
      runPowerShell(PLACE_CUSTOMER_WINDOW_SCRIPT, [
        `-TitleMarker '${marker.replace(/'/g, "''")}'`,
        `-Maximize ${max ? 1 : 0}`,
        `-Mode '${targetMode}'`,
      ]));
  try {
    const data = parseJsonLine<{
      placed?: boolean;
      reason?: string;
      monitor?: WindowsMonitorBounds | null;
      rect?: WindowsPlaceResult["rect"];
      fallbackToPrimary?: boolean;
    }>(await invoke(safeMarker, maximize, safeMode));
    return {
      local: true,
      placed: data.placed === true,
      monitor: data.monitor ?? null,
      rect: data.rect,
      mode: safeMode,
      fallbackToPrimary: data.fallbackToPrimary === true,
      reason: data.reason,
    };
  } catch {
    return { local: true, placed: false, monitor: null, mode: safeMode, reason: "place-failed" };
  }
}

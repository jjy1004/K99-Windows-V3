import { execFile } from "node:child_process";
import { promisify } from "node:util";

export type CustomerMonitorMode = "auto" | "monitor-1" | "monitor-2";

export type DisplayFallbackReason =
  | "none"
  | "no-secondary-monitor"
  | "preferred-disconnected"
  | "window-not-found"
  | "verification-mismatch"
  | "non-windows"
  | "no-session"
  | "place-failed";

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
  dpiScale?: number;
};

export type WindowsScreensResult = {
  local: boolean;
  screens: WindowsMonitorBounds[];
  secondary: WindowsMonitorBounds | null;
  selected: WindowsMonitorBounds | null;
  mode: CustomerMonitorMode;
  preferredDisplayId?: string;
  restoredPreferred?: boolean;
  fallbackToPrimary?: boolean;
  fallbackReason?: DisplayFallbackReason;
  reason?: string;
};

export type WindowsPlaceResult = {
  local: boolean;
  placed: boolean;
  verified?: boolean;
  attempts?: number;
  monitor: WindowsMonitorBounds | null;
  targetDisplayId?: string;
  actualDisplayId?: string;
  rect?: { left: number; top: number; width: number; height: number };
  mode?: CustomerMonitorMode;
  preferredDisplayId?: string;
  restoredPreferred?: boolean;
  fallbackToPrimary?: boolean;
  fallbackReason?: DisplayFallbackReason;
  reason?: string;
};

export function normalizeCustomerMonitorMode(raw: unknown): CustomerMonitorMode {
  if (raw === "monitor-1" || raw === "monitor-2" || raw === "auto") return raw;
  return "auto";
}

export function normalizeDisplayId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_.\\-]/g, "").slice(0, 120);
  return cleaned;
}

function displayOrdinal(deviceName: string): number {
  const m = /(\d+)$/.exec(deviceName || "");
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

/**
 * Windows 디스플레이 정렬 기준 (결정 규칙 a):
 * - 0번(1번 모니터): 항상 주 모니터(isPrimary === true, 직원 접수용)로 고정한다.
 * - 1번~(2번 보조 모니터~): 주 모니터가 아닌 보조 모니터(isPrimary === false)를 DISPLAY 순번·좌표 순으로 정렬한다.
 *   (실제 Windows에서 \\.\DISPLAY1이 보조 모니터이고 \\.\DISPLAY2가 주 모니터인 경우에도
 *    monitor-2가 주 모니터를 잘못 선택하는 역전 현상을 원천 차단한다.)
 */
export function sortWindowsMonitors(screens: WindowsMonitorBounds[]): WindowsMonitorBounds[] {
  return [...screens].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    const oa = displayOrdinal(a.deviceName);
    const ob = displayOrdinal(b.deviceName);
    if (oa !== ob) return oa - ob;
    if (a.left !== b.left) return a.left - b.left;
    if (a.top !== b.top) return a.top - b.top;
    return (a.deviceName || "").localeCompare(b.deviceName || "");
  });
}

export function pickSecondaryWindowsMonitor(
  screens: WindowsMonitorBounds[],
  preferredDisplayId = "",
): { monitor: WindowsMonitorBounds | null; restoredPreferred: boolean; fallbackReason: DisplayFallbackReason } {
  if (!Array.isArray(screens) || screens.length === 0) {
    return { monitor: null, restoredPreferred: false, fallbackReason: "no-secondary-monitor" };
  }
  const sorted = sortWindowsMonitors(screens);
  const secondaries = sorted.filter((s) => s.isPrimary === false);
  if (secondaries.length === 0) {
    return { monitor: null, restoredPreferred: false, fallbackReason: "no-secondary-monitor" };
  }
  const normalizedPref = normalizeDisplayId(preferredDisplayId).toLowerCase();
  if (normalizedPref) {
    const matched = secondaries.find((s) => (s.deviceName || "").toLowerCase() === normalizedPref);
    if (matched) {
      return { monitor: matched, restoredPreferred: true, fallbackReason: "none" };
    }
    return { monitor: secondaries[0]!, restoredPreferred: false, fallbackReason: "preferred-disconnected" };
  }
  return { monitor: secondaries[0]!, restoredPreferred: false, fallbackReason: "none" };
}

/**
 * 매장 설정(auto / monitor-1 / monitor-2)과 저장된 선호 모니터 ID(preferredDisplayId)에 따라 목표 모니터를 결정한다.
 * - auto: 주 모니터(Primary)가 아닌 보조 모니터를 최우선 선택(선호 보조 모니터 ID 연결 시 우선 복원). 없으면 null + no-secondary-monitor.
 * - monitor-1: 주 모니터(Primary) 고정.
 * - monitor-2: 보조 모니터 최우선 선택(선호 보조 모니터 ID 연결 시 우선 복원).
 *   보조 모니터가 전혀 없는 단일 모니터 PC에서만 주 모니터로 명시적 폴백(fallbackToPrimary=true, fallbackReason="no-secondary-monitor").
 */
export function selectWindowsMonitor(
  screens: WindowsMonitorBounds[],
  mode: CustomerMonitorMode = "auto",
  preferredDisplayId = "",
): {
  monitor: WindowsMonitorBounds | null;
  fallbackToPrimary: boolean;
  restoredPreferred: boolean;
  fallbackReason: DisplayFallbackReason;
} {
  const sorted = sortWindowsMonitors(Array.isArray(screens) ? screens : []);
  if (sorted.length === 0) {
    return { monitor: null, fallbackToPrimary: false, restoredPreferred: false, fallbackReason: "no-secondary-monitor" };
  }
  if (mode === "monitor-1") {
    return { monitor: sorted[0]!, fallbackToPrimary: false, restoredPreferred: false, fallbackReason: "none" };
  }
  const sec = pickSecondaryWindowsMonitor(sorted, preferredDisplayId);
  if (sec.monitor) {
    return {
      monitor: sec.monitor,
      fallbackToPrimary: false,
      restoredPreferred: sec.restoredPreferred,
      fallbackReason: sec.fallbackReason,
    };
  }
  if (mode === "monitor-2") {
    return {
      monitor: sorted[0]!,
      fallbackToPrimary: true,
      restoredPreferred: false,
      fallbackReason: "no-secondary-monitor",
    };
  }
  return {
    monitor: null,
    fallbackToPrimary: true,
    restoredPreferred: false,
    fallbackReason: "no-secondary-monitor",
  };
}

// Windows Per-Monitor V2 DPI Awareness 하에서 물리 Bounds·WorkingArea·DPI 배율을 열거한다.
export const LIST_WINDOWS_SCREENS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
if ($sessionId -eq 0) {
  [pscustomobject]@{ ok=$false; reason='no-session'; screens=@() } | ConvertTo-Json -Compress -Depth 4
  exit
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace K99 -Name MonitorDpiV2 -MemberDefinition @'
using System;
using System.Runtime.InteropServices;

public static class Native {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }

  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr hmonitor, int dpiType, out uint dpiX, out uint dpiY);

  public static double GetScale(int x, int y) {
    try {
      var pt = new POINT { X = x, Y = y };
      var mon = MonitorFromPoint(pt, 2);
      if (mon == IntPtr.Zero) return 1.0;
      uint dx = 96, dy = 96;
      if (GetDpiForMonitor(mon, 0, out dx, out dy) == 0 && dx >= 48) {
        return Math.Round(dx / 96.0, 2);
      }
    } catch {}
    return 1.0;
  }
}
'@
try {
  if (-not [K99.MonitorDpiV2.Native]::SetProcessDpiAwarenessContext([System.IntPtr](-4))) {
    [void][K99.MonitorDpiV2.Native]::SetProcessDPIAware()
  }
} catch {
  try { [void][K99.MonitorDpiV2.Native]::SetProcessDPIAware() } catch {}
}
$list = @()
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
  $b = $s.Bounds
  $w = $s.WorkingArea
  $cx = [int]($b.Left + [Math]::Floor($b.Width / 2))
  $cy = [int]($b.Top + [Math]::Floor($b.Height / 2))
  $scale = [K99.MonitorDpiV2.Native]::GetScale($cx, $cy)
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
    dpiScale = [double]$scale
  }
}
[pscustomobject]@{ ok=$true; screens=$list } | ConvertTo-Json -Compress -Depth 4
`;

/**
 * 단일 DisplayManager Windows 배치 스크립트:
 * 1) Primary(0번)와 보조 모니터(1번~)를 엄격히 분리 정렬 (DISPLAY1=보조, DISPLAY2=주 역전 방지)
 * 2) 저장된 PreferredDisplayId가 연결된 보조 모니터에 있으면 우선 복원, 없으면 첫 번째 보조 모니터 선택
 * 3) FindCustomerWindow에서 메인 접수창("K99 스마트 접수") 오탐 제외, "고객화면" 최우선 탐색
 * 4) SetWindowPlacement(rcNormalPosition을 목표 모니터 내부로 원자적 갱신) + SetWindowPos + WM_DPICHANGED 대기 + 크기 재적용 + SW_MAXIMIZE
 * 5) 이동 직후 Screen.FromHandle(hwnd) 및 GetWindowRect 중심점이 실제 목표 모니터 내부인지 검증, 불일치 시 최대 3회 재시도
 * 6) 검증 실패 시 placed=$false, verified=$false로 정직하게 반환 (무음·거짓 성공 금지)
 */
export const PLACE_CUSTOMER_WINDOW_SCRIPT = String.raw`
param(
  [string]$TitleMarker = '고객화면',
  [int]$Maximize = 1,
  [string]$Mode = 'auto',
  [string]$PreferredDisplayId = ''
)
$ErrorActionPreference = 'Stop'
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
if ($sessionId -eq 0) {
  [pscustomobject]@{ placed=$false; verified=$false; attempts=0; reason='no-session'; fallbackReason='no-session'; monitor=$null } | ConvertTo-Json -Compress -Depth 4
  exit
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace K99 -Name DisplayManagerWin -MemberDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Native {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }

  [StructLayout(LayoutKind.Sequential)]
  public struct WINDOWPLACEMENT {
    public int length;
    public int flags;
    public int showCmd;
    public POINT ptMinPosition;
    public POINT ptMaxPosition;
    public RECT rcNormalPosition;
  }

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
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);
  [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr hWnd, [In] ref WINDOWPLACEMENT lpwndpl);

  public static IntPtr FindCustomerWindow(string marker, int sessionId) {
    IntPtr exactMatch = IntPtr.Zero;
    IntPtr partialMatch = IntPtr.Zero;
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (title.Length == 0) return true;
      // 메인 접수창 오탐 원천 차단
      if (title.IndexOf("K99 스마트 접수", StringComparison.OrdinalIgnoreCase) >= 0) return true;
      if (title.IndexOf(marker, StringComparison.OrdinalIgnoreCase) < 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      try {
        var proc = System.Diagnostics.Process.GetProcessById((int)pid);
        if (proc.SessionId != sessionId) return true;
      } catch { return true; }
      if (title.StartsWith(marker, StringComparison.OrdinalIgnoreCase)) {
        exactMatch = hWnd;
        return false;
      }
      if (partialMatch == IntPtr.Zero) partialMatch = hWnd;
      return true;
    }, IntPtr.Zero);
    return exactMatch != IntPtr.Zero ? exactMatch : partialMatch;
  }
}
'@
try {
  if (-not [K99.DisplayManagerWin.Native]::SetProcessDpiAwarenessContext([System.IntPtr](-4))) {
    [void][K99.DisplayManagerWin.Native]::SetProcessDPIAware()
  }
} catch {
  try { [void][K99.DisplayManagerWin.Native]::SetProcessDPIAware() } catch {}
}

# Primary를 항상 0번, 보조 모니터(!Primary)를 1번~ 으로 정렬 (DISPLAY 번호 역전 차단)
$all = @([System.Windows.Forms.Screen]::AllScreens | Sort-Object {
  -not $_.Primary
}, {
  if ($_.DeviceName -match '(\d+)$') { [int]$Matches[1] } else { 999 }
}, {
  $_.Bounds.Left
}, {
  $_.Bounds.Top
})

$secondaries = @($all | Where-Object { -not $_.Primary })
$target = $null
$fallbackToPrimary = $false
$restoredPreferred = $false
$fallbackReason = 'none'

if ($Mode -eq 'monitor-1' -and $all.Count -ge 1) {
  $target = $all[0]
} else {
  if ($secondaries.Count -ge 1) {
    if ($PreferredDisplayId -and $PreferredDisplayId.Trim().Length -gt 0) {
      $pref = $PreferredDisplayId.Trim()
      $matched = $secondaries | Where-Object { $_.DeviceName -ieq $pref } | Select-Object -First 1
      if ($matched) {
        $target = $matched
        $restoredPreferred = $true
      } else {
        $target = $secondaries[0]
        $fallbackReason = 'preferred-disconnected'
      }
    } else {
      $target = $secondaries[0]
    }
  } elseif ($Mode -eq 'monitor-2' -and $all.Count -ge 1) {
    $target = $all[0]
    $fallbackToPrimary = $true
    $fallbackReason = 'no-secondary-monitor'
  } else {
    $fallbackToPrimary = $true
    $fallbackReason = 'no-secondary-monitor'
  }
}

if (-not $target) {
  [pscustomobject]@{
    placed = $false
    verified = $false
    attempts = 0
    reason = 'no-secondary-monitor'
    fallbackReason = 'no-secondary-monitor'
    fallbackToPrimary = $true
    monitor = $null
  } | ConvertTo-Json -Compress -Depth 4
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
for ($i = 0; $i -lt 22; $i++) {
  $hwnd = [K99.DisplayManagerWin.Native]::FindCustomerWindow($TitleMarker, $sessionId)
  if ($hwnd -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 150
}
if ($hwnd -eq [IntPtr]::Zero) {
  [pscustomobject]@{
    placed = $false
    verified = $false
    attempts = 0
    reason = 'window-not-found'
    fallbackReason = 'window-not-found'
    targetDisplayId = [string]$target.DeviceName
    monitor = $monObj
    fallbackToPrimary = [bool]$fallbackToPrimary
    restoredPreferred = [bool]$restoredPreferred
  } | ConvertTo-Json -Compress -Depth 4
  exit
}

$SWP_NOZORDER = 0x0004
$SWP_NOACTIVATE = 0x0010
$SWP_SHOWWINDOW = 0x0040
$SWP_FRAMECHANGED = 0x0020
$flags = ($SWP_NOZORDER -bor $SWP_NOACTIVATE -bor $SWP_SHOWWINDOW -bor $SWP_FRAMECHANGED)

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

# 목표 모니터 내부에 100% 들어가는 안전한 일반 창 영역(rcNormalPosition용) 계산
$normW = [int][Math]::Max(640, [Math]::Min($targetWidth, [Math]::Round($w.Width * 0.8)))
$normH = [int][Math]::Max(480, [Math]::Min($targetHeight, [Math]::Round($w.Height * 0.8)))
$normL = [int]($w.Left + [Math]::Round(($w.Width - $normW) / 2))
$normT = [int]($w.Top + [Math]::Round(($w.Height - $normH) / 2))

$verified = $false
$attempts = 0
$actualDisplayId = ''
$rect = New-Object K99.DisplayManagerWin.Native+RECT

for ($attempt = 1; $attempt -le 3; $attempt++) {
  $attempts = $attempt
  # 1) 기존 최대화/최소화 해제 (주 모니터 rcNormalPosition 잔류 제거)
  [void][K99.DisplayManagerWin.Native]::ShowWindow($hwnd, 9)
  Start-Sleep -Milliseconds 70

  # 2) WINDOWPLACEMENT.rcNormalPosition을 목표 모니터 내부 좌표로 원자적 설정
  $wp = New-Object K99.DisplayManagerWin.Native+WINDOWPLACEMENT
  $wp.length = [System.Runtime.InteropServices.Marshal]::SizeOf($wp)
  if ([K99.DisplayManagerWin.Native]::GetWindowPlacement($hwnd, [ref]$wp)) {
    $wp.showCmd = 1
    $wp.rcNormalPosition.Left = $normL
    $wp.rcNormalPosition.Top = $normT
    $wp.rcNormalPosition.Right = $normL + $normW
    $wp.rcNormalPosition.Bottom = $normT + $normH
    [void][K99.DisplayManagerWin.Native]::SetWindowPlacement($hwnd, [ref]$wp)
  }

  # 3) 목표 모니터 내부로 이동(창 전체가 목표 모니터에 들어가게 먼저 축소 이동 → 다른 DPI 모니터 전환 시 WM_DPICHANGED 안정 처리)
  [void][K99.DisplayManagerWin.Native]::SetWindowPos($hwnd, [IntPtr]::Zero, $normL, $normT, $normW, $normH, $flags)
  Start-Sleep -Milliseconds 120

  # 4) 목표 모니터 작업 영역 크기로 정확히 재적용 (음수 좌표 유지)
  [void][K99.DisplayManagerWin.Native]::SetWindowPos($hwnd, [IntPtr]::Zero, $targetLeft, $targetTop, $targetWidth, $targetHeight, $flags)
  Start-Sleep -Milliseconds 70

  # 5) 보조 모니터(또는 명시적 1번 고정)일 때만 SW_MAXIMIZE(3). 주 모니터 폴백은 70% 일반 창 유지.
  if ($shouldMaximize) {
    [void][K99.DisplayManagerWin.Native]::ShowWindow($hwnd, 3)
    Start-Sleep -Milliseconds 90
  }

  # 6) 실제 소속 displayId 및 중심점 bounds 검증
  [void][K99.DisplayManagerWin.Native]::GetWindowRect($hwnd, [ref]$rect)
  $actualScreen = [System.Windows.Forms.Screen]::FromHandle($hwnd)
  $actualDisplayId = if ($actualScreen) { [string]$actualScreen.DeviceName } else { '' }
  $cx = [int](($rect.Left + $rect.Right) / 2)
  $cy = [int](($rect.Top + $rect.Bottom) / 2)
  $centerInside = ($cx -ge $b.Left) -and ($cx -lt $b.Right) -and ($cy -ge $b.Top) -and ($cy -lt $b.Bottom)
  if (($actualDisplayId -ieq $target.DeviceName) -and $centerInside) {
    $verified = $true
    break
  }
  Start-Sleep -Milliseconds 120
}

[pscustomobject]@{
  placed = [bool]$verified
  verified = [bool]$verified
  attempts = [int]$attempts
  targetDisplayId = [string]$target.DeviceName
  actualDisplayId = [string]$actualDisplayId
  monitor = $monObj
  fallbackToPrimary = [bool]$fallbackToPrimary
  restoredPreferred = [bool]$restoredPreferred
  fallbackReason = if ($verified) { [string]$fallbackReason } else { 'verification-mismatch' }
  reason = if ($verified) { $null } else { 'verification-mismatch' }
  rect = [pscustomobject]@{
    left = [int]$rect.Left
    top = [int]$rect.Top
    width = [int]($rect.Right - $rect.Left)
    height = [int]($rect.Bottom - $rect.Top)
  }
} | ConvertTo-Json -Compress -Depth 4
`;

const execute = promisify(execFile);

async function runPowerShell(script: string, args: string[] = []): Promise<string> {
  if (args.length === 0) {
    const { stdout } = await execute(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { windowsHide: true, timeout: 15000, maxBuffer: 65536, encoding: "utf8" },
    );
    return stdout;
  }
  const wrapped = `& {\n${script}\n} ${args.join(" ")}`;
  const { stdout } = await execute(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(wrapped, "utf16le").toString("base64")],
    { windowsHide: true, timeout: 15000, maxBuffer: 65536, encoding: "utf8" },
  );
  return stdout;
}

function parseJsonLine<T>(raw: string): T {
  const cleaned = raw.trim().replace(/^\uFEFF/, "");
  return JSON.parse(cleaned) as T;
}

// 동시 다중 배치 요청이 PowerShell/SetWindowPos 경합을 일으키지 않도록 서버 단에서 단일 직렬화 큐로 실행
let placementQueue: Promise<unknown> = Promise.resolve();
function enqueuePlacement<T>(task: () => Promise<T>): Promise<T> {
  const next = placementQueue.then(task, task);
  placementQueue = next.then(() => undefined, () => undefined);
  return next;
}

export async function listWindowsScreens(
  platform = process.platform as string,
  run: () => Promise<string> = () => runPowerShell(LIST_WINDOWS_SCREENS_SCRIPT),
  mode: CustomerMonitorMode = "auto",
  preferredDisplayId = "",
): Promise<WindowsScreensResult> {
  const safeMode = normalizeCustomerMonitorMode(mode);
  const safePref = normalizeDisplayId(preferredDisplayId);
  if (platform !== "win32") {
    return {
      local: false,
      screens: [],
      secondary: null,
      selected: null,
      mode: safeMode,
      preferredDisplayId: safePref || undefined,
      fallbackReason: "non-windows",
      reason: "non-windows",
    };
  }
  try {
    const data = parseJsonLine<{ ok?: boolean; reason?: string; screens?: WindowsMonitorBounds | WindowsMonitorBounds[] }>(await run());
    const rawList = Array.isArray(data.screens) ? data.screens : data.screens ? [data.screens] : [];
    const screens = sortWindowsMonitors(rawList.filter((s) => Number.isFinite(s.availLeft) && Number.isFinite(s.availTop)));
    const sec = pickSecondaryWindowsMonitor(screens, safePref);
    const picked = selectWindowsMonitor(screens, safeMode, safePref);
    return {
      local: true,
      screens,
      secondary: sec.monitor,
      selected: picked.monitor,
      mode: safeMode,
      preferredDisplayId: safePref || undefined,
      restoredPreferred: picked.restoredPreferred,
      fallbackToPrimary: picked.fallbackToPrimary,
      fallbackReason: data.ok === false ? "no-session" : picked.fallbackReason,
      reason: data.ok === false ? data.reason : undefined,
    };
  } catch {
    return {
      local: true,
      screens: [],
      secondary: null,
      selected: null,
      mode: safeMode,
      preferredDisplayId: safePref || undefined,
      fallbackReason: "place-failed",
      reason: "query-failed",
    };
  }
}

export async function placeCustomerWindowOnSecondaryMonitor(
  options: { titleMarker?: string; maximize?: boolean; mode?: CustomerMonitorMode; preferredDisplayId?: string } = {},
  platform = process.platform as string,
  run?: (titleMarker: string, maximize: boolean, mode: CustomerMonitorMode, preferredDisplayId: string) => Promise<string>,
): Promise<WindowsPlaceResult> {
  const safeMode = normalizeCustomerMonitorMode(options.mode);
  const safePref = normalizeDisplayId(options.preferredDisplayId);
  if (platform !== "win32") {
    return {
      local: false,
      placed: false,
      verified: false,
      attempts: 0,
      monitor: null,
      mode: safeMode,
      preferredDisplayId: safePref || undefined,
      fallbackReason: "non-windows",
      reason: "non-windows",
    };
  }
  const rawMarker = (options.titleMarker ?? "고객화면").trim();
  const safeMarker = rawMarker.replace(/[^가-힣a-zA-Z0-9 _-]/g, "").slice(0, 64) || "고객화면";
  const maximize = options.maximize !== false;

  const execPlace = async (): Promise<WindowsPlaceResult> => {
    const invoke =
      run ??
      ((marker, max, targetMode, prefId) =>
        runPowerShell(PLACE_CUSTOMER_WINDOW_SCRIPT, [
          `-TitleMarker '${marker.replace(/'/g, "''")}'`,
          `-Maximize ${max ? 1 : 0}`,
          `-Mode '${targetMode}'`,
          `-PreferredDisplayId '${prefId.replace(/'/g, "''")}'`,
        ]));
    try {
      const data = parseJsonLine<{
        placed?: boolean;
        verified?: boolean;
        attempts?: number;
        targetDisplayId?: string;
        actualDisplayId?: string;
        reason?: string | null;
        fallbackReason?: DisplayFallbackReason;
        monitor?: WindowsMonitorBounds | null;
        rect?: WindowsPlaceResult["rect"];
        fallbackToPrimary?: boolean;
        restoredPreferred?: boolean;
      }>(await invoke(safeMarker, maximize, safeMode, safePref));

      const verified = data.verified !== undefined ? data.verified === true : data.placed === true;
      const placed = data.placed === true && verified;
      return {
        local: true,
        placed,
        verified,
        attempts: typeof data.attempts === "number" ? data.attempts : placed ? 1 : 0,
        monitor: data.monitor ?? null,
        targetDisplayId: data.targetDisplayId ?? data.monitor?.deviceName,
        actualDisplayId: data.actualDisplayId,
        rect: data.rect,
        mode: safeMode,
        preferredDisplayId: safePref || undefined,
        restoredPreferred: data.restoredPreferred === true,
        fallbackToPrimary: data.fallbackToPrimary === true,
        fallbackReason: data.fallbackReason ?? (placed ? "none" : "verification-mismatch"),
        reason: data.reason ?? (placed ? undefined : "verification-mismatch"),
      };
    } catch {
      return {
        local: true,
        placed: false,
        verified: false,
        attempts: 0,
        monitor: null,
        mode: safeMode,
        preferredDisplayId: safePref || undefined,
        fallbackReason: "place-failed",
        reason: "place-failed",
      };
    }
  };

  return run ? execPlace() : enqueuePlacement(execPlace);
}

/** 메인 프로세스(로컬 API 서버) 기준 단일 디스플레이 관리자 */
export const DisplayManager = {
  normalizeMode: normalizeCustomerMonitorMode,
  normalizeDisplayId,
  sortDisplays: sortWindowsMonitors,
  pickSecondary: pickSecondaryWindowsMonitor,
  selectDisplay: selectWindowsMonitor,
  listDisplays: listWindowsScreens,
  placeCustomerWindow: placeCustomerWindowOnSecondaryMonitor,
};

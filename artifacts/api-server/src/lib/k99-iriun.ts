import { execFile } from "node:child_process";
import { promisify } from "node:util";

// 요청에서 실행 경로·명령을 받지 않는다. 설치된 Iriun만 실행하고 포트·프린터에는 접근하지 않는다.
export const IRIUN_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
if ($sessionId -eq 0) {
  [pscustomobject]@{state='failed';positioned=$false;alreadyRunning=$false;reason='no-session'} | ConvertTo-Json -Compress
  exit
}
$app = Get-Process -Name 'IriunWebcam' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sessionId } | Select-Object -First 1
$state = 'running'
$alreadyRunning = $true
$exe = ''
$reason = $null
if ($app) {
  try { $exe = [string]$app.Path } catch {}
} else {
  $alreadyRunning = $false
  $roots = @([Environment]::GetFolderPath('ProgramFiles'), [Environment]::GetFolderPath('ProgramFilesX86'))
  $candidates = @($roots | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Iriun Webcam\IriunWebcam.exe' })
  $localApp = [Environment]::GetFolderPath('LocalApplicationData')
  if ($localApp) {
    $candidates += Join-Path $localApp 'Programs\Iriun Webcam\IriunWebcam.exe'
    $candidates += Join-Path $localApp 'Iriun Webcam\IriunWebcam.exe'
  }
  foreach($key in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\IriunWebcam.exe','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\IriunWebcam.exe','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\IriunWebcam.exe')) {
    $entry = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
    if($entry -and $entry.'(default)') {
      $candidate = ([string]$entry.'(default)').Trim('"')
      if([IO.Path]::GetFileName($candidate) -ieq 'IriunWebcam.exe') { $candidates += $candidate }
    }
  }
  foreach($uninstallRoot in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
    $items = Get-ItemProperty -Path $uninstallRoot -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and $_.DisplayName -like '*Iriun*' }
    foreach($it in $items) {
      if ($it.InstallLocation) {
        $candidates += Join-Path ([string]$it.InstallLocation).Trim('"') 'IriunWebcam.exe'
      }
      if ($it.DisplayIcon) {
        $iconPath = ([string]$it.DisplayIcon).Split(',')[0].Trim('"')
        if ([IO.Path]::GetFileName($iconPath) -ieq 'IriunWebcam.exe') { $candidates += $iconPath }
      }
    }
  }
  $exe = $candidates | Select-Object -Unique | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
  if (-not $exe) {
    [pscustomobject]@{state='not-installed';positioned=$false;alreadyRunning=$false;reason='not-installed'} | ConvertTo-Json -Compress
    exit
  }
  try {
    $app = Start-Process -FilePath $exe -WindowStyle Minimized -PassThru
    $state = 'started'
  } catch {
    [pscustomobject]@{state='failed';positioned=$false;alreadyRunning=$false;executablePath=[string]$exe;reason='launch-denied'} | ConvertTo-Json -Compress
    exit
  }
}
$positioned = $false
try {
  for ($i=0; $i -lt 24; $i++) {
    $app.Refresh()
    if ($app.HasExited -or $app.MainWindowHandle -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 250
  }
  # 일부 Iriun 버전은 자체 단일 인스턴스/트레이 프로세스로 인계 후 부모가 종료되므로 실제 생존 프로세스를 재확인한다.
  if ($app.HasExited) {
    $live = Get-Process -Name 'IriunWebcam' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sessionId } | Select-Object -First 1
    if ($live) { $app = $live }
  }
  if (-not $app.HasExited -and $app.MainWindowHandle -ne [IntPtr]::Zero) {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -Namespace K99 -Name IriunWindow -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr after, int x, int y, int w, int hgt, uint flags);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool ShowWindowAsync(System.IntPtr h, int command);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsIconic(System.IntPtr h);
'@
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $w = [Math]::Min(320, $area.Width)
    $h = [Math]::Min(220, $area.Height)
    $x = [Math]::Max($area.Left, $area.Right-$w-12)
    $y = [Math]::Max($area.Top, $area.Bottom-$h-12)
    $moved = [K99.IriunWindow]::SetWindowPos($app.MainWindowHandle, [IntPtr]::Zero, $x, $y, $w, $h, 20)
    [void][K99.IriunWindow]::ShowWindowAsync($app.MainWindowHandle, 7)
    Start-Sleep -Milliseconds 200
    $positioned = $moved -and [K99.IriunWindow]::IsIconic($app.MainWindowHandle)
    # 시작 화면 뒤에 실제 창이 새로 나타나는 버전도 Iriun 프로세스의 창만 다시 최소화한다.
    for($retry=0;$retry -lt 6;$retry++) {
      Start-Sleep -Milliseconds 250
      $app.Refresh()
      if($app.HasExited){break}
      if($app.MainWindowHandle -ne [IntPtr]::Zero) {
        [void][K99.IriunWindow]::ShowWindowAsync($app.MainWindowHandle,7)
        $positioned = [K99.IriunWindow]::IsIconic($app.MainWindowHandle)
      }
    }
  }
} catch [System.ComponentModel.Win32Exception] {
  $positioned = $false
  $reason = 'access-denied'
} catch [System.UnauthorizedAccessException] {
  $positioned = $false
  $reason = 'access-denied'
} catch {
  $positioned = $false
  $reason = 'window-control-failed'
}
if ($app.HasExited) {
  $live = Get-Process -Name 'IriunWebcam' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sessionId } | Select-Object -First 1
  if ($live) {
    $app = $live
  } else {
    $state = 'failed'
    if (-not $reason) { $reason = 'process-exited' }
  }
}
$pidOut = if ($app -and -not $app.HasExited) { [int]$app.Id } else { $null }
[pscustomobject]@{
  state = $state
  positioned = [bool]$positioned
  alreadyRunning = [bool]$alreadyRunning
  executablePath = if ($exe) { [string]$exe } else { $null }
  pid = $pidOut
  reason = $reason
} | ConvertTo-Json -Compress
`;

export type IriunLaunchState = "running" | "started" | "not-installed" | "local-required" | "failed" | "disabled";
export type IriunLaunchResult = {
  state: IriunLaunchState;
  positioned: boolean;
  message: string;
  alreadyRunning?: boolean;
  autoStartEnabled?: boolean;
  executablePath?: string;
  pid?: number;
  reason?: string;
  checkedAt?: string;
};

const execute = promisify(execFile);
async function runIriunScript() {
  const { stdout } = await execute("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
    "-EncodedCommand", Buffer.from(IRIUN_SCRIPT, "utf16le").toString("base64"),
  ], { windowsHide: true, timeout: 20000, maxBuffer: 65536, encoding: "utf8" });
  return stdout;
}

export function createIriunController(
  platform = process.platform as string,
  run: () => Promise<string> = runIriunScript,
  logger: { info: (msg: string) => void; warn: (msg: string) => void } = {
    info: (msg) => console.log(msg),
    warn: (msg) => console.warn(msg),
  },
) {
  let inFlight: Promise<IriunLaunchResult> | null = null;
  let lastStatus: IriunLaunchResult | null = null;

  const record = (result: IriunLaunchResult): IriunLaunchResult => {
    lastStatus = result;
    const tag = `[IriunWebcam] state=${result.state} positioned=${result.positioned}`
      + `${result.alreadyRunning ? " alreadyRunning=true" : ""}`
      + `${result.pid ? ` pid=${result.pid}` : ""}`
      + `${result.reason ? ` reason=${result.reason}` : ""}`
      + `${result.executablePath ? ` path=${result.executablePath}` : ""}`;
    if (result.state === "failed" || result.state === "not-installed") logger.warn(tag);
    else logger.info(tag);
    return result;
  };

  function ensure(): Promise<IriunLaunchResult> {
    const checkedAt = new Date().toISOString();
    if (platform !== "win32") {
      return Promise.resolve(record({
        state: "local-required",
        positioned: false,
        alreadyRunning: false,
        reason: "non-windows",
        checkedAt,
        message: "로컬 실행 필요: 클라우드에서는 매장 PC의 Iriun을 실행하거나 창 위치를 바꿀 수 없습니다. 매장 Windows PC의 로그인 세션에서 V3 백엔드를 실행해 주세요.",
      }));
    }
    if (inFlight) return inFlight;
    inFlight = (async (): Promise<IriunLaunchResult> => {
      try {
        const data = JSON.parse((await run()).trim().replace(/^\uFEFF/, "")) as {
          state?: string;
          positioned?: boolean;
          alreadyRunning?: boolean;
          executablePath?: string | null;
          pid?: number | null;
          reason?: string | null;
        };
        const executablePath = typeof data.executablePath === "string" && data.executablePath ? data.executablePath : undefined;
        const pid = typeof data.pid === "number" && Number.isInteger(data.pid) && data.pid > 0 ? data.pid : undefined;
        const reason = typeof data.reason === "string" && data.reason ? data.reason : undefined;

        if (data.state === "not-installed") {
          return record({
            state: "not-installed",
            positioned: false,
            alreadyRunning: false,
            reason: reason ?? "not-installed",
            checkedAt,
            message: "표준 설치 위치와 Windows 레지스트리(App Paths·Uninstall)에서 Iriun Webcam을 찾지 못했습니다. 공식 사이트의 Windows용 프로그램을 설치하거나 수동 실행한 뒤 다시 연결해 주세요.",
          });
        }
        if (data.state === "running" || data.state === "started") {
          const positioned = data.positioned === true;
          const alreadyRunning = data.alreadyRunning === true || data.state === "running";
          const accessNote = reason === "access-denied"
            ? " (Iriun이 관리자 권한으로 실행 중이어서 창 최소화만 제한되었습니다.)"
            : "";
          return record({
            state: data.state,
            positioned,
            alreadyRunning,
            executablePath,
            pid,
            reason,
            checkedAt,
            message: `${data.state === "started" ? "Iriun 실행을 요청했습니다." : "실행 중인 Iriun을 확인했습니다(중복 실행 방지)."} ${positioned ? "작은 창을 화면 오른쪽 아래에 배치한 뒤 포커스를 빼앗지 않도록 최소화했습니다." : "작은 창 배치·최소화 여부는 확인하지 못했습니다."}${accessNote} 휴대폰 연결과 실제 영상은 미리보기에서 확인하세요.`,
          });
        }
        const failMsg = reason === "no-session"
          ? "Iriun 화면 제어에는 Windows 로그인 세션이 필요합니다. 서비스가 아닌 매장 사용자 화면에서 V3 백엔드를 실행해 주세요."
          : reason === "launch-denied"
            ? "Windows 권한 또는 보안 정책으로 Iriun Webcam 실행이 차단되었습니다. 권한을 확인하고 수동 실행해 주세요."
            : reason === "process-exited"
              ? "Iriun Webcam이 실행 직후 종료되었습니다. 설치 상태와 드라이버를 확인해 주세요."
              : "Iriun 실행 상태를 확인하지 못했습니다. Windows에서 수동 실행 후 다시 연결해 주세요.";
        return record({
          state: "failed",
          positioned: false,
          alreadyRunning: false,
          executablePath,
          reason: reason ?? "invalid-response",
          checkedAt,
          message: failMsg,
        });
      } catch (error) {
        const err = error as { code?: string; killed?: boolean; message?: string };
        const reason = err?.killed ? "timeout" : err?.code || "exec-error";
        return record({
          state: "failed",
          positioned: false,
          alreadyRunning: false,
          reason,
          checkedAt,
          message: `Iriun 자동 실행·창 제어에 실패했습니다(${reason}). Windows 권한과 설치 상태를 확인하고 수동 실행 후 다시 연결해 주세요.`,
        });
      }
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  async function ensureOnStartup(autoStartEnabled: boolean): Promise<IriunLaunchResult> {
    const checkedAt = new Date().toISOString();
    if (!autoStartEnabled) {
      return record({
        state: "disabled",
        positioned: false,
        alreadyRunning: false,
        autoStartEnabled: false,
        reason: "disabled-by-setting",
        checkedAt,
        message: "K99 시작 시 Iriun Webcam 자동 실행이 꺼져 있어 시작 실행을 건너뛰었습니다.",
      });
    }
    const result = await ensure();
    lastStatus = { ...result, autoStartEnabled: true };
    return lastStatus;
  }

  function getStatus(autoStartEnabled: boolean): IriunLaunchResult {
    if (lastStatus) return { ...lastStatus, autoStartEnabled };
    return {
      state: autoStartEnabled ? (platform === "win32" ? "not-installed" : "local-required") : "disabled",
      positioned: false,
      autoStartEnabled,
      checkedAt: new Date().toISOString(),
      message: autoStartEnabled
        ? "아직 Iriun 실행 검증을 수행하지 않았습니다. 아래 버튼으로 즉시 실행·검증할 수 있습니다."
        : "K99 시작 시 Iriun Webcam 자동 실행이 꺼져 있습니다.",
    };
  }

  return { ensure, ensureOnStartup, getStatus };
}

export function createIriunEnsurer(platform = process.platform as string, run: () => Promise<string> = runIriunScript) {
  return createIriunController(platform, run).ensure;
}

const defaultController = createIriunController();
export const ensureIriun = defaultController.ensure;
export const ensureStartupIriun = defaultController.ensureOnStartup;
export const getLastIriunStatus = defaultController.getStatus;

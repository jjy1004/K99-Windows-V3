import { execFile } from "node:child_process";
import { promisify } from "node:util";

// 요청에서 실행 경로·명령을 받지 않는다. 설치된 Iriun만 실행하고 포트·프린터에는 접근하지 않는다.
export const IRIUN_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
if ($sessionId -eq 0) {
  [pscustomobject]@{state='failed';positioned=$false;reason='no-session'} | ConvertTo-Json -Compress
  exit
}
$app = Get-Process -Name 'IriunWebcam' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sessionId } | Select-Object -First 1
$state = 'running'
if (-not $app) {
  $roots = @([Environment]::GetFolderPath('ProgramFiles'), [Environment]::GetFolderPath('ProgramFilesX86'))
  $candidates = @($roots | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Iriun Webcam\IriunWebcam.exe' })
  $candidates += Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Iriun Webcam\IriunWebcam.exe'
  foreach($key in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\IriunWebcam.exe','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\IriunWebcam.exe','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\IriunWebcam.exe')) {
    $entry = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
    if($entry -and $entry.'(default)') { $candidate = ([string]$entry.'(default)').Trim('"'); if([IO.Path]::GetFileName($candidate) -ieq 'IriunWebcam.exe'){$candidates += $candidate} }
  }
  $exe = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
  if (-not $exe) {
    [pscustomobject]@{state='not-installed';positioned=$false} | ConvertTo-Json -Compress
    exit
  }
  $app = Start-Process -FilePath $exe -WindowStyle Minimized -PassThru
  $state = 'started'
}
$positioned = $false
try {
  for ($i=0; $i -lt 24; $i++) {
    $app.Refresh()
    if ($app.HasExited -or $app.MainWindowHandle -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 250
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
} catch { $positioned = $false }
if ($app.HasExited) { $state = 'failed' }
[pscustomobject]@{state=$state;positioned=$positioned} | ConvertTo-Json -Compress
`;

type LaunchState = "running" | "started" | "not-installed" | "local-required" | "failed";
type Result = { state: LaunchState; positioned: boolean; message: string };
const execute = promisify(execFile);
async function runIriunScript() {
  const { stdout } = await execute("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
    "-EncodedCommand", Buffer.from(IRIUN_SCRIPT, "utf16le").toString("base64"),
  ], { windowsHide: true, timeout: 20000, maxBuffer: 65536, encoding: "utf8" });
  return stdout;
}

export function createIriunEnsurer(platform = process.platform as string, run: () => Promise<string> = runIriunScript) {
  let inFlight: Promise<Result> | null = null;
  return function ensure(): Promise<Result> {
    if (platform !== "win32") return Promise.resolve({
      state: "local-required", positioned: false,
      message: "로컬 실행 필요: 클라우드에서는 매장 PC의 Iriun을 실행하거나 창 위치를 바꿀 수 없습니다. 매장 Windows PC의 로그인 세션에서 V3 백엔드를 실행해 주세요.",
    });
    if (inFlight) return inFlight;
    inFlight = (async (): Promise<Result> => {
      try {
        const data = JSON.parse((await run()).trim().replace(/^\uFEFF/, ""));
        if (data.state === "not-installed") return { state: "not-installed", positioned: false, message: "표준 설치 위치에서 Iriun Webcam을 찾지 못했습니다. 공식 사이트의 Windows용 프로그램을 설치하거나 수동 실행한 뒤 다시 연결해 주세요." };
        if (data.state === "running" || data.state === "started") {
          const positioned = data.positioned === true;
          return {
            state: data.state, positioned,
            message: `${data.state === "started" ? "Iriun 실행을 요청했습니다." : "실행 중인 Iriun을 확인했습니다."} ${positioned ? "작은 창을 화면 오른쪽 아래에 배치한 뒤 포커스를 빼앗지 않도록 최소화했습니다." : "작은 창 배치·최소화 여부는 확인하지 못했습니다."} 휴대폰 연결과 실제 영상은 미리보기에서 확인하세요.`,
          };
        }
        return { state: "failed", positioned: false, message: data.reason === "no-session" ? "Iriun 화면 제어에는 Windows 로그인 세션이 필요합니다. 서비스가 아닌 매장 사용자 화면에서 V3 백엔드를 실행해 주세요." : "Iriun 실행 상태를 확인하지 못했습니다. Windows에서 수동 실행 후 다시 연결해 주세요." };
      } catch {
        return { state: "failed", positioned: false, message: "Iriun 자동 실행·창 제어에 실패했습니다. Windows 권한과 설치 상태를 확인하고 수동 실행 후 다시 연결해 주세요." };
      }
    })().finally(() => { inFlight = null; });
    return inFlight;
  };
}
export const ensureIriun = createIriunEnsurer();

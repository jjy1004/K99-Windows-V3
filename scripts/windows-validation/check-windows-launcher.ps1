[CmdletBinding()]
param([string]$ReleaseDirectory = 'generated-artifacts/windows-validation/release')
$ErrorActionPreference = 'Stop'
$release = [IO.Path]::GetFullPath($ReleaseDirectory)
$info = Get-Content -Raw -LiteralPath (Join-Path $release 'build-info.json') | ConvertFrom-Json
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ("k99-launcher-" + [Guid]::NewGuid().ToString('N'))
$desktop = Join-Path $testRoot '격리 바탕화면'
$oldFolder = Join-Path $testRoot '이전 폴더'
$newFolder = Join-Path $testRoot '새 폴더 한글 공백'
$checks = [Collections.Generic.List[string]]::new()
$before = $env:K99_VERIFY_LAUNCHER_WITHOUT_DB
$shortcutBefore = $env:K99_VERIFY_SHORTCUT_DESKTOP
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class K99ConsoleCheck {
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll")] public static extern bool FreeConsole();
  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
  public static int Probe(uint pid) {
    // CI의 가상 콘솔은 창 핸들이 없어도 연결 상태다. 항상 먼저 분리한다.
    FreeConsole();
    bool attached = AttachConsole(pid);
    int code = Marshal.GetLastWin32Error();
    if (attached) FreeConsole();
    AttachConsole(uint.MaxValue);
    return attached ? 0 : code;
  }
}
'@
function Verify($condition, [string]$message) {
    if (-not $condition) { throw $message }
    $checks.Add($message)
    Write-Host ("통과: " + $message)
}
function Wait-LauncherReport([string]$folder) {
    $file = Join-Path $folder 'launcher-check.json'
    for ($i = 0; $i -lt 300 -and -not (Test-Path -LiteralPath $file); $i++) { Start-Sleep -Milliseconds 100 }
    Verify (Test-Path -LiteralPath $file) '실제 GUI 실행 파일의 숨김 자식이 응답함'
    $report = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    Verify ($report.executable -ieq (Join-Path $folder 'K99-V3-Verification.exe')) '실제로 실행된 파일이 최신 폴더와 일치함'
    Verify ($report.workingDirectory -ieq $folder) '숨김 서버의 작업 폴더가 실행 파일 폴더와 일치함'
    Verify ($report.databaseOpened -eq $false) '실행 검사에서 서버·업무 DB를 열지 않음'
    if($report.desktopSetup -and !$report.desktopSetup.ok){Write-Host ('바로가기 도우미 검사 결과: '+($report.desktopSetup|ConvertTo-Json -Compress -Depth 4))}
    Verify $report.desktopSetup.ok '실행 파일 내장 바로가기 도우미가 숨김 파이프로 정상 종료함'
    $nativeError = [K99ConsoleCheck]::Probe([uint32]$report.pid)
    Verify ($nativeError -eq 6) "실행 중인 GUI 서버에 Windows 콘솔이 할당되지 않음 (판독값: $nativeError)"
    Wait-Process -Id $report.pid -Timeout 15 -ErrorAction SilentlyContinue
    return $report
}
try {
    [void](New-Item -ItemType Directory -Path $desktop)
    $env:K99_VERIFY_SHORTCUT_DESKTOP = $desktop
    Expand-Archive -LiteralPath (Join-Path $release $info.portable) -DestinationPath $oldFolder
    $exe = Join-Path $oldFolder 'K99-V3-Verification.exe'
    $bytes = [IO.File]::ReadAllBytes($exe)
    $pe = [BitConverter]::ToInt32($bytes, 0x3c)
    Verify ([BitConverter]::ToUInt16($bytes, $pe + 4) -eq 0x8664) '배포 실행 파일이 Windows x64임'
    Verify ([BitConverter]::ToUInt16($bytes, $pe + 24 + 68) -eq 2) '배포 실행 파일이 GUI 서브시스템임'
    [void](Start-Process -FilePath $exe -ArgumentList '--verify-launcher' -WorkingDirectory $testRoot -PassThru)
    [void](Wait-LauncherReport $oldFolder)
    $autoLink = Join-Path $desktop 'K99 스마트 접수 V3.lnk'
    for($i=0;$i -lt 200 -and -not (Test-Path -LiteralPath $autoLink);$i++){Start-Sleep -Milliseconds 100}
    Verify (Test-Path -LiteralPath $autoLink) '실행 파일 내장 리소스로 바로가기를 질문 없이 자동 생성함'
    Remove-Item -LiteralPath (Join-Path $oldFolder 'launcher-check.json')
    & powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $oldFolder 'create-desktop-shortcut.ps1') -NonInteractive -DesktopDirectory $desktop
    Verify ($LASTEXITCODE -eq 0) 'Windows PowerShell 5에서 패키지 도우미가 성공함'
    Move-Item -LiteralPath $oldFolder -Destination $newFolder
    & powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $newFolder 'create-desktop-shortcut.ps1') -NonInteractive -DesktopDirectory $desktop
    Verify ($LASTEXITCODE -eq 0) '새 폴더의 도우미가 기존 검정판 링크를 갱신함'
    $links = @(Get-ChildItem -LiteralPath $desktop -Filter 'K99 스마트 접수 V3*.lnk')
    Verify ($links.Count -eq 1) '이전 버전 링크가 중복 생성되지 않음'
    Verify (Test-Path -LiteralPath (Join-Path $desktop '세탁박사 설치도우미.lnk')) '세탁박사 설치도우미 바로가기도 함께 생성됨'
    $helperSource = Get-Content -LiteralPath (Join-Path $newFolder 'create-desktop-shortcut.ps1') -Raw
    $nativeMatch = [regex]::Match($helperSource, "(?s)\`$nativeSource = @'\r?\n(.*?)\r?\n'@")
    Verify $nativeMatch.Success '실제 패키지의 Windows 기본 바로가기 API를 읽음'
    Add-Type -TypeDefinition $nativeMatch.Groups[1].Value
    $shell = New-Object K99Shortcut.Factory
    $legacyPath=Join-Path $desktop '세탁박사.lnk'
    $legacyLink=$shell.CreateShortcut($legacyPath)
    $legacyLink.TargetPath=Join-Path $oldFolder 'K99-V3-Verification.exe'
    $legacyLink.WorkingDirectory=$oldFolder
    $legacyLink.Description='세탁박사 스마트 접수 시스템'
    $legacyLink.Save()
    & powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $newFolder 'create-desktop-shortcut.ps1') -NonInteractive -DesktopDirectory $desktop
    $legacyLink=$shell.CreateShortcut($legacyPath)
    Verify ($LASTEXITCODE -eq 0 -and $legacyLink.TargetPath -ieq (Join-Path $newFolder 'K99-V3-Verification.exe') -and $legacyLink.WorkingDirectory -ieq $newFolder) '이전 이름의 V3 검정판 링크도 현재 실행 폴더로 갱신함'
    $link = $shell.CreateShortcut($links[0].FullName)
    Verify ($link.TargetPath -ieq (Join-Path $newFolder 'K99-V3-Verification.exe') -and $link.WorkingDirectory -ieq $newFolder -and $link.Arguments -eq '') '저장된 바로가기의 대상·작업 폴더·빈 인수가 정확함'
    $env:K99_VERIFY_LAUNCHER_WITHOUT_DB = '1'
    [void](Start-Process -FilePath $links[0].FullName -WorkingDirectory $testRoot -PassThru)
    [void](Wait-LauncherReport $newFolder)
    $link.TargetPath = Join-Path $env:SystemRoot 'System32\notepad.exe'
    $link.Description = '다른 프로그램 보존 검사'
    $link.Save()
    $preserved = (Get-FileHash -LiteralPath $links[0].FullName).Hash
    & powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $newFolder 'create-desktop-shortcut.ps1') -NonInteractive -DesktopDirectory $desktop
    Verify ($LASTEXITCODE -eq 0 -and (Get-FileHash -LiteralPath $links[0].FullName).Hash -eq $preserved) '다른 프로그램 바로가기는 덮어쓰지 않음'
    Verify (-not (Get-ChildItem -LiteralPath $testRoot -Recurse -File | Where-Object Extension -in '.db','.sqlite','.sqlite3')) '격리 검사 중 DB 파일이 생성되지 않음'
    $result = @{ passed = $true; checks = @($checks); windowsLauncherVerified = $true; windowsShortcutVerified = $true; realDatabaseAccess = $false; sourceCommit = $info.sourceCommit }
    $result | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 -LiteralPath (Join-Path $release 'Windows-launcher-check.json')
    Write-Host ($result | ConvertTo-Json -Depth 4)
} catch {
    Write-Host ("Windows 실행 검사 실패: " + $_.Exception.Message)
    throw
} finally {
    $env:K99_VERIFY_LAUNCHER_WITHOUT_DB = $before
    $env:K99_VERIFY_SHORTCUT_DESKTOP = $shortcutBefore
    # 살아 있는 격리 검사 프로세스만 정리한다. 임시 루트 밖의 프로세스는 건드리지 않는다.
    Get-CimInstance Win32_Process -Filter "Name='K99-V3-Verification.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($testRoot + '\', [StringComparison]::OrdinalIgnoreCase) } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $testRoot) { Remove-Item -LiteralPath $testRoot -Recurse -Force -ErrorAction SilentlyContinue }
}

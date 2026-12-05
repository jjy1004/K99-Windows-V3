[CmdletBinding()]
param([string]$AppFolder, [switch]$NonInteractive)
$ErrorActionPreference = 'Stop'
$code = 0
try {
    $expected = '8f8918897c5003f38d1a926a785c2cbc5d2240e25a5736909771c0fe4bd583fc'
    $folders = @()
    if ($AppFolder) { $folders += [IO.Path]::GetFullPath($AppFolder) }
    else {
        $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
        $folders += @(Get-CimInstance Win32_Process -Filter "Name='K99-V3-Verification.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.SessionId -eq $session -and $_.ExecutablePath } |
            ForEach-Object { [IO.Path]::GetDirectoryName($_.ExecutablePath) })
        $folders += $PSScriptRoot
        $folders += @(Get-Process -Name 'K99-V3-Verification' -ErrorAction SilentlyContinue |
            Where-Object { $_.SessionId -eq $session } |
            ForEach-Object { try { if($_.Path){[IO.Path]::GetDirectoryName($_.Path)} } catch {} })
    }
    $targets = @($folders | Sort-Object -Unique | Where-Object {
        $exe = Join-Path $_ 'K99-V3-Verification.exe'
        (Test-Path -LiteralPath $exe -PathType Leaf) -and (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant() -eq $expected
    })
    if ($targets.Count -ne 1) { throw '실행 중인 기존 v3.0.1 폴더를 하나로 확인하지 못했습니다. 기존 프로그램을 실행한 상태에서 다시 누르거나 이 도우미를 기존 v3.0.1 폴더에 두고 실행해 주세요.' }
    $config = Join-Path $targets[0] 'K99-업데이트-연결.json'
    $url = 'https://github.com/jjy1004/K99-Windows-V3/releases/latest'
    $value=[pscustomobject]@{feedUrl=$url}
    if (Test-Path -LiteralPath $config) {
        if ((Get-Item -LiteralPath $config).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw '연결 파일이 바로가기 경로여서 안전을 위해 중단했습니다.' }
        if ((Get-Item -LiteralPath $config).Length -gt 8192) { throw '기존 연결 파일 크기를 확인해 주세요.' }
        $old = Get-Content -LiteralPath $config -Raw -Encoding UTF8 | ConvertFrom-Json
        if($old -isnot [pscustomobject]){throw '연결 파일의 형식을 확인하지 못해 원본을 변경하지 않았습니다.'}
        if ($old.feedUrl -and $old.feedUrl -ne $url) { throw '별도로 지정한 업데이트 주소가 있어 덮어쓰지 않았습니다. 매장 담당자에게 연결 주소를 확인해 주세요.' }
        $old|Add-Member -NotePropertyName feedUrl -NotePropertyValue $url -Force
        $value=$old
    }
    $temp = Join-Path $targets[0] ('.k99-update-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllText($temp, ($value | ConvertTo-Json -Depth 100 -WarningAction Stop), (New-Object Text.UTF8Encoding($false)))
        if (Test-Path -LiteralPath $config) {
            $backup=$config+'.before-repair-'+[Guid]::NewGuid().ToString('N')+'.bak'
            [IO.File]::Replace($temp, $config, $backup)
        }
        else { [IO.File]::Move($temp, $config) }
    } finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp } }
    if ((Get-Content -LiteralPath $config -Raw -Encoding UTF8 | ConvertFrom-Json).feedUrl -ne $url) { throw '연결 파일 저장을 확인하지 못했습니다.' }
    $message = "v3.0.1 업데이트 연결을 복구했습니다.`n기존 프로그램에서 오른쪽 위 업데이트 버튼을 눌러 주세요.`nDB·사진·실행 파일은 변경하지 않았습니다."
} catch {
    $code = 1
    $message = if($_.Exception.Message -match '^[가-힣]'){$_.Exception.Message}else{'업데이트 연결 파일을 보완하지 못했습니다. 기존 프로그램 폴더의 쓰기 권한을 확인해 주세요. DB·사진·실행 파일은 변경하지 않았습니다.'}
    if($env:GITHUB_ACTIONS -eq 'true'){Write-Host $_.Exception.Message}
}
Write-Host $message
if (-not $NonInteractive) { Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show($message,'K99 업데이트 연결 안내') }
exit $code

# 배포 시 UTF-8 BOM으로 저장한다. Windows PowerShell 5.1 이상에서 한글을 보존한다.
[CmdletBinding()]
param(
    [string]$ExecutablePath,
    [int[]]$CandidatePorts = @(47993, 5000, 3000, 8080),
    [int]$WaitSeconds = 30
)
$ErrorActionPreference = 'Stop'

function Test-K99ServerPort {
    param([int]$Port)
    foreach ($endpoint in @("/api/k99/setup-wizard/state", "/__k99_validation/health")) {
        try {
            $req = [System.Net.WebRequest]::Create("http://127.0.0.1:$Port$endpoint")
            $req.Method = "GET"
            $req.Timeout = 800
            $res = $req.GetResponse()
            $code = [int]$res.StatusCode
            $res.Close()
            if ($code -ge 200 -and $code -lt 500) { return $true }
        } catch {
            # 포트가 닫혀 있거나 응답 불가
        }
    }
    return $false
}

function Find-ActiveK99Port {
    param([int[]]$Ports)
    foreach ($p in $Ports) {
        if (Test-K99ServerPort -Port $p) { return $p }
    }
    return $null
}

function Open-DefaultBrowserWizard {
    param([int]$Port)
    $url = "http://localhost:$Port/setup-wizard"
    Start-Process -FilePath $url | Out-Null
}

try {
    # 1) 이미 K99 스마트 접수 V3 로컬 서버가 켜져 있으면 활성 포트를 자동 찾아 기본 브라우저로 /setup-wizard 즉시 실행
    $activePort = Find-ActiveK99Port -Ports $CandidatePorts
    if ($activePort) {
        Open-DefaultBrowserWizard -Port $activePort
        exit 0
    }

    # 2) 서버가 꺼져 있으면 같은 폴더 또는 고정 설치 경로에서 K99-V3-Verification.exe를 찾아 자동 시작
    $candidates = New-Object System.Collections.Generic.List[string]
    if ($ExecutablePath) { $candidates.Add([IO.Path]::GetFullPath($ExecutablePath)) }
    if ($PSScriptRoot) { $candidates.Add((Join-Path $PSScriptRoot 'K99-V3-Verification.exe')) }
    if ($env:LOCALAPPDATA) {
        $candidates.Add((Join-Path $env:LOCALAPPDATA 'K99-Smart-Reception-V3\program\K99-V3-Verification.exe'))
    }
    $exe = $null
    foreach ($c in $candidates) {
        if ($c -and (Test-Path -LiteralPath $c -PathType Leaf)) {
            $exe = $c
            break
        }
    }
    if (-not $exe) {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(
            "K99 스마트 접수 V3 실행 파일(K99-V3-Verification.exe)을 찾지 못했습니다.`r`nZIP 파일 전체를 같은 폴더에 압축 해제한 뒤 다시 실행해 주세요.",
            "세탁박사 설치도우미",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Warning
        ) | Out-Null
        exit 1
    }

    # --k99-setup-wizard 인자로 V3 서버를 먼저 실행 (서버 준비 후 브라우저 열기)
    Start-Process -FilePath $exe -ArgumentList '--k99-setup-wizard' -WorkingDirectory ([IO.Path]::GetDirectoryName($exe)) | Out-Null

    $deadline = (Get-Date).AddSeconds($WaitSeconds)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 500
        $readyPort = Find-ActiveK99Port -Ports $CandidatePorts
        if ($readyPort) {
            Open-DefaultBrowserWizard -Port $readyPort
            exit 0
        }
    }

    # 대기 시간 초과 시에도 기본 고정 주소(47993)로 안내 시도
    Open-DefaultBrowserWizard -Port 47993
    exit 0
} catch {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(
            "세탁박사 설치도우미를 여는 중 문제가 발생했습니다.`r`n$($_.Exception.Message)",
            "세탁박사 설치도우미",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        ) | Out-Null
    } catch {}
    exit 1
}

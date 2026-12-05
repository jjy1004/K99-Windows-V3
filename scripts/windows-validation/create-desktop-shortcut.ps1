# 배포 시 UTF-8 BOM으로 저장한다. Windows PowerShell 5에서도 한글을 보존한다.
[CmdletBinding()]
param([switch]$NonInteractive)
$ErrorActionPreference = 'Stop'
$result = 0
try {
    # 현재 스크립트가 있는 폴더의 실행 파일만 연결한다. URL이나 작업 DB를 대상으로 하지 않는다.
    $folder = [IO.Path]::GetFullPath($PSScriptRoot)
    $target = Join-Path $folder 'K99-V3-Verification.exe'
    $icon = Join-Path $folder '세탁박사.ico'
    if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw '같은 폴더의 K99-V3-Verification.exe를 찾지 못했습니다. ZIP 전체를 먼저 압축 해제하세요.' }
    if (-not (Test-Path -LiteralPath $icon -PathType Leaf)) { throw '같은 폴더의 세탁박사.ico를 찾지 못했습니다. ZIP 전체를 다시 확인하세요.' }
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    if ([string]::IsNullOrWhiteSpace($desktop) -or -not (Test-Path -LiteralPath $desktop -PathType Container)) { throw '현재 사용자의 바탕화면 폴더를 찾지 못했습니다.' }
    $shell = New-Object -ComObject WScript.Shell
    $shortcutPath = $null
    # 다른 버전·매장·프로그램의 기존 바로가기는 절대 덮어쓰지 않는다.
    for ($i = 0; $i -lt 1000; $i++) {
        $name = if ($i -eq 0) { '세탁박사.lnk' } elseif ($i -eq 1) { '세탁박사-검정판.lnk' } else { "세탁박사-검정판-$i.lnk" }
        $candidate = Join-Path $desktop $name
        if (Test-Path -LiteralPath $candidate) {
            if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
            try { $old = $shell.CreateShortcut($candidate) } catch { continue }
            if (-not [string]::Equals($old.TargetPath, $target, [StringComparison]::OrdinalIgnoreCase) -or -not [string]::IsNullOrEmpty($old.Arguments)) { continue }
        }
        $shortcutPath = $candidate
        break
    }
    if (-not $shortcutPath) { throw '기존 바로가기를 보존하기 위한 빈 이름을 찾지 못했습니다.' }
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $target
    $shortcut.Arguments = ''
    $shortcut.WorkingDirectory = $folder
    $shortcut.IconLocation = "$icon,0"
    $shortcut.Description = '세탁박사 스마트 접수 시스템'
    $shortcut.WindowStyle = 1
    $shortcut.Save()
    Write-Host "바탕화면 바로가기를 만들었습니다: $shortcutPath"
    Write-Host "연결된 실행 파일: $target"
    Write-Host '이 실행 폴더를 옮기거나 삭제하면 바로가기도 다시 만들어야 합니다.'
    Write-Host '기존 고객 DB·사진·인증 설정은 변경하지 않았습니다.'
} catch {
    Write-Host ("바로가기를 만들지 못했습니다: " + $_.Exception.Message)
    $result = 1
}
if (-not $NonInteractive) { [void](Read-Host '닫으려면 Enter 키를 누르세요') }
exit $result

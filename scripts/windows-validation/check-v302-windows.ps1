[CmdletBinding()]
param([string]$ReleaseDirectory='generated-artifacts/windows-validation/release')
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true'){throw '이 검사는 격리된 GitHub Windows 실행기에서만 실행합니다.'}
$release=[IO.Path]::GetFullPath($ReleaseDirectory)
$validation=Join-Path $release 'v302-validation'
$testRoot=Join-Path ([IO.Path]::GetTempPath()) ('k99-v302-'+[Guid]::NewGuid().ToString('N'))
$checks=[Collections.Generic.List[string]]::new()
function Verify($value,[string]$message){if(!$value){throw $message};$checks.Add($message);Write-Host ('통과: '+$message)}
try{
    [void](New-Item -ItemType Directory -Path $testRoot)
    foreach($name in @('phone-link.ps1','phone-link-fallback.ps1','iriun.ps1')){
        $script=Join-Path $validation $name
        $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes(
            '$tokens=$null;$errors=$null;[void][Management.Automation.Language.Parser]::ParseFile('''+$script.Replace("'","''")+''',[ref]$tokens,[ref]$errors);if($errors.Count){$errors|Format-List|Out-String|Write-Host;exit 1};exit 0'))
        & powershell.exe -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand $encoded
        Verify ($LASTEXITCODE -eq 0) ('Windows PowerShell 5 문법 확인: '+$name)
    }
    $native=Join-Path $validation 'foreground.cs'
    $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes(
        '$ErrorActionPreference="Stop";Add-Type -TypeDefinition (Get-Content -LiteralPath '''+$native.Replace("'","''")+''' -Raw -Encoding UTF8);exit 0'))
    & powershell.exe -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand $encoded
    Verify ($LASTEXITCODE -eq 0) '실제 문자 전면 활성화 Windows 코드 컴파일'
    $uriFile=Join-Path $testRoot 'uri.txt'
    $mock='function Start-Process{[CmdletBinding()]param([string]$FilePath);[IO.File]::WriteAllText('''+$uriFile.Replace("'","''")+''',$FilePath)};'
    $fallback=Get-Content -LiteralPath (Join-Path $validation 'phone-link-fallback.ps1') -Raw -Encoding UTF8
    $psi=[Diagnostics.ProcessStartInfo]::new('powershell.exe')
    $psi.Arguments='-NoProfile -STA -NonInteractive -WindowStyle Hidden -EncodedCommand '+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($mock+$fallback))
    $psi.UseShellExecute=$false;$psi.CreateNoWindow=$true
    $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
    $psi.StandardInputEncoding=[Text.UTF8Encoding]::new($false);$psi.StandardOutputEncoding=[Text.UTF8Encoding]::new($false)
    $child=[Diagnostics.Process]::Start($psi)
    $output=$child.StandardOutput.ReadToEndAsync();$errorOutput=$child.StandardError.ReadToEndAsync()
    $child.StandardInput.Write('{"recipient":"01000000001","text":"가상 고객님 안내문 전체\n줄바꿈 보존"}');$child.StandardInput.Close()
    if(!$child.WaitForExit(20000)){$child.Kill();throw '가상 문자 파이프 검사 시간 초과'}
    $nativeResult=$output.GetAwaiter().GetResult()|ConvertFrom-Json
    Verify ($child.ExitCode -eq 0 -and $nativeResult.state -eq 'partial' -and !$nativeResult.recipientVerified -and
        (Get-Content -LiteralPath $uriFile -Raw) -eq 'sms:01000000001' -and $nativeResult.message -match '문구|문자') '숨김 PowerShell의 한글 UTF-8 입출력·숫자 문자 주소 요청을 가상 호출로 확인'
    $regression=Get-Content -LiteralPath (Join-Path $validation 'report.json') -Raw -Encoding UTF8|ConvertFrom-Json
    Verify ($regression.passed -and !$regression.realDatabaseAccess -and $regression.storeModuleBlocked) '합성 정산·문자·도움말 검사에서 실제 DB 접근 차단'
    $oldZip=Join-Path $testRoot 'old-v301.zip'
    Invoke-WebRequest -Uri 'https://github.com/jjy1004/K99-Windows-V3/releases/download/v3.0.1/K99-V3-Verification-win-x64-8739df61.zip' -OutFile $oldZip
    Verify ((Get-FileHash -LiteralPath $oldZip -Algorithm SHA256).Hash.ToLowerInvariant() -eq '3ba1ebf8deff288ce7bed8de2a7db13a19cb03bf2f49efeb8eba29d6ea037e49') '공개 v3.0.1 원본 ZIP 해시 일치'
    $old=Join-Path $testRoot '실제 이전 배포 폴더'
    Expand-Archive -LiteralPath $oldZip -DestinationPath $old
    $exe=Join-Path $old 'K99-V3-Verification.exe'
    $hash=(Get-FileHash -LiteralPath $exe).Hash
    $config=Join-Path $old 'K99-업데이트-연결.json'
    Verify ([string]::IsNullOrWhiteSpace((Get-Content -LiteralPath $config -Raw -Encoding UTF8|ConvertFrom-Json).feedUrl)) '기존 배포의 빈 업데이트 주소 문제 재현'
    $repair=Join-Path $testRoot '연결 복구'
    Expand-Archive -LiteralPath (Join-Path $release 'K99-v3.0.1-update-repair.zip') -DestinationPath $repair
    & powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File (Join-Path $repair 'repair-v301-update.ps1') -AppFolder $old -NonInteractive
    Verify ($LASTEXITCODE -eq 0) '실제 v3.0.1 폴더의 업데이트 연결만 복구'
    Verify ((Get-Content -LiteralPath $config -Raw -Encoding UTF8|ConvertFrom-Json).feedUrl -eq 'https://github.com/jjy1004/K99-Windows-V3/releases/latest') '기존 버튼용 GitHub 최신 릴리스 주소 저장'
    $backups=@(Get-ChildItem -LiteralPath $old -Filter 'K99-업데이트-연결.json.before-repair-*.bak')
    Verify ($backups.Count -eq 1 -and [string]::IsNullOrWhiteSpace((Get-Content -LiteralPath $backups[0].FullName -Raw -Encoding UTF8|ConvertFrom-Json).feedUrl)) '기존 업데이트 주소 원본을 별도 파일로 백업'
    Verify ((Get-FileHash -LiteralPath $exe).Hash -eq $hash) '기존 실행 파일 원본 보존'
    $utf8=New-Object Text.UTF8Encoding($false)
    [IO.File]::WriteAllText($config,'{"feedUrl":"https://custom.example.com/latest.json"}',$utf8)
    $customHash=(Get-FileHash -LiteralPath $config).Hash
    & powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File (Join-Path $repair 'repair-v301-update.ps1') -AppFolder $old -NonInteractive
    Verify ($LASTEXITCODE -ne 0 -and (Get-FileHash -LiteralPath $config).Hash -eq $customHash) '별도로 지정한 유효한 업데이트 주소를 덮어쓰지 않음'
    Verify (-not(Get-ChildItem -LiteralPath $testRoot -Recurse -File|Where-Object Extension -in '.db','.sqlite','.sqlite3')) '기존·새 프로그램 DB를 실행하거나 생성하지 않음'
    @{passed=$true;checks=@($checks);realDatabaseAccess=$false;phoneLinkHardwareVerified=$false;iriunHardwareVerified=$false}|
        ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $release 'Windows-v302-check.json') -Encoding utf8
}finally{
    if(Test-Path -LiteralPath $testRoot){Remove-Item -LiteralPath $testRoot -Recurse -Force}
}
# 사용자 지정 주소 보존 검사는 의도적으로 자식 종료 코드 1을 확인한다.
# 모든 검증과 정리가 완료된 경우에만 검사 프로세스를 성공으로 마친다.
exit 0

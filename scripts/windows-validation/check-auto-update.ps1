$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true'){throw '업무 PC에서 실행할 수 없는 격리 Windows 검사입니다.'}
$source=[IO.Path]::GetFullPath('generated-artifacts/windows-validation/release/K99-V3-Verification.exe')
$beforeFixture=$env:K99_AUTO_FIXTURE_ROOT
$beforeDesktop=$env:K99_VERIFY_SHORTCUT_DESKTOP
$beforeLauncher=$env:K99_VERIFY_LAUNCHER_WITHOUT_DB
$checks=[Collections.Generic.List[string]]::new()
function Verify($ok,[string]$message){if(!$ok){throw $message};$checks.Add($message);Write-Host "통과: $message"}
function Json($file,$value){[IO.File]::WriteAllText($file,($value|ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))}
function Wait-Value($action,[int]$count=300){
  for($n=0;$n -lt $count;$n++){try{$value=& $action;if($value){return $value}}catch{};Start-Sleep -Milliseconds 200}
  if($fixture){
    Get-ChildItem -LiteralPath $fixture.root -Recurse -File -Filter 'bootstrap-error.json'|ForEach-Object{Get-Content $_.FullName -Raw|Write-Host}
    Get-ChildItem -LiteralPath $fixture.root -Recurse -File|ForEach-Object{Write-Host $_.FullName.Substring($fixture.root.Length)}
  }
  throw '격리 업데이트 검사 대기 시간이 지났습니다.'
}
function Get-State($url){Invoke-RestMethod -Uri $url -TimeoutSec 2}
function New-Fixture {
  $root=Join-Path ([IO.Path]::GetTempPath()) ('k99-auto-'+[Guid]::NewGuid().ToString('N'))
  [void][IO.Directory]::CreateDirectory($root)
  $root=(& node -e "process.stdout.write(require('node:fs').realpathSync.native(process.argv[1]))" $root)
  $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0);$listener.Start();$port=$listener.LocalEndpoint.Port;$listener.Stop()
  $env:K99_AUTO_FIXTURE_ROOT=$root
  $desktop=Join-Path $root '한글 바탕화면';[void][IO.Directory]::CreateDirectory($desktop);$env:K99_VERIFY_SHORTCUT_DESKTOP=$desktop
  $program=Join-Path $root 'program';[void][IO.Directory]::CreateDirectory($program)
  Json (Join-Path $program 'program-owner.json') @{product='K99-Smart-Reception-Code';format=1}
  $candidate=Join-Path $root 'download.exe';Copy-Item -LiteralPath $source -Destination $candidate
  Json (Join-Path $root 'fixture.marker') @{port=$port;candidate=$candidate}
  $external=Join-Path $root 'external-data';[void][IO.Directory]::CreateDirectory($external)
  [IO.File]::WriteAllBytes((Join-Path $external 'protected.data'),[Text.Encoding]::UTF8.GetBytes('업무 자료 원본 보존 · 합성 표식'))
  $witness=(Get-FileHash -LiteralPath (Join-Path $external 'protected.data')).Hash
  return @{root=$root;program=$program;candidate=$candidate;origin="http://127.0.0.1:$port";witness=$witness}
}
function Stop-Fixture($fixture){
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue|Where-Object{
    $_.ExecutablePath -and $_.ExecutablePath.StartsWith($fixture.root+'\',[StringComparison]::OrdinalIgnoreCase)
  }|ForEach-Object{Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue}
  Remove-Item -LiteralPath $fixture.root -Recurse -Force -ErrorAction SilentlyContinue
}
$fixture=$null
try{
  # 설치 경로와 바로가기만 시험한다. 업무 서버 진입 전 종료하는 전용 실행 경로다.
  $fixture=New-Fixture
  Start-Process -FilePath $fixture.candidate -ArgumentList '--k99-shortcut-only' -WindowStyle Hidden|Out-Null
  $link=Join-Path $env:K99_VERIFY_SHORTCUT_DESKTOP 'K99 스마트 접수 V3.lnk'
  Wait-Value {Test-Path -LiteralPath $link}|Out-Null
  $target=Join-Path $fixture.program 'K99-V3-Verification.exe'
  Verify ((Get-FileHash -LiteralPath $target).Hash -eq (Get-FileHash -LiteralPath $source).Hash) '최초 실행에서 사용자 프로그램 고정 경로에 설치'
  $helperSource=Get-Content -LiteralPath (Join-Path $fixture.program 'create-desktop-shortcut.ps1') -Raw
  $nativeMatch=[regex]::Match($helperSource,"(?s)\`$nativeSource = @'\r?\n(.*?)\r?\n'@")
  Verify $nativeMatch.Success '실제 설치된 Windows 기본 바로가기 API 확인'
  Add-Type -TypeDefinition $nativeMatch.Groups[1].Value
  $shell=New-Object K99Shortcut.Factory
  $shortcut=Wait-Value {$s=$shell.CreateShortcut($link);if($s.TargetPath -and $s.WorkingDirectory){$s}}
  if($shortcut.TargetPath -ne $target -or $shortcut.WorkingDirectory -ne $fixture.program){
    Write-Host ('연결 대상: '+$shortcut.TargetPath+' / 예상: '+$target)
    Write-Host ('시작 위치: '+$shortcut.WorkingDirectory+' / 예상: '+$fixture.program)
  }
  Verify ($shortcut.TargetPath -eq $target -and $shortcut.WorkingDirectory -eq $fixture.program) '고정 실행 파일과 작업 폴더의 바탕화면 바로가기'
  Verify ($shortcut.IconLocation -like '*세탁박사.ico*') '세탁박사 옷걸이 아이콘 자동 연결'
  $env:K99_VERIFY_LAUNCHER_WITHOUT_DB='1'
  Start-Process -FilePath $link -WindowStyle Hidden|Out-Null
  $launched=Wait-Value {$file=Join-Path $fixture.program 'launcher-check.json';if(Test-Path -LiteralPath $file){Get-Content $file -Raw|ConvertFrom-Json}}
  Verify ($launched.executable -eq $target -and $launched.databaseOpened -eq $false) '바탕화면 바로가기로 실제 고정 실행 파일 진입 (업무 DB 없음)'
  $env:K99_VERIFY_LAUNCHER_WITHOUT_DB=$beforeLauncher
  Verify ((Get-ChildItem $fixture.root -Recurse -File -Filter '*.sqlite').Count -eq 0) '최초 설치·바로가기 검사에서 업무 DB 미생성'
  Stop-Fixture $fixture;$fixture=$null
  foreach($mode in @('success','corrupt','busy','rollback')){
    $fixture=New-Fixture
    $config=Get-Content (Join-Path $fixture.root 'fixture.marker') -Raw|ConvertFrom-Json
    $config|Add-Member -NotePropertyName corrupt -NotePropertyValue ($mode -eq 'corrupt')
    $config|Add-Member -NotePropertyName failNew -NotePropertyValue ($mode -eq 'rollback')
    Json (Join-Path $fixture.root 'fixture.marker') $config
    $target=Join-Path $fixture.program 'K99-V3-Verification.exe'
    Copy-Item -LiteralPath $source -Destination $target
    $stream=[IO.File]::Open($target,[IO.FileMode]::Append);try{$bytes=[Text.Encoding]::ASCII.GetBytes('K99-SYNTHETIC-PREVIOUS');$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
    $oldHash=(Get-FileHash -LiteralPath $target).Hash
    Start-Process -FilePath $target -ArgumentList '--k99-fixture-server',"`"$($fixture.root)`"",'previous' -WindowStyle Hidden|Out-Null
    $old=Wait-Value {Get-State ($fixture.origin+'/__k99_validation/health')}
    Verify ($old.sourceCommit -eq ('0'*40)) "합성 이전 버전 시작 · $mode"
    $hold=$null
    if($mode -eq 'busy'){
      $hold=[Net.Sockets.TcpClient]::new('127.0.0.1',$config.port)
      $request=[Text.Encoding]::ASCII.GetBytes("POST /fixture/hold HTTP/1.1`r`nHost: 127.0.0.1:$($config.port)`r`nContent-Length: 0`r`n`r`n")
      $hold.GetStream().Write($request,0,$request.Length);Start-Sleep -Milliseconds 200
    }
    Invoke-RestMethod -Uri ($fixture.origin+'/fixture/start') -Method Post -TimeoutSec 5|Out-Null
    $next=Wait-Value {$s=Get-State ($fixture.origin+'/fixture/status');if($s.state -in @('handoff','error')){$s}}
    if($mode -eq 'corrupt'){
      Verify ($next.state -eq 'error') '변조된 다운로드 해시 불일치 시 실행·교체 차단'
      Verify ((Get-FileHash -LiteralPath $target).Hash -eq $oldHash) '변조 파일 거절 후 이전 실행 파일 유지'
    }else{
      Verify ($next.state -eq 'handoff' -and $next.downloadedBytes -eq $next.totalBytes) "실제 GUI 실행 파일 전체 다운로드·무결성 검증 · $mode"
      $ui=[Uri]$next.handoffUrl
      $response=Invoke-WebRequest -Uri $ui.AbsoluteUri -TimeoutSec 5
      Verify ($response.Content -like '*새 버전을 적용하고*' -and $response.Content -like '*기존 고객·접수·정액권·사진 데이터*') "큰 한글 적용 안내와 데이터 보호 문구 · $mode"
      Invoke-WebRequest -Uri ($ui.AbsoluteUri+'/go') -Method Post -TimeoutSec 5|Out-Null
      $result=Wait-Value {$s=Get-State ($ui.AbsoluteUri+'/status');if($s.state -in @('complete','error')){$s}} 500
      if($mode -eq 'success'){
        Verify ($result.state -eq 'complete') '안전 종료→자동 교체→재실행→완료 왕복'
        $new=Get-State ($fixture.origin+'/__k99_validation/health')
        Verify ($new.pid -ne $old.pid -and $new.sourceCommit -ne $old.sourceCommit) '새 프로세스와 새 버전으로 재실행 확인'
        Verify ((Get-FileHash -LiteralPath $target).Hash -eq (Get-FileHash -LiteralPath $source).Hash) '고정 실행 경로를 그대로 유지하며 새 파일로 교체'
      }else{
        Verify ($result.state -eq 'error') "위험 조건에서 완료로 오표시하지 않음 · $mode"
        Verify ((Get-FileHash -LiteralPath $target).Hash -eq $oldHash) "이전 실행 파일 보존·복구 · $mode"
        $again=Wait-Value {Get-State ($fixture.origin+'/__k99_validation/health')}
        Verify ($again.sourceCommit -eq $old.sourceCommit) "이전 버전 계속 실행·자동 복구 · $mode"
        if($hold){$hold.Dispose()}
      }
    }
    Verify ((Get-FileHash -LiteralPath (Join-Path $fixture.root 'external-data/protected.data')).Hash -eq $fixture.witness) "외부 업무 자료 합성 표식 바이트 보존 · $mode"
    Verify ((Get-ChildItem $fixture.root -Recurse -File -Filter '*.sqlite').Count -eq 0) "업무 DB 생성·접속 없는 전체 검사 · $mode"
    Stop-Fixture $fixture;$fixture=$null
  }
  @{passed=$true;checks=@($checks);realDatabaseAccess=$false;syntheticPreviousVersion=$true;automaticReplacementVerified=$true;rollbackVerified=$true}|
    ConvertTo-Json -Depth 5|Set-Content 'generated-artifacts/windows-validation/release/Windows-auto-update-check.json' -Encoding utf8
}finally{
  if($fixture){Stop-Fixture $fixture}
  $env:K99_AUTO_FIXTURE_ROOT=$beforeFixture;$env:K99_VERIFY_SHORTCUT_DESKTOP=$beforeDesktop
  $env:K99_VERIFY_LAUNCHER_WITHOUT_DB=$beforeLauncher
}
exit 0

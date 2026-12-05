import { MESSAGE_FOREGROUND_CS } from "./k99-message-foreground-script";

/** 사용자 클릭 후 대화창을 준비할 뿐, 전송 버튼을 찾거나 누르는 경로는 없다.
 * 입력은 표준입력 JSON이며 PowerShell 코드/명령행에 고객 정보를 삽입하지 않는다. */
export const PHONE_LINK_SCRIPT = String.raw`
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$p = [Console]::In.ReadToEnd() | ConvertFrom-Json
$recipientOK = $false; $textOK = $false; $imageOK = $false
function Result($state,$message) {
  try { if($p.text){[Windows.Forms.Clipboard]::SetText([string]$p.text)} } catch {}
  @{state=$state;message=$message;recipientVerified=$script:recipientOK;textVerified=$script:textOK;attachmentVerified=$script:imageOK} | ConvertTo-Json -Compress
}
try {
  if ([Diagnostics.Process]::GetCurrentProcess().SessionId -eq 0) {
    Result "failed" "Windows에 로그인한 사용자 화면에서 로컬 앱을 실행해 주세요."; exit
  }
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName System.Windows.Forms
  if($p.text){[Windows.Forms.Clipboard]::SetText([string]$p.text)}
  Add-Type @"
using System;
using System.Runtime.InteropServices;
${MESSAGE_FOREGROUND_CS}
public class K99Window {
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
  $app = Get-StartApps | Where-Object { $_.AppID -like "Microsoft.YourPhone_*!*" } | Select-Object -First 1
  if (!$app) { Result "not-installed" "휴대폰과 연결이 설치되어 있지 않습니다. 매장 전용 휴대폰 안내에서 먼저 연결해 주세요."; exit }
  Start-Process explorer.exe -ArgumentList ("shell:AppsFolder\" + $app.AppID) | Out-Null
  function Window {
    $session=[Diagnostics.Process]::GetCurrentProcess().SessionId
    $ids = @(Get-Process PhoneExperienceHost,YourPhone -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session} | ForEach-Object {$_.Id})
    $all = [Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
    $hidden=$null
    foreach ($candidate in $all) {
      if (($ids -contains $candidate.Current.ProcessId) -and $candidate.Current.NativeWindowHandle) {
        if (!$candidate.Current.IsOffscreen) { return $candidate }
        if (!$hidden) {$hidden=$candidate}
      }
    }
    return $hidden
  }
  $w = $null
  for ($j=0;$j -lt 50 -and !$w;$j++) { Start-Sleep -Milliseconds 200; $w=Window }
  if (!$w) { Result "failed" "휴대폰과 연결 창을 찾지 못했습니다. 휴대폰 연결·메시지 권한을 확인해 주세요."; exit }
  function Foreground {
    for($attempt=0;$attempt -lt 3;$attempt++){
      if([K99MessageForeground]::Activate([IntPtr]$script:w.Current.NativeWindowHandle)){return $true}
      Start-Sleep -Milliseconds 200
    }
    return $false
  }
  if (!(Foreground)) { Result "partial" "휴대폰과 연결을 열었지만 앞창 표시를 확인하지 못해 번호·본문을 입력하지 않았습니다. Windows 실행 권한과 작업표시줄을 확인해 주세요."; exit }
  function Elements { return $script:w.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition) }
  function Find($name,$type) {
    foreach ($e in (Elements)) {
      if ($e.Current.Name -match $name -and $e.Current.IsEnabled -and !$e.Current.IsOffscreen -and (!$type -or $e.Current.ControlType -eq $type)) { return $e }
    }
    return $null
  }
  function Invoke($e) {
    if (!$e) { throw "control-unavailable" }
    $pat=$null
    if ($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pat)) { $pat.Invoke(); return }
    if ($e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pat)) { $pat.Select(); return }
    throw "invoke-unavailable"
  }
  function Value($e) {
    $pat=$null
    if ($e.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pat)) { return $pat.Current.Value }
    if ($e.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern,[ref]$pat)) { return $pat.DocumentRange.GetText(-1) }
    return ""
  }
  function SetValue($e,$value) {
    $pat=$null
    if ($e.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pat)) { $pat.SetValue($value); return }
    # ValuePattern 미지원 RichEdit은 대상 프로세스와 포커스를 검증한 뒤 붙여넣기만 한다.
    $e.SetFocus(); Start-Sleep -Milliseconds 150
    [uint32]$front=0
    [K99Window]::GetWindowThreadProcessId([K99Window]::GetForegroundWindow(),[ref]$front) | Out-Null
    if ($front -ne $script:w.Current.ProcessId -or ![Windows.Automation.AutomationElement]::FocusedElement.Equals($e)) { throw "focus-changed" }
    [Windows.Forms.Clipboard]::SetText($value)
    [Windows.Forms.SendKeys]::SendWait("^v")
  }
  function Phone($v) {
    $n=$v -replace "\D",""
    if($n.StartsWith("0082")){$n="0"+$n.Substring(4)}
    elseif ($n.StartsWith("82") -and $n.Length -ge 11) {$n="0"+$n.Substring(2)}
    return $n
  }
  $target=Phone $p.recipient
  function MatchesPhone($e) {
    foreach($value in @($e.Current.Name,$e.Current.HelpText)){
      if((Phone $value) -eq $script:target){return $true}
    }
    return $false
  }
  function IsListEntry($e) {
    $walker=[Windows.Automation.TreeWalker]::ControlViewWalker
    for($node=$e;$node -and !$node.Equals($script:w);$node=$walker.GetParent($node)){
      if($node.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem -or $node.Current.ControlType -eq [Windows.Automation.ControlType]::TreeItem){return $true}
    }
    return $false
  }
  # 정확한 번호가 표시된 저장 대화부터 찾는다. 이름만 같은 대화는 선택하지 않는다.
  $messages=Find "^(메시지|Messages)$" $null
  if ($messages) { Invoke $messages; Start-Sleep -Milliseconds 350 }
  $existing=$null
  foreach($e in (Elements)){
    if($e.Current.IsEnabled -and !$e.Current.IsOffscreen -and (MatchesPhone $e) -and
      ($e.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem -or $e.Current.ControlType -eq [Windows.Automation.ControlType]::TreeItem)){
      $pat=$null
      if($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pat) -or $e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pat)){$existing=$e;break}
    }
  }
  $to=$null
  if($existing){Invoke $existing;Start-Sleep -Milliseconds 400}
  else {
  $new=Find "^(새 메시지|새 대화|New message|New conversation)$" $null
  Invoke $new
  Start-Sleep -Milliseconds 400
  $to=Find "(받는 사람|받는사람|이름 또는|번호 또는|^To$|name or number|name or phone)" ([Windows.Automation.ControlType]::Edit)
  if (!$to) { Result "failed" "이 버전의 받는 사람 입력칸을 확인할 수 없습니다. 앱은 열렸지만 자동 입력하지 않았습니다."; exit }
  SetValue $to $p.recipient
  Start-Sleep -Milliseconds 650
  if ((Phone (Value $to)) -ne $target) { throw "recipient-readback" }
  # 정확한 전화번호가 있는 선택지만 허용한다. 첫 번째 자동완성을 임의 선택하지 않는다.
  $choice=$null
  foreach ($e in (Elements)) {
    if (!$e.Current.IsOffscreen -and (MatchesPhone $e) -and !$e.Equals($to)) {
      $pat=$null
      if ($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pat) -or $e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pat)) {$choice=$e;break}
    }
  }
  if (!$choice) { Result "partial" "번호는 입력했지만 정확한 수신자 선택을 검증하지 못했습니다. 받는 사람을 직접 확인해 주세요. 본문과 이미지는 입력하지 않았습니다."; exit }
  Invoke $choice
  Start-Sleep -Milliseconds 400
  }
  $found=$false
  foreach ($e in (Elements)) {
    if (!$e.Equals($to) -and !$e.Current.IsOffscreen -and !(IsListEntry $e) -and (MatchesPhone $e)) {$found=$true;break}
  }
  if (!$found) { Result "partial" "선택한 대화의 전화번호를 다시 확인하지 못했습니다. 잘못된 고객에게 입력하지 않도록 중단했습니다."; exit }
  $script:recipientOK=$true
  $body=Find "(메시지 입력|메시지 작성|^메시지$|Type a message|Message input|^Text message$)" ([Windows.Automation.ControlType]::Edit)
  if (!$body -or $body.Equals($to)) { Result "partial" "수신자는 확인했지만 이 버전의 메시지 입력칸을 확인하지 못했습니다. 문구를 직접 붙여넣어 주세요."; exit }
  $current=((Value $body) -replace "\r","")
  $expected=($p.text -replace "\r","")
  if ($current.Trim() -and $current.TrimEnd() -ne $expected.TrimEnd()) { Result "partial" "기존 작성 중인 메시지를 보호하기 위해 중단했습니다. 대화창의 기존 초안을 먼저 확인해 주세요. 새 안내 문구는 복사해 두었습니다."; exit }
  if(!$current.Trim()){SetValue $body $p.text}
  Start-Sleep -Milliseconds 300
  if (((Value $body) -replace "\r","").TrimEnd() -ne ($p.text -replace "\r","").TrimEnd()) { Result "partial" "본문 입력 결과를 검증하지 못했습니다. 대화창을 직접 확인해 주세요."; exit }
  $script:textOK=$true
  if ($p.imagePath) {
    $attach=Find "(사진 추가|이미지 추가|그림 삽입|사진 삽입|Add photo|Add picture|Insert picture|Insert image|^이미지$|^Image$)" $null
    if (!$attach) { Result "partial" "번호와 본문은 확인했습니다. 이 버전의 이미지 첨부 버튼을 찾지 못해 이미지는 직접 첨부해야 합니다."; exit }
    Invoke $attach
    Start-Sleep -Milliseconds 500
    $dialog=$null
    $windows=[Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
    foreach ($d in $windows) {
      if ($d.Current.Name -match "^(열기|Open)$" -and $d.Current.ProcessId -eq $w.Current.ProcessId) {$dialog=$d;break}
    }
    if (!$dialog) { Result "partial" "이미지 파일 선택 창을 안전하게 확인하지 못했습니다. 첨부를 직접 확인해 주세요."; exit }
    $edits=$dialog.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    $file=$null;$open=$null
    foreach ($e in $edits) {
      if ($e.Current.ControlType -eq [Windows.Automation.ControlType]::Edit -and $e.Current.Name -match "^(파일 이름|File name)") {$file=$e}
      if ($e.Current.ControlType -eq [Windows.Automation.ControlType]::Button -and $e.Current.Name -match "^(열기|열기\(O\)|Open|Open\(O\))$") {$open=$e}
    }
    if (!$file -or !$open) { throw "attachment-controls" }
    SetValue $file $p.imagePath
    Invoke $open
    Start-Sleep -Milliseconds 650
    $base=[IO.Path]::GetFileName($p.imagePath)
    foreach ($e in (Elements)) { if (!$e.Current.IsOffscreen -and $e.Current.Name.Contains($base)) {$script:imageOK=$true;break} }
    if (!$script:imageOK) { Result "partial" "번호·본문은 입력했습니다. 이미지 첨부 결과는 확인할 수 없어 완료로 표시하지 않습니다. 전송 전 첨부를 확인해 주세요."; exit }
  } else { $script:imageOK=$true }
  if (!(Foreground)) { Result "partial" "수신 번호·본문과 요청한 첨부는 확인했지만 같은 창의 앞창 유지를 확인하지 못했습니다. 작업표시줄에서 휴대폰과 연결을 눌러 직접 확인해 주세요. 아직 발송하지 않았습니다."; exit }
  Result "prepared" "수신 번호·본문과 요청한 첨부를 확인하고 같은 창이 맨 앞에 유지되는지 재확인했습니다. 아직 발송하지 않았습니다. 대화창에서 직접 확인 후 전송해 주세요."
} catch {
  Result "partial" "이 Windows·휴대폰과 연결 버전에서 자동 입력을 끝내지 못했습니다. 열린 창을 확인해 주세요. 자동 전송은 하지 않았습니다."
}
`;

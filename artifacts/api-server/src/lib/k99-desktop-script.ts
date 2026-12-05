import { MESSAGE_FOREGROUND_CS } from "./k99-message-foreground-script";

// GUI 실행에서는 콘솔 코드 페이지 설정에 의존하지 않고 파이프를 UTF-8로 직접 읽고 쓴다.
const DESKTOP_UTF8_IO = String.raw`
$reader=[IO.StreamReader]::new([Console]::OpenStandardInput(),[Text.UTF8Encoding]::new($false))
$p=$reader.ReadToEnd()|ConvertFrom-Json
$reader.Dispose()
function OutputResult($value) {
  $writer=[IO.StreamWriter]::new([Console]::OpenStandardOutput(),[Text.UTF8Encoding]::new($false))
  $writer.WriteLine(($value|ConvertTo-Json -Compress -Depth 6))
  $writer.Flush()
}
`;
/** 사용자 클릭 후 대화창을 준비할 뿐, 전송 버튼을 찾거나 누르는 경로는 없다.
 * 입력은 표준입력 JSON이며 PowerShell 코드/명령행에 고객 정보를 삽입하지 않는다. */
export const PHONE_LINK_SCRIPT = String.raw`
$ErrorActionPreference = "Stop"
${DESKTOP_UTF8_IO}
$recipientOK = $false; $textOK = $false; $imageOK = $false
function Phone($v) {
  $n=[string]$v -replace "\D",""
  if($n.StartsWith("0082")){$n="0"+$n.Substring(4)}
  elseif($n.StartsWith("82") -and $n.Length -ge 11){$n="0"+$n.Substring(2)}
  return $n
}
$target=Phone $p.recipient
function CopyText {
  for($copyTry=0;$copyTry -lt 5;$copyTry++){
    try{if($p.text){[Windows.Forms.Clipboard]::SetText([string]$p.text)};return}catch{Start-Sleep -Milliseconds 120}
  }
}
function Result($state,$message) {
  try { CopyText } catch {}
  OutputResult @{state=$state;message=$message;recipientVerified=$script:recipientOK;textVerified=$script:textOK;attachmentVerified=$script:imageOK}
}
try {
  if ([Diagnostics.Process]::GetCurrentProcess().SessionId -eq 0) {
    Result "failed" "Windows에 로그인한 사용자 화면에서 로컬 앱을 실행해 주세요."; exit
  }
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName System.Windows.Forms
  CopyText
  # 본문은 주소에 넣지 않는다. 전화번호만으로 대화를 요청한 뒤 해당 앱 안에서만 입력한다.
  try { Start-Process -FilePath ("sms:" + $target) -ErrorAction Stop | Out-Null } catch {}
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
  $app = Get-StartApps -ErrorAction SilentlyContinue | Where-Object { $_.AppID -like "Microsoft.YourPhone_*!*" } | Select-Object -First 1
  if ($app) { Start-Process explorer.exe -ArgumentList ("shell:AppsFolder\" + $app.AppID) | Out-Null }
  function Window {
    $session=[Diagnostics.Process]::GetCurrentProcess().SessionId
    $ids = @(Get-Process PhoneExperienceHost,YourPhone -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session} | ForEach-Object {$_.Id})
    $frameIds = @(Get-Process ApplicationFrameHost -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session} | ForEach-Object Id)
    $all = [Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
    $hidden=$null
    foreach ($candidate in $all) {
      $belongs = $ids -contains $candidate.Current.ProcessId
      if(!$belongs -and $candidate.Current.ProcessId -in $frameIds){
        foreach($id in $ids){
          $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$id)
          if($candidate.FindFirst([Windows.Automation.TreeScope]::Descendants,$condition)){$belongs=$true;break}
        }
      }
      if ($belongs -and $candidate.Current.NativeWindowHandle) {
        if (!$candidate.Current.IsOffscreen) { return $candidate }
        if (!$hidden) {$hidden=$candidate}
      }
    }
    return $hidden
  }
  $w = $null
  for ($j=0;$j -lt 50 -and !$w;$j++) { Start-Sleep -Milliseconds 200; $w=Window }
  if (!$w) { Result "partial" "문구를 복사하고 문자 대화 열기를 요청했습니다. 휴대폰과 연결 창이 보이지 않으면 휴대폰 연결·메시지 권한을 확인해 주세요. 발송하지 않았습니다."; exit }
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
  function FindAction($name) {
    foreach($e in (Elements)){
      if($e.Current.Name -match $name -and $e.Current.IsEnabled -and !$e.Current.IsOffscreen){
        $pattern=$null
        if($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern) -or $e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)){return $e}
      }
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
  function MatchesPhone($e) {
    foreach($value in @($e.Current.Name,$e.Current.HelpText,(Value $e))){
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
  function IsRecipientHeader($e) {
    return !$e.Current.IsOffscreen -and !(IsListEntry $e) -and
      $e.Current.ControlType -notin @([Windows.Automation.ControlType]::Edit,[Windows.Automation.ControlType]::Document,[Windows.Automation.ControlType]::ComboBox)
  }
  function RecipientStillMatches {
    foreach($e in (Elements)){if((IsRecipientHeader $e) -and (MatchesPhone $e)){return $true}}
    return $false
  }
  # 정확한 번호가 표시된 저장 대화부터 찾는다. 이름만 같은 대화는 선택하지 않는다.
  $messages=FindAction "^(메시지|Messages)(\s|$)"
  if ($messages) { Invoke $messages; Start-Sleep -Milliseconds 800 }
  # 문자 주소로 이미 정확한 대화가 열린 경우 새 대화로 다시 나가지 않는다.
  $uriConversation=$false
  foreach($e in (Elements)){
    if((IsRecipientHeader $e) -and (MatchesPhone $e)){$uriConversation=$true;break}
  }
  $existing=$null
  foreach($e in (Elements)){
    if($e.Current.IsEnabled -and !$e.Current.IsOffscreen -and (MatchesPhone $e) -and
      ($e.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem -or $e.Current.ControlType -eq [Windows.Automation.ControlType]::TreeItem)){
      $pat=$null
      if($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pat) -or $e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pat)){$existing=$e;break}
    }
  }
  $to=$null
  if($uriConversation){Start-Sleep -Milliseconds 500}
  elseif($existing){Invoke $existing;Start-Sleep -Milliseconds 700}
  else {
  $new=FindAction "(새 메시지|새 대화|메시지 작성|New message|New conversation)"
  if(!$new){Result "partial" "문자 창을 열고 문구를 복사했습니다. 새 메시지 버튼을 확인하지 못해 임의의 대화에 입력하지 않았습니다.";exit}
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
    if (!$e.Equals($to) -and (IsRecipientHeader $e) -and (MatchesPhone $e)) {$found=$true;break}
  }
  if (!$found) { Result "partial" "선택한 대화의 전화번호를 다시 확인하지 못했습니다. 잘못된 고객에게 입력하지 않도록 중단했습니다."; exit }
  $script:recipientOK=$true
  $body=$null
  for($bodyTry=0;$bodyTry -lt 20 -and !$body;$bodyTry++){
    foreach($e in (Elements)){
      if(!$e.Current.IsEnabled -or $e.Current.IsOffscreen -or $e.Equals($to)){continue}
      $control=$e.Current.ControlType
      if(($control -eq [Windows.Automation.ControlType]::Edit -or $control -eq [Windows.Automation.ControlType]::Document) -and
        ($e.Current.Name -match "(메시지 입력|메시지 작성|문자 메시지|^메시지$|Type a message|Type your message|Enter.*message|Message input|^Text message$)" -or
        $e.Current.AutomationId -match "(message.*(input|text|edit|compose)|(input|compose).*message)")){
        $body=$e;break
      }
    }
    if(!$body){Start-Sleep -Milliseconds 250}
  }
  if (!$body -or $body.Equals($to)) { Result "partial" "수신자는 확인했지만 이 버전의 메시지 입력칸을 확인하지 못했습니다. 문구를 직접 붙여넣어 주세요."; exit }
  if(!(RecipientStillMatches)){Result "partial" "대기 중 고객 대화가 바뀌어 입력하지 않았습니다. 고객 번호를 확인해 주세요. 새 문구는 복사해 두었습니다.";exit}
  $current=((Value $body) -replace "\r","")
  $expected=($p.text -replace "\r","")
  if ($current.Trim() -and $current.TrimEnd() -ne $expected.TrimEnd()) { Result "partial" "기존 작성 중인 메시지를 보호하기 위해 중단했습니다. 대화창의 기존 초안을 먼저 확인해 주세요. 새 안내 문구는 복사해 두었습니다."; exit }
  if(!$current.Trim()){SetValue $body $p.text}
  Start-Sleep -Milliseconds 300
  if (((Value $body) -replace "\r","").TrimEnd() -ne ($p.text -replace "\r","").TrimEnd()) { Result "partial" "본문 입력 결과를 검증하지 못했습니다. 대화창을 직접 확인해 주세요."; exit }
  if(!(RecipientStillMatches)){Result "partial" "고객 대화가 바뀌어 작성 완료로 처리하지 않았습니다. 고객 번호와 본문을 직접 확인해 주세요. 발송하지 않았습니다.";exit}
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

/** UI 자동화가 지원되지 않아도 복사·문자 주소 열기는 독립적으로 다시 시도한다. 전송·임의 붙여넣기는 없다. */
export const PHONE_LINK_FALLBACK_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
${DESKTOP_UTF8_IO}
$copied=$false;$opened=$false
try{Add-Type -AssemblyName System.Windows.Forms
  for($i=0;$i -lt 5 -and !$copied;$i++){try{[Windows.Forms.Clipboard]::SetText([string]$p.text);$copied=$true}catch{Start-Sleep -Milliseconds 120}}
}catch{}
try{Start-Process -FilePath ('sms:'+([string]$p.recipient -replace '\D','')) -ErrorAction Stop|Out-Null;$opened=$true}catch{}
OutputResult @{state=$(if($copied -or $opened){'partial'}else{'failed'});
message=$(if($copied -and $opened){'문구를 복사하고 문자 대화 열기를 요청했습니다. 자동 입력은 확인하지 못했으니 고객 번호를 확인한 뒤 직접 붙여넣어 주세요. 자동 발송하지 않았습니다.'}elseif($copied){'문구를 복사했습니다. 휴대폰과 연결을 열어 고객 번호 확인 후 붙여넣어 주세요. Windows 문자 앱 연결 설정을 확인해 주세요.'}else{'문자 연결 상태를 확인하지 못했습니다. 휴대폰과 연결의 설치·메시지 권한을 확인해 주세요. 자동 발송하지 않았습니다.'});
recipientVerified=$false;textVerified=$false;attachmentVerified=$false}
`;

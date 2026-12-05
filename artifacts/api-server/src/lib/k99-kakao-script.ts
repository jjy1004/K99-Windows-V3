import { MESSAGE_FOREGROUND_CS } from "./k99-message-foreground-script";
import { KAKAO_PATH_FUNCTIONS } from "./k99-kakao-path";

/** 카카오톡 창만 복원한다. 클립보드·고객 선택·메시지 발송에는 접근하지 않는다. */
export const KAKAO_OPEN_SCRIPT = String.raw`$ErrorActionPreference="Stop"
[Console]::OutputEncoding=[Text.Encoding]::UTF8
${KAKAO_PATH_FUNCTIONS}
try {
 $settings=[Console]::In.ReadToEnd() | ConvertFrom-Json
 $exe=Resolve-K99KakaoPath ([string]$settings.configuredPath)
 Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
${MESSAGE_FOREGROUND_CS}
public static class K99KakaoWindow {
 delegate bool EnumProc(IntPtr window, IntPtr data);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder title, int length);
 [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint command);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
 [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
 public static IntPtr Find(int[] processes) {
  IntPtr found=IntPtr.Zero, fallback=IntPtr.Zero, dialog=IntPtr.Zero, hidden=IntPtr.Zero;
  EnumWindows(delegate(IntPtr window, IntPtr data) {
   uint process; GetWindowThreadProcessId(window, out process);
   if(Array.IndexOf(processes,(int)process)<0 || !IsWindowEnabled(window)) return true;
   StringBuilder title=new StringBuilder(512); GetWindowText(window,title,title.Capacity);
   string name=title.ToString();
   bool main=name=="카카오톡" || name=="KakaoTalk";
   bool owned=GetWindow(window,4)!=IntPtr.Zero;
   if(main && !owned && IsWindowVisible(window)) { found=window; return false; }
   if(main && !owned && hidden==IntPtr.Zero) hidden=window;
   if(name.Length>0 && IsWindowVisible(window)) {
    if(!owned && fallback==IntPtr.Zero) fallback=window;
    if(owned && dialog==IntPtr.Zero) dialog=window;
   }
   return true;
  },IntPtr.Zero);
  return found!=IntPtr.Zero ? found : fallback!=IntPtr.Zero ? fallback : dialog!=IntPtr.Zero ? dialog : hidden;
 }
 public static bool Activate(IntPtr window) {
  return K99MessageForeground.Activate(window);
 }
}
'@ | Out-Null
 $session=(Get-Process -Id $PID).SessionId
 if($session -eq 0){@{state="failed";message="Windows에 로그인한 사용자 화면에서 매장 프로그램을 실행해 주세요."}|ConvertTo-Json -Compress;exit}
 $apps=@(Get-Process -Name KakaoTalkUI,KakaoTalk -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session})
 $window=[K99KakaoWindow]::Find([int[]]@($apps | ForEach-Object {$_.Id}))
 if($window -eq [IntPtr]::Zero) {
  if(!$exe){@{state="not-installed";message="카카오톡 설치 위치를 찾지 못했습니다. 매장 맞춤 설정 → 매장정보에서 실제 KakaoTalkUI.exe 또는 KakaoTalk.exe 실행 파일 경로를 지정한 뒤 다시 눌러 주세요."}|ConvertTo-Json -Compress;exit}
  Start-Process -FilePath $exe | Out-Null
  for($i=0;$i -lt 32;$i++){Start-Sleep -Milliseconds 250;$apps=@(Get-Process -Name KakaoTalkUI,KakaoTalk -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session});$window=[K99KakaoWindow]::Find([int[]]@($apps | ForEach-Object {$_.Id}));if($window -ne [IntPtr]::Zero){break}}
 }
 if($window -ne [IntPtr]::Zero) {
  for($i=0;$i -lt 3;$i++){if([K99KakaoWindow]::Activate($window)){@{state="opened";executablePath=$exe;message="카카오톡 창을 복원하고 같은 창이 맨 앞에 유지되는지 재확인했습니다. 받는 고객을 직접 선택해 붙여넣고 전송해 주세요. 자동 발송하지 않았습니다."}|ConvertTo-Json -Compress;exit};Start-Sleep -Milliseconds 200;$apps=@(Get-Process -Name KakaoTalkUI,KakaoTalk -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session});$window=[K99KakaoWindow]::Find([int[]]@($apps | ForEach-Object {$_.Id}));if($window -eq [IntPtr]::Zero){break}}
 }
 @{state="partial";executablePath=$exe;message="카카오톡 실행은 요청했지만 맨 앞 활성화를 확인하지 못했습니다. Windows 권한·로그인 화면을 확인하고 작업표시줄에서 카카오톡을 눌러 주세요. 자동 발송하지 않았습니다."}|ConvertTo-Json -Compress
}catch{@{state="failed";message="카카오톡 창을 열지 못했습니다. 앱을 직접 실행하고 Windows 권한을 확인해 주세요."}|ConvertTo-Json -Compress}`;

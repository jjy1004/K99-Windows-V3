import { MESSAGE_FOREGROUND_CS } from "./k99-message-foreground-script";

/** 실행 수락 후에만 창 복원을 보조한다. 앱 실행·발송·클립보드·설정 변경은 하지 않는다. */
export const KAKAO_ACTIVATE_SCRIPT = String.raw`$ErrorActionPreference="Stop"
[Console]::OutputEncoding=[Text.Encoding]::UTF8
try {
 $inputValue=[Console]::In.ReadToEnd() | ConvertFrom-Json
 Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
${MESSAGE_FOREGROUND_CS}
public static class K99KakaoActivate {
 delegate bool EnumProc(IntPtr window, IntPtr data);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder title, int length);
 [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
 public static bool Bring(int[] ids) {
  IntPtr found=IntPtr.Zero, fallback=IntPtr.Zero;
  EnumWindows(delegate(IntPtr window,IntPtr data) {
   uint process; GetWindowThreadProcessId(window,out process);
   if(Array.IndexOf(ids,(int)process)<0 || !IsWindowEnabled(window))return true;
   StringBuilder text=new StringBuilder(512);GetWindowText(window,text,text.Capacity);
   string title=text.ToString();
   if(title=="카카오톡" || title=="KakaoTalk"){found=window;return false;}
   if(title.Length>0 && fallback==IntPtr.Zero)fallback=window;
   return true;
  },IntPtr.Zero);
  IntPtr target=found!=IntPtr.Zero?found:fallback;
  return target!=IntPtr.Zero && K99MessageForeground.Activate(target);
 }
}
'@ | Out-Null
 $session=(Get-Process -Id $PID).SessionId
 for($i=0;$session -ne 0 -and $i -lt 8;$i++){
  $apps=@(Get-Process -Name KakaoTalkUI,KakaoTalk -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session})
  if([K99KakaoActivate]::Bring([int[]]@($apps | ForEach-Object {$_.Id}))){@{activated=$true}|ConvertTo-Json -Compress;exit}
  Start-Sleep -Milliseconds 150
 }
 @{activated=$false}|ConvertTo-Json -Compress
}catch{@{activated=$false}|ConvertTo-Json -Compress}`;

/** 전면 복원 실패를 이미 수락된 앱 실행 실패로 바꾸지 않는다. */
export async function tryActivateKakao(run: () => Promise<string>): Promise<boolean> {
  try { return JSON.parse(await run()).activated === true; }
  catch { return false; }
}

/** 사진 폴더만 식별해 큰 창으로 전면 활성화한다. 경로는 표준 입력 JSON으로만 받는다. */
export const PHOTO_FOLDER_SCRIPT = String.raw`
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$p = [Console]::In.ReadToEnd() | ConvertFrom-Json
$target = [IO.Path]::GetFullPath([string]$p.path).TrimEnd('\')
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class K99PhotoFolderWindow {
 [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int command);
 [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr SetActiveWindow(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint process);
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int width, int height, uint flags);
 [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
 public static bool IsMaximized(IntPtr h) { return IsZoomed(h); }
 public static bool IsForeground(IntPtr h) { return GetForegroundWindow()==h; }
 public static bool Activate(IntPtr h) {
  ShowWindowAsync(h, 9);
  ShowWindowAsync(h, 3);
  uint process, current=GetCurrentThreadId();
  uint active=GetWindowThreadProcessId(GetForegroundWindow(),out process);
  uint target=GetWindowThreadProcessId(h,out process);
  bool activeAttached=false, targetAttached=false;
  bool wasTopmost=(GetWindowLong(h,-20)&8)!=0;
  try {
   if(active!=0 && active!=current) activeAttached=AttachThreadInput(current,active,true);
   if(target!=0 && target!=current && target!=active) targetAttached=AttachThreadInput(current,target,true);
   SetWindowPos(h,new IntPtr(-1),0,0,0,0,0x43);
   BringWindowToTop(h); SetForegroundWindow(h); SetActiveWindow(h);
  } finally {
   if(!wasTopmost) SetWindowPos(h,new IntPtr(-2),0,0,0,0,0x13);
   if(targetAttached) AttachThreadInput(current,target,false);
   if(activeAttached) AttachThreadInput(current,active,false);
  }
  return GetForegroundWindow()==h;
 }
}
'@ | Out-Null
$shell = New-Object -ComObject Shell.Application
function Find-PhotoFolder {
 foreach ($w in @($shell.Windows())) {
  try {
   $path = [IO.Path]::GetFullPath([string]$w.Document.Folder.Self.Path).TrimEnd('\')
   if ($path -ieq $target) { return $w }
  } catch {}
 }
 return $null
}
$window = Find-PhotoFolder
if ($null -eq $window) {
 $shell.Explore($target) | Out-Null
 for ($i=0; $i -lt 70 -and $null -eq $window; $i++) {
  Start-Sleep -Milliseconds 100
  $window = Find-PhotoFolder
 }
}
if ($null -eq $window) { throw "사진 폴더의 탐색기 창을 찾지 못했습니다." }
$window.Visible = $true
$handle = [IntPtr][long]$window.HWND
$foreground = $false
$maximized = $false
for ($i=0; $i -lt 3; $i++) {
 [K99PhotoFolderWindow]::Activate($handle) | Out-Null
 Start-Sleep -Milliseconds 150
 $foreground = [K99PhotoFolderWindow]::IsForeground($handle)
 $maximized = [K99PhotoFolderWindow]::IsMaximized($handle)
 if ($foreground -and $maximized) { break }
}
[Console]::Out.WriteLine((@{ foreground=$foreground; maximized=$maximized } | ConvertTo-Json -Compress))
`;

export function photoFolderWindowResult(raw: string) {
  const value = JSON.parse(raw);
  if (!value || typeof value.foreground !== "boolean" || typeof value.maximized !== "boolean")
    throw new Error("사진 폴더 창의 활성화 결과를 확인하지 못했습니다.");
  return value.foreground && value.maximized
    ? { state: "opened" as const, message: "기존 사진 폴더를 큰 창으로 열고 전면 활성화를 확인했습니다. 원본 경로와 사진은 변경하지 않았습니다." }
    : { state: "partial" as const, message: "사진 폴더는 열었지만 큰 창·전면 활성화를 모두 확인하지 못했습니다. 탐색기 창을 확인해 주세요. 원본 경로와 사진은 변경하지 않았습니다." };
}

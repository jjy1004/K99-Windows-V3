/** 영상 폴더 창만 찾아 복원·전면 활성화한다. 경로는 명령이 아닌 표준 입력 JSON으로 받는다. */
export const MONITOR_VIDEO_FOLDER_SCRIPT = String.raw`
$ErrorActionPreference = "Stop"
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$p = [Console]::In.ReadToEnd() | ConvertFrom-Json
$target = [IO.Path]::GetFullPath([string]$p.path).TrimEnd('\')
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class K99VideoFolderWindow {
 [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int command);
 [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint process);
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
 public static bool Activate(IntPtr h) {
  ShowWindowAsync(h, 9);
  uint process, current=GetCurrentThreadId();
  uint active=GetWindowThreadProcessId(GetForegroundWindow(),out process);
  uint target=GetWindowThreadProcessId(h,out process);
  bool activeAttached=false, targetAttached=false;
  try {
   if(active!=0 && active!=current) activeAttached=AttachThreadInput(current,active,true);
   if(target!=0 && target!=current && target!=active) targetAttached=AttachThreadInput(current,target,true);
   BringWindowToTop(h); SetForegroundWindow(h);
  } finally {
   if(targetAttached) AttachThreadInput(current,target,false);
   if(activeAttached) AttachThreadInput(current,active,false);
  }
  return GetForegroundWindow()==h;
 }
}
'@
$shell = New-Object -ComObject Shell.Application
function Find-VideoFolder {
 foreach ($w in @($shell.Windows())) {
  try {
   $path = [IO.Path]::GetFullPath([string]$w.Document.Folder.Self.Path).TrimEnd('\')
   if ($path -ieq $target) { return $w }
  } catch {}
 }
 return $null
}
$window = Find-VideoFolder
if ($null -eq $window) {
 for ($i=0; $i -lt 35 -and $null -eq $window; $i++) {
  Start-Sleep -Milliseconds 100
  $window = Find-VideoFolder
 }
}
if ($null -eq $window) {
 [Console]::Out.WriteLine('{"foreground":false}')
 exit 0
}
$window.Visible = $true
$foreground = [K99VideoFolderWindow]::Activate([IntPtr][long]$window.HWND)
[Console]::Out.WriteLine((@{ foreground=$foreground } | ConvertTo-Json -Compress))
`;

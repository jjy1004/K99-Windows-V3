/** 문자·카카오톡 창에만 사용한다. 최상위 속성·시스템 포커스 정책·다른 창은 변경하지 않는다. */
export const MESSAGE_FOREGROUND_CS = String.raw`
public static class K99MessageForeground {
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindow(System.IntPtr window);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindowVisible(System.IntPtr window);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsIconic(System.IntPtr window);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindowAsync(System.IntPtr window, int command);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr GetForegroundWindow();
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint process);
 [System.Runtime.InteropServices.DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetWindowPos(System.IntPtr window, System.IntPtr after, int x, int y, int width, int height, uint flags);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool BringWindowToTop(System.IntPtr window);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(System.IntPtr window);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr SetActiveWindow(System.IntPtr window);
 public static bool IsForeground(System.IntPtr window) {
  return window!=System.IntPtr.Zero && IsWindow(window) && IsWindowVisible(window)
   && !IsIconic(window) && GetForegroundWindow()==window;
 }
 static bool Stable(System.IntPtr window) {
  System.Threading.Thread.Sleep(180);
  if(!IsForeground(window)) return false;
  System.Threading.Thread.Sleep(260);
  return IsForeground(window);
 }
 public static bool Activate(System.IntPtr window) {
  if(window==System.IntPtr.Zero || !IsWindow(window)) return false;
  if(IsForeground(window)) return Stable(window);
  ShowWindowAsync(window,IsIconic(window)?9:5);
  System.Threading.Thread.Sleep(100);
  uint ignored, targetProcess;
  uint current=GetCurrentThreadId();
  uint active=GetWindowThreadProcessId(GetForegroundWindow(),out ignored);
  uint target=GetWindowThreadProcessId(window,out targetProcess);
  if(target==0) return false;
  bool activeAttached=false, targetAttached=false;
  try {
   if(active!=0 && active!=current) activeAttached=AttachThreadInput(current,active,true);
   if(target!=current && target!=active) targetAttached=AttachThreadInput(current,target,true);
   // HWND_TOP(0)만 사용한다. TOPMOST(-1) 설정을 남기지 않으며 기존 창 속성도 바꾸지 않는다.
   SetWindowPos(window,System.IntPtr.Zero,0,0,0,0,0x43);
   BringWindowToTop(window); SetForegroundWindow(window); SetActiveWindow(window);
  } finally {
   if(targetAttached) AttachThreadInput(current,target,false);
   if(activeAttached) AttachThreadInput(current,active,false);
  }
  return Stable(window);
 }
}
`;

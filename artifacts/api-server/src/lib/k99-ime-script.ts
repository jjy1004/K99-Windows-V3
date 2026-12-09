/**
 * Windows 포그라운드 창(Chrome/Edge)의 한국어 IME를 토글 없이 한글 모드(IME_CMODE_NATIVE)로 고정하는
 * 상주 PowerShell 워커 스크립트. 한/영 키(VK_HANGUL) 토글을 사용하지 않아 이미 한글일 때 영문으로 뒤집히지 않는다.
 */
export const WINDOWS_KOREAN_IME_WORKER_SCRIPT = String.raw`$ErrorActionPreference="Stop"
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class K99KoreanIme {
  private const uint WM_IME_CONTROL = 0x0283;
  private const uint IMC_GETCONVERSIONMODE = 0x0001;
  private const uint IMC_SETCONVERSIONMODE = 0x0002;
  private const uint IME_CMODE_NATIVE = 0x0001;
  private const uint SMTO_ABORTIFHUNG = 0x0002;

  [StructLayout(LayoutKind.Sequential)]
  private struct RECT { public int Left, Top, Right, Bottom; }

  [StructLayout(LayoutKind.Sequential)]
  private struct GUITHREADINFO {
    public uint cbSize;
    public uint flags;
    public IntPtr hwndActive;
    public IntPtr hwndFocus;
    public IntPtr hwndCapture;
    public IntPtr hwndMenuOwner;
    public IntPtr hwndMoveSize;
    public IntPtr hwndCaret;
    public RECT rcCaret;
  }

  [DllImport("user32.dll")]
  private static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll")]
  private static extern bool GetGUIThreadInfo(uint idThread, ref GUITHREADINFO lpgui);

  [DllImport("imm32.dll")]
  private static extern IntPtr ImmGetDefaultIMEWnd(IntPtr hWnd);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern IntPtr SendMessageTimeoutW(
    IntPtr hWnd, uint Msg, UIntPtr wParam, IntPtr lParam,
    uint fuFlags, uint uTimeout, out UIntPtr lpdwResult
  );

  public static string EnsureKorean() {
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero) return "no-window";

    IntPtr target = fg;
    uint pid;
    uint tid = GetWindowThreadProcessId(fg, out pid);
    if (tid != 0) {
      GUITHREADINFO info = new GUITHREADINFO();
      info.cbSize = (uint)Marshal.SizeOf(typeof(GUITHREADINFO));
      if (GetGUIThreadInfo(tid, ref info) && info.hwndFocus != IntPtr.Zero) {
        target = info.hwndFocus;
      }
    }

    IntPtr imeWnd = ImmGetDefaultIMEWnd(target);
    if (imeWnd == IntPtr.Zero && target != fg) {
      imeWnd = ImmGetDefaultIMEWnd(fg);
    }
    if (imeWnd == IntPtr.Zero) return "no-ime";

    UIntPtr current;
    IntPtr okGet = SendMessageTimeoutW(
      imeWnd, WM_IME_CONTROL, new UIntPtr(IMC_GETCONVERSIONMODE), IntPtr.Zero,
      SMTO_ABORTIFHUNG, 400, out current
    );
    if (okGet == IntPtr.Zero) return "timeout";

    uint mode = current.ToUInt32();
    if ((mode & IME_CMODE_NATIVE) != 0) return "already-korean";

    UIntPtr ignored;
    IntPtr okSet = SendMessageTimeoutW(
      imeWnd, WM_IME_CONTROL, new UIntPtr(IMC_SETCONVERSIONMODE),
      new IntPtr((long)(mode | IME_CMODE_NATIVE)),
      SMTO_ABORTIFHUNG, 400, out ignored
    );
    return okSet != IntPtr.Zero ? "switched" : "timeout";
  }
}
"@
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line -eq "quit") { break }
  try {
    $res = [K99KoreanIme]::EnsureKorean()
    [Console]::Out.WriteLine($res)
  } catch {
    [Console]::Out.WriteLine("error")
  }
  [Console]::Out.Flush()
}`;

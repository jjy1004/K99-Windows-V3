import assert from "node:assert/strict";
import { WINDOWS_KOREAN_IME_WORKER_SCRIPT } from "./k99-ime-script";
import { ensureWindowsKoreanIme } from "./k99-ime";

// 1) 토글(VK_HANGUL) 대신 Win32 ImmGetDefaultIMEWnd + IMC_SETCONVERSIONMODE(IME_CMODE_NATIVE) 멱등 한글 고정 사용 확인
assert.ok(WINDOWS_KOREAN_IME_WORKER_SCRIPT.includes("ImmGetDefaultIMEWnd"), "기본 IME 창 조회 API 포함");
assert.ok(WINDOWS_KOREAN_IME_WORKER_SCRIPT.includes("IMC_GETCONVERSIONMODE = 0x0001"), "현재 IME 모드 조회 포함");
assert.ok(WINDOWS_KOREAN_IME_WORKER_SCRIPT.includes("IMC_SETCONVERSIONMODE = 0x0002"), "IME 모드 고정 API 포함");
assert.ok(WINDOWS_KOREAN_IME_WORKER_SCRIPT.includes("IME_CMODE_NATIVE = 0x0001"), "한글 네이티브 비트 포함");
assert.ok(WINDOWS_KOREAN_IME_WORKER_SCRIPT.includes("SendMessageTimeoutW"), "응답 멈춤 방지 타임아웃 메시지 전송 사용");
assert.ok(!WINDOWS_KOREAN_IME_WORKER_SCRIPT.includes("VK_HANGUL") && !WINDOWS_KOREAN_IME_WORKER_SCRIPT.includes("keybd_event"), "한/영 토글 키 시뮬레이션 금지");

// 2) Linux/클라우드 환경에서는 안전하게 local-required 반환 확인
if (process.platform !== "win32") {
  const result = await ensureWindowsKoreanIme();
  assert.equal(result.state, "local-required");
}

console.log("통과: Windows IME 멱등 한글 고정 스크립트(토글 금지·타임아웃 보호) 및 비-Windows 안전 응답");

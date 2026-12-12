import assert from "node:assert/strict";
import {
  LIST_WINDOWS_SCREENS_SCRIPT,
  PLACE_CUSTOMER_WINDOW_SCRIPT,
  listWindowsScreens,
  pickSecondaryWindowsMonitor,
  placeCustomerWindowOnSecondaryMonitor,
} from "./k99-customer-window";

// 1) PowerShell 스크립트가 Primary가 아닌 보조 모니터 선택, SW_RESTORE→이동→크기조절 순서, DPI 인식을 포함하는지 확인
assert.ok(LIST_WINDOWS_SCREENS_SCRIPT.includes("Screen]::AllScreens"));
assert.ok(LIST_WINDOWS_SCREENS_SCRIPT.includes("SetProcessDpiAwarenessContext"));
assert.ok(PLACE_CUSTOMER_WINDOW_SCRIPT.includes("Where-Object { -not $_.Primary }"));
assert.ok(PLACE_CUSTOMER_WINDOW_SCRIPT.includes("ShowWindow($hwnd, 9)"));
assert.ok(PLACE_CUSTOMER_WINDOW_SCRIPT.includes("SetWindowPos"));

// 2) 왼쪽 보조 모니터(음수 X = -1920), 오른쪽 주 모니터(X = 0) 판별
const screens = [
  { deviceName: "\\\\.\\DISPLAY2", isPrimary: false, left: -1920, top: 0, width: 1920, height: 1080, availLeft: -1920, availTop: 0, availWidth: 1920, availHeight: 1040 },
  { deviceName: "\\\\.\\DISPLAY1", isPrimary: true, left: 0, top: 0, width: 1920, height: 1080, availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 },
];
const secondary = pickSecondaryWindowsMonitor(screens);
assert.equal(secondary?.availLeft, -1920);
assert.equal(secondary?.isPrimary, false);

// 3) listWindowsScreens: win32 모의 응답 파싱 및 비-Windows 안전 폴백
const winRes = await listWindowsScreens("win32", async () => JSON.stringify({ ok: true, screens }));
assert.equal(winRes.local, true);
assert.equal(winRes.secondary?.availLeft, -1920);

const linuxRes = await listWindowsScreens("linux");
assert.equal(linuxRes.local, false);
assert.equal(linuxRes.secondary, null);

// 4) placeCustomerWindowOnSecondaryMonitor: win32 모의 응답 및 비-Windows 안전 폴백
let receivedMarker = "";
const placed = await placeCustomerWindowOnSecondaryMonitor(
  { titleMarker: "고객화면;rm -rf /", maximize: false },
  "win32",
  async (marker) => {
    receivedMarker = marker;
    return JSON.stringify({
      placed: true,
      monitor: screens[0],
      rect: { left: -1920, top: 0, width: 1920, height: 1040 },
    });
  },
);
assert.equal(placed.placed, true);
assert.equal(placed.rect?.left, -1920);
assert.ok(!receivedMarker.includes(";"), "특수문자 인자 주입이 제거되어야 한다");

const linuxPlace = await placeCustomerWindowOnSecondaryMonitor({}, "linux");
assert.equal(linuxPlace.local, false);
assert.equal(linuxPlace.placed, false);

console.log("통과: Windows OS 보조 모니터(음수 X) 조회·창 이동 순서·인자 안전화·비-Windows 폴백");

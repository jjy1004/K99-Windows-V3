import assert from "node:assert/strict";
import {
  LIST_WINDOWS_SCREENS_SCRIPT,
  PLACE_CUSTOMER_WINDOW_SCRIPT,
  listWindowsScreens,
  pickSecondaryWindowsMonitor,
  placeCustomerWindowOnSecondaryMonitor,
  selectWindowsMonitor,
  sortWindowsMonitors,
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

// 5) DISPLAY1/DISPLAY2 정렬·모드 선택(auto / monitor-1 / monitor-2)·단일 모니터 안전 폴백·SW_MAXIMIZE 포함 확인
assert.ok(PLACE_CUSTOMER_WINDOW_SCRIPT.includes("ShowWindow($hwnd, 3)"), "이동→크기조절 후 SW_MAXIMIZE(전체화면 상당) 포함");
const sorted = sortWindowsMonitors(screens);
assert.equal(sorted[0]?.deviceName, "\\\\.\\DISPLAY1");
assert.equal(sorted[1]?.deviceName, "\\\\.\\DISPLAY2");
assert.equal(selectWindowsMonitor(screens, "auto").monitor?.deviceName, "\\\\.\\DISPLAY2");
assert.equal(selectWindowsMonitor(screens, "monitor-1").monitor?.deviceName, "\\\\.\\DISPLAY1");
assert.equal(selectWindowsMonitor(screens, "monitor-2").monitor?.deviceName, "\\\\.\\DISPLAY2");
// 단일 모니터 PC에서 monitor-2 선택 시 예외 없이 주 모니터(1번)로 안전 폴백
const singleOnly = [screens[1]!];
const singlePick = selectWindowsMonitor(singleOnly, "monitor-2");
assert.equal(singlePick.monitor?.deviceName, "\\\\.\\DISPLAY1");
assert.equal(singlePick.fallbackToPrimary, true);
assert.equal(selectWindowsMonitor(singleOnly, "auto").monitor, null);

console.log("통과: Windows OS 보조 모니터(음수 X) 조회·정렬·모드 고정·단일 모니터 폴백·이동→크기→최대화 순서·인자 안전화");

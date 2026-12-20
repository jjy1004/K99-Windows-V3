import assert from "node:assert/strict";
import {
  applyWindowBoundsInOrder,
  buildCustomerWindowFeatures,
  enlargeCustomerWindow,
  isWindowOnBounds,
  normalizeScreenBounds,
  openCustomerDisplayWindow,
  positionCustomerWindow,
  resetCustomerWindowStateForTest,
  selectCustomerScreen,
  setCachedCustomerScreen,
  setCustomerMonitorMode,
  type CustomerScreens,
} from "./customer-window";

// 1) 오른쪽 주 모니터(x=0), 왼쪽/오른쪽/위쪽 고객용 보조 모니터(음수 X/Y 포함) 모두 !isPrimary 보조 모니터 고정 판별
const primaryRight = { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040, isPrimary: true };
const secondaryLeft = { availLeft: -1920, availTop: 0, availWidth: 1920, availHeight: 1040, isPrimary: false };
const secondaryRight = { availLeft: 1920, availTop: 0, availWidth: 1280, availHeight: 984, isPrimary: false };
const secondaryTop = { availLeft: 0, availTop: -1080, availWidth: 1920, availHeight: 1080, isPrimary: false };

// screens[0]에 보조 모니터가 있어도(screens[1] 가정 X) 음수 X 보조 모니터를 정확히 선택
assert.equal(selectCustomerScreen({ screens: [secondaryLeft, primaryRight], currentScreen: primaryRight }), secondaryLeft);
assert.equal(selectCustomerScreen({ screens: [primaryRight, secondaryLeft], currentScreen: primaryRight }), secondaryLeft);
// 위쪽(음수 Y) 보조 모니터도 정확히 선택
assert.equal(selectCustomerScreen({ screens: [primaryRight, secondaryTop], currentScreen: primaryRight }), secondaryTop);
// bounds(left/top)만 있는 경우도 음수 좌표 보존
assert.deepEqual(
  normalizeScreenBounds({ left: -1280, top: -100, width: 1280, height: 1024, isPrimary: false }),
  { left: -1280, top: -100, width: 1280, height: 1024, isPrimary: false },
);
// 직원이 보조 모니터에 있어도 고객창은 항상 primary가 아닌 보조 모니터로 고정
assert.equal(selectCustomerScreen({ screens: [primaryRight, secondaryRight], currentScreen: secondaryRight }), secondaryRight);
// 보조 모니터가 없는 단일 모니터는 undefined (주 모니터 폴백 조건)
assert.equal(selectCustomerScreen({ screens: [primaryRight], currentScreen: primaryRight }), undefined);

// 2) window.open features에 음수 좌표 직접 포함 확인
const features = buildCustomerWindowFeatures({ screen: { availWidth: 1920, availHeight: 1040 } } as unknown as Window, normalizeScreenBounds(secondaryLeft));
assert.equal(features, "popup,resizable=yes,scrollbars=yes,left=-1920,top=0,width=1920,height=1040");

// 3) 이동 → 크기 조절 순서 보장 및 전체화면 선해제 확인
const ops: string[] = [];
const mockTarget = {
  closed: false,
  screenX: -1920,
  screenY: 0,
  document: {
    fullscreenElement: {},
    exitFullscreen: async () => { ops.push("exitFullscreen"); },
  },
  moveTo: (x: number, y: number) => { ops.push(`moveTo:${x},${y}`); mockTarget.screenX = x; mockTarget.screenY = y; },
  resizeTo: (w: number, h: number) => { ops.push(`resizeTo:${w},${h}`); },
} as unknown as Window & { screenX: number; screenY: number };

await applyWindowBoundsInOrder(mockTarget, normalizeScreenBounds(secondaryLeft));
assert.deepEqual(ops, ["exitFullscreen", "moveTo:-1920,0", "resizeTo:1920,1040"]);
assert.equal(isWindowOnBounds(mockTarget, normalizeScreenBounds(secondaryLeft)), true);

// 4) Chrome 음수 좌표 클램핑 감지: moveTo(-1920, 0) 호출에도 screenX가 0에 고정되면 클램핑(false) 판정
const clampedTarget = {
  closed: false,
  screenX: 0,
  screenY: 0,
  moveTo: () => { /* 브라우저가 음수 좌표를 무시하고 0에 고정 */ },
  resizeTo: () => {},
} as unknown as Window;
assert.equal(isWindowOnBounds(clampedTarget, normalizeScreenBounds(secondaryLeft)), false);

// 5) positionCustomerWindow: getScreenDetails 정상 동작 (음수 좌표)
resetCustomerWindowStateForTest();
const screens: CustomerScreens = { screens: [primaryRight, secondaryLeft], currentScreen: primaryRight };
const notices: Event[] = [];
const host = {
  screen: primaryRight,
  getScreenDetails: async () => screens,
  dispatchEvent: (event: Event) => { notices.push(event); return true; },
} as unknown as Window & { getScreenDetails: () => Promise<CustomerScreens> };

ops.length = 0;
assert.equal(await positionCustomerWindow(mockTarget, host, { allowNativeFallback: false }), true);
assert.equal(ops[0], "exitFullscreen");
assert.equal(ops[1], "moveTo:-1920,0");
assert.equal(ops[2], "resizeTo:1920,1040");

// 6) enlargeCustomerWindow가 주 모니터(0, 0)로 끌어당기지 않음을 검증
resetCustomerWindowStateForTest();
const enlargeMoves: number[][] = [];
const freshTarget = {
  closed: false,
  screen: primaryRight,
  moveTo: (x: number, y: number) => { enlargeMoves.push([x, y]); },
  resizeTo: () => {},
} as unknown as Window;
enlargeCustomerWindow(freshTarget, host);
// 동기 시점에 (0, 0)으로 이동하지 않아야 함
assert.equal(enlargeMoves.length, 0);
await new Promise((r) => setTimeout(r, 10));
assert.deepEqual(enlargeMoves.at(-1), [-1920, 0]);

// 7) openCustomerDisplayWindow가 캐시된 음수 좌표로 window.open 호출 (열린 기존 창이 없을 때)
resetCustomerWindowStateForTest();
let openedFeatures = "";
setCachedCustomerScreen(normalizeScreenBounds(secondaryLeft));
const hostWithOpen = {
  ...host,
  open: (_url: string, _name: string, f: string) => { openedFeatures = f; return mockTarget; },
} as unknown as Window;
const opened = openCustomerDisplayWindow("/customer-display", hostWithOpen);
assert.ok(opened);
assert.equal(openedFeatures, "popup,resizable=yes,scrollbars=yes,left=-1920,top=0,width=1920,height=1040");
await new Promise((r) => setTimeout(r, 10));

// 8) 보조 모니터 미연결(단일 모니터) 시에만 주 모니터로 폴백
resetCustomerWindowStateForTest();
const singleOps: string[] = [];
const singleTarget = {
  closed: false,
  screenX: 0,
  screenY: 0,
  moveTo: (x: number, y: number) => singleOps.push(`moveTo:${x},${y}`),
  resizeTo: (w: number, h: number) => singleOps.push(`resizeTo:${w},${h}`),
} as unknown as Window;
const singleHost = {
  screen: primaryRight,
  getScreenDetails: async () => ({ screens: [primaryRight], currentScreen: primaryRight }),
  dispatchEvent: (event: Event) => { notices.push(event); return true; },
} as unknown as Window & { getScreenDetails: () => Promise<CustomerScreens> };
assert.equal(await positionCustomerWindow(singleTarget, singleHost, { allowNativeFallback: false }), false);
assert.equal(singleOps[0], "moveTo:288,156");
assert.equal(singleOps[1], "resizeTo:1344,728");

// 9) 권한 거부·닫힌 창 보호
resetCustomerWindowStateForTest();
const denied = { ...host, getScreenDetails: async () => { throw new Error("권한 거부"); } };
assert.equal(await positionCustomerWindow(mockTarget, denied, { allowNativeFallback: false }), false);
assert.equal(await positionCustomerWindow({ ...mockTarget, closed: true } as Window, host, { allowNativeFallback: false }), false);

// 10) 이동 → 크기 조절 → 전체화면(requestFullscreen) 순서 검증
const fsOps: string[] = [];
const fsTarget = {
  closed: false,
  screenX: -1920,
  screenY: 0,
  document: {
    fullscreenElement: null,
    documentElement: {
      requestFullscreen: async () => { fsOps.push("requestFullscreen"); },
    },
  },
  moveTo: (x: number, y: number) => { fsOps.push(`moveTo:${x},${y}`); fsTarget.screenX = x; fsTarget.screenY = y; },
  resizeTo: (w: number, h: number) => { fsOps.push(`resizeTo:${w},${h}`); },
} as unknown as Window & { screenX: number; screenY: number };
await applyWindowBoundsInOrder(fsTarget, normalizeScreenBounds(secondaryLeft), { requestFullscreen: true });
assert.deepEqual(fsOps, ["moveTo:-1920,0", "resizeTo:1920,1040", "requestFullscreen"]);

// 11) 매장 설정 모니터 고정 선택(monitor-1 / monitor-2) 및 단일 모니터 안전 폴백
resetCustomerWindowStateForTest();
const d1 = { deviceName: "\\\\.\\DISPLAY1", ...primaryRight };
const d2 = { deviceName: "\\\\.\\DISPLAY2", ...secondaryLeft };
assert.equal(selectCustomerScreen({ screens: [d2, d1] }, "monitor-1"), d1);
assert.equal(selectCustomerScreen({ screens: [d2, d1] }, "monitor-2"), d2);
assert.equal(selectCustomerScreen({ screens: [d1] }, "monitor-2"), undefined);
setCustomerMonitorMode("auto");

// 12) 기존 열린 고객 창이 있으면 새 창을 주 모니터에 중복 생성하지 않고 기존 창 재사용
resetCustomerWindowStateForTest();
setCachedCustomerScreen(normalizeScreenBounds(secondaryLeft));
let openCount = 0;
const reusableWin = {
  closed: false,
  screenX: -1920,
  screenY: 0,
  location: { href: "http://localhost/customer-display?channel=a" },
  moveTo: () => {},
  resizeTo: () => {},
} as unknown as Window;
const hostReuse = {
  ...host,
  open: () => { openCount++; return reusableWin; },
} as unknown as Window;
const first = openCustomerDisplayWindow("/customer-display?channel=a", hostReuse);
const second = openCustomerDisplayWindow("/customer-display?channel=b", hostReuse);
assert.equal(openCount, 1, "이미 열린 고객 창이 있으면 window.open을 중복 호출하지 않아야 한다");
assert.equal(first, reusableWin);
assert.equal(second, reusableWin);
assert.equal(reusableWin.location.href, "/customer-display?channel=b");

console.log("통과: 음수 X 보조 모니터 판별·이동→크기→전체화면 순서·모니터 고정 선택·단일 모니터 폴백·기존 고객 창 중복 생성 방지·권한 거부 폴백");

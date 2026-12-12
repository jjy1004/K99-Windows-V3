import assert from "node:assert/strict";
import {
  OWNER_WINDOW_MARGIN,
  OWNER_WINDOW_MIN_HEIGHT,
  OWNER_WINDOW_MIN_WIDTH,
  buildOwnerPopupFeatures,
  clampOwnerWindowRect,
  computeInitialOwnerWindowRect,
} from "./owner-pricing-window";

// 1) FHD(1920x1080) 주 모니터에서 적정 크기(전체 화면을 덮지 않는 우측 배치) 확인
const fhd = computeInitialOwnerWindowRect(1920, 1080);
assert.ok(fhd.width >= 440 && fhd.width <= 600, `적정 너비 범위: ${fhd.width}`);
assert.ok(fhd.height >= 520 && fhd.height <= 780, `적정 높이 범위: ${fhd.height}`);
assert.ok(fhd.x + fhd.width <= 1920 - OWNER_WINDOW_MARGIN, "오른쪽 경계 안쪽 배치");
assert.ok(fhd.x > 1000, "접수 입력 영역을 가리지 않도록 오른쪽 여백 우선 배치");

// 2) 작은 노트북 해상도(1024x640)에서도 화면 밖으로 벗어나지 않음
const small = computeInitialOwnerWindowRect(1024, 640);
assert.ok(small.width >= OWNER_WINDOW_MIN_WIDTH && small.width <= 1024 - OWNER_WINDOW_MARGIN * 2);
assert.ok(small.height >= OWNER_WINDOW_MIN_HEIGHT && small.height <= 640 - OWNER_WINDOW_MARGIN * 2);
assert.ok(small.x >= OWNER_WINDOW_MARGIN && small.y >= OWNER_WINDOW_MARGIN);

// 3) 드래그 이동·크기 조절 시 음수/초과 좌표 클램핑 검증
const clampedNegative = clampOwnerWindowRect({ x: -500, y: -200, width: 200, height: 100 }, 1280, 800);
assert.equal(clampedNegative.x, OWNER_WINDOW_MARGIN);
assert.equal(clampedNegative.y, OWNER_WINDOW_MARGIN);
assert.equal(clampedNegative.width, OWNER_WINDOW_MIN_WIDTH);
assert.equal(clampedNegative.height, OWNER_WINDOW_MIN_HEIGHT);

const clampedOverflow = clampOwnerWindowRect({ x: 3000, y: 2000, width: 5000, height: 4000 }, 1280, 800);
assert.equal(clampedOverflow.x, OWNER_WINDOW_MARGIN);
assert.equal(clampedOverflow.y, OWNER_WINDOW_MARGIN);
assert.equal(clampedOverflow.width, 1280 - OWNER_WINDOW_MARGIN * 2);
assert.equal(clampedOverflow.height, 800 - OWNER_WINDOW_MARGIN * 2);

// 4) 독립 팝업 폴백이 주 모니터(availLeft=0) 중앙 적정 크기로 열리는지 검증
const popupFeatures = buildOwnerPopupFeatures({
  screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 },
} as unknown as Window);
assert.ok(popupFeatures.includes("popup,resizable=yes,scrollbars=yes"));
assert.ok(popupFeatures.includes("width=620,height=820"));
assert.ok(popupFeatures.includes("left=650,top=110"));

console.log("통과: 점주 조작창 적정 크기·다해상도 클램핑·경계 보호·독립 팝업 폴백");

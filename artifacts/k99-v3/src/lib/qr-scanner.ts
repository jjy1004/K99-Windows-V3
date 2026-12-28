export type StorageZone = "A" | "B" | "C" | "D";

export type QrScanEvent =
  | { kind: "garment"; receipt: string; item: string; raw: string }
  | { kind: "zone"; zone: StorageZone; raw: string }
  | { kind: "location"; location: string; raw: string };

const CODE_TO_ASCII: Record<string, [string, string]> = {
  Digit0: ["0", ")"], Digit1: ["1", "!"], Digit2: ["2", "@"], Digit3: ["3", "#"], Digit4: ["4", "$"],
  Digit5: ["5", "%"], Digit6: ["6", "^"], Digit7: ["7", "&"], Digit8: ["8", "*"], Digit9: ["9", "("],
  KeyA: ["a", "A"], KeyB: ["b", "B"], KeyC: ["c", "C"], KeyD: ["d", "D"], KeyE: ["e", "E"],
  KeyF: ["f", "F"], KeyG: ["g", "G"], KeyH: ["h", "H"], KeyI: ["i", "I"], KeyJ: ["j", "J"],
  KeyK: ["k", "K"], KeyL: ["l", "L"], KeyM: ["m", "M"], KeyN: ["n", "N"], KeyO: ["o", "O"],
  KeyP: ["p", "P"], KeyQ: ["q", "Q"], KeyR: ["r", "R"], KeyS: ["s", "S"], KeyT: ["t", "T"],
  KeyU: ["u", "U"], KeyV: ["v", "V"], KeyW: ["w", "W"], KeyX: ["x", "X"], KeyY: ["y", "Y"], KeyZ: ["z", "Z"],
  BracketLeft: ["[", "{"], BracketRight: ["]", "}"], Semicolon: [";", ":"], Quote: ["'", '"'],
  Comma: [",", "<"], Period: [".", ">"], Slash: ["/", "?"], Backslash: ["\\", "|"],
  Minus: ["-", "_"], Equal: ["=", "+"], Space: [" ", " "],
};

// 두벌식 한글 초성(19) · 중성(21) · 종성(28) → 영문 QWERTY 역변환 테이블
const CHOSEONG_TO_EN = [
  "r", "R", "s", "e", "E", "f", "a", "q", "Q", "t", "T", "d", "w", "W", "c", "z", "x", "v", "g",
];
const JUNGSEONG_TO_EN = [
  "k", "o", "i", "O", "j", "p", "u", "P", "h", "hk", "ho", "hl", "y", "n", "nj", "np", "nl", "b", "m", "ml", "l",
];
const JONGSEONG_TO_EN = [
  "", "r", "R", "rt", "s", "sw", "sg", "e", "f", "fr", "fa", "fq", "ft", "fx", "fv", "fg",
  "a", "q", "qt", "t", "T", "d", "w", "c", "z", "x", "v", "g",
];
const COMPAT_JAMO_TO_EN: Record<string, string> = {
  "ㄱ": "r", "ㄲ": "R", "ㄳ": "rt", "ㄴ": "s", "ㄵ": "sw", "ㄶ": "sg", "ㄷ": "e", "ㄸ": "E",
  "ㄹ": "f", "ㄺ": "fr", "ㄻ": "fa", "ㄼ": "fq", "ㄽ": "ft", "ㄾ": "fx", "ㄿ": "fv", "ㅀ": "fg",
  "ㅁ": "a", "ㅂ": "q", "ㅃ": "Q", "ㅄ": "qt", "ㅅ": "t", "ㅆ": "T", "ㅇ": "d", "ㅈ": "w",
  "ㅉ": "W", "ㅊ": "c", "ㅋ": "z", "ㅌ": "x", "ㅍ": "v", "ㅎ": "g",
  "ㅏ": "k", "ㅐ": "o", "ㅑ": "i", "ㅒ": "O", "ㅓ": "j", "ㅔ": "p", "ㅕ": "u", "ㅖ": "P",
  "ㅗ": "h", "ㅘ": "hk", "ㅙ": "ho", "ㅚ": "hl", "ㅛ": "y", "ㅜ": "n", "ㅝ": "nj", "ㅞ": "np",
  "ㅟ": "nl", "ㅠ": "b", "ㅡ": "m", "ㅢ": "ml", "ㅣ": "l",
};

/** 두벌식 한글 음절·자모로 깨져 입력된 스캐너 문자열을 영문 QWERTY로 역변환한다. */
export function koreanToQwerty(input: string): string {
  let out = "";
  for (const ch of input) {
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = code - 0xac00;
      const cho = Math.floor(idx / 588);
      const jung = Math.floor((idx % 588) / 28);
      const jong = idx % 28;
      out += CHOSEONG_TO_EN[cho]! + JUNGSEONG_TO_EN[jung]! + JONGSEONG_TO_EN[jong]!;
    } else if (COMPAT_JAMO_TO_EN[ch]) {
      out += COMPAT_JAMO_TO_EN[ch]!;
    } else {
      out += ch;
    }
  }
  return out;
}

/** 한글 IME가 켜진 Windows에서도 NETUM HID 스캐너의 영문/기호 키를 정확히 복원한다. */
export function keyEventToAscii(e: { key: string; code?: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }): string | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.key && e.key.length === 1 && /^[\x20-\x7e]$/.test(e.key)) return e.key;
  if (e.code && CODE_TO_ASCII[e.code]) {
    const [normal, shifted] = CODE_TO_ASCII[e.code]!;
    return e.shiftKey ? shifted : normal;
  }
  return null;
}

export function isZoneCode(value: string): value is StorageZone {
  return value === "A" || value === "B" || value === "C" || value === "D";
}

/** 위치 바코드 값. 20자를 넘으면 위치로 보지 않는다. */
function locationEvent(value: string, raw: string): QrScanEvent | null {
  const location = value.trim().toUpperCase();
  return location && location.length <= 20 ? { kind: "location", location, raw } : null;
}

function parseNormalizedPayload(trimmed: string, raw: string, options?: { allowBareZone?: boolean }): QrScanEvent | null {
  if (!trimmed) return null;

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          record[k.toLowerCase()] = v;
        }
        const receiptRaw = typeof record.receipt === "string"
          ? record.receipt
          : typeof record.receiptno === "string"
            ? record.receiptno
            : "";
        if (receiptRaw.trim()) {
          const itemRaw = typeof record.item === "string" && record.item.trim() ? record.item.trim() : "";
          return { kind: "garment", receipt: receiptRaw.trim(), item: itemRaw, raw };
        }
        if (typeof record.zone === "string") {
          const z = record.zone.trim().toUpperCase();
          if (isZoneCode(z)) return { kind: "zone", zone: z, raw };
        }
        if (typeof record.location === "string") return locationEvent(record.location, raw);
      }
    } catch {
      return null;
    }
    return null;
  }

  const upper = trimmed.toUpperCase();
  const prefixed = upper.match(/^(?:K99[-_:]?)?ZONE[-_:]?([ABCD])$/);
  if (prefixed && isZoneCode(prefixed[1]!)) {
    return { kind: "zone", zone: prefixed[1]!, raw };
  }
  const koreanZone = upper.match(/^([ABCD])구역$/);
  if (koreanZone && isZoneCode(koreanZone[1]!)) {
    return { kind: "zone", zone: koreanZone[1]!, raw };
  }
  const located = upper.match(/^(?:K99[-_:]?)?LOC[-_:](.+)$/);
  if (located) return locationEvent(located[1]!, raw);
  if (options?.allowBareZone && /^[A-Z]-\d{1,3}$/.test(upper)) return locationEvent(upper, raw);
  if (options?.allowBareZone && isZoneCode(upper)) {
    return { kind: "zone", zone: upper, raw };
  }
  return null;
}

/**
 * NETUM 스캐너가 입력한 의류 태그 JSON 또는 구역 QR 문자열을 파싱한다.
 * - 의류 태그: {"receipt":"20261207033","item":"item-1"} | {"receiptNo":"20261207033","item":"item-1"}
 * - 구역 QR: {"zone":"A"} | K99-ZONE-A | ZONE-A | ZONE:A | A구역 | A (allowBareZone일 때)
 * - Windows 한글 IME 상태(두벌식 깨짐 문자열)도 QWERTY로 자동 역변환해 파싱한다.
 */
export function parseQrScanPayload(raw: string, options?: { allowBareZone?: boolean }): QrScanEvent | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const direct = parseNormalizedPayload(trimmed, trimmed, options);
  if (direct) return direct;

  // 한글 음절·자모가 포함된 경우 두벌식→영문 QWERTY 역변환 후 재파싱
  if (/[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(trimmed)) {
    const converted = koreanToQwerty(trimmed);
    if (converted !== trimmed) {
      return parseNormalizedPayload(converted, trimmed, options);
    }
  }
  return null;
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** 검색창·입력칸에 커서가 있는 상태에서 스캔된 깨진 QR 문자열을 안전하게 비우고 React 상태를 동기화한다. */
export function restoreEditableValue(target: EventTarget | null, value = ""): void {
  if (target instanceof HTMLInputElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(target, value);
    else target.value = value;
    target.dispatchEvent(new Event("input", { bubbles: true }));
  } else if (target instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (setter) setter.call(target, value);
    else target.value = value;
    target.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

export const ZONE_STYLE: Record<StorageZone, { label: string; badge: string }> = {
  A: { label: "A구역", badge: "bg-blue-100 text-blue-900 border-blue-700" },
  B: { label: "B구역", badge: "bg-emerald-100 text-emerald-900 border-emerald-700" },
  C: { label: "C구역", badge: "bg-amber-100 text-amber-950 border-amber-700" },
  D: { label: "D구역", badge: "bg-rose-100 text-rose-900 border-rose-700" },
};

export const QR_FOCUS_READY_CUSTOMER_EVENT = "k99-qr-focus-ready-customer";
export const QR_READY_FOCUS_STORAGE_KEY = "k99:qr-ready-focus";
export const QR_AUTO_READY_DELAY_MS = 4000;

export type GarmentScanAction = "auto-ready" | "open-ready-intake" | "none";

/**
 * 의류 태그 스캔 시 주문 상태에 따른 후속 액션을 판정한다.
 * - 세탁·검수(received | washing): 4초 타이머 후 완성 출고 대기(ready) 자동 전환 대상
 * - 완성 출고 대기(ready): 접수창 이동·활성화 및 해당 고객 카드 포커스/오픈 대상
 * - 보관/오류/가접수/출고완료: 자동 상태 전환 및 접수창 이동 없음
 */
export function classifyGarmentScanAction(order: {
  status: string;
  archivedAt?: string | null;
  inspectionErrorAt?: string | null;
}): GarmentScanAction {
  if (order.archivedAt || order.inspectionErrorAt) return "none";
  if (order.status === "received" || order.status === "washing") return "auto-ready";
  if (order.status === "ready") return "open-ready-intake";
  return "none";
}

export type StorageZone = "A" | "B" | "C" | "D";

export type QrScanEvent =
  | { kind: "garment"; receipt: string; item: string; raw: string }
  | { kind: "zone"; zone: StorageZone; raw: string };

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

/**
 * NETUM 스캐너가 입력한 의류 태그 JSON 또는 구역 QR 문자열을 파싱한다.
 * - 의류 태그: {"receipt":"20261207033","item":"item-1"}
 * - 구역 QR: {"zone":"A"} | K99-ZONE-A | ZONE-A | ZONE:A | A구역 | A (allowBareZone일 때)
 */
export function parseQrScanPayload(raw: string, options?: { allowBareZone?: boolean }): QrScanEvent | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.receipt === "string" && record.receipt.trim() && typeof record.item === "string" && record.item.trim()) {
          return { kind: "garment", receipt: record.receipt.trim(), item: record.item.trim(), raw: trimmed };
        }
        if (typeof record.zone === "string") {
          const z = record.zone.trim().toUpperCase();
          if (isZoneCode(z)) return { kind: "zone", zone: z, raw: trimmed };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  const upper = trimmed.toUpperCase();
  const prefixed = upper.match(/^(?:K99[-_:]?)?ZONE[-_:]?([ABCD])$/);
  if (prefixed && isZoneCode(prefixed[1]!)) {
    return { kind: "zone", zone: prefixed[1]!, raw: trimmed };
  }
  const koreanZone = upper.match(/^([ABCD])구역$/);
  if (koreanZone && isZoneCode(koreanZone[1]!)) {
    return { kind: "zone", zone: koreanZone[1]!, raw: trimmed };
  }
  if (options?.allowBareZone && isZoneCode(upper)) {
    return { kind: "zone", zone: upper, raw: trimmed };
  }
  return null;
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export const ZONE_STYLE: Record<StorageZone, { label: string; badge: string }> = {
  A: { label: "A구역", badge: "bg-blue-100 text-blue-900 border-blue-700" },
  B: { label: "B구역", badge: "bg-emerald-100 text-emerald-900 border-emerald-700" },
  C: { label: "C구역", badge: "bg-amber-100 text-amber-950 border-amber-700" },
  D: { label: "D구역", badge: "bg-rose-100 text-rose-900 border-rose-700" },
};

import { useEffect, useRef, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";

type DoctorResponse = {
  state: "ok" | "repaired" | "failed" | "local-required";
  repaired: boolean;
  repairAttempts: number;
};

type Props = {
  /** QR 연결 실패가 발생할 때마다 증가하는 시퀀스(0이면 정상 상태 — 개입 없이 숨김). */
  failureSeq: number;
  orderId: string;
  kind?: "intake" | "comparison";
  /** 방화벽 자동 복구 성공 시 기존 QR 연결을 1회만 다시 시도하는 콜백. */
  onRecovered: () => void;
};

export const MOBILE_QR_FALLBACK_MESSAGE =
  "휴대폰 QR 연결이 원활하지 않습니다. 휴대폰으로 먼저 촬영해 아래 폴더에 직접 넣어 주세요.";

const apiBase = () => `${import.meta.env.BASE_URL}api/mobile-qr-doctor`;

/**
 * 모바일 QR(TCP 47994) 외부 자가진단·복구 사이드카 UI.
 * - 정상 연결 중(failureSeq === 0)에는 아무것도 렌더링하거나 개입하지 않는다.
 * - 실패 시 백엔드 자가진단(최대 2회 방화벽 복구)을 실행하고, 복구되면 1회만 QR을 재연결한다.
 * - 복구 실패 시 무한 재시도를 멈추고 점주님 친화적 안내 문구와 [사진 폴더 열기] 버튼만 크게 표시한다.
 */
export function MobileQrDoctorSidecar({ failureSeq, orderId, kind = "intake", onRecovered }: Props) {
  const [phase, setPhase] = useState<"idle" | "checking" | "fallback">("idle");
  const [opening, setOpening] = useState(false);
  const [folderNotice, setFolderNotice] = useState<string | null>(null);
  const autoRetriedRef = useRef(false);
  const onRecoveredRef = useRef(onRecovered);
  onRecoveredRef.current = onRecovered;

  useEffect(() => {
    if (failureSeq === 0) {
      setPhase("idle");
      setFolderNotice(null);
      autoRetriedRef.current = false;
      return;
    }

    // 이미 자동 복구 후 1회 재연결을 시도했는데도 다시 실패했다면 무한 재시도를 즉시 멈춘다.
    if (autoRetriedRef.current) {
      setPhase("fallback");
      return;
    }

    let cancelled = false;
    setPhase("checking");
    setFolderNotice(null);

    void fetch(`${apiBase()}/check`, { method: "POST" })
      .then((res) => (res.ok ? (res.json() as Promise<DoctorResponse>) : Promise.reject(new Error("check-failed"))))
      .then((data) => {
        if (cancelled) return;
        if (data.state === "repaired") {
          autoRetriedRef.current = true;
          onRecoveredRef.current();
          return;
        }
        setPhase("fallback");
      })
      .catch(() => {
        if (!cancelled) setPhase("fallback");
      });

    return () => {
      cancelled = true;
    };
  }, [failureSeq]);

  const openPhotoFolder = async () => {
    if (opening) return;
    setOpening(true);
    setFolderNotice(null);
    try {
      const res = await fetch(`${apiBase()}/open-folder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, kind }),
      });
      const data = (await res.json()) as { state?: string };
      if (data.state === "opened" || data.state === "partial") {
        setFolderNotice("사진 폴더를 열었습니다.");
      } else {
        setFolderNotice("매장 PC에서 사진 폴더를 열어 주세요.");
      }
    } catch {
      setFolderNotice("사진 폴더를 열지 못했습니다.");
    } finally {
      setOpening(false);
    }
  };

  if (phase === "idle") return null;

  if (phase === "checking") {
    return (
      <div
        role="status"
        className="rounded-md bg-[hsl(42_33%_98%)] text-[hsl(222_32%_15%)] p-3 text-center text-[12px] flex items-center justify-center gap-2"
        data-testid="mobile-qr-doctor-checking"
      >
        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        <span>휴대폰 연결 상태를 확인하고 있습니다...</span>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="rounded-md border-2 border-amber-400 bg-amber-50 text-amber-950 p-3.5 text-center space-y-3"
      data-testid="mobile-qr-doctor-fallback"
    >
      <p className="text-[13px] font-semibold leading-relaxed">{MOBILE_QR_FALLBACK_MESSAGE}</p>
      <button
        type="button"
        disabled={opening}
        onClick={() => void openPhotoFolder()}
        className="w-full min-h-12 px-4 py-2.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[15px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
        data-testid="button-mobile-qr-open-folder"
      >
        <FolderOpen className="w-5 h-5 shrink-0" />
        {opening ? "사진 폴더 여는 중..." : "사진 폴더 열기"}
      </button>
      {folderNotice && <p className="text-[12px] font-medium text-amber-900">{folderNotice}</p>}
    </div>
  );
}

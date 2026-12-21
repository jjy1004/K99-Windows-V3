import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Smartphone, Cable, Wifi, Settings2 } from "lucide-react";
import { getIriunWebcamStatus, type IriunLaunchStatus } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { IRIUN_ANDROID_URL, IRIUN_OFFICIAL_URL, requestIriun } from "@/lib/iriun";

export function IriunPhoneGuide() {
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get("phone") === "1");
  const [guide, setGuide] = useState<"developer" | "connection" | null>(null);
  const developerGuide = useRef<HTMLElement>(null);
  const connectionGuide = useRef<HTMLDivElement>(null);
  const [qr, setQr] = useState("");
  const [qrError, setQrError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<IriunLaunchStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getIriunWebcamStatus()
      .then(status => { if (!cancelled) setResult(status); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void QRCode.toDataURL(IRIUN_ANDROID_URL, { width: 320, margin: 4, errorCorrectionLevel: "M" })
      .then(value => { if (!cancelled) { setQr(value); setQrError(false); } })
      .catch(() => { if (!cancelled) setQrError(true); });
    return () => { cancelled = true; };
  }, [open]);
  const check = async () => {
    if (checking) return;
    setChecking(true);
    try { setResult(await requestIriun()); }
    catch { setResult({ state: "failed", positioned: false, message: "로컬 백엔드에 연결하지 못했습니다. 매장 Windows PC에서 실행 상태를 확인해 주세요." }); }
    finally { setChecking(false); }
  };
  return <>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <button type="button" className="chip inline-flex items-center gap-2 !h-10" onClick={() => { setGuide(null); setOpen(true); }} data-testid="button-phone-guide"><Smartphone className="w-4 h-4" />촬영용 휴대폰 · 1인용 웹캠 설치</button>
      <button type="button" className="chip inline-flex items-center gap-2 !h-10" aria-haspopup="dialog" onClick={() => { setGuide("developer"); setOpen(true); }} data-testid="button-phone-developer-guide"><Settings2 className="w-4 h-4 shrink-0" />개발자 옵션 안내</button>
      <button type="button" className="chip inline-flex items-center gap-2 !h-10" aria-haspopup="dialog" onClick={() => { setGuide("connection"); setOpen(true); }} data-testid="button-phone-connection-guide"><Cable className="w-4 h-4 shrink-0" />USB / Wi-Fi 연결 안내</button>
      <button type="button" className="chip inline-flex items-center gap-2 !h-10 font-semibold" disabled={checking} onClick={() => void check()} data-testid="button-iriun-verify-now">{checking ? "Iriun 실행 상태 검증 중..." : "Iriun 실행·상태 검증"}</button>
    </div>
    {result && (
      <div role="status" className="mb-4 rounded-lg border bg-card p-3 text-[12px] space-y-1" data-testid="iriun-startup-status-box">
        <p className="font-semibold">{result.message}</p>
        <p className="text-muted-foreground num">
          상태: {result.state}
          {result.pid ? ` · PID ${result.pid}` : ""}
          {result.alreadyRunning ? " · 기존 실행 유지(중복 방지)" : ""}
          {result.reason ? ` · 사유: ${result.reason}` : ""}
          {result.executablePath ? ` · 경로: ${result.executablePath}` : ""}
        </p>
      </div>
    )}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-3xl max-h-[92dvh] overflow-y-auto bg-card" onOpenAutoFocus={e => {
        const target = guide === "developer" ? developerGuide.current : guide === "connection" ? connectionGuide.current : null;
        if (target) { e.preventDefault(); target.focus({ preventScroll: true }); target.scrollIntoView({ block: "start" }); }
      }}>
        <DialogTitle className="text-[18px]">촬영용 휴대폰 · 1인용 웹캠 설치</DialogTitle>
        <DialogDescription className="text-[12px]">사용하지 않는 구형 스마트폰을 매장 촬영용 카메라로 활용하세요. 휴대폰 앱과 Windows용 PC 프로그램을 모두 설치합니다.</DialogDescription>
        <section className="grid gap-4 sm:grid-cols-[176px_minmax(0,1fr)] rounded-lg border bg-muted/20 p-4">
          <div className="flex justify-center items-start">
            {qr ? <img src={qr} width={176} height={176} alt="Google Play의 Iriun Webcam 설치 화면으로 바로 연결되는 QR 코드" className="bg-white rounded-md" data-testid="iriun-install-qr" />
              : <p className="text-[12px] p-4">{qrError ? "QR 생성에 실패했습니다. 옆의 설치 화면 링크를 이용하세요." : "설치 QR 생성 중"}</p>}
          </div>
          <div className="space-y-2 text-[12px] leading-relaxed">
            <h3 className="text-[14px] font-semibold">1. 검색하지 말고 QR로 바로 설치</h3>
            <p>구형 Android 휴대폰의 기본 카메라로 QR을 비춘 뒤 표시되는 링크를 누르세요. Google Play의 Iriun Webcam 설치 화면으로 바로 이동하므로 앱 이름을 직접 검색할 필요가 없습니다.</p>
            <div className="flex flex-wrap gap-2">
              <a className="chip inline-flex items-center" href={IRIUN_ANDROID_URL} target="_blank" rel="noreferrer noopener" data-testid="link-iriun-android">휴대폰 설치 화면</a>
              <a className="chip inline-flex items-center" href={IRIUN_OFFICIAL_URL} target="_blank" rel="noreferrer noopener" data-testid="link-iriun-windows">공식 PC 설치 사이트</a>
            </div>
            <p className="text-muted-foreground">PC에서는 공식 사이트의 Windows용 프로그램을 설치하세요. 설치는 인터넷 연결 상태에서 먼저 마친 뒤 아래 연결 방식을 선택합니다. 구형 폰도 Google Play에서 설치가 지원되는 기기만 사용할 수 있습니다. 렌즈를 닦고 흔들리지 않게 거치해 주세요.</p>
          </div>
        </section>
        <section ref={developerGuide} tabIndex={-1} className="rounded-lg border p-4 text-[12px] leading-relaxed" data-testid="iriun-developer-guide">
          <h3 className="text-[14px] font-semibold mb-2">2. 개발자 옵션 · 충전 중 화면 유지</h3>
          <ol className="list-decimal pl-5 space-y-1">
            <li>휴대폰 설정 → 휴대전화 정보 → 소프트웨어 정보 → 빌드 번호를 7번 누릅니다. 기종에 따라 메뉴 이름이 다를 수 있습니다.</li>
            <li>설정 → 개발자 옵션 → <b>USB 디버깅 사용함</b>으로 바꿉니다. USB 유선 연결을 준비할 때 필요하며 무선 연결만 할 때는 켜둘 필요가 없습니다.</li>
            <li>개발자 옵션 → <b>충전 중 화면 켜짐 유지</b>를 켭니다. 이 설정은 전원이 공급되는 동안 적용됩니다.</li>
            <li>USB 연결 시 ‘이 컴퓨터의 USB 디버깅 허용’이 나오면 신뢰하는 매장 PC인지 확인한 뒤 허용하세요.</li>
            <li>USB 알림 → USB 사용 용도 → <b>파일 전송 / Android Auto</b>를 선택합니다. 이름과 지원 여부는 기종에 따라 다르며 충전 전용 케이블은 사용할 수 없습니다.</li>
          </ol>
        </section>
        <div ref={connectionGuide} tabIndex={-1} className="grid gap-3 sm:grid-cols-2" data-testid="iriun-connection-guide">
          <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-[12px] leading-relaxed" data-testid="iriun-usb-guide">
            <h3 className="flex items-center gap-2 font-semibold text-[14px] mb-2"><Cable className="w-4 h-4" />USB 케이블 · 유선</h3>
            <p className="font-semibold text-amber-950">비행기 모드 켜기 · Wi-Fi 끄기</p>
            <p className="mt-2">데이터 전송 가능한 USB 케이블로 매장 PC와 연결합니다. USB 디버깅을 허용하고 휴대폰 앱과 PC 프로그램을 모두 실행하세요.</p>
            <p className="mt-2">화면 밝기는 촬영 상태를 확인할 수 있는 최소 수준으로 낮춥니다. 설치·업데이트는 비행기 모드를 켜기 전에 마치세요.</p>
          </section>
          <section className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-[12px] leading-relaxed" data-testid="iriun-wifi-guide">
            <h3 className="flex items-center gap-2 font-semibold text-[14px] mb-2"><Wifi className="w-4 h-4" />Wi-Fi · 무선</h3>
            <p className="font-semibold text-emerald-950">PC 연결 케이블 사용 안 함 · Wi-Fi 켜기</p>
            <p className="mt-2">휴대폰과 PC를 같은 네트워크에 연결하고 양쪽 Iriun을 실행하세요. PC는 같은 공유기의 유선 LAN도 가능합니다. 무선 연결에는 왼쪽의 ‘Wi-Fi 끄기’를 적용하지 마세요.</p>
          </section>
        </div>
        <section className="rounded-lg border p-4 text-[12px] leading-relaxed space-y-3">
          <h3 className="font-semibold text-[14px]">영업 시작 · 유선 촬영 최소 순서</h3>
          <div className="grid gap-2 sm:grid-cols-3" aria-label="휴대폰과 PC 연결 순서 그림">
            <div className="rounded border bg-muted/30 p-3"><Cable className="w-8 h-8 mb-2" /><b>1. USB 연결</b><p>비행기 켜기 · Wi-Fi 끄기<br />파일 전송 · 디버깅 허용</p></div>
            <div className="rounded border bg-muted/30 p-3"><Smartphone className="w-8 h-8 mb-2" /><b>2. 휴대폰 앱 실행</b><p>Iriun 열기 · 렌즈 확인<br />밝기 낮추기 · 화면 유지</p></div>
            <div className="rounded border bg-muted/30 p-3"><Smartphone className="w-8 h-8 mb-2" /><b>3. PC 촬영 진입</b><p>큰 미리보기 영상 확인<br />소재·색상 → 풋스위치 촬영</p></div>
          </div>
          <p>무선 촬영이면 1번 대신 Wi-Fi를 켜고 PC와 같은 네트워크에 연결합니다. PC 프로그램 실행과 실제 영상 연결은 별개이므로 미리보기를 확인하세요.</p>
          <p><b>화면 자동 어둡게:</b> 공개된 Android 안내 화면에서는 Iriun의 <b>설정 → 화면 자동 어둡게</b> 항목이 확인됩니다. 설치한 버전에 이 항목이 보이면 켜세요. 최신 버전·모든 기기의 지원은 확인되지 않았으므로 항목이 없으면 시스템 밝기를 낮추고 충전 중 화면 유지를 사용합니다. 전원 버튼으로 잠그면 촬영이 끊길 수 있습니다.</p>
          <a className="underline" href="https://www.gsmarena.com/best_way_to_use_your_android_phone_as_a_webcam_we_test_the_apps_and_compare_the_results-news-47897.php" target="_blank" rel="noreferrer noopener">Android 설정 화면 확인 자료 · 2021년 공개 화면</a>
        </section>
        <section className="rounded-lg border bg-muted/20 p-4 space-y-2 text-[12px] leading-relaxed">
          <h3 className="font-semibold text-[14px]">3. 촬영 진입 시 PC 프로그램 확인</h3>
          <p>촬영창을 열면 Windows 로컬 백엔드가 실행 상태를 확인하고, 꺼져 있으면 Iriun을 실행합니다. 창은 오른쪽 아래에 작게 배치한 뒤 최소화하여 접수·촬영 화면을 가리지 않도록 요청합니다.</p>
          <p className="text-muted-foreground">클라우드 미리보기에서는 PC 프로그램을 실행할 수 없습니다. 프로그램 실행과 휴대폰 영상 연결은 별개이며, 촬영창에서 Iriun 영상과 선택된 카메라 이름을 확인하세요. QR 휴대폰 사진 업로드 기능과는 다른 연결 방식입니다.</p>
          <button type="button" className="chip !h-9" disabled={checking} onClick={() => void check()} data-testid="button-iriun-ensure">{checking ? "로컬 실행 상태 확인 중" : "PC 프로그램 실행·작게 배치"}</button>
          {result && <p role="status" className="rounded border bg-card p-2" data-testid="iriun-launch-result">{result.message}</p>}
        </section>
        <div className="flex justify-end"><button type="button" className="chip" onClick={() => setOpen(false)}>닫기</button></div>
      </DialogContent>
    </Dialog>
  </>;
}

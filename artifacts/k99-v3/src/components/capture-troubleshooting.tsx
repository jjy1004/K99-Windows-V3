import { useState } from "react";
import { Wrench } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const CHECKS = [
  ["PC·휴대폰 앱 실행", "PC와 휴대폰 양쪽에서 Iriun Webcam 또는 사용 중인 웹캠 앱을 켜 두세요. PC 앱에 휴대폰 영상이 들어오는지 먼저 확인하세요."],
  ["앱은 켜졌는데 영상이 없을 때", "USB 케이블을 양쪽에서 확인하세요. 충전 전용이 아닌 데이터 전송 케이블을 사용하고, 연결이 불안정하면 PC 본체 USB 포트에 다시 꽂아 보세요."],
  ["USB 촬영과 Wi-Fi 촬영 구분", "앱 설치를 마친 뒤 USB 유선 촬영에서는 휴대폰의 비행기 모드를 켜고 Wi-Fi를 끈 상태로 USB 연결을 확인하세요. 무선 촬영은 Wi-Fi를 켜고 PC와 같은 네트워크에 연결하세요. 아래 QR 촬영도 같은 Wi-Fi가 필요하므로 유선 설정과 혼동하지 마세요."],
  ["휴대폰 USB 디버깅", "안드로이드 휴대폰의 설정 → 개발자 옵션 → USB 디버깅을 켜세요. 이 PC의 USB 디버깅을 허용할지 묻는 창이 뜨면 허용하세요."],
  ["PC Iriun의 USB·연결 모드", "PC Iriun Webcam 창에서 USB 디버깅·USB 연결 모드의 선택 또는 연결 표시를 확인하세요. 선택 항목은 앱 버전에 따라 다를 수 있습니다. 해당 항목이 없으면 휴대폰의 USB 연결 허용과 PC 앱의 연결 상태를 확인하세요."],
  ["휴대폰 QR 촬영이 안 될 때", "PC와 휴대폰을 동일한 Wi-Fi에 연결하세요. 휴대폰 크롬·삼성 인터넷의 해당 페이지 카메라 권한을 ‘허용’으로 설정한 뒤 새로고침하거나 QR을 다시 스캔하세요. QR이 만료되었으면 PC에서 새 QR을 만드세요."],
];

export function CaptureTroubleshooting() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-md border-2 border-amber-300 bg-amber-100 px-2 py-1.5 text-[12px] font-bold text-slate-950"
      onClick={() => setOpen(true)} data-testid="button-capture-troubleshooting"><Wrench className="h-4 w-4" />촬영 점검/안내</button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-3xl max-h-[88dvh] overflow-y-auto" data-capture-troubleshooting data-testid="capture-troubleshooting">
        <DialogTitle>촬영·휴대폰 QR 점검 안내</DialogTitle>
        <DialogDescription>연결 방식에 맞춰 아래 순서로 확인하세요. 이 안내는 장치 설정이나 저장 경로를 자동 변경하지 않습니다.</DialogDescription>
        <ol className="space-y-3">
          {CHECKS.map(([title, detail], index) => <li key={title} className="rounded-lg border-2 border-slate-400 bg-slate-50 p-3 text-slate-950">
            <h3 className="text-[17px] font-bold">{index + 1}. {title}</h3>
            <p className="mt-1 text-[15px] font-semibold leading-relaxed">{detail}</p>
          </li>)}
        </ol>
        <button type="button" className="chip justify-center" onClick={() => setOpen(false)}>확인 · 촬영창으로</button>
      </DialogContent>
    </Dialog>
  </>;
}

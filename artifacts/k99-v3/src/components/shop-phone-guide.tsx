import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ExternalLink, MessageSquareText, Monitor, Smartphone, TriangleAlert } from "lucide-react";
import { ShopPhoneReconnectGuide } from "./shop-phone-connection-help";

export const PHONE_LINK_URL = "https://support.microsoft.com/en-us/windows/apps/phonelink/phone-link-requirements-and-setup";

export function ShopPhoneGuide() {
  const [qr, setQr] = useState("");
  const [qrErr, setQrErr] = useState(false);
  useEffect(() => {
    let off = false;
    void QRCode.toDataURL(PHONE_LINK_URL, { width: 280, margin: 3, errorCorrectionLevel: "M" })
      .then((v) => { if (!off) setQr(v); }).catch(() => { if (!off) setQrErr(true); });
    return () => { off = true; };
  }, []);
  return (
    <div className="space-y-3 text-[12.5px] leading-relaxed" data-testid="shop-phone-guide">
      <div className="grid gap-4 sm:grid-cols-[150px_minmax(0,1fr)] rounded-lg border bg-muted/20 p-4">
        <div className="flex justify-center items-start">
          {qr ? <img src={qr} width={150} height={150} alt="Microsoft 휴대폰과 연결 공식 안내 페이지 QR" className="bg-white rounded-md" data-testid="img-phonelink-qr" />
            : <p className="text-[12px] p-3">{qrErr ? "안내 QR을 만들지 못했습니다. 오른쪽 링크를 이용하세요." : "안내 QR 생성 중"}</p>}
        </div>
        <div className="space-y-2">
          <h3 className="text-[14px] font-semibold">매장 전용 휴대폰을 PC와 연결</h3>
          <p>매장 PC의 <b>Windows 휴대폰과 연결</b> 앱과 매장 휴대폰(Android)의 <b>Windows와 연결</b> 앱을 사용합니다. 왼쪽 QR은 Microsoft 공식 안내 페이지로 연결됩니다.</p>
          <a className="chip inline-flex items-center gap-1.5" href={PHONE_LINK_URL} target="_blank" rel="noreferrer noopener" data-testid="link-phonelink-official"><ExternalLink className="w-3.5 h-3.5" />Microsoft 공식 안내</a>
        </div>
      </div>
      <ol className="rounded-lg border p-4 space-y-1.5 list-decimal pl-8">
        <li><Monitor className="inline w-3.5 h-3.5 mr-1" />PC에서 시작 메뉴 → <b>휴대폰과 연결</b>을 열고 Android를 선택합니다.</li>
        <li><Smartphone className="inline w-3.5 h-3.5 mr-1" />PC 화면에 나타나는 <b>QR 코드</b>를 휴대폰의 Windows와 연결 앱으로 스캔해 로그인합니다.</li>
        <li>PC와 휴대폰은 <b>같은 Microsoft 계정</b>으로 로그인해야 합니다.</li>
        <li><MessageSquareText className="inline w-3.5 h-3.5 mr-1" />휴대폰에서 <b>메시지(SMS) 권한</b>과 연락처 권한을 허용합니다.</li>
        <li>PC와 휴대폰을 <b>같은 Wi-Fi 네트워크</b>에 둡니다. 공식 Android 기준은 Windows 10(2022년 10월 업데이트 이상) 또는 Windows 11, Android 10 이상입니다. 회사·학교 계정이나 다중 Android 프로필은 지원하지 않습니다.</li>
      </ol>
      <ShopPhoneReconnectGuide />
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-1">
        <p className="flex items-center gap-1.5 font-semibold text-amber-950"><TriangleAlert className="w-4 h-4" />알아두실 점</p>
        <p>Android 연결은 SMS·MMS를 지원합니다. K99에서 안내문을 복사한 뒤 PC의 휴대폰과 연결 → 메시지 → 새 메시지에 받는 번호를 확인하고 붙여넣어 전송합니다. 사진은 메시지 입력칸 아래 이미지 버튼에서 PC 파일을 첨부합니다. 통신사 요금·용량 제한은 별도로 확인하세요.</p>
        <p>최근 30일의 메시지가 표시되며 PC에서 메시지를 삭제할 수 없습니다. iPhone 연결은 이미지·단체 메시지가 제한되므로 이 안내와 다릅니다.</p>
        <a href="https://support.microsoft.com/en-us/windows/apps/phonelink/send-and-receive-text-messages-from-your-pc" target="_blank" rel="noreferrer noopener" className="underline">Microsoft 공식 SMS·MMS 발송 방법과 제한</a>
        <p>K99는 휴대폰과 연결의 <b>연결 상태를 확인할 수 없습니다</b>. 문자를 보내기 전 PC의 휴대폰과 연결 앱에서 직접 연결됨 표시를 확인해 주세요. K99가 문자를 대신 발송하지 않습니다.</p>
      </div>
    </div>
  );
}

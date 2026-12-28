import { useState } from "react";
import { Camera, Images } from "lucide-react";
import { useOpenLocalKakao, type Order } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { photoSrc } from "@/components/photo-manager";
import { copyCardPng } from "@/lib/card-mms";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import { errMsg, fmtDate } from "@/lib/k99";
import { beforeAfterPhotos, beforeAfterText } from "@/lib/before-after-share";

/** 저장해 둔 세탁 전후 비교 이미지를 복사해 카카오톡으로 직접 보내도록 돕는다. 자동 전송하지 않는다. */
export function BeforeAfterShare({ order, text, textBlocked, onCapture }: { order: Order; text: string; textBlocked: boolean; onCapture: () => void }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const kakao = useOpenLocalKakao();
  const photos = beforeAfterPhotos(order);
  const message = beforeAfterText(order.customerName, text);

  const send = async (url: string) => {
    setChosen(url); setBusy(true); setStatus(null);
    try {
      await copyCardPng(async () => {
        const response = await fetch(photoSrc(url));
        if (!response.ok) throw new Error("저장된 전후 사진 파일을 읽지 못했습니다. 사진 폴더를 확인해 주세요.");
        return response.blob();
      });
    } catch (e) {
      setStatus({ error: true, text: `사진을 복사하지 못했습니다. ${errMsg(e)}` });
      setBusy(false); return;
    }
    const copied = "전후 사진을 복사했습니다. 고객 대화창에서 Ctrl+V로 붙여넣고 직접 전송해 주세요.";
    try {
      const result = await kakao.mutateAsync();
      setStatus({ error: result.state === "failed", text: `${copied} ${koreanSystemMessage(result.message, "카카오톡 실행 결과를 확인해 주세요.")}` });
    } catch (e) { setStatus({ error: true, text: `${copied} 카카오톡 실행은 확인하지 못했습니다. ${errMsg(e)}` }); }
    finally { setBusy(false); }
  };
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setStatus({ error: false, text: "안내 문구를 복사했습니다. 같은 대화창에서 Ctrl+V로 붙여넣고 직접 전송해 주세요." });
    } catch { setStatus({ error: true, text: "문구를 복사하지 못했습니다. 아래 문구를 직접 선택해 복사해 주세요." }); }
  };
  const start = () => {
    setOpen(true); setStatus(null);
    if (photos[0]) void send(photos[0].url);
  };

  return <>
    <button type="button" className="chip inline-flex items-center justify-center gap-1 [word-break:keep-all] ![overflow-wrap:break-word]" disabled={busy} onClick={start} data-testid="button-send-before-after">
      <Images className="h-5 w-5 shrink-0 text-red-700" /><span>전후 사진 카톡 보내기</span>
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto bg-card text-foreground [word-break:keep-all] [overflow-wrap:break-word] [&_p]:![overflow-wrap:break-word] [&_button]:![overflow-wrap:break-word]">
        <DialogTitle>전후 사진 카톡 보내기 · {order.customerName}</DialogTitle>
        <DialogDescription>Windows 매장 PC에서 직접 보내는 기능입니다. 사진을 먼저 붙여넣어 보낸 뒤 안내 문구를 복사하세요. 자동 전송하지 않습니다.</DialogDescription>
        {!photos.length ? <div className="space-y-3" data-testid="box-before-after-empty">
          <p role="status" className="font-bold">이 접수에 저장된 세탁 전후 사진이 없습니다. 먼저 ‘세탁 전후 촬영’에서 사진을 저장해 주세요.</p>
          <button type="button" className="chip !min-h-12 w-full inline-flex items-center justify-center gap-2 font-bold" onClick={() => { setOpen(false); onCapture(); }} data-testid="button-share-go-capture">
            <Camera className="h-5 w-5 shrink-0" />세탁 전후 촬영 열기
          </button>
        </div> : <div className="space-y-3">
          {photos.length > 1 && <p className="text-sm font-semibold">저장된 전후 사진 {photos.length}장 · 한 번에 한 장씩 보냅니다. 다른 사진을 누르면 그 사진을 복사합니다.</p>}
          <div className="grid grid-cols-2 gap-2">{photos.map((photo, index) => <button type="button" key={photo.id} disabled={busy} onClick={() => void send(photo.url)} aria-pressed={chosen === photo.url}
            className={`rounded-md border-4 p-1 text-sm font-semibold ${chosen === photo.url ? "border-primary" : "border-transparent"}`} data-testid={`button-share-photo-${photo.id}`}>
            <img src={photoSrc(photo.url)} alt={`세탁 전후 사진 ${index + 1}`} className="aspect-video w-full object-contain bg-slate-100" />
            <span className="block">{index === 0 ? "최근 · " : ""}{fmtDate(photo.createdAt)}</span>
          </button>)}</div>
          <p className="whitespace-pre-wrap rounded-md border bg-muted/40 p-2 text-sm select-all" data-testid="text-before-after-message">{message}</p>
          <button type="button" className="chip !min-h-12 w-full font-bold" disabled={busy || textBlocked} onClick={() => void copyText()} data-testid="button-copy-before-after-text">안내 문구 복사</button>
          {textBlocked && <p className="text-sm text-destructive">작성 중인 안내 문구의 금액 경고를 먼저 확인해 주세요.</p>}
        </div>}
        {status && <p role={status.error ? "alert" : "status"} className={`rounded-md border-2 p-3 text-sm font-semibold ${status.error ? "border-red-700 bg-red-50 text-red-950" : "border-green-700 bg-green-50 text-green-950"}`} data-testid="text-before-after-status">{status.text}</p>}
        <button type="button" className="chip" onClick={() => setOpen(false)}>닫기</button>
      </DialogContent>
    </Dialog>
  </>;
}

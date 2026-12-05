import { useRef, useState } from "react";
import { Download, Image } from "lucide-react";
import { useGetVoucherCertificate, getGetVoucherCertificateQueryKey } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { errMsg, won } from "@/lib/k99";
import { voucherCustomerName, voucherCertificateDate, voucherThanks, voucherCertificateText } from "@/lib/voucher-certificate";
import { MessageActions } from "./message-actions";
import { useWorkspace } from "@/hooks/use-k99";
import { cardPng, copyCardPng } from "@/lib/card-mms";

export function VoucherCertificateDialog({ customerId, open, onOpenChange }: { customerId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);
  const card = useRef<HTMLElement>(null);
  const image = () => cardPng(card.current);
  const ws = useWorkspace();
  const query = useGetVoucherCertificate(customerId, { query: {
    queryKey: getGetVoucherCertificateQueryKey(customerId), enabled: open,
    staleTime: 0, refetchOnMount: "always", refetchInterval: open ? 10000 : false,
  }, request: { cache: "no-store" } });
  const data = query.data;
  const disabled = !data || query.isError || query.isFetching || exporting;
  const exportCard = async (action: "save" | "image" | "text") => {
    if (!data || disabled) return;
    setExporting(true);
    try {
      if (action === "text") {
        await navigator.clipboard.writeText(voucherCertificateText(data));
        toast({ title: "안내 텍스트를 복사했습니다", description: "문자·카카오톡에 붙여넣어 직접 보내세요. 자동 발송하지 않습니다." });
      } else if (action === "image") {
        await copyCardPng(image);
        toast({ title: "확인서 이미지를 복사했습니다", description: "카드 전체의 가로 640px PNG입니다. 문자·MMS 또는 카카오톡 대화에 붙여넣어 주세요." });
      } else {
        const blob = await image();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `정액권_잔액확인서_${data.customerName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")}_${data.issuedDate}.png`;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        toast({ title: "확인서 이미지 저장을 요청했습니다", description: "PNG 이미지로 저장합니다." });
      }
    } catch (e) {
      toast({ variant: "destructive", title: "확인서 내보내기 실패", description: errMsg(e) });
    } finally { setExporting(false); }
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg max-h-[92dvh] overflow-y-auto bg-card">
      <DialogTitle className="text-[17px]">정액권 잔액 확인서</DialogTitle>
      <DialogDescription className="text-[12px]">고객님과 기준 날짜·현재 잔액을 담은 확인서입니다. 저장·복사 후 직접 보내실 수 있습니다.</DialogDescription>
      {query.isLoading && <p role="status" className="p-5 text-center text-[13px]">최신 정액권 잔액을 확인하고 있습니다.</p>}
      {query.isError && <div role="alert" className="rounded-md border p-3 text-[13px]">확인서를 불러오지 못했습니다. 기존 숫자로 대체하지 않습니다.
        <button type="button" className="chip ml-2" onClick={() => query.refetch()}>다시 시도</button>
      </div>}
      {data && !query.isError && <article ref={card} className="overflow-hidden rounded-xl border border-[#d7d2c8] bg-[#f5f2eb] text-[#223350]" data-testid="voucher-certificate-card">
        <header className="border-b-4 border-[#c4a565] bg-[#223350] p-5 text-white">
          <p className="break-all text-[12px] text-[#e1c78f]">{data.storeName}</p>
          <h3 className="mt-2 text-[22px] font-semibold">정액권 잔액 확인서</h3>
        </header>
        <div className="space-y-4 p-5">
          <dl className="grid gap-3 border-b border-[#d7d2c8] pb-4">
            <div><dt className="text-[12px] text-[#6a7080]">고객 이름</dt><dd className="mt-1 break-all text-[18px] font-semibold" data-testid="certificate-customer">{voucherCustomerName(data)}</dd></div>
            <div><dt className="text-[12px] text-[#6a7080]">기준 날짜</dt><dd className="mt-1 num text-[14px]" data-testid="certificate-date">{voucherCertificateDate(data)}</dd></div>
          </dl>
          <div className="rounded-lg bg-[#e9ede9] p-4"><p className="text-[12px] text-[#3e655b]">현재 남은 잔액</p><p className="mt-1 text-[30px] font-semibold num text-[#204f43]" data-testid="text-voucher-balance">{won(data.balance)}</p></div>
          <p className="text-[14px] leading-relaxed break-words" data-testid="certificate-thanks">{voucherThanks(data)}</p>
        </div>
      </article>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={disabled} className="chip !h-11 !px-1 text-[12px] inline-flex items-center justify-center gap-1 whitespace-nowrap" onClick={() => void exportCard("save")} data-testid="button-save-voucher-image"><Download className="w-4 h-4 shrink-0" />이미지 저장</button>
        <button type="button" disabled={disabled} className="chip !h-11 !px-1 text-[12px] inline-flex items-center justify-center gap-1 whitespace-nowrap" onClick={() => void exportCard("image")} data-testid="button-copy-voucher-image"><Image className="w-4 h-4 shrink-0" />첨부 이미지 복사</button>
      </div>
      {data && !query.isError && <MessageActions recipient={ws.data?.customers.find(c => c.id === customerId)?.phone ?? ""} text={voucherCertificateText(data)} image={image} disabled={disabled} hideCopyButtons cardMms />}
      <p className="text-[11px] text-muted-foreground">문자·MMS는 확인서 이미지를 첨부하도록 시도합니다. 카카오톡은 문구와 이미지를 복사해 직접 붙여넣으세요. 자동 전송하지 않습니다. 이미지 복사는 브라우저 권한에 따라 제한될 수 있습니다.</p>
      <div className="flex justify-end"><button type="button" className="chip" onClick={() => onOpenChange(false)} data-testid="button-balance-close">닫기</button></div>
    </DialogContent>
  </Dialog>;
}

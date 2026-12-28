import { useRef, useState } from "react";
import { Wrench } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetCaptureCompletionQueryKey, getWorkspace, useGetCaptureCompletion, usePrintSilentItemTag, useReprintSilentItemTag } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { download, errMsg } from "@/lib/k99";
import { silentTagPages } from "@/lib/silent-tag-image";
import { singleItemTagHtml, tagItemStamp } from "@/lib/single-item-tag";
import { POWER_RESET, SLOW_PRINT_MS, SPOOLER_COMMANDS, SPOOLER_RESET_CMD } from "@/lib/tag-recovery";

export function TagRecoveryButton({ orderId, onOpenChange, className = "chip" }: { orderId: string; onOpenChange?: (open: boolean) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const change = (next: boolean) => { setOpen(next); onOpenChange?.(next); };
  return <>
    <button type="button" className={`${className} inline-flex items-center justify-center gap-1.5 font-bold`} onClick={() => change(true)} data-testid="button-tag-recovery">
      <Wrench className="h-5 w-5 shrink-0" />태그 미발행 조치
    </button>
    {open && <TagRecoveryDialog orderId={orderId} onClose={() => change(false)} />}
  </>;
}

function TagRecoveryDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const completion = useGetCaptureCompletion(orderId, { query: { queryKey: getGetCaptureCompletionQueryKey(orderId), refetchInterval: 2000, retry: false } });
  const issue = usePrintSilentItemTag(), reprint = useReprintSilentItemTag(), queries = useQueryClient(), { toast } = useToast();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const lock = useRef(false);
  const order = completion.data?.order;
  const units = completion.data?.tagUnits ?? [];

  const copy = async () => {
    try { await navigator.clipboard.writeText(SPOOLER_COMMANDS); toast({ title: "스풀러 리셋 명령을 복사했습니다" }); }
    catch { toast({ variant: "destructive", title: "복사하지 못했습니다", description: "명령을 직접 선택해 복사해 주세요." }); }
  };
  const print = async (itemId: string, unitIndex: number, again: boolean) => {
    if (lock.current || !order) return;
    if (again && !window.confirm("이 태그의 실물이 나오지 않은 것을 확인했나요?\n이미 나왔다면 같은 태그가 2장이 됩니다.")) return;
    lock.current = true; setBusy(`${itemId}:${unitIndex}`); setMessage(null);
    const slow = window.setTimeout(() => setMessage({ error: true, text: `${POWER_RESET} 출력 응답이 늦어지고 있습니다.` }), SLOW_PRINT_MS);
    try {
      const workspace = await getWorkspace();
      const current = workspace.orders.find(value => value.id === orderId);
      const item = current?.items.find(value => value.id === itemId);
      if (!current || !item) throw new Error("접수 정보를 다시 확인해 주세요.");
      const pages = await silentTagPages(singleItemTagHtml(current, itemId, workspace.settings), { labelPrinter: workspace.settings.labelPrinter });
      const request = { id: orderId, itemId, data: { silent: true as const, pages, itemStamp: tagItemStamp(item), unitIndex } };
      const result = await (again ? reprint : issue).mutateAsync(request);
      if (result.state !== "submitted" && result.state !== "already-submitted") throw new Error(result.message);
      setMessage({ error: false, text: `${item.name} ${unitIndex}번 태그를 Windows에 보냈습니다. 실물이 나왔는지 확인해 주세요.` });
    } catch (e) { setMessage({ error: true, text: `${POWER_RESET} ${errMsg(e)}` }); }
    finally {
      window.clearTimeout(slow);
      lock.current = false; setBusy("");
      void queries.invalidateQueries({ queryKey: getGetCaptureCompletionQueryKey(orderId) });
    }
  };

  return <Dialog open onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto bg-card text-foreground">
      <DialogTitle>태그 미발행 조치</DialogTitle>
      <DialogDescription>위에서부터 순서대로 진행해 주세요.</DialogDescription>
      <p className="rounded-md border-2 border-red-800 bg-red-50 p-3 text-[18px] font-black text-red-900">{POWER_RESET}</p>
      <ol className="space-y-3 text-[14px]">
        <li className="rounded-md border p-3"><h3 className="font-bold">① 프린터 전원 10초 리셋</h3>
          <p>전원을 끄고 10초 기다린 뒤 다시 켭니다. 용지와 USB 연결도 확인합니다.</p></li>
        <li className="rounded-md border p-3 space-y-2"><h3 className="font-bold">② 그래도 안 나오면 인쇄 대기열(스풀러) 리셋</h3>
          <p className="font-semibold text-red-800">이 PC의 모든 프린터 대기 작업(영수증 포함)이 지워집니다.</p>
          <p>파일을 받아 마우스 오른쪽 버튼 → ‘관리자 권한으로 실행’하거나, 관리자 명령 프롬프트에 아래 세 줄을 차례로 입력합니다.</p>
          <pre className="whitespace-pre-wrap break-all rounded bg-slate-900 p-2 text-[13px] text-white select-all" data-testid="text-spooler-commands">{SPOOLER_COMMANDS}</pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="chip" onClick={() => download("K99_인쇄대기열_리셋.cmd", SPOOLER_RESET_CMD, "application/octet-stream")} data-testid="button-spooler-download">리셋 파일 받기</button>
            <button type="button" className="chip" onClick={() => void copy()} data-testid="button-spooler-copy">명령 복사</button>
          </div></li>
        <li className="rounded-md border p-3 space-y-2"><h3 className="font-bold">③ 프린터를 켜고 10초 뒤 재발행</h3>
          <p>밀려 있던 자동 태그가 저절로 나올 수 있으니 1분쯤 확인한 뒤, 안 나온 태그만 누르세요.</p>
          {completion.isError ? <p role="alert" className="text-destructive">발행 상태를 불러오지 못했습니다. 창을 다시 열어 주세요.</p>
            : !order ? <p>발행 상태를 불러오는 중입니다.</p>
            : <ul className="space-y-1">{units.map(unit => {
              const name = order.items.find(value => value.id === unit.itemId)?.name ?? "";
              const again = unit.state !== "available", key = `${unit.itemId}:${unit.unitIndex}`;
              return <li key={key} className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{name} {unit.unitIndex}번 · {unit.state === "submitted" ? "보냄" : unit.state === "uncertain" ? "확인 필요" : "미발행"}</span>
                <button type="button" className="chip font-bold" disabled={!!busy} onClick={() => void print(unit.itemId, unit.unitIndex, again)} data-testid={`button-recovery-print-${unit.itemId}-${unit.unitIndex}`}>
                  {busy === key ? "보내는 중" : again ? "다시 발행" : "발행"}
                </button>
              </li>;
            })}</ul>}
          {message && <p role={message.error ? "alert" : "status"} className={`font-bold ${message.error ? "text-red-800" : "text-emerald-900"}`} data-testid="text-recovery-message">{message.text}</p>}
        </li>
      </ol>
      <button type="button" className="chip" disabled={!!busy} onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}

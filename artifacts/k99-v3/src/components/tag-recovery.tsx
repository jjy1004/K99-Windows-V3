import { useRef, useState } from "react";
import { Wrench } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetCaptureCompletionQueryKey, getWorkspace, useGetCaptureCompletion, usePrintSilentItemTag, useReprintSilentItemTag } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/k99";
import { silentTagPages } from "@/lib/silent-tag-image";
import { singleItemTagHtml, tagItemStamp } from "@/lib/single-item-tag";
import { POWER_RESET, SLOW_PRINT_MS, SPOOLER_COMMANDS } from "@/lib/tag-recovery";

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

/** 조치 팝업과 검수 카드 재발행 창이 같은 발행 규칙을 쓴다. 누를 때마다 한 장만 보낸다. */
export function useTagUnitPrint(orderId: string) {
  const completion = useGetCaptureCompletion(orderId, { query: { queryKey: getGetCaptureCompletionQueryKey(orderId), refetchInterval: 2000, retry: false } });
  const issue = usePrintSilentItemTag(), reprint = useReprintSilentItemTag(), queries = useQueryClient();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const lock = useRef(false);
  const order = completion.data?.order;
  const units = completion.data?.tagUnits ?? [];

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

  return { order, units, failed: completion.isError, busy, message, print };
}

export function TagUnitRows({ order, units, failed, busy, message, print }: ReturnType<typeof useTagUnitPrint>) {
  return <>
          {failed ? <p role="alert" className="text-destructive">발행 상태를 불러오지 못했습니다. 창을 다시 열어 주세요.</p>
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
  </>;
}

function TagRecoveryDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const tags = useTagUnitPrint(orderId), { busy } = tags, { toast } = useToast();
  const [copyFailed, setCopyFailed] = useState(false);

  const copy = async () => {
    try { await navigator.clipboard.writeText(SPOOLER_COMMANDS); setCopyFailed(false); toast({ title: "명령을 복사했습니다" }); }
    catch { setCopyFailed(true); toast({ variant: "destructive", title: "복사하지 못했습니다", description: "표시된 명령을 직접 선택해 복사해 주세요." }); }
  };
  return <Dialog open onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogContent className="max-w-2xl max-h-[90dvh] gap-2 overflow-y-auto bg-card p-4 text-foreground [word-break:keep-all] [overflow-wrap:break-word]">
      <DialogTitle>태그 미발행 조치</DialogTitle>
      <DialogDescription className="sr-only">프린터 전원과 인쇄 대기열을 차례로 초기화한 뒤 다시 발행합니다.</DialogDescription>
      <p className="rounded-md border-2 border-red-800 bg-red-50 px-3 py-2 text-[18px] font-black text-red-900">{POWER_RESET}</p>
      <ol className="space-y-1 text-[15px] font-bold ![overflow-wrap:break-word]" data-testid="list-spooler-steps">
        <li>① [명령 복사] 버튼 클릭</li>
        <li>② 키보드 Win + R → cmd 입력 → Ctrl + Shift + Enter (허용 창에서 ‘예’)</li>
        <li>③ 검은 창에서 Ctrl + V → Enter</li>
        <li>④ 10초 뒤 아래 [발행] 버튼 클릭</li>
      </ol>
      <p className="text-[13px] font-semibold text-red-800">영수증 등 이 PC의 모든 인쇄 대기 작업이 지워집니다.</p>
      <button type="button" className="chip font-bold" onClick={() => void copy()} data-testid="button-spooler-copy">명령 복사</button>
      {copyFailed && <pre className="whitespace-pre-wrap break-all rounded bg-slate-900 p-2 text-[13px] text-white select-all" data-testid="text-spooler-commands">{SPOOLER_COMMANDS}</pre>}
      <div className="max-h-[22dvh] overflow-y-auto text-[14px]" data-testid="box-recovery-units"><TagUnitRows {...tags} /></div>
      <button type="button" className="chip" disabled={!!busy} onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}

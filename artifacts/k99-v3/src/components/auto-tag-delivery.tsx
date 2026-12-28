import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useClaimAutoTag, useGetPendingAutoTags, useGetOrderAutoTags, getGetPendingAutoTagsQueryKey, getGetCaptureCompletionQueryKey, usePrintSilentAutoTag } from "@workspace/api-client-react";
import { errMsg } from "@/lib/k99";
import { useWorkspace } from "@/hooks/use-k99";
import { useToast } from "@/hooks/use-toast";
import { POWER_RESET, SLOW_PRINT_MS } from "@/lib/tag-recovery";
import { AUTO_TAG_READY_EVENT, isXprinterLabelPrinter, silentTagPages } from "@/lib/silent-tag-image";

/** 휴대폰 촬영도 접수 PC에서 처리한다. 여러 창이 있어도 서버가 자동 저장 요청을 한 곳에만 배정한다. */
export function AutoTagDelivery() {
  const qc = useQueryClient();
  const labelPrinter = useWorkspace().data?.settings.labelPrinter;
  const isXprinter = isXprinterLabelPrinter(labelPrinter);
  const pending = useGetPendingAutoTags({ query: { refetchInterval: 2000, retry: false } });
  const { mutateAsync: claim } = useClaimAutoTag();
  const { mutateAsync: print } = usePrintSilentAutoTag();
  const running = useRef(false);
  const queuedDuringRun = useRef(false);
  const retryAt = useRef(new Map<string, number>());
  const issuedItemKeys = useRef(new Set<string>());
  const warnedTags = useRef(new Set<string>());
  const { toast } = useToast();
  const refetchRef = useRef(pending.refetch);
  refetchRef.current = pending.refetch;

  // Xprinter 모드에서 첫 촬영 저장 직후 2초 폴링을 기다리지 않고 즉시 대기열을 깨운다.
  useEffect(() => {
    if (!isXprinter) return;
    const onReady = () => {
      if (running.current) {
        queuedDuringRun.current = true;
      } else {
        void refetchRef.current();
      }
    };
    window.addEventListener(AUTO_TAG_READY_EVENT, onReady);
    return () => window.removeEventListener(AUTO_TAG_READY_EVENT, onReady);
  }, [isXprinter]);

  useEffect(() => {
    if (!pending.data?.length) return;
    const tags = pending.data.filter(tag => {
      if ((retryAt.current.get(tag.id) ?? 0) > Date.now()) return false;
      if (isXprinter && issuedItemKeys.current.has(`${tag.orderId}:${tag.itemId}`)) return false;
      return true;
    });
    if (!tags.length) return;
    if (running.current) {
      queuedDuringRun.current = true;
      return;
    }
    running.current = true;
    queuedDuringRun.current = false;
    void (async () => {
      for (const tag of tags) {
        const itemKey = `${tag.orderId}:${tag.itemId}`;
        if (isXprinter && issuedItemKeys.current.has(itemKey)) continue;
        let claimed = false;
        let shouldRelease = false;
        try {
          const result = await claim({ id: tag.id });
          if (result.claimed) {
            claimed = true;
            shouldRelease = true;
            if (!result.html || !result.filename) throw new Error("태그 문서 응답을 확인할 수 없습니다. 촬영창에서 문서를 다시 받아 주세요.");
            const pages = await silentTagPages(result.html, { labelPrinter });
            const slow = window.setTimeout(() => toast({ variant: "destructive", title: POWER_RESET, description: `${tag.itemName} 태그 출력이 늦어지고 있습니다.` }), SLOW_PRINT_MS);
            const printed = await print({ id: tag.id, data: { silent: true, pages } }).finally(() => window.clearTimeout(slow));
            shouldRelease = printed.state === "failed" || printed.state === "not-installed";
            if (printed.state !== "submitted" && printed.state !== "already-submitted") throw new Error(printed.message);
            retryAt.current.delete(tag.id);
            if (isXprinter) issuedItemKeys.current.add(itemKey);
            // 열린 촬영창에서만 확정을 판단한다. 상태 조회 실패로 라벨을 재전송하지 않는다.
            void qc.invalidateQueries({ queryKey: getGetCaptureCompletionQueryKey(tag.orderId) })
              .catch(error => console.warn("K99 라벨 발행 보존 · 촬영창 상태 조회 재시도 필요", errMsg(error)));
          }
        } catch (e) {
          if (claimed && shouldRelease) {
            const base = (import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
            void fetch(`${base}api/auto-tags/${encodeURIComponent(tag.id)}/release`, { method: "POST" }).catch(() => undefined);
          }
          retryAt.current.set(tag.id, Date.now() + 60000);
          // 60초마다 다시 시도하므로 태그 한 건당 한 번만 화면에 알린다.
          if (!warnedTags.current.has(tag.id)) {
            warnedTags.current.add(tag.id);
            toast({ variant: "destructive", title: POWER_RESET, description: `${tag.itemName} 태그가 출력되지 않았습니다. ${errMsg(e)}` });
          }
          console.warn("K99 촬영 태그 무인 출력 확인 필요", { tagId: tag.id, message: errMsg(e) });
        }
      }
    })().finally(() => {
      running.current = false;
      const shouldRefetchNow = queuedDuringRun.current;
      queuedDuringRun.current = false;
      if (shouldRefetchNow) {
        void pending.refetch();
      } else {
        void qc.invalidateQueries({ queryKey: getGetPendingAutoTagsQueryKey() });
      }
    });
  }, [pending.data, pending.dataUpdatedAt, claim, print, qc, isXprinter, labelPrinter, toast]);
  return null;
}

export function AutoTagHistory({ orderId, itemId, open }: { orderId: string; itemId: string; open: boolean }) {
  const tags = useGetOrderAutoTags(orderId, { query: { enabled: open, refetchInterval: open ? 2000 : false } });
  const itemTags = tags.data?.filter(tag => tag.itemId === itemId) ?? [];
  return <section className="rounded-md border border-white/15 p-3 text-[11.5px]" data-testid="auto-tag-history">
    <h3 className="font-semibold mb-1">첫 촬영 자동 태그 · 30mm</h3>
    {tags.isError ? <p>태그 발행 기록을 불러오지 못했습니다.</p>
      : itemTags.length ? itemTags.map(tag => <div key={tag.id}>
        <p className="opacity-75 break-words">발행 소재 {tag.material} · 색상 {tag.color}</p>
        <a className="inline-block mt-2 underline underline-offset-4" href={tag.documentUrl} download data-testid={`link-auto-tag-${tag.id}`}>발행한 문서 다시 받기</a>
      </div>) : null}
  </section>;
}

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetMessageHistoryQueryKey, useGetMessageHistory, useRecordMessageHistory, type MessageHistoryInput, type MessageHistoryRecord } from "@workspace/api-client-react";
import { errMsg, uid } from "@/lib/k99";
import { messageTitle, hasMessagePlaceholders } from "@workspace/k99-core/policies";
import { useMessageTemplates } from "@/hooks/use-message-templates";

export function MessageHistoryList({ rows }: { rows: MessageHistoryRecord[] }) {
  const { settings } = useMessageTemplates({});
  return <div className="space-y-2 text-xs">{rows.length === 0 ? <p className="text-muted-foreground">발송 완료 확인 기록이 없습니다. 미기록이 실제 미발송을 뜻하지는 않습니다.</p> : rows.map(r => <details key={r.id} className="rounded border p-2">
    <summary className="cursor-pointer">{new Date(r.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · {r.channel === "sms" ? "문자·MMS" : "카카오톡"} · {messageTitle(settings, r.kind)}</summary>
    <p className="mt-2 whitespace-pre-wrap break-words">{r.text}</p><p className="mt-1 text-muted-foreground">수신 번호 {r.recipient} · 작업자 완료 확인 시각이며 통신사 송신 결과가 아닙니다.</p>
  </details>)}</div>;
}
export function MessageHistoryPanel({ orderId, kind, text, recipient }: { orderId: string; kind: MessageHistoryInput["kind"] | null; text: string; recipient: string }) {
  const q = useGetMessageHistory({ query: { refetchInterval: 10000 } }), save = useRecordMessageHistory(), qc = useQueryClient();
  const [channel, setChannel] = useState<"sms" | "kakao">("sms"), [status, setStatus] = useState("");
  const request = useRef(uid());
  useEffect(() => { request.current = uid(); setStatus(""); }, [orderId, kind, text, recipient, channel]);
  const blocked = !kind || !text.trim() || hasMessagePlaceholders(text);
  const confirm = async () => {
    if (blocked || save.isPending || !kind || !window.confirm("외부 문자·카카오톡에서 실제로 전송을 마쳤나요?\n전송 준비·복사만 한 경우 취소하세요. 완료 확인 시각과 본문을 기록합니다.")) return;
    try {
      await save.mutateAsync({ data: { requestId: request.current, orderId, kind, text, recipient, channel, confirmed: true } });
      await qc.invalidateQueries({ queryKey: getGetMessageHistoryQueryKey() });
      setStatus("작업자의 발송 완료 확인을 기록했습니다. 같은 확인을 다시 누르면 중복 기록하지 않습니다.");
    } catch (e) { setStatus(errMsg(e)); }
  };
  return <details className="space-y-2 rounded border p-3" data-testid="message-history-panel">
    <summary className="cursor-pointer text-sm font-semibold">발송 이력 · 실제 전송 후 완료 확인</summary>
    <p className="text-xs text-muted-foreground">대화창 준비·복사는 발송으로 기록하지 않습니다. 외부 앱에서 전송한 다음 아래 버튼을 누르세요.</p>
    <div className="flex flex-wrap gap-2">
      <select className="field !w-auto text-xs" aria-label="발송 완료 채널" value={channel} onChange={e => setChannel(e.target.value as "sms" | "kakao")}><option value="sms">문자·MMS</option><option value="kakao">카카오톡</option></select>
      <button type="button" className="chip" disabled={blocked || save.isPending} onClick={() => void confirm()} data-testid="button-confirm-message-sent">실제 발송 완료 확인·기록</button>
    </div>
    {status && <p className="text-xs" role="status">{status}</p>}
    {q.isLoading ? <p className="text-xs">발송 이력 조회 중…</p> : q.isError ? <button type="button" className="chip" onClick={() => void q.refetch()}>이력 조회 실패 · 다시 시도</button> : <MessageHistoryList rows={(q.data ?? []).filter(r => r.orderId === orderId)} />}
  </details>;
}

import { useState } from "react";
import type { ManualTagSheet } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function ManualTagGuide() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="chip !h-10" onClick={() => setOpen(true)} data-testid="button-manual-tag-guide">수기택 그림 설명</button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg bg-card">
        <DialogTitle>수기택 그림 설명</DialogTitle>
        <DialogDescription>수기 접수번호-품목번호를 수기택에 적습니다. 고객 카드에는 수기 접수번호와 세탁물별 번호만 표시합니다.</DialogDescription>
        <div className="grid grid-cols-2 gap-3 text-center">
          {[["1-1", "첫 번째 세탁물"], ["1-2", "두 번째 세탁물"]].map(([number, label]) => <div key={number} className="rounded-xl border-2 border-primary bg-accent p-5"><div className="mx-auto mb-4 h-3 w-3 rounded-full border-2 border-primary" /><strong className="num text-3xl">{number}</strong><p className="mt-3 text-sm">{label}</p></div>)}
        </div>
        <p className="text-sm leading-relaxed">앞 숫자 1은 수기 접수번호, 뒤 숫자는 해당 접수의 세탁물 번호입니다. 새 접수는 같은 고객도 다음 번호를 사용합니다. 품목 추가·수량 증가를 저장하면 번호를 이어서 배정하며, 수량이 2점이면 각각 다른 번호를 씁니다.</p>
        <p className="text-xs text-muted-foreground">번호를 수정하지 않고 저장하면 현재 다음 번호를 유지합니다. 이미 사용한 번호는 건너뛰며, 과거에 배정된 수기택·접수번호는 바꾸지 않습니다. 고객 카드나 접수 화면의 [태그 발행]에서 실제 배정 번호를 확인하세요.</p>
        <button className="chip" type="button" onClick={() => setOpen(false)}>닫기</button>
      </DialogContent>
    </Dialog>
  </>;
}

export function ManualTagDialog({ sheet, onClose }: { sheet: ManualTagSheet | null; onClose: () => void }) {
  const isNumber = sheet?.tagKind === "number";
  const allNumbers = sheet?.items.flatMap(i => i.numbers) ?? [];
  const rangeText = allNumbers.length > 1 ? `${allNumbers[0]}~${allNumbers[allNumbers.length - 1]}` : `${allNumbers[0] ?? sheet?.customerNumber ?? ""}`;
  return <Dialog open={!!sheet} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-xl max-h-[85dvh] overflow-y-auto bg-card">
      <DialogTitle>{isNumber ? "번호 택 순번" : "수기택 번호"} · {sheet?.customerName}</DialogTitle>
      <DialogDescription>
        {isNumber
          ? `번호 택 ${rangeText} (총 ${allNumbers.length}벌 · 하이픈 없음 · 실물 태그 미출력). 다시 열어도 기존 번호를 유지합니다.`
          : `수기 접수번호 ${sheet?.customerNumber} · 배정된 번호를 수기택에 적으세요. 다시 열어도 기존 번호를 유지합니다.`}
      </DialogDescription>
      {sheet && <table className="w-full text-sm" data-testid="table-manual-tags"><thead><tr className="border-b"><th className="p-2 text-left">세탁물</th><th className="p-2 text-left">{isNumber ? "번호 택 순번 (1~10,000)" : "수기 접수번호-품목번호"}</th></tr></thead><tbody>{sheet.items.map(item => <tr key={item.itemId} className="border-b"><td className="p-2">{item.itemName}</td><td className="p-2 num font-semibold"><span className="flex flex-wrap gap-2">{item.numbers.length ? item.numbers.map(number => <span key={number} className="rounded border px-2 py-1" data-testid={`manual-tag-piece-${number}`}>{number}</span>) : "미배정"}</span></td></tr>)}</tbody></table>}
      <button type="button" className="chip" onClick={onClose}>닫기</button>
    </DialogContent>
  </Dialog>;
}

export const normalizeImportHeader = (value: string) => {
  const raw = value.normalize("NFKC").toLowerCase();
  const plain = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "");
  return plain(raw.replace(/\([^)]*\)|\[[^\]]*\]/g, "")) || plain(raw);
};
export const CUSTOMER_IMPORT_SLOTS = [
  { label: "이름", aliases: ["이름", "고객명", "고객성명", "성명", "성함", "회원명", "고객", "name", "customername"] },
  { label: "전화번호", aliases: ["전화번호", "전화", "휴대폰", "휴대폰번호", "연락처", "휴대전화", "휴대전화번호", "핸드폰번호", "핸드폰", "전화번호1", "phone", "mobile", "tel"] },
  { label: "주소", aliases: ["주소", "고객주소", "거주지", "도로명주소", "address"] },
  { label: "비고·특이사항", aliases: ["특이사항", "메모", "고객특이사항", "고객메모", "비고", "비고특이사항", "특이사항비고", "비고사항", "참고사항", "note", "memo"] },
  { label: "최근 접수일", aliases: ["최근접수일", "최근방문일", "최종접수일", "최종방문일", "접수일", "접수일자", "접수날짜", "방문일", "방문일자", "방문날짜"], historyKey: "createdAt" },
  { label: "품목", aliases: ["품목", "품목명", "세탁물", "세탁물명", "세탁품목", "세탁품명", "가장최근세탁품목", "최근세탁품목", "최근품목", "item"], historyKey: "itemName" },
  { label: "수량", aliases: ["수량", "점수", "벌수", "품목수량", "세탁물수량", "의류수량", "quantity"], historyKey: "quantity" },
  { label: "세탁비·품목금액", aliases: ["금액", "품목금액", "품목합계", "세탁비", "세탁금액", "amount"], historyKey: "amount" },
  { label: "진행 상태", aliases: ["상태", "진행상태", "세탁상태", "출고상태", "구분", "수거출고완료여부", "출고완료여부", "수거완료여부", "수령완료여부", "출고여부", "수거여부", "수령여부", "status"], historyKey: "status" },
  { label: "접수번호", aliases: ["접수번호", "접수번호원본", "원접수번호", "거래번호", "접수no"], historyKey: "reference" },
] as const;

export function importStatusText(value: string): string {
  if (!value) return "확인 불가";
  const known = ["가접수", "draft", "세탁전", "접수", "검수", "검수대기", "세탁검수", "접수완료", "received",
    "세탁중", "세탁", "washing", "완성", "완료", "완성대기", "완성출고대기", "출고대기", "미출고", "ready",
    "출고", "출고완료", "수령완료", "미수거", "미수령", "수거완료", "delivered"];
  return known.includes(normalizeImportHeader(value)) ? value : `확인 불가 (원본: ${value})`;
}

export function customerColumns(header: string[], strict = false): number[] {
  const normalized = header.map(normalizeImportHeader);
  return CUSTOMER_IMPORT_SLOTS.map(slot => {
    const indices = normalized.flatMap((h, i) => (slot.aliases as readonly string[]).includes(h) ? [i] : []);
    if (indices.length > 1 && strict) throw Error(`${slot.label} 후보가 여러 개입니다. 사용할 열을 선택하세요.`);
    return indices.length === 1 ? indices[0]! : -1;
  });
}

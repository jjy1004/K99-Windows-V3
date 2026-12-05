import type { VoucherCertificate, VoucherDailyTransaction } from "@workspace/api-client-react";
import { won } from "./k99";

export function firstPurchaseLabel(data: VoucherCertificate) {
  if (data.firstPurchaseAmount !== null) return won(data.firstPurchaseAmount);
  return data.purchaseStatus === "not-purchased" ? "구매 기록 없음" : "기존 구매 기록 미확인";
}

export function voucherTransactionLines(entry: VoucherDailyTransaction) {
  const at = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).format(new Date(entry.at));
  return [
    `${at} · ${entry.amount < 0 ? "차감" : "증가"} ${won(Math.abs(entry.amount))}`,
    `${entry.itemBasis === "current-order" ? "현재 접수 참고 품목" : "원장 항목"}: ${entry.description}`,
    entry.balanceBefore !== null && entry.balanceAfter !== null
      ? `잔액 흐름: ${won(entry.balanceBefore)} → ${won(entry.balanceAfter)}`
      : "잔액 흐름: 기록 미확인",
  ];
}

/** 화면·텍스트·이미지가 같은 명세를 사용하며 품목 단가로 원장 차감액을 재계산하지 않는다. */
export function dailyVoucherLines(data: VoucherCertificate) {
  if (!data.dailyTransactions) return ["당일 차감 명세", "당일 명세를 불러오지 못했습니다. 다시 조회해 주세요."];
  return [
    "당일 차감 명세",
    ...(!data.dailyTransactions.some(e => e.amount < 0) ? ["당일 차감 내역이 없습니다."] : []),
    ...(data.dailyTransactions.some(e => e.amount > 0) ? ["잔액 흐름 확인을 위해 충전·환원 등 증가 기록도 함께 표시합니다."] : []),
    ...data.dailyTransactions.flatMap(e => ["", ...voucherTransactionLines(e)]),
    ...(data.dailyNotice ? ["", data.dailyNotice] : []),
  ];
}

export function voucherCustomerName(data: VoucherCertificate) {
  const name = data.customerName.trim();
  return name.endsWith("님") ? name : `${name}님`;
}

export function voucherCertificateDate(data: VoucherCertificate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data.issuedDate);
  return match ? `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일` : data.issuedDate;
}

export function voucherThanks(data: VoucherCertificate) {
  return `K99 세탁의 품격을 이용해 주셔서 감사합니다. ${voucherCertificateDate(data)} 기준 사용 가능한 잔액입니다.`;
}

export function voucherCertificateText(data: VoucherCertificate) {
  return [
    `[${data.storeName}] 정액권 잔액 확인서`,
    voucherCustomerName(data),
    `현재 남은 잔액: ${won(data.balance)}`,
    "",
    voucherThanks(data),
  ].join("\n");
}

export async function voucherCertificatePng(data: VoucherCertificate): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 브라우저에서는 확인서 이미지를 만들 수 없습니다.");
  const font = '"IBM Plex Sans KR", sans-serif';
  ctx.font = `500 20px ${font}`;
  const lines = [voucherThanks(data)].flatMap(value => {
    const wrapped: string[] = [];
    let line = "";
    for (const char of value) {
      if (char === "\n") { wrapped.push(line); line = ""; continue; }
      if (line && ctx.measureText(line + char).width > 544) { wrapped.push(line); line = ""; }
      line += char;
    }
    wrapped.push(line);
    return wrapped;
  });
  const height = 410 + lines.length * 32 + 48;
  canvas.height = height;
  const text = (value: string, x: number, y: number, size: number, color: string, weight = 500, maxWidth = 544) => {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, maxWidth);
  };
  ctx.fillStyle = "#f5f2eb"; ctx.fillRect(0, 0, 640, height);
  ctx.fillStyle = "#223350"; ctx.fillRect(0, 0, 640, 130);
  ctx.fillStyle = "#c4a565"; ctx.fillRect(0, 130, 640, 5);
  text(data.storeName, 48, 43, 22, "#e1c78f");
  text("정액권 잔액 확인서", 48, 98, 34, "#ffffff", 700);
  text(voucherCustomerName(data), 48, 196, 32, "#223350", 700);
  text(voucherCertificateDate(data), 48, 236, 22, "#536174");
  ctx.fillStyle = "#e9ede9"; ctx.fillRect(48, 267, 544, 110);
  text("현재 남은 잔액", 68, 303, 22, "#3e655b");
  text(won(data.balance), 68, 353, 43, "#204f43", 700, 500);
  lines.forEach((line, index) => text(line, 48, 420 + index * 32, 20, "#223350"));
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("확인서 이미지 생성에 실패했습니다.")), "image/png"));
}

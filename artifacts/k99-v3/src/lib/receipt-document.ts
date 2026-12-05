import { PAY_LABEL, receiptHtml, won } from "./k99";
import type { StoreSettings } from "@workspace/api-client-react";
export type ReceiptData = Parameters<typeof receiptHtml>[0];
export function receiptText(order: ReceiptData, settings: StoreSettings) {
  return [
    `[${settings.storeName}] 접수증${order.number === "미저장" ? " · 미저장 미리보기" : ""}`,
    `접수 번호: ${order.number}`,
    `접수 날짜: ${new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul" }).format(new Date(order.createdAt))}`,
    `고객: ${order.customerName} · ${order.customerPhone}`,
    ...order.items.flatMap(item => [
      `${item.name} · 단가 ${won(item.price)} × ${item.quantity}점 = ${won(item.price * item.quantity)}`,
      ...([item.material, item.color, item.note].some(Boolean) ? [[item.material, item.color, item.note].filter(Boolean).join(" · ")] : []),
    ]),
    ...(order.discountAmount ? [`할인 전 ${won(order.subtotal ?? order.total + order.discountAmount)} / 할인${order.discountRate !== undefined ? ` ${order.discountRate}%` : ""} ${won(order.discountAmount)}`] : []),
    `합계: ${won(order.total)} · 결제: ${PAY_LABEL[order.paymentMethod] ?? "결제 방식 확인 필요"}`,
    ...(order.note ? [`메모: ${order.note}`] : []),
    ...(settings.phone ? [`문의: ${settings.phone}`] : []),
  ].join("\n");
}
export async function receiptPng(order: ReceiptData, settings: StoreSettings): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("문서 이미지를 만들 수 없습니다.");
  canvas.width = 900;
  const font = '25px "IBM Plex Sans KR",sans-serif';
  ctx.font = font;
  const lines: string[] = [];
  for (const paragraph of receiptText(order, settings).split("\n")) {
    let row = "";
    for (const c of Array.from(paragraph)) {
      if (ctx.measureText(row + c).width > 780) { lines.push(row); row = c; }
      else row += c;
    }
    lines.push(row);
  }
  canvas.height = 140 + lines.length * 38;
  if (canvas.height > 20000) throw new Error("접수증이 MMS 이미지 한도를 초과합니다. 기존 접수증 파일 저장을 이용해 주세요.");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#223350"; ctx.fillRect(0, 0, 900, 20);
  ctx.font = font; ctx.fillStyle = "#17263c"; ctx.textBaseline = "top";
  lines.forEach((line, index) => ctx.fillText(line, 60, 70 + index * 38));
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("접수증 이미지 생성에 실패했습니다.")), "image/png"));
}

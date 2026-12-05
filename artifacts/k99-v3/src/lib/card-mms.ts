import { toCanvas } from "html-to-image";

export const MMS_CARD_WIDTH = 640;

/** 텍스트 입력란이 아닌, 화면에 렌더링된 카드 요소 전체를 PNG로 만든다. */
export async function cardPng(card: HTMLElement | null): Promise<Blob> {
  if (!card?.isConnected) throw new Error("카드가 아직 준비되지 않았습니다. 문서가 표시된 뒤 다시 시도해 주세요.");
  await card.ownerDocument.fonts.ready;
  const rect = card.getBoundingClientRect();
  const width = Math.ceil(rect.width);
  const height = Math.ceil(Math.max(rect.height, card.scrollHeight));
  if (!width || !height) throw new Error("카드 크기를 확인할 수 없습니다.");
  const outputHeight = Math.ceil(height * MMS_CARD_WIDTH / width);
  if (outputHeight > 16000) throw new Error("카드가 너무 길어 한 장의 MMS 이미지로 만들 수 없습니다. 내역을 확인해 주세요.");
  const scale = outputHeight <= 8000 ? 2 : 1;
  const rendered = await toCanvas(card, {
    width, height, canvasWidth: MMS_CARD_WIDTH * scale, canvasHeight: outputHeight * scale,
    pixelRatio: 1, skipAutoScale: true, skipFonts: true,
    style: { margin: "0", maxHeight: "none" },
  });
  const canvas = document.createElement("canvas");
  canvas.width = MMS_CARD_WIDTH;
  canvas.height = outputHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("카드 이미지를 만들 수 없습니다.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(rendered, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === "image/png") resolve(blob);
    else reject(new Error("카드 PNG 생성에 실패했습니다. 다른 형식으로 대체하지 않았습니다."));
  }, "image/png"));
}

export function cardSmsTarget(recipient: string, text: string) {
  const input = recipient.trim();
  let phone = input.replace(/[\s()+-]/g, "");
  if (/^(?:82|0082)1/.test(phone)) phone = "0" + phone.replace(/^(?:0082|82)/, "");
  if (/^0100000/.test(phone)) return { kind: "temporary" as const, message: "임시 번호(010-0000-…)입니다. 실제 고객 휴대폰 번호를 확인해 주세요. 대화창을 열지 않았습니다." };
  if (!/^01(?:0\d{8}|[16789]\d{7,8})$/.test(phone)) return { kind: "invalid" as const, message: "정상적인 고객 휴대폰 번호를 확인해 주세요. 대화창을 열지 않았습니다." };
  return { kind: "ready" as const, uri: `sms:${phone}?body=${encodeURIComponent(text)}` };
}

export async function copyCardPng(image: () => Promise<Blob>) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    throw new Error("PNG 이미지 복사를 지원하지 않거나 클립보드 권한이 없습니다. 브라우저 권한을 확인해 주세요.");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": image().then(blob => {
    if (blob.type !== "image/png") throw new Error("PNG 카드 이미지만 복사할 수 있습니다.");
    return blob;
  }) })]);
}

/** 두 카드 모달 전용. 서버·DB·전송 버튼을 사용하지 않는다. */
export async function prepareCardMms(recipient: string, text: string, image: () => Promise<Blob>) {
  const target = cardSmsTarget(recipient, text);
  if (target.kind !== "ready") return target.message;
  await copyCardPng(image);
  const link = document.createElement("a");
  link.href = target.uri;
  link.hidden = true;
  document.body.appendChild(link);
  try { link.click(); } finally { link.remove(); }
  return "카드 전체를 가로 640px PNG로 복사하고 문자 대화·본문 열기를 요청했습니다. Windows의 sms 기본 앱이 ‘휴대폰과 연결’인지 확인하세요. 대화창에서 Ctrl+V로 이미지를 붙여넣고 전송은 직접 확인해 주세요.";
}

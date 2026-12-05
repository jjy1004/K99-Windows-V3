import { inflateSync } from "node:zlib";
import { fail } from "./k99-types";

/** Canvas PNG만 수용한다. 사진이나 도형을 서버에서 재해석하지 않는다. */
export function comparisonPng(dataUrl: string) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw fail("비교 결과는 PNG 이미지여야 합니다.");
  const bytes = Buffer.from(match[1]!, "base64");
  if (bytes.length > 4 * 1024 * 1024 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])))
    throw fail("4MB 이하의 올바른 비교 PNG가 필요합니다.");
  let offset = 8, channels = 0, ended = false;
  const image: Buffer[] = [];
  while (offset + 12 <= bytes.length) {
    const n = bytes.readUInt32BE(offset);
    if (n > bytes.length - offset - 12) throw fail("비교 PNG가 손상되었습니다.");
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + n);
    if (pngCrc(bytes.subarray(offset + 4, offset + 8 + n)) !== bytes.readUInt32BE(offset + 8 + n))
      throw fail("비교 PNG의 무결성을 확인하지 못했습니다.");
    if (offset === 8 && type !== "IHDR") throw fail("PNG 머리글이 필요합니다.");
    if (type === "IHDR") {
      if (offset !== 8 || n !== 13 || data.readUInt32BE(0) !== 1200 || data.readUInt32BE(4) !== 840 ||
          data[8] !== 8 || ![2,6].includes(data[9]!) || data[10] !== 0 || data[11] !== 0 || data[12] !== 0)
        throw fail("비교 이미지는 1200×840 PNG 형식으로 만들어 주세요.");
      channels = data[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") image.push(data);
    else if (type === "IEND") {
      if (n !== 0 || offset + 12 !== bytes.length) throw fail("PNG 끝부분이 올바르지 않습니다.");
      ended = true; break;
    }
    offset += n + 12;
  }
  if (!ended || !channels || !image.length) throw fail("완성된 PNG 이미지가 필요합니다.");
  try {
    const stride = 1200 * channels + 1, size = stride * 840;
    const raw = inflateSync(Buffer.concat(image), { maxOutputLength: size });
    if (raw.length !== size) throw new Error("size");
    for (let row = 0; row < 840; row++) if (raw[row * stride]! > 4) throw new Error("filter");
  } catch { throw fail("비교 PNG의 이미지 데이터를 읽지 못했습니다."); }
  return bytes;
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function pngCrc(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const b of data) crc = table[(crc ^ b) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

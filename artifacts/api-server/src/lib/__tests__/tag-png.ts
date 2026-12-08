import { crc32, deflateSync } from "node:zlib";
export function tagPng() {
  const chunk = (name: string, body: Buffer) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length); out.write(name, 4); body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
    return out;
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(354); header.writeUInt32BE(709, 4); header[8] = 8; header[9] = 6;
  const pixels = Buffer.alloc((354 * 4 + 1) * 709, 255);
  for (let y = 0; y < 709; y++) pixels[y * (354 * 4 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}

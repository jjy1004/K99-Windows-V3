import { crc32, inflateSync } from "node:zlib";

/** 헤더만 위조한 PNG가 출력 시작·불명확 기록으로 남지 않도록 전송 전에 검사한다. */
export function completeTagPng(image: Buffer): boolean {
  try {
    let offset = 8, header: Buffer | undefined, palette = false, ended = false, dataEnded = false;
    const data: Buffer[] = [];
    while (offset + 12 <= image.length) {
      const size = image.readUInt32BE(offset), name = image.toString("ascii", offset + 4, offset + 8);
      if (offset + size + 12 > image.length || !/^[A-Za-z]{4}$/.test(name)) return false;
      if (crc32(image.subarray(offset + 4, offset + 8 + size)) !== image.readUInt32BE(offset + 8 + size)) return false;
      const body = image.subarray(offset + 8, offset + 8 + size);
      if (!header && name !== "IHDR") return false;
      if (name === "IHDR") {
        if (header || size !== 13) return false;
        header = body;
      } else if (name === "PLTE") {
        if (palette || data.length || !size || size > 768 || size % 3) return false;
        palette = true;
      } else if (name === "IDAT") {
        if (dataEnded) return false;
        data.push(body);
      } else if (name === "IEND") {
        if (size || !data.length || offset + 12 !== image.length) return false;
        ended = true; break;
      } else {
        if (/^[A-Z]/.test(name)) return false;
        if (data.length) dataEnded = true;
      }
      offset += size + 12;
    }
    if (!header || !ended) return false;
    const depth = header[8], color = header[9], interlace = header[12];
    const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
    const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    if (!depths[color]?.includes(depth) || header[10] || header[11] || interlace > 1 || (color === 3 && !palette)) return false;
    const width = header.readUInt32BE(0), height = header.readUInt32BE(4);
    if (width !== 354 || (height !== 531 && height !== 709)) return false;
    const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
    const rows: number[] = [];
    for (const [x, y, dx, dy] of passes) {
      const w = Math.ceil((width - x) / dx), h = Math.ceil((height - y) / dy);
      if (w > 0 && h > 0) rows.push(...Array<number>(h).fill(1 + Math.ceil(w * channels[color] * depth / 8)));
    }
    const expected = rows.reduce((sum, row) => sum + row, 0);
    const raw = inflateSync(Buffer.concat(data), { maxOutputLength: expected });
    if (raw.length !== expected) return false;
    let at = 0;
    for (const row of rows) { if (raw[at] > 4) return false; at += row; }
    return true;
  } catch { return false; }
}

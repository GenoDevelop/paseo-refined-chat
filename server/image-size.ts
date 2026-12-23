export function readImageSize(bytes: Buffer, kind: string): { width: number; height: number } | null {
  if (kind === "png" && bytes.length >= 24 && bytes.readUInt32BE(12) === 0x49484452) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }

  if (kind === "gif" && bytes.length >= 10) {
    return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }

  if (kind === "bmp" && bytes.length >= 26) {
    return { width: bytes.readInt32LE(18), height: Math.abs(bytes.readInt32LE(22)) };
  }

  if ((kind === "jpg" || kind === "jpeg") && bytes.length > 4) {
    // Walk the marker chain to the first frame header: the dimensions live
    // there, not in the file header, and the chain length varies with how much
    // metadata the encoder wrote.
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at += 1;
        continue;
      }
      const marker = bytes[at + 1] ?? 0;
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8;
      if (isFrame) {
        return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
    return null;
  }

  if (kind === "webp" && bytes.length >= 30 && bytes.toString("latin1", 12, 16) === "VP8X") {
    // The extended header stores each dimension minus one, in 24 bits.
    const width = 1 + (bytes.readUIntLE(24, 3) & 0xffffff);
    const height = 1 + (bytes.readUIntLE(27, 3) & 0xffffff);
    return { width, height };
  }

  if (kind === "svg") {
    const head = bytes.toString("utf8", 0, Math.min(bytes.length, 2048));
    const box = head.match(/viewBox\s*=\s*"[\d.\-\s]*?([\d.]+)[\s,]+([\d.]+)\s*"/);
    if (box) {
      return { width: Math.round(Number(box[1])), height: Math.round(Number(box[2])) };
    }
  }

  return null;
}

/** Optical marker from clarity-bench clock mode; never accepts pixels without CRC. */
export function decodeLatencyCode(data: Uint8Array): { unixMs: number; frame: number } | null {
  if (data.length !== 12 || data[0] !== 0xD3 || data[1] !== 0xA7) return null;
  let crc = 0xFFFF;
  for (let i = 0; i < 10; i++) {
    crc ^= data[i]! << 8;
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xFFFF;
  }
  if (crc !== (data[10]! << 8 | data[11]!)) return null;
  let unixMs = 0; for (let i = 2; i < 8; i++) unixMs = unixMs * 256 + data[i]!;
  return { unixMs, frame: data[8]! << 8 | data[9]! };
}
export function readLatencyCode(ctx: CanvasRenderingContext2D): { unixMs: number; frame: number } | null {
  if (ctx.canvas.width < 200 || ctx.canvas.height < 120) return null;
  const pixels = ctx.getImageData(16, ctx.canvas.height - 76, 160, 60).data;
  const bytes = new Uint8Array(12);
  for (let bit = 0; bit < 96; bit++) {
    const x = bit % 16 * 10 + 5, y = Math.floor(bit / 16) * 10 + 5;
    const offset = (y * 160 + x) * 4;
    const brightness = (pixels[offset]! + pixels[offset + 1]! + pixels[offset + 2]!) / 3;
    if (brightness > 80 && brightness < 175) return null;
    if (brightness >= 175) bytes[bit >> 3]! |= 1 << (7 - bit % 8);
  }
  return decodeLatencyCode(bytes);
}

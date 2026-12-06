import { describe, expect, it } from "vitest";
import { decodeLatencyCode } from "./latencyCode";
const vector = new Uint8Array([0xD3,0xA7,0x01,0xA2,0x3E,0x8B,0xCC,0x35,0x12,0x34,0xB9,0x91]);
describe("optical latency marker", () => {
  it("matches the Rust wire vector, independently checked with Python binascii.crc_hqx", () => {
    expect(decodeLatencyCode(vector)).toEqual({ unixMs: 1_796_345_678_901, frame: 0x1234 });
  });
  it("rejects wrong dimensions, arbitrary content and every single-bit corruption", () => {
    expect(decodeLatencyCode(new Uint8Array(11))).toBeNull();
    for (let bit = 0; bit < 96; bit++) { const data = vector.slice(); data[bit >> 3]! ^= 1 << (bit % 8); expect(decodeLatencyCode(data)).toBeNull(); }
  });
});

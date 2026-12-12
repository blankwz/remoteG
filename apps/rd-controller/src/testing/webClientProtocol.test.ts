import { describe, expect, it } from "vitest";
import { parseVideoHeader as parseControllerVideoHeader } from "../video/decoder";
import {
  CHANNEL_CTRL,
  CHANNEL_MEDIA,
  FLAG_KEYFRAME,
  MAX_CHUNK_BYTES,
  VIDEO_HEADER_LEN,
  WebRtcReassembler,
  chunkMessage,
  decodeImaAdpcm,
  extractHevcCodecFromAnnexB,
  formatDeviceCode,
  mapCanvasPoint,
  parseVideoHeader as parseWebVideoHeader,
} from "../../../rd-web/protocol.js";
import { WebRemoteTransport } from "../../../rd-web/transport.js";

describe("rd-web binary protocol parity", () => {
  it("matches controller parseVideoHeader across codecs and flags", () => {
    const buf = new ArrayBuffer(VIDEO_HEADER_LEN);
    const view = new DataView(buf);
    view.setBigUint64(0, 0x1122334455667788n, true);
    view.setUint32(8, 99, true);
    view.setBigUint64(12, 123456789n, true);
    // flags: bit7=1(codec present), codecId=2(HEVC_444 -> 2<<1=4), bit0=1(keyframe) => 0x85
    view.setUint8(20, 0x85);
    view.setUint32(21, 8192, true);

    expect(parseWebVideoHeader(buf)).toEqual(parseControllerVideoHeader(buf));
    expect(() => parseWebVideoHeader(new ArrayBuffer(20))).toThrow(/too short/);
  });

  it("chunks and reassembles out-of-order 9-byte WebRTC frames", () => {
    const payload = new Uint8Array(50 * 1024);
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] = i % 251;
    }
    const chunks = chunkMessage(7, CHANNEL_MEDIA | FLAG_KEYFRAME, payload);
    expect(chunks.length).toBe(Math.ceil(payload.length / MAX_CHUNK_BYTES));
    const r = new WebRtcReassembler();
    expect(r.pushChunk(chunks[2])).toBeNull();
    expect(r.pushChunk(chunks[0])).toBeNull();
    expect(r.pushChunk(chunks[0])).toBeNull();
    expect(r.pushChunk(chunks[3])).toBeNull();
    const done = r.pushChunk(chunks[1]);
    expect(done).not.toBeNull();
    expect(done?.msgId).toBe(7);
    expect(done?.channelFlags).toBe(CHANNEL_MEDIA | FLAG_KEYFRAME);
    expect(done?.payload).toEqual(payload);

    const small = new Uint8Array([1, 2, 3, 4]);
    const single = chunkMessage(8, CHANNEL_CTRL, small);
    expect(single.length).toBe(1);
    expect(r.pushChunk(single[0])?.payload).toEqual(small);
  });

  it("decodes IMA-ADPCM 4:1 blocks and extracts HEVC SPS + 9-digit code", () => {
    expect(decodeImaAdpcm(new Uint8Array([1, 2]), 2).length).toBe(0);
    // 2 channels * 4-byte header + 2 data bytes (4 nibbles = 2 stereo frames)
    const adpcm = new Uint8Array([
      0x00, 0x10, 0x00, 0x00, // L pred=4096, idx=0
      0x00, 0xf0, 0x00, 0x00, // R pred=-4096, idx=0
      0x21, 0x43,
    ]);
    const pcm = decodeImaAdpcm(adpcm, 2);
    expect(pcm.length).toBe(6);
    expect(pcm[0]).toBeCloseTo(4096 / 32768, 4);
    expect(pcm[1]).toBeCloseTo(-4096 / 32768, 4);

    const spsAu = new Uint8Array([
      0x00, 0x00, 0x00, 0x01,
      0x42, 0x01,
      0x01, 0x01, 0x60, 0x00, 0x00, 0x00,
      0x90, 0x00, 0x00, 0x00, 0x00, 0x00,
      153,
    ]);
    expect(extractHevcCodecFromAnnexB(spsAu)).toBe("hvc1.1.6.L153.B0");
    expect(formatDeviceCode("601550599")).toBe("601 550 599");
  });

  it("maps object-fit: contain canvas coordinates accurately across letterbox and pillarbox", () => {
    // 1920x1080 video inside 960x740 canvas (scale=0.5, drawW=960, drawH=540, offsetY=100)
    expect(mapCanvasPoint(480, 370, { left: 0, top: 0, width: 960, height: 740 }, 1920, 1080)).toEqual({
      x: 960,
      y: 540,
    });
    // Click in top letterbox bar clamps cleanly to y=0
    expect(mapCanvasPoint(100, 20, { left: 0, top: 0, width: 960, height: 740 }, 1920, 1080)).toEqual({
      x: 200,
      y: 0,
    });
    // Zero-size guard
    expect(mapCanvasPoint(10, 10, { left: 0, top: 0, width: 0, height: 0 }, 1920, 1080)).toBeNull();
  });

  it("chunks control bytes via sendControlBytes and forwards trickle ICE candidates", async () => {
    const sent: Uint8Array[] = [];
    const seenIce: unknown[] = [];
    const transport = new WebRemoteTransport({
      onIceCandidate: (c) => seenIce.push(c),
    });

    // 未打开控制通道时安全返回 false
    expect(transport.sendControlBytes(new Uint8Array([1, 2, 3]))).toBe(false);

    transport.ctrlDc = {
      readyState: "open",
      bufferedAmount: 0,
      send: (buf: Uint8Array) => sent.push(buf),
    } as unknown as RTCDataChannel;

    const payload = new Uint8Array(32 * 1024 + 11);
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] = (i * 7) % 256;
    }
    expect(transport.sendControlBytes(payload)).toBe(true);
    expect(sent.length).toBeGreaterThan(1);
    for (const frame of sent) {
      expect(frame.byteLength).toBeLessThanOrEqual(9 + MAX_CHUNK_BYTES);
    }

    const r = new WebRtcReassembler();
    let merged: Uint8Array | null = null;
    for (const frame of sent) {
      const msg = r.pushChunk(frame);
      if (msg) {
        expect(msg.channelFlags).toBe(CHANNEL_CTRL);
        merged = msg.payload;
      }
    }
    expect(merged).toEqual(payload);

    // 验证 startWebRtcP2p 注册了 onicecandidate 并透传 Candidate JSON
    const origRtc = (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection;
    type MockPc = {
      onicecandidate: ((ev: { candidate: { toJSON: () => unknown } | null }) => void) | null;
    };
    let capturedPc: MockPc | null = null;
    class MockPeerConnection {
      oniceconnectionstatechange: (() => void) | null = null;
      onicecandidate: ((ev: { candidate: { toJSON: () => unknown } | null }) => void) | null = null;
      constructor() {
        capturedPc = this;
      }
      createDataChannel() {
        return { readyState: "connecting", binaryType: "arraybuffer", close() {} };
      }
      async createOffer() {
        return { type: "offer", sdp: "v=0" };
      }
      async setLocalDescription() {}
      close() {}
    }
    (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection = MockPeerConnection;
    try {
      await transport.startWebRtcP2p();
      const pc = capturedPc as MockPc | null;
      pc?.onicecandidate?.({
        candidate: { toJSON: () => ({ candidate: "candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host" }) },
      });
      expect(seenIce).toEqual([
        { candidate: "candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host" },
      ]);
    } finally {
      transport.close();
      (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection = origRtc;
    }
  });
});

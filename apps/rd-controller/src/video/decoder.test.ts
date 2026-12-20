/**
 * 帧头解析单测（T-005）：字节布局必须与 05_api/协议契约.md §3 逐字段一致
 * （u64 LE window_id, u32 LE seq, u64 pts_us, u8 flags(bit0=key), u32 LE len）。
 * 另含 codec string 选择（444 协商命中映射 High 4:4:4，未知值回退 420），
 * 以及 resetForKeyframe 契约（P0-3 后台标签降流的恢复路径）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AV1_CODEC,
  H264_CODEC_420,
  H264_CODEC_444,
  HEVC_CODEC,
  VIDEO_HEADER_LEN,
  H264Decoder,
  codecStringFor,
  extractHevcCodecFromAnnexB,
  extractHevcSpsInfoFromAnnexB,
  parseVideoHeader,
} from "./decoder";

interface HeaderInput {
  windowId: bigint;
  seq: number;
  ptsUs: bigint;
  flags: number;
  payloadLen: number;
}

function buildHeader(input: HeaderInput): ArrayBuffer {
  const buf = new ArrayBuffer(VIDEO_HEADER_LEN);
  const view = new DataView(buf);
  view.setBigUint64(0, input.windowId, true);
  view.setUint32(8, input.seq, true);
  view.setBigUint64(12, input.ptsUs, true);
  view.setUint8(20, input.flags);
  view.setUint32(21, input.payloadLen, true);
  return buf;
}

function buildFrame(input: HeaderInput, au: Uint8Array): ArrayBuffer {
  const buf = new Uint8Array(VIDEO_HEADER_LEN + au.length);
  buf.set(new Uint8Array(buildHeader(input)), 0);
  buf.set(au, VIDEO_HEADER_LEN);
  return buf.buffer;
}

const SAMPLE: HeaderInput = {
  windowId: 0x0102030405060708n,
  seq: 0x0a0b0c0d,
  ptsUs: 1234567n,
  flags: 0x01,
  payloadLen: 4096,
};

describe("parseVideoHeader", () => {
  it("parses a keyframe header per 05_api §3 layout", () => {
    const header = parseVideoHeader(
      buildFrame(SAMPLE, new Uint8Array(SAMPLE.payloadLen)),
    );
    expect(header.windowId).toBe(0x0102030405060708n);
    expect(header.seq).toBe(0x0a0b0c0d);
    expect(header.ptsUs).toBe(1234567n);
    expect(header.keyframe).toBe(true);
    expect(header.payloadLen).toBe(4096);
  });

  it("flags non-key frames when bit0 is clear", () => {
    const header = parseVideoHeader(buildHeader({ ...SAMPLE, flags: 0x00 }));
    expect(header.keyframe).toBe(false);
  });

  it("parses actual codecs without changing keyframe or payload fields", () => {
    for (const [id, codec] of ["H264_420","H264_444","HEVC_444","AV1"].entries()) {
      const h=parseVideoHeader(buildHeader({...SAMPLE,flags:0x81|(id<<1)}));
      expect(h.codec).toBe(codec);
      expect(h.keyframe).toBe(true);
      expect(h.payloadLen).toBe(SAMPLE.payloadLen);
    }
    expect(parseVideoHeader(buildHeader(SAMPLE)).codec).toBeUndefined();
    expect(()=>parseVideoHeader(buildHeader({...SAMPLE,flags:0x88}))).toThrow("unknown video codec");
  });

  it("ignores reserved flag bits when codec metadata is absent", () => {
    const header = parseVideoHeader(buildHeader({ ...SAMPLE, flags: 0x7e }));
    expect(header.keyframe).toBe(false);
    const header2 = parseVideoHeader(buildHeader({ ...SAMPLE, flags: 0x7f }));
    expect(header2.keyframe).toBe(true);
  });

  it("keeps u64 precision for max window_id and pts_us", () => {
    const header = parseVideoHeader(
      buildHeader({
        ...SAMPLE,
        windowId: 0xffffffffffffffffn,
        ptsUs: 0xffffffffffffffffn,
      }),
    );
    expect(header.windowId).toBe(0xffffffffffffffffn);
    expect(header.ptsUs).toBe(0xffffffffffffffffn);
  });

  it("rejects buffers shorter than 25 bytes", () => {
    expect(() => parseVideoHeader(new ArrayBuffer(VIDEO_HEADER_LEN - 1))).toThrow(
      /too short/,
    );
    expect(() => parseVideoHeader(new ArrayBuffer(0))).toThrow(/too short/);
  });

  it("does not treat header-only buffer as an error", () => {
    const header = parseVideoHeader(buildHeader(SAMPLE));
    expect(header.payloadLen).toBe(SAMPLE.payloadLen);
  });
});

describe("codecStringFor", () => {
  it("maps H264_444 ack codec to High 4:4:4 codec string", () => {
    expect(codecStringFor("H264_444")).toBe(H264_CODEC_444);
    expect(codecStringFor("H264_444")).toBe("avc1.F40033");
  });

  it("keeps 420 baseline for H264_420 ack codec", () => {
    expect(codecStringFor("H264_420")).toBe(H264_CODEC_420);
    expect(codecStringFor("H264_420")).toBe("avc1.42E033");
  });

  it("maps HEVC_444 and AV1 to 4K@144Hz WebCodecs codec strings", () => {
    expect(codecStringFor("HEVC_444")).toBe(HEVC_CODEC);
    expect(codecStringFor("AV1")).toBe(AV1_CODEC);
  });

  it("falls back to 420 for unknown / unsupported / empty ack codecs", () => {
    for (const codec of ["unknown(99)", "", "h264_444"]) {
      expect(codecStringFor(codec)).toBe(H264_CODEC_420);
    }
  });

  it("falls back to 420 when ack (or codec field) is absent", () => {
    expect(codecStringFor(null)).toBe(H264_CODEC_420);
    expect(codecStringFor(undefined)).toBe(H264_CODEC_420);
  });
});

/**
 * resetForKeyframe（P0-3 后台标签降流）。
 *
 * node 环境无 WebCodecs：以最小替身替换全局 VideoDecoder/EncodedVideoChunk，
 * 驱动 push() 验证恢复路径的核心不变量——「跳帧后参考链已断，重置后的
 * delta 必须丢弃，直到下个 keyframe 才续播」，否则切回标签会先渲染一段
 * 参考帧缺失的花屏。
 */

/** 替身解码器：记录 decode 的 chunk 类型，供断言。 */
class StubVideoDecoder {
  static readonly all: StubVideoDecoder[] = [];
  readonly decoded: string[] = [];

  decodeQueueSize = 0;
  constructor(readonly cfg: { output: (f: unknown) => void; error: (e: unknown) => void }) {
    StubVideoDecoder.all.push(this);
  }

  configure(_config: VideoDecoderConfig): void {}
  reset(): void {}

  decode(chunk: { type: string }): void {
    this.decoded.push(chunk.type);
  }

  close(): void {}
}

class StubEncodedVideoChunk {
  readonly type: string;
  readonly timestamp: number;
  constructor(desc: { type: string; timestamp: number; data: Uint8Array }) {
    this.type = desc.type;
    this.timestamp = desc.timestamp;
  }
}

/** 安装全局替身（decoder.ts 在构造时才引用全局符号）。 */
function installStubs(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  g.VideoDecoder = StubVideoDecoder;
  g.EncodedVideoChunk = StubEncodedVideoChunk;
}

/** 构造一帧完整视频数据（25B 头 + 4B AU 假负载）。 */
function videoFrame(keyframe: boolean): ArrayBuffer {
  return buildFrame({ ...SAMPLE, flags: keyframe ? 1 : 0, payloadLen: 4 }, new Uint8Array(4));
}

function makeDecoder(): { decoder: H264Decoder; stub: StubVideoDecoder } {
  const decoder = new H264Decoder(
    {} as HTMLCanvasElement,
    (_stats: import("./decoder").DecodeStats) => undefined,
  );
  const stub = StubVideoDecoder.all[StubVideoDecoder.all.length - 1];
  if (stub === undefined) {
    throw new Error("stub decoder 未注册");
  }
  return { decoder, stub };
}

beforeEach(() => {
  StubVideoDecoder.all.length = 0;
  installStubs();
});

describe("H264Decoder.resetForKeyframe（P0-3 恢复路径）", () => {
  it("正常收流：keyframe 先行，delta 依序解码", () => {
    const { decoder, stub } = makeDecoder();
    decoder.push(videoFrame(true));
    decoder.push(videoFrame(false));
    expect(stub.decoded).toEqual(["key", "delta"]);
  });

  it("重置后 delta 被丢弃，直到下个 keyframe 才续播（参考链已断）", () => {
    const { decoder, stub } = makeDecoder();
    decoder.push(videoFrame(true));
    decoder.resetForKeyframe();
    // 重置后先来的 delta：不可解（无参考），必须丢弃
    decoder.push(videoFrame(false));
    expect(stub.decoded).toEqual(["key"]);
    // 下个 keyframe：恢复解码
    decoder.push(videoFrame(true));
    expect(stub.decoded).toEqual(["key", "key"]);
  });

  it("未见 keyframe 的全新解码器上重置无副作用", () => {
    const { decoder, stub } = makeDecoder();
    decoder.resetForKeyframe();
    decoder.push(videoFrame(false)); // 仍处等关键帧态：delta 照常丢弃
    expect(stub.decoded).toEqual([]);
    decoder.push(videoFrame(true));
    expect(stub.decoded).toEqual(["key"]);
  });
});

afterEach(() => { vi.restoreAllMocks(); });

function incoming(seq: number, ptsUs: bigint, key = false): ArrayBuffer {
  return buildFrame({ ...SAMPLE, seq, ptsUs, flags: key ? 1 : 0, payloadLen: 4 }, new Uint8Array(4));
}
function decodedFrame(timestamp: number) {
  return { timestamp, displayWidth: 800, displayHeight: 600, colorSpace: null, close: vi.fn() };
}

describe("codec changes carried by keyframes",()=>{
  const frame=(seq:number,id:number,key=true)=>buildFrame({...SAMPLE,seq,ptsUs:BigInt(seq),
    flags:0x80|(id<<1)|(key?1:0),payloadLen:4},new Uint8Array(4));
  it("reports the actually drawn codec immediately even inside the stats throttle interval",async()=>{
    let now=1000;vi.spyOn(performance,"now").mockImplementation(()=>now);
    const {decoder,stub,stats}=drawingDecoder();
    decoder.push(frame(1,0));stub.cfg.output(decodedFrame(1));await Promise.resolve();
    expect(stats.mock.lastCall?.[0].codec).toBe("H264_420");
    now+=10;decoder.push(frame(2,3));
    expect(stats.mock.lastCall?.[0].codec).toBe("H264_420");
    StubVideoDecoder.all[StubVideoDecoder.all.length-1]!.cfg.output(decodedFrame(2));await Promise.resolve();
    expect(stats.mock.lastCall?.[0].codec).toBe("AV1");
    expect(stats).toHaveBeenCalledTimes(2);decoder.close();
  });
  it("accepts a new codec keyframe after initial configure failed, but never after dispose",()=>{
    vi.spyOn(console,"error").mockImplementation(()=>undefined);
    vi.spyOn(StubVideoDecoder.prototype,"configure").mockImplementation((config)=>{
      if(config.codec===HEVC_CODEC) throw new Error("HEVC unavailable");
    });
    const decoder=new H264Decoder({} as HTMLCanvasElement,()=>undefined,HEVC_CODEC);
    decoder.push(frame(1,0));
    const current=StubVideoDecoder.all[StubVideoDecoder.all.length-1]!;
    expect(current.decoded).toEqual(["key"]);
    decoder.close();
    decoder.push(frame(2,3));
    expect(StubVideoDecoder.all[StubVideoDecoder.all.length-1]).toBe(current);
  });
  it("recreates the decoder for a H264 fallback, discards old callbacks and old codec packets",()=>{
    const configure=vi.spyOn(StubVideoDecoder.prototype,"configure");
    const decoder=new H264Decoder({} as HTMLCanvasElement,()=>undefined,HEVC_CODEC);
    const old=StubVideoDecoder.all[StubVideoDecoder.all.length - 1]!;
    decoder.push(frame(10,2));
    decoder.push(frame(11,0));
    const current=StubVideoDecoder.all[StubVideoDecoder.all.length - 1]!;
    expect(current).not.toBe(old);
    expect(configure.mock.lastCall?.[0].codec).toBe(H264_CODEC_420);
    expect(current.decoded).toEqual(["key"]);
    const stale=decodedFrame(10); old.cfg.output(stale);
    expect(stale.close).toHaveBeenCalledOnce();
    decoder.push(frame(10,2));
    decoder.push(frame(12,0,false));
    expect(StubVideoDecoder.all[StubVideoDecoder.all.length - 1]).toBe(current);
    expect(current.decoded).toEqual(["key","delta"]);
    decoder.close();
  });
  it("does not switch on deltas or accept missing metadata after a switch",()=>{
    const decoder=new H264Decoder({} as HTMLCanvasElement,()=>undefined,AV1_CODEC);
    const old=StubVideoDecoder.all[StubVideoDecoder.all.length - 1]!;
    decoder.push(frame(20,3));
    decoder.push(frame(21,0,false));
    expect(StubVideoDecoder.all[StubVideoDecoder.all.length - 1]).toBe(old);
    expect(old.decoded).toEqual(["key"]);
    decoder.push(frame(22,0));
    const current=StubVideoDecoder.all[StubVideoDecoder.all.length - 1]!;
    decoder.push(incoming(23,23n));
    decoder.push(frame(24,0,false));
    expect(current.decoded).toEqual(["key","delta"]);
    decoder.close();
  });
  it("handles uint32 sequence wrap while rejecting a delayed pre-switch keyframe",()=>{
    const {decoder,stub}=makeDecoder();
    decoder.push(frame(0xfffffffe,0));
    decoder.push(frame(1,3));
    const current=StubVideoDecoder.all[StubVideoDecoder.all.length - 1]!;
    expect(current).not.toBe(stub);
    decoder.push(frame(0xffffffff,0));
    expect(StubVideoDecoder.all[StubVideoDecoder.all.length - 1]).toBe(current);
    expect(current.decoded).toEqual(["key"]);
    decoder.close();
  });
});
function drawingDecoder(context: { drawImage: ReturnType<typeof vi.fn> } | null = { drawImage: vi.fn() }, drawn = vi.fn()) {
  const ack = vi.fn(); const stats = vi.fn();
  const canvas = { width: 800, height: 600, getContext: vi.fn(() => context) };
  const decoder = new H264Decoder(canvas as unknown as HTMLCanvasElement, stats, H264_CODEC_420, undefined, ack, drawn);
  const stub = StubVideoDecoder.all[StubVideoDecoder.all.length - 1]!;
  return { decoder, stub, ack, stats, context, drawn };
}
describe("绘制回执与真实单端耗时", () => {
  it("preserves in-band color range rather than overriding limited or full-range streams", () => {
    const configure = vi.spyOn(StubVideoDecoder.prototype, "configure");
    const { decoder } = drawingDecoder();
    expect(configure.mock.lastCall?.[0]).not.toHaveProperty("colorSpace");
    decoder.close();
  });
  it("observes every successful draw independently of throttled acknowledgments", async () => {
    let now = 1000; vi.spyOn(performance, "now").mockImplementation(() => now);
    const { decoder, stub, ack, drawn } = drawingDecoder();
    for (let seq = 1; seq <= 5; seq++) {
      now++;
      decoder.push(incoming(seq, BigInt(seq), seq === 1));
      stub.cfg.output(decodedFrame(seq)); await Promise.resolve();
    }
    expect(drawn.mock.calls.map(([timing]) => timing.header.seq)).toEqual([1,2,3,4,5]);
    expect(ack).toHaveBeenCalledTimes(2);
    decoder.close();
  });
  it("keeps diagnostic readback time out of render metrics and contains observer failures", async () => {
    let now = 1000; vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { decoder, stub, ack } = drawingDecoder({ drawImage: vi.fn(() => { now += 2; }) }, vi.fn(() => { now += 50; throw new Error("observer failed"); }));
    decoder.push(incoming(1, 1n, true)); stub.cfg.output(decodedFrame(1)); await Promise.resolve();
    expect(ack.mock.lastCall?.[0].renderMs).toBe(2);
    expect(decoder.diagnostics().drawMs?.p50).toBe(2);
    decoder.close();
  });
  it("still releases the decoder when configure failed and marked it closed", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(StubVideoDecoder.prototype, "configure").mockImplementation(() => { throw new Error("unsupported codec"); });
    const { decoder, stub } = drawingDecoder(); const close = vi.spyOn(stub, "close");
    decoder.close(); decoder.close(); expect(close).toHaveBeenCalledOnce();
  });
  it("reads the optional IPC trailer without including it in the encoded payload", () => {
    const raw = incoming(1, 100n, true); const framed = new Uint8Array(raw.byteLength + 12);
    framed.set(new Uint8Array(raw)); framed.set([82,68,84,83], raw.byteLength);
    new DataView(framed.buffer).setBigUint64(raw.byteLength + 4, 1796345678901000n, true);
    expect(parseVideoHeader(framed.buffer)).toMatchObject({ payloadLen: 4, nativeReceivedUnixUs: 1796345678901000n });
    framed[raw.byteLength] = 0; expect(parseVideoHeader(framed.buffer).nativeReceivedUnixUs).toBeUndefined();
  });
  it("acks the decoded frame rather than a newer frame still waiting in the decoder", async () => {
    let now = 1000; vi.spyOn(performance, "now").mockImplementation(() => now);
    const { decoder, stub, ack, stats } = drawingDecoder();
    decoder.push(incoming(10, 100n, true)); now = 1002;
    decoder.push(incoming(11, 110n)); now = 1005;
    const first = decodedFrame(100); stub.cfg.output(first);
    now = 1007; await Promise.resolve();
    expect(ack).toHaveBeenCalledWith({ lastRenderedSeq: 10, decodeQueue: 0, decodeMs: 5, renderMs: 0 });
    expect(first.close).toHaveBeenCalledOnce();
    expect(stats.mock.lastCall?.[0].pipeline.receiveToDrawMs.p50).toBe(7);
    expect(stats.mock.lastCall?.[0].pipeline.outputToDrawMs.p50).toBe(2);
    decoder.close();
  });
  it("counts only the newest successfully drawn output as painted and acknowledges its sequence", async () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const { decoder, stub, ack } = drawingDecoder();
    decoder.push(incoming(1, 1n, true)); decoder.push(incoming(2, 2n)); decoder.push(incoming(3, 3n));
    const older = decodedFrame(1); const latest = decodedFrame(2);
    stub.cfg.output(older); stub.cfg.output(latest); await Promise.resolve();
    expect(ack.mock.lastCall?.[0].lastRenderedSeq).toBe(2);
    expect(older.close).toHaveBeenCalledOnce(); expect(latest.close).toHaveBeenCalledOnce();
    expect(decoder.diagnostics()).toMatchObject({ received: 3, submitted: 3, decoded: 2, painted: 1, replacedBeforeDraw: 1, samples: 1 });
    decoder.close();
  });
  it.each(["missing", "throws"])("does not acknowledge or count a frame when Canvas %s", async mode => {
    const context = mode === "missing" ? null : { drawImage: vi.fn(() => { throw new Error("GPU context lost"); }) };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { decoder, stub, ack, stats, drawn } = drawingDecoder(context);
    decoder.push(incoming(1, 1n, true)); const frame = decodedFrame(1); stub.cfg.output(frame); await Promise.resolve();
    expect(ack).not.toHaveBeenCalled(); expect(stats).not.toHaveBeenCalled(); expect(frame.close).toHaveBeenCalledOnce();
    expect(drawn).not.toHaveBeenCalled();
    expect(decoder.diagnostics()).toMatchObject({ painted: 0, samples: 0, drawFailures: 1, receiveToDrawMs: null });
    decoder.close();
  });
  it("drops stale decoder outputs and pending paints after recovery", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { decoder, stub, ack } = drawingDecoder();
    decoder.push(incoming(1, 1n, true)); const pending = decodedFrame(1); stub.cfg.output(pending);
    stub.cfg.error(new Error("decoder lost")); const stale = decodedFrame(1); stub.cfg.output(stale);
    await Promise.resolve();
    expect(ack).not.toHaveBeenCalled(); expect(pending.close).toHaveBeenCalledOnce(); expect(stale.close).toHaveBeenCalledOnce();
    expect(decoder.diagnostics()).toMatchObject({ resets: 1, painted: 0 });
    decoder.close();
  });
  it("drops unmatched timestamps without inventing latency or a render receipt", async () => {
    const { decoder, stub, ack } = drawingDecoder(); const frame = decodedFrame(404);
    stub.cfg.output(frame); await Promise.resolve();
    expect(frame.close).toHaveBeenCalledOnce(); expect(ack).not.toHaveBeenCalled();
    expect(decoder.diagnostics()).toMatchObject({ unmatchedOutput: 1, painted: 0, samples: 0 });
    decoder.close();
  });

  it("extracts exact HEVC hvc1 codec string from Annex-B SPS and falls back to H264_420 on repeated errors", () => {
    // 构造合法 HEVC SPS NAL (type 33 -> (33 << 1) = 0x42, layer=0x01):
    // rbsp[0]=0x01, rbsp[1]=0x01 (profile_space=0, tier=0 (L), profile_idc=1 (Main)),
    // compat=0x60000000 (bit1+bit2 -> reversed 0x06 -> hex "6"),
    // rbsp[6..11]=constraint bytes, rbsp[12]=153 (L153 = Level 5.1)
    const spsAu = new Uint8Array([
      0x00, 0x00, 0x00, 0x01,
      0x42, 0x01,
      0x01, 0x01, 0x60, 0x00, 0x00, 0x00,
      0x90, 0x00, 0x00, 0x00, 0x00, 0x00,
      153,
    ]);
    expect(extractHevcCodecFromAnnexB(spsAu)).toBe("hvc1.1.6.L153.B0");
    expect(extractHevcCodecFromAnnexB(new Uint8Array([0x00, 0x00, 0x01, 0x67, 0x42]))).toBeNull();

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const onFallback = vi.fn();
    const instances: Array<{ cfg: { error: (e: Error) => void }; configure: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal("VideoDecoder", class {
      cfg: { error: (e: Error) => void };
      decodeQueueSize = 0;
      configure = vi.fn();
      close = vi.fn();
      reset = vi.fn();
      decode = vi.fn();
      constructor(cfg: { error: (e: Error) => void }) {
        this.cfg = cfg;
        instances.push(this);
      }
    });
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }) } as unknown as HTMLCanvasElement;
    const dec = new H264Decoder(canvas, vi.fn(), HEVC_CODEC, undefined, undefined, undefined, onFallback);
    instances[0].cfg.error(new Error("hevc fail 1"));
    expect(onFallback).not.toHaveBeenCalled();
    instances[1].cfg.error(new Error("hevc fail 2"));
    expect(onFallback).toHaveBeenCalledWith("H264_420");
    expect(instances[2].configure).toHaveBeenCalledWith(expect.objectContaining({ codec: H264_CODEC_420 }));
    dec.close();
  });

  it("parses HEVC SPS dimensions (including conformance cropping) and configures VideoDecoder for both legacy and metadata headers", () => {
    class BitWriter {
      private bits: number[] = [];
      writeBits(val: number, n: number): void {
        for (let i = n - 1; i >= 0; i -= 1) {
          this.bits.push((val >>> i) & 1);
        }
      }
      writeUe(val: number): void {
        const codeNum = val + 1;
        const len = Math.floor(Math.log2(codeNum));
        for (let i = 0; i < len; i += 1) this.bits.push(0);
        this.writeBits(codeNum, len + 1);
      }
      toBytes(): number[] {
        const out: number[] = [];
        for (let i = 0; i < this.bits.length; i += 8) {
          let b = 0;
          for (let j = 0; j < 8; j += 1) {
            b = (b << 1) | (this.bits[i + j] ?? 0);
          }
          out.push(b);
        }
        return out;
      }
    }

    const buildHevcSpsAu = (
      codedW: number,
      codedH: number,
      crop?: { left: number; right: number; top: number; bottom: number },
      levelIdc = 153,
    ): Uint8Array => {
      const bw = new BitWriter();
      // sps_video_parameter_set_id(4)=0, sps_max_sub_layers_minus1(3)=0, sps_temporal_id_nesting_flag(1)=1
      bw.writeBits(0x01, 8);
      // profile_tier_level: space=0, tier=0 (L), profile_idc=1 (Main)
      bw.writeBits(0x01, 8);
      // compat = 0x60000000 -> reversed 0x6
      bw.writeBits(0x60, 8);
      bw.writeBits(0x00, 24);
      // constraint flags (48 bits)
      bw.writeBits(0x90, 8);
      bw.writeBits(0x00, 24);
      bw.writeBits(0x00, 16);
      // general_level_idc
      bw.writeBits(levelIdc, 8);
      // sps_seq_parameter_set_id = 0, chroma_format_idc = 1 (4:2:0)
      bw.writeUe(0);
      bw.writeUe(1);
      bw.writeUe(codedW);
      bw.writeUe(codedH);
      if (crop) {
        bw.writeBits(1, 1);
        bw.writeUe(crop.left);
        bw.writeUe(crop.right);
        bw.writeUe(crop.top);
        bw.writeUe(crop.bottom);
      } else {
        bw.writeBits(0, 1);
      }
      const rbsp = bw.toBytes();
      // Insert emulation prevention byte 0x03 after 0x00 0x00 when next <= 0x03
      const ebsp: number[] = [];
      let zeros = 0;
      for (const byte of rbsp) {
        if (zeros >= 2 && byte <= 0x03) {
          ebsp.push(0x03);
          zeros = 0;
        }
        ebsp.push(byte);
        zeros = byte === 0 ? zeros + 1 : 0;
      }
      return new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x42, 0x01, ...ebsp]);
    };

    const sps4k = buildHevcSpsAu(3840, 2160, undefined, 153);
    expect(extractHevcSpsInfoFromAnnexB(sps4k)).toEqual({
      codec: "hvc1.1.6.L153.B0",
      codedWidth: 3840,
      codedHeight: 2160,
      width: 3840,
      height: 2160,
    });

    const sps1080Cropped = buildHevcSpsAu(1920, 1088, { left: 0, right: 0, top: 0, bottom: 4 }, 123);
    expect(extractHevcSpsInfoFromAnnexB(sps1080Cropped)).toEqual({
      codec: "hvc1.1.6.L123.B0",
      codedWidth: 1920,
      codedHeight: 1088,
      width: 1920,
      height: 1080,
    });

    const configured: VideoDecoderConfig[] = [];
    vi.stubGlobal("VideoDecoder", class {
      decodeQueueSize = 0;
      configure = vi.fn((cfg: VideoDecoderConfig) => { configured.push(cfg); });
      close = vi.fn();
      reset = vi.fn();
      decode = vi.fn();
      constructor(_cfg: unknown) {}
    });
    vi.stubGlobal("EncodedVideoChunk", StubEncodedVideoChunk);
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }) } as unknown as HTMLCanvasElement;

    // 1) 旧端兼容头（header.codec === undefined，flags=0x01）也应解析 HEVC SPS 尺寸并重配解码器
    const legacyDec = new H264Decoder(canvas, vi.fn(), HEVC_CODEC);
    legacyDec.push(buildFrame({ windowId: 1n, seq: 1, ptsUs: 100n, flags: 0x01, payloadLen: sps4k.length }, sps4k));
    expect(configured[configured.length - 1]).toMatchObject({
      codec: "hvc1.1.6.L153.B0",
      codedWidth: 3840,
      codedHeight: 2160,
      displayAspectWidth: 3840,
      displayAspectHeight: 2160,
    });
    legacyDec.close();

    // 2) 新端帧头（flags=0x85 -> HEVC_444 keyframe）随后切回 H264_420（flags=0x81）时清空尺寸配置
    configured.length = 0;
    const modernDec = new H264Decoder(canvas, vi.fn(), HEVC_CODEC);
    modernDec.push(buildFrame({ windowId: 1n, seq: 1, ptsUs: 100n, flags: 0x85, payloadLen: sps1080Cropped.length }, sps1080Cropped));
    expect(configured[configured.length - 1]).toMatchObject({
      codec: "hvc1.1.6.L123.B0",
      codedWidth: 1920,
      codedHeight: 1088,
      displayAspectWidth: 1920,
      displayAspectHeight: 1080,
    });
    modernDec.push(buildFrame({ windowId: 1n, seq: 2, ptsUs: 200n, flags: 0x81, payloadLen: 4 }, new Uint8Array([0, 0, 0, 1])));
    const lastCfg = configured[configured.length - 1];
    expect(lastCfg?.codec).toBe(H264_CODEC_420);
    expect(lastCfg?.codedWidth).toBeUndefined();
    expect(lastCfg?.codedHeight).toBeUndefined();
    modernDec.close();
  });
});

/**
 * WebCodecs H.264 解码封装（T-005）。
 *
 * - 帧格式：25 字节视频帧头 + H.264 Annex-B AU（05_api/协议契约.md §3，小端）；
 * - configure 不传 description → WebCodecs 按 Annex-B 解析输入；
 * - 首帧必须是 keyframe，之前的 delta 帧丢弃并节流请求 IDR；
 * - 输出 VideoFrame 用 drawImage 画到 canvas 后立即 close（释放 GPU 资源）。
 */

import { subscribeAppResume } from "../mobile/ios";
import { FrameMetrics, type FramePipelineSnapshot } from "./frameMetrics";

/** 视频帧头长度：u64 window_id + u32 seq + u64 pts_us + u8 flags + u32 len。 */
export const VIDEO_HEADER_LEN = 25;

/** H.264 Baseline 4:2:0，level 5.1（1080p60；无 description → Annex-B）。 */
export const H264_CODEC_420 = "avc1.42E033";
/** H.264 High 4:4:4 Predictive，level 5.1（与 probeDecodeCaps 的 444 探测一致）。 */
export const H264_CODEC_444 = "avc1.F40033";
/** HEVC (H.265) Main Profile Level 5.1（4K@144Hz 硬件解码）。 */
export const HEVC_CODEC = "hvc1.1.6.L153.B0";
/** AV1 Main Profile Level 5.0 8-bit（4K@144Hz 硬件解码）。 */
export const AV1_CODEC = "av01.0.12M.08";

/** 从 HEVC Annex-B SPS 解析出的编解码字符串与尺寸元数据。 */
export interface HevcSpsInfo {
  codec: string;
  codedWidth?: number;
  codedHeight?: number;
  width?: number;
  height?: number;
}

class BitReader {
  private bitPos = 0;
  constructor(private readonly data: readonly number[]) {}

  remainingBits(): number {
    return this.data.length * 8 - this.bitPos;
  }

  readBits(n: number): number | null {
    if (n < 0 || n > 32 || this.remainingBits() < n) return null;
    let val = 0;
    for (let i = 0; i < n; i += 1) {
      const byteIdx = this.bitPos >> 3;
      const bitIdx = 7 - (this.bitPos & 7);
      val = (val * 2) + ((this.data[byteIdx] >> bitIdx) & 1);
      this.bitPos += 1;
    }
    return val;
  }

  skipBits(n: number): boolean {
    if (n < 0 || this.remainingBits() < n) return false;
    this.bitPos += n;
    return true;
  }

  readUe(): number | null {
    let leadingZeros = 0;
    while (this.remainingBits() > 0) {
      const bit = this.readBits(1);
      if (bit === null) return null;
      if (bit === 1) break;
      leadingZeros += 1;
      if (leadingZeros > 31) return null;
    }
    if (leadingZeros === 0) return 0;
    const suffix = this.readBits(leadingZeros);
    if (suffix === null) return null;
    return ((1 << leadingZeros) - 1) + suffix;
  }
}

/**
 * 从 HEVC Annex-B 关键帧中解析 SPS `profile_tier_level`、编码尺寸与 conformance window 裁剪尺寸，
 * 避免 Chromium/WebView2 Windows HEVC 解码器在省略 `codedWidth`/`codedHeight` 时回落默认 1280x720。
 */
export function extractHevcSpsInfoFromAnnexB(au: Uint8Array): HevcSpsInfo | null {
  let i = 0;
  while (i + 4 < au.length) {
    let startLen = 0;
    if (au[i] === 0 && au[i + 1] === 0 && au[i + 2] === 1) {
      startLen = 3;
    } else if (
      i + 4 < au.length &&
      au[i] === 0 &&
      au[i + 1] === 0 &&
      au[i + 2] === 0 &&
      au[i + 3] === 1
    ) {
      startLen = 4;
    }
    if (startLen === 0) {
      i += 1;
      continue;
    }
    const nalStart = i + startLen;
    let nalEnd = au.length;
    for (let j = nalStart + 2; j + 2 < au.length; j += 1) {
      if (au[j] === 0 && au[j + 1] === 0 && (au[j + 2] === 1 || (au[j + 2] === 0 && au[j + 3] === 1))) {
        nalEnd = j;
        break;
      }
    }
    const nalType = (au[nalStart] >> 1) & 0x3f;
    if (nalType === 33 && nalEnd - nalStart >= 15) {
      // 去除防竞争字节 00 00 03（最多读取 128 字节，足够覆盖 profile_tier_level + sub-layers + 尺寸/裁剪）
      const rbsp: number[] = [];
      for (let k = nalStart + 2; k < nalEnd && rbsp.length < 128; k += 1) {
        if (
          k >= nalStart + 4 &&
          au[k] === 0x03 &&
          au[k - 1] === 0x00 &&
          au[k - 2] === 0x00
        ) {
          continue;
        }
        rbsp.push(au[k]);
      }
      if (rbsp.length >= 13) {
        // rbsp[0]: sps_video_parameter_set_id(4) | sps_max_sub_layers_minus1(3) | sps_temporal_id_nesting_flag(1)
        const maxSubLayersMinus1 = (rbsp[0] >> 1) & 0x07;
        const b1 = rbsp[1];
        const profileSpace = (b1 >> 6) & 0x03;
        const tierFlag = (b1 >> 5) & 0x01;
        const profileIdc = b1 & 0x1f;
        const compat =
          ((rbsp[2] << 24) | (rbsp[3] << 16) | (rbsp[4] << 8) | rbsp[5]) >>> 0;
        // 反转 32 位兼容性掩码以符合 ISO BMFF hvc1 字符串规范
        let reversedCompat = 0;
        for (let bit = 0; bit < 32; bit += 1) {
          if ((compat & (1 << bit)) !== 0) {
            reversedCompat |= 1 << (31 - bit);
          }
        }
        const levelIdc = rbsp[12];
        const spaceTag = ["", "A", "B", "C"][profileSpace] ?? "";
        const tierChar = tierFlag === 1 ? "H" : "L";
        const codec = `hvc1.${spaceTag}${profileIdc}.${(reversedCompat >>> 0).toString(16)}.${tierChar}${levelIdc}.B0`;

        const info: HevcSpsInfo = { codec };
        const br = new BitReader(rbsp);
        if (br.skipBits(8 + 96)) {
          let ok = true;
          const subProfilePresent: number[] = [];
          const subLevelPresent: number[] = [];
          for (let s = 0; s < maxSubLayersMinus1; s += 1) {
            const sp = br.readBits(1);
            const sl = br.readBits(1);
            if (sp === null || sl === null) {
              ok = false;
              break;
            }
            subProfilePresent.push(sp);
            subLevelPresent.push(sl);
          }
          if (ok && maxSubLayersMinus1 > 0) {
            for (let s = maxSubLayersMinus1; s < 8; s += 1) {
              if (!br.skipBits(2)) {
                ok = false;
                break;
              }
            }
          }
          if (ok) {
            for (let s = 0; s < maxSubLayersMinus1; s += 1) {
              if (subProfilePresent[s] && !br.skipBits(88)) {
                ok = false;
                break;
              }
              if (subLevelPresent[s] && !br.skipBits(8)) {
                ok = false;
                break;
              }
            }
          }
          if (ok) {
            const spsId = br.readUe();
            const chromaFormatIdc = br.readUe();
            if (spsId !== null && chromaFormatIdc !== null) {
              if (chromaFormatIdc === 3 && !br.skipBits(1)) {
                ok = false;
              }
              const picW = ok ? br.readUe() : null;
              const picH = ok ? br.readUe() : null;
              if (picW !== null && picH !== null && picW > 0 && picH > 0) {
                info.codedWidth = picW;
                info.codedHeight = picH;
                let width = picW;
                let height = picH;
                const confWinFlag = br.readBits(1);
                if (confWinFlag === 1) {
                  const left = br.readUe();
                  const right = br.readUe();
                  const top = br.readUe();
                  const bottom = br.readUe();
                  if (left !== null && right !== null && top !== null && bottom !== null) {
                    const subWidthC = chromaFormatIdc === 1 || chromaFormatIdc === 2 ? 2 : 1;
                    const subHeightC = chromaFormatIdc === 1 ? 2 : 1;
                    const croppedW = picW - subWidthC * (left + right);
                    const croppedH = picH - subHeightC * (top + bottom);
                    if (croppedW > 0 && croppedH > 0) {
                      width = croppedW;
                      height = croppedH;
                    }
                  }
                }
                info.width = width;
                info.height = height;
              }
            }
          }
        }
        return info;
      }
    }
    i = nalEnd;
  }
  return null;
}

/**
 * 从 HEVC Annex-B 关键帧中解析 SPS `profile_tier_level` 并生成精确的 WebCodecs codec 字符串
 * （如 `hvc1.1.6.L153.B0` / `hvc1.2.4.L150.B0`），避免 Profile/Level 不匹配导致黑屏。
 */
export function extractHevcCodecFromAnnexB(au: Uint8Array): string | null {
  return extractHevcSpsInfoFromAnnexB(au)?.codec ?? null;
}

/**
 * OpenWindowAck 的 codec 枚举名 → WebCodecs codec string。
 *
 * 支持 `AV1` / `HEVC_444` / `H264_444` / `H264_420`；未知值或空值一律回退 420 Baseline。
 */
export function codecStringFor(codec: string | null | undefined): string {
  switch (codec) {
    case "AV1":
      return AV1_CODEC;
    case "HEVC_444":
      return HEVC_CODEC;
    case "H264_444":
      return H264_CODEC_444;
    default:
      return H264_CODEC_420;
  }
}

/** 视频帧头字段（小端，05_api §3）。u64 字段用 bigint 保留精度。 */
export interface VideoFrameHeader {
  windowId: bigint;
  seq: number;
  ptsUs: bigint;
  keyframe: boolean;
  /** Actual AU codec; absent on legacy peers, which keep OpenWindowAck.codec. */
  codec?: string;
  payloadLen: number;
  /** Optional native IPC diagnostic trailer; controller clock, not sender clock. */
  nativeReceivedUnixUs?: bigint;
}

/** 解析 25 字节视频帧头（支持 byteOffset 零拷贝视图）；过短抛错。 */
export function parseVideoHeader(
  buf: ArrayBuffer,
  byteOffset = 0,
): VideoFrameHeader {
  const avail = buf.byteLength - byteOffset;
  if (avail < VIDEO_HEADER_LEN) {
    throw new Error(
      `video frame header too short: ${avail} < ${VIDEO_HEADER_LEN}`,
    );
  }
  const view = new DataView(buf, byteOffset, VIDEO_HEADER_LEN);
  const flags = view.getUint8(20);
  const codecId = (flags >> 1) & 7;
  const codecs = ["H264_420", "H264_444", "HEVC_444", "AV1"];
  if ((flags & 0x80) !== 0 && codecId >= codecs.length) {
    throw new Error(`unknown video codec ${codecId}`);
  }
  const header: VideoFrameHeader = {
    windowId: view.getBigUint64(0, true),
    seq: view.getUint32(8, true),
    ptsUs: view.getBigUint64(12, true),
    keyframe: (flags & 0x01) !== 0,
    ...((flags & 0x80) !== 0 ? { codec: codecs[codecId] } : {}),
    payloadLen: view.getUint32(21, true),
  };
  const trailer = byteOffset + VIDEO_HEADER_LEN + header.payloadLen;
  if (trailer + 12 <= buf.byteLength) {
    const trace = new DataView(buf, trailer, 12);
    if (trace.getUint32(0, true) === 0x53544452) header.nativeReceivedUnixUs = trace.getBigUint64(4, true);
  }
  return header;
}

/** 解码统计（HUD 展示）。 */
export interface DecodeStats {
  /** Successful Canvas draw submissions per second; not monitor scan-out rate. */
  fps: number;
  decodedFps?: number;
  pipeline?: FramePipelineSnapshot;
  decodeMs: number;
  width: number;
  height: number;
  /** 解码帧携带的色彩空间摘要（如 `BT.709 Full` / `BT.709`），用于 HUD 排障与核验。 */
  colorSpace?: string;
  /** Codec metadata from the frame actually drawn, rather than the initial ACK. */
  codec?: string;
}

/** 格式化 VideoFrame.colorSpace 为简洁人类可读标签。 */
export function formatColorSpace(cs: VideoColorSpace | null | undefined): string | undefined {
  if (!cs) return undefined;
  const rawMatrix: string | null | undefined = cs.matrix;
  const matrix =
    rawMatrix === "bt709"
      ? "BT.709"
      : rawMatrix === "smpte170m" || rawMatrix === "bt470bg"
        ? "BT.601"
        : rawMatrix === "bt2020-ncl"
          ? "BT.2020"
          : rawMatrix === "rgb"
            ? "RGB"
            : cs.primaries === "bt709"
              ? "BT.709"
              : undefined;
  if (!matrix) return undefined;
  const range = cs.fullRange === true ? " Full" : cs.fullRange === false ? " Limited" : "";
  return `${matrix}${range}`;
}

/** fps 滑动窗口长度。 */
const FPS_WINDOW_MS = 1000;
/** stats 回调节流周期（避免每帧触发 React 重渲染）。 */
const STATS_INTERVAL_MS = 250;
/** 解码器错误自愈重建上限（防止无限死循环）。 */
const MAX_RECOVER_ATTEMPTS = 4;

/** FreeRDP 风格帧级反压回执参数。 */
export interface FrameAckPayload {
  lastRenderedSeq: number;
  decodeQueue: number;
  decodeMs: number;
  renderMs: number;
}

interface SubmittedFrame { header: VideoFrameHeader; receivedAt: number; submittedAt: number }
interface DecodedFrame { frame: VideoFrame; submitted: SubmittedFrame; outputAt: number }
export interface DrawTiming {
  header: VideoFrameHeader;
  receivedUnixMs: number;
  drawnUnixMs: number;
  frameCodedWidth?: number;
  frameCodedHeight?: number;
  frameDisplayWidth?: number;
  frameDisplayHeight?: number;
  spsWidth?: number;
  spsHeight?: number;
}

export class H264Decoder {
  private decoder: VideoDecoder;
  private readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null = null;
  private readonly onStats: (stats: DecodeStats) => void;
  private readonly onNeedKeyframe?: () => void;
  private readonly onFrameAck?: (ack: FrameAckPayload) => void;
  private readonly onFrameDrawn?: (timing: DrawTiming) => void;
  private readonly onCodecFallback?: (fallbackCodec: string) => void;
  private codec: string;
  private codedWidth?: number;
  private codedHeight?: number;
  private displayAspectWidth?: number;
  private displayAspectHeight?: number;
  private codecBoundarySeq: number | null = null;
  private newestSubmittedSeq: number | null = null;
  private codecMetadataSeen = false;
  private lastStatsCodec: string | undefined;
  private hwAccel: HardwareAcceleration = "prefer-hardware";
  private recoverCount = 0;
  private framesSinceAck = 0;
  private lastAckEmitAt = 0;

  /** 等待首 keyframe 标志。 */
  private seenKeyframe = false;
  /** 丢弃的 keyframe 前帧数（日志用）。 */
  private droppedBeforeKey = 0;
  /** 上次主动请求关键帧的时间戳（ms，防风暴节流）。 */
  private lastKeyframeReqAt = 0;
  /** 按 timestamp 记录 push 起始时刻，output 时精确匹配求解码耗时（防跳帧错位）。 */
  private readonly decodeStarts = new Map<number, SubmittedFrame>();
  private readonly metrics = new FrameMetrics();
  private decoderGeneration = 0;
  private drawnTiming: DrawTiming | null = null;
  /** fps 滑动窗口内的 output 时间戳。 */
  private outputTimes: number[] = [];
  private paintTimes: number[] = [];
  /** 最近一次解码耗时（ms）。 */
  private lastDecodeMs = 0;
  /** 最近一帧的色彩空间标签。 */
  private lastColorSpace: string | undefined = undefined;
  /** 最近一帧头部（HUD 估算 pts 差用）。 */
  private latestHeader: VideoFrameHeader | null = null;
  private lastStatsEmit = 0;
  private closed = false;
  private disposed = false;
  /** Moonlight-qt 风格零缓冲丢旧保新槽：同一微任务内突发多帧时仅绘制最新帧并立即释放旧帧。 */
  private pendingFrame: DecodedFrame | null = null;
  private paintScheduled = false;
  private rafId: number | null = null;
  private unsubResume: (() => void) | null = null;

  /**
   * @param codec WebCodecs codec string；默认 420 Baseline。444 协商命中时
   *   由调用方传 `codecStringFor(ack.codec)` 的结果（High 4:4:4），否则解码器
   *   以错误 profile 建立会导致 444 码流解码失败（黑屏）。
   */
  constructor(
    canvas: HTMLCanvasElement,
    onStats: (stats: DecodeStats) => void,
    codec: string = H264_CODEC_420,
    onNeedKeyframe?: () => void,
    onFrameAck?: (ack: FrameAckPayload) => void,
    onFrameDrawn?: (timing: DrawTiming) => void,
    onCodecFallback?: (fallbackCodec: string) => void,
  ) {
    this.canvas = canvas;
    this.onStats = onStats;
    this.codec = codec;
    this.onNeedKeyframe = onNeedKeyframe;
    this.onFrameAck = onFrameAck;
    this.onFrameDrawn = onFrameDrawn;
    this.onCodecFallback = onCodecFallback;
    this.decoder = this.createRawDecoder();
    this.configureDecoder();
    // iOS 切后台/锁屏会回收 VideoToolbox 硬件会话；回到前台自动重建解码器并请求 IDR 关键帧
    this.unsubResume = subscribeAppResume(() => {
      this.resetForResume();
    });
  }

  private requestKeyframeThrottled(force = false): void {
    if (!this.onNeedKeyframe || this.closed) return;
    const now = performance.now();
    if (!force && now - this.lastKeyframeReqAt < 600) return;
    this.lastKeyframeReqAt = now;
    this.onNeedKeyframe();
  }

  private createRawDecoder(): VideoDecoder {
    const generation = ++this.decoderGeneration;
    return new VideoDecoder({
      output: (frame) => {
        if (generation !== this.decoderGeneration) { frame.close(); return; }
        this.onOutput(frame);
      },
      error: (err) => {
        if (generation !== this.decoderGeneration || this.closed) return;
        // 解码器致命错误：记录并尝试自愈重建（硬件失败自动降级到 no-preference），
        // 避免 GPU 驱动偶发异常后永久黑屏；不 emitStats 防止上报 300x150 假尺寸。
        console.error("VideoDecoder error", err);
        this.recoverFromError();
      },
    });
  }

  private decoderConfig(): VideoDecoderConfig {
    const cfg: VideoDecoderConfig = {
      // profile/level 由协商结果决定；无 description → Annex-B
      codec: this.codec,
      optimizeForLatency: true,
      hardwareAcceleration: this.hwAccel,
      // Keep the stream's VUI authoritative. WebCodecs config.colorSpace
      // overrides in-band values; forcing Full here turns limited-range white
      // (235) gray. Both limited- and full-range encoders are supported.
    };
    if (this.codedWidth && this.codedHeight) {
      cfg.codedWidth = this.codedWidth;
      cfg.codedHeight = this.codedHeight;
    }
    if (this.displayAspectWidth && this.displayAspectHeight) {
      cfg.displayAspectWidth = this.displayAspectWidth;
      cfg.displayAspectHeight = this.displayAspectHeight;
    }
    return cfg;
  }

  private clearConfiguredDimensions(): void {
    this.codedWidth = undefined;
    this.codedHeight = undefined;
    this.displayAspectWidth = undefined;
    this.displayAspectHeight = undefined;
  }

  private configureDecoder(): void {
    try {
      this.decoder.configure(this.decoderConfig());
    } catch (err) {
      // 硬件加速配置失败时自动降级到 no-preference 重试一次（兼容不支持 4:4:4 硬解的显卡）
      if (this.hwAccel === "prefer-hardware") {
        this.hwAccel = "no-preference";
        try {
          this.decoder.configure(this.decoderConfig());
          console.warn("VideoDecoder prefer-hardware 失败，已自动降级为 no-preference");
          return;
        } catch (fallbackErr) {
          console.error("VideoDecoder configure failed (fallback)", fallbackErr);
          this.closed = true;
          return;
        }
      }
      // configure 失败（WebCodecs 不可用/老 GPU/无硬解）：标记关闭并静默——
      // 抛出去会崩掉 WindowSurface 的挂载 effect，引发整页布局抖动（R5 实测）
      console.error("VideoDecoder configure failed", err);
      this.closed = true;
    }
  }

  /** 解码器运行时报错自愈：重建实例、降级硬件加速、重置等待下一个关键帧。 */
  private recoverFromError(): void {
    if (this.closed || this.recoverCount >= MAX_RECOVER_ATTEMPTS) {
      return;
    }
    this.recoverCount += 1;
    try {
      this.decoder.close();
    } catch {
      // 忽略已关闭状态
    }
    this.hwAccel = "no-preference";
    // 若 HEVC / AV1 连续恢复失败 >= 2 次，自动平滑降级到 H.264 4:2:0 保底，防止永久黑屏
    if (
      this.recoverCount >= 2 &&
      (this.codec.startsWith("hvc1.") ||
        this.codec.startsWith("hev1.") ||
        this.codec.startsWith("av01."))
    ) {
      this.codec = H264_CODEC_420;
      this.clearConfiguredDimensions();
      this.onCodecFallback?.("H264_420");
    }
    this.seenKeyframe = false;
    this.droppedBeforeKey = 0;
    this.decodeStarts.clear();
    this.clearPendingFrame();
    this.metrics.resets += 1;
    try {
      this.decoder = this.createRawDecoder();
      this.configureDecoder();
      console.warn(`VideoDecoder 已自动重建恢复（第 ${this.recoverCount} 次）`);
      this.requestKeyframeThrottled(true);
    } catch (e) {
      console.error("VideoDecoder recover failed", e);
      this.closed = true;
    }
  }

  /** 推入一帧完整数据（25B 帧头 + AU），支持 byteOffset 零拷贝视图。 */
  push(buf: ArrayBuffer, byteOffset = 0): void {
    if (this.disposed) return;
    const receivedAt = performance.now();
    let header: VideoFrameHeader;
    try {
      header = parseVideoHeader(buf, byteOffset);
    } catch (err) {
      console.error("drop malformed video frame", err);
      return;
    }
    const auOffset = byteOffset + VIDEO_HEADER_LEN;
    const auLen = buf.byteLength - auOffset;
    if (auLen < header.payloadLen) {
      console.error(
        `drop truncated frame seq=${header.seq}: have ${auLen}B, want ${header.payloadLen}B`,
      );
      return;
    }
    this.metrics.received += 1;
    if (this.closed && (!header.keyframe || header.codec === undefined
      || codecStringFor(header.codec) === this.codec)) return;
    const newerThan = (seq: number, previous: number) => {
      const delta = (seq - previous) >>> 0;
      return delta !== 0 && delta < 0x80000000;
    };
    if (this.codecBoundarySeq !== null && header.seq !== this.codecBoundarySeq
      && !newerThan(header.seq, this.codecBoundarySeq)) return;
    if (this.codecMetadataSeen && header.codec === undefined) {
      this.requestKeyframeThrottled(false);
      return;
    }
    if (header.codec !== undefined && codecStringFor(header.codec) !== this.codec) {
      if (!header.keyframe || (this.newestSubmittedSeq !== null
        && !newerThan(header.seq, this.newestSubmittedSeq))) {
        this.requestKeyframeThrottled(false);
        return;
      }
      try { this.decoder.close(); } catch { /* already closed */ }
      this.codec = codecStringFor(header.codec);
      this.clearConfiguredDimensions();
      this.seenKeyframe = false;
      this.droppedBeforeKey = 0;
      this.decodeStarts.clear();
      this.clearPendingFrame();
      this.metrics.resets += 1;
      this.closed = false;
      try {
        this.decoder = this.createRawDecoder();
        this.configureDecoder();
      } catch (err) {
        console.error("VideoDecoder codec switch failed", err);
        this.closed = true;
      }
      if (this.closed) return;
      this.codecBoundarySeq = header.seq;
    }
    if (!this.seenKeyframe) {
      if (!header.keyframe) {
        this.droppedBeforeKey += 1;
        this.metrics.droppedBeforeKey += 1;
        console.warn(
          `waiting for keyframe, dropped seq=${header.seq} (total ${this.droppedBeforeKey})`,
        );
        this.requestKeyframeThrottled(false);
        return;
      }
      this.seenKeyframe = true;
      console.debug(
        `first keyframe received (windowId=${header.windowId}), decoder starts`,
      );
    }
    // 低延迟防积压（Phase 4）：
    // 1) 新关键帧到达且队列 > 1：立即重置直解最新关键帧；
    // 2) 非关键帧积压 >= 4（弱网/解码器短暂卡顿）：丢弃过期帧并请求新 IDR，绝不慢动作追帧！
    if (header.keyframe && this.decoder.decodeQueueSize > 1) {
      try {
        this.decoder.reset();
        this.decoder.configure(this.decoderConfig());
        this.decodeStarts.clear();
        this.clearPendingFrame();
        this.metrics.resets += 1;
      } catch {
        // reset/configure 不支持时忽略，照常送入
      }
    } else if (!header.keyframe && this.decoder.decodeQueueSize >= 4) {
      this.metrics.droppedForBacklog += 1;
      this.seenKeyframe = false;
      this.requestKeyframeThrottled(false);
      return;
    }
    this.latestHeader = header;
    if (header.codec !== undefined) this.codecMetadataSeen = true;
    if (this.newestSubmittedSeq === null || newerThan(header.seq, this.newestSubmittedSeq)) {
      this.newestSubmittedSeq = header.seq;
    }
    // 零拷贝 Uint8Array 视图直喂 EncodedVideoChunk（WebCodecs 构造器内部立即拷贝至解码队列）
    const auView = new Uint8Array(buf, auOffset, header.payloadLen);
    const isHevcFrame =
      header.codec === "HEVC_444" ||
      (header.codec === undefined &&
        (this.codec.startsWith("hvc1.") || this.codec.startsWith("hev1.")));
    if (header.keyframe && isHevcFrame) {
      const hevcSps = extractHevcSpsInfoFromAnnexB(auView);
      if (hevcSps) {
        const nextCodedW = hevcSps.codedWidth ?? this.codedWidth;
        const nextCodedH = hevcSps.codedHeight ?? this.codedHeight;
        const nextDispW = hevcSps.width ?? this.displayAspectWidth;
        const nextDispH = hevcSps.height ?? this.displayAspectHeight;
        const changed =
          hevcSps.codec !== this.codec ||
          nextCodedW !== this.codedWidth ||
          nextCodedH !== this.codedHeight ||
          nextDispW !== this.displayAspectWidth ||
          nextDispH !== this.displayAspectHeight;
        if (changed) {
          this.codec = hevcSps.codec;
          this.codedWidth = nextCodedW;
          this.codedHeight = nextCodedH;
          this.displayAspectWidth = nextDispW;
          this.displayAspectHeight = nextDispH;
          try {
            this.decoder.configure(this.decoderConfig());
          } catch {
            // 忽略探测级重配失败，沿用现有配置
          }
        }
      }
    }
    const ts = Number(header.ptsUs);
    if (this.decodeStarts.size >= 64) {
      const oldest = this.decodeStarts.keys().next().value;
      if (oldest !== undefined) {
        this.decodeStarts.delete(oldest);
      }
    }
    this.decodeStarts.set(ts, { header, receivedAt, submittedAt: performance.now() });
    try {
      this.metrics.submitted += 1;
      this.decoder.decode(
        new EncodedVideoChunk({
          type: header.keyframe ? "key" : "delta",
          timestamp: ts,
          data: auView,
        }),
      );
    } catch (err) {
      console.error("VideoDecoder.decode threw", err);
      this.recoverFromError();
    }
  }

  /** 最近一帧头部；尚无帧时为 null。 */
  lastHeader(): VideoFrameHeader | null {
    return this.latestHeader;
  }

  /** Bounded real decoder/draw timings; missing measurements remain null. */
  diagnostics(): FramePipelineSnapshot { return this.metrics.snapshot(); }
  lastDrawTiming(): DrawTiming | null { return this.drawnTiming; }

  /**
   * 重置关键帧等待状态（后台标签降流恢复用，P0-3）：跳帧期间参考链已断，
   * 之后到达的 delta 直到下一个 keyframe 都不可解——复用首帧等待逻辑，
   * 丢弃 delta 并在 keyframe 到达时续播。尚未见到关键帧时调用无副作用。
   */
  resetForKeyframe(): void {
    if (!this.seenKeyframe) {
      return;
    }
    this.seenKeyframe = false;
    this.droppedBeforeKey = 0;
    this.clearPendingFrame();
    this.decodeStarts.clear();
    this.requestKeyframeThrottled(true);
  }

  /**
   * 应用从后台恢复前台时重建底层 VideoDecoder（专治 iOS VideoToolbox 切后台失效黑屏）。
   */
  resetForResume(): void {
    if (this.closed) return;
    try {
      this.decoder.close();
    } catch {
      // 忽略已关闭状态
    }
    this.seenKeyframe = false;
    this.droppedBeforeKey = 0;
    this.decodeStarts.clear();
    this.clearPendingFrame();
    this.metrics.resets += 1;
    try {
      this.decoder = this.createRawDecoder();
      this.configureDecoder();
      this.requestKeyframeThrottled(true);
    } catch (e) {
      console.error("VideoDecoder resetForResume failed", e);
    }
  }

  /** 关闭解码器；重复调用安全。 */
  close(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.closed = true;
    this.unsubResume?.();
    this.unsubResume = null;
    if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearPendingFrame();
    this.decodeStarts.clear();
    try {
      this.decoder.close();
    } catch {
      // 已关闭 / 未初始化，忽略
    }
  }

  private onOutput(frame: VideoFrame): void {
    if (this.closed) {
      frame.close();
      return;
    }
    const outputAt = performance.now();
    const submitted = this.decodeStarts.get(frame.timestamp);
    this.metrics.decoded += 1;
    if (submitted === undefined) {
      this.metrics.unmatchedOutput += 1;
      frame.close();
      this.requestKeyframeThrottled(false);
      return;
    }
    this.decodeStarts.delete(frame.timestamp);
    const cs = formatColorSpace(frame.colorSpace);
    if (cs !== undefined) {
      this.lastColorSpace = cs;
    }

    const now = performance.now();
    this.outputTimes.push(now);
    this.outputTimes = this.outputTimes.filter(
      (t) => now - t <= FPS_WINDOW_MS,
    );

    // Moonlight-qt 风格零缓冲丢旧保新 Pacer：
    // 若同一事件循环内突发解码出多帧（如网络抖动集中到达或 60Hz 屏看 144fps 流），
    // 立即 close 尚未上屏的旧帧、只保留最新帧，并在微任务内（0ms 不等 vsync）直绘到 desynchronized 2D 画布。
    if (this.pendingFrame !== null) {
      this.pendingFrame.frame.close();
      this.metrics.replacedBeforeDraw += 1;
    }
    this.pendingFrame = { frame, submitted, outputAt };
    if (!this.paintScheduled) {
      this.paintScheduled = true;
      queueMicrotask(() => {
        this.paintScheduled = false;
        const latest = this.pendingFrame;
        this.pendingFrame = null;
        if (latest !== null) {
          if (this.closed) {
            latest.frame.close();
          } else {
            this.paintFrame(latest);
          }
        }
      });
    }
  }

  private clearPendingFrame(): void {
    if (this.pendingFrame !== null) {
      this.pendingFrame.frame.close();
      this.pendingFrame = null;
    }
  }

  private paintFrame(decoded: DecodedFrame): void {
    const { frame, submitted, outputAt } = decoded;
    const paintStart = performance.now();
    const frameCodedWidth = frame.codedWidth;
    const frameCodedHeight = frame.codedHeight;
    const frameDisplayWidth = frame.displayWidth;
    const frameDisplayHeight = frame.displayHeight;
    let painted = false;
    try {
      const { canvas } = this;
      if (
        canvas.width !== frame.displayWidth ||
        canvas.height !== frame.displayHeight
      ) {
        canvas.width = frame.displayWidth;
        canvas.height = frame.displayHeight;
        // 尺寸变化后重新获取/确保低延迟不透明 2D 上下文
        this.ctx = null;
      }
      if (this.ctx === null && typeof canvas.getContext === "function") {
        this.ctx =
          canvas.getContext("2d", {
            alpha: false,
            desynchronized: true,
          }) ?? canvas.getContext("2d");
      }
      if (this.ctx) {
        this.ctx.drawImage(frame, 0, 0);
        painted = true;
      }
    } catch (error) {
      console.error("VideoFrame canvas draw failed", error);
    } finally {
      frame.close();
    }
    if (!painted) { this.metrics.drawFailures += 1; return; }
    this.metrics.painted += 1;
    const paintedAt = performance.now();
    const renderMs = paintedAt - paintStart;
    this.drawnTiming = {
      header: submitted.header,
      receivedUnixMs: performance.timeOrigin + submitted.receivedAt,
      drawnUnixMs: performance.timeOrigin + paintedAt,
      frameCodedWidth,
      frameCodedHeight,
      frameDisplayWidth,
      frameDisplayHeight,
      spsWidth: this.displayAspectWidth,
      spsHeight: this.displayAspectHeight,
    };
    if (this.onFrameDrawn) {
      try { this.onFrameDrawn(this.drawnTiming); }
      catch (error) { console.error("Frame draw observer failed", error); }
    }
    this.paintTimes.push(paintedAt);
    this.paintTimes = this.paintTimes.filter(time => paintedAt - time <= FPS_WINDOW_MS);
    if (submitted) {
      this.lastDecodeMs = outputAt - submitted.submittedAt;
      this.metrics.record({ decodeMs: this.lastDecodeMs, outputToDrawMs: paintStart - outputAt, drawMs: renderMs, receiveToDrawMs: paintedAt - submitted.receivedAt });
    }
    this.emitStats(false);
    // FreeRDP 风格帧级反压节流上报：每 4 帧或 ≥ 40ms 回传一次最新已渲染序号与解码队列深度
    if (this.onFrameAck && submitted !== undefined) {
      this.framesSinceAck += 1;
      const now = performance.now();
      if (this.framesSinceAck >= 4 || now - this.lastAckEmitAt >= 40) {
        this.framesSinceAck = 0;
        this.lastAckEmitAt = now;
        this.onFrameAck({
          lastRenderedSeq: submitted.header.seq,
          decodeQueue: this.decoder.decodeQueueSize,
          decodeMs: Math.round(this.lastDecodeMs),
          renderMs: Math.round(renderMs),
        });
      }
    }
  }

  private emitStats(force: boolean): void {
    const now = performance.now();
    const codec = this.drawnTiming?.header.codec;
    if (!force && codec === this.lastStatsCodec && now - this.lastStatsEmit < STATS_INTERVAL_MS) return;
    this.lastStatsEmit = now;
    this.lastStatsCodec = codec;
    this.onStats({
      fps: this.paintTimes.filter(time => now - time <= FPS_WINDOW_MS).length,
      decodedFps: this.outputTimes.filter(time => now - time <= FPS_WINDOW_MS).length,
      pipeline: this.metrics.snapshot(),
      decodeMs: this.lastDecodeMs,
      width: this.canvas.width,
      height: this.canvas.height,
      colorSpace: this.lastColorSpace,
      codec,
    });
  }
}

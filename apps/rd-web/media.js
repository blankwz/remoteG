import {
  VIDEO_HEADER_LEN,
  decodeImaAdpcm,
  extractHevcCodecFromAnnexB,
  parseVideoHeader,
} from "./protocol.js";

const CODEC_MAP = {
  H264_420: "avc1.42E033",
  H264_444: "avc1.F40033",
  HEVC_444: "hvc1.1.6.L153.B0",
  AV1: "av01.0.12M.08",
};

/** WebCodecs 低延迟解码渲染器（支持 H.264 / HEVC + 自动回退 + 弹出窗直绘桥接）。 */
export class WebMediaPipeline {
  constructor(canvas, { onNeedKeyframe, onStats, onFallbackH264 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onNeedKeyframe = onNeedKeyframe;
    this.onStats = onStats;
    this.onFallbackH264 = onFallbackH264;
    this.codec = CODEC_MAP.H264_420;
    this.seenKeyframe = false;
    this.recoverCount = 0;
    this.lastOutputAt = 0;
    this.popupWindows = new Set();
    this.audioCtx = null;
    this.audioMuted = true;
    this.audioNextTime = 0;
    this.decoder = this._createDecoder();
    this._configure();
  }

  attachPopup(win) {
    this.popupWindows.add(win);
  }

  detachPopup(win) {
    this.popupWindows.delete(win);
  }

  _createDecoder() {
    if (typeof VideoDecoder === "undefined") {
      return null;
    }
    return new VideoDecoder({
      output: (frame) => this._onVideoFrame(frame),
      error: () => this._recover(),
    });
  }

  _configure() {
    if (!this.decoder) return;
    try {
      this.decoder.configure({
        codec: this.codec,
        optimizeForLatency: true,
        hardwareAcceleration: this.recoverCount === 0 ? "prefer-hardware" : "no-preference",
      });
    } catch {
      this._recover();
    }
  }

  _recover() {
    if (!this.decoder || this.recoverCount >= 4) return;
    this.recoverCount += 1;
    try {
      this.decoder.close();
    } catch {
      // ignore
    }
    if (this.recoverCount >= 2 && (this.codec.startsWith("hvc1.") || this.codec.startsWith("av01."))) {
      this.codec = CODEC_MAP.H264_420;
      this.onFallbackH264?.();
    }
    this.seenKeyframe = false;
    this.decoder = this._createDecoder();
    this._configure();
    this.onNeedKeyframe?.();
  }

  pushVideoPacket(arrayBuffer, byteOffset = 0) {
    if (!this.decoder) return;
    const header = parseVideoHeader(arrayBuffer, byteOffset);
    const au = new Uint8Array(arrayBuffer, byteOffset + VIDEO_HEADER_LEN, header.payloadLen);

    if (header.keyframe && header.codec) {
      let targetCodec = CODEC_MAP[header.codec] ?? CODEC_MAP.H264_420;
      if (header.codec === "HEVC_444") {
        targetCodec = extractHevcCodecFromAnnexB(au) ?? targetCodec;
      }
      if (targetCodec !== this.codec) {
        this.codec = targetCodec;
        this._configure();
      }
    }

    if (!this.seenKeyframe) {
      if (!header.keyframe) {
        this.onNeedKeyframe?.();
        return;
      }
      this.seenKeyframe = true;
    }

    if (this.lastOutputAt > 0 && performance.now() - this.lastOutputAt > 1500) {
      this._recover();
      return;
    }

    try {
      this.decoder.decode(
        new EncodedVideoChunk({
          type: header.keyframe ? "key" : "delta",
          timestamp: Number(header.ptsUs),
          data: au,
        }),
      );
    } catch {
      this._recover();
    }
  }

  _onVideoFrame(frame) {
    this.lastOutputAt = performance.now();
    if (this.canvas.width !== frame.displayWidth || this.canvas.height !== frame.displayHeight) {
      this.canvas.width = frame.displayWidth;
      this.canvas.height = frame.displayHeight;
    }
    this.ctx?.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);

    // 零拷贝同步绘制到所有已拆出的独立同源弹出窗口（popup.html）
    for (const win of this.popupWindows) {
      if (win.closed) {
        this.popupWindows.delete(win);
        continue;
      }
      if (typeof win.__rdDrawFrame === "function") {
        try {
          win.__rdDrawFrame(frame);
        } catch {
          // 弹出窗可能正在关闭
        }
      }
    }
    this.onStats?.({ width: frame.displayWidth, height: frame.displayHeight, codec: this.codec });
    frame.close();
  }

  setAudioMuted(muted) {
    this.audioMuted = muted;
    if (!muted && !this.audioCtx && typeof AudioContext !== "undefined") {
      this.audioCtx = new AudioContext({ latencyHint: "interactive" });
    }
    if (!muted && this.audioCtx?.state === "suspended") {
      void this.audioCtx.resume();
    }
  }

  pushAudioFrame(sampleRate, channels, codec, bytes) {
    if (this.audioMuted || !this.audioCtx) return;
    const interleaved = codec === 1 ? decodeImaAdpcm(bytes, channels) : new Float32Array(0);
    if (interleaved.length === 0) return;
    const ch = Math.max(1, Math.min(2, channels));
    const frameCount = Math.floor(interleaved.length / ch);
    if (frameCount <= 0) return;
    const buf = this.audioCtx.createBuffer(ch, frameCount, sampleRate || 48000);
    for (let c = 0; c < ch; c += 1) {
      const dst = buf.getChannelData(c);
      for (let i = 0; i < frameCount; i += 1) {
        dst[i] = interleaved[i * ch + c];
      }
    }
    const src = this.audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.audioCtx.destination);
    const now = this.audioCtx.currentTime;
    const startAt = Math.max(now + 0.01, this.audioNextTime);
    src.start(startAt);
    this.audioNextTime = startAt + buf.duration;
  }

  close() {
    try {
      this.decoder?.close();
    } catch {
      // ignore
    }
    this.decoder = null;
    try {
      void this.audioCtx?.close();
    } catch {
      // ignore
    }
    this.audioCtx = null;
  }
}

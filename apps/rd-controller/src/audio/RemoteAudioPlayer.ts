/**
 * 远程音频低延迟播放器（Web Audio API + 纯 TS IMA-ADPCM 4:1 解码）。
 * 收到被控端 WASAPI Loopback 推送的 20ms 音频块后无缝拼接播放，自动平滑抖动缓冲（~40ms）。
 */

const STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
  73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449,
  494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272,
  2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
  10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

const INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];

function decodeImaAdpcm(bytes: Uint8Array, channels: number): Float32Array[] {
  const ch = Math.max(1, Math.min(2, channels));
  const headerLen = ch * 4;
  if (bytes.length <= headerLen) return [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pred = [0, 0];
  const idx = [0, 0];
  for (let c = 0; c < ch; c++) {
    pred[c] = dv.getInt16(c * 4, true);
    idx[c] = Math.max(0, Math.min(88, bytes[c * 4 + 2] ?? 0));
  }
  const nibbles = (bytes.length - headerLen) * 2;
  const extraFrames = Math.floor(nibbles / ch);
  const totalFrames = 1 + extraFrames;
  const out = Array.from({ length: ch }, () => new Float32Array(totalFrames));
  for (let c = 0; c < ch; c++) {
    out[c][0] = pred[c] / 32768;
  }
  let nibIdx = 0;
  for (let f = 1; f < totalFrames; f++) {
    for (let c = 0; c < ch; c++) {
      const bytePos = headerLen + (nibIdx >> 1);
      const b = bytes[bytePos] ?? 0;
      const code = (nibIdx & 1) === 0 ? b & 0x0f : (b >> 4) & 0x0f;
      nibIdx += 1;
      const step = STEP_TABLE[idx[c]];
      let diff = step >> 3;
      if (code & 4) diff += step;
      if (code & 2) diff += step >> 1;
      if (code & 1) diff += step >> 2;
      if (code & 8) pred[c] = Math.max(-32768, pred[c] - diff);
      else pred[c] = Math.min(32767, pred[c] + diff);
      idx[c] = Math.max(0, Math.min(88, idx[c] + INDEX_TABLE[code]));
      out[c][f] = pred[c] / 32768;
    }
  }
  return out;
}

export class RemoteAudioPlayer {
  private ctx: AudioContext | null = null;
  private nextTime = 0;
  private muted = false;

  setMuted(m: boolean): void {
    this.muted = m;
  }

  pushFrame(sampleRate: number, channels: number, codec: number, raw: number[] | Uint8Array): void {
    if (this.muted || sampleRate < 8000 || raw.length === 0) return;
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor({ latencyHint: "interactive", sampleRate });
      this.nextTime = this.ctx.currentTime + 0.04;
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    const ch = Math.max(1, Math.min(2, channels));
    let planes: Float32Array[];
    if (codec === 1) {
      planes = decodeImaAdpcm(bytes, ch);
    } else {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const frames = Math.floor(bytes.byteLength / (2 * ch));
      planes = Array.from({ length: ch }, () => new Float32Array(frames));
      for (let f = 0; f < frames; f++) {
        for (let c = 0; c < ch; c++) {
          planes[c][f] = dv.getInt16((f * ch + c) * 2, true) / 32768;
        }
      }
    }
    if (planes.length === 0 || planes[0].length === 0) return;
    const buf = this.ctx.createBuffer(planes.length, planes[0].length, sampleRate);
    for (let c = 0; c < planes.length; c++) {
      buf.getChannelData(c).set(planes[c]);
    }
    const now = this.ctx.currentTime;
    // 防漂移：若排程落后当前时间或超前 >200ms，重置到 35ms 抖动窗口
    if (this.nextTime < now || this.nextTime > now + 0.2) {
      this.nextTime = now + 0.035;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.ctx.destination);
    src.start(this.nextTime);
    this.nextTime += buf.duration;
  }

  close(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}

/**
 * remoteG Web 客户端二进制协议层（纯 ES 模块，浏览器与 Vitest 单测共用）。
 *
 * 严格对齐 remoteG 现有二进制格式：
 * 1. 25 字节视频帧头（小端，与 apps/rd-controller/src/video/decoder.ts 逐字节一致）；
 * 2. 9 字节 WebRTC DataChannel 分片头（大端，与 crates/rd-webrtc/src/framing.rs 逐字节一致）；
 * 3. IMA-ADPCM 4:1 解码表（与 apps/rd-agent/src/audio_loopback.rs 严格一致）；
 * 4. HEVC Annex-B SPS profile_tier_level 解析与 9 位设备码格式化。
 */

export const VIDEO_HEADER_LEN = 25;
export const FRAME_HEADER_LEN = 9;
export const MAX_CHUNK_BYTES = 15 * 1024;
export const MAX_INFLIGHT_MSGS = 64;

export const CHANNEL_CTRL = 0x01;
export const CHANNEL_MEDIA = 0x02;
export const FLAG_KEYFRAME = 0x80;

const VIDEO_CODECS = ["H264_420", "H264_444", "HEVC_444", "AV1"];

const STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
  73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449,
  494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272,
  2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
  10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

const INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];

/** 解析 25 字节小端视频帧头（与 decoder.ts 完全一致）。 */
export function parseVideoHeader(buf, byteOffset = 0) {
  const avail = buf.byteLength - byteOffset;
  if (avail < VIDEO_HEADER_LEN) {
    throw new Error(`video frame header too short: ${avail} < ${VIDEO_HEADER_LEN}`);
  }
  const view = new DataView(buf, byteOffset, VIDEO_HEADER_LEN);
  const flags = view.getUint8(20);
  const codecId = (flags >> 1) & 7;
  if ((flags & 0x80) !== 0 && codecId >= VIDEO_CODECS.length) {
    throw new Error(`unknown video codec ${codecId}`);
  }
  const header = {
    windowId: view.getBigUint64(0, true),
    seq: view.getUint32(8, true),
    ptsUs: view.getBigUint64(12, true),
    keyframe: (flags & 0x01) !== 0,
    payloadLen: view.getUint32(21, true),
  };
  if ((flags & 0x80) !== 0) {
    header.codec = VIDEO_CODECS[codecId];
  }
  return header;
}

/** 切分消息为 <= 15 KiB 的 9 字节头分片（与 crates/rd-webrtc/src/framing.rs 一致）。 */
export function chunkMessage(msgId, channelFlags, payload) {
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  const totalChunks = bytes.length === 0 ? 1 : Math.ceil(bytes.length / MAX_CHUNK_BYTES);
  const chunks = [];
  for (let idx = 0; idx < totalChunks; idx += 1) {
    const start = idx * MAX_CHUNK_BYTES;
    const end = Math.min(start + MAX_CHUNK_BYTES, bytes.length);
    const slice = bytes.subarray(start, end);
    const out = new Uint8Array(FRAME_HEADER_LEN + slice.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, msgId >>> 0, false);
    view.setUint16(4, idx, false);
    view.setUint16(6, totalChunks, false);
    view.setUint8(8, channelFlags & 0xff);
    out.set(slice, FRAME_HEADER_LEN);
    chunks.push(out);
  }
  return chunks;
}

/** 有界乱序分片重组器（与 crates/rd-webrtc/src/framing.rs 语义一致）。 */
export class WebRtcReassembler {
  constructor() {
    this.inflight = new Map();
    this.order = [];
  }

  pushChunk(raw) {
    const chunk = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (chunk.byteLength < FRAME_HEADER_LEN) {
      throw new Error(`chunk too short: ${chunk.byteLength}`);
    }
    const view = new DataView(chunk.buffer, chunk.byteOffset, FRAME_HEADER_LEN);
    const msgId = view.getUint32(0, false);
    const idx = view.getUint16(4, false);
    const total = view.getUint16(6, false);
    const channelFlags = view.getUint8(8);
    if (total === 0 || idx >= total) {
      throw new Error(`invalid chunk header: idx=${idx}, total=${total}`);
    }
    const body = chunk.subarray(FRAME_HEADER_LEN);
    if (total === 1) {
      return { msgId, channelFlags, payload: body.slice() };
    }

    let entry = this.inflight.get(msgId);
    if (!entry) {
      while (this.inflight.size >= MAX_INFLIGHT_MSGS && this.order.length > 0) {
        const oldest = this.order.shift();
        this.inflight.delete(oldest);
      }
      entry = {
        channelFlags,
        total,
        received: 0,
        totalBytes: 0,
        parts: new Array(total).fill(null),
      };
      this.inflight.set(msgId, entry);
      this.order.push(msgId);
    }

    if (entry.parts[idx] === null) {
      entry.parts[idx] = body.slice();
      entry.received += 1;
      entry.totalBytes += body.byteLength;
    }

    if (entry.received < entry.total) {
      return null;
    }

    this.inflight.delete(msgId);
    const pos = this.order.indexOf(msgId);
    if (pos >= 0) this.order.splice(pos, 1);

    const payload = new Uint8Array(entry.totalBytes);
    let offset = 0;
    for (const part of entry.parts) {
      payload.set(part, offset);
      offset += part.byteLength;
    }
    return { msgId, channelFlags: entry.channelFlags, payload };
  }
}

/** 解码 remoteG IMA-ADPCM 4:1 音频块为交错 Float32 PCM（[-1, 1]）。 */
export function decodeImaAdpcm(bytes, channels = 2) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ch = Math.max(1, Math.min(2, channels | 0));
  const headerBytes = ch * 4;
  if (data.byteLength < headerBytes) {
    return new Float32Array(0);
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const pred = [0, 0];
  const idx = [0, 0];
  const out = [];

  for (let c = 0; c < ch; c += 1) {
    pred[c] = view.getInt16(c * 4, true);
    idx[c] = Math.max(0, Math.min(88, data[c * 4 + 2]));
    out.push(pred[c] / 32768);
  }

  let curCh = 0;
  for (let i = headerBytes; i < data.byteLength; i += 1) {
    const packed = data[i];
    for (let half = 0; half < 2; half += 1) {
      const code = half === 0 ? packed & 0x0f : (packed >> 4) & 0x0f;
      const step = STEP_TABLE[idx[curCh]];
      let vpdiff = step >> 3;
      if ((code & 4) !== 0) vpdiff += step;
      if ((code & 2) !== 0) vpdiff += step >> 1;
      if ((code & 1) !== 0) vpdiff += step >> 2;
      if ((code & 8) !== 0) {
        pred[curCh] = Math.max(-32768, pred[curCh] - vpdiff);
      } else {
        pred[curCh] = Math.min(32767, pred[curCh] + vpdiff);
      }
      idx[curCh] = Math.max(0, Math.min(88, idx[curCh] + INDEX_TABLE[code]));
      out.push(pred[curCh] / 32768);
      curCh = (curCh + 1) % ch;
    }
  }
  return Float32Array.from(out);
}

/** 从 HEVC Annex-B SPS 提取精确 WebCodecs hvc1 字符串。 */
export function extractHevcCodecFromAnnexB(au) {
  let i = 0;
  while (i + 4 < au.length) {
    let startLen = 0;
    if (au[i] === 0 && au[i + 1] === 0 && au[i + 2] === 1) startLen = 3;
    else if (au[i] === 0 && au[i + 1] === 0 && au[i + 2] === 0 && au[i + 3] === 1) startLen = 4;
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
      const rbsp = [];
      for (let k = nalStart + 2; k < nalEnd && rbsp.length < 16; k += 1) {
        if (k >= nalStart + 4 && au[k] === 0x03 && au[k - 1] === 0x00 && au[k - 2] === 0x00) {
          continue;
        }
        rbsp.push(au[k]);
      }
      if (rbsp.length >= 13) {
        const b1 = rbsp[1];
        const profileSpace = (b1 >> 6) & 0x03;
        const tierFlag = (b1 >> 5) & 0x01;
        const profileIdc = b1 & 0x1f;
        const compat = ((rbsp[2] << 24) | (rbsp[3] << 16) | (rbsp[4] << 8) | rbsp[5]) >>> 0;
        let reversed = 0;
        for (let bit = 0; bit < 32; bit += 1) {
          if ((compat & (1 << bit)) !== 0) reversed |= 1 << (31 - bit);
        }
        const levelIdc = rbsp[12];
        const spaceTag = ["", "A", "B", "C"][profileSpace] ?? "";
        const tierChar = tierFlag === 1 ? "H" : "L";
        return `hvc1.${spaceTag}${profileIdc}.${(reversed >>> 0).toString(16)}.${tierChar}${levelIdc}.B0`;
      }
    }
    i = nalEnd;
  }
  return null;
}

/** 格式化 9 位设备码为 `XXX XXX XXX`。 */
export function formatDeviceCode(raw) {
  const digits = String(raw ?? "").replace(/\D+/g, "").slice(0, 9);
  if (digits.length <= 3) return digits;
  return digits.match(/.{1,3}/g)?.join(" ") ?? digits;
}

/**
 * 将 object-fit: contain 画布上的浏览器鼠标坐标精准映射到远端视频像素坐标。
 */
export function mapCanvasPoint(clientX, clientY, rect, videoW, videoH) {
  if (!rect || rect.width <= 0 || rect.height <= 0 || videoW <= 0 || videoH <= 0) {
    return null;
  }
  const scale = Math.min(rect.width / videoW, rect.height / videoH);
  const drawW = videoW * scale;
  const drawH = videoH * scale;
  const offsetX = rect.left + (rect.width - drawW) / 2;
  const offsetY = rect.top + (rect.height - drawH) / 2;
  const x = Math.round(Math.max(0, Math.min(videoW, (clientX - offsetX) / scale)));
  const y = Math.round(Math.max(0, Math.min(videoH, (clientY - offsetY) / scale)));
  return { x, y };
}

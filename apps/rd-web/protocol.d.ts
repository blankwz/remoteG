export const VIDEO_HEADER_LEN: number;
export const FRAME_HEADER_LEN: number;
export const MAX_CHUNK_BYTES: number;
export const MAX_INFLIGHT_MSGS: number;
export const CHANNEL_CTRL: number;
export const CHANNEL_MEDIA: number;
export const FLAG_KEYFRAME: number;

export interface WebVideoFrameHeader {
  windowId: bigint;
  seq: number;
  ptsUs: bigint;
  keyframe: boolean;
  codec?: string;
  payloadLen: number;
}

export function parseVideoHeader(buf: ArrayBuffer, byteOffset?: number): WebVideoFrameHeader;
export function chunkMessage(
  msgId: number,
  channelFlags: number,
  payload: Uint8Array | ArrayBuffer,
): Uint8Array[];

export class WebRtcReassembler {
  pushChunk(raw: Uint8Array | ArrayBuffer): {
    msgId: number;
    channelFlags: number;
    payload: Uint8Array;
  } | null;
}

export function decodeImaAdpcm(bytes: Uint8Array | ArrayBuffer, channels?: number): Float32Array;
export function extractHevcCodecFromAnnexB(au: Uint8Array): string | null;
export function formatDeviceCode(raw: string): string;
export function mapCanvasPoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  videoW: number,
  videoH: number,
): { x: number; y: number } | null;

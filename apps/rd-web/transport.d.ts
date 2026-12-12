export interface WebRemoteTransportOptions {
  onState?: (mode: string, text: string) => void;
  onControl?: (payload: Uint8Array) => void;
  onMedia?: (payload: Uint8Array) => void;
  onIceCandidate?: (candidate: unknown) => void;
  onLog?: (msg: string) => void;
}

export class WebRemoteTransport {
  pc: RTCPeerConnection | null;
  ctrlDc: RTCDataChannel | null;
  mediaDc: RTCDataChannel | null;

  constructor(opts?: WebRemoteTransportOptions);
  resolveCode(waystationBase: string, code9: string, roomSecret?: string): Promise<unknown>;
  postSignal(
    waystationBase: string,
    roomId: string,
    body: {
      fromPeer: string;
      toPeer: string;
      kind: string;
      payload: string;
      roomSecret?: string;
    },
  ): Promise<unknown>;
  pollSignals(
    waystationBase: string,
    roomId: string,
    toPeer: string,
    sinceSeq?: number,
    roomSecret?: string,
  ): Promise<unknown>;
  applyRemoteAnswer(sdp: string): Promise<void>;
  addRemoteIceCandidate(candidateInit: RTCIceCandidateInit): Promise<void>;
  startWebRtcP2p(stunUrls?: string[]): Promise<RTCSessionDescriptionInit>;
  sendControlJson(obj: unknown): boolean;
  sendControlBytes(bytes: Uint8Array): boolean;
  waitForControlDrain(maxBufferedBytes?: number): Promise<void>;
  sendMediaBytes(bytes: Uint8Array): boolean;
  close(): void;
}

import {
  CHANNEL_CTRL,
  CHANNEL_MEDIA,
  WebRtcReassembler,
  chunkMessage,
} from "./protocol.js";

/**
 * 浏览器端混合传输器：
 * 1. 先通过现有 workers/rd-waystation 的 9 位短码接口解析目标端点与房间信令；
 * 2. 建立 RTCPeerConnection 双 DataChannel（`rd-ctrl` + `rd-media`）竞速 WebRTC P2P 直连；
 * 3. 遇双对称 NAT 或宿主未开启 WebRTC 数据面时清晰回报回退中继状态。
 */
export class WebRemoteTransport {
  constructor({ onState, onControl, onMedia, onIceCandidate, onLog } = {}) {
    this.onState = onState;
    this.onControl = onControl;
    this.onMedia = onMedia;
    this.onIceCandidate = onIceCandidate;
    this.onLog = onLog;
    this.pc = null;
    this.ctrlDc = null;
    this.mediaDc = null;
    this.msgSeq = 1;
    this.reassembler = new WebRtcReassembler();
  }

  async resolveCode(waystationBase, code9, roomSecret = "") {
    const cleanBase = waystationBase.replace(/\/+$/, "");
    const cleanCode = code9.replace(/\s+/g, "");
    const url = new URL(`${cleanBase}/api/codes/${encodeURIComponent(cleanCode)}`);
    const headers = {};
    if (roomSecret) {
      url.searchParams.set("roomSecret", roomSecret);
      headers["X-Room-Secret"] = roomSecret;
    }
    const resp = await fetch(url.toString(), { method: "GET", headers });
    if (!resp.ok) {
      throw new Error(`设备码解析失败（HTTP ${resp.status}）`);
    }
    return resp.json();
  }

  async postSignal(waystationBase, roomId, { fromPeer, toPeer, kind, payload, roomSecret = "" }) {
    const cleanBase = waystationBase.replace(/\/+$/, "");
    const url = `${cleanBase}/api/rooms/${encodeURIComponent(roomId)}/signal`;
    const headers = { "Content-Type": "application/json" };
    if (roomSecret) headers["X-Room-Secret"] = roomSecret;
    const resp = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ fromPeer, toPeer, kind, payload, roomSecret }),
    });
    if (!resp.ok) {
      throw new Error(`信令投递失败（HTTP ${resp.status}）`);
    }
    return resp.json();
  }

  async pollSignals(waystationBase, roomId, toPeer, sinceSeq = 0, roomSecret = "") {
    const cleanBase = waystationBase.replace(/\/+$/, "");
    const url = new URL(`${cleanBase}/api/rooms/${encodeURIComponent(roomId)}/signal`);
    url.searchParams.set("to", toPeer);
    url.searchParams.set("since", String(sinceSeq));
    const headers = {};
    if (roomSecret) {
      url.searchParams.set("roomSecret", roomSecret);
      headers["X-Room-Secret"] = roomSecret;
    }
    const resp = await fetch(url.toString(), { method: "GET", headers });
    if (!resp.ok) {
      throw new Error(`信令拉取失败（HTTP ${resp.status}）`);
    }
    return resp.json();
  }

  async applyRemoteAnswer(sdp) {
    if (!this.pc) return;
    await this.pc.setRemoteDescription({ type: "answer", sdp });
  }

  async addRemoteIceCandidate(candidateInit) {
    if (!this.pc) return;
    await this.pc.addIceCandidate(candidateInit);
  }

  async startWebRtcP2p(stunUrls = ["stun:stun.cloudflare.com:3478", "stun:stun.miwifi.com:3478"]) {
    this.close();
    this.onState?.("connecting", "正在协商 WebRTC P2P 直连…");
    const pc = new RTCPeerConnection({
      iceServers: stunUrls.map((urls) => ({ urls })),
    });
    this.pc = pc;

    const ctrl = pc.createDataChannel("rd-ctrl", { ordered: true });
    ctrl.binaryType = "arraybuffer";
    ctrl.onopen = () => {
      this.onState?.("p2p", "WebRTC P2P 直连已就绪");
      this.onLog?.("DataChannel rd-ctrl 已打开");
    };
    ctrl.onmessage = (ev) => this._handleIncoming(ev.data, true);
    this.ctrlDc = ctrl;

    const media = pc.createDataChannel("rd-media", { ordered: false, maxRetransmits: 0 });
    media.binaryType = "arraybuffer";
    media.onmessage = (ev) => this._handleIncoming(ev.data, false);
    this.mediaDc = media;

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        const init = typeof ev.candidate.toJSON === "function" ? ev.candidate.toJSON() : ev.candidate;
        this.onIceCandidate?.(init);
      }
    };

    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      this.onLog?.(`ICE 状态: ${st}`);
      if (st === "failed" || st === "disconnected") {
        this.onState?.("relay", "P2P 未直通，自动保持中继保底");
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    return offer;
  }

  _handleIncoming(raw, isCtrl) {
    try {
      const msg = this.reassembler.pushChunk(new Uint8Array(raw));
      if (!msg) return;
      if (isCtrl || (msg.channelFlags & CHANNEL_CTRL) !== 0) {
        this.onControl?.(msg.payload);
      } else {
        this.onMedia?.(msg.payload);
      }
    } catch (err) {
      this.onLog?.(`分片解析丢弃: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  sendControlJson(obj) {
    if (!this.ctrlDc || this.ctrlDc.readyState !== "open") return false;
    const payload = new TextEncoder().encode(JSON.stringify(obj));
    const chunks = chunkMessage(this.msgSeq++, CHANNEL_CTRL, payload);
    for (const c of chunks) {
      this.ctrlDc.send(c);
    }
    return true;
  }

  sendControlBytes(bytes) {
    if (!this.ctrlDc || this.ctrlDc.readyState !== "open") return false;
    const chunks = chunkMessage(this.msgSeq++, CHANNEL_CTRL, bytes);
    for (const c of chunks) {
      this.ctrlDc.send(c);
    }
    return true;
  }

  async waitForControlDrain(maxBufferedBytes = 256 * 1024) {
    const dc = this.ctrlDc;
    if (!dc || dc.readyState !== "open") return;
    if ((dc.bufferedAmount ?? 0) <= maxBufferedBytes) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (typeof dc.removeEventListener === "function") {
          dc.removeEventListener("bufferedamountlow", finish);
        }
        resolve();
      };
      const timer = setTimeout(finish, 50);
      if (typeof dc.addEventListener === "function") {
        dc.bufferedAmountLowThreshold = Math.floor(maxBufferedBytes / 2);
        dc.addEventListener("bufferedamountlow", finish, { once: true });
      }
    });
  }

  sendMediaBytes(bytes) {
    if (!this.mediaDc || this.mediaDc.readyState !== "open") return false;
    const chunks = chunkMessage(this.msgSeq++, CHANNEL_MEDIA, bytes);
    for (const c of chunks) {
      this.mediaDc.send(c);
    }
    return true;
  }

  close() {
    try {
      this.ctrlDc?.close();
      this.mediaDc?.close();
      this.pc?.close();
    } catch {
      // ignore
    }
    this.ctrlDc = null;
    this.mediaDc = null;
    this.pc = null;
  }
}

import { WebMediaPipeline } from "./media.js";
import { formatDeviceCode, mapCanvasPoint } from "./protocol.js";
import { WebRemoteTransport } from "./transport.js";

const waystationInput = document.getElementById("waystationUrl");
const codeInput = document.getElementById("deviceCode");
const secretInput = document.getElementById("roomSecret");
const connectBtn = document.getElementById("connectBtn");
const disconnectBtn = document.getElementById("disconnectBtn");
const statusLog = document.getElementById("statusLog");
const linkDot = document.getElementById("linkDot");
const linkText = document.getElementById("linkText");
const canvas = document.getElementById("remoteCanvas");
const canvasHost = document.getElementById("canvasHost");
const dropMask = document.getElementById("dropMask");
const imeForm = document.getElementById("imeForm");
const imeInput = document.getElementById("imeInput");
const audioToggleBtn = document.getElementById("audioToggleBtn");
const muteHostBtn = document.getElementById("muteHostBtn");
const pasteRemoteBtn = document.getElementById("pasteRemoteBtn");
const pullClipBtn = document.getElementById("pullClipBtn");
const popoutBtn = document.getElementById("popoutBtn");
const pipBtn = document.getElementById("pipBtn");
const keycapBar = document.getElementById("keycapBar");

const MAX_DROP_FILE_BYTES = 64 * 1024 * 1024;
const MAX_CLIP_IMAGE_BYTES = 4 * 1024 * 1024;
const DROP_CHUNK_BYTES = 14 * 1024;
let nextDropXferId = 1;

let audioOn = false;
let muteHost = false;
let signalPollTimer = null;
let activeRoom = null;
const webClientPeerId = `web-${Math.random().toString(36).slice(2, 10)}`;

function bytesToBase64(bytes) {
  const parts = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(parts.join(""));
}

function log(msg) {
  const ts = new Date().toLocaleTimeString();
  statusLog.textContent = `[${ts}] ${msg}\n${statusLog.textContent}`.slice(0, 2400);
}

function setLinkState(mode, text) {
  linkDot.className = "dot";
  if (mode === "p2p") linkDot.classList.add("p2p");
  else if (mode === "relay" || mode === "connecting") linkDot.classList.add("relay");
  else if (mode === "error") linkDot.classList.add("err");
  linkText.textContent = text;
}

const transport = new WebRemoteTransport({
  onState: setLinkState,
  onLog: log,
  onMedia: (payload) => media.pushVideoPacket(payload.buffer, payload.byteOffset),
  onIceCandidate: (candidate) => {
    if (!activeRoom) return;
    void transport
      .postSignal(activeRoom.base, activeRoom.roomId, {
        fromPeer: webClientPeerId,
        toPeer: activeRoom.peerId,
        kind: "ice",
        payload: JSON.stringify(candidate),
        roomSecret: activeRoom.secret,
      })
      .catch(() => undefined);
  },
  onControl: (payload) => {
    try {
      const msg = JSON.parse(new TextDecoder().decode(payload));
      if (msg.type === "audio_frame" && Array.isArray(msg.data)) {
        media.pushAudioFrame(msg.sampleRate, msg.channels, msg.codec, Uint8Array.from(msg.data));
      } else if (msg.type === "clipboard_data" && typeof msg.text === "string") {
        void navigator.clipboard
          ?.writeText(msg.text)
          .then(() => log(`已拉取远端剪贴板（${msg.text.length} 字）`))
          .catch(() => log(`远端剪贴板：${msg.text.slice(0, 120)}`));
      }
    } catch {
      // 忽略非 JSON 控制消息
    }
  },
});

const media = new WebMediaPipeline(canvas, {
  onNeedKeyframe: () => transport.sendControlJson({ type: "request_keyframe", windowId: 0 }),
  onFallbackH264: () => log("HEVC 解码不可用，已自动回退 H.264 4:2:0"),
  onStats: ({ width, height, codec }) => {
    canvas.dataset.codec = codec;
    canvas.dataset.size = `${width}x${height}`;
  },
});

// 9 位设备码智能 3-3-3 分组
codeInput.addEventListener("input", () => {
  const formatted = formatDeviceCode(codeInput.value);
  if (codeInput.value !== formatted) codeInput.value = formatted;
});

connectBtn.addEventListener("click", async () => {
  const base = waystationInput.value.trim();
  const code = codeInput.value.replace(/\s+/g, "");
  if (!base || code.length < 6) {
    log("请填写空间站地址与 9 位设备码");
    return;
  }
  connectBtn.disabled = true;
  disconnectBtn.disabled = false;
  try {
    setLinkState("connecting", "正在通过空间站解析设备码…");
    const resolved = await transport.resolveCode(base, code, secretInput.value.trim());
    const entry = resolved?.entry ?? resolved;
    log(`设备码解析成功: ${entry?.nickname ?? code}`);
    const secret = secretInput.value.trim();
    activeRoom =
      entry?.roomId && entry?.peerId
        ? { base, roomId: entry.roomId, peerId: entry.peerId, secret }
        : null;
    const offer = await transport.startWebRtcP2p();
    if (entry?.roomId && entry?.peerId && offer?.sdp) {
      await transport.postSignal(base, entry.roomId, {
        fromPeer: webClientPeerId,
        toPeer: entry.peerId,
        kind: "offer",
        payload: offer.sdp,
        roomSecret: secret,
      });
      let sinceSeq = 0;
      clearInterval(signalPollTimer);
      signalPollTimer = setInterval(async () => {
        try {
          const res = await transport.pollSignals(base, entry.roomId, webClientPeerId, sinceSeq, secret);
          for (const sig of res.signals ?? []) {
            sinceSeq = Math.max(sinceSeq, sig.seq);
            if (sig.kind === "answer") {
              await transport.applyRemoteAnswer(sig.payload);
            } else if (sig.kind === "ice") {
              await transport.addRemoteIceCandidate(JSON.parse(sig.payload));
            }
          }
        } catch {
          // 轮询出错不打断已建连接
        }
      }, 800);
      log("已通过空间站信箱投递 WebRTC Offer 并开始协商应答");
    } else {
      log("已创建本地 WebRTC Offer（rd-ctrl + rd-media），等待对端应答");
    }
  } catch (err) {
    activeRoom = null;
    setLinkState("error", "连接失败");
    log(err instanceof Error ? err.message : String(err));
    connectBtn.disabled = false;
    disconnectBtn.disabled = true;
  }
});

disconnectBtn.addEventListener("click", () => {
  clearInterval(signalPollTimer);
  signalPollTimer = null;
  activeRoom = null;
  transport.close();
  connectBtn.disabled = false;
  disconnectBtn.disabled = true;
  setLinkState("idle", "已断开连接");
  log("会话已断开");
});

keycapBar.addEventListener("click", (ev) => {
  const btn = ev.target.closest("button[data-combo]");
  if (!btn) return;
  const keys = btn.dataset.combo.split("+");
  transport.sendControlJson({ type: "key_combo", keys });
  log(`发送快捷组合键: ${btn.dataset.combo}`);
});

imeForm.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const text = imeInput.value;
  if (!text) return;
  transport.sendControlJson({ type: "text_commit", text });
  log(`已提交本机输入法文本（${text.length} 字）`);
  imeInput.value = "";
});

audioToggleBtn.addEventListener("click", () => {
  audioOn = !audioOn;
  media.setAudioMuted(!audioOn);
  audioToggleBtn.textContent = `声音：${audioOn ? "开" : "关"}`;
  transport.sendControlJson({ type: "audio_control", enabled: audioOn, muteHost });
});

muteHostBtn.addEventListener("click", () => {
  muteHost = !muteHost;
  muteHostBtn.textContent = `静音被控端：${muteHost ? "开" : "关"}`;
  if (audioOn) {
    transport.sendControlJson({ type: "audio_control", enabled: true, muteHost });
  }
});

popoutBtn.addEventListener("click", () => {
  const w = Math.max(640, canvas.width || 1100);
  const h = Math.max(420, canvas.height || 720);
  const win = window.open("./popup.html", `rd-popout-${Date.now()}`, `width=${w},height=${h}`);
  if (!win) {
    log("浏览器拦截了弹出窗口，请允许弹窗权限");
    return;
  }
  media.attachPopup(win);
  log("已拆出独立 OS 弹出窗口");
});

pasteRemoteBtn?.addEventListener("click", async () => {
  try {
    if (typeof navigator.clipboard?.read === "function") {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (!item.types.includes("image/png")) continue;
          const blob = await item.getType("image/png");
          if (blob.size > 0 && blob.size <= MAX_CLIP_IMAGE_BYTES) {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const imageBase64 = bytesToBase64(bytes);
            if (transport.sendControlJson({ type: "clipboard_write", mimeType: "image/png", imageBase64 })) {
              log(`已发送本机剪贴板图片到远端（${Math.round(blob.size / 1024)} KB）`);
            } else {
              log("请先建立远程连接后再发送剪贴板");
            }
            return;
          }
        }
      } catch {
        // 回退读取纯文本剪贴板
      }
    }
    if (!navigator.clipboard?.readText) {
      log("当前浏览器环境不支持读取本机剪贴板（需 HTTPS 或 localhost）");
      return;
    }
    const text = await navigator.clipboard.readText();
    if (!text) {
      log("本机剪贴板为空");
      return;
    }
    if (transport.sendControlJson({ type: "clipboard_write", text })) {
      log(`已发送本机剪贴板到远端（${text.length} 字）`);
    } else {
      log("请先建立远程连接后再发送剪贴板");
    }
  } catch (err) {
    log(`读取本机剪贴板失败: ${err instanceof Error ? err.message : String(err)}`);
  }
});

pullClipBtn?.addEventListener("click", () => {
  if (transport.sendControlJson({ type: "clipboard_pull", mimeType: "text/plain" })) {
    log("已请求读取远端剪贴板…");
  } else {
    log("请先建立远程连接后再拉取剪贴板");
  }
});

window.addEventListener("message", (ev) => {
  if (ev.origin !== window.location.origin) return;
  if (ev.data?.type === "rd:popup-resize") {
    transport.sendControlJson({
      type: "viewport",
      width: ev.data.width,
      height: ev.data.height,
    });
  } else if (ev.data?.type === "rd:popup-input" && ev.data.payload) {
    transport.sendControlJson(ev.data.payload);
  }
});

pipBtn.addEventListener("click", async () => {
  if (!("documentPictureInPicture" in window)) {
    log("当前浏览器不支持置顶 Document PiP（需 Chrome / Edge 116+）");
    return;
  }
  try {
    const pipWin = await window.documentPictureInPicture.requestWindow({
      width: 640,
      height: 400,
    });
    pipWin.document.body.style.margin = "0";
    pipWin.document.body.style.background = "#070708";
    const pipCanvas = pipWin.document.createElement("canvas");
    pipCanvas.style.width = "100%";
    pipCanvas.style.height = "100%";
    pipCanvas.style.objectFit = "contain";
    pipWin.document.body.appendChild(pipCanvas);
    const pipCtx = pipCanvas.getContext("2d");
    pipWin.__rdDrawFrame = (frame) => {
      if (pipCanvas.width !== frame.displayWidth || pipCanvas.height !== frame.displayHeight) {
        pipCanvas.width = frame.displayWidth;
        pipCanvas.height = frame.displayHeight;
      }
      pipCtx.drawImage(frame, 0, 0, pipCanvas.width, pipCanvas.height);
    };
    media.attachPopup(pipWin);
    pipWin.addEventListener("pagehide", () => media.detachPopup(pipWin));
    log("已开启置顶画中画（Document PiP）");
  } catch (err) {
    log(`开启置顶画中画失败: ${err instanceof Error ? err.message : String(err)}`);
  }
});

// 拖拽文件上传
canvasHost.addEventListener("dragover", (ev) => {
  ev.preventDefault();
  dropMask.classList.add("visible");
});
canvasHost.addEventListener("dragleave", () => dropMask.classList.remove("visible"));
canvasHost.addEventListener("drop", async (ev) => {
  ev.preventDefault();
  dropMask.classList.remove("visible");
  const files = Array.from(ev.dataTransfer?.files ?? []);
  if (files.length === 0) return;
  for (const file of files) {
    if (file.size > MAX_DROP_FILE_BYTES) {
      log(`跳过超大文件 ${file.name}（超过 64 MiB 浏览器传输上限）`);
      continue;
    }
    const xferId = nextDropXferId++;
    const offered = transport.sendControlJson({
      type: "file_drop_offer",
      xferId,
      name: file.name,
      size: file.size,
    });
    if (!offered) {
      log(`未连接控制通道，无法发送文件 ${file.name}`);
      continue;
    }
    const totalChunks = Math.max(1, Math.ceil(file.size / DROP_CHUNK_BYTES));
    let offset = 0;
    let seq = 0;
    let aborted = false;
    while (offset < file.size || seq === 0) {
      const end = Math.min(offset + DROP_CHUNK_BYTES, file.size);
      const slice = new Uint8Array(await file.slice(offset, end).arrayBuffer());
      const eof = end >= file.size;
      const packet = new Uint8Array(11 + slice.length);
      const dv = new DataView(packet.buffer);
      dv.setUint8(0, 0x46); // 'F'
      dv.setUint8(1, 0x43); // 'C'
      dv.setUint32(2, xferId >>> 0, false);
      dv.setUint32(6, seq >>> 0, false);
      dv.setUint8(10, eof ? 1 : 0);
      packet.set(slice, 11);
      await transport.waitForControlDrain();
      if (!transport.sendControlBytes(packet)) {
        aborted = true;
        break;
      }
      offset = end;
      seq += 1;
      if (seq % 16 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
      if (eof) break;
    }
    if (aborted) {
      log(`控制数据通道已断开，${file.name} 分片发送中断`);
    } else {
      transport.sendControlJson({ type: "file_drop_complete", xferId, name: file.name, size: file.size });
      log(`已分片发送文件 ${file.name}（${totalChunks} 片，${file.size} 字节）`);
    }
  }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => undefined);
}

// 画布完整交互键鼠输入映射（object-fit: contain 精确坐标 + 滚轮 + 键盘）
function canvasCoords(ev) {
  const rect = canvas.getBoundingClientRect();
  return mapCanvasPoint(ev.clientX, ev.clientY, rect, canvas.width || 1920, canvas.height || 1080);
}

canvas.addEventListener("pointermove", (ev) => {
  const pt = canvasCoords(ev);
  if (pt) transport.sendControlJson({ type: "mouse_move", ...pt });
});

canvas.addEventListener("pointerdown", (ev) => {
  canvas.focus();
  const pt = canvasCoords(ev);
  if (pt) transport.sendControlJson({ type: "mouse_button", ...pt, button: ev.button, down: true });
});

canvas.addEventListener("pointerup", (ev) => {
  const pt = canvasCoords(ev);
  if (pt) transport.sendControlJson({ type: "mouse_button", ...pt, button: ev.button, down: false });
});

canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());

canvas.addEventListener(
  "wheel",
  (ev) => {
    ev.preventDefault();
    const pt = canvasCoords(ev);
    if (pt) transport.sendControlJson({ type: "mouse_wheel", ...pt, dx: ev.deltaX, dy: ev.deltaY });
  },
  { passive: false },
);

canvas.addEventListener("keydown", (ev) => {
  if (ev.isComposing) return;
  ev.preventDefault();
  transport.sendControlJson({
    type: "key_event",
    code: ev.code,
    key: ev.key,
    down: true,
    ctrl: ev.ctrlKey,
    alt: ev.altKey,
    shift: ev.shiftKey,
    meta: ev.metaKey,
  });
});

canvas.addEventListener("keyup", (ev) => {
  if (ev.isComposing) return;
  ev.preventDefault();
  transport.sendControlJson({
    type: "key_event",
    code: ev.code,
    key: ev.key,
    down: false,
    ctrl: ev.ctrlKey,
    alt: ev.altKey,
    shift: ev.shiftKey,
    meta: ev.metaKey,
  });
});

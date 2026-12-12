# remoteG Web Client (`apps/rd-web`)

免安装浏览器远程控制工作台（与桌面端 Tauri `apps/rd-controller` 完全解耦）。

## 特性
- **二进制协议零分叉复用**：
  - 25 字节小端视频帧头与 `apps/rd-controller/src/video/decoder.ts` 逐字节一致；
  - 9 字节大端 WebRTC DataChannel 分片头（`<= 15 KiB`）与 `crates/rd-webrtc/src/framing.rs` 逐字节一致；
  - IMA-ADPCM 4:1 音频解码表与 `apps/rd-agent/src/audio_loopback.rs` 严格一致。
- **WebCodecs 原生硬解**：支持 H.264 / HEVC（带 SPS `profile_tier_level` 解析与自动 H.264 回退）。
- **独立弹出窗口 & 置顶画中画 & PWA**：支持 `window.open` 零拷贝同步绘帧、Chrome/Edge 116+ Document PiP 以及桌面 PWA（`window-controls-overlay`）。

## 本地预览
```bash
python3 -m http.server 8080 -d apps/rd-web
```
打开 `http://127.0.0.1:8080/` 即可使用；也可直接作为 Cloudflare Pages / Workers 静态资源托管。

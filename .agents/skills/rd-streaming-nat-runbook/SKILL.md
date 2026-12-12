---
name: rd-streaming-nat-runbook
description: >-
  Engineering invariants and debugging runbook for remoteG video streaming, single-window capture,
  rate control, intentional disconnect semantics, Waystation deduplication, and NAT/P2P traversal.
  Use when modifying rd-agent capture/encoding/backpressure, rd-encode rate control, Waystation
  connection logic, or Windows/macOS cross-platform remote control flows.
---

# remoteG Streaming, Capture & NAT Invariants

## 1. Video Backpressure & Rate Control (No Periodic Stutter)
- **`frame_seq` invariant** (`apps/rd-agent/src/window_session.rs`): ONLY increment `frame_seq`
  inside `if let Some(au) = step.au` (both main capture loop and idle IDR self-heal branch).
  Incrementing before `fps_cap` or backpressure drops causes `frame_ack_backpressured` to self-lock
  for 2 seconds until stale timeout fires.
- **Low-RTT jitter guard** (`crates/rd-encode/src/rate.rs`): Require an absolute RTT delta floor
  (`rtt_delta >= 15.0ms` for severe, `>= 8.0ms` for bad) alongside ratio checks so normal 2ms→6ms
  LAN/P2P jitter never halves bitrate.
- **Same-city P2P LAN classification**: Treat upgraded direct P2P connections with RTT `< 12ms` as
  LAN-class in `is_lan_direct_conn` so they are not capped to WAN 20fps.

## 2. Single-Window Mode & WGC `0x80070057` Protection
- **Viewport DPR** (`WindowGroupView.tsx`): In single-window `FIT` mode (non-desktop), report `1x`
  logical DPR to `setViewport` and cap `fitScale <= 1.0` so Retina macOS controllers do not resize
  Windows single windows (e.g. Explorer) to 2x overscaled dimensions.
- **Transient HWND guard**: Before auto-switching to a newly created window (`Session.tsx`), filter
  out minimized or tiny windows (`w < 120 || h < 80`) and settle 350ms + verify via `listWindows`.
  In `crates/rd-capture-win/src/wgc.rs`, retry `CreateForWindow` up to 3× (180ms) on `0x80070057`.

## 3. Intentional Disconnect vs. Abnormal Drop
- When host kicks a peer or exits, sleep `80ms` after sending `AGENT_CLOSING` so the QUIC stream
  flushes, then close with QUIC application error code `4001`.
- Controller maps `ApplicationClosed(4001)` and `LocallyClosed` via
  `Conn::intentional_close_reason()` → emits `intentional: true` on `"device-disconnected"`, which
  halts frontend auto-reconnect and displays the exact reason.

## 4. Waystation & NAT Traversal
- **Socket reuse**: `lab_p2p_host_open` must reuse an existing active `p2p_host_slot()` UDP socket
  (re-probing STUN on the same socket to detect network switches) instead of rotating random ports.
- **IP hygiene**: Always filter loopback (`127.*`, `::1`) and virtual/TUN (`169.254.*`, `198.18.*`,
  `198.19.*`) addresses from UI displays, Waystation endpoints, P2P candidates, and speedtest targets.
- **Member deduplication**: Derive stable `peer_id` from primary physical MAC hash (`mac-<16hex>`).
- **Error transparency**: Never swallow per-channel errors in `waystation_auto_connect`; always
  include each attempted channel's actual failure reason in `detail`.

## 5. Windows Release FFmpeg Pin
- In `.github/workflows/release.yml`, prefer `ffmpeg-n8.*-latest-win64-lgpl-shared-*.zip` from
  `FFmpeg-Builds/FFmpeg-Builds` (`ffmpeg-sys-next 9.0.1` fails to compile against FFmpeg 9.1).

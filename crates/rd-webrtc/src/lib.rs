//! rd-webrtc — 浏览器 Web 端 WebRTC DataChannel 升级与纯 Rust 宿主机传输引擎。
//!
//! 严格与核心 QUIC / `rd-transport` 解耦，全平台可编译（含 iOS / Android / macOS / Windows）。

pub mod framing;
pub mod host;
pub mod signal;

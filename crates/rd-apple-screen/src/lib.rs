//! `rd-apple-screen` — Apple 原生屏幕共享（RFB 3.889 + Apple High Performance）协议新方案。
//!
//! 借鉴并移植自 OpenScreens / `rootshell-vnc`（MIT License，Copyright (c) 2026 Rootshell LLC, Kit Knox）：
//! - **核心定位**：作为本项目的独立协议新方案，与自研 QUIC 4K@144Hz 方案并存；
//! - **免装 Agent 直连 Mac**：只要被控 Mac 开启「系统设置 → 通用 → 共享 → 屏幕共享」（端口 5900），
//!   无需安装 `rd-agent` 即可直连，并在 Apple Silicon Mac（macOS 14+）上协商 High Performance
//!   动态 HiDPI 虚拟屏与硬件 HEVC 视频流；
//! - **全平台零系统依赖**：纯 Rust 实现，Windows / macOS / iOS / Android 均可直接编译与握手探测。

pub mod apple;
pub mod auth;
pub mod client;
pub mod probe;
pub mod protocol;
pub mod session;

pub use apple::{
    AppleDisplayInfo, AppleEncryptionInfo, AppleServerCapabilities, AppleVirtualDisplay,
    AppleVirtualDisplayMode,
};
pub use auth::{vnc_des_encrypt_challenge, AuthCredentials};
pub use client::{AppleScreenClient, FrameSnapshot, SessionInfo};
pub use probe::{probe_apple_screen_sharing, AppleScreenProbeResult};
pub use protocol::{even_desktop_size, Encoding, ProtocolError, ProtocolVersion, SecurityType};
pub use session::{AppleSessionState, ClientMessage, PixelFormat, ServerInit};

/// 方案标识（供控制端 / Switchboard / RD Geek Lab 注册与展示）。
pub const APPLE_SCREEN_SCHEME_ID: &str = "apple-screen-rfb-3889";
/// Apple Screen Sharing / VNC 默认端口。
pub const DEFAULT_RFB_PORT: u16 = 5900;

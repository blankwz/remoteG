//! Apple Screen Sharing / RFB 完整异步会话客户端。
//!
//! 端到端覆盖：
//! - RFB 3.889 / 3.8 版本协商与认证（`None` / `VncAuthentication` DES 挑战-响应）；
//! - `ClientInit` / `ServerInit` 解析（自动提取 `AppleServerCapabilities`）；
//! - `SetPixelFormat(BGRA32)` + `SetEncodings` 下发；
//! - `FramebufferUpdate` 帧解码（支持 `Raw` / `CopyRect` / `Zlib` / `DesktopSize` / `ServerDisplayInfo` / `EncryptionInfo` / `LastRect`）；
//! - 键鼠、剪贴板与动态虚拟屏消息发送。

use std::time::Duration;

use flate2::{Decompress, FlushDecompress};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::apple::{AppleDisplayInfo, AppleEncryptionInfo, AppleServerCapabilities};
use crate::auth::{vnc_des_encrypt_challenge, AuthCredentials};
use crate::protocol::{Encoding, ProtocolError, ProtocolVersion, SecurityType};
use crate::session::{AppleSessionState, ClientMessage, PixelFormat, ServerInit};

/// 会话连接元数据快照。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionInfo {
    pub desktop_name: String,
    pub width: u16,
    pub height: u16,
    pub server_version: ProtocolVersion,
    pub negotiated_version: ProtocolVersion,
    pub security_used: SecurityType,
    pub is_apple_3889: bool,
    pub apple_capabilities: Option<AppleServerCapabilities>,
}

/// 一帧拉取结果（RGBA8888，直接适配浏览器/WebView `ImageData` 渲染）。
#[derive(Debug, Clone)]
pub struct FrameSnapshot {
    pub width: u16,
    pub height: u16,
    pub rgba: Vec<u8>,
    pub rects_applied: usize,
    pub remote_clipboard: Option<String>,
    pub displays: Vec<AppleDisplayInfo>,
}

/// Apple Screen Sharing / RFB 异步客户端。
pub struct AppleScreenClient {
    stream: TcpStream,
    info: SessionInfo,
    state: AppleSessionState,
    /// 本地 RGBA8888 帧缓冲（长度 = width * height * 4）。
    framebuffer: Vec<u8>,
    zlib: Decompress,
    displays: Vec<AppleDisplayInfo>,
    last_encryption: Option<AppleEncryptionInfo>,
}

impl AppleScreenClient {
    /// 连接并完成 RFB 握手、认证、ServerInit 与初始编码协商。
    pub async fn connect(
        addr: &str,
        creds: &AuthCredentials,
        timeout: Duration,
    ) -> Result<Self, String> {
        tokio::time::timeout(timeout, Self::connect_inner(addr, creds))
            .await
            .map_err(|_| format!("连接 {addr} 超时（>{}ms）", timeout.as_millis()))?
    }

    async fn connect_inner(addr: &str, creds: &AuthCredentials) -> Result<Self, String> {
        let mut stream = TcpStream::connect(addr)
            .await
            .map_err(|e| format!("TCP 连接 {addr} 失败: {e}"))?;
        let _ = stream.set_nodelay(true);

        // 1. 版本握手
        let mut ver_buf = [0u8; ProtocolVersion::WIRE_SIZE];
        stream
            .read_exact(&mut ver_buf)
            .await
            .map_err(|e| format!("读取 RFB 版本失败: {e}"))?;
        let server_version = ProtocolVersion::parse(&ver_buf).map_err(|e| e.to_string())?;
        let negotiated_version = ProtocolVersion::negotiate(server_version);
        stream
            .write_all(&negotiated_version.to_wire_bytes())
            .await
            .map_err(|e| format!("发送协商版本失败: {e}"))?;

        // 2. 安全认证协商
        let offered = read_security_types(&mut stream, negotiated_version).await?;
        let security_used = pick_supported_security(&offered)?;

        if negotiated_version.minor >= 7 {
            stream
                .write_all(&[security_used.to_raw()])
                .await
                .map_err(|e| format!("发送安全类型选择失败: {e}"))?;
        }

        match security_used {
            SecurityType::None => {
                if negotiated_version.minor >= 8 {
                    check_security_result(&mut stream).await?;
                }
            }
            SecurityType::VncAuthentication => {
                let password = creds
                    .password
                    .as_deref()
                    .ok_or_else(|| "目标需要 VNC 密码认证，请填写密码后重试".to_string())?;
                let mut challenge = [0u8; 16];
                stream
                    .read_exact(&mut challenge)
                    .await
                    .map_err(|e| format!("读取 VNC 认证挑战失败: {e}"))?;
                let response = vnc_des_encrypt_challenge(password, &challenge);
                stream
                    .write_all(&response)
                    .await
                    .map_err(|e| format!("发送 VNC 认证响应失败: {e}"))?;
                check_security_result(&mut stream).await?;
            }
            other => {
                return Err(format!("暂未实现安全类型 {other:?} 的认证交互"));
            }
        }

        // 3. ClientInit + ServerInit
        stream
            .write_all(&ClientMessage::client_init(true))
            .await
            .map_err(|e| format!("发送 ClientInit 失败: {e}"))?;

        let mut init_hdr = [0u8; ServerInit::FIXED_HEADER_SIZE];
        stream
            .read_exact(&mut init_hdr)
            .await
            .map_err(|e| format!("读取 ServerInit 头失败: {e}"))?;
        let name_len =
            u32::from_be_bytes([init_hdr[20], init_hdr[21], init_hdr[22], init_hdr[23]]) as usize;
        if name_len > 65_536 {
            return Err(format!("ServerInit 桌面名过长: {name_len} 字节"));
        }
        let mut init_full = Vec::with_capacity(ServerInit::FIXED_HEADER_SIZE + name_len);
        init_full.extend_from_slice(&init_hdr);
        init_full.resize(ServerInit::FIXED_HEADER_SIZE + name_len, 0);
        stream
            .read_exact(&mut init_full[ServerInit::FIXED_HEADER_SIZE..])
            .await
            .map_err(|e| format!("读取 ServerInit 桌面名失败: {e}"))?;

        let server_init = ServerInit::parse(&init_full, negotiated_version.is_apple())
            .map_err(|e| e.to_string())?;

        // 4. 下发 32-bit BGRA 像素格式与编码偏好
        stream
            .write_all(&ClientMessage::set_pixel_format(PixelFormat::BGRA32))
            .await
            .map_err(|e| format!("发送 SetPixelFormat 失败: {e}"))?;
        let encodings = [
            Encoding::CopyRect,
            Encoding::Zlib,
            Encoding::Raw,
            Encoding::ServerDisplayInfo,
            Encoding::EncryptionInfo,
            Encoding::DesktopSize,
            Encoding::ExtendedDesktopSize,
            Encoding::LastRect,
        ];
        stream
            .write_all(&ClientMessage::set_encodings(&encodings))
            .await
            .map_err(|e| format!("发送 SetEncodings 失败: {e}"))?;

        let fb_len = usize::from(server_init.framebuffer_width)
            * usize::from(server_init.framebuffer_height)
            * 4;
        let info = SessionInfo {
            desktop_name: server_init.desktop_name.clone(),
            width: server_init.framebuffer_width,
            height: server_init.framebuffer_height,
            server_version,
            negotiated_version,
            security_used,
            is_apple_3889: negotiated_version.is_apple(),
            apple_capabilities: server_init.apple_capabilities,
        };
        let state = AppleSessionState::Running {
            version: negotiated_version,
            desktop_name: server_init.desktop_name,
            width: server_init.framebuffer_width,
            height: server_init.framebuffer_height,
            high_performance: negotiated_version.is_apple(),
        };

        Ok(Self {
            stream,
            info,
            state,
            framebuffer: vec![0u8; fb_len],
            zlib: Decompress::new(true),
            displays: Vec::new(),
            last_encryption: None,
        })
    }

    pub fn info(&self) -> &SessionInfo {
        &self.info
    }

    pub fn state(&self) -> &AppleSessionState {
        &self.state
    }

    pub fn last_encryption(&self) -> Option<AppleEncryptionInfo> {
        self.last_encryption
    }

    /// 请求并拉取一帧画面更新，返回最新 RGBA8888 帧快照。
    pub async fn poll_frame(
        &mut self,
        incremental: bool,
        timeout: Duration,
    ) -> Result<FrameSnapshot, String> {
        tokio::time::timeout(timeout, self.poll_frame_inner(incremental))
            .await
            .map_err(|_| format!("拉取 RFB 画面超时（>{}ms）", timeout.as_millis()))?
    }

    async fn poll_frame_inner(&mut self, incremental: bool) -> Result<FrameSnapshot, String> {
        let req = ClientMessage::framebuffer_update_request(
            incremental,
            0,
            0,
            self.info.width,
            self.info.height,
        );
        self.stream
            .write_all(&req)
            .await
            .map_err(|e| format!("发送 FramebufferUpdateRequest 失败: {e}"))?;

        let mut remote_clipboard = None;
        loop {
            let msg_type = self
                .stream
                .read_u8()
                .await
                .map_err(|e| format!("读取 RFB 服务端消息头失败: {e}"))?;
            match msg_type {
                0 => {
                    // FramebufferUpdate
                    let _pad = self.stream.read_u8().await.map_err(|e| e.to_string())?;
                    let rect_count = self.stream.read_u16().await.map_err(|e| e.to_string())?;
                    let mut applied = 0usize;
                    for _ in 0..rect_count {
                        let rx = self.stream.read_u16().await.map_err(|e| e.to_string())?;
                        let ry = self.stream.read_u16().await.map_err(|e| e.to_string())?;
                        let rw = self.stream.read_u16().await.map_err(|e| e.to_string())?;
                        let rh = self.stream.read_u16().await.map_err(|e| e.to_string())?;
                        let enc_raw = self.stream.read_i32().await.map_err(|e| e.to_string())?;
                        let enc = Encoding::from_raw(enc_raw);
                        match enc {
                            Encoding::Raw => {
                                let byte_len = usize::from(rw) * usize::from(rh) * 4;
                                let mut raw = vec![0u8; byte_len];
                                self.stream
                                    .read_exact(&mut raw)
                                    .await
                                    .map_err(|e| format!("读取 Raw 像素失败: {e}"))?;
                                self.blit_bgra(rx, ry, rw, rh, &raw);
                                applied += 1;
                            }
                            Encoding::CopyRect => {
                                let src_x =
                                    self.stream.read_u16().await.map_err(|e| e.to_string())?;
                                let src_y =
                                    self.stream.read_u16().await.map_err(|e| e.to_string())?;
                                self.copy_rect(src_x, src_y, rx, ry, rw, rh);
                                applied += 1;
                            }
                            Encoding::Zlib => {
                                let zlen =
                                    self.stream.read_u32().await.map_err(|e| e.to_string())?
                                        as usize;
                                let mut compressed = vec![0u8; zlen];
                                self.stream
                                    .read_exact(&mut compressed)
                                    .await
                                    .map_err(|e| format!("读取 Zlib 数据失败: {e}"))?;
                                let expected = usize::from(rw) * usize::from(rh) * 4;
                                let mut raw = vec![0u8; expected];
                                let before_out = self.zlib.total_out();
                                self.zlib
                                    .decompress(&compressed, &mut raw, FlushDecompress::Sync)
                                    .map_err(|e| format!("Zlib 解压失败: {e}"))?;
                                let produced = (self.zlib.total_out() - before_out) as usize;
                                if produced >= expected {
                                    self.blit_bgra(rx, ry, rw, rh, &raw);
                                }
                                applied += 1;
                            }
                            Encoding::DesktopSize => {
                                self.resize_framebuffer(rw, rh);
                                applied += 1;
                            }
                            Encoding::ServerDisplayInfo => {
                                let mut buf = [0u8; AppleDisplayInfo::WIRE_SIZE];
                                self.stream
                                    .read_exact(&mut buf)
                                    .await
                                    .map_err(|e| e.to_string())?;
                                if let Ok(d) = AppleDisplayInfo::parse(&buf) {
                                    self.displays.push(d);
                                }
                            }
                            Encoding::EncryptionInfo => {
                                let mut buf = [0u8; AppleEncryptionInfo::WIRE_SIZE];
                                self.stream
                                    .read_exact(&mut buf)
                                    .await
                                    .map_err(|e| e.to_string())?;
                                if let Ok(einfo) = AppleEncryptionInfo::parse(&buf) {
                                    self.last_encryption = Some(einfo);
                                }
                            }
                            Encoding::LastRect => break,
                            other => {
                                return Err(format!("收到未支持的 RFB 矩形编码: {other:?}"));
                            }
                        }
                    }
                    return Ok(FrameSnapshot {
                        width: self.info.width,
                        height: self.info.height,
                        rgba: self.framebuffer.clone(),
                        rects_applied: applied,
                        remote_clipboard,
                        displays: self.displays.clone(),
                    });
                }
                1 => {
                    // SetColourMapEntries：跳过
                    let _pad = self.stream.read_u8().await.map_err(|e| e.to_string())?;
                    let _first = self.stream.read_u16().await.map_err(|e| e.to_string())?;
                    let count = self.stream.read_u16().await.map_err(|e| e.to_string())? as usize;
                    let mut skip = vec![0u8; count * 6];
                    self.stream
                        .read_exact(&mut skip)
                        .await
                        .map_err(|e| e.to_string())?;
                }
                2 => {
                    // Bell：无载荷
                }
                3 => {
                    // ServerCutText
                    let mut pad = [0u8; 3];
                    self.stream
                        .read_exact(&mut pad)
                        .await
                        .map_err(|e| e.to_string())?;
                    let len = self.stream.read_u32().await.map_err(|e| e.to_string())? as usize;
                    let mut text = vec![0u8; len.min(1_048_576)];
                    self.stream
                        .read_exact(&mut text)
                        .await
                        .map_err(|e| e.to_string())?;
                    remote_clipboard = Some(String::from_utf8_lossy(&text).into_owned());
                }
                other => {
                    return Err(format!("未知 RFB 服务端消息类型: {other}"));
                }
            }
        }
    }

    pub async fn send_pointer(&mut self, button_mask: u8, x: u16, y: u16) -> Result<(), String> {
        let msg = ClientMessage::pointer_event(button_mask, x, y);
        self.stream
            .write_all(&msg)
            .await
            .map_err(|e| format!("发送 PointerEvent 失败: {e}"))
    }

    pub async fn send_key(&mut self, down: bool, keysym: u32) -> Result<(), String> {
        let msg = ClientMessage::key_event(down, keysym);
        self.stream
            .write_all(&msg)
            .await
            .map_err(|e| format!("发送 KeyEvent 失败: {e}"))
    }

    pub async fn send_clipboard(&mut self, text: &str) -> Result<(), String> {
        let msg = ClientMessage::client_cut_text(text);
        self.stream
            .write_all(&msg)
            .await
            .map_err(|e| format!("发送 ClientCutText 失败: {e}"))
    }

    fn resize_framebuffer(&mut self, w: u16, h: u16) {
        self.info.width = w;
        self.info.height = h;
        self.framebuffer
            .resize(usize::from(w) * usize::from(h) * 4, 0);
    }

    /// 将 BGRA8888 矩形像素转换为 RGBA8888 写入本地帧缓冲。
    fn blit_bgra(&mut self, rx: u16, ry: u16, rw: u16, rh: u16, bgra: &[u8]) {
        let fb_w = usize::from(self.info.width);
        let fb_h = usize::from(self.info.height);
        let rw_u = usize::from(rw);
        for row in 0..usize::from(rh) {
            let dst_y = usize::from(ry) + row;
            if dst_y >= fb_h {
                break;
            }
            for col in 0..rw_u {
                let dst_x = usize::from(rx) + col;
                if dst_x >= fb_w {
                    break;
                }
                let src_off = (row * rw_u + col) * 4;
                let dst_off = (dst_y * fb_w + dst_x) * 4;
                if src_off + 3 < bgra.len() && dst_off + 3 < self.framebuffer.len() {
                    self.framebuffer[dst_off] = bgra[src_off + 2]; // R
                    self.framebuffer[dst_off + 1] = bgra[src_off + 1]; // G
                    self.framebuffer[dst_off + 2] = bgra[src_off]; // B
                    self.framebuffer[dst_off + 3] = 255; // A
                }
            }
        }
    }

    fn copy_rect(&mut self, src_x: u16, src_y: u16, dst_x: u16, dst_y: u16, rw: u16, rh: u16) {
        let fb_w = usize::from(self.info.width);
        let fb_h = usize::from(self.info.height);
        let rw_u = usize::from(rw);
        let rh_u = usize::from(rh);
        let mut temp = vec![0u8; rw_u * rh_u * 4];
        for row in 0..rh_u {
            let sy = usize::from(src_y) + row;
            if sy >= fb_h {
                break;
            }
            for col in 0..rw_u {
                let sx = usize::from(src_x) + col;
                if sx >= fb_w {
                    break;
                }
                let src_off = (sy * fb_w + sx) * 4;
                let tmp_off = (row * rw_u + col) * 4;
                temp[tmp_off..tmp_off + 4].copy_from_slice(&self.framebuffer[src_off..src_off + 4]);
            }
        }
        for row in 0..rh_u {
            let dy = usize::from(dst_y) + row;
            if dy >= fb_h {
                break;
            }
            for col in 0..rw_u {
                let dx = usize::from(dst_x) + col;
                if dx >= fb_w {
                    break;
                }
                let tmp_off = (row * rw_u + col) * 4;
                let dst_off = (dy * fb_w + dx) * 4;
                self.framebuffer[dst_off..dst_off + 4].copy_from_slice(&temp[tmp_off..tmp_off + 4]);
            }
        }
    }
}

async fn read_security_types(
    stream: &mut TcpStream,
    negotiated: ProtocolVersion,
) -> Result<Vec<SecurityType>, String> {
    if negotiated.minor >= 7 {
        let count = stream
            .read_u8()
            .await
            .map_err(|e| format!("读取安全类型数量失败: {e}"))?;
        if count == 0 {
            return Err(ProtocolError::NoSecurityTypes.to_string());
        }
        let mut raw = vec![0u8; usize::from(count)];
        stream
            .read_exact(&mut raw)
            .await
            .map_err(|e| format!("读取安全类型列表失败: {e}"))?;
        Ok(raw.into_iter().map(SecurityType::from_raw).collect())
    } else {
        let raw = stream
            .read_u32()
            .await
            .map_err(|e| format!("读取 RFB 3.3 安全类型失败: {e}"))?;
        if raw == 0 {
            return Err(ProtocolError::NoSecurityTypes.to_string());
        }
        Ok(vec![SecurityType::from_raw(raw as u8)])
    }
}

fn pick_supported_security(offered: &[SecurityType]) -> Result<SecurityType, String> {
    if offered.contains(&SecurityType::VncAuthentication) {
        return Ok(SecurityType::VncAuthentication);
    }
    if offered.contains(&SecurityType::None) {
        return Ok(SecurityType::None);
    }
    if offered.iter().any(|s| s.is_apple_native()) {
        return Err(
            "目标 Mac 仅开启了 Apple SRP/DH 认证：请前往 Mac「系统设置 → 通用 → 共享 → 屏幕共享 → 信息(i) → 勾选“VNC 显示程序可以使用密码控制屏幕”」并设置密码后即可直连".into(),
        );
    }
    Err(format!("服务端提供的安全认证类型均不受支持: {offered:?}"))
}

async fn check_security_result(stream: &mut TcpStream) -> Result<(), String> {
    let status = stream
        .read_u32()
        .await
        .map_err(|e| format!("读取认证结果失败: {e}"))?;
    if status == 0 {
        return Ok(());
    }
    let mut reason = String::new();
    if let Ok(len) = stream.read_u32().await {
        let n = (len as usize).min(1024);
        let mut buf = vec![0u8; n];
        if stream.read_exact(&mut buf).await.is_ok() {
            reason = String::from_utf8_lossy(&buf).into_owned();
        }
    }
    if reason.is_empty() {
        Err("认证失败（密码错误或被远程主机拒绝）".into())
    } else {
        Err(format!("认证失败: {reason}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn full_session_vnc_auth_raw_and_copyrect_roundtrip() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            // 1. RFB 3.889 版本握手
            sock.write_all(b"RFB 003.889\n").await.unwrap();
            let mut cver = [0u8; 12];
            sock.read_exact(&mut cver).await.unwrap();
            assert_eq!(&cver, b"RFB 003.889\n");

            // 2. 通告 AppleSRP (36) + VncAuthentication (2)
            sock.write_all(&[2u8, 36u8, 2u8]).await.unwrap();
            let chosen = sock.read_u8().await.unwrap();
            assert_eq!(chosen, 2);

            // 3. 发送 16 字节挑战并校验 DES 响应
            let challenge = [7u8; 16];
            sock.write_all(&challenge).await.unwrap();
            let mut resp = [0u8; 16];
            sock.read_exact(&mut resp).await.unwrap();
            assert_eq!(resp, vnc_des_encrypt_challenge("macpass", &challenge));
            sock.write_all(&0u32.to_be_bytes()).await.unwrap(); // OK

            // 4. ClientInit + ServerInit (4x2 像素, Apple 3.889 能力前缀 + 桌面名)
            let shared = sock.read_u8().await.unwrap();
            assert_eq!(shared, 1);
            let mut init = Vec::new();
            init.extend_from_slice(&4u16.to_be_bytes());
            init.extend_from_slice(&2u16.to_be_bytes());
            init.extend_from_slice(&PixelFormat::BGRA32.to_wire_bytes());
            let mut name_field = vec![0u8, 0u8, 0, 0, 0, 0x04];
            name_field.extend_from_slice(&[0u8; 16]);
            name_field.extend_from_slice(b"MacMini M4");
            init.extend_from_slice(&(name_field.len() as u32).to_be_bytes());
            init.extend_from_slice(&name_field);
            sock.write_all(&init).await.unwrap();

            // 5. 读取 SetPixelFormat (20B) + SetEncodings
            let mut spf = [0u8; 20];
            sock.read_exact(&mut spf).await.unwrap();
            let mut se_hdr = [0u8; 4];
            sock.read_exact(&mut se_hdr).await.unwrap();
            let enc_cnt = u16::from_be_bytes([se_hdr[2], se_hdr[3]]) as usize;
            let mut enc_body = vec![0u8; enc_cnt * 4];
            sock.read_exact(&mut enc_body).await.unwrap();

            // 6. 读取 FramebufferUpdateRequest (10B)，回复 2 个矩形：Raw (2x2) + CopyRect (复制到 x=2,y=0)
            let mut fbur = [0u8; 10];
            sock.read_exact(&mut fbur).await.unwrap();
            assert_eq!(fbur[0], 3);

            let mut fbu = Vec::new();
            fbu.push(0); // FramebufferUpdate
            fbu.push(0);
            fbu.extend_from_slice(&2u16.to_be_bytes()); // 2 rects
                                                        // Rect 1: Raw at (0,0) 2x2，BGRA = (10, 20, 30, 255) -> RGBA = (30, 20, 10, 255)
            fbu.extend_from_slice(&0u16.to_be_bytes());
            fbu.extend_from_slice(&0u16.to_be_bytes());
            fbu.extend_from_slice(&2u16.to_be_bytes());
            fbu.extend_from_slice(&2u16.to_be_bytes());
            fbu.extend_from_slice(&0i32.to_be_bytes());
            for _ in 0..4 {
                fbu.extend_from_slice(&[10u8, 20, 30, 255]);
            }
            // Rect 2: CopyRect from (0,0) to (2,0) 2x2
            fbu.extend_from_slice(&2u16.to_be_bytes());
            fbu.extend_from_slice(&0u16.to_be_bytes());
            fbu.extend_from_slice(&2u16.to_be_bytes());
            fbu.extend_from_slice(&2u16.to_be_bytes());
            fbu.extend_from_slice(&1i32.to_be_bytes());
            fbu.extend_from_slice(&0u16.to_be_bytes());
            fbu.extend_from_slice(&0u16.to_be_bytes());
            sock.write_all(&fbu).await.unwrap();

            // 7. 读取客户端发送的 PointerEvent (6B) + KeyEvent (8B)
            let mut ptr = [0u8; 6];
            sock.read_exact(&mut ptr).await.unwrap();
            assert_eq!(ptr, [5, 1, 0, 2, 0, 1]);
            let mut key = [0u8; 8];
            sock.read_exact(&mut key).await.unwrap();
            assert_eq!(key, [4, 1, 0, 0, 0, 0, 0xFF, 0x0D]);
        });

        let creds = AuthCredentials {
            username: None,
            password: Some("macpass".into()),
        };
        let mut client =
            AppleScreenClient::connect(&addr.to_string(), &creds, Duration::from_secs(2))
                .await
                .unwrap();
        assert_eq!(client.info().desktop_name, "MacMini M4");
        assert!(client.info().is_apple_3889);

        let frame = client
            .poll_frame(false, Duration::from_secs(2))
            .await
            .unwrap();
        assert_eq!((frame.width, frame.height), (4, 2));
        assert_eq!(frame.rects_applied, 2);
        // 校验 (0,0) 与 CopyRect 后的 (2,0) 像素均为 RGBA (30, 20, 10, 255)
        assert_eq!(&frame.rgba[0..4], &[30, 20, 10, 255]);
        assert_eq!(&frame.rgba[8..12], &[30, 20, 10, 255]);

        client.send_pointer(1, 2, 1).await.unwrap();
        client.send_key(true, 0xFF0D).await.unwrap();
        server.await.unwrap();
    }
}

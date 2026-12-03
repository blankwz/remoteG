//! Apple Screen Sharing / RFB 核心会话报文编解码与状态机（derived from OpenScreens / rootshell-vnc, MIT）。

use serde::{Deserialize, Serialize};

use crate::apple::AppleServerCapabilities;
use crate::protocol::{Encoding, ProtocolError, ProtocolVersion, SecurityType};

/// RFB 16 字节像素格式描述（默认 32-bit BGRA8888，匹配 WebCodecs/Canvas 渲染）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PixelFormat {
    pub bits_per_pixel: u8,
    pub depth: u8,
    pub big_endian: bool,
    pub true_color: bool,
    pub red_max: u16,
    pub green_max: u16,
    pub blue_max: u16,
    pub red_shift: u8,
    pub green_shift: u8,
    pub blue_shift: u8,
}

impl PixelFormat {
    pub const WIRE_SIZE: usize = 16;

    /// 32-bit BGRA（小端序），与大多数硬件渲染管线零重排对齐。
    pub const BGRA32: Self = Self {
        bits_per_pixel: 32,
        depth: 24,
        big_endian: false,
        true_color: true,
        red_max: 255,
        green_max: 255,
        blue_max: 255,
        red_shift: 16,
        green_shift: 8,
        blue_shift: 0,
    };

    pub fn parse(data: &[u8]) -> Result<Self, ProtocolError> {
        if data.len() < Self::WIRE_SIZE {
            return Err(ProtocolError::Truncated {
                expected: Self::WIRE_SIZE,
                actual: data.len(),
            });
        }
        Ok(Self {
            bits_per_pixel: data[0],
            depth: data[1],
            big_endian: data[2] != 0,
            true_color: data[3] != 0,
            red_max: u16::from_be_bytes([data[4], data[5]]),
            green_max: u16::from_be_bytes([data[6], data[7]]),
            blue_max: u16::from_be_bytes([data[8], data[9]]),
            red_shift: data[10],
            green_shift: data[11],
            blue_shift: data[12],
        })
    }

    pub fn to_wire_bytes(self) -> [u8; Self::WIRE_SIZE] {
        let mut out = [0u8; Self::WIRE_SIZE];
        out[0] = self.bits_per_pixel;
        out[1] = self.depth;
        out[2] = u8::from(self.big_endian);
        out[3] = u8::from(self.true_color);
        out[4..6].copy_from_slice(&self.red_max.to_be_bytes());
        out[6..8].copy_from_slice(&self.green_max.to_be_bytes());
        out[8..10].copy_from_slice(&self.blue_max.to_be_bytes());
        out[10] = self.red_shift;
        out[11] = self.green_shift;
        out[12] = self.blue_shift;
        out
    }
}

/// RFB `ServerInit` 解析结果（RFB 3.889 下自动提取 `AppleServerCapabilities`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerInit {
    pub framebuffer_width: u16,
    pub framebuffer_height: u16,
    pub pixel_format: PixelFormat,
    pub desktop_name: String,
    pub apple_capabilities: Option<AppleServerCapabilities>,
}

impl ServerInit {
    pub const FIXED_HEADER_SIZE: usize = 2 + 2 + PixelFormat::WIRE_SIZE + 4;

    pub fn parse(data: &[u8], is_apple_3889: bool) -> Result<Self, ProtocolError> {
        if data.len() < Self::FIXED_HEADER_SIZE {
            return Err(ProtocolError::Truncated {
                expected: Self::FIXED_HEADER_SIZE,
                actual: data.len(),
            });
        }
        let framebuffer_width = u16::from_be_bytes([data[0], data[1]]);
        let framebuffer_height = u16::from_be_bytes([data[2], data[3]]);
        let pixel_format = PixelFormat::parse(&data[4..20])?;
        let name_len = u32::from_be_bytes([data[20], data[21], data[22], data[23]]) as usize;
        let total_needed = Self::FIXED_HEADER_SIZE.saturating_add(name_len);
        if data.len() < total_needed {
            return Err(ProtocolError::Truncated {
                expected: total_needed,
                actual: data.len(),
            });
        }
        let raw_name = &data[Self::FIXED_HEADER_SIZE..total_needed];
        let (apple_capabilities, clean_name) = if is_apple_3889 {
            let caps = AppleServerCapabilities::parse_server_init_prefix(raw_name);
            let stripped = AppleServerCapabilities::strip_prefix(raw_name);
            (caps, stripped)
        } else {
            (None, raw_name)
        };
        let desktop_name = String::from_utf8_lossy(clean_name).into_owned();
        Ok(Self {
            framebuffer_width,
            framebuffer_height,
            pixel_format,
            desktop_name,
            apple_capabilities,
        })
    }
}

/// 客户端 → 服务端 RFB 控制报文编码器。
pub struct ClientMessage;

impl ClientMessage {
    /// `ClientInit`（1 字节：shared=1 允许并发观看，shared=0 独占）。
    pub fn client_init(shared: bool) -> [u8; 1] {
        [u8::from(shared)]
    }

    /// `SetPixelFormat`（msg_type = 0，20 字节）。
    pub fn set_pixel_format(fmt: PixelFormat) -> [u8; 20] {
        let mut out = [0u8; 20];
        out[0] = 0;
        out[4..20].copy_from_slice(&fmt.to_wire_bytes());
        out
    }

    /// `SetEncodings`（msg_type = 2，按优先级下发支持的编码/伪编码）。
    pub fn set_encodings(encodings: &[Encoding]) -> Vec<u8> {
        let count = encodings.len().min(u16::MAX as usize);
        let mut buf = Vec::with_capacity(4 + count * 4);
        buf.push(2);
        buf.push(0);
        buf.extend_from_slice(&(count as u16).to_be_bytes());
        for enc in &encodings[..count] {
            buf.extend_from_slice(&enc.to_raw().to_be_bytes());
        }
        buf
    }

    /// `FramebufferUpdateRequest`（msg_type = 3，10 字节）。
    pub fn framebuffer_update_request(
        incremental: bool,
        x: u16,
        y: u16,
        width: u16,
        height: u16,
    ) -> [u8; 10] {
        let mut out = [0u8; 10];
        out[0] = 3;
        out[1] = u8::from(incremental);
        out[2..4].copy_from_slice(&x.to_be_bytes());
        out[4..6].copy_from_slice(&y.to_be_bytes());
        out[6..8].copy_from_slice(&width.to_be_bytes());
        out[8..10].copy_from_slice(&height.to_be_bytes());
        out
    }

    /// `KeyEvent`（msg_type = 4，8 字节）。
    pub fn key_event(down: bool, keysym: u32) -> [u8; 8] {
        let mut out = [0u8; 8];
        out[0] = 4;
        out[1] = u8::from(down);
        out[4..8].copy_from_slice(&keysym.to_be_bytes());
        out
    }

    /// `PointerEvent`（msg_type = 5，6 字节）。
    pub fn pointer_event(button_mask: u8, x: u16, y: u16) -> [u8; 6] {
        let mut out = [0u8; 6];
        out[0] = 5;
        out[1] = button_mask;
        out[2..4].copy_from_slice(&x.to_be_bytes());
        out[4..6].copy_from_slice(&y.to_be_bytes());
        out
    }

    /// `ClientCutText`（msg_type = 6，剪贴板同步）。
    pub fn client_cut_text(text: &str) -> Vec<u8> {
        let raw = text.as_bytes();
        let mut buf = Vec::with_capacity(8 + raw.len());
        buf.push(6);
        buf.extend_from_slice(&[0, 0, 0]);
        buf.extend_from_slice(&(raw.len() as u32).to_be_bytes());
        buf.extend_from_slice(raw);
        buf
    }
}

/// Apple Screen Sharing / RFB 会话握手状态机。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AppleSessionState {
    Disconnected,
    VersionNegotiated {
        version: ProtocolVersion,
    },
    SecuritySelected {
        version: ProtocolVersion,
        security: SecurityType,
    },
    Authenticated {
        version: ProtocolVersion,
        security: SecurityType,
    },
    Running {
        version: ProtocolVersion,
        desktop_name: String,
        width: u16,
        height: u16,
        high_performance: bool,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_apple_server_init_extracts_capabilities_and_name() {
        let mut raw = Vec::new();
        raw.extend_from_slice(&3840u16.to_be_bytes());
        raw.extend_from_slice(&2160u16.to_be_bytes());
        raw.extend_from_slice(&PixelFormat::BGRA32.to_wire_bytes());

        let mut name_field = vec![0u8, 0u8];
        name_field.extend_from_slice(&0x04u32.to_be_bytes());
        let mut bitmap = [0u8; 16];
        bitmap[4] |= 1 << 6; // command 0x21
        name_field.extend_from_slice(&bitmap);
        name_field.extend_from_slice(b"Studio Mac");

        raw.extend_from_slice(&(name_field.len() as u32).to_be_bytes());
        raw.extend_from_slice(&name_field);

        let init = ServerInit::parse(&raw, true).unwrap();
        assert_eq!(
            (init.framebuffer_width, init.framebuffer_height),
            (3840, 2160)
        );
        assert_eq!(init.desktop_name, "Studio Mac");
        let caps = init.apple_capabilities.expect("should parse apple caps");
        assert!(caps.supports_command(AppleServerCapabilities::VIEWER_INFO_COMMAND));
    }

    #[test]
    fn encode_client_messages_matches_rfb_wire_layout() {
        let enc = ClientMessage::set_encodings(Encoding::apple_high_performance_preferences());
        assert_eq!(enc[0], 2);
        let count = u16::from_be_bytes([enc[2], enc[3]]) as usize;
        assert_eq!(count, Encoding::apple_high_performance_preferences().len());
        assert_eq!(enc.len(), 4 + count * 4);

        let fbur = ClientMessage::framebuffer_update_request(true, 0, 0, 1920, 1080);
        assert_eq!(fbur[0], 3);
        assert_eq!(fbur[1], 1);
        assert_eq!(u16::from_be_bytes([fbur[6], fbur[7]]), 1920);
        assert_eq!(u16::from_be_bytes([fbur[8], fbur[9]]), 1080);

        let ptr = ClientMessage::pointer_event(1, 320, 240);
        assert_eq!(ptr, [5, 1, 0x01, 0x40, 0x00, 0xF0]);

        let key = ClientMessage::key_event(true, 0xFF0D);
        assert_eq!(key, [4, 1, 0, 0, 0x00, 0x00, 0xFF, 0x0D]);
    }
}

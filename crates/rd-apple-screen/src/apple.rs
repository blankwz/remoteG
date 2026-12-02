//! Apple Screen Sharing 专有消息：能力位图、动态 HiDPI 虚拟屏配置、显示器信息与加密参数。
//!
//! 移植自 OpenScreens / `rootshell-vnc`（MIT License）。

use serde::{Deserialize, Serialize};

use crate::protocol::ProtocolError;

/// Apple RFB 3.889 `ServerInit` 名称字段前的 22 字节能力前缀。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppleServerCapabilities {
    pub server_flags: u32,
    pub command_bitmap: [u8; 16],
}

impl AppleServerCapabilities {
    pub const PREFIX_BYTES: usize = 2 + 4 + 16;
    /// Viewer-info 命令号（上报后服务端才会推送剪贴板通知）。
    pub const VIEWER_INFO_COMMAND: u8 = 0x21;
    /// ServerInit 后需要进行会话选择的标志位。
    pub const SESSION_SELECTION_FLAG: u32 = 0x04;

    /// 从 `ServerInit` 的 name 字段解析能力前缀（仅 RFB 3.889 生效）。
    pub fn parse_server_init_prefix(name_field: &[u8]) -> Option<Self> {
        if name_field.len() < Self::PREFIX_BYTES || name_field[0] != 0 || name_field[1] != 0 {
            return None;
        }
        let server_flags = u32::from_be_bytes([
            name_field[2],
            name_field[3],
            name_field[4],
            name_field[5],
        ]);
        let mut command_bitmap = [0u8; 16];
        command_bitmap.copy_from_slice(&name_field[6..22]);
        Some(Self {
            server_flags,
            command_bitmap,
        })
    }

    pub const fn announces_session_selection(&self) -> bool {
        (self.server_flags & Self::SESSION_SELECTION_FLAG) != 0
    }

    /// 检查服务端是否支持指定 Apple 命令号（MSB-first 位图）。
    pub const fn supports_command(&self, command: u8) -> bool {
        let byte_idx = (command >> 3) as usize;
        let bit_idx = 7 - (command & 7);
        if byte_idx >= 16 {
            return false;
        }
        (self.command_bitmap[byte_idx] & (1u8 << bit_idx)) != 0
    }

    /// 剥离 22 字节能力前缀，提取真实桌面名字节切片。
    pub fn strip_prefix(name_field: &[u8]) -> &[u8] {
        if Self::parse_server_init_prefix(name_field).is_some() {
            &name_field[Self::PREFIX_BYTES..]
        } else {
            name_field
        }
    }
}

/// Apple 动态虚拟屏单个显示模式（28 字节大端线格式）。
///
/// 例如 `pixel = 2732×2048` + `point = 1366×1024` 即请求一块 2× Retina HiDPI 虚拟屏。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct AppleVirtualDisplayMode {
    pub pixel_width: u32,
    pub pixel_height: u32,
    pub point_width: u32,
    pub point_height: u32,
    pub refresh_rate: f64,
    pub flags: u32,
}

impl AppleVirtualDisplayMode {
    pub const WIRE_SIZE: usize = 28;

    /// 构造自动偶数对齐的 HiDPI 显示模式。
    pub fn hidpi(point_w: u32, point_h: u32, scale: u32, refresh_rate: f64) -> Self {
        let s = scale.clamp(1, 3);
        let even = |v: u32| (v.max(2) + 1) & !1;
        let pw = even(point_w);
        let ph = even(point_h);
        Self {
            pixel_width: even(pw.saturating_mul(s)),
            pixel_height: even(ph.saturating_mul(s)),
            point_width: pw,
            point_height: ph,
            refresh_rate,
            flags: 0,
        }
    }

    pub fn encode(&self, out: &mut Vec<u8>) {
        out.extend_from_slice(&self.pixel_width.to_be_bytes());
        out.extend_from_slice(&self.pixel_height.to_be_bytes());
        out.extend_from_slice(&self.point_width.to_be_bytes());
        out.extend_from_slice(&self.point_height.to_be_bytes());
        out.extend_from_slice(&self.refresh_rate.to_be_bytes());
        out.extend_from_slice(&self.flags.to_be_bytes());
    }
}

/// Apple 动态虚拟屏配置记录（156 字节固定头 + N × 28 字节模式表）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AppleVirtualDisplay {
    pub name: String,
    pub flags: u32,
    pub attributes: u32,
    pub width_mm: f32,
    pub height_mm: f32,
    pub max_pixel_width: u32,
    pub max_pixel_height: u32,
    pub current_mode_index: u16,
    pub preferred_mode_index: u16,
    pub identifier: u32,
    pub modes: Vec<AppleVirtualDisplayMode>,
}

impl AppleVirtualDisplay {
    pub const NAME_BYTES: usize = 120;
    pub const FIXED_WIRE_SIZE: usize = 156;
    /// 使服务端虚拟屏分辨率跟随后续配置请求动态调整的标志位。
    pub const DYNAMIC_RESOLUTION_FLAG: u32 = 1;

    /// 序列化为 Apple DisplayConfiguration 线格式（带模式索引越界守卫）。
    pub fn encode(&self) -> Result<Vec<u8>, ProtocolError> {
        let count = self.modes.len();
        if count == 0
            || usize::from(self.current_mode_index) >= count
            || usize::from(self.preferred_mode_index) >= count
        {
            return Err(ProtocolError::InvalidDisplayModeIndex {
                current: self.current_mode_index,
                preferred: self.preferred_mode_index,
                count,
            });
        }

        let mut buf = Vec::with_capacity(
            Self::FIXED_WIRE_SIZE + count * AppleVirtualDisplayMode::WIRE_SIZE,
        );
        let mut name_buf = [0u8; Self::NAME_BYTES];
        let raw_name = self.name.as_bytes();
        let copy_len = raw_name.len().min(Self::NAME_BYTES - 1);
        name_buf[..copy_len].copy_from_slice(&raw_name[..copy_len]);
        buf.extend_from_slice(&name_buf);

        buf.extend_from_slice(&self.flags.to_be_bytes());
        buf.extend_from_slice(&self.attributes.to_be_bytes());
        buf.extend_from_slice(&self.width_mm.to_be_bytes());
        buf.extend_from_slice(&self.height_mm.to_be_bytes());
        buf.extend_from_slice(&self.max_pixel_width.to_be_bytes());
        buf.extend_from_slice(&self.max_pixel_height.to_be_bytes());
        buf.extend_from_slice(&self.current_mode_index.to_be_bytes());
        buf.extend_from_slice(&self.preferred_mode_index.to_be_bytes());
        buf.extend_from_slice(&self.identifier.to_be_bytes());
        buf.extend_from_slice(&(count as u32).to_be_bytes());
        for mode in &self.modes {
            mode.encode(&mut buf);
        }
        Ok(buf)
    }
}

/// Apple 加密信息伪编码载荷（encoding = -267，固定 8 字节）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppleEncryptionInfo {
    pub cipher_mode: u32,
    pub key_length: u32,
}

impl AppleEncryptionInfo {
    pub const WIRE_SIZE: usize = 8;

    pub fn parse(data: &[u8]) -> Result<Self, ProtocolError> {
        if data.len() < Self::WIRE_SIZE {
            return Err(ProtocolError::Truncated {
                expected: Self::WIRE_SIZE,
                actual: data.len(),
            });
        }
        Ok(Self {
            cipher_mode: u32::from_be_bytes([data[0], data[1], data[2], data[3]]),
            key_length: u32::from_be_bytes([data[4], data[5], data[6], data[7]]),
        })
    }

    pub fn to_wire_bytes(self) -> [u8; Self::WIRE_SIZE] {
        let mut out = [0u8; Self::WIRE_SIZE];
        out[0..4].copy_from_slice(&self.cipher_mode.to_be_bytes());
        out[4..8].copy_from_slice(&self.key_length.to_be_bytes());
        out
    }
}

/// Apple 显示器拓扑信息伪编码载荷（encoding = -300，固定 24 字节）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppleDisplayInfo {
    pub display_index: u32,
    pub origin_x: i32,
    pub origin_y: i32,
    pub width: u32,
    pub height: u32,
    pub flags: u32,
}

impl AppleDisplayInfo {
    pub const WIRE_SIZE: usize = 24;

    pub fn parse(data: &[u8]) -> Result<Self, ProtocolError> {
        if data.len() < Self::WIRE_SIZE {
            return Err(ProtocolError::Truncated {
                expected: Self::WIRE_SIZE,
                actual: data.len(),
            });
        }
        Ok(Self {
            display_index: u32::from_be_bytes([data[0], data[1], data[2], data[3]]),
            origin_x: i32::from_be_bytes([data[4], data[5], data[6], data[7]]),
            origin_y: i32::from_be_bytes([data[8], data[9], data[10], data[11]]),
            width: u32::from_be_bytes([data[12], data[13], data[14], data[15]]),
            height: u32::from_be_bytes([data[16], data[17], data[18], data[19]]),
            flags: u32::from_be_bytes([data[20], data[21], data[22], data[23]]),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_apple_server_capabilities_and_command_bitmap() {
        let mut payload = vec![0u8, 0u8];
        payload.extend_from_slice(&0x04u32.to_be_bytes()); // session selection flag
        let mut bitmap = [0u8; 16];
        // 设置 command 0x21 (viewerInfoCommand): byte 4, bit (7 - 1) = 6
        bitmap[4] |= 1 << 6;
        payload.extend_from_slice(&bitmap);
        payload.extend_from_slice(b"MacBook Pro");

        let caps = AppleServerCapabilities::parse_server_init_prefix(&payload).unwrap();
        assert!(caps.announces_session_selection());
        assert!(caps.supports_command(AppleServerCapabilities::VIEWER_INFO_COMMAND));
        assert!(!caps.supports_command(0x22));
        assert_eq!(AppleServerCapabilities::strip_prefix(&payload), b"MacBook Pro");
    }

    #[test]
    fn encode_virtual_display_validates_mode_indices() {
        let mode = AppleVirtualDisplayMode::hidpi(1366, 1024, 2, 60.0);
        assert_eq!((mode.pixel_width, mode.pixel_height), (2732, 2048));
        let display = AppleVirtualDisplay {
            name: "remoteG Virtual Display".into(),
            flags: AppleVirtualDisplay::DYNAMIC_RESOLUTION_FLAG,
            attributes: 0,
            width_mm: 280.0,
            height_mm: 210.0,
            max_pixel_width: 3840,
            max_pixel_height: 2160,
            current_mode_index: 0,
            preferred_mode_index: 0,
            identifier: 7,
            modes: vec![mode],
        };
        let bytes = display.encode().unwrap();
        assert_eq!(
            bytes.len(),
            AppleVirtualDisplay::FIXED_WIRE_SIZE + AppleVirtualDisplayMode::WIRE_SIZE
        );

        let mut bad = display.clone();
        bad.current_mode_index = 2;
        assert!(matches!(
            bad.encode(),
            Err(ProtocolError::InvalidDisplayModeIndex { .. })
        ));
    }
}

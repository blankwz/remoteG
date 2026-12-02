//! RFB 基础协议类型与 Apple 扩展常量（derived from OpenScreens / rootshell-vnc, MIT）。

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// 协议解析与握手错误。
#[derive(Debug, Error, PartialEq, Eq)]
pub enum ProtocolError {
    #[error("RFB 消息长度不足: 需要 {expected} 字节，实际 {actual} 字节")]
    Truncated { expected: usize, actual: usize },
    #[error("非法 RFB 协议版本头: {0}")]
    InvalidVersion(String),
    #[error("服务端未提供可用的安全认证方式")]
    NoSecurityTypes,
    #[error("无效的虚拟显示器模式索引: current={current}, preferred={preferred}, count={count}")]
    InvalidDisplayModeIndex {
        current: u16,
        preferred: u16,
        count: usize,
    },
}

/// RFB 协议版本（固定 12 字节线格式：`RFB XXX.YYY\n`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ProtocolVersion {
    pub major: u16,
    pub minor: u16,
}

impl ProtocolVersion {
    pub const WIRE_SIZE: usize = 12;
    pub const V3_3: Self = Self { major: 3, minor: 3 };
    pub const V3_7: Self = Self { major: 3, minor: 7 };
    pub const V3_8: Self = Self { major: 3, minor: 8 };
    /// Apple Remote Desktop / Screen Sharing 专用版本，用于开启 Apple 专有认证、动态虚拟屏与高性能编码。
    pub const APPLE: Self = Self {
        major: 3,
        minor: 889,
    };

    pub const fn is_apple(self) -> bool {
        self.major == 3 && self.minor == 889
    }

    /// 从 12 字节线格式解析版本号。
    pub fn parse(data: &[u8]) -> Result<Self, ProtocolError> {
        if data.len() < Self::WIRE_SIZE {
            return Err(ProtocolError::Truncated {
                expected: Self::WIRE_SIZE,
                actual: data.len(),
            });
        }
        if &data[0..4] != b"RFB " || data[7] != b'.' || data[11] != b'\n' {
            return Err(ProtocolError::InvalidVersion(
                String::from_utf8_lossy(&data[..Self::WIRE_SIZE]).into_owned(),
            ));
        }
        let major_str = std::str::from_utf8(&data[4..7])
            .map_err(|_| ProtocolError::InvalidVersion("non-utf8 major".into()))?;
        let minor_str = std::str::from_utf8(&data[8..11])
            .map_err(|_| ProtocolError::InvalidVersion("non-utf8 minor".into()))?;
        let major = major_str
            .parse::<u16>()
            .map_err(|_| ProtocolError::InvalidVersion(major_str.into()))?;
        let minor = minor_str
            .parse::<u16>()
            .map_err(|_| ProtocolError::InvalidVersion(minor_str.into()))?;
        Ok(Self { major, minor })
    }

    /// 编码为 12 字节 RFB 版本头。
    pub fn to_wire_bytes(self) -> [u8; Self::WIRE_SIZE] {
        let s = format!("RFB {:03}.{:03}\n", self.major, self.minor);
        let mut out = [0u8; Self::WIRE_SIZE];
        out.copy_from_slice(&s.as_bytes()[..Self::WIRE_SIZE]);
        out
    }

    /// 根据服务端宣告版本协商客户端回复版本（支持 Apple 3.889 优先保留）。
    pub fn negotiate(server: Self) -> Self {
        if server.is_apple() {
            Self::APPLE
        } else if server.major > 3 || (server.major == 3 && server.minor >= 8) {
            Self::V3_8
        } else if server.major == 3 && server.minor >= 7 {
            Self::V3_7
        } else {
            Self::V3_3
        }
    }
}

/// RFB 安全认证类型（含 Apple Screen Sharing 专有 30/33/35/36）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum SecurityType {
    None,
    VncAuthentication,
    Ra2,
    Ra2Ne,
    Tight,
    VeNCrypt,
    /// Apple Diffie-Hellman (ARD / Screen Sharing 经典认证)
    Apple30,
    /// Apple Mac Authentication (33)
    MacAuthentication,
    /// SRP (35)
    Srp,
    /// Apple SRP (36，现代 macOS Screen Sharing 高性能加密认证)
    AppleSrp,
    Ra2_256,
    Ra2Ne256,
    Unknown(u8),
}

impl SecurityType {
    pub const fn from_raw(raw: u8) -> Self {
        match raw {
            1 => Self::None,
            2 => Self::VncAuthentication,
            5 => Self::Ra2,
            6 => Self::Ra2Ne,
            16 => Self::Tight,
            19 => Self::VeNCrypt,
            30 => Self::Apple30,
            33 => Self::MacAuthentication,
            35 => Self::Srp,
            36 => Self::AppleSrp,
            129 => Self::Ra2_256,
            130 => Self::Ra2Ne256,
            other => Self::Unknown(other),
        }
    }

    pub const fn to_raw(self) -> u8 {
        match self {
            Self::None => 1,
            Self::VncAuthentication => 2,
            Self::Ra2 => 5,
            Self::Ra2Ne => 6,
            Self::Tight => 16,
            Self::VeNCrypt => 19,
            Self::Apple30 => 30,
            Self::MacAuthentication => 33,
            Self::Srp => 35,
            Self::AppleSrp => 36,
            Self::Ra2_256 => 129,
            Self::Ra2Ne256 => 130,
            Self::Unknown(v) => v,
        }
    }

    pub const fn is_apple_native(self) -> bool {
        matches!(
            self,
            Self::Apple30 | Self::MacAuthentication | Self::Srp | Self::AppleSrp
        )
    }

    /// 协商优先级（数值越高越优先；None 表示当前客户端不支持）。
    pub const fn negotiation_priority(self) -> Option<u8> {
        match self {
            Self::None => Some(0),
            Self::VncAuthentication => Some(1),
            Self::Apple30 => Some(2),
            Self::AppleSrp => Some(3),
            Self::MacAuthentication => Some(4),
            Self::VeNCrypt => Some(5),
            Self::Ra2 | Self::Ra2_256 => Some(6),
            _ => None,
        }
    }

    /// 从服务端通告的安全类型列表中选出最优认证方式。
    pub fn select_best(offered: &[Self]) -> Option<Self> {
        offered
            .iter()
            .copied()
            .filter_map(|t| t.negotiation_priority().map(|p| (p, t)))
            .max_by_key(|(p, _)| *p)
            .map(|(_, t)| t)
    }
}

/// RFB 编码与伪编码 ID（含 Apple High Performance 扩展）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Encoding {
    Raw,
    CopyRect,
    Rre,
    Hextile,
    Zlib,
    Tight,
    ZlibHex,
    Zrle,
    Cursor,
    XCursor,
    LastRect,
    DesktopSize,
    ExtendedDesktopSize,
    ExtendedClipboard,
    AppleJpeg,
    Apple1,
    AppleMultiVariantScreenshare,
    AppleSubZlibThousands,
    AppleH264,
    EncryptionInfo,
    ServerDisplayInfo,
    Unknown(i32),
}

impl Encoding {
    pub const fn to_raw(self) -> i32 {
        match self {
            Self::Raw => 0,
            Self::CopyRect => 1,
            Self::Rre => 2,
            Self::Hextile => 5,
            Self::Zlib => 6,
            Self::Tight => 7,
            Self::ZlibHex => 8,
            Self::Zrle => 16,
            Self::Cursor => -239,
            Self::XCursor => -240,
            Self::LastRect => -224,
            Self::DesktopSize => -223,
            Self::ExtendedDesktopSize => -308,
            Self::ExtendedClipboard => -1063131698,
            Self::AppleJpeg => -1000,
            Self::Apple1 => -261,
            Self::AppleMultiVariantScreenshare => 1011,
            Self::AppleSubZlibThousands => 1002,
            Self::AppleH264 => 1010,
            Self::EncryptionInfo => -267,
            Self::ServerDisplayInfo => -300,
            Self::Unknown(v) => v,
        }
    }

    pub const fn from_raw(raw: i32) -> Self {
        match raw {
            0 => Self::Raw,
            1 => Self::CopyRect,
            2 => Self::Rre,
            5 => Self::Hextile,
            6 => Self::Zlib,
            7 => Self::Tight,
            8 => Self::ZlibHex,
            16 => Self::Zrle,
            -239 => Self::Cursor,
            -240 => Self::XCursor,
            -224 => Self::LastRect,
            -223 => Self::DesktopSize,
            -308 => Self::ExtendedDesktopSize,
            -1063131698 => Self::ExtendedClipboard,
            -1000 => Self::AppleJpeg,
            -261 => Self::Apple1,
            1011 => Self::AppleMultiVariantScreenshare,
            1002 => Self::AppleSubZlibThousands,
            1010 => Self::AppleH264,
            -267 => Self::EncryptionInfo,
            -300 => Self::ServerDisplayInfo,
            other => Self::Unknown(other),
        }
    }

    /// Apple High Performance 模式推荐的 SetEncodings 偏好序列。
    pub const fn apple_high_performance_preferences() -> &'static [Self] {
        &[
            Self::AppleMultiVariantScreenshare,
            Self::AppleH264,
            Self::AppleSubZlibThousands,
            Self::Zrle,
            Self::CopyRect,
            Self::Raw,
            Self::ServerDisplayInfo,
            Self::EncryptionInfo,
            Self::ExtendedDesktopSize,
            Self::ExtendedClipboard,
            Self::Cursor,
            Self::LastRect,
        ]
    }
}

/// 计算偶数对齐的虚拟桌面像素宽高（借鉴 OpenScreens `StandardDesktop.swift`）：
/// 避免部分编码器/VNC 服务端拒绝奇数分辨率，最长边上限 8192px。
pub fn even_desktop_size(
    room_w: f64,
    room_h: f64,
    min_w: f64,
    min_h: f64,
) -> Option<(u32, u32)> {
    const LONGEST_SIDE: f64 = 8192.0;
    if !room_w.is_finite() || !room_h.is_finite() || room_w < 1.0 || room_h < 1.0 {
        return None;
    }
    let mut scale = 1.0_f64.max(min_w / room_w).max(min_h / room_h);
    scale = scale.min(LONGEST_SIDE / room_w).min(LONGEST_SIDE / room_h);
    let even = |len: f64| -> u32 {
        let v = ((len * scale / 2.0).round() * 2.0).max(2.0);
        v as u32
    };
    Some((even(room_w), even(room_h)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_and_negotiate_apple_version() {
        let v = ProtocolVersion::parse(b"RFB 003.889\n").unwrap();
        assert_eq!(v, ProtocolVersion::APPLE);
        assert!(v.is_apple());
        assert_eq!(v.to_wire_bytes(), *b"RFB 003.889\n");
        assert_eq!(ProtocolVersion::negotiate(v), ProtocolVersion::APPLE);
        assert_eq!(
            ProtocolVersion::negotiate(ProtocolVersion::V3_8),
            ProtocolVersion::V3_8
        );
    }

    #[test]
    fn select_best_security_prefers_apple_srp_over_apple30() {
        let offered = [
            SecurityType::VncAuthentication,
            SecurityType::Apple30,
            SecurityType::AppleSrp,
        ];
        assert_eq!(
            SecurityType::select_best(&offered),
            Some(SecurityType::AppleSrp)
        );
    }

    #[test]
    fn even_desktop_size_guarantees_even_dimensions() {
        let (w, h) = even_desktop_size(393.0, 852.0, 720.0, 720.0).unwrap();
        assert_eq!(w % 2, 0);
        assert_eq!(h % 2, 0);
        assert!(w >= 720);
        assert_eq!(even_desktop_size(0.0, 800.0, 720.0, 720.0), None);
    }
}

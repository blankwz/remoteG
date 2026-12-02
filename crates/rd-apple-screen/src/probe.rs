//! Apple Screen Sharing / RFB 异步 TCP 握手探测客户端。
//!
//! 用于在不安装 `rd-agent` 的情况下，直接探测目标 Mac（默认 5900 端口）是否开启了
//! 原生「屏幕共享」，并返回协商版本、安全类型列表以及是否支持 Apple High Performance 模式。

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::protocol::{ProtocolError, ProtocolVersion, SecurityType};

/// Apple Screen Sharing 探测结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppleScreenProbeResult {
    pub server_version: ProtocolVersion,
    pub negotiated_version: ProtocolVersion,
    pub offered_security_types: Vec<SecurityType>,
    pub selected_security: Option<SecurityType>,
    /// 目标是否为 Apple 原生 Screen Sharing（RFB 3.889 或宣告 Apple 专有安全类型）。
    pub is_apple_screen_sharing: bool,
    /// 是否具备 Apple High Performance 模式条件（RFB 3.889 + Apple SRP/Apple30 认证）。
    pub supports_high_performance: bool,
    pub rtt_ms: u64,
}

/// 探测指定地址（如 `"192.168.1.20:5900"`）的 Apple Screen Sharing / RFB 服务。
pub async fn probe_apple_screen_sharing(
    addr: &str,
    timeout: Duration,
) -> Result<AppleScreenProbeResult, String> {
    tokio::time::timeout(timeout, probe_inner(addr))
        .await
        .map_err(|_| format!("连接 {addr} 超时（>{}ms）", timeout.as_millis()))?
}

async fn probe_inner(addr: &str) -> Result<AppleScreenProbeResult, String> {
    let started = Instant::now();
    let mut stream = TcpStream::connect(addr)
        .await
        .map_err(|e| format!("TCP 连接 {addr} 失败: {e}"))?;

    let mut ver_buf = [0u8; ProtocolVersion::WIRE_SIZE];
    stream
        .read_exact(&mut ver_buf)
        .await
        .map_err(|e| format!("读取 RFB 版本头失败: {e}"))?;
    let server_version = ProtocolVersion::parse(&ver_buf).map_err(|e| e.to_string())?;
    let negotiated_version = ProtocolVersion::negotiate(server_version);

    stream
        .write_all(&negotiated_version.to_wire_bytes())
        .await
        .map_err(|e| format!("发送协商版本失败: {e}"))?;

    // RFB 3.7 / 3.8 / 3.889：服务端先发送 1 字节 count，随后跟 count 字节安全类型列表。
    let mut offered = Vec::new();
    if negotiated_version.minor >= 7 {
        let count = stream
            .read_u8()
            .await
            .map_err(|e| format!("读取安全类型数量失败: {e}"))?;
        if count == 0 {
            return Err(ProtocolError::NoSecurityTypes.to_string());
        }
        let mut raw_types = vec![0u8; usize::from(count)];
        stream
            .read_exact(&mut raw_types)
            .await
            .map_err(|e| format!("读取安全类型列表失败: {e}"))?;
        offered = raw_types.into_iter().map(SecurityType::from_raw).collect();
    } else {
        // RFB 3.3：服务端直接发 4 字节大端安全类型。
        let raw = stream
            .read_u32()
            .await
            .map_err(|e| format!("读取 RFB 3.3 安全类型失败: {e}"))?;
        if raw == 0 {
            return Err(ProtocolError::NoSecurityTypes.to_string());
        }
        offered.push(SecurityType::from_raw(raw as u8));
    }

    let selected_security = SecurityType::select_best(&offered);
    let has_apple_auth = offered.iter().any(|s| s.is_apple_native());
    let is_apple_screen_sharing = server_version.is_apple() || has_apple_auth;
    let supports_high_performance = server_version.is_apple()
        && offered
            .iter()
            .any(|s| matches!(s, SecurityType::AppleSrp | SecurityType::Apple30));

    Ok(AppleScreenProbeResult {
        server_version,
        negotiated_version,
        offered_security_types: offered,
        selected_security,
        is_apple_screen_sharing,
        supports_high_performance,
        rtt_ms: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn probe_local_mock_apple_screen_sharing_server() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            sock.write_all(b"RFB 003.889\n").await.unwrap();
            let mut client_ver = [0u8; 12];
            sock.read_exact(&mut client_ver).await.unwrap();
            assert_eq!(&client_ver, b"RFB 003.889\n");
            // 通告 Apple30 (30) 与 AppleSRP (36)
            sock.write_all(&[2u8, 30u8, 36u8]).await.unwrap();
        });

        let res = probe_apple_screen_sharing(&addr.to_string(), Duration::from_secs(2))
            .await
            .unwrap();
        server.await.unwrap();

        assert_eq!(res.server_version, ProtocolVersion::APPLE);
        assert_eq!(res.negotiated_version, ProtocolVersion::APPLE);
        assert!(res.is_apple_screen_sharing);
        assert!(res.supports_high_performance);
        assert_eq!(res.selected_security, Some(SecurityType::AppleSrp));
    }
}

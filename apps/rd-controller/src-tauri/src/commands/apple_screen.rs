//! Apple 原生屏幕共享（RFB 3.889 + High Performance）Tauri 命令入口。

use std::time::Duration;

use serde::Serialize;

/// 前端展示的 Apple Screen Sharing 探测结果 DTO。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppleScreenProbeDto {
    pub resolved_addr: String,
    pub server_version: String,
    pub negotiated_version: String,
    pub offered_security_types: Vec<String>,
    pub selected_security: Option<String>,
    pub is_apple_screen_sharing: bool,
    pub supports_high_performance: bool,
    pub rtt_ms: u64,
    pub summary: String,
}

/// 规范化目标地址：未带端口时自动补默认 RFB 端口 `:5900`。
pub fn normalize_rfb_addr(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with('[') {
        if trimmed.contains("]:") {
            trimmed.to_string()
        } else {
            format!("{trimmed}:{}", rd_apple_screen::DEFAULT_RFB_PORT)
        }
    } else if trimmed.matches(':').count() == 1 {
        trimmed.to_string()
    } else if trimmed.contains(':') {
        // 裸 IPv6 地址
        format!("[{trimmed}]:{}", rd_apple_screen::DEFAULT_RFB_PORT)
    } else {
        format!("{trimmed}:{}", rd_apple_screen::DEFAULT_RFB_PORT)
    }
}

/// 探测目标 Mac（或兼容 VNC 主机）的原生屏幕共享服务（RFB 3.889 / High Performance）。
#[tauri::command]
pub async fn probe_apple_screen(
    addr: String,
    timeout_ms: Option<u64>,
) -> Result<AppleScreenProbeDto, String> {
    let resolved = normalize_rfb_addr(&addr);
    if resolved.is_empty() {
        return Err("请输入目标 Mac 地址（例如 192.168.1.20）".into());
    }
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(3000).clamp(500, 10_000));
    let res = rd_apple_screen::probe_apple_screen_sharing(&resolved, timeout).await?;

    let server_version = format!("{}.{:03}", res.server_version.major, res.server_version.minor);
    let negotiated_version = format!(
        "{}.{:03}",
        res.negotiated_version.major, res.negotiated_version.minor
    );
    let offered_security_types: Vec<String> = res
        .offered_security_types
        .iter()
        .map(|s| format!("{s:?}"))
        .collect();
    let selected_security = res.selected_security.map(|s| format!("{s:?}"));
    let summary = if res.supports_high_performance {
        format!(
            "Apple 原生屏幕共享（RFB {negotiated_version} · 支持 High Performance HEVC，RTT {}ms）",
            res.rtt_ms
        )
    } else if res.is_apple_screen_sharing {
        format!(
            "Apple 原生屏幕共享（RFB {negotiated_version} · 标准模式，RTT {}ms）",
            res.rtt_ms
        )
    } else {
        format!("标准 VNC/RFB 服务（RFB {negotiated_version}，RTT {}ms）", res.rtt_ms)
    };

    Ok(AppleScreenProbeDto {
        resolved_addr: resolved,
        server_version,
        negotiated_version,
        offered_security_types,
        selected_security,
        is_apple_screen_sharing: res.is_apple_screen_sharing,
        supports_high_performance: res.supports_high_performance,
        rtt_ms: res.rtt_ms,
        summary,
    })
}

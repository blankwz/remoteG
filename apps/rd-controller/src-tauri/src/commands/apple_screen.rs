//! Apple 原生屏幕共享（RFB 3.889 + High Performance）Tauri 命令与会话管理器。

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use rd_apple_screen::{AppleScreenClient, AuthCredentials};
use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;
use uuid::Uuid;

/// 托管多路 Apple Screen Sharing / RFB 活跃会话。
#[derive(Default)]
pub struct AppleScreenManager {
    sessions: Mutex<HashMap<String, Arc<Mutex<AppleScreenClient>>>>,
}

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

/// 已建立的 Apple Screen Sharing 会话信息 DTO。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppleScreenSessionDto {
    pub session_id: String,
    pub resolved_addr: String,
    pub desktop_name: String,
    pub width: u16,
    pub height: u16,
    pub negotiated_version: String,
    pub security_used: String,
    pub is_apple_3889: bool,
}

/// 单帧 RGBA8888 画面快照 DTO（前端直接写入 Canvas ImageData）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppleScreenFrameDto {
    pub width: u16,
    pub height: u16,
    pub rects_applied: usize,
    pub remote_clipboard: Option<String>,
    pub rgba: Vec<u8>,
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

    let server_version = format!(
        "{}.{:03}",
        res.server_version.major, res.server_version.minor
    );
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
        format!(
            "标准 VNC/RFB 服务（RFB {negotiated_version}，RTT {}ms）",
            res.rtt_ms
        )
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

/// 建立 Apple 原生屏幕共享 / RFB 实时会话。
#[tauri::command]
pub async fn apple_screen_connect(
    addr: String,
    username: Option<String>,
    password: Option<String>,
    timeout_ms: Option<u64>,
    mgr: State<'_, AppleScreenManager>,
) -> Result<AppleScreenSessionDto, String> {
    let resolved = normalize_rfb_addr(&addr);
    if resolved.is_empty() {
        return Err("请输入目标 Mac 地址（例如 192.168.1.20）".into());
    }
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(5000).clamp(1000, 15_000));
    let creds = AuthCredentials { username, password };
    let client = AppleScreenClient::connect(&resolved, &creds, timeout).await?;
    let info = client.info().clone();
    let session_id = Uuid::new_v4().to_string();

    mgr.sessions
        .lock()
        .await
        .insert(session_id.clone(), Arc::new(Mutex::new(client)));

    Ok(AppleScreenSessionDto {
        session_id,
        resolved_addr: resolved,
        desktop_name: info.desktop_name,
        width: info.width,
        height: info.height,
        negotiated_version: format!(
            "{}.{:03}",
            info.negotiated_version.major, info.negotiated_version.minor
        ),
        security_used: format!("{:?}", info.security_used),
        is_apple_3889: info.is_apple_3889,
    })
}

/// 拉取一帧 RFB 画面更新（RGBA8888）。
#[tauri::command]
pub async fn apple_screen_poll_frame(
    session_id: String,
    incremental: bool,
    mgr: State<'_, AppleScreenManager>,
) -> Result<AppleScreenFrameDto, String> {
    let handle = mgr
        .sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or_else(|| "会话不存在或已断开".to_string())?;
    let mut client = handle.lock().await;
    let snap = client
        .poll_frame(incremental, Duration::from_millis(4000))
        .await?;
    Ok(AppleScreenFrameDto {
        width: snap.width,
        height: snap.height,
        rects_applied: snap.rects_applied,
        remote_clipboard: snap.remote_clipboard,
        rgba: snap.rgba,
    })
}

/// 发送鼠标移动与按键状态到 Apple Screen Sharing 会话。
#[tauri::command]
pub async fn apple_screen_pointer(
    session_id: String,
    button_mask: u8,
    x: u16,
    y: u16,
    mgr: State<'_, AppleScreenManager>,
) -> Result<(), String> {
    let handle = mgr
        .sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or_else(|| "会话不存在或已断开".to_string())?;
    let mut client = handle.lock().await;
    client.send_pointer(button_mask, x, y).await
}

/// 发送键盘 KeyEvent（X11 keysym）到 Apple Screen Sharing 会话。
#[tauri::command]
pub async fn apple_screen_key(
    session_id: String,
    down: bool,
    keysym: u32,
    mgr: State<'_, AppleScreenManager>,
) -> Result<(), String> {
    let handle = mgr
        .sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or_else(|| "会话不存在或已断开".to_string())?;
    let mut client = handle.lock().await;
    client.send_key(down, keysym).await
}

/// 发送剪贴板文本到 Apple Screen Sharing 会话。
#[tauri::command]
pub async fn apple_screen_clipboard(
    session_id: String,
    text: String,
    mgr: State<'_, AppleScreenManager>,
) -> Result<(), String> {
    let handle = mgr
        .sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or_else(|| "会话不存在或已断开".to_string())?;
    let mut client = handle.lock().await;
    client.send_clipboard(&text).await
}

/// 断开并清理指定 Apple Screen Sharing 会话。
#[tauri::command]
pub async fn apple_screen_disconnect(
    session_id: String,
    mgr: State<'_, AppleScreenManager>,
) -> Result<(), String> {
    mgr.sessions.lock().await.remove(&session_id);
    Ok(())
}

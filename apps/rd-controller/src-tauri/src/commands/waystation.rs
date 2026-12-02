//! 《中间站》（Waystation）客户端引擎：
//!
//! 与「方案实验室」完全解耦，面向日常极简零门槛远控交互：
//! 1. **稳定持久化身份**：桌面融合版优先复用 `rd-agent` 持久化证书指纹，移动端/纯控制端持久化本地 UUID，
//!    客户端重启后房间内身份与 9 位短码保持稳定，不产生僵尸设备；
//! 2. **零副作用默认值 + 统一有效配对码**：打开页面仅读本机计算机名，不提前触发网络/STUN/Iroh；
//!    入房采集时先启动 P2P 再启动 Iroh，最后统一读取最终活跃配对码，确保全通道配对码 100% 一致有效；
//! 3. **房间同步与心跳 (`waystation_sync` / `waystation_leave`)**：携带 `sessionSecret` 防伪造退房，
//!    `waystation_resolve_code` 携带 `roomSecret` 通过服务端房间口令校验；
//! 4. **双击零输入并发真测速自动连接 (`waystation_auto_connect`)**：用 `JoinSet` 并发执行真实 QUIC / Relay
//!    连通性与 RTT 探测，实测最快优先、不可达自动沉底，失败无缝切换下一通道（含 EasyTier 自动入网重试）。

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::commands::devices::{
    DeviceDto, connect_by_relay_id, easytier_detect_status, easytier_join_invite,
    lab_connect_direct_or_mesh, relay_id_status, relay_resolve_id,
};
use crate::commands::lab::{
    lab_iroh_connect_ticket, lab_iroh_host_open, lab_p2p_connect_token, lab_p2p_host_open,
};
use crate::conn::{ConnManager, DeviceConn, host_display_name};
use crate::platform;

/// 本机已采集端点的轻量缓存（避免每 15s 心跳重复触发 STUN/Iroh 初始化）。
#[derive(Debug, Clone)]
struct CachedLocalEndpoints {
    captured_at: Instant,
    pair_code: String,
    endpoints: Vec<WaystationEndpointInput>,
}

static LOCAL_CACHE: OnceLock<Mutex<Option<CachedLocalEndpoints>>> = OnceLock::new();
const LOCAL_CACHE_TTL: Duration = Duration::from_secs(90);

fn local_cache() -> &'static Mutex<Option<CachedLocalEndpoints>> {
    LOCAL_CACHE.get_or_init(|| Mutex::new(None))
}

/// 获取本机稳定持久化的 `peer_id`：
/// - Windows/macOS 融合版：直接复用 `rd_agent::AgentState` 的持久化证书短指纹；
/// - 移动端或未启被控核心时：在配置目录持久化一个稳定 ID 文件，保证重启后 9 位短码不变。
fn stable_peer_id(app: &AppHandle, state: &State<'_, ConnManager>) -> String {
    #[cfg(any(windows, target_os = "macos"))]
    {
        use tauri::Manager as _;
        if let Some(agent_st) = app.try_state::<std::sync::Arc<rd_agent::AgentState>>() {
            return agent_st.local_fp.short_hex();
        }
    }
    let _ = app;
    let id_path = platform::app_config_dir().join("waystation_peer_id.txt");
    if let Ok(existing) = std::fs::read_to_string(&id_path) {
        let trimmed = existing.trim();
        if trimmed.len() >= 8 {
            return trimmed.to_string();
        }
    }
    let generated = format!("ws-{}", uuid::Uuid::new_v4().simple());
    if let Some(parent) = id_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(&id_path, &generated);
    if !generated.is_empty() {
        return generated;
    }
    state.identity().fingerprint().short_hex()
}

/// 标准化中间站服务器基址：
/// - 完整 URL（`http://...` / `https://...`）直接去尾斜杠使用；
/// - 域名（如 `rd-waystation.xxx.workers.dev`）：端口为空或 443 默认 `https://`；
/// - IP / `localhost`：端口默认 `http://ip:port`（443 则 `https://`）。
pub fn normalize_server_base_url(host: &str, port: Option<u16>) -> Result<String, String> {
    let raw = host.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Err("请填写中间站服务器地址（Cloudflare Workers 域名或 IP）".into());
    }
    if raw.starts_with("http://") || raw.starts_with("https://") {
        if let Some(p) = port {
            let after_scheme = raw.split_once("://").map(|(_, rest)| rest).unwrap_or("");
            let host_part = after_scheme.split('/').next().unwrap_or("");
            let has_port = host_part.contains(':') && !host_part.ends_with(']');
            if !has_port
                && !((raw.starts_with("https://") && p == 443)
                    || (raw.starts_with("http://") && p == 80))
            {
                return Ok(format!("{raw}:{p}"));
            }
        }
        return Ok(raw.to_string());
    }

    let is_ip_or_local = raw.eq_ignore_ascii_case("localhost")
        || raw.parse::<std::net::IpAddr>().is_ok()
        || raw.starts_with('[');

    let (scheme, effective_port) = match port {
        Some(443) => ("https", None),
        Some(80) => ("http", None),
        Some(p) => (if is_ip_or_local { "http" } else { "https" }, Some(p)),
        None => {
            if is_ip_or_local {
                ("http", Some(8787))
            } else {
                ("https", None)
            }
        }
    };

    match effective_port {
        Some(p) => Ok(format!("{scheme}://{raw}:{p}")),
        None => Ok(format!("{scheme}://{raw}")),
    }
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))
}

// ---------------------------------------------------------------------------
// DTO 定义
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationEndpointInput {
    pub scheme: String,
    pub label: String,
    pub target: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferred_code9: Option<String>,
    #[serde(default)]
    pub meta: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationPublishedEndpoint {
    pub scheme: String,
    pub label: String,
    pub target: String,
    pub short_code9: String,
    #[serde(default)]
    pub meta: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationMemberDto {
    pub peer_id: String,
    pub nickname: String,
    pub os: String,
    #[serde(default)]
    pub pair_code: String,
    #[serde(default)]
    pub fingerprint_short: String,
    pub online: bool,
    pub last_seen_ms: i64,
    #[serde(default)]
    pub endpoints: Vec<WaystationPublishedEndpoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationLocalProfileDto {
    pub peer_id: String,
    pub default_nickname: String,
    pub os: String,
    pub pair_code: String,
    pub fingerprint_short: String,
    pub endpoints: Vec<WaystationEndpointInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationSyncReqDto {
    pub server_host: String,
    pub server_port: Option<u16>,
    pub room_id: String,
    pub nickname: Option<String>,
    pub token: Option<String>,
    pub room_secret: Option<String>,
    #[serde(default)]
    pub force_refresh_local: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationRoomSnapshotDto {
    pub ok: bool,
    pub server_url: String,
    pub room_id: String,
    pub server_time_ms: i64,
    pub self_peer_id: String,
    #[serde(default)]
    pub session_secret: String,
    pub members: Vec<WaystationMemberDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationCodeEntryDto {
    pub code9: String,
    pub room_id: String,
    pub peer_id: String,
    pub nickname: String,
    pub scheme: String,
    pub label: String,
    pub target: String,
    #[serde(default)]
    pub pair_code: String,
    #[serde(default)]
    pub fingerprint_short: String,
    #[serde(default)]
    pub meta: HashMap<String, String>,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationConnectReqDto {
    pub nickname: String,
    pub pair_code: Option<String>,
    pub endpoints: Vec<WaystationPublishedEndpoint>,
    /// 可选：强制优先某个方案（如手动输入 9 位短码或点击指定通道）。
    pub forced_scheme: Option<String>,
    /// 可选：强制指定某个 9 位短码对应的通道。
    pub forced_code9: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationAttemptDto {
    pub scheme: String,
    pub label: String,
    pub short_code9: String,
    pub probe_rtt_ms: Option<f64>,
    pub ok: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationConnectOutcomeDto {
    pub ok: bool,
    pub device: Option<DeviceDto>,
    pub winning_scheme: Option<String>,
    pub winning_label: Option<String>,
    pub detail: String,
    pub attempts: Vec<WaystationAttemptDto>,
}

// ---------------------------------------------------------------------------
// 自动采集本机全部连接方式（严格保持全通道共享同一活跃配对码）
// ---------------------------------------------------------------------------

async fn collect_local_endpoints(
    app: &AppHandle,
    state: &State<'_, ConnManager>,
    force_refresh: bool,
) -> (String, String, Vec<WaystationEndpointInput>) {
    let peer_id = stable_peer_id(app, state);

    if !force_refresh {
        if let Ok(guard) = local_cache().lock() {
            if let Some(cached) = guard.as_ref() {
                if cached.captured_at.elapsed() < LOCAL_CACHE_TTL {
                    return (
                        peer_id,
                        cached.pair_code.clone(),
                        cached.endpoints.clone(),
                    );
                }
            }
        }
    }

    let mut endpoints: Vec<WaystationEndpointInput> = Vec::new();
    let mut pair_code = String::new();

    // 顺序关键（修复 P0 #1）：
    // 先启动 rd-p2p（可能轮换配对码），再启动 rd-iroh（复用剩余 >180s 的当前配对码），
    // 最后统一读取最终活跃配对码，保证 LAN / EasyTier / Relay / P2P / Iroh 全部使用同一个有效配对码！

    // 1) rd-p2p（STUN UDP 打洞）——限时 3s
    let p2p_opt = tokio::time::timeout(
        Duration::from_secs(3),
        lab_p2p_host_open(None, app.clone()),
    )
    .await
    .ok()
    .and_then(Result::ok);

    // 2) rd-iroh（零服务器自动打洞 + 免费中继保底）——限时 4s
    let iroh_opt = tokio::time::timeout(
        Duration::from_secs(4),
        lab_iroh_host_open(app.clone()),
    )
    .await
    .ok()
    .and_then(Result::ok);

    // 3) 本机 LAN 直连地址 + 读取/复用最终活跃配对码（仅桌面融合模式具备被控核心）
    #[cfg(any(windows, target_os = "macos"))]
    {
        use tauri::Manager as _;
        if let Some(agent_st) = app.try_state::<std::sync::Arc<rd_agent::AgentState>>() {
            let addrs: Vec<String> = agent_st
                .listen_addrs
                .lock()
                .map(|g| g.iter().map(|a| a.to_string()).collect())
                .unwrap_or_default();
            if let Ok(mut pairing) = agent_st.pairing.lock() {
                pair_code = if let Some((existing_code, exp)) = pairing.current_code()
                    && exp.saturating_duration_since(Instant::now()) > Duration::from_secs(180)
                {
                    existing_code
                } else {
                    pairing.new_code()
                };
            }
            let mut lan_candidates: Vec<String> = addrs
                .into_iter()
                .filter(|a| !a.starts_with("127.") && !a.starts_with("[::1]"))
                .collect();
            lan_candidates.truncate(2);
            for (idx, addr) in lan_candidates.into_iter().enumerate() {
                let mut meta = HashMap::new();
                meta.insert("addr".into(), addr.clone());
                endpoints.push(WaystationEndpointInput {
                    scheme: "lan".into(),
                    label: if idx == 0 {
                        "局域网直连".into()
                    } else {
                        format!("局域网直连 #{}", idx + 1)
                    },
                    target: addr,
                    preferred_code9: None,
                    meta,
                });
            }
        }
    }

    // 4) 自建中转 9 位 ID
    if let Ok(relay_st) = relay_id_status(app.clone(), state.clone()) {
        if let Some(relay_addr) = relay_st.relay_addr.filter(|s| !s.trim().is_empty()) {
            let digits: String = relay_st
                .numeric_id
                .chars()
                .filter(|c| c.is_ascii_digit())
                .collect();
            let mut meta = HashMap::new();
            meta.insert("relayAddr".into(), relay_addr.clone());
            meta.insert("numericId".into(), relay_st.numeric_id.clone());
            endpoints.push(WaystationEndpointInput {
                scheme: "relay".into(),
                label: "自建中转".into(),
                target: relay_st.numeric_id,
                preferred_code9: if digits.len() == 9 { Some(digits) } else { None },
                meta,
            });
        }
    }

    // 5) EasyTier 虚拟组网
    if let Ok(et) = easytier_detect_status().await {
        if et.enabled || et.running || !et.virtual_ip.trim().is_empty() {
            let vip = et.virtual_ip.trim().to_string();
            let target = if !vip.is_empty() {
                if vip.contains(':') {
                    vip.clone()
                } else {
                    format!("{vip}:21118")
                }
            } else if let Some(inv) = et.invite_code.clone() {
                inv
            } else {
                String::new()
            };
            if !target.is_empty() {
                let mut meta = HashMap::new();
                if !et.network_name.is_empty() {
                    meta.insert("networkName".into(), et.network_name);
                }
                if !vip.is_empty() {
                    meta.insert("virtualIp".into(), vip);
                }
                if let Some(inv) = et.invite_code {
                    meta.insert("inviteCode".into(), inv);
                }
                endpoints.push(WaystationEndpointInput {
                    scheme: "easytier".into(),
                    label: "EasyTier 组网".into(),
                    target,
                    preferred_code9: None,
                    meta,
                });
            }
        }
    }

    if let Some(iroh_dto) = iroh_opt {
        if !iroh_dto.ticket.trim().is_empty() {
            let mut meta = HashMap::new();
            meta.insert("peerId".into(), iroh_dto.node_id);
            if pair_code.is_empty() && !iroh_dto.pair_code.is_empty() {
                pair_code = iroh_dto.pair_code.clone();
            }
            endpoints.push(WaystationEndpointInput {
                scheme: "iroh".into(),
                label: "rd-iroh P2P".into(),
                target: iroh_dto.ticket,
                preferred_code9: None,
                meta,
            });
        }
    }

    if let Some(p2p_dto) = p2p_opt {
        if !p2p_dto.token.trim().is_empty() {
            let mut meta = HashMap::new();
            meta.insert("externalAddr".into(), p2p_dto.mapped_addr);
            if pair_code.is_empty() && !p2p_dto.pair_code.is_empty() {
                pair_code = p2p_dto.pair_code.clone();
            }
            endpoints.push(WaystationEndpointInput {
                scheme: "p2p".into(),
                label: "rd-p2p 打洞".into(),
                target: p2p_dto.token,
                preferred_code9: None,
                meta,
            });
        }
    }

    if let Ok(mut guard) = local_cache().lock() {
        *guard = Some(CachedLocalEndpoints {
            captured_at: Instant::now(),
            pair_code: pair_code.clone(),
            endpoints: endpoints.clone(),
        });
    }

    (peer_id, pair_code, endpoints)
}

// ---------------------------------------------------------------------------
// Tauri 命令
// ---------------------------------------------------------------------------

/// 获取本机默认昵称（计算机名）及可选连接方式预览。
/// 默认 `collect_endpoints = false`，打开页面时不触发任何 STUN/Iroh 网络请求或配对码刷新。
#[tauri::command]
pub async fn waystation_local_profile(
    collect_endpoints: Option<bool>,
    force_refresh: Option<bool>,
    app: AppHandle,
    state: State<'_, ConnManager>,
) -> Result<WaystationLocalProfileDto, String> {
    if !collect_endpoints.unwrap_or(false) {
        let peer_id = stable_peer_id(&app, &state);
        return Ok(WaystationLocalProfileDto {
            peer_id: peer_id.clone(),
            default_nickname: host_display_name(),
            os: std::env::consts::OS.to_string(),
            pair_code: String::new(),
            fingerprint_short: peer_id,
            endpoints: Vec::new(),
        });
    }
    let (peer_id, pair_code, endpoints) =
        collect_local_endpoints(&app, &state, force_refresh.unwrap_or(false)).await;
    Ok(WaystationLocalProfileDto {
        peer_id: peer_id.clone(),
        default_nickname: host_display_name(),
        os: std::env::consts::OS.to_string(),
        pair_code,
        fingerprint_short: peer_id,
        endpoints,
    })
}

/// 进入房间 / 心跳同步：自动上报本机所有连接方式，服务端返回在线成员与 9 位短码。
#[tauri::command]
pub async fn waystation_sync(
    req: WaystationSyncReqDto,
    app: AppHandle,
    state: State<'_, ConnManager>,
) -> Result<WaystationRoomSnapshotDto, String> {
    let room_id = req.room_id.trim().to_string();
    if room_id.is_empty() {
        return Err("请填写房间号".into());
    }
    let base_url = normalize_server_base_url(&req.server_host, req.server_port)?;
    let (peer_id, pair_code, endpoints) =
        collect_local_endpoints(&app, &state, req.force_refresh_local).await;

    let nickname = req
        .nickname
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(host_display_name);

    let payload = serde_json::json!({
        "peerId": peer_id,
        "nickname": nickname,
        "os": std::env::consts::OS,
        "pairCode": pair_code,
        "fingerprintShort": peer_id,
        "roomSecret": req.room_secret.as_deref().unwrap_or(""),
        "endpoints": endpoints,
    });

    let url = format!("{base_url}/api/rooms/{}/sync", url_encode_segment(&room_id));
    let client = http_client()?;
    let mut rb = client
        .post(&url)
        .header("Content-Type", "application/json")
        .body(payload.to_string());
    if let Some(tok) = req.token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rb = rb.header("X-Waystation-Token", tok);
    }

    let resp = rb
        .send()
        .await
        .map_err(|e| format!("无法连接中间站 ({base_url}): {e}"))?;
    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("读取中间站响应失败: {e}"))?;

    if !status.is_success() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(err) = v.get("error").and_then(|e| e.as_str()) {
                return Err(format!("中间站拒绝请求 ({}): {err}", status.as_u16()));
            }
        }
        return Err(format!("中间站返回异常状态 {}", status.as_u16()));
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct WireSyncResp {
        ok: bool,
        room_id: String,
        server_time_ms: i64,
        self_peer_id: String,
        #[serde(default)]
        session_secret: String,
        members: Vec<WaystationMemberDto>,
    }

    let parsed: WireSyncResp =
        serde_json::from_str(&text).map_err(|e| format!("解析中间站数据失败: {e}"))?;

    Ok(WaystationRoomSnapshotDto {
        ok: parsed.ok,
        server_url: base_url,
        room_id: parsed.room_id,
        server_time_ms: parsed.server_time_ms,
        self_peer_id: parsed.self_peer_id,
        session_secret: parsed.session_secret,
        members: parsed.members,
    })
}

/// 主动离开房间（携带 sessionSecret 与 roomSecret，防止他人伪造踢人下线）。
#[tauri::command]
pub async fn waystation_leave(
    server_host: String,
    server_port: Option<u16>,
    room_id: String,
    token: Option<String>,
    room_secret: Option<String>,
    session_secret: Option<String>,
    app: AppHandle,
    state: State<'_, ConnManager>,
) -> Result<(), String> {
    let base_url = normalize_server_base_url(&server_host, server_port)?;
    let peer_id = stable_peer_id(&app, &state);
    let url = format!(
        "{base_url}/api/rooms/{}/leave",
        url_encode_segment(room_id.trim())
    );
    let client = http_client()?;
    let mut rb = client
        .post(&url)
        .header("Content-Type", "application/json")
        .body(
            serde_json::json!({
                "peerId": peer_id,
                "sessionSecret": session_secret.as_deref().unwrap_or(""),
                "roomSecret": room_secret.as_deref().unwrap_or(""),
            })
            .to_string(),
        );
    if let Some(tok) = token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rb = rb.header("X-Waystation-Token", tok);
    }
    let _ = rb.send().await;
    Ok(())
}

/// 按 9 位数字短码反查目标连接方式（支持携带房间口令，防止未授权解析）。
#[tauri::command]
pub async fn waystation_resolve_code(
    server_host: String,
    server_port: Option<u16>,
    code9: String,
    token: Option<String>,
    room_secret: Option<String>,
) -> Result<WaystationCodeEntryDto, String> {
    let digits: String = code9.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() != 9 {
        return Err("请输入完整的 9 位数字短码".into());
    }
    let base_url = normalize_server_base_url(&server_host, server_port)?;
    let url = format!("{base_url}/api/codes/{digits}");
    let client = http_client()?;
    let mut rb = client.get(&url);
    if let Some(tok) = token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rb = rb.header("X-Waystation-Token", tok);
    }
    if let Some(sec) = room_secret
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        rb = rb.header("X-Room-Secret", sec);
    }
    let resp = rb
        .send()
        .await
        .map_err(|e| format!("查询 9 位短码失败: {e}"))?;
    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("读取短码响应失败: {e}"))?;
    if !status.is_success() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(err) = v.get("error").and_then(|e| e.as_str()) {
                return Err(err.to_string());
            }
        }
        return Err(format!("未找到短码 {digits}"));
    }

    #[derive(Deserialize)]
    struct WireCodeResp {
        entry: WaystationCodeEntryDto,
    }
    let parsed: WireCodeResp =
        serde_json::from_str(&text).map_err(|e| format!("解析短码数据失败: {e}"))?;
    Ok(parsed.entry)
}

/// 真实轻量并发探针：
/// - `lan` / `easytier`：真实建立 750ms 短超时 QUIC 握手探针（立刻关闭），测出真实连通性与 RTT；
/// - `relay`：调用真实 `relay_resolve_id` 获取真实中继在线状态与 RTT；
/// - `iroh` / `p2p`：内置打洞/中继协商，归入 WAN 候选梯队（免重复建连开销）。
#[derive(Debug, Clone, Copy)]
struct ProbeVerdict {
    /// 1 = 实测可达（按 RTT 升序）；2 = WAN 自协商（Iroh/P2P）；3 = 实测不可达（沉底）
    tier: u8,
    rtt_ms: Option<f64>,
}

async fn probe_endpoint_real(
    ep: WaystationPublishedEndpoint,
    identity: std::sync::Arc<rd_transport::Identity>,
) -> ProbeVerdict {
    match ep.scheme.as_str() {
        "lan" | "easytier" => {
            let start = Instant::now();
            match tokio::time::timeout(
                Duration::from_millis(750),
                DeviceConn::connect(
                    "waystation-probe",
                    &ep.target,
                    identity.as_ref(),
                    None,
                    false,
                    None,
                    Vec::new(),
                ),
            )
            .await
            {
                Ok(Ok(conn)) => {
                    let rtt = start.elapsed().as_secs_f64() * 1000.0;
                    conn.close(0, "waystation-probe");
                    ProbeVerdict {
                        tier: 1,
                        rtt_ms: Some((rtt * 10.0).round() / 10.0),
                    }
                }
                _ => ProbeVerdict {
                    tier: 3,
                    rtt_ms: None,
                },
            }
        }
        "relay" => {
            if let Some(relay_addr) = ep.meta.get("relayAddr").cloned() {
                if let Ok(Ok(res)) = tokio::time::timeout(
                    Duration::from_millis(900),
                    relay_resolve_id(relay_addr, ep.target.clone()),
                )
                .await
                {
                    if res.ok && res.online {
                        return ProbeVerdict {
                            tier: 1,
                            rtt_ms: res.rtt_ms.or(Some(40.0)),
                        };
                    }
                }
            }
            ProbeVerdict {
                tier: 3,
                rtt_ms: None,
            }
        }
        "iroh" => ProbeVerdict {
            tier: 2,
            rtt_ms: None,
        },
        "p2p" => ProbeVerdict {
            tier: 2,
            rtt_ms: None,
        },
        _ => ProbeVerdict {
            tier: 3,
            rtt_ms: None,
        },
    }
}

/// 双击成员自动极速连接：并发真测速排序，实测最快优先，不可达自动跳过/沉底，失败自动顺次切换。
#[tauri::command]
pub async fn waystation_auto_connect(
    req: WaystationConnectReqDto,
    app: AppHandle,
    state: State<'_, ConnManager>,
) -> Result<WaystationConnectOutcomeDto, String> {
    if req.endpoints.is_empty() {
        return Err("对方尚未上报可用连接方式（可能仅作为纯控制端在线）".into());
    }

    // 1) 并发执行所有候选通道的真实轻量探针（总耗时 <= 900ms）
    let mut join_set = tokio::task::JoinSet::new();
    let identity = std::sync::Arc::clone(state.identity());
    for (idx, ep) in req.endpoints.into_iter().enumerate() {
        let forced_match = req
            .forced_code9
            .as_deref()
            .map(|c| c.replace(' ', "") == ep.short_code9)
            .unwrap_or(false)
            || req
                .forced_scheme
                .as_deref()
                .map(|s| s.eq_ignore_ascii_case(&ep.scheme))
                .unwrap_or(false);
        let id_clone = std::sync::Arc::clone(&identity);
        join_set.spawn(async move {
            let verdict = if forced_match {
                ProbeVerdict {
                    tier: 0,
                    rtt_ms: None,
                }
            } else {
                probe_endpoint_real(ep.clone(), id_clone).await
            };
            (idx, ep, verdict)
        });
    }

    let mut scored: Vec<(usize, WaystationPublishedEndpoint, ProbeVerdict)> = Vec::new();
    while let Some(joined) = join_set.join_next().await {
        if let Ok(item) = joined {
            scored.push(item);
        }
    }

    scored.sort_by(|a, b| {
        a.2.tier
            .cmp(&b.2.tier)
            .then_with(|| {
                let ra = a.2.rtt_ms.unwrap_or(9999.0);
                let rb = b.2.rtt_ms.unwrap_or(9999.0);
                ra.partial_cmp(&rb).unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| {
                // 同为 WAN 自协商时，rd-iroh 优先于 rd-p2p
                let rank = |s: &str| match s {
                    "lan" => 0,
                    "easytier" => 1,
                    "iroh" => 2,
                    "relay" => 3,
                    "p2p" => 4,
                    _ => 5,
                };
                rank(&a.1.scheme).cmp(&rank(&b.1.scheme))
            })
            .then_with(|| a.0.cmp(&b.0))
    });

    let pair_code = req
        .pair_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let mut attempts: Vec<WaystationAttemptDto> = Vec::new();

    // 2) 按最优顺序逐一尝试真实连接，失败自动切换下一通道
    for (_, ep, verdict) in scored {
        let attempt_res: Result<(Option<DeviceDto>, String), String> = match ep.scheme.as_str() {
            "lan" => {
                let res = lab_connect_direct_or_mesh(
                    ep.target.clone(),
                    None,
                    pair_code.clone(),
                    Some(req.nickname.clone()),
                    app.clone(),
                    state.clone(),
                )
                .await;
                match res {
                    Ok(out) if out.ok => Ok((out.device, out.detail)),
                    Ok(out) => Err(out.detail),
                    Err(e) => Err(e),
                }
            }
            "easytier" => {
                // 若直连虚拟 IP 失败且对方上报了 EasyTier 邀请码，自动尝试加入对方虚拟网后再连一次
                let first = lab_connect_direct_or_mesh(
                    ep.target.clone(),
                    None,
                    pair_code.clone(),
                    Some(req.nickname.clone()),
                    app.clone(),
                    state.clone(),
                )
                .await;
                match first {
                    Ok(out) if out.ok => Ok((out.device, out.detail)),
                    first_err => {
                        if let Some(invite) = ep
                            .meta
                            .get("inviteCode")
                            .map(|s| s.trim())
                            .filter(|s| !s.is_empty())
                        {
                            if let Ok(joined) = easytier_join_invite(invite.to_string()).await {
                                if joined.ok {
                                    tokio::time::sleep(Duration::from_millis(1500)).await;
                                    let retry = lab_connect_direct_or_mesh(
                                        ep.target.clone(),
                                        None,
                                        pair_code.clone(),
                                        Some(req.nickname.clone()),
                                        app.clone(),
                                        state.clone(),
                                    )
                                    .await;
                                    match retry {
                                        Ok(out) if out.ok => Ok((out.device, out.detail)),
                                        Ok(out) => Err(out.detail),
                                        Err(e) => Err(e),
                                    }
                                } else {
                                    Err(joined.hint)
                                }
                            } else {
                                match first_err {
                                    Ok(out) => Err(out.detail),
                                    Err(e) => Err(e),
                                }
                            }
                        } else {
                            match first_err {
                                Ok(out) => Err(out.detail),
                                Err(e) => Err(e),
                            }
                        }
                    }
                }
            }
            "iroh" => {
                let res = lab_iroh_connect_ticket(
                    ep.target.clone(),
                    pair_code.clone(),
                    app.clone(),
                    state.clone(),
                )
                .await;
                match res {
                    Ok(out) if out.ok => Ok((out.device, out.detail)),
                    Ok(out) => Err(out.detail),
                    Err(e) => Err(e),
                }
            }
            "relay" => {
                let relay_addr = ep.meta.get("relayAddr").cloned().unwrap_or_default();
                if relay_addr.is_empty() {
                    Err("缺少自建中转服务器地址".into())
                } else {
                    let res = connect_by_relay_id(
                        relay_addr,
                        ep.target.clone(),
                        pair_code.clone(),
                        Some(req.nickname.clone()),
                        app.clone(),
                        state.clone(),
                    )
                    .await;
                    match res {
                        Ok(out) if out.ok => Ok((out.device, out.detail)),
                        Ok(out) => Err(out.detail),
                        Err(e) => Err(e),
                    }
                }
            }
            "p2p" => {
                let res = lab_p2p_connect_token(
                    ep.target.clone(),
                    pair_code.clone(),
                    None,
                    app.clone(),
                    state.clone(),
                )
                .await;
                match res {
                    Ok(out) if out.ok => Ok((out.device, out.detail)),
                    Ok(out) => Err(out.detail),
                    Err(e) => Err(e),
                }
            }
            other => Err(format!("暂不支持的通道类型: {other}")),
        };

        match attempt_res {
            Ok((device, detail)) => {
                attempts.push(WaystationAttemptDto {
                    scheme: ep.scheme.clone(),
                    label: ep.label.clone(),
                    short_code9: ep.short_code9.clone(),
                    probe_rtt_ms: verdict.rtt_ms,
                    ok: true,
                    detail: detail.clone(),
                });
                return Ok(WaystationConnectOutcomeDto {
                    ok: true,
                    device,
                    winning_scheme: Some(ep.scheme),
                    winning_label: Some(ep.label),
                    detail,
                    attempts,
                });
            }
            Err(err) => {
                attempts.push(WaystationAttemptDto {
                    scheme: ep.scheme.clone(),
                    label: ep.label.clone(),
                    short_code9: ep.short_code9.clone(),
                    probe_rtt_ms: verdict.rtt_ms,
                    ok: false,
                    detail: err,
                });
            }
        }
    }

    Ok(WaystationConnectOutcomeDto {
        ok: false,
        device: None,
        winning_scheme: None,
        winning_label: None,
        detail: "已自动尝试全部可用通道，均未能连通；可检查对方是否在线或手动切换 9 位短码通道"
            .into(),
        attempts,
    })
}

fn url_encode_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        let ch = *b as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
            out.push(ch);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_url_handles_cf_worker_and_ip_port() {
        assert_eq!(
            normalize_server_base_url("rd-waystation.demo.workers.dev", None).unwrap(),
            "https://rd-waystation.demo.workers.dev"
        );
        assert_eq!(
            normalize_server_base_url("rd-waystation.demo.workers.dev", Some(443)).unwrap(),
            "https://rd-waystation.demo.workers.dev"
        );
        assert_eq!(
            normalize_server_base_url("192.168.1.10", Some(8787)).unwrap(),
            "http://192.168.1.10:8787"
        );
        assert_eq!(
            normalize_server_base_url("https://ws.example.com/", None).unwrap(),
            "https://ws.example.com"
        );
        assert!(normalize_server_base_url("   ", None).is_err());
    }
}

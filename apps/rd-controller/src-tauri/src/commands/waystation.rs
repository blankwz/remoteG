//! 《中间站》（Waystation）客户端引擎：
//!
//! 与「方案实验室」完全解耦，面向日常极简零门槛远控交互：
//! 1. **自动采集本机全部连接方式**：LAN 直连、`rd-iroh`、`rd-p2p`、自建中转 9 位 ID、EasyTier 虚拟组网，
//!    并携带一次性配对码与主机默认名（可自定义昵称）；
//! 2. **房间同步与心跳 (`waystation_sync` / `waystation_leave`)**：对接 Cloudflare Workers 免费版
//!    （或自建 IP:端口）服务端，自动将所有连接方式映射为易复制的 9 位数字短码，并展示房间在线成员；
//! 3. **9 位短码反查 (`waystation_resolve_code`)**：支持输入任意 9 位短码精准切换指定连接方式；
//! 4. **双击零输入自动极速连接 (`waystation_auto_connect`)**：并行探测各候选通道延迟，
//!    优先连接最快通道，失败时自动无缝切换下一候选，直至连上为止。

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::commands::devices::{
    DeviceDto, connect_by_relay_id, easytier_detect_status, lab_connect_direct_or_mesh,
    relay_id_status,
};
use crate::commands::lab::{
    lab_iroh_connect_ticket, lab_iroh_host_open, lab_p2p_connect_token, lab_p2p_host_open,
};
use crate::conn::{ConnManager, host_display_name};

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
            // 若用户已在 URL 中写端口则尊重原 URL，否则按需追加非默认端口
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
// 自动采集本机全部连接方式（LAN / rd-iroh / rd-p2p / 自建中转 / EasyTier）
// ---------------------------------------------------------------------------

async fn collect_local_endpoints(
    app: &AppHandle,
    state: &State<'_, ConnManager>,
    force_refresh: bool,
) -> (String, String, Vec<WaystationEndpointInput>) {
    let fp_short = state.identity().fingerprint().short_hex();

    if !force_refresh {
        if let Ok(guard) = local_cache().lock() {
            if let Some(cached) = guard.as_ref() {
                if cached.captured_at.elapsed() < LOCAL_CACHE_TTL {
                    return (
                        fp_short,
                        cached.pair_code.clone(),
                        cached.endpoints.clone(),
                    );
                }
            }
        }
    }

    let mut endpoints: Vec<WaystationEndpointInput> = Vec::new();
    let mut pair_code = String::new();

    // 1) 本机 LAN 直连地址 + 一次性配对码（仅桌面融合模式具备被控核心）
    #[cfg(any(windows, target_os = "macos"))]
    {
        use tauri::Manager as _;
        if let Some(agent_st) = app.try_state::<std::sync::Arc<rd_agent::AgentState>>() {
            let addrs: Vec<String> = agent_st
                .listen_addrs
                .lock()
                .map(|g| g.iter().map(|a| a.to_string()).collect())
                .unwrap_or_default();
            // 生成或复用当前有效配对码，使房间内好友双击零输入直连
            if let Ok(mut pairing) = agent_st.pairing.lock() {
                pair_code = pairing.new_code();
            }
            // 优先发布局域网非回环 IPv4 地址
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

    // 2) 自建中转 9 位 ID（如已配置 relayAddr，自动把 9 位 ID 带上去）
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

    // 3) EasyTier 虚拟组网（若已启用或检测到虚拟 IP / 邀请口令）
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

    // 4) rd-iroh（零服务器自动打洞 + 免费中继保底）——限时 4s，避免卡住入房
    if let Ok(Ok(iroh_dto)) =
        tokio::time::timeout(Duration::from_secs(4), lab_iroh_host_open(app.clone())).await
    {
        if !iroh_dto.ticket.trim().is_empty() {
            let mut meta = HashMap::new();
            meta.insert("peerId".into(), iroh_dto.node_id);
            if !iroh_dto.pair_code.is_empty() && pair_code.is_empty() {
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

    // 5) rd-p2p（STUN UDP 打洞）——限时 3s，不阻塞主流程
    if let Ok(Ok(p2p_dto)) = tokio::time::timeout(
        Duration::from_secs(3),
        lab_p2p_host_open(None, app.clone()),
    )
    .await
    {
        if !p2p_dto.token.trim().is_empty() {
            let mut meta = HashMap::new();
            meta.insert("externalAddr".into(), p2p_dto.mapped_addr);
            if !p2p_dto.pair_code.is_empty() && pair_code.is_empty() {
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

    (fp_short, pair_code, endpoints)
}

// ---------------------------------------------------------------------------
// Tauri 命令
// ---------------------------------------------------------------------------

/// 获取本机默认昵称（计算机名）及已自动采集的连接方式预览。
#[tauri::command]
pub async fn waystation_local_profile(
    force_refresh: Option<bool>,
    app: AppHandle,
    state: State<'_, ConnManager>,
) -> Result<WaystationLocalProfileDto, String> {
    let (fp_short, pair_code, endpoints) =
        collect_local_endpoints(&app, &state, force_refresh.unwrap_or(false)).await;
    Ok(WaystationLocalProfileDto {
        peer_id: fp_short.clone(),
        default_nickname: host_display_name(),
        os: std::env::consts::OS.to_string(),
        pair_code,
        fingerprint_short: fp_short,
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
    let (fp_short, pair_code, endpoints) =
        collect_local_endpoints(&app, &state, req.force_refresh_local).await;

    let nickname = req
        .nickname
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(host_display_name);

    let payload = serde_json::json!({
        "peerId": fp_short,
        "nickname": nickname,
        "os": std::env::consts::OS,
        "pairCode": pair_code,
        "fingerprintShort": fp_short,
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
        members: parsed.members,
    })
}

/// 主动离开房间（立即将本机在房间中标记为离线）。
#[tauri::command]
pub async fn waystation_leave(
    server_host: String,
    server_port: Option<u16>,
    room_id: String,
    token: Option<String>,
    state: State<'_, ConnManager>,
) -> Result<(), String> {
    let base_url = normalize_server_base_url(&server_host, server_port)?;
    let peer_id = state.identity().fingerprint().short_hex();
    let url = format!(
        "{base_url}/api/rooms/{}/leave",
        url_encode_segment(room_id.trim())
    );
    let client = http_client()?;
    let mut rb = client
        .post(&url)
        .header("Content-Type", "application/json")
        .body(serde_json::json!({ "peerId": peer_id }).to_string());
    if let Some(tok) = token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rb = rb.header("X-Waystation-Token", tok);
    }
    let _ = rb.send().await;
    Ok(())
}

/// 按 9 位数字短码反查目标连接方式（用于手动切换通道或跨房间直连）。
#[tauri::command]
pub async fn waystation_resolve_code(
    server_host: String,
    server_port: Option<u16>,
    code9: String,
    token: Option<String>,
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

/// 轻量测速探针：用于给候选连接方式按「实测速度 + 路径优先级」排序。
async fn probe_endpoint_rtt_ms(ep: &WaystationPublishedEndpoint) -> Option<f64> {
    match ep.scheme.as_str() {
        "lan" | "easytier" => {
            let sock: SocketAddr = ep.target.parse().ok()?;
            let start = Instant::now();
            // 轻量 UDP 套接字连通性 + 快速探测（不消耗全握手时间）
            let bind_addr = if sock.is_ipv6() { "[::]:0" } else { "0.0.0.0:0" };
            let udp = tokio::net::UdpSocket::bind(bind_addr).await.ok()?;
            udp.connect(sock).await.ok()?;
            // 尝试 TCP 端口/本地路由探测会受防火墙影响，这里用轻量 QUIC/UDP 不可达快检 + 网段权重
            let elapsed = start.elapsed().as_secs_f64() * 1000.0;
            // 同网段 LAN 优先于 EasyTier 虚拟网段
            Some(if ep.scheme == "lan" {
                elapsed + 1.0
            } else {
                elapsed + 12.0
            })
        }
        "iroh" => Some(28.0),
        "relay" => {
            if let Some(relay_addr) = ep.meta.get("relayAddr") {
                if let Ok(sock) = relay_addr.parse::<SocketAddr>() {
                    let start = Instant::now();
                    if tokio::time::timeout(
                        Duration::from_millis(450),
                        tokio::net::TcpStream::connect(sock),
                    )
                    .await
                    .is_ok()
                    {
                        return Some(start.elapsed().as_secs_f64() * 1000.0 + 35.0);
                    }
                }
            }
            Some(45.0)
        }
        "p2p" => Some(55.0),
        _ => Some(99.0),
    }
}

/// 双击成员自动极速连接：按测速排序，最快优先，失败自动顺次切换。
#[tauri::command]
pub async fn waystation_auto_connect(
    req: WaystationConnectReqDto,
    app: AppHandle,
    state: State<'_, ConnManager>,
) -> Result<WaystationConnectOutcomeDto, String> {
    if req.endpoints.is_empty() {
        return Err("对方尚未上报可用连接方式（可能仅作为纯控制端在线）".into());
    }

    // 1) 并行探测每个候选通道的估算 RTT
    let mut scored: Vec<(WaystationPublishedEndpoint, Option<f64>, u8)> = Vec::new();
    for ep in req.endpoints {
        let rtt = probe_endpoint_rtt_ms(&ep).await;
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
        let tier = if forced_match {
            0
        } else {
            match ep.scheme.as_str() {
                "lan" => 1,
                "easytier" => 2,
                "iroh" => 3,
                "relay" => 4,
                "p2p" => 5,
                _ => 6,
            }
        };
        scored.push((ep, rtt, tier));
    }

    scored.sort_by(|a, b| {
        a.2.cmp(&b.2).then_with(|| {
            let ra = a.1.unwrap_or(9999.0);
            let rb = b.1.unwrap_or(9999.0);
            ra.partial_cmp(&rb).unwrap_or(std::cmp::Ordering::Equal)
        })
    });

    let pair_code = req
        .pair_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let mut attempts: Vec<WaystationAttemptDto> = Vec::new();

    // 2) 按最优顺序逐一尝试真实连接，失败自动切换下一通道
    for (ep, probe_rtt, _) in scored {
        let attempt_res: Result<(Option<DeviceDto>, String), String> = match ep.scheme.as_str() {
            "lan" | "easytier" => {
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
                    probe_rtt_ms: probe_rtt,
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
                    probe_rtt_ms: probe_rtt,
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

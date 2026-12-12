//! 《空间站》（Waystation）客户端引擎：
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
use tauri::{AppHandle, Manager, State};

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

static HARDWARE_MAC_ID: OnceLock<Option<String>> = OnceLock::new();

/// 提取本机主物理网卡 MAC 地址并做轻量稳定哈希（`mac-<12hex>`），
/// 保证同一台物理机即使重装/切换版本/重置证书，在空间站房间内也绝不会出现重复机器条目。
fn primary_hardware_mac_id() -> Option<String> {
    HARDWARE_MAC_ID
        .get_or_init(|| {
            let raw_mac = detect_primary_mac()?;
            // FNV-1a 64-bit 稳定摘要，无需额外依赖
            let mut h: u64 = 0xcbf29ce484222325;
            for b in raw_mac.as_bytes() {
                h ^= u64::from(*b);
                h = h.wrapping_mul(0x100000001b3);
            }
            Some(format!("mac-{h:016x}"))
        })
        .clone()
}

fn detect_primary_mac() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        for iface in ["en0", "en1", "en2"] {
            if let Ok(out) = std::process::Command::new("ifconfig").arg(iface).output()
                && out.status.success()
            {
                let txt = String::from_utf8_lossy(&out.stdout);
                for line in txt.lines() {
                    let trimmed = line.trim();
                    if let Some(rest) = trimmed.strip_prefix("ether ") {
                        let mac = rest
                            .split_whitespace()
                            .next()
                            .unwrap_or("")
                            .to_ascii_lowercase();
                        if mac.len() == 17 && mac != "00:00:00:00:00:00" {
                            return Some(mac);
                        }
                    }
                }
            }
        }
        None
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if let Ok(out) = std::process::Command::new("getmac")
            .args(["/FO", "CSV", "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            && out.status.success()
        {
            let txt = String::from_utf8_lossy(&out.stdout);
            for line in txt.lines() {
                let first = line
                    .split(',')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .trim_matches('"');
                let norm = first.replace('-', ":").to_ascii_lowercase();
                if norm.len() == 17
                    && norm.chars().filter(|c| *c == ':').count() == 5
                    && norm != "00:00:00:00:00:00"
                {
                    return Some(norm);
                }
            }
        }
        None
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        None
    }
}

/// 获取本机稳定持久化的 `peer_id`：
/// - 优先基于主物理网卡 MAC 地址稳定派生（同一台物理机绝不重复入房）；
/// - 其次复用 `rd_agent::AgentState` 的持久化证书短指纹；
/// - 移动端或未启被控核心时在配置目录持久化稳定 UUID。
fn stable_peer_id(app: &AppHandle, state: &State<'_, ConnManager>) -> String {
    if let Some(mac_id) = primary_hardware_mac_id() {
        return mac_id;
    }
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

/// 标准化空间站服务器基址：
/// - 完整 URL（`http://...` / `https://...`）直接去尾斜杠使用；
/// - 域名（如 `rd-waystation.xxx.workers.dev`）：端口为空或 443 默认 `https://`；
/// - IP / `localhost`：端口默认 `http://ip:port`（443 则 `https://`）。
pub fn normalize_server_base_url(host: &str, port: Option<u16>) -> Result<String, String> {
    let raw = host.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Err("请填写空间站服务器地址（Cloudflare Workers 域名或 IP）".into());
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

/// 读取 Windows 系统代理（注册表 `Internet Settings\ProxyEnable` + `ProxyServer`）。
/// `reqwest` 在 `default-features = false` 下不会自动读取 Windows 注册表代理，
/// 导致用户开启 Clash/v2ray 系统代理时访问 `*.workers.dev` 超时。
#[cfg(windows)]
fn detect_windows_system_proxy() -> Option<String> {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu
        .open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings")
        .ok()?;
    let enabled: u32 = key.get_value("ProxyEnable").ok()?;
    if enabled == 0 {
        return None;
    }
    let raw: String = key.get_value("ProxyServer").ok()?;
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    // 兼容两种格式：`127.0.0.1:7897` 或 `http=127.0.0.1:7897;https=127.0.0.1:7897`
    let picked = if raw.contains('=') {
        raw.split(';')
            .find_map(|part| {
                let (k, v) = part.split_once('=')?;
                if k.trim().eq_ignore_ascii_case("https") {
                    Some(v.trim())
                } else {
                    None
                }
            })
            .or_else(|| {
                raw.split(';').find_map(|part| {
                    let (k, v) = part.split_once('=')?;
                    if k.trim().eq_ignore_ascii_case("http") {
                        Some(v.trim())
                    } else {
                        None
                    }
                })
            })?
    } else {
        raw
    };
    if picked.contains("://") {
        Some(picked.to_string())
    } else {
        Some(format!("http://{picked}"))
    }
}

fn is_local_or_private_url(base_url: &str) -> bool {
    let after_scheme = base_url
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(base_url);
    let host_port = after_scheme.split('/').next().unwrap_or("");
    let host = if let Some(stripped) = host_port.strip_prefix('[') {
        stripped.split(']').next().unwrap_or("")
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    if host.eq_ignore_ascii_case("localhost") {
        return true;
    }
    match host.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(v4)) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        Ok(std::net::IpAddr::V6(v6)) => v6.is_loopback(),
        Err(_) => false,
    }
}

fn http_client_for(base_url: &str, use_system_proxy: bool) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder().timeout(Duration::from_secs(12));
    if !use_system_proxy || is_local_or_private_url(base_url) {
        builder = builder.no_proxy();
    } else {
        #[cfg(windows)]
        {
            if let Some(proxy_url) = detect_windows_system_proxy() {
                if let Ok(proxy) = reqwest::Proxy::all(&proxy_url) {
                    builder = builder.proxy(proxy);
                }
            }
        }
    }
    builder
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))
}

fn format_http_err(base_url: &str, e: &reqwest::Error) -> String {
    use std::error::Error as _;
    let mut detail = String::new();
    let mut src = e.source();
    while let Some(cause) = src {
        if !detail.is_empty() {
            detail.push_str(" -> ");
        }
        detail.push_str(&cause.to_string());
        src = cause.source();
    }
    if detail.is_empty() {
        detail = e.to_string();
    }
    let hint = if base_url.contains(".workers.dev") && (e.is_timeout() || e.is_connect()) {
        "（提示：*.workers.dev 在国内直连常超时，请开启系统代理或在 Cloudflare Workers 绑定自定义域名）"
    } else {
        ""
    };
    format!("无法连接空间站 ({base_url}): {detail}{hint}")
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
    #[serde(default = "default_true")]
    pub use_system_proxy: bool,
}

fn default_true() -> bool {
    true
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
                    return (peer_id, cached.pair_code.clone(), cached.endpoints.clone());
                }
            }
        }
    }

    let mut endpoints: Vec<WaystationEndpointInput> = Vec::new();
    let mut pair_code = String::new();

    // 1) 并发采集 rd-p2p（复用后台自动优选最快 STUN）、rd-iroh、EasyTier 状态（总耗时减半！）
    let best_stun = rd_transport::stun::active_stun_servers().into_iter().next();
    let (p2p_opt, iroh_opt, et_res) = tokio::join!(
        async {
            tokio::time::timeout(
                Duration::from_secs(3),
                lab_p2p_host_open(best_stun, app.clone()),
            )
            .await
            .ok()
            .and_then(Result::ok)
        },
        async {
            tokio::time::timeout(Duration::from_secs(4), lab_iroh_host_open(app.clone()))
                .await
                .ok()
                .and_then(Result::ok)
        },
        easytier_detect_status(),
    );

    // 2) 本机 LAN 直连 + 公网 IPv6 直连（国内宽带/5G >80% 有公网 IPv6，免打洞 0ms 跨城直连！）+ 统一读取活跃配对码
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
            let mut lan_candidates: Vec<String> = Vec::new();
            let mut ipv6_candidates: Vec<String> = Vec::new();
            for a in addrs {
                if a.starts_with("127.")
                    || a.starts_with("[::1]")
                    || a.starts_with("169.254.")
                    || a.starts_with("198.18.")
                    || a.starts_with("198.19.")
                {
                    continue;
                }
                let lower = a.to_ascii_lowercase();
                if lower.starts_with("[2") || lower.starts_with("[3") {
                    ipv6_candidates.push(a);
                } else if !lower.starts_with("[fe80:")
                    && !lower.starts_with("[fc")
                    && !lower.starts_with("[fd")
                {
                    lan_candidates.push(a);
                }
            }
            lan_candidates.truncate(4);
            ipv6_candidates.truncate(1);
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
            for addr in ipv6_candidates {
                let mut meta = HashMap::new();
                meta.insert("addr".into(), addr.clone());
                endpoints.push(WaystationEndpointInput {
                    scheme: "ipv6".into(),
                    label: "公网 IPv6 直连".into(),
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
                preferred_code9: if digits.len() == 9 {
                    Some(digits)
                } else {
                    None
                },
                meta,
            });
        }
    }

    // 5) EasyTier 虚拟组网（已随步骤 1 并发拉取）
    if let Ok(et) = et_res {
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
    let client = http_client_for(&base_url, req.use_system_proxy)?;
    let mut rb = client
        .post(&url)
        .header("Content-Type", "application/json")
        .body(payload.to_string());
    if let Some(tok) = req
        .token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        rb = rb.header("X-Waystation-Token", tok);
    }

    let resp = rb
        .send()
        .await
        .map_err(|e| format_http_err(&base_url, &e))?;
    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("读取空间站响应失败: {e}"))?;

    if !status.is_success() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(err) = v.get("error").and_then(|e| e.as_str()) {
                return Err(format!("空间站拒绝请求 ({}): {err}", status.as_u16()));
            }
        }
        return Err(format!("空间站返回异常状态 {}", status.as_u16()));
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
        serde_json::from_str(&text).map_err(|e| format!("解析空间站数据失败: {e}"))?;

    #[cfg(any(windows, target_os = "macos"))]
    {
        let agent_state = app
            .try_state::<std::sync::Arc<rd_agent::AgentState>>()
            .map(|s| std::sync::Arc::clone(s.inner()));
        rd_agent::webrtc_host::sync_waystation_binding(
            rd_agent::webrtc_host::WaystationSignalConfig {
                server_base_url: base_url.clone(),
                room_id: parsed.room_id.clone(),
                peer_id: parsed.self_peer_id.clone(),
                room_secret: req.room_secret.clone().unwrap_or_default(),
                waystation_token: req.token.clone(),
                use_system_proxy: req.use_system_proxy,
            },
            agent_state,
        );
    }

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
    use_system_proxy: Option<bool>,
    app: AppHandle,
    state: State<'_, ConnManager>,
) -> Result<(), String> {
    let base_url = normalize_server_base_url(&server_host, server_port)?;
    let peer_id = stable_peer_id(&app, &state);
    let url = format!(
        "{base_url}/api/rooms/{}/leave",
        url_encode_segment(room_id.trim())
    );
    let client = http_client_for(&base_url, use_system_proxy.unwrap_or(true))?;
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
    #[cfg(any(windows, target_os = "macos"))]
    rd_agent::webrtc_host::clear_waystation_binding();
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
    use_system_proxy: Option<bool>,
) -> Result<WaystationCodeEntryDto, String> {
    let digits: String = code9.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() != 9 {
        return Err("请输入完整的 9 位数字短码".into());
    }
    let base_url = normalize_server_base_url(&server_host, server_port)?;
    let url = format!("{base_url}/api/codes/{digits}");
    let client = http_client_for(&base_url, use_system_proxy.unwrap_or(true))?;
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
        .map_err(|e| format_http_err(&base_url, &e))?;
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
pub(super) struct ProbeVerdict {
    /// 1 = 实测可达（按 RTT 升序）；2 = WAN 自协商（Iroh/P2P）；3 = 实测不可达（沉底）
    pub(super) tier: u8,
    pub(super) rtt_ms: Option<f64>,
}

pub(super) async fn probe_endpoint_real(
    ep: WaystationPublishedEndpoint,
    identity: std::sync::Arc<rd_transport::Identity>,
) -> ProbeVerdict {
    match ep.scheme.as_str() {
        "lan" | "ipv6" | "easytier" => {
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

/// 后台热升级冷却记录（每设备 30 秒冷却，防止两条相近路径乒乓反复切换）。
static UPGRADE_COOLDOWN: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
const UPGRADE_COOLDOWN_SECS: u64 = 30;
const STAGGER_WAN_DELAY_MS: u64 = 250;

fn upgrade_cooldown() -> &'static Mutex<HashMap<String, Instant>> {
    UPGRADE_COOLDOWN.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 统一单通道连接执行器（供 Phase 1 错峰赛马与 Phase 2 后台先建后断热升级共用）。
async fn connect_single_endpoint(
    ep: &WaystationPublishedEndpoint,
    nickname: &str,
    pair_code: Option<String>,
    app: AppHandle,
) -> Result<(Option<DeviceDto>, String), String> {
    use tauri::Manager as _;
    let state = app.state::<ConnManager>();
    match ep.scheme.as_str() {
        "lan" | "ipv6" => {
            let res = lab_connect_direct_or_mesh(
                ep.target.clone(),
                None,
                pair_code,
                Some(nickname.to_string()),
                app.clone(),
                state,
            )
            .await;
            match res {
                Ok(out) if out.ok => Ok((out.device, out.detail)),
                Ok(out) => Err(out.detail),
                Err(e) => Err(e),
            }
        }
        "easytier" => {
            let first = lab_connect_direct_or_mesh(
                ep.target.clone(),
                None,
                pair_code.clone(),
                Some(nickname.to_string()),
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
                                    pair_code,
                                    Some(nickname.to_string()),
                                    app.clone(),
                                    state,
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
            let res =
                lab_iroh_connect_ticket(ep.target.clone(), pair_code, app.clone(), state).await;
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
                    pair_code,
                    Some(nickname.to_string()),
                    app.clone(),
                    state,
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
            let res =
                lab_p2p_connect_token(ep.target.clone(), pair_code, None, app.clone(), state).await;
            match res {
                Ok(out) if out.ok => Ok((out.device, out.detail)),
                Ok(out) => Err(out.detail),
                Err(e) => Err(e),
            }
        }
        other => Err(format!("暂不支持的通道类型: {other}")),
    }
}

/// Phase 2：首帧出画面后，后台静默测速并在满足迟滞阈值时执行先建后断（Make-Before-Break）热升级。
fn spawn_background_hot_upgrade(
    app: AppHandle,
    device_id: String,
    nickname: String,
    pair_code: Option<String>,
    current_scheme: String,
    current_label: String,
    other_candidates: Vec<WaystationPublishedEndpoint>,
) {
    if other_candidates.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        use tauri::{Emitter as _, Manager as _};

        // 先让首帧流畅渲染 settle_ms（默认 1200ms，由 Plan 驱动），避免抢占首帧带宽/CPU
        let sched = super::plan_shadow::ActivePlanSchedule::resolve();
        tokio::time::sleep(Duration::from_millis(sched.upgrade_settle_ms)).await;

        let (current_rtt_ms, identity) = {
            let mgr = app.state::<ConnManager>();
            let active = mgr
                .list_active_devices()
                .into_iter()
                .find(|(id, _)| id == &device_id)
                .map(|(_, c)| c);
            let Some(conn) = active else {
                return;
            };
            let rtt = conn.conn_rtt_ms().max(1) as f64;
            (rtt, std::sync::Arc::clone(mgr.identity()))
        };

        // 冷却期检查（默认 30 秒，由 Plan 驱动）
        if let Ok(guard) = upgrade_cooldown().lock() {
            if let Some(last) = guard.get(&device_id) {
                if last.elapsed() < Duration::from_secs(sched.upgrade_cooldown_secs) {
                    return;
                }
            }
        }

        // 并发对剩余候选通道执行真实轻量测速
        let mut join_set = tokio::task::JoinSet::new();
        for ep in other_candidates {
            let id_clone = std::sync::Arc::clone(&identity);
            join_set.spawn(async move {
                let verdict = probe_endpoint_real(ep.clone(), id_clone).await;
                (ep, verdict)
            });
        }

        let mut best: Option<(WaystationPublishedEndpoint, f64)> = None;
        while let Some(Ok((ep, verdict))) = join_set.join_next().await {
            if verdict.tier != 1 {
                continue;
            }
            let Some(cand_rtt) = verdict.rtt_ms else {
                continue;
            };
            // 迟滞防抖规则：
            // 1) 显著更低延迟（低 >= 15ms 且快 >= 25%）；或
            // 2) 中继(relay)升级为直连(lan/easytier)且延迟不劣于当前 +5ms
            let significantly_faster = (current_rtt_ms - cand_rtt) >= sched.min_rtt_gain_ms
                && cand_rtt <= current_rtt_ms * 0.75;
            let relay_to_direct = current_scheme == "relay"
                && matches!(ep.scheme.as_str(), "lan" | "easytier")
                && cand_rtt <= current_rtt_ms + 5.0;

            if significantly_faster || relay_to_direct {
                let is_better = match &best {
                    None => true,
                    Some((_, prev_rtt)) => cand_rtt < *prev_rtt,
                };
                if is_better {
                    best = Some((ep, cand_rtt));
                }
            }
        }

        let Some((target_ep, target_rtt)) = best else {
            return;
        };

        // 再次确认设备仍在线
        let still_active = {
            let mgr = app.state::<ConnManager>();
            mgr.list_active_devices()
                .into_iter()
                .any(|(id, _)| id == device_id)
        };
        if !still_active {
            return;
        }

        tracing::info!(
            device = %device_id,
            from = %current_label,
            to = %target_ep.label,
            from_rtt_ms = current_rtt_ms,
            to_rtt_ms = target_rtt,
            "[WAYSTATION] 后台测速发现更优路径，启动 Make-Before-Break 热升级"
        );

        if let Ok((Some(_), _)) =
            connect_single_endpoint(&target_ep, &nickname, pair_code, app.clone()).await
        {
            if let Ok(mut guard) = upgrade_cooldown().lock() {
                guard.insert(device_id.clone(), Instant::now());
            }
            let _ = app.emit(
                "waystation-route-upgraded",
                serde_json::json!({
                    "deviceId": device_id,
                    "fromLabel": current_label,
                    "toLabel": target_ep.label,
                    "fromRttMs": (current_rtt_ms * 10.0).round() / 10.0,
                    "toRttMs": (target_rtt * 10.0).round() / 10.0,
                }),
            );
            let _ = app.emit(
                "plan.upgrade.succeeded",
                serde_json::json!({
                    "mode": sched.mode,
                    "plan": sched.plan_name,
                    "deviceId": device_id,
                    "from": current_scheme,
                    "to": target_ep.scheme,
                    "toPath": super::plan_shadow::scheme_to_plan_path(&target_ep.scheme),
                    "fromRttMs": (current_rtt_ms * 10.0).round() / 10.0,
                    "toRttMs": (target_rtt * 10.0).round() / 10.0,
                }),
            );
        }
    });
}

/// 双击成员极速连接（错峰赛马首连 + 后台无感热升级）：
/// - 手动指定 9 位短码/通道：直接走指定通道并锁定，不后台切换；
/// - 自动模式：0ms 立即起跑 LAN/EasyTier 直连，250ms 错峰并发起跑 Iroh/Relay/P2P，
///   谁先连通立刻出画面；出画面后后台静默测速，发现显著更低延迟路径自动先建后断热升级。
#[tauri::command]
pub async fn waystation_auto_connect(
    req: WaystationConnectReqDto,
    app: AppHandle,
    _state: State<'_, ConnManager>,
) -> Result<WaystationConnectOutcomeDto, String> {
    if req.endpoints.is_empty() {
        return Err("对方尚未上报可用连接方式（可能仅作为纯控制端在线）".into());
    }

    let pair_code = req
        .pair_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let is_manual_lock = req.forced_code9.is_some() || req.forced_scheme.is_some();

    // 模式 A：手动指定 9 位短码或特定通道 → 严格按指定通道连接，不做后台自动切换
    if is_manual_lock {
        let mut ordered = req.endpoints;
        ordered.sort_by_key(|ep| {
            let matched = req
                .forced_code9
                .as_deref()
                .map(|c| c.replace(' ', "") == ep.short_code9)
                .unwrap_or(false)
                || req
                    .forced_scheme
                    .as_deref()
                    .map(|s| s.eq_ignore_ascii_case(&ep.scheme))
                    .unwrap_or(false);
            if matched { 0u8 } else { 1u8 }
        });

        let mut attempts: Vec<WaystationAttemptDto> = Vec::new();
        for ep in ordered {
            let started = Instant::now();
            match connect_single_endpoint(&ep, &req.nickname, pair_code.clone(), app.clone()).await
            {
                Ok((device, detail)) => {
                    let ms = (started.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
                    attempts.push(WaystationAttemptDto {
                        scheme: ep.scheme.clone(),
                        label: ep.label.clone(),
                        short_code9: ep.short_code9.clone(),
                        probe_rtt_ms: Some(ms),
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
                        probe_rtt_ms: None,
                        ok: false,
                        detail: err,
                    });
                }
            }
        }
        return Ok(WaystationConnectOutcomeDto {
            ok: false,
            device: None,
            winning_scheme: None,
            winning_label: None,
            detail: "指定通道连接失败，请检查对方是否在线或改用自动极速连接".into(),
            attempts,
        });
    }

    // 模式 B：自动极速连接（默认由 Switchboard v0.2 presets/auto.toml 驱动；开启 RD_LEGACY_CONNECT=1 或 UI 开关即瞬时回退 Legacy）
    let active_sched = super::plan_shadow::ActivePlanSchedule::resolve();
    let all_endpoints = req.endpoints;
    let has_direct_wave = all_endpoints
        .iter()
        .any(|ep| matches!(ep.scheme.as_str(), "lan" | "ipv6" | "easytier"));

    let mut race_set = tokio::task::JoinSet::new();
    for (idx, ep) in all_endpoints.iter().cloned().enumerate() {
        let is_direct = matches!(ep.scheme.as_str(), "lan" | "ipv6" | "easytier");
        let delay_ms = if is_direct || !has_direct_wave {
            0
        } else {
            active_sched.stagger_wan_delay_ms
        };
        let nick = req.nickname.clone();
        let code = pair_code.clone();
        let app_c = app.clone();
        race_set.spawn(async move {
            if delay_ms > 0 {
                tokio::time::sleep(Duration::from_millis(delay_ms)).await;
            }
            let started = Instant::now();
            let res = connect_single_endpoint(&ep, &nick, code, app_c).await;
            let elapsed_ms = (started.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
            (idx, ep, elapsed_ms, res)
        });
    }

    let mut attempts: Vec<WaystationAttemptDto> = Vec::new();
    while let Some(joined) = race_set.join_next().await {
        let Ok((win_idx, ep, elapsed_ms, res)) = joined else {
            continue;
        };
        match res {
            Ok((device, detail)) => {
                // 首个连上即立刻胜出，取消其余赛马任务，0 等待出画面
                race_set.abort_all();
                attempts.push(WaystationAttemptDto {
                    scheme: ep.scheme.clone(),
                    label: ep.label.clone(),
                    short_code9: ep.short_code9.clone(),
                    probe_rtt_ms: Some(elapsed_ms),
                    ok: true,
                    detail: detail.clone(),
                });

                // 发出 Switchboard v0.2 `plan.won` 遥测事件（供控制中心状态与诊断消费）
                {
                    use tauri::Emitter as _;
                    let _ = app.emit(
                        "plan.won",
                        serde_json::json!({
                            "mode": active_sched.mode,
                            "plan": active_sched.plan_name,
                            "path": super::plan_shadow::scheme_to_plan_path(&ep.scheme),
                            "scheme": ep.scheme,
                            "label": ep.label,
                            "connectMs": elapsed_ms,
                        }),
                    );
                }

                // 启动后台静默测速 + Make-Before-Break 自动热升级
                if let Some(ref dev) = device {
                    if super::plan_shadow::is_shadow_enabled() {
                        use tauri::Manager as _;
                        let log_dir = app
                            .path()
                            .app_data_dir()
                            .unwrap_or_else(|_| std::env::temp_dir())
                            .join("logs");
                        let id_arc = std::sync::Arc::clone(app.state::<ConnManager>().identity());
                        super::plan_shadow::spawn_shadow_probe(
                            log_dir,
                            req.nickname.clone(),
                            ep.scheme.clone(),
                            elapsed_ms,
                            all_endpoints.clone(),
                            id_arc,
                            super::plan_shadow::ShadowMode::ProbeOnly,
                        );
                    }
                    let others: Vec<WaystationPublishedEndpoint> = all_endpoints
                        .into_iter()
                        .enumerate()
                        .filter(|(i, _)| *i != win_idx)
                        .map(|(_, e)| e)
                        .collect();
                    spawn_background_hot_upgrade(
                        app.clone(),
                        dev.id.clone(),
                        req.nickname.clone(),
                        pair_code.clone(),
                        ep.scheme.clone(),
                        ep.label.clone(),
                        others,
                    );
                }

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
                    probe_rtt_ms: None,
                    ok: false,
                    detail: err,
                });
            }
        }
    }

    let fail_summary = if attempts.is_empty() {
        "对方未上报任何可用通道".to_string()
    } else {
        attempts
            .iter()
            .map(|a| format!("{}（{}）", a.label, a.detail))
            .collect::<Vec<_>>()
            .join("；")
    };
    Ok(WaystationConnectOutcomeDto {
        ok: false,
        device: None,
        winning_scheme: None,
        winning_label: None,
        detail: format!(
            "已并发尝试全部 {} 条可用通道均失败：{fail_summary}",
            attempts.len()
        ),
        attempts,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WaystationDeployResultDto {
    pub ok: bool,
    pub deployed_url: Option<String>,
    pub need_login: bool,
    pub worker_dir: String,
    pub log: String,
    pub summary: String,
}

fn locate_worker_dir(custom_dir: Option<&str>) -> Option<std::path::PathBuf> {
    if let Some(dir) = custom_dir.map(str::trim).filter(|s| !s.is_empty()) {
        let p = std::path::PathBuf::from(dir);
        if p.join("wrangler.jsonc").exists() || p.join("wrangler.toml").exists() {
            return Some(p);
        }
    }
    let mut seeds: Vec<std::path::PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        seeds.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            seeds.push(parent.to_path_buf());
        }
    }
    for seed in seeds {
        let mut cur = Some(seed.as_path());
        while let Some(dir) = cur {
            let candidate = dir.join("workers").join("rd-waystation");
            if candidate.join("wrangler.jsonc").exists() {
                return Some(candidate);
            }
            cur = dir.parent();
        }
    }
    None
}

fn extract_workers_url(log: &str) -> Option<String> {
    for token in log.split_whitespace() {
        let cleaned = token
            .trim_matches(|c: char| matches!(c, '"' | '\'' | '(' | ')' | '[' | ']' | ',' | ';'));
        if cleaned.starts_with("https://") && cleaned.contains(".workers.dev") {
            return Some(cleaned.trim_end_matches('/').to_string());
        }
    }
    None
}

/// 一键在本地自动执行 Cloudflare Workers 部署（或登录）并捕获完整日志与部署链接。
#[tauri::command]
pub async fn waystation_deploy_cf(
    action: Option<String>,
    worker_dir: Option<String>,
    use_system_proxy: Option<bool>,
) -> Result<WaystationDeployResultDto, String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (action, worker_dir, use_system_proxy);
        return Err(
            "移动端不支持本地运行 Wrangler 自动部署，请在电脑端执行或使用手动部署命令".into(),
        );
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let Some(dir) = locate_worker_dir(worker_dir.as_deref()) else {
            return Err(
                "未找到 workers/rd-waystation 目录，请确认源码目录存在或在弹窗中指定路径".into(),
            );
        };
        let dir_str = dir.to_string_lossy().to_string();
        let mode = action.unwrap_or_else(|| "deploy".into());
        let proxy_on = use_system_proxy.unwrap_or(true);

        #[cfg(windows)]
        let detected_proxy = if proxy_on {
            detect_windows_system_proxy()
        } else {
            None
        };
        #[cfg(not(windows))]
        let detected_proxy: Option<String> = {
            let _ = proxy_on;
            None
        };

        let run_step = |cmd_str: &str| {
            let dir_c = dir.clone();
            let proxy_c = detected_proxy.clone();
            let cmd_owned = cmd_str.to_string();
            async move {
                tokio::task::spawn_blocking(move || {
                    #[cfg(windows)]
                    let mut cmd = {
                        let mut c = std::process::Command::new("cmd");
                        c.args(["/C", &cmd_owned]);
                        c
                    };
                    #[cfg(not(windows))]
                    let mut cmd = {
                        let mut c = std::process::Command::new("sh");
                        c.args(["-c", &cmd_owned]);
                        c
                    };
                    cmd.current_dir(&dir_c);
                    if let Some(p) = proxy_c {
                        cmd.env("HTTPS_PROXY", &p);
                        cmd.env("HTTP_PROXY", &p);
                        cmd.env("https_proxy", &p);
                        cmd.env("http_proxy", &p);
                    }
                    let out = cmd
                        .output()
                        .map_err(|e| format!("无法启动本地终端命令 `{cmd_owned}`: {e}"))?;
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    let combined = format!(
                        "$ {cmd_owned}\n{}{}",
                        stdout,
                        if stderr.is_empty() {
                            String::new()
                        } else {
                            format!("\n{stderr}")
                        }
                    );
                    Ok::<(bool, String), String>((out.status.success(), combined))
                })
                .await
                .map_err(|e| format!("部署任务异常中断: {e}"))?
            }
        };

        let mut full_log = String::new();
        if let Some(ref p) = detected_proxy {
            full_log.push_str(&format!("[自动代理] 已继承 Windows 系统代理: {p}\n"));
        }
        full_log.push_str(&format!("[工作目录] {dir_str}\n"));

        if !dir.join("node_modules").exists() {
            let (ok, out) = run_step("npm install").await?;
            full_log.push_str(&out);
            full_log.push('\n');
            if !ok {
                return Ok(WaystationDeployResultDto {
                    ok: false,
                    deployed_url: None,
                    need_login: false,
                    worker_dir: dir_str,
                    log: full_log,
                    summary: "npm install 失败，请检查本机是否已安装 Node.js / npm".into(),
                });
            }
        }

        if mode.eq_ignore_ascii_case("login") {
            let (ok, out) = run_step("npx wrangler login").await?;
            full_log.push_str(&out);
            return Ok(WaystationDeployResultDto {
                ok,
                deployed_url: None,
                need_login: !ok,
                worker_dir: dir_str,
                log: full_log,
                summary: if ok {
                    "Cloudflare 登录完成，现在可以点击「一键自动部署」"
                } else {
                    "Cloudflare 登录未完成，请按浏览器提示授权后重试"
                }
                .into(),
            });
        }

        let (ok, out) = run_step("npx wrangler deploy").await?;
        full_log.push_str(&out);
        let deployed_url = extract_workers_url(&full_log);
        let lower = full_log.to_lowercase();
        let need_login = !ok
            && (lower.contains("not authenticated")
                || lower.contains("wrangler login")
                || lower.contains("api token")
                || lower.contains("logged in"));

        let summary = if ok {
            if let Some(ref u) = deployed_url {
                format!("部署成功！已自动识别地址：{u}")
            } else {
                "部署命令执行成功，请在日志中查看你的 Workers 域名".into()
            }
        } else if need_login {
            "尚未登录 Cloudflare 账号，请先点击「登录 Cloudflare」完成授权".into()
        } else {
            "部署失败，请查看下方日志排查原因".into()
        };

        Ok(WaystationDeployResultDto {
            ok,
            deployed_url,
            need_login,
            worker_dir: dir_str,
            log: full_log,
            summary,
        })
    }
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

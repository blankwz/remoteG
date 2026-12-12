//! WebRTC 宿主机桥接服务：连接 `workers/rd-waystation` 信令信箱与 `rd-webrtc` 纯 Rust 对等引擎。
//!
//! 让控制端浏览器 PWA（`apps/rd-web`）无需安装桌面客户端，通过空间站 9 位短码即可：
//! - 完成 SDP Offer/Answer 协商与 Trickle ICE 交换；
//! - 从宿主主显示器 60fps H.264 捕获并经 `rd-media` DataChannel 推流 25B 头视频帧；
//! - 在 `rd-ctrl` DataChannel 上处理鼠标、滚轮、键盘（PS/2 映射）、输入法文本、剪贴板读写与分片文件拖拽接收；
//! - 与现有原生 QUIC 主链路彻底隔离，关闭 WebRTC 或不入房时零开销、零影响。

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::Write as _;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use anyhow::Context as _;
use base64::Engine as _;
use rd_encode::{EncoderConfig, PixelFormat};
use rd_webrtc::host::{HostCallbacks, WebRtcHostPeer};
use serde::Deserialize;
use tokio_util::sync::CancellationToken;

#[cfg(windows)]
use rd_capture_win as sys_capture;
#[cfg(not(windows))]
use rd_mac::capture as sys_capture;

const MAX_WEBRTC_SESSIONS: usize = 2;
const SIGNAL_POLL_INTERVAL: Duration = Duration::from_secs(1);
const MAX_DROP_FILE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_ACTIVE_DROPS: usize = 8;

/// 空间站信令绑定配置（来自 `waystation_sync` 成功后同步下发）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WaystationSignalConfig {
    pub server_base_url: String,
    pub room_id: String,
    pub peer_id: String,
    pub room_secret: String,
    pub waystation_token: Option<String>,
    pub use_system_proxy: bool,
}

struct ActiveBinding {
    cfg: WaystationSignalConfig,
    cancel: CancellationToken,
    sessions: Arc<Mutex<HashMap<String, Arc<WebHostSession>>>>,
}

fn binding_slot() -> &'static Mutex<Option<ActiveBinding>> {
    static SLOT: OnceLock<Mutex<Option<ActiveBinding>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

struct ActiveDropFile {
    file: File,
    expected_seq: u32,
    written_bytes: u64,
}

struct WebHostSession {
    cancel: CancellationToken,
    peer: WebRtcHostPeer,
    media_started: AtomicBool,
    force_idr: AtomicBool,
    origin_x: AtomicI32,
    origin_y: AtomicI32,
    injector: Mutex<crate::input_handler::Injector>,
    drops: Mutex<HashMap<u32, ActiveDropFile>>,
    agent_state: Option<Arc<crate::session::AgentState>>,
}

impl WebHostSession {
    fn is_paused(&self) -> bool {
        self.agent_state
            .as_ref()
            .is_some_and(|st| st.paused.load(Ordering::SeqCst))
    }

    fn release_inputs(&self) {
        if let Ok(mut inj) = self.injector.lock() {
            inj.release_all();
        }
    }
}

/// 绑定或更新当前宿主机轮询的空间站房间；配置未变时复用现有轮询与活动会话。
pub fn sync_waystation_binding(
    cfg: WaystationSignalConfig,
    agent_state: Option<Arc<crate::session::AgentState>>,
) {
    if cfg.server_base_url.trim().is_empty()
        || cfg.room_id.trim().is_empty()
        || cfg.peer_id.trim().is_empty()
    {
        return;
    }

    let (old_to_close, cancel, sessions) = {
        let mut slot = binding_slot().lock().expect("webrtc_host slot 锁中毒");
        if let Some(existing) = slot.as_ref() {
            if existing.cfg == cfg {
                return;
            }
        }
        let prev = slot.take();
        let cancel = CancellationToken::new();
        let sessions = Arc::new(Mutex::new(HashMap::new()));
        *slot = Some(ActiveBinding {
            cfg: cfg.clone(),
            cancel: cancel.clone(),
            sessions: Arc::clone(&sessions),
        });
        (prev, cancel, sessions)
    };

    tokio::spawn(async move {
        if let Some(prev) = old_to_close {
            shutdown_binding(prev).await;
        }
        run_signal_poller(cfg, cancel, sessions, agent_state).await;
    });
}

/// 离开空间站房间或关闭宿主 WebRTC 监听时立即停止轮询并清理活动会话。
pub fn clear_waystation_binding() {
    let prev = binding_slot()
        .lock()
        .expect("webrtc_host slot 锁中毒")
        .take();
    if let Some(binding) = prev {
        tokio::spawn(shutdown_binding(binding));
    }
}

async fn shutdown_binding(binding: ActiveBinding) {
    binding.cancel.cancel();
    let drained: Vec<Arc<WebHostSession>> = {
        let mut guard = binding.sessions.lock().expect("sessions 锁中毒");
        guard.drain().map(|(_, s)| s).collect()
    };
    for sess in drained {
        sess.cancel.cancel();
        sess.release_inputs();
        sess.peer.close().await;
    }
}

#[derive(Deserialize)]
struct PollSignalsResp {
    #[serde(default)]
    ok: bool,
    #[serde(default)]
    signals: Vec<WireSignal>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireSignal {
    seq: i64,
    from_peer: String,
    kind: String,
    payload: String,
}

fn build_http_client(use_system_proxy: bool) -> anyhow::Result<reqwest::Client> {
    let mut builder = reqwest::Client::builder().timeout(Duration::from_secs(10));
    if !use_system_proxy {
        builder = builder.no_proxy();
    }
    builder.build().context("构造空间站 WebRTC 信令 HTTP 客户端失败")
}

async fn post_signal(
    client: &reqwest::Client,
    cfg: &WaystationSignalConfig,
    to_peer: &str,
    kind: &str,
    payload: &str,
) {
    let base = cfg.server_base_url.trim_end_matches('/');
    let url = format!("{base}/api/rooms/{}/signal", encode_uri_component(&cfg.room_id));
    let body = serde_json::json!({
        "fromPeer": cfg.peer_id,
        "toPeer": to_peer,
        "kind": kind,
        "payload": payload,
        "roomSecret": cfg.room_secret,
    });
    let mut rb = client
        .post(&url)
        .header("Content-Type", "application/json")
        .body(body.to_string());
    if let Some(tok) = cfg.waystation_token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rb = rb.header("X-Waystation-Token", tok);
    }
    if !cfg.room_secret.is_empty() {
        rb = rb.header("X-Room-Secret", &cfg.room_secret);
    }
    if let Err(err) = rb.send().await {
        tracing::debug!(kind, to_peer, "投递 WebRTC 信令失败: {err}");
    }
}

async fn run_signal_poller(
    cfg: WaystationSignalConfig,
    cancel: CancellationToken,
    sessions: Arc<Mutex<HashMap<String, Arc<WebHostSession>>>>,
    agent_state: Option<Arc<crate::session::AgentState>>,
) {
    let client = match build_http_client(cfg.use_system_proxy) {
        Ok(c) => c,
        Err(err) => {
            tracing::warn!("无法启动空间站 WebRTC 信令轮询: {err:#}");
            return;
        }
    };
    let mut since_seq: i64 = 0;
    let mut ticker = tokio::time::interval(SIGNAL_POLL_INTERVAL);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = ticker.tick() => {}
        }

        let base = cfg.server_base_url.trim_end_matches('/');
        let mut url = format!(
            "{base}/api/rooms/{}/signal?to={}&since={since_seq}",
            encode_uri_component(&cfg.room_id),
            encode_uri_component(&cfg.peer_id),
        );
        if !cfg.room_secret.is_empty() {
            url.push_str("&roomSecret=");
            url.push_str(&encode_uri_component(&cfg.room_secret));
        }

        let mut rb = client.get(&url);
        if let Some(tok) = cfg.waystation_token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            rb = rb.header("X-Waystation-Token", tok);
        }
        if !cfg.room_secret.is_empty() {
            rb = rb.header("X-Room-Secret", &cfg.room_secret);
        }

        let Ok(resp) = rb.send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(text) = resp.text().await else {
            continue;
        };
        let Ok(parsed) = serde_json::from_str::<PollSignalsResp>(&text) else {
            continue;
        };
        if !parsed.ok {
            continue;
        }

        for sig in parsed.signals {
            since_seq = since_seq.max(sig.seq);
            match sig.kind.as_str() {
                "offer" => {
                    let is_paused = agent_state
                        .as_ref()
                        .is_some_and(|st| st.paused.load(Ordering::SeqCst));
                    if is_paused {
                        continue;
                    }
                    handle_offer_signal(
                        &client,
                        &cfg,
                        &cancel,
                        &sessions,
                        &sig.from_peer,
                        &sig.payload,
                        agent_state.clone(),
                    )
                    .await;
                }
                "ice" => {
                    let existing = sessions
                        .lock()
                        .expect("sessions 锁中毒")
                        .get(&sig.from_peer)
                        .cloned();
                    if let Some(sess) = existing {
                        if let Err(err) = sess.peer.add_ice_candidate(&sig.payload).await {
                            tracing::debug!(peer = %sig.from_peer, "注入 WebRTC ICE 失败: {err:#}");
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

async fn handle_offer_signal(
    client: &reqwest::Client,
    cfg: &WaystationSignalConfig,
    parent_cancel: &CancellationToken,
    sessions: &Arc<Mutex<HashMap<String, Arc<WebHostSession>>>>,
    from_peer: &str,
    offer_sdp: &str,
    agent_state: Option<Arc<crate::session::AgentState>>,
) {
    let stun_urls = vec![
        "stun:stun.cloudflare.com:3478".to_string(),
        "stun:stun.miwifi.com:3478".to_string(),
    ];

    let sess_cancel = parent_cancel.child_token();
    let rt = tokio::runtime::Handle::current();

    // 使用惰性容器让回调捕获同一个 Arc<WebHostSession>
    let sess_holder: Arc<Mutex<Option<Arc<WebHostSession>>>> = Arc::new(Mutex::new(None));

    let ice_client = client.clone();
    let ice_cfg = cfg.clone();
    let ice_to = from_peer.to_string();
    let ice_rt = rt.clone();

    let ctrl_holder = Arc::clone(&sess_holder);
    let ctrl_rt = rt.clone();

    let media_holder = Arc::clone(&sess_holder);
    let close_holder = Arc::clone(&sess_holder);
    let close_sessions = Arc::clone(sessions);
    let close_peer_id = from_peer.to_string();

    let accepted = WebRtcHostPeer::accept_offer(
        offer_sdp,
        &stun_urls,
        HostCallbacks {
            on_ice_candidate: Arc::new(move |json| {
                let c = ice_client.clone();
                let cfg = ice_cfg.clone();
                let to = ice_to.clone();
                ice_rt.spawn(async move {
                    post_signal(&c, &cfg, &to, "ice", &json).await;
                });
            }),
            on_control_message: Arc::new(move |payload| {
                let sess = ctrl_holder.lock().expect("holder 锁中毒").clone();
                if let Some(sess) = sess {
                    handle_web_control_payload(&ctrl_rt, &sess, &payload);
                }
            }),
            on_media_open: Arc::new(move || {
                let sess = media_holder.lock().expect("holder 锁中毒").clone();
                if let Some(sess) = sess {
                    if !sess.media_started.swap(true, Ordering::SeqCst) {
                        spawn_desktop_stream(sess);
                    }
                }
            }),
            on_closed: Arc::new(move || {
                let mut map = close_sessions.lock().expect("sessions 锁中毒");
                if let Some(curr) = map.get(&close_peer_id) {
                    if close_holder
                        .lock()
                        .expect("holder 锁中毒")
                        .as_ref()
                        .is_some_and(|s| Arc::ptr_eq(curr, s))
                    {
                        if let Some(removed) = map.remove(&close_peer_id) {
                            removed.cancel.cancel();
                            removed.release_inputs();
                        }
                    }
                }
            }),
        },
    )
    .await;

    let (peer, answer_sdp) = match accepted {
        Ok(res) => res,
        Err(err) => {
            tracing::warn!(from_peer, "接受浏览器 WebRTC Offer 失败: {err:#}");
            return;
        }
    };

    let sess = Arc::new(WebHostSession {
        cancel: sess_cancel,
        peer,
        media_started: AtomicBool::new(false),
        force_idr: AtomicBool::new(false),
        origin_x: AtomicI32::new(0),
        origin_y: AtomicI32::new(0),
        injector: Mutex::new(crate::input_handler::Injector::new()),
        drops: Mutex::new(HashMap::new()),
        agent_state,
    });
    *sess_holder.lock().expect("holder 锁中毒") = Some(Arc::clone(&sess));

    // 若 DataChannel 在回调赋 holder 前已率先打开，这里补触发一次推流
    if sess.peer.is_media_open() && !sess.media_started.swap(true, Ordering::SeqCst) {
        spawn_desktop_stream(Arc::clone(&sess));
    }
    let evicted = {
        let mut map = sessions.lock().expect("sessions 锁中毒");
        let mut removed = Vec::new();
        if let Some(old) = map.insert(from_peer.to_string(), Arc::clone(&sess)) {
            removed.push(old);
        }
        while map.len() > MAX_WEBRTC_SESSIONS {
            if let Some(drop_key) = map.keys().find(|k| k.as_str() != from_peer).cloned() {
                if let Some(old) = map.remove(&drop_key) {
                    removed.push(old);
                }
            } else {
                break;
            }
        }
        removed
    };
    for old in evicted {
        old.cancel.cancel();
        old.release_inputs();
        old.peer.close().await;
    }

    post_signal(client, cfg, from_peer, "answer", &answer_sdp).await;
    tracing::info!(from_peer, "已向浏览器投递 WebRTC SDP Answer");
}

fn spawn_desktop_stream(sess: Arc<WebHostSession>) {
    let rt = tokio::runtime::Handle::current();
    std::thread::Builder::new()
        .name("rd-webrtc-stream".to_string())
        .spawn(move || {
            let monitors = sys_capture::list_monitors();
            let Some(primary) = monitors
                .iter()
                .find(|m| m.primary)
                .or_else(|| monitors.first())
                .cloned()
            else {
                tracing::warn!("WebRTC 宿主机串流未找到可用显示器");
                return;
            };
            sess.origin_x.store(primary.x, Ordering::Relaxed);
            sess.origin_y.store(primary.y, Ordering::Relaxed);

            let (cap, rx) = match sys_capture::WindowCapture::start_monitor(
                primary.hmonitor,
                sys_capture::CaptureOptions { max_fps: 60 },
            ) {
                Ok(v) => v,
                Err(err) => {
                    tracing::warn!("WebRTC 桌面捕获启动失败: {err:#}");
                    return;
                }
            };

            let start = Instant::now();
            let mut enc: Option<(u32, u32, Box<dyn rd_encode::VideoEncoder>)> = None;
            let seq = AtomicU32::new(1);

            while !sess.cancel.is_cancelled() {
                let frame = match rx.recv_timeout(Duration::from_millis(200)) {
                    Ok(f) => f,
                    Err(crossbeam_channel::RecvTimeoutError::Timeout) => continue,
                    Err(crossbeam_channel::RecvTimeoutError::Disconnected) => break,
                };
                if frame.width == 0 || frame.height == 0 || sess.is_paused() {
                    continue;
                }

                let need_new = enc
                    .as_ref()
                    .is_none_or(|(w, h, _)| *w != frame.width || *h != frame.height);
                if need_new {
                    let cfg = EncoderConfig {
                        width: frame.width,
                        height: frame.height,
                        fps: 60,
                        bitrate_kbps: 6000,
                        prefer_hw: true,
                        pixel_format: PixelFormat::Yuv420,
                    };
                    match rd_encode::create_best(&cfg) {
                        Ok(new_enc) => {
                            enc = Some((frame.width, frame.height, new_enc));
                            sess.force_idr.store(true, Ordering::Relaxed);
                        }
                        Err(err) => {
                            tracing::warn!("WebRTC H.264 编码器初始化失败: {err:#}");
                            break;
                        }
                    }
                }

                let Some((_, _, ref mut encoder)) = enc else {
                    continue;
                };
                let pts_us = start.elapsed().as_micros() as u64;
                let raw = rd_encode::frame::RawFrame {
                    width: frame.width,
                    height: frame.height,
                    stride: frame.stride as i32,
                    pts_us,
                    data: frame.data,
                };
                let force_key = sess.force_idr.swap(false, Ordering::Relaxed);
                let Ok(Some(au)) = encoder.encode(&raw, force_key) else {
                    continue;
                };
                let frame_seq = seq.fetch_add(1, Ordering::Relaxed);
                if let Err(err) = rt.block_on(sess.peer.send_video_frame(
                    0,
                    frame_seq,
                    au.pts_us,
                    au.keyframe,
                    0,
                    &au.data,
                )) {
                    tracing::debug!("WebRTC 视频帧发送停止: {err:#}");
                    break;
                }
            }

            cap.stop();
        })
        .ok();
}

/// 解析浏览器发来的 `[0x46, 0x43, xferId u32 BE, seq u32 BE, eof u8, payload...]` 分片包。
pub fn parse_file_drop_packet(payload: &[u8]) -> Option<(u32, u32, bool, &[u8])> {
    if payload.len() < 11 || payload[0] != 0x46 || payload[1] != 0x43 {
        return None;
    }
    let xfer_id = u32::from_be_bytes([payload[2], payload[3], payload[4], payload[5]]);
    let seq = u32::from_be_bytes([payload[6], payload[7], payload[8], payload[9]]);
    let eof = payload[10] != 0;
    Some((xfer_id, seq, eof, &payload[11..]))
}

fn handle_web_control_payload(
    rt: &tokio::runtime::Handle,
    sess: &Arc<WebHostSession>,
    payload: &[u8],
) {
    if let Some((xfer_id, seq, eof, data)) = parse_file_drop_packet(payload) {
        handle_drop_chunk(sess, xfer_id, seq, eof, data);
        return;
    }
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(payload) else {
        return;
    };
    let Some(msg_type) = v.get("type").and_then(|s| s.as_str()) else {
        return;
    };

    match msg_type {
        "request_keyframe" => {
            sess.force_idr.store(true, Ordering::Relaxed);
        }
        "mouse_move" => {
            if sess.is_paused() {
                return;
            }
            let (Some(x), Some(y)) = (
                v.get("x").and_then(|n| n.as_i64()),
                v.get("y").and_then(|n| n.as_i64()),
            ) else {
                return;
            };
            let origin = (
                sess.origin_x.load(Ordering::Relaxed),
                sess.origin_y.load(Ordering::Relaxed),
            );
            if let Ok(mut inj) = sess.injector.lock() {
                let _ = inj.mouse_move_screen(origin, x as i32, y as i32);
            }
        }
        "mouse_button" => {
            if sess.is_paused() {
                return;
            }
            let (Some(x), Some(y), Some(btn), Some(down)) = (
                v.get("x").and_then(|n| n.as_i64()),
                v.get("y").and_then(|n| n.as_i64()),
                v.get("button").and_then(|n| n.as_u64()),
                v.get("down").and_then(|b| b.as_bool()),
            ) else {
                return;
            };
            let origin = (
                sess.origin_x.load(Ordering::Relaxed),
                sess.origin_y.load(Ordering::Relaxed),
            );
            if let Ok(mut inj) = sess.injector.lock() {
                let _ = inj.mouse_button_screen(origin, x as i32, y as i32, btn as u32, down);
            }
        }
        "mouse_wheel" => {
            if sess.is_paused() {
                return;
            }
            let (Some(x), Some(y)) = (
                v.get("x").and_then(|n| n.as_i64()),
                v.get("y").and_then(|n| n.as_i64()),
            ) else {
                return;
            };
            let dx = v.get("dx").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
            let dy = v.get("dy").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
            let origin = (
                sess.origin_x.load(Ordering::Relaxed),
                sess.origin_y.load(Ordering::Relaxed),
            );
            if let Ok(mut inj) = sess.injector.lock() {
                let _ = inj.wheel_screen(origin, x as i32, y as i32, dx, dy);
            }
        }
        "key_event" => {
            if sess.is_paused() {
                return;
            }
            let Some(down) = v.get("down").and_then(|b| b.as_bool()) else {
                return;
            };
            let code = v.get("code").and_then(|s| s.as_str()).unwrap_or("");
            if let Some((scancode, extended)) = dom_code_to_ps2(code) {
                if let Ok(mut inj) = sess.injector.lock() {
                    let _ = inj.key(scancode, extended, down);
                }
            }
        }
        "key_combo" => {
            if sess.is_paused() {
                return;
            }
            let Some(keys) = v.get("keys").and_then(|a| a.as_array()) else {
                return;
            };
            let mapped: Vec<(u32, bool)> = keys
                .iter()
                .filter_map(|k| k.as_str().and_then(dom_code_to_ps2))
                .collect();
            if let Ok(mut inj) = sess.injector.lock() {
                for &(sc, ext) in &mapped {
                    let _ = inj.key(sc, ext, true);
                }
                for &(sc, ext) in mapped.iter().rev() {
                    let _ = inj.key(sc, ext, false);
                }
            }
        }
        "text_commit" => {
            if sess.is_paused() {
                return;
            }
            if let Some(txt) = v.get("text").and_then(|s| s.as_str()) {
                if !txt.is_empty() && txt.len() <= 8192 {
                    if let Ok(mut inj) = sess.injector.lock() {
                        let _ = inj.text(txt);
                    }
                }
            }
        }
        "clipboard_write" => {
            if let Some(b64) = v.get("imageBase64").and_then(|s| s.as_str()) {
                if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                    if bytes.len() <= crate::clipboard::MAX_CLIPBOARD_IMAGE_BYTES {
                        std::thread::spawn(move || {
                            let _ = crate::clipboard::write_image_png(&bytes);
                        });
                    }
                }
                return;
            }
            if let Some(txt) = v.get("text").and_then(|s| s.as_str()) {
                let owned = txt.to_string();
                std::thread::spawn(move || {
                    let _ = crate::clipboard::write_text(&owned);
                });
            }
        }
        "clipboard_pull" => {
            let sess = Arc::clone(sess);
            rt.spawn(async move {
                let text = tokio::task::spawn_blocking(crate::clipboard::read_text)
                    .await
                    .ok()
                    .flatten()
                    .unwrap_or_default();
                let _ = sess
                    .peer
                    .send_control_json(&serde_json::json!({
                        "type": "clipboard_data",
                        "text": text,
                    }))
                    .await;
            });
        }
        "file_drop_offer" => {
            let Some(xfer_id) = v.get("xferId").and_then(|n| n.as_u64()).and_then(|n| u32::try_from(n).ok()) else {
                return;
            };
            let raw_name = v.get("name").and_then(|s| s.as_str()).unwrap_or("");
            let size = v.get("size").and_then(|n| n.as_u64()).unwrap_or(0);
            if size > MAX_DROP_FILE_BYTES {
                return;
            }
            let Some(safe_name) = crate::file_handler::sanitize_file_name(raw_name) else {
                return;
            };
            let Ok(dir) = crate::file_handler::receive_dir() else {
                return;
            };
            let target = crate::file_handler::dedupe_target(&dir, &safe_name);
            let Ok(file) = OpenOptions::new().create_new(true).write(true).open(&target) else {
                return;
            };
            let mut drops = sess.drops.lock().expect("drops 锁中毒");
            if drops.len() >= MAX_ACTIVE_DROPS {
                return;
            }
            drops.insert(
                xfer_id,
                ActiveDropFile {
                    file,
                    expected_seq: 0,
                    written_bytes: 0,
                },
            );
        }
        "file_drop_complete" => {
            if let Some(xfer_id) = v
                .get("xferId")
                .and_then(|n| n.as_u64())
                .and_then(|n| u32::try_from(n).ok())
            {
                let mut drops = sess.drops.lock().expect("drops 锁中毒");
                if let Some(mut f) = drops.remove(&xfer_id) {
                    let _ = f.file.flush();
                }
            }
        }
        _ => {}
    }
}

fn handle_drop_chunk(sess: &WebHostSession, xfer_id: u32, seq: u32, eof: bool, data: &[u8]) {
    let mut drops = sess.drops.lock().expect("drops 锁中毒");
    let Some(entry) = drops.get_mut(&xfer_id) else {
        return;
    };
    if seq != entry.expected_seq {
        drops.remove(&xfer_id);
        return;
    }
    let next_bytes = entry.written_bytes.saturating_add(data.len() as u64);
    if next_bytes > MAX_DROP_FILE_BYTES || entry.file.write_all(data).is_err() {
        drops.remove(&xfer_id);
        return;
    }
    entry.expected_seq += 1;
    entry.written_bytes = next_bytes;
    if eof {
        let _ = entry.file.flush();
        drops.remove(&xfer_id);
    }
}

/// 将浏览器 DOM `KeyboardEvent.code` 与组合键别名映射为 PS/2 Set 1 `(scancode, extended)`。
pub fn dom_code_to_ps2(code: &str) -> Option<(u32, bool)> {
    Some(match code {
        "Escape" => (0x01, false),
        "Digit1" | "1" => (0x02, false),
        "Digit2" | "2" => (0x03, false),
        "Digit3" | "3" => (0x04, false),
        "Digit4" | "4" => (0x05, false),
        "Digit5" | "5" => (0x06, false),
        "Digit6" | "6" => (0x07, false),
        "Digit7" | "7" => (0x08, false),
        "Digit8" | "8" => (0x09, false),
        "Digit9" | "9" => (0x0A, false),
        "Digit0" | "0" => (0x0B, false),
        "Minus" => (0x0C, false),
        "Equal" => (0x0D, false),
        "Backspace" => (0x0E, false),
        "Tab" => (0x0F, false),
        "KeyQ" | "q" | "Q" => (0x10, false),
        "KeyW" | "w" | "W" => (0x11, false),
        "KeyE" | "e" | "E" => (0x12, false),
        "KeyR" | "r" | "R" => (0x13, false),
        "KeyT" | "t" | "T" => (0x14, false),
        "KeyY" | "y" | "Y" => (0x15, false),
        "KeyU" | "u" | "U" => (0x16, false),
        "KeyI" | "i" | "I" => (0x17, false),
        "KeyO" | "o" | "O" => (0x18, false),
        "KeyP" | "p" | "P" => (0x19, false),
        "BracketLeft" => (0x1A, false),
        "BracketRight" => (0x1B, false),
        "Enter" => (0x1C, false),
        "ControlLeft" | "Control" => (0x1D, false),
        "ControlRight" => (0x1D, true),
        "KeyA" | "a" | "A" => (0x1E, false),
        "KeyS" | "s" | "S" => (0x1F, false),
        "KeyD" | "d" | "D" => (0x20, false),
        "KeyF" | "f" | "F" => (0x21, false),
        "KeyG" | "g" | "G" => (0x22, false),
        "KeyH" | "h" | "H" => (0x23, false),
        "KeyJ" | "j" | "J" => (0x24, false),
        "KeyK" | "k" | "K" => (0x25, false),
        "KeyL" | "l" | "L" => (0x26, false),
        "Semicolon" => (0x27, false),
        "Quote" => (0x28, false),
        "Backquote" => (0x29, false),
        "ShiftLeft" | "Shift" => (0x2A, false),
        "Backslash" => (0x2B, false),
        "KeyZ" | "z" | "Z" => (0x2C, false),
        "KeyX" | "x" | "X" => (0x2D, false),
        "KeyC" | "c" | "C" => (0x2E, false),
        "KeyV" | "v" | "V" => (0x2F, false),
        "KeyB" | "b" | "B" => (0x30, false),
        "KeyN" | "n" | "N" => (0x31, false),
        "KeyM" | "m" | "M" => (0x32, false),
        "Comma" => (0x33, false),
        "Period" => (0x34, false),
        "Slash" => (0x35, false),
        "ShiftRight" => (0x36, false),
        "AltLeft" | "Alt" => (0x38, false),
        "AltRight" => (0x38, true),
        "Space" | " " => (0x39, false),
        "F1" => (0x3B, false),
        "F2" => (0x3C, false),
        "F3" => (0x3D, false),
        "F4" => (0x3E, false),
        "F5" => (0x3F, false),
        "F6" => (0x40, false),
        "F7" => (0x41, false),
        "F8" => (0x42, false),
        "F9" => (0x43, false),
        "F10" => (0x44, false),
        "F11" => (0x57, false),
        "F12" => (0x58, false),
        "Home" => (0x47, true),
        "ArrowUp" => (0x48, true),
        "PageUp" => (0x49, true),
        "ArrowLeft" => (0x4B, true),
        "ArrowRight" => (0x4D, true),
        "End" => (0x4F, true),
        "ArrowDown" => (0x50, true),
        "PageDown" => (0x51, true),
        "Insert" => (0x52, true),
        "Delete" => (0x53, true),
        "MetaLeft" | "Meta" => (0x5B, true),
        "MetaRight" => (0x5C, true),
        _ => return None,
    })
}

fn encode_uri_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            use std::fmt::Write as _;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_dom_codes_and_combos_to_ps2_scancodes() {
        assert_eq!(dom_code_to_ps2("KeyC"), Some((0x2E, false)));
        assert_eq!(dom_code_to_ps2("c"), Some((0x2E, false)));
        assert_eq!(dom_code_to_ps2("Control"), Some((0x1D, false)));
        assert_eq!(dom_code_to_ps2("ArrowUp"), Some((0x48, true)));
        assert_eq!(dom_code_to_ps2("MetaLeft"), Some((0x5B, true)));
        assert_eq!(dom_code_to_ps2("UnknownKey"), None);
    }

    #[test]
    fn parses_binary_file_drop_packet_header() {
        let mut pkt = vec![0x46, 0x43];
        pkt.extend_from_slice(&7u32.to_be_bytes());
        pkt.extend_from_slice(&3u32.to_be_bytes());
        pkt.push(1);
        pkt.extend_from_slice(b"abc");

        let parsed = parse_file_drop_packet(&pkt).expect("valid FC header");
        assert_eq!(parsed, (7, 3, true, &b"abc"[..]));
        assert!(parse_file_drop_packet(&[0x46, 0x43, 0, 0]).is_none());
        assert!(parse_file_drop_packet(&[0x00u8; 16]).is_none());
    }
}

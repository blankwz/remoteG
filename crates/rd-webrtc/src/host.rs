//! 纯 Rust WebRTC 宿主机对等连接引擎（基于 `webrtc` crate，支持 Offer/Answer + ICE Trickling + 双 DataChannel）。
//!
//! 与 `apps/rd-web/` 浏览器控制端严格对齐：
//! - 控制通道：`rd-ctrl`（有序可靠），承载 JSON 控制指令、剪贴板与 9 字节分片流式文件上传；
//! - 媒体通道：`rd-media`（低延迟非有序，`maxRetransmits: 0`），承载 25 字节头视频帧与 9 字节 DataChannel 分片。

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use anyhow::Context as _;
use bytes::Bytes;
use webrtc::api::APIBuilder;
use webrtc::data_channel::data_channel_state::RTCDataChannelState;
use webrtc::data_channel::RTCDataChannel;
use webrtc::ice_transport::ice_candidate::RTCIceCandidateInit;
use webrtc::ice_transport::ice_server::RTCIceServer;
use webrtc::peer_connection::configuration::RTCConfiguration;
use webrtc::peer_connection::peer_connection_state::RTCPeerConnectionState;
use webrtc::peer_connection::sdp::session_description::RTCSessionDescription;
use webrtc::peer_connection::RTCPeerConnection;

use crate::framing::{
    chunk_message, should_shed_media_frame, Reassembler, CHANNEL_CTRL, CHANNEL_MEDIA, FLAG_KEYFRAME,
};

/// 与 `apps/rd-web/protocol.js` (`parseVideoHeader`) 对齐的 25 字节视频帧头长度。
pub const VIDEO_HEADER_LEN: usize = 25;
/// 媒体通道积压超过 256 KiB 时仅丢非关键 P 帧，优先保关键帧与低延迟。
const MEDIA_BUFFER_SHED_BYTES: usize = 256 * 1024;

/// 构造 25 字节小端序视频帧头 + Annex-B 负载。
pub fn pack_video_packet(
    window_id: u64,
    seq: u32,
    pts_us: u64,
    keyframe: bool,
    codec_id: u8,
    payload: &[u8],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(VIDEO_HEADER_LEN + payload.len());
    out.extend_from_slice(&window_id.to_le_bytes());
    out.extend_from_slice(&seq.to_le_bytes());
    out.extend_from_slice(&pts_us.to_le_bytes());
    let flags = 0x80 | ((codec_id & 0x07) << 1) | u8::from(keyframe);
    out.push(flags);
    out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    out.extend_from_slice(payload);
    out
}

/// 宿主机 WebRTC 连接事件回调。
#[derive(Clone)]
pub struct HostCallbacks {
    pub on_ice_candidate: Arc<dyn Fn(String) + Send + Sync>,
    pub on_control_message: Arc<dyn Fn(Vec<u8>) + Send + Sync>,
    pub on_media_open: Arc<dyn Fn() + Send + Sync>,
    pub on_closed: Arc<dyn Fn() + Send + Sync>,
}

/// 已协商的宿主机端 WebRTC 对等体句柄。
pub struct WebRtcHostPeer {
    pc: Arc<RTCPeerConnection>,
    ctrl_dc: Arc<Mutex<Option<Arc<RTCDataChannel>>>>,
    media_dc: Arc<Mutex<Option<Arc<RTCDataChannel>>>>,
    msg_seq: Arc<AtomicU32>,
}

impl WebRtcHostPeer {
    /// 接收控制端发来的 SDP Offer，创建双向 `rd-ctrl`/`rd-media` 监听并返回 `(Self, answer_sdp)`。
    pub async fn accept_offer(
        offer_sdp: &str,
        stun_urls: &[String],
        callbacks: HostCallbacks,
    ) -> anyhow::Result<(Self, String)> {
        let api = APIBuilder::new().build();
        let ice_servers = if stun_urls.is_empty() {
            Vec::new()
        } else {
            vec![RTCIceServer {
                urls: stun_urls.to_vec(),
                ..Default::default()
            }]
        };
        let cfg = RTCConfiguration {
            ice_servers,
            ..Default::default()
        };
        let pc = Arc::new(
            api.new_peer_connection(cfg)
                .await
                .context("创建 RTCPeerConnection 失败")?,
        );

        let on_ice = Arc::clone(&callbacks.on_ice_candidate);
        pc.on_ice_candidate(Box::new(move |cand| {
            let on_ice = Arc::clone(&on_ice);
            Box::pin(async move {
                if let Some(c) = cand {
                    if let Ok(init) = c.to_json() {
                        if let Ok(json) = serde_json::to_string(&init) {
                            (on_ice)(json);
                        }
                    }
                }
            })
        }));

        let on_closed = Arc::clone(&callbacks.on_closed);
        pc.on_peer_connection_state_change(Box::new(move |state| {
            let on_closed = Arc::clone(&on_closed);
            Box::pin(async move {
                if matches!(
                    state,
                    RTCPeerConnectionState::Failed
                        | RTCPeerConnectionState::Disconnected
                        | RTCPeerConnectionState::Closed
                ) {
                    (on_closed)();
                }
            })
        }));

        let ctrl_dc = Arc::new(Mutex::new(None));
        let media_dc = Arc::new(Mutex::new(None));
        let ctrl_dc_cb = Arc::clone(&ctrl_dc);
        let media_dc_cb = Arc::clone(&media_dc);
        let on_ctrl_msg = Arc::clone(&callbacks.on_control_message);
        let on_media_open = Arc::clone(&callbacks.on_media_open);

        pc.on_data_channel(Box::new(move |dc: Arc<RTCDataChannel>| {
            let label = dc.label().to_string();
            let ctrl_dc_cb = Arc::clone(&ctrl_dc_cb);
            let media_dc_cb = Arc::clone(&media_dc_cb);
            let on_ctrl_msg = Arc::clone(&on_ctrl_msg);
            let on_media_open = Arc::clone(&on_media_open);
            Box::pin(async move {
                match label.as_str() {
                    "rd-ctrl" => {
                        *ctrl_dc_cb.lock().expect("ctrl_dc 锁中毒") = Some(Arc::clone(&dc));
                        let reassembler = Arc::new(Mutex::new(Reassembler::new()));
                        dc.on_message(Box::new(move |msg| {
                            let reassembler = Arc::clone(&reassembler);
                            let on_ctrl_msg = Arc::clone(&on_ctrl_msg);
                            Box::pin(async move {
                                let mut guard = reassembler.lock().expect("reassembler 锁中毒");
                                match guard.push_chunk(&msg.data) {
                                    Ok(Some(full)) => {
                                        drop(guard);
                                        (on_ctrl_msg)(full.payload);
                                    }
                                    Ok(None) => {}
                                    Err(err) => {
                                        tracing::debug!("rd-ctrl 分片解析忽略: {err}");
                                    }
                                }
                            })
                        }));
                    }
                    "rd-media" => {
                        *media_dc_cb.lock().expect("media_dc 锁中毒") = Some(Arc::clone(&dc));
                        if dc.ready_state() == RTCDataChannelState::Open {
                            (on_media_open)();
                        } else {
                            let on_open = Arc::clone(&on_media_open);
                            dc.on_open(Box::new(move || {
                                let on_open = Arc::clone(&on_open);
                                Box::pin(async move {
                                    (on_open)();
                                })
                            }));
                        }
                    }
                    other => {
                        tracing::debug!(channel = other, "忽略未知 WebRTC DataChannel");
                    }
                }
            })
        }));

        let offer =
            RTCSessionDescription::offer(offer_sdp.to_string()).context("解析 Offer SDP 失败")?;
        pc.set_remote_description(offer)
            .await
            .context("设置远端 Offer SDP 失败")?;
        let answer = pc
            .create_answer(None)
            .await
            .context("生成 Answer SDP 失败")?;
        let answer_sdp = answer.sdp.clone();
        pc.set_local_description(answer)
            .await
            .context("设置本地 Answer SDP 失败")?;

        Ok((
            Self {
                pc,
                ctrl_dc,
                media_dc,
                msg_seq: Arc::new(AtomicU32::new(1)),
            },
            answer_sdp,
        ))
    }

    /// 判断 `rd-media` DataChannel 是否已经处于打开状态（用于消除回调注册竞态）。
    pub fn is_media_open(&self) -> bool {
        self.media_dc
            .lock()
            .expect("media_dc 锁中毒")
            .as_ref()
            .is_some_and(|dc| dc.ready_state() == RTCDataChannelState::Open)
    }

    /// 注入来自对端的 Trickle ICE Candidate JSON。
    pub async fn add_ice_candidate(&self, candidate_json: &str) -> anyhow::Result<()> {
        let init: RTCIceCandidateInit =
            serde_json::from_str(candidate_json).context("解析 ICE Candidate JSON 失败")?;
        self.pc
            .add_ice_candidate(init)
            .await
            .context("注入远端 ICE Candidate 失败")?;
        Ok(())
    }

    /// 将编码后视频帧打包为 25B 头 + 9B SCTP 安全分片通过 `rd-media` 发往浏览器。
    pub async fn send_video_frame(
        &self,
        window_id: u64,
        seq: u32,
        pts_us: u64,
        keyframe: bool,
        codec_id: u8,
        annex_b: &[u8],
    ) -> anyhow::Result<bool> {
        let dc = self.media_dc.lock().expect("media_dc 锁中毒").clone();
        let Some(dc) = dc else {
            return Ok(false);
        };
        if dc.ready_state() != RTCDataChannelState::Open {
            return Ok(false);
        }
        let buffered = dc.buffered_amount().await;
        if should_shed_media_frame(buffered, MEDIA_BUFFER_SHED_BYTES, keyframe) {
            return Ok(false);
        }
        let packet = pack_video_packet(window_id, seq, pts_us, keyframe, codec_id, annex_b);
        let msg_id = self.msg_seq.fetch_add(1, Ordering::Relaxed);
        let flags = CHANNEL_MEDIA | if keyframe { FLAG_KEYFRAME } else { 0 };
        let chunks = chunk_message(msg_id, flags, &packet).context("切分 WebRTC 视频帧失败")?;
        for chunk in chunks {
            dc.send(&Bytes::from(chunk))
                .await
                .context("发送 rd-media 视频分片失败")?;
        }
        Ok(true)
    }

    /// 在可靠控制通道 `rd-ctrl` 发送 JSON 消息（自动按 <= 15 KiB 分片）。
    pub async fn send_control_json(&self, value: &serde_json::Value) -> anyhow::Result<bool> {
        let dc = self.ctrl_dc.lock().expect("ctrl_dc 锁中毒").clone();
        let Some(dc) = dc else {
            return Ok(false);
        };
        if dc.ready_state() != RTCDataChannelState::Open {
            return Ok(false);
        }
        let bytes = serde_json::to_vec(value).context("序列化 WebRTC 控制 JSON 失败")?;
        let msg_id = self.msg_seq.fetch_add(1, Ordering::Relaxed);
        let chunks = chunk_message(msg_id, CHANNEL_CTRL, &bytes).context("切分控制消息失败")?;
        for chunk in chunks {
            dc.send(&Bytes::from(chunk))
                .await
                .context("发送 rd-ctrl 控制消息失败")?;
        }
        Ok(true)
    }

    /// 关闭底层 `RTCPeerConnection` 与所有 DataChannel。
    pub async fn close(&self) {
        let _ = self.pc.close().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    use tokio::sync::{mpsc, Notify};
    use webrtc::data_channel::data_channel_init::RTCDataChannelInit;

    #[test]
    fn pack_video_packet_matches_25_byte_wire_header() {
        let pkt = pack_video_packet(0x1122_3344_5566_7788, 42, 9_000, true, 0, &[0x00, 0x00, 0x01, 0x65]);
        assert_eq!(pkt.len(), 29);
        assert_eq!(&pkt[0..8], &0x1122_3344_5566_7788u64.to_le_bytes());
        assert_eq!(&pkt[8..12], &42u32.to_le_bytes());
        assert_eq!(&pkt[12..20], &9_000u64.to_le_bytes());
        assert_eq!(pkt[20], 0x81); // codec present (0x80) + H264_420 (0) + keyframe (1)
        assert_eq!(&pkt[21..25], &4u32.to_le_bytes());
        assert_eq!(&pkt[25..], &[0x00, 0x00, 0x01, 0x65]);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn loopback_offer_answer_datachannel_and_video_frame_roundtrip() {
        let api = APIBuilder::new().build();
        let client_pc = Arc::new(
            api.new_peer_connection(RTCConfiguration::default())
                .await
                .unwrap(),
        );

        let (client_ice_tx, mut client_ice_rx) = mpsc::unbounded_channel::<String>();
        client_pc.on_ice_candidate(Box::new(move |cand| {
            let tx = client_ice_tx.clone();
            Box::pin(async move {
                if let Some(c) = cand {
                    if let Ok(init) = c.to_json() {
                        if let Ok(s) = serde_json::to_string(&init) {
                            let _ = tx.send(s);
                        }
                    }
                }
            })
        }));

        let client_ctrl = client_pc.create_data_channel("rd-ctrl", None).await.unwrap();
        let client_media = client_pc
            .create_data_channel(
                "rd-media",
                Some(RTCDataChannelInit {
                    ordered: Some(false),
                    max_retransmits: Some(0),
                    ..Default::default()
                }),
            )
            .await
            .unwrap();

        let ctrl_open = Arc::new(Notify::new());
        let ctrl_open_w = Arc::clone(&ctrl_open);
        client_ctrl.on_open(Box::new(move || {
            let n = Arc::clone(&ctrl_open_w);
            Box::pin(async move { n.notify_one(); })
        }));

        let (client_media_tx, mut client_media_rx) = mpsc::unbounded_channel::<Vec<u8>>();
        let media_reasm = Arc::new(Mutex::new(Reassembler::new()));
        client_media.on_message(Box::new(move |msg| {
            let tx = client_media_tx.clone();
            let reasm = Arc::clone(&media_reasm);
            Box::pin(async move {
                if let Ok(Some(full)) = reasm.lock().unwrap().push_chunk(&msg.data) {
                    let _ = tx.send(full.payload);
                }
            })
        }));

        let (client_ctrl_tx, mut client_ctrl_rx) = mpsc::unbounded_channel::<Vec<u8>>();
        let ctrl_reasm = Arc::new(Mutex::new(Reassembler::new()));
        client_ctrl.on_message(Box::new(move |msg| {
            let tx = client_ctrl_tx.clone();
            let reasm = Arc::clone(&ctrl_reasm);
            Box::pin(async move {
                if let Ok(Some(full)) = reasm.lock().unwrap().push_chunk(&msg.data) {
                    let _ = tx.send(full.payload);
                }
            })
        }));

        let offer = client_pc.create_offer(None).await.unwrap();
        let offer_sdp = offer.sdp.clone();
        client_pc.set_local_description(offer).await.unwrap();

        let (host_ice_tx, mut host_ice_rx) = mpsc::unbounded_channel::<String>();
        let (host_ctrl_tx, mut host_ctrl_rx) = mpsc::unbounded_channel::<Vec<u8>>();
        let host_media_open = Arc::new(Notify::new());
        let host_media_open_w = Arc::clone(&host_media_open);

        let (host, answer_sdp) = WebRtcHostPeer::accept_offer(
            &offer_sdp,
            &[],
            HostCallbacks {
                on_ice_candidate: Arc::new(move |json| {
                    let _ = host_ice_tx.send(json);
                }),
                on_control_message: Arc::new(move |bytes| {
                    let _ = host_ctrl_tx.send(bytes);
                }),
                on_media_open: Arc::new(move || host_media_open_w.notify_one()),
                on_closed: Arc::new(|| {}),
            },
        )
        .await
        .unwrap();

        client_pc
            .set_remote_description(RTCSessionDescription::answer(answer_sdp).unwrap())
            .await
            .unwrap();

        // 交换本机环回 ICE Candidate 直到双端 DataChannel 就绪
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        let mut host_media_ready = false;
        let mut client_ctrl_ready = client_ctrl.ready_state() == RTCDataChannelState::Open;
        while !(host_media_ready && client_ctrl_ready) {
            tokio::select! {
                Some(c) = client_ice_rx.recv() => {
                    let _ = host.add_ice_candidate(&c).await;
                }
                Some(c) = host_ice_rx.recv() => {
                    if let Ok(init) = serde_json::from_str::<RTCIceCandidateInit>(&c) {
                        let _ = client_pc.add_ice_candidate(init).await;
                    }
                }
                _ = host_media_open.notified() => {
                    host_media_ready = true;
                }
                _ = ctrl_open.notified() => {
                    client_ctrl_ready = true;
                }
                _ = tokio::time::sleep_until(deadline) => {
                    panic!("WebRTC loopback DataChannel open timed out");
                }
            }
        }

        // 1. 宿主 -> 浏览器：视频帧（超过 15 KiB 验证多分片重组）
        let fake_nal = vec![0x65u8; 20 * 1024];
        assert!(host
            .send_video_frame(0, 1, 123_456, true, 0, &fake_nal)
            .await
            .unwrap());
        let recv_video = tokio::time::timeout(Duration::from_secs(3), client_media_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(recv_video.len(), VIDEO_HEADER_LEN + fake_nal.len());
        assert_eq!(recv_video[20], 0x81);
        assert_eq!(&recv_video[25..], &fake_nal[..]);

        // 2. 宿主 -> 浏览器：控制 JSON
        assert!(host
            .send_control_json(&serde_json::json!({ "type": "clipboard_data", "text": "ok" }))
            .await
            .unwrap());
        let recv_ctrl = tokio::time::timeout(Duration::from_secs(3), client_ctrl_rx.recv())
            .await
            .unwrap()
            .unwrap();
        let v: serde_json::Value = serde_json::from_slice(&recv_ctrl).unwrap();
        assert_eq!(v["text"], "ok");

        // 3. 浏览器 -> 宿主：控制 JSON
        let c2h_bytes = br#"{"type":"request_keyframe","windowId":0}"#;
        for c in chunk_message(99, CHANNEL_CTRL, c2h_bytes).unwrap() {
            client_ctrl.send(&Bytes::from(c)).await.unwrap();
        }
        let host_got = tokio::time::timeout(Duration::from_secs(3), host_ctrl_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(host_got, c2h_bytes);

        host.close().await;
        let _ = client_pc.close().await;
    }
}

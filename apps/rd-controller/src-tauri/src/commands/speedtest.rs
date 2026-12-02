//! 多方案真实连机纯测速模块（v0.4）：
//!
//! 针对同一目标设备，依次通过不同连接方案（直连 / UDP 打洞 / 纯中转 / EasyTier）
//! 独立建立真实 QUIC 连接，在排除视频编码干扰的情况下执行纯网络层测速：
//! 1. QUIC 握手耗时 + Hello 鉴权耗时
//! 2. N 轮纯控制流 RTT 探针（Min / P50 / P95 / Max / Jitter）
//! 3. 不可压缩伪随机块下行吞吐压测（Mbps + QUIC CWND / 丢包率 / MTU）
//! 4. 可选视频首帧与 1.5s 真实视频流对照（OpenWindowAck / 首帧 IDR / 实测 FPS & 码率）
//!
//! 最终输出结构化 DTO 与一键可复制的纯文本诊断报告，方便排查链路与管线瓶颈。

use std::net::SocketAddr;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rd_proto::v0::{
    CloseWindow, Envelope, FitMode, ListWindows, OpenWindow, RenderLevel, SpeedtestPing, envelope,
};
use rd_transport::{Conn, DataFrame, Fingerprint, StreamKind};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::devices::{DeviceStore, get_relay_addr};
use crate::conn::{
    ConnManager, DEFAULT_AGENT_PORT, hello_msg, host_display_name, resolve_addr,
    resolve_relay_socket,
};

/// 完整主桌面虚拟窗口 ID（与 `rd-agent` / `Session.tsx` 一致）。
const DESKTOP_PRIMARY_ID: u64 = 18_446_462_598_732_840_960;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteSpeedtestReqDto {
    pub device_id: Option<String>,
    pub target_addr: Option<String>,
    pub relay_addr: Option<String>,
    pub easytier_addr: Option<String>,
    #[serde(default)]
    pub schemes: Vec<String>,
    #[serde(default = "default_ping_count")]
    pub ping_count: u32,
    #[serde(default = "default_burst_mb")]
    pub burst_mb: u32,
    #[serde(default = "default_include_video")]
    pub include_video_probe: bool,
}

fn default_ping_count() -> u32 {
    20
}

fn default_burst_mb() -> u32 {
    8
}

fn default_include_video() -> bool {
    true
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteSpeedtestItemDto {
    pub scheme: String,
    pub label: String,
    pub ok: bool,
    pub skipped: bool,
    pub actual_path: String,
    pub error: Option<String>,
    pub host_name: Option<String>,
    pub host_version: Option<String>,
    pub quic_connect_ms: Option<f64>,
    pub hello_ms: Option<f64>,
    pub rtt_min_ms: Option<f64>,
    pub rtt_p50_ms: Option<f64>,
    pub rtt_p95_ms: Option<f64>,
    pub rtt_max_ms: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub throughput_mbps: Option<f64>,
    pub burst_ms: Option<f64>,
    pub burst_bytes: u64,
    pub quic_rtt_ms: Option<f64>,
    pub cwnd_kb: Option<u64>,
    pub sent_pkts: u64,
    pub lost_pkts: u64,
    pub loss_pct: f64,
    pub current_mtu: u16,
    pub open_window_ms: Option<f64>,
    pub first_idr_ms: Option<f64>,
    pub first_idr_kb: Option<f64>,
    pub video_fps: Option<f64>,
    pub video_kbps: Option<f64>,
    pub video_frames: u32,
    pub agent_speedtest_supported: bool,
    pub score: f64,
    pub steps: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteSpeedtestReportDto {
    pub timestamp: String,
    pub target_summary: String,
    pub best_scheme: Option<String>,
    pub best_label: Option<String>,
    pub summary_verdict: String,
    pub items: Vec<RouteSpeedtestItemDto>,
    pub log_text: String,
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn scheme_label(scheme: &str) -> &'static str {
    match scheme {
        "direct" => "局域网 / IP 直连",
        "punch" => "UDP 打洞 (P2P 穿透)",
        "relay" => "自建中转 (纯 rd-relay)",
        "easytier" => "EasyTier 虚拟组网",
        _ => "未知方案",
    }
}

struct RttStats {
    min: Option<f64>,
    p50: Option<f64>,
    p95: Option<f64>,
    max: Option<f64>,
    jitter: Option<f64>,
}

fn compute_percentiles(samples: &[f64]) -> RttStats {
    if samples.is_empty() {
        return RttStats {
            min: None,
            p50: None,
            p95: None,
            max: None,
            jitter: None,
        };
    }
    let mut sorted = samples.to_vec();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let n = sorted.len();
    let min = sorted[0];
    let max = sorted[n - 1];
    let p50 = sorted[n / 2];
    let p95_idx = ((n as f64) * 0.95).ceil() as usize;
    let p95 = sorted[p95_idx.saturating_sub(1).min(n - 1)];
    let jitter = if samples.len() >= 2 {
        let sum_diff: f64 = samples.windows(2).map(|w| (w[1] - w[0]).abs()).sum();
        sum_diff / (samples.len() - 1) as f64
    } else {
        0.0
    };
    RttStats {
        min: Some(round2(min)),
        p50: Some(round2(p50)),
        p95: Some(round2(p95)),
        max: Some(round2(max)),
        jitter: Some(round2(jitter)),
    }
}

fn make_failed_or_skipped(
    scheme: &str,
    skipped: bool,
    actual_path: String,
    err: String,
    steps: Vec<String>,
) -> RouteSpeedtestItemDto {
    RouteSpeedtestItemDto {
        scheme: scheme.to_string(),
        label: scheme_label(scheme).to_string(),
        ok: false,
        skipped,
        actual_path,
        error: Some(err),
        host_name: None,
        host_version: None,
        quic_connect_ms: None,
        hello_ms: None,
        rtt_min_ms: None,
        rtt_p50_ms: None,
        rtt_p95_ms: None,
        rtt_max_ms: None,
        jitter_ms: None,
        throughput_mbps: None,
        burst_ms: None,
        burst_bytes: 0,
        quic_rtt_ms: None,
        cwnd_kb: None,
        sent_pkts: 0,
        lost_pkts: 0,
        loss_pct: 0.0,
        current_mtu: 0,
        open_window_ms: None,
        first_idr_ms: None,
        first_idr_kb: None,
        video_fps: None,
        video_kbps: None,
        video_frames: 0,
        agent_speedtest_supported: false,
        score: 0.0,
        steps,
    }
}

/// 在一条已建立的真实 QUIC 连接上执行 4 阶段纯测速。
#[allow(clippy::too_many_arguments)]
async fn run_speedtest_on_conn(
    scheme: &str,
    actual_path: String,
    quic_connect_ms: f64,
    conn: Conn,
    state: &ConnManager,
    ping_count: u32,
    burst_mb: u32,
    include_video_probe: bool,
    mut steps: Vec<String>,
) -> RouteSpeedtestItemDto {
    let mut item = make_failed_or_skipped(
        scheme,
        false,
        actual_path.clone(),
        String::new(),
        Vec::new(),
    );
    item.quic_connect_ms = Some(round1(quic_connect_ms));

    // 1) 打开控制流 + Hello 鉴权握手
    let t_hello = Instant::now();
    let (mut ctl_tx, mut ctl_rx) =
        match tokio::time::timeout(Duration::from_secs(5), conn.open_control()).await {
            Ok(Ok(pair)) => pair,
            Ok(Err(e)) => {
                let msg = format!("打开控制流失败：{e:#}");
                steps.push(format!("✗ {msg}"));
                conn.close(0, "speedtest open_control err");
                item.error = Some(msg);
                item.steps = steps;
                return item;
            }
            Err(_) => {
                let msg = "打开控制流超时（>5s）".to_string();
                steps.push(format!("✗ {msg}"));
                conn.close(0, "speedtest open_control timeout");
                item.error = Some(msg);
                item.steps = steps;
                return item;
            }
        };

    let hello_env = Envelope {
        req_id: 1,
        msg: Some(hello_msg(state.decode_caps(), &host_display_name())),
    };
    if let Err(e) = ctl_tx.send(&hello_env).await {
        let msg = format!("发送 Hello 失败：{e:#}");
        steps.push(format!("✗ {msg}"));
        conn.close(0, "speedtest hello send err");
        item.error = Some(msg);
        item.steps = steps;
        return item;
    }

    let ack = match tokio::time::timeout(Duration::from_secs(6), ctl_rx.recv()).await {
        Ok(Ok(Some(Envelope {
            msg: Some(envelope::Msg::HelloAck(ack)),
            ..
        }))) => ack,
        Ok(Ok(Some(Envelope {
            msg: Some(envelope::Msg::Error(e)),
            ..
        }))) => {
            let msg = if e.code == 1 {
                "对端未信任本机（未配对）：请先正常连接并输入 6 位配对码完成一次配对后再测速"
                    .to_string()
            } else {
                format!("Hello 被拒绝（code={}）：{}", e.code, e.message)
            };
            steps.push(format!("✗ {msg}"));
            conn.close(0, "speedtest hello rejected");
            item.error = Some(msg);
            item.steps = steps;
            return item;
        }
        Ok(Ok(other)) => {
            let msg = format!("Hello 收到意外回包：{other:?}");
            steps.push(format!("✗ {msg}"));
            conn.close(0, "speedtest hello unexpected");
            item.error = Some(msg);
            item.steps = steps;
            return item;
        }
        Ok(Err(e)) => {
            let msg = format!("读取 HelloAck 失败：{e:#}");
            steps.push(format!("✗ {msg}"));
            conn.close(0, "speedtest hello recv err");
            item.error = Some(msg);
            item.steps = steps;
            return item;
        }
        Err(_) => {
            let msg = "等待 HelloAck 超时（>6s）".to_string();
            steps.push(format!("✗ {msg}"));
            conn.close(0, "speedtest hello timeout");
            item.error = Some(msg);
            item.steps = steps;
            return item;
        }
    };

    let hello_ms = t_hello.elapsed().as_secs_f64() * 1000.0;
    item.hello_ms = Some(round1(hello_ms));
    item.host_name = Some(ack.host_name.clone());
    item.host_version = Some(ack.host_version.clone());
    steps.push(format!(
        "✓ Hello 鉴权成功：{hello_ms:.1} ms · 被控端={} (v{})",
        ack.host_name,
        if ack.host_version.is_empty() {
            "unknown"
        } else {
            &ack.host_version
        }
    ));

    // 2) 纯 RTT 探针（默认 20 轮 SpeedtestPing；若被控端为旧版自动降级为 ListWindows）
    let mut rtts: Vec<f64> = Vec::with_capacity(ping_count as usize);
    let mut req_id = 10u32;
    let mut native_speedtest = true;

    // 首包探测是否支持 SpeedtestPing
    {
        let t0 = Instant::now();
        let env = Envelope {
            req_id,
            msg: Some(envelope::Msg::SpeedtestPing(SpeedtestPing {
                seq: 0,
                request_bytes: 0,
            })),
        };
        if ctl_tx.send(&env).await.is_ok() {
            match tokio::time::timeout(Duration::from_millis(1500), async {
                loop {
                    match ctl_rx.recv().await {
                        Ok(Some(Envelope {
                            req_id: rid,
                            msg: Some(envelope::Msg::SpeedtestPong(_)),
                        })) if rid == req_id => return Ok(()),
                        Ok(Some(_)) => continue,
                        Ok(None) => return Err("控制流关闭".to_string()),
                        Err(e) => return Err(format!("{e:#}")),
                    }
                }
            })
            .await
            {
                Ok(Ok(())) => {
                    rtts.push(t0.elapsed().as_secs_f64() * 1000.0);
                }
                _ => {
                    native_speedtest = false;
                    steps.push(
                        "⚠ 被控端尚未升级到含 SpeedtestPing 的版本，自动降级为 ListWindows RTT 测速（无法测纯下行吞吐，建议两端更新为同版本）"
                            .to_string(),
                    );
                }
            }
        } else {
            native_speedtest = false;
        }
        req_id += 1;
    }

    item.agent_speedtest_supported = native_speedtest;

    if native_speedtest {
        for seq in 1..ping_count {
            let t0 = Instant::now();
            let env = Envelope {
                req_id,
                msg: Some(envelope::Msg::SpeedtestPing(SpeedtestPing {
                    seq,
                    request_bytes: 0,
                })),
            };
            if ctl_tx.send(&env).await.is_err() {
                break;
            }
            let ok = tokio::time::timeout(Duration::from_secs(3), async {
                loop {
                    match ctl_rx.recv().await {
                        Ok(Some(Envelope {
                            req_id: rid,
                            msg: Some(envelope::Msg::SpeedtestPong(_)),
                        })) if rid == req_id => return true,
                        Ok(Some(_)) => continue,
                        _ => return false,
                    }
                }
            })
            .await
            .unwrap_or(false);
            if ok {
                rtts.push(t0.elapsed().as_secs_f64() * 1000.0);
            }
            req_id += 1;
        }
    } else {
        let fallback_rounds = ping_count.min(10);
        for _ in 0..fallback_rounds {
            let t0 = Instant::now();
            let env = Envelope {
                req_id,
                msg: Some(envelope::Msg::ListWindows(ListWindows {})),
            };
            if ctl_tx.send(&env).await.is_err() {
                break;
            }
            let ok = tokio::time::timeout(Duration::from_secs(3), async {
                loop {
                    match ctl_rx.recv().await {
                        Ok(Some(Envelope {
                            req_id: rid,
                            msg: Some(envelope::Msg::WindowList(_)),
                        })) if rid == req_id => return true,
                        Ok(Some(_)) => continue,
                        _ => return false,
                    }
                }
            })
            .await
            .unwrap_or(false);
            if ok {
                rtts.push(t0.elapsed().as_secs_f64() * 1000.0);
            }
            req_id += 1;
        }
    }

    let rtt_stats = compute_percentiles(&rtts);
    item.rtt_min_ms = rtt_stats.min;
    item.rtt_p50_ms = rtt_stats.p50;
    item.rtt_p95_ms = rtt_stats.p95;
    item.rtt_max_ms = rtt_stats.max;
    item.jitter_ms = rtt_stats.jitter;
    steps.push(format!(
        "✓ RTT 探针（{}/{} 有效）：Min={:.2}ms · P50={:.2}ms · P95={:.2}ms · Max={:.2}ms · Jitter={:.2}ms",
        rtts.len(),
        if native_speedtest { ping_count } else { ping_count.min(10) },
        rtt_stats.min.unwrap_or(0.0),
        rtt_stats.p50.unwrap_or(0.0),
        rtt_stats.p95.unwrap_or(0.0),
        rtt_stats.max.unwrap_or(0.0),
        rtt_stats.jitter.unwrap_or(0.0),
    ));

    // 3) 纯下行吞吐压测（仅在新版 Agent 支持时执行）
    if native_speedtest && burst_mb > 0 {
        let req_bytes = burst_mb.clamp(1, 16) * 1024 * 1024;
        let t_burst = Instant::now();
        let env = Envelope {
            req_id,
            msg: Some(envelope::Msg::SpeedtestPing(SpeedtestPing {
                seq: 10_000,
                request_bytes: req_bytes,
            })),
        };
        if ctl_tx.send(&env).await.is_ok() {
            let mut got_bytes: u64 = 0;
            let mut finished = false;
            let recv_res = tokio::time::timeout(Duration::from_secs(15), async {
                loop {
                    match ctl_rx.recv().await {
                        Ok(Some(Envelope {
                            req_id: rid,
                            msg: Some(envelope::Msg::SpeedtestPong(p)),
                        })) if rid == req_id => {
                            got_bytes += p.data.len() as u64;
                            if p.eof {
                                finished = true;
                                break;
                            }
                        }
                        Ok(Some(_)) => continue,
                        _ => break,
                    }
                }
            })
            .await;

            let elapsed_s = t_burst.elapsed().as_secs_f64().max(0.000_1);
            let elapsed_ms = elapsed_s * 1000.0;
            let mbps = (got_bytes as f64 * 8.0) / (elapsed_s * 1_000_000.0);
            item.burst_bytes = got_bytes;
            item.burst_ms = Some(round1(elapsed_ms));
            if got_bytes > 0 {
                item.throughput_mbps = Some(round2(mbps));
            }
            if recv_res.is_ok() && finished {
                steps.push(format!(
                    "✓ 纯下行吞吐：{:.2} Mbps（{:.2} MiB / {:.1} ms）",
                    mbps,
                    got_bytes as f64 / (1024.0 * 1024.0),
                    elapsed_ms
                ));
            } else {
                steps.push(format!(
                    "⚠ 吞吐压测未完整结束（已收 {:.2} MiB / {:.1} ms ≈ {:.2} Mbps）",
                    got_bytes as f64 / (1024.0 * 1024.0),
                    elapsed_ms,
                    mbps
                ));
            }
        }
        req_id += 1;
    }

    // 采集 QUIC 底层路径统计（吞吐压测后 CWND 与丢包最具参考价值）
    let stats = conn.stats();
    let path = stats.path;
    let sent = path.sent_packets;
    let lost = path.lost_packets;
    let loss_pct = if sent > 0 {
        (lost as f64 / sent as f64) * 100.0
    } else {
        0.0
    };
    item.quic_rtt_ms = Some(round2(conn.rtt().as_secs_f64() * 1000.0));
    item.cwnd_kb = Some(path.cwnd / 1024);
    item.sent_pkts = sent;
    item.lost_pkts = lost;
    item.loss_pct = round2(loss_pct);
    item.current_mtu = path.current_mtu;
    steps.push(format!(
        "✓ QUIC 传输态：SRTT={:.2}ms · CWND={} KiB · MTU={} · 发包={} · 丢包={} ({:.2}%)",
        item.quic_rtt_ms.unwrap_or(0.0),
        path.cwnd / 1024,
        path.current_mtu,
        sent,
        lost,
        loss_pct
    ));

    // 4) 可选：视频首帧与 1.5s 真实视频流对照
    if include_video_probe {
        let t_open = Instant::now();
        let open_req_id = req_id;
        req_id += 1;
        let open_env = Envelope {
            req_id: open_req_id,
            msg: Some(envelope::Msg::OpenWindow(OpenWindow {
                window_id: DESKTOP_PRIMARY_ID,
                fit: FitMode::Fit as i32,
                max_level: RenderLevel::L1Hybrid as i32,
                max_fps: 144,
                view_only: true,
            })),
        };

        if ctl_tx.send(&open_env).await.is_ok() {
            // 等待 OpenWindowAck
            let ack_ok = tokio::time::timeout(Duration::from_secs(4), async {
                loop {
                    match ctl_rx.recv().await {
                        Ok(Some(Envelope {
                            req_id: rid,
                            msg: Some(envelope::Msg::OpenWindowAck(_)),
                        })) if rid == open_req_id => return true,
                        Ok(Some(Envelope {
                            req_id: rid,
                            msg: Some(envelope::Msg::Error(_)),
                        })) if rid == open_req_id => return false,
                        Ok(Some(_)) => continue,
                        _ => return false,
                    }
                }
            })
            .await
            .unwrap_or(false);

            if ack_ok {
                let open_ms = t_open.elapsed().as_secs_f64() * 1000.0;
                item.open_window_ms = Some(round1(open_ms));

                // 接收单向视频流，记录首帧 IDR 耗时与 1.5s 真实帧率
                let video_probe = tokio::time::timeout(Duration::from_secs(5), async {
                    loop {
                        match conn.accept_data().await {
                            Ok((StreamKind::Video, _id, mut rx)) => {
                                let mut first_ms: Option<f64> = None;
                                let mut first_kb: Option<f64> = None;
                                let mut frames = 0u32;
                                let mut bytes = 0u64;
                                let mut stream_start: Option<Instant> = None;
                                let sample_window = Duration::from_millis(1500);
                                loop {
                                    let remain = match stream_start {
                                        Some(s) => sample_window.saturating_sub(s.elapsed()),
                                        None => Duration::from_secs(3),
                                    };
                                    if remain.is_zero() {
                                        break;
                                    }
                                    match tokio::time::timeout(remain, rx.recv()).await {
                                        Ok(Ok(Some(DataFrame::Video(_h, au)))) => {
                                            if first_ms.is_none() {
                                                first_ms =
                                                    Some(t_open.elapsed().as_secs_f64() * 1000.0);
                                                first_kb = Some(au.len() as f64 / 1024.0);
                                                stream_start = Some(Instant::now());
                                            }
                                            frames += 1;
                                            bytes += au.len() as u64;
                                        }
                                        Ok(Ok(Some(_))) => continue,
                                        _ => break,
                                    }
                                }
                                let dur_s = stream_start
                                    .map(|s| s.elapsed().as_secs_f64().max(0.05))
                                    .unwrap_or(1.5);
                                return Some((first_ms, first_kb, frames, bytes, dur_s));
                            }
                            Ok(_) => continue,
                            Err(_) => return None,
                        }
                    }
                })
                .await
                .ok()
                .flatten();

                if let Some((first_ms, first_kb, frames, bytes, dur_s)) = video_probe {
                    item.first_idr_ms = first_ms.map(round1);
                    item.first_idr_kb = first_kb.map(round1);
                    item.video_frames = frames;
                    if frames > 0 {
                        let fps = frames as f64 / dur_s;
                        let kbps = (bytes as f64 * 8.0) / (dur_s * 1000.0);
                        item.video_fps = Some(round1(fps));
                        item.video_kbps = Some(round1(kbps));
                        steps.push(format!(
                            "✓ 视频首帧对照：OpenAck={:.1}ms · 首帧={:.1}ms ({:.1} KiB) · 1.5s真流={:.1} fps ({} 帧, {:.0} kbps)",
                            open_ms,
                            first_ms.unwrap_or(0.0),
                            first_kb.unwrap_or(0.0),
                            fps,
                            frames,
                            kbps
                        ));
                    } else {
                        steps.push(format!(
                            "⚠ 视频流已打开但 3s 内未收到首帧（OpenAck={open_ms:.1}ms）"
                        ));
                    }
                } else {
                    steps.push(format!(
                        "⚠ OpenWindowAck={open_ms:.1}ms，但等待视频数据流超时"
                    ));
                }

                // 主动关闭窗口，释放被控端 WGC 采集
                let _ = ctl_tx
                    .send(&Envelope {
                        req_id,
                        msg: Some(envelope::Msg::CloseWindow(CloseWindow {
                            window_id: DESKTOP_PRIMARY_ID,
                        })),
                    })
                    .await;
            } else {
                steps.push("⚠ OpenWindow 未返回 Ack（跳过视频首帧对照）".to_string());
            }
        }
    }

    conn.close(0, "speedtest complete");

    // 计算综合评分（平滑曲线：高 RTT 下仍保持清晰区分度，低延迟 + 高吞吐 + 低丢包得分最高）
    let p50 = item.rtt_p50_ms.unwrap_or(500.0);
    let mbps = item.throughput_mbps.unwrap_or(0.0);
    let latency_score = (100.0 / (1.0 + p50 / 150.0)).clamp(0.0, 100.0);
    let bw_score = ((mbps.min(200.0) / 200.0).sqrt() * 100.0).clamp(0.0, 100.0);
    let loss_factor = (1.0 - (item.loss_pct / 40.0).clamp(0.0, 0.65)).clamp(0.35, 1.0);
    item.score = round1(((latency_score * 0.55 + bw_score * 0.45) * loss_factor).clamp(1.0, 100.0));
    item.ok = true;
    item.error = None;
    item.steps = steps;
    item
}

fn format_opt_ms(v: Option<f64>) -> String {
    v.map(|x| format!("{x:.1}ms"))
        .unwrap_or_else(|| "-".to_string())
}

fn format_opt_mbps(v: Option<f64>) -> String {
    v.map(|x| format!("{x:.1}Mbps"))
        .unwrap_or_else(|| "-".to_string())
}

fn build_log_text(
    timestamp: &str,
    target_summary: &str,
    req: &RouteSpeedtestReqDto,
    items: &[RouteSpeedtestItemDto],
    best: Option<&RouteSpeedtestItemDto>,
) -> String {
    let mut out = String::with_capacity(4096);
    out.push_str("====================================================================\n");
    out.push_str("  RD 多方案真实连机纯测速报告 (Route Real-Connection Speedtest)\n");
    out.push_str("====================================================================\n");
    out.push_str(&format!("时间      : {timestamp}\n"));
    out.push_str(&format!(
        "控制端    : {} (OS={})\n",
        host_display_name(),
        std::env::consts::OS
    ));
    out.push_str(&format!("测试目标  : {target_summary}\n"));
    out.push_str(&format!(
        "测速参数  : RTT轮次={} · 吞吐块={}MiB · 含视频首帧对照={}\n",
        req.ping_count.clamp(5, 50),
        req.burst_mb.clamp(1, 16),
        if req.include_video_probe {
            "是"
        } else {
            "否"
        }
    ));
    if let Some(b) = best {
        out.push_str(&format!(
            "最优方案  : {} [{}] (评分 {:.1} | P50={} | 吞吐={})\n",
            b.label,
            b.actual_path,
            b.score,
            format_opt_ms(b.rtt_p50_ms),
            format_opt_mbps(b.throughput_mbps),
        ));
    } else {
        out.push_str("最优方案  : 无可用方案（所有候选均未连通或未配对）\n");
    }

    out.push_str("\n[1] 各方案横向对比表\n");
    out.push_str("--------------------------------------------------------------------\n");
    out.push_str("方案       | 状态 | 建连+握手  | RTT P50/P95      | 抖动    | 丢包   | 纯吞吐     | 视频首帧  | 1.5s帧率 | 实际路径\n");
    out.push_str("--------------------------------------------------------------------\n");
    for it in items {
        let status = if it.ok {
            "OK  "
        } else if it.skipped {
            "SKIP"
        } else {
            "FAIL"
        };
        let conn_hs = match (it.quic_connect_ms, it.hello_ms) {
            (Some(c), Some(h)) => format!("{c:.0}+{h:.0}ms"),
            (Some(c), None) => format!("{c:.0}+-ms"),
            _ => "-".to_string(),
        };
        let rtt = match (it.rtt_p50_ms, it.rtt_p95_ms) {
            (Some(p50), Some(p95)) => format!("{p50:.1}/{p95:.1}ms"),
            _ => "-".to_string(),
        };
        let jitter = format_opt_ms(it.jitter_ms);
        let loss = if it.ok {
            format!("{:.2}%", it.loss_pct)
        } else {
            "-".to_string()
        };
        let bw = format_opt_mbps(it.throughput_mbps);
        let idr = format_opt_ms(it.first_idr_ms);
        let fps = it
            .video_fps
            .map(|f| format!("{f:.1}fps"))
            .unwrap_or_else(|| "-".to_string());
        out.push_str(&format!(
            "{:<10} | {} | {:<10} | {:<16} | {:<7} | {:<6} | {:<10} | {:<9} | {:<8} | {}\n",
            it.scheme, status, conn_hs, rtt, jitter, loss, bw, idr, fps, it.actual_path
        ));
    }

    out.push_str("\n[2] 逐方案详细诊断日志\n");
    out.push_str("--------------------------------------------------------------------\n");
    for it in items {
        out.push_str(&format!(
            "\n>>> [{}] {} ({})\n",
            it.scheme.to_uppercase(),
            it.label,
            if it.ok {
                "成功"
            } else if it.skipped {
                "跳过"
            } else {
                "失败"
            }
        ));
        if !it.actual_path.is_empty() {
            out.push_str(&format!("    actual_path : {}\n", it.actual_path));
        }
        if let Some(ref e) = it.error
            && !e.is_empty()
        {
            out.push_str(&format!("    error       : {e}\n"));
        }
        for s in &it.steps {
            out.push_str(&format!("    {s}\n"));
        }
    }

    out.push_str("\n[3] 瓶颈初判提示\n");
    out.push_str("--------------------------------------------------------------------\n");
    for it in items.iter().filter(|x| x.ok) {
        let mut hints = Vec::new();
        if let (Some(p50), Some(idr)) = (it.rtt_p50_ms, it.first_idr_ms)
            && idr > p50 * 4.0 + 180.0
        {
            hints.push(format!(
                "首帧({idr:.0}ms)显著高于网络RTT({p50:.1}ms)，瓶颈偏被控端 WGC 采集/硬编首帧初始化"
            ));
        }
        if let Some(mbps) = it.throughput_mbps
            && mbps < 15.0
        {
            hints.push(format!(
                "纯网络下行吞吐仅 {mbps:.1}Mbps，建议检查中转带宽上限/MTU({})/丢包({:.2}%)",
                it.current_mtu, it.loss_pct
            ));
        }
        if it.loss_pct >= 1.0 {
            hints.push(format!(
                "QUIC 丢包率 {:.2}% 偏高，重传会导致画面延迟抖动，可测试开启 FEC 或切换链路",
                it.loss_pct
            ));
        }
        if let Some(j) = it.jitter_ms
            && j >= 10.0
        {
            hints.push(format!(
                "RTT 抖动 {j:.1}ms 偏大（可能存在 Wi-Fi 干扰或中转排队）"
            ));
        }
        if hints.is_empty() {
            out.push_str(&format!(
                "- [{}] 链路健康（P50={}，吞吐={}，丢包={:.2}%）\n",
                it.scheme,
                format_opt_ms(it.rtt_p50_ms),
                format_opt_mbps(it.throughput_mbps),
                it.loss_pct
            ));
        } else {
            out.push_str(&format!("- [{}] {}\n", it.scheme, hints.join("；")));
        }
    }
    out.push_str("====================================================================\n");
    out
}

fn parse_fingerprint_hex(hex: &str) -> Option<Fingerprint> {
    let h = hex.trim();
    if h.len() != 64 {
        return None;
    }
    let mut bytes = [0u8; 32];
    for (i, slot) in bytes.iter_mut().enumerate() {
        *slot = u8::from_str_radix(&h[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(Fingerprint(bytes))
}

/// Tauri 命令：对目标设备执行多方案真实连机纯测速，并返回完整可复制诊断日志。
#[tauri::command]
pub async fn lab_run_route_speedtest(
    req: RouteSpeedtestReqDto,
    state: State<'_, ConnManager>,
) -> Result<RouteSpeedtestReportDto, String> {
    let ping_count = req.ping_count.clamp(5, 50);
    let burst_mb = req.burst_mb.clamp(1, 16);

    // 解析目标设备信息（从 devices.json 读取已保存设备，并允许前端参数覆盖）
    let mut target_name = "自定义目标".to_string();
    let mut target_addr = req.target_addr.as_deref().unwrap_or("").trim().to_string();
    let mut relay_addr = req.relay_addr.as_deref().unwrap_or("").trim().to_string();
    let mut expected_fp: Option<Fingerprint> = None;

    if let Some(dev_id) = req.device_id.as_deref().filter(|s| !s.trim().is_empty())
        && let Ok(store) = DeviceStore::open(&state.data_dir().join("devices.json"))
        && let Some(entry) = store.by_id(dev_id)
    {
        target_name = entry.name.clone();
        if target_addr.is_empty() {
            target_addr = entry.addr.clone();
        }
        if relay_addr.is_empty()
            && let Some(r) = entry.relay.as_deref()
        {
            relay_addr = r.trim().to_string();
        }
        if let Some(fp) = parse_fingerprint_hex(&entry.fingerprint_hex) {
            expected_fp = Some(fp);
        }
    }

    if relay_addr.is_empty()
        && let Ok(Some(global_relay)) = get_relay_addr()
    {
        relay_addr = global_relay.trim().to_string();
    }

    let easytier_addr = req
        .easytier_addr
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_string();

    let schemes: Vec<String> = if req.schemes.is_empty() {
        vec![
            "direct".into(),
            "punch".into(),
            "relay".into(),
            "easytier".into(),
        ]
    } else {
        req.schemes.clone()
    };

    let mut items: Vec<RouteSpeedtestItemDto> = Vec::with_capacity(schemes.len());

    // 预先解析中继地址，供 direct 去重与 punch/relay 共用
    let resolved_relay: Option<SocketAddr> = if !relay_addr.is_empty() {
        resolve_relay_socket(&relay_addr).await.ok()
    } else {
        None
    };

    for scheme in &schemes {
        match scheme.as_str() {
            "direct" => {
                let mut steps = Vec::new();
                if target_addr.is_empty() {
                    steps.push("未填写目标直连 IP，跳过直连方案".to_string());
                    items.push(make_failed_or_skipped(
                        "direct",
                        true,
                        "-".into(),
                        "未填写目标 IP".into(),
                        steps,
                    ));
                    continue;
                }
                let sock = match resolve_addr(&target_addr, DEFAULT_AGENT_PORT).await {
                    Ok(s) => s,
                    Err(e) => {
                        let msg = format!("地址解析失败（{target_addr}）：{e:#}");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "direct",
                            false,
                            target_addr.clone(),
                            msg,
                            steps,
                        ));
                        continue;
                    }
                };
                if sock.ip().is_loopback() {
                    let msg = format!(
                        "目标地址 {sock} 为本机回环地址（此前通过 Iroh/本地代理连接写入），已跳过直连测速以免测到自己"
                    );
                    steps.push(msg.clone());
                    items.push(make_failed_or_skipped(
                        "direct",
                        true,
                        sock.to_string(),
                        msg,
                        steps,
                    ));
                    continue;
                }
                if resolved_relay == Some(sock) {
                    let msg = format!("目标地址 {sock} 本身即中转服务器，跳过直连");
                    steps.push(msg.clone());
                    items.push(make_failed_or_skipped(
                        "direct",
                        true,
                        sock.to_string(),
                        msg,
                        steps,
                    ));
                    continue;
                }
                let t0 = Instant::now();
                match tokio::time::timeout(
                    Duration::from_millis(3000),
                    rd_transport::connect(sock, state.identity(), expected_fp),
                )
                .await
                {
                    Ok(Ok(conn)) => {
                        let connect_ms = t0.elapsed().as_secs_f64() * 1000.0;
                        let path = format!("direct ({sock})");
                        steps.push(format!("✓ QUIC 直连握手成功：{connect_ms:.1} ms ({sock})"));
                        let res = run_speedtest_on_conn(
                            "direct",
                            path,
                            connect_ms,
                            conn,
                            &state,
                            ping_count,
                            burst_mb,
                            req.include_video_probe,
                            steps,
                        )
                        .await;
                        items.push(res);
                    }
                    Ok(Err(e)) => {
                        let msg = format!("QUIC 直连失败：{e:#}");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "direct",
                            false,
                            sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                    Err(_) => {
                        let msg = format!("QUIC 直连超时（>3000ms，{sock} 不可直达）");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "direct",
                            false,
                            sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                }
            }

            "punch" => {
                let mut steps = Vec::new();
                let Some(relay_sock) = resolved_relay else {
                    let msg = "未配置自建中转服务器地址（rd-relay），跳过打洞测速".to_string();
                    steps.push(msg.clone());
                    items.push(make_failed_or_skipped(
                        "punch",
                        true,
                        "-".into(),
                        msg,
                        steps,
                    ));
                    continue;
                };
                let Some(target_fp) = expected_fp else {
                    let msg =
                        "未选择已配对设备（缺少目标指纹），无法通过 rd-relay 发起打洞".to_string();
                    steps.push(msg.clone());
                    items.push(make_failed_or_skipped(
                        "punch",
                        true,
                        relay_sock.to_string(),
                        msg,
                        steps,
                    ));
                    continue;
                };
                let t0 = Instant::now();
                match tokio::time::timeout(
                    Duration::from_secs(10),
                    rd_transport::connect_via_punch_only(
                        relay_sock,
                        target_fp,
                        state.identity(),
                        Some(target_fp),
                    ),
                )
                .await
                {
                    Ok(Ok((conn, candidates))) => {
                        let connect_ms = t0.elapsed().as_secs_f64() * 1000.0;
                        let path = format!("P2P-Direct (via {relay_sock})");
                        steps.push(format!(
                            "✓ 纯 P2P 打洞成功：{connect_ms:.1} ms · 被控端候选={candidates:?}"
                        ));
                        let res = run_speedtest_on_conn(
                            "punch",
                            path,
                            connect_ms,
                            conn,
                            &state,
                            ping_count,
                            burst_mb,
                            req.include_video_probe,
                            steps,
                        )
                        .await;
                        items.push(res);
                    }
                    Ok(Err(e)) => {
                        let msg = format!("{e:#}");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "punch",
                            false,
                            relay_sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                    Err(_) => {
                        let msg = "纯 P2P 打洞超时（>10s，可能为双对称 NAT 或防火墙拦截 UDP）"
                            .to_string();
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "punch",
                            false,
                            relay_sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                }
            }

            "relay" => {
                let mut steps = Vec::new();
                let Some(relay_sock) = resolved_relay else {
                    let msg = "未配置自建中转服务器地址（rd-relay），跳过纯中转测速".to_string();
                    steps.push(msg.clone());
                    items.push(make_failed_or_skipped(
                        "relay",
                        true,
                        "-".into(),
                        msg,
                        steps,
                    ));
                    continue;
                };
                let Some(target_fp) = expected_fp else {
                    let msg =
                        "未选择已配对设备（缺少目标指纹），无法通过 rd-relay 中转连接".to_string();
                    steps.push(msg.clone());
                    items.push(make_failed_or_skipped(
                        "relay",
                        true,
                        relay_sock.to_string(),
                        msg,
                        steps,
                    ));
                    continue;
                };
                let t0 = Instant::now();
                match tokio::time::timeout(
                    Duration::from_secs(10),
                    rd_transport::connect_via_relay_only(
                        relay_sock,
                        target_fp,
                        state.identity(),
                        Some(target_fp),
                    ),
                )
                .await
                {
                    Ok(Ok(conn)) => {
                        let connect_ms = t0.elapsed().as_secs_f64() * 1000.0;
                        let path = format!("pure-relay ({relay_sock})");
                        steps.push(format!(
                            "✓ 纯中转 QUIC 建连成功：{connect_ms:.1} ms ({relay_sock})"
                        ));
                        let res = run_speedtest_on_conn(
                            "relay",
                            path,
                            connect_ms,
                            conn,
                            &state,
                            ping_count,
                            burst_mb,
                            req.include_video_probe,
                            steps,
                        )
                        .await;
                        items.push(res);
                    }
                    Ok(Err(e)) => {
                        let msg = format!("纯中转连接失败：{e:#}");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "relay",
                            false,
                            relay_sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                    Err(_) => {
                        let msg = "纯中转连接超时（>10s）".to_string();
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "relay",
                            false,
                            relay_sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                }
            }

            "easytier" => {
                let mut steps = Vec::new();
                if easytier_addr.is_empty() {
                    let msg = "未填写目标 EasyTier 虚拟 IP（如 10.126.x.x），跳过 EasyTier 测速"
                        .to_string();
                    steps.push(msg.clone());
                    items.push(make_failed_or_skipped(
                        "easytier",
                        true,
                        "-".into(),
                        msg,
                        steps,
                    ));
                    continue;
                }
                let sock = match resolve_addr(&easytier_addr, DEFAULT_AGENT_PORT).await {
                    Ok(s) => s,
                    Err(e) => {
                        let msg = format!("EasyTier 地址解析失败（{easytier_addr}）：{e:#}");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "easytier",
                            false,
                            easytier_addr.clone(),
                            msg,
                            steps,
                        ));
                        continue;
                    }
                };
                let t0 = Instant::now();
                match tokio::time::timeout(
                    Duration::from_secs(4),
                    rd_transport::connect(sock, state.identity(), expected_fp),
                )
                .await
                {
                    Ok(Ok(conn)) => {
                        let connect_ms = t0.elapsed().as_secs_f64() * 1000.0;
                        let path = format!("easytier ({sock})");
                        steps.push(format!(
                            "✓ EasyTier QUIC 建连成功：{connect_ms:.1} ms ({sock})"
                        ));
                        let res = run_speedtest_on_conn(
                            "easytier",
                            path,
                            connect_ms,
                            conn,
                            &state,
                            ping_count,
                            burst_mb,
                            req.include_video_probe,
                            steps,
                        )
                        .await;
                        items.push(res);
                    }
                    Ok(Err(e)) => {
                        let msg = format!("EasyTier 连接失败：{e:#}");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "easytier",
                            false,
                            sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                    Err(_) => {
                        let msg = format!("EasyTier 连接超时（>4000ms，{sock}）");
                        steps.push(format!("✗ {msg}"));
                        items.push(make_failed_or_skipped(
                            "easytier",
                            false,
                            sock.to_string(),
                            msg,
                            steps,
                        ));
                    }
                }
            }

            other => {
                items.push(make_failed_or_skipped(
                    other,
                    true,
                    "-".into(),
                    format!("不支持的方案：{other}"),
                    vec![format!("跳过未知方案：{other}")],
                ));
            }
        }
    }

    let best = items
        .iter()
        .filter(|x| x.ok)
        .max_by(|a, b| a.score.total_cmp(&b.score));

    let epoch_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let timestamp = format!("unix:{epoch_secs}");
    let target_summary = format!(
        "{} | target={} | relay={} | easytier={}",
        target_name,
        if target_addr.is_empty() {
            "-"
        } else {
            &target_addr
        },
        if relay_addr.is_empty() {
            "-"
        } else {
            &relay_addr
        },
        if easytier_addr.is_empty() {
            "-"
        } else {
            &easytier_addr
        },
    );

    let summary_verdict = match best {
        Some(b) => format!(
            "推荐「{}」（{}）：P50={}，纯吞吐={}，丢包={:.2}%，视频首帧={}",
            b.label,
            b.actual_path,
            format_opt_ms(b.rtt_p50_ms),
            format_opt_mbps(b.throughput_mbps),
            b.loss_pct,
            format_opt_ms(b.first_idr_ms),
        ),
        None => {
            "本次测速无可用方案，请查看下方日志排查原因（常见：未配对/防火墙/中转离线）".to_string()
        }
    };

    let log_text = build_log_text(&timestamp, &target_summary, &req, &items, best);

    Ok(RouteSpeedtestReportDto {
        timestamp,
        target_summary,
        best_scheme: best.map(|b| b.scheme.clone()),
        best_label: best.map(|b| b.label.clone()),
        summary_verdict,
        items,
        log_text,
    })
}

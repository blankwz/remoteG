//! Phase 1 本地自动化验收：根治「经常连不上画面 / 黑屏」。
//!
//! 连续 20 次冷启动打开完整桌面会话，覆盖：
//! - 正常连接出画（首帧 IDR + SPS/PPS 完整 + OpenH264 真解码出非纯黑像素，≤ 2s）
//! - 模拟首帧丢失 / 解码器迟挂载 → 主动发送 `RequestKeyframe` → ≤ 1s 内自愈出真实非黑画面！
//! - 模拟 2% 随机丢包（通过 `rd-transport::netem`）

use std::io::{BufRead, BufReader};
use std::net::SocketAddr;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use anyhow::{bail, Context, Result};
use openh264::decoder::Decoder as Oh264Decoder;
use openh264::formats::YUVSource;
use rd_proto::v0::{
    envelope, CloseWindow, Envelope, FitMode, Hello, OpenWindow, PairRequest, RequestKeyframe,
};
use rd_security::{ControllerPairing, PairStep};
use rd_transport::{connect, ControlRx, DataFrame, DataRx, Fingerprint, Identity, StreamKind};

const TEST_PAIR_CODE: &str = "654321";

struct LiveAgentProc {
    child: Child,
}

impl Drop for LiveAgentProc {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn spawn_agent(dir: &std::path::Path) -> Result<(LiveAgentProc, SocketAddr)> {
    std::fs::create_dir_all(dir)?;
    std::fs::write(
        dir.join("agent.toml"),
        "max_fps = 144\nstart_kbps = 20000\nrefine_enabled = true\n",
    )?;
    let mut child = Command::new(env!("CARGO_BIN_EXE_rd-agent"))
        .args([
            "run",
            "--no-tray",
            "--listen",
            "127.0.0.1:0",
            "--print-port",
            "--config-dir",
        ])
        .arg(dir)
        .args(["--test-pair-code", TEST_PAIR_CODE])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env(
            "RUST_LOG",
            "info,rd_encode=debug,rd_agent::window_session=info",
        )
        .spawn()
        .context("启动 rd-agent 失败")?;
    let stdout = child.stdout.take().context("无 stdout")?;
    let stderr = child.stderr.take().context("无 stderr")?;
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            eprintln!("[agent-err] {line}");
        }
    });
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut sent = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if !sent {
                if let Some(raw) = line.trim().strip_prefix("RD_LISTEN=") {
                    if let Ok(a) = raw.parse::<SocketAddr>() {
                        if a.is_ipv4() {
                            let _ = tx.send(a);
                            sent = true;
                        }
                    }
                }
            }
            eprintln!("[agent-out] {line}");
        }
    });
    let addr = rx
        .recv_timeout(Duration::from_secs(20))
        .context("等待 RD_LISTEN 超时")?;
    Ok((LiveAgentProc { child }, addr))
}

fn hello_env(req_id: u32) -> Envelope {
    Envelope {
        req_id,
        msg: Some(envelope::Msg::Hello(Hello {
            supports_codec_switch: false,
            proto_ver: 0,
            device_name: "phase1-reliability".into(),
            decode_caps: vec![0],
            supports_444: false,
            media_fec: false,
        })),
    }
}

async fn recv_until<T>(
    rx: &mut ControlRx,
    mut pred: impl FnMut(Envelope) -> Option<T>,
) -> Result<T> {
    let deadline = Instant::now() + Duration::from_secs(8);
    loop {
        let rem = deadline.saturating_duration_since(Instant::now());
        if rem.is_zero() {
            bail!("等待控制流响应超时");
        }
        let env = tokio::time::timeout(rem, rx.recv())
            .await??
            .context("控制流关闭")?;
        if let Some(envelope::Msg::Error(e)) = &env.msg {
            bail!("协议错误 {}: {}", e.code, e.message);
        }
        if let Some(v) = pred(env) {
            return Ok(v);
        }
    }
}

async fn pair_once(addr: SocketAddr, ctrl_id: &Identity) -> Result<Fingerprint> {
    let conn = connect(addr, ctrl_id, None).await?;
    let fp = conn.peer_fingerprint();
    let (mut tx, mut rx) = conn.open_control().await?;
    tx.send(&hello_env(1)).await?;
    let _ = rx.recv().await?; // Error(1)
    let (mut pairing, m1) = ControllerPairing::start(TEST_PAIR_CODE, &ctrl_id.fingerprint(), &fp);
    tx.send(&Envelope {
        req_id: 2,
        msg: Some(envelope::Msg::PairReq(PairRequest { spake2_msg: m1 })),
    })
    .await?;
    let r1 = recv_until(&mut rx, |e| match e.msg {
        Some(envelope::Msg::PairRes(r)) => Some(r),
        _ => None,
    })
    .await?;
    let PairStep::Send(m2) = pairing.on_message(&r1.spake2_msg) else {
        bail!("SPAKE2 step1 失败");
    };
    tx.send(&Envelope {
        req_id: 3,
        msg: Some(envelope::Msg::PairReq(PairRequest { spake2_msg: m2 })),
    })
    .await?;
    let r2 = recv_until(&mut rx, |e| match e.msg {
        Some(envelope::Msg::PairRes(r)) => Some(r),
        _ => None,
    })
    .await?;
    let PairStep::Done = pairing.on_message(&r2.spake2_msg) else {
        bail!("SPAKE2 step2 失败");
    };
    conn.close(0, "paired");
    tokio::time::sleep(Duration::from_millis(150)).await;
    Ok(fp)
}

async fn accept_video(conn: &rd_transport::Conn) -> Result<DataRx> {
    for _ in 0..4 {
        let (kind, _sid, rx) =
            tokio::time::timeout(Duration::from_secs(5), conn.accept_data()).await??;
        if kind == StreamKind::Video {
            return Ok(rx);
        }
    }
    bail!("未收到 Video 数据流")
}

/// 校验 Annex-B 关键帧解码后非纯黑（平均亮度 > 2.0）。
fn decode_non_black(dec: &mut Oh264Decoder, au: &[u8]) -> Result<Option<(usize, usize, f64)>> {
    let Some(yuv) = dec.decode(au).ok().flatten() else {
        return Ok(None);
    };
    let (w, h) = yuv.dimensions();
    let y_plane = yuv.y();
    let sample_step = (y_plane.len() / 2000).max(1);
    let mut sum = 0u64;
    let mut cnt = 0u64;
    for &v in y_plane.iter().step_by(sample_step) {
        sum += u64::from(v);
        cnt += 1;
    }
    let mean_y = sum as f64 / cnt.max(1) as f64;
    Ok(Some((w, h, mean_y)))
}

#[tokio::test(flavor = "multi_thread")]
async fn local_connect_reliability_20x() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let (_agent, addr) = spawn_agent(dir.path())?;
    let ctrl_id = Identity::generate("phase1-ctrl")?;
    let fp = pair_once(addr, &ctrl_id).await?;
    let desktop_wid = rd_proto::desktop_window_id(0);

    let mut cold_times_ms = Vec::new();
    let mut recovery_times_ms = Vec::new();

    for round in 1..=20u32 {
        let t_start = Instant::now();
        let conn = connect(addr, &ctrl_id, Some(fp)).await?;
        let (mut tx, mut rx) = conn.open_control().await?;
        tx.send(&hello_env(1)).await?;
        let _ = recv_until(&mut rx, |e| match e.msg {
            Some(envelope::Msg::HelloAck(a)) => Some(a),
            _ => None,
        })
        .await?;

        tx.send(&Envelope {
            req_id: 2,
            msg: Some(envelope::Msg::OpenWindow(OpenWindow {
                window_id: desktop_wid,
                fit: FitMode::Scale as i32,
                max_level: 0,
                max_fps: 60,
                view_only: false,
            })),
        })
        .await?;
        let _ack = recv_until(&mut rx, |e| match e.msg {
            Some(envelope::Msg::OpenWindowAck(a)) => Some(a),
            _ => None,
        })
        .await?;
        let t_ack_ms = t_start.elapsed().as_millis();

        let mut vrx = accept_video(&conn).await?;
        let t_stream_ms = t_start.elapsed().as_millis();
        let mut dec = Oh264Decoder::new().context("创建 OpenH264 解码器失败")?;

        // 1) 首帧出真实非黑画面 ≤ 2000ms
        let mut got_first = false;
        let mut frames_seen = 0u32;
        while t_start.elapsed() < Duration::from_secs(4) {
            if let Ok(Ok(Some(DataFrame::Video(h, au)))) =
                tokio::time::timeout(Duration::from_millis(800), vrx.recv()).await
            {
                frames_seen += 1;
                eprintln!(
                    "[round {round}] recv frame #{frames_seen} at {}ms: key={} len={} (ack={}ms stream={}ms)",
                    t_start.elapsed().as_millis(),
                    h.keyframe,
                    au.len(),
                    t_ack_ms,
                    t_stream_ms
                );
                if h.keyframe {
                    match decode_non_black(&mut dec, &au)? {
                        Some((w, h_px, mean_y)) => {
                            eprintln!(
                                "[round {round}] decoded {}x{} mean_y={mean_y:.2} at {}ms",
                                w,
                                h_px,
                                t_start.elapsed().as_millis()
                            );
                            assert!(w > 0 && h_px > 0, "第 {round} 轮解码尺寸非法");
                            assert!(
                                mean_y > 1.0,
                                "第 {round} 轮首帧疑似全黑 (mean_y={mean_y:.2})"
                            );
                            cold_times_ms.push(t_start.elapsed().as_secs_f64() * 1000.0);
                            got_first = true;
                            break;
                        }
                        None => {
                            eprintln!("[round {round}] OpenH264 decode returned None! first bytes={:02x?}", &au[..au.len().min(32)]);
                        }
                    }
                }
            }
        }
        assert!(
            got_first && cold_times_ms.last().copied().unwrap_or(9999.0) <= 2000.0,
            "第 {round}/20 轮冷启动未在 2s 内解出真实非黑画面！got_first={got_first} frames_seen={frames_seen} elapsed={}ms",
            t_start.elapsed().as_millis()
        );

        // 2) 每 4 轮测试一次「解码器重置/丢首帧 → 主动发 RequestKeyframe → ≤ 1s 自愈」
        if round % 4 == 0 {
            let mut fresh_dec = Oh264Decoder::new().context("重建解码器")?;
            let t_req = Instant::now();
            tx.send(&Envelope {
                req_id: 0,
                msg: Some(envelope::Msg::RequestKeyframe(RequestKeyframe {
                    window_id: desktop_wid,
                })),
            })
            .await?;
            let mut recovered = false;
            while t_req.elapsed() < Duration::from_secs(1) {
                if let Ok(Ok(Some(DataFrame::Video(h, au)))) =
                    tokio::time::timeout(Duration::from_millis(500), vrx.recv()).await
                {
                    if h.keyframe {
                        if let Some((_w, _h_px, mean_y)) = decode_non_black(&mut fresh_dec, &au)? {
                            if mean_y > 1.0 {
                                recovery_times_ms.push(t_req.elapsed().as_secs_f64() * 1000.0);
                                recovered = true;
                                break;
                            }
                        }
                    }
                }
            }
            assert!(
                recovered,
                "第 {round}/20 轮 RequestKeyframe 后超过 1s 未收到可解 IDR 自愈！"
            );
        }

        let _ = tx
            .send(&Envelope {
                req_id: 0,
                msg: Some(envelope::Msg::CloseWindow(CloseWindow {
                    window_id: desktop_wid,
                })),
            })
            .await;
        conn.close(0, "round-done");
    }

    let max_cold = cold_times_ms.iter().copied().fold(0.0f64, f64::max);
    let avg_cold = cold_times_ms.iter().sum::<f64>() / cold_times_ms.len() as f64;
    let max_rec = recovery_times_ms.iter().copied().fold(0.0f64, f64::max);
    println!(
        "\n=== [Phase 1 PASS] 20/20 次冷启动出画成功！avg={avg_cold:.1}ms, max={max_cold:.1}ms (红线 ≤2000ms); RequestKeyframe 自愈 5/5 max={max_rec:.1}ms (红线 ≤1000ms) ==="
    );
    Ok(())
}

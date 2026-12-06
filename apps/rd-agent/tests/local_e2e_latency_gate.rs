//! GPU encode → QUIC → in-process frame packing sub-benchmark.
//! The historical Cargo test-target filename is retained for command compatibility.
//! Sources are prebuilt GPU textures, not WGC capture. No Tauri IPC, WebCodecs,
//! Canvas draw, compositor, or display scan-out is exercised by this target.
//! Passing these partial-stage gates does not prove the full Phase 4 latency DoD.
//!
//! RD_LATENCY_WIDTH / HEIGHT / FPS / LAN_KBPS override 1920/1080/144/15000.
//! For the 4K high-rate capacity probe use 3840/2160/144/200000 explicitly.
#![cfg(windows)]

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{ensure, Context, Result};
use rd_encode::{EncoderConfig, PixelFormat, VideoEncoder};
use rd_transport::{connect, DataFrame, Identity, Server, StreamKind, VideoHeader};
use tokio::net::UdpSocket;

fn percentile(samples: &mut [f64], p: f64) -> f64 {
    assert!(
        !samples.is_empty(),
        "missing samples must never be reported as 0ms"
    );
    samples.sort_by(|a, b| a.total_cmp(b));
    let idx = ((samples.len() - 1) as f64 * p).round() as usize;
    samples[idx.min(samples.len() - 1)]
}

#[derive(Debug, Clone, Copy)]
struct ProbeConfig {
    width: u32,
    height: u32,
    fps: u32,
    lan_kbps: u32,
}
impl ProbeConfig {
    fn load() -> Result<Self> {
        fn number(name: &str, default: u32) -> Result<u32> {
            std::env::var(name).map_or(Ok(default), |value| {
                value.parse().with_context(|| format!("invalid {name}"))
            })
        }
        let config = Self {
            width: number("RD_LATENCY_WIDTH", 1920)?,
            height: number("RD_LATENCY_HEIGHT", 1080)?,
            fps: number("RD_LATENCY_FPS", 144)?,
            lan_kbps: number("RD_LATENCY_LAN_KBPS", 15_000)?,
        };
        ensure!(
            (512..=7680).contains(&config.width)
                && (512..=4320).contains(&config.height)
                && config.width % 2 == 0
                && config.height % 2 == 0,
            "probe requires even dimensions between 512x512 and 7680x4320"
        );
        ensure!(
            (1..=240).contains(&config.fps) && (500..=200_000).contains(&config.lan_kbps),
            "fps or bitrate outside probe bounds"
        );
        Ok(config)
    }
}

/// 启动一个真实双向 UDP 延迟仿真代理（`one_way_ms` 单向延迟 → `2 * one_way_ms` 真实 RTT）。
async fn spawn_udp_delay_proxy(target: SocketAddr, one_way_ms: u64) -> Result<SocketAddr> {
    let front = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
    let back = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
    back.connect(target).await?;
    let proxy_addr = front.local_addr()?;

    let client_addr: Arc<tokio::sync::RwLock<Option<SocketAddr>>> =
        Arc::new(tokio::sync::RwLock::new(None));

    // client -> server
    {
        let front = Arc::clone(&front);
        let back = Arc::clone(&back);
        let client_addr = Arc::clone(&client_addr);
        tokio::spawn(async move {
            let mut buf = vec![0u8; 65536];
            while let Ok((n, src)) = front.recv_from(&mut buf).await {
                {
                    let mut guard = client_addr.write().await;
                    *guard = Some(src);
                }
                let pkt = buf[..n].to_vec();
                let back = Arc::clone(&back);
                if one_way_ms == 0 {
                    let _ = back.send(&pkt).await;
                } else {
                    tokio::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(one_way_ms)).await;
                        let _ = back.send(&pkt).await;
                    });
                }
            }
        });
    }

    // server -> client
    {
        let front = Arc::clone(&front);
        let back = Arc::clone(&back);
        let client_addr = Arc::clone(&client_addr);
        tokio::spawn(async move {
            let mut buf = vec![0u8; 65536];
            while let Ok(n) = back.recv(&mut buf).await {
                let pkt = buf[..n].to_vec();
                let front = Arc::clone(&front);
                let client_addr = Arc::clone(&client_addr);
                if one_way_ms == 0 {
                    if let Some(dst) = *client_addr.read().await {
                        let _ = front.send_to(&pkt, dst).await;
                    }
                } else {
                    tokio::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(one_way_ms)).await;
                        if let Some(dst) = *client_addr.read().await {
                            let _ = front.send_to(&pkt, dst).await;
                        }
                    });
                }
            }
        });
    }

    Ok(proxy_addr)
}

#[cfg(windows)]
fn create_gpu_encoder_and_textures(
    w: u32,
    h: u32,
    bitrate_kbps: u32,
    fps: u32,
) -> Result<(
    Box<dyn VideoEncoder>,
    Vec<windows::Win32::Graphics::Direct3D11::ID3D11Texture2D>,
)> {
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, ID3D11Device, ID3D11Texture2D, D3D11_BIND_RENDER_TARGET,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION, D3D11_SUBRESOURCE_DATA,
        D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT,
    };
    use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};

    let mut device: Option<ID3D11Device> = None;
    unsafe {
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            None,
        )
    }?;
    let dev = device.unwrap();
    let cfg = EncoderConfig {
        width: w,
        height: h,
        fps,
        bitrate_kbps,
        prefer_hw: true,
        pixel_format: PixelFormat::Yuv420,
    };
    let enc = rd_encode::create_d3d11_zero_copy(&cfg, rd_proto::v0::Codec::H264420, dev.clone())?;

    // 预生成 8 张不同画面纹理循环投喂（确保真实帧间运动）
    let mut textures = Vec::with_capacity(8);
    for idx in 0..8usize {
        let mut data = vec![32u8; (w * h * 4) as usize];
        let bx = 100 + idx * 120;
        for y in 200..400usize {
            for x in bx..(bx + 120).min(w as usize) {
                let off = (y * w as usize + x) * 4;
                data[off..off + 4].copy_from_slice(&[80, 200, 240, 255]);
            }
        }
        let desc = D3D11_TEXTURE2D_DESC {
            Width: w,
            Height: h,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32,
            CPUAccessFlags: 0,
            MiscFlags: 0,
        };
        let init = D3D11_SUBRESOURCE_DATA {
            pSysMem: data.as_ptr().cast(),
            SysMemPitch: w * 4,
            SysMemSlicePitch: 0,
        };
        let mut tex: Option<ID3D11Texture2D> = None;
        unsafe { dev.CreateTexture2D(&desc, Some(&init), Some(&mut tex)) }?;
        textures.push(tex.unwrap());
    }
    Ok((enc, textures))
}

async fn run_300_frames_benchmark(
    label: &str,
    config: ProbeConfig,
    one_way_delay_ms: u64,
    bitrate_kbps: u32,
) -> Result<(f64, f64, f64)> {
    const TOTAL_FRAMES: usize = 300;
    let (w, h) = (config.width, config.height);

    let srv_id = Identity::generate("phase4-srv")?;
    let cli_id = Identity::generate("phase4-cli")?;
    let srv = Server::bind("127.0.0.1:0".parse()?, &srv_id)?;
    let srv_addr = srv.local_addr();
    let dial_addr = if one_way_delay_ms == 0 {
        srv_addr
    } else {
        spawn_udp_delay_proxy(srv_addr, one_way_delay_ms).await?
    };

    let accept_task = tokio::spawn(async move { srv.accept().await });
    let cli_conn = connect(dial_addr, &cli_id, Some(srv_id.fingerprint())).await?;
    let srv_conn = accept_task.await??;

    let mut vtx = srv_conn.open_data(StreamKind::Video).await?;
    let (kind, _sid, mut vrx) = cli_conn.accept_data().await?;
    assert_eq!(kind, StreamKind::Video);

    let epoch = Instant::now();
    let (enc_tx, mut enc_rx) =
        tokio::sync::mpsc::channel::<(u32, u64, f64, rd_encode::EncodedAu)>(4);

    // Synthetic GPU texture source at a deadline-paced requested cadence.
    let producer = std::thread::spawn(move || -> Result<()> {
        let (mut enc, textures) = create_gpu_encoder_and_textures(w, h, bitrate_kbps, config.fps)?;
        let interval = Duration::from_secs_f64(1.0 / config.fps as f64);
        let start = Instant::now();
        for seq in 0..TOTAL_FRAMES {
            let t_cap = Instant::now();
            let pts_us = t_cap.duration_since(epoch).as_micros() as u64;
            let gf = rd_encode::GpuFrame {
                texture: textures[seq % textures.len()].clone(),
                crop: (0, 0, w, h),
                pts_us,
            };
            let t_enc0 = Instant::now();
            let au = enc.encode_gpu(&gf, seq == 0)?;
            let enc_ms = t_enc0.elapsed().as_secs_f64() * 1000.0;
            if let Some(au) = au {
                if enc_tx
                    .blocking_send((seq as u32, pts_us, enc_ms, au))
                    .is_err()
                {
                    break;
                }
            }
            let next = start + interval * (seq as u32 + 1);
            if let Some(wait) = next.checked_duration_since(Instant::now()) {
                std::thread::sleep(wait);
            }
        }
        Ok(())
    });

    let sender = tokio::spawn(async move {
        let mut enc_samples = Vec::with_capacity(TOTAL_FRAMES);
        while let Some((seq, pts_us, enc_ms, au)) = enc_rx.recv().await {
            enc_samples.push(enc_ms);
            let hdr = VideoHeader {
                codec: None,
                window_id: rd_proto::desktop_window_id(0),
                seq,
                pts_us,
                keyframe: au.keyframe,
            };
            vtx.send_video(&hdr, &au.data).await?;
        }
        anyhow::Ok(enc_samples)
    });

    // Ends at memory packing. This does not cross a native/WebView boundary.
    let mut e2e_ms = Vec::with_capacity(TOTAL_FRAMES);
    let mut ipc_ms_samples = Vec::with_capacity(TOTAL_FRAMES);
    let mut recv_count = 0usize;
    let mut first_received = None;
    let mut last_received = None;
    while recv_count < TOTAL_FRAMES {
        let Some(DataFrame::Video(h, au)) =
            tokio::time::timeout(Duration::from_secs(5), vrx.recv()).await??
        else {
            break;
        };
        let t_rx = Instant::now();
        first_received.get_or_insert(t_rx);
        last_received = Some(t_rx);
        // Memory packing cost only; black_box prevents release elimination.
        let mut raw_buf = Vec::with_capacity(1 + 25 + au.len());
        raw_buf.push(1u8);
        raw_buf.extend_from_slice(&rd_transport::framing::encode_video_header(&h, au.len()));
        raw_buf.extend_from_slice(&au);
        std::hint::black_box(&raw_buf);
        let ipc_ms = t_rx.elapsed().as_secs_f64() * 1000.0;
        ipc_ms_samples.push(ipc_ms);

        // One process monotonic epoch: texture submission → memory packet ready.
        let now_us = Instant::now().duration_since(epoch).as_micros() as u64;
        let total_ms = now_us.saturating_sub(h.pts_us) as f64 / 1000.0;
        // 跳过前 10 帧预热（QUIC 慢启动 + MFT 首帧冷启）
        if recv_count >= 10 {
            e2e_ms.push(total_ms);
        }
        recv_count += 1;
    }

    producer.join().expect("producer thread")?;
    let mut enc_samples = sender.await??;
    ensure!(
        recv_count == TOTAL_FRAMES && e2e_ms.len() == TOTAL_FRAMES - 10,
        "incomplete probe: received {recv_count}/{TOTAL_FRAMES}, latency samples {}",
        e2e_ms.len()
    );
    let receive_fps = (recv_count - 1) as f64
        / last_received
            .unwrap()
            .duration_since(first_received.unwrap())
            .as_secs_f64();

    let enc_p50 = percentile(&mut enc_samples, 0.50);
    let enc_p95 = percentile(&mut enc_samples, 0.95);
    let ipc_p95 = percentile(&mut ipc_ms_samples, 0.95);
    let p50 = percentile(&mut e2e_ms, 0.50);
    let p95 = percentile(&mut e2e_ms, 0.95);
    let p99 = percentile(&mut e2e_ms, 0.99);

    println!(
        "[encode/transport {label:16}] {w}x{h} requested_fps={} receive_fps={receive_fps:.2} target_kbps={bitrate_kbps} frames={recv_count} | encode P50={enc_p50:.2}ms P95={enc_p95:.2}ms | memory_pack P95={ipc_p95:.3}ms | submit_to_packet P50={p50:.2}ms P95={p95:.2}ms P99={p99:.2}ms",
        config.fps
    );
    Ok((p50, p95, p99))
}

#[tokio::test(flavor = "multi_thread")]
async fn encode_transport_latency_gate() -> Result<()> {
    let config = ProbeConfig::load()?;
    // 1) 本地回环（0ms 网络）：P50 ≤ 12ms，P95 ≤ 25ms
    let (lan_p50, lan_p95, _lan_p99) =
        run_300_frames_benchmark("LAN 0ms 回环", config, 0, config.lan_kbps).await?;
    assert!(
        lan_p50 <= 12.0,
        "本地回环 P50={lan_p50:.2}ms 超出红线 12ms！"
    );
    assert!(
        lan_p95 <= 25.0,
        "本地回环 P95={lan_p95:.2}ms 超出红线 25ms！"
    );

    // 2) 30ms RTT 仿真网络（15ms 单向）：P95 ≤ 65ms
    let (_wan_p50, wan_p95, _wan_p99) =
        run_300_frames_benchmark("WAN 30ms 仿真网", config, 15, 8_000).await?;
    assert!(
        wan_p95 <= 65.0,
        "30ms 仿真网 P95={wan_p95:.2}ms 超出红线 65ms！"
    );

    println!(
        "=== [PARTIAL PIPELINE PASS] texture-submit→encode→QUIC→memory-pack only: LAN P50={lan_p50:.2}ms/P95={lan_p95:.2}ms, WAN(30ms) P95={wan_p95:.2}ms; full capture-to-display remains unverified ==="
    );
    Ok(())
}

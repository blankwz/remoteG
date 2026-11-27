//! Phase 0 基线剖析与画质/缓冲/黑屏诊断测试（不打包、零 Mock）。
//!
//! 实测：
//! 1. 各编码器（D3D11 零拷贝 / FFmpeg 硬编 / OpenH264）的内部缓冲帧数（lag frames）、单帧耗时 P50/P95；
//! 2. 关键帧 Annex-B SPS/PPS 完整性检查；
//! 3. 标准 1080p 代码+红蓝文字+灰阶测试图的端到端编码→OpenH264 解码还原 PSNR，确认是否黑屏/偏色/糊屏；
//! 4. QOI 静止瓦片精修还原 PSNR。

use std::time::Instant;

use openh264::decoder::Decoder as Oh264Decoder;
use openh264::formats::YUVSource;
use rd_encode::frame::RawFrame;
use rd_encode::h264_openh264::OpenH264Encoder;
use rd_encode::tiles::TileRefiner;
use rd_encode::{create_best, EncoderConfig, PixelFormat, VideoEncoder};

/// 生成 1080p 标准代码 + 红蓝高亮 + 灰阶渐变测试帧（BGRA8）。
fn make_standard_test_frame(w: u32, h: u32, frame_idx: u64) -> RawFrame {
    let mut f = RawFrame::new(w, h, frame_idx * 16_667);
    let stride = f.stride as usize;
    let wu = w as usize;
    let hu = h as usize;
    let shift = (frame_idx % 60) as usize * 2;

    // 1. 深色 IDE 背景 (#1e1e2e -> B=46, G=30, R=30)
    for y in 0..hu {
        let row = &mut f.data[y * stride..y * stride + wu * 4];
        for x in 0..wu {
            let off = x * 4;
            row[off] = 46;
            row[off + 1] = 30;
            row[off + 2] = 30;
            row[off + 3] = 255;
        }
    }

    // 2. 顶部灰阶渐变条 (y in 20..100)
    for y in 20..100.min(hu) {
        let row = &mut f.data[y * stride..y * stride + wu * 4];
        for x in 40..(wu.saturating_sub(40)) {
            let v = ((x - 40) * 255 / (wu.saturating_sub(80)).max(1)) as u8;
            let off = x * 4;
            row[off] = v;
            row[off + 1] = v;
            row[off + 2] = v;
            row[off + 3] = 255;
        }
    }

    // 3. 模拟 12px 精细代码行（高对比白/红/蓝/绿像素笔画，1~2px 笔画宽度）
    for line in 0..35usize {
        let base_y = 140 + line * 22;
        if base_y + 14 >= hu {
            break;
        }
        let color: [u8; 4] = match line % 4 {
            0 => [240, 240, 240, 255], // 白字
            1 => [80, 90, 250, 255],   // 红字 (BGRA)
            2 => [250, 160, 80, 255],  // 蓝字 (BGRA)
            _ => [120, 235, 140, 255], // 绿字 (BGRA)
        };
        for col in 0..90usize {
            let bx = 60 + col * 14;
            if bx + 10 >= wu {
                break;
            }
            // 用简单 8x12 伪字形（竖杠+横杠+对角，模拟细字体高频边缘）
            let glyph = (line * 31 + col * 17) % 5;
            for dy in 0..12usize {
                let row = &mut f.data[(base_y + dy) * stride..(base_y + dy) * stride + wu * 4];
                for dx in 0..8usize {
                    let on = match glyph {
                        0 => dx == 1 || dy == 1 || dy == 6 || (dx == 6 && dy < 6),
                        1 => dx == 1 || dx == 6 || dy == 0 || dy == 11,
                        2 => dy == 0 || dy == 11 || dx + dy == 9,
                        3 => dx == 3 || dy == 0 || dy == 11,
                        _ => dx == 0 || dy == 6 || dx == 6,
                    };
                    if on {
                        let off = (bx + dx) * 4;
                        row[off..off + 4].copy_from_slice(&color);
                    }
                }
            }
        }
    }

    // 4. 移动光标块（确保帧间运动）
    let mx = 60 + shift * 8;
    let my = hu.saturating_sub(140);
    for y in my..(my + 80).min(hu) {
        let row = &mut f.data[y * stride..y * stride + wu * 4];
        for x in mx..(mx + 80).min(wu) {
            let off = x * 4;
            row[off..off + 4].copy_from_slice(&[60, 220, 255, 255]);
        }
    }

    f
}

/// 扫描 Annex-B 比特流中的 NAL unit types（H.264: byte & 0x1F）。
fn parse_h264_nal_types(au: &[u8]) -> Vec<u8> {
    let mut types = Vec::new();
    let mut i = 0;
    while i + 3 < au.len() {
        if au[i] == 0 && au[i + 1] == 0 && au[i + 2] == 1 {
            if i + 3 < au.len() {
                types.push(au[i + 3] & 0x1F);
            }
            i += 3;
        } else if i + 4 < au.len()
            && au[i] == 0
            && au[i + 1] == 0
            && au[i + 2] == 0
            && au[i + 3] == 1
        {
            types.push(au[i + 4] & 0x1F);
            i += 4;
        } else {
            i += 1;
        }
    }
    types
}

/// 计算两张同尺寸 BGRA 图像的 RGB PSNR（dB）。
fn compute_psnr_bgra(orig: &[u8], dec: &[u8]) -> f64 {
    assert_eq!(orig.len(), dec.len());
    let mut mse = 0.0f64;
    let mut count = 0u64;
    for (a, b) in orig.as_chunks::<4>().0.iter().zip(dec.as_chunks::<4>().0) {
        for c in 0..3 {
            let d = f64::from(a[c]) - f64::from(b[c]);
            mse += d * d;
        }
        count += 3;
    }
    mse /= count.max(1) as f64;
    if mse < 1e-12 {
        return 99.0;
    }
    10.0 * (255.0 * 255.0 / mse).log10()
}

/// 用 OpenH264 软解把 Annex-B AU 解成 BGRA 字节（仅作本地验收解码器）。
fn decode_au_to_bgra(dec: &mut Oh264Decoder, au: &[u8], w: usize, h: usize) -> Option<Vec<u8>> {
    let yuv = dec.decode(au).ok()??;
    let (dw, dh) = yuv.dimensions();
    if dw != w || dh != h {
        return None;
    }
    let mut rgb = vec![0u8; w * h * 3];
    yuv.write_rgb8(&mut rgb);
    let mut bgra = vec![255u8; w * h * 4];
    for i in 0..(w * h) {
        bgra[i * 4] = rgb[i * 3 + 2];
        bgra[i * 4 + 1] = rgb[i * 3 + 1];
        bgra[i * 4 + 2] = rgb[i * 3];
    }
    Some(bgra)
}

fn percentile_ms(samples: &mut [f64], p: f64) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    samples.sort_by(|a, b| a.total_cmp(b));
    let idx = ((samples.len() - 1) as f64 * p).round() as usize;
    samples[idx.min(samples.len() - 1)]
}

#[test]
fn phase0_encoder_profile_baseline() {
    let (w, h) = (1920u32, 1080u32);
    println!("\n==================== PHASE 0 ENCODER BASELINE (1920x1080) ====================");

    for (label, prefer_hw, kbps) in [
        ("HW-CPU 15Mbps", true, 15_000u32),
        ("HW-CPU  6Mbps", true, 6_000u32),
        ("HW-CPU  2Mbps (旧跨网锁死)", true, 2_000u32),
        ("OpenH264 15Mbps", false, 15_000u32),
        ("OpenH264  6Mbps", false, 6_000u32),
    ] {
        let cfg = EncoderConfig {
            width: w,
            height: h,
            fps: 60,
            bitrate_kbps: kbps,
            prefer_hw,
            pixel_format: PixelFormat::Yuv420,
        };
        let mut enc: Box<dyn VideoEncoder> = if prefer_hw {
            create_best(&cfg).expect("create_best")
        } else {
            Box::new(OpenH264Encoder::new(&cfg).expect("openh264"))
        };
        let info = enc.info();
        let mut dec = Oh264Decoder::new().expect("openh264 decoder");

        let mut lag_frames: Option<usize> = None;
        let mut encode_times_ms = Vec::new();
        let mut total_bytes = 0usize;
        let mut out_count = 0usize;
        let mut first_key_nals = Vec::new();
        let mut psnr_samples = Vec::new();
        let mut frames_buf = Vec::new();

        for i in 0..30u64 {
            let f = make_standard_test_frame(w, h, i);
            let t0 = Instant::now();
            let au = enc.encode(&f, i == 0).expect("encode");
            let dt = t0.elapsed().as_secs_f64() * 1000.0;
            encode_times_ms.push(dt);
            frames_buf.push(f);

            if let Some(au) = au {
                if lag_frames.is_none() {
                    lag_frames = Some(i as usize);
                }
                if au.keyframe && first_key_nals.is_empty() {
                    first_key_nals = parse_h264_nal_types(&au.data);
                }
                total_bytes += au.data.len();
                out_count += 1;
                if let Some(bgra) = decode_au_to_bgra(&mut dec, &au.data, w as usize, h as usize) {
                    let src_idx = (au.pts_us / 16_667) as usize;
                    if let Some(orig) = frames_buf.get(src_idx) {
                        psnr_samples.push(compute_psnr_bgra(&orig.data, &bgra));
                    }
                }
            }
        }

        let p50 = percentile_ms(&mut encode_times_ms, 0.50);
        let p95 = percentile_ms(&mut encode_times_ms, 0.95);
        let avg_kbps = if out_count > 0 {
            (total_bytes as f64 * 8.0 * 60.0) / (out_count as f64 * 1000.0)
        } else {
            0.0
        };
        let avg_psnr = if !psnr_samples.is_empty() {
            psnr_samples.iter().sum::<f64>() / psnr_samples.len() as f64
        } else {
            0.0
        };
        let has_sps = first_key_nals.contains(&7);
        let has_pps = first_key_nals.contains(&8);
        let has_idr = first_key_nals.contains(&5);
        println!(
            "[{label:26}] enc={:10} hw={:<5} lag={:>2}f | enc P50={:5.2}ms P95={:5.2}ms | actual={:7.0}kbps | PSNR={:5.2}dB ({} dec) | key NALs={:?} (SPS={has_sps} PPS={has_pps} IDR={has_idr})",
            info.name,
            info.hardware,
            lag_frames.unwrap_or(99),
            p50,
            p95,
            avg_kbps,
            avg_psnr,
            psnr_samples.len(),
            first_key_nals,
        );
    }

    // D3D11 Zero-Copy 实测
    #[cfg(all(windows, feature = "ffmpeg"))]
    {
        use windows::Win32::Foundation::HMODULE;
        use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
        use windows::Win32::Graphics::Direct3D11::{
            D3D11CreateDevice, ID3D11Device, ID3D11Texture2D, D3D11_BIND_RENDER_TARGET,
            D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION, D3D11_SUBRESOURCE_DATA,
            D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT,
        };
        use windows::Win32::Graphics::Dxgi::Common::{
            DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC,
        };

        let mut device: Option<ID3D11Device> = None;
        let hr = unsafe {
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
        };
        if hr.is_ok() {
            let dev = device.unwrap();
            let cfg = EncoderConfig {
                width: w,
                height: h,
                fps: 60,
                bitrate_kbps: 15_000,
                prefer_hw: true,
                pixel_format: PixelFormat::Yuv420,
            };
            match rd_encode::create_d3d11_zero_copy(&cfg, rd_proto::v0::Codec::H264420, dev.clone())
            {
                Ok(mut enc) => {
                    let info = enc.info();
                    let mut dec = Oh264Decoder::new().expect("openh264 decoder");
                    let mut lag_frames: Option<usize> = None;
                    let mut encode_times_ms = Vec::new();
                    let mut total_bytes = 0usize;
                    let mut out_count = 0usize;
                    let mut first_key_nals = Vec::new();
                    let mut psnr_samples = Vec::new();
                    let mut frames_buf = Vec::new();
                    let mut mean_luma = 0.0f64;

                    for i in 0..30u64 {
                        let f = make_standard_test_frame(w, h, i);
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
                            pSysMem: f.data.as_ptr().cast(),
                            SysMemPitch: f.stride as u32,
                            SysMemSlicePitch: 0,
                        };
                        let mut tex: Option<ID3D11Texture2D> = None;
                        unsafe { dev.CreateTexture2D(&desc, Some(&init), Some(&mut tex)) }
                            .expect("CreateTexture2D");
                        let gf = rd_encode::GpuFrame {
                            texture: tex.unwrap(),
                            crop: (0, 0, w, h),
                            pts_us: f.pts_us,
                        };
                        let t0 = Instant::now();
                        let au = enc.encode_gpu(&gf, i == 0).expect("encode_gpu");
                        let dt = t0.elapsed().as_secs_f64() * 1000.0;
                        encode_times_ms.push(dt);
                        frames_buf.push(f);

                        if let Some(au) = au {
                            if lag_frames.is_none() {
                                lag_frames = Some(i as usize);
                            }
                            if au.keyframe && first_key_nals.is_empty() {
                                first_key_nals = parse_h264_nal_types(&au.data);
                            }
                            total_bytes += au.data.len();
                            out_count += 1;
                            if let Some(bgra) =
                                decode_au_to_bgra(&mut dec, &au.data, w as usize, h as usize)
                            {
                                mean_luma = bgra
                                    .as_chunks::<4>()
                                    .0
                                    .iter()
                                    .map(|p| f64::from(p[0]) + f64::from(p[1]) + f64::from(p[2]))
                                    .sum::<f64>()
                                    / (w as f64 * h as f64 * 3.0);
                                let src_idx = (au.pts_us / 16_667) as usize;
                                if let Some(orig) = frames_buf.get(src_idx) {
                                    psnr_samples.push(compute_psnr_bgra(&orig.data, &bgra));
                                }
                            }
                        }
                    }

                    let p50 = percentile_ms(&mut encode_times_ms, 0.50);
                    let p95 = percentile_ms(&mut encode_times_ms, 0.95);
                    let avg_kbps = if out_count > 0 {
                        (total_bytes as f64 * 8.0 * 60.0) / (out_count as f64 * 1000.0)
                    } else {
                        0.0
                    };
                    let avg_psnr = if !psnr_samples.is_empty() {
                        psnr_samples.iter().sum::<f64>() / psnr_samples.len() as f64
                    } else {
                        0.0
                    };
                    println!(
                        "[D3D11 ZeroCopy 15Mbps     ] enc={:10} hw={:<5} lag={:>2}f | enc P50={:5.2}ms P95={:5.2}ms | actual={:7.0}kbps | PSNR={:5.2}dB (mean_rgb={mean_luma:.1}, {} dec) | key NALs={:?}",
                        info.name,
                        info.hardware,
                        lag_frames.unwrap_or(99),
                        p50,
                        p95,
                        avg_kbps,
                        avg_psnr,
                        psnr_samples.len(),
                        first_key_nals,
                    );
                }
                Err(e) => {
                    println!("[D3D11 ZeroCopy] 不可用: {e:#}");
                }
            }
        }
    }

    // QOI 瓦片精修基线
    let raw = make_standard_test_frame(w, h, 0);
    let mut refiner = TileRefiner::new(w, h, 300);
    let t0 = Instant::now();
    let _ = refiner.on_frame(&raw, None, t0);
    let tiles = refiner.tick(
        &raw,
        t0 + std::time::Duration::from_millis(400),
        4 * 1024 * 1024,
        None,
    );
    println!(
        "[QOI TileRefiner           ] tiles={} total_bytes={}",
        tiles.len(),
        tiles.iter().map(|t| t.data.len()).sum::<usize>()
    );
}

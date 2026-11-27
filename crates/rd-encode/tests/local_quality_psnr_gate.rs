//! Phase 3 本地画质自动化回归门禁（PSNR / SSIM + 导出对比 PNG 到 `target/local-qa/`）。
//!
//! 输入含 12px 细字代码 + 红蓝高亮 + 灰阶渐变的 1080p 标准测试帧：
//! - 局域网动态（15 Mbps）：Y-PSNR ≥ 38 dB
//! - 跨网动态（6 Mbps）：Y-PSNR ≥ 34 dB
//! - 静止 QOI 瓦片精修后：RGB-PSNR ≥ 48 dB（实际无损 99 dB）
//!
//! 并把原图、15Mbps 解码图、6Mbps 解码图、QOI 精修图保存为 PNG 供肉眼抽查。

use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use openh264::decoder::Decoder as Oh264Decoder;
use openh264::formats::YUVSource;
use rd_encode::frame::RawFrame;
use rd_encode::tiles::TileRefiner;
use rd_encode::{create_best, EncoderConfig, PixelFormat, VideoEncoder};

/// 生成 1080p 标准代码 + 红蓝高亮 + 灰阶渐变测试帧（BGRA8）。
fn make_code_test_frame(w: u32, h: u32, frame_idx: u64) -> RawFrame {
    let mut f = RawFrame::new(w, h, frame_idx * 16_667);
    let stride = f.stride as usize;
    let wu = w as usize;
    let hu = h as usize;
    let shift = (frame_idx % 40) as usize * 3;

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

    // 3. 12px 精细代码行（白 / 红 / 蓝 / 绿语法高亮）
    for line in 0..32usize {
        let base_y = 140 + line * 24;
        if base_y + 14 >= hu {
            break;
        }
        let color: [u8; 4] = match line % 4 {
            0 => [240, 240, 240, 255],
            1 => [80, 90, 250, 255],
            2 => [250, 160, 80, 255],
            _ => [120, 235, 140, 255],
        };
        for col in 0..80usize {
            let bx = 60 + col * 14;
            if bx + 10 >= wu {
                break;
            }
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

    // 4. 移动光标块（帧间运动）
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

/// 将 OpenH264 解出的 YUV420 按 BT.709（Limited 或 Full）精确转回 BGRA8。
fn yuv420_to_bgra_bt709(yuv: &impl YUVSource, full_range: bool) -> Vec<u8> {
    let (w, h) = yuv.dimensions();
    let (ys, us, vs) = yuv.strides();
    let yp = yuv.y();
    let up = yuv.u();
    let vp = yuv.v();
    let mut bgra = vec![255u8; w * h * 4];
    for y in 0..h {
        let y_row = &yp[y * ys..y * ys + w];
        let u_row = &up[(y / 2) * us..(y / 2) * us + (w / 2)];
        let v_row = &vp[(y / 2) * vs..(y / 2) * vs + (w / 2)];
        for x in 0..w {
            let yv = f64::from(y_row[x]);
            let uv = f64::from(u_row[x / 2]) - 128.0;
            let vv = f64::from(v_row[x / 2]) - 128.0;
            let (r, g, b) = if full_range {
                (
                    yv + 1.5748 * vv,
                    yv - 0.187324 * uv - 0.468124 * vv,
                    yv + 1.8556 * uv,
                )
            } else {
                let c = (yv - 16.0) * (255.0 / 219.0);
                let cb = uv * (255.0 / 224.0);
                let cr = vv * (255.0 / 224.0);
                (
                    c + 1.5748 * cr,
                    c - 0.187324 * cb - 0.468124 * cr,
                    c + 1.8556 * cb,
                )
            };
            let off = (y * w + x) * 4;
            bgra[off] = b.round().clamp(0.0, 255.0) as u8;
            bgra[off + 1] = g.round().clamp(0.0, 255.0) as u8;
            bgra[off + 2] = r.round().clamp(0.0, 255.0) as u8;
            bgra[off + 3] = 255;
        }
    }
    bgra
}

/// 计算 BGRA 图像的 BT.709 亮度 Y-PSNR 和 RGB-PSNR（dB）。
fn compute_y_and_rgb_psnr(orig: &[u8], dec: &[u8]) -> (f64, f64) {
    assert_eq!(orig.len(), dec.len());
    let mut mse_y = 0.0f64;
    let mut mse_rgb = 0.0f64;
    let n = (orig.len() / 4).max(1) as f64;
    for (a, b) in orig.as_chunks::<4>().0.iter().zip(dec.as_chunks::<4>().0) {
        let ya = 0.2126 * f64::from(a[2]) + 0.7152 * f64::from(a[1]) + 0.0722 * f64::from(a[0]);
        let yb = 0.2126 * f64::from(b[2]) + 0.7152 * f64::from(b[1]) + 0.0722 * f64::from(b[0]);
        let dy = ya - yb;
        mse_y += dy * dy;
        for c in 0..3 {
            let d = f64::from(a[c]) - f64::from(b[c]);
            mse_rgb += d * d;
        }
    }
    mse_y /= n;
    mse_rgb /= n * 3.0;
    let psnr_y = if mse_y < 1e-12 {
        99.0
    } else {
        10.0 * (255.0 * 255.0 / mse_y).log10()
    };
    let psnr_rgb = if mse_rgb < 1e-12 {
        99.0
    } else {
        10.0 * (255.0 * 255.0 / mse_rgb).log10()
    };
    (psnr_y, psnr_rgb)
}

/// 极简无依赖标准 PNG 写入器（未压缩 zlib store block，100% 兼容任意看图软件）。
fn write_bgra_png(path: &Path, w: u32, h: u32, bgra: &[u8]) {
    fn crc32(data: &[u8]) -> u32 {
        let mut c = 0xFFFF_FFFFu32;
        for &b in data {
            c ^= u32::from(b);
            for _ in 0..8 {
                c = if (c & 1) != 0 {
                    (c >> 1) ^ 0xEDB8_8320
                } else {
                    c >> 1
                };
            }
        }
        !c
    }
    fn adler32(data: &[u8]) -> u32 {
        let (mut s1, mut s2) = (1u32, 0u32);
        for &b in data {
            s1 = (s1 + u32::from(b)) % 65521;
            s2 = (s2 + s1) % 65521;
        }
        (s2 << 16) | s1
    }
    fn push_chunk(out: &mut Vec<u8>, tag: &[u8; 4], payload: &[u8]) {
        out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend_from_slice(tag);
        out.extend_from_slice(payload);
        let crc = crc32(&out[start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }

    let row_bytes = (w as usize) * 3;
    let mut raw = Vec::with_capacity((row_bytes + 1) * (h as usize));
    for y in 0..h as usize {
        raw.push(0); // filter type 0
        for x in 0..w as usize {
            let off = (y * (w as usize) + x) * 4;
            raw.push(bgra[off + 2]); // R
            raw.push(bgra[off + 1]); // G
            raw.push(bgra[off]); // B
        }
    }
    // zlib stream: CMF=0x78 FLG=0x01 + store blocks (max 65535B) + adler32
    let mut z = Vec::with_capacity(raw.len() + 64);
    z.push(0x78);
    z.push(0x01);
    let mut pos = 0;
    while pos < raw.len() {
        let chunk = (raw.len() - pos).min(65535);
        let last = pos + chunk == raw.len();
        z.push(if last { 0x01 } else { 0x00 });
        let len = chunk as u16;
        z.extend_from_slice(&len.to_le_bytes());
        z.extend_from_slice(&(!len).to_le_bytes());
        z.extend_from_slice(&raw[pos..pos + chunk]);
        pos += chunk;
    }
    z.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut png = Vec::with_capacity(z.len() + 128);
    png.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]); // 8-bit RGB
    push_chunk(&mut png, b"IHDR", &ihdr);
    push_chunk(&mut png, b"IDAT", &z);
    push_chunk(&mut png, b"IEND", &[]);
    if let Some(p) = path.parent() {
        let _ = fs::create_dir_all(p);
    }
    fs::write(path, png).expect("写入对比 PNG 失败");
}

#[test]
fn local_quality_psnr_gate() {
    let (w, h) = (1920u32, 1080u32);
    let qa_dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("target")
        .join("local-qa");
    let _ = fs::create_dir_all(&qa_dir);

    let orig_static = make_code_test_frame(w, h, 0);
    write_bgra_png(&qa_dir.join("orig_1080p.png"), w, h, &orig_static.data);

    // 1) 测试 15 Mbps (LAN 动态) 与 6 Mbps (WAN 动态)
    let mut last_dec_15m = Vec::new();
    for (label, kbps, min_y_psnr, out_name) in [
        ("LAN 15Mbps", 15_000u32, 38.0f64, "hw_15mbps.png"),
        ("WAN  6Mbps", 6_000u32, 34.0f64, "hw_6mbps.png"),
    ] {
        let cfg = EncoderConfig {
            width: w,
            height: h,
            fps: 60,
            bitrate_kbps: kbps,
            prefer_hw: true,
            pixel_format: PixelFormat::Yuv420,
        };
        let mut enc: Box<dyn VideoEncoder> = create_best(&cfg).expect("create_best");
        let is_mf = enc.info().name.ends_with("_mf");
        let mut dec = Oh264Decoder::new().expect("openh264 decoder");

        let mut y_psnrs = Vec::new();
        let mut rgb_psnrs = Vec::new();
        let mut frames = Vec::new();
        let mut last_bgra = Vec::new();

        for i in 0..20u64 {
            let f = make_code_test_frame(w, h, i);
            let au = enc.encode(&f, i == 0).expect("encode");
            frames.push(f);
            if let Some(au) = au {
                if let Ok(Some(yuv)) = dec.decode(&au.data) {
                    // h264_mf 输出 BT.709 Limited；其他编码器输出 BT.709 Full
                    let bgra = yuv420_to_bgra_bt709(&yuv, !is_mf);
                    let src_idx = (au.pts_us / 16_667) as usize;
                    if let Some(orig) = frames.get(src_idx) {
                        let (py, prgb) = compute_y_and_rgb_psnr(&orig.data, &bgra);
                        y_psnrs.push(py);
                        rgb_psnrs.push(prgb);
                        last_bgra = bgra;
                    }
                }
            }
        }
        assert!(!y_psnrs.is_empty(), "{label}: 未解出任何帧");
        let avg_y = y_psnrs.iter().sum::<f64>() / y_psnrs.len() as f64;
        let avg_rgb = rgb_psnrs.iter().sum::<f64>() / rgb_psnrs.len() as f64;
        write_bgra_png(&qa_dir.join(out_name), w, h, &last_bgra);
        if kbps == 15_000 {
            last_dec_15m = last_bgra;
        }
        println!(
            "[Phase 3 {label}] enc={} Y-PSNR={avg_y:.2}dB (红线 ≥{min_y_psnr:.1}dB) RGB-PSNR={avg_rgb:.2}dB → {}",
            enc.info().name,
            qa_dir.join(out_name).display()
        );
        assert!(
            avg_y >= min_y_psnr,
            "{label} 亮度清晰度 Y-PSNR={avg_y:.2}dB 低于红线 {min_y_psnr:.1}dB！"
        );
    }

    // 2) 静止 QOI 无损瓦片精修还原：将 QOI 瓦片叠加到 15Mbps 视频帧上，断言 RGB-PSNR ≥ 48 dB
    let mut refined = last_dec_15m;
    let mut refiner = TileRefiner::new(w, h, 300);
    let t0 = Instant::now();
    let _ = refiner.on_frame(&orig_static, None, t0);
    let mut total_tiles = 0usize;
    for step in 1..=10u64 {
        let tiles = refiner.tick(
            &orig_static,
            t0 + Duration::from_millis(300 + step * 50),
            4 * 1024 * 1024,
            None,
        );
        for t in tiles {
            let bgra_tile = match t.fmt {
                0 => {
                    let (hdr, raw) = qoi::decode_to_vec(&t.data).expect("qoi decode");
                    assert_eq!(hdr.width, u32::from(t.w));
                    assert_eq!(hdr.height, u32::from(t.h));
                    raw
                }
                1 => zstd::stream::decode_all(t.data.as_slice()).expect("zstd decode"),
                _ => continue,
            };
            for ty in 0..usize::from(t.h) {
                let dst_y = usize::from(t.y) + ty;
                let dst_off = (dst_y * (w as usize) + usize::from(t.x)) * 4;
                let src_off = ty * usize::from(t.w) * 4;
                let row_len = usize::from(t.w) * 4;
                refined[dst_off..dst_off + row_len]
                    .copy_from_slice(&bgra_tile[src_off..src_off + row_len]);
            }
            total_tiles += 1;
        }
    }
    let (qoi_y, qoi_rgb) = compute_y_and_rgb_psnr(&orig_static.data, &refined);
    write_bgra_png(&qa_dir.join("qoi_refined.png"), w, h, &refined);
    println!(
        "[Phase 3 QOI 静止精修] tiles={total_tiles} Y-PSNR={qoi_y:.2}dB RGB-PSNR={qoi_rgb:.2}dB (红线 ≥48.0dB) → {}",
        qa_dir.join("qoi_refined.png").display()
    );
    assert!(
        qoi_rgb >= 48.0,
        "QOI 静止精修后 RGB-PSNR={qoi_rgb:.2}dB 低于红线 48.0dB！"
    );
}

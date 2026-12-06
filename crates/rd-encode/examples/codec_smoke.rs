//! Explicit hardware-only codec/input smoke test. No silent software fallback.
//! Usage: codec_smoke hevc gpu 3840x2160 60 144 200000 out.h265
#[cfg(all(windows, feature = "ffmpeg"))]
mod native {
    use anyhow::{ensure, Context, Result};
    use rd_encode::frame::RawFrame;
    use rd_encode::{EncoderConfig, GpuFrame, PixelFormat, VideoEncoder};
    use rd_proto::v0::Codec;
    use std::io::Write;
    use std::time::Instant;
    use windows::core::Interface;
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
    use windows::Win32::Graphics::Direct3D11::*;
    use windows::Win32::Graphics::Dxgi::Common::*;

    struct GpuSource {
        device: ID3D11Device,
        context: ID3D11DeviceContext,
        texture: ID3D11Texture2D,
    }
    impl GpuSource {
        fn new(width: u32, height: u32) -> Result<Self> {
            unsafe {
                let (mut device, mut context) = (None, None);
                D3D11CreateDevice(
                    None,
                    D3D_DRIVER_TYPE_HARDWARE,
                    HMODULE::default(),
                    D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    None,
                    D3D11_SDK_VERSION,
                    Some(&mut device),
                    None,
                    Some(&mut context),
                )?;
                let device = device.context("D3D11 device missing")?;
                let context: ID3D11DeviceContext = context.context("D3D11 context missing")?;
                let protection: ID3D11Multithread = context.cast()?;
                let _ = protection.SetMultithreadProtected(true);
                let mut texture = None;
                device.CreateTexture2D(
                    &D3D11_TEXTURE2D_DESC {
                        Width: width,
                        Height: height,
                        MipLevels: 1,
                        ArraySize: 1,
                        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                        SampleDesc: DXGI_SAMPLE_DESC {
                            Count: 1,
                            Quality: 0,
                        },
                        Usage: D3D11_USAGE_DEFAULT,
                        BindFlags: (D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE).0 as u32,
                        ..Default::default()
                    },
                    None,
                    Some(&mut texture),
                )?;
                Ok(Self {
                    device,
                    context,
                    texture: texture.context("GPU source texture missing")?,
                })
            }
        }
        fn upload(&self, raw: &RawFrame) {
            unsafe {
                self.context.UpdateSubresource(
                    &self.texture,
                    0,
                    None,
                    raw.data.as_ptr().cast(),
                    raw.stride as u32,
                    0,
                );
            }
        }
    }

    pub fn run() -> Result<()> {
        let args: Vec<String> = std::env::args().skip(1).collect();
        ensure!(
            args.len() == 7,
            "codec_smoke h264|hevc|av1 cpu|gpu WxH frames fps kbps output-file"
        );
        let codec = match args[0].as_str() {
            "h264" => Codec::H264420,
            "hevc" => Codec::Hevc444,
            "av1" => Codec::Av1,
            _ => anyhow::bail!("unsupported codec"),
        };
        ensure!(
            matches!(args[1].as_str(), "cpu" | "gpu"),
            "input must be cpu or gpu"
        );
        let gpu_input = args[1] == "gpu";
        let (width, height) = args[2].split_once('x').context("size must be WxH")?;
        let (width, height): (u32, u32) = (width.parse()?, height.parse()?);
        let frames: u32 = args[3].parse()?;
        let fps: u32 = args[4].parse()?;
        let kbps: u32 = args[5].parse()?;
        ensure!(
            (64..=8192).contains(&width) && (64..=8192).contains(&height),
            "size out of smoke-test bounds"
        );
        ensure!(
            (1..=600).contains(&frames)
                && (1..=240).contains(&fps)
                && (1..=200_000).contains(&kbps),
            "test arguments out of bounds"
        );
        let cfg = EncoderConfig {
            width,
            height,
            fps,
            bitrate_kbps: kbps,
            prefer_hw: true,
            pixel_format: PixelFormat::Yuv420,
        };
        let (avcodec_version, avcodec_config, avcodec_license) = unsafe {
            (
                ffmpeg_next::sys::avcodec_version(),
                std::ffi::CStr::from_ptr(ffmpeg_next::sys::avcodec_configuration())
                    .to_string_lossy()
                    .into_owned(),
                std::ffi::CStr::from_ptr(ffmpeg_next::sys::avcodec_license())
                    .to_string_lossy()
                    .into_owned(),
            )
        };
        ensure!(
            avcodec_license.starts_with("LGPL")
                && !avcodec_config.contains("--enable-gpl")
                && !avcodec_config.contains("--enable-nonfree"),
            "smoke requires an LGPL FFmpeg runtime"
        );
        let source = if gpu_input {
            Some(GpuSource::new(width, height)?)
        } else {
            None
        };
        let creation = Instant::now();
        let mut encoder: Box<dyn VideoEncoder> = if let Some(source) = &source {
            rd_encode::create_d3d11_zero_copy(&cfg, codec, source.device.clone())?
        } else {
            rd_encode::create_for_codec(&cfg, codec)?
        };
        let creation_ms = creation.elapsed().as_secs_f64() * 1000.;
        let info = encoder.info();
        ensure!(
            info.hardware,
            "smoke requires hardware; {} was selected",
            info.name
        );
        ensure!(
            !gpu_input || encoder.supports_gpu_input(),
            "GPU input not enabled"
        );
        let mut raw = RawFrame::new(width, height, 0);
        for y in 0..height as usize {
            for x in 0..width as usize {
                let offset = y * raw.stride as usize + x * 4;
                raw.data[offset..offset + 4].copy_from_slice(&[
                    (x * 255 / width as usize) as u8,
                    (y * 255 / height as usize) as u8,
                    64,
                    255,
                ]);
            }
        }
        let mut output = std::fs::File::create(&args[6])?;
        let mut packets = Vec::new();
        let mut times = Vec::new();
        let mut bytes = 0usize;
        let start = Instant::now();
        for index in 0..frames {
            raw.pts_us = u64::from(index) * 1_000_000 / u64::from(fps);
            for y in 16..48usize {
                for x in 16..48usize {
                    let offset = y * raw.stride as usize + x * 4;
                    raw.data[offset..offset + 4].copy_from_slice(&[
                        (index % 256) as u8,
                        0,
                        255,
                        255,
                    ]);
                }
            }
            if let Some(source) = &source {
                source.upload(&raw);
            }
            let encode_start = Instant::now();
            let force_key = index == 0 || index == frames / 2;
            let au = if let Some(source) = &source {
                encoder.encode_gpu(
                    &GpuFrame {
                        texture: source.texture.clone(),
                        crop: (0, 0, width, height),
                        pts_us: raw.pts_us,
                    },
                    force_key,
                )?
            } else {
                encoder.encode(&raw, force_key)?
            };
            times.push(encode_start.elapsed().as_secs_f64() * 1000.);
            if let Some(au) = au {
                ensure!(!au.data.is_empty(), "encoder returned empty AU");
                output.write_all(&au.data)?;
                bytes += au.data.len();
                packets.push(serde_json::json!({"inputIndex":index,"ptsUs":au.pts_us,"keyframe":au.keyframe,"bytes":au.data.len()}));
            }
        }
        output.flush()?;
        let wall_seconds = start.elapsed().as_secs_f64();
        times.sort_by(f64::total_cmp);
        let result = serde_json::json!({"codec":codec.as_str_name(),"input":args[1],"encoder":info.name,
            "avcodecVersion":avcodec_version,"avcodecConfiguration":avcodec_config,"avcodecLicense":avcodec_license,
            "hardware":info.hardware,"gpuInput":encoder.supports_gpu_input(),"width":width,"height":height,
            "requestedFps":fps,"requestedKbps":kbps,"framesSubmitted":frames,"accessUnits":packets.len(),
            "creationMs":creation_ms,"encodeP50Ms":times[(times.len()-1)/2],"encodeP95Ms":times[(times.len()-1)*95/100],
            "loopWallSeconds":wall_seconds,"bytes":bytes,"packets":packets,
            "scope":"hardware encoder component only; synthetic CPU source and GPU upload when selected; no capture/network/controller/scan-out proof"});
        std::fs::write(
            format!("{}.json", args[6]),
            serde_json::to_vec_pretty(&result)?,
        )?;
        println!("RD_CODEC_SMOKE={result}");
        ensure!(!packets.is_empty(), "hardware encoder produced no output");
        Ok(())
    }
}
fn main() -> anyhow::Result<()> {
    #[cfg(all(windows, feature = "ffmpeg"))]
    {
        native::run()
    }
    #[cfg(not(all(windows, feature = "ffmpeg")))]
    {
        anyhow::bail!("codec_smoke requires Windows and ffmpeg feature")
    }
}

//! 远程系统音频实时内录回传（Windows WASAPI Loopback + 纯 Rust IMA-ADPCM 4:1 低延迟编码）。
//!
//! 特点：
//! - 零外部 C/Opus 编译依赖，100% 原生 Rust + Win32 WASAPI；
//! - 48kHz 立体声经 IMA-ADPCM 4:1 压缩后仅 ~384 kbps，20ms 超低延迟分帧；
//! - 静音帧自动跳过（DTX 静音抑制），无声时零带宽占用；
//! - 由控制端 `AudioControl { enabled }` 按需启停，会话断开自动释放。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tokio_util::sync::CancellationToken;

use crate::session::SessionCtx;

/// IMA-ADPCM 标准步长表（89 级）。
#[cfg(windows)]
const STEP_TABLE: [i32; 89] = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
    73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449,
    494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272,
    2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
    10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

#[cfg(windows)]
const INDEX_TABLE: [i32; 16] = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];

/// 将交错 PCM16 样本块编码为自包含 IMA-ADPCM 块（头部保存每声道初始 predictor+index，丢包不串扰）。
#[cfg(windows)]
fn encode_ima_adpcm(pcm: &[i16], channels: usize) -> Vec<u8> {
    if pcm.is_empty() || channels == 0 {
        return Vec::new();
    }
    let ch = channels.min(2);
    let frames = pcm.len() / ch;
    if frames == 0 {
        return Vec::new();
    }
    let mut pred = [0i32; 2];
    let mut idx = [0i32; 2];
    let mut out = Vec::with_capacity(ch * 4 + (frames * ch).div_ceil(2));
    // 块头：每声道 4 字节（i16 predictor LE + u8 index + u8 pad）
    for c in 0..ch {
        pred[c] = i32::from(pcm[c]);
        idx[c] = 0;
        out.extend_from_slice(&(pred[c] as i16).to_le_bytes());
        out.push(0);
        out.push(0);
    }
    let mut nibble_buf: u8 = 0;
    let mut high = false;
    for f in 1..frames {
        for c in 0..ch {
            let sample = i32::from(pcm[f * ch + c]);
            let step = STEP_TABLE[idx[c] as usize];
            let mut diff = sample - pred[c];
            let mut code = 0u8;
            if diff < 0 {
                code = 8;
                diff = -diff;
            }
            let mut vpdiff = step >> 3;
            if diff >= step {
                code |= 4;
                diff -= step;
                vpdiff += step;
            }
            if diff >= (step >> 1) {
                code |= 2;
                diff -= step >> 1;
                vpdiff += step >> 1;
            }
            if diff >= (step >> 2) {
                code |= 1;
                vpdiff += step >> 2;
            }
            if (code & 8) != 0 {
                pred[c] = (pred[c] - vpdiff).clamp(-32768, 32767);
            } else {
                pred[c] = (pred[c] + vpdiff).clamp(-32768, 32767);
            }
            idx[c] = (idx[c] + INDEX_TABLE[code as usize]).clamp(0, 88);
            if !high {
                nibble_buf = code & 0x0f;
                high = true;
            } else {
                out.push(nibble_buf | ((code & 0x0f) << 4));
                high = false;
            }
        }
    }
    if high {
        out.push(nibble_buf);
    }
    out
}

/// 启动被控端 WASAPI Loopback 音频采集任务（按 `enabled` 原子开关控制推流）。
pub fn spawn(ctx: &Arc<SessionCtx>, enabled: Arc<AtomicBool>, cancel: CancellationToken) {
    #[cfg(not(windows))]
    {
        let _ = (ctx, enabled, cancel);
    }
    #[cfg(windows)]
    {
        let ctx = Arc::clone(ctx);
        let rt = tokio::runtime::Handle::current();
        std::thread::Builder::new()
            .name("rd-audio-loopback".into())
            .spawn(move || {
                if let Err(e) = run_wasapi_loopback(ctx, enabled, cancel, rt) {
                    tracing::warn!("WASAPI 音频内录退出（不影响画面）: {e:#}");
                }
            })
            .ok();
    }
}

#[cfg(windows)]
fn run_wasapi_loopback(
    ctx: Arc<SessionCtx>,
    enabled: Arc<AtomicBool>,
    cancel: CancellationToken,
    rt: tokio::runtime::Handle,
) -> anyhow::Result<()> {
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
        WAVEFORMATEXTENSIBLE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    };

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    struct ComGuard;
    impl Drop for ComGuard {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _com = ComGuard;

    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
        let mix_ptr = client.GetMixFormat()?;
        if mix_ptr.is_null() {
            anyhow::bail!("GetMixFormat 返回空指针");
        }
        let mix = *mix_ptr;
        let sample_rate = mix.nSamplesPerSec;
        let channels = (mix.nChannels as usize).clamp(1, 2);
        let bits = mix.wBitsPerSample;
        let is_float = mix.wFormatTag == 3
            || (mix.wFormatTag == 0xFFFE
                && (*(mix_ptr as *const WAVEFORMATEXTENSIBLE)).SubFormat.data1 == 3);

        // 20ms 缓冲（单位 100ns）
        let hns_dur: i64 = 200_000;
        client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK,
            hns_dur,
            0,
            mix_ptr,
            None,
        )?;
        CoTaskMemFree(Some(mix_ptr as *const _));

        let capture: IAudioCaptureClient = client.GetService()?;
        client.Start()?;
        tracing::info!(
            sample_rate,
            channels,
            bits,
            is_float,
            "WASAPI Loopback 音频内录已就绪"
        );

        let chunk_samples = (sample_rate as usize / 50) * channels; // 20ms
        let mut pcm_accum: Vec<i16> = Vec::with_capacity(chunk_samples * 2);
        // 有界非阻塞发送通道（容量 4）：弱网拥塞时自动丢弃溢出音频帧，绝不阻塞 WASAPI 采集线程或拖慢键鼠控制流
        let (audio_tx, mut audio_rx) = tokio::sync::mpsc::channel::<rd_proto::v0::AudioFrame>(4);
        let ctx_send = Arc::clone(&ctx);
        let cancel_send = cancel.clone();
        rt.spawn(async move {
            loop {
                tokio::select! {
                    _ = cancel_send.cancelled() => break,
                    maybe = audio_rx.recv() => {
                        let Some(frame) = maybe else { break; };
                        let _ = tokio::time::timeout(
                            std::time::Duration::from_millis(40),
                            ctx_send.send(rd_proto::v0::envelope::Msg::AudioFrame(frame), 0),
                        )
                        .await;
                    }
                }
            }
        });

        while !cancel.is_cancelled() {
            std::thread::sleep(std::time::Duration::from_millis(12));
            let is_on = enabled.load(Ordering::Relaxed);
            loop {
                let pkt_len = match capture.GetNextPacketSize() {
                    Ok(n) => n,
                    Err(_) => break,
                };
                if pkt_len == 0 {
                    break;
                }
                let mut data_ptr = std::ptr::null_mut();
                let mut num_frames = 0u32;
                let mut flags = 0u32;
                if capture
                    .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                    .is_err()
                {
                    break;
                }
                if is_on && num_frames > 0 && !data_ptr.is_null() && (flags & 0x2) == 0 {
                    let src_ch = (mix.nChannels as usize).max(1);
                    if is_float && bits == 32 {
                        let floats = std::slice::from_raw_parts(
                            data_ptr as *const f32,
                            num_frames as usize * src_ch,
                        );
                        for frame in floats.chunks_exact(src_ch) {
                            for c in 0..channels {
                                let v = (frame[c].clamp(-1.0, 1.0) * 32767.0) as i16;
                                pcm_accum.push(v);
                            }
                        }
                    } else if bits == 16 {
                        let ints = std::slice::from_raw_parts(
                            data_ptr as *const i16,
                            num_frames as usize * src_ch,
                        );
                        for frame in ints.chunks_exact(src_ch) {
                            for c in 0..channels {
                                pcm_accum.push(frame[c]);
                            }
                        }
                    }
                }
                let _ = capture.ReleaseBuffer(num_frames);

                if !is_on {
                    pcm_accum.clear();
                    continue;
                }

                while pcm_accum.len() >= chunk_samples {
                    let block: Vec<i16> = pcm_accum.drain(..chunk_samples).collect();
                    // DTX 静音抑制：峰值极低时跳过发送，节省空闲带宽
                    let peak = block.iter().map(|s| s.unsigned_abs()).max().unwrap_or(0);
                    if peak < 18 {
                        continue;
                    }
                    let encoded = encode_ima_adpcm(&block, channels);
                    let _ = audio_tx.try_send(rd_proto::v0::AudioFrame {
                        sample_rate,
                        channels: channels as u32,
                        codec: 1, // IMA-ADPCM 4:1
                        data: encoded,
                    });
                }
            }
        }
        let _ = client.Stop();
    }
    Ok(())
}

//! macOS 系统音频实时内录（ScreenCaptureKit `SCStream` 音频流采集，macOS 13+ 免装虚拟声卡）。
//!
//! 非 macOS 或低于 macOS 13.0 的环境自动降级返回不支持，不阻塞主会话。

use crossbeam_channel::{bounded, Receiver, Sender};

/// 单批系统音频交错 PCM16 样本块。
#[derive(Debug, Clone)]
pub struct AudioPcmChunk {
    pub sample_rate: u32,
    pub channels: u32,
    pub samples: Vec<i16>,
}

/// 将左右声道 planar f32 (`[-1.0, 1.0]`) 混排为交错 `i16` 立体声样本。
pub fn planar_f32_to_interleaved_i16(left: &[f32], right: &[f32]) -> Vec<i16> {
    let n = left.len().min(right.len());
    let mut out = Vec::with_capacity(n * 2);
    for i in 0..n {
        out.push((left[i].clamp(-1.0, 1.0) * 32767.0) as i16);
        out.push((right[i].clamp(-1.0, 1.0) * 32767.0) as i16);
    }
    out
}

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use std::ffi::c_void;

    type SckAudioCb = extern "C" fn(
        pcm: *const i16,
        sample_count: u32,
        sample_rate: u32,
        channels: u32,
        ctx: *mut c_void,
    );

    extern "C" {
        fn rd_mac_sck_audio_supported() -> i32;
        fn rd_mac_sck_audio_start(cb: SckAudioCb, ctx: *mut c_void) -> *mut c_void;
        fn rd_mac_sck_audio_stop(handle: *mut c_void);
    }

    struct CallbackBox {
        tx: Sender<AudioPcmChunk>,
    }

    extern "C" fn on_audio_pcm(
        pcm: *const i16,
        sample_count: u32,
        sample_rate: u32,
        channels: u32,
        ctx: *mut c_void,
    ) {
        if pcm.is_null() || sample_count == 0 || ctx.is_null() {
            return;
        }
        // 安全：CallbackBox 在 rd_mac_sck_audio_stop 返回（且 serial queue flush）后才释放。
        let state = unsafe { &*(ctx as *const CallbackBox) };
        let slice = unsafe { std::slice::from_raw_parts(pcm, sample_count as usize) };
        let _ = state.tx.try_send(AudioPcmChunk {
            sample_rate: sample_rate.max(8000),
            channels: channels.clamp(1, 2),
            samples: slice.to_vec(),
        });
    }

    pub fn is_supported() -> bool {
        unsafe { rd_mac_sck_audio_supported() != 0 }
    }

    pub struct SystemAudioCapture {
        handle: *mut c_void,
        cb_ctx: *mut CallbackBox,
    }

    unsafe impl Send for SystemAudioCapture {}

    impl SystemAudioCapture {
        pub fn start() -> anyhow::Result<(Self, Receiver<AudioPcmChunk>)> {
            if !is_supported() {
                anyhow::bail!("macOS ScreenCaptureKit 系统音频采集需要 macOS 13.0+");
            }
            let (tx, rx) = bounded::<AudioPcmChunk>(8);
            let cb_ctx = Box::into_raw(Box::new(CallbackBox { tx }));
            let handle = unsafe { rd_mac_sck_audio_start(on_audio_pcm, cb_ctx.cast()) };
            if handle.is_null() {
                unsafe {
                    drop(Box::from_raw(cb_ctx));
                }
                anyhow::bail!("ScreenCaptureKit 系统音频采集启动失败（可能缺少屏幕录制权限）");
            }
            Ok((Self { handle, cb_ctx }, rx))
        }
    }

    impl Drop for SystemAudioCapture {
        fn drop(&mut self) {
            unsafe {
                if !self.handle.is_null() {
                    rd_mac_sck_audio_stop(self.handle);
                    self.handle = std::ptr::null_mut();
                }
                if !self.cb_ctx.is_null() {
                    drop(Box::from_raw(self.cb_ctx));
                    self.cb_ctx = std::ptr::null_mut();
                }
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::*;

    pub fn is_supported() -> bool {
        false
    }

    pub struct SystemAudioCapture;

    impl SystemAudioCapture {
        pub fn start() -> anyhow::Result<(Self, Receiver<AudioPcmChunk>)> {
            anyhow::bail!("ScreenCaptureKit 系统音频采集仅支持 macOS")
        }
    }
}

pub use imp::{is_supported, SystemAudioCapture};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_supported_does_not_panic() {
        let _ = is_supported();
    }

    #[test]
    fn planar_f32_to_interleaved_i16_clamps_and_interleaves() {
        let out = planar_f32_to_interleaved_i16(&[0.5, -2.0], &[1.5, -0.5]);
        assert_eq!(out.len(), 4);
        assert_eq!(out[0], (0.5 * 32767.0) as i16);
        assert_eq!(out[1], 32767);
        assert_eq!(out[2], -32767);
        assert_eq!(out[3], (-0.5 * 32767.0) as i16);
    }
}

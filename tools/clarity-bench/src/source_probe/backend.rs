use anyhow::{bail, ensure, Context, Result};
use rd_capture_win::desktop_duplication::{DesktopDuplication, DuplicationCounters};
use rd_capture_win::{CaptureCounters, CaptureOptions, CapturedFrame, WindowCapture};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use windows::Win32::Graphics::Direct3D11::ID3D11Device;

pub(super) enum Backend {
    Wgc(WindowCapture, crossbeam_channel::Receiver<CapturedFrame>),
    Duplication(Box<DesktopDuplication>),
}
#[derive(Clone, Copy)]
pub(super) enum Counters {
    Wgc(CaptureCounters),
    Duplication(DuplicationCounters),
}
impl Backend {
    pub(super) fn start(mode: &str, hwnd: isize, hmonitor: Option<isize>) -> Result<Self> {
        ensure!(
            matches!(mode, "window" | "monitor" | "duplication"),
            "不支持的显式捕获后端"
        );
        if mode == "duplication" {
            return Ok(Self::Duplication(Box::new(DesktopDuplication::new(
                hmonitor.context("缺少指定显示器")?,
            )?)));
        }
        let (capture, frames) = if mode == "monitor" {
            WindowCapture::start_monitor(
                hmonitor.context("缺少指定显示器")?,
                CaptureOptions { max_fps: 144 },
            )?
        } else {
            WindowCapture::start(hwnd, CaptureOptions { max_fps: 144 })?
        };
        Ok(Self::Wgc(capture, frames))
    }
    pub(super) fn recv_timeout(&mut self, timeout: Duration) -> Result<CapturedFrame> {
        match self {
            Self::Wgc(_, rx) => Ok(rx.recv_timeout(timeout)?),
            Self::Duplication(capture) => {
                let deadline = Instant::now() + timeout;
                loop {
                    let remaining = deadline.saturating_duration_since(Instant::now());
                    if remaining.is_zero() {
                        bail!("等待Desktop Duplication图像超时");
                    }
                    if let Some(frame) = capture.acquire_next(remaining)? {
                        return Ok(frame);
                    }
                }
            }
        }
    }
    pub(super) fn d3d_device(&self) -> ID3D11Device {
        match self {
            Self::Wgc(c, _) => c.d3d_device(),
            Self::Duplication(c) => c.d3d_device(),
        }
    }
    pub(super) fn set_gpu_zero_copy(&mut self, value: bool) {
        match self {
            Self::Wgc(c, _) => c.set_gpu_zero_copy(value),
            Self::Duplication(c) => c.set_gpu_zero_copy(value),
        }
    }
    pub(super) fn enable_counters(&self) {
        if let Self::Wgc(c, _) = self {
            c.enable_counters();
        }
    }
    pub(super) fn counters(&self) -> Counters {
        match self {
            Self::Wgc(c, _) => Counters::Wgc(c.counters()),
            Self::Duplication(c) => Counters::Duplication(c.counters()),
        }
    }
    pub(super) fn interval_info(&self) -> Value {
        match self {
            Self::Wgc(c, _) => {
                let interval = c.min_update_interval_100ns();
                json!({"backend":"wgc","clockSource":"wgc_system_relative_100ns","minUpdateInterval100ns":interval.as_ref().ok(),"readError":interval.err().map(|e|e.to_string())})
            }
            Self::Duplication(c) => {
                json!({"backend":"desktop_duplication","pacing":"explicit bounded polling; no WGC session interface",
                "adapter":c.adapter_name(),"output":c.output_name(),"size":[c.size().0,c.size().1],
                "clockSource":"dxgi_last_present_qpc_ticks","modeRefreshHz":{"numerator":c.mode_refresh().0,"denominator":c.mode_refresh().1}})
            }
        }
    }
}
impl Counters {
    pub(super) fn since(self, before: Self) -> Value {
        match (self, before) {
            (Self::Wgc(a), Self::Wgc(b)) => {
                json!({"backend":"wgc","scope":"relaxed boundary snapshots; in-flight callbacks may cross the boundary",
                "callbacks":a.callbacks.saturating_sub(b.callbacks),"framesDrained":a.frames_drained.saturating_sub(b.frames_drained),
                "throttled":a.throttled.saturating_sub(b.throttled),"delivered":a.delivered.saturating_sub(b.delivered),
                "processingFailed":a.processing_failed.saturating_sub(b.processing_failed),"gpuPoolBusy":a.gpu_pool_busy.saturating_sub(b.gpu_pool_busy)})
            }
            (Self::Duplication(a), Self::Duplication(b)) => {
                json!({"backend":"desktop_duplication","scope":"synchronous poller counter deltas",
                "polls":a.polls.saturating_sub(b.polls),"acquired":a.acquired.saturating_sub(b.acquired),
                "timeouts":a.timeouts.saturating_sub(b.timeouts),"pointerOnly":a.pointer_only.saturating_sub(b.pointer_only),
                "gpuPoolBusy":a.pool_busy.saturating_sub(b.pool_busy),"delivered":a.delivered.saturating_sub(b.delivered),
                "accumulatedUpdates":a.accumulated_updates.saturating_sub(b.accumulated_updates)})
            }
            _ => json!({"error":"capture backend changed during measurement"}),
        }
    }
}

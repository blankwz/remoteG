//! Bounded, 60s, per-connection diagnostic recording. Disabled fast path is atomic.
use anyhow::{ensure, Result};
use rd_proto::v0::{envelope, FrameTraceReply, FrameTraceRequest, FrameTraceSample};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Default)]
pub struct CaptureTimes {
    pub compositor: u64,
    pub callback: u64,
    pub ready: u64,
    pub error_us: u32,
}
struct WindowTrace {
    until: Instant,
    capacity: usize,
    overwritten: u32,
    unmatched: u32,
    samples: VecDeque<FrameTraceSample>,
}
#[derive(Default)]
pub struct FrameTraces {
    enabled: AtomicBool,
    windows: Mutex<HashMap<u64, WindowTrace>>,
}
impl FrameTraces {
    pub fn request(&self, request: FrameTraceRequest) -> Result<FrameTraceReply> {
        ensure!(request.window_id != 0, "窗口 ID 无效");
        let mut windows = self
            .windows
            .lock()
            .map_err(|_| anyhow::anyhow!("帧测量锁不可用"))?;
        if request.action == "start" {
            let capacity = if request.max_samples == 0 {
                4096
            } else {
                request.max_samples as usize
            };
            ensure!((16..=4096).contains(&capacity), "测量容量须为 16–4096 帧");
            ensure!(
                windows.len() < 8 || windows.contains_key(&request.window_id),
                "每次连接最多记录 8 个窗口"
            );
            windows.insert(
                request.window_id,
                WindowTrace {
                    until: Instant::now() + Duration::from_secs(60),
                    capacity,
                    overwritten: 0,
                    unmatched: 0,
                    samples: VecDeque::new(),
                },
            );
            self.enabled.store(true, Ordering::Release);
        } else {
            ensure!(
                matches!(request.action.as_str(), "read" | "stop"),
                "不支持的帧测量操作"
            );
        }
        let state = windows
            .get_mut(&request.window_id)
            .ok_or_else(|| anyhow::anyhow!("此连接尚未开始该窗口的帧测量"))?;
        if request.action == "stop" {
            state.until = Instant::now();
        }
        let result = FrameTraceReply {
            version: 1,
            recording: state.until > Instant::now(),
            capacity: state.capacity as u32,
            overwritten: state.overwritten,
            unmatched: state.unmatched,
            samples: state.samples.iter().cloned().collect(),
        };
        self.enabled.store(
            windows.values().any(|state| state.until > Instant::now()),
            Ordering::Release,
        );
        Ok(result)
    }
    fn active(&self, window: u64) -> bool {
        if !self.enabled.load(Ordering::Acquire) {
            return false;
        }
        let Ok(states) = self.windows.lock() else {
            return false;
        };
        let active = states
            .get(&window)
            .is_some_and(|state| state.until > Instant::now());
        if !active {
            self.enabled.store(
                states.values().any(|state| state.until > Instant::now()),
                Ordering::Release,
            );
        }
        active
    }
    fn finish(&self, window: u64, sample: Option<FrameTraceSample>) {
        let Ok(mut windows) = self.windows.lock() else {
            return;
        };
        let Some(state) = windows
            .get_mut(&window)
            .filter(|state| state.until > Instant::now())
        else {
            return;
        };
        let Some(sample) = sample else {
            state.unmatched = state.unmatched.saturating_add(1);
            return;
        };
        if state.samples.len() == state.capacity {
            state.samples.pop_front();
            state.overwritten = state.overwritten.saturating_add(1);
        }
        state.samples.push_back(sample);
    }
}

/// Encoder outputs can be delayed; correlate by AU PTS, never by newest input.
pub struct Recorder {
    store: Arc<FrameTraces>,
    window: u64,
    pending: BTreeMap<u64, FrameTraceSample>,
}
impl Recorder {
    pub fn new(store: Arc<FrameTraces>, window: u64) -> Self {
        Self {
            store,
            window,
            pending: BTreeMap::new(),
        }
    }
    pub fn begin(&mut self, pts_us: u64, capture: CaptureTimes, reused: bool) {
        if !self.store.active(self.window) {
            self.pending.clear();
            return;
        }
        while self.pending.len() >= 64 {
            self.pending.pop_first();
        }
        self.pending.insert(
            pts_us,
            FrameTraceSample {
                pts_us,
                compositor_unix_us: capture.compositor,
                callback_unix_us: capture.callback,
                capture_ready_unix_us: capture.ready,
                calibration_error_us: capture.error_us,
                encode_start_unix_us: unix_us(),
                reused_capture: reused,
                ..Default::default()
            },
        );
    }
    pub fn finish(&mut self, seq: u32, pts: u64) {
        if !self.store.active(self.window) {
            self.pending.clear();
            return;
        }
        let sample = self.pending.remove(&pts).map(|mut sample| {
            sample.seq = seq;
            sample.encode_end_unix_us = unix_us();
            sample
        });
        self.store.finish(self.window, sample);
    }
}
fn unix_us() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_micros() as u64)
        .unwrap_or(0)
}

pub async fn handle(
    ctx: &Arc<crate::session::SessionCtx>,
    req_id: u32,
    request: FrameTraceRequest,
) -> Result<()> {
    let result = if request.action == "start" && ctx.state.paused.load(Ordering::SeqCst) {
        Err(anyhow::anyhow!("被控端已暂停共享"))
    } else {
        ctx.frame_traces.request(request)
    };
    let message = match result {
        Ok(reply) => envelope::Msg::FrameTraceReply(reply),
        Err(error) => envelope::Msg::Error(rd_proto::v0::Error {
            code: 60,
            message: format!("帧测量：{error:#}"),
            ..Default::default()
        }),
    };
    ctx.send(message, req_id).await
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(
        store: &FrameTraces,
        action: &str,
        window_id: u64,
        limit: u32,
    ) -> Result<FrameTraceReply> {
        store.request(FrameTraceRequest {
            action: action.into(),
            window_id,
            max_samples: limit,
        })
    }
    #[test]
    fn disabled_and_session_isolation_and_delayed_encoder_output() {
        let first = Arc::new(FrameTraces::default());
        let second = FrameTraces::default();
        let mut recorder = Recorder::new(first.clone(), 1);
        recorder.begin(1, CaptureTimes::default(), false);
        assert!(recorder.pending.is_empty());
        request(&first, "start", 1, 16).unwrap();
        recorder.begin(
            100,
            CaptureTimes {
                compositor: 10,
                ..Default::default()
            },
            false,
        );
        recorder.begin(
            200,
            CaptureTimes {
                compositor: 20,
                ..Default::default()
            },
            false,
        );
        recorder.finish(1, 100);
        let samples = request(&first, "read", 1, 0).unwrap().samples;
        assert_eq!(samples[0].compositor_unix_us, 10);
        assert_eq!(samples[0].pts_us, 100);
        assert!(request(&second, "read", 1, 0).is_err());
    }
    #[test]
    fn bounds_capacity_pending_and_windows_and_stops_without_losing_samples() {
        let store = Arc::new(FrameTraces::default());
        request(&store, "start", 1, 16).unwrap();
        let mut recorder = Recorder::new(store.clone(), 1);
        for i in 1..=100 {
            recorder.begin(i, CaptureTimes::default(), false);
        }
        assert_eq!(recorder.pending.len(), 64);
        for i in 37..=100 {
            recorder.finish(i as u32, i);
        }
        let snapshot = request(&store, "stop", 1, 0).unwrap();
        assert!(!snapshot.recording);
        assert_eq!(snapshot.samples.len(), 16);
        assert_eq!(snapshot.overwritten, 48);
        assert_eq!(snapshot.samples[0].pts_us, 85);
        recorder.begin(101, CaptureTimes::default(), true);
        recorder.finish(101, 101);
        assert_eq!(request(&store, "read", 1, 0).unwrap().samples.len(), 16);
        for i in 2..=8 {
            request(&store, "start", i, 16).unwrap();
        }
        assert!(request(&store, "start", 9, 16).is_err());
        assert!(request(&store, "start", 1, 4097).is_err());
        assert!(request(&store, "other", 1, 16).is_err());
    }
    #[test]
    fn expires_without_extending_when_read() {
        let store = FrameTraces::default();
        request(&store, "start", 1, 16).unwrap();
        store.windows.lock().unwrap().get_mut(&1).unwrap().until =
            Instant::now() - Duration::from_secs(1);
        assert!(!store.active(1));
        assert!(!request(&store, "read", 1, 0).unwrap().recording);
    }
}

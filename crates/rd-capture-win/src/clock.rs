//! Capture QPC timestamps are not Unix time. WGC supplies 100ns units;
//! Desktop Duplication supplies raw ticks, normalized before projection.
//! Bracket a wall-clock read with QPC samples; retain calibration uncertainty.
use std::time::{SystemTime, UNIX_EPOCH};
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};

#[derive(Debug, Clone, Copy)]
pub struct CaptureClock {
    pub compositor_unix_us: u64,
    pub callback_unix_us: u64,
    pub calibration_error_us: u32,
}

fn project(
    frame_100ns: i64,
    before: i64,
    after: i64,
    frequency: i64,
    unix_us: u64,
) -> Option<CaptureClock> {
    if frame_100ns <= 0 || before < 0 || after < before || frequency <= 0 {
        return None;
    }
    let qpc_100ns =
        (i128::from(before) + i128::from(after)) * 10_000_000 / (2 * i128::from(frequency));
    let age_100ns = qpc_100ns - i128::from(frame_100ns);
    // WGC can report a compositor timestamp ahead of callback delivery (observed
    // ~14ms on this host). Preserve that signed phase; never clamp it to 0ms or
    // interpret the compositor timestamp as an acquired-frame start time.
    if !(-1_000_000..=600_000_000).contains(&age_100ns) {
        return None;
    }
    let compositor_unix_us = u64::try_from(i128::from(unix_us) - age_100ns / 10).ok()?;
    let error_us =
        ((i128::from(after) - i128::from(before)) * 1_000_000 / (2 * i128::from(frequency)) + 1)
            .min(i128::from(u32::MAX)) as u32;
    Some(CaptureClock {
        compositor_unix_us,
        callback_unix_us: unix_us,
        calibration_error_us: error_us,
    })
}

pub(crate) fn sample(frame_100ns: i64) -> Option<CaptureClock> {
    static FREQUENCY: std::sync::OnceLock<Option<i64>> = std::sync::OnceLock::new();
    let frequency = (*FREQUENCY.get_or_init(|| {
        let mut value = 0;
        unsafe { QueryPerformanceFrequency(&mut value) }
            .ok()
            .filter(|_| value > 0)
            .map(|_| value)
    }))?;
    let mut before = 0;
    let mut after = 0;
    unsafe { QueryPerformanceCounter(&mut before) }.ok()?;
    let unix_us = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_micros()
        .try_into()
        .ok()?;
    unsafe { QueryPerformanceCounter(&mut after) }.ok()?;
    let projected = project(frame_100ns, before, after, frequency, unix_us);
    if projected.is_none() {
        static REPORTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if !REPORTED.swap(true, std::sync::atomic::Ordering::Relaxed) {
            tracing::warn!(
                frame_100ns,
                before,
                after,
                frequency,
                "Capture clock projection rejected; capture timing remains unavailable"
            );
        }
    }
    projected
}

/// DXGI LastPresentTime is raw QPC ticks, unlike WGC's 100ns timestamp.
pub(crate) fn sample_ticks(ticks: i64) -> Option<CaptureClock> {
    static FREQUENCY: std::sync::OnceLock<Option<i64>> = std::sync::OnceLock::new();
    let frequency = (*FREQUENCY.get_or_init(|| {
        let mut value = 0;
        unsafe { QueryPerformanceFrequency(&mut value) }
            .ok()
            .map(|_| value)
    }))?;
    sample(ticks_to_100ns(ticks, frequency)?)
}
fn ticks_to_100ns(ticks: i64, frequency: i64) -> Option<i64> {
    if ticks <= 0 || frequency <= 0 {
        return None;
    }
    (i128::from(ticks) * 10_000_000 / i128::from(frequency))
        .try_into()
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dxgi_ticks_use_the_actual_frequency_and_reject_invalid_values() {
        assert_eq!(ticks_to_100ns(24_000_000, 24_000_000), Some(10_000_000));
        assert_eq!(ticks_to_100ns(24_000_024, 24_000_000), Some(10_000_010));
        for (ticks, freq) in [(0, 24_000_000), (-1, 24_000_000), (1, 0), (i64::MAX, 1)] {
            assert_eq!(ticks_to_100ns(ticks, freq), None);
        }
    }
    #[test]
    fn handles_non_ten_megahertz_qpc_and_subtraction_without_float_loss() {
        let time = project(
            10_000_000,
            24_000_000 + 240_000,
            24_000_000 + 240_048,
            24_000_000,
            1_796_345_678_901_000,
        )
        .unwrap();
        assert_eq!(time.callback_unix_us - time.compositor_unix_us, 10_001);
        assert_eq!(time.calibration_error_us, 2);
    }
    #[test]
    fn rejects_wrong_epochs_future_frames_invalid_frequency_and_underflow() {
        for args in [
            (0, 10, 11, 10, 100),
            (13_000_000, 10, 11, 10, 100),
            (1, 12, 11, 10, 100),
            (1, 10, 11, 0, 100),
            (1, 1000, 1001, 10, 1),
        ] {
            assert!(project(args.0, args.1, args.2, args.3, args.4).is_none());
        }
    }
    #[test]
    fn preserves_future_compositor_phase_instead_of_claiming_zero_latency() {
        let sample = project(
            10_140_000,
            10_000_000,
            10_000_020,
            10_000_000,
            1_796_345_678_901_000,
        )
        .unwrap();
        assert_eq!(sample.compositor_unix_us - sample.callback_unix_us, 13_999);
    }
}

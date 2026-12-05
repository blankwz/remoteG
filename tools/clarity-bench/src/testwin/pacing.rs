//! Process-local high resolution timer; no global timer-resolution changes.
use anyhow::{bail, Context, Result};
use std::time::{Duration, Instant};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_FAILED, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{
    CreateWaitableTimerExW, SetWaitableTimer, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, INFINITE,
    TIMER_ALL_ACCESS,
};
use windows::Win32::UI::WindowsAndMessaging::{
    MsgWaitForMultipleObjectsEx, MWMO_INPUTAVAILABLE, QS_ALLINPUT,
};

pub(super) struct Pacer {
    handle: HANDLE,
    period: Duration,
    next: Instant,
}

impl Pacer {
    pub(super) fn new(fps: u32) -> Result<Self> {
        if !(1..=240).contains(&fps) {
            bail!("测试源帧率需要1～240");
        }
        let handle = unsafe {
            CreateWaitableTimerExW(
                None,
                PCWSTR::null(),
                CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                TIMER_ALL_ACCESS.0,
            )
        }
        .context("创建高精度测试源计时器失败（需要Windows 10 1803或更新系统）")?;
        let period = Duration::from_secs_f64(1.0 / f64::from(fps));
        let pacer = Self {
            handle,
            period,
            next: Instant::now() + period,
        };
        pacer.arm()?;
        Ok(pacer)
    }

    fn arm(&self) -> Result<()> {
        let ticks = self
            .next
            .saturating_duration_since(Instant::now())
            .as_nanos()
            .div_ceil(100)
            .max(1);
        let due = -(ticks.min(i64::MAX as u128) as i64);
        unsafe { SetWaitableTimer(self.handle, &due, 0, None, None, false) }
            .context("设置测试源单次计时器失败")
    }

    /// true = timer, false = messages/system event. Never blocks message pumping.
    pub(super) fn wait(&self) -> Result<bool> {
        let event = unsafe {
            MsgWaitForMultipleObjectsEx(
                Some(&[self.handle]),
                INFINITE,
                QS_ALLINPUT,
                MWMO_INPUTAVAILABLE,
            )
        };
        if event == WAIT_FAILED {
            bail!(
                "等待测试源计时器失败：{}",
                windows::core::Error::from_thread()
            );
        }
        if event == WAIT_OBJECT_0 {
            return Ok(true);
        }
        if event.0 == WAIT_OBJECT_0.0 + 1 {
            return Ok(false);
        }
        bail!("测试源计时器返回意外等待状态：{}", event.0)
    }

    pub(super) fn rearm(&mut self) -> Result<()> {
        self.next = next_deadline(self.next, self.period, Instant::now());
        self.arm()
    }
}

fn next_deadline(previous: Instant, period: Duration, now: Instant) -> Instant {
    let next = previous + period;
    if next <= now {
        now + period
    } else {
        next
    }
}

impl Drop for Pacer {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.handle) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn late_source_drops_missed_ticks_instead_of_bursting_stale_frames() {
        let start = Instant::now();
        let period = Duration::from_millis(7);
        assert_eq!(
            next_deadline(start, period, start + Duration::from_millis(2)),
            start + period
        );
        assert_eq!(
            next_deadline(start, period, start + Duration::from_millis(70)),
            start + Duration::from_millis(77)
        );
    }
}

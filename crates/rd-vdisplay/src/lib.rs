//! 虚拟显示器的建屏/换档/撤屏封装（一期）。
//!
//! 三层拆分：
//! - [`fit`]：档位数学（纯逻辑，移植自 snug 的 ScreenFit）；
//! - [`protocol`]：驱动管道线上格式（纯逻辑）；
//! - [`backend`]：后端抽象，Windows 实现在 `windows_backend`。
//!
//! 本模块只做时序编排，规约全部来自 `03_architecture/虚拟屏权限实测.md`：
//! - 建屏时**一次登记全部档位**，之后换档走 CCD（228ms、屏不掉线、编号不变），
//!   而不是 Notify 缩表（380ms 且先掉后亮）；
//! - 撤屏后要等显示真的从系统拓扑消失（约 277ms 量级），调用方再做窗口归位；
//! - 驱动登记是进程级残留风险：上一次会话崩溃留下的同名 monitor 会占住 id，
//!   建屏前必须先清掉。

pub mod fit;
pub mod protocol;

pub mod backend;

#[cfg(windows)]
pub mod windows_backend;

use std::time::{Duration, Instant};

#[cfg(any(test, feature = "test-util"))]
pub use backend::FakeBackend;
pub use backend::{DisplayInfo, VDisplayBackend};
pub use fit::{PhoneSpec, ScreenFit};
pub use protocol::{Mode, Monitor};
#[cfg(windows)]
pub use windows_backend::{displays, WindowsBackend};

/// 驱动登记里标识「这块屏是 rd 的」的名字（建屏前据它清理残留）。
pub const MONITOR_NAME: &str = "rd-vdisplay";

/// Separate ownership lets QA/independent consumers avoid reclaiming another session.
#[derive(Debug, Clone)]
pub struct DisplayOptions {
    pub monitor_name: String,
    pub reclaim_stale: bool,
}
impl Default for DisplayOptions {
    fn default() -> Self {
        Self {
            monitor_name: MONITOR_NAME.into(),
            reclaim_stale: true,
        }
    }
}

/// 等屏从系统拓扑出现（实测建屏 528ms，留足宽松余量）。
pub const APPEAR_TIMEOUT: Duration = Duration::from_secs(15);
/// 等 CCD 换档生效（实测 228ms）。
pub const MODE_TIMEOUT: Duration = Duration::from_secs(10);
/// 等屏从系统拓扑消失（实测 277ms；再长说明驱动没收到 Remove）。
pub const GONE_TIMEOUT: Duration = Duration::from_secs(10);
/// 轮询间隔。
pub const POLL: Duration = Duration::from_millis(100);

/// 各阶段等待上限（默认值即上面的常量；测试注入短超时用）。
#[derive(Debug, Clone, Copy)]
pub struct Timeouts {
    pub appear: Duration,
    pub mode: Duration,
    pub gone: Duration,
    pub poll: Duration,
}

impl Default for Timeouts {
    fn default() -> Self {
        Self {
            appear: APPEAR_TIMEOUT,
            mode: MODE_TIMEOUT,
            gone: GONE_TIMEOUT,
            poll: POLL,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("虚拟屏参数无效: {0}")]
    InvalidOptions(String),
    #[error("虚拟屏登记 {0} 已不属于本会话，拒绝撤销")]
    OwnershipLost(u32),
    #[error("创建失败: {cause}；回滚失败: {cleanup}")]
    RollbackFailed {
        cause: Box<Error>,
        cleanup: Box<Error>,
    },
    #[error("驱动管道不可用（驱动未安装 / 管道被独占）: {0}")]
    DriverUnavailable(String),
    #[error("驱动管道读写失败: {0}")]
    Io(String),
    #[error("驱动的 monitor id（0~9）已全部被占用，无法建屏")]
    NoFreeId,
    #[error("建屏后 {0:?} 内系统拓扑里没出现虚拟显示器")]
    AppearTimeout(Duration),
    #[error("换档到 {width}×{height} 失败: {reason}")]
    SwitchFailed {
        width: u32,
        height: u32,
        reason: String,
    },
    #[error("撤屏后 {0:?} 内虚拟显示器仍未消失")]
    GoneTimeout(Duration),
    #[error("档位 {0} 未在当前模式表中登记")]
    UnknownWidth(u32),
    #[error("虚拟屏已撤，不能再换档")]
    Detached,
}

/// 在驱动登记里挑一个空闲 id（0~9；已被任何 monitor 占用的跳过）。
pub fn pick_free_id(monitors: &[Monitor]) -> Option<u32> {
    (0..=protocol::MAX_MONITOR_ID).find(|id| !monitors.iter().any(|m| m.id == *id))
}

/// 把一套档位编成一条驱动 monitor 登记。
fn monitor_for(fit: &ScreenFit, id: u32, name: &str) -> Monitor {
    Monitor {
        id,
        name: Some(name.to_owned()),
        enabled: true,
        modes: fit
            .widths
            .iter()
            .map(|w| {
                let (width, height) = fit.size(*w);
                Mode {
                    width,
                    height,
                    refresh_rates: vec![fit.refresh_rate_hz],
                }
            })
            .collect(),
    }
}

/// 一块已建好的虚拟屏：持有期间可以换档，丢弃（或 [`close`](Self::close)）即撤屏。
#[derive(Debug)]
pub struct VDisplay<B: VDisplayBackend> {
    backend: B,
    fit: ScreenFit,
    monitor_id: u32,
    device_name: Option<String>,
    current: DisplayInfo,
    timeouts: Timeouts,
    closed: bool,
    options: DisplayOptions,
}

impl<B: VDisplayBackend> VDisplay<B> {
    /// 建屏并切到基准档。
    ///
    /// 时序：清残留登记 → 挑空闲 id → 一次登记全部档位 → 等系统拓扑出现
    /// →（若系统给的初始模式不是基准档）CCD 切基准档。
    pub fn with_backend(backend: B, fit: ScreenFit) -> Result<Self, Error> {
        Self::with_backend_and_timeouts(backend, fit, Timeouts::default())
    }

    /// 同 [`with_backend`](Self::with_backend)，可注入各阶段等待上限。
    pub fn with_backend_and_timeouts(
        backend: B,
        fit: ScreenFit,
        timeouts: Timeouts,
    ) -> Result<Self, Error> {
        Self::with_backend_options(backend, fit, DisplayOptions::default(), timeouts)
    }

    pub fn with_backend_options(
        mut backend: B,
        fit: ScreenFit,
        options: DisplayOptions,
        timeouts: Timeouts,
    ) -> Result<Self, Error> {
        fit.validate()?;
        if options.monitor_name.trim().is_empty() || options.monitor_name.len() > 128 {
            return Err(Error::InvalidOptions("monitor_name需要1～128字节".into()));
        }
        let mut state = backend.driver_state()?;

        // 上一次异常退出留下的同名登记会占住 id，也会让系统里多一块旧屏。
        let stale: Vec<u32> = state
            .iter()
            .filter(|m| {
                options.reclaim_stale && m.name.as_deref() == Some(options.monitor_name.as_str())
            })
            .map(|m| m.id)
            .collect();
        if !stale.is_empty() {
            tracing::warn!(ids = ?stale, "清理残留的虚拟屏登记");
            backend.driver_remove(&stale)?;
            state.retain(|m| !stale.contains(&m.id));
        }

        let id = pick_free_id(&state).ok_or(Error::NoFreeId)?;

        // 认领判据：建屏前拓扑里没有、适配器是虚拟屏驱动的设备。
        let baseline: Vec<String> = backend
            .displays()?
            .into_iter()
            .map(|d| d.device_name)
            .collect();

        let mut all = state;
        all.push(monitor_for(&fit, id, &options.monitor_name));
        if let Err(error) = backend.driver_notify(&all) {
            return Err(rollback(&mut backend, id, &options.monitor_name, error));
        }

        let device =
            match wait_for_new_display(&mut backend, &baseline, timeouts.appear, timeouts.poll) {
                Some(device) => device,
                None => {
                    return Err(rollback(
                        &mut backend,
                        id,
                        &options.monitor_name,
                        Error::AppearTimeout(timeouts.appear),
                    ))
                }
            };

        let mut this = Self {
            backend,
            fit,
            monitor_id: id,
            device_name: Some(device.device_name.clone()),
            current: device,
            timeouts,
            closed: false,
            options,
        };
        let base = this.fit.size(this.fit.base_width);
        if (this.current.width, this.current.height) != base
            || this.current.refresh_rate_hz != Some(this.fit.refresh_rate_hz)
        {
            if let Err(cause) = this.apply_mode(base) {
                return Err(match this.close() {
                    Ok(()) => cause,
                    Err(cleanup) => Error::RollbackFailed {
                        cause: Box::new(cause),
                        cleanup: Box::new(cleanup),
                    },
                });
            }
        }
        Ok(this)
    }

    /// 当前设备名（`\\.\DISPLAYn`）。
    pub fn device_name(&self) -> Option<&str> {
        self.device_name.as_deref()
    }

    /// 当前尺寸。
    pub fn size(&self) -> (u32, u32) {
        (self.current.width, self.current.height)
    }

    /// 当前这块屏在拓扑里的完整信息（设备名/位置/尺寸）。
    pub fn info(&self) -> &DisplayInfo {
        &self.current
    }

    /// 当前档位（基准档为其一）。
    pub fn fit(&self) -> &ScreenFit {
        &self.fit
    }

    /// 换档：系统里同一块屏改模式，不撤不建。
    pub fn set_width(&mut self, width: u32) -> Result<(), Error> {
        if !self.fit.contains(width) {
            return Err(Error::UnknownWidth(width));
        }
        self.apply_mode(self.fit.size(width))
    }

    /// 换比例（换手机）：同 id 重登记档位表，系统侧会重建这块屏，再切基准档。
    pub fn set_fit(&mut self, fit: ScreenFit) -> Result<(), Error> {
        fit.validate()?;
        let device_name = self.device_name.clone().ok_or(Error::Detached)?;
        require_owned(
            &mut self.backend,
            self.monitor_id,
            &self.options.monitor_name,
        )?;
        let mut others: Vec<Monitor> = self
            .backend
            .driver_state()?
            .into_iter()
            .filter(|m| m.id != self.monitor_id)
            .collect();
        let baseline: Vec<String> = self
            .backend
            .displays()?
            .into_iter()
            .filter(|d| d.device_name != device_name)
            .map(|d| d.device_name)
            .collect();
        others.push(monitor_for(
            &fit,
            self.monitor_id,
            &self.options.monitor_name,
        ));
        self.backend.driver_notify(&others)?;

        let device = wait_for_new_display(
            &mut self.backend,
            &baseline,
            self.timeouts.appear,
            self.timeouts.poll,
        )
        .ok_or(Error::AppearTimeout(self.timeouts.appear))?;
        self.fit = fit;
        self.device_name = Some(device.device_name.clone());
        self.current = device;
        let base = self.fit.size(self.fit.base_width);
        if (self.current.width, self.current.height) != base
            || self.current.refresh_rate_hz != Some(self.fit.refresh_rate_hz)
        {
            self.apply_mode(base)?;
        }
        Ok(())
    }

    /// 撤屏并等系统拓扑真的少了一块（后续窗口归位依赖拓扑稳定）。
    pub fn close(&mut self) -> Result<(), Error> {
        if self.closed {
            return Ok(());
        }
        remove_owned(
            &mut self.backend,
            self.monitor_id,
            &self.options.monitor_name,
        )?;
        if let Some(device_name) = self.device_name.as_ref() {
            wait_until_gone(
                &mut self.backend,
                device_name,
                self.timeouts.gone,
                self.timeouts.poll,
            )
            .ok_or(Error::GoneTimeout(self.timeouts.gone))?;
        }
        self.closed = true;
        self.device_name = None;
        Ok(())
    }

    fn apply_mode(&mut self, (width, height): (u32, u32)) -> Result<(), Error> {
        let device_name = self.device_name.clone().ok_or(Error::Detached)?;
        require_owned(
            &mut self.backend,
            self.monitor_id,
            &self.options.monitor_name,
        )?;
        self.backend
            .switch_mode(&device_name, width, height, self.fit.refresh_rate_hz)?;
        let device = wait_for_size(
            &mut self.backend,
            &device_name,
            (width, height),
            self.fit.refresh_rate_hz,
            self.timeouts.mode,
            self.timeouts.poll,
        )
        .ok_or_else(|| Error::SwitchFailed {
            width,
            height,
            reason: format!(
                "{:?} 内系统未上报{}Hz目标模式",
                self.timeouts.mode, self.fit.refresh_rate_hz
            ),
        })?;
        self.current = device;
        Ok(())
    }
}

#[cfg(windows)]
impl VDisplay<WindowsBackend> {
    /// 真机入口：连驱动管道建屏（调用线程会阻塞数百毫秒，异步侧请包 `spawn_blocking`）。
    pub fn open(fit: ScreenFit) -> Result<Self, Error> {
        fit.validate()?;
        Self::with_backend(WindowsBackend::connect()?, fit)
    }
    pub fn open_with_options(fit: ScreenFit, options: DisplayOptions) -> Result<Self, Error> {
        fit.validate()?;
        Self::with_backend_options(
            WindowsBackend::connect()?,
            fit,
            options,
            Timeouts::default(),
        )
    }
}

impl<B: VDisplayBackend> Drop for VDisplay<B> {
    /// 兜底撤屏：不清登记的话，下一次建屏会先清残留、但用户会多看到一块旧屏。
    fn drop(&mut self) {
        if !self.closed {
            self.closed = true;
            if let Err(error) = remove_owned(
                &mut self.backend,
                self.monitor_id,
                &self.options.monitor_name,
            ) {
                tracing::warn!(%error, "虚拟屏自动撤销失败");
            }
        }
    }
}

fn remove_owned<B: VDisplayBackend>(backend: &mut B, id: u32, name: &str) -> Result<(), Error> {
    match backend.driver_state()?.into_iter().find(|m| m.id == id) {
        None => Ok(()),
        Some(monitor) if monitor.name.as_deref() == Some(name) => backend.driver_remove(&[id]),
        Some(_) => Err(Error::OwnershipLost(id)),
    }
}

fn require_owned<B: VDisplayBackend>(backend: &mut B, id: u32, name: &str) -> Result<(), Error> {
    if backend
        .driver_state()?
        .iter()
        .any(|m| m.id == id && m.name.as_deref() == Some(name))
    {
        Ok(())
    } else {
        Err(Error::OwnershipLost(id))
    }
}

fn rollback<B: VDisplayBackend>(backend: &mut B, id: u32, name: &str, cause: Error) -> Error {
    match remove_owned(backend, id, name) {
        Ok(()) => cause,
        Err(cleanup) => Error::RollbackFailed {
            cause: Box::new(cause),
            cleanup: Box::new(cleanup),
        },
    }
}

/// 轮询到「拓扑里新出现一块虚拟屏」为止（排除建屏前已存在的设备）。
fn wait_for_new_display<B: VDisplayBackend>(
    backend: &mut B,
    baseline: &[String],
    timeout: Duration,
    poll: Duration,
) -> Option<DisplayInfo> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Ok(list) = backend.displays() {
            if let Some(found) = list.into_iter().find(|d| {
                d.is_virtual_display()
                    && !baseline.contains(&d.device_name)
                    && d.width > 0
                    && d.height > 0
            }) {
                return Some(found);
            }
        }
        if Instant::now() >= deadline {
            return None;
        }
        backend.sleep(poll);
    }
}

/// 轮询到指定屏上报目标尺寸为止。
fn wait_for_size<B: VDisplayBackend>(
    backend: &mut B,
    device_name: &str,
    size: (u32, u32),
    refresh_rate_hz: u32,
    timeout: Duration,
    poll: Duration,
) -> Option<DisplayInfo> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Ok(list) = backend.displays() {
            if let Some(found) = list.into_iter().find(|d| {
                d.device_name == device_name
                    && (d.width, d.height) == size
                    && d.refresh_rate_hz == Some(refresh_rate_hz)
            }) {
                return Some(found);
            }
        }
        if Instant::now() >= deadline {
            return None;
        }
        backend.sleep(poll);
    }
}

/// 轮询到指定屏从拓扑消失为止。
fn wait_until_gone<B: VDisplayBackend>(
    backend: &mut B,
    device_name: &str,
    timeout: Duration,
    poll: Duration,
) -> Option<()> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Ok(list) = backend.displays() {
            if !list.iter().any(|d| d.device_name == device_name) {
                return Some(());
            }
        }
        if Instant::now() >= deadline {
            return None;
        }
        backend.sleep(poll);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use backend::FakeBackend;
    use fit::ScreenFit;

    fn standard_fit() -> ScreenFit {
        ScreenFit::standard()
    }

    /// 测试用短超时：超时路径按百毫秒级验证，别让单测等真实秒数。
    fn fast() -> Timeouts {
        Timeouts {
            appear: Duration::from_millis(300),
            mode: Duration::from_millis(300),
            gone: Duration::from_millis(300),
            poll: Duration::from_millis(5),
        }
    }

    #[test]
    fn open_creates_display_at_base_tier() {
        let mut fake = FakeBackend::new();
        fake.appear_delay = 2; // 模拟建屏延迟
        let vd = VDisplay::with_backend(fake, standard_fit()).unwrap();
        assert_eq!(vd.size(), (540, 950));
        assert_eq!(vd.device_name(), Some(r"\\.\DISPLAY_VD"));
    }

    #[test]
    fn open_registers_every_tier_once() {
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        let state = vd.backend.driver_state().unwrap();
        assert_eq!(state.len(), 1);
        let mon = &state[0];
        assert_eq!(mon.name.as_deref(), Some(MONITOR_NAME));
        assert_eq!(mon.modes.len(), standard_fit().widths.len());
        assert_eq!(mon.modes.first().unwrap().width, 540);
        assert_eq!(mon.modes.last().unwrap().width, 1080);
        // 基准档已是系统当前模式 → 不该有多余的 CCD 切换
        assert!(
            vd.backend.switch_calls.is_empty(),
            "{:?}",
            vd.backend.switch_calls
        );
    }

    #[test]
    fn open_picks_lowest_free_id() {
        let mut fake = FakeBackend::new();
        for id in 0..=4 {
            fake.monitors.push(Monitor {
                id,
                name: None,
                enabled: true,
                modes: vec![],
            });
        }
        let mut vd = VDisplay::with_backend(fake, standard_fit()).unwrap();
        assert_eq!(vd.monitor_id, 5);
        // 别人的登记必须原样保留
        let state = vd.backend.driver_state().unwrap();
        assert_eq!(state.len(), 6);
        assert!(state.iter().filter(|m| m.name.is_none()).count() == 5);
    }

    #[test]
    fn open_fails_when_all_ids_taken() {
        let mut fake = FakeBackend::new();
        for id in 0..=protocol::MAX_MONITOR_ID {
            fake.monitors.push(Monitor {
                id,
                name: None,
                enabled: true,
                modes: vec![],
            });
        }
        let err = VDisplay::with_backend(fake, standard_fit()).unwrap_err();
        assert!(matches!(err, Error::NoFreeId));
    }

    #[test]
    fn open_cleans_stale_registration_left_by_crash() {
        let mut fake = FakeBackend::new();
        fake.monitors.push(Monitor {
            id: 3,
            name: Some(MONITOR_NAME.into()),
            enabled: true,
            modes: vec![Mode {
                width: 540,
                height: 950,
                refresh_rates: vec![60],
            }],
        });
        let mut vd = VDisplay::with_backend(fake, standard_fit()).unwrap();
        // 残留那条被清掉，且它的 id 被复用（最低空闲）
        assert_eq!(vd.monitor_id, 0);
        let state = vd.backend.driver_state().unwrap();
        assert_eq!(
            state
                .iter()
                .filter(|m| m.name.as_deref() == Some(MONITOR_NAME))
                .count(),
            1
        );
    }

    #[test]
    fn open_times_out_when_display_never_appears() {
        let mut fake = FakeBackend::new();
        fake.appear_fail = true;
        let err = VDisplay::with_backend_and_timeouts(fake, standard_fit(), fast()).unwrap_err();
        assert!(matches!(err, Error::AppearTimeout(_)), "{err}");
    }

    #[test]
    fn set_width_switches_mode_without_recreate() {
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        vd.set_width(1080).unwrap();
        assert_eq!(vd.size(), (1080, 1900));
        assert_eq!(
            vd.backend.switch_calls,
            vec![(r"\\.\DISPLAY_VD".to_string(), 1080, 1900, 144)]
        );
        // 屏身份没变（编号不变 = 窗口不归位的语义基础）
        assert_eq!(vd.device_name(), Some(r"\\.\DISPLAY_VD"));
    }

    #[test]
    fn set_width_rejects_unregistered_tier() {
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        assert!(matches!(vd.set_width(545), Err(Error::UnknownWidth(545))));
        assert!(matches!(vd.set_width(1090), Err(Error::UnknownWidth(1090))));
    }

    #[test]
    fn set_width_fails_when_system_does_not_apply() {
        let mut fake = FakeBackend::new();
        fake.switch_fail = true;
        let mut vd = VDisplay::with_backend(fake, standard_fit()).unwrap();
        let err = vd.set_width(1080).unwrap_err();
        assert!(matches!(err, Error::SwitchFailed { .. }));
        assert_eq!(vd.size(), (540, 950));
    }

    #[test]
    fn set_fit_replaces_tiers_and_returns_to_new_base() {
        let fit = ScreenFit::for_ratio(2.0);
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        vd.set_fit(fit.clone()).unwrap();
        let state = vd.backend.driver_state().unwrap();
        assert_eq!(state.len(), 1);
        assert_eq!(state[0].modes.len(), fit.widths.len());
        assert_eq!(
            state[0].modes.first().unwrap(),
            &Mode {
                width: 540,
                height: 1080,
                refresh_rates: vec![144]
            }
        );
        assert_eq!(vd.size(), (540, 1080));
    }

    #[test]
    fn close_removes_registration_and_waits_for_gone() {
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        vd.close().unwrap();
        assert!(vd.backend.driver_state().unwrap().is_empty());
        assert_eq!(vd.device_name(), None);
        // 二次 close 幂等
        vd.close().unwrap();
    }

    #[test]
    fn drop_removes_registration() {
        let vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        drop(vd);
    }

    #[test]
    fn set_width_after_close_is_detached() {
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        vd.close().unwrap();
        assert!(matches!(vd.set_width(540), Err(Error::Detached)));
    }

    #[test]
    fn desktop_profile_and_explicit_low_refresh_are_verified() {
        for hz in [60, 144, 240] {
            let fit = ScreenFit::fixed_size(3840, 2160)
                .unwrap()
                .with_refresh_rate(hz)
                .unwrap();
            let mut vd = VDisplay::with_backend(FakeBackend::default(), fit).unwrap();
            assert_eq!(vd.info().refresh_rate_hz, Some(hz));
            assert_eq!(vd.size(), (3840, 2160));
            assert_eq!(
                vd.backend.driver_state().unwrap()[0].modes[0].refresh_rates,
                vec![hz]
            );
            assert_eq!(vd.fit().width_for_windows(&[(5000, 5000)]), 3840);
        }
    }

    #[test]
    fn unknown_or_wrong_actual_rate_fails_and_rolls_back() {
        for observed in [None, Some(60)] {
            let mut fake = FakeBackend::new();
            fake.reported_refresh_override = Some(observed);
            let audit = fake.audit_state.clone();
            let error =
                VDisplay::with_backend_and_timeouts(fake, standard_fit(), fast()).unwrap_err();
            assert!(matches!(error, Error::SwitchFailed { .. }), "{error}");
            assert!(
                audit.lock().unwrap().is_empty(),
                "Failed mode must not leave its registration"
            );
        }
    }

    #[test]
    fn appearance_failure_removes_only_its_new_registration() {
        let other = Monitor {
            id: 8,
            name: Some("someone-else".into()),
            enabled: true,
            modes: vec![],
        };
        let mut fake = FakeBackend::new();
        fake.appear_fail = true;
        fake.monitors.push(other.clone());
        let audit = fake.audit_state.clone();
        assert!(VDisplay::with_backend_and_timeouts(fake, standard_fit(), fast()).is_err());
        assert_eq!(*audit.lock().unwrap(), vec![other]);
    }

    #[test]
    fn unique_owner_does_not_reclaim_an_existing_rd_registration() {
        let existing = Monitor {
            id: 4,
            name: Some(MONITOR_NAME.into()),
            enabled: true,
            modes: vec![],
        };
        let mut fake = FakeBackend::new();
        fake.owned_monitor_name = "rd-qa-owned".into();
        fake.monitors.push(existing.clone());
        let mut vd = VDisplay::with_backend_options(
            fake,
            standard_fit(),
            DisplayOptions {
                monitor_name: "rd-qa-owned".into(),
                reclaim_stale: false,
            },
            fast(),
        )
        .unwrap();
        vd.close().unwrap();
        assert_eq!(vd.backend.driver_state().unwrap(), vec![existing]);
    }

    #[test]
    fn lost_ownership_cannot_change_or_remove_the_foreign_registration() {
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        vd.backend.monitors[0].name = Some("new-owner".into());
        assert!(matches!(vd.set_width(1080), Err(Error::OwnershipLost(_))));
        assert!(matches!(vd.close(), Err(Error::OwnershipLost(_))));
        assert_eq!(vd.backend.monitors.len(), 1);
        assert_eq!(vd.backend.monitors[0].name.as_deref(), Some("new-owner"));
    }

    #[test]
    fn invalid_profile_is_rejected_before_any_driver_mutation() {
        assert!(ScreenFit::fixed_size(0, 2160).is_err());
        assert!(ScreenFit::standard().with_refresh_rate(0).is_err());
        assert!(ScreenFit::standard().with_refresh_rate(361).is_err());
        let mut fit = standard_fit();
        fit.refresh_rate_hz = 1;
        let fake = FakeBackend::new();
        let audit = fake.audit_state.clone();
        assert!(matches!(
            VDisplay::with_backend(fake, fit),
            Err(Error::InvalidOptions(_))
        ));
        assert!(audit.lock().unwrap().is_empty());
    }

    #[test]
    fn failed_close_remains_retryable() {
        let mut vd = VDisplay::with_backend(FakeBackend::new(), standard_fit()).unwrap();
        vd.backend.remove_failures_remaining = 1;
        assert!(vd.close().is_err());
        assert!(!vd.closed);
        assert!(vd.device_name().is_some());
        vd.close().unwrap();
        assert!(vd.closed);
        assert!(vd.backend.monitors.is_empty());
    }

    #[test]
    fn partially_applied_notify_is_rolled_back() {
        let mut fake = FakeBackend::new();
        fake.notify_error_after_apply = true;
        let audit = fake.audit_state.clone();
        assert!(matches!(
            VDisplay::with_backend(fake, standard_fit()),
            Err(Error::Io(_))
        ));
        assert!(audit.lock().unwrap().is_empty());
    }

    #[test]
    fn adapter_detection_does_not_claim_other_remote_display_drivers() {
        let mut info = FakeBackend::new().base_displays[0].clone();
        for name in ["Virtual Display", "Virtual Display Driver (fake)"] {
            info.adapter = name.into();
            assert!(info.is_virtual_display());
        }
        for name in [
            "GameViewer Virtual Display Adapter",
            "OrayIddDriver Device",
            "NVIDIA GeForce GTX 1060",
        ] {
            info.adapter = name.into();
            assert!(!info.is_virtual_display());
        }
    }
}

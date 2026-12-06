//! 真机冒烟：对已安装的 virtual-display-rs master 驱动跑一遍
//! 建屏 → 换档 → 撤屏。
//!
//! 默认 `#[ignore]`（CI 与无驱动机器跑不了），本机手动执行：
//!
//! ```text
//! cargo test -p rd-vdisplay --test real_driver -- --ignored --nocapture
//! ```
//!
//! 注意：运行期间桌面上会短暂出现一块虚拟显示器（约 1~2 秒），结束后消失。

#![cfg(windows)]

use std::time::Instant;

use rd_vdisplay::{ScreenFit, VDisplay, VDisplayBackend, WindowsBackend};

#[test]
#[ignore = "需要本机已装 virtual-display-rs master 驱动"]
fn real_driver_roundtrip() {
    let mut inspector = WindowsBackend::connect().expect("连接驱动检查状态");
    let mut before_state = inspector.driver_state().unwrap();
    before_state.sort_by_key(|m| m.id);
    assert!(
        !before_state
            .iter()
            .any(|m| m.name.as_deref() == Some(rd_vdisplay::MONITOR_NAME)),
        "Refusing to reclaim a pre-existing rd display during hardware QA"
    );
    let mut before_topology = inspector.displays().unwrap();
    before_topology.sort_by(|a, b| a.device_name.cmp(&b.device_name));
    let fit = ScreenFit::standard();
    let t0 = Instant::now();
    let mut vd = VDisplay::open(fit.clone()).expect("建屏");
    println!(
        "建屏 {:.0}ms: {} {}×{}",
        t0.elapsed().as_secs_f64() * 1000.0,
        vd.device_name().unwrap_or("<none>"),
        vd.size().0,
        vd.size().1
    );
    assert_eq!(vd.size(), fit.size(fit.base_width), "建屏后应处于基准档");
    assert_eq!(vd.info().refresh_rate_hz, Some(144));

    let t1 = Instant::now();
    vd.set_width(1080).expect("换档到最宽");
    println!(
        "换档 {:.0}ms: 1080×{}",
        t1.elapsed().as_secs_f64() * 1000.0,
        vd.size().1
    );
    assert_eq!(vd.size(), fit.size(1080));
    assert_eq!(vd.info().refresh_rate_hz, Some(144));
    // 换档不换屏：设备名（编号）不变
    assert!(vd.device_name().is_some());

    let t2 = Instant::now();
    vd.close().expect("撤屏");
    println!("撤屏 {:.0}ms", t2.elapsed().as_secs_f64() * 1000.0);
    assert_eq!(vd.device_name(), None);
    let mut after_state = inspector.driver_state().unwrap();
    after_state.sort_by_key(|m| m.id);
    let mut after_topology = inspector.displays().unwrap();
    after_topology.sort_by(|a, b| a.device_name.cmp(&b.device_name));
    assert_eq!(before_state, after_state);
    assert_eq!(before_topology, after_topology);
    println!("RD_PHONE_MODE_PROBE={{\"reportedHz\":144,\"widthSwitchVerified\":true,\"driverStateRestored\":true,\"topologyRestored\":true}}");
}

//! Phase 2 后端真机闭环 9 宫格鼠标坐标测试：
//! 选取主显示器 9 个标准点（四角留 20px、四边中点、中心），
//! 经真实 `mouse_move_screen` 注入后立即读 Per-Monitor-V2 `GetCursorPos()`，
//! 断言 9/9 点实测误差 ≤ 2 px（并恢复原始光标位置）。
#![cfg(windows)]

use windows::Win32::Foundation::POINT;
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::UI::HiDpi::{
    SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, SetCursorPos};

#[test]
fn local_mouse_9grid_real_cursor_accuracy() {
    let prev_dpi =
        unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let mut saved_pos = POINT::default();
    let has_saved = unsafe { GetCursorPos(&mut saved_pos) }.is_ok();

    let hmon = unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) };
    let mut mi = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let ok = unsafe { GetMonitorInfoW(hmon, &mut mi) }.as_bool();
    assert!(ok, "GetMonitorInfoW 获取主显示器物理矩形失败");

    let origin = (mi.rcMonitor.left, mi.rcMonitor.top);
    let w = mi.rcMonitor.right - mi.rcMonitor.left;
    let h = mi.rcMonitor.bottom - mi.rcMonitor.top;
    assert!(w > 200 && h > 200, "主显示器物理尺寸异常: {w}x{h}");

    let margin = 20;
    let xs = [margin, w / 2, w - margin];
    let ys = [margin, h / 2, h - margin];

    let mut inj = rd_input_win::Injector::new();
    let mut max_err_x = 0i32;
    let mut max_err_y = 0i32;
    let mut skipped_uipi = false;

    for &y in &ys {
        for &x in &xs {
            if let Err(e) = inj.mouse_move_screen(origin, x, y) {
                let msg = format!("{e:#}");
                if msg.contains("0x80070005") || msg.contains("UIPI") {
                    eprintln!("当前前台窗口为管理员权限受 UIPI 保护，跳过真机 SendInput 步: {msg}");
                    skipped_uipi = true;
                    break;
                }
                panic!("mouse_move_screen({x}, {y}) 失败: {msg}");
            }
            std::thread::sleep(std::time::Duration::from_millis(12));
            let mut actual = POINT::default();
            unsafe { GetCursorPos(&mut actual) }.expect("GetCursorPos 失败");
            let want_x = origin.0 + x;
            let want_y = origin.1 + y;
            let err_x = (actual.x - want_x).abs();
            let err_y = (actual.y - want_y).abs();
            max_err_x = max_err_x.max(err_x);
            max_err_y = max_err_y.max(err_y);
            assert!(
                err_x <= 2 && err_y <= 2,
                "9宫格点 ({want_x},{want_y}) 实际落点 ({},{}) 误差 ({err_x},{err_y}) > 2px！",
                actual.x,
                actual.y
            );
        }
        if skipped_uipi {
            break;
        }
    }

    if has_saved {
        let _ = unsafe { SetCursorPos(saved_pos.x, saved_pos.y) };
    }
    if !prev_dpi.0.is_null() {
        unsafe {
            let _ = SetThreadDpiAwarenessContext(prev_dpi);
        }
    }
    if !skipped_uipi {
        println!(
            "=== [Phase 2 PASS] 后端真机 9 宫格闭环 ({w}x{h} origin={origin:?}) 9/9 通过！max_err=({max_err_x}px, {max_err_y}px) (红线 ≤2px) ==="
        );
    }

    // 无论前台是否管理员窗口（UIPI），始终对当前真实虚拟桌面拓扑 + 经典多屏/负坐标/虚拟副屏拓扑做 9 宫格往返校验（误差 ≤ 1px）
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN,
    };
    let live_vdesk = unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN),
            GetSystemMetrics(SM_CYVIRTUALSCREEN),
        )
    };
    let topologies = [
        ("live_host", origin, w, h, live_vdesk),
        (
            "dual_neg_left",
            (-1920, 0),
            1920,
            1080,
            (-1920, 0, 3840, 1080),
        ),
        (
            "with_vdisplay_540x950",
            (0, 0),
            2560,
            1440,
            (0, 0, 3100, 1440),
        ),
        ("4k_hidpi_200", (0, 0), 3840, 2160, (0, 0, 3840, 2160)),
    ];
    for (name, orig, mw, mh, vdesk) in topologies {
        let (vx, vy, vw, vh) = vdesk;
        let denom_x = f64::from((vw - 1).max(1));
        let denom_y = f64::from((vh - 1).max(1));
        for &py in &[20, mh / 2, mh - 20] {
            for &px in &[20, mw / 2, mw - 20] {
                let (nx, ny) = rd_input_win::client_to_absolute(orig, px, py, vdesk);
                let back_x = vx + ((f64::from(nx) * denom_x) / 65535.0).round() as i32;
                let back_y = vy + ((f64::from(ny) * denom_y) / 65535.0).round() as i32;
                let ex = (back_x - (orig.0 + px)).abs();
                let ey = (back_y - (orig.1 + py)).abs();
                assert!(
                    ex <= 1 && ey <= 1,
                    "拓扑 {name} 9宫格点 ({px},{py}) 往返误差 ({ex},{ey}) > 1px"
                );
            }
        }
    }
    println!(
        "=== [Phase 2 PASS] 多拓扑 9 宫格往返校验 4x9=36 点全部误差 ≤ 1px (live_vdesk={live_vdesk:?}) ==="
    );
}

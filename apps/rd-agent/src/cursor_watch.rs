//! 远端鼠标光标形态同步（对标 Parsec / RustDesk）：
//! 每 60ms 轻量查询一次 `GetCursorInfo`，仅在光标形态变化时向控制端推送
//! 标准 CSS 光标名（`default` / `text` / `pointer` / `ew-resize` 等，每条仅 ~10 字节）。

use std::sync::Arc;
use std::time::Duration;

use rd_proto::v0::{envelope, CursorShape};
use tokio_util::sync::CancellationToken;

use crate::session::SessionCtx;

/// 将当前系统光标映射为标准 CSS 光标名称。
#[cfg(windows)]
fn current_cursor_css() -> &'static str {
    use std::sync::OnceLock;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorInfo, LoadCursorW, CURSORINFO, CURSOR_SHOWING, IDC_APPSTARTING, IDC_ARROW,
        IDC_CROSS, IDC_HAND, IDC_IBEAM, IDC_NO, IDC_SIZEALL, IDC_SIZENESW, IDC_SIZENS,
        IDC_SIZENWSE, IDC_SIZEWE, IDC_WAIT,
    };

    static STD_CURSORS: OnceLock<Vec<(isize, &'static str)>> = OnceLock::new();
    let table = STD_CURSORS.get_or_init(|| {
        let defs = [
            (IDC_ARROW, "default"),
            (IDC_IBEAM, "text"),
            (IDC_HAND, "pointer"),
            (IDC_WAIT, "wait"),
            (IDC_APPSTARTING, "progress"),
            (IDC_CROSS, "crosshair"),
            (IDC_SIZENWSE, "nwse-resize"),
            (IDC_SIZENESW, "nesw-resize"),
            (IDC_SIZEWE, "ew-resize"),
            (IDC_SIZENS, "ns-resize"),
            (IDC_SIZEALL, "move"),
            (IDC_NO, "not-allowed"),
        ];
        defs.into_iter()
            .filter_map(|(id, css)| unsafe { LoadCursorW(None, id).ok().map(|h| (h.0 as isize, css)) })
            .collect()
    });

    let mut ci = CURSORINFO {
        cbSize: std::mem::size_of::<CURSORINFO>() as u32,
        ..Default::default()
    };
    if unsafe { GetCursorInfo(&mut ci) }.is_err() {
        return "default";
    }
    if (ci.flags.0 & CURSOR_SHOWING.0) == 0 {
        return "none";
    }
    let handle = ci.hCursor.0 as isize;
    for &(std_h, css) in table {
        if std_h == handle {
            return css;
        }
    }
    "default"
}

#[cfg(not(windows))]
fn current_cursor_css() -> &'static str {
    "default"
}

/// 启动本会话的光标形态监控任务（会话断开时随 `cancel` 自动退出）。
pub fn spawn(ctx: &Arc<SessionCtx>, cancel: CancellationToken) {
    let ctx = Arc::clone(ctx);
    tokio::spawn(async move {
        let mut last = "";
        let mut ticker = tokio::time::interval(Duration::from_millis(60));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                _ = cancel.cancelled() => break,
                _ = ticker.tick() => {}
            }
            let css = current_cursor_css();
            if css != last {
                last = css;
                if ctx
                    .send(
                        envelope::Msg::CursorShape(CursorShape {
                            css: css.to_string(),
                        }),
                        0,
                    )
                    .await
                    .is_err()
                {
                    break;
                }
            }
        }
    });
}

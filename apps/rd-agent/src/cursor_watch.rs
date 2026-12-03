//! 远端鼠标光标分离双通道同步（对标 RustDesk 工业级标准）：
//! - 轮询周期 16ms（60Hz+ 跟手）；
//! - 形态通道：标准系统光标下发 `CursorShape(css)`；自定义光标经 `GetIconInfo + GetDIBits`
//!   提取 32-bit RGBA 位图与热点，按内容寻址 64-bit Hash 去重（已发送缓存上限 4096 防句柄泄漏），
//!   首次发 zstd 压缩 `CursorData`，命中仅发 8 字节 `CursorId`；
//! - 位置通道：坐标/可见性变化时推送 `CursorPosition`，客户端配合 300ms 本地回声抑制。

use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration;

use rd_proto::v0::{envelope, CursorData, CursorId, CursorPosition, CursorShape};
use tokio_util::sync::CancellationToken;

use crate::session::SessionCtx;

/// 客户端光标缓存上限（与 RustDesk 4096 条上限对齐，防 Chrome 等应用动态光标句柄泄漏）。
const MAX_SENT_CURSORS: usize = 4096;

#[derive(Debug)]
struct CursorSnapshot {
    css: Option<&'static str>,
    custom: Option<CustomCursorBitmap>,
    x: i32,
    y: i32,
    visible: bool,
}

#[derive(Debug)]
struct CustomCursorBitmap {
    id: u64,
    hotx: i32,
    hoty: i32,
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

/// 64-bit FNV-1a 内容寻址哈希（与热点/尺寸共同参与，避免同图不同热点冲突）。
#[cfg_attr(not(windows), allow(dead_code))]
fn hash_cursor_bitmap(hotx: i32, hoty: i32, width: u32, height: u32, rgba: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut mix = |bytes: &[u8]| {
        for &b in bytes {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    mix(&hotx.to_le_bytes());
    mix(&hoty.to_le_bytes());
    mix(&width.to_le_bytes());
    mix(&height.to_le_bytes());
    mix(rgba);
    if h == 0 {
        1
    } else {
        h
    }
}

#[cfg(windows)]
fn extract_custom_cursor(
    hcursor: windows::Win32::UI::WindowsAndMessaging::HCURSOR,
) -> Option<CustomCursorBitmap> {
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetIconInfo, ICONINFO};

    unsafe {
        let mut ii = ICONINFO::default();
        if GetIconInfo(hcursor.into(), &mut ii).is_err() {
            return None;
        }
        let cleanup = || {
            if !ii.hbmColor.is_invalid() {
                let _ = DeleteObject(ii.hbmColor.into());
            }
            if !ii.hbmMask.is_invalid() {
                let _ = DeleteObject(ii.hbmMask.into());
            }
        };

        let target_bm = if !ii.hbmColor.is_invalid() {
            ii.hbmColor
        } else {
            ii.hbmMask
        };
        let mut bm = BITMAP::default();
        let got = GetObjectW(
            target_bm.into(),
            std::mem::size_of::<BITMAP>() as i32,
            Some((&mut bm as *mut BITMAP).cast()),
        );
        if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
            cleanup();
            return None;
        }
        let is_mono = ii.hbmColor.is_invalid();
        let w = (bm.bmWidth as u32).min(128);
        let raw_h = bm.bmHeight as u32;
        let h = if is_mono { (raw_h / 2).max(1) } else { raw_h }.min(128);

        let hdc = CreateCompatibleDC(None);
        if hdc.is_invalid() {
            cleanup();
            return None;
        }

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w as i32,
                biHeight: -(h as i32), // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut rgba = vec![0u8; (w * h * 4) as usize];
        let lines = if !is_mono {
            GetDIBits(
                hdc,
                ii.hbmColor,
                0,
                h,
                Some(rgba.as_mut_ptr().cast()),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            // 单色光标：mask 位图包含 AND（上半）和 XOR（下半）
            bmi.bmiHeader.biHeight = -(raw_h as i32);
            let mut mono = vec![0u8; (w * raw_h * 4) as usize];
            let l = GetDIBits(
                hdc,
                ii.hbmMask,
                0,
                raw_h,
                Some(mono.as_mut_ptr().cast()),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            if l > 0 {
                let half = (w * h * 4) as usize;
                for i in (0..half).step_by(4) {
                    let and_v = mono.get(i).copied().unwrap_or(255);
                    let xor_v = mono.get(half + i).copied().unwrap_or(0);
                    if and_v == 0 {
                        // 不透明黑/白像素
                        rgba[i] = xor_v;
                        rgba[i + 1] = xor_v;
                        rgba[i + 2] = xor_v;
                        rgba[i + 3] = 255;
                    } else if xor_v != 0 {
                        // 反色区用深灰描边可见化
                        rgba[i] = 240;
                        rgba[i + 1] = 240;
                        rgba[i + 2] = 240;
                        rgba[i + 3] = 255;
                    } else {
                        rgba[i + 3] = 0; // 透明
                    }
                }
            }
            l
        };

        let _ = DeleteDC(hdc);
        cleanup();
        if lines == 0 {
            return None;
        }
        // BGRA → RGBA
        if !is_mono {
            let mut any_alpha = false;
            for px in rgba.chunks_exact_mut(4) {
                px.swap(0, 2);
                if px[3] != 0 {
                    any_alpha = true;
                }
            }
            if !any_alpha {
                for px in rgba.chunks_exact_mut(4) {
                    if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                        px[3] = 255;
                    }
                }
            }
        }
        let hotx = ii.xHotspot as i32;
        let hoty = ii.yHotspot as i32;
        let id = hash_cursor_bitmap(hotx, hoty, w, h, &rgba);
        Some(CustomCursorBitmap {
            id,
            hotx,
            hoty,
            width: w,
            height: h,
            rgba,
        })
    }
}

/// 采集当前系统光标形态、自定义位图与屏幕位置。
#[cfg(windows)]
fn sample_cursor(last_handle: isize) -> (isize, CursorSnapshot) {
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
            .filter_map(|(id, css)| unsafe {
                LoadCursorW(None, id).ok().map(|h| (h.0 as isize, css))
            })
            .collect()
    });

    let mut ci = CURSORINFO {
        cbSize: std::mem::size_of::<CURSORINFO>() as u32,
        ..Default::default()
    };
    if unsafe { GetCursorInfo(&mut ci) }.is_err() {
        return (
            last_handle,
            CursorSnapshot {
                css: Some("default"),
                custom: None,
                x: 0,
                y: 0,
                visible: true,
            },
        );
    }
    let visible = (ci.flags.0 & CURSOR_SHOWING.0) != 0;
    let x = ci.ptScreenPos.x;
    let y = ci.ptScreenPos.y;
    if !visible {
        return (
            0,
            CursorSnapshot {
                css: Some("none"),
                custom: None,
                x,
                y,
                visible: false,
            },
        );
    }
    let handle = ci.hCursor.0 as isize;
    for &(std_h, css) in table {
        if std_h == handle {
            return (
                handle,
                CursorSnapshot {
                    css: Some(css),
                    custom: None,
                    x,
                    y,
                    visible: true,
                },
            );
        }
    }
    // 自定义光标：仅句柄变化时提取位图（避免 16ms 重复 GDI 读回）
    let custom = if handle != last_handle {
        extract_custom_cursor(ci.hCursor)
    } else {
        None
    };
    (
        handle,
        CursorSnapshot {
            css: if custom.is_none() && handle != last_handle {
                Some("default")
            } else {
                None
            },
            custom,
            x,
            y,
            visible: true,
        },
    )
}

#[cfg(not(windows))]
fn sample_cursor(last_handle: isize) -> (isize, CursorSnapshot) {
    (
        last_handle,
        CursorSnapshot {
            css: Some("default"),
            custom: None,
            x: 0,
            y: 0,
            visible: true,
        },
    )
}

/// 启动本会话的光标分离双通道监控任务（会话断开时随 `cancel` 自动退出）。
pub fn spawn(ctx: &Arc<SessionCtx>, cancel: CancellationToken) {
    let ctx = Arc::clone(ctx);
    tokio::spawn(async move {
        let mut last_css = "";
        let mut last_handle: isize = 0;
        let mut last_custom_id: u64 = 0;
        let mut last_pos: Option<(i32, i32, bool)> = None;
        let mut sent_ids: HashSet<u64> = HashSet::new();

        let mut ticker = tokio::time::interval(Duration::from_millis(16));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                _ = cancel.cancelled() => break,
                _ = ticker.tick() => {}
            }
            let (new_handle, snap) = sample_cursor(last_handle);
            last_handle = new_handle;

            // 1) 形态通道：自定义位图优先（内容寻址去重 + zstd）；标准系统光标走轻 CSS 名
            if let Some(bmp) = snap.custom {
                if bmp.id != last_custom_id {
                    last_custom_id = bmp.id;
                    last_css = "";
                    let msg = if sent_ids.contains(&bmp.id) {
                        envelope::Msg::CursorId(CursorId { id: bmp.id })
                    } else {
                        if sent_ids.len() >= MAX_SENT_CURSORS {
                            sent_ids.clear();
                        }
                        sent_ids.insert(bmp.id);
                        let rgba_zstd =
                            zstd::stream::encode_all(bmp.rgba.as_slice(), 1).unwrap_or(bmp.rgba);
                        envelope::Msg::CursorData(CursorData {
                            id: bmp.id,
                            hotx: bmp.hotx,
                            hoty: bmp.hoty,
                            width: bmp.width,
                            height: bmp.height,
                            rgba_zstd,
                        })
                    };
                    if ctx.send(msg, 0).await.is_err() {
                        break;
                    }
                }
            } else if let Some(css) = snap.css {
                if css != last_css {
                    last_css = css;
                    last_custom_id = 0;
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

            // 2) 位置通道：坐标或可见性变化时推送 CursorPosition
            let pos = (snap.x, snap.y, snap.visible);
            if last_pos != Some(pos) && (snap.x != 0 || snap.y != 0 || !snap.visible) {
                last_pos = Some(pos);
                if ctx
                    .send(
                        envelope::Msg::CursorPos(CursorPosition {
                            x: snap.x,
                            y: snap.y,
                            visible: snap.visible,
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

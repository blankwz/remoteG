//! testwin 子命令：Win32 测试窗口（PerMonitorV2 DPI + GDI 绘制，T-024）。
//!
//! 布局约定（供 compare 使用）：
//! - 四角 16×16 `#FF00FF` 定位标记 + 相邻 16×16 黑白棋盘（客户区最边缘）；
//! - 文字块：9/10/11/12/14/16 pt，ClearType 与灰度各一行，中英文混排；
//! - 彩色字配彩色背景（红/蓝/绿组合）；
//! - 1 px 细线（间距 1/2/3）与 1 px 网格；
//! - `clock` 模式计时器目标约60Hz；实际源绘制速率需用时间码/帧号核对；
//! - `scroll` 模式文字区每帧滚动 1 px；
//! - 左键点击计数与坐标同时写入窗口标题 `clarity-bench clicks=<n> last=<x>,<y>`；
//! - 右键弹出 3 项上下文菜单（TrackPopupMenu，供 T-025 用例）。

mod cached;
mod gpu;
mod pacing;

use anyhow::{bail, Context, Result};
use std::cell::RefCell;
use std::io::Write;
use std::time::Instant;
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM};
use windows::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, CreateFontW, CreatePen,
    CreateSolidBrush, DeleteDC, DeleteObject, EndPaint, FillRect, GetDeviceCaps,
    GetTextExtentPoint32W, IntersectClipRect, InvalidateRect, LineTo, MoveToEx, RestoreDC, SaveDC,
    SelectObject, SetBkMode, SetTextColor, TextOutW, UpdateWindow, ValidateRect,
    ANTIALIASED_QUALITY, CLEARTYPE_QUALITY, CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, DEFAULT_PITCH,
    FW_NORMAL, HDC, HFONT, LOGPIXELSY, OUT_DEFAULT_PRECIS, PAINTSTRUCT, PS_SOLID, SRCCOPY,
    TRANSPARENT,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::SystemInformation::GetLocalTime;
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    DPI_AWARENESS_CONTEXT_SYSTEM_AWARE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AdjustWindowRect, AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu,
    DestroyWindow, DispatchMessageW, GetClientRect, GetMessageW, LoadCursorW, PeekMessageW,
    PostQuitMessage, RegisterClassW, SetTimer, SetWindowTextW, ShowWindow, TrackPopupMenu,
    TranslateMessage, UpdateLayeredWindow, CS_HREDRAW, CS_VREDRAW, CW_USEDEFAULT, IDC_ARROW,
    MF_STRING, MSG, PM_REMOVE, SW_SHOW, TPM_NONOTIFY, TPM_RETURNCMD, TPM_RIGHTBUTTON, ULW_OPAQUE,
    WINDOW_EX_STYLE, WM_QUIT, WNDCLASSW, WS_EX_LAYERED, WS_OVERLAPPEDWINDOW, WS_POPUP,
};

/// 测试模式。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// 静止文字画面（清晰度基准）。
    Static,
    /// 文字区每帧滚动 1 px。
    Scroll,
    /// 静止画面 + 右上角毫秒时间码/帧计数（延迟基准）。
    Clock,
}

/// testwin 选项。
#[derive(Debug, Clone, Copy)]
pub struct TestwinOptions {
    pub mode: Mode,
    /// 客户区宽（物理像素）。
    pub width: i32,
    /// 客户区高（物理像素）。
    pub height: i32,
    /// Opt-in CPU paint telemetry; never changes marker time or flush policy.
    pub trace_paint: bool,
    pub cached_clock: bool,
    pub layered_clock: bool,
    pub gpu_clock: bool,
    pub source_fps: u32,
    pub origin: Option<(i32, i32)>,
    pub fullscreen: bool,
    pub present_sync_interval: u32,
    pub present_stats: bool,
    pub verify_gpu_source: bool,
    pub allow_tearing: bool,
}

impl TestwinOptions {
    /// 解析 `testwin [--mode static|scroll|clock] [--size WxH] [--trace-paint]`。
    pub fn parse(args: &[String]) -> Result<Self> {
        let mut opts = Self {
            mode: Mode::Static,
            width: 1280,
            height: 800,
            trace_paint: false,
            cached_clock: false,
            layered_clock: false,
            gpu_clock: false,
            source_fps: 60,
            origin: None,
            fullscreen: false,
            present_sync_interval: 0,
            present_stats: false,
            verify_gpu_source: false,
            allow_tearing: false,
        };
        let mut i = 0;
        while i < args.len() {
            match args[i].as_str() {
                "--trace-paint" => opts.trace_paint = true,
                "--present-stats" => opts.present_stats = true,
                "--verify-gpu-source" => opts.verify_gpu_source = true,
                "--allow-tearing" => opts.allow_tearing = true,
                "--present-sync-interval" => {
                    i += 1;
                    opts.present_sync_interval = args
                        .get(i)
                        .context("--present-sync-interval需要0或1")?
                        .parse()?;
                }
                "--fullscreen" => opts.fullscreen = true,
                "--cached-clock" => opts.cached_clock = true,
                "--gpu-clock" => {
                    opts.cached_clock = true;
                    opts.gpu_clock = true;
                }
                "--layered-clock" => {
                    opts.cached_clock = true;
                    opts.layered_clock = true;
                }
                "--source-fps" => {
                    i += 1;
                    opts.source_fps = args
                        .get(i)
                        .context("--source-fps 需要帧率")?
                        .parse()
                        .context("--source-fps 需要1～240的整数")?;
                }
                "--origin" => {
                    if opts.origin.is_some() {
                        bail!("--origin 不得重复");
                    }
                    i += 1;
                    let raw = args.get(i).context("--origin 需要X,Y")?;
                    let (x, y) = raw.split_once(',').context("--origin 需要X,Y")?;
                    let (x, y): (i32, i32) = (x.parse()?, y.parse()?);
                    if !(-32768..=32767).contains(&x) || !(-32768..=32767).contains(&y) {
                        bail!("--origin 超出Win32坐标范围");
                    }
                    opts.origin = Some((x, y));
                }
                "--mode" => {
                    i += 1;
                    opts.mode = match args.get(i).map(String::as_str) {
                        Some("static") => Mode::Static,
                        Some("scroll") => Mode::Scroll,
                        Some("clock") => Mode::Clock,
                        _ => bail!("--mode 需要 static|scroll|clock"),
                    };
                }
                "--size" => {
                    i += 1;
                    let raw = args.get(i).context("--size 需要 WxH（如 1280x800）")?;
                    let (w, h) = parse_size(raw)?;
                    opts.width = w;
                    opts.height = h;
                }
                other => bail!("testwin 未知参数: {other}（支持 --mode <…> --size <WxH>）"),
            }
            i += 1;
        }
        if !(64..=16384).contains(&opts.width) || !(64..=16384).contains(&opts.height) {
            bail!(
                "--size 超出范围（64..=16384）: {}x{}",
                opts.width,
                opts.height
            );
        }
        if !(1..=240).contains(&opts.source_fps) {
            bail!("--source-fps 需要1～240的整数");
        }
        if opts.cached_clock && opts.mode != Mode::Clock {
            bail!("--cached-clock 只能用于clock模式");
        }
        if opts.gpu_clock && opts.layered_clock {
            bail!("GPU与layered源不能同时启用");
        }
        if opts.fullscreen && (!opts.gpu_clock || opts.origin.is_none()) {
            bail!("--fullscreen 需要--gpu-clock和显式--origin");
        }
        if !opts.gpu_clock
            && args.iter().any(|arg| {
                matches!(
                    arg.as_str(),
                    "--present-stats"
                        | "--present-sync-interval"
                        | "--verify-gpu-source"
                        | "--allow-tearing"
                )
            })
        {
            bail!("呈现控制/统计参数只适用于GPU源");
        }
        if opts.allow_tearing && opts.present_sync_interval != 0 {
            bail!("--allow-tearing只允许GPU源Present(0)");
        }
        if opts.present_sync_interval > 1
            || ((opts.present_sync_interval != 0 || opts.present_stats) && !opts.gpu_clock)
        {
            bail!("GPU源只允许present sync interval为0/1；呈现统计也需要GPU源");
        }
        if !opts.cached_clock && opts.source_fps != 60 {
            bail!("自定义源帧率需要--cached-clock、--layered-clock或--gpu-clock；原GDI模式保持16ms计时器");
        }
        Ok(opts)
    }
}

fn parse_size(raw: &str) -> Result<(i32, i32)> {
    let (w, h) = raw
        .split_once(['x', 'X'])
        .context("--size 格式应为 WxH（如 1280x800）")?;
    let w: i32 = w
        .trim()
        .parse()
        .with_context(|| format!("--size 宽非法: {raw}"))?;
    let h: i32 = h
        .trim()
        .parse()
        .with_context(|| format!("--size 高非法: {raw}"))?;
    Ok((w, h))
}

/// 窗口会话状态（消息循环单线程访问）。
struct AppState {
    opts: TestwinOptions,
    frame: u64,
    clicks: u32,
    last_click: Option<(i32, i32)>,
    client_w: i32,
    client_h: i32,
    cache: Option<cached::SceneCache>,
    gpu: Option<gpu::GpuClock>,
    failure: Option<String>,
}

thread_local! {
    static STATE: RefCell<AppState> = const {
        RefCell::new(AppState {
            opts: TestwinOptions { mode: Mode::Static, width: 1280, height: 800, trace_paint: false, cached_clock: false, layered_clock: false, gpu_clock: false, source_fps: 60, origin: None, fullscreen:false,present_sync_interval:0,present_stats:false,verify_gpu_source:false,allow_tearing:false },
            frame: 0,
            clicks: 0,
            last_click: None,
            client_w: 1280,
            client_h: 800,
            cache: None,
            gpu: None,
            failure: None,
        })
    };
}

/// 创建窗口并进入消息循环，窗口关闭后返回。
pub fn run(opts: TestwinOptions) -> Result<()> {
    let mut pacer = if opts.cached_clock {
        Some(pacing::Pacer::new(opts.source_fps)?)
    } else {
        None
    };
    unsafe {
        // WM_GETMINMAXINFO may arrive during CreateWindowEx, before WM_SIZE.
        STATE.with(|s| {
            let mut st = s.borrow_mut();
            st.opts = opts;
            st.client_w = opts.width;
            st.client_h = opts.height;
        });
        // PerMonitorV2：每个显示器独立 DPI；不支持时退回 system aware。
        if SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2).is_err() {
            let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_SYSTEM_AWARE);
        }
        let hinstance = GetModuleHandleW(None)?;
        let wc = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(wndproc),
            hInstance: hinstance.into(),
            hCursor: LoadCursorW(None, IDC_ARROW)?,
            lpszClassName: w!("clarity-bench-testwin"),
            ..Default::default()
        };
        RegisterClassW(&wc);

        let mut rect = RECT {
            left: 0,
            top: 0,
            right: opts.width,
            bottom: opts.height,
        };
        let style = if opts.layered_clock || opts.gpu_clock {
            WS_POPUP
        } else {
            WS_OVERLAPPEDWINDOW
        };
        let _ = AdjustWindowRect(&mut rect, style, false);
        let hwnd = CreateWindowExW(
            if opts.layered_clock {
                WS_EX_LAYERED
            } else if opts.fullscreen {
                windows::Win32::UI::WindowsAndMessaging::WS_EX_APPWINDOW
                    | windows::Win32::UI::WindowsAndMessaging::WS_EX_TOPMOST
            } else {
                WINDOW_EX_STYLE::default()
            },
            w!("clarity-bench-testwin"),
            w!("clarity-bench clicks=0 last=-,-"),
            style,
            opts.origin.map_or(CW_USEDEFAULT, |p| p.0),
            opts.origin.map_or(CW_USEDEFAULT, |p| p.1),
            rect.right - rect.left,
            rect.bottom - rect.top,
            None,
            None,
            Some(hinstance.into()),
            None,
        )?;

        if opts.fullscreen {
            use windows::Win32::Graphics::Gdi::{
                GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
            };
            let mut monitor = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(
                MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST),
                &mut monitor,
            )
            .as_bool()
                || opts.origin != Some((monitor.rcMonitor.left, monitor.rcMonitor.top))
                || (opts.width, opts.height)
                    != (
                        monitor.rcMonitor.right - monitor.rcMonitor.left,
                        monitor.rcMonitor.bottom - monitor.rcMonitor.top,
                    )
            {
                let _ = DestroyWindow(hwnd);
                bail!("全屏测试源需要精确覆盖所选显示器，拒绝跨屏或越界布局");
            }
        }

        let mut client = RECT::default();
        GetClientRect(hwnd, &mut client)?;
        STATE.with(|s| {
            let mut st = s.borrow_mut();
            st.opts = opts;
            st.client_w = client.right - client.left;
            st.client_h = client.bottom - client.top;
        });

        let _ = writeln!(
            std::io::stdout().lock(),
            "RD_SOURCE_CONFIG={}",
            serde_json::json!({
            "sourceMode": if opts.gpu_clock { "gpu" } else if opts.layered_clock { "layered" } else if opts.cached_clock { "cached" } else { "gdi" },
                "timerKind": if opts.cached_clock { "high-resolution-waitable" } else { "legacy-wm-timer-16ms" },
                "targetFps": opts.source_fps, "width": client.right - client.left, "height": client.bottom - client.top,
                "presentSyncInterval":opts.present_sync_interval,"presentStatisticsEnabled":opts.present_stats,
                "gpuSourceVerificationEnabled":opts.verify_gpu_source,
                "allowTearing":opts.allow_tearing,
            })
        );

        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = UpdateWindow(hwnd);
        if opts.fullscreen {
            use windows::Win32::System::Com::{
                CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
            };
            use windows::Win32::UI::Shell::{ITaskbarList2, TaskbarList};
            use windows::Win32::UI::WindowsAndMessaging::{
                SetForegroundWindow, SetWindowPos, HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE,
            };
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            let shell: ITaskbarList2 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
            shell.HrInit()?;
            shell.MarkFullscreenWindow(hwnd, true)?;
            let activated = SetForegroundWindow(hwnd).as_bool();
            SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE,
            )?;
            println!(
                "RD_SOURCE_FULLSCREEN={}",
                serde_json::json!({"marked":true,"activationReturned":activated})
            );
        }
        if opts.mode != Mode::Static && !opts.cached_clock {
            SetTimer(Some(hwnd), 1, 16, None); // ≈60 fps
        }

        // Configuration is emitted before ShowWindow. Do not let the parent
        // focus its controller until the source's initial activation has returned.
        if let Some(failure) = STATE.with(|s| s.borrow_mut().failure.take()) {
            let _ = DestroyWindow(hwnd);
            bail!(failure);
        }
        let mut ready_rect = RECT::default();
        GetClientRect(hwnd, &mut ready_rect)?;
        let _ = writeln!(
            std::io::stdout().lock(),
            "RD_SOURCE_READY={}",
            serde_json::json!({
                "initialShowUpdateReturned": true,
                "width": ready_rect.right - ready_rect.left,
                "height": ready_rect.bottom - ready_rect.top,
            })
        );

        let result = pump_messages(hwnd, pacer.as_mut());
        STATE.with(|s| s.borrow_mut().cache = None);
        STATE.with(|s| s.borrow_mut().gpu = None);
        if let Some(failure) = STATE.with(|s| s.borrow_mut().failure.take()) {
            let _ = DestroyWindow(hwnd);
            bail!(failure);
        }
        if result.is_err() {
            let _ = DestroyWindow(hwnd);
        }
        result?;
    }
    Ok(())
}

unsafe fn pump_messages(hwnd: HWND, pacer: Option<&mut pacing::Pacer>) -> Result<()> {
    let mut msg = MSG::default();
    if let Some(pacer) = pacer {
        loop {
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                if msg.message == WM_QUIT {
                    return Ok(());
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            if pacer.wait()? {
                pacer.rearm()?;
                advance_frame(hwnd);
            }
        }
    }
    loop {
        match GetMessageW(&mut msg, None, 0, 0).0 {
            -1 => bail!("读取测试窗口消息失败"),
            0 => return Ok(()),
            _ => {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{
        MINMAXINFO, WM_CONTEXTMENU, WM_DESTROY, WM_ERASEBKGND, WM_GETMINMAXINFO, WM_LBUTTONDOWN,
        WM_PAINT, WM_SIZE, WM_TIMER,
    };
    match msg {
        WM_GETMINMAXINFO if STATE.with(|s| s.borrow().opts.cached_clock) => {
            let _ = DefWindowProcW(hwnd, msg, wparam, lparam);
            if lparam.0 != 0 {
                let opts = STATE.with(|s| s.borrow().opts);
                let mut rect = RECT {
                    left: 0,
                    top: 0,
                    right: opts.width,
                    bottom: opts.height,
                };
                let style = if opts.layered_clock || opts.gpu_clock {
                    WS_POPUP
                } else {
                    WS_OVERLAPPEDWINDOW
                };
                if AdjustWindowRect(&mut rect, style, false).is_ok() {
                    let limits = &mut *(lparam.0 as *mut MINMAXINFO);
                    limits.ptMaxTrackSize.x = limits.ptMaxTrackSize.x.max(rect.right - rect.left);
                    limits.ptMaxTrackSize.y = limits.ptMaxTrackSize.y.max(rect.bottom - rect.top);
                }
            }
            return LRESULT(0);
        }
        WM_PAINT => {
            if STATE.with(|s| s.borrow().opts.cached_clock) {
                if let Err(error) = paint_cached_clock(hwnd) {
                    STATE.with(|s| {
                        s.borrow_mut().failure = Some(format!("缓存测试源绘制失败：{error:#}"))
                    });
                    let mut ps = PAINTSTRUCT::default();
                    BeginPaint(hwnd, &mut ps);
                    let _ = EndPaint(hwnd, &ps);
                    PostQuitMessage(1);
                }
            } else {
                paint(hwnd);
            }
        }
        WM_ERASEBKGND => return LRESULT(1),
        WM_TIMER => advance_frame(hwnd),
        WM_LBUTTONDOWN => on_click(hwnd, lparam),
        WM_CONTEXTMENU => on_context_menu(hwnd, lparam),
        WM_SIZE => update_size(lparam),
        WM_DESTROY => PostQuitMessage(0),
        _ => {}
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

unsafe fn paint(hwnd: HWND) {
    let paint_started = Instant::now();
    let mut ps = PAINTSTRUCT::default();
    let hdc = BeginPaint(hwnd, &mut ps);
    let (w, h) = STATE.with(|s| {
        let st = s.borrow();
        (st.client_w, st.client_h)
    });
    if w <= 0 || h <= 0 {
        let _ = EndPaint(hwnd, &ps);
        return;
    }
    // 双缓冲，避免时钟/滚动重绘闪烁。
    let mem = CreateCompatibleDC(Some(hdc));
    let bmp = CreateCompatibleBitmap(hdc, w, h);
    let old = SelectObject(mem, bmp.into());
    let marker = draw_scene(mem, w, h, true);
    let blit_started = Instant::now();
    let _ = BitBlt(hdc, 0, 0, w, h, Some(mem), 0, 0, SRCCOPY);
    let blit_finished = Instant::now();
    let _ = SelectObject(mem, old);
    let _ = DeleteObject(bmp.into());
    let _ = DeleteDC(mem);
    let _ = EndPaint(hwnd, &ps);
    let paint_finished = Instant::now();
    report_paint(
        marker,
        paint_started,
        blit_started,
        blit_finished,
        paint_finished,
        "BitBlt",
    );
}

fn report_paint(
    marker: Option<SourceMarker>,
    paint_started: Instant,
    blit_started: Instant,
    blit_finished: Instant,
    paint_finished: Instant,
    presentation_api: &'static str,
) {
    if let (true, Some(marker)) = (STATE.with(|s| s.borrow().opts.trace_paint), marker) {
        // Log only after EndPaint. These are CPU API intervals, not GPU
        // completion, compositor presentation, or physical scan-out.
        let _ = writeln!(
            std::io::stdout().lock(),
            "RD_SOURCE_PAINT={}",
            serde_json::json!({
                "sourceUnixMs": marker.unix_ms,
                "sourceFrame": marker.frame,
                "sourceWidth": STATE.with(|s|s.borrow().client_w),
                "sourceHeight": STATE.with(|s|s.borrow().client_h),
                "sceneUs": blit_started.duration_since(paint_started).as_micros(),
                "presentationApi": presentation_api,
                "markerToPresentUs": blit_started.duration_since(marker.generated).as_micros(),
                "presentApiUs": blit_finished.duration_since(blit_started).as_micros(),
                "markerToPaintEndUs": paint_finished.duration_since(marker.generated).as_micros(),
                "paintUs": paint_finished.duration_since(paint_started).as_micros(),
            })
        );
    }
}

unsafe fn paint_cached_clock(hwnd: HWND) -> Result<()> {
    if STATE.with(|s| s.borrow().opts.gpu_clock) {
        return paint_gpu_clock(hwnd);
    }
    let started = Instant::now();
    let (w, h, frame) = STATE.with(|s| {
        let st = s.borrow();
        (st.client_w, st.client_h, st.frame)
    });
    if w <= 0 || h <= 0 {
        let mut ps = PAINTSTRUCT::default();
        BeginPaint(hwnd, &mut ps);
        let _ = EndPaint(hwnd, &ps);
        return Ok(());
    }
    let mut cache = STATE.with(|s| s.borrow_mut().cache.take());
    if !cache.as_ref().is_some_and(|cache| cache.matches(w, h)) {
        let replacement = cached::SceneCache::new(hwnd, w, h)?;
        draw_scene(replacement.background_dc(), w, h, false);
        cache = Some(replacement);
    }
    let cache = cache.expect("cache created above");
    cache.reset_frame()?;
    let mem = cache.frame_dc();
    draw_clock(mem, w, GetDeviceCaps(Some(mem), LOGPIXELSY), frame);
    let marker = draw_optical_marker(mem, w, h, frame);
    let blit_started = Instant::now();
    let layered = STATE.with(|s| s.borrow().opts.layered_clock);
    let (submitted, blit_finished) = if layered {
        let size = SIZE { cx: w, cy: h };
        let origin = POINT { x: 0, y: 0 };
        let result = UpdateLayeredWindow(
            hwnd,
            None,
            None,
            Some(&size),
            Some(mem),
            Some(&origin),
            COLORREF(0),
            None,
            ULW_OPAQUE,
        );
        let end = Instant::now();
        let _ = ValidateRect(Some(hwnd), None);
        (result, end)
    } else {
        let mut ps = PAINTSTRUCT::default();
        let front = BeginPaint(hwnd, &mut ps);
        let result = BitBlt(front, 0, 0, w, h, Some(mem), 0, 0, SRCCOPY);
        let end = Instant::now();
        let _ = EndPaint(hwnd, &ps);
        (result, end)
    };
    submitted?;
    STATE.with(|s| s.borrow_mut().cache = Some(cache));
    report_paint(
        marker,
        started,
        blit_started,
        blit_finished,
        Instant::now(),
        if layered {
            "UpdateLayeredWindow"
        } else {
            "BitBlt"
        },
    );
    Ok(())
}

unsafe fn paint_gpu_clock(hwnd: HWND) -> Result<()> {
    let started = Instant::now();
    let (w, h, frame) = STATE.with(|s| {
        let st = s.borrow();
        (st.client_w, st.client_h, st.frame)
    });
    if w <= 0 || h <= 0 {
        let _ = ValidateRect(Some(hwnd), None);
        return Ok(());
    }
    let mut gpu = STATE.with(|s| s.borrow_mut().gpu.take());
    if !gpu.as_ref().is_some_and(|g| g.matches(w, h)) {
        // Only one flip swap chain may own an HWND; release the previous one first.
        drop(gpu.take());
        let background = cached::SceneCache::new(hwnd, w, h)?;
        draw_scene(background.background_dc(), w, h, false);
        gpu = Some(gpu::GpuClock::new(
            hwnd,
            w,
            h,
            &background.background_bgra()?,
            STATE.with(|s| s.borrow().opts),
        )?);
    }
    let gpu = gpu.expect("GPU source initialized above");
    let generated = Instant::now();
    let unix_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_millis() as u64;
    let code = crate::latency_code::encode(unix_ms, frame as u16);
    gpu.draw(&code);
    gpu.verify_source(&code, unix_ms, frame as u16)?;
    let present_start = Instant::now();
    gpu.present()?;
    let present_end = Instant::now();
    let _ = ValidateRect(Some(hwnd), None);
    STATE.with(|s| s.borrow_mut().gpu = Some(gpu));
    report_paint(
        Some(SourceMarker {
            unix_ms,
            frame: frame as u16,
            generated,
        }),
        started,
        present_start,
        present_end,
        Instant::now(),
        if STATE.with(|s| s.borrow().opts.present_sync_interval) == 0 {
            "DXGI Present(0)"
        } else {
            "DXGI Present(1)"
        },
    );
    Ok(())
}

unsafe fn advance_frame(hwnd: HWND) {
    STATE.with(|s| s.borrow_mut().frame += 1);
    let _ = InvalidateRect(Some(hwnd), None, false);
    let _ = UpdateWindow(hwnd);
}

unsafe fn update_size(lparam: LPARAM) {
    let w = (lparam.0 & 0xFFFF) as u16 as i32;
    let h = ((lparam.0 >> 16) & 0xFFFF) as u16 as i32;
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.client_w = w;
        st.client_h = h;
        st.cache = None;
    });
}

unsafe fn on_click(hwnd: HWND, lparam: LPARAM) {
    let x = lparam.0 as i16 as i32;
    let y = (lparam.0 >> 16) as i16 as i32;
    let title = STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.clicks += 1;
        st.last_click = Some((x, y));
        st.cache = None;
        format!("clarity-bench clicks={} last={},{}", st.clicks, x, y)
    });
    let _ = SetWindowTextW(hwnd, &HSTRING::from(title));
    let _ = InvalidateRect(Some(hwnd), None, false);
}

unsafe fn on_context_menu(hwnd: HWND, lparam: LPARAM) {
    let x = lparam.0 as i16 as i32;
    let y = (lparam.0 >> 16) as i16 as i32;
    if x == -1 && y == -1 {
        return; // 键盘触发的上下文菜单，忽略
    }
    let Ok(menu) = CreatePopupMenu() else {
        return;
    };
    let _ = AppendMenuW(menu, MF_STRING, 101, w!("菜单项 A"));
    let _ = AppendMenuW(menu, MF_STRING, 102, w!("菜单项 B"));
    let _ = AppendMenuW(menu, MF_STRING, 103, w!("菜单项 C"));
    let _ = TrackPopupMenu(
        menu,
        TPM_RIGHTBUTTON | TPM_RETURNCMD | TPM_NONOTIFY,
        x,
        y,
        None,
        hwnd,
        None,
    );
    let _ = DestroyMenu(menu);
}

fn rgb(r: u8, g: u8, b: u8) -> COLORREF {
    COLORREF(u32::from(r) | (u32::from(g) << 8) | (u32::from(b) << 16))
}

unsafe fn fill_rect(hdc: HDC, l: i32, t: i32, r: i32, b: i32, color: COLORREF) {
    let rect = RECT {
        left: l,
        top: t,
        right: r,
        bottom: b,
    };
    let brush = CreateSolidBrush(color);
    let _ = FillRect(hdc, &rect, brush);
    let _ = DeleteObject(brush.into());
}

/// 16×16 黑白棋盘（8 px 格）。
unsafe fn draw_checker(hdc: HDC, x: i32, y: i32) {
    for i in 0..2i32 {
        for j in 0..2i32 {
            let c = if (i + j) % 2 == 0 {
                rgb(0, 0, 0)
            } else {
                rgb(255, 255, 255)
            };
            fill_rect(hdc, x + i * 8, y + j * 8, x + i * 8 + 8, y + j * 8 + 8, c);
        }
    }
}

/// 四角定位标记：16×16 品红 + 相邻内侧 16×16 棋盘。
unsafe fn draw_markers(hdc: HDC, w: i32, h: i32) {
    let magenta = rgb(0xFF, 0x00, 0xFF);
    fill_rect(hdc, 0, 0, 16, 16, magenta);
    draw_checker(hdc, 16, 0);
    fill_rect(hdc, w - 16, 0, w, 16, magenta);
    draw_checker(hdc, w - 32, 0);
    fill_rect(hdc, 0, h - 16, 16, h, magenta);
    draw_checker(hdc, 16, h - 16);
    fill_rect(hdc, w - 16, h - 16, w, h, magenta);
    draw_checker(hdc, w - 32, h - 16);
}

/// 1 px 细线（间距 1/2/3）与 1 px 网格。
unsafe fn draw_lines_panel(hdc: HDC, x0: i32, y0: i32) {
    let pen = CreatePen(PS_SOLID, 1, rgb(0, 0, 0));
    let old = SelectObject(hdc, pen.into());
    for (gi, gap) in [1i32, 2, 3].iter().enumerate() {
        let yy = y0 + gi as i32 * 40;
        for i in 0..8i32 {
            let _ = MoveToEx(hdc, x0, yy + i * gap, None);
            let _ = LineTo(hdc, x0 + 120, yy + i * gap);
        }
    }
    let gx = x0 + 160;
    for i in 0..=8i32 {
        let _ = MoveToEx(hdc, gx + i * 10, y0, None);
        let _ = LineTo(hdc, gx + i * 10, y0 + 80);
        let _ = MoveToEx(hdc, gx, y0 + i * 10, None);
        let _ = LineTo(hdc, gx + 80, y0 + i * 10);
    }
    let _ = SelectObject(hdc, old);
    let _ = DeleteObject(pen.into());
}

/// 创建指定像素高度的文字字体。
unsafe fn create_font(px: i32, clear_type: bool, face: PCWSTR) -> HFONT {
    let quality = if clear_type {
        CLEARTYPE_QUALITY
    } else {
        ANTIALIASED_QUALITY
    };
    CreateFontW(
        -px,
        0,
        0,
        0,
        FW_NORMAL.0 as i32,
        0,
        0,
        0,
        DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS,
        CLIP_DEFAULT_PRECIS,
        quality,
        DEFAULT_PITCH.0 as u32,
        face,
    )
}

/// 绘制一行文字，返回下一行的 y。
#[allow(clippy::too_many_arguments)]
unsafe fn draw_text(
    hdc: HDC,
    x: i32,
    y: i32,
    text: &str,
    pt: i32,
    fg: [u8; 3],
    clear_type: bool,
    dpi: i32,
    bg: Option<[u8; 3]>,
) -> i32 {
    let px = pt * dpi / 72;
    if let Some(b) = bg {
        fill_rect(
            hdc,
            x - 4,
            y - 2,
            x + 560,
            y + px + 2,
            rgb(b[0], b[1], b[2]),
        );
    }
    let font = create_font(px, clear_type, w!("Segoe UI"));
    let old = SelectObject(hdc, font.into());
    SetTextColor(hdc, rgb(fg[0], fg[1], fg[2]));
    let _ = SetBkMode(hdc, TRANSPARENT);
    let wide: Vec<u16> = text.encode_utf16().collect();
    let _ = TextOutW(hdc, x, y, &wide);
    let _ = SelectObject(hdc, old);
    let _ = DeleteObject(font.into());
    y + px + 8
}

/// 文字块总高（与 draw_text_panel 的行进公式一致）。
fn panel_height(dpi: i32) -> i32 {
    let pts = [9i32, 10, 11, 12, 14, 16];
    let text_rows: i32 = pts.iter().map(|pt| (pt * dpi / 72 + 8) * 2).sum();
    let color_rows: i32 = 3 * (14 * dpi / 72 + 8);
    text_rows + color_rows
}

/// 文字块：多字号 ClearType/灰度 + 彩色字配彩色背景。
unsafe fn draw_text_panel(hdc: HDC, x: i32, y0: i32, dpi: i32) {
    let mut y = y0;
    for pt in [9i32, 10, 11, 12, 14, 16] {
        y = draw_text(
            hdc,
            x,
            y,
            &format!("清晰度测试 {pt}pt ClearType 汉字 English 0123456789"),
            pt,
            [0, 0, 0],
            true,
            dpi,
            None,
        );
        y = draw_text(
            hdc,
            x,
            y,
            &format!("清晰度测试 {pt}pt 灰度   汉字 English 0123456789"),
            pt,
            [0, 0, 0],
            false,
            dpi,
            None,
        );
    }
    y = draw_text(
        hdc,
        x,
        y,
        "红字蓝底 Red on Blue 0123 汉字",
        14,
        [255, 0, 0],
        true,
        dpi,
        Some([0, 0, 255]),
    );
    y = draw_text(
        hdc,
        x,
        y,
        "蓝字绿底 Blue on Green 0123 汉字",
        14,
        [0, 0, 255],
        true,
        dpi,
        Some([0, 255, 0]),
    );
    let _ = draw_text(
        hdc,
        x,
        y,
        "绿字红底 Green on Red 0123 汉字",
        14,
        [0, 255, 0],
        true,
        dpi,
        Some([255, 0, 0]),
    );
}

/// clock 模式：右上角毫秒时间码 + 帧计数（右对齐，等宽字体防抖动）。
unsafe fn draw_clock(hdc: HDC, w: i32, dpi: i32, frame: u64) {
    let t = GetLocalTime();
    let text = format!(
        "{:02}:{:02}:{:02}.{:03}  frame={}",
        t.wHour, t.wMinute, t.wSecond, t.wMilliseconds, frame
    );
    let px = 36 * dpi / 72;
    let font = create_font(px, true, w!("Consolas"));
    let old = SelectObject(hdc, font.into());
    let wide: Vec<u16> = text.encode_utf16().collect();
    let mut size = SIZE::default();
    let _ = GetTextExtentPoint32W(hdc, &wide, &mut size);
    let x = (w - size.cx - 24).max(340);
    SetTextColor(hdc, rgb(0, 0, 0));
    let _ = SetBkMode(hdc, TRANSPARENT);
    let _ = TextOutW(hdc, x, 56, &wide);
    let _ = SelectObject(hdc, old);
    let _ = DeleteObject(font.into());
}

unsafe fn draw_click_info(hdc: HDC, h: i32, dpi: i32, clicks: u32, last: Option<(i32, i32)>) {
    let text = match last {
        Some((x, y)) => format!("clicks={} last={},{}", clicks, x, y),
        None => format!("clicks={} last=-,-", clicks),
    };
    let _ = draw_text(hdc, 48, h - 56, &text, 14, [0, 0, 0], true, dpi, None);
}

struct SourceMarker {
    unix_ms: u64,
    frame: u16,
    generated: Instant,
}

unsafe fn draw_scene(hdc: HDC, w: i32, h: i32, dynamic: bool) -> Option<SourceMarker> {
    let dpi = GetDeviceCaps(Some(hdc), LOGPIXELSY);
    fill_rect(hdc, 0, 0, w, h, rgb(255, 255, 255));
    draw_markers(hdc, w, h);
    draw_lines_panel(hdc, w - 320, 150);
    let (mode, frame, clicks, last) = STATE.with(|s| {
        let st = s.borrow();
        (st.opts.mode, st.frame, st.clicks, st.last_click)
    });
    match mode {
        Mode::Static => draw_text_panel(hdc, 48, 48, dpi),
        Mode::Clock => {
            draw_text_panel(hdc, 48, 48, dpi);
            if dynamic {
                draw_clock(hdc, w, dpi, frame);
            }
        }
        Mode::Scroll => {
            SaveDC(hdc);
            let _ = IntersectClipRect(hdc, 40, 40, 660, h - 72);
            let content = panel_height(dpi).max(1);
            let off = (frame % content as u64) as i32;
            draw_text_panel(hdc, 48, 48 - off, dpi);
            draw_text_panel(hdc, 48, 48 - off + content, dpi);
            let _ = RestoreDC(hdc, -1);
        }
    }
    draw_click_info(hdc, h, dpi, clicks, last);
    if dynamic && mode == Mode::Clock {
        return draw_optical_marker(hdc, w, h, frame);
    }
    None
}

unsafe fn draw_optical_marker(hdc: HDC, w: i32, h: i32, frame: u64) -> Option<SourceMarker> {
    if w >= 200 && h >= 120 {
        let generated = Instant::now();
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let data = crate::latency_code::encode(now, frame as u16);
        let y0 = h - 16 - crate::latency_code::ROWS as i32 * crate::latency_code::CELL;
        for bit in 0..96usize {
            let on = data[bit / 8] & (1 << (7 - bit % 8)) != 0;
            let color = if on { rgb(255, 255, 255) } else { rgb(0, 0, 0) };
            let x = 16 + (bit % crate::latency_code::COLS) as i32 * crate::latency_code::CELL;
            let y = y0 + (bit / crate::latency_code::COLS) as i32 * crate::latency_code::CELL;
            fill_rect(
                hdc,
                x,
                y,
                x + crate::latency_code::CELL,
                y + crate::latency_code::CELL,
                color,
            );
        }
        return Some(SourceMarker {
            unix_ms: now,
            frame: frame as u16,
            generated,
        });
    }
    None
}

#[cfg(test)]
mod options_tests {
    use super::*;
    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|s| s.to_string()).collect()
    }
    #[test]
    fn presentation_experiments_are_explicit_and_gpu_only() {
        let parsed = TestwinOptions::parse(&args(&[
            "--mode",
            "clock",
            "--gpu-clock",
            "--present-sync-interval",
            "1",
            "--present-stats",
            "--verify-gpu-source",
        ]))
        .unwrap();
        assert_eq!(parsed.present_sync_interval, 1);
        assert!(parsed.present_stats);
        assert!(parsed.verify_gpu_source);
        assert!(!TestwinOptions::parse(&[]).unwrap().verify_gpu_source);
        assert!(!TestwinOptions::parse(&[]).unwrap().allow_tearing);
        assert!(
            TestwinOptions::parse(&args(&[
                "--mode",
                "clock",
                "--gpu-clock",
                "--allow-tearing"
            ]))
            .unwrap()
            .allow_tearing
        );
        assert_eq!(TestwinOptions::parse(&[]).unwrap().present_sync_interval, 0);
        for invalid in [
            args(&["--present-stats"]),
            args(&["--verify-gpu-source"]),
            args(&["--allow-tearing"]),
            args(&[
                "--mode",
                "clock",
                "--gpu-clock",
                "--allow-tearing",
                "--present-sync-interval",
                "1",
            ]),
            args(&["--present-sync-interval", "1"]),
            args(&["--present-sync-interval", "0"]),
            args(&[
                "--mode",
                "clock",
                "--gpu-clock",
                "--present-sync-interval",
                "2",
            ]),
        ] {
            assert!(TestwinOptions::parse(&invalid).is_err());
        }
    }
    #[test]
    fn fullscreen_requires_explicit_unambiguous_signed_monitor_origin() {
        let parsed = TestwinOptions::parse(&args(&[
            "--mode",
            "clock",
            "--gpu-clock",
            "--origin",
            "-1920,0",
            "--fullscreen",
        ]))
        .unwrap();
        assert_eq!(parsed.origin, Some((-1920, 0)));
        assert!(parsed.fullscreen);
        assert!(TestwinOptions::parse(&args(&["--fullscreen"])).is_err());
        assert!(
            TestwinOptions::parse(&args(&["--mode", "clock", "--gpu-clock", "--fullscreen"]))
                .is_err()
        );
        for raw in ["32768,0", "0,-32769", "1,2,3", "1", "a,b"] {
            assert!(TestwinOptions::parse(&args(&["--origin", raw])).is_err());
        }
        assert!(TestwinOptions::parse(&args(&["--origin", "0,0", "--origin", "1,1"])).is_err());
    }
    #[test]
    fn cached_pacing_is_opt_in_and_invalid_requests_are_rejected() {
        let defaults = TestwinOptions::parse(&[]).unwrap();
        assert!(!defaults.cached_clock);
        assert_eq!(defaults.source_fps, 60);
        let cached = TestwinOptions::parse(&args(&[
            "--mode",
            "clock",
            "--cached-clock",
            "--source-fps",
            "144",
        ]))
        .unwrap();
        assert!(cached.cached_clock);
        assert_eq!(cached.source_fps, 144);
        let gpu = TestwinOptions::parse(&args(&[
            "--mode",
            "clock",
            "--gpu-clock",
            "--source-fps",
            "144",
        ]))
        .unwrap();
        assert!(gpu.gpu_clock && gpu.cached_clock && !gpu.layered_clock);
        assert!(TestwinOptions::parse(&args(&[
            "--mode",
            "clock",
            "--gpu-clock",
            "--layered-clock"
        ]))
        .is_err());
        for invalid in [
            args(&["--source-fps", "144"]),
            args(&["--cached-clock"]),
            args(&["--mode", "clock", "--cached-clock", "--source-fps", "0"]),
        ] {
            assert!(TestwinOptions::parse(&invalid).is_err());
        }
    }
}

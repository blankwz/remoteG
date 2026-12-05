//! Isolated owned virtual display -> owned GPU source -> real WGC/CRC probe.
//! Measures source/capture only, never encoding/network/controller/scan-out.
mod display_path;
use anyhow::{ensure, Context, Result};
use rd_capture_win::{CaptureOptions, GpuSurface, WindowCapture};
use rd_vdisplay::{
    DisplayInfo, DisplayOptions, Monitor, ScreenFit, VDisplay, VDisplayBackend, WindowsBackend,
};
use serde_json::json;
use std::fs::File;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::core::Interface;
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetAncestor, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    SetForegroundWindow, SetWindowPos, WindowFromPoint, GA_ROOT, GWL_EXSTYLE, HWND_TOPMOST,
    SWP_NOACTIVATE, WS_EX_TOPMOST,
};

struct OwnedChild(Child);
impl Drop for OwnedChild {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
fn snapshot(backend: &mut WindowsBackend) -> Result<(Vec<Monitor>, Vec<DisplayInfo>)> {
    let mut state = backend.driver_state()?;
    let mut topology = backend.displays()?;
    state.sort_by_key(|m| m.id);
    topology.sort_by(|a, b| a.device_name.cmp(&b.device_name));
    Ok((state, topology))
}
pub fn run(args: &[String]) -> Result<()> {
    ensure!(
        (args.len() == 2 || args.len() == 3)
            && args[0] == "--apply"
            && ["60", "144"].contains(&args[1].as_str())
            && args
                .get(2)
                .is_none_or(|v| ["window", "monitor"].contains(&v.as_str())),
        "用法: gpu-source-probe --apply 60|144 [window|monitor]（临时4K虚拟屏，GPU源目标144fps）"
    );
    let hz: u32 = args[1].parse()?;
    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)?;
    }
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH)?.as_micros();
    let folder = Path::new("target/local-qa").join(format!("gpu-source-{nonce}"));
    std::fs::create_dir_all(&folder)?;
    let mut inspector = WindowsBackend::connect()?;
    let before = snapshot(&mut inspector)?;
    let mut display = VDisplay::open_with_options(
        ScreenFit::fixed_size(3840, 2160)?.with_refresh_rate(hz)?,
        DisplayOptions {
            monitor_name: format!("rd-qa-gpu-{}-{nonce}", std::process::id()),
            reclaim_stale: false,
        },
    )?;
    let info = display.info().clone();
    std::fs::write(
        folder.join("display-path.json"),
        serde_json::to_vec_pretty(&display_path::read(&info.device_name))?,
    )?;
    let capture_mode = args.get(2).map(String::as_str).unwrap_or("window");
    let operation = measure(&info, &folder, capture_mode);
    let close_error = display.close().err().map(|e| e.to_string());
    drop(display);
    let deadline = Instant::now() + Duration::from_secs(10);
    let after = loop {
        let current = snapshot(&mut inspector)?;
        if current == before || Instant::now() >= deadline {
            break current;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let integrity_passed = operation.as_ref().is_ok_and(|m| {
        m["invalidCrcCodes"] == 0
            && m["invalidCornerFrames"] == 0
            && m["sourcePlacementUnchanged"] == true
    });
    let rate_passed = operation.as_ref().is_ok_and(|m| {
        m["uniqueCodesPerMeasuredSecond"]
            .as_f64()
            .is_some_and(|fps| fps >= f64::from(hz) * 0.95)
    });
    let result = json!({"scope":"GPU source and WGC CRC only; no encode/network/controller/physical scan-out",
        "captureMode":capture_mode,
        "integrityPassed":integrity_passed,"ratePassed":rate_passed,"rateThresholdFraction":0.95,
        "requestedModeHz":hz,"observedModeHz":info.refresh_rate_hz,
        "operationError":operation.as_ref().err().map(|e|format!("{e:#}")),"measurement":operation.as_ref().ok(),
        "closeError":close_error,"driverStateRestored":after.0==before.0,"topologyRestored":after.1==before.1});
    std::fs::write(
        folder.join("result.json"),
        serde_json::to_vec_pretty(&result)?,
    )?;
    println!("RD_GPU_SOURCE_PROBE={result}");
    println!("Evidence: {}", folder.display());
    operation?;
    ensure!(
        close_error.is_none() && after == before,
        "虚拟屏恢复验证失败"
    );
    ensure!(
        integrity_passed && rate_passed,
        "源/捕获完整性或目标速率未过门禁，保留原始测量"
    );
    Ok(())
}

fn measure(info: &DisplayInfo, folder: &Path, capture_mode: &str) -> Result<serde_json::Value> {
    let log = File::create(folder.join("source.log"))?;
    let mut child = OwnedChild(
        Command::new(std::env::current_exe()?)
            .args([
                "testwin",
                "--mode",
                "clock",
                "--size",
                "3840x2160",
                "--gpu-clock",
                "--fullscreen",
                "--trace-paint",
                "--source-fps",
                "144",
            ])
            .arg("--origin")
            .arg(format!("{},{}", info.position.0, info.position.1))
            .stdout(Stdio::from(log.try_clone()?))
            .stderr(Stdio::from(log))
            .spawn()?,
    );
    let deadline = Instant::now() + Duration::from_secs(15);
    let window = loop {
        ensure!(child.0.try_wait()?.is_none(), "GPU源退出；查看source.log");
        if let Some(window) = rd_window_win::list_windows()?
            .into_iter()
            .find(|w| w.pid == child.0.id() && w.title.starts_with("clarity-bench clicks="))
        {
            break window;
        }
        ensure!(Instant::now() < deadline, "等待自建源窗口超时");
        std::thread::sleep(Duration::from_millis(50));
    };
    let hwnd = HWND(window.hwnd as *mut _);
    unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            info.position.0,
            info.position.1,
            3840,
            2160,
            SWP_NOACTIVATE,
        )?;
    }
    std::thread::sleep(Duration::from_millis(600));
    // One normal activation request for the owned fixture. Do not bypass OS
    // focus restrictions; the actual ownership/coverage is recorded below.
    let activation_requested = unsafe { SetForegroundWindow(hwnd).as_bool() };
    std::fs::write(
        folder.join("source-activation.json"),
        serde_json::to_vec_pretty(&json!({"requestReturned":activation_requested}))?,
    )?;
    std::thread::sleep(Duration::from_millis(200));
    ensure!(
        child.0.try_wait()?.is_none(),
        "GPU源在放置后退出；查看source.log"
    );
    let source_log = std::fs::read_to_string(folder.join("source.log"))?;
    ensure!(
        source_log
            .lines()
            .any(|line| line.starts_with("RD_SOURCE_READY=")),
        "源尚未完成首次显示"
    );
    let mut rect = RECT::default();
    unsafe {
        GetWindowRect(hwnd, &mut rect)?;
    }
    ensure!(
        (
            rect.left,
            rect.top,
            rect.right - rect.left,
            rect.bottom - rect.top
        ) == (info.position.0, info.position.1, 3840, 2160),
        "源窗口没有完整落在已验证虚拟屏上"
    );
    std::fs::write(
        folder.join("source-visibility-before.json"),
        serde_json::to_vec_pretty(&source_visibility(hwnd, info))?,
    )?;
    let capture_deadline = Instant::now() + Duration::from_secs(10);
    let mut startup_errors = Vec::new();
    let (capture, frames) = loop {
        let attempt = if capture_mode == "monitor" {
            // Re-enumerate this exact geometry after a transient topology error;
            // do not keep retrying a stale HMONITOR or select the primary screen.
            match rd_capture_win::list_monitors().into_iter().find(|m| {
                (m.x, m.y, m.width, m.height) == (info.position.0, info.position.1, 3840, 2160)
            }) {
                Some(monitor) => {
                    WindowCapture::start_monitor(monitor.hmonitor, CaptureOptions { max_fps: 144 })
                }
                None => Err(anyhow::anyhow!("本次虚拟屏HMONITOR暂未就绪")),
            }
        } else {
            WindowCapture::start(window.hwnd, CaptureOptions { max_fps: 144 })
        };
        match attempt {
            Ok(value) => break value,
            Err(error) => {
                startup_errors.push(format!("{error:#}"));
                std::fs::write(
                    folder.join("capture-startup-errors.json"),
                    serde_json::to_vec_pretty(&startup_errors)?,
                )?;
                if Instant::now() >= capture_deadline {
                    return Err(error);
                }
                ensure!(child.0.try_wait()?.is_none(), "等待WGC时源退出");
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    };
    let content_deadline = Instant::now() + Duration::from_secs(10);
    capture.enable_counters();
    let dxgi: IDXGIDevice = capture.d3d_device().cast()?;
    let adapter = unsafe { dxgi.GetAdapter()?.GetDesc()? };
    std::fs::write(
        folder.join("capture-adapter.json"),
        serde_json::to_vec_pretty(&json!({
        "description":String::from_utf16_lossy(&adapter.Description).trim_end_matches('\0'),
        "luid":{"high":adapter.AdapterLuid.HighPart,"low":adapter.AdapterLuid.LowPart}}))?,
    )?;
    let interval = capture.min_update_interval_100ns();
    std::fs::write(
        folder.join("wgc-session-interval.json"),
        serde_json::to_vec_pretty(&json!({
        "minUpdateInterval100ns":interval.as_ref().ok(),"readError":interval.err().map(|e|e.to_string())}))?,
    )?;
    let mut corner_attempts = Vec::new();
    let first = loop {
        let frame = frames.recv_timeout(Duration::from_secs(10))?;
        std::fs::write(
            folder.join("first-frame-dimensions.json"),
            serde_json::to_vec_pretty(&json!({"width":frame.width,"height":frame.height}))?,
        )?;
        ensure!(
            (frame.width, frame.height) == (3840, 2160),
            "实际捕获尺寸错误"
        );
        ensure!(
            frame.data.len() >= frame.stride as usize * frame.height as usize,
            "首帧缺少CPU像素"
        );
        let pixels = [(8, 8), (3832, 8), (8, 2152), (3832, 2152)].map(|(x, y)| {
            let offset = y * frame.stride as usize + x * 4;
            [
                frame.data[offset + 2],
                frame.data[offset + 1],
                frame.data[offset],
            ]
        });
        corner_attempts.push(pixels);
        if corner_attempts.len() == 1 {
            std::fs::write(
                folder.join("source-visibility-first-frame.json"),
                serde_json::to_vec_pretty(&source_visibility(hwnd, info))?,
            )?;
        }
        std::fs::write(
            folder.join("first-frame-corners.json"),
            serde_json::to_vec_pretty(&corner_attempts)?,
        )?;
        if pixels
            .iter()
            .all(|p| p[0] >= 180 && p[1] <= 80 && p[2] >= 180)
        {
            break frame;
        }
        if Instant::now() >= content_deadline {
            std::fs::write(
                folder.join("source-visibility-failed.json"),
                serde_json::to_vec_pretty(&source_visibility(hwnd, info))?,
            )?;
            anyhow::bail!("实际4K四角标记失败，保留角点和遮挡诊断");
        }
    };
    capture.set_gpu_zero_copy(true);
    if capture_mode == "window" {
        let mut image = crate::compare::Image::new(first.width, first.height);
        for y in 0..first.height as usize {
            for x in 0..first.width as usize {
                let s = y * first.stride as usize + x * 4;
                let d = (y * first.width as usize + x) * 3;
                image.data[d..d + 3].copy_from_slice(&[
                    first.data[s + 2],
                    first.data[s + 1],
                    first.data[s],
                ]);
            }
        }
        let corners = [(8, 8), (3832, 8), (8, 2152), (3832, 2152)].map(|(x, y)| image.pixel(x, y));
        ensure!(
            corners
                .iter()
                .all(|p| p[0] >= 180 && p[1] <= 80 && p[2] >= 180),
            "实际4K四角标记失败"
        );
        crate::compare::save_png_rgb(folder.join("source-wgc.png"), &image)?;
    }
    let corners = corner_attempts.last().copied().context("无首帧角点")?;
    drop(first);
    let device = capture.d3d_device();
    let mut staging = None;
    unsafe {
        device.CreateTexture2D(
            &D3D11_TEXTURE2D_DESC {
                Width: 160,
                Height: 64,
                MipLevels: 1,
                ArraySize: 1,
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                Usage: D3D11_USAGE_STAGING,
                CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                ..Default::default()
            },
            None,
            Some(&mut staging),
        )?;
    }
    let staging = staging.context("ROI纹理为空")?;
    // Readiness must be observed: taskbar/fullscreen animations may outlast a
    // fixed delay. Preserve all warmup failures and require 500ms of valid CRC
    // AND all four actual 4K corners, with a bounded total wait.
    let warmup_start = Instant::now();
    let mut valid_since = None;
    let mut warmup = Vec::new();
    loop {
        let frame = frames.recv_timeout(Duration::from_secs(2))?;
        ensure!((frame.width, frame.height) == (3840, 2160), "预热尺寸改变");
        if let Some(gpu) = frame.gpu.as_ref() {
            let observation = unsafe { read_marker(gpu, &staging) }?;
            let valid = observation.code.is_some() && observation.corners_valid();
            warmup.push(
                json!({"receivedMs":warmup_start.elapsed().as_secs_f64()*1000.,
                "crcValid":observation.code.is_some(),"cornerRgb":observation.corners}),
            );
            if valid {
                valid_since.get_or_insert_with(Instant::now);
            } else {
                valid_since = None;
            }
            if valid_since.is_some_and(|t: Instant| t.elapsed() >= Duration::from_millis(500)) {
                break;
            }
        }
        if warmup_start.elapsed() > Duration::from_secs(10) {
            std::fs::write(
                folder.join("warmup.json"),
                serde_json::to_vec_pretty(&warmup)?,
            )?;
            anyhow::bail!("10秒内未取得连续500ms有效CRC与4K角点，未开始速率测量");
        }
    }
    let warmup_ms = warmup_start.elapsed().as_secs_f64() * 1000.;
    std::fs::write(
        folder.join("warmup.json"),
        serde_json::to_vec_pretty(&warmup)?,
    )?;
    let start = Instant::now();
    let counters_before = capture.counters();
    let wall_start_ms = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
    let mut rows = Vec::new();
    let mut invalid = 0;
    let mut invalid_corners = 0;
    let mut invalid_observations = Vec::new();
    while start.elapsed() < Duration::from_secs(5) {
        ensure!(child.0.try_wait()?.is_none(), "测量中GPU源退出");
        let frame = frames.recv_timeout(Duration::from_secs(2))?;
        ensure!(
            (frame.width, frame.height) == (3840, 2160),
            "测量中捕获尺寸改变"
        );
        if let Some(gpu) = frame.gpu.as_ref() {
            let read_start = Instant::now();
            let observation = unsafe { read_marker(gpu, &staging) }?;
            if !observation.corners_valid() {
                invalid_corners += 1;
            }
            if observation.code.is_none() || !observation.corners_valid() {
                invalid_observations.push(json!({"receivedMs":start.elapsed().as_secs_f64()*1000.,
                    "crcValid":observation.code.is_some(),"cornerRgb":observation.corners}));
            }
            match observation.code {
                Some((ms,sequence))=>rows.push(json!({"sourceUnixMs":ms,"sourceFrame":sequence,
                    "receivedMs":start.elapsed().as_secs_f64()*1000.,"roiReadUs":read_start.elapsed().as_micros()})),
                None=>invalid+=1,
            }
        }
    }
    let elapsed = start.elapsed().as_secs_f64();
    let counters_after = capture.counters();
    let wall_end_ms = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
    std::fs::write(
        folder.join("source-visibility-after.json"),
        serde_json::to_vec_pretty(&source_visibility(hwnd, info))?,
    )?;
    std::fs::write(
        folder.join("invalid-observations.json"),
        serde_json::to_vec_pretty(&invalid_observations)?,
    )?;
    let mut end_rect = RECT::default();
    unsafe {
        GetWindowRect(hwnd, &mut end_rect)?;
    }
    drop(capture);
    let mut codes = std::collections::HashSet::new();
    let unique = rows
        .iter()
        .filter(|r| codes.insert((r["sourceUnixMs"].as_u64(), r["sourceFrame"].as_u64())))
        .count();
    std::fs::write(
        folder.join("samples.json"),
        serde_json::to_vec_pretty(&rows)?,
    )?;
    ensure!(unique >= 30, "不足30个独立CRC码，不能测量源速率");
    let first = rows.first().context("无样本")?;
    let last = rows.last().context("无样本")?;
    let span = (last["sourceUnixMs"].as_u64().unwrap() - first["sourceUnixMs"].as_u64().unwrap())
        as f64
        / 1000.;
    let mut times: Vec<_> = rows
        .iter()
        .filter_map(|r| r["roiReadUs"].as_u64())
        .collect();
    times.sort_unstable();
    drop(child);
    let log = std::fs::read_to_string(folder.join("source.log"))?;
    let paint: Vec<serde_json::Value> = log
        .lines()
        .filter_map(|line| line.strip_prefix("RD_SOURCE_PAINT="))
        .map(serde_json::from_str)
        .collect::<std::result::Result<_, _>>()?;
    let paint: Vec<_> = paint
        .into_iter()
        .filter(|r| {
            r["sourceUnixMs"]
                .as_u64()
                .is_some_and(|ms| ms >= wall_start_ms && ms <= wall_end_ms)
        })
        .collect();
    let mut paint_times: Vec<_> = paint.iter().filter_map(|r| r["paintUs"].as_u64()).collect();
    paint_times.sort_unstable();
    let mut present_times: Vec<_> = paint
        .iter()
        .filter_map(|r| r["presentApiUs"].as_u64())
        .collect();
    present_times.sort_unstable();
    ensure!(
        !paint_times.is_empty()
            && paint.len() == paint_times.len()
            && paint.len() == present_times.len(),
        "源端绘制追踪不完整"
    );
    let paint_span = paint.last().unwrap()["sourceUnixMs"].as_u64().unwrap()
        - paint.first().unwrap()["sourceUnixMs"].as_u64().unwrap();
    Ok(
        json!({"sourceMode":"gpu","targetSourceFps":144,"actualWidth":3840,"actualHeight":2160,
        "sourcePlacement":[rect.left,rect.top,rect.right,rect.bottom],"cornerRgb":corners,
        "durationSeconds":elapsed,"validCapturedCodes":rows.len(),"invalidCrcCodes":invalid,"uniqueCodes":unique,
        "invalidCornerFrames":invalid_corners,"warmupObservedFrames":warmup.len(),"warmupDurationMs":warmup_ms,
        "captureCounters":{"scope":"relaxed boundary snapshots; an in-flight callback may cross the boundary",
            "callbacks":counters_after.callbacks.saturating_sub(counters_before.callbacks),
            "framesDrained":counters_after.frames_drained.saturating_sub(counters_before.frames_drained),
            "throttled":counters_after.throttled.saturating_sub(counters_before.throttled),
            "delivered":counters_after.delivered.saturating_sub(counters_before.delivered),
            "processingFailed":counters_after.processing_failed.saturating_sub(counters_before.processing_failed),
            "gpuPoolBusy":counters_after.gpu_pool_busy.saturating_sub(counters_before.gpu_pool_busy)},
        "captureStartupErrors":startup_errors,"sourcePaintTrace":true,
        "captureMode":capture_mode,"sourceSubmissionsInMeasurementWindow":paint.len(),
        "sourceSubmissionsPerSecond":(paint.len()-1) as f64*1000./paint_span as f64,
        "sourcePlacementAtEnd":[end_rect.left,end_rect.top,end_rect.right,end_rect.bottom],
        "sourcePlacementUnchanged":rect==end_rect,
        "validSourceCodesSpanSeconds":span,
        "sourceCpuPaintP95Us":paint_times[(paint_times.len()-1)*95/100],
        "sourcePresentApiP95Us":present_times[(present_times.len()-1)*95/100],
        "uniqueCodesPerSourceSecond":(unique-1) as f64/span,"uniqueCodesPerMeasuredSecond":unique as f64/elapsed,
        "roiReadP95Us":times[(times.len()-1)*95/100],"observer":"160x60 marker plus four 1px corners in a 160x64 GPU staging atlas per captured frame"}),
    )
}

fn source_visibility(hwnd: HWND, info: &DisplayInfo) -> serde_json::Value {
    // Report only whether sample points belong to this owned window. Never emit
    // foreign HWNDs, titles, process ids, or desktop pixels.
    unsafe {
        let owns_point = |(x, y)| {
            let top = WindowFromPoint(POINT {
                x: info.position.0 + x,
                y: info.position.1 + y,
            });
            GetAncestor(top, GA_ROOT) == hwnd
        };
        let taskbar_at = |(x, y)| {
            let top = GetAncestor(
                WindowFromPoint(POINT {
                    x: info.position.0 + x,
                    y: info.position.1 + y,
                }),
                GA_ROOT,
            );
            let mut name = [0u16; 128];
            let len = GetClassNameW(top, &mut name).max(0) as usize;
            let class = String::from_utf16_lossy(&name[..len]);
            matches!(class.as_str(), "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
        };
        json!({"foregroundOwned":GetAncestor(GetForegroundWindow(),GA_ROOT)==hwnd,
            "topmost":GetWindowLongPtrW(hwnd,GWL_EXSTYLE) & WS_EX_TOPMOST.0 as isize != 0,
            "cornerOwned":([(8,8),(3832,8),(8,2152),(3832,2152)].map(owns_point)),
            "markerOwned":owns_point((96,2114)),
            "markerSystemTaskbar":taskbar_at((96,2114)),
            "bottomCornerSystemTaskbar":([(8,2152),(3832,2152)].map(taskbar_at))})
    }
}

struct MarkerObservation {
    code: Option<(u64, u16)>,
    corners: [[u8; 3]; 4],
}
impl MarkerObservation {
    fn corners_valid(&self) -> bool {
        self.corners
            .iter()
            .all(|p| p[0] >= 180 && p[1] <= 80 && p[2] >= 180)
    }
}
unsafe fn read_marker(gpu: &GpuSurface, staging: &ID3D11Texture2D) -> Result<MarkerObservation> {
    let crop = gpu.crop_rect;
    ensure!(
        crop.x >= 0 && crop.y >= 0 && (crop.w, crop.h) == (3840, 2160),
        "GPU裁剪区域错误"
    );
    let x = crop.x as u32 + 16;
    let y = crop.y as u32 + 2160 - 76;
    gpu.context.CopySubresourceRegion(
        staging,
        0,
        0,
        0,
        0,
        gpu.texture(),
        0,
        Some(&D3D11_BOX {
            left: x,
            top: y,
            front: 0,
            right: x + 160,
            bottom: y + 60,
            back: 1,
        }),
    );
    for (index, (cx, cy)) in [(8, 8), (3832, 8), (8, 2152), (3832, 2152)]
        .into_iter()
        .enumerate()
    {
        let x = crop.x as u32 + cx;
        let y = crop.y as u32 + cy;
        gpu.context.CopySubresourceRegion(
            staging,
            0,
            0,
            60 + index as u32,
            0,
            gpu.texture(),
            0,
            Some(&D3D11_BOX {
                left: x,
                top: y,
                front: 0,
                right: x + 1,
                bottom: y + 1,
                back: 1,
            }),
        );
    }
    let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
    gpu.context
        .Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
    let mut data = [0u8; 12];
    for bit in 0..96 {
        let offset = (bit / 16 * 10 + 5) * mapped.RowPitch as usize + (bit % 16 * 10 + 5) * 4;
        let pixel = std::slice::from_raw_parts((mapped.pData as *const u8).add(offset), 3);
        if pixel.iter().all(|c| *c >= 180) {
            data[bit / 8] |= 1 << (7 - bit % 8);
        }
    }
    let corners = std::array::from_fn(|index| {
        let p = (mapped.pData as *const u8).add((60 + index) * mapped.RowPitch as usize);
        [*p.add(2), *p.add(1), *p]
    });
    gpu.context.Unmap(staging, 0);
    let mut time = [0u8; 8];
    time[2..].copy_from_slice(&data[2..8]);
    let ms = u64::from_be_bytes(time);
    let frame = u16::from_be_bytes([data[8], data[9]]);
    Ok(MarkerObservation {
        code: (crate::latency_code::encode(ms, frame) == data).then_some((ms, frame)),
        corners,
    })
}

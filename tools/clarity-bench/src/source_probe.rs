//! Isolated owned virtual display -> owned GPU source -> real WGC/CRC probe.
//! Measures source/capture only, never encoding/network/controller/scan-out.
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
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowRect, SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE,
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
    let integrity_passed = operation
        .as_ref()
        .is_ok_and(|m| m["invalidCrcCodes"] == 0 && m["sourcePlacementUnchanged"] == true);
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
                "--trace-paint",
                "--source-fps",
                "144",
            ])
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
    let monitor = rd_capture_win::list_monitors()
        .into_iter()
        .find(|m| (m.x, m.y, m.width, m.height) == (info.position.0, info.position.1, 3840, 2160))
        .context("未找到精确匹配的虚拟屏HMONITOR")?;
    let capture_deadline = Instant::now() + Duration::from_secs(10);
    let mut startup_errors = Vec::new();
    let (capture, frames) = loop {
        let attempt = if capture_mode == "monitor" {
            WindowCapture::start_monitor(monitor.hmonitor, CaptureOptions { max_fps: 144 })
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
    let content_deadline = Instant::now() + Duration::from_secs(3);
    let mut corner_attempts = Vec::new();
    let first = loop {
        let frame = frames.recv_timeout(Duration::from_secs(10))?;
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
        ensure!(
            Instant::now() < content_deadline,
            "实际4K四角标记失败，保留角点诊断"
        );
    };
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
    capture.set_gpu_zero_copy(true);
    drop(first);
    let device = capture.d3d_device();
    let mut staging = None;
    unsafe {
        device.CreateTexture2D(
            &D3D11_TEXTURE2D_DESC {
                Width: 160,
                Height: 60,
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
    // Exclude startup/readback warmup before the fixed measurement window.
    std::thread::sleep(Duration::from_millis(400));
    while frames.try_recv().is_ok() {}
    let start = Instant::now();
    let wall_start_ms = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
    let mut rows = Vec::new();
    let mut invalid = 0;
    while start.elapsed() < Duration::from_secs(5) {
        ensure!(child.0.try_wait()?.is_none(), "测量中GPU源退出");
        let frame = frames.recv_timeout(Duration::from_secs(2))?;
        ensure!(
            (frame.width, frame.height) == (3840, 2160),
            "测量中捕获尺寸改变"
        );
        if let Some(gpu) = frame.gpu.as_ref() {
            let read_start = Instant::now();
            match unsafe{read_marker(gpu,&staging)}? {
                Some((ms,sequence))=>rows.push(json!({"sourceUnixMs":ms,"sourceFrame":sequence,
                    "receivedMs":start.elapsed().as_secs_f64()*1000.,"roiReadUs":read_start.elapsed().as_micros()})),
                None=>invalid+=1,
            }
        }
    }
    let elapsed = start.elapsed().as_secs_f64();
    let wall_end_ms = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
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
        "captureStartupErrors":startup_errors,"sourcePaintTrace":true,
        "captureMode":capture_mode,"sourceSubmissionsInMeasurementWindow":paint.len(),
        "sourceSubmissionsPerSecond":(paint.len()-1) as f64*1000./paint_span as f64,
        "sourcePlacementAtEnd":[end_rect.left,end_rect.top,end_rect.right,end_rect.bottom],
        "sourcePlacementUnchanged":rect==end_rect,
        "validSourceCodesSpanSeconds":span,
        "sourceCpuPaintP95Us":paint_times[(paint_times.len()-1)*95/100],
        "sourcePresentApiP95Us":present_times[(present_times.len()-1)*95/100],
        "uniqueCodesPerSourceSecond":(unique-1) as f64/span,"uniqueCodesPerMeasuredSecond":unique as f64/elapsed,
        "roiReadP95Us":times[(times.len()-1)*95/100],"observer":"160x60 GPU ROI staging Map per captured frame"}),
    )
}

unsafe fn read_marker(gpu: &GpuSurface, staging: &ID3D11Texture2D) -> Result<Option<(u64, u16)>> {
    let crop = gpu.crop_rect;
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
    gpu.context.Unmap(staging, 0);
    let mut time = [0u8; 8];
    time[2..].copy_from_slice(&data[2..8]);
    let ms = u64::from_be_bytes(time);
    let frame = u16::from_be_bytes([data[8], data[9]]);
    Ok((crate::latency_code::encode(ms, frame) == data).then_some((ms, frame)))
}

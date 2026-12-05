//! clarity-bench — 文字清晰度/延迟基准工具（T-024）。
//!
//! 子命令：
//! - `testwin`  被控端测试窗口（static / scroll / clock，PerMonitorV2 + GDI）
//! - `capture`  用真实 WGC 抓取指定标题/HWND 窗口客户区为 PNG（Windows）
//! - `compare`  按定位标记对齐并比对两张 PNG，输出一致率/PSNR/最大通道误差

mod compare;
#[cfg(any(windows, test))]
mod latency_code;

#[cfg(windows)]
mod controller_state;
#[cfg(windows)]
mod output_vblank;
#[cfg(windows)]
mod source_probe;
#[cfg(windows)]
mod testwin;

use anyhow::{bail, Result};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Err(e) = dispatch(&args) {
        eprintln!("clarity-bench: {e:#}");
        std::process::exit(2);
    }
}

fn dispatch(args: &[String]) -> Result<()> {
    match args.first().map(String::as_str) {
        None => {
            print_usage();
            bail!("未指定子命令");
        }
        Some("testwin") => run_testwin(&args[1..]),
        Some("capture") => run_capture(&args[1..]),
        Some("window-state") => run_controller_state(&args[1..]),
        Some("gpu-source-probe") => run_source_probe(&args[1..]),
        #[cfg(windows)]
        Some("--internal-output-vblank") => output_vblank::run(&args[1..]),
        Some("compare") => compare::run_cli(&args[1..]),
        Some("--help" | "-h" | "help") => {
            print_usage();
            Ok(())
        }
        Some(other) => bail!("未知子命令: {other}"),
    }
}

#[cfg(windows)]
fn run_source_probe(args: &[String]) -> Result<()> {
    source_probe::run(args)
}
#[cfg(not(windows))]
fn run_source_probe(_args: &[String]) -> Result<()> {
    bail!("gpu-source-probe需要Windows")
}

#[cfg(windows)]
fn run_controller_state(args: &[String]) -> Result<()> {
    controller_state::run(args)
}
#[cfg(not(windows))]
fn run_controller_state(_args: &[String]) -> Result<()> {
    bail!("window-state需要Windows")
}

#[cfg(windows)]
fn run_testwin(args: &[String]) -> Result<()> {
    testwin::run(testwin::TestwinOptions::parse(args)?)
}

#[cfg(not(windows))]
fn run_testwin(_args: &[String]) -> Result<()> {
    bail!("testwin 仅支持 Windows")
}

#[cfg(windows)]
fn run_capture(args: &[String]) -> Result<()> {
    use anyhow::{ensure, Context};
    if args.len() != 2 {
        bail!("用法: clarity-bench capture <精确窗口标题|hwnd:十进制句柄> <out.png>");
    }
    let hwnd = if let Some(raw) = args[0].strip_prefix("hwnd:") {
        raw.parse::<isize>().context("HWND 必须是十进制整数")?
    } else {
        let matching: Vec<_> = rd_window_win::list_windows()?
            .into_iter()
            .filter(|window| window.title == args[0])
            .collect();
        ensure!(
            matching.len() == 1,
            "需要唯一精确标题，匹配 {} 项；可改用 hwnd:句柄",
            matching.len()
        );
        matching[0].hwnd
    };
    let (_capture, frames) = rd_capture_win::WindowCapture::start(
        hwnd,
        rd_capture_win::CaptureOptions { max_fps: 144 },
    )?;
    let frame = frames
        .recv_timeout(std::time::Duration::from_secs(10))
        .context("10 秒内未取得 WGC 像素帧")?;
    let stride = frame.stride as usize;
    ensure!(
        stride >= frame.width as usize * 4 && frame.data.len() >= stride * frame.height as usize,
        "WGC 未提供完整 CPU 像素"
    );
    let mut image = compare::Image::new(frame.width, frame.height);
    for y in 0..frame.height as usize {
        for x in 0..frame.width as usize {
            let source = y * stride + x * 4;
            let target = (y * frame.width as usize + x) * 3;
            image.data[target..target + 3].copy_from_slice(&[
                frame.data[source + 2],
                frame.data[source + 1],
                frame.data[source],
            ]);
        }
    }
    compare::save_png_rgb(std::path::Path::new(&args[1]), &image)?;
    let x = frame.width / 2;
    let y = frame.height.saturating_sub(150);
    println!(
        "RD_CAPTURE_SAMPLE={}",
        serde_json::json!({"width":frame.width,"height":frame.height,"x":x,"y":y,"rgb":image.pixel(x,y)})
    );
    Ok(())
}

#[cfg(not(windows))]
fn run_capture(_args: &[String]) -> Result<()> {
    bail!("capture 需要 Windows WGC");
}

fn print_usage() {
    println!(
        "clarity-bench — 文字清晰度/延迟基准工具\n\
         \n\
         用法:\n\
         \x20 clarity-bench testwin [--mode static|scroll|clock] [--size WxH]\n\
         \x20   [--cached-clock|--layered-clock|--gpu-clock] [--source-fps 1..240] [--trace-paint]\n\
         \x20   [--origin X,Y] [--fullscreen（GPU且精确覆盖指定显示器）]\n\
         \x20 clarity-bench capture <窗口标题> <out.png>\n\
         \x20 clarity-bench window-state <自建控制端PID>\n\
         \x20 clarity-bench gpu-source-probe --apply 60|144 [window|monitor|duplication] [immediate|vsync] [verify-source] [allow-tearing]\n\
         \x20 clarity-bench compare <source.png> <received.png> [--json] [--text-region x,y,w,h]\n\
         \n\
         示例:\n\
         \x20 clarity-bench testwin --mode clock --size 1280x800\n\
         \x20 clarity-bench compare source.png received.png --json\n\
         详细测量步骤见 tools/clarity-bench/README.md"
    );
}

//! Read-only output timing diagnostic, invoked in a child with a parent deadline.
use anyhow::{bail, ensure, Context, Result};
use serde_json::json;
use std::time::Instant;
use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};

pub fn run(args: &[String]) -> Result<()> {
    ensure!(args.len() == 1, "内部输出时序探针需要明确设备名");
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
        let mut ai = 0;
        while let Ok(adapter) = factory.EnumAdapters1(ai) {
            ai += 1;
            let mut oi = 0;
            while let Ok(output) = adapter.EnumOutputs(oi) {
                oi += 1;
                let desc = output.GetDesc()?;
                let name = String::from_utf16_lossy(&desc.DeviceName)
                    .trim_end_matches('\0')
                    .to_owned();
                if !name.eq_ignore_ascii_case(&args[0]) {
                    continue;
                }
                ensure!(desc.AttachedToDesktop.as_bool(), "指定输出未连接桌面");
                println!(
                    "RD_OUTPUT_VBLANK_CONFIG={}",
                    json!({"device":name,
                    "rect":[desc.DesktopCoordinates.left,desc.DesktopCoordinates.top,desc.DesktopCoordinates.right,desc.DesktopCoordinates.bottom],
                    "scope":"WaitForVBlank returns on requested virtual output after source teardown; scheduling/idle conditions included; not video or physical scan-out proof"})
                );
                let start = Instant::now();
                let mut returns = Vec::with_capacity(120);
                for index in 0..120 {
                    output
                        .WaitForVBlank()
                        .context("指定输出WaitForVBlank失败")?;
                    let ns = start.elapsed().as_nanos() as u64;
                    returns.push(ns);
                    println!(
                        "RD_OUTPUT_VBLANK_SAMPLE={}",
                        json!({"index":index,"returnedNs":ns})
                    );
                }
                let mut intervals: Vec<_> = returns.windows(2).map(|w| w[1] - w[0]).collect();
                intervals.sort_unstable();
                let span = returns[119] - returns[0];
                println!(
                    "RD_OUTPUT_VBLANK_RESULT={}",
                    json!({"device":name,"waitCalls":120,
                    "intervals":119,"spanSeconds":span as f64/1e9,
                    "waitReturnRateHz":(span>0).then(||119.0e9/span as f64),
                    "intervalMedianUs":intervals[intervals.len()/2] as f64/1000.,
                    "intervalP95Us":intervals[(intervals.len()-1)*95/100] as f64/1000.,
                    "scope":"API wait-return timing only; no presented/captured/decoded frame count"})
                );
                return Ok(());
            }
        }
    }
    bail!("未找到指定设备名的DXGI输出，未回退主屏")
}

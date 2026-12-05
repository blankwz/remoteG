//! Explicit, isolated mode probe. No driver installation or persistent display settings.
#[cfg(windows)]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    use rd_vdisplay::{
        DisplayInfo, DisplayOptions, Monitor, ScreenFit, VDisplay, VDisplayBackend, WindowsBackend,
    };
    use serde_json::json;
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args != ["--apply"] {
        return Err(
            "Use --apply to explicitly create temporary 3840x2160 modes at 144/60/144Hz".into(),
        );
    }
    fn state(backend: &mut WindowsBackend) -> Result<Vec<Monitor>, rd_vdisplay::Error> {
        let mut list = backend.driver_state()?;
        list.sort_by_key(|m| m.id);
        Ok(list)
    }
    fn topology(backend: &mut WindowsBackend) -> Result<Vec<DisplayInfo>, rd_vdisplay::Error> {
        let mut list = backend.displays()?;
        list.sort_by(|a, b| a.device_name.cmp(&b.device_name));
        Ok(list)
    }
    let mut inspector = WindowsBackend::connect()?;
    let before = state(&mut inspector)?;
    let topology_before = topology(&mut inspector)?;
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH)?.as_micros();
    let mut phases = Vec::new();
    let mut failed = false;
    for (step, hz) in [144, 60, 144].into_iter().enumerate() {
        let name = format!("rd-qa-hz-{}-{nonce}-{step}", std::process::id());
        let fit = ScreenFit::fixed_size(3840, 2160)?.with_refresh_rate(hz)?;
        let result = VDisplay::open_with_options(
            fit,
            DisplayOptions {
                monitor_name: name.clone(),
                reclaim_stale: false,
            },
        );
        let mut phase = match result {
            Ok(mut display) => {
                let info = display.info().clone();
                std::thread::sleep(Duration::from_millis(300));
                let close = display.close();
                json!({"requestedHz":hz,"observed":{"deviceName":info.device_name,"width":info.width,"height":info.height,
                    "refreshRateHz":info.refresh_rate_hz,"position":[info.position.0,info.position.1]},
                    "closeError":close.err().map(|e|e.to_string())})
            }
            Err(error) => json!({"requestedHz":hz,"error":error.to_string()}),
        };
        phase["ownerName"] = json!(name);
        // A second, exact-owner cleanup remains available if the display handle failed.
        let owned: Vec<_> = state(&mut inspector)?
            .into_iter()
            .filter(|m| m.name.as_deref() == Some(name.as_str()))
            .map(|m| m.id)
            .collect();
        if !owned.is_empty() {
            inspector.driver_remove(&owned)?;
        }
        let deadline = Instant::now() + Duration::from_secs(10);
        let (after, topo_after) = loop {
            let after = state(&mut inspector)?;
            let topo = topology(&mut inspector)?;
            if (after == before && topo == topology_before) || Instant::now() >= deadline {
                break (after, topo);
            }
            std::thread::sleep(Duration::from_millis(50));
        };
        let restored = after == before && topo_after == topology_before;
        let valid = phase.get("error").is_none()
            && phase["closeError"].is_null()
            && phase["observed"]["refreshRateHz"] == hz
            && restored;
        phases.push(json!({"mode":phase,"valid":valid,"otherRegistrationsUnchanged":after==before,"topologyRestored":topo_after==topology_before}));
        if !valid {
            failed = true;
            break;
        }
    }
    println!(
        "RD_VDISPLAY_PROBE={}",
        json!({"scope":"OS-reported modes, NOT frame rate or physical scan-out", "phases":phases,"passed":!failed})
    );
    if failed {
        return Err("Mode or cleanup verification failed; retained raw phase evidence".into());
    }
    Ok(())
}
#[cfg(not(windows))]
fn main() {
    eprintln!("high_refresh_probe requires Windows and an installed driver");
    std::process::exit(2);
}

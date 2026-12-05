//! Read-only selected-display signal diagnostics. Never persist or change paths.
use anyhow::{bail, ensure, Result};
use serde_json::{json, Value};
use windows::Win32::Devices::Display::*;
use windows::Win32::Foundation::ERROR_INSUFFICIENT_BUFFER;
use windows::Win32::Graphics::Gdi::DISPLAYCONFIG_PATH_SUPPORT_VIRTUAL_MODE;

pub(super) fn read(name: &str) -> Value {
    let attempt = |flags| match selected_path(name, flags) {
        Ok(value) => value,
        Err(error) => json!({"error":format!("{error:#}")}),
    };
    json!({"scope":"OS-reported path/target timing, not measured video or scan-out",
        "legacy":attempt(QDC_ONLY_ACTIVE_PATHS),
        "virtualRefreshAware":attempt(QDC_ONLY_ACTIVE_PATHS|QDC_VIRTUAL_MODE_AWARE|QDC_VIRTUAL_REFRESH_RATE_AWARE)})
}
fn selected_path(name: &str, flags: QUERY_DISPLAY_CONFIG_FLAGS) -> Result<Value> {
    unsafe {
        for _ in 0..3 {
            let (mut path_count, mut mode_count) = (0, 0);
            GetDisplayConfigBufferSizes(flags, &mut path_count, &mut mode_count).ok()?;
            ensure!(path_count <= 512 && mode_count <= 16384, "显示拓扑计数异常");
            let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); path_count as usize];
            let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); mode_count as usize];
            let code = QueryDisplayConfig(
                flags,
                &mut path_count,
                paths.as_mut_ptr(),
                &mut mode_count,
                modes.as_mut_ptr(),
                None,
            );
            if code == ERROR_INSUFFICIENT_BUFFER {
                continue;
            }
            code.ok()?;
            paths.truncate(path_count as usize);
            modes.truncate(mode_count as usize);
            for path in paths {
                let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME {
                    header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                        r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
                        size: std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
                        adapterId: path.sourceInfo.adapterId,
                        id: path.sourceInfo.id,
                    },
                    ..Default::default()
                };
                ensure!(
                    DisplayConfigGetDeviceInfo(&mut source.header) == 0,
                    "读取GDI源名称失败"
                );
                let end = source
                    .viewGdiDeviceName
                    .iter()
                    .position(|c| *c == 0)
                    .unwrap_or(source.viewGdiDeviceName.len());
                if !String::from_utf16_lossy(&source.viewGdiDeviceName[..end])
                    .eq_ignore_ascii_case(name)
                {
                    continue;
                }
                let index = if path.flags & DISPLAYCONFIG_PATH_SUPPORT_VIRTUAL_MODE != 0 {
                    path.targetInfo.Anonymous.Anonymous._bitfield >> 16
                } else {
                    path.targetInfo.Anonymous.modeInfoIdx
                };
                let mode = modes.get(index as usize).filter(|m| {
                    m.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_TARGET
                        && m.id == path.targetInfo.id
                        && m.adapterId == path.targetInfo.adapterId
                });
                let signal = mode.map(|m| m.Anonymous.targetMode.targetVideoSignalInfo);
                return Ok(json!({"queryFlags":flags.0,"pathFlags":path.flags,
                    "targetAvailable":path.targetInfo.targetAvailable.as_bool(),
                    "pathRefreshHz":{"numerator":path.targetInfo.refreshRate.Numerator,"denominator":path.targetInfo.refreshRate.Denominator},
                    "targetSignal":signal.map(|s|json!({"pixelRate":s.pixelRate,
                        "activeSize":[s.activeSize.cx,s.activeSize.cy],"totalSize":[s.totalSize.cx,s.totalSize.cy],
                        "vSyncHz":{"numerator":s.vSyncFreq.Numerator,"denominator":s.vSyncFreq.Denominator},
                        "hSyncHz":{"numerator":s.hSyncFreq.Numerator,"denominator":s.hSyncFreq.Denominator}}))}));
            }
            bail!("没有匹配本次虚拟屏的活动路径");
        }
        bail!("显示拓扑连续变化，未取得一致快照");
    }
}

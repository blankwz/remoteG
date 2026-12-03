//! Windows 系统服务（LocalSystem）与安全桌面切换（穿透 UAC 弹窗 + 锁屏登录界面）。
//!
//! 借鉴 RustDesk / ToDesk 服务架构：
//! - 键鼠注入前调用 [`ensure_input_desktop`]，自动跟随当前活动输入桌面（普通桌面 / UAC 安全桌面 / Winlogon 锁屏桌面）；
//! - 提供一键注册/卸载 `RDService`（`LocalSystem` 自动启动），非管理员点击时自动拉起 UAC 提权执行。

/// 将当前线程绑定到最新的活动输入桌面（仅 Windows 生效；普通桌面下零开销，UAC/锁屏时自动穿透）。
#[cfg(windows)]
pub fn ensure_input_desktop() {
    use windows::Win32::System::StationsAndDesktops::{
        CloseDesktop, OpenInputDesktop, SetThreadDesktop, DESKTOP_ACCESS_FLAGS,
    };
    const GENERIC_ALL_DESKTOP: u32 = 0x000F_01FF;
    unsafe {
        if let Ok(hdesk) = OpenInputDesktop(
            Default::default(),
            false,
            DESKTOP_ACCESS_FLAGS(GENERIC_ALL_DESKTOP),
        ) {
            let _ = SetThreadDesktop(hdesk);
            let _ = CloseDesktop(hdesk);
        }
    }
}

#[cfg(not(windows))]
pub fn ensure_input_desktop() {}

/// 查询 `RDSystemAgent` Windows SYSTEM 级自启穿透任务状态。
#[cfg(windows)]
pub fn query_service_status() -> (bool, bool, String) {
    use std::os::windows::process::CommandExt as _;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let Ok(out) = std::process::Command::new("schtasks.exe")
        .args(["/Query", "/TN", "RDSystemAgent", "/FO", "LIST"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return (false, false, "无法查询 schtasks.exe".into());
    };
    if !out.status.success() {
        return (
            false,
            false,
            "未安装 SYSTEM 穿透任务（当前为普通用户态运行）".into(),
        );
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let running = text.contains("Running") || text.contains("正在运行");
    let detail = if running {
        "RDSystemAgent (LocalSystem) 运行中（已支持 UAC 弹窗与锁屏穿透）".into()
    } else {
        "RDSystemAgent (LocalSystem) 已注册（开机自动以最高权限启动）".into()
    };
    (true, running, detail)
}

#[cfg(not(windows))]
pub fn query_service_status() -> (bool, bool, String) {
    (false, false, "仅 Windows 支持系统服务穿透模式".into())
}

/// 通过 UAC 提权一键注册并启动 `RDSystemAgent`（Task Scheduler `LocalSystem` 最高权限，零 Error 1053 兼容普通 EXE）。
#[cfg(windows)]
pub fn install_service_elevated(exe_path: &std::path::Path) -> anyhow::Result<String> {
    use std::os::windows::process::CommandExt as _;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let bin = exe_path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "schtasks.exe /Create /TN RDSystemAgent /TR '\"{bin}\"' /SC ONSTART /RU SYSTEM /RL HIGHEST /F; schtasks.exe /Run /TN RDSystemAgent"
    );
    let status = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            &format!(
                "Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -Command {script}'"
            ),
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .status()?;
    if !status.success() {
        anyhow::bail!("用户取消了 UAC 提权或 SYSTEM 穿透任务安装失败");
    }
    Ok("已通过 UAC 注册并启动 RDSystemAgent (LocalSystem，支持 UAC 与锁屏穿透)".into())
}

#[cfg(not(windows))]
pub fn install_service_elevated(_exe_path: &std::path::Path) -> anyhow::Result<String> {
    anyhow::bail!("仅 Windows 支持安装系统服务")
}

/// 通过 UAC 提权一键卸载 `RDSystemAgent`。
#[cfg(windows)]
pub fn uninstall_service_elevated() -> anyhow::Result<String> {
    use std::os::windows::process::CommandExt as _;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let status = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile -Command schtasks.exe /End /TN RDSystemAgent 2>$null; schtasks.exe /Delete /TN RDSystemAgent /F'",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .status()?;
    if !status.success() {
        anyhow::bail!("用户取消了 UAC 提权或任务卸载失败");
    }
    Ok("已卸载 RDSystemAgent SYSTEM 穿透任务".into())
}

#[cfg(not(windows))]
pub fn uninstall_service_elevated() -> anyhow::Result<String> {
    anyhow::bail!("仅 Windows 支持卸载系统服务")
}

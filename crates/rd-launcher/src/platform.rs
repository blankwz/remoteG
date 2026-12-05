#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
use crate::Kind;
use crate::{Application, ScanRoot};
#[cfg(any(windows, target_os = "linux"))]
use anyhow::Context;
use anyhow::Result;
#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
use std::path::PathBuf;

pub fn desktop_supported() -> bool {
    cfg!(any(windows, target_os = "macos", target_os = "linux"))
}

pub fn can_launch() -> bool {
    #[cfg(windows)]
    {
        let mut session = 0;
        unsafe {
            windows::Win32::System::RemoteDesktop::ProcessIdToSessionId(
                std::process::id(),
                &mut session,
            )
        }
        .is_ok()
            && session != 0
    }
    #[cfg(not(windows))]
    {
        desktop_supported()
    }
}

pub fn roots() -> Vec<ScanRoot> {
    let mut roots = Vec::new();
    let mut push = |path, label: &str, depth| {
        roots.push(ScanRoot {
            path,
            label: label.into(),
            depth,
        })
    };
    #[cfg(windows)]
    {
        for (env, suffix, label, depth) in [
            (
                "APPDATA",
                "Microsoft/Windows/Start Menu/Programs",
                "开始菜单（当前用户）",
                5,
            ),
            (
                "ProgramData",
                "Microsoft/Windows/Start Menu/Programs",
                "开始菜单（所有用户）",
                5,
            ),
            ("USERPROFILE", "Desktop", "桌面", 1),
            ("PUBLIC", "Desktop", "公共桌面", 1),
            ("ProgramFiles", "", "Program Files", 3),
            ("ProgramFiles(x86)", "", "Program Files (x86)", 3),
        ] {
            if let Some(base) = std::env::var_os(env) {
                push(PathBuf::from(base).join(suffix), label, depth);
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            push(PathBuf::from(home).join("Applications"), "用户应用程序", 3);
        }
        push(PathBuf::from("/Applications"), "应用程序", 3);
        push(PathBuf::from("/System/Applications"), "系统应用程序", 3);
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            let data = std::env::var_os("XDG_DATA_HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from(home).join(".local/share"));
            push(data.join("applications"), "用户应用菜单", 3);
        }
        for path in std::env::var_os("XDG_DATA_DIRS")
            .unwrap_or_else(|| "/usr/local/share:/usr/share".into())
            .to_string_lossy()
            .split(':')
            .filter(|s| !s.is_empty())
        {
            push(PathBuf::from(path).join("applications"), "系统应用菜单", 3);
        }
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = &mut push;
    }
    roots
}

pub fn valid_app_id(path: &str) -> bool {
    path.strip_prefix("shell:AppsFolder\\").is_some_and(|id| {
        !id.is_empty()
            && id.len() <= 1024
            && !id.contains(['\\', '/', '"', '\''])
            && !id.chars().any(char::is_control)
    })
}

pub fn additional_apps(apps: &mut Vec<Application>, warnings: &mut Vec<String>) {
    #[cfg(windows)]
    match windows_apps() {
        Ok(extra) => apps.extend(extra),
        Err(e) => warnings.push(format!(
            "Windows 应用菜单补充扫描未完成：{e:#}；文件扫描结果仍可使用"
        )),
    }
    #[cfg(not(windows))]
    {
        let _ = (apps, warnings);
    }
}

#[cfg(windows)]
fn windows_apps() -> Result<Vec<Application>> {
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    let system = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .context("未找到 Windows 目录")?;
    let mut child = Command::new(system.join("System32/WindowsPowerShell/v1.0/powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)"])
        .creation_flags(0x08000000).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
    let stdout = child.stdout.take().context("无法读取应用菜单输出")?;
    let reader = std::thread::spawn(move || {
        let mut data = Vec::new();
        stdout
            .take(4 * 1024 * 1024 + 1)
            .read_to_end(&mut data)
            .map(|_| data)
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(error).context("读取应用菜单进程状态失败");
            }
        }
        if started.elapsed() > Duration::from_secs(8) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader.join();
            anyhow::bail!("Get-StartApps 超时");
        }
        std::thread::sleep(Duration::from_millis(30));
    };
    let output = reader
        .join()
        .map_err(|_| anyhow::anyhow!("菜单读取线程失败"))??;
    anyhow::ensure!(
        status.success() && output.len() <= 4 * 1024 * 1024,
        "Windows 应用菜单不可读取"
    );
    #[derive(serde::Deserialize)]
    struct StartApp {
        #[serde(rename = "Name")]
        name: String,
        #[serde(rename = "AppID")]
        id: String,
    }
    let raw = String::from_utf8(output)?;
    let entries: Vec<StartApp> = serde_json::from_str(raw.trim_start_matches('\u{feff}'))?;
    Ok(entries
        .into_iter()
        .filter_map(|entry| {
            let path = format!("shell:AppsFolder\\{}", entry.id);
            if !valid_app_id(&path) || !crate::valid_name(&entry.name) {
                return None;
            }
            Some(Application {
                id: crate::app_id(&path),
                name: entry.name,
                path,
                kind: Kind::WindowsApp,
                source: "Windows 应用菜单".into(),
                custom: false,
                available: true,
            })
        })
        .collect())
}

pub fn launch(app: &Application) -> Result<()> {
    #[cfg(windows)]
    {
        use windows::core::PCWSTR;
        use windows::Win32::{
            Foundation::CloseHandle,
            System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
            UI::{
                Shell::{
                    ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC,
                    SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
                },
                WindowsAndMessaging::SW_SHOWNORMAL,
            },
        };
        anyhow::ensure!(can_launch(), "当前为非交互服务会话，请在用户桌面运行 rd");
        if app.kind == Kind::WindowsApp {
            anyhow::ensure!(valid_app_id(&app.path), "应用菜单标识无效");
        } else {
            anyhow::ensure!(
                crate::detect_kind(std::path::Path::new(&app.path), "windows")? == app.kind,
                "应用类型已改变"
            );
        }
        let path: Vec<u16> = app.path.encode_utf16().chain(Some(0)).collect();
        let verb: Vec<u16> = "open\0".encode_utf16().collect();
        // This function runs in a short, dedicated COM thread. No command line
        // parser sees the path, even when it contains spaces or shell metacharacters.
        let outcome = std::thread::scope(|scope| {
            scope
                .spawn(|| {
                    let initialized =
                        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
                    let mut info = SHELLEXECUTEINFOW {
                        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
                        fMask: SEE_MASK_FLAG_NO_UI | SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
                        lpVerb: PCWSTR(verb.as_ptr()),
                        lpFile: PCWSTR(path.as_ptr()),
                        nShow: SW_SHOWNORMAL.0,
                        ..Default::default()
                    };
                    let result = unsafe { ShellExecuteExW(&mut info) }.map_err(anyhow::Error::from);
                    if !info.hProcess.is_invalid() {
                        let _ = unsafe { CloseHandle(info.hProcess) };
                    }
                    if initialized {
                        unsafe { CoUninitialize() };
                    }
                    result
                })
                .join()
        })
        .map_err(|_| anyhow::anyhow!("启动线程失败"))?;
        outcome.context("系统无法打开该应用或快捷方式")
    }
    #[cfg(target_os = "macos")]
    {
        if app.kind == Kind::AppBundle {
            let status = std::process::Command::new("/usr/bin/open")
                .args(["-a", &app.path])
                .status()?;
            anyhow::ensure!(status.success(), "macOS 未能打开该应用");
        } else {
            std::process::Command::new(&app.path).spawn()?;
        }
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        if app.kind == Kind::DesktopEntry {
            let status = std::process::Command::new("gio")
                .args(["launch", &app.path])
                .status()
                .context("启动 desktop 文件需要系统安装 gio")?;
            anyhow::ensure!(status.success(), "系统未能启动该 desktop 应用");
        } else {
            std::process::Command::new(&app.path).spawn()?;
        }
        Ok(())
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = app;
        anyhow::bail!("手机端请通过远端电脑启动应用")
    }
}

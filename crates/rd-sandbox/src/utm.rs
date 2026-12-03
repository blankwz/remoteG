//! macOS UTM 轻量级 VM 后端（`utmctl`，基于 Apple Virtualization.framework / QEMU）。
//!
//! UTM 开源免费，在 Apple Silicon Mac 上基于原生 Virtualization.framework 极轻极快；
//! 本模块自动发现 UTM 虚拟机、查询运行中 VM 的 IP，支持一键启停与直连。

use std::time::Duration;

use crate::cmd::run_cmd;
use crate::types::{
    validate_resource_id, BackendProbe, CreateSandboxRequest, SandboxAction, SandboxActionResult,
    SandboxBackendKind, SandboxInstance, SandboxStatus,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
const ACTION_TIMEOUT: Duration = Duration::from_secs(30);
const DEFAULT_AGENT_PORT: u16 = 21118;
const APP_UTMCTL_PATH: &str = "/Applications/UTM.app/Contents/MacOS/utmctl";

async fn find_utmctl() -> Option<&'static str> {
    if run_cmd("utmctl", &["--help"], PROBE_TIMEOUT)
        .await
        .is_some()
    {
        return Some("utmctl");
    }
    if run_cmd(APP_UTMCTL_PATH, &["--help"], PROBE_TIMEOUT)
        .await
        .is_some()
    {
        return Some(APP_UTMCTL_PATH);
    }
    None
}

pub async fn probe() -> BackendProbe {
    let install_hint = "在 macOS 安装免费开源的 UTM（https://mac.getutm.app），原生支持 Apple Virtualization.framework。".into();
    if !cfg!(target_os = "macos") {
        return BackendProbe {
            backend: SandboxBackendKind::Utm,
            display_name: SandboxBackendKind::Utm.display_name().into(),
            supported_on_os: false,
            installed: false,
            ready: false,
            recommended: false,
            version: None,
            detail: "仅适用于 macOS 宿主机。".into(),
            install_hint,
        };
    }

    match find_utmctl().await {
        Some(bin) => BackendProbe {
            backend: SandboxBackendKind::Utm,
            display_name: SandboxBackendKind::Utm.display_name().into(),
            supported_on_os: true,
            installed: true,
            ready: true,
            recommended: true,
            version: Some(bin.into()),
            detail:
                "已检测到 UTM（utmctl），可后台启停轻量级 macOS/Linux/Windows VM 并零干扰控制。"
                    .into(),
            install_hint,
        },
        None => BackendProbe {
            backend: SandboxBackendKind::Utm,
            display_name: SandboxBackendKind::Utm.display_name().into(),
            supported_on_os: true,
            installed: false,
            ready: false,
            recommended: true,
            version: None,
            detail: "未检测到 UTM / utmctl。".into(),
            install_hint,
        },
    }
}

pub async fn list() -> Vec<SandboxInstance> {
    if !cfg!(target_os = "macos") {
        return Vec::new();
    }
    let Some(bin) = find_utmctl().await else {
        return Vec::new();
    };
    let Some(out) = run_cmd(bin, &["list"], PROBE_TIMEOUT).await else {
        return Vec::new();
    };
    if !out.success || out.stdout.is_empty() {
        return Vec::new();
    }

    let mut items = parse_utm_list(&out.stdout);
    for inst in &mut items {
        if inst.status == SandboxStatus::Running {
            if let Some(ip_out) = run_cmd(bin, &["ip-address", &inst.id], PROBE_TIMEOUT).await {
                if ip_out.success {
                    if let Some(ip) = parse_utm_ip(&ip_out.stdout) {
                        inst.connect_addr = Some(format!("{ip}:{DEFAULT_AGENT_PORT}"));
                        inst.notes = format!("运行中 · VM IP {ip}（内嵌 rd-agent 可直连）");
                    }
                }
            }
        }
    }
    items
}

pub async fn create(_req: &CreateSandboxRequest) -> SandboxActionResult {
    SandboxActionResult {
        ok: false,
        message: "请在 UTM 应用中新建或导入虚拟机镜像，创建后本页将自动发现并支持一键启停与直连。"
            .into(),
        instance: None,
        command_preview: Some("utmctl list".into()),
    }
}

pub async fn action(id: &str, act: SandboxAction) -> SandboxActionResult {
    if !cfg!(target_os = "macos") {
        return SandboxActionResult {
            ok: false,
            message: "UTM 仅支持 macOS。".into(),
            instance: None,
            command_preview: None,
        };
    }
    let safe_id = match validate_resource_id(id) {
        Ok(v) => v,
        Err(e) => {
            return SandboxActionResult {
                ok: false,
                message: e.to_string(),
                instance: None,
                command_preview: None,
            };
        }
    };
    let Some(bin) = find_utmctl().await else {
        return SandboxActionResult {
            ok: false,
            message: "未找到 utmctl，请确认已安装 UTM。".into(),
            instance: None,
            command_preview: None,
        };
    };

    let (args, verb): (Vec<&str>, &str) = match act {
        SandboxAction::Start => (vec!["start", &safe_id], "启动"),
        SandboxAction::Stop => (vec!["stop", &safe_id], "停止"),
        SandboxAction::Remove => {
            return SandboxActionResult {
                ok: false,
                message: "为防止误删虚拟机磁盘，请在 UTM 应用内手动删除 VM。".into(),
                instance: None,
                command_preview: None,
            };
        }
    };

    match run_cmd(bin, &args, ACTION_TIMEOUT).await {
        Some(out) if out.success => SandboxActionResult {
            ok: true,
            message: format!("UTM VM {safe_id} 已{verb}。"),
            instance: None,
            command_preview: None,
        },
        Some(out) => SandboxActionResult {
            ok: false,
            message: format!(
                "{verb} UTM VM 失败：{}",
                if out.stderr.is_empty() {
                    out.stdout
                } else {
                    out.stderr
                }
            ),
            instance: None,
            command_preview: None,
        },
        None => SandboxActionResult {
            ok: false,
            message: format!("{verb} UTM VM 超时。"),
            instance: None,
            command_preview: None,
        },
    }
}

/// 解析 `utmctl list` 表格输出：
/// `UUID                                 Status   Name`
pub(crate) fn parse_utm_list(stdout: &str) -> Vec<SandboxInstance> {
    let mut out = Vec::new();
    for line in stdout.lines().skip(1) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(uuid) = parts.next() else { continue };
        let Some(status_raw) = parts.next() else {
            continue;
        };
        let name: String = parts.collect::<Vec<_>>().join(" ");
        if name.is_empty() {
            continue;
        }

        let status = match status_raw.to_ascii_lowercase().as_str() {
            "started" | "running" => SandboxStatus::Running,
            "paused" | "suspended" => SandboxStatus::Paused,
            "stopped" => SandboxStatus::Stopped,
            _ => SandboxStatus::Unknown,
        };

        out.push(SandboxInstance {
            id: uuid.to_string(),
            name,
            backend: SandboxBackendKind::Utm,
            status,
            connect_addr: None,
            web_url: None,
            os_hint: "UTM 轻量级 VM".into(),
            notes: format!("状态：{status_raw} · 独立桌面会话，零干扰宿主机鼠标"),
        });
    }
    out
}

/// 从 `utmctl ip-address` 多行输出中优先提取首个 IPv4 地址。
pub(crate) fn parse_utm_ip(stdout: &str) -> Option<String> {
    let mut ipv6_fallback = None;
    for line in stdout.lines() {
        let s = line.trim();
        if let Ok(ip) = s.parse::<std::net::IpAddr>() {
            if ip.is_ipv4() && !ip.is_loopback() {
                return Some(ip.to_string());
            }
            if ipv6_fallback.is_none() && !ip.is_loopback() {
                ipv6_fallback = Some(ip.to_string());
            }
        }
    }
    ipv6_fallback
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_utm_list_and_ip() {
        let sample = "UUID                                 Status   Name\n\
                      A1B2C3D4-0000-1111-2222-333344445555 started  Ubuntu Desktop 24.04\n\
                      F9E8D7C6-0000-1111-2222-333344445555 stopped  Win11 ARM\n";
        let items = parse_utm_list(sample);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].name, "Ubuntu Desktop 24.04");
        assert_eq!(items[0].status, SandboxStatus::Running);
        assert_eq!(items[1].name, "Win11 ARM");
        assert_eq!(items[1].status, SandboxStatus::Stopped);

        let ip = parse_utm_ip("fe80::1\n192.168.64.8\n");
        assert_eq!(ip.as_deref(), Some("192.168.64.8"));
    }
}

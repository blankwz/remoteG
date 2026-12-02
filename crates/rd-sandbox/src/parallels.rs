//! macOS Parallels Desktop 轻量级 VM 后端（`prlctl`）。
//!
//! 发现本机 Parallels 虚拟机、读取运行状态与 IP 地址，支持一键启停；
//! VM 内运行 `rd-agent` 后即可直接以 `<vm_ip>:21118` 高刷串流且 100% 脱离宿主机鼠标。

use std::time::Duration;

use serde::Deserialize;

use crate::cmd::run_cmd;
use crate::types::{
    validate_resource_id, BackendProbe, CreateSandboxRequest, SandboxAction, SandboxActionResult,
    SandboxBackendKind, SandboxInstance, SandboxStatus,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
const ACTION_TIMEOUT: Duration = Duration::from_secs(30);
const DEFAULT_AGENT_PORT: u16 = 21118;

pub async fn probe() -> BackendProbe {
    let install_hint = "在 macOS 安装 Parallels Desktop（Pro/Business 版自带 prlctl CLI）。".into();
    if !cfg!(target_os = "macos") {
        return BackendProbe {
            backend: SandboxBackendKind::Parallels,
            display_name: SandboxBackendKind::Parallels.display_name().into(),
            supported_on_os: false,
            installed: false,
            ready: false,
            recommended: false,
            version: None,
            detail: "仅适用于 macOS 宿主机。".into(),
            install_hint,
        };
    }

    let ver = run_cmd("prlctl", &["--version"], PROBE_TIMEOUT).await;
    match ver.filter(|o| o.success && !o.stdout.is_empty()) {
        Some(out) => BackendProbe {
            backend: SandboxBackendKind::Parallels,
            display_name: SandboxBackendKind::Parallels.display_name().into(),
            supported_on_os: true,
            installed: true,
            ready: true,
            recommended: true,
            version: Some(out.stdout),
            detail: "已检测到 Parallels Desktop（prlctl），可后台启停 VM 并自动解析 VM IP 直连。"
                .into(),
            install_hint,
        },
        None => BackendProbe {
            backend: SandboxBackendKind::Parallels,
            display_name: SandboxBackendKind::Parallels.display_name().into(),
            supported_on_os: true,
            installed: false,
            ready: false,
            recommended: false,
            version: None,
            detail: "未检测到 prlctl 命令。".into(),
            install_hint,
        },
    }
}

pub async fn list() -> Vec<SandboxInstance> {
    if !cfg!(target_os = "macos") {
        return Vec::new();
    }
    let Some(out) = run_cmd("prlctl", &["list", "-a", "-f", "-j"], PROBE_TIMEOUT).await else {
        return Vec::new();
    };
    if !out.success || out.stdout.is_empty() {
        return Vec::new();
    }
    parse_parallels_json(&out.stdout)
}

pub async fn create(_req: &CreateSandboxRequest) -> SandboxActionResult {
    SandboxActionResult {
        ok: false,
        message: "请在 Parallels Desktop 控制中心创建 VM 镜像，创建后本页将自动发现并支持一键启停与直连。"
            .into(),
        instance: None,
        command_preview: Some("prlctl list -a -f".into()),
    }
}

pub async fn action(id: &str, act: SandboxAction) -> SandboxActionResult {
    if !cfg!(target_os = "macos") {
        return SandboxActionResult {
            ok: false,
            message: "Parallels Desktop 仅支持 macOS。".into(),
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

    let (args, verb): (Vec<&str>, &str) = match act {
        SandboxAction::Start => (vec!["start", &safe_id], "启动"),
        SandboxAction::Stop => (vec!["stop", &safe_id], "停止"),
        SandboxAction::Remove => {
            return SandboxActionResult {
                ok: false,
                message: "为防止误删重要虚拟机磁盘，请在 Parallels Desktop 内手动删除 VM。".into(),
                instance: None,
                command_preview: None,
            };
        }
    };

    match run_cmd("prlctl", &args, ACTION_TIMEOUT).await {
        Some(out) if out.success => SandboxActionResult {
            ok: true,
            message: format!("Parallels VM {safe_id} 已{verb}。"),
            instance: None,
            command_preview: None,
        },
        Some(out) => SandboxActionResult {
            ok: false,
            message: format!(
                "{verb} Parallels VM 失败：{}",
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
            message: format!("{verb} Parallels VM 超时。"),
            instance: None,
            command_preview: None,
        },
    }
}

#[derive(Debug, Deserialize)]
struct PrlVmEntry {
    uuid: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    ip_configured: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    os: String,
}

/// 解析 `prlctl list -a -f -j` JSON 输出。
pub(crate) fn parse_parallels_json(json_text: &str) -> Vec<SandboxInstance> {
    let Ok(entries) = serde_json::from_str::<Vec<PrlVmEntry>>(json_text) else {
        return Vec::new();
    };
    entries
        .into_iter()
        .map(|vm| {
            let status = match vm.status.to_ascii_lowercase().as_str() {
                "running" => SandboxStatus::Running,
                "suspended" | "paused" => SandboxStatus::Paused,
                "stopped" => SandboxStatus::Stopped,
                _ => SandboxStatus::Unknown,
            };
            let ip = vm.ip_configured.trim();
            let valid_ip = !ip.is_empty() && ip != "-" && ip.parse::<std::net::IpAddr>().is_ok();
            let connect_addr = if valid_ip {
                Some(format!("{ip}:{DEFAULT_AGENT_PORT}"))
            } else {
                None
            };
            let os_hint = if vm.os.trim().is_empty() {
                "Parallels VM".into()
            } else {
                format!("Parallels VM ({})", vm.os.trim())
            };
            let notes = if valid_ip {
                format!("状态：{} · VM IP {ip}（内嵌 rd-agent 可直连）", vm.status)
            } else {
                format!("状态：{} · 启动后自动获取 IP", vm.status)
            };
            SandboxInstance {
                id: vm.uuid,
                name: vm.name,
                backend: SandboxBackendKind::Parallels,
                status,
                connect_addr,
                web_url: None,
                os_hint,
                notes,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_parallels_json_entries() {
        let json = r#"[
            {"uuid":"{1111-2222}","status":"running","ip_configured":"10.211.55.4","name":"Windows 11 Bot","os":"win-11"},
            {"uuid":"{3333-4444}","status":"stopped","ip_configured":"-","name":"Ubuntu Dev","os":"ubuntu"}
        ]"#;
        let items = parse_parallels_json(json);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].status, SandboxStatus::Running);
        assert_eq!(items[0].connect_addr.as_deref(), Some("10.211.55.4:21118"));
        assert_eq!(items[1].status, SandboxStatus::Stopped);
        assert_eq!(items[1].connect_addr, None);
    }
}

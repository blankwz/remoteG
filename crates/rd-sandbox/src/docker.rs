//! Docker 隔离桌面容器后端（跨平台：Windows / macOS / Linux）。
//!
//! 通过 `rd.sandbox=true` 标签自动发现与管理本机隔离桌面容器，
//! 支持 Web 桌面（如 LinuxServer Webtop / Chromium）与可选 `rd-agent` 端口映射。

use std::time::Duration;

use crate::cmd::run_cmd;
use crate::types::{
    validate_resource_id, validate_sandbox_name, BackendProbe, CreateSandboxRequest,
    SandboxAction, SandboxActionResult, SandboxBackendKind, SandboxInstance, SandboxStatus,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
const ACTION_TIMEOUT: Duration = Duration::from_secs(20);
const CREATE_TIMEOUT: Duration = Duration::from_secs(120);

const DEFAULT_IMAGE: &str = "lscr.io/linuxserver/webtop:ubuntu-xfce";
const LABEL_KEY: &str = "rd.sandbox=true";

pub async fn probe() -> BackendProbe {
    let supported_on_os = !cfg!(any(target_os = "android", target_os = "ios"));
    let recommended = true;
    let install_hint = "安装 Docker Desktop（Windows / macOS）或 Docker Engine（Linux）并启动服务。"
        .to_string();

    if !supported_on_os {
        return BackendProbe {
            backend: SandboxBackendKind::Docker,
            display_name: SandboxBackendKind::Docker.display_name().into(),
            supported_on_os: false,
            installed: false,
            ready: false,
            recommended: false,
            version: None,
            detail: "移动端不支持本地运行 Docker 容器，可远程连接电脑上的 Docker 沙箱。".into(),
            install_hint,
        };
    }

    let ver_out = run_cmd("docker", &["--version"], PROBE_TIMEOUT).await;
    let Some(ver) = ver_out.filter(|o| o.success && !o.stdout.is_empty()) else {
        return BackendProbe {
            backend: SandboxBackendKind::Docker,
            display_name: SandboxBackendKind::Docker.display_name().into(),
            supported_on_os: true,
            installed: false,
            ready: false,
            recommended,
            version: None,
            detail: "未检测到 docker 命令。".into(),
            install_hint,
        };
    };

    let info_out = run_cmd(
        "docker",
        &["info", "--format", "{{.ServerVersion}}"],
        PROBE_TIMEOUT,
    )
    .await;
    let ready = info_out
        .as_ref()
        .is_some_and(|o| o.success && !o.stdout.is_empty());

    let detail = if ready {
        "Docker 引擎已就绪，可一键创建后台隔离桌面（独立光标与焦点，零干扰主桌面）。".into()
    } else {
        "已安装 Docker CLI，但 Docker Desktop / 守护进程尚未启动。请先启动 Docker。".into()
    };

    BackendProbe {
        backend: SandboxBackendKind::Docker,
        display_name: SandboxBackendKind::Docker.display_name().into(),
        supported_on_os: true,
        installed: true,
        ready,
        recommended,
        version: Some(ver.stdout),
        detail,
        install_hint,
    }
}

pub async fn list() -> Vec<SandboxInstance> {
    if cfg!(any(target_os = "android", target_os = "ios")) {
        return Vec::new();
    }
    let Some(out) = run_cmd(
        "docker",
        &[
            "ps",
            "-a",
            "--filter",
            &format!("label={LABEL_KEY}"),
            "--format",
            "{{.ID}}\t{{.Names}}\t{{.State}}\t{{.Status}}\t{{.Ports}}\t{{.Image}}",
        ],
        PROBE_TIMEOUT,
    )
    .await
    else {
        return Vec::new();
    };

    if !out.success || out.stdout.is_empty() {
        return Vec::new();
    }

    out.stdout
        .lines()
        .filter_map(parse_docker_ps_line)
        .collect()
}

pub async fn create(req: &CreateSandboxRequest) -> SandboxActionResult {
    let name = match validate_sandbox_name(&req.name) {
        Ok(n) => n,
        Err(e) => {
            return SandboxActionResult {
                ok: false,
                message: e.to_string(),
                instance: None,
                command_preview: None,
            };
        }
    };

    let image = req
        .image
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_IMAGE);

    if image.starts_with('-')
        || image
            .chars()
            .any(|c| c.is_whitespace() || matches!(c, ';' | '&' | '|' | '`' | '$'))
    {
        return SandboxActionResult {
            ok: false,
            message: "镜像名称包含非法字符".into(),
            instance: None,
            command_preview: None,
        };
    }

    let web_port = req.web_port.unwrap_or(3000).max(1024);
    let memory_mb = req.memory_mb.unwrap_or(2048).clamp(512, 32768);
    let shm_mb = req.shm_mb.unwrap_or(1024).clamp(256, 8192);
    let container_name = if name.starts_with("rd-sandbox-") {
        name.clone()
    } else {
        format!("rd-sandbox-{name}")
    };

    let web_mapping = format!("127.0.0.1:{web_port}:3000");
    let mem_arg = format!("{memory_mb}m");
    let shm_arg = format!("{shm_mb}m");
    let label_name = format!("rd.sandbox.name={name}");

    let mut owned_args: Vec<String> = vec![
        "run".into(),
        "-d".into(),
        "--name".into(),
        container_name.clone(),
        "--label".into(),
        LABEL_KEY.into(),
        "--label".into(),
        label_name,
        "--memory".into(),
        mem_arg,
        "--shm-size".into(),
        shm_arg,
        "-e".into(),
        "TZ=Asia/Shanghai".into(),
        "-p".into(),
        web_mapping,
    ];

    if let Some(agent_port) = req.agent_port.filter(|p| *p >= 1024) {
        owned_args.push("-p".into());
        owned_args.push(format!("{agent_port}:21118/udp"));
    }

    owned_args.push(image.into());

    let preview = format!("docker {}", owned_args.join(" "));
    let arg_refs: Vec<&str> = owned_args.iter().map(String::as_str).collect();

    match run_cmd("docker", &arg_refs, CREATE_TIMEOUT).await {
        Some(out) if out.success => {
            let id = out.stdout.chars().take(12).collect::<String>();
            let instance = SandboxInstance {
                id: if id.is_empty() {
                    container_name.clone()
                } else {
                    id
                },
                name: container_name,
                backend: SandboxBackendKind::Docker,
                status: SandboxStatus::Running,
                connect_addr: req
                    .agent_port
                    .filter(|p| *p >= 1024)
                    .map(|p| format!("127.0.0.1:{p}")),
                web_url: Some(format!("http://127.0.0.1:{web_port}")),
                os_hint: image.to_string(),
                notes: format!("内存上限 {memory_mb}MB · SHM {shm_mb}MB"),
            };
            SandboxActionResult {
                ok: true,
                message: format!("后台隔离桌面已启动，可访问 http://127.0.0.1:{web_port}"),
                instance: Some(instance),
                command_preview: Some(preview),
            }
        }
        Some(out) => SandboxActionResult {
            ok: false,
            message: format!(
                "创建 Docker 沙箱失败：{}",
                if out.stderr.is_empty() {
                    out.stdout
                } else {
                    out.stderr
                }
            ),
            instance: None,
            command_preview: Some(preview),
        },
        None => SandboxActionResult {
            ok: false,
            message: "执行 docker run 超时（首次拉取镜像可能较慢，可复制命令在终端查看进度）。"
                .into(),
            instance: None,
            command_preview: Some(preview),
        },
    }
}

pub async fn action(id: &str, act: SandboxAction) -> SandboxActionResult {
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
        SandboxAction::Remove => (vec!["rm", "-f", &safe_id], "删除"),
    };

    match run_cmd("docker", &args, ACTION_TIMEOUT).await {
        Some(out) if out.success => SandboxActionResult {
            ok: true,
            message: format!("Docker 沙箱 {safe_id} 已{verb}。"),
            instance: None,
            command_preview: None,
        },
        Some(out) => SandboxActionResult {
            ok: false,
            message: format!(
                "{verb}失败：{}",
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
            message: format!("{verb} Docker 沙箱超时或 Docker 未运行。"),
            instance: None,
            command_preview: None,
        },
    }
}

/// 解析 `docker ps -a --format '{{.ID}}\t{{.Names}}\t{{.State}}\t{{.Status}}\t{{.Ports}}\t{{.Image}}'` 单行。
pub(crate) fn parse_docker_ps_line(line: &str) -> Option<SandboxInstance> {
    let cols: Vec<&str> = line.split('\t').collect();
    if cols.len() < 6 {
        return None;
    }
    let id = cols[0].trim();
    if id.is_empty() {
        return None;
    }
    let name = cols[1].trim().to_string();
    let state = cols[2].trim().to_ascii_lowercase();
    let status_text = cols[3].trim();
    let ports = cols[4].trim();
    let image = cols[5].trim();

    let status = match state.as_str() {
        "running" => SandboxStatus::Running,
        "paused" => SandboxStatus::Paused,
        "exited" | "created" | "dead" => SandboxStatus::Stopped,
        _ => SandboxStatus::Unknown,
    };

    let web_url = extract_host_port(ports, "3000/tcp").map(|p| format!("http://127.0.0.1:{p}"));
    let connect_addr = extract_host_port(ports, "21118/udp").map(|p| format!("127.0.0.1:{p}"));

    Some(SandboxInstance {
        id: id.to_string(),
        name,
        backend: SandboxBackendKind::Docker,
        status,
        connect_addr,
        web_url,
        os_hint: image.to_string(),
        notes: if ports.is_empty() {
            status_text.to_string()
        } else {
            format!("{status_text} · {ports}")
        },
    })
}

/// 从 `127.0.0.1:3000->3000/tcp, 0.0.0.0:21119->21118/udp` 中提取指定容器端口对应的宿主机端口。
pub(crate) fn extract_host_port(ports: &str, container_port: &str) -> Option<u16> {
    for segment in ports.split(',') {
        let seg = segment.trim();
        let Some((host_part, target_part)) = seg.split_once("->") else {
            continue;
        };
        if target_part.trim() == container_port {
            let port_str = host_part.rsplit(':').next()?.trim();
            if let Ok(port) = port_str.parse::<u16>() {
                return Some(port);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_docker_ps_line_with_web_and_agent_ports() {
        let line = "a1b2c3d4e5f6\trd-sandbox-work\trunning\tUp 5 minutes\t127.0.0.1:3000->3000/tcp, 0.0.0.0:21119->21118/udp\tlscr.io/linuxserver/webtop:ubuntu-xfce";
        let inst = parse_docker_ps_line(line).expect("should parse");
        assert_eq!(inst.id, "a1b2c3d4e5f6");
        assert_eq!(inst.name, "rd-sandbox-work");
        assert_eq!(inst.status, SandboxStatus::Running);
        assert_eq!(inst.web_url.as_deref(), Some("http://127.0.0.1:3000"));
        assert_eq!(inst.connect_addr.as_deref(), Some("127.0.0.1:21119"));
    }

    #[test]
    fn parses_stopped_docker_container() {
        let line = "deadbeef1234\trd-sandbox-chrome\texited\tExited (0) 2 hours ago\t\tlscr.io/linuxserver/chromium:latest";
        let inst = parse_docker_ps_line(line).expect("should parse");
        assert_eq!(inst.status, SandboxStatus::Stopped);
        assert_eq!(inst.web_url, None);
        assert_eq!(inst.connect_addr, None);
    }
}

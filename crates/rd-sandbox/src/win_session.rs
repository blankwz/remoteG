//! Windows 独立多会话（Multi-Session / RDP 后台会话）后端。
//!
//! 原理：Windows 每个用户登录会话（Session ID）拥有独立的桌面、光标和键盘焦点。
//! 在独立用户会话中以独立端口（如 21119）运行 `rd-agent`，控制端 B 连接该端口即可
//! 100% 脱离本机物理鼠标，主桌面用户 A 正常办公零干扰。

use std::time::Duration;

use crate::cmd::run_cmd;
use crate::types::{
    validate_sandbox_name, BackendProbe, CreateSandboxRequest, SandboxAction, SandboxActionResult,
    SandboxBackendKind, SandboxInstance, SandboxStatus,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(4);

pub async fn probe() -> BackendProbe {
    let install_hint = "Windows 专业版/企业版/服务器版原生支持远程桌面独立会话（TermService）；家庭版可使用 Docker 隔离桌面或轻量级 VM。".to_string();

    if !cfg!(windows) {
        return BackendProbe {
            backend: SandboxBackendKind::WinSession,
            display_name: SandboxBackendKind::WinSession.display_name().into(),
            supported_on_os: false,
            installed: false,
            ready: false,
            recommended: false,
            version: None,
            detail: "仅适用于 Windows 宿主机。".into(),
            install_hint,
        };
    }

    let q_out = run_cmd("qwinsta", &[], PROBE_TIMEOUT).await;
    let sessions = q_out
        .as_ref()
        .filter(|o| o.success)
        .map(|o| parse_qwinsta_output(&o.stdout))
        .unwrap_or_default();

    let svc_out = run_cmd("sc", &["query", "TermService"], PROBE_TIMEOUT).await;
    let rdp_running = svc_out
        .as_ref()
        .is_some_and(|o| o.stdout.contains("RUNNING"));

    let detail = if rdp_running {
        format!(
            "远程桌面服务（TermService）运行中，当前检测到 {} 个用户会话；可在独立会话中启动专属端口 rd-agent 实现零干扰后台控制。",
            sessions.len()
        )
    } else {
        format!(
            "检测到 {} 个 Windows 会话，但 TermService（远程桌面服务）未运行。请在系统设置开启「远程桌面」或使用 Docker 隔离桌面。",
            sessions.len()
        )
    };

    BackendProbe {
        backend: SandboxBackendKind::WinSession,
        display_name: SandboxBackendKind::WinSession.display_name().into(),
        supported_on_os: true,
        installed: q_out.is_some(),
        ready: q_out.is_some(),
        recommended: cfg!(windows),
        version: Some(if rdp_running {
            "TermService RUNNING".into()
        } else {
            "TermService STOPPED".into()
        }),
        detail,
        install_hint,
    }
}

pub async fn list() -> Vec<SandboxInstance> {
    if !cfg!(windows) {
        return Vec::new();
    }
    let Some(out) = run_cmd("qwinsta", &[], PROBE_TIMEOUT).await else {
        return Vec::new();
    };
    if !out.success {
        return Vec::new();
    }
    parse_qwinsta_output(&out.stdout)
}

/// 生成独立会话接入方案与专属端口 `rd-agent` 启动命令（不修改系统注册表或越权改策略）。
pub async fn create(req: &CreateSandboxRequest) -> SandboxActionResult {
    if !cfg!(windows) {
        return SandboxActionResult {
            ok: false,
            message: "Windows 独立会话仅支持在 Windows 宿主机上使用。".into(),
            instance: None,
            command_preview: None,
        };
    }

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

    let agent_port = req.agent_port.unwrap_or(21119).max(1024);
    let user_hint = req
        .win_username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("rd_sandbox");

    let command_preview = format!(
        "# 1. 使用独立 Windows 账户 ({user_hint}) 登录后台会话后，在该会话内启动独立端口被控端：\n\
rd-agent.exe --listen 0.0.0.0:{agent_port} --config-dir \"%APPDATA%\\rd\\sandbox-{name}\"\n\
# 2. 在另一台电脑（B）的 rd-controller 中直接连接 <本机IP>:{agent_port}，即可后台操控且不抢主桌面鼠标。"
    );

    let instance = SandboxInstance {
        id: format!("win-session-{name}"),
        name: format!("Windows 独立会话 · {name}"),
        backend: SandboxBackendKind::WinSession,
        status: SandboxStatus::Stopped,
        connect_addr: Some(format!("127.0.0.1:{agent_port}")),
        web_url: None,
        os_hint: format!("Windows 独立用户会话（建议用户：{user_hint}）"),
        notes: format!("隔离端口 {agent_port} · 独立光标/焦点"),
    };

    SandboxActionResult {
        ok: true,
        message: format!(
            "已生成 Windows 独立会话配置（端口 {agent_port}）。请在独立用户会话中运行下方命令启动专属 rd-agent。"
        ),
        instance: Some(instance),
        command_preview: Some(command_preview),
    }
}

pub async fn action(_id: &str, _act: SandboxAction) -> SandboxActionResult {
    SandboxActionResult {
        ok: false,
        message: "Windows 系统会话的登录/注销请通过系统「切换用户」或远程桌面客户端管理。".into(),
        instance: None,
        command_preview: None,
    }
}

/// 解析 `qwinsta` / `query session` 输出（兼容中英文 Windows）。
pub(crate) fn parse_qwinsta_output(stdout: &str) -> Vec<SandboxInstance> {
    let mut out = Vec::new();
    for line in stdout.lines().skip(1) {
        let cleaned = line.trim_start_matches('>').trim();
        if cleaned.is_empty() {
            continue;
        }
        let tokens: Vec<&str> = cleaned.split_whitespace().collect();
        if tokens.len() < 3 {
            continue;
        }

        // 找到纯数字的 Session ID（兼容 SESSIONNAME 为空的情况）
        let Some(id_idx) = tokens
            .iter()
            .position(|t| t.chars().all(|c| c.is_ascii_digit()))
        else {
            continue;
        };
        let session_id = tokens[id_idx];
        if session_id == "0" {
            // Session 0 为系统服务会话，跳过
            continue;
        }

        let (session_name, username) = match id_idx {
            0 => ("(disconnected)", "(unknown)"),
            1 => {
                // 可能是 `console 1 Active`（无用户名）或 `alice 2 Disc`（无会话名）
                let first = tokens[0];
                if first.eq_ignore_ascii_case("console")
                    || first.to_ascii_lowercase().starts_with("rdp-")
                    || first.eq_ignore_ascii_case("services")
                {
                    (first, "(无登录用户)")
                } else {
                    ("detached", first)
                }
            }
            _ => (tokens[0], tokens[1]),
        };

        if session_name.eq_ignore_ascii_case("services") {
            continue;
        }

        let state_raw = tokens.get(id_idx + 1).copied().unwrap_or("");
        let status = match state_raw.to_ascii_lowercase().as_str() {
            "active" | "运行中" | "活动" => SandboxStatus::Running,
            "disc" | "disconnected" | "已断开" | "断开" => SandboxStatus::Paused,
            _ => SandboxStatus::Unknown,
        };

        let is_console = session_name.eq_ignore_ascii_case("console");
        out.push(SandboxInstance {
            id: format!("session-{session_id}"),
            name: format!("Session #{session_id} · {username}"),
            backend: SandboxBackendKind::WinSession,
            status,
            connect_addr: None,
            web_url: None,
            os_hint: if is_console {
                "Windows 主控制台会话（物理屏）".into()
            } else {
                format!("Windows 独立远程会话（{session_name}）")
            },
            notes: if is_console {
                format!("状态：{state_raw} · 当前物理桌面的主会话")
            } else {
                format!("状态：{state_raw} · 独立光标与焦点，适合后台被控")
            },
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_english_qwinsta_sessions() {
        let sample = r#"
 SESSIONNAME       USERNAME                 ID  STATE   TYPE        DEVICE
 services                                    0  Disc
>console           blank                     1  Active
 rdp-tcp#3         bot_user                  2  Active  rdpwd
                   worker                    3  Disc
"#;
        let items = parse_qwinsta_output(sample);
        assert_eq!(items.len(), 3);
        assert_eq!(items[0].id, "session-1");
        assert_eq!(items[0].status, SandboxStatus::Running);
        assert!(items[0].os_hint.contains("主控制台"));

        assert_eq!(items[1].id, "session-2");
        assert_eq!(items[1].status, SandboxStatus::Running);
        assert!(items[1].os_hint.contains("独立远程会话"));

        assert_eq!(items[2].id, "session-3");
        assert_eq!(items[2].status, SandboxStatus::Paused);
    }

    #[test]
    fn parses_chinese_qwinsta_sessions() {
        let sample = " 会话名            用户名                   ID  状态    类型        设备\n>console           admin                     1  运行中\n rdp-tcp#1         sandbox                   2  已断开\n";
        let items = parse_qwinsta_output(sample);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].status, SandboxStatus::Running);
        assert_eq!(items[1].status, SandboxStatus::Paused);
    }
}

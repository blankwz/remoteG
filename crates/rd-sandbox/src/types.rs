//! 独立会话 / 轻量级 VM（后台隔离沙箱）公共类型。
//!
//! 全平台可编译（Windows / macOS / Linux / iOS / Android），零平台强绑定依赖。

use serde::{Deserialize, Serialize};

/// 后台隔离沙箱后端类型。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SandboxBackendKind {
    /// Docker 隔离桌面容器（跨平台：Windows / macOS / Linux）。
    Docker,
    /// Windows 独立用户会话（多会话 / RDP 隔离桌面）。
    WinSession,
    /// macOS Parallels Desktop 轻量级 VM。
    Parallels,
    /// macOS UTM（Apple Virtualization.framework / QEMU）轻量级 VM。
    Utm,
}

impl SandboxBackendKind {
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Docker => "Docker 隔离桌面",
            Self::WinSession => "Windows 独立会话",
            Self::Parallels => "Parallels Desktop VM",
            Self::Utm => "UTM 轻量级 VM",
        }
    }
}

/// 沙箱实例运行状态。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SandboxStatus {
    Running,
    Stopped,
    Paused,
    Unknown,
}

/// 单个隔离引擎的本机环境探测结果。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendProbe {
    pub backend: SandboxBackendKind,
    pub display_name: String,
    /// 当前操作系统是否支持该引擎。
    pub supported_on_os: bool,
    /// CLI / 运行时是否已安装。
    pub installed: bool,
    /// 是否已就绪可立即创建或启动沙箱（例如 Docker daemon 已启动）。
    pub ready: bool,
    /// 是否作为当前操作系统的优先推荐方案。
    pub recommended: bool,
    pub version: Option<String>,
    pub detail: String,
    pub install_hint: String,
}

/// 统一的隔离会话 / 沙箱实例视图。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxInstance {
    /// 引擎内唯一标识（容器 ID / Windows Session ID / VM UUID）。
    pub id: String,
    pub name: String,
    pub backend: SandboxBackendKind,
    pub status: SandboxStatus,
    /// 若内部运行 rd-agent（或可直连端口），填入 `ip:port` 供控制端一键配对直连。
    pub connect_addr: Option<String>,
    /// 若提供 Web 桌面入口（如 Docker Webtop），填入 `http://127.0.0.1:<port>`。
    pub web_url: Option<String>,
    /// 系统 / 镜像提示（如 `Ubuntu XFCE`、`Windows RDP 会话`、`macOS VM`）。
    pub os_hint: String,
    /// 附加状态说明（端口映射、登录用户、隔离提示等）。
    pub notes: String,
}

/// Docker 隔离桌面镜像预设。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerPreset {
    pub id: String,
    pub label: String,
    pub image: String,
    pub default_web_port: u16,
    pub description: String,
}

/// 创建沙箱 / 独立会话请求。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSandboxRequest {
    pub backend: SandboxBackendKind,
    pub name: String,
    /// Docker 镜像名（留空默认使用 `lscr.io/linuxserver/webtop:ubuntu-xfce`）。
    #[serde(default)]
    pub image: Option<String>,
    /// Docker 映射的 Web 桌面端口（默认 3000）。
    #[serde(default)]
    pub web_port: Option<u16>,
    /// 可选映射的 rd-agent 端口（如 21119），便于直连高速串流。
    #[serde(default)]
    pub agent_port: Option<u16>,
    /// Docker 内存上限（MB，默认 2048）。
    #[serde(default)]
    pub memory_mb: Option<u32>,
    /// Docker 共享内存 `--shm-size`（MB，默认 1024，防止浏览器崩溃）。
    #[serde(default)]
    pub shm_mb: Option<u32>,
    /// Windows 独立会话可选用户名提示。
    #[serde(default)]
    pub win_username: Option<String>,
}

/// 沙箱生命周期操作。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SandboxAction {
    Start,
    Stop,
    Remove,
}

/// 沙箱创建 / 生命周期操作返回结果。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxActionResult {
    pub ok: bool,
    pub message: String,
    pub instance: Option<SandboxInstance>,
    /// 可选的命令预览 / 手动执行指引（如 Windows 独立会话启动命令）。
    pub command_preview: Option<String>,
}

/// 返回内置的 Docker 隔离桌面预设列表。
pub fn docker_presets() -> Vec<DockerPreset> {
    vec![
        DockerPreset {
            id: "ubuntu-xfce".into(),
            label: "Ubuntu XFCE 轻量桌面（推荐）".into(),
            image: "lscr.io/linuxserver/webtop:ubuntu-xfce".into(),
            default_web_port: 3000,
            description: "完整 Linux 桌面，独立光标与焦点，适合后台运行浏览器与桌面工具。".into(),
        },
        DockerPreset {
            id: "chromium".into(),
            label: "Chromium 独立浏览器沙箱".into(),
            image: "lscr.io/linuxserver/chromium:latest".into(),
            default_web_port: 3001,
            description: "极轻内存占用，专注后台网页多开与隔离操作，零干扰主桌面。".into(),
        },
        DockerPreset {
            id: "ubuntu-kde".into(),
            label: "Ubuntu KDE 现代桌面".into(),
            image: "lscr.io/linuxserver/webtop:ubuntu-kde".into(),
            default_web_port: 3002,
            description: "更接近 Windows 操作习惯的 KDE 桌面环境。".into(),
        },
    ]
}

/// 校验并清理沙箱名称，仅允许字母、数字、点、下划线与短横线，杜绝命令/参数注入。
pub fn validate_sandbox_name(raw: &str) -> anyhow::Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        anyhow::bail!("沙箱名称不能为空");
    }
    if trimmed.len() > 48 {
        anyhow::bail!("沙箱名称过长（最多 48 个字符）");
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        anyhow::bail!("沙箱名称仅支持英文字母、数字、-、_、.");
    }
    if trimmed.starts_with('-') {
        anyhow::bail!("沙箱名称不能以 '-' 开头");
    }
    Ok(trimmed.to_string())
}

/// 校验外部工具 ID（容器 ID / VM UUID / Session ID），防止以 `-` 开头被当作 CLI flag。
pub fn validate_resource_id(raw: &str) -> anyhow::Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        anyhow::bail!("无效的实例 ID");
    }
    if trimmed.starts_with('-')
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '{' | '}'))
    {
        anyhow::bail!("实例 ID 包含非法字符");
    }
    Ok(trimmed.to_string())
}

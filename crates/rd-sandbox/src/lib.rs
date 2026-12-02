//! rd-sandbox — 独立会话 / 轻量级 VM（后台隔离沙箱）跨平台管理引擎。
//!
//! 解决“另一台电脑控制本机软件时抢占物理鼠标与焦点”的根本问题：
//! 每个沙箱 / 独立会话拥有独立的桌面、光标和键盘焦点，本机用户可同时正常办公。
//!
//! 支持四大隔离后端：
//! - **Docker 隔离桌面**（Windows / macOS / Linux 通用，一键创建）
//! - **Windows 独立多会话**（Windows WTS / RDP 会话发现 + 独立端口 `rd-agent` 指引）
//! - **Parallels Desktop VM**（macOS `prlctl` 自动发现、IP 解析与启停）
//! - **UTM 轻量级 VM**（macOS `utmctl` 自动发现、IP 解析与启停）

mod cmd;
pub mod docker;
pub mod parallels;
pub mod types;
pub mod utm;
pub mod win_session;

pub use types::{
    docker_presets, validate_resource_id, validate_sandbox_name, BackendProbe,
    CreateSandboxRequest, DockerPreset, SandboxAction, SandboxActionResult, SandboxBackendKind,
    SandboxInstance, SandboxStatus,
};

/// 并发探测本机四大隔离后端的可用状态。
pub async fn probe_all() -> Vec<BackendProbe> {
    let (d, w, p, u) = tokio::join!(
        docker::probe(),
        win_session::probe(),
        parallels::probe(),
        utm::probe(),
    );
    vec![d, w, p, u]
}

/// 并发枚举本机所有后端中已发现的隔离会话与沙箱实例。
pub async fn list_all() -> Vec<SandboxInstance> {
    let (d, w, p, u) = tokio::join!(
        docker::list(),
        win_session::list(),
        parallels::list(),
        utm::list(),
    );
    let mut all = Vec::with_capacity(d.len() + w.len() + p.len() + u.len());
    all.extend(d);
    all.extend(w);
    all.extend(p);
    all.extend(u);
    all
}

/// 根据请求类型创建隔离沙箱或生成独立会话配置。
pub async fn create_sandbox(req: &CreateSandboxRequest) -> SandboxActionResult {
    match req.backend {
        SandboxBackendKind::Docker => docker::create(req).await,
        SandboxBackendKind::WinSession => win_session::create(req).await,
        SandboxBackendKind::Parallels => parallels::create(req).await,
        SandboxBackendKind::Utm => utm::create(req).await,
    }
}

/// 对指定后端的沙箱实例执行启停/删除操作。
pub async fn run_action(
    backend: SandboxBackendKind,
    id: &str,
    act: SandboxAction,
) -> SandboxActionResult {
    match backend {
        SandboxBackendKind::Docker => docker::action(id, act).await,
        SandboxBackendKind::WinSession => win_session::action(id, act).await,
        SandboxBackendKind::Parallels => parallels::action(id, act).await,
        SandboxBackendKind::Utm => utm::action(id, act).await,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_sandbox_names_and_ids() {
        assert!(validate_sandbox_name("work-01").is_ok());
        assert!(validate_sandbox_name("my_bot.1").is_ok());
        assert!(validate_sandbox_name("").is_err());
        assert!(validate_sandbox_name("-bad").is_err());
        assert!(validate_sandbox_name("bad;rm -rf /").is_err());
        assert!(validate_resource_id("{1111-2222}").is_ok());
        assert!(validate_resource_id("--flag").is_err());
    }

    #[test]
    fn docker_presets_non_empty() {
        let presets = docker_presets();
        assert!(presets.len() >= 3);
        assert!(presets.iter().all(|p| !p.image.is_empty()));
    }
}

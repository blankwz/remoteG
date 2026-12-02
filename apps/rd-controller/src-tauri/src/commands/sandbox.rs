//! 独立会话 / 轻量级 VM（后台隔离沙箱）Tauri 命令。
//!
//! 桥接 `rd-sandbox` 跨平台引擎：支持 Docker 隔离桌面、Windows 独立多会话、
//! macOS Parallels Desktop 与 UTM 轻量级 VM 的探测、发现、创建与启停。

use rd_sandbox::{
    BackendProbe, CreateSandboxRequest, DockerPreset, SandboxAction, SandboxActionResult,
    SandboxBackendKind, SandboxInstance,
};

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxActionRequest {
    pub backend: SandboxBackendKind,
    pub id: String,
    pub action: SandboxAction,
}

/// 并发探测本机四大隔离后端（Docker / Win 多会话 / Parallels / UTM）可用状态。
#[tauri::command]
pub async fn sandbox_probe() -> Result<Vec<BackendProbe>, String> {
    Ok(rd_sandbox::probe_all().await)
}

/// 枚举本机所有已发现的隔离会话与轻量级 VM 实例。
#[tauri::command]
pub async fn sandbox_list() -> Result<Vec<SandboxInstance>, String> {
    Ok(rd_sandbox::list_all().await)
}

/// 获取内置 Docker 隔离桌面镜像预设列表。
#[tauri::command]
pub fn sandbox_presets() -> Vec<DockerPreset> {
    rd_sandbox::docker_presets()
}

/// 创建新的隔离桌面容器或生成 Windows 独立会话配置。
#[tauri::command]
pub async fn sandbox_create(req: CreateSandboxRequest) -> Result<SandboxActionResult, String> {
    Ok(rd_sandbox::create_sandbox(&req).await)
}

/// 对指定隔离沙箱/VM 执行启动、停止或删除操作。
#[tauri::command]
pub async fn sandbox_action(req: SandboxActionRequest) -> Result<SandboxActionResult, String> {
    Ok(rd_sandbox::run_action(req.backend, &req.id, req.action).await)
}

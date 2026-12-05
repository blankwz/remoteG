//! Local and authenticated remote application catalogs share rd-launcher.
use crate::conn::ConnManager;
use rd_proto::v0::{LauncherReply, LauncherRequest, envelope};
use serde::Deserialize;
use std::sync::{Arc, OnceLock};
#[cfg(any(windows, target_os = "macos"))]
use tauri::Manager;
use tauri::State;

#[derive(Default)]
pub struct LauncherManager(OnceLock<Arc<rd_launcher::Launcher>>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    device_id: Option<String>,
    action: String,
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    path: String,
}

fn local(app: &tauri::AppHandle, manager: &LauncherManager) -> Arc<rd_launcher::Launcher> {
    #[cfg(any(windows, target_os = "macos"))]
    if let Some(agent) = app.try_state::<Arc<rd_agent::AgentState>>() {
        return agent.launcher.clone();
    }
    let _ = app;
    manager
        .0
        .get_or_init(|| {
            Arc::new(rd_launcher::Launcher::new(
                crate::platform::app_config_dir().join("launcher"),
            ))
        })
        .clone()
}

#[tauri::command]
pub async fn launcher_action(
    request: Request,
    app: tauri::AppHandle,
    manager: State<'_, LauncherManager>,
    connections: State<'_, ConnManager>,
) -> Result<rd_launcher::Outcome, String> {
    let action =
        rd_launcher::Action::parse(&request.action, &request.id, &request.name, &request.path)
            .map_err(|e| e.to_string())?;
    if let Some(device_id) = request.device_id.filter(|id| !id.is_empty()) {
        let device = connections
            .get_device(&device_id)
            .ok_or("请先连接该设备（无需打开远程桌面）")?;
        let reply = device
            .rpc(envelope::Msg::LauncherRequest(LauncherRequest {
                action: request.action,
                id: request.id,
                name: request.name,
                path: request.path,
            }))
            .await
            .map_err(|e| format!("无法访问远端快速启动，请确认两端均已升级并保持连接：{e:#}"))?;
        match reply.msg {
            Some(envelope::Msg::LauncherReply(reply)) => {
                decode(reply).map_err(|e| format!("快速启动响应无效：{e:#}"))
            }
            Some(envelope::Msg::Error(error)) => Err(error.message),
            _ => Err("被控端未提供快速启动功能，请升级被控端".into()),
        }
    } else {
        let launcher = local(&app, &manager);
        tokio::task::spawn_blocking(move || launcher.apply(action))
            .await
            .map_err(|e| format!("快速启动任务失败：{e}"))?
            .map_err(|e| format!("{e:#}"))
    }
}

fn decode(reply: LauncherReply) -> anyhow::Result<rd_launcher::Outcome> {
    anyhow::ensure!(
        reply.version == 1 && reply.applications.len() <= 4256,
        "对端版本或应用数量不受支持"
    );
    let applications = reply
        .applications
        .into_iter()
        .map(|app| {
            Ok(rd_launcher::Application {
                id: app.id,
                name: app.name,
                path: app.path,
                kind: rd_launcher::Kind::parse(&app.kind)?,
                source: app.source,
                custom: app.custom,
                available: app.available,
            })
        })
        .collect::<anyhow::Result<Vec<_>>>()?;
    Ok(rd_launcher::Outcome {
        catalog: rd_launcher::Catalog {
            version: reply.version,
            platform: reply.platform,
            can_scan: reply.can_scan,
            can_launch: reply.can_launch,
            applications,
            warnings: reply.warnings,
            last_scan_unix: reply.last_scan_unix,
        },
        launched_id: if reply.launched_id.is_empty() {
            None
        } else {
            Some(reply.launched_id)
        },
        message: reply.message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_incompatible_peer_catalog_and_unknown_kinds() {
        assert!(decode(LauncherReply::default()).is_err());
        let mut reply = LauncherReply {
            version: 1,
            ..Default::default()
        };
        reply.applications.push(rd_proto::v0::LauncherApp {
            kind: "shell_command".into(),
            ..Default::default()
        });
        assert!(decode(reply).is_err());
    }
}

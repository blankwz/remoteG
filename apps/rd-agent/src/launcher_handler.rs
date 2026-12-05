//! Catalog work runs away from the control loop, using bounded admission.
use crate::session::SessionCtx;
use rd_proto::v0::{envelope, LauncherApp, LauncherReply, LauncherRequest};
use std::sync::{atomic::Ordering, Arc};

pub fn spawn(ctx: &Arc<SessionCtx>, req_id: u32, request: LauncherRequest) {
    let ctx = ctx.clone();
    let permit = ctx.state.launcher_jobs.clone().try_acquire_owned();
    tokio::spawn(async move {
        let result = async {
            let _permit = permit.map_err(|_| anyhow::anyhow!("快速启动任务繁忙，请稍后重试"))?;
            let action = rd_launcher::Action::parse(&request.action, &request.id, &request.name, &request.path)?;
            let worker = ctx.clone();
            tokio::task::spawn_blocking(move || {
                let outcome = worker.state.launcher.apply_guarded(action, || {
                    anyhow::ensure!(!worker.state.paused.load(Ordering::SeqCst), "被控端已暂停共享");
                    anyhow::ensure!(worker.conn.raw_conn().close_reason().is_none(), "设备已断开，操作未执行");
                    Ok(())
                });
                crate::audit::log("launcher_action", &worker.peer_name, &worker.peer_fp, serde_json::json!({"action": request.action, "app_id": request.id, "ok": outcome.is_ok()}));
                outcome
            }).await?
        }.await;
        let msg = match result {
            Ok(outcome) => envelope::Msg::LauncherReply(reply(outcome)),
            Err(error) => envelope::Msg::Error(rd_proto::v0::Error {
                code: 60,
                message: format!("快速启动：{error:#}"),
                ..Default::default()
            }),
        };
        if let Err(error) = ctx.send(msg, req_id).await {
            tracing::debug!(%error, "快速启动响应未送达");
        }
    });
}

pub fn reply(outcome: rd_launcher::Outcome) -> LauncherReply {
    let catalog = outcome.catalog;
    LauncherReply {
        version: catalog.version,
        platform: catalog.platform,
        can_scan: catalog.can_scan,
        can_launch: catalog.can_launch,
        applications: catalog
            .applications
            .into_iter()
            .map(|app| LauncherApp {
                id: app.id,
                name: app.name,
                path: app.path,
                kind: app.kind.as_str().into(),
                source: app.source,
                custom: app.custom,
                available: app.available,
            })
            .collect(),
        warnings: catalog.warnings,
        last_scan_unix: catalog.last_scan_unix,
        launched_id: outcome.launched_id.unwrap_or_default(),
        message: outcome.message,
    }
}

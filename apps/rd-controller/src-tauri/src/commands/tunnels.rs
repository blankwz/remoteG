//! Saved, per-device forwarding rules; runtime handles never persist or auto-start.
use std::collections::HashMap;
use std::net::SocketAddr;

use rd_proto::v0::{TunnelStatus, envelope};
use rd_tunnel::{Forward, Protocol, Request, Snapshot};
use serde::{Deserialize, Serialize};
use tauri::State;
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use crate::conn::ConnManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub device_id: String,
    pub protocol: Protocol,
    pub listen_addr: SocketAddr,
    pub target: SocketAddr,
    #[serde(default)]
    pub ssh_user: String,
}

fn validate(rule: &Rule) -> Result<(), String> {
    if rule.name.trim().is_empty()
        || rule.name.chars().count() > 80
        || rule.name.chars().any(char::is_control)
    {
        return Err("规则名称须为 1–80 个可见字符".into());
    }
    if rule.device_id.is_empty()
        || rule.device_id.len() > 128
        || !rule
            .device_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("设备标识无效".into());
    }
    if !rule.listen_addr.ip().is_loopback() || rule.listen_addr.port() == 0 {
        return Err("监听地址须为本机回环 IP，端口范围 1–65535".into());
    }
    if rule.target.port() == 0
        || rule.target.ip().is_unspecified()
        || rule.target.ip().is_multicast()
    {
        return Err("目标须为明确的 IPv4/IPv6 地址，端口范围 1–65535".into());
    }
    if !rule.ssh_user.is_empty()
        && (rule.protocol != Protocol::Tcp
            || rule.ssh_user.len() > 64
            || rule.ssh_user.starts_with('-')
            || !rule
                .ssh_user
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)))
    {
        return Err(
            "SSH 用户名仅支持字母、数字、点、下划线和短横线，且不能以短横线开头；SSH 需使用 TCP"
                .into(),
        );
    }
    Ok(())
}

fn ssh_command(rule: &Rule, bound: SocketAddr) -> Option<String> {
    if rule.protocol != Protocol::Tcp || rule.ssh_user.is_empty() {
        return None;
    }
    let alias = format!(
        "rd-{}-{}-{}",
        rule.device_id,
        rule.target.ip().to_string().replace(':', "_"),
        rule.target.port()
    );
    Some(format!(
        "ssh -o HostKeyAlias={alias} -p {} {}@{}",
        bound.port(),
        rule.ssh_user,
        bound.ip()
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleView {
    #[serde(flatten)]
    rule: Rule,
    runtime: Option<Snapshot>,
    ssh_command: Option<String>,
}

#[derive(Default)]
struct Inner {
    loaded: bool,
    rules: Vec<Rule>,
    forwards: HashMap<String, Forward>,
    starting: HashMap<String, (String, CancellationToken)>,
}

impl Inner {
    fn load(&mut self) -> Result<(), String> {
        self.load_from(&crate::platform::app_config_dir())
    }

    fn load_from(&mut self, dir: &std::path::Path) -> Result<(), String> {
        if self.loaded {
            return Ok(());
        }
        let path = dir.join("tunnels.json");
        match std::fs::read(&path) {
            Ok(data) => {
                self.rules =
                    serde_json::from_slice(&data).map_err(|e| format!("读取隧道规则失败：{e}"))?;
                if self.rules.len() > 128 {
                    return Err("隧道规则超过 128 条上限".into());
                }
                for rule in &self.rules {
                    validate(rule)?;
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("读取隧道规则失败：{e}")),
        }
        self.loaded = true;
        Ok(())
    }

    fn persist(rules: &[Rule]) -> Result<(), String> {
        Self::persist_at(rules, &crate::platform::app_config_dir())
    }

    fn persist_at(rules: &[Rule], dir: &std::path::Path) -> Result<(), String> {
        let tmp = dir.join(format!("tunnels-{}.tmp", uuid::Uuid::new_v4()));
        let result = (|| -> anyhow::Result<()> {
            use std::io::Write;
            std::fs::create_dir_all(&dir)?;
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&tmp)?;
            file.write_all(&serde_json::to_vec_pretty(rules)?)?;
            file.sync_all()?;
            drop(file);
            std::fs::rename(&tmp, dir.join("tunnels.json"))?;
            Ok(())
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        result.map_err(|e| format!("保存隧道规则失败：{e:#}"))
    }

    fn views(&self) -> Vec<RuleView> {
        self.rules
            .iter()
            .map(|rule| {
                let forward = self.forwards.get(&rule.id);
                let runtime = forward.map(|f| f.stats.snapshot());
                RuleView {
                    rule: rule.clone(),
                    ssh_command: forward
                        .filter(|f| f.stats.snapshot().running)
                        .and_then(|f| ssh_command(rule, f.bound_addr)),
                    runtime,
                }
            })
            .collect()
    }
}

#[derive(Default)]
pub struct TunnelManager(Mutex<Inner>);

#[tauri::command]
pub async fn tunnel_list(state: State<'_, TunnelManager>) -> Result<Vec<RuleView>, String> {
    let mut inner = state.0.lock().await;
    inner.load()?;
    Ok(inner.views())
}

#[tauri::command]
pub async fn tunnel_save(
    mut rule: Rule,
    state: State<'_, TunnelManager>,
) -> Result<Vec<RuleView>, String> {
    rule.name = rule.name.trim().to_string();
    validate(&rule)?;
    let mut inner = state.0.lock().await;
    inner.load()?;
    if inner
        .forwards
        .get(&rule.id)
        .is_some_and(|f| f.stats.snapshot().running)
    {
        return Err("请先停止规则再编辑".into());
    }
    if inner.starting.contains_key(&rule.id) {
        return Err("规则正在启动，请先停止后再编辑".into());
    }
    let old_id = rule.id.clone();
    let mut rules = inner.rules.clone();
    if rule.id.is_empty() {
        if rules.len() >= 128 {
            return Err("最多保存 128 条规则".into());
        }
        rule.id = uuid::Uuid::new_v4().to_string();
        rules.push(rule);
    } else {
        let old = rules
            .iter_mut()
            .find(|r| r.id == rule.id)
            .ok_or("规则不存在")?;
        *old = rule;
    }
    Inner::persist(&rules)?;
    inner.forwards.remove(&old_id);
    inner.rules = rules;
    Ok(inner.views())
}

#[tauri::command]
pub async fn tunnel_delete(
    id: String,
    state: State<'_, TunnelManager>,
) -> Result<Vec<RuleView>, String> {
    let mut inner = state.0.lock().await;
    inner.load()?;
    if !inner.rules.iter().any(|r| r.id == id) {
        return Err("规则不存在".into());
    }
    let rules: Vec<_> = inner.rules.iter().filter(|r| r.id != id).cloned().collect();
    Inner::persist(&rules)?;
    if let Some((_, pending)) = inner.starting.remove(&id) {
        pending.cancel();
    }
    if let Some(mut forward) = inner.forwards.remove(&id) {
        forward.stop().await;
    }
    inner.rules = rules;
    Ok(inner.views())
}

#[tauri::command]
pub async fn tunnel_stop(
    id: String,
    state: State<'_, TunnelManager>,
) -> Result<Vec<RuleView>, String> {
    let mut inner = state.0.lock().await;
    inner.load()?;
    if let Some((_, pending)) = inner.starting.remove(&id) {
        pending.cancel();
    }
    if let Some(forward) = inner.forwards.get_mut(&id) {
        forward.stop().await;
    }
    Ok(inner.views())
}

#[tauri::command]
pub async fn tunnel_start(
    id: String,
    state: State<'_, TunnelManager>,
    connections: State<'_, ConnManager>,
) -> Result<Vec<RuleView>, String> {
    let (rule, nonce, cancel) = {
        let mut inner = state.0.lock().await;
        inner.load()?;
        if inner
            .forwards
            .get(&id)
            .is_some_and(|f| f.stats.snapshot().running)
        {
            return Ok(inner.views());
        }
        if inner.starting.contains_key(&id) {
            return Err("规则正在启动".into());
        }
        let rule = inner
            .rules
            .iter()
            .find(|r| r.id == id)
            .cloned()
            .ok_or("规则不存在")?;
        validate(&rule)?;
        let nonce = uuid::Uuid::new_v4().to_string();
        let cancel = CancellationToken::new();
        inner
            .starting
            .insert(id.clone(), (nonce.clone(), cancel.clone()));
        (rule, nonce, cancel)
    };
    // Do not hold the rules lock across a network RPC: list/stop/delete and
    // unrelated rules must remain responsive while an old peer times out.
    let result = tokio::select! {
        biased;
        _ = cancel.cancelled() => Err("规则启动已取消".into()),
        result = start_forward(&rule, &connections) => result,
    };
    let mut inner = state.0.lock().await;
    if inner
        .starting
        .get(&id)
        .is_some_and(|(current, _)| *current == nonce)
    {
        inner.starting.remove(&id);
    }
    match result {
        Ok(mut forward) => {
            if cancel.is_cancelled() || !inner.rules.iter().any(|r| r.id == id) {
                forward.stop().await;
                return Err("规则启动已取消".into());
            }
            if let Some(mut old) = inner.forwards.remove(&id) {
                old.stop().await;
            }
            inner.forwards.insert(id, forward);
            Ok(inner.views())
        }
        Err(e) => Err(e),
    }
}

async fn start_forward(rule: &Rule, connections: &ConnManager) -> Result<Forward, String> {
    let device = connections
        .get_device(&rule.device_id)
        .ok_or("请先连接该设备（无需打开远程桌面）")?;
    let reply = device
        .rpc(envelope::Msg::TunnelStatus(TunnelStatus::default()))
        .await
        .map_err(|e| format!("无法协商隧道，请确认两端均已升级并保持连接：{e:#}"))?;
    let status = match reply.msg {
        Some(envelope::Msg::TunnelStatus(status)) if status.version == 1 => status,
        Some(envelope::Msg::Error(e)) => {
            return Err(format!("对端不支持隧道或拒绝访问：{}", e.message));
        }
        _ => return Err("对端未提供 RDT1 隧道能力，请升级被控端".into()),
    };
    if !status.enabled {
        return Err("被控端已暂停共享或关闭隧道功能".into());
    }
    let policy = rd_tunnel::Policy {
        enabled: status.enabled,
        allowed_ips: status
            .allowed_ips
            .iter()
            .filter_map(|ip| ip.parse().ok())
            .collect(),
    };
    if !policy.allows(rule.target) {
        return Err("目标 IP 未获被控端允许；默认只允许 127.0.0.1 / ::1，其他 IP 需配置 [tunnel].allowed_ips".into());
    }
    let forward = rd_tunnel::start(
        device.tunnel_connection().raw_conn(),
        rule.listen_addr,
        Request {
            protocol: rule.protocol,
            target: rule.target,
        },
    )
    .await
    .map_err(|e| format!("启动端口映射失败：{e:#}"))?;
    Ok(forward)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rule() -> Rule {
        Rule {
            id: "r1".into(),
            name: "SSH".into(),
            device_id: "device-1".into(),
            protocol: Protocol::Tcp,
            listen_addr: "127.0.0.1:2222".parse().unwrap(),
            target: "127.0.0.1:22".parse().unwrap(),
            ssh_user: "alice".into(),
        }
    }
    #[test]
    fn rejects_public_listeners_and_ssh_argument_injection() {
        let mut r = rule();
        r.listen_addr = "0.0.0.0:2222".parse().unwrap();
        assert!(validate(&r).is_err());
        r = rule();
        r.ssh_user = "alice -oProxyCommand=evil".into();
        assert!(validate(&r).is_err());
        r = rule();
        r.ssh_user = "-admin".into();
        assert!(validate(&r).is_err());
    }
    #[test]
    fn ssh_host_key_identity_tracks_remote_device_and_target() {
        let r = rule();
        let command = ssh_command(&r, r.listen_addr).unwrap();
        assert_eq!(
            command,
            "ssh -o HostKeyAlias=rd-device-1-127.0.0.1-22 -p 2222 alice@127.0.0.1"
        );
        let saved: Rule = serde_json::from_str(&serde_json::to_string(&r).unwrap()).unwrap();
        assert_eq!(saved.target, r.target);
    }

    #[test]
    fn persisted_rules_replace_atomically_and_reload_stopped() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = rule();
        Inner::persist_at(&[r.clone()], dir.path()).unwrap();
        r.target = "127.0.0.1:22222".parse().unwrap();
        Inner::persist_at(&[r.clone()], dir.path()).unwrap();
        let mut inner = Inner::default();
        inner.load_from(dir.path()).unwrap();
        assert_eq!(inner.rules.len(), 1);
        assert_eq!(inner.rules[0].target, r.target);
        assert!(inner.forwards.is_empty());
        assert!(inner.starting.is_empty());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}

//! Switchboard v0.2 无打扰影子模式（T7.3：`RD_PLAN_SHADOW=1`）与预设 Plan 加载器。
//!
//! 严格遵守 `06-remoteG集成与回退.md` §4：
//! - 仅在环境变量 `RD_PLAN_SHADOW=1`（或 `true`）开启时触发；
//! - 主连接 100% 走原有 `waystation_auto_connect`，绝不发起第二次远控 `Auth/SessionStart` 握手，
//!   避免被控端弹出第二次「连接确认框」或踢掉当前画面；
//! - 后台按 `presets/auto.toml` 的赛马波次与路径映射，对候选执行纯只读连通性探针，
//!   并将对比结果以 JSONL 追加写入 `<appDataDir>/logs/plan-shadow.jsonl`。

use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use rd_transport::sb::core::plan::Plan;
use serde::Serialize;

use super::waystation::{probe_endpoint_real, WaystationPublishedEndpoint};

pub const AUTO_PRESET_TOML: &str = include_str!("../../../../../presets/auto.toml");
pub const LAN_ONLY_PRESET_TOML: &str = include_str!("../../../../../presets/lan-only.toml");
pub const RELAY_ONLY_PRESET_TOML: &str = include_str!("../../../../../presets/relay-only.toml");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShadowMode {
    /// 只做无副作用的候选排序与轻量 RTT 探针，绝不发送远控 SessionStart。
    ProbeOnly,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShadowLegacyRecord {
    pub won_scheme: String,
    pub connect_ms: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShadowPlanRecord {
    pub plan_name: String,
    pub won_path: Option<String>,
    pub connect_ms: f64,
    pub probe_rtt_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlanShadowEntry {
    pub ts_utc: String,
    pub peer_hint: String,
    pub legacy: ShadowLegacyRecord,
    pub plan_v02: ShadowPlanRecord,
    #[serde(rename = "match")]
    pub matched: bool,
    pub diff_reason: Option<String>,
}

/// 检查是否开启 `RD_LEGACY_CONNECT=1` 环境变量回退，或高级模式 UI 回退开关（T7.4 双重回退）。
pub fn is_legacy_connect_active() -> bool {
    let env_forced = std::env::var("RD_LEGACY_CONNECT")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false);
    env_forced || super::preferences::read_legacy_connect_flag()
}

/// 当前生效的连接调度参数（默认由 Switchboard v0.2 `presets/auto.toml` 驱动，回退开关开启时走 Legacy 常量）。
#[derive(Debug, Clone)]
pub struct ActivePlanSchedule {
    pub mode: &'static str,
    pub plan_name: String,
    pub stagger_wan_delay_ms: u64,
    pub upgrade_settle_ms: u64,
    pub upgrade_cooldown_secs: u64,
    pub min_rtt_gain_ms: f64,
}

impl ActivePlanSchedule {
    pub fn resolve() -> Self {
        if is_legacy_connect_active() {
            return Self {
                mode: "legacy",
                plan_name: "legacy-waystation".to_string(),
                stagger_wan_delay_ms: 250,
                upgrade_settle_ms: 1200,
                upgrade_cooldown_secs: 30,
                min_rtt_gain_ms: 15.0,
            };
        }
        match load_auto_preset() {
            Ok(plan) => {
                let stagger_wan_delay_ms = plan
                    .races
                    .iter()
                    .find(|r| r.name == "punch-and-relay")
                    .map(|r| r.stagger_ms)
                    .unwrap_or(250);
                let (upgrade_settle_ms, upgrade_cooldown_secs, min_rtt_gain_ms) = plan
                    .upgrade
                    .as_ref()
                    .map(|u| {
                        (
                            u.settle_ms,
                            (u.probe_interval_ms / 1000).max(1),
                            u.min_rtt_gain_ms as f64,
                        )
                    })
                    .unwrap_or((1200, 30, 15.0));
                Self {
                    mode: "plan-v02",
                    plan_name: plan.name,
                    stagger_wan_delay_ms,
                    upgrade_settle_ms,
                    upgrade_cooldown_secs,
                    min_rtt_gain_ms,
                }
            }
            Err(_) => Self {
                mode: "legacy-fallback",
                plan_name: "legacy-waystation".to_string(),
                stagger_wan_delay_ms: 250,
                upgrade_settle_ms: 1200,
                upgrade_cooldown_secs: 30,
                min_rtt_gain_ms: 15.0,
            },
        }
    }
}

/// 检查是否开启 `RD_PLAN_SHADOW=1` 无打扰影子模式。
pub fn is_shadow_enabled() -> bool {
    std::env::var("RD_PLAN_SHADOW")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false)
}

/// 加载并解析内置的 Switchboard v0.2 `presets/auto.toml` 预设。
pub fn load_auto_preset() -> anyhow::Result<Plan> {
    Plan::from_toml(AUTO_PRESET_TOML).map_err(|e| anyhow::anyhow!("{e}"))
}

/// 将 `waystation.rs` 的 endpoint scheme 映射到 `presets/auto.toml` 的 path 名称。
pub fn scheme_to_plan_path(scheme: &str) -> &'static str {
    match scheme.to_ascii_lowercase().as_str() {
        "lan" | "direct" => "lan",
        "ipv6" | "v6" => "ipv6",
        "easytier" => "easytier",
        "stun" | "p2p" | "punch" => "stun-punch",
        "relay_ws" | "ws" | "wss" => "relay-ws",
        "iroh" => "iroh",
        _ => "relay-udp",
    }
}

/// 计算一次影子探测对比条目。
pub fn build_shadow_entry(
    peer_hint: String,
    legacy_scheme: &str,
    legacy_connect_ms: f64,
    plan_name: String,
    plan_won_path: Option<String>,
    plan_connect_ms: f64,
    probe_rtt_ms: Option<f64>,
) -> PlanShadowEntry {
    let expected_path = scheme_to_plan_path(legacy_scheme);
    let matched = plan_won_path.as_deref() == Some(expected_path);
    let diff_reason = if matched {
        None
    } else {
        Some(format!(
            "legacy scheme `{legacy_scheme}` (maps to `{expected_path}`) vs plan_v02 `{}`",
            plan_won_path.as_deref().unwrap_or("none")
        ))
    };
    PlanShadowEntry {
        ts_utc: unix_iso8601_now(),
        peer_hint,
        legacy: ShadowLegacyRecord {
            won_scheme: legacy_scheme.to_string(),
            connect_ms: (legacy_connect_ms * 10.0).round() / 10.0,
        },
        plan_v02: ShadowPlanRecord {
            plan_name,
            won_path: plan_won_path,
            connect_ms: (plan_connect_ms * 10.0).round() / 10.0,
            probe_rtt_ms: probe_rtt_ms.map(|v| (v * 10.0).round() / 10.0),
        },
        matched,
        diff_reason,
    }
}

/// 将影子对比记录追加写入 `<log_dir>/plan-shadow.jsonl`。
pub fn append_shadow_jsonl(log_dir: &Path, entry: &PlanShadowEntry) -> anyhow::Result<PathBuf> {
    std::fs::create_dir_all(log_dir)?;
    let path = log_dir.join("plan-shadow.jsonl");
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)?;
    let line = serde_json::to_string(entry)?;
    writeln!(file, "{line}")?;
    Ok(path)
}

/// 从只读探针结果中选出 Plan v0.2 胜出路径：
/// - 优先选择 `tier == 1`（直连 / 在线中继）中 RTT 最低者；
/// - 若无 `tier == 1` 可达，则回退至 `tier == 2`（`p2p` / `iroh` 等免探针整栈候选，优先 `stun-punch` 再 `iroh`），
///   避免对端仅上报 `iroh` 时影子日志误记为 `won_path: null`（T9.6 实测发现）。
pub fn select_shadow_winner(
    verdicts: impl IntoIterator<Item = (String, u8, Option<f64>)>,
) -> (Option<String>, Option<f64>) {
    let mut best_t1: Option<(String, f64)> = None;
    let mut best_t2: Option<(u8, String)> = None;

    for (scheme, tier, rtt_ms) in verdicts {
        let path_name = scheme_to_plan_path(&scheme).to_string();
        if tier == 1 {
            let rtt = rtt_ms.unwrap_or(9999.0);
            if best_t1.as_ref().map(|(_, cur)| rtt < *cur).unwrap_or(true) {
                best_t1 = Some((path_name, rtt));
            }
        } else if tier == 2 {
            let rank = match path_name.as_str() {
                "stun-punch" => 0,
                "iroh" => 1,
                _ => 2,
            };
            if best_t2.as_ref().map(|(cur, _)| rank < *cur).unwrap_or(true) {
                best_t2 = Some((rank, path_name));
            }
        }
    }

    if let Some((p, r)) = best_t1 {
        (Some(p), Some(r))
    } else if let Some((_, p)) = best_t2 {
        (Some(p), None)
    } else {
        (None, None)
    }
}

/// 后台启动无打扰影子探测（仅 `ShadowMode::ProbeOnly`，绝不触发二次远控握手）。
pub fn spawn_shadow_probe(
    log_dir: PathBuf,
    peer_hint: String,
    legacy_scheme: String,
    legacy_connect_ms: f64,
    endpoints: Vec<WaystationPublishedEndpoint>,
    identity: Arc<rd_transport::Identity>,
    _mode: ShadowMode,
) {
    tokio::spawn(async move {
        let plan_name = match load_auto_preset() {
            Ok(p) => p.name,
            Err(e) => {
                tracing::warn!(error = %e, "[PLAN_SHADOW] 加载 presets/auto.toml 失败");
                return;
            }
        };

        let started = Instant::now();
        let mut join_set = tokio::task::JoinSet::new();
        for ep in endpoints {
            let id_clone = Arc::clone(&identity);
            join_set.spawn(async move {
                let verdict = probe_endpoint_real(ep.clone(), id_clone).await;
                (ep.scheme, verdict.tier, verdict.rtt_ms)
            });
        }

        let mut verdicts = Vec::new();
        while let Some(Ok(item)) = join_set.join_next().await {
            verdicts.push(item);
        }

        let plan_connect_ms = started.elapsed().as_secs_f64() * 1000.0;
        let (won_path, probe_rtt_ms) = select_shadow_winner(verdicts);

        let entry = build_shadow_entry(
            peer_hint,
            &legacy_scheme,
            legacy_connect_ms,
            plan_name,
            won_path,
            plan_connect_ms,
            probe_rtt_ms,
        );
        if let Err(e) = append_shadow_jsonl(&log_dir, &entry) {
            tracing::warn!(error = %e, "[PLAN_SHADOW] 写入 plan-shadow.jsonl 失败");
        } else {
            tracing::info!(
                matched = entry.matched,
                legacy = %entry.legacy.won_scheme,
                plan_v02 = ?entry.plan_v02.won_path,
                "[PLAN_SHADOW] 已记录影子对比条目"
            );
        }
    });
}

fn unix_iso8601_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("unix:{secs}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_embedded_presets_parse_with_sb_core() {
        let auto = Plan::from_toml(AUTO_PRESET_TOML).expect("auto.toml");
        assert_eq!(auto.name, "remoteg-auto");
        assert_eq!(auto.races.len(), 3);
        assert_eq!(auto.paths.len(), 8);
        let lan_ws = auto
            .paths
            .iter()
            .find(|p| p.name == "lan-waystation")
            .expect("lan-waystation path");
        assert!(lan_ws.budget_ms >= Some(3000));

        let lan = Plan::from_toml(LAN_ONLY_PRESET_TOML).expect("lan-only.toml");
        assert_eq!(lan.name, "remoteg-lan-only");

        let relay = Plan::from_toml(RELAY_ONLY_PRESET_TOML).expect("relay-only.toml");
        assert_eq!(relay.name, "remoteg-relay-only");
    }

    #[test]
    fn shadow_entry_matching_and_jsonl_append() {
        let dir = tempfile::tempdir().unwrap();
        let ok_entry = build_shadow_entry(
            "office-win".into(),
            "lan",
            12.34,
            "remoteg-auto".into(),
            Some("lan".into()),
            14.2,
            Some(1.8),
        );
        assert!(ok_entry.matched);
        assert!(ok_entry.diff_reason.is_none());

        let diff_entry = build_shadow_entry(
            "office-win".into(),
            "relay",
            420.0,
            "remoteg-auto".into(),
            Some("lan".into()),
            15.0,
            Some(2.1),
        );
        assert!(!diff_entry.matched);
        assert!(diff_entry.diff_reason.is_some());

        let p = append_shadow_jsonl(dir.path(), &ok_entry).unwrap();
        let _ = append_shadow_jsonl(dir.path(), &diff_entry).unwrap();
        let content = std::fs::read_to_string(&p).unwrap();
        let lines: Vec<&str> = content.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].contains("\"match\":true"));
        assert!(lines[1].contains("\"match\":false"));
    }

    #[test]
    fn active_plan_schedule_loads_presets_auto_by_default() {
        let sched = ActivePlanSchedule::resolve();
        assert_eq!(sched.stagger_wan_delay_ms, 250);
        assert_eq!(sched.upgrade_settle_ms, 1200);
        assert_eq!(sched.upgrade_cooldown_secs, 30);
        assert!((sched.min_rtt_gain_ms - 15.0).abs() < f64::EPSILON);
    }

    #[test]
    fn shadow_winner_falls_back_to_tier2_iroh_when_no_tier1_reachable() {
        let (won, rtt) = select_shadow_winner(vec![
            ("lan".to_string(), 3, None),
            ("iroh".to_string(), 2, None),
        ]);
        assert_eq!(won.as_deref(), Some("iroh"));
        assert_eq!(rtt, None);

        let (won_t1, rtt_t1) = select_shadow_winner(vec![
            ("lan".to_string(), 3, None),
            ("iroh".to_string(), 2, None),
            ("relay".to_string(), 1, Some(174.7)),
        ]);
        assert_eq!(won_t1.as_deref(), Some("relay-udp"));
        assert_eq!(rtt_t1, Some(174.7));
    }
}

//! 被控端窗口未读角标（Badge）与提醒消息推送任务。
//!
//! 周期性轮询可见顶层窗口标题，提取如 `(3)` / `[12]` / `(99+)` 的未读计数：
//! - 首次快照仅建基线，避免一连接就误发一堆历史提醒；
//! - 后续当应用未读徽章文本变化（或归零清空）时推送 `BadgeUpdate`；
//! - 当解析出的数字未读数较上次增大时额外推送一条 `NotificationEvent`。

use std::collections::HashMap;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rd_proto::v0::{envelope, BadgeUpdate, NotificationEvent};
use tokio_util::sync::CancellationToken;

#[cfg(not(windows))]
use rd_mac::badge_monitor::extract_unread_badge;

#[cfg(windows)]
fn extract_unread_badge(title: &str) -> Option<String> {
    fn valid_token(inner: &str) -> Option<String> {
        let s = inner.trim();
        if s.is_empty() || s.len() > 4 {
            return None;
        }
        let has_plus = s.ends_with('+');
        let digits = if has_plus { &s[..s.len() - 1] } else { s };
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let val: u32 = digits.parse().ok()?;
        if val == 0 || (!has_plus && val >= 1900) {
            return None;
        }
        Some(s.to_string())
    }

    let trimmed = title.trim();
    if trimmed.is_empty() {
        return None;
    }
    let pairs = [('(', ')'), ('[', ']'), ('（', '）'), ('【', '】')];
    if let Some(first) = trimmed.chars().next() {
        if let Some(&(_, close)) = pairs.iter().find(|&&(o, _)| o == first) {
            let rest = &trimmed[first.len_utf8()..];
            if let Some(end) = rest.find(close) {
                if let Some(b) = valid_token(&rest[..end]) {
                    return Some(b);
                }
            }
        }
    }
    let last = trimmed.chars().last()?;
    let open = pairs.iter().find(|&&(_, c)| c == last)?.0;
    let prefix = &trimmed[..trimmed.len() - last.len_utf8()];
    let start = prefix.rfind(open)?;
    valid_token(&prefix[start + open.len_utf8()..])
}

/// 用于角标对比的最小窗口快照。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowBadgeSample {
    pub app_id: String,
    pub title: String,
}

/// 计算窗口快照增量所需的徽章差异追踪器（纯状态机，便于跨平台单元测试）。
#[derive(Debug, Default)]
pub struct BadgeDiffTracker {
    initialized: bool,
    badges: HashMap<String, String>,
}

/// 单次扫描产生的远程事件。
#[derive(Debug, Default, PartialEq, Eq)]
pub struct BadgeDiffOutput {
    pub badge_updates: Vec<BadgeUpdate>,
    pub notifications: Vec<NotificationEvent>,
}

impl BadgeDiffTracker {
    /// 创建未建基线的追踪器；首次 `update()` 只记录基线而不触发弹窗通知。
    pub fn new() -> Self {
        Self::default()
    }

    /// 喂入最新一批顶层窗口快照，输出相比上次发生变化的徽章与增量通知。
    pub fn update(&mut self, windows: &[WindowBadgeSample], now_ms: u64) -> BadgeDiffOutput {
        let mut current: HashMap<String, (String, String)> = HashMap::new();
        for w in windows {
            let app_id = w.app_id.trim();
            if app_id.is_empty() {
                continue;
            }
            if let Some(badge) = extract_unread_badge(&w.title) {
                let replace = match current.get(app_id) {
                    None => true,
                    Some((prev_badge, _)) => parse_badge_num(&badge) > parse_badge_num(prev_badge),
                };
                if replace {
                    current.insert(app_id.to_string(), (badge, w.title.clone()));
                }
            }
        }

        let mut out = BadgeDiffOutput::default();
        if !self.initialized {
            self.initialized = true;
            for (app_id, (badge, _)) in current {
                if !badge.is_empty() {
                    out.badge_updates.push(BadgeUpdate {
                        app_id: app_id.clone(),
                        badge_text: badge.clone(),
                    });
                    self.badges.insert(app_id, badge);
                }
            }
            return out;
        }

        // 已消失或未读归零的应用：发送空 badge_text 清除前端角标
        let cleared: Vec<String> = self
            .badges
            .keys()
            .filter(|app_id| !current.contains_key(app_id.as_str()))
            .cloned()
            .collect();
        for app_id in cleared {
            self.badges.remove(&app_id);
            out.badge_updates.push(BadgeUpdate {
                app_id,
                badge_text: String::new(),
            });
        }

        // 新增或角标变化的条目
        for (app_id, (badge, title)) in current {
            let prev_badge = self.badges.get(&app_id).cloned().unwrap_or_default();
            if badge != prev_badge {
                let prev_num = parse_badge_num(&prev_badge);
                let next_num = parse_badge_num(&badge);
                self.badges.insert(app_id.clone(), badge.clone());
                out.badge_updates.push(BadgeUpdate {
                    app_id: app_id.clone(),
                    badge_text: badge.clone(),
                });
                if next_num > prev_num {
                    out.notifications.push(NotificationEvent {
                        app_id: app_id.clone(),
                        title: app_id,
                        subtitle: format!("未读消息 {badge}"),
                        body: title,
                        timestamp_ms: now_ms,
                    });
                }
            }
        }

        out
    }
}

fn parse_badge_num(badge: &str) -> u32 {
    if badge.is_empty() {
        return 0;
    }
    let digits = badge.trim_end_matches('+');
    digits.parse::<u32>().unwrap_or(0)
}

fn sample_visible_windows() -> Vec<WindowBadgeSample> {
    #[cfg(windows)]
    {
        match rd_window_win::list_windows() {
            Ok(list) => list
                .into_iter()
                .filter(|w| !w.title.trim().is_empty())
                .map(|w| WindowBadgeSample {
                    app_id: normalize_app_id(&w.process),
                    title: w.title,
                })
                .collect(),
            Err(_) => Vec::new(),
        }
    }
    #[cfg(not(windows))]
    {
        match rd_mac::window::list_windows() {
            Ok(list) => list
                .into_iter()
                .filter(|w| !w.title.trim().is_empty())
                .map(|w| WindowBadgeSample {
                    app_id: normalize_app_id(&w.process),
                    title: w.title,
                })
                .collect(),
            Err(_) => Vec::new(),
        }
    }
}

fn normalize_app_id(process: &str) -> String {
    let trimmed = process.trim();
    if trimmed.is_empty() {
        return "app".to_string();
    }
    trimmed
        .strip_suffix(".exe")
        .or_else(|| trimmed.strip_suffix(".EXE"))
        .unwrap_or(trimmed)
        .to_string()
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 在会话生命周期内每 2 秒后台检查一次顶层窗口未读角标，变化时推送给控制端。
pub fn spawn(ctx: &std::sync::Arc<crate::session::SessionCtx>, cancel: CancellationToken) {
    let ctx = std::sync::Arc::clone(ctx);
    tokio::spawn(async move {
        let mut tracker = BadgeDiffTracker::new();
        let mut ticker = tokio::time::interval(Duration::from_secs(2));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            tokio::select! {
                _ = cancel.cancelled() => break,
                _ = ticker.tick() => {}
            }

            let samples = match tokio::task::spawn_blocking(sample_visible_windows).await {
                Ok(list) => list,
                Err(_) => continue,
            };
            let diff = tracker.update(&samples, now_unix_ms());

            for badge in diff.badge_updates {
                if ctx
                    .send(envelope::Msg::BadgeUpdate(badge), 0)
                    .await
                    .is_err()
                {
                    return;
                }
            }
            for note in diff.notifications {
                if ctx
                    .send(envelope::Msg::Notification(note), 0)
                    .await
                    .is_err()
                {
                    return;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emits_initial_badges_without_notifications_then_tracks_increases_and_clear() {
        let mut tracker = BadgeDiffTracker::new();

        // 首次快照只同步角标，不弹历史通知
        let first = tracker.update(
            &[WindowBadgeSample {
                app_id: "WeChat".to_string(),
                title: "(2) 微信".to_string(),
            }],
            1000,
        );
        assert_eq!(first.badge_updates.len(), 1);
        assert_eq!(first.badge_updates[0].badge_text, "2");
        assert!(first.notifications.is_empty());

        // 数字无变化不重复推送
        let same = tracker.update(
            &[WindowBadgeSample {
                app_id: "WeChat".to_string(),
                title: "(2) 微信".to_string(),
            }],
            2000,
        );
        assert!(same.badge_updates.is_empty());
        assert!(same.notifications.is_empty());

        // 未读数上升同时发 BadgeUpdate 与 NotificationEvent
        let inc = tracker.update(
            &[WindowBadgeSample {
                app_id: "WeChat".to_string(),
                title: "(5) 微信".to_string(),
            }],
            3000,
        );
        assert_eq!(inc.badge_updates.len(), 1);
        assert_eq!(inc.badge_updates[0].badge_text, "5");
        assert_eq!(inc.notifications.len(), 1);
        assert_eq!(inc.notifications[0].app_id, "WeChat");
        assert_eq!(inc.notifications[0].timestamp_ms, 3000);

        // 未读清零时发空 badge_text，不弹通知
        let cleared = tracker.update(
            &[WindowBadgeSample {
                app_id: "WeChat".to_string(),
                title: "微信".to_string(),
            }],
            4000,
        );
        assert_eq!(cleared.badge_updates.len(), 1);
        assert_eq!(cleared.badge_updates[0].badge_text, "");
        assert!(cleared.notifications.is_empty());
    }
}

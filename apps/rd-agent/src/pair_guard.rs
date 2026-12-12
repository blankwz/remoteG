//! 直连 SPAKE2 配对防暴力破解限流器。
//!
//! 防止未受信任控制端通过 P2P / 局域网反复发起 `PairRequest` 枚举配对码：
//! 同一对端指纹在 5 分钟滑窗内累计失败 5 次即锁定 5 分钟，并限制缓存键上限
//! （`MAX_ENTRIES = 1024`）避免海量伪造指纹造成内存增长。

use std::collections::{HashMap, VecDeque};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const FAILURE_WINDOW: Duration = Duration::from_secs(5 * 60);
const LOCKOUT_DURATION: Duration = Duration::from_secs(5 * 60);
const MAX_FAILURES: usize = 5;
const MAX_ENTRIES: usize = 1024;

#[derive(Debug, Clone, Default)]
struct PeerAttemptState {
    failures: VecDeque<Instant>,
    locked_until: Option<Instant>,
}

/// 线程安全的配对失败计数与临时封禁器。
#[derive(Debug)]
pub struct PairingRateLimiter {
    window: Duration,
    lockout: Duration,
    max_failures: usize,
    max_entries: usize,
    entries: Mutex<HashMap<String, PeerAttemptState>>,
}

impl Default for PairingRateLimiter {
    fn default() -> Self {
        Self::new(FAILURE_WINDOW, LOCKOUT_DURATION, MAX_FAILURES, MAX_ENTRIES)
    }
}

impl PairingRateLimiter {
    /// 使用自定义窗口、锁定时长、最大失败次数与最大条目数创建限流器。
    pub fn new(
        window: Duration,
        lockout: Duration,
        max_failures: usize,
        max_entries: usize,
    ) -> Self {
        Self {
            window,
            lockout,
            max_failures: max_failures.max(1),
            max_entries: max_entries.max(1),
            entries: Mutex::new(HashMap::new()),
        }
    }

    /// 检查 `peer_key` 当前是否处于锁定状态；若锁定则返回剩余秒数（至少 1 秒）。
    pub fn check_blocked(&self, peer_key: &str) -> Result<(), u64> {
        self.check_blocked_at(peer_key, Instant::now())
    }

    /// 记录一次配对失败；若本次触发锁定则返回 `Some(锁定剩余秒数)`，否则 `None`。
    pub fn record_failure(&self, peer_key: &str) -> Option<u64> {
        self.record_failure_at(peer_key, Instant::now())
    }

    /// 配对成功后清除该对端的失败与锁定状态。
    pub fn record_success(&self, peer_key: &str) {
        let mut guard = self.entries.lock().expect("pair_guard 锁中毒");
        guard.remove(peer_key);
    }

    fn check_blocked_at(&self, peer_key: &str, now: Instant) -> Result<(), u64> {
        let mut guard = self.entries.lock().expect("pair_guard 锁中毒");
        self.prune_expired(&mut guard, now);
        let Some(state) = guard.get_mut(peer_key) else {
            return Ok(());
        };
        if let Some(until) = state.locked_until {
            if until > now {
                let secs = until.saturating_duration_since(now).as_secs().max(1);
                return Err(secs);
            }
            state.locked_until = None;
        }
        Ok(())
    }

    fn record_failure_at(&self, peer_key: &str, now: Instant) -> Option<u64> {
        let mut guard = self.entries.lock().expect("pair_guard 锁中毒");
        self.prune_expired(&mut guard, now);

        if !guard.contains_key(peer_key) && guard.len() >= self.max_entries {
            if let Some(evict_key) = Self::oldest_key(&guard) {
                guard.remove(&evict_key);
            }
        }

        let state = guard.entry(peer_key.to_string()).or_default();
        if let Some(until) = state.locked_until {
            if until > now {
                return Some(until.saturating_duration_since(now).as_secs().max(1));
            }
            state.locked_until = None;
        }

        while let Some(&front) = state.failures.front() {
            if now.saturating_duration_since(front) >= self.window {
                state.failures.pop_front();
            } else {
                break;
            }
        }
        state.failures.push_back(now);

        if state.failures.len() >= self.max_failures {
            let until = now + self.lockout;
            state.locked_until = Some(until);
            state.failures.clear();
            Some(self.lockout.as_secs().max(1))
        } else {
            None
        }
    }

    fn prune_expired(&self, map: &mut HashMap<String, PeerAttemptState>, now: Instant) {
        map.retain(|_, state| {
            if state.locked_until.is_some_and(|until| until > now) {
                return true;
            }
            while let Some(&front) = state.failures.front() {
                if now.saturating_duration_since(front) >= self.window {
                    state.failures.pop_front();
                } else {
                    break;
                }
            }
            !state.failures.is_empty()
        });
    }

    fn oldest_key(map: &HashMap<String, PeerAttemptState>) -> Option<String> {
        map.iter()
            .min_by_key(|(_, st)| st.failures.back().copied().or(st.locked_until))
            .map(|(k, _)| k.clone())
    }
}

/// 全局直连配对防暴破限流器。
pub fn global() -> &'static PairingRateLimiter {
    static LIMITER: OnceLock<PairingRateLimiter> = OnceLock::new();
    LIMITER.get_or_init(PairingRateLimiter::default)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locks_after_five_failures_and_clears_on_success() {
        let limiter = PairingRateLimiter::new(
            Duration::from_secs(300),
            Duration::from_secs(300),
            5,
            1024,
        );
        let t0 = Instant::now();
        assert_eq!(limiter.check_blocked_at("peer-a", t0), Ok(()));

        for i in 0..4 {
            assert_eq!(
                limiter.record_failure_at("peer-a", t0 + Duration::from_secs(i)),
                None
            );
            assert_eq!(
                limiter.check_blocked_at("peer-a", t0 + Duration::from_secs(i)),
                Ok(())
            );
        }

        // 第 5 次失败触发锁定
        assert_eq!(
            limiter.record_failure_at("peer-a", t0 + Duration::from_secs(4)),
            Some(300)
        );
        assert!(limiter
            .check_blocked_at("peer-a", t0 + Duration::from_secs(10))
            .is_err());

        // 超过锁定时间后解除
        assert_eq!(
            limiter.check_blocked_at("peer-a", t0 + Duration::from_secs(305)),
            Ok(())
        );

        // 另一个对端互不影响，成功配对后清除记录
        assert_eq!(limiter.record_failure_at("peer-b", t0), None);
        limiter.record_success("peer-b");
        assert_eq!(limiter.check_blocked_at("peer-b", t0), Ok(()));
    }

    #[test]
    fn bounds_tracked_peer_entries() {
        let limiter =
            PairingRateLimiter::new(Duration::from_secs(300), Duration::from_secs(300), 5, 3);
        let t0 = Instant::now();
        limiter.record_failure_at("p1", t0);
        limiter.record_failure_at("p2", t0 + Duration::from_secs(1));
        limiter.record_failure_at("p3", t0 + Duration::from_secs(2));
        limiter.record_failure_at("p4", t0 + Duration::from_secs(3));
        let guard = limiter.entries.lock().expect("lock");
        assert!(guard.len() <= 3);
    }
}

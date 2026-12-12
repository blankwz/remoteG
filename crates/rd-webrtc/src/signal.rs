//! WebRTC P2P 升级信令状态机（与 `proto/rd.proto` `WebRtcSignal` 严格对应）。
//!
//! 职责单一：只管理 `Idle -> Negotiating -> ConnectedP2p | FallbackRelay` 跃迁与握手应答，
//! 不耦合 `rd-agent` 或 `rd-transport` 主链路，保证旧版原生 QUIC 会话零影响。

use rd_proto::v0::web_rtc_signal::Kind;
use rd_proto::v0::WebRtcSignal;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpgradePhase {
    Idle,
    Negotiating,
    ConnectedP2p,
    FallbackRelay,
}

#[derive(Debug, Clone)]
pub struct SignalOutcome {
    pub phase: UpgradePhase,
    pub reply: Option<WebRtcSignal>,
}

/// 宿主机侧 WebRTC 升级状态机。
#[derive(Debug)]
pub struct WebRtcSignalState {
    phase: UpgradePhase,
    p2p_capable: bool,
    remote_ice_candidates: Vec<String>,
}

impl Default for WebRtcSignalState {
    fn default() -> Self {
        Self::new(false)
    }
}

impl WebRtcSignalState {
    pub fn new(p2p_capable: bool) -> Self {
        Self {
            phase: UpgradePhase::Idle,
            p2p_capable,
            remote_ice_candidates: Vec::new(),
        }
    }

    pub fn phase(&self) -> UpgradePhase {
        self.phase
    }

    pub fn remote_candidates(&self) -> &[String] {
        &self.remote_ice_candidates
    }

    /// 处理对端发来的 `WebRtcSignal` 并产出下一状态及可选应答。
    pub fn on_signal(&mut self, sig: WebRtcSignal) -> SignalOutcome {
        let kind = Kind::try_from(sig.kind).unwrap_or(Kind::FallbackRelay);
        match kind {
            Kind::Offer => {
                if !self.p2p_capable {
                    self.phase = UpgradePhase::FallbackRelay;
                    return SignalOutcome {
                        phase: self.phase,
                        reply: Some(WebRtcSignal {
                            kind: Kind::FallbackRelay as i32,
                            sdp_or_candidate: "host-webrtc-bridge-standby".to_string(),
                            mid: sig.mid,
                            mline_index: sig.mline_index,
                        }),
                    };
                }
                self.phase = UpgradePhase::Negotiating;
                SignalOutcome {
                    phase: self.phase,
                    reply: None,
                }
            }
            Kind::Answer => {
                if self.phase == UpgradePhase::Idle || self.phase == UpgradePhase::Negotiating {
                    self.phase = UpgradePhase::Negotiating;
                }
                SignalOutcome {
                    phase: self.phase,
                    reply: None,
                }
            }
            Kind::IceCandidate => {
                if !sig.sdp_or_candidate.is_empty() && self.remote_ice_candidates.len() < 64 {
                    self.remote_ice_candidates.push(sig.sdp_or_candidate);
                }
                SignalOutcome {
                    phase: self.phase,
                    reply: None,
                }
            }
            Kind::UpgradeReady => {
                self.phase = UpgradePhase::ConnectedP2p;
                SignalOutcome {
                    phase: self.phase,
                    reply: None,
                }
            }
            Kind::FallbackRelay => {
                self.phase = UpgradePhase::FallbackRelay;
                SignalOutcome {
                    phase: self.phase,
                    reply: None,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fallback_when_host_webrtc_dataplane_not_enabled() {
        let mut st = WebRtcSignalState::new(false);
        let out = st.on_signal(WebRtcSignal {
            kind: Kind::Offer as i32,
            sdp_or_candidate: "v=0...".to_string(),
            mid: "0".to_string(),
            mline_index: 0,
        });
        assert_eq!(out.phase, UpgradePhase::FallbackRelay);
        let reply = out.reply.expect("should reply FallbackRelay");
        assert_eq!(reply.kind, Kind::FallbackRelay as i32);
    }

    #[test]
    fn negotiates_and_transitions_to_p2p_when_capable() {
        let mut st = WebRtcSignalState::new(true);
        let o1 = st.on_signal(WebRtcSignal {
            kind: Kind::Offer as i32,
            sdp_or_candidate: "v=0...".to_string(),
            mid: "0".to_string(),
            mline_index: 0,
        });
        assert_eq!(o1.phase, UpgradePhase::Negotiating);
        assert!(o1.reply.is_none());

        st.on_signal(WebRtcSignal {
            kind: Kind::IceCandidate as i32,
            sdp_or_candidate: "candidate:1 1 UDP ...".to_string(),
            mid: "0".to_string(),
            mline_index: 0,
        });
        assert_eq!(st.remote_candidates().len(), 1);

        let o2 = st.on_signal(WebRtcSignal {
            kind: Kind::UpgradeReady as i32,
            ..Default::default()
        });
        assert_eq!(o2.phase, UpgradePhase::ConnectedP2p);
    }
}

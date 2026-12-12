//! rd-transport — QUIC（quinn）封装、自签证书、控制流/数据流帧分流。
//!
//! - [`identity`]：Ed25519 自签身份与 SHA-256 证书指纹（信任锚，05_api §1）；
//! - [`verify`]：TLS 层自定义验证器（接受任意自签证书，校验有效期与握手签名）；
//! - [`conn`]：`Server::bind` / [`connect`]，ALPN `rd/0`，控制流 + 数据流 + datagram；
//! - [`framing`]：控制流 `u32 LE + Envelope`；数据流帧头（05_api §3）。

pub mod conn;
pub mod direct;
pub mod framing;
pub mod identity;
pub mod netem;
pub mod relay;
pub mod relay_ws;
pub mod stun;
pub mod turn;
pub mod verify;

pub use conn::{
    client_config_for_test, connect, connect_socket, server_config_for_test,
    transport_config_for_test, Conn, ControlRx, ControlTx, DataRx, DataTx, Server, ALPN,
};
pub use direct::bind_udp_socket;
pub use framing::{DataFrame, StreamKind, TileHeader, VideoHeader};
pub use identity::{Fingerprint, Identity};
/// 直连候选上限（透传 rd-relay 协议常量，agent 采集端用）。
pub use rd_relay::MAX_CANDIDATES;
pub use relay::{
    bind_udp_bypassing_tun, bind_via_relay, bind_via_relay_ex, connect_via_punch_only,
    connect_via_relay, connect_via_relay_only, connect_via_relay_punch, parse_relay_addr,
    punch_enabled, punch_respond, ConnPath, RelayServer,
};
pub use relay_ws::{bind_via_relay_ep, connect_via_relay_ep, parse_relay_endpoint, RelayEndpoint};
pub use turn::{parse_turn_uri, probe_turn_allocate, TurnConfig, TurnProbeResult, TurnUdpSocket};

/// Switchboard v0.2 通用底座门面重导出（T7.1）：
/// 保留 `framing.rs` 零拷贝 4K@144Hz 音视频/瓦片快路径与全部既有 `rd-transport` API 不变，
/// 同时向 remoteG 上层暴露通用 `sb-*` 协议积木，供 T7.2–T7.6 平滑迁移使用。
pub mod sb {
    pub use sb_core as core;
    pub use sb_identity as identity;
    pub use sb_netem as netem;
    pub use sb_path_direct as path_direct;
    pub use sb_path_stun as path_stun;
    pub use sb_relay_turn as relay_turn;
    pub use sb_relay_udp as relay_udp;
    pub use sb_relay_ws as relay_ws;
    pub use sb_transport_quic as transport_quic;
}

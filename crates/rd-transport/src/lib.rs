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

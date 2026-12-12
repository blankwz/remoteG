//! T7.1 双向互操作与字节级兼容测试（06 §2.1 & §2.2）：
//! 1. 旧 `rd_transport::Server` (ALPN `rd/0`) ↔ 新 `sb_transport_quic::QuicTransport` (ALPN `rd/0`)
//! 2. 新 `sb_transport_quic::QuicTransport` (ALPN `rd/0`) ↔ 旧 `rd_transport::connect` (ALPN `rd/0`)

use std::sync::Arc;

use rd_transport::sb::core::identity::Identity as SbIdentity;
use rd_transport::sb::core::stages::{ChannelAcceptor, Transport};
use rd_transport::sb::core::telemetry::EventBus;
use rd_transport::sb::core::types::{Measured, PathHandle, PathKind};
use rd_transport::sb::identity::Ed25519Identity;
use rd_transport::sb::transport_quic::{QuicConfig, QuicTransport};

#[tokio::test]
async fn old_rd_server_accepts_new_sb_quic_client_with_rd0_alpn() {
    let srv_id = rd_transport::Identity::generate("rd-srv").unwrap();
    let expected_srv_fp = rd_transport::sb::core::identity::Fingerprint(srv_id.fingerprint().0);
    let server = rd_transport::Server::bind("127.0.0.1:0".parse().unwrap(), &srv_id).unwrap();
    let addr = server.local_addr();

    let srv_task = tokio::spawn(async move {
        let conn = server.accept().await.unwrap();
        let peer_fp = conn.peer_fingerprint();
        (conn, peer_fp)
    });

    let cli_id = Arc::new(Ed25519Identity::generate("sb-cli").unwrap());
    let cli_fp_bytes = cli_id.fingerprint().0;
    let qt = QuicTransport::new(QuicConfig {
        alpns: vec![b"rd/0".to_vec()],
        identity: Some(cli_id),
        require_trusted: false,
        ..Default::default()
    })
    .unwrap();

    let bus = Arc::new(EventBus::new());
    let ch = qt
        .establish(
            vec![PathHandle::to_addr(
                PathKind::Direct,
                "t7.1-compat",
                Measured::default(),
                addr,
            )],
            bus,
        )
        .await
        .unwrap();

    assert_eq!(ch.peer_fingerprint(), Some(expected_srv_fp));
    let (_rd_conn, rd_seen_fp) = srv_task.await.unwrap();
    assert_eq!(rd_seen_fp.0, cli_fp_bytes);
}

#[tokio::test]
async fn new_sb_quic_server_accepts_old_rd_client_with_rd0_alpn() {
    let srv_id = Arc::new(Ed25519Identity::generate("sb-srv").unwrap());
    let srv_fp_bytes = srv_id.fingerprint().0;
    let qt = QuicTransport::new(QuicConfig {
        alpns: vec![b"rd/0".to_vec()],
        local_bind: "127.0.0.1:0".parse().unwrap(),
        identity: Some(srv_id),
        require_trusted: false,
        ..Default::default()
    })
    .unwrap();

    let bus = Arc::new(EventBus::new());
    let mut acc = qt.listen_quic(Vec::new(), bus).await.unwrap();
    let addr = acc.local_addr();

    let srv_task = tokio::spawn(async move { acc.accept().await.unwrap() });

    let cli_id = rd_transport::Identity::generate("rd-cli").unwrap();
    let cli_fp_bytes = cli_id.fingerprint().0;
    let rd_conn = rd_transport::connect(addr, &cli_id, None).await.unwrap();
    assert_eq!(rd_conn.peer_fingerprint().0, srv_fp_bytes);

    let sb_ch = srv_task.await.unwrap();
    assert_eq!(sb_ch.peer_fingerprint().map(|f| f.0), Some(cli_fp_bytes));
}

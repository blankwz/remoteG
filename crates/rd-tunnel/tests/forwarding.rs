use std::net::SocketAddr;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Duration;

use anyhow::{Context, Result};
use rd_transport::{connect, Identity, Server};
use rd_tunnel::{serve_guarded, start, Policy, Protocol, Request};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio_util::sync::CancellationToken;

struct Harness {
    _server: Server,
    client: rd_transport::Conn,
    cancel: CancellationToken,
    allowed: Arc<AtomicBool>,
}
impl Drop for Harness {
    fn drop(&mut self) {
        self.cancel.cancel();
    }
}
async fn harness(policy: Policy) -> Result<Harness> {
    let identity = Identity::generate("tunnel-server")?;
    let server = Server::bind("127.0.0.1:0".parse()?, &identity)?;
    let client_identity = Identity::generate("tunnel-client")?;
    let (client, remote) = tokio::join!(
        connect(
            server.local_addr(),
            &client_identity,
            Some(identity.fingerprint())
        ),
        server.accept()
    );
    let client = client?;
    let remote = remote?;
    let cancel = CancellationToken::new();
    let allowed = Arc::new(AtomicBool::new(true));
    let (token, flag) = (cancel.clone(), allowed.clone());
    tokio::spawn(async move {
        serve_guarded(remote.raw_conn(), policy, token, || {
            flag.load(Ordering::SeqCst)
        })
        .await;
    });
    Ok(Harness {
        _server: server,
        client,
        cancel,
        allowed,
    })
}
async fn wait_until(mut condition: impl FnMut() -> bool) {
    tokio::time::timeout(Duration::from_secs(5), async {
        while !condition() {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
}
fn request(protocol: Protocol, target: SocketAddr) -> Request {
    Request { protocol, target }
}

#[tokio::test]
async fn tcp_concurrent_byte_exact_half_close_counters_and_stop() -> Result<()> {
    tokio::time::timeout(Duration::from_secs(20), async {
        let h = harness(Policy::default()).await?;
        let service = TcpListener::bind("127.0.0.1:0").await?;
        let target = service.local_addr()?;
        let server = tokio::spawn(async move {
            let mut clients = tokio::task::JoinSet::new();
            for _ in 0..4 {
                let (mut stream, _) = service.accept().await?;
                clients.spawn(async move {
                    let mut data = Vec::new();
                    stream.read_to_end(&mut data).await?;
                    data.reverse();
                    stream.write_all(&data).await?;
                    stream.shutdown().await?;
                    anyhow::Ok(())
                });
            }
            while let Some(result) = clients.join_next().await {
                result??;
            }
            anyhow::Ok(())
        });
        let mut forward = start(
            h.client.raw_conn(),
            "127.0.0.1:0".parse()?,
            request(Protocol::Tcp, target),
        )
        .await?;
        let bound = forward.bound_addr;
        let mut clients = tokio::task::JoinSet::new();
        for seed in 0..4u8 {
            clients.spawn(async move {
                let mut client = TcpStream::connect(bound).await?;
                let mut payload: Vec<_> =
                    (0..262_144).map(|n| (n as u8).wrapping_add(seed)).collect();
                client.write_all(&payload).await?;
                client.shutdown().await?;
                let mut response = Vec::new();
                client.read_to_end(&mut response).await?;
                payload.reverse();
                assert_eq!(response, payload);
                anyhow::Ok(())
            });
        }
        while let Some(result) = clients.join_next().await {
            result??;
        }
        server.await??;
        wait_until(|| forward.stats.snapshot().active_connections == 0).await;
        let stats = forward.stats.snapshot();
        assert_eq!(stats.total_connections, 4);
        assert_eq!(stats.sent_bytes, 4 * 262_144);
        assert_eq!(stats.received_bytes, 4 * 262_144);
        assert_eq!(stats.failures, 0);
        forward.stop().await;
        assert!(!forward.stats.snapshot().running);
        assert!(TcpStream::connect(bound).await.is_err());
        let _rebound = TcpListener::bind(bound).await?;
        Ok(())
    })
    .await?
}

#[tokio::test]
async fn udp_multiple_peers_preserve_empty_and_large_datagram_boundaries() -> Result<()> {
    tokio::time::timeout(Duration::from_secs(20), async {
        let h = harness(Policy::default()).await?;
        let service = UdpSocket::bind("127.0.0.1:0").await?;
        socket2::SockRef::from(&service).set_recv_buffer_size(4 * 1024 * 1024)?;
        let target = service.local_addr()?;
        let server = tokio::spawn(async move {
            let mut buf = vec![0; 65_507];
            for _ in 0..24 {
                let (n, peer) = service.recv_from(&mut buf).await?;
                service.send_to(&buf[..n], peer).await?;
            }
            anyhow::Ok(())
        });
        let mut forward = start(
            h.client.raw_conn(),
            "127.0.0.1:0".parse()?,
            request(Protocol::Udp, target),
        )
        .await?;
        let bound = forward.bound_addr;
        let mut clients = tokio::task::JoinSet::new();
        for peer in 0..3u8 {
            clients.spawn(async move {
                let socket = UdpSocket::bind("127.0.0.1:0").await?;
                socket.connect(bound).await?;
                for n in [0, 1, 200, 64_000, 3, 16_000, 0, 100] {
                    let data = vec![peer + 1; n];
                    socket.send(&data).await?;
                    let mut out = vec![0; 65_507];
                    let got = tokio::time::timeout(Duration::from_secs(3), socket.recv(&mut out))
                        .await
                        .with_context(|| format!("UDP peer={peer}, payload={n} timeout"))??;
                    assert_eq!(&out[..got], data);
                }
                anyhow::Ok(())
            });
        }
        while let Some(result) = clients.join_next().await {
            result??;
        }
        server.await??;
        let stats = forward.stats.snapshot();
        assert_eq!(stats.total_connections, 3);
        assert_eq!(stats.sent_bytes, 3 * 80_304);
        assert_eq!(stats.received_bytes, stats.sent_bytes);
        assert_eq!(stats.failures, 0);
        forward.stop().await;
        assert_eq!(forward.stats.snapshot().active_connections, 0);
        let _rebound = UdpSocket::bind(bound).await?;
        Ok(())
    })
    .await?
}

#[tokio::test]
async fn rejects_non_loopback_listener_and_reports_remote_policy_denial() -> Result<()> {
    let h = harness(Policy::default()).await?;
    let req = request(Protocol::Tcp, "192.0.2.1:80".parse()?);
    assert!(
        start(h.client.raw_conn(), "0.0.0.0:0".parse()?, req.clone())
            .await
            .is_err()
    );
    let mut forward = start(h.client.raw_conn(), "127.0.0.1:0".parse()?, req).await?;
    let _client = TcpStream::connect(forward.bound_addr).await?;
    wait_until(|| forward.stats.snapshot().failures > 0).await;
    assert!(forward
        .stats
        .snapshot()
        .last_error
        .unwrap()
        .contains("未允许"));
    forward.stop().await;
    Ok(())
}

#[tokio::test]
async fn disconnect_releases_listener_and_all_active_flows() -> Result<()> {
    let h = harness(Policy::default()).await?;
    let service = TcpListener::bind("127.0.0.1:0").await?;
    let mut forward = start(
        h.client.raw_conn(),
        "127.0.0.1:0".parse()?,
        request(Protocol::Tcp, service.local_addr()?),
    )
    .await?;
    let mut client = TcpStream::connect(forward.bound_addr).await?;
    client.write_all(b"pending").await?;
    let (_remote, _) = tokio::time::timeout(Duration::from_secs(5), service.accept()).await??;
    h.client.close(0, "disconnect test");
    wait_until(|| !forward.stats.snapshot().running).await;
    forward.stop().await;
    assert_eq!(forward.stats.snapshot().active_connections, 0);
    let _rebound = TcpListener::bind(forward.bound_addr).await?;
    Ok(())
}

#[tokio::test]
async fn pause_cancels_open_streams_and_resume_accepts_new_connections() -> Result<()> {
    tokio::time::timeout(Duration::from_secs(15), async {
        let h = harness(Policy::default()).await?;
        let service = TcpListener::bind("127.0.0.1:0").await?;
        let target = service.local_addr()?;
        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut stream, _) = service.accept().await?;
                tokio::spawn(async move {
                    let (mut r, mut w) = stream.split();
                    let _ = tokio::io::copy(&mut r, &mut w).await;
                });
            }
            anyhow::Ok(())
        });
        let mut forward = start(
            h.client.raw_conn(),
            "127.0.0.1:0".parse()?,
            request(Protocol::Tcp, target),
        )
        .await?;
        let mut client = TcpStream::connect(forward.bound_addr).await?;
        client.write_all(b"first").await?;
        let mut out = [0; 5];
        client.read_exact(&mut out).await?;
        assert_eq!(&out, b"first");
        h.allowed.store(false, Ordering::SeqCst);
        let result = client.read(&mut out).await;
        assert!(matches!(result, Ok(0) | Err(_)));
        h.allowed.store(true, Ordering::SeqCst);
        let mut client = TcpStream::connect(forward.bound_addr).await?;
        client.write_all(b"again").await?;
        client.read_exact(&mut out).await?;
        assert_eq!(&out, b"again");
        server.await??;
        forward.stop().await;
        Ok(())
    })
    .await?
}

#[test]
fn policy_is_explicit_for_non_loopback_and_ipv4_mapped_ipv6() {
    let mut policy = Policy::default();
    assert!(policy.allows("127.0.0.1:22".parse().unwrap()));
    assert!(policy.allows("[::1]:22".parse().unwrap()));
    assert!(policy.allows("[::ffff:127.0.0.1]:22".parse().unwrap()));
    assert!(!policy.allows("192.168.1.1:22".parse().unwrap()));
    policy.allowed_ips.push("192.168.1.1".parse().unwrap());
    assert!(policy.allows("192.168.1.1:22".parse().unwrap()));
    assert!(!policy.allows("0.0.0.0:22".parse().unwrap()));
    assert!(!policy.allows("127.0.0.1:0".parse().unwrap()));
    policy.enabled = false;
    assert!(!policy.allows("127.0.0.1:22".parse().unwrap()));
}

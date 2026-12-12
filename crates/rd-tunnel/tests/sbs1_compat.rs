//! T7.5 集成测试：同一 QUIC 连接上 `SBS1`（`forward/1` + `ssh/1`）与旧 `RDT1` 双栈分流并存，
//! 且 `Policy` 拦截对两种协议同样生效。

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;

#[tokio::test]
async fn sbs1_forward_and_ssh_coexist_with_legacy_rdt1_on_same_connection() {
    // 1. 启动本地 TCP echo 目标服务（模拟被控端 3000 / 22 端口）
    let echo_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let echo_addr = echo_listener.local_addr().unwrap();
    let echo_task = tokio::spawn(async move {
        while let Ok((mut sock, _)) = echo_listener.accept().await {
            tokio::spawn(async move {
                let mut buf = [0u8; 1024];
                while let Ok(n) = sock.read(&mut buf).await {
                    if n == 0 {
                        break;
                    }
                    if sock.write_all(&buf[..n]).await.is_err() {
                        break;
                    }
                }
            });
        }
    });

    // 2. 建立 rd-transport QUIC 连接并在被控端启动 rd_tunnel::serve
    let srv_id = rd_transport::Identity::generate("t75-srv").unwrap();
    let cli_id = rd_transport::Identity::generate("t75-cli").unwrap();
    let server = rd_transport::Server::bind("127.0.0.1:0".parse().unwrap(), &srv_id).unwrap();
    let srv_addr = server.local_addr();

    let policy = rd_tunnel::Policy::default();
    let cancel = CancellationToken::new();
    let cancel_srv = cancel.clone();

    let srv_task = tokio::spawn(async move {
        let conn = server.accept().await.unwrap();
        let raw = conn.raw_conn().clone();
        rd_tunnel::serve(raw, policy, cancel_srv).await;
    });

    let cli_conn = rd_transport::connect(srv_addr, &cli_id, None).await.unwrap();
    let raw_cli = cli_conn.raw_conn().clone();

    // 3. 验证 SBS1 `forward/1` 路由
    {
        let (mut tx, mut rx) = raw_cli.open_bi().await.unwrap();
        let meta = serde_json::to_vec(&rd_tunnel::Request {
            protocol: rd_tunnel::Protocol::Tcp,
            target: echo_addr,
        })
        .unwrap();
        let sid = b"forward/1";
        tx.write_all(rd_tunnel::SBS1_MAGIC).await.unwrap();
        tx.write_all(&(sid.len() as u16).to_be_bytes()).await.unwrap();
        tx.write_all(sid).await.unwrap();
        tx.write_all(&(meta.len() as u16).to_be_bytes()).await.unwrap();
        tx.write_all(&meta).await.unwrap();

        let mut status = [0u8; 1];
        rx.read_exact(&mut status).await.unwrap();
        assert_eq!(status[0], 0x00, "SBS1 forward/1 should return Ok");

        tx.write_all(b"sbs1-forward-ping").await.unwrap();
        let mut resp = [0u8; 17];
        rx.read_exact(&mut resp).await.unwrap();
        assert_eq!(&resp, b"sbs1-forward-ping");
        let _ = tx.finish();
    }

    // 4. 验证 SBS1 `ssh/1` 路由
    {
        let (mut tx, mut rx) = raw_cli.open_bi().await.unwrap();
        let meta = serde_json::json!({ "target": echo_addr.to_string() })
            .to_string()
            .into_bytes();
        let sid = b"ssh/1";
        tx.write_all(rd_tunnel::SBS1_MAGIC).await.unwrap();
        tx.write_all(&(sid.len() as u16).to_be_bytes()).await.unwrap();
        tx.write_all(sid).await.unwrap();
        tx.write_all(&(meta.len() as u16).to_be_bytes()).await.unwrap();
        tx.write_all(&meta).await.unwrap();

        let mut status = [0u8; 1];
        rx.read_exact(&mut status).await.unwrap();
        assert_eq!(status[0], 0x00, "SBS1 ssh/1 should return Ok");

        tx.write_all(b"SSH-2.0-Switchboard").await.unwrap();
        let mut resp = [0u8; 19];
        rx.read_exact(&mut resp).await.unwrap();
        assert_eq!(&resp, b"SSH-2.0-Switchboard");
        let _ = tx.finish();
    }

    // 5. 验证 SBS1 Policy 拒绝非白名单外部 IP
    {
        let (mut tx, mut rx) = raw_cli.open_bi().await.unwrap();
        let meta = serde_json::to_vec(&rd_tunnel::Request {
            protocol: rd_tunnel::Protocol::Tcp,
            target: "198.51.100.1:80".parse().unwrap(),
        })
        .unwrap();
        let sid = b"forward/1";
        tx.write_all(rd_tunnel::SBS1_MAGIC).await.unwrap();
        tx.write_all(&(sid.len() as u16).to_be_bytes()).await.unwrap();
        tx.write_all(sid).await.unwrap();
        tx.write_all(&(meta.len() as u16).to_be_bytes()).await.unwrap();
        tx.write_all(&meta).await.unwrap();

        let mut status = [0u8; 1];
        rx.read_exact(&mut status).await.unwrap();
        assert_eq!(status[0], 0x01, "disallowed target must return SBS1 error");
    }

    // 6. 验证旧 RDT1 端口转发同连接依然可用
    let mut fwd = rd_tunnel::start(
        raw_cli,
        "127.0.0.1:0".parse().unwrap(),
        rd_tunnel::Request {
            protocol: rd_tunnel::Protocol::Tcp,
            target: echo_addr,
        },
    )
    .await
    .unwrap();
    let mut local_tcp = tokio::net::TcpStream::connect(fwd.bound_addr).await.unwrap();
    local_tcp.write_all(b"legacy-rdt1-ok").await.unwrap();
    let mut rbuf = [0u8; 14];
    local_tcp.read_exact(&mut rbuf).await.unwrap();
    assert_eq!(&rbuf, b"legacy-rdt1-ok");

    fwd.stop().await;
    cancel.cancel();
    echo_task.abort();
    let _ = srv_task.await;
}

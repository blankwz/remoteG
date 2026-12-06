//! T-015 鉴权链路端到端测试(任务卡测试要求)。
//!
//! 启动真实 `rd-agent run` 子进程(debug 构建,`--test-pair-code` 注入固定码),
//! 用 rd-transport 直连:
//! 1. `untrusted_peer_gets_auth_error`:未信任连接发 `ListWindows` → `Error{code:1}`;
//! 2. `pairing_succeeds_and_survives_reconnect`:用 `ControllerPairing` 走完
//!    4 步配对 → 成功;断开重连后首条 `Hello` 直接得到 `HelloAck`;
//!    信任列表文件已落盘。
//!
//! 每个用例独立临时目录,互不污染用户 `%LOCALAPPDATA%\rd`。

use std::io::{BufRead, BufReader};
use std::net::SocketAddr;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use rd_proto::v0::{envelope, Envelope, Hello, ListWindows, PairRequest};
use rd_security::{ControllerPairing, PairStep};
use rd_transport::{connect, ControlRx, ControlTx, Identity};

/// 测试配对码(与子进程 `--test-pair-code` 一致;仅存在于本测试进程与子进程内存)。
const TEST_PAIR_CODE: &str = "123456";
/// 每次控制流收包的超时。
const RECV_TIMEOUT: Duration = Duration::from_secs(5);

// ---------------------------------------------------------------------------
// 子进程管理
// ---------------------------------------------------------------------------

struct AgentProc {
    child: Child,
}

impl Drop for AgentProc {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// 启动 `rd-agent run`(随机端口)并从 stdout 读取实际监听地址。
fn spawn_agent(dir: &std::path::Path) -> Result<(AgentProc, SocketAddr)> {
    let mut child = Command::new(env!("CARGO_BIN_EXE_rd-agent"))
        .args([
            "run",
            "--no-tray",
            "--listen",
            "127.0.0.1:0",
            "--print-port",
            "--config-dir",
        ])
        .arg(dir)
        .args(["--test-pair-code", TEST_PAIR_CODE])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .env("RUST_LOG", "debug")
        .env("RD_TEST_SILENT_NOTIFY", "1")
        .spawn()
        .context("启动 rd-agent 子进程失败")?;

    let stdout = child.stdout.take().context("未捕获 rd-agent stdout")?;
    let (tx, rx) = std::sync::mpsc::channel::<String>();
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        // stdout 现在带彩色日志行:逐行读直到机器可读的 RD_LISTEN= 前缀
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) => break, // EOF
                Ok(_) => {
                    let trimmed = line.trim_end();
                    if let Some(addr) = trimmed.strip_prefix("RD_LISTEN=") {
                        let _ = tx.send(addr.to_string());
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });
    let line = rx
        .recv_timeout(Duration::from_secs(30))
        .context("rd-agent 未在 30s 内打印监听地址(检查 stderr)")?;
    let addr: SocketAddr = line
        .parse()
        .with_context(|| format!("无法解析 rd-agent 打印的监听地址行: {line:?}"))?;
    Ok((AgentProc { child }, addr))
}

// ---------------------------------------------------------------------------
// 控制流辅助
// ---------------------------------------------------------------------------

fn hello_envelope() -> Envelope {
    Envelope {
        req_id: 1,
        msg: Some(envelope::Msg::Hello(Hello {
            supports_codec_switch: false,
            proto_ver: 0,
            device_name: "e2e-test-client".to_string(),
            decode_caps: Vec::new(),
            supports_444: false,
            media_fec: false,
        })),
    }
}

async fn send(tx: &mut ControlTx, env: &Envelope) -> Result<()> {
    tx.send(env).await
}

async fn recv(rx: &mut ControlRx) -> Result<Envelope> {
    let env = tokio::time::timeout(RECV_TIMEOUT, rx.recv())
        .await
        .context("等待响应超时")?
        .context("控制流已关闭")?
        .context("解码信封失败")?;
    Ok(env)
}

/// 收一条 `PairResult`。
async fn recv_pair_result(rx: &mut ControlRx) -> Result<rd_proto::v0::PairResult> {
    match recv(rx).await?.msg {
        Some(envelope::Msg::PairRes(res)) => Ok(res),
        Some(other) => bail!("期望 PairResult,实际 {other:?}"),
        None => bail!("收到空信封"),
    }
}

// ---------------------------------------------------------------------------
// 用例
// ---------------------------------------------------------------------------

/// 未信任连接:Hello 后发 ListWindows → 必须收到 Error{code:1}(11_security 验收)。
#[tokio::test(flavor = "multi_thread")]
async fn untrusted_peer_gets_auth_error() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let (_agent, addr) = spawn_agent(dir.path())?;

    let id = Identity::generate("e2e-untrusted")?;
    let conn = connect(addr, &id, None).await?;
    let (mut tx, mut rx) = conn.open_control().await?;
    send(&mut tx, &hello_envelope()).await?;
    // 未信任:不回 HelloAck,直接拒绝业务消息
    send(
        &mut tx,
        &Envelope {
            req_id: 2,
            msg: Some(envelope::Msg::ListWindows(ListWindows {})),
        },
    )
    .await?;

    let env = recv(&mut rx).await?;
    match env.msg {
        Some(envelope::Msg::Error(err)) => {
            assert_eq!(err.code, 1, "未鉴权错误码必须为 1,实际 {err:?}");
        }
        Some(other) => bail!("期望 Error{{code:1}},实际 {other:?}"),
        None => bail!("收到空信封"),
    }
    Ok(())
}

/// 4 步配对成功 → 信任列表落盘 → 断开重连直接 HelloAck(任务卡测试要求)。
#[tokio::test(flavor = "multi_thread")]
async fn pairing_succeeds_and_survives_reconnect() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let (_agent, addr) = spawn_agent(dir.path())?;

    let id = Identity::generate("e2e-pairing")?;

    // --- 第一次连接:配对 ---
    let conn = connect(addr, &id, None).await?;
    let agent_fp = conn.peer_fingerprint();
    let (mut tx, mut rx) = conn.open_control().await?;
    send(&mut tx, &hello_envelope()).await?;
    // Agent 对未信任连接的 Hello 回 Error{1}(05_api §1),消费后发起配对
    let rejected = recv(&mut rx).await?;
    assert!(
        matches!(rejected.msg, Some(envelope::Msg::Error(ref e)) if e.code == 1),
        "配对前期望 Error{{code:1}},实际 {rejected:?}"
    );

    let (mut pairing, first_msg) =
        ControllerPairing::start(TEST_PAIR_CODE, &id.fingerprint(), &agent_fp);
    send(
        &mut tx,
        &Envelope {
            req_id: 10,
            msg: Some(envelope::Msg::PairReq(PairRequest {
                spake2_msg: first_msg,
            })),
        },
    )
    .await?;

    // 第 2 轮:Agent 的 SPAKE2 消息(ok:true 承载)
    let res1 = recv_pair_result(&mut rx).await?;
    assert!(res1.ok, "第 2 轮应为成功: {:?}", res1.reason);
    let mac_c = match pairing.on_message(&res1.spake2_msg) {
        PairStep::Send(mac) => mac,
        other => bail!("控制端第 2 轮期望 Send(MAC_c),实际 {other:?}"),
    };

    // 第 3→4 轮:发 MAC_c;Agent 校验通过后回 MAC_a(此刻 Agent 侧配对已成立)
    send(
        &mut tx,
        &Envelope {
            req_id: 11,
            msg: Some(envelope::Msg::PairReq(PairRequest { spake2_msg: mac_c })),
        },
    )
    .await?;
    let res2 = recv_pair_result(&mut rx).await?;
    assert!(res2.ok, "第 4 轮应为成功: {:?}", res2.reason);
    assert!(
        !res2.spake2_msg.is_empty(),
        "第 4 轮必须携带 Agent 的 MAC_a"
    );
    assert_eq!(
        pairing.on_message(&res2.spake2_msg),
        PairStep::Done,
        "控制端校验 MAC_a 必须完成配对"
    );
    conn.close(0, "paired");
    drop(conn);
    drop(tx);
    drop(rx);

    // Agent 在发出 MAC_a 之后落盘信任列表;进程间无同步点,留一个短暂窗口
    // (真实场景中该时间远小于跨机 RTT,重连前信任必然已就绪)
    tokio::time::sleep(Duration::from_millis(300)).await;

    // 信任列表已落盘(存的是被信任的控制端指纹)
    let trust_file = dir.path().join("trusted.json");
    assert!(trust_file.exists(), "配对成功后信任列表必须落盘");
    let raw = std::fs::read_to_string(&trust_file)?;
    assert!(
        raw.contains(&id.fingerprint().hex()),
        "信任列表必须包含控制端(客户端)指纹"
    );

    // --- 重连:直接 HelloAck(不再需要配对)---
    let conn2 = connect(addr, &id, Some(agent_fp)).await?;
    let (mut tx2, mut rx2) = conn2.open_control().await?;
    send(&mut tx2, &hello_envelope()).await?;
    let ack = tokio::time::timeout(RECV_TIMEOUT, rx2.recv())
        .await
        .context("等待 HelloAck 超时")?
        .context("控制流已关闭")?
        .context("解码信封失败")?;
    match ack.msg {
        Some(envelope::Msg::HelloAck(ack)) => {
            assert!(!ack.host_name.is_empty(), "HelloAck.host_name 不能为空");
            assert!(!ack.encode_caps.is_empty(), "HelloAck 必须携带编码能力");
        }
        Some(other) => bail!("受信任重连应直接 HelloAck,实际 {other:?}"),
        None => bail!("收到空信封"),
    }

    // The exact same authenticated control connection supports service access,
    // without opening a desktop, terminal, or injecting input into the user's UI.
    send(
        &mut tx2,
        &Envelope {
            req_id: 20,
            msg: Some(envelope::Msg::TunnelStatus(
                rd_proto::v0::TunnelStatus::default(),
            )),
        },
    )
    .await?;
    let status = tokio::time::timeout(RECV_TIMEOUT, async {
        loop {
            let response = recv(&mut rx2).await?;
            if response.req_id == 20 {
                return anyhow::Ok(response);
            }
        }
    })
    .await??;
    assert!(
        matches!(status.msg, Some(envelope::Msg::TunnelStatus(ref s)) if s.version == 1 && s.enabled)
    );
    let service = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let target = service.local_addr()?;
    let echo = tokio::spawn(async move {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let (mut stream, _) = service.accept().await?;
        let mut data = [0; 12];
        stream.read_exact(&mut data).await?;
        assert_eq!(&data, b"paired-hello");
        stream.write_all(b"paired-reply").await?;
        anyhow::Ok(())
    });
    let mut forward = rd_tunnel::start(
        conn2.raw_conn(),
        "127.0.0.1:0".parse()?,
        rd_tunnel::Request {
            protocol: rd_tunnel::Protocol::Tcp,
            target,
        },
    )
    .await?;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut client = tokio::net::TcpStream::connect(forward.bound_addr).await?;
    client.write_all(b"paired-hello").await?;
    let mut reply = [0; 12];
    tokio::time::timeout(RECV_TIMEOUT, client.read_exact(&mut reply)).await??;
    assert_eq!(&reply, b"paired-reply");
    echo.await??;
    forward.stop().await;
    exercise_selected_file_directory(&mut tx2, &mut rx2).await?;
    exercise_remote_launcher(&mut tx2, &mut rx2).await?;
    for (index, action) in ["start", "read", "stop"].into_iter().enumerate() {
        let req_id = 80 + index as u32;
        send(
            &mut tx2,
            &Envelope {
                req_id,
                msg: Some(envelope::Msg::FrameTraceRequest(
                    rd_proto::v0::FrameTraceRequest {
                        action: action.into(),
                        window_id: 9,
                        max_samples: 16,
                    },
                )),
            },
        )
        .await?;
        let reply = receive_matching(&mut rx2, |env| env.req_id == req_id).await?;
        assert!(
            matches!(reply.msg, Some(envelope::Msg::FrameTraceReply(ref trace)) if trace.version == 1 && trace.capacity == 16 && trace.samples.is_empty() && trace.recording == (action != "stop"))
        );
    }
    Ok(())
}

async fn receive_matching(
    rx: &mut ControlRx,
    predicate: impl Fn(&Envelope) -> bool,
) -> Result<Envelope> {
    tokio::time::timeout(RECV_TIMEOUT, async {
        loop {
            let env = recv(rx).await?;
            if predicate(&env) {
                return Ok(env);
            }
        }
    })
    .await?
}

async fn launcher_request(
    tx: &mut ControlTx,
    rx: &mut ControlRx,
    request: rd_proto::v0::LauncherRequest,
) -> Result<Envelope> {
    send(
        tx,
        &Envelope {
            req_id: 70,
            msg: Some(envelope::Msg::LauncherRequest(request)),
        },
    )
    .await?;
    receive_matching(rx, |env| env.req_id == 70).await
}

/// Real authenticated RPC, persistent catalog, and harmless background helper.
async fn exercise_remote_launcher(tx: &mut ControlTx, rx: &mut ControlRx) -> Result<()> {
    use rd_proto::v0::LauncherRequest;
    let list = launcher_request(
        tx,
        rx,
        LauncherRequest {
            action: "list".into(),
            ..Default::default()
        },
    )
    .await?;
    assert!(
        matches!(list.msg, Some(envelope::Msg::LauncherReply(ref r)) if r.version == 1 && r.applications.is_empty())
    );
    let bad = launcher_request(
        tx,
        rx,
        LauncherRequest {
            action: "add".into(),
            path: "cmd.exe /c must-not-run".into(),
            ..Default::default()
        },
    )
    .await?;
    assert!(matches!(bad.msg, Some(envelope::Msg::Error(ref e)) if e.code == 60));
    #[cfg(windows)]
    {
        let dir = tempfile::tempdir()?;
        let marker = dir.path().join("remote-opened.txt");
        let source = dir.path().join("helper.rs");
        let exe = dir.path().join("远端测试 & '(app).exe");
        std::fs::write(&source, format!("#![windows_subsystem = \"windows\"]\nfn main() {{ std::fs::write({:?}, b\"remote-opened\").unwrap(); }}", marker.display().to_string()))?;
        let output = Command::new("rustc")
            .arg(source)
            .arg("-o")
            .arg(&exe)
            .output()?;
        anyhow::ensure!(
            output.status.success(),
            "helper compile failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        let added = launcher_request(
            tx,
            rx,
            LauncherRequest {
                action: "add".into(),
                name: "远端无界面程序".into(),
                path: exe.display().to_string(),
                ..Default::default()
            },
        )
        .await?;
        let Some(envelope::Msg::LauncherReply(added)) = added.msg else {
            bail!("add did not return a catalog");
        };
        assert_eq!(added.applications.len(), 1);
        let id = added.applications[0].id.clone();
        let launched = launcher_request(
            tx,
            rx,
            LauncherRequest {
                action: "launch".into(),
                id: id.clone(),
                ..Default::default()
            },
        )
        .await?;
        assert!(
            matches!(launched.msg, Some(envelope::Msg::LauncherReply(ref r)) if r.launched_id == id)
        );
        let deadline = tokio::time::Instant::now() + RECV_TIMEOUT;
        while !marker.exists() && tokio::time::Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(std::fs::read(marker)?, b"remote-opened");
        let removed = launcher_request(
            tx,
            rx,
            LauncherRequest {
                action: "remove".into(),
                id: id.clone(),
                ..Default::default()
            },
        )
        .await?;
        assert!(
            matches!(removed.msg, Some(envelope::Msg::LauncherReply(ref r)) if r.applications.is_empty())
        );
        let stale = launcher_request(
            tx,
            rx,
            LauncherRequest {
                action: "launch".into(),
                id,
                ..Default::default()
            },
        )
        .await?;
        assert!(matches!(stale.msg, Some(envelope::Msg::Error(ref e)) if e.code == 60));
    }
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn unpaired_connection_cannot_read_or_launch_catalog() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let (_agent, addr) = spawn_agent(dir.path())?;
    let identity = Identity::generate("unpaired-launcher-client")?;
    let conn = connect(addr, &identity, None).await?;
    let (mut tx, mut rx) = conn.open_control().await?;
    send(&mut tx, &hello_envelope()).await?;
    assert!(matches!(recv(&mut rx).await?.msg, Some(envelope::Msg::Error(ref e)) if e.code == 1));
    for action in ["list", "scan", "launch"] {
        let rejected = launcher_request(
            &mut tx,
            &mut rx,
            rd_proto::v0::LauncherRequest {
                action: action.into(),
                id: "path-is-not-an-id".into(),
                ..Default::default()
            },
        )
        .await?;
        assert!(matches!(rejected.msg, Some(envelope::Msg::Error(ref e)) if e.code == 1));
    }
    assert!(!dir.path().join("launcher/launcher.json").exists());
    for action in ["start", "read", "stop"] {
        send(
            &mut tx,
            &Envelope {
                req_id: 90,
                msg: Some(envelope::Msg::FrameTraceRequest(
                    rd_proto::v0::FrameTraceRequest {
                        action: action.into(),
                        window_id: 9,
                        max_samples: 16,
                    },
                )),
            },
        )
        .await?;
        let reply = receive_matching(&mut rx, |env| env.req_id == 90).await?;
        assert!(matches!(reply.msg, Some(envelope::Msg::Error(ref error)) if error.code == 1));
    }
    conn.close(0, "auth test complete");
    Ok(())
}

/// True paired Agent -> chosen directory -> deduped save -> pull roundtrip.
async fn exercise_selected_file_directory(tx: &mut ControlTx, rx: &mut ControlRx) -> Result<()> {
    use rd_proto::v0::{FileListReq, FileXferChunk, FileXferOffer};
    send(
        tx,
        &Envelope {
            req_id: 30,
            msg: Some(envelope::Msg::FileListReq(FileListReq {
                path: "__FILE_TRANSFER_INFO__".into(),
            })),
        },
    )
    .await?;
    let info = receive_matching(rx, |e| e.req_id == 30).await?;
    assert!(
        matches!(info.msg, Some(envelope::Msg::FileListAck(ref a)) if a.entries.iter().any(|e| e.name == "destination_dir_v1"))
    );
    let root = tempfile::tempdir()?;
    let selected = root.path().join("chosen");
    send(
        tx,
        &Envelope {
            req_id: 31,
            msg: Some(envelope::Msg::FileListReq(FileListReq {
                path: format!("__MKDIR__:{}", selected.display()),
            })),
        },
    )
    .await?;
    let made = receive_matching(rx, |e| e.req_id == 31).await?;
    assert!(matches!(made.msg, Some(envelope::Msg::FileListAck(_))));
    std::fs::write(selected.join("same.bin"), b"keep-original")?;
    let payload: Vec<u8> = (0..8192).map(|n| (n % 251) as u8).collect();
    send(
        tx,
        &Envelope {
            req_id: 0,
            msg: Some(envelope::Msg::FileXferOffer(FileXferOffer {
                xfer_id: 120,
                name: "same.bin".into(),
                size: payload.len() as u64,
                pull: false,
                remote_path: selected.display().to_string(),
            })),
        },
    )
    .await?;
    send(
        tx,
        &Envelope {
            req_id: 0,
            msg: Some(envelope::Msg::FileXferChunk(FileXferChunk {
                xfer_id: 120,
                seq: 0,
                data: payload.clone(),
                eof: true,
            })),
        },
    )
    .await?;
    let ack = receive_matching(
        rx,
        |e| matches!(e.msg, Some(envelope::Msg::FileXferAck(ref a)) if a.xfer_id == 120),
    )
    .await?;
    let Some(envelope::Msg::FileXferAck(ack)) = ack.msg else {
        bail!("missing file ack");
    };
    assert!(ack.ok, "{}", ack.message);
    let saved = std::path::PathBuf::from(&ack.message);
    assert_eq!(saved.parent().unwrap(), selected.canonicalize()?);
    assert_eq!(std::fs::read(&saved)?, payload);
    assert_eq!(std::fs::read(selected.join("same.bin"))?, b"keep-original");
    send(
        tx,
        &Envelope {
            req_id: 32,
            msg: Some(envelope::Msg::FileListReq(FileListReq {
                path: selected.display().to_string(),
            })),
        },
    )
    .await?;
    let listing = receive_matching(rx, |e| e.req_id == 32).await?;
    assert!(
        matches!(listing.msg, Some(envelope::Msg::FileListAck(ref a)) if a.entries.len() == 2 && a.entries.iter().all(|e| e.modified_unix_secs > 0))
    );
    send(
        tx,
        &Envelope {
            req_id: 0,
            msg: Some(envelope::Msg::FileXferOffer(FileXferOffer {
                xfer_id: 121,
                pull: true,
                remote_path: saved.display().to_string(),
                ..Default::default()
            })),
        },
    )
    .await?;
    let mut pulled = Vec::new();
    loop {
        let env = receive_matching(
            rx,
            |e| matches!(e.msg, Some(envelope::Msg::FileXferChunk(ref c)) if c.xfer_id == 121),
        )
        .await?;
        let Some(envelope::Msg::FileXferChunk(chunk)) = env.msg else {
            bail!("missing chunk");
        };
        pulled.extend_from_slice(&chunk.data);
        if chunk.eof {
            break;
        }
    }
    assert_eq!(pulled, payload);
    send(
        tx,
        &Envelope {
            req_id: 0,
            msg: Some(envelope::Msg::FileXferOffer(FileXferOffer {
                xfer_id: 122,
                name: "rejected.bin".into(),
                remote_path: "relative/path".into(),
                ..Default::default()
            })),
        },
    )
    .await?;
    let rejected = receive_matching(
        rx,
        |e| matches!(e.msg, Some(envelope::Msg::FileXferAck(ref a)) if a.xfer_id == 122),
    )
    .await?;
    assert!(matches!(rejected.msg, Some(envelope::Msg::FileXferAck(ref a)) if !a.ok));
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn unpaired_connection_cannot_reach_tunnel_target() -> Result<()> {
    use tokio::io::AsyncWriteExt;
    let dir = tempfile::tempdir()?;
    let (_agent, addr) = spawn_agent(dir.path())?;
    let identity = Identity::generate("unpaired-tunnel-client")?;
    let conn = connect(addr, &identity, None).await?;
    let (mut tx, mut rx) = conn.open_control().await?;
    send(&mut tx, &hello_envelope()).await?;
    assert!(matches!(recv(&mut rx).await?.msg, Some(envelope::Msg::Error(ref e)) if e.code == 1));
    let service = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let mut forward = rd_tunnel::start(
        conn.raw_conn(),
        "127.0.0.1:0".parse()?,
        rd_tunnel::Request {
            protocol: rd_tunnel::Protocol::Tcp,
            target: service.local_addr()?,
        },
    )
    .await?;
    let mut client = tokio::net::TcpStream::connect(forward.bound_addr).await?;
    client.write_all(b"must-not-reach-service").await?;
    assert!(
        tokio::time::timeout(Duration::from_millis(500), service.accept())
            .await
            .is_err(),
        "未配对连接不能访问目标端口"
    );
    forward.stop().await;
    conn.close(0, "auth test complete");
    Ok(())
}

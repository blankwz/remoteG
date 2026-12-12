//! Authenticated QUIC port forwarding. Call `serve` only after application pairing
//! and connection approval. Each TCP connection / UDP peer has its own bidi stream.
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use quinn::{Connection, RecvStream, SendStream};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::mpsc;
use tokio::task::{JoinHandle, JoinSet};
use tokio_util::sync::CancellationToken;

const MAGIC: &[u8; 4] = b"RDT1";
/// Switchboard v0.2 `ServiceRouter` 魔数（T7.5：`SBS1` 与旧 `RDT1` 同连接双栈分流）。
pub const SBS1_MAGIC: &[u8; 4] = b"SBS1";

pub use sb_core as sb_core_v02;
pub use sb_svc_forward;
pub use sb_svc_ssh;
const HEADER_LIMIT: usize = 1024;
const FLOW_LIMIT: usize = 64;
const UDP_MAX: usize = 65_507;
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
const UDP_IDLE: Duration = Duration::from_secs(60);
const TCP_IDLE: Duration = Duration::from_secs(3600);

fn configure_udp(socket: &UdpSocket) -> Result<()> {
    // Windows' small default receive buffer drops concurrent 64KB service
    // datagrams even on loopback. The association queues remain separately bounded.
    let socket = socket2::SockRef::from(socket);
    socket.set_recv_buffer_size(4 * 1024 * 1024)?;
    socket.set_send_buffer_size(4 * 1024 * 1024)?;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Tcp,
    /// Datagram boundaries are preserved over a reliable QUIC stream. This is
    /// intended for service traffic, not loss-tolerant real-time media.
    Udp,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Request {
    pub protocol: Protocol,
    pub target: SocketAddr,
}

/// Numeric IPs only: no DNS rebinding or shell/command interpretation.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Policy {
    pub enabled: bool,
    pub allowed_ips: Vec<IpAddr>,
}

impl Default for Policy {
    fn default() -> Self {
        Self {
            enabled: true,
            allowed_ips: Vec::new(),
        }
    }
}

impl Policy {
    pub fn allows(&self, target: SocketAddr) -> bool {
        let ip = match target.ip() {
            IpAddr::V6(v) => v.to_ipv4_mapped().map(IpAddr::V4).unwrap_or(IpAddr::V6(v)),
            ip => ip,
        };
        self.enabled
            && target.port() != 0
            && !ip.is_unspecified()
            && !ip.is_multicast()
            && (ip.is_loopback() || self.allowed_ips.contains(&ip))
    }
}

#[derive(Default)]
pub struct Counters {
    running: AtomicBool,
    active: AtomicUsize,
    total: AtomicU64,
    sent: AtomicU64,
    received: AtomicU64,
    failures: AtomicU64,
    last_error: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub running: bool,
    pub active_connections: usize,
    pub total_connections: u64,
    pub sent_bytes: u64,
    pub received_bytes: u64,
    pub failures: u64,
    pub last_error: Option<String>,
}

impl Counters {
    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            running: self.running.load(Ordering::Relaxed),
            active_connections: self.active.load(Ordering::Relaxed),
            total_connections: self.total.load(Ordering::Relaxed),
            sent_bytes: self.sent.load(Ordering::Relaxed),
            received_bytes: self.received.load(Ordering::Relaxed),
            failures: self.failures.load(Ordering::Relaxed),
            last_error: self.last_error.lock().expect("tunnel error lock").clone(),
        }
    }

    fn error(&self, e: impl std::fmt::Display) {
        self.failures.fetch_add(1, Ordering::Relaxed);
        *self.last_error.lock().expect("tunnel error lock") = Some(e.to_string());
    }
}

struct Active(Arc<Counters>);
impl Active {
    fn new(stats: Arc<Counters>) -> Self {
        stats.active.fetch_add(1, Ordering::Relaxed);
        stats.total.fetch_add(1, Ordering::Relaxed);
        Self(stats)
    }
}
impl Drop for Active {
    fn drop(&mut self) {
        self.0.active.fetch_sub(1, Ordering::Relaxed);
    }
}

struct Running(Arc<Counters>);
impl Drop for Running {
    fn drop(&mut self) {
        self.0.running.store(false, Ordering::Relaxed);
    }
}

pub struct Forward {
    pub bound_addr: SocketAddr,
    pub stats: Arc<Counters>,
    cancel: CancellationToken,
    task: Option<JoinHandle<()>>,
}

impl Forward {
    pub async fn stop(&mut self) {
        self.cancel.cancel();
        if let Some(task) = self.task.take() {
            let _ = task.await;
        }
    }
}

impl Drop for Forward {
    fn drop(&mut self) {
        self.cancel.cancel();
        // Let the listener drain/cancel its children and release its socket.
    }
}

async fn write_message<T: Serialize>(tx: &mut SendStream, value: &T) -> Result<()> {
    let data = serde_json::to_vec(value)?;
    if data.len() > HEADER_LIMIT {
        bail!("隧道头过长");
    }
    tx.write_all(&(data.len() as u16).to_be_bytes()).await?;
    tx.write_all(&data).await?;
    Ok(())
}

async fn read_message<T: for<'de> Deserialize<'de>>(rx: &mut RecvStream) -> Result<T> {
    let mut len = [0u8; 2];
    rx.read_exact(&mut len).await?;
    let len = u16::from_be_bytes(len) as usize;
    if len == 0 || len > HEADER_LIMIT {
        bail!("非法隧道头长度");
    }
    let mut data = vec![0; len];
    rx.read_exact(&mut data).await?;
    Ok(serde_json::from_slice(&data)?)
}

async fn open(conn: &Connection, request: &Request) -> Result<(SendStream, RecvStream)> {
    tokio::time::timeout(HANDSHAKE_TIMEOUT, async {
        let (mut tx, mut rx) = conn.open_bi().await?;
        tx.set_priority(-10)?;
        tx.write_all(MAGIC).await?;
        write_message(&mut tx, request).await?;
        let error: String = read_message(&mut rx).await?;
        if !error.is_empty() {
            bail!("{error}");
        }
        Ok((tx, rx))
    })
    .await
    .context("隧道协商超时；请确认两端都已升级")?
}

async fn pump<R, W>(mut reader: R, mut writer: W, count: &AtomicU64) -> Result<()>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut buf = vec![0; 32 * 1024];
    loop {
        let n = tokio::time::timeout(TCP_IDLE, reader.read(&mut buf)).await??;
        if n == 0 {
            writer.shutdown().await?;
            return Ok(());
        }
        writer.write_all(&buf[..n]).await?;
        count.fetch_add(n as u64, Ordering::Relaxed);
    }
}

async fn bridge_tcp(
    mut tcp: TcpStream,
    tx: SendStream,
    rx: RecvStream,
    stats: &Counters,
) -> Result<()> {
    tcp.set_nodelay(true)?;
    let (read, write) = tcp.split();
    // Preserve TCP half-close: an EOF from the caller must not discard a final
    // response generated by the remote server after it receives that EOF.
    tokio::try_join!(
        pump(read, tx, &stats.sent),
        pump(rx, write, &stats.received)
    )?;
    Ok(())
}

async fn send_udp(tx: &mut SendStream, data: &[u8]) -> Result<()> {
    if data.len() > UDP_MAX {
        bail!("UDP 报文超过 65507 字节");
    }
    tx.write_all(&(data.len() as u16).to_be_bytes()).await?;
    tx.write_all(data).await?;
    Ok(())
}

async fn recv_udp(rx: &mut RecvStream) -> Result<Option<Vec<u8>>> {
    let mut len = [0; 2];
    match rx.read_exact(&mut len).await {
        Ok(()) => {}
        Err(quinn::ReadExactError::FinishedEarly(0)) => return Ok(None),
        Err(e) => return Err(e.into()),
    }
    let len = u16::from_be_bytes(len) as usize;
    if len > UDP_MAX {
        bail!("UDP 报文过长");
    }
    let mut data = vec![0; len];
    rx.read_exact(&mut data).await?;
    Ok(Some(data))
}

async fn until_udp_idle<F: std::future::Future<Output = Result<()>>>(
    activity: &Mutex<tokio::time::Instant>,
    flow: F,
) -> Result<()> {
    tokio::select! {
        result = flow => result,
        _ = async {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                if activity.lock().expect("UDP activity").elapsed() >= UDP_IDLE { break; }
            }
        } => Ok(()),
    }
}

async fn serve_sbs1_flow(mut tx: SendStream, mut rx: RecvStream, policy: &Policy) -> Result<()> {
    let mut id_len_buf = [0u8; 2];
    rx.read_exact(&mut id_len_buf).await?;
    let id_len = u16::from_be_bytes(id_len_buf) as usize;
    if id_len == 0 || id_len > 64 {
        bail!("SBS1 service_id 长度非法: {id_len}");
    }
    let mut id_bytes = vec![0u8; id_len];
    rx.read_exact(&mut id_bytes).await?;
    let service_id = String::from_utf8(id_bytes).context("SBS1 service_id 非 UTF-8")?;

    let mut meta_len_buf = [0u8; 2];
    rx.read_exact(&mut meta_len_buf).await?;
    let meta_len = u16::from_be_bytes(meta_len_buf) as usize;
    if meta_len > 4096 {
        bail!("SBS1 meta 过长: {meta_len}");
    }
    let mut meta_bytes = vec![0u8; meta_len];
    if meta_len > 0 {
        rx.read_exact(&mut meta_bytes).await?;
    }

    let req = match service_id.as_str() {
        "forward/1" => serde_json::from_slice::<Request>(&meta_bytes)
            .context("解析 SBS1 forward/1 请求元数据失败")?,
        "ssh/1" => {
            let target: SocketAddr = if meta_bytes.is_empty() {
                "127.0.0.1:22".parse().expect("valid ssh default")
            } else {
                #[derive(Deserialize)]
                struct SshTargetMeta {
                    target: Option<SocketAddr>,
                    port: Option<u16>,
                }
                let m: SshTargetMeta = serde_json::from_slice(&meta_bytes)
                    .context("解析 SBS1 ssh/1 元数据失败")?;
                m.target
                    .unwrap_or_else(|| SocketAddr::from(([127, 0, 0, 1], m.port.unwrap_or(22))))
            };
            Request {
                protocol: Protocol::Tcp,
                target,
            }
        }
        other => {
            let msg = format!("unsupported SBS1 service: {other}");
            tx.write_all(&[0x01]).await?;
            tx.write_all(&(msg.len() as u16).to_be_bytes()).await?;
            tx.write_all(msg.as_bytes()).await?;
            let _ = tx.finish();
            bail!("{msg}");
        }
    };

    if !policy.allows(req.target) {
        let msg = format!("DENIED: {}", req.target);
        tx.write_all(&[0x01]).await?;
        tx.write_all(&(msg.len() as u16).to_be_bytes()).await?;
        tx.write_all(msg.as_bytes()).await?;
        let _ = tx.finish();
        bail!("{msg}");
    }

    // SBS1 ServiceResponse::Ok = 0x00
    tx.write_all(&[0x00]).await?;
    let stats = Counters::default();
    match req.protocol {
        Protocol::Tcp => {
            let tcp = tokio::time::timeout(HANDSHAKE_TIMEOUT, TcpStream::connect(req.target))
                .await
                .context("SBS1 目标 TCP 连接超时")??;
            bridge_tcp(tcp, tx, rx, &stats).await
        }
        Protocol::Udp => {
            let bind = if req.target.is_ipv6() {
                "[::]:0"
            } else {
                "0.0.0.0:0"
            };
            let sock = UdpSocket::bind(bind).await?;
            configure_udp(&sock)?;
            sock.connect(req.target).await?;
            let mut buf = vec![0u8; UDP_MAX];
            loop {
                tokio::select! {
                    pkt = recv_udp(&mut rx) => {
                        match pkt? {
                            Some(data) => { let _ = sock.send(&data).await?; }
                            None => break,
                        }
                    }
                    res = sock.recv(&mut buf) => {
                        let n = res?;
                        send_udp(&mut tx, &buf[..n]).await?;
                    }
                }
            }
            Ok(())
        }
    }
}

async fn serve_flow(mut tx: SendStream, mut rx: RecvStream, policy: &Policy) -> Result<()> {
    tx.set_priority(-10)?;
    let mut magic = [0u8; 4];
    tokio::time::timeout(HANDSHAKE_TIMEOUT, rx.read_exact(&mut magic))
        .await
        .context("隧道请求超时")??;
    if &magic == SBS1_MAGIC {
        return serve_sbs1_flow(tx, rx, policy).await;
    }
    if &magic != MAGIC {
        bail!("不支持的隧道协议");
    }
    let req = tokio::time::timeout(HANDSHAKE_TIMEOUT, read_message::<Request>(&mut rx))
        .await
        .context("隧道请求超时")??;
    if !policy.allows(req.target) {
        let error = format!("被控端已暂停隧道或未允许此目标：{}", req.target);
        write_message(&mut tx, &error).await?;
        bail!("{error}");
    }
    match req.protocol {
        Protocol::Tcp => {
            match tokio::time::timeout(HANDSHAKE_TIMEOUT, TcpStream::connect(req.target)).await {
                Ok(Ok(tcp)) => {
                    write_message(&mut tx, &String::new()).await?;
                    bridge_tcp(tcp, tx, rx, &Counters::default()).await
                }
                result => {
                    let error = format!("远端 TCP 服务不可达 {}：{result:?}", req.target);
                    write_message(&mut tx, &error).await?;
                    bail!("{error}")
                }
            }
        }
        Protocol::Udp => {
            let bind = if req.target.is_ipv4() {
                "0.0.0.0:0"
            } else {
                "[::]:0"
            };
            let socket = UdpSocket::bind(bind).await?;
            configure_udp(&socket)?;
            socket.connect(req.target).await?;
            write_message(&mut tx, &String::new()).await?;
            let activity = Mutex::new(tokio::time::Instant::now());
            // Never cancel a partially read length-prefixed frame when the
            // opposite direction becomes ready. Both directions run to EOF.
            let upload = async {
                loop {
                    let Some(data) = recv_udp(&mut rx).await? else {
                        return anyhow::Ok(());
                    };
                    socket.send(&data).await?;
                    *activity.lock().expect("UDP activity") = tokio::time::Instant::now();
                }
            };
            let download = async {
                let mut buf = vec![0; UDP_MAX + 1];
                loop {
                    let n = socket.recv(&mut buf).await?;
                    send_udp(&mut tx, &buf[..n]).await?;
                    *activity.lock().expect("UDP activity") = tokio::time::Instant::now();
                }
                #[allow(unreachable_code)]
                anyhow::Ok(())
            };
            until_udp_idle(&activity, async {
                tokio::try_join!(upload, download)?;
                Ok(())
            })
            .await
        }
    }
}

/// Authenticated-session accept loop. Cancellation closes all child streams.
pub async fn serve(conn: Connection, policy: Policy, cancel: CancellationToken) {
    serve_guarded(conn, policy, cancel, || true).await;
}

/// A false guard immediately cancels active flows and rejects new ones. The
/// accept loop stays alive so sharing can be resumed without a new connection.
pub async fn serve_guarded<F: Fn() -> bool>(
    conn: Connection,
    policy: Policy,
    cancel: CancellationToken,
    allowed: F,
) {
    let mut tasks = JoinSet::new();
    let mut tick = tokio::time::interval(Duration::from_millis(100));
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = conn.closed() => break,
            _ = tick.tick() => { if !allowed() { tasks.abort_all(); } },
            _ = tasks.join_next(), if !tasks.is_empty() => {},
            stream = conn.accept_bi() => {
                let Ok((mut tx, mut rx)) = stream else { break; };
                if tasks.len() >= FLOW_LIMIT {
                    let _ = tx.reset(1u32.into());
                    let _ = rx.stop(1u32.into());
                    continue;
                }
                let mut policy = policy.clone();
                policy.enabled &= allowed();
                tasks.spawn(async move { let _ = serve_flow(tx, rx, &policy).await; });
            }
        }
    }
    tasks.abort_all();
    while tasks.join_next().await.is_some() {}
}

/// Bind locally only; the remote service remains protected by the existing RD
/// pairing, certificate pinning, and remote target policy.
pub async fn start(conn: Connection, bind: SocketAddr, request: Request) -> Result<Forward> {
    if !bind.ip().is_loopback() {
        bail!("本地监听地址必须是回环地址");
    }
    if request.target.port() == 0 {
        bail!("目标端口不能为 0");
    }
    let stats = Arc::new(Counters::default());
    stats.running.store(true, Ordering::Relaxed);
    let cancel = CancellationToken::new();
    let (bound_addr, task) = match request.protocol {
        Protocol::Tcp => {
            let listener = TcpListener::bind(bind)
                .await
                .context("本地 TCP 端口被占用或无法绑定")?;
            let bound = listener.local_addr()?;
            let task = tokio::spawn(run_tcp(
                listener,
                conn,
                request,
                stats.clone(),
                cancel.clone(),
            ));
            (bound, task)
        }
        Protocol::Udp => {
            let socket = Arc::new(
                UdpSocket::bind(bind)
                    .await
                    .context("本地 UDP 端口被占用或无法绑定")?,
            );
            configure_udp(&socket)?;
            let bound = socket.local_addr()?;
            let task = tokio::spawn(run_udp(
                socket,
                conn,
                request,
                stats.clone(),
                cancel.clone(),
            ));
            (bound, task)
        }
    };
    Ok(Forward {
        bound_addr,
        stats,
        cancel,
        task: Some(task),
    })
}

async fn run_tcp(
    listener: TcpListener,
    conn: Connection,
    request: Request,
    stats: Arc<Counters>,
    cancel: CancellationToken,
) {
    let _running = Running(stats.clone());
    let mut tasks = JoinSet::new();
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = conn.closed() => { stats.error("设备连接已断开，请重新连接后启动规则"); break; }
            _ = tasks.join_next(), if !tasks.is_empty() => {},
            incoming = listener.accept() => {
                let Ok((tcp, _)) = incoming else { stats.error("本地 TCP 监听失败"); break; };
                if tasks.len() >= FLOW_LIMIT { stats.error("并发连接已达 64 条上限"); continue; }
                let (conn, request, stats) = (conn.clone(), request.clone(), stats.clone());
                tasks.spawn(async move {
                    let _active = Active::new(stats.clone());
                    let result = async {
                        let (tx, rx) = open(&conn, &request).await?;
                        bridge_tcp(tcp, tx, rx, &stats).await
                    }.await;
                    if let Err(e) = result { stats.error(format!("{e:#}")); }
                });
            }
        }
    }
    tasks.abort_all();
    while tasks.join_next().await.is_some() {}
}

async fn run_udp(
    socket: Arc<UdpSocket>,
    conn: Connection,
    request: Request,
    stats: Arc<Counters>,
    cancel: CancellationToken,
) {
    let _running = Running(stats.clone());
    let mut peers = std::collections::HashMap::<SocketAddr, mpsc::Sender<Vec<u8>>>::new();
    let mut tasks = JoinSet::new();
    let mut buf = vec![0; UDP_MAX + 1];
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = conn.closed() => { stats.error("设备连接已断开，请重新连接后启动规则"); break; }
            _ = tasks.join_next(), if !tasks.is_empty() => { peers.retain(|_, tx| !tx.is_closed()); },
            incoming = socket.recv_from(&mut buf) => {
                let Ok((n, peer)) = incoming else { stats.error("本地 UDP 监听失败"); break; };
                if n > UDP_MAX { stats.error("UDP 报文超过 65507 字节"); continue; }
                peers.retain(|_, tx| !tx.is_closed());
                if let std::collections::hash_map::Entry::Vacant(entry) = peers.entry(peer) {
                    if tasks.len() >= FLOW_LIMIT { stats.error("UDP 会话已达 64 条上限"); continue; }
                    let (tx, rx) = mpsc::channel(32);
                    entry.insert(tx);
                    let (socket, conn, request, stats) = (socket.clone(), conn.clone(), request.clone(), stats.clone());
                    tasks.spawn(async move {
                        let _active = Active::new(stats.clone());
                        if let Err(e) = udp_peer(socket, peer, conn, request, rx, &stats).await { stats.error(format!("{e:#}")); }
                    });
                }
                if peers[&peer].try_send(buf[..n].to_vec()).is_err() { stats.error("UDP 队列已满或会话已关闭"); }
            }
        }
    }
    tasks.abort_all();
    while tasks.join_next().await.is_some() {}
}

async fn udp_peer(
    socket: Arc<UdpSocket>,
    peer: SocketAddr,
    conn: Connection,
    request: Request,
    mut messages: mpsc::Receiver<Vec<u8>>,
    stats: &Counters,
) -> Result<()> {
    let (mut tx, mut rx) = open(&conn, &request).await?;
    let activity = Mutex::new(tokio::time::Instant::now());
    let upload = async {
        while let Some(data) = messages.recv().await {
            send_udp(&mut tx, &data).await?;
            stats.sent.fetch_add(data.len() as u64, Ordering::Relaxed);
            *activity.lock().expect("UDP activity") = tokio::time::Instant::now();
        }
        anyhow::Ok(())
    };
    let download = async {
        loop {
            let Some(data) = recv_udp(&mut rx).await? else {
                return anyhow::Ok(());
            };
            socket.send_to(&data, peer).await?;
            stats
                .received
                .fetch_add(data.len() as u64, Ordering::Relaxed);
            *activity.lock().expect("UDP activity") = tokio::time::Instant::now();
        }
    };
    until_udp_idle(&activity, async {
        tokio::try_join!(upload, download)?;
        Ok(())
    })
    .await
}

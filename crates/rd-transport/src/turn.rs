//! 标准 RFC 5766 TURN（`coturn`）穿透传输层与探针。
//!
//! 零重型外部依赖（纯 Rust 实现 RFC 5389/5766 编解码、MD5 长期凭证派生、
//! HMAC-SHA1 `MESSAGE-INTEGRITY`、Allocate 401 挑战响应、Send/Data Indication），
//! 全平台（Windows / macOS / iOS / Android）原生可编译。
//!
//! 传输原理与 `rd-relay` 一致：原生 QUIC 密文经 `TurnUdpSocket`（实现 `quinn::AsyncUdpSocket`）
//! 封装进 TURN Send/Data Indication，中继永不可见业务明文。

use std::io::IoSliceMut;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use quinn::udp::{RecvMeta, Transmit};
use quinn::{AsyncUdpSocket, UdpPoller};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, Interest};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::mpsc;

const STUN_MAGIC_COOKIE: u32 = 0x2112_A442;
const METHOD_ALLOCATE_REQ: u16 = 0x0003;
const METHOD_ALLOCATE_OK: u16 = 0x0103;
const METHOD_ALLOCATE_ERR: u16 = 0x0113;
const METHOD_CREATE_PERM_REQ: u16 = 0x0008;
const METHOD_SEND_IND: u16 = 0x0016;
const METHOD_DATA_IND: u16 = 0x0017;

const ATTR_USERNAME: u16 = 0x0006;
const ATTR_MESSAGE_INTEGRITY: u16 = 0x0008;
const ATTR_ERROR_CODE: u16 = 0x0009;
const ATTR_LIFETIME: u16 = 0x000D;
const ATTR_XOR_PEER_ADDRESS: u16 = 0x0012;
const ATTR_DATA: u16 = 0x0013;
const ATTR_REALM: u16 = 0x0014;
const ATTR_NONCE: u16 = 0x0015;
const ATTR_XOR_RELAYED_ADDRESS: u16 = 0x0016;
const ATTR_REQUESTED_TRANSPORT: u16 = 0x0019;
const ATTR_XOR_MAPPED_ADDRESS: u16 = 0x0020;

/// TURN 配置（支持 `turn:user:pass@host:3478` / `turn:...@host:3478?transport=tcp` / `turns:user:pass@host:5349`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnConfig {
    pub host_port: String,
    pub username: String,
    pub password: String,
    pub tcp: bool,
    pub tls: bool,
}

/// TURN Allocate 探针结果。
#[derive(Debug, Clone)]
pub struct TurnProbeResult {
    pub server_addr: SocketAddr,
    pub relayed_addr: SocketAddr,
    pub mapped_addr: Option<SocketAddr>,
    pub lifetime_secs: u32,
    pub rtt_ms: f64,
    pub authenticated: bool,
}

/// 解析 TURN URI：
/// - `turn:user:pass@turn.example.com:3478`
/// - `turns:user:pass@turn.example.com:5349`
/// - `turn.example.com:3478`（无鉴权/默认端口 3478）
pub fn parse_turn_uri(raw: &str) -> anyhow::Result<TurnConfig> {
    let s = raw.trim();
    if s.is_empty() {
        anyhow::bail!("TURN 地址不能为空");
    }
    let (tls, rest) = if let Some(r) = s
        .strip_prefix("turns://")
        .or_else(|| s.strip_prefix("turns:"))
    {
        (true, r)
    } else if let Some(r) = s
        .strip_prefix("turn://")
        .or_else(|| s.strip_prefix("turn:"))
    {
        (false, r)
    } else {
        (false, s)
    };
    let (rest, query) = rest.split_once('?').unwrap_or((rest, ""));
    let rest = rest.trim();
    let tcp = tls || query.to_ascii_lowercase().contains("transport=tcp");
    let (username, password, host_part) = if let Some((cred, host)) = rest.rsplit_once('@') {
        let (u, p) = cred.split_once(':').unwrap_or((cred, ""));
        (u.to_string(), p.to_string(), host.trim())
    } else {
        (String::new(), String::new(), rest)
    };
    if host_part.is_empty() {
        anyhow::bail!("TURN 主机地址为空");
    }
    let default_port = if tls { 5349 } else { 3478 };
    let host_port = if host_part.contains(':') {
        host_part.to_string()
    } else {
        format!("{host_part}:{default_port}")
    };
    Ok(TurnConfig {
        host_port,
        username,
        password,
        tcp,
        tls,
    })
}

/// 在任意有序字节流（TCP / TLS 443）上执行 RFC 5766 TURN Allocate + 401 长期凭证挑战。
pub async fn probe_turn_on_stream<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    server_addr: SocketAddr,
    cfg: &TurnConfig,
    timeout: Duration,
) -> anyhow::Result<TurnProbeResult> {
    async fn read_stun_frame<R: AsyncRead + Unpin>(r: &mut R) -> anyhow::Result<Vec<u8>> {
        let mut hdr = [0u8; 20];
        r.read_exact(&mut hdr).await?;
        let msg_len = u16::from_be_bytes([hdr[2], hdr[3]]) as usize;
        let padded_len = (msg_len + 3) & !3;
        if padded_len > 4096 {
            anyhow::bail!("TURN TCP 报文异常超长 ({padded_len}B)");
        }
        let mut pkt = Vec::with_capacity(20 + padded_len);
        pkt.extend_from_slice(&hdr);
        pkt.resize(20 + padded_len, 0);
        r.read_exact(&mut pkt[20..]).await?;
        Ok(pkt)
    }

    let started = Instant::now();
    let tx1 = gen_tx_id(11);
    let req1 = build_allocate_request(&tx1, None);
    stream.write_all(&req1).await?;
    stream.flush().await?;

    let raw1 = tokio::time::timeout(timeout, read_stun_frame(stream))
        .await
        .map_err(|_| anyhow::anyhow!("TURN TCP Allocate 响应超时"))??;
    let pkt1 = parse_stun_packet(&raw1).ok_or_else(|| anyhow::anyhow!("TURN TCP 报文非法"))?;

    if pkt1.msg_type == METHOD_ALLOCATE_OK {
        let relayed = pkt1
            .relayed_addr
            .ok_or_else(|| anyhow::anyhow!("TURN TCP Allocate 缺少 XOR-RELAYED-ADDRESS"))?;
        return Ok(TurnProbeResult {
            server_addr,
            relayed_addr: relayed,
            mapped_addr: pkt1.mapped_addr,
            lifetime_secs: pkt1.lifetime_secs.unwrap_or(600),
            rtt_ms: started.elapsed().as_secs_f64() * 1000.0,
            authenticated: false,
        });
    }

    if pkt1.msg_type == METHOD_ALLOCATE_ERR && pkt1.error_code == Some(401) {
        let realm = pkt1
            .realm
            .ok_or_else(|| anyhow::anyhow!("TURN 401 缺少 REALM"))?;
        let nonce = pkt1
            .nonce
            .ok_or_else(|| anyhow::anyhow!("TURN 401 缺少 NONCE"))?;
        if cfg.username.is_empty() {
            anyhow::bail!("TURN TCP 要求鉴权（401 realm={realm}），请填写 turn:user:pass@host:port?transport=tcp");
        }
        let tx2 = gen_tx_id(12);
        let auth = TurnAuth {
            username: &cfg.username,
            password: &cfg.password,
            realm: &realm,
            nonce: &nonce,
        };
        let req2 = build_allocate_request(&tx2, Some(&auth));
        stream.write_all(&req2).await?;
        stream.flush().await?;

        let raw2 = tokio::time::timeout(timeout, read_stun_frame(stream))
            .await
            .map_err(|_| anyhow::anyhow!("TURN TCP 鉴权 Allocate 超时"))??;
        let pkt2 =
            parse_stun_packet(&raw2).ok_or_else(|| anyhow::anyhow!("TURN TCP 鉴权报文非法"))?;
        if pkt2.msg_type != METHOD_ALLOCATE_OK {
            anyhow::bail!("TURN TCP 鉴权失败（code={:?}）", pkt2.error_code);
        }
        let relayed = pkt2
            .relayed_addr
            .ok_or_else(|| anyhow::anyhow!("TURN TCP 鉴权成功但缺少 XOR-RELAYED-ADDRESS"))?;
        return Ok(TurnProbeResult {
            server_addr,
            relayed_addr: relayed,
            mapped_addr: pkt2.mapped_addr,
            lifetime_secs: pkt2.lifetime_secs.unwrap_or(600),
            rtt_ms: started.elapsed().as_secs_f64() * 1000.0,
            authenticated: true,
        });
    }

    anyhow::bail!(
        "TURN TCP Allocate 失败：msg_type=0x{:04x}, code={:?}",
        pkt1.msg_type,
        pkt1.error_code
    )
}

/// 向标准 TURN（coturn）执行 RFC 5766 Allocate 探测（支持 UDP 与 TCP 443/3478 穿透，自动 401 HMAC-SHA1 挑战）。
pub async fn probe_turn_allocate(
    cfg: &TurnConfig,
    timeout: Duration,
) -> anyhow::Result<TurnProbeResult> {
    let server_addr = tokio::net::lookup_host(&cfg.host_port)
        .await?
        .find(|a| a.is_ipv4())
        .or(tokio::net::lookup_host(&cfg.host_port).await?.next())
        .ok_or_else(|| anyhow::anyhow!("无法解析 TURN 地址：{}", cfg.host_port))?;

    if cfg.tcp {
        let mut tcp = tokio::time::timeout(timeout, TcpStream::connect(server_addr))
            .await
            .map_err(|_| anyhow::anyhow!("TURN TCP 建连超时（{server_addr}）"))??;
        return probe_turn_on_stream(&mut tcp, server_addr, cfg, timeout).await;
    }

    let sock = crate::relay::bind_udp_bypassing_tun(server_addr).await?;
    let started = Instant::now();

    // 1) 首轮无鉴权 Allocate，期望 200 OK 或 401 Challenge（携带 REALM + NONCE）
    let tx1 = gen_tx_id(1);
    let req1 = build_allocate_request(&tx1, None);
    sock.send_to(&req1, server_addr).await?;

    let mut buf = [0u8; 1500];
    let n1 = tokio::time::timeout(timeout, sock.recv(&mut buf))
        .await
        .map_err(|_| anyhow::anyhow!("TURN Allocate 响应超时（{server_addr}）"))??;
    let pkt1 = parse_stun_packet(&buf[..n1])
        .ok_or_else(|| anyhow::anyhow!("TURN 返回了非法 STUN/TURN 报文"))?;

    if pkt1.msg_type == METHOD_ALLOCATE_OK {
        let relayed = pkt1
            .relayed_addr
            .ok_or_else(|| anyhow::anyhow!("TURN Allocate 成功但缺少 XOR-RELAYED-ADDRESS"))?;
        return Ok(TurnProbeResult {
            server_addr,
            relayed_addr: relayed,
            mapped_addr: pkt1.mapped_addr,
            lifetime_secs: pkt1.lifetime_secs.unwrap_or(600),
            rtt_ms: started.elapsed().as_secs_f64() * 1000.0,
            authenticated: false,
        });
    }

    if pkt1.msg_type == METHOD_ALLOCATE_ERR && pkt1.error_code == Some(401) {
        let realm = pkt1
            .realm
            .ok_or_else(|| anyhow::anyhow!("TURN 401 挑战缺少 REALM"))?;
        let nonce = pkt1
            .nonce
            .ok_or_else(|| anyhow::anyhow!("TURN 401 挑战缺少 NONCE"))?;
        if cfg.username.is_empty() {
            anyhow::bail!(
                "TURN 服务器要求鉴权（401 realm={realm}），请在地址中提供 turn:user:pass@host:3478"
            );
        }
        let tx2 = gen_tx_id(2);
        let auth = TurnAuth {
            username: &cfg.username,
            password: &cfg.password,
            realm: &realm,
            nonce: &nonce,
        };
        let req2 = build_allocate_request(&tx2, Some(&auth));
        sock.send_to(&req2, server_addr).await?;

        let n2 = tokio::time::timeout(timeout, sock.recv(&mut buf))
            .await
            .map_err(|_| anyhow::anyhow!("TURN 鉴权 Allocate 响应超时"))??;
        let pkt2 = parse_stun_packet(&buf[..n2])
            .ok_or_else(|| anyhow::anyhow!("TURN 鉴权应答报文非法"))?;
        if pkt2.msg_type != METHOD_ALLOCATE_OK {
            anyhow::bail!(
                "TURN 鉴权失败（code={:?}），请检查用户名与密钥",
                pkt2.error_code
            );
        }
        let relayed = pkt2
            .relayed_addr
            .ok_or_else(|| anyhow::anyhow!("TURN 鉴权成功但缺少 XOR-RELAYED-ADDRESS"))?;
        return Ok(TurnProbeResult {
            server_addr,
            relayed_addr: relayed,
            mapped_addr: pkt2.mapped_addr,
            lifetime_secs: pkt2.lifetime_secs.unwrap_or(600),
            rtt_ms: started.elapsed().as_secs_f64() * 1000.0,
            authenticated: true,
        });
    }

    anyhow::bail!(
        "TURN Allocate 失败：msg_type=0x{:04x}, error_code={:?}",
        pkt1.msg_type,
        pkt1.error_code
    )
}

/// 经标准 TURN 中继承载原生 QUIC 的虚拟 UDP Socket（实现 `quinn::AsyncUdpSocket`）。
#[derive(Debug)]
pub struct TurnUdpSocket {
    inner: Arc<UdpSocket>,
    turn_server: SocketAddr,
    peer_addr: SocketAddr,
    data_rx: Mutex<mpsc::UnboundedReceiver<(SocketAddr, Vec<u8>)>>,
}

impl TurnUdpSocket {
    /// 封装已完成 Allocate + CreatePermission 的 UDP socket。
    pub fn new(inner: Arc<UdpSocket>, turn_server: SocketAddr, peer_addr: SocketAddr) -> Self {
        let (tx, rx) = mpsc::unbounded_channel();
        let recv_sock = Arc::clone(&inner);
        tokio::spawn(async move {
            let mut buf = vec![0u8; 2048];
            loop {
                let (n, from) = match recv_sock.recv_from(&mut buf).await {
                    Ok(v) => v,
                    Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => continue,
                    Err(_) => break,
                };
                if from != turn_server {
                    continue;
                }
                if let Some((src_peer, payload)) = decode_data_indication(&buf[..n]) {
                    if tx.send((src_peer, payload)).is_err() {
                        break;
                    }
                }
            }
        });
        Self {
            inner,
            turn_server,
            peer_addr,
            data_rx: Mutex::new(rx),
        }
    }
}

#[derive(Debug)]
struct TurnPoller {
    inner: Arc<UdpSocket>,
}

impl UdpPoller for TurnPoller {
    fn poll_writable(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        self.get_mut().inner.poll_send_ready(cx)
    }
}

impl AsyncUdpSocket for TurnUdpSocket {
    fn create_io_poller(self: Arc<Self>) -> Pin<Box<dyn UdpPoller>> {
        Box::pin(TurnPoller {
            inner: Arc::clone(&self.inner),
        })
    }

    fn try_send(&self, transmit: &Transmit) -> std::io::Result<()> {
        let pkt = encode_send_indication(self.peer_addr, transmit.contents);
        self.inner.try_io(Interest::WRITABLE, || {
            self.inner.try_send_to(&pkt, self.turn_server).map(|_| ())
        })
    }

    fn poll_recv(
        &self,
        cx: &mut Context<'_>,
        bufs: &mut [IoSliceMut<'_>],
        meta: &mut [RecvMeta],
    ) -> Poll<std::io::Result<usize>> {
        let mut got = 0usize;
        let mut rx = self.data_rx.lock().expect("turn data_rx lock");
        while got < bufs.len() {
            let Some((from, payload)) = (match rx.poll_recv(cx) {
                Poll::Ready(Some(v)) => Some(v),
                Poll::Ready(None) => {
                    return Poll::Ready(Err(std::io::Error::new(
                        std::io::ErrorKind::BrokenPipe,
                        "TURN 收包泵已退出",
                    )))
                }
                Poll::Pending => None,
            }) else {
                break;
            };
            if payload.is_empty() || payload.len() > bufs[got].len() {
                continue;
            }
            bufs[got][..payload.len()].copy_from_slice(&payload);
            meta[got] = RecvMeta {
                addr: from,
                dst_ip: None,
                ecn: None,
                len: payload.len(),
                stride: payload.len(),
            };
            got += 1;
        }
        if got > 0 {
            Poll::Ready(Ok(got))
        } else {
            Poll::Pending
        }
    }

    fn local_addr(&self) -> std::io::Result<SocketAddr> {
        self.inner.local_addr()
    }

    fn may_fragment(&self) -> bool {
        false
    }
}

// ---------------------------------------------------------------------------
// RFC 5389 / 5766 报文编解码 + 纯 Rust MD5 / HMAC-SHA1
// ---------------------------------------------------------------------------

struct TurnAuth<'a> {
    username: &'a str,
    password: &'a str,
    realm: &'a str,
    nonce: &'a str,
}

#[derive(Default)]
struct ParsedStun {
    msg_type: u16,
    relayed_addr: Option<SocketAddr>,
    mapped_addr: Option<SocketAddr>,
    lifetime_secs: Option<u32>,
    error_code: Option<u16>,
    realm: Option<String>,
    nonce: Option<String>,
}

fn gen_tx_id(seq: u32) -> [u8; 12] {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x1234_5678);
    let mut tx = [0u8; 12];
    tx[..8].copy_from_slice(&nanos.to_be_bytes());
    tx[8..12].copy_from_slice(&seq.to_be_bytes());
    tx
}

fn push_attr(buf: &mut Vec<u8>, attr_type: u16, val: &[u8]) {
    buf.extend_from_slice(&attr_type.to_be_bytes());
    buf.extend_from_slice(&(val.len() as u16).to_be_bytes());
    buf.extend_from_slice(val);
    let pad = (4 - (val.len() % 4)) % 4;
    for _ in 0..pad {
        buf.push(0);
    }
}

fn encode_xor_addr(addr: SocketAddr, tx_id: &[u8; 12]) -> Vec<u8> {
    let mut out = Vec::new();
    out.push(0);
    let xport = addr.port() ^ ((STUN_MAGIC_COOKIE >> 16) as u16);
    match addr.ip() {
        IpAddr::V4(v4) => {
            out.push(0x01);
            out.extend_from_slice(&xport.to_be_bytes());
            let ip_u32 = u32::from(v4) ^ STUN_MAGIC_COOKIE;
            out.extend_from_slice(&ip_u32.to_be_bytes());
        }
        IpAddr::V6(v6) => {
            out.push(0x02);
            out.extend_from_slice(&xport.to_be_bytes());
            let mut mask = [0u8; 16];
            mask[..4].copy_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
            mask[4..16].copy_from_slice(tx_id);
            let mut oct = v6.octets();
            for i in 0..16 {
                oct[i] ^= mask[i];
            }
            out.extend_from_slice(&oct);
        }
    }
    out
}

fn decode_xor_addr(val: &[u8], tx_id: &[u8; 12]) -> Option<SocketAddr> {
    if val.len() < 8 {
        return None;
    }
    let family = val[1];
    let port = u16::from_be_bytes([val[2], val[3]]) ^ ((STUN_MAGIC_COOKIE >> 16) as u16);
    match family {
        0x01 if val.len() >= 8 => {
            let ip_u32 = u32::from_be_bytes([val[4], val[5], val[6], val[7]]) ^ STUN_MAGIC_COOKIE;
            Some(SocketAddr::new(IpAddr::V4(Ipv4Addr::from(ip_u32)), port))
        }
        0x02 if val.len() >= 20 => {
            let mut mask = [0u8; 16];
            mask[..4].copy_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
            mask[4..16].copy_from_slice(tx_id);
            let mut oct = [0u8; 16];
            for i in 0..16 {
                oct[i] = val[4 + i] ^ mask[i];
            }
            Some(SocketAddr::new(IpAddr::V6(Ipv6Addr::from(oct)), port))
        }
        _ => None,
    }
}

fn build_allocate_request(tx_id: &[u8; 12], auth: Option<&TurnAuth<'_>>) -> Vec<u8> {
    let mut pkt = Vec::with_capacity(128);
    pkt.extend_from_slice(&METHOD_ALLOCATE_REQ.to_be_bytes());
    pkt.extend_from_slice(&0u16.to_be_bytes());
    pkt.extend_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
    pkt.extend_from_slice(tx_id);

    // REQUESTED-TRANSPORT: UDP (17)
    push_attr(&mut pkt, ATTR_REQUESTED_TRANSPORT, &[17, 0, 0, 0]);

    if let Some(a) = auth {
        push_attr(&mut pkt, ATTR_USERNAME, a.username.as_bytes());
        push_attr(&mut pkt, ATTR_REALM, a.realm.as_bytes());
        push_attr(&mut pkt, ATTR_NONCE, a.nonce.as_bytes());

        // RFC 5389 §15.4: length field includes MESSAGE-INTEGRITY (24 bytes) before HMAC
        let body_len_with_mi = (pkt.len() - 20 + 24) as u16;
        pkt[2..4].copy_from_slice(&body_len_with_mi.to_be_bytes());
        let key_str = format!("{}:{}:{}", a.username, a.realm, a.password);
        let key = md5_digest(key_str.as_bytes());
        let mac = hmac_sha1(&key, &pkt);
        push_attr(&mut pkt, ATTR_MESSAGE_INTEGRITY, &mac);
    }

    let final_len = (pkt.len() - 20) as u16;
    pkt[2..4].copy_from_slice(&final_len.to_be_bytes());
    pkt
}

/// 构造 `CreatePermission` 请求（用于放行对端 IP）。
pub fn build_create_permission_request(tx_id: &[u8; 12], peer: SocketAddr) -> Vec<u8> {
    let mut pkt = Vec::with_capacity(64);
    pkt.extend_from_slice(&METHOD_CREATE_PERM_REQ.to_be_bytes());
    pkt.extend_from_slice(&0u16.to_be_bytes());
    pkt.extend_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
    pkt.extend_from_slice(tx_id);
    let xpeer = encode_xor_addr(peer, tx_id);
    push_attr(&mut pkt, ATTR_XOR_PEER_ADDRESS, &xpeer);
    let len = (pkt.len() - 20) as u16;
    pkt[2..4].copy_from_slice(&len.to_be_bytes());
    pkt
}

/// 编码 TURN Send Indication：`[STUN Header][XOR-PEER-ADDRESS][DATA]`。
pub fn encode_send_indication(peer: SocketAddr, payload: &[u8]) -> Vec<u8> {
    let tx_id = gen_tx_id(0x5EED);
    let mut pkt = Vec::with_capacity(48 + payload.len());
    pkt.extend_from_slice(&METHOD_SEND_IND.to_be_bytes());
    pkt.extend_from_slice(&0u16.to_be_bytes());
    pkt.extend_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
    pkt.extend_from_slice(&tx_id);
    let xpeer = encode_xor_addr(peer, &tx_id);
    push_attr(&mut pkt, ATTR_XOR_PEER_ADDRESS, &xpeer);
    push_attr(&mut pkt, ATTR_DATA, payload);
    let len = (pkt.len() - 20) as u16;
    pkt[2..4].copy_from_slice(&len.to_be_bytes());
    pkt
}

/// 解码 TURN Data Indication，返回 `(来源对端地址, 纯 QUIC 载荷)`。
pub fn decode_data_indication(pkt: &[u8]) -> Option<(SocketAddr, Vec<u8>)> {
    if pkt.len() < 20 {
        return None;
    }
    let msg_type = u16::from_be_bytes([pkt[0], pkt[1]]);
    if msg_type != METHOD_DATA_IND {
        return None;
    }
    let cookie = u32::from_be_bytes([pkt[4], pkt[5], pkt[6], pkt[7]]);
    if cookie != STUN_MAGIC_COOKIE {
        return None;
    }
    let tx_id: [u8; 12] = pkt[8..20].try_into().ok()?;
    let msg_len = u16::from_be_bytes([pkt[2], pkt[3]]) as usize;
    let end = (20 + msg_len).min(pkt.len());
    let mut pos = 20;
    let mut peer = None;
    let mut data = None;
    while pos + 4 <= end {
        let atype = u16::from_be_bytes([pkt[pos], pkt[pos + 1]]);
        let alen = u16::from_be_bytes([pkt[pos + 2], pkt[pos + 3]]) as usize;
        pos += 4;
        if pos + alen > end {
            break;
        }
        let val = &pkt[pos..pos + alen];
        if atype == ATTR_XOR_PEER_ADDRESS {
            peer = decode_xor_addr(val, &tx_id);
        } else if atype == ATTR_DATA {
            data = Some(val.to_vec());
        }
        pos += (alen + 3) & !3;
    }
    Some((peer?, data?))
}

fn parse_stun_packet(pkt: &[u8]) -> Option<ParsedStun> {
    if pkt.len() < 20 {
        return None;
    }
    let cookie = u32::from_be_bytes([pkt[4], pkt[5], pkt[6], pkt[7]]);
    if cookie != STUN_MAGIC_COOKIE {
        return None;
    }
    let msg_type = u16::from_be_bytes([pkt[0], pkt[1]]);
    let msg_len = u16::from_be_bytes([pkt[2], pkt[3]]) as usize;
    let tx_id: [u8; 12] = pkt[8..20].try_into().ok()?;
    let end = (20 + msg_len).min(pkt.len());
    let mut out = ParsedStun {
        msg_type,
        ..Default::default()
    };
    let mut pos = 20;
    while pos + 4 <= end {
        let atype = u16::from_be_bytes([pkt[pos], pkt[pos + 1]]);
        let alen = u16::from_be_bytes([pkt[pos + 2], pkt[pos + 3]]) as usize;
        pos += 4;
        if pos + alen > end {
            break;
        }
        let val = &pkt[pos..pos + alen];
        match atype {
            ATTR_XOR_RELAYED_ADDRESS => out.relayed_addr = decode_xor_addr(val, &tx_id),
            ATTR_XOR_MAPPED_ADDRESS => out.mapped_addr = decode_xor_addr(val, &tx_id),
            ATTR_LIFETIME if val.len() >= 4 => {
                out.lifetime_secs = Some(u32::from_be_bytes([val[0], val[1], val[2], val[3]]));
            }
            ATTR_ERROR_CODE if val.len() >= 4 => {
                let class = u16::from(val[2] & 0x07);
                let number = u16::from(val[3]);
                out.error_code = Some(class * 100 + number);
            }
            ATTR_REALM => out.realm = Some(String::from_utf8_lossy(val).into_owned()),
            ATTR_NONCE => out.nonce = Some(String::from_utf8_lossy(val).into_owned()),
            _ => {}
        }
        pos += (alen + 3) & !3;
    }
    Some(out)
}

// ── RFC 1321 MD5（仅用于 TURN 长期凭证密钥派生） ──

fn md5_digest(input: &[u8]) -> [u8; 16] {
    const S: [u32; 64] = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5,
        9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10,
        15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K: [u32; 64] = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613,
        0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193,
        0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d,
        0x02441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
        0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122,
        0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa,
        0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244,
        0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb,
        0xeb86d391,
    ];
    let mut msg = input.to_vec();
    let bit_len = (input.len() as u64) * 8;
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_le_bytes());

    let (mut a0, mut b0, mut c0, mut d0) =
        (0x67452301u32, 0xefcdab89u32, 0x98badcfeu32, 0x10325476u32);
    for chunk in msg.chunks_exact(64) {
        let mut m = [0u32; 16];
        for (i, w) in m.iter_mut().enumerate() {
            *w = u32::from_le_bytes(chunk[i * 4..i * 4 + 4].try_into().unwrap());
        }
        let (mut a, mut b, mut c, mut d) = (a0, b0, c0, d0);
        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | ((!b) & d), i),
                16..=31 => ((d & b) | ((!d) & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | (!d)), (7 * i) % 16),
            };
            let tmp = d;
            d = c;
            c = b;
            b = b.wrapping_add(
                a.wrapping_add(f)
                    .wrapping_add(K[i])
                    .wrapping_add(m[g])
                    .rotate_left(S[i]),
            );
            a = tmp;
        }
        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }
    let mut out = [0u8; 16];
    out[0..4].copy_from_slice(&a0.to_le_bytes());
    out[4..8].copy_from_slice(&b0.to_le_bytes());
    out[8..12].copy_from_slice(&c0.to_le_bytes());
    out[12..16].copy_from_slice(&d0.to_le_bytes());
    out
}

// ── RFC 3174 SHA-1 & HMAC-SHA1（仅用于 STUN/TURN MESSAGE-INTEGRITY） ──

fn sha1_digest(input: &[u8]) -> [u8; 20] {
    let mut msg = input.to_vec();
    let bit_len = (input.len() as u64) * 8;
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    let mut h = [
        0x67452301u32,
        0xEFCDAB89,
        0x98BADCFE,
        0x10325476,
        0xC3D2E1F0,
    ];
    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes(chunk[i * 4..i * 4 + 4].try_into().unwrap());
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
    }
    let mut out = [0u8; 20];
    for (i, &word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_sha1(key: &[u8], data: &[u8]) -> [u8; 20] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        k_block[..20].copy_from_slice(&sha1_digest(key));
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5Cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }
    let mut inner = Vec::with_capacity(64 + data.len());
    inner.extend_from_slice(&ipad);
    inner.extend_from_slice(data);
    let inner_hash = sha1_digest(&inner);

    let mut outer = Vec::with_capacity(64 + 20);
    outer.extend_from_slice(&opad);
    outer.extend_from_slice(&inner_hash);
    sha1_digest(&outer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_turn_uri_variants() {
        let c1 = parse_turn_uri("turn:alice:s3cr3t@turn.example.com:3478").unwrap();
        assert_eq!(c1.username, "alice");
        assert_eq!(c1.password, "s3cr3t");
        assert_eq!(c1.host_port, "turn.example.com:3478");
        assert!(!c1.tls);

        let c2 = parse_turn_uri("turns:bob:pwd@coturn.corp.io").unwrap();
        assert_eq!(c2.host_port, "coturn.corp.io:5349");
        assert!(c2.tls);
    }

    #[test]
    fn send_and_data_indication_roundtrip() {
        let peer: SocketAddr = "203.0.113.5:21118".parse().unwrap();
        let mut pkt = encode_send_indication(peer, b"quic-encrypted-packet");
        // 将类型改为 DATA_IND 验证解码
        pkt[0..2].copy_from_slice(&METHOD_DATA_IND.to_be_bytes());
        let (decoded_peer, payload) = decode_data_indication(&pkt).unwrap();
        assert_eq!(decoded_peer, peer);
        assert_eq!(payload, b"quic-encrypted-packet");
    }

    #[tokio::test]
    async fn turn_allocate_401_challenge_and_success() -> anyhow::Result<()> {
        let mock = UdpSocket::bind("127.0.0.1:0").await?;
        let mock_addr = mock.local_addr()?;

        let srv = tokio::spawn(async move {
            let mut buf = [0u8; 1500];
            // 1) 首包无鉴权 → 回 401 + REALM + NONCE
            let (n1, from1) = mock.recv_from(&mut buf).await.unwrap();
            let tx1: [u8; 12] = buf[8..20].try_into().unwrap();
            assert_eq!(u16::from_be_bytes([buf[0], buf[1]]), METHOD_ALLOCATE_REQ);
            assert!(n1 >= 20);

            let mut err_pkt = Vec::new();
            err_pkt.extend_from_slice(&METHOD_ALLOCATE_ERR.to_be_bytes());
            err_pkt.extend_from_slice(&0u16.to_be_bytes());
            err_pkt.extend_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
            err_pkt.extend_from_slice(&tx1);
            push_attr(&mut err_pkt, ATTR_ERROR_CODE, &[0, 0, 4, 1]);
            push_attr(&mut err_pkt, ATTR_REALM, b"rd-coturn");
            push_attr(&mut err_pkt, ATTR_NONCE, b"nonce-12345");
            let l1 = (err_pkt.len() - 20) as u16;
            err_pkt[2..4].copy_from_slice(&l1.to_be_bytes());
            mock.send_to(&err_pkt, from1).await.unwrap();

            // 2) 第二包带 USERNAME/REALM/NONCE/MESSAGE-INTEGRITY → 回 200 OK + XOR-RELAYED-ADDRESS
            let (n2, from2) = mock.recv_from(&mut buf).await.unwrap();
            assert!(n2 > n1);
            let tx2: [u8; 12] = buf[8..20].try_into().unwrap();
            let relayed: SocketAddr = "198.51.100.42:49152".parse().unwrap();

            let mut ok_pkt = Vec::new();
            ok_pkt.extend_from_slice(&METHOD_ALLOCATE_OK.to_be_bytes());
            ok_pkt.extend_from_slice(&0u16.to_be_bytes());
            ok_pkt.extend_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
            ok_pkt.extend_from_slice(&tx2);
            let xrel = encode_xor_addr(relayed, &tx2);
            push_attr(&mut ok_pkt, ATTR_XOR_RELAYED_ADDRESS, &xrel);
            push_attr(&mut ok_pkt, ATTR_LIFETIME, &600u32.to_be_bytes());
            let l2 = (ok_pkt.len() - 20) as u16;
            ok_pkt[2..4].copy_from_slice(&l2.to_be_bytes());
            mock.send_to(&ok_pkt, from2).await.unwrap();
        });

        let cfg = parse_turn_uri(&format!("turn:rduser:rdpass@{mock_addr}"))?;
        let res = probe_turn_allocate(&cfg, Duration::from_secs(2)).await?;
        assert!(res.authenticated);
        assert_eq!(
            res.relayed_addr,
            "198.51.100.42:49152".parse::<SocketAddr>()?
        );
        assert_eq!(res.lifetime_secs, 600);
        srv.await?;
        Ok(())
    }

    #[tokio::test]
    async fn turn_tcp_allocate_401_challenge_and_success() -> anyhow::Result<()> {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let mock_addr = listener.local_addr()?;

        let srv = tokio::spawn(async move {
            let (mut s, _) = listener.accept().await.unwrap();
            let mut hdr = [0u8; 20];
            s.read_exact(&mut hdr).await.unwrap();
            let len1 = u16::from_be_bytes([hdr[2], hdr[3]]) as usize;
            let mut body1 = vec![0u8; (len1 + 3) & !3];
            s.read_exact(&mut body1).await.unwrap();
            let tx1: [u8; 12] = hdr[8..20].try_into().unwrap();

            let mut err_pkt = Vec::new();
            err_pkt.extend_from_slice(&METHOD_ALLOCATE_ERR.to_be_bytes());
            err_pkt.extend_from_slice(&0u16.to_be_bytes());
            err_pkt.extend_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
            err_pkt.extend_from_slice(&tx1);
            push_attr(&mut err_pkt, ATTR_ERROR_CODE, &[0, 0, 4, 1]);
            push_attr(&mut err_pkt, ATTR_REALM, b"corp-turn");
            push_attr(&mut err_pkt, ATTR_NONCE, b"tcp-nonce");
            let l1 = (err_pkt.len() - 20) as u16;
            err_pkt[2..4].copy_from_slice(&l1.to_be_bytes());
            s.write_all(&err_pkt).await.unwrap();

            s.read_exact(&mut hdr).await.unwrap();
            let len2 = u16::from_be_bytes([hdr[2], hdr[3]]) as usize;
            let mut body2 = vec![0u8; (len2 + 3) & !3];
            s.read_exact(&mut body2).await.unwrap();
            let tx2: [u8; 12] = hdr[8..20].try_into().unwrap();

            let relayed: SocketAddr = "203.0.113.88:50000".parse().unwrap();
            let mut ok_pkt = Vec::new();
            ok_pkt.extend_from_slice(&METHOD_ALLOCATE_OK.to_be_bytes());
            ok_pkt.extend_from_slice(&0u16.to_be_bytes());
            ok_pkt.extend_from_slice(&STUN_MAGIC_COOKIE.to_be_bytes());
            ok_pkt.extend_from_slice(&tx2);
            let xrel = encode_xor_addr(relayed, &tx2);
            push_attr(&mut ok_pkt, ATTR_XOR_RELAYED_ADDRESS, &xrel);
            push_attr(&mut ok_pkt, ATTR_LIFETIME, &900u32.to_be_bytes());
            let l2 = (ok_pkt.len() - 20) as u16;
            ok_pkt[2..4].copy_from_slice(&l2.to_be_bytes());
            s.write_all(&ok_pkt).await.unwrap();
        });

        let cfg = parse_turn_uri(&format!("turn:corp:pass@{mock_addr}?transport=tcp"))?;
        assert!(cfg.tcp);
        let res = probe_turn_allocate(&cfg, Duration::from_secs(2)).await?;
        assert!(res.authenticated);
        assert_eq!(
            res.relayed_addr,
            "203.0.113.88:50000".parse::<SocketAddr>()?
        );
        assert_eq!(res.lifetime_secs, 900);
        srv.await?;
        Ok(())
    }
}

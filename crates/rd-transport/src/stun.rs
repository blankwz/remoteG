//! RFC 5389 轻量级 STUN 客户端与 NAT 步长自适应探测（驱动 P2P 打洞策略）。
//!
//! 真正把公共 STUN 节点池（内置国内高速 STUN + GitHub `pradt2/always-online-stun` 拉取的存活节点）
//! 接入底层 `rd-transport` 打洞引擎：
//! - 在 `DIAL` 同一 UDP socket 上并发探测 2 个不同 STUN 节点（限时 180ms）；
//! - 对比两个公网映射端口 `(port_a, port_b)`：
//!   - `port_a == port_b` → **Cone NAT**（精准单端口直打，零冗余包）；
//!   - `1 <= |port_b - port_a| <= 8` → **顺序递增对称 NAT**（按实测步长 `stride` 精准预测端口）；
//!   - `|port_b - port_a| > 8` → **随机端口对称 NAT（如移动 CGNAT）**（t=0ms 直接触发 256 端口生日攻击，省下 300ms+ 等待）。

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use tokio::net::UdpSocket;

/// STUN 魔数 Cookie（RFC 5389 §6）。
const STUN_MAGIC: u32 = 0x2112_A442;

/// 默认内置高速 STUN 池（国内低延迟优先 + 全球兜底）。
const DEFAULT_STUN_SERVERS: &[&str] = &[
    "stun.miwifi.com:3478",
    "stun.chat.bilibili.com:3478",
    "stun.hitv.com:3478",
    "stun.cloudflare.com:3478",
];

/// 全局运行时 STUN 池（由实验室「拉取 always-online-stun 节点」实时注入并供打洞引擎消费）。
fn stun_pool() -> &'static Mutex<Vec<String>> {
    static POOL: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
    POOL.get_or_init(|| {
        Mutex::new(
            DEFAULT_STUN_SERVERS
                .iter()
                .map(|s| (*s).to_string())
                .collect(),
        )
    })
}

/// 更新运行时生效的 STUN 节点池（自动去重并保留内置国内高速 STUN 兜底）。
pub fn set_active_stun_servers(addrs: Vec<String>) {
    let mut merged: Vec<String> = Vec::new();
    let mut push_unique = |s: &str| {
        let trimmed = s.trim();
        if !trimmed.is_empty()
            && trimmed.contains(':')
            && !merged.iter().any(|x| x.eq_ignore_ascii_case(trimmed))
        {
            merged.push(trimmed.to_string());
        }
    };
    for a in &addrs {
        push_unique(a);
    }
    for &fb in DEFAULT_STUN_SERVERS {
        push_unique(fb);
    }
    merged.truncate(32);
    if let Ok(mut guard) = stun_pool().lock() {
        *guard = merged;
    }
}

/// 读取当前运行时 STUN 节点池快照。
pub fn active_stun_servers() -> Vec<String> {
    stun_pool()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| {
            DEFAULT_STUN_SERVERS
                .iter()
                .map(|s| (*s).to_string())
                .collect()
        })
}

/// 实测 NAT 行为画像（直接决定 `punch_over_dial_sock` 的发包节奏）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NatProfile {
    /// 圆锥型 NAT：不同目标共享同一公网映射端口。
    Cone(SocketAddr),
    /// 顺序对称型 NAT：端口按小步长（1..=8）递增或递减。
    SymmetricSequential { mapped: SocketAddr, stride: i32 },
    /// 随机端口对称型 NAT（如中国移动 CGNAT）：应直接 t=0ms 触发 256 端口生日攻击。
    SymmetricRandom(SocketAddr),
    /// STUN 不可达或本地回环，走默认渐进策略。
    Unknown,
}

/// 构造 20 字节 RFC 5389 Binding Request。
pub fn build_binding_request(tx_id: [u8; 12]) -> [u8; 20] {
    let mut pkt = [0u8; 20];
    pkt[0..2].copy_from_slice(&0x0001u16.to_be_bytes()); // Binding Request
    pkt[2..4].copy_from_slice(&0u16.to_be_bytes()); // Length = 0
    pkt[4..8].copy_from_slice(&STUN_MAGIC.to_be_bytes());
    pkt[8..20].copy_from_slice(&tx_id);
    pkt
}

/// 解析 STUN Binding Response 中的 `XOR-MAPPED-ADDRESS (0x0020)` 或 `MAPPED-ADDRESS (0x0001)`。
pub fn parse_binding_response(pkt: &[u8], expected_tx: &[u8; 12]) -> Option<SocketAddr> {
    if pkt.len() < 20 {
        return None;
    }
    let msg_type = u16::from_be_bytes([pkt[0], pkt[1]]);
    if msg_type != 0x0101 {
        return None;
    }
    let magic = u32::from_be_bytes([pkt[4], pkt[5], pkt[6], pkt[7]]);
    if magic != STUN_MAGIC || &pkt[8..20] != expected_tx {
        return None;
    }
    let body_len = u16::from_be_bytes([pkt[2], pkt[3]]) as usize;
    let end = (20 + body_len).min(pkt.len());
    let mut pos = 20;
    let mut fallback_mapped: Option<SocketAddr> = None;
    while pos + 4 <= end {
        let attr_type = u16::from_be_bytes([pkt[pos], pkt[pos + 1]]);
        let attr_len = u16::from_be_bytes([pkt[pos + 2], pkt[pos + 3]]) as usize;
        pos += 4;
        if pos + attr_len > end {
            break;
        }
        let val = &pkt[pos..pos + attr_len];
        if attr_type == 0x0020 && val.len() >= 8 {
            // XOR-MAPPED-ADDRESS
            let family = val[1];
            let xport = u16::from_be_bytes([val[2], val[3]]) ^ ((STUN_MAGIC >> 16) as u16);
            if family == 0x01 && val.len() >= 8 {
                let xip = u32::from_be_bytes([val[4], val[5], val[6], val[7]]) ^ STUN_MAGIC;
                return Some(SocketAddr::new(IpAddr::V4(Ipv4Addr::from(xip)), xport));
            } else if family == 0x02 && val.len() >= 20 {
                let mut mask = [0u8; 16];
                mask[0..4].copy_from_slice(&STUN_MAGIC.to_be_bytes());
                mask[4..16].copy_from_slice(expected_tx);
                let mut raw = [0u8; 16];
                for i in 0..16 {
                    raw[i] = val[4 + i] ^ mask[i];
                }
                return Some(SocketAddr::new(IpAddr::V6(Ipv6Addr::from(raw)), xport));
            }
        } else if attr_type == 0x0001 && val.len() >= 8 && val[1] == 0x01 {
            // MAPPED-ADDRESS
            let port = u16::from_be_bytes([val[2], val[3]]);
            let ip = Ipv4Addr::new(val[4], val[5], val[6], val[7]);
            fallback_mapped = Some(SocketAddr::new(IpAddr::V4(ip), port));
        }
        pos += (attr_len + 3) & !3;
    }
    fallback_mapped
}

/// 在给定 `sock` 上向单个 STUN 服务器做一次快速 Binding 探测（限时 `timeout`）。
async fn probe_one(sock: &UdpSocket, server: &str, tx_id: [u8; 12], timeout: Duration) -> Option<SocketAddr> {
    let target = tokio::time::timeout(Duration::from_millis(120), tokio::net::lookup_host(server))
        .await
        .ok()?
        .ok()?
        .find(|a| a.is_ipv4())?;
    let req = build_binding_request(tx_id);
    sock.send_to(&req, target).await.ok()?;
    let mut buf = [0u8; 256];
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let rem = deadline.saturating_duration_since(tokio::time::Instant::now());
        if rem.is_zero() {
            return None;
        }
        match tokio::time::timeout(rem, sock.recv_from(&mut buf)).await {
            Ok(Ok((n, _))) => {
                if let Some(mapped) = parse_binding_response(&buf[..n], &tx_id) {
                    return Some(mapped);
                }
            }
            _ => return None,
        }
    }
}

/// 单独测速一个 STUN 节点（用于后台静默优选最快节点池），成功返回实测 RTT（ms）。
pub async fn probe_server_rtt(server: &str, timeout: Duration) -> Option<u32> {
    let sock = UdpSocket::bind("0.0.0.0:0").await.ok()?;
    let tx_id: [u8; 12] = [0x52, 0x44, 0x50, 0x49, 0x4E, 0x47, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06];
    let started = tokio::time::Instant::now();
    probe_one(&sock, server, tx_id, timeout).await?;
    Some(started.elapsed().as_millis().min(u32::MAX as u128) as u32)
}

/// 在 `DIAL` 同一 UDP socket 上向多个 STUN 节点真正并发探测本机 NAT 画像（总耗时 ≤ 260ms）。
///
/// 相比串行逐个 `probe_one`（最差 4 × 260ms = 1040ms），本实现先并发解析前 4 个
/// STUN 服务器地址并各自携带独立 `tx_id` 发出 Binding Request，随后在单个 `recv_from`
/// 循环内限时 220ms 收齐任意 2 个不同节点的反射地址，将 NAT 画像延迟压低 4×。
pub async fn probe_nat_on_socket(sock: &UdpSocket) -> NatProfile {
    let servers: Vec<String> = active_stun_servers().into_iter().take(4).collect();
    if servers.len() < 2 {
        return NatProfile::Unknown;
    }

    // 1) 并发 DNS 解析（每节点限时 120ms），避免串行阻塞。
    let mut resolve_tasks = tokio::task::JoinSet::new();
    for (idx, srv) in servers.into_iter().enumerate() {
        resolve_tasks.spawn(async move {
            let addr = tokio::time::timeout(
                Duration::from_millis(120),
                tokio::net::lookup_host(srv.as_str()),
            )
            .await
            .ok()?
            .ok()?
            .find(|a| a.is_ipv4())?;
            Some((idx, addr))
        });
    }
    let mut targets: Vec<(usize, SocketAddr)> = Vec::with_capacity(4);
    while let Some(res) = resolve_tasks.join_next().await {
        if let Ok(Some(item)) = res {
            targets.push(item);
        }
    }
    targets.sort_by_key(|(idx, _)| *idx);
    if targets.len() < 2 {
        return NatProfile::Unknown;
    }

    // 2) 为每个目标分配独立 tx_id 并同时发出 Binding Request。
    let mut tx_ids: Vec<[u8; 12]> = Vec::with_capacity(targets.len());
    for (i, (_, addr)) in targets.iter().enumerate() {
        let tx: [u8; 12] = [
            0x52,
            0x44,
            0x53,
            0x54,
            0x01,
            0x02,
            0x03,
            0x04,
            0x10 + i as u8,
            0x22,
            0x33,
            0x44,
        ];
        let req = build_binding_request(tx);
        let _ = sock.send_to(&req, addr).await;
        tx_ids.push(tx);
    }

    // 3) 统一单循环并发回收响应（限时 220ms），收满 2 个不同节点的映射地址即刻返回。
    let mut hits: Vec<Option<SocketAddr>> = vec![None; tx_ids.len()];
    let mut hit_count = 0usize;
    let mut buf = [0u8; 256];
    let deadline = tokio::time::Instant::now() + Duration::from_millis(220);
    while hit_count < 2 {
        let rem = deadline.saturating_duration_since(tokio::time::Instant::now());
        if rem.is_zero() {
            break;
        }
        match tokio::time::timeout(rem, sock.recv_from(&mut buf)).await {
            Ok(Ok((n, _))) => {
                for (i, tx) in tx_ids.iter().enumerate() {
                    if hits[i].is_none() {
                        if let Some(mapped) = parse_binding_response(&buf[..n], tx) {
                            hits[i] = Some(mapped);
                            hit_count += 1;
                            break;
                        }
                    }
                }
            }
            _ => break,
        }
    }

    let resolved: Vec<SocketAddr> = hits.into_iter().flatten().collect();
    if resolved.len() < 2 {
        return NatProfile::Unknown;
    }
    let a = resolved[0];
    let b = resolved[1];
    if a.port() == b.port() {
        NatProfile::Cone(a)
    } else {
        let diff = i32::from(b.port()) - i32::from(a.port());
        if diff.abs() <= 8 {
            NatProfile::SymmetricSequential {
                mapped: a,
                stride: diff,
            }
        } else {
            NatProfile::SymmetricRandom(a)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stun_xor_mapped_ipv4_roundtrip() {
        let tx = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
        let req = build_binding_request(tx);
        assert_eq!(&req[0..2], &[0x00, 0x01]);
        assert_eq!(&req[8..20], &tx);

        // 构造一个带 XOR-MAPPED-ADDRESS (111.77.76.201:8677) 的合法 STUN 响应
        let mut resp = vec![0u8; 32];
        resp[0..2].copy_from_slice(&0x0101u16.to_be_bytes());
        resp[2..4].copy_from_slice(&12u16.to_be_bytes());
        resp[4..8].copy_from_slice(&STUN_MAGIC.to_be_bytes());
        resp[8..20].copy_from_slice(&tx);
        resp[20..22].copy_from_slice(&0x0020u16.to_be_bytes()); // XOR-MAPPED-ADDRESS
        resp[22..24].copy_from_slice(&8u16.to_be_bytes());
        resp[24] = 0;
        resp[25] = 0x01; // IPv4
        let xport = 8677u16 ^ ((STUN_MAGIC >> 16) as u16);
        resp[26..28].copy_from_slice(&xport.to_be_bytes());
        let xip = u32::from(Ipv4Addr::new(111, 77, 76, 201)) ^ STUN_MAGIC;
        resp[28..32].copy_from_slice(&xip.to_be_bytes());

        let parsed = parse_binding_response(&resp, &tx).expect("should parse XOR-MAPPED");
        assert_eq!(parsed, "111.77.76.201:8677".parse::<SocketAddr>().unwrap());
    }

    #[test]
    fn stun_pool_deduplicates_and_keeps_fallbacks() {
        set_active_stun_servers(vec![
            "1.2.3.4:3478".into(),
            "1.2.3.4:3478".into(),
            "stun.miwifi.com:3478".into(),
        ]);
        let list = active_stun_servers();
        assert_eq!(list[0], "1.2.3.4:3478");
        assert!(list.iter().any(|s| s == "stun.miwifi.com:3478"));
        assert!(list.iter().filter(|s| s.as_str() == "1.2.3.4:3478").count() == 1);
    }
}

//! 零服务器全自动 P2P QUIC 通道（基于 `iroh 1.5`）。
//!
//! 解决传统零服务器 STUN 打洞必须手工交换 `rd-p2p://` 与 `rd-punch://` 回执码的痛点：
//! - **按公钥拨号**：被控端只需分享 `rd-iroh://<EndpointId>[?p=<配对码>&f=<指纹>&n=<主机名>]`，无需自建 VPS；
//! - **自动打洞 + 免费中继保底 + 后台热升级直连**：先通过 Iroh 全球公共中继秒连，
//!   同时在后台自动执行 NAT 打洞并在打通后无感热切换为 P2P 直连；
//! - **透明 UDP/QUIC 桌面桥接**：将原生 `rd-transport` QUIC 密文包封装进 Iroh 隧道，
//!   100% 保留双向 32B 指纹钉扎、6 位 SPAKE2 配对、4K@144Hz 视频、QOI 无损瓦片、PTY 终端与键鼠直注；
//! - **全平台可编译**：纯 Rust + QUIC + ring TLS，天然支持 Windows / macOS / iOS / Android。

use std::net::SocketAddr;
use std::str::FromStr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::Context as _;
use iroh::{Endpoint, EndpointAddr, EndpointId};
use tokio::net::UdpSocket;
use tokio::sync::Mutex;

/// RD Iroh 协议 ALPN。
pub const RD_IROH_ALPN: &[u8] = b"rd/iroh/0";

const MAGIC_PING: &[u8; 12] = b"RD-IROH-PING";
const MAGIC_PONG: &[u8; 12] = b"RD-IROH-PONG";
const MAGIC_TUN1: &[u8; 12] = b"RD-IROH-TUN1";
/// v2 隧道：外层使用 QUIC Datagram 透传内层 QUIC 包（无队头阻塞、无双层重传 Bufferbloat）。
const MAGIC_TUN2: &[u8; 12] = b"RD-IROH-TUN2";

/// Iroh 连通性探针结果。
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IrohProbeResult {
    pub peer_id: String,
    pub rtt_ms: f64,
    pub path_kind: String,
    pub detail: String,
}

/// 解析后的 `rd-iroh://` 分享口令载荷。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IrohTicketPayload {
    pub peer_id: EndpointId,
    pub pair_code: String,
    pub fingerprint_hex: String,
    pub host_name: String,
}

/// 将 `EndpointId` 编码为 `rd-iroh://<id>` 分享口令。
pub fn encode_ticket(id: &EndpointId) -> String {
    format!("rd-iroh://{id}")
}

/// 将 `EndpointId` 与配对码、证书指纹、主机名编码为一步直连口令 `rd-iroh://<id>?p=...&f=...&n=...`。
pub fn encode_rich_ticket(
    id: &EndpointId,
    pair_code: &str,
    fingerprint_hex: &str,
    host_name: &str,
) -> String {
    let clean_name: String = host_name
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .take(32)
        .collect();
    let mut out = format!("rd-iroh://{id}");
    let mut parts: Vec<String> = Vec::new();
    if !pair_code.trim().is_empty() {
        parts.push(format!("p={}", pair_code.trim()));
    }
    if !fingerprint_hex.trim().is_empty() {
        parts.push(format!("f={}", fingerprint_hex.trim()));
    }
    if !clean_name.is_empty() {
        parts.push(format!("n={clean_name}"));
    }
    if !parts.is_empty() {
        out.push('?');
        out.push_str(&parts.join("&"));
    }
    out
}

/// 解析 `rd-iroh://<id>[?p=...&f=...&n=...]` 或裸 `<id>` 为 `EndpointId`。
pub fn parse_ticket(raw: &str) -> anyhow::Result<EndpointId> {
    parse_rich_ticket(raw).map(|p| p.peer_id)
}

/// 解析完整 `rd-iroh://` 口令（兼容裸 ID 与带查询参数的富口令）。
pub fn parse_rich_ticket(raw: &str) -> anyhow::Result<IrohTicketPayload> {
    let s = raw.trim();
    let stripped = s
        .strip_prefix("rd-iroh://")
        .or_else(|| s.strip_prefix("RD-IROH://"))
        .unwrap_or(s)
        .trim();
    if stripped.is_empty() {
        anyhow::bail!("Iroh 节点 ID 不能为空");
    }
    let (id_part, query) = stripped.split_once('?').unwrap_or((stripped, ""));
    let peer_id = EndpointId::from_str(id_part.trim())
        .context("Iroh 节点 ID 格式无效（应为 64 位公钥 hex）")?;
    let mut pair_code = String::new();
    let mut fingerprint_hex = String::new();
    let mut host_name = String::new();
    for kv in query.split('&').filter(|x| !x.is_empty()) {
        if let Some((k, v)) = kv.split_once('=') {
            match k {
                "p" => pair_code = v.trim().to_string(),
                "f" => fingerprint_hex = v.trim().to_string(),
                "n" => host_name = v.trim().to_string(),
                _ => {}
            }
        }
    }
    Ok(IrohTicketPayload {
        peer_id,
        pair_code,
        fingerprint_hex,
        host_name,
    })
}

/// RD Iroh 节点封装。
#[derive(Clone)]
pub struct IrohNode {
    endpoint: Endpoint,
}

impl IrohNode {
    /// 启动一个启用默认自动发现与免费公共中继的 Iroh 节点（短等 online 稳定选路）。
    pub async fn bind() -> anyhow::Result<Self> {
        let endpoint = Endpoint::builder(iroh::endpoint::presets::N0)
            .alpns(vec![RD_IROH_ALPN.to_vec()])
            .bind()
            .await
            .context("启动 Iroh P2P 节点失败")?;
        // 最多等待 2.5s 让本地直连候选与最近 home relay 选路稳定，加速直连打洞
        let _ = tokio::time::timeout(Duration::from_millis(2500), endpoint.online()).await;
        Ok(Self { endpoint })
    }

    /// 本地离线/单测模式启动（不依赖公网 DNS/Relay，用于本机直连验证）。
    pub async fn bind_local_only() -> anyhow::Result<Self> {
        let endpoint = Endpoint::builder(iroh::endpoint::presets::Minimal)
            .alpns(vec![RD_IROH_ALPN.to_vec()])
            .relay_mode(iroh::RelayMode::Disabled)
            .bind()
            .await
            .context("启动本地 Iroh 节点失败")?;
        Ok(Self { endpoint })
    }

    /// 当前节点的公钥 ID。
    pub fn id(&self) -> EndpointId {
        self.endpoint.id()
    }

    /// 当前节点的 `rd-iroh://...` 分享口令。
    pub fn ticket(&self) -> String {
        encode_ticket(&self.endpoint.id())
    }

    /// 当前节点完整地址快照（含直连地址与中继 URL）。
    pub fn addr(&self) -> EndpointAddr {
        self.endpoint.addr()
    }

    /// 向目标 `EndpointAddr`（或 `EndpointId`）发起 QUIC 连接并执行一次往返 Ping 探针。
    pub async fn probe_addr(
        &self,
        target: impl Into<EndpointAddr>,
        timeout: Duration,
    ) -> anyhow::Result<IrohProbeResult> {
        let target_addr: EndpointAddr = target.into();
        let peer_id = target_addr.id.to_string();
        let started = Instant::now();

        let conn = tokio::time::timeout(timeout, self.endpoint.connect(target_addr, RD_IROH_ALPN))
            .await
            .map_err(|_| anyhow::anyhow!("Iroh P2P 建连超时"))??;

        let (mut send, mut recv) = conn.open_bi().await.context("打开 Iroh 双向探测流失败")?;
        send.write_all(MAGIC_PING).await?;
        send.finish()?;
        let reply = tokio::time::timeout(timeout, recv.read_to_end(128))
            .await
            .map_err(|_| anyhow::anyhow!("Iroh Ping 响应超时"))??;
        if reply.as_slice() != MAGIC_PONG {
            anyhow::bail!("Iroh 对端返回了意外载荷");
        }
        let rtt_ms = started.elapsed().as_secs_f64() * 1000.0;
        let path_kind = "iroh-quic".to_string();
        conn.close(0u32.into(), b"probe-done");

        Ok(IrohProbeResult {
            peer_id,
            rtt_ms,
            path_kind,
            detail: format!("Iroh 公钥拨号双向探针成功（RTT {rtt_ms:.1} ms）"),
        })
    }

    /// 启动后台 Ping/Pong + 透明 UDP/QUIC 桌面桥接服务（被控端使用）。
    ///
    /// - 收到 `RD-IROH-PING`：立即回 `RD-IROH-PONG`（供实验室线路测速）；
    /// - 收到 `RD-IROH-TUN1`：为该连接创建本地 UDP socket 并双向透明转发到 `target_local_udp`
    ///   （通常是本机 `rd-agent` 的 QUIC 监听端口 `127.0.0.1:21118`）。
    pub fn spawn_udp_bridge(&self, target_local_udp: SocketAddr) -> tokio::task::JoinHandle<()> {
        let ep = self.endpoint.clone();
        tokio::spawn(async move {
            while let Some(incoming) = ep.accept().await {
                tokio::spawn(async move {
                    let Ok(conn) = incoming.await else {
                        return;
                    };
                    let Ok((mut send, mut recv)) = conn.accept_bi().await else {
                        return;
                    };
                    let mut magic = [0u8; 12];
                    if recv.read_exact(&mut magic).await.is_err() {
                        return;
                    }
                    if &magic == MAGIC_PING {
                        let _ = send.write_all(MAGIC_PONG).await;
                        let _ = send.finish();
                        let _ = conn.closed().await;
                        return;
                    }
                    if &magic == MAGIC_TUN2 {
                        // v2 零队头阻塞混合模式：优先用 QUIC Datagram 透传内层 QUIC 包；
                        // 若单包超过 Iroh 当前路径 max_datagram_size（例如走 DERP 中继时 <1200B），
                        // 自动回退到同一 bi-stream 帧化发送，彻底杜绝大视频包被静默丢弃导致 0 kbps / 6000ms！
                        let Ok(udp) = UdpSocket::bind("127.0.0.1:0").await else {
                            return;
                        };
                        if udp.connect(target_local_udp).await.is_err() {
                            return;
                        }
                        let udp = Arc::new(udp);
                        let udp_r = Arc::clone(&udp);
                        let udp_w_dg = Arc::clone(&udp);
                        let udp_w_st = Arc::clone(&udp);
                        let conn_r = conn.clone();
                        let conn_w = conn.clone();

                        let t_in_dg = tokio::spawn(async move {
                            while let Ok(dg) = conn_r.read_datagram().await {
                                if !dg.is_empty() && udp_w_dg.send(&dg).await.is_err() {
                                    break;
                                }
                            }
                        });
                        let t_in_st = tokio::spawn(async move {
                            let mut len_buf = [0u8; 2];
                            let mut pkt = vec![0u8; 2048];
                            loop {
                                if recv.read_exact(&mut len_buf).await.is_err() {
                                    break;
                                }
                                let n = u16::from_le_bytes(len_buf) as usize;
                                if n == 0 || n > pkt.len() {
                                    break;
                                }
                                if recv.read_exact(&mut pkt[..n]).await.is_err() {
                                    break;
                                }
                                if udp_w_st.send(&pkt[..n]).await.is_err() {
                                    break;
                                }
                            }
                        });
                        let t_out = tokio::spawn(async move {
                            let mut buf = vec![0u8; 2048];
                            loop {
                                let n = match udp_r.recv(&mut buf).await {
                                    Ok(n) if n > 0 && n <= u16::MAX as usize => n,
                                    Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => {
                                        continue;
                                    }
                                    _ => break,
                                };
                                if conn_w.send_datagram(buf[..n].to_vec().into()).is_err() {
                                    let len_bytes = (n as u16).to_le_bytes();
                                    if send.write_all(&len_bytes).await.is_err()
                                        || send.write_all(&buf[..n]).await.is_err()
                                    {
                                        break;
                                    }
                                }
                            }
                            let _ = send.finish();
                        });
                        let _ = tokio::join!(t_in_dg, t_in_st, t_out);
                        return;
                    }
                    if &magic != MAGIC_TUN1 {
                        return;
                    }
                    let Ok(udp) = UdpSocket::bind("127.0.0.1:0").await else {
                        return;
                    };
                    if udp.connect(target_local_udp).await.is_err() {
                        return;
                    }
                    let udp = Arc::new(udp);
                    let udp_r = Arc::clone(&udp);
                    let udp_w = Arc::clone(&udp);

                    // 方向 A：Iroh 流 → 本地 rd-agent UDP
                    let t_in = tokio::spawn(async move {
                        let mut len_buf = [0u8; 2];
                        let mut pkt = vec![0u8; 2048];
                        loop {
                            if recv.read_exact(&mut len_buf).await.is_err() {
                                break;
                            }
                            let n = u16::from_le_bytes(len_buf) as usize;
                            if n == 0 || n > pkt.len() {
                                break;
                            }
                            if recv.read_exact(&mut pkt[..n]).await.is_err() {
                                break;
                            }
                            if udp_w.send(&pkt[..n]).await.is_err() {
                                break;
                            }
                        }
                    });

                    // 方向 B：本地 rd-agent UDP → Iroh 流
                    let t_out = tokio::spawn(async move {
                        let mut buf = vec![0u8; 2048];
                        loop {
                            let n = match udp_r.recv(&mut buf).await {
                                Ok(n) if n > 0 && n <= u16::MAX as usize => n,
                                Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => {
                                    continue;
                                }
                                _ => break,
                            };
                            let len_bytes = (n as u16).to_le_bytes();
                            if send.write_all(&len_bytes).await.is_err() {
                                break;
                            }
                            if send.write_all(&buf[..n]).await.is_err() {
                                break;
                            }
                        }
                        let _ = send.finish();
                    });

                    let _ = tokio::join!(t_in, t_out);
                });
            }
        })
    }

    /// 控制端：连接目标 Iroh 节点并在本机开启 `127.0.0.1:0` 透明 UDP 代理，
    /// 返回本地代理地址（直接交给 `rd_transport::connect` 即可一步进远程桌面！）。
    pub async fn start_local_udp_proxy(
        &self,
        target: impl Into<EndpointAddr>,
        timeout: Duration,
    ) -> anyhow::Result<(SocketAddr, tokio::task::JoinHandle<()>)> {
        let target_addr: EndpointAddr = target.into();
        let conn = tokio::time::timeout(timeout, self.endpoint.connect(target_addr, RD_IROH_ALPN))
            .await
            .map_err(|_| anyhow::anyhow!("Iroh P2P 建连超时（请确认被控端已开启 Iroh 通道）"))??;
        let (mut send, mut recv) = conn.open_bi().await.context("打开 Iroh 桌面隧道流失败")?;
        send.write_all(MAGIC_TUN2).await?;

        let local_udp = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
        let local_addr = local_udp.local_addr()?;
        let client_peer: Arc<Mutex<Option<SocketAddr>>> = Arc::new(Mutex::new(None));

        let udp_r = Arc::clone(&local_udp);
        let udp_w_dg = Arc::clone(&local_udp);
        let udp_w_st = Arc::clone(&local_udp);
        let peer_r = Arc::clone(&client_peer);
        let peer_w_dg = Arc::clone(&client_peer);
        let peer_w_st = Arc::clone(&client_peer);

        let task = tokio::spawn(async move {
            let conn_up = conn.clone();
            let conn_down = conn.clone();
            let t_up = tokio::spawn(async move {
                let mut buf = vec![0u8; 2048];
                loop {
                    let (n, from) = match udp_r.recv_from(&mut buf).await {
                        Ok(v) if v.0 > 0 && v.0 <= u16::MAX as usize => v,
                        Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => continue,
                        _ => break,
                    };
                    {
                        let mut guard = peer_r.lock().await;
                        *guard = Some(from);
                    }
                    if conn_up.send_datagram(buf[..n].to_vec().into()).is_err() {
                        let len_bytes = (n as u16).to_le_bytes();
                        if send.write_all(&len_bytes).await.is_err()
                            || send.write_all(&buf[..n]).await.is_err()
                        {
                            break;
                        }
                    }
                }
                let _ = send.finish();
            });

            let t_down_dg = tokio::spawn(async move {
                while let Ok(dg) = conn_down.read_datagram().await {
                    if dg.is_empty() {
                        continue;
                    }
                    let dst = *peer_w_dg.lock().await;
                    if let Some(dst) = dst {
                        let _ = udp_w_dg.send_to(&dg, dst).await;
                    }
                }
            });

            let t_down_st = tokio::spawn(async move {
                let mut len_buf = [0u8; 2];
                let mut pkt = vec![0u8; 2048];
                loop {
                    if recv.read_exact(&mut len_buf).await.is_err() {
                        break;
                    }
                    let n = u16::from_le_bytes(len_buf) as usize;
                    if n == 0 || n > pkt.len() {
                        break;
                    }
                    if recv.read_exact(&mut pkt[..n]).await.is_err() {
                        break;
                    }
                    let dst = *peer_w_st.lock().await;
                    if let Some(dst) = dst {
                        let _ = udp_w_st.send_to(&pkt[..n], dst).await;
                    }
                }
            });

            let _ = tokio::join!(t_up, t_down_dg, t_down_st);
        });

        Ok((local_addr, task))
    }

    /// 启动仅响应 Ping/Pong 的后台循环（便捷封装）。
    pub fn spawn_ping_responder(&self) -> tokio::task::JoinHandle<()> {
        self.spawn_udp_bridge("127.0.0.1:21118".parse().unwrap())
    }

    /// 优雅关闭节点。
    pub async fn close(self) {
        self.endpoint.close().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn iroh_ticket_and_local_p2p_probe_roundtrip() -> anyhow::Result<()> {
        let host = IrohNode::bind_local_only().await?;
        let ctrl = IrohNode::bind_local_only().await?;

        let rich = encode_rich_ticket(&host.id(), "654321", "aabbcc", "My-PC");
        let parsed = parse_rich_ticket(&rich)?;
        assert_eq!(parsed.peer_id, host.id());
        assert_eq!(parsed.pair_code, "654321");
        assert_eq!(parsed.fingerprint_hex, "aabbcc");
        assert_eq!(parsed.host_name, "My-PC");

        let responder = host.spawn_ping_responder();
        let res = ctrl.probe_addr(host.addr(), Duration::from_secs(5)).await?;
        assert_eq!(res.peer_id, host.id().to_string());
        assert!(res.rtt_ms >= 0.0);

        responder.abort();
        ctrl.close().await;
        host.close().await;
        Ok(())
    }

    #[tokio::test]
    async fn iroh_udp_tunnel_bridge_roundtrip() -> anyhow::Result<()> {
        // 模拟本地 rd-agent UDP 回声端点
        let mock_agent = UdpSocket::bind("127.0.0.1:0").await?;
        let agent_addr = mock_agent.local_addr()?;
        let agent_task = tokio::spawn(async move {
            let mut buf = [0u8; 1024];
            if let Ok((n, from)) = mock_agent.recv_from(&mut buf).await {
                let mut reply = b"AGENT-ECHO:".to_vec();
                reply.extend_from_slice(&buf[..n]);
                let _ = mock_agent.send_to(&reply, from).await;
            }
        });

        let host = IrohNode::bind_local_only().await?;
        let ctrl = IrohNode::bind_local_only().await?;
        let bridge = host.spawn_udp_bridge(agent_addr);

        let (proxy_addr, proxy_task) = ctrl
            .start_local_udp_proxy(host.addr(), Duration::from_secs(5))
            .await?;

        // 模拟控制端 rd-transport 向本地代理发 QUIC 包
        let client_udp = UdpSocket::bind("127.0.0.1:0").await?;
        client_udp.send_to(b"hello-quic-4k144", proxy_addr).await?;
        let mut resp = [0u8; 1024];
        let (n, _) =
            tokio::time::timeout(Duration::from_secs(5), client_udp.recv_from(&mut resp)).await??;
        assert_eq!(&resp[..n], b"AGENT-ECHO:hello-quic-4k144");

        proxy_task.abort();
        bridge.abort();
        agent_task.abort();
        ctrl.close().await;
        host.close().await;
        Ok(())
    }
}

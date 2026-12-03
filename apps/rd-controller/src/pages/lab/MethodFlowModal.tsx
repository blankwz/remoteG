/**
 * 连接方式「节点拓扑图」与「流程说明」弹窗：
 * 用「控制端 → 发现/信令服务 → NAT 打洞分支（直连 vs 中转保底）→ 目标端」可视化 SVG 节点图
 * 替代大段文字，悬停或点击任意节点即显示该节点的职责与故障排查建议。
 */
import { useEffect, useState } from "react";
import type { SchemeFamilyId } from "./schemes";
import styles from "../Lab.module.css";

export type TopoNodeKey = "ctrl" | "service" | "punch" | "target";
export type TopologySchemeId = SchemeFamilyId | "waystation";

export interface TopoNodeInfo {
  label: string;
  sub: string;
  badge: string;
  role: string;
  what: string;
  fix: string;
}

export interface MethodTopologySpec {
  id: TopologySchemeId;
  shortName: string;
  title: string;
  formula: string;
  signalLabel: string;
  punchLabel: string;
  fallbackLabel: string;
  consoleDirectName: string;
  consoleRelayName: string;
  hasRelayFallback: boolean;
  isTunnelOnly?: boolean;
  nodes: Record<TopoNodeKey, TopoNodeInfo>;
}

export const METHOD_TOPOLOGIES: Record<TopologySchemeId, MethodTopologySpec> = {
  waystation: {
    id: "waystation",
    shortName: "中间站 + 公共打洞",
    title: "《中间站》(Waystation) · 免费纯发现 + 多路赛马打洞（零 VPS 成本）",
    formula: "控制端 ──► 中间站 (免费 CF 房间找人) ──► [Wave 0: LAN/公网IPv6/EasyTier · Wave 1: Iroh/STUN 打洞] ──► 目标端",
    signalLabel: "中间站（免费 CF Workers 专属房间）",
    punchLabel: "LAN / 公网 IPv6 直连 + Iroh / STUN 并发赛马",
    fallbackLabel: "Iroh / EasyTier 公共中继（零成本保底）",
    consoleDirectName: "中间站发现 · LAN/IPv6/P2P 极速直连",
    consoleRelayName: "中间站发现 · 公共中继保底（后台自动热升级）",
    hasRelayFallback: true,
    nodes: {
      ctrl: {
        label: "控制端",
        sub: "双击房间内设备",
        badge: "发起方",
        role: "错峰赛马 + 后台热升级",
        what: "无需手动复制口令！从中间站拿到对方全部候选后，Wave 0 零延迟直连 LAN / 公网 IPv6 / EasyTier，Wave 1 并发赛马 Iroh / STUN 打洞。",
        fix: "双击连不上：先确认双方加入了同一个中间站房间（且房间口令一致），被控端状态显示在线。",
      },
      service: {
        label: "《中间站》房间",
        sub: "免费 CF Workers · 纯找人",
        badge: "纯发现服务",
        role: "零成本媒人（不转发视频流）",
        what: "只负责登记在线设备列表、9 位短码与实时采集的全部候选地址（LAN/IPv6/Iroh/STUN/EasyTier），绝不消耗流量转发画面。",
        fix: "部署自己的免费中间站：在《中间站》页点一键部署 Cloudflare Workers，几分钟即拥有私人专属免费发现站。",
      },
      punch: {
        label: "错峰赛马 & 热升级",
        sub: "IPv6 0ms直连 + 公共打洞",
        badge: "极速选路",
        role: "核心分支判定节点",
        what: "国内宽带/5G 优先走公网 IPv6 0ms 免打洞直连；无 IPv6 时并发用优选 STUN / Iroh / EasyTier 打洞，连上后后台还持续测速热升级更快链路。",
        fix: "若两端无 IPv6 且均为严格对称 NAT 导致回落海外公共中继偏慢，可无缝叠加自建 rd-relay 作为高速保底。",
      },
      target: {
        label: "目标端",
        sub: "并发采集全部入口",
        badge: "目标电脑",
        role: "自动上报候选地址",
        what: "进入房间后并发采集本机 LAN、公网 IPv6、STUN 洞口、Iroh 口令与 EasyTier 虚拟 IP 并定时保活上报。",
        fix: "电脑换网后会自动刷新上报，无需重新配置。",
      },
    },
  },
  relay: {
    id: "relay",
    shortName: "自建中转 + 打洞",
    title: "自建中转 (rd-relay) · 先中转秒连 + 后台打洞热升级",
    formula: "控制端 ──► 自建 rd-relay (9位ID撮合) ──► [STUN 体检 + 生日攻击打洞] ──► 目标端",
    signalLabel: "自建 rd-relay（9 位 ID 挂号）",
    punchLabel: "同口直打 / 步长预测 / 生日攻击",
    fallbackLabel: "自建 rd-relay 转发（100% 可达）",
    consoleDirectName: "自建中转 (rd-relay) · P2P 直连（打洞成功）",
    consoleRelayName: "自建中转 (rd-relay) · 中转保底（打洞未通）",
    hasRelayFallback: true,
    nodes: {
      ctrl: {
        label: "控制端",
        sub: "你的电脑",
        badge: "发起方",
        role: "发起连接 · 后台驱动打洞",
        what: "输入对方 9 位 ID 发起连接；先接收中转画面实现 0.3 秒秒开，同时在后台自动用 STUN 体检并执行双向打洞。",
        fix: "连不上中转：检查本机能否访问中转 VPS 的 21118 端口，或核对对方 9 位 ID 是否输错。",
      },
      service: {
        label: "自建 rd-relay",
        sub: "9位ID媒人 + 保底中转",
        badge: "信令 / 中转",
        role: "找人撮合 & 0.3 秒保底转发",
        what: "记录被控端在线 9 位 ID，互相下发对方公网 IP:端口 与 IPv6 候选；打洞成功前先转发视频流，绝不黑屏。",
        fix: "部署后超时：请在云服务器安全组放行 UDP 21118 端口（SSH 一键部署已自动放行本机防火墙）。",
      },
      punch: {
        label: "NAT 体检 & 打洞",
        sub: "后台 STUN + 生日攻击",
        badge: "穿透分支",
        role: "核心分支判定节点",
        what: "后台自动用 2 个 STUN 测出 NAT 类型：锥形精准单口打洞；递增对称按步长扫射；移动随机 CGNAT 0ms 立即启动 64 口生日攻击。",
        fix: "全部打洞方案失败（走中转保底）：说明两端均为严格企业防火墙或禁 UDP 互访，系统已自动平稳走中转兜底，可在控制中心查看具体原因。",
      },
      target: {
        label: "目标端",
        sub: "被控电脑 (rd-agent)",
        badge: "目标电脑",
        role: "开机挂号 & 配合开洞",
        what: "开机后自动向自建中转注册 9 位 ID；收到呼叫后配合双向打洞，打通后直接向控制端直发视频流。",
        fix: "提示对方离线：确认被控端软件已启动，且两端填写的是同一个自建中转地址。",
      },
    },
  },
  p2p: {
    id: "p2p",
    shortName: "Iroh P2P 打洞",
    title: "P2P 打洞直连 · Iroh 公共引导服务 + 自动穿透",
    formula: "控制端 ──► Iroh 公共引导网 (公钥查址) ──► [QUIC NAT 打洞] ──► 目标端",
    signalLabel: "Iroh 公钥 DHT / 公共引导网",
    punchLabel: "Iroh QUIC 多路打洞 + 后台 STUN",
    fallbackLabel: "Iroh 公共 DERP 中继（海外）",
    consoleDirectName: "Iroh P2P 服务 · P2P 直连（打洞成功）",
    consoleRelayName: "Iroh P2P 服务 · 公共中继保底（打洞未通）",
    hasRelayFallback: true,
    nodes: {
      ctrl: {
        label: "控制端",
        sub: "粘贴 rd-iroh:// 口令",
        badge: "发起方",
        role: "发起方",
        what: "粘贴对方一次性公钥口令，零自建服务器、免回执码，直接向 Iroh 网络发起穿透拨号。",
        fix: "提示口令无效：确认完整复制了 rd-iroh:// 开头的整段口令，前后无多余空格。",
      },
      service: {
        label: "Iroh 公共引导网",
        sub: "公钥寻址 + 海外中继",
        badge: "公共信令",
        role: "零自建寻址 & 兜底中继",
        what: "按 Ed25519 公钥查找对方最新网络地址并协助交换候选；若打洞不通则由公共中继兜底转发。",
        fix: "延迟高或卡顿：公共中继位于海外，未打洞成功时延迟较高；国内长期使用推荐切「自建中转 + 打洞」。",
      },
      punch: {
        label: "QUIC NAT 打洞",
        sub: "并发多路热升级",
        badge: "穿透分支",
        role: "核心分支判定节点",
        what: "拿到对方公网/IPv6/内网候选后并发开洞，打通后立刻甩开海外中继切为点对点直连。",
        fix: "一直停留在公共中继：常见于移动 4G/5G 严格对称 NAT，建议改用带生日攻击的「自建中转」或「虚拟组网」。",
      },
      target: {
        label: "目标端",
        sub: "生成 Iroh 口令",
        badge: "目标电脑",
        role: "被控主机",
        what: "在被控端点击生成 Iroh 口令，自动向引导网注册当前地址，发给控制端即可。",
        fix: "重启或换网后口令可能变更，重新生成并发送一次即可。",
      },
    },
  },
  mesh: {
    id: "mesh",
    shortName: "虚拟组网 Mesh",
    title: "虚拟组网 (EasyTier / Tailscale / ZeroTier) · 引导协调 + 内核打洞",
    formula: "控制端 ──► 组网引导节点 (房间/账号) ──► [内核自动打洞] ──► 虚拟 IP ──► 目标端",
    signalLabel: "EasyTier 引导 / Tailscale 控制面",
    punchLabel: "组网内核自带双向打洞 (UDP/TCP/QUIC)",
    fallbackLabel: "组网公共中继 / 自建引导转发",
    consoleDirectName: "EasyTier / Tailscale · Mesh P2P 直连",
    consoleRelayName: "EasyTier / Tailscale · Mesh 中继转发",
    hasRelayFallback: true,
    nodes: {
      ctrl: {
        label: "控制端",
        sub: "虚拟 IP (10.126.x.1)",
        badge: "组网成员",
        role: "虚拟网成员",
        what: "加入同一房间口令或账号后，直接像在同局域网一样拨号对方的虚拟 IP。",
        fix: "扫不到对方：确认两端粘贴的是同一个 rd-et:// 房间口令，且 EasyTier 状态为「运行中」。",
      },
      service: {
        label: "组网引导 / 协调节点",
        sub: "EasyTier 引导 / TS DERP",
        badge: "引导 / 中继",
        role: "成员发现 & 兜底转发",
        what: "维护同房间全部在线电脑的虚拟 IP 名单并协调打洞；打不通时自动承担中继转发。",
        fix: "公共引导拥堵或掉线：在「节点与部署」用 SSH 1 分钟把 EasyTier 引导节点部署到自己的 VPS。",
      },
      punch: {
        label: "组网内核打洞",
        sub: "多协议自动穿透",
        badge: "穿透分支",
        role: "核心分支判定节点",
        what: "EasyTier / Tailscale 内核自动探测并打通端到端隧道，成功后不消耗引导节点带宽。",
        fix: "一直显示走中继：检查系统防火墙是否放行 easytier-core.exe 的 UDP 出入站。",
      },
      target: {
        label: "目标端",
        sub: "虚拟 IP (10.126.x.2)",
        badge: "目标电脑",
        role: "同网被控主机",
        what: "加入虚拟网拿到固定虚拟 IP，rd-agent 直接在该虚拟网段响应 21118 端口加密连接。",
        fix: "首次连接需核验 6 位一次性配对码，信任后永久免输。",
      },
    },
  },
  lan: {
    id: "lan",
    shortName: "局域网直连",
    title: "局域网直连 (LAN QUIC) · 零外部服务 · 4K@144Hz 极限画质",
    formula: "控制端 ──► 路由器内网 (mDNS 广播发现) ──► QUIC 原生直连 ──► 目标端",
    signalLabel: "局域网 UDP 广播 / mDNS",
    punchLabel: "无需打洞（同网段原生直达）",
    fallbackLabel: "无中转（跨网请切中转/组网）",
    consoleDirectName: "局域网直连 (LAN) · 原生直连（零中转）",
    consoleRelayName: "不经过中转",
    hasRelayFallback: false,
    nodes: {
      ctrl: {
        label: "控制端",
        sub: "192.168.x.x",
        badge: "发起方",
        role: "发起方",
        what: "自动接收局域网广播列出同网段电脑，或直接输入内网 IP 建立 200Mbps+ 高刷直连。",
        fix: "扫描不到对方：确认两台电脑连在同一路由器，且未开启「访客网络 / AP 隔离」。",
      },
      service: {
        label: "局域网路由器",
        sub: "内网交换 · 零公网",
        badge: "本地网络",
        role: "广播发现 & 高速内网交换",
        what: "仅在家庭/办公室内网直接转发，完全不经过任何外部服务器，延迟通常 < 2ms。",
        fix: "同路由器仍连不上：检查被控端 Windows 防火墙是否拦截 UDP 21118 端口。",
      },
      punch: {
        label: "原生直达（免打洞）",
        sub: "QUIC 4K@144Hz",
        badge: "高速直连",
        role: "零中转直连通道",
        what: "内网无 NAT 阻隔，直接跑满千兆网卡或 Wi-Fi 6，支持 4K@144Hz + QOI 文字无损。",
        fix: "若不在同一局域网，请改用「自建中转 + 打洞」或「虚拟组网」。",
      },
      target: {
        label: "目标端",
        sub: "192.168.x.y:21118",
        badge: "目标电脑",
        role: "同网被控主机",
        what: "定时广播主机名与内网 IP，收到连接后直接推流编码画面。",
        fix: "建议有线网口或 5GHz Wi-Fi 以获得最稳定的 144Hz 帧率。",
      },
    },
  },
  tunnel: {
    id: "tunnel",
    shortName: "固定隧道穿透",
    title: "轻量 / 无服务器穿透 (frp / CF Workers / DERP) · 固定公网入口",
    formula: "控制端 ──► 固定公网入口 (frps / CF / DERP) ──► 加密隧道转发 ──► 目标端",
    signalLabel: "固定域名 / 映射端口",
    punchLabel: "不打洞（纯隧道转发）",
    fallbackLabel: "全程走固定公网入口转发",
    consoleDirectName: "纯隧道模式（不走打洞）",
    consoleRelayName: "固定穿透隧道 (frp/CF/DERP) · 端到端加密转发",
    hasRelayFallback: true,
    isTunnelOnly: true,
    nodes: {
      ctrl: {
        label: "控制端",
        sub: "直连固定公网入口",
        badge: "发起方",
        role: "发起方",
        what: "直接拨号你配置的 frp 公网端口、Cloudflare Workers 域名或 DERP 地址。",
        fix: "连不上：先点击卡片里的「测试连通性」，检查域名或端口在当前网络是否可达。",
      },
      service: {
        label: "固定公网入口",
        sub: "frps / CF Workers / DERP",
        badge: "公网入口",
        role: "固定转发枢纽",
        what: "具备公网 IP 或 443/HTTPS 域名，把控制端的加密流量原样转发给已挂载的被控端。",
        fix: "带宽受限：取决于 frps 服务器带宽或 CF 免费线路；日常高画质优先用「自建中转 + 打洞」。",
      },
      punch: {
        label: "纯隧道转发（不打洞）",
        sub: "穿透 443 严格防火墙",
        badge: "强兼容",
        role: "端到端加密隧道",
        what: "不依赖 UDP 打洞，专治只放行 443/HTTPS 的严格公司内网；画面全程端到端加密。",
        fix: "中间节点无法解密画面与键鼠内容，安全性与直连一致。",
      },
      target: {
        label: "目标端",
        sub: "内网长连接挂载",
        badge: "目标电脑",
        role: "被控主机",
        what: "通过 frpc 映射 21118 端口或连接同一 Workers/DERP 地址常驻待命。",
        fix: "确认被控端 frpc 或对应中继地址配置一致且运行正常。",
      },
    },
  },
};

export function ConnectionTopologyDiagram({
  familyId,
  compact = false,
}: {
  familyId: TopologySchemeId;
  compact?: boolean;
}) {
  const spec = METHOD_TOPOLOGIES[familyId];
  const [selectedNode, setSelectedNode] = useState<TopoNodeKey>("punch");
  const [branch, setBranch] = useState<"all" | "direct" | "relay">("all");

  useEffect(() => {
    setSelectedNode("punch");
    setBranch("all");
  }, [familyId]);

  const showDirect = branch === "all" || branch === "direct";
  const showRelay = spec.hasRelayFallback && (branch === "all" || branch === "relay");
  const directOpacity = showDirect ? 1 : 0.16;
  const relayOpacity = showRelay ? 1 : 0.16;
  const info = spec.nodes[selectedNode];

  const renderNode = (key: TopoNodeKey, x: number, y: number, w: number, h: number, color: string) => {
    const n = spec.nodes[key];
    const active = selectedNode === key;
    return (
      <g
        key={key}
        style={{ cursor: "pointer" }}
        onClick={() => setSelectedNode(key)}
        onMouseEnter={() => setSelectedNode(key)}
      >
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={12}
          fill="#161d2e"
          stroke={active ? "#38bdf8" : color}
          strokeWidth={active ? 2.5 : 1.5}
        />
        <text x={x + w / 2} y={y + 24} textAnchor="middle" fill="#f8fafc" fontSize="13" fontWeight="700">
          {n.label}
        </text>
        <text x={x + w / 2} y={y + 44} textAnchor="middle" fill="#94a3b8" fontSize="11">
          {n.sub}
        </text>
        <rect x={x + 14} y={y + h - 24} width={w - 28} height={18} rx={9} fill="#0b1120" />
        <text x={x + w / 2} y={y + h - 12} textAnchor="middle" fill={color} fontSize="10" fontWeight="600">
          {n.badge}
        </text>
      </g>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontSize: 12, fontFamily: "var(--rd-font-mono)", color: "#7dd3fc" }}>
          {spec.formula}
        </div>
        {spec.hasRelayFallback && !spec.isTunnelOnly && (
          <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}>
            <span style={{ color: "#94a3b8" }}>分支演示：</span>
            {(
              [
                ["all", "全部路径"],
                ["direct", "打洞成功"],
                ["relay", "打洞失败(中转)"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={branch === k ? `${styles.btn} ${styles.btnPrimary}` : styles.btnGhost}
                style={{ padding: "2px 8px", fontSize: 11 }}
                onClick={() => setBranch(k)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* SVG 节点连线图（悬停/点击节点切换下方 Tooltip 详情） */}
      <div
        style={{
          width: "100%",
          overflowX: "auto",
          borderRadius: 10,
          background: "#0b1120",
          border: "1px solid rgba(148,163,184,0.2)",
          padding: compact ? "6px" : "10px",
        }}
      >
        <svg viewBox="0 0 880 282" style={{ width: "100%", minWidth: 640, height: "auto", display: "block" }}>
          <defs>
            <marker id={`arr-b-${familyId}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
            </marker>
            <marker id={`arr-g-${familyId}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
            </marker>
            <marker id={`arr-a-${familyId}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#fbbf24" />
            </marker>
          </defs>

          {/* 主线：控制端 -> 服务/信令 -> 打洞决策 */}
          <line x1="168" y1="136" x2="236" y2="136" stroke="#38bdf8" strokeWidth="2" markerEnd={`url(#arr-b-${familyId})`} />
          <text x="202" y="125" textAnchor="middle" fill="#38bdf8" fontSize="10">① 找人/查址</text>

          <line x1="408" y1="136" x2="476" y2="136" stroke="#38bdf8" strokeWidth="2" markerEnd={`url(#arr-b-${familyId})`} />
          <text x="442" y="125" textAnchor="middle" fill="#38bdf8" fontSize="10">② 交换候选</text>

          {/* 上方绿色分支：打洞成功直连 */}
          {!spec.isTunnelOnly && (
            <g opacity={directOpacity}>
              <path
                d="M 565 96 C 565 36, 745 36, 775 92"
                fill="none"
                stroke="#34d399"
                strokeWidth="2.5"
                strokeDasharray="6 4"
                markerEnd={`url(#arr-g-${familyId})`}
              />
              <rect x="588" y="20" width="178" height="22" rx="11" fill="rgba(16,185,129,0.16)" stroke="#34d399" strokeWidth="1" />
              <text x="677" y="35" textAnchor="middle" fill="#34d399" fontSize="11" fontWeight="700">
                ✓ 打洞成功：P2P 直连直飞
              </text>
            </g>
          )}

          {/* 下方琥珀色分支：打洞失败走中转保底 */}
          {spec.hasRelayFallback ? (
            <g opacity={relayOpacity}>
              <path
                d="M 565 176 C 565 242, 325 246, 325 180"
                fill="none"
                stroke="#fbbf24"
                strokeWidth="2"
                strokeDasharray="5 5"
                markerEnd={`url(#arr-a-${familyId})`}
              />
              <path
                d="M 355 180 C 420 264, 725 264, 775 180"
                fill="none"
                stroke="#fbbf24"
                strokeWidth="2.2"
                strokeDasharray="5 5"
                markerEnd={`url(#arr-a-${familyId})`}
              />
              <rect x="458" y="238" width="228" height="22" rx="11" fill="rgba(245,158,11,0.14)" stroke="#fbbf24" strokeWidth="1" />
              <text x="572" y="253" textAnchor="middle" fill="#fbbf24" fontSize="11" fontWeight="700">
                {spec.isTunnelOnly
                  ? "全程经固定公网入口端到端加密转发"
                  : "✗ 打洞全部失败：自动走中转服务器保底"}
              </text>
            </g>
          ) : (
            <g opacity={directOpacity}>
              <line x1="650" y1="136" x2="704" y2="136" stroke="#34d399" strokeWidth="2.5" markerEnd={`url(#arr-g-${familyId})`} />
            </g>
          )}

          {renderNode("ctrl", 18, 96, 150, 80, "#38bdf8")}
          {renderNode("service", 240, 96, 168, 80, "#fbbf24")}
          {renderNode("punch", 480, 96, 170, 80, "#34d399")}
          {renderNode("target", 708, 96, 154, 80, "#a78bfa")}
        </svg>
      </div>

      {/* 节点 Tooltip 详情面板（鼠标悬停或点击上方任意节点实时更新） */}
      <div
        role="region"
        aria-label="节点详细说明"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
          gap: 12,
          padding: "12px 14px",
          borderRadius: 10,
          background: "var(--rd-bg-deep)",
          border: "1px solid var(--rd-border)",
          fontSize: 12,
        }}
      >
        <div>
          <div style={{ fontSize: 11, color: "var(--rd-text-dim)" }}>当前节点（悬停/点击图上节点切换）</div>
          <div style={{ fontWeight: 700, fontSize: 13, marginTop: 3 }}>
            {info.label} · {info.sub}
          </div>
          <div style={{ fontSize: 11, color: "#38bdf8", marginTop: 2 }}>{info.role}</div>
        </div>
        <div>
          <div style={{ fontSize: 11, color: "var(--rd-text-dim)" }}>它是干什么的</div>
          <p style={{ margin: "3px 0 0", lineHeight: 1.55, color: "var(--rd-text)" }}>{info.what}</p>
        </div>
        <div>
          <div style={{ fontSize: 11, color: "var(--rd-text-dim)" }}>碰到问题如何解决</div>
          <p style={{ margin: "3px 0 0", lineHeight: 1.55, color: "#fbbf24" }}>{info.fix}</p>
        </div>
      </div>
    </div>
  );
}

interface MethodFlowModalProps {
  familyId: SchemeFamilyId | null;
  onClose: () => void;
}

export function MethodFlowModal({ familyId, onClose }: MethodFlowModalProps) {
  useEffect(() => {
    if (!familyId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [familyId, onClose]);

  if (!familyId) return null;
  const spec = METHOD_TOPOLOGIES[familyId];

  return (
    <div
      className={styles.flowModalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label={`${spec.shortName} · 节点拓扑流程说明`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.flowModalCard} style={{ width: "min(860px, 100%)" }}>
        <div className={styles.flowModalHead}>
          <div>
            <div className={styles.flowModalTitleRow}>
              <h3 className={styles.flowModalTitle}>{spec.title}</h3>
            </div>
            <p className={styles.flowDiscoverBox}>
              核心原则：<strong>中转/服务的最终目的是帮双方打洞直连</strong>；悬停或点击下方任意节点可查看职责与故障解法。
            </p>
          </div>
          <button type="button" className={styles.btnGhost} onClick={onClose} aria-label="关闭流程说明">
            关闭
          </button>
        </div>

        <div className={styles.flowModalBody}>
          <ConnectionTopologyDiagram familyId={familyId} />
        </div>
      </div>
    </div>
  );
}

/**
 * 连接方式「流程说明」弹窗：
 * 清晰拆解每种连接方式「如何发现/推测对方电脑」「有哪些节点参与」「一步步如何建连」。
 */
import { useEffect } from "react";
import type { SchemeFamilyId } from "./schemes";
import styles from "../Lab.module.css";

export interface FlowNodeSpec {
  name: string;
  role: string;
  selfHost: string;
  desc: string;
}

export interface FlowStepSpec {
  step: number;
  title: string;
  route: string;
  detail: string;
}

export interface MethodFlowSpec {
  id: SchemeFamilyId;
  title: string;
  badge: string;
  howDiscover: string;
  nodes: FlowNodeSpec[];
  steps: FlowStepSpec[];
  fallback: string;
}

export const METHOD_FLOWS: Record<SchemeFamilyId, MethodFlowSpec> = {
  lan: {
    id: "lan",
    title: "局域网直连 · 连接流程说明",
    badge: "零中转 · < 2ms · 4K@144Hz",
    howDiscover:
      "通过同局域网 UDP 广播 / mDNS 发现：被控端在路由器内网定期喊话广播自己的主机名与内网 IP，控制端直接监听即可发现，完全不需要任何外部服务器。",
    nodes: [
      {
        name: "控制端（你的电脑）",
        role: "发起方",
        selfHost: "无需服务器",
        desc: "监听局域网广播，或直接拨号你输入的内网 IP（如 192.168.1.10）。",
      },
      {
        name: "局域网路由器 / Wi-Fi",
        role: "内网交换",
        selfHost: "现有网络",
        desc: "直接在内网转发 UDP/QUIC 数据包，不经过公网，带宽跑满千兆/Wi-Fi 6。",
      },
      {
        name: "被控端（对方电脑）",
        role: "被控主机",
        selfHost: "无需服务器",
        desc: "监听 21118 端口并广播在线信息；首次连接核验 6 位配对码后即可直接控屏。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "局域网广播发现",
        route: "被控端 ──(UDP 广播)──► 局域网内所有设备",
        detail: "被控端定时广播主机名与内网 IP:21118，控制端点「扫描局域网」即可直接列出对方。",
      },
      {
        step: 2,
        title: "点对点 QUIC 握手",
        route: "控制端 ──(QUIC 直连 192.168.x.x:21118)──► 被控端",
        detail: "跳过 STUN 与中转，直接建立端到端加密通道；首次连接输入 6 位配对码建立长期信任。",
      },
      {
        step: 3,
        title: "极限画质直传",
        route: "被控端 ════(200Mbps+ 视频流)════► 控制端",
        detail: "视频、音频、键鼠与文件全走内网直传，稳定跑满 4K@144Hz。",
      },
    ],
    fallback: "若跨网段/开隔离（如公司访客 Wi-Fi 禁止设备互访），系统会提示改用「自建中转」或「虚拟组网」。",
  },
  p2p: {
    id: "p2p",
    title: "P2P 打洞直连 · 连接流程说明",
    badge: "零自建服务器 · Iroh 公钥 / 双向打洞",
    howDiscover:
      "通过一次性口令（rd-iroh:// 公钥或 rd-p2p:// 公网洞口码）交换身份：Iroh 模式下控制端拿着对方公钥向 Iroh 公共引导/中继网查询对方最新地址；传统打洞则直接解析口令里的公网 IP:端口。",
    nodes: [
      {
        name: "控制端（你的电脑）",
        role: "发起方",
        selfHost: "无需服务器",
        desc: "粘贴对方发来的一次性口令，后台自动测出本机 NAT 类型并向对方发起穿透。",
      },
      {
        name: "Iroh 公共引导网 / 后台 STUN",
        role: "地址发现 & NAT 体检",
        selfHost: "免费公共节点（全自动）",
        desc: "Iroh 引导网帮双方交换公钥对应地址并做短时中继保底；后台 STUN 自动识别 NAT 类型（锥形/对称）以决定打洞策略。",
      },
      {
        name: "被控端（对方电脑）",
        role: "被控主机",
        selfHost: "无需服务器",
        desc: "点击生成一次性口令并保持洞口保活，收到控制端握手后升级为点对点直连。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "被控端生成一次性口令",
        route: "被控端 ──(注册公钥 / 探测公网洞口)──► 生成 rd-iroh:// 口令",
        detail: "推荐 Iroh 口令（免回执只粘一次）；把口令通过微信/聊天发给控制端。",
      },
      {
        step: 2,
        title: "查寻地址 + 后台 STUN NAT 体检",
        route: "控制端 ──► Iroh 引导网 / STUN ──► 获取对方候选地址",
        detail: "控制端拿到对方公网/IPv6/内网候选地址；后台 STUN 自动判断本机是锥形还是随机 CGNAT，决定精准直打还是 0ms 生日攻击。",
      },
      {
        step: 3,
        title: "双向打洞并热升级直连",
        route: "控制端 ◄════(P2P 加密直连)════► 被控端",
        detail: "双方同时向对方洞口发包撞开路由器防火墙，打通后直接点对点传画面。",
      },
    ],
    fallback: "若双方均处于严格对称 NAT 且 UDP 被封，Iroh 会自动回落公共中继保底；长期稳定跨网推荐「自建中转」或「虚拟组网」。",
  },
  relay: {
    id: "relay",
    title: "自建中转 · 9 位 ID 连接流程说明",
    badge: "9位ID秒连 · 后台热升级 P2P · 100% 可达",
    howDiscover:
      "通过你自建的 rd-relay 中转服务器当「媒人」：被控端开机后自动用自己的 9 位数字 ID 向中转报到；控制端输入同一个 9 位 ID，中转服务器立刻把两台电脑撮合到一起。",
    nodes: [
      {
        name: "控制端（你的电脑）",
        role: "发起方",
        selfHost: "配置同一中转地址",
        desc: "输入对方 9 位 ID 点连接，先通过中转秒出画面，同时后台自动打洞升级直连。",
      },
      {
        name: "自建 rd-relay 服务器（媒人）",
        role: "找人 + 0.3秒保底转发",
        selfHost: "支持 SSH 一键部署",
        desc: "维护在线 9 位 ID 表、互相下发对方公网地址与 IPv6 候选；打洞成功前先转发视频流保证不黑屏。",
      },
      {
        name: "后台 STUN（照妖镜）",
        role: "全自动 NAT 体检",
        selfHost: "后台自动优选（零操作）",
        desc: "热升级打洞前 140ms 自动识别路由 NAT 类型：锥形直打 / 递增步长预测 / 移动 CGNAT 零等待生日攻击。",
      },
      {
        name: "被控端（对方电脑）",
        role: "在线挂号主机",
        selfHost: "配置同一中转地址",
        desc: "开机常驻注册 9 位 ID 到中转服务器，随时等待被呼叫并配合双向打洞。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "被控端开机挂号",
        route: "被控端 ──(注册 9 位 ID + 候选地址)──► 自建 rd-relay",
        detail: "被控端上线后自动向你的中转服务器报到，记录 9 位 ID 与当前公网出口。",
      },
      {
        step: 2,
        title: "按 9 位 ID 撮合 + 0.3 秒先出画面",
        route: "控制端 ◄──(中转转发)──► rd-relay ◄──► 被控端",
        detail: "输入 9 位 ID 后中转立刻桥接双方先出画面（绝不干等），同时下发双方公网 IP:端口。",
      },
      {
        step: 3,
        title: "后台 STUN 体检 + 生日攻击打洞",
        route: "控制端 ──► STUN 体检 ──► 双向撞开 NAT 洞口",
        detail: "后台自动用 STUN 测出 NAT 类型，针对移动随机端口 CGNAT 在 0ms 立即发起生日攻击（实测 ~239ms 穿透）。",
      },
      {
        step: 4,
        title: "无感热升级为 P2P 直连",
        route: "控制端 ◄════(点对点直连，零中转流量)════► 被控端",
        detail: "打通后不断流无缝切直连，延迟骤降至个位数毫秒；此后不再消耗中转服务器带宽。",
      },
    ],
    fallback: "哪怕两端都在严格企业防火墙后完全打不通 P2P，也会持续平稳走自建中转保底，画面不断线。",
  },
  mesh: {
    id: "mesh",
    title: "虚拟组网（EasyTier / Tailscale / ZeroTier）· 流程说明",
    badge: "跨网变局域网 · 虚拟 IP 直连",
    howDiscover:
      "通过组网房间口令（EasyTier）或同一账号（Tailscale / ZeroTier）把多台异地电脑拉进同一个虚拟局域网，由组网内核维护成员名单并分配固定虚拟 IP（如 10.126.126.x / 100.x.x.x）。",
    nodes: [
      {
        name: "控制端（你的电脑）",
        role: "组网成员",
        selfHost: "一键装 EasyTier 内核",
        desc: "加入同一组网房间后获得本机虚拟 IP，直接扫描在线成员列表点击连接。",
      },
      {
        name: "组网引导 / 协调节点",
        role: "成员发现 & 打洞协调",
        selfHost: "可用公共节点或 SSH 自建",
        desc: "负责让同房间成员互相看到对方的虚拟 IP，并协调底层多协议打洞/中继。",
      },
      {
        name: "被控端（对方电脑）",
        role: "组网成员",
        selfHost: "粘贴同一房间口令",
        desc: "加入同一房间后拿到专属虚拟 IP，像在同一局域网一样直接响应 21118 端口连接。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "双端加入同一虚拟网房间",
        route: "控制端 & 被控端 ──(rd-et:// 口令)──► 引导节点",
        detail: "一端创建房间复制 rd-et:// 口令，另一端粘贴加入，免重启自动拉起虚拟网。",
      },
      {
        step: 2,
        title: "自动发现同网在线成员",
        route: "控制端 ──(查询虚拟网路由表)──► 列出对方虚拟 IP",
        detail: "点「刷新在线组网设备」即可自动读出 EasyTier / Tailscale / ZeroTier 中的全部在线电脑。",
      },
      {
        step: 3,
        title: "像局域网一样直连虚拟 IP",
        route: "控制端 ◄════(加密虚拟隧道直达)════► 被控端",
        detail: "底层组网内核自动优选 P2P 直连（打不通自动走多跳/中继），上层直接连虚拟 IP 进桌面。",
      },
    ],
    fallback: "若公共引导节点偶发拥堵，可在「节点与部署」里用 SSH 1 分钟把 EasyTier 引导节点部署到自己的 VPS。",
  },
  tunnel: {
    id: "tunnel",
    title: "轻量 / 无服务器穿透（frp / CF Workers / DERP）· 流程说明",
    badge: "复用已有公网映射 / 免费边缘节点",
    howDiscover:
      "不依赖自动发现：你直接指定一个固定的公网入口地址（frp 公网映射端口、Cloudflare Workers 域名或 DERP 地址），控制端直接连这个固定入口即可找到背后的被控端。",
    nodes: [
      {
        name: "控制端（你的电脑）",
        role: "发起方",
        selfHost: "填入固定入口地址",
        desc: "直接向你填写的 frp 公网地址或 Workers/DERP URL 发起加密连接。",
      },
      {
        name: "边缘穿透入口（frps / CF Workers / DERP）",
        role: "固定公网转发口",
        selfHost: "复用已有 frp 或免费 CF 账号",
        desc: "拥有固定公网 IP/域名，把来自控制端的加密流量原样转发给已连上来的被控端。",
      },
      {
        name: "被控端（对方电脑）",
        role: "内网映射主机",
        selfHost: "运行 frpc 或配置同一节点",
        desc: "主动与公网入口保持长连接，收到转发过来的加密流后在本地解密控屏。",
      },
    ],
    steps: [
      {
        step: 1,
        title: "被控端打通到公网入口",
        route: "被控端 ──(长连接注册)──► frps / CF Workers / DERP",
        detail: "被控端通过 frpc 映射 21118 端口，或连接到同一个 Cloudflare Workers / DERP 地址。",
      },
      {
        step: 2,
        title: "控制端直连固定入口",
        route: "控制端 ──► frps / CF Workers / DERP ──► 被控端",
        detail: "控制端只需记住这个固定的公网域名/端口即可直接连接，不挑任何复杂 NAT 环境。",
      },
      {
        step: 3,
        title: "端到端加密串流",
        route: "控制端 ◄════(端到端加密，入口不可见画面)════► 被控端",
        detail: "即使流量经过第三方边缘节点，视频与键鼠全程端到端加密，中间节点无法解密。",
      },
    ],
    fallback: "适合公司内网仅放行 443/HTTPS 端口的极端受限环境；日常追求最低延迟优先推荐「自建中转」或「虚拟组网」。",
  },
};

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
  const spec = METHOD_FLOWS[familyId];

  return (
    <div
      className={styles.flowModalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label={spec.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.flowModalCard}>
        <div className={styles.flowModalHead}>
          <div>
            <div className={styles.flowModalTitleRow}>
              <h3 className={styles.flowModalTitle}>{spec.title}</h3>
              <span className={styles.modeTag}>{spec.badge}</span>
            </div>
            <p className={styles.flowDiscoverBox}>
              <strong>如何发现 / 推测对方电脑：</strong>
              {spec.howDiscover}
            </p>
          </div>
          <button type="button" className={styles.btnGhost} onClick={onClose} aria-label="关闭流程说明">
            关闭
          </button>
        </div>

        <div className={styles.flowModalBody}>
          <div className={styles.flowSection}>
            <div className={styles.flowSectionTitle}>一、参与节点与职责</div>
            <div className={styles.flowNodesGrid}>
              {spec.nodes.map((node) => (
                <div key={node.name} className={styles.flowNodeCard}>
                  <div className={styles.flowNodeTop}>
                    <strong>{node.name}</strong>
                    <span className={styles.flowNodeRole}>{node.role}</span>
                  </div>
                  <div className={styles.flowNodeMeta}>{node.selfHost}</div>
                  <p className={styles.flowNodeDesc}>{node.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className={styles.flowSection}>
            <div className={styles.flowSectionTitle}>二、连接与数据流转步骤</div>
            <ol className={styles.flowStepsList}>
              {spec.steps.map((s) => (
                <li key={s.step} className={styles.flowStepItem}>
                  <div className={styles.flowStepBadge}>STEP {s.step}</div>
                  <div className={styles.flowStepContent}>
                    <div className={styles.flowStepHead}>
                      <strong>{s.title}</strong>
                      <code className={styles.flowRouteTag}>{s.route}</code>
                    </div>
                    <p className={styles.flowStepDetail}>{s.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className={styles.flowFallbackNote}>
            <strong>保底与切换建议：</strong>
            {spec.fallback}
          </div>
        </div>
      </div>
    </div>
  );
}

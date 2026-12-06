import type { RemotePlanMode } from "../../api/lab";

/** Implementation references describe RD's integration, not upstream certification. */
export interface LearningEntry {
  title: string;
  scenario: string;
  source: string;
  ends: string;
  timing: string;
  modules: string;
  boundary: string;
}

const transport = "crates/rd-transport · commands/lab.rs";
const tuning = "commands/lab.rs · apps/rd-agent/src/window_session.rs";
export const CONNECTION_LEARNING: Record<RemotePlanMode | "waystation", LearningEntry> = {
  direct: {
    title: "LAN / 公网 IP 直连", scenario: "双方地址可直接到达；同网优先尝试。",
    source: "QUIC / quinn；RD 指纹配对。", ends: "控制端拨号，被控端监听；防火墙需允许实际服务端口。",
    timing: "连接或重新连接时选择候选地址。", modules: `${transport} · commands/devices.rs`,
    boundary: "144fps、200Mbps是可配置上限；实际4K/144Hz与端到端延迟仍需完整链路验收。",
  },
  apple_screen: {
    title: "Apple 原生屏幕共享", scenario: "连接已开启系统屏幕共享的 Mac，作为独立 RFB 入口。",
    source: "Apple RFB 3.889；OpenScreens 借鉴。", ends: "控制端解码 RFB，目标 Mac 提供系统共享服务。",
    timing: "目标开启共享后，从 Apple 屏幕共享入口建立新会话。", modules: "crates/rd-apple-screen · commands/apple_screen.rs · pages/AppleScreen.tsx",
    boundary: "5900端口可达不等于认证、画面或键鼠成功；此通道不复用 RD 的 H.264/QUIC 会话。",
  },
  iroh: {
    title: "Iroh 自动连接", scenario: "跨网交换公钥口令，由 Iroh 选择可用路径。",
    source: "Iroh；RD 会话认证适配。", ends: "双方运行 Iroh 端点，可能借助发现或中继服务。",
    timing: "生成并交换口令后拨号；实际直连/中继以线路状态为准。", modules: "crates/rd-iroh · commands/lab.rs",
    boundary: "免自建服务器仍可能依赖公共服务；不能承诺任意 NAT 都直接连通。",
  },
  punch: {
    title: "STUN / P2P 打洞", scenario: "跨网且双方允许 UDP，尝试发现映射并双向开洞。",
    source: "STUN Binding / RFC 5389；RD 双向探测。", ends: "双方交换映射和回执，STUN节点只提供映射发现。",
    timing: "生成连接码、交换回执并拨号时执行。", modules: `${transport} · stun.rs · relay.rs`,
    boundary: "STUN响应只证明映射发现；严格NAT可能失败，纯STUN不自动拥有自建中继的生日悖论打洞能力。",
  },
  relay: {
    title: "自建 rd-relay", scenario: "需要自管中转入口，直连不可用时提供转发路径。",
    source: "RD UDP / WS中继；crossdesk 多端口打洞思路。", ends: "双方注册同一中继；服务器需要可用端口及匹配的共享密钥。",
    timing: "配置中继后连接；中继通道可继续尝试后台打洞升级。", modules: "crates/rd-relay · crates/rd-transport/src/relay.rs · relay_ws.rs · crates/rd-ssh",
    boundary: "生日悖论打洞属于此中继路径；本机WS/QUIC通过不代替真实VPS、防火墙与多NAT验收。",
  },
  easytier: {
    title: "EasyTier 虚拟组网", scenario: "多台设备需要稳定的虚拟地址或共享开发服务。",
    source: "EasyTier；RD进程托管与候选地址集成。", ends: "双方加入同一网络；RD通过虚拟IP连接被控服务。",
    timing: "安装并加入网络后，路由就绪才可连接或扫描成员。", modules: "commands/devices.rs · apps/rd-agent/src/easytier.rs · switchboard/sdk/rust/switchboard-mod-easytier",
    boundary: "进程运行不等于目标可达；要分别确认网络成员、虚拟路由和RD端口。",
  },
  tailscale: {
    title: "Tailscale", scenario: "已有 tailnet，希望通过现有虚拟地址连接。",
    source: "Tailscale 外部客户端；RD QUIC拨号。", ends: "双方自行完成Tailscale登录及网络授权，RD消费已有地址。",
    timing: "外部网络就绪后填写目标虚拟IP并连接。", modules: `${transport} · commands/devices.rs`,
    boundary: "本入口不代替Tailscale安装或账户授权；实际是否经DERP由外部网络决定。",
  },
  zerotier: {
    title: "ZeroTier", scenario: "已有ZeroTier网络，使用其虚拟网段访问远端。",
    source: "ZeroTier 外部客户端；RD QUIC拨号。", ends: "双方加入并获准访问同一网络，目标仍需运行被控服务。",
    timing: "外部组网与路由就绪后建立RD连接。", modules: `${transport} · commands/devices.rs`,
    boundary: "本入口使用现成虚拟IP，不自动完成外部网络授权。",
  },
  turn: {
    title: "TURN / coturn", scenario: "诊断已有TURN服务的认证与分配能力。",
    source: "TURN / RFC 5766；coturn URI适配。", ends: "控制端向TURN申请分配，服务端验证凭据。",
    timing: "执行方案探测时发起Allocate。", modules: "crates/rd-transport/src/turn.rs · commands/lab.rs",
    boundary: "Allocate成功只说明TURN分配成功，不代表已建立远控画面或完整双端媒体中继。",
  },
  cf_worker: {
    title: "Cloudflare Workers 中继入口", scenario: "已有与RD协议匹配的WS中继服务。",
    source: "Cloudflare Workers WebSocket；RD中继协议。", ends: "双方连接匹配服务；不要与仅发布设备候选的空间站混淆。",
    timing: "填写节点地址后探测；实际连接还需协议握手。", modules: "crates/rd-transport/src/relay_ws.rs · switchboard/deploy/rd-relay",
    boundary: "方案探测对URL执行TCP端口检查；端口可达不能证明TLS、WS或远端桌面成功。",
  },
  frp: {
    title: "frp 公网映射", scenario: "已有frps/frpc，将目标被控服务映射到公网。",
    source: "frp 外部隧道；RD对公网入口拨号。", ends: "服务器与被控机先配置映射，控制端使用实际映射入口。",
    timing: "外部映射生效后探测并连接。", modules: `${transport} · switchboard/deploy/relay-frp`,
    boundary: "探测默认检查TCP入口；RD主链路使用QUIC，仍需匹配的UDP映射或协议桥，不能用frps管理端口代替服务端口。",
  },
  derp: {
    title: "DERP 节点", scenario: "诊断已有DERP网络入口，配合兼容客户端使用。",
    source: "Tailscale DERP；外部网络方案适配。", ends: "节点由服务方提供，媒体接入需要对应客户端与协议。",
    timing: "节点探测检查入口；外部网络就绪后再连接目标。", modules: `${transport} · switchboard/deploy/derper`,
    boundary: "当前URL探测只检查TCP端口，不证明原生DERP握手或RD经该节点转发成功。",
  },
  waystation: {
    title: "空间站候选发现", scenario: "用房间集中发现设备，减少手动交换多个地址。",
    source: "Cloudflare Workers发现服务；MeshCentral先可用后优选思路。", ends: "双方加入相同房间，控制端按候选尝试连接。",
    timing: "房间在线时发布候选，点击设备后执行路径竞速。", modules: "workers/rd-waystation · commands/waystation.rs · crates/rd-transport",
    boundary: "空间站负责发现，不直接转发视频；能否中继取决于候选中的实际服务与网络条件。",
  },
};

export const TUNING_LEARNING: LearningEntry[] = [
  { title: "选路 / BBR / Cubic", scenario: "对比直连、打洞、中继及拥塞算法。", source: "quinn QUIC拥塞控制；RD候选选路。", ends: "控制端连接策略；不是远端系统全局网络设置。", timing: "有目标时触发重连；无目标时用于后续连接。", modules: "crates/rd-transport/src/netem.rs · conn.rs · commands/lab.rs", boundary: "重连可能影响当前会话；以新连接的实际线路为准。" },
  { title: "媒体 FEC / 冗余比例", scenario: "在存在丢包的网络中，用额外带宽尝试恢复媒体分片。", source: "Reed-Solomon；crossdesk抗丢包思路。", ends: "控制端协商Datagram/FEC，支持的被控端编码发送。", timing: "媒体模式需新握手；冗余比例随调优发送，实际协商可能回退。", modules: "switchboard/sdk/rust/switchboard-mod-fec-rs · crates/rd-transport · window_session.rs", boundary: "冗余不保证恢复所有突发丢包；以协商状态和恢复/丢失计数为准。" },
  { title: "手动锁定 / 目标码率 / 帧率上限", scenario: "在固定LAN能力下比较画质与帧率，或为带宽设预算。", source: "TigerVNC延迟基线、RustDesk自适应码控思路。", ends: "本机内嵌被控端，以及选中或首个活跃远端。", timing: "调优消息到达后生效；未锁定时自适应码控仍可能调整实际值。", modules: `${tuning} · crates/rd-encode/src/rate.rs`, boundary: "目标码率和144fps上限不是实测吞吐/帧率；发送成功也不代表远端已应用。" },
  { title: "优先硬编 / YUV 4:4:4", scenario: "比较硬编负载与彩色细字保真。", source: "Sunshine低延迟编码配方；H.264像素格式协商。", ends: "本机内嵌被控端与当前远端的编码器。", timing: "配置变化可能重建编码器并刷新关键帧。", modules: `${tuning} · crates/rd-encode`, boundary: "优先和请求不是保证；设备、驱动、编码后端及解码器均需支持，以实际编码器/格式遥测为准。" },
  { title: "QOI瓦片 / 静止等待 / 带宽预算", scenario: "静止代码和文字在视频基底上逐步补清晰。", source: "Xpra区域编码；TigerVNC增量刷新。", ends: "被控端调度无损瓦片，控制端叠加绘制。", timing: "区域静止达到等待时间后，按预算发送；预设保存这两项参数。", modules: `${tuning} · crates/rd-encode/src/tiles.rs · session/TileLayer.ts`, boundary: "适用于静止精修；动画时不等于整屏视频无损，带宽预算也不是固定发送速率。" },
  { title: "IDR / 重刷瓦片", scenario: "参考链丢失、花屏或需要重新核对清晰度时恢复。", source: "H.264 IDR；RD瓦片失效刷新。", ends: "向本机内嵌被控端及当前远端请求刷新。", timing: "点击后发送请求，下一次实际编码/瓦片调度时执行。", modules: tuning, boundary: "请求不等于即时显示成功，需观察新画面；频繁请求会增加带宽。" },
  { title: "Netem延迟 / 抖动 / 丢包 / 突发 / 限速", scenario: "在受控测试中复现差网络，对比恢复和拥塞行为。", source: "Netem故障注入思想；RD应用层实现。", ends: "当前进程的传输钩子与本机沙盒，可能影响该进程多个会话。", timing: "选预设或调节后立即写入进程状态；Panic Reset关闭。", modules: "crates/rd-transport/src/netem.rs · conn.rs · commands/lab.rs", boundary: "不是系统级tc/netem；不能据此声称已覆盖真实运营商网络或所有链路方向。" },
  { title: "预设 / A-B对比 / 本机沙盒", scenario: "保存可重复的配置，对比同机编码和故障注入。", source: "RD本机编码循环与LoopbackPairTransport；WebCodecs绘制。", ends: "预设保存在控制端；压测运行于本机，不是双机远控。", timing: "保存预设不执行压测，手动应用/运行后才执行；移动端本机压测尚不支持。", modules: "commands/lab.rs · GeekTuningDeck.tsx", boundary: "PSNR/文字质量来自参数模型估算，P99含注入模型；不能当端到端延迟或解码像素逐帧实测。" },
];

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

export const SETTINGS_LEARNING: LearningEntry[] = [
  {
    title: "Switchboard v0.2 Plan 调度与旧版回退",
    scenario: "统一编排 Wave 0 直连、Wave 1 打洞/中继与 Wave 2 兼容整栈；排查回归时可一键切回旧版连接逻辑。",
    source: "Switchboard v0.2 Plan 规范；RD 预设分层与影子探针。",
    ends: "控制端拨号调度器（支持 RD_LEGACY_CONNECT=1 与高级模式开关双通道回退）。",
    timing: "切换后对下一次建立连接生效，不中断已建立会话。",
    modules: "presets/auto.toml · commands/plan_shadow.rs · commands/waystation.rs",
    boundary: "影子探针记录仅反映探测期可达性与 RTT 估算，最终通信质量以实际会话为准。",
  },
  {
    title: "自建中转与 SSH 一键部署",
    scenario: "跨运营商或严格对称 NAT 下无直连条件时，快速将 rd-relay UDP / WS 部署到自有 VPS。",
    source: "RD 原生中继协议；OpenSSH 内存密码通道与主机指纹校验。",
    ends: "控制端执行 SSH 上传与远端 systemd / Docker 安装，双方配置同一中继地址与共享密钥。",
    timing: "部署完成后自动回填地址与 HMAC 密钥，后续连接与重连即时生效。",
    modules: "crates/rd-ssh · crates/rd-relay · commands/relay_deploy.rs",
    boundary: "本机 OpenSSH 回环测试通过不代替真实公网 VPS、云安全组与多 NAT 跨网验收。",
  },
  {
    title: "STUN 公共节点池后台测速优选",
    scenario: "跨网打洞前自动发现外网映射地址，无需用户手工维护节点清单。",
    source: "RFC 5389 STUN Binding；国内镜像优先的后台并发测速缓存。",
    ends: "控制端与被控端各自在后台静默测速并缓存最优节点。",
    timing: "应用启动后后台自动刷新；高级模式仅展示精简状态摘要。",
    modules: "crates/rd-transport/src/stun.rs · commands/lab.rs",
    boundary: "STUN 节点可用仅说明映射探测可达，对称型 NAT 仍需回落中转保底或生日悖论打洞。",
  },
  {
    title: "原生偏好落盘与增量自更新",
    scenario: "保证简洁/高级模式跨重启与强停不丢失，并在弱网环境下低流量升级客户端与被控端。",
    source: "原子替换原生配置文件；FastCDC 缺块差分与 ed25519 / minisign 验签。",
    ends: "控制端使用 Tauri Updater 与原生偏好文件，被控端使用 rd-update-pack 差分更新。",
    timing: "切换模式即时原子落盘；更新检查按 24h 节流或手动触发。",
    modules: "commands/preferences.rs · crates/rd-update-pack · apps/rd-agent/src/updater.rs",
    boundary: "国内镜像与正式签名发布链依赖外部仓库密钥与对象存储配置，未配置时自动静默跳过。",
  },
];

export const WAYSTATION_LEARNING: LearningEntry[] = [
  {
    title: "空间站房间发现与 9 位短码",
    scenario: "无需记住多段 IP/端口，双方加入同一房间或交换 9 位短码即可自动聚合局域网、IPv6、打洞与中继候选。",
    source: "Cloudflare Workers Durable Object / KV 发现服务；RD 候选聚合。",
    ends: "双方客户端上报与拉取候选，空间站仅做信令与目录发现。",
    timing: "开启空间站并在线时周期同步；点击极速连接后立即触发多路径赛马。",
    modules: "workers/rd-waystation · commands/waystation.rs · pages/Waystation.tsx",
    boundary: "空间站本身不转发音视频流；若未绑定自定义域名，workers.dev 在部分地区可能受代理或网络策略影响。",
  },
  {
    title: "Make-Before-Break 后台打洞热升级",
    scenario: "跨网初期先走中转秒开画面，随后在后台持续探测直连/打洞，成功后无感切换且不掉线。",
    source: "Switchboard relay-first 热升级策略（1200ms 稳态 + 30s 冷却 + 15ms 迟滞）。",
    ends: "控制端与被控端在已建立会话旁路并发探测，确认更优路径后原子切换。",
    timing: "中转会话首帧稳定后后台自动触发，失败则继续由中转保底。",
    modules: "presets/auto.toml · crates/rd-transport/src/relay.rs · commands/waystation.rs",
    boundary: "严格双对称 NAT 下可能无法升级为直连，控制中心会如实标示当前为中转保底状态。",
  },
  {
    title: "SPAKE2 配对与端到端指纹校验",
    scenario: "防中间人窃听与未授权接入，首次连接通过 6 位配对码完成双向身份绑定。",
    source: "SPAKE2 密钥交换；TLS 1.3 证书指纹持久化信任库（与 sb-identity 字节兼容）。",
    ends: "控制端与被控端双向核验证书指纹，信任记录存本地沙盒/密钥链。",
    timing: "首次配对时执行，后续重连自动校验既有指纹，指纹变化立即拦截。",
    modules: "crates/rd-security · apps/rd-controller/src-tauri/src/conn.rs",
    boundary: "撤销信任或重装清除配置后需重新配对；切勿在不受信渠道公开一次性配对码。",
  },
];

export const SESSION_LEARNING: LearningEntry[] = [
  {
    title: "完整桌面直达 + 单窗口 / 原生终端",
    scenario: "默认一步进入完整桌面支撑多窗协同与 Alt+Tab；小屏、隐私隔离或弱网运维可随时切单窗口或 PTY 终端。",
    source: "RustDesk 主桌面形态；ConPTY / POSIX PTY 独立数据通道。",
    ends: "被控端按需启停桌面/窗口捕获或 PTY 进程，控制端以无边框独立窗口多标签承载。",
    timing: "连接设备默认拉起完整桌面，会话顶栏「+ 打开」可随时新增单窗口或终端标签。",
    modules: "apps/rd-agent/src/window_session.rs · apps/rd-agent/src/term.rs · pages/Session.tsx",
    boundary: "单窗口捕获在部分 UWP/全屏独占应用上可能受系统合成策略影响，必要时可切回完整桌面。",
  },
  {
    title: "WebCodecs 零缓冲直绘与 HEVC SPS 自配",
    scenario: "4K@144Hz 局域网串流压低渲染排队延迟，并从 HEVC Annex-B SPS 自动提取精确 Profile 与裁剪尺寸。",
    source: "Moonlight-qt 零缓冲丢旧保新策略；ITU-T H.265 SPS Exp-Golomb 解析。",
    ends: "控制端浏览器/WebView2 VideoDecoder 与 2D desynchronized Canvas。",
    timing: "每个关键帧到达时即时校验编解码与 SPS 尺寸，输出帧在微任务内直绘并立即 close。",
    modules: "apps/rd-controller/src/video/decoder.ts · apps/rd-controller/src/video/frameMetrics.ts",
    boundary: "HEVC/AV1 硬解能力取决于本机 GPU 驱动与系统解码扩展；连续恢复失败时自动回退 H.264 4:2:0。",
  },
  {
    title: "双通道键鼠输入与移动端四相触控翻译",
    scenario: "桌面端精准还原组合键与中文 IME；手机/平板将轻点、拖动、长按与双指缩放翻译为原生键鼠与惯性滚动。",
    source: "noVNC 双通道键盘与字符模式；OpenScreens 帧率无关加速与三态锁。",
    ends: "控制端采集指针/触控/键盘事件并翻译，被控端按物理坐标注入（Windows 支持 UAC 服务穿透）。",
    timing: "会话聚焦且未开启「只看不控」时实时生效；移动端 60fps 驱动惯性滚动。",
    modules: "crates/rd-touch-translate · apps/rd-controller/src/input · apps/rd-agent/src/input.rs",
    boundary: "真机触控手感、高 DPI 多屏边界与 iOS/Android 系统手势冲突仍需在目标物理设备上复测确认。",
  },
  {
    title: "虚拟显示器高刷模式与宽度换档",
    scenario: "被控端无物理显示器或手机小屏远控时，动态创建适配比例的 144Hz 虚拟屏并自动居中窗口。",
    source: "virtual-display-rs 非管理员管道协议；CCD 换档与引用计数撤屏。",
    ends: "Windows 被控端托管虚拟屏生命周期，控制端在控制中心选择预设宽度。",
    timing: "鉴权建连后按需建屏，最后会话断开自动撤屏并还原窗口布局。",
    modules: "crates/rd-vdisplay · apps/rd-agent/src/vdisplay.rs · driver/vdisplay",
    boundary: "系统显示模式 144Hz 不等于端到端视频实测 144fps；无驱新机需先安装随包虚拟屏驱动。",
  },
];

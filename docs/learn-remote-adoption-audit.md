# 11 仓远程桌面源码学习 → `remoteG` 真实落地对照表与复盘

> 基准来源：`/Users/jxcq/AI_CODE/learn_remote/reports/00-master-summary.md`  
> 核查对象：`/Users/jxcq/AI_CODE/remoteG` 当前工作区真实代码（2026-12-03 实证核查，不掺水）

---

## 一、11 个参考仓库真实落地总表

| # | 参考仓库 | 从中学到了什么 | 落地状态 | 用在我们项目的什么地方 | 精确代码位置 | 真实评价 / 是否引入过坑 |
|---|---|---|---|---|---|---|
| 1 | **RustDesk** | ① 光标分离双通道 + LRU 缓存防句柄泄漏（4096 条 / 32MB）<br>② Windows 权限穿透（`OpenInputDesktop` → `SetThreadDesktop` / `SendSAS`）<br>③ 相对鼠标双模（`Pointer Lock`）<br>④ 极简主界面 + 完整桌面直达 | ✅ 主链路生效<br>（相对鼠标部分就绪） | ① 远端光标位图与位置解耦缓存<br>② UAC/锁屏桌面键鼠注入穿透<br>③ 首页「本机 ID/配对码 + 控制远程桌面」布局 | - [CursorCache.ts](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/input/CursorCache.ts)<br>- [win_service.rs](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-agent/src/win_service.rs#L4-L45)<br>- [Devices.tsx](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/pages/Devices.tsx)<br>- [input.ts](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/api/input.ts)（`mouseMoveRelative`） | **收益最大、最稳**。`mouseMoveRelative` 后端命令已接通，但前端游戏/3D 场景的 `Pointer Lock` 入口尚未全面暴露。 |
| 2 | **Sunshine** | ① Windows D3D11 GPU 零拷贝采集→色域转换→硬编管线<br>② 五套硬编码器低延迟配方（B=0、Lookahead=0、单帧 VBV、无限 GOP+按需 IDR） | ✅ 主链路生效（Windows 被控） | Windows 被控端 4K@144Hz 硬件编码管线（NVENC/AMF/QSV/MFT） | - [d3d11_zero_copy.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-encode/src/d3d11_zero_copy.rs#L170-L220)<br>- [h264_ffmpeg.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-encode/src/h264_ffmpeg.rs)<br>- [wgc.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-capture-win/src/wgc.rs) | **真正有用**，把编码延迟与 CPU 占用压了下来。但 WGC `CreateForWindow` 对新建未就绪窗口会报 `0x80070057`（本轮刚补重试+过滤）。 |
| 3 | **Moonlight-qt** | ① 客户端零缓冲解码（`optimizeForLatency: true`）<br>② 丢旧保新、参考链断后等 IDR 自愈 | ✅ 主链路生效 | 控制端 WebCodecs 解码器与 Canvas 渲染管线 | - [decoder.ts](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/video/decoder.ts#L134-L260)<br>- [VideoCanvas.tsx](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/video/VideoCanvas.tsx) | **真正有用**，解码耗时稳定在 ~2-3ms。但在 Safari/WebKit 上叠加 SVG 锐化滤镜会破坏低延迟路径（画质调优里的锐化是负优化）。 |
| 4 | **FreeRDP** | ① 帧级端到端反压（`FRAMEACK` + 解码耗时回传）<br>② AVC444 双码流思路<br>③ DVC 多路复用避免队头阻塞 | ⚠️ 反压已落地（曾引入大坑）；AVC444/DVC 未照搬（用 QUIC 多流替代） | 被控端编码前反压门控 + 控制端每帧渲染后回报 `reportFrameAck`；QUIC 独立流承载控制/视频/瓦片/终端 | - [window_session.rs](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-agent/src/window_session.rs#L256-L310)（`frame_ack_backpressured`）<br>- [WindowGroupView.tsx](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/session/WindowGroupView.tsx#L1530)（`reportFrameAck`）<br>- [conn.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-transport/src/conn.rs) | **曾引入严重卡屏 Bug**：落地 `frame_ack_backpressured` 时，`frame_seq` 在丢帧前提前自增，导致每 2 秒自我锁死一次（表现为 20fps + 6ms 延迟却卡屏），已在 `dc1404a` 修复。 |
| 5 | **Xpra** | ① 混合区域编码 + 静止无损刷新（先糊后清）<br>② 单窗口无缝模式 | ✅ 静止 QOI 无损瓦片已落地；⚠️ 单窗口模式曾引入缩放/切窗 Bug | ① 画面静止后对脏块发 QOI 无损瓦片精修文字<br>② `+ 打开 → 资源管理器` 单窗口标签 + 自动切窗 | - [tiles.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-encode/src/tiles.rs#L1-L40)<br>- [window_session.rs](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-agent/src/window_session.rs#L2319-L2365)<br>- [Session.tsx](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/pages/Session.tsx) | 静止文字无损精修**确实让看代码更清晰**；但单窗口模式在 Retina Mac 控 Win 时曾把 `dpr=2` 发给 Win 导致窗口尺寸畸变（本轮刚修复）。 |
| 6 | **TigerVNC** | ① 增量脏块无损刷新防饿死<br>② 应用层延迟基线拥塞控制 | ✅ 已融合进瓦片调度与码控器 | 脏块切分防饿死 + 延迟基线码率自适应（`RateController`） | - [tiles.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-encode/src/tiles.rs)<br>- [rate.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-encode/src/rate.rs#L1-L150) | 之前 `rate.rs` 没加绝对 RTT 增量护栏，导致 2ms→6ms 局域网波动被误判严重拥塞砍半码率（已在 `dc1404a` 修复）。 |
| 7 | **MeshCentral** | ① 「先中继/可用路径保底，后台无缝热升级直连」<br>② 自签证书公钥指纹身份认证（免中心签发） | ✅ 主链路生效 | ① 空间站错峰赛马 + Make-Before-Break 后台热升级<br>② `rd-security` 自签指纹 + `trusted.json` 信任库 | - [waystation.rs](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src-tauri/src/commands/waystation.rs#L1117-L1240)<br>- [crates/rd-security/src/](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-security/src/lib.rs) | **方向正确**，但此前空间站失败时吞掉了各通道真实报错，导致 Win 连 Mac 失败时看不出原因（本轮已补齐详细错误透传）。 |
| 8 | **crossdesk** | ① 中继保底 + 后台升级 P2P + 生日悖论多端口打洞池<br>② WebRTC 源码级 GCC 拥塞控制 + RS FEC | ✅ 生日悖论 256 端口打洞 + 中继保底热升级 + FEC 已落地；⚠️ 未移植完整 WebRTC GCC | `rd-relay` 通道下自动触发 256 端口生日悖论打洞与直连升级、RS FEC 弱网纠错 | - [relay.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-transport/src/relay.rs#L99-L215)（`birthday_random_ports` / `spawn_agent_birthday_punch`）<br>- [relay.rs](file:///Users/jxcq/AI_CODE/remoteG/crates/rd-transport/src/relay.rs#L1154-L1168)<br>- `switchboard-mod-fec-rs` | **注意生效前提**：256 端口生日悖论打洞与中继无缝热升级是在 **自建 `rd-relay` 中继通道** 上运行的；如果你没配自建中转、只走纯无服务器 STUN 裸打洞，不会触发这套生日悖论引擎。 |
| 9 | **noVNC** | ① 键盘双通道（scancode + 字符/IME 文本注入）+ macOS Cmd→Ctrl 映射<br>② 渲染背压闭环 | ✅ 键盘映射生效；渲染背压由 WebCodecs + FrameAck 承担 | 前端键鼠映射器、IME 中文输入、macOS Cmd→Ctrl 切换 | - [InputMapper.ts](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/input/InputMapper.ts#L1-L40)<br>- [scancodes.ts](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/input/scancodes.ts) | **稳定有用**，中文输入与跨平台快捷键基本无大问题。 |
| 10 | **Remmina** | 多协议插件化架构（单头文件统一协议接口） | ⚠️ 仅借思路做了 Apple 屏幕共享独立入口，未做真正动态插件化 | macOS 原生屏幕共享（RFB 3.889）独立通道 | - [apple_screen.rs](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src-tauri/src/commands/apple_screen.rs#L140)<br>- [AppleScreen.tsx](file:///Users/jxcq/AI_CODE/remoteG/apps/rd-controller/src/pages/AppleScreen.tsx) | 仅作补充方案存在，**不是主线**。 |
| 11 | **Guacamole** | 指令级虚拟显示层 / 64×64 滚动哈希 copy / 纯色填充 | ❌ **未落地** | 无（我们的主线是 QUIC + 硬件视频流 + QOI 瓦片，不走 HTML5 绘图指令流） | 无 | 技术路线不同，只作为架构调研参考，没有硬塞进代码。 |

---

## 二、大实话复盘：为什么感觉「越改越有问题」？

不是学习的方向错了，而是 **前几轮犯了 4 个典型的工程节奏错误**：

1. **「全都要」导致界面和功能过度膨胀**
   - 连续几轮往「实验室」塞进了：35 个公开节点池、多套方案卡片、运行日志 + 复制排障日志、编码调优预设、画质 CSS 滤镜……结果主用户根本不知道哪些该点、哪些没用，反而分散了注意力。
2. **引入新机制时产生了未经过双机实测的边界 Bug**
   - 抄 FreeRDP 的 `FrameAck` 反压时，把 `frame_seq` 放到了丢帧前自增 → 制造了 **2 秒周期卡屏死锁**；
   - 抄 Xpra 单窗口模式时，把 Mac 的 `dpr=2` 发给了 Windows 窗口缩放 → 制造了 **资源管理器超大畸变**；
   - 做「资源管理器双击自动切窗」时，没过滤 Windows 瞬态占位 HWND → 制造了 **`CreateForWindow 0x80070057`**。
3. **macOS 本地打包缺少固定签名（隐藏最深的坑）**
   - 以前每次重编覆盖 `.app` 都走临时签名，导致 macOS TCC 静默废掉你之前勾好的「屏幕录制/辅助功能」权限，表现出来就是「越改越连不上 Mac、权限横幅关不掉」。现在已用 `rd-controller Local Sign` 固定证书根治。
4. **缺少「做减法 + 稳定收口」阶段**
   - 一直处于「加需求 → 马上打包 → 发现新边缘问题 → 再加需求」的循环，没有停下来把冗余 UI 砍掉、把主链路（首页直连 + 空间站 + 完整桌面）锁死打磨到 100% 稳。

---

## 三、建议的收口路线（做减法，稳主线）

| 优先级 | 动作 | 目标 |
|---|---|---|
| **P0** | 保持当前核心视频/反压/签名修复，实测 **Win ↔ Mac 双向连通**（借助刚加的逐通道详细报错 + 诊断弹窗，一次定位根因） | 双机互控 100% 稳定、4K 高刷不卡屏 |
| **P1** | **给「实验室」做大瘦身**：砍掉「共用节点池（35）」「冗余方案卡片」「重复运行日志」，只保留 `线路测速`、`NAT/打洞诊断`、`自建中转部署` 3 个真正有用的工具 | 界面清爽，不再有看不懂的鸡肋功能 |
| **P2** | **收紧「画质调优」**：移除会拖慢 Mac 帧率的 SVG 锐化滤镜，默认原画直出 | 零误操作，画质与延迟最优 |

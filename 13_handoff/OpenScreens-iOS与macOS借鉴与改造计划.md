# OpenScreens（iOS / macOS）技术与设计借鉴分析及改造计划

> 调研日期：2026-11-28  
> 对标仓库：`https://github.com/burakgon/OpenScreens`（Swift 6 / MIT，专注 macOS、iOS、iPadOS 原生远控客户端）  
> 校验基准：本项目《项目宪法》（`GEMINI.md` 五项核心要求：4K@144Hz LAN 极限画质、双层体验、自建中转优选+SSH 部署、Win/macOS/iOS/Android 全平台、极简 RustDesk 主形态+完整桌面默认直达）。

---

## 一、明确不需要的部分（避免过度工程或路线冲突）

以下 OpenScreens 的设计/技术在我们的架构下**不采纳**，后续开发无需重复投入：

| 类别 | OpenScreens 做法 | 我们不需要的原因 |
|---|---|---|
| **纯 SwiftUI 原生客户端重写** | `OpenScreensUI` 完全用 SwiftUI 仅服务 Apple 生态 | 宪法 #4 要求覆盖 Win/macOS/iOS/Android 四大平台，且 D-003/D-010 已实测维持 **Tauri 2 + React + WebCodecs** 跨端架构（一套前端 + Rust 核心），不应为 Apple 维护第二套完整 UI。 |
| **Apple 生态绑定存储/同步** | iCloud Key-Value Store（`ubiquity-kvstore-identifier`）同步设备库 | 无法跨 Windows/Android 同步；我们坚持无强制云账号、本地配置优先，跨端同步应走开放格式导出或自建中继。 |
| **内置 SSH 隧道 / 独立 SFTP 客户端** | 自研整套 `SSHClient` / `SFTPClient` 作为主通道和文件浏览器 | 我们的主链路已是 QUIC + 证书钉扎 + 自建 `rd-relay` / EasyTier Mesh，且协议层已内置原生文件传输（tag 45~50）；SSH 在我们项目中**仅用于「一键上传部署自建中转服务器」向导**（宪法 #3），不做会话隧道或 SFTP 替代。 |
| **Sparkle 更新框架（macOS）** | macOS 依赖 Sparkle + `appcast.xml` | 控制端已统一接入 `tauri-plugin-updater`（minisign 验签），Agent 已有 `rd-update-pack` FastCDC 缺块增量更新，无需引入第二套 macOS 更新框架。 |
| **仅限 Apple 设备的系统深度特性** | 折叠屏半开铰链检测（`hingeIsPartiallyOpen`）、Optic ID、macOS 26 / iOS 26 独占 Liquid Glass API | 过度绑定极小众硬件或未普及的系统最低版本（我们 iOS 最低兼容 iOS 15+），增加维护成本。 |
| **Tailscale 深度绑定** | 作为内置一等网络依赖展示设备列表 | 我们已完成「去 Tailscale 强依赖」路线（LAN 发现 + 自建 `rd-relay` + 打洞竞速 + EasyTier Mesh），不回退到绑定单一第三方组网。 |

---

## 二、我们需要且之前未考虑到的部分（按优先级分级）

逐项对照 OpenScreens 源码与本仓库现状（`crates/rd-mac`、`apps/rd-controller/src/mobile/`、`src-tauri/`），识别出以下 **10 项高价值遗漏**：

### P0（阻断级 / 违反宪法红线与用户拍板新方案，必须立刻补齐）

| # | 遗漏项 | OpenScreens 源码证据 | 本项目现状缺口 | 落点 |
|---|---|---|---|---|
| **M-00** | **Apple 原生屏幕共享新方案（RFB 3.889 + High Performance）** | `Vendor/rootshell-vnc`（MIT）：`ProtocolVersion.apple (3.889)`、`SecurityType (30/33/35/36)`、`AppleServerCapabilities`、`AppleVirtualDisplay`、`Encoding (1010/1011/-300/-267)` | **用户确认直接拿来作为新方案**：免装 `rd-agent` 直连开启「屏幕共享」的 Mac，与自研 QUIC 4K@144Hz 方案并存 | 新 crate `crates/rd-apple-screen/`（已落地核心协议 + 动态虚拟屏线格式 + 异步 TCP 握手探测） |
| **M-01** | **iOS 120Hz ProMotion 解锁** | `Apps/iOS/Info.plist`: `CADisableMinimumFrameDurationOnPhone = true` | 缺失该 plist 键，iPhone ProMotion 屏默认被锁 60fps，直接违背宪法 #1 高刷目标 | `apps/rd-controller/src-tauri/Info.ios.plist` |
| **M-02** | **iOS / macOS 本地网络权限声明** | `Apps/iOS/Info.plist` & `Apps/macOS/Info.plist`: `NSLocalNetworkUsageDescription` + `NSBonjourServices`；README 强调拒绝后 LAN 连接静默无响应 | 缺失 `Info.plist` 声明；`MacPermissionBanner.tsx` 只提示了屏幕录制与辅助功能，未提示 macOS 15+ 本地网络权限 | `Info.ios.plist`、`Info.macos.plist`、`MacPermissionBanner.tsx` |
| **M-03** | **iPad 外接键鼠/触控板间接输入支持** | `Apps/iOS/Info.plist`: `UIApplicationSupportsIndirectInputEvents = true`；`TouchInput+iOS.swift` 区分 `direct` 触控与间接指针 | 未声明该键，iPad 接妙控键盘/蓝牙鼠标时 WebView 无法获得完整触控板手势与右键体验 | `Info.ios.plist` |
| **M-04** | **帧率无关的触控板指针加速曲线** | `PointerMotion.swift`: 用 `dt` 计算真实速度 `velocity = distance / max(dt, 1/240)`，过阈值 `120pt/s` 走平滑幂函数曲线 | `mobile/trackpad.ts` 仅按单帧位移 `Math.hypot(dx, dy)` 算加速，在 120Hz iPhone 上每帧位移减半导致手感变慢 | `apps/rd-controller/src/mobile/trackpad.ts`、`MobileTouchOverlay.tsx` |
| **M-05** | **双指手势三态锁定（防滚动/缩放互串）** | `TouchInput+iOS.swift`: `TwoFingerMode = .undecided \| .scroll \| .zoom`，一旦判定锁定直至抬指 | `MobileTouchOverlay.tsx` 用 `distDelta > 2.5 \|\| viewport.scale > 1.02`，导致画面放大后无法双指滚动远端内容 | `apps/rd-controller/src/mobile/MobileTouchOverlay.tsx` |

### P1（显著提升 iOS / macOS 真实可用性与稳定性）

| # | 遗漏项 | OpenScreens 源码证据 | 本项目现状缺口 | 落点 |
|---|---|---|---|---|
| **M-06** | **布局/分辨率震荡熔断器（FlipFlopGuard）** | `FlipFlopGuard.swift` + `SessionChromeLayout.swift`：防止 iOS 状态栏/安全区/键盘弹起引发视口尺寸 A↔B 死循环重排甚至被系统杀进程 | 尚未做防震荡保护，后续移动端安全区 + 虚拟屏自动适配极易触发循环 resize | `apps/rd-controller/src/mobile/viewport.ts`（已提供通用 `FlipFlopGuard`） |
| **M-07** | **移动端「先本地编辑、可选自动回车」文本输入增强** | `TypeTextSheet.swift`: 本地编辑（原生听写/中文 IME/密码管理器自动填充）+ `Press Return Afterwards` 开关 | `MobileKeyboardBar.tsx` 已有 IME 输入框，但缺「发送后自动回车」开关，手机敲命令/发消息需多点一次 Enter | `apps/rd-controller/src/mobile/MobileKeyboardBar.tsx` |
| **M-08** | **安全区避让 + 底部独立触控板面板（TrackpadDeck）** | `SessionChromeLayout.swift`（避开灵动岛/圆角但底部 Home 条自动隐藏不浪费高度）+ `TrackpadDeck+iOS.swift`（下半屏独立触控板+左右键实体按钮，上半屏画面零遮挡） | 目前仅全屏覆盖触控板，竖屏操控 16:9/4K 桌面时下半黑边空间未利用，可升级为可选「分屏触控底座」模式 | `apps/rd-controller/src/mobile/`（后续 UI 迭代） |
| **M-09** | **macOS 跨键盘布局/死键翻译与「字符 vs 键位」双模式** | `KeyboardLayout+macOS.swift`（Carbon `UCKeyTranslate` 处理 Option 组合符号 `@ # { } [ ] \` 与死键状态机，并提供“按字符/按物理键位”切换） | `rd-mac/src/input.rs` 与 `InputMapper.ts` 当前仅做固定美式 PS/2 扫描码映射，非美式键盘或 macOS Option 符号易错位 | `apps/rd-controller/src/input/InputMapper.ts` + `crates/rd-mac/src/input.rs` |
| **M-10** | **iOS/macOS 隐私与体验细节** | ① `PreviewStore.swift`：设备卡片上次画面预览图设 `isExcludedFromBackup = true`（防 iCloud 备份泄露远程桌面截图）；② `BiometricGate.swift`：可选 Face ID / Touch ID 应用锁；③ `ConnectIntent.swift` + `AppLink.swift`：URL Scheme (`rd://open?id=...`) 支持快捷指令/Spotlight 一键直连；④ `StandardDesktop.swift`：远端虚拟屏分辨率强制偶数对齐（防编解码器拒收奇数宽高） | 均未纳入设计，建议排入下一阶段全平台打磨 | `rd-vdisplay/src/fit.rs`（偶数对齐）、`apps/rd-controller`（生物识别锁/URL Scheme/预览图防备份） |

---

## 三、完整落地改动记录与需求目的（已提交 `b69e871` / `8a41749`）

> **总体需求目的**：
> 1. **补齐 Apple 全生态（iOS / iPadOS / macOS）关键短板**：解决此前在 iPhone ProMotion 高刷解锁、iOS/macOS 15+ 本地网络权限、iPad 外接键鼠间接输入、移动端触控手势与布局防震荡等方面的真实平台遗漏，落实《项目宪法》#1（高刷）、#4（全平台覆盖）、#5（极简流畅体验）。
> 2. **新增「Apple 原生屏幕共享（RFB 3.889 / High Performance）」独立协议方案**：与自研 QUIC 4K@144Hz 方案并存，实现**免安装 `rd-agent` 直连开启系统「屏幕共享」的 Mac（及兼容 VNC 主机）**，降低跨 Apple 设备首次接入与临时排障门槛。

### 第一批提交（`b69e871`，29 files, +2134 / -35）

| 改动模块 | 需求目的（解决什么问题） | 涉及文件 |
|---|---|---|
| **Apple 协议新方案底座** | 移植 OpenScreens / `rootshell-vnc`（MIT）的 RFB 3.889 版本协商、Apple 安全类型（30/33/35/36）、Apple High Performance 编码、128-bit 能力位图、动态 HiDPI 虚拟屏线格式及异步 TCP 握手探测，并接入 RD Geek Lab 方案表与实测命令，使该方案成为与 LAN QUIC 并列的一等方案 | `crates/rd-apple-screen/{Cargo.toml,src/{lib,protocol,apple,probe,session}.rs}`、`apps/rd-controller/src-tauri/{Cargo.toml,src/lib.rs,src/commands/{mod,apple_screen,lab}.rs}`、`apps/rd-controller/src/{api/lab.ts,pages/lab/schemes.ts,pages/Lab.tsx}` |
| **Apple 平台权限与 120Hz 高刷清单** | 防止 iPhone ProMotion 默认锁死 60fps（`CADisableMinimumFrameDurationOnPhone`）、防止 iOS/macOS 15+ 局域网发现/直连被系统静默拦截（`NSLocalNetworkUsageDescription` + `NSBonjourServices`）、解锁 iPad 外接妙控键盘触控板/蓝牙鼠标间接输入（`UIApplicationSupportsIndirectInputEvents`），并在 macOS 权限引导横幅补齐「本地网络」排查提示 | `apps/rd-controller/src-tauri/{Info.ios.plist,Info.macos.plist}`、`apps/rd-controller/src/ui/MacPermissionBanner.tsx` |
| **移动端触控物理与竖屏防遮挡升级** | ① 指针加速改为基于真实帧间隔 `dt` 的物理速度曲线，保证 60Hz/120Hz/144Hz 手感一致；② 双指手势引入 `undecided → scroll \| zoom` 三态锁定，修复放大画面后无法双指滚动远端页面的缺陷；③ 补齐触控板抬手惯性滑行（`ScrollMomentum`，`0.998^(dt*1000)`）；④ 新增底部独立触控底座 `MobileTrackpadDeck`，竖屏操控宽屏桌面时画面零遮挡；⑤ 新增布局防震荡熔断器 `FlipFlopGuard` 与键盘条「⏎回车」自动提交开关 | `apps/rd-controller/src/mobile/{trackpad.ts,viewport.ts,MobileTouchOverlay.tsx,MobileKeyboardBar.tsx,MobileFloatingBall.tsx,MobileTrackpadDeck.tsx,MobileTrackpadDeck.module.css,mobile.test.tsx}`、`apps/rd-controller/src/pages/Session.tsx` |
| **macOS 被控端多显示器枚举与偶数对齐** | 解决 `rd-mac` 原仅枚举主显示器的问题，改用 `CGGetActiveDisplayList` 枚举全部活动显示器（主屏排首位），并对宽高做偶数对齐防止编码器/VNC 拒收奇数分辨率 | `crates/rd-mac/src/{ffi.rs,capture.rs}` |

### 第二批提交（`8a41749`，13 files, +1779 / -5）

| 改动模块 | 需求目的（解决什么问题） | 涉及文件 |
|---|---|---|
| **Apple 原生屏幕共享完整会话客户端** | 将 `rd-apple-screen` 从“探测+报文编码”升级为**真正可连接、可认证、可实时拉取渲染画面并双向注入键鼠的完整客户端**：纯 Rust 实现标准 RFB `VncAuthentication` DES 挑战-响应（FIPS-46 向量校验）、完整解码 `Raw / CopyRect / Zlib / DesktopSize / ServerDisplayInfo / EncryptionInfo / LastRect` 并维护 RGBA8888 帧缓冲 | `crates/rd-apple-screen/{Cargo.toml,src/{auth.rs,client.rs,lib.rs}}` |
| **Tauri 多会话托管命令** | 在控制端后端托管活跃 Apple Screen Sharing 会话生命周期，提供连接、拉帧、鼠标、键盘、剪贴板与断开 6 个跨平台命令，Windows/macOS/iOS/Android 零系统绑定统一可编译 | `apps/rd-controller/src-tauri/src/{commands/apple_screen.rs,lib.rs}` |
| **前端 Apple 原生查看器与深度链接** | ① 提供 `#/apple-screen` 独立直连页（高级模式导航可见，小白模式零打扰），支持免装 Agent 探测 → Canvas 实时画面渲染 → 键鼠操控；② 新增 `rd://open`、`rd://connect`、`rd://apple`、`vnc://` 深度链接解析，对接快捷指令/Spotlight 一键直达；③ 为 `InputMapper` 增加 `character` 字符直输模式，解决 macOS Option 组合符号与非美式键盘布局错位 | `apps/rd-controller/src/{api/appleScreen.ts,api/deepLink.ts,pages/AppleScreen.tsx,pages/AppleScreen.module.css,pages/AppleScreen.test.tsx,App.tsx,input/InputMapper.ts}` |

### 验收记录（2026-12-02）
- **Rust**：`cargo test -p rd-apple-screen` **11/11 通过**（含 FIPS-46 DES 向量与本地 Mock RFB 3.889 Server 端到端单测）、`cargo test -p rd-mac` **2/2 通过**、`cargo clippy -p rd-apple-screen -p rd-mac --all-targets -- -D warnings` **零警告**、`cargo check -p rd-controller --lib` **通过**。
- **前端**：`tsc --noEmit` **零错误**；`pnpm test` **25/25 文件、249/249 用例全部通过**（含新增移动端与 `AppleScreen` 无障碍门禁单测）。

### 后续可选演进项（低优先级）
- **Apple30 DH / AppleSRP 认证与 HEVC 帧流直通**：免去 Mac 端勾选「VNC 密码」步骤，直接用 macOS 账号密码走 Apple High Performance HEVC 视频流与远程音频。
- **`rd-mac` 捕获升级至 `ScreenCaptureKit`**：替代已废弃的 `CGWindowListCreateImage`，支持多屏 120/144Hz 硬捕与系统音频。
- **Face ID / Touch ID 应用锁与预览图防 iCloud 备份**：进一步补齐 iOS/macOS 隐私细节。

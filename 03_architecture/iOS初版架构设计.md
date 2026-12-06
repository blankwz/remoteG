# remoteG iOS 初版（v1）架构设计与工程落地方案

> **文档状态**：初版定稿（2026-12-03）
> **对齐约束**：`GEMINI.md` 项目宪法 #1（高刷高画质）、#2（小白/高级双层体验）、#4（全平台覆盖 Windows / macOS / iOS / Android）、#5（RustDesk 主形态 + 完整桌面直达）；`DECISIONS.md` D-003 / D-006 / D-010。

---

## 1. GitHub 成熟开源方案调研与选型结论

在设计 iOS 远程控制客户端时，直接对标 GitHub 上四类经过大规模真机验证的成熟方案，吸收各自在 iOS 上的最佳实践，避免重复踩坑：

| 参考开源项目 | 核心优势与借鉴点 | 在 `remoteG` iOS v1 中的落地 |
| --- | --- | --- |
| **RustDesk** (`rustdesk/rustdesk`) | 移动端主界面「一键直连 + 最近/收藏设备」极简卡片、低侵入悬浮球、**Mobile Extra Key Bar**（粘滞 Ctrl/Alt/Win/Shift + 系统输入法 IME 桥接 + 终端符号行）、GitHub Actions 自动产出无签名 IPA 供侧载 | 复用 `Devices` / `Waystation`（9 位短码）+ `MobileFloatingBall` + `MobileKeyboardBar` + 无签名 `.ipa` 自动打包 |
| **Moonlight-iOS** (`moonlight-stream/moonlight-ios`) | ProMotion **120Hz 高刷解锁**（`CADisableMinimumFrameDurationOnPhone`）、触控板/直触双模 + 双指捏合缩放、iPadOS 妙控键盘触控板/蓝牙鼠标间接指针（`UIApplicationSupportsIndirectInputEvents`）、本地网络 Bonjour 权限声明、顶部极简会话状态条 | 完整写入 `Info.ios.plist` 并自动合并至 Xcode 工程；双模触控 + 1x~4x 锚点缩放 + 新增 `IosSessionBar` |
| **OpenScreens** (`OpenScreens/OpenScreens`) | iPhone 竖屏**分屏独立触控底座**（上半屏 100% 无遮挡看桌面，下半屏触控板 + 左/右键大按钮）、双指「缩放 vs 滚轮」三态锁定 + 惯性动量滚动（`ScrollMomentum`）、防安全区/软键盘布局震荡的 **`FlipFlopGuard`** | 已落地 `MobileTrackpadDeck`、`MobileTouchOverlay` 三态锁与动量滚轮、`FlipFlopGuard` |
| **Tauri 2 Mobile** (`tauri-apps/tauri`) | 一套 Rust 核心静态库（`librd_controller_lib.a`）+ 前端 React/TypeScript UI 覆盖四端；WKWebView 原生支持 WebCodecs（D-010 实测 iPhone Safari/WKWebView H.264/HEVC 硬解吞吐 **580 fps**） | 以 `apps/rd-controller` 为单一控制端代码库，通过 `cfg(not(any(target_os = "android", target_os = "ios")))` 解耦桌面专属依赖，生成标准 Xcode 工程与 `.ipa` |

### 为什么 v1 选「Tauri 2 Mobile + 深度 iOS 原生化」而非另起炉灶重写纯 SwiftUI？

1. **协议与传输栈零重复开发**：`remoteG` 已有完整的 QUIC / iroh / Waystation / STUN 打洞 / 自建中转 / QOI 无损文字精修 / PTY 原生终端（xterm.js）/ 文件传输 60+ 项能力，Tauri 2 让 iOS 初版**第一天即拥有 100% 完整连接与会话能力**。
2. **硬件解码已实测达标（D-010）**：iOS 16.4+ WKWebView 内置 VideoToolbox 支撑的 WebCodecs `VideoDecoder`，实测 1080p H.264/HEVC 硬解达 580 fps，配合 ProMotion 120Hz 解锁与静止区 QOI 无损瓦片精修，可流畅承载高刷远控。
3. **演进平滑（v1 → v2）**：v1 用 Tauri 2 快速交付可真机安装使用的完整初版；v2 如需进一步突破 4K@120Hz 零拷贝渲染或 iPadOS `GCMouse` 原始相对鼠标，可在保持 Rust 核心不变的前提下，通过 Swift 插件或 `VTDecompressionSession + MTKView` 原生视图层平滑增强。

---

## 2. iOS 初版核心架构

```
┌──────────────────────────────────────────────────────────────────────┐
│                         iOS / iPadOS App (.ipa)                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │  Xcode Host Shell (src-tauri/gen/apple + Info.ios.plist 合并)  │  │
│  │  • ProMotion 120Hz (CADisableMinimumFrameDurationOnPhone)      │  │
│  │  • LAN & Bonjour (NSLocalNetworkUsageDescription)              │  │
│  │  • iPad 妙控键盘/鼠标 (UIApplicationSupportsIndirectInputEvents)│  │
│  │  • 横竖屏全向支持 & 灵动岛/Home Bar 安全区                      │  │
│  └───────────────────────────────┬────────────────────────────────┘  │
│                                  │ WKWebView (Tauri 2 IPC)           │
│  ┌───────────────────────────────▼────────────────────────────────┐  │
│  │  React 19 + TypeScript 前端 (apps/rd-controller/src)           │  │
│  │  • iOS 平台感知 (src/mobile/ios.ts)：精准识别 iPhone/iPadOS     │  │
│  │  • 设备页/中间站：自动隐藏桌面被控卡片，突出一键直连与 9 位码    │  │
│  │  • 会话层：单窗口路由 + 切后台恢复重连解码器 + WakeLock 常亮    │  │
│  │  • 交互层：IosSessionBar + MobileFloatingBall + TrackpadDeck    │  │
│  │           + MobileTouchOverlay + MobileKeyboardBar             │  │
│  │  • 视频层：WebCodecs H.264/HEVC 硬解 + QOI 无损文字瓦片         │  │
│  └───────────────────────────────┬────────────────────────────────┘  │
│                                  │ FFI / StaticLib                   │
│  ┌───────────────────────────────▼────────────────────────────────┐  │
│  │  Rust 控制端内核 (librd_controller_lib.a, aarch64-apple-ios)   │  │
│  │  • rd-proto / rd-transport (QUIC + Relay + STUN + iroh)        │  │
│  │  • rd-security / rd-switch / rd-touch-translate / rd-apple-scr │  │
│  │  • 纯控制端模式：自动剔除 rd-agent / rd-encode / tray / updater │  │
│  └────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 3. iOS 初版重点修复与新增能力清单

对照真实 iPhone / iPad 运行环境，初版重点解决以下 6 项核心问题：

1. **修复 iPad 与横屏 iPhone 打开会话失败（多窗口崩溃）**：
   - 原 `openSessionWindow.ts` 仅用 `max-width: 768px` 判断移动端，导致 iPad（≥ 768px）和横屏 iPhone（844~932px）错误调用桌面 `WebviewWindow` API。
   - 初版统一接入 `isMobilePlatform()`（同时识别 iPhone / iPadOS Desktop UA `MacIntel + maxTouchPoints > 1` / Android），在 iOS/iPadOS 上始终走单窗口内路由。
2. **修复 iOS 切后台 / 锁屏后黑屏（VideoToolbox 会话失效）**：
   - iOS 切后台或锁屏会回收硬件 `VideoDecoder` 会话。
   - 初版在 `H264Decoder` 中增加 `resetForResume()`，配合 `Session.tsx` 监听 `visibilitychange` / `pageshow`，回到前台时自动重建解码器并立即发送 `requestKeyframe` 恢复画面。
3. **补齐 iOS 原生 WebView 体感与安全区适配**：
   - 使用 `100dvh` 替代 `100vh` 解决软键盘与底部手势条遮挡；
   - 禁用橡皮筋回弹（`overscroll-behavior: none`）、禁用长按选字弹窗（`-webkit-touch-callout: none`）与灰色点击高亮（`-webkit-tap-highlight-color: transparent`）；
   - 补齐横屏左右安全区（`env(safe-area-inset-left/right)`）适配 iPhone 灵动岛。
4. **新增 iOS 会话顶部极简状态栏（`IosSessionBar`）**：
   - 对标 Moonlight-iOS / RustDesk Mobile：顶部胶囊条实时显示设备名、连接链路标签、当前触控模式，一键切换「触控板/直触」、呼出「分屏底座」「键盘条」、重置缩放或返回设备列表，支持一键折叠最小化，零遮挡桌面。
5. **纯控制端设备页净化**：
   - iOS 不支持作为被控端运行 `rd-agent`；设备页在检测到移动端/无本地被控核心时自动收敛桌面被控面板，优先呈现「一键连接 + 9 位中间站短码 + 局域网发现 + 已保存设备卡片」。
6. **打通本地与 CI 的 iOS 一键出包与 `Info.ios.plist` 自动合并**：
   - 新增 `scripts/ios-merge-plist.py`：把 `Info.ios.plist`（120Hz ProMotion、局域网权限、Bonjour、iPad 间接指针、横竖屏方向、出口合规）安全合并进 `gen/apple/.../Info.plist`；
   - 新增 `scripts/ios-build.sh`：Mac 本地一键完成「前端构建 → `tauri ios init` → 合并 `Info.ios.plist` → 编译 `aarch64-apple-ios` 静态库 → `xcodebuild` 生成无签名 `.ipa` 或拉起 Xcode 免费 Apple ID 直装真机」；
   - 同步修复 `.github/workflows/mobile.yml`，确保 CI 产出的 IPA 同样包含完整的 `Info.ios.plist` 权限与 120Hz 配置。

---

## 4. 本地构建与安装方式（免费 Apple ID / 侧载）

遵循 `DECISIONS.md` D-006，支持两种零成本真机安装路径：

### 方式 A：Mac + Xcode 免费 Apple ID 直装真机（推荐开发调试）
```bash
# 1. 初始化并准备 iOS 工程（自动合并 Info.ios.plist + 预编 Rust 静态库）
./scripts/ios-build.sh --open-xcode
# 2. 在 Xcode 中选择你的 iPhone/iPad，Signing & Capabilities 选 Personal Team，按 Cmd+R 运行
```

### 方式 B：一键导出无签名 `.ipa`（AltStore / Sideloadly / TrollStore）
```bash
./scripts/ios-build.sh --ipa
# 产物位置：mobile-out/rd-controller-ios-unsigned.ipa
```

---

## 5. v2 演进路线（后续迭代）

- **原生视频层插件（可选）**：针对 iOS 15 或 4K@120Hz 极限码率，通过 Tauri Swift Plugin 桥接 `VTDecompressionSession` + `MTKView` 实现零拷贝 Metal 渲染；
- **iPadOS 原生外设增强**：接入 `GCKeyboard` / `GCMouse` 获取原始相对鼠标位移与完整功能键（含 Esc / Cmd 映射）；
- **安全与后台**：Face ID 应用锁（已预留 `NSFaceIDUsageDescription`）、后台音频保活防止切回微信 30 秒断连。

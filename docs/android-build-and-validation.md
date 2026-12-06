# Android 构建与四平台验证

目标依据：`GEMINI.md` 第 4 项。控制端运行于 Tauri 2 Mobile；Windows 被控端的采集、编码、托盘和注册表依赖继续受平台条件隔离。Android 应用构建通过不代表 iOS/macOS 已完成。

## 本地构建

Windows 需要 JDK 21、Android SDK（platform-tools、build-tools、platforms;android-37）、Android NDK、Rust Android 标准库。仓库中的 `src-tauri/gen/android` 是需保留的原生工程源码；`.so`、APK、Gradle 缓存、`local.properties` 和本机 Tauri 依赖路径均已忽略。

```powershell
rustup target add aarch64-linux-android
$env:JAVA_HOME = '你的 JDK 目录'
$env:ANDROID_HOME = '你的 Android SDK 目录'
$env:NDK_HOME = '你的 NDK 目录'
./scripts/android-build-debug.ps1
```

脚本先运行 Tauri 原生构建。若 Windows 仅因无符号链接权限而失败，且没有 Rust 编译错误，才复制本次已编译的同 ABI 动态库，校验 SHA256，再调用 Gradle 打包。它不会改系统开发者模式，也不会把编译失败伪装为成功。输出的 `target/local-qa/android-aarch64-result.json` 记录 APK 路径、哈希与构建日志。

重复打包时，Gradle先执行该ABI的`cleanPackage…Debug`，仅清理该打包任务声明的产物，再重新打包。实测旧增量APK曾包含约544MB额外ZIP空间，文件膨胀到1.096GB；重新打包后恢复约552MB，签名再次验证通过。该步骤不清理SDK、应用数据或整个项目。

目前 ARM64 Debug 动态库保留调试信息，APK 约 552MB；用于开发验证，发布前仍需 Release 优化、签名和体积检查。`apksigner verify --verbose <APK路径>` 可单独验证签名；这次本地 Debug 包 scheme v2 验证通过。

## 独立模拟器集成验证

`scripts/native-android-probe.mjs` 固定只连接 `emulator-5580` 上名为 `rd_goal_qa` 的独立 AVD，拒绝连接其他设备。准备 Android 16 / API 36、支持 `arm64-v8a` 转译的 Google APIs x86_64 镜像，安装并启动本项目 ARM64 APK。不要使用带私人数据的模拟器。

```powershell
# 一次性准备，保持 SDK 的完整路径，避免调用 PATH 中旧版 adb
& "$env:ANDROID_HOME/platform-tools/adb.exe" -s emulator-5580 install -r <APK路径>
& "$env:ANDROID_HOME/platform-tools/adb.exe" -s emulator-5580 shell am start -W -n com.rd.controller/.MainActivity
cargo build -p rd-agent -p clarity-bench
pnpm -C apps/rd-controller dev
# 在另一个终端执行；若 SDK 不在默认忽略目录，设置 RD_QA_ADB 为 adb.exe 绝对路径
node scripts/native-android-probe.mjs
```

脚本的每一步都使用真实原生 IPC / 网络连接：

1. 校验 APK 的 Tauri 桥、网络权限插件与 WebCodecs；保留真实移动视口，不覆盖为桌面宽度。
2. 启动独立配置的 Windows Agent 和专用 `clarity-bench` 测试窗口，经模拟器的宿主机回环别名完成配对及认证。
3. 使用生产 API、帧路由与 H.264 解码器，在 Canvas 中读取至少 30 个 CRC 正确且不重复的光学时间码；按测试窗口客户区读取，排除编码表面填充的黑边。
4. 仅向已枚举的测试窗口发送一次 `(100,200)` 左键点击，核对窗口标题的计数和坐标，不控制用户桌面。
5. 将随机的 262281 字节中文文件拉到 Android 应用私有目录，再推回独立测试目录，逐字节和 SHA256 比对。
6. 打开远程 `cmd.exe` PTY，以环境变量展开生成标记，避免只收到命令回显就误判成功；验证后发送 `exit`。
7. 停止并重新启动本项目 APK，比对身份文件哈希，确认配对设备仍存在。只输出哈希，不读取或输出身份私钥。

原始结果和子进程日志位于 `target/local-qa/native-android-*`。脚本关闭自己启动的 Agent/测试窗口并移除 ADB 映射；不会停止全局 ADB 服务或其他设备。每次测试先冷启动本项目应用，避免中断的调试会话遗留解码器。

本轮 PNG 导出/调试器截图出现过黑图及 ADB/CDP 断连；独立 `adb exec-out screencap -p` 发现模拟器 SystemUI 无响应弹窗。原因尚未定位，不将黑图作成功证据；默认探针保留逐帧 CRC 与原生功能证据，界面稳定性仍未通过。真实系统截图见本轮四平台报告。

这是**原生 APK 后端 + Vite 加载的生产前端模块**集成验证，尚不是安装包内 UI 手势验收。模拟器经 ARM 转译，测试请求 5fps 以检查功能；其耗时不能用于真实手机、4K/144Hz或端到端延迟门禁。

## 安装包内界面检查

```powershell
node scripts/native-android-ui-probe.mjs
```

此脚本使用实际APK内置页面，不依赖Vite，不加载模拟API或替代界面。它检查默认简洁模式、首页输入框、当前设置页的模式联动、更多→工具→文件传输入口，并通过独立模拟器的系统旋转检查横屏。系统截图使用ADB原始PNG，UI层级文件每次使用唯一名称，避免复用旧结果；若dump进程异常退出但写出了文件，必须重新读取并验证新XML完整性，异常退出码仍记录在结果中。退出前恢复模拟器原有旋转设置并移除自己的CDP映射。

结果位于`target/local-qa/native-android-ui-*`。2026-12-05的新ARM64 APK通过此脚本的限定门禁：高级及简洁双向切换成功确认后立即强停，先在应用停止期间读取原生文件，再启动并核对恢复；横竖屏按原生系统栏/刘海几何检查安全区。模式原生保存确认后界面才更新，不依赖WebView延迟刷新。证据与人工步骤见[原生偏好与系统栏验证](../09_test/2026-12-05-原生偏好与系统栏验证.md)。

这不代表物理手机、真实会话手势、输入法或长期稳定性通过。模拟器首次开机仍出现过SystemUI服务超时，时间早于应用启动；选择等待后继续测试不等于修复系统问题。12月4日的[历史失败报告](../09_test/2026-12-04-移动布局与简洁模式验证.md)及`passed:false`原始记录保留；本轮工具页dump异常退出137也保留，只有确认唯一新XML完整才继续。

同日最终APK还检查13项连接教学目录及原生移动能力边界：A-B、全预设压测和本机沙盒必须明确拒绝未实现，不能返回固定指标或空成功。新包三项拒绝、偏好与系统栏复测通过，最新包哈希见[实验室教学与测量边界验证](../09_test/2026-12-05-实验室教学与测量边界验证.md)。

## Android 局域网权限

Android 17、目标 SDK 37 起要求 `ACCESS_LOCAL_NETWORK` 运行时权限，详见 [Android 官方说明](https://developer.android.com/privacy-and-security/local-network-permission)。原生工程已声明权限并实现检查、请求和打开本应用设置；局域网扫描在操作前检查。用户拒绝后不反复弹窗，设备页显示恢复入口；返回应用时重新检查，公网连接不因局域网权限被整体禁用。

Android 16 本轮验证 `required=false, granted=true`。当前可用模拟器镜像为 API 36，**API 37 的拒绝、永久拒绝、撤销和恢复仍需目标系统实测**。

## 真机人工步骤

| 步骤 | 操作 | 通过条件 / 留证 |
|---|---|---|
| 首次启动 | 在测试手机安装 APK，首次启动，保持默认简洁模式 | 主界面可见且可点击，无白屏/崩溃；记录设备、系统、WebView 版本及截图 |
| 首次 LAN | 电脑启动被控端，手机与电脑同网；从手机开始扫描、配对并连接 | 从开始操作计时到完整桌面可控制，小于30秒；记录每一步和总时长，不把 Activity 启动耗时当连接耗时 |
| 权限（API37） | 先拒绝局域网，再扫描；从提示允许；在系统设置撤销并返回 | 拒绝时有恢复入口，不反复强弹；恢复后能扫描；撤销后提示更新，公网路径仍可尝试 |
| 触控与键盘 | 在测试窗口轻点、长按、拖动、滚动、输入中英文，切横/竖屏 | 点击位置正确、无粘键；输入法不遮挡主要动作，旋转后画面和坐标保持一致 |
| 多屏/窗口 | 从完整桌面切显示器，新增单窗口和终端标签，再切回 | 所选画面与输入目标一致；关闭标签后资源释放 |
| 文件 | 更多→工具→文件传输，双向传中文文件、同名文件和目录 | 目标目录正确，字节一致，失败可重试；外部文件选择/共享存储另测，私有目录成功不代表 SAF 已完成 |
| 终端 | 更多→工具→终端，运行标记输出、调整窗口、退出 | 输出与输入均正确，软键盘可用，断线后状态明确 |
| 重启/断网 | 退出并重开 APK，再断 Wi-Fi、恢复网络 | 身份和已配对设备保留，无重复配对；恢复行为清楚，不静默假连通 |
| 性能 | 在具备相应能力的真机/显示器上选择4K/144并记录遥测 | 按真实链路延迟/帧率/码率门禁报告，不能用模拟器5fps或编码器子基准替代 |

## 共享库目标检查

```powershell
rustup target add aarch64-linux-android aarch64-apple-darwin aarch64-apple-ios
./scripts/check-shared-platforms.ps1 -NdkHome $env:NDK_HOME
```

Android 检查九个共享核心，包含网络、安全、隧道、启动器和 SSH；Apple 目标在 Windows 上只检查七个可移植库的元数据。完整日志与带时间/锁文件哈希的清单在 `target/local-qa/shared-platforms.json`。这不替代 Xcode SDK 下的 Apple 应用链接、签名、权限或实际运行；共享网络核心的完整 Apple 构建也仍需 Mac 环境。

# 快速启动：应用目录与本机/远端执行

## 使用

入口为主窗口「更多 → 工具 → 快速启动」。先选择「本机」或一台已配对的远端电脑；远端未连接时，点击「连接并加载应用」，无需打开远程桌面。

- 「扫描应用」更新所选电脑的目录，打开页面仅加载已保存目录，不自动扫描或启动。
- 「设为常用」保留扫描条目；「添加应用」接受应用完整路径，可选名称。本机可使用系统文件选择器，远端使用该电脑的目录浏览器。
- Windows 接受 `.exe` / `.lnk`；macOS 接受 `.app` / 可执行文件；Linux 接受 `.desktop` / 可执行文件。路径不是命令行，不接受附加参数。需要参数时使用系统快捷方式。
- 点击「打开」会把应用交给所选电脑的操作系统。成功回执表示系统接受打开请求，不保证程序持续运行、成功初始化或自动切到前台。
- 常用列表和扫描目录保存于执行端配置目录下的 `launcher/launcher.json`；控制端不另存远端应用路径。移出常用不会卸载程序，也不会删除磁盘文件。
- 失效文件路径禁用「打开」。Windows 应用菜单 ID 只能在实际启动时由 Shell 确认是否仍有效；卸载应用后请重新扫描。
- 手机本机不扫描桌面应用，可通过同一页面管理远端电脑。

## 平台与扫描范围

| 平台 | 扫描来源 | 打开方式 | 当前验证边界 |
|---|---|---|---|
| Windows | 当前/所有用户开始菜单、桌面、Program Files，以及 `Get-StartApps` 应用菜单 | `ShellExecuteExW`，单路径，无命令解释器 | 本机实际扫描、本机及配对 Agent 真实启动测试通过 |
| macOS | `/Applications`、`/System/Applications`、`~/Applications`；不进入应用包内部 | `.app` 交给 `/usr/bin/open -a`，可执行文件直接启动 | 应用包扫描使用目录夹具验证；待 Mac 构建与真机 |
| Linux | XDG 用户/系统应用菜单；隐藏条目及用户覆盖规则 | `.desktop` 交给 `gio launch`，可执行文件直接启动 | desktop 文件夹具验证；编译检查另见验证报告 |
| iOS / Android | 本机无桌面目录 | 通过已配对连接操作远端 | 核心使用条件编译；待移动端构建与真机 |

扫描是有界目录遍历：最多检查 40,000 个条目，扫描结果最多 4,000 项，常用最多 256 项；不递归跟随目录符号链接。读取失败或达到上限会显示提示，可手动补充路径。Windows 补充菜单扫描最多等待 8 秒，使用隐藏窗口的固定脚本，不拼接用户输入。

Windows 服务 Session 0 不具备用户交互桌面，目录可扫描但不提供打开能力；在登录用户桌面运行 rd 后使用。启动 UAC 程序、损坏快捷方式、系统策略阻止等失败均交给操作系统处理并返回错误。

## 模块与协议

| 层 | 位置 | 职责 |
|---|---|---|
| 可复用核心 | `crates/rd-launcher` | 扫描、路径/类型校验、稳定 ID、原子持久化与平台启动 |
| 协议 | `proto/rd.proto` tag 67/68 | `LauncherRequest` / `LauncherReply`，版本 1 |
| 被控端 | `apps/rd-agent/src/launcher_handler.rs` | 鉴权后派发，有界后台任务、暂停/断线复核与操作审计 |
| 控制端 | `src-tauri/src/commands/launcher.rs` | 本机共享内嵌 Agent 的目录实例，或调用所选远端 RPC |
| 界面 | `src/pages/QuickLauncher.tsx` | 执行端选择、目录、常用、添加、搜索与每页 50 项 |
| 说明目录 | `src/tools/registry.ts` | 场景、来源、作用端、生效时机、可复用模块；高级模式展开 |

只有已配对并完成指纹认证的连接可进入远端 handler。启动只接收已登记的应用 ID；任意路径不能直接作为 ID 执行。后台任务开始、慢操作结束及启动前重新检查暂停/断线状态。暂停不会关闭已经交给系统运行的应用。

旧 Agent 忽略未知协议消息，控制端可能等待现有 RPC 超时，再提示检查两端升级。未声称兼容旧版远端快速启动。

系统启动接口参考：[Microsoft ShellExecuteExW](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-shellexecuteexw)；Linux 菜单解析参考 [Desktop Entry Specification](https://specifications.freedesktop.org/desktop-entry/latest-single/)。实现未导入 UU 远程源码或协议。

详细人工步骤和自动验证结果见 `09_test/2026-12-04-快速启动验证.md`。

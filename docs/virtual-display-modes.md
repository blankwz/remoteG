# 虚拟屏模式与刷新率

适用场景：Windows 被控端的手机自适应桌面、独立高分辨率桌面，以及高刷串流的前置条件验证。执行端是 `rd-agent`；复用模块是 `crates/rd-vdisplay`。驱动采用 [virtual-display-rs](https://github.com/MolotovCherry/virtual-display-rs) 的模式登记与移除机制，本机验证对象为已安装的 master 0.4.0-dev byte 管道驱动，不能直接套用到旧版消息管道。

## 配置与生效

在被控端实际配置目录的 `agent.toml` 中设置，重启 Agent，再开始新的虚拟屏会话：

```toml
[virtual_display]
enabled = true
profile = "desktop"
desktop_width = 3840
desktop_height = 2160
refresh_rate_hz = 144
```

`desktop` 登记单一桌面模式，不受手机 540～1080 宽度档位限制。默认仍为 `phone`，保留原来的手机比例、逻辑宽度及窗口需求选档；默认请求刷新率从 60 改为 144。兼容低刷场景可显式设置：

```toml
[virtual_display]
enabled = true
profile = "phone"
refresh_rate_hz = 60
```

手机参数 `phone_width`、`phone_height`、`points` 继续有效；桌面默认尺寸为 3840×2160。刷新率允许请求 20～360Hz，模式尺寸允许 64～16384 像素，最终仍受驱动和系统能力约束。这些参数范围不代表编码器支持所有尺寸。

配置不会自动替换默认完整桌面入口。主动创建仍由已有虚拟屏启动流程触发；测试使用 `RD_VDISPLAY=1` 提前创建。配置不是会话中的热切换接口，多会话共享已有虚拟屏时也不会自动重建。

## 请求值与读回值

每个登记档位包含所请求的刷新率；宽度换档时一并设置刷新率。Windows 后端先用 `CDS_TEST` 检查，再以 flags=0 临时应用 `DM_PELSWIDTH`、`DM_PELSHEIGHT` 和 `DM_DISPLAYFREQUENCY`，保留当前位置等字段，不请求写入注册表。API 语义见 [ChangeDisplaySettingsExW](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-changedisplaysettingsexw)。

通过 [EnumDisplaySettingsExW](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-enumdisplaysettingsexw) 读取当前模式。`DisplayInfo.refresh_rate_hz` 是系统上报的整数 Hz；0/1 按未知处理为 `None`。创建和换档必须同时匹配尺寸、刷新率，未知或错误刷新率不能当成功。

系统模式 144Hz、采集帧率、编码帧率、解码绘制帧率、物理屏扫描是不同证据。本轮仅证明模式与生命周期；实际 4K144 视频、≥200Mbps、端到端延迟和物理呈现仍需独立测量。

## 可复用接口与清理

- `ScreenFit::fixed_size(width, height)` 创建独立桌面模式；`with_refresh_rate(hz)` 指定刷新率。直接构造 `ScreenFit` 的调用方需补 `refresh_rate_hz`。
- `VDisplayBackend::switch_mode` 新增 Hz 参数；`DisplayInfo` 新增可选读回值。假后端也区分请求与读回，支持错误/未知模式测试。
- `VDisplay::open_with_options` / `with_backend_options` 可指定独立登记名称，设置 `reclaim_stale=false` 避免回收其他会话。默认接口保持原来的 `rd-vdisplay` 同名残留回收行为。
- 参数在登记前校验。初次 Notify 部分失败、出现超时、初始模式不符均尝试清理本次 ID 和名称；回滚失败保留双重错误。换档和撤屏先核对归属，归属变化则拒绝操作；撤屏失败可重试。

这些归属检查不提供驱动并发事务。测试期间不要同时在其他程序中修改同一驱动登记；探针不会把旧快照整体写回覆盖别人。

## 复现与人工核对

从仓库根目录运行。以下硬件用例会短暂创建显示器，需要已安装上述驱动；不执行驱动安装。

```powershell
cargo test -p rd-vdisplay
cargo clippy -p rd-vdisplay --all-targets -- -D warnings
cargo run -p rd-vdisplay --example high_refresh_probe -- --apply
cargo test -p rd-vdisplay --test real_driver -- --ignored --nocapture
cargo test -p rd-agent --test e2e desktop_virtual_display_4k144_mode -- --ignored --nocapture
```

1. 先结束已有 RD 虚拟屏会话。真实手机和 Agent 用例遇到已登记的 `rd-vdisplay` 会拒绝运行，避免回收正在使用的屏；独立模式探针使用唯一名称。
2. 模式探针应输出三阶段 3840×2160、144/60/144Hz，`passed=true`，每阶段登记未变、拓扑恢复。三个阶段各自创建、关闭，不是存活会话的热切换测试。
3. 手机用例应验证 540×950→1080×1900，两个模式读回均为 144Hz；退出后原登记和拓扑一致。
4. Agent 用例会建立隔离配置、真实配对连接，等待 Created 和系统 3840×2160@144Hz，断开后核对恢复；应输出 `RD_AGENT_VDISPLAY_PROBE` 的两个恢复布尔值为 true。它没有打开视频采集，不测 144fps。
5. 人工复核可在屏存活时查看 Windows 显示设置中的实际模式，退出后确认原显示器排列、分辨率和刷新率恢复。异常时保留失败输出，核对所属登记，不删除其他软件的虚拟屏。

本机原始证据、校验范围与未通过目标见 [高刷模式验证报告](../09_test/2026-12-05-虚拟屏高刷模式验证.md)。

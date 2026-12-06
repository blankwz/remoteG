# clarity-bench — 文字清晰度与延迟基准工具

可重复的测试窗口（`testwin`）与像素比对工具（`compare`），用数字证明"字清晰"（逐像素一致）与端到端延迟。
对应测试策略 `09_test/测试策略.md`（文字区 PSNR = ∞ 目标）。

## 构建

```bash
cargo build -p clarity-bench --release
# 产物：target/release/clarity-bench.exe
```

仅 Windows（testwin 使用 Win32/GDI）；`compare` 纯 Rust 可跨平台。

## 子命令

### 1. testwin — 被控端测试窗口

```bash
clarity-bench testwin [--mode static|scroll|clock] [--size 1280x800] [--trace-paint]
clarity-bench testwin --mode clock --layered-clock --source-fps 144 --size 3840x2160
```

- `--mode static`（默认）：静止画面，用于清晰度基准。
- `--mode scroll`：文字区每帧滚动 1 px（循环），用于运动清晰度参考。
- `--mode clock`：静止画面 + 右上角大号毫秒时间码 + 帧计数，计时器目标约60Hz；实际独立码速率需测量，不保证60fps。
- `--size WxH`：客户区尺寸（物理像素），默认 `1280x800`。
- `--trace-paint`：输出源CPU绘制区间及时间码，用于原生探针的 `--trace-source` 关联。区间不代表GPU完成或DWM呈现，输出可能扰动调度；与无追踪基线分开报告。见[测量方法](../../docs/latency-measurement.md)。
- `--cached-clock`：仅用于clock，缓存静态背景与工作位图，用进程内高精度等待计时器替代16ms窗口计时器，仍以BitBlt呈现。默认旧模式保持独立基线。
- `--layered-clock`：包含缓存与高精度计时器，使用无边框分层窗口及UpdateLayeredWindow整窗呈现；用于核对大于物理屏幕的测试源。本机BitBlt超屏4K曾缺失边缘/时间码，实际尺寸符合请求仍不能算成功。
- `--source-fps 1..240`：仅缓存/分层clock可用，默认60；表示请求频率。原生输出`RD_SOURCE_CONFIG`报告模式、计时器、实际客户区；追踪的`sourceCadence`与解码独立码频率分别报告，均不代替物理刷新率或144Hz验收。高精度计时器需要Windows 10 1803或更新系统，失败直接报错，不修改系统全局计时器精度。

`RD_SOURCE_PAINT` schema 2将呈现阶段统一为`presentationApi`、`markerToPresentUs`、`presentApiUs`、`markerToPaintEndUs`；读取器仍兼容旧BitBlt字段。没有移动时间码生成位置、增加GdiFlush或扣除源绘制耗时。

`RD_SOURCE_READY`在初始ShowWindow/UpdateWindow返回后才输出实际客户区；父进程应等它再聚焦控制端。提前输出的配置行不足以证明窗口已显示，曾出现源窗口较晚激活抢回前台的竞态。就绪信号不代表GPU/DWM完成，像素完整性与CRC仍须另验。

窗口内容（PerMonitorV2 DPI 感知，GDI 绘制，各 DPI 下按实际 DPI 缩放）：

| 区域 | 内容 | 用途 |
|---|---|---|
| 四角 | 16×16 纯 `#FF00FF` 块 + 相邻 16×16 黑白棋盘 | compare 定位标记（对齐/裁剪） |
| 左侧 | 9/10/11/12/14/16 pt，ClearType 与灰度各一行，中英文混排 | 文字清晰度 |
| 左下 | 彩色字配彩色背景：红/蓝、蓝/绿、绿/红 | 彩色文字与色彩还原 |
| 右侧 | 1 px 细线（间距 1/2/3）与 1 px 网格 | 细线/高频细节 |
| 右上 | clock 模式：`HH:MM:SS.mmm frame=N`（等宽字体右对齐） | 延迟测量 |
| 左下时间码 | clock 模式额外 96 位黑白格（Unix毫秒/帧计数/CRC） | 原生链路光学解码校验，见 `scripts/native-latency-probe.mjs` |
| 底部 | `clicks=<n> last=<x>,<y>`（同时写入窗口标题） | T-025 输入测试 |
| 右键 | 3 项上下文菜单（TrackPopupMenu） | T-025 窗口组用例 |

左键点击会更新标题：`clarity-bench clicks=<n> last=<x>,<y>`，供 T-025 通过窗口标题读取。

### 2. compare — 两张截图比对

```bash
clarity-bench compare <source.png> <received.png> [--json] [--text-region x,y,w,h]
```

流程：分别在两图中找 `#FF00FF` 像素的外接矩形 → 两侧矩形尺寸一致即按标记对齐（天然支持整图平移）→ 在对齐区域内计算指标。标记缺失或尺寸不一致时退化为整图同坐标比对（`aligned=false`）。

输出字段：

| 字段 | 含义 |
|---|---|
| `exact_ratio` | 比对区域内逐像素完全一致比例（0.0~1.0） |
| `text_exact_ratio` | 文字区一致比例。默认文字区 = 比对区域向内收缩 5%（≤24px，避开角标与棋盘）；`--text-region x,y,w,h` 可显式指定（source 坐标） |
| `psnr` | PSNR（dB）；**JSON 中 `null` 表示逐像素一致（PSNR = ∞）** |
| `max_err` | 最大单通道误差（0~255） |
| `aligned` / `region` / `text_region` | 对齐方式与实际比对区域（诊断用） |

判读标准（静止画面，09_test/测试策略.md）：

- 完美：`exact_ratio = 1.0`、`text_exact_ratio = 1.0`、`psnr = null`、`max_err = 0`；
- 可接受（有损链路）：以 `text_exact_ratio` 与 `psnr` 为主要指标，按 Epic 成功指标评估。

### 3. capture — WGC 源窗口抓图（Windows）

```bash
clarity-bench capture <窗口标题> <out.png>
```

已接入 `rd-capture-win`，可用唯一精确窗口标题或 `hwnd:十进制句柄`：

```bash
clarity-bench capture hwnd:123456 source.png
```

10 秒内等待完整 CPU 像素，不启动编码；重名标题要求改用 HWND。输出原始客户区 PNG 与 `RD_CAPTURE_SAMPLE` 像素信息，可用于核对编码/解码色彩范围。其他平台明确报告不支持 WGC。

### 4. window-state — 自建控制端的窗口状态（Windows）

```powershell
clarity-bench window-state 12345
```

只读输出指定PID的可见/非最小化窗口计数及前台是否属于该PID，不输出其他窗口标题或进程ID。探针在测量前后调用，以OS状态与原生/文档可见性共同判断环境是否有效；不强制抢焦点或绕过Windows限制。

## 清晰度测量步骤（完整）

1. **被控端打开测试窗口**：`clarity-bench testwin --mode static --size 1280x800`，窗口置前且不被遮挡。
2. **截取源图 source.png**：
   - `clarity-bench capture "clarity-bench clicks=0 last=-,-" source.png`（使用当前完整标题；也可用 `hwnd:` 精确指定）；
   - 也可截取测试窗口**客户区**（不含标题栏/边框），compare 会按四角品红标记定位客户区。
3. **控制端导出画面**：控制端连接该窗口后按 `Ctrl+Shift+S` 导出当前画面为 received.png（静止 ≥300 ms 后导出，符合测试策略"静止 300 ms 后截取"）。
4. **比对**：
   ```bash
   clarity-bench compare source.png received.png --json
   ```
5. **判读**：`exact_ratio=1.0、text_exact_ratio=1.0、psnr=null、max_err=0` 即"字清晰"达成；否则按 `max_err` 与区域分布定位劣化来源（缩放、色彩转换、编码损失）。

注意事项：
- 截图不得经过缩放；两侧须处于同一 DPI 环境（窗口为 PerMonitorV2，150% 显示下客户区即 1280×800 物理像素）。
- 控制端导出若为有损编码（JPEG 等），`psnr` 不可能为 `null`，属预期；判定以方案约定的阈值为准。
- 轻微模糊/有损会侵蚀品红标记边缘导致两侧标记外接矩形不再精确等大，此时 compare 退化为整图同坐标比对（`aligned=false`），指标仍然有效；若整图有平移则需先按标记对齐（保持无损路径）。

## 延迟测量方法（clock 模式）

### 方法 A：截图时间码比对（两端 NTP 同步）

1. 两端时钟经 NTP 同步（偏差记为 ε）。
2. 被控端：`clarity-bench testwin --mode clock`。
3. 控制端：记录按下截图的本地时刻 `t_local`（精确到 ms），截取控制端画面。
4. 读出截图中时间码 `t_remote`（`HH:MM:SS.mmm`）。
5. 端到端延迟 ≈ `t_local - t_remote`（含截图自身耗时需扣除；重复 10+ 次取中位数，报告中同时给出 ε）。

### 方法 B：输入→画面回环（无需时钟同步）

1. 被控端 `testwin --mode clock`；控制端画面与被控端同屏可见（或录屏）。
2. 在控制端触发一次可观察的输入（如点击测试窗口——底部 `clicks` 计数 +1）。
3. 用高帧率录屏（≥60 fps）或逐帧导出，测量"输入动作帧 → 画面出现变化帧"的间隔。
4. 延迟 = 帧间隔 / 帧率。重复多次取中位数。

### 方法 C：帧计数验证刷新率

clock 模式右上角 `frame=N` 每帧递增；连续两次截屏差值 ÷ 时间差即为链路实际刷新率参考。

## 开发

### GPU 时间码源与虚拟屏捕获

适用场景：排除 4K GDI 绘制本身的负担，定位高刷源、合成、捕获和视频链路的不同速率。仅用于 Windows 开发验证，模块为 `src/testwin/gpu.rs`、`src/source_probe.rs`；不改变产品默认采集或编码器。旧 `gdi`、`cached`、`layered` 源均保留。

GPU 源启动时把原有文字/细线/四角图上传一次，逐帧执行 GPU 复制、两组 [ClearView 矩形更新](https://learn.microsoft.com/en-us/windows/win32/api/d3d11_1/nf-d3d11_1-id3d11devicecontext1-clearview) 和 [Present(0)](https://learn.microsoft.com/en-us/windows/win32/api/dxgi/nf-dxgi-idxgiswapchain-present)。动态信息采用原有 96bit 光学时间码，普通文字背景保持静态；提交成功不代表 GPU 完成或物理显示。请求硬件 D3D11，不静默回退 WARP。源模式在进程启动时生效。

在仓库根目录运行：

```powershell
cargo build -p clarity-bench
target/debug/clarity-bench.exe testwin --mode clock --size 3840x2160 --gpu-clock --source-fps 144 --trace-paint
```

关闭该窗口后，再执行隔离的真实驱动探针；需要已安装兼容的 virtual-display-rs 驱动，不安装驱动、不清其他会话：

```powershell
target/debug/clarity-bench.exe gpu-source-probe --apply 60 window
target/debug/clarity-bench.exe gpu-source-probe --apply 144 window
target/debug/clarity-bench.exe gpu-source-probe --apply 144 monitor
```

1. 每次创建唯一名称的 4K 虚拟屏，系统读回 Hz。源通过 `--origin X,Y` 直接在该屏创建；隔离探针使用 `--fullscreen`，源自己请求正常激活并声明全屏，实际窗口必须精确覆盖该屏。退出时关闭自建源、撤屏，并核对完整登记和拓扑恢复。
2. 校验源就绪、位置、WGC 实际尺寸与四角。WGC 新建窗口暂时拒绝时最多重试10秒，逐次错误留证。窗口捕获保存测试图PNG；整屏探针不保存整个桌面原图。命中检测只输出指定点是否属于源窗口/系统任务栏，不输出其他窗口标题、句柄或进程。
3. 初次有效CPU帧后立即切GPU模式，预热最多10秒，要求连续500ms CRC和真实4K四角全有效，记录所有预热失败。随后固定测量约5秒，160×64 GPU读回图集包含160×60时间码与四个1px角点，**每个测量帧**均校验CRC和四角。源提交、有效独立码/测量秒、观察器P95分别报告；完整性要求CRC、角点全有效且位置不变。速率诊断门槛仍为模式Hz的95%，不等于最终144fps长稳验收。
4. 查看 `target/local-qa/gpu-source-*/result.json` 的 `integrityPassed`、`ratePassed`、`driverStateRestored`、`topologyRestored`。完整性或速率失败退出码为 2；运行结束有结果文件不等于通过。

早期整屏失败已确认包含系统任务栏遮挡和启动过渡；修正全屏源及预热后，整屏测量阶段的CRC和四角可全有效，144Hz模式仍约60码/秒，速率未过。旧失败保留于 [首轮报告](../../09_test/2026-12-05-GPU测试源与高刷捕获验证.md)，复核见 [遮挡与供帧诊断](../../09_test/2026-12-05-整屏遮挡与供帧诊断.md)。

`display-path.json` 是 [QueryDisplayConfig](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-querydisplayconfig) 的所选屏只读路径/目标时序；不是实际帧率。`capture-backend.json` 保留实际后端、时钟单位和接口结果（旧版文件名为 `wgc-session-interval.json`）。WGC计数器通过 `WindowCapture::enable_counters()` 单次开启，默认关闭，无逐帧日志、不改节流；`captureCounters` 区分回调、取帧、节流、投递、处理失败和纹理池占用，边界快照允许在途回调造成一帧偏差。

测试源使用 [MarkFullscreenWindow](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-itaskbarlist2-markfullscreenwindow) 标记自己，不修改系统任务栏设置；激活未成功或被遮挡时仍按实际像素门禁判断。默认 `testwin` 保持原行为，独立 `--fullscreen` 仅允许GPU源、显式坐标及精确匹配的显示器尺寸。

### Desktop Duplication 整屏对照

同一探针可显式选择独立的 DXGI 后端，作用于被控侧捕获；模块为 `crates/rd-capture-win/src/desktop_duplication.rs`，出处是微软 [Desktop Duplication API](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/desktop-dup-api)。仅探针启动时选择，尚未接入Agent生产路径，产品仍使用WGC。

```powershell
target/debug/clarity-bench.exe gpu-source-probe --apply 144 monitor immediate
target/debug/clarity-bench.exe gpu-source-probe --apply 144 duplication immediate
target/debug/clarity-bench.exe gpu-source-probe --apply 144 duplication vsync
```

第四参数可选：不传则保持 `Present(0)` 且不采样呈现统计；`immediate` 为 `Present(0)`、`vsync` 为 `Present(1)`，两者均显式开启低频统计。单独启动GPU源可用 `--present-sync-interval 0|1 --present-stats`。这些参数只用于源端实验，不能把提交成功或统计计数称为实际视频帧率。`RD_SOURCE_PRESENT_STATS` 原样保留统计错误；微软说明 [GetFrameStatistics](https://learn.microsoft.com/en-us/windows/win32/api/dxgi/nf-dxgi-idxgiswapchain-getframestatistics) 在多显示器等情况下可能不可靠，不能用它证明物理扫描。

DD按明确HMONITOR选择所属适配器，不改捕其他屏；每次轮询最多等待50ms。只投递真实桌面更新，指针独立更新不充当视频帧。自有四张GPU纹理在消费者及缓存克隆仍持有时不复用；无空闲槽返回背压。DXGI原始QPC ticks按系统频率换算，WGC本身已是100ns单位。DD计数器为实际轮询/取得/超时/指针/池忙/投递数，不冒充WGC回调数。光标独立形状尚未合成；旋转、受保护内容、访问丢失及运行中换档不属于已完成兼容性，调用者须处理明确错误并重建原目标。

DD探针额外在测量前实际占满四张GPU纹理，验证缓存克隆背压、释放恢复及持有纹理内容不变，写入 `desktop-dup-lease-check.json`。该检查通过也不能代替随后的五秒像素及速率门禁。`measurement-diagnostics.json` 保存测量计数，即使不足30个有效独立码而无法生成速率。所有失败保留；阶段实现及实测边界见 [ADR-0001](../../docs/adr/0001-windows-desktop-capture-backends.md) 和 [对照报告](../../09_test/2026-12-06-DesktopDuplication对照验证.md)。

### 源端像素自检与输出时序

用于区分源绘制、Present之后的画面异常及实际捕获速率。参数只影响自建测试源，默认关闭；不调整Agent或控制端画面设置。

```powershell
target/debug/clarity-bench.exe gpu-source-probe --apply 144 monitor immediate verify-source
target/debug/clarity-bench.exe gpu-source-probe --apply 144 duplication immediate verify-source
target/debug/clarity-bench.exe gpu-source-probe --apply 60 duplication immediate verify-source
target/debug/clarity-bench.exe gpu-source-probe --apply 144 monitor immediate verify-source allow-tearing
```

`verify-source` 使源在**每次Present前**读回自身GPU后缓冲的96个码元中心和四角：时间码须与当次预期编码完全一致、四角须为品红，失败即终止源，原始 `RD_SOURCE_GPU_VERIFY` 留证。它不是整张4K图的逐像素验证；同步读回会改变GPU调度并增加开销。结果按时间码和帧号计数匹配全部已记录的源提交；缺少/重复/错误自检不能冒充完整覆盖，清理时未提交的末尾检查另计。`sourceVerification` 和其错误即使在捕获门禁失败时仍保存；`readbackP95Us` 单列开销，不当成产品性能提升。

该选项还会在源和捕获关闭后、撤除本次虚拟屏前，对指定设备名执行120次 [WaitForVBlank](https://learn.microsoft.com/en-us/windows/win32/api/dxgi/nf-dxgi-idxgioutput-waitforvblank)，保留119个间隔及原始 `output-vblank.log`。等待调用运行在自建子进程中，由父进程限制6秒并清理；失败记录为 `outputTimingError`，不改捕主屏。此结果包含调度及空闲状态，只是API返回时序，不证明物理扫描、视频帧率或采集期间的输出时序。

单独运行源可用 `--verify-gpu-source`。`--allow-tearing` 或探针尾部 `allow-tearing` 是另一个显式源端实验：须GPU源、Present(0)，先查询硬件支持，再同时设置交换链创建与Present标志；不支持则报错，不静默忽略。它不保证解除帧率限制，依据见 [微软Vsync-off说明](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/variable-refresh-rate-displays)。两种尾部选项可独立使用，均需先给出 `immediate|vsync`，且tearing只允许immediate。

八轮自检、60Hz正向对照及未通过的144Hz结果见 [源端自检报告](../../09_test/2026-12-06-源端像素自检与输出时序.md)。

完整原生链路需先在另一个终端进入 `apps/rd-controller` 运行 `npm run dev`，再在仓库根目录执行：

```powershell
node scripts/native-latency-probe.mjs 300 --source-mode gpu --source-fps 144 --source-size 3840x2160 --optical-readback roi --ipc-inline-limit 16384 --trace-source --gate
```

该命令使用现有 Debug 控制端，需已按 `docs/frame-ipc-experiment.md` 构建；默认测量在当前物理桌面，**不会自动使用虚拟屏探针**。本机物理输出仍为 60Hz。`--gate` 核对延迟和环境，不能代替 144fps 验收；不要把更换测试源带来的结果变化称为产品性能提升。测量期间保持控制端主窗口在前台；`controllerEnvironmentValid=false` 的整轮数据只作调试，不进入延迟门禁。

```bash
cargo test -p clarity-bench      # 集成测试（tests/compare.rs）
cargo clippy -p clarity-bench -- -D warnings
```

`tests/compare.rs` 覆盖任务卡三用例：同图 100%、3×3 均值模糊显著下降、平移 3 px 对齐成功，另含 PNG 往返一致性。

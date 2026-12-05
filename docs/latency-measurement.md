# 真实链路延迟测量

## 三种证据的边界

| 工具 | 起点与终点 | 覆盖 | 不能据此声称 |
|---|---|---|---|
| `local_e2e_latency_gate` 历史 Cargo 测试目标 | 预建 GPU 纹理提交→编码→QUIC→接收端内存拼包 | 真实 GPU 硬编、QUIC、部分帧封装 | WGC、Tauri IPC、WebCodecs、Canvas 或显示器均未经过 |
| 生产解码器 `FrameMetrics` | WebView 中 `decoder.push`→`drawImage` 返回 | 实际 WebCodecs 输出、微任务等待、Canvas 提交；最后 300 个成功绘制帧的分位数及计数 | 远端采集、编码、网络、原生 IPC、合成器或物理扫描延迟 |
| `scripts/native-latency-probe.mjs` | 同一电脑上源窗口 GDI 时间码绘制→控制端 Canvas 首次提交此码 | 真实源窗口、WGC、编码、QUIC、原生 Tauri Raw Channel、WebCodecs、Canvas | 跨电脑时钟同步、物理显示器扫描；800×600 测试源不代表 4K@144Hz 验收；计时器目标60Hz不等于实际更新率 |

旧目标文件名为保留命令兼容而保留，测试函数已改为 `encode_transport_latency_gate`，输出明确标为 `PARTIAL PIPELINE`。没有样本或收帧不足 300 时失败，不能把空数组当作 0ms。帧率按绝对期限发送，报告请求帧率与实际接收速率，不再把固定 8ms sleep 描述为 60Hz。

## 生产解码器修复

输入帧头与提交时刻按 WebCodecs timestamp 保存；输出及待绘制槽携带它们直到实际绘制完成。FrameAck 只回报真正成功绘制的帧号，不能取最近收到但尚未输出的帧。微任务合并时被替换的 VideoFrame 立即释放；旧解码器的迟到输出、时间戳无法匹配的输出和失败绘制均不会产生成功回执。配置失败后的 close 仍会释放资源。

统计中的 `fps` 是成功 Canvas 提交数，`decodedFps` 是匹配成功的解码输出数，都不表示显示器扫描频率。记录 `received/submitted/decoded/painted`、关键帧前丢弃、积压丢弃、绘制前替换、无法匹配、绘制失败及重建次数。无有效时长样本时分位数为 `null`。

在会话内打开实验室并复制诊断日志，可得到本 WebView 最近 60 秒、最多 32 个窗口的测量摘要，含更新时间与未测阶段。只记录计数、耗时和窗口/设备标识，不记录画面内容。WebCodecs 输出时间戳与资源释放语义参考 [W3C WebCodecs](https://www.w3.org/TR/webcodecs/)。

## 原生时间码探针

源 `clarity-bench testwin --mode clock` 在底部绘制 96 位黑白格：16 位魔数、48 位 Unix 毫秒、16 位源帧计数、16 位 CRC-CCITT。控制端从实际解码后的 Canvas 读取；拒绝灰阶不确定、魔数/CRC 错误和异常时钟差。可选 `onFrameDrawn` 在每次成功绘制后观察，重复码跳过，仅取新码首次出现的真实绘制完成时刻，独立于每4帧/40ms节流的 FrameAck。先记时再读像素，读回不计入当帧终点及 renderMs，但仍可能扰动后续调度；生产界面不启用此观察器。

历史探针在节流 FrameAck 时读码，会把已显示画面的停留时间算入结果，应称为「取样时画面年龄」。历史 P95 56.8ms 保留供审计，不能与修正后的首次出现 P95 28.0ms 比较并声称性能提升。源计时器目标约60Hz，实际更新受 GDI 绘制、Windows 定时器和合成器影响；最新300码在源时钟上跨16.72秒，观察到约17.88个独立码/秒。

使用相同 Windows 主机的 OS 时钟，检查测试前后 `Date.now` 与 `performance.timeOrigin + performance.now` 的相对漂移 ≤3ms；源时间码分辨率为 1ms。跨主机不能直接套用这个时钟假设。

显式设置 `RD_TRACE_FRAME_IPC=1` 时，控制端仅在本机 IPC 视频负载末尾附加 `RDTS + u64 Unix微秒`，时间点是 native 拼包完成、投递 Channel 前。它不经过 QUIC、不改变网络帧头；解码器依照原 payloadLen 读取编码数据，旧前端可忽略尾部。默认关闭。

原生探针据此输出以下拆分，分位数不能直接相加：

- `sourceToSenderMs`：源 GDI 时间码到 Agent 取帧并生成视频 PTS，包含源端合成等待、采集、采集队列等。
- `senderToNativeMs`：上述 PTS 到 native IPC 时间戳，包含编码、QUIC 和本机拼包。
- `nativeToWebViewMs`：native 时间戳到解码器入口，包含 IPC 和前端帧分发。
- `webViewToDrawMs`：解码器入口到实际 Canvas 提交完成，使用控制端单一单调时钟。

生产视频 PTS 仍在 Agent 取帧时生成，不改变其语义。诊断协议69/70现可在已认证连接上按窗口显式开启：最多8窗口、每窗口4096条、60秒自动停止，按编码 AU 的 PTS 关联输出帧号，保留 WGC 回调、采集投递、编码起止时间；关闭时走原子快路径。缺失阶段保持 null。探针要求测量帧 PTS 一致、非缓存重编、校准误差≤1ms，且光学源时间不能晚于对应采集回调超过3ms。

`Direct3D11CaptureFrame.SystemRelativeTime` 官方定义为合成器 QPC 时间，见 [Microsoft 文档](https://learn.microsoft.com/en-us/uwp/api/windows.graphics.capture.direct3d11captureframe.systemrelativetime)。实现以 QPC 前后采样夹住 Unix 时钟读取，按 QPC 实际频率换算100ns时间，不将 QPC 误作 Unix。**本机实测该时间戳位于回调时刻之后约14–15ms**；其具体呈现语义不能据此假定。`compositorPhaseMs` 单列有符号相位，不作为耗时或门禁；不能把负值裁成0ms或以此宣称超低延迟。可用于耗时的阶段是：

- `sourceToCallbackMs`：源时间码→WGC回调，含 GDI/合成等待与帧抵达。
- `captureReadbackMs`：回调入口→采集投递就绪；GPU模式主要是纹理拷贝提交，非GPU完成时间。
- `captureQueueMs`：投递就绪→编码调用开始。
- `encodeCallMs`：该输入开始处理到对应AU输出，含管线预处理及异步输出等待，不是编码器独占CPU/GPU耗时。
- `callbackToDrawMs`：WGC回调→Canvas提交；总门禁仍为源时间码→Canvas首次提交。

GPU捕获纹理现使用4槽有界占用保护。消费者/静止帧缓存持有任何 `GpuSurface` 副本时不能改写该槽；全占用则丢新帧，尺寸变化创建新池，旧纹理随消费者释放。原2槽无条件轮转曾导致排队帧的像素被未来画面覆盖，使旧采集时间和新内容混在一起。

解码器不再强制 `colorSpace.fullRange=true`。该配置会覆盖码流 VUI，而非作为缺省值，见 [W3C VideoDecoderConfig](https://www.w3.org/TR/webcodecs/#videodecoderconfig)。真实 MFT 码流为 Limited，修复后白色由235恢复255；GPU转换本身的Full白/黑255/0、Limited235/16已独立实测。

## 复现

Windows 仓库根目录，先构建可执行文件：

```powershell
cargo build -p rd-agent -p rd-controller -p clarity-bench
pnpm -C apps/rd-controller dev
```

在另一个终端执行，测试期间保留源窗口可见，不最小化；基线测量应与其他编译/压测串行：

```powershell
node scripts/native-latency-probe.mjs 300 --gate
```

脚本创建 `target/local-qa/native-latency-*`，将日志、原始WGC参考图、全分辨率`decoded.png`、界面`controller.png`和全部样本保存为 `result.json`。默认采样300个有效独立时间码，跳过前10码预热，限定60秒。30样本可用于调试；`--gate` 至少要求300样本、总耗时P95≤25ms、每个采集追踪匹配有效、实际源/解码尺寸一致、解码四角标记齐全且前后台环境有效，否则非零退出并保留证据；没有该参数时正常退出不代表性能达标。原始WGC与解码图的固定白色块也记录RGB用于范围诊断。失败保存`error.txt`及可获取的窗口/画布状态、独立WGC和界面快照，不把缺码或仅尺寸正确判为通过。

可附加 `--trace-source`，要求重建最新 `clarity-bench`。测试源额外输出CPU绘制、BitBlt和EndPaint区间，探针按光学时间码与帧号关联，写入 `sourcePaintTrace`。最多4096条；缺失、歧义、非法或丢弃不算完整证据。没有重排光学时间码位置或增加呈现刷新；这些区间不表示GPU/DWM完成。追踪输出可能扰动调度，须与关闭追踪的基线分开报告，不能从总延迟扣除源绘制耗时。2026-12-05连续基线与开关结果见[延迟复核与源绘制追踪](../09_test/2026-12-05-延迟复核与源绘制追踪.md)；单轮过线不表示稳定或4K/144Hz达标。

脚本通过 CDP 附着自己启动的原生 WebView2，调用实际项目 API 和生产解码器，检查 `isTauriRuntime`，拒绝浏览器 mock。使用独立的配置、身份、信任及 WebView 目录；debug 专属 `RD_TEST_CONFIG_DIR` 必须是绝对路径，release 忽略该覆盖；隔离测试实例不触发用户实例的单实例回调。退出时关闭自己创建的进程，不按进程名全局终止。源窗口作为可见测试工具启动，避免隐藏启动标志使首次 `ShowWindow` 不显示；参见 [Microsoft ShowWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-showwindow)。

### 显式测试源与观察器对照

最新探针要求源输出`RD_SOURCE_READY`：初始ShowWindow/UpdateWindow返回后，实际客户区须与配置一致，再聚焦控制端。配置早于窗口显示，不能用配置行冒充已就绪；旧工具需重建。该握手不证明GPU/DWM完成，不替代像素和前台门禁。

默认`--source-mode gdi --source-size 800x600`保留原来的全场景绘制及16ms窗口计时器。新增`cached`缓存静态场景，以BitBlt呈现；`layered`以无边框分层窗口整窗呈现，适于本机超屏幕大小的源。两者才可设置`--source-fps 1..240`，用进程内[高精度等待计时器](https://learn.microsoft.com/en-us/windows/win32/api/synchapi/nf-synchapi-createwaitabletimerexw)，跳过错失期限，不追赶突发旧帧。源配置输出是实际客户区，不能把请求尺寸当作采集证据。[UpdateLayeredWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-updatelayeredwindow)更新整窗表面，仍有CPU/GPU与合成开销，不等于独占扫描输出。

```powershell
node scripts/native-latency-probe.mjs 300 --gate --trace-source --source-mode cached --source-fps 144
node scripts/native-latency-probe.mjs 300 --gate --trace-source --source-mode layered --source-fps 144 --source-size 3840x2160
```

原生`window-state`只读取指定自建控制端PID的窗口计数和前台归属；测量前后须原生可见、非最小化、文档visible，OS前台属于该控制端。保留Tauri焦点及document.hasFocus原值作为诊断，门禁不凭单一API猜测。测试源请求一次既有Tauri聚焦命令，失败或前台不符不放宽门禁。此检查不证明整个测量期间始终前台，测试时仍须避免切换窗口。

`--optical-readback main|roi|roi-gpu|off`是**观察器对照**，默认main保留原基线。main直接从生产画布读取；roi将底部200×120拷到独立小画布，指定`willReadFrequently:true`；roi-gpu将同一提示显式设false。名称表示请求设置，不证明实际GPU后端。三者CRC解码位置与终点时间不变，仍逐次成功绘制观察；原生产画布始终不设置willReadFrequently。输出`opticalObserver`含实际上下文属性、每次读码CPU耗时、P50/P95/P99/max及是否丢诊断条目。该耗时在当帧终点之后，却会扰动后续帧，**不能从总延迟扣除，也不能把观察器变更称为产品加速**。[HTML标准](https://html.spec.whatwg.org/multipage/canvas.html#concept-canvas-will-read-frequently)说明该提示允许针对读回优化，并不保证更快或指定GPU实现。

off完全关闭测量期间的光学读回，只取指定次数的成功Canvas提交，输出native→WebView和WebView→Canvas等部分链路诊断。光学样本为0、总源延迟为null、baselinePassed恒false；拒绝与`--gate`或`--trace-source`组合。结束后截图/四角检查不补充源时延证据。正常退出只表示诊断完成，不证明端到端时延或内容刷新速率。

```powershell
node scripts/native-latency-probe.mjs 300 --gate --trace-source --source-mode layered --source-fps 144 --source-size 3840x2160 --optical-readback roi
```

2026-12-05已获得实际3840×2160源、全分辨率解码图四角及300码匹配，但源约51次/秒，完整链路P95与观察器开销仍未过目标。各模式与失败证据见[低开销测试源与4K链路验证](../09_test/2026-12-05-低开销测试源与4K链路验证.md)。这些是独立基线，未实现真实4K/144Hz或物理显示验收。

`--trace-channel`增加有界的fetch/回调拆分；`--ipc-inline-limit 16384`只对确认支持该配置的Debug控制端开启小视频帧直接交付实验，默认及Release关闭。适用范围、顺序与回退、CPU/复制边界见[视频IPC实验](frame-ipc-experiment.md)，测量结果见[分段验证](../09_test/2026-12-05-视频IPC分段与直接交付实验.md)。它不是无损/高码率/4K高刷完成证据。

仅跑编码/传输部分可使用：

```powershell
$env:RD_LATENCY_WIDTH='3840'
$env:RD_LATENCY_HEIGHT='2160'
$env:RD_LATENCY_FPS='144'
$env:RD_LATENCY_LAN_KBPS='200000'
cargo test -p rd-agent --test local_e2e_latency_gate -- --nocapture
```

这些变量只控制该测试，不修改应用配置。目标码率不等于实际吞吐；合成纹理内容简单时编码器会输出更低码率。

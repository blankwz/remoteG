# 有界视频帧直接IPC实验

这是控制端Debug构建的可选路径，默认关闭；Release不读取该开关，也不安装拦截器。用于比较静态桌面中较小视频AU经Tauri Channel交付的延迟，不代表高运动200Mbps、GPU零拷贝、跨平台运行或4K/144Hz验收。

| 项目 | 说明 |
|---|---|
| 适用场景 | 原生→WebView等待明显、视频AU较小，需比较框架默认二进制取回与直接交付 |
| 出处 | Tauri 2.12.7官方Channel及Builder.channel_interceptor；只使用公开Rust扩展点，不修改依赖源码 |
| 作用对象 | 控制端Rust→本机WebView，Agent及QUIC协议不变 |
| 生效时机 | Debug控制端启动时读取`RD_EXPERIMENT_FRAME_INLINE_BYTES`，不是会话中热切换 |
| 开关 | 默认0；1024～32768字节，实验使用16384。非法值记录告警并回落默认路径；Release始终使用默认路径 |
| 可复用位置 | `apps/rd-controller/src-tauri/src/frame_ipc.rs`；注册点`commands/session.rs`与`conn.rs` |
| 诊断模块 | `src/video/channelTrace.ts`仅由隔离探针按需载入，不由产品入口安装；生产前端构建不含该模块 |
| 回退 | 去掉环境变量或设置0后重新启动；较大AU、非视频帧及未注册回调在实验开启时也走原路径 |

## 交付与边界

Tauri当前默认将不足1024字节的Raw消息直接交付，其余通过通知WebView后取回数据。见[Channel源码](https://docs.rs/tauri/latest/src/tauri/ipc/channel.rs.html)和[Builder扩展点](https://docs.rs/tauri/2.12.7/tauri/struct.Builder.html#method.channel_interceptor)。实现以当前安装的2.12.7源码为准，不将该阈值假定为未来版本的稳定契约。

实验仅认领已注册的视频帧Channel，按WebView标签及回调ID隔离，登记由引用计数租约持有，最后持有者释放后撤销。1024字节到指定上限的视频帧以JSON数字数组构造Uint8Array并交付，较小消息继续使用框架原有直接路径。字节只序列化为数值，不拼入来自网络的可执行文本；回调ID和消息index来自框架。拦截器沿用框架已经递增的index，保留Channel按序交付，包括与大关键帧默认取回路径混用。eval提交失败则交回框架处理。

终端、文件回调不在认领表，瓦片及其他消息也不拦截。上限是单帧字节数，不是整个链路的内存或排队上限；数字数组与JS解析仍有复制/CPU开销，不能称为零拷贝。尚未证明长时间、多窗口、大运动、高码率、所有编码器和各平台都更优，因此默认与Release路径保持原配置。

## 分段诊断

`--trace-channel`仅在自建WebView内包装标准fetch和本次新建Channel的回调。它不修改Tauri只读内部函数，不克隆/重复读取Response，也不绕过Channel排序。按窗口ID、帧序号及PTS匹配：

- `nativeToFetchStartMs`：原生时间戳→WebView开始取回，包含通知及JS调度。
- `fetchResponseHeadersMs` / `fetchBodyMs`：开始取回→响应头、响应头→二进制体准备好，均包含运行时/调度，并非网络或复制独占时间。
- `fetchResolvedToCallbackMs`：二进制体准备好→原始Channel回调。
- `callbackToDecoderMs`：回调→生产解码入口，包含Channel排序等待及分发。

最多4096条；缺少唯一fetch记录保持null，不冒充0ms或断言必然走直接路径。回调缺失、歧义、解析错误或丢记录使该次追踪完整性失败并保留partial。诊断自身增加头部解析与Promise微任务，故还需不加`--trace-channel`的独立对照。不同阶段的P95不能相加。

`--optical-readback off`完全不读源时间码，只提供部分链路诊断，禁止`--gate`和`--trace-source`；总源延迟为null。完整光学测量仍受读回扰动，不能扣除读回时间或用部分链路结果宣称端到端过线。

应用启动解码能力现通过`initializeDecodeCaps`在每个WebView共享一次Promise，包含StrictMode与模块重新加载。隔离探针先等启动探测及上报完成，再设置固定H.264能力，防止晚到的启动结果覆盖对照条件。是否实际可用仍由WebCodecs探测、协商和真实帧验证，不将能力布尔值当作高刷/硬件运行证明。

测试源新增`RD_SOURCE_READY`，在初始ShowWindow及UpdateWindow返回之后输出实际客户区。配置行本身不是就绪信号；探针等就绪后才请求控制端聚焦，避免源窗口较晚显示抢回前台。该信号不证明GPU/DWM呈现，仍须解码四角、CRC与前台状态验证。

## 复现

仓库根目录构建；`debug=0`仅减少本次编译的调试符号，不改全局配置：

```powershell
cargo build -p rd-agent -p clarity-bench
cargo build -p rd-controller --config profile.dev.package.rd-controller.debug=0
pnpm -C apps/rd-controller dev
```

另一个终端串行测试，测试期间保持自建控制端前台，不同时编译/压测：

```powershell
# 默认路径，300次绘制；无光学总源时延结论
node scripts/native-latency-probe.mjs 300 --source-mode layered --source-fps 144 --source-size 3840x2160 --optical-readback off --trace-channel
# 同样条件，只增加有界直接交付
node scripts/native-latency-probe.mjs 300 --source-mode layered --source-fps 144 --source-size 3840x2160 --optical-readback off --trace-channel --ipc-inline-limit 16384
# 去掉--trace-channel再独立比较，以区分追踪开销
# 完整光学对照，仍要求300码、追踪与前台/四角有效；P95>25ms会返回2
node scripts/native-latency-probe.mjs 300 --gate --trace-source --source-mode layered --source-fps 144 --source-size 3840x2160 --optical-readback roi --trace-channel --ipc-inline-limit 16384
```

脚本仅给自建子进程设置实验变量，要求其启动输出`RD_FRAME_IPC_CONFIG`确认实际模式和上限；旧二进制或Release未确认时拒绝将其称为实验运行。检查result.json的`frameIpcConfiguration`、实际尺寸/四角、`channelTrace`、`controllerEnvironment`及`acceptance`，亲看解码原图。前台失效数据保留但不计入有效性能对照；仅补查自建源/Agent是否前台，不记录其他应用的身份或标题。

本机结果、失败与检查范围见[验证报告](../09_test/2026-12-05-视频IPC分段与直接交付实验.md)。最终愿景继续要求真实高刷源、4K/144Hz、物理呈现及完整平台/网络矩阵。

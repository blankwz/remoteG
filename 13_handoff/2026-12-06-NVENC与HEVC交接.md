# 本轮交接：兼容 NVENC SDK 与 HEVC

2026-12-06。用户要求暂停开发、提交并移交其他 AI；不要自动继续跑性能测试或打包。先读 `GEMINI.md`、`PROJECT_STATE.md` 和 `12_tasks/最终愿景执行台账.md`。本轮基于视频回退修复 `309c709`，保留后续用户规则提交 `97b11fa`。

## 本轮做了什么

- 定位 GTX 1060 6GB / 驱动 572.70 无法使用当前 FFmpeg 9 硬编的原因：运行时 NVENC API 13.0，SDK 要求 13.1。没有修改系统驱动或全局 Cargo 配置。
- 新增 `scripts/fetch-ffmpeg-sdk.ps1`、`ffmpeg-sdk-profiles.json`：锁定官方 LGPL shared FFmpeg 8.1.4 日期版本及 SHA256，先验哈希再解压，保留损坏缓存。
- 新增 `scripts/build-windows-ffmpeg.ps1`：按 DLL、头文件、导入库指纹隔离 Cargo target，拒绝 ABI 混用；随开发构建复制匹配 DLL、许可证和来源记录。支持 encode/agent/controller；本轮实际构建的是 encode 和 agent，未验证 controller 构建及安装包。
- 新增 `crates/rd-encode/examples/codec_smoke.rs`：强制真实硬编、CPU/GPU 输入，输出码流、逐 AU 元数据和组件耗时。GPU 测试源包含 CPU 上传，不是端到端零拷贝性能证明。
- 原生探针增加 `--agent-bin`、`--codec h264|hevc|av1`，记录实际 Agent 哈希，检查请求格式的浏览器能力和协商结果；解码器配置随请求格式更新。默认仍 H.264。

## 验证结果与边界

- 兼容 SDK 下 H.264、HEVC GPU 输入 3840×2160 各提交并输出 60 AU；完整流和第二关键帧起的新段均能离线解码，抽样颜色符合预期。HEVC CPU/GPU 小图也通过。
- 两组 4K 编码调用 P95：H.264 13.273ms、HEVC 16.261ms。请求 144fps / 200000kbps **不等于** 实际 144fps / 200Mbps；这是简单合成图组件测试，不能用于最终验收。
- 本机 AV1 硬编明确失败（Codec not supported），不能声称已实现实机 AV1 验收。
- `rd-encode` 库测试 27 通过、1 忽略；Node 三个工具测试文件 14 项通过。示例 Clippy 排除既有 `tiles.rs` 的 `chunks_exact_to_as_chunks` 告警后通过；未声称全仓严格 Clippy 通过。交接前重跑参数/前台测试 9 项、Node 语法、两份 PowerShell 语法通过。
- 构建隔离负向测试 4 项通过：越出 target、ABI63 复用 ABI62、拒绝后标记保持、损坏 ZIP 不解压。

## 未解决的问题：下一位 AI 从这里继续

1. **先定位 HEVC 原生链路首帧为何是 1280×720**，源实际为 3840×2160。不要直接放宽尺寸/四角/CRC 门禁。可先保存自己测试源的首个关键 AU，用 ffprobe 比较码流尺寸、帧头尺寸及 VideoFrame displayWidth/Height，再追采集和编码配置。重点文件：`apps/rd-agent/src/window_session.rs`、`crates/rd-encode/src/d3d11_zero_copy.rs`、`apps/rd-controller/src/video/decoder.ts`、`scripts/native-latency-probe.mjs`。尚未证明探测帧泄漏或产品根因。
2. 修复后再做真实 4K HEVC 300 个独立光学码验证，记录实际编码器/GPU 输入/解码尺寸；前台、采样和四角门禁必须通过。H.264 对照本轮有 300 码，但前台失效且并发过组件测试，**性能不具验收效力**。
3. 再推进持续 4K144、实际 ≥200Mbps、稳定 P95（目标25ms）。既有 WGC/DD 实测仍约60独立码/秒，系统显示144Hz不算视频144fps。保留成熟可切换后端，不盲目删方案。
4. 更大范围未闭合目标见最终台账：真实 VPS/不同 NAT、Apple/Xcode、物理手机/API37、首次 LAN 连接30秒、完整场景教学。用户未要求打包时不生成安装包，自动 Actions 保持关闭。

## 复现入口与现场

在仓库根目录 PowerShell：

```powershell
./scripts/build-windows-ffmpeg.ps1 -Package encode
./scripts/build-windows-ffmpeg.ps1 -Package agent
# 脚本输出实际 target；本机当前为 target/ffmpeg-62-0cee1dee0f18
./target/ffmpeg-62-0cee1dee0f18/debug/examples/codec_smoke.exe hevc gpu 3840x2160 60 144 200000 target/local-qa/recheck.h265
# 确认1420开发服务、现有root Controller/clarity-bench构建，再运行原生测试：
node scripts/native-latency-probe.mjs 300 --codec hevc --source-mode gpu --source-fps 144 --source-size 3840x2160 --optical-readback roi --ipc-inline-limit 16384 --trace-source --agent-bin target/ffmpeg-62-0cee1dee0f18/debug/rd-agent.exe --gate
```

注意：root `target/debug` 仍是旧 SDK9/ABI63 的原生二进制，Controller 不含 `309c709` 的新 Hello 能力位，因而走旧端兼容头；探针使用当前前端源。不要把 ABI62 DLL 复制进去，也不要假定所有二进制都已按最新源重建。全局 SDK 在 `C:/Users/blank/.cargo/config.toml`，本轮未修改。

证据摘要已提交到 `09_test/raw/2026-12-06-nvenc-compat/`，包含文件 SHA256 清单；大码流、SDK、二进制和完整原生临时目录仅留本地 `target/`，不会推送。

本机原始原生测试目录（不是全部可提交，内有私有身份/配置）：

- `target/local-qa/native-latency-tK2edy`：H.264 4K300码，前台门禁失效，不能作性能结论。
- `target/local-qa/native-latency-JhtRDl`：第一次 HEVC 脚本仍固定 H264 解码器；该脚本错误已修复，此轮无出画不能归因产品。
- `target/local-qa/native-latency-E4Lm7x`：修正解码器后的 HEVC 首帧1280×720失败，当前停在这里。失败截图只包含自建测试源。

初期组件验证用本地 FFmpeg 8.1 可变别名下载包，随后固定到日期包；两者7个运行时 DLL 字节相同（见 equivalence 记录）。原始4K组件结果不是最终构建脚本的性能对照。最新 SDK/目标内来源记录是 `rd-ffmpeg-sdk.json`、`FFMPEG-BUILD.json`。

# 本地仿真测试与四大核心体验根治计划

> **背景（2026-11-27 真机实测痛点）**：
> 1. 最好延迟仍在 **300ms 左右**；
> 2. 即使连通也**经常连不上画面（黑屏/卡等待）**；
> 3. **鼠标坐标差异严重**；
> 4. **画面几乎没画质（严重模糊）**。
>
> **核心原则**：**禁止再靠“改代码 → 打包 → 远程真机手测”盲试！**
> 所有 4 大问题必须先在**单台本地 Windows 电脑上搭建可复现、可量化、带严格断言的自动化仿真测试套件**，逐项定位根因、修复并全部压到硬性量化红线以下，最后才允许远程复测与打包发版。

---

## 阶段总览与硬性验收红线（DoD）

| 阶段 | 聚焦问题 | 本地仿真手段 | 硬性量化通过标准（不达标不进下一阶段） |
|---|---|---|---|
| **Phase 0** | 建立本地分阶段观测基线 | 本地回环 + 弱网仿真（0ms/30ms/80ms RTT，0%/3% 丢包）全链路计时 | 产出 6 段耗时剖析表（捕获 / 编码 / 网络 / Tauri IPC / 解码 / 渲染） |
| **Phase 1** | **连不上画面（黑屏/卡等待）** | 本地 20 次连续冷启动 + 丢首帧/迟挂载/resize/热切压测 | **20/20** 次 ≤ 2s 出画；任何解码器错误/重置后 **≤ 1s** 自动请求 IDR 自愈 |
| **Phase 2** | **鼠标坐标严重偏移** | 前端 9 宫格 DOM/Touch 映射单测 + 后端 `GetCursorPos()` 真机闭环测试 | 单屏 / 多屏（含虚拟副屏与负坐标）/ 100%~200% DPI / 缩放留黑边下，误差 **≤ 2 px** |
| **Phase 3** | **画面几乎没画质** | 标准测试图（12px 代码 + 红蓝文字 + 灰阶）端到端编码→解码还原实算 PSNR/SSIM + 导图肉眼复核 | 局域网动态 **PSNR ≥ 38 dB**，跨网档 **PSNR ≥ 34 dB**，静止 QOI 精修后 **PSNR ≥ 48 dB**；无灰阶发灰/偏色 |
| **Phase 4** | **延迟 300ms 根治** | 本地 300 帧端到端 P50/P95/P99 延迟压测（回环 + 30ms 仿真网） | 本地回环端到端 **P95 ≤ 25ms**（144Hz 目标 ≤ 15ms）；30ms 仿真网 **P95 ≤ 65ms** |
| **Phase 5** | 回归封板与交付 | 跑通前端 + Rust 全套门禁 + 新建的本地仿真总套件 | 全量 0 失败，输出前后对比实测报告，确认达标后再远程测试与打包 |

---

## Phase 0：搭建本地 6 段耗时剖析与问题复现基线

### 要排查的关键嫌疑点
1. **Tauri IPC 传输开销**：检查 `apps/rd-controller/src-tauri/src/conn.rs` 通过 `tauri::ipc::Channel` 向前端推送视频帧时，是否误用了 JSON 数组序列化（`Vec<u8>` 未走 `tauri::ipc::InvokeResponseBody::Raw` 二进制通道会带来 50~150ms 延迟与巨大 GC 卡顿）。
2. **编码器内部帧缓冲**：检查 `crates/rd-encode/src/h264_ffmpeg.rs` 与 `d3d11_zero_copy.rs` 中 `h264_mf`（NVIDIA H.264 Encoder MFT）实际缓冲帧数（如果内部囤积 3~5 帧，30fps 下即引入 100~166ms 延迟）。
3. **跨网误判与码率压死**：检查 `apps/rd-agent/src/window_session.rs` 中 `is_lan_direct_conn(&ctx.conn)` 的判定逻辑——当走中转/打洞/虚拟网卡时，目前代码（`window_session.rs:1029, 2648`）将初始码率硬锁在 `1500~3200 kbps`、帧率锁在 `30fps`，极易导致高分屏画质崩坏与高延迟。

### 本地执行任务
- 在 `apps/rd-agent/tests/` 新增本地剖析测试（或扩展 `live_single_pc_full.rs`），记录每帧 6 段耗时：
  `t_capture` → `t_encode` → `t_quic_tx_rx` → `t_ipc_transfer` → `t_decode` → `t_canvas_paint`。
- 同时在本地用 `rd-controller` 真实桌面窗口连本机沙盒（`fast-dev.ps1 -Mode sandbox`），实测并打印上述 6 段耗时分布，精准定位 300ms 到底耗在哪几段。

---

## Phase 1：根治「经常连不上画面 / 黑屏」

### 重点排查文件
- `apps/rd-agent/src/window_session.rs`（首帧 IDR、`confirm_idr_at`、静止 gating、编码器创建失败处理）
- `crates/rd-encode/src/d3d11_zero_copy.rs` & `h264_ffmpeg.rs`（SPS/PPS 是否随每个 IDR 附带；`avc1.42E033` Profile 与实际码流是否一致）
- `apps/rd-controller/src-tauri/src/conn.rs`（视频流接收泵与 `Channel` 订阅建立的时序竞态）
- `apps/rd-controller/src/video/decoder.ts`（`seenKeyframe`、`recoverFromError`、WebCodecs 配置与错误日志）

### 修复方向
1. **消除首帧竞态**：前端 `WindowGroupView` 挂载 `H264Decoder` 就绪后，若 1.2s 内未收到首帧 IDR，或 `VideoDecoder` 触发 `recoverFromError()` / `resetForKeyframe()` 时，**主动发送协议请求要求 Agent 立即补发 1 帧 IDR**（绝不只靠单次 650ms 盲等）。
2. **校验 Annex-B SPS/PPS 完整性**：确保所有硬编/零拷贝/软编产出的关键帧都带有完整的 SPS + PPS + IDR（必要时在编码器输出层缓存 SPS/PPS 并在每个 keyframe 前置补齐），防止 WebView2 / Safari / Android WebView 解码器静默丢帧。
3. **验证 `d3d11_zero_copy` 真实画面内容**：将 `D3d11HwEncoder` 输出的码流用本地解码器解回 RGBA 像素并保存 PNG，确认不是全黑/全绿帧（防止 `VideoProcessorBlt` 参数异常产出合法但不含画面的黑帧）。

### 本地自动化验收
- 新增测试 `local_connect_reliability_20x`：连续 20 次冷启动建立会话（含延迟挂载解码器、2% 丢包仿真、切分辨率），断言 **20/20 次**均在 2s 内解出非纯黑真实画面帧。

---

## Phase 2：根治「鼠标坐标严重偏移」

### 重点排查文件
- 前端：`apps/rd-controller/src/input/InputMapper.ts`、`apps/rd-controller/src/session/WindowGroupView.tsx`（`toPhys` 与 `groupRef` 容器尺寸/黑边/CSS transform）、`apps/rd-controller/src/mobile/MobileTouchOverlay.tsx`（触控映射）
- 后端：`apps/rd-agent/src/input_handler.rs`（`desktop_origin` 与 `window_id` 分流）、`crates/rd-capture-win/src/wgc.rs`（`list_monitors` 物理坐标）、`crates/rd-input-win/src/mouse.rs`（`client_to_absolute`、`virtual_desktop` 多屏/虚拟副屏与 DPI 感知）

### 重点核查的 4 个高频坐标 Bug
1. **Canvas 黑边（Letterbox）偏移**：`WindowGroupView.tsx` 里 `toPhys` 取 `groupRef.current.getBoundingClientRect()` 时，容器尺寸是否包含了四周黑边，而非实际 `<canvas>` 绘制区域！
2. **逻辑像素 vs 物理像素混用**：`rootStats.width/height`（视频解码像素）与 `ack.width/height` 与被控端 `GetSystemMetrics(SM_CXVIRTUALSCREEN)` 在 125%/150%/200% Windows DPI 缩放下是否单位一致。
3. **多显示器 / 虚拟副屏干扰**：当本机挂载了 `Virtual Display (540×950)`、`OrayIddDriver` 或负坐标副屏时，`virtual_desktop()` 的 `(vx, vy, vw, vh)` 与 `list_monitors()` 的 `origin` 是否严格对齐（实测验证 `SendInput` + `MOUSEEVENTF_VIRTUALDESK` 落点是否与 `GetCursorPos()` 一致）。
4. **移动端直点 vs 触控板偏移**：检查 `MobileTouchOverlay.tsx` 是否将屏幕视口坐标错误映射到视频坐标。

### 本地自动化验收
1. **前端 Vitest 9 宫格坐标测试**：覆盖 `100%/125%/150%/200%` DPR、容器带上下/左右黑边、Scale/Fit/Native 模式、移动端横竖屏，断言发出的 `(x, y)` 误差 **≤ 1 px**。
2. **后端真机闭环坐标测试**（`crates/rd-input-win` / `apps/rd-agent`）：选取主屏 9 个标准点（含四角留 20px、中心、四边中点），通过真实 `mouse_move_screen` 注入后立即读 `GetCursorPos()`（Per-Monitor-V2 物理坐标），断言 9/9 点实测误差 **≤ 2 px**。

---

## Phase 3：根治「画面几乎没画质」

### 重点排查文件
- `apps/rd-agent/src/window_session.rs`（跨网码率硬上限 `1500~3200kbps`、LAN 码率起步、QOI 瓦片触发条件）
- `crates/rd-encode/src/rate.rs`（码控降码率是否过于激进、恢复过慢）
- `crates/rd-encode/src/h264_ffmpeg.rs` & `d3d11_zero_copy.rs`（`h264_mf` 码率/QP/色彩空间配置，验证 `bit_rate` 单位与 VBR/CBR 真实输出码率）
- `apps/rd-controller/src/video/decoder.ts` & `WindowGroupView.tsx`（Canvas 内部 `width/height` 像素缓冲区是否被意外缩小、CSS 缩放插值是否模糊）

### 修复方向
1. **放开不合理的跨网码率死锁**：去掉 `window_session.rs` 里把非 LAN 强制锁死在 `1.5~3.2 Mbps / 30fps` 的硬编码，改为由 `RateController` 根据真实 RTT 与丢包率动态自适应（例如无丢包时允许平滑爬升至 8~20 Mbps @ 60fps，丢包时再回落）。
2. **核验硬编实际输出码率与清晰度**：实测 `h264_mf`（含 D3D11 零拷贝）在 10Mbps / 30Mbps / 80Mbps 下的真实输出码率与解码后 PSNR；若 `h264_mf` 在某参数下画质异常（如 `cbr` 强压 QP），调整为高质量低延迟档位（如 `vbr` / 合理 `max_qp`）。
3. **验证 Canvas 1:1 物理像素渲染**：确保前端 `<canvas>` 的 `canvas.width / canvas.height` 严格等于解码 `VideoFrame.displayWidth / displayHeight`，避免高分屏 CSS 拉伸糊化。
4. **验证 QOI 无损文字精修在零拷贝模式下真实生效**：静止 300ms 后必须能稳定下发 QOI 瓦片并将细字区域还原至无损。

### 本地自动化验收
- 新增本地画质回归测试 `local_quality_psnr_gate`：
  - 输入含 12px 细字代码 + 红蓝高亮 + 灰阶渐变的 1080p 测试帧 → 真实编码（零拷贝 + CPU 硬编 + OpenH264）→ 本地解码还原 → 计算 **Y/RGB PSNR 与 SSIM**，并保存对比图到 `target/local-qa/` 供人工一眼抽查。
  - 断言：动态编码 **PSNR ≥ 38 dB**（1080p@15Mbps），跨网 6Mbps **PSNR ≥ 34 dB**，QOI 静止精修后 **PSNR ≥ 48 dB**。

---

## Phase 4：根治「300ms 高延迟」

### 重点排查与优化项（按 Phase 0 实测数据对症下药）
1. **消除 Tauri IPC 序列化瓶颈**：确保视频帧与瓦片从 Rust 到前端 100% 走零拷贝二进制通道（`InvokeResponseBody::Raw` / 二进制 ArrayBuffer），禁止任何 JSON 数组序列化。
2. **消除编码器缓冲队列延迟**：实测 `h264_mf` / `nvenc` / `openh264` 的 `encode → output` 帧延迟；若 MFT 存在多帧缓冲，启用低延迟属性（`CODECAPI_AVLowLatencyMode` / `scenario=display_remoting` / 最小化延迟选项）验证单帧延迟 ≤ 1 帧周期。
3. **消除渲染层额外 1~2 帧延迟**：检查 `decoder.ts` 中 `requestAnimationFrame` 合批逻辑与 `decodeQueueSize` 上限（目前 `> 3` 才清队列，60Hz 下就是额外 50ms 积压，应压低至 `> 1` 即丢旧保新或直绘最新帧）。
4. **消除发送队列积压**：核查 `AU_CHANNEL_CAP`、`in_flight_frames` 与 QUIC 发送缓冲，确保弱网下永远发最新帧而不排队旧帧。

### 本地自动化验收
> 2026-12-04 实证更新：历史 `local_e2e_latency_gate` 仅覆盖预建纹理→编码→QUIC→内存拼包。原生探针现逐次成功绘制观察新时间码首次出现，并记录WGC QPC/回调/编码时间；300样本源→Canvas P95 **28.0ms，25ms门禁未过**。历史56.8ms是节流回执取样的画面年龄，不能当性能提升对照；800×600测试源实际观察约17.88码/秒，不代表4K/144Hz。以下目标保持不变，参见 `09_test/2026-12-04-真实链路延迟验证.md`。

- 新增本地端到端延迟测试 `local_e2e_latency_gate`（连跑 300 帧）：
  - 本地回环（0ms 网络）：**P50 ≤ 12ms，P95 ≤ 25ms**；
  - 30ms RTT 仿真网络：**P95 ≤ 65ms**；
  - 任何单段异常耗时直接打印报警并失败。

---

## Phase 5：封板回归与交给用户前的最终自检清单

所有上述 4 个阶段全部通过后，执行最终本地回归：
1. `cargo fmt --all -- --check`
2. `cargo clippy --workspace --all-targets -- -D warnings`
3. `cargo test --workspace --lib`
4. `pnpm -C apps/rd-controller exec tsc --noEmit && pnpm -C apps/rd-controller test -- --run`
5. 运行新增的本地综合质量门禁（连通率 20/20 + 坐标 9 宫格 ≤ 2px + 画质 PSNR ≥ 38dB/QOI ≥ 48dB + 端到端延迟 P95 ≤ 25ms）
6. 输出一份**量化实测对比表**（修前 vs 修后的 6 段延迟、连通率、坐标误差 px、PSNR dB、导出的画质截图路径），**全部达标后再通知用户进行远程实测和打包**。

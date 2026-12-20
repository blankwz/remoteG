# PROJECT_STATE

- 更新：2026-12-20（P0 收口同步，回填 M7/M9/T9.6）：已合入并清理 `task/T7.1`–`T7.6`（Switchboard v0.2 facade、`presets/auto|lan-only|relay-only.toml`、`RD_PLAN_SHADOW=1` 影子探测与 `plan-shadow.jsonl`、默认切入 Switchboard v0.2 Plan 保留 `RD_LEGACY_CONNECT=1` 与高级模式回退、`SBS1` `forward/1` & `ssh/1` 服务路由、实验室 Switchboard Studio 入口），以及 M9 `presets/auto.toml` 局域网预算与候选分层调优（`58ffded`）和 T9.6 影子探针 tier-2 兜底 / Xcode 21 `clang_rt` 链接 / `mac-build.sh` 证书提取 / FFmpeg n8.x 回退修复（`8f14764`）。本机 macOS 复核 `plan_shadow`(4)、`rd-security`(10)、`rd-ssh`(2)、`rd-switch`(1)、`rd-transport`(30，3 忽略) 单测全通过；真实跨网选路验收与下方 HEVC 4K/144Hz 门禁继续推进。

- 更新：2026-12-06（暂停交接，NVENC兼容SDK）：新增固定哈希LGPL FFmpeg 8.1获取、ABI/输入指纹隔离构建和真实硬编smoke；本机GTX1060完成H264/HEVC GPU输入4K各60AU及离线解码。未改驱动/全局SDK，未打安装包。HEVC原生探针修正格式配置后首帧1280×720，4K尺寸门禁仍失败；H264原生300码前台失效，不能作性能验收。AV1实机不支持，144fps/200Mbps/P95仍未达标。用户要求暂停开发并移交，详见 `13_handoff/2026-12-06-NVENC与HEVC交接.md`；下一步先定位实际HEVC码流尺寸，不放宽门禁。

- 更新：2026-12-06（编码回退格式同步）：修复ACK后改用H.264但解码器仍按原格式的黑屏路径。新增缺省关闭的Hello能力位和不增长度的逐AU实际格式标记，新端关键帧重建、乱序/回绕/旧回调保护，旧端保持确认格式；CPU回退等待在途GPU帧补像素，色度热调尊重对端能力，HUD显示实际绘制格式。受控真实OpenH264回退/解码、QUIC和原生IPC标记、真实浏览器三格式转H264出画通过；旧AV1配置支持但同AU无输出的对照已保留。Agent76、Controller108（1忽略）、前端322及构建、协议/传输通过；严格Clippy仍有既有告警。PresentMon被ETW权限拒绝，未得PresentMode。见 `09_test/2026-12-06-编码回退格式同步验证.md`；HEVC/AV1硬编、4K144及全部最终目标继续进行。

- 更新：2026-12-06（源自检与输出时序）：显式逐帧Present前GPU码元/四角抽样、提交匹配、失败留证及有界指定输出时序探针已实现，默认关闭；可选且能力检测的allow-tearing对照仍约60。八轮8611次源抽样全通过，有效捕获码均找到源记录，但部分Present后捕获像素仍失败。指定虚拟输出等待144/60事件时序分别约144/60，不当视频或物理扫描证明；DD60Hz正向像素/速率/恢复通过。工具14、Node12、工具严格Clippy通过。见 `09_test/2026-12-06-源端像素自检与输出时序.md`；144fps及完整愿景未完成，下一步查Present后至捕获间供帧/画面异常。

- 更新：2026-12-06（独立整屏捕获对照）：新增明确HMONITOR/所属适配器的Desktop Duplication轮询模块，复用GPU租约与时钟校准；产品默认仍为WGC，尚未接Agent。真实四槽/缓存克隆背压、释放恢复与持有纹理不变检查通过；八轮有效和失败数据均归档、登记/拓扑均恢复。有效DD约59.3/60.15码每秒、WGC约60.01，未过144Hz速率门禁；其他轮像素失败，不能据此归因或宣称性能提升。捕获11+裁剪7、工具11、Node12、Controller108通过（GUI resize1和VPS1忽略），两包严格Clippy通过。见 `09_test/2026-12-06-DesktopDuplication对照验证.md`；下一步先稳定像素对照，再查合成/源呈现/虚拟驱动供帧；全部愿景仍进行中。

- 更新：2026-12-05（整屏遮挡与供帧）：确认早期任务栏遮挡，源改在指定屏创建并由自身声明全屏；使用有界有效预热和逐帧CRC/四角图集。修正捕获失败静默转主屏、纹理尺寸误作内容尺寸、重建失败仍更新尺寸；真实放大/缩回通过。最终60Hz整屏、两轮144Hz整屏和144Hz窗口均无CRC/角点错误，退出登记/拓扑恢复；144Hz仍约60码/秒。路径目标144Hz、WGC每五秒约300回调，无软件节流/池占用，未宣称单一根因或144fps完成。采集9+7、工具10、控制端108测试通过（另1VPS忽略），真实resize显式通过、两包严格Clippy通过。报告 `09_test/2026-12-05-整屏遮挡与供帧诊断.md`；下一步同场景比较其他成熟整屏捕获路径。

- 更新：2026-12-05（GPU源与实际捕获）：新增硬件D3D11静态图/光学码源，保留原三种源；隔离虚拟屏+真实WGC/ROI/CRC探针明确区分提交、模式与有效帧。源约144次提交/秒、CPU绘制P95约0.3ms，但虚拟144Hz窗口仍约60个独立码/秒，整屏角点/CRC仍失败；11轮驱动登记/拓扑均恢复。完整4K三轮300/300追踪匹配，P95 41.2/29.5/28.4ms仍未过25ms；不称更换源为产品提速。工具Rust9/Node12、严格Clippy通过；见 `09_test/2026-12-05-GPU测试源与高刷捕获验证.md`。下一步解决虚拟屏整屏完整性与60码/秒来源，全部最终目标继续进行。

- 更新：2026-12-05（虚拟屏高刷模式）：去除固定60Hz，默认请求144、保留显式60；新增桌面4K档与系统刷新率读回，未知/错误模式不当成功。已安装驱动实际4K144/60/144、手机540×950→1080×1900@144、真实Agent配对与4K144模式通过，退出后完整登记/拓扑恢复。共享库45、Agent73、Controller108项通过（另1VPS忽略），共享库严格Clippy及Windows构建/Release库检查通过；三移动/Apple目标仅检查rd-vdisplay元数据。实际144fps视频、物理呈现、P95及其他最终目标仍未完成，下一步GPU高刷源与完整链路。见 `09_test/2026-12-05-虚拟屏高刷模式验证.md`、`docs/virtual-display-modes.md`。

- 更新：2026-12-05（视频IPC实验）：新增默认关闭、仅Debug的有界视频直接交付，保留框架按序/大帧/非视频回退；无追踪有效对照原生→WebView P95 17.47→13.41ms，带追踪两组亦有局部收益。完整4K光学97.4→68.9ms仍未过25ms，未称4K/144Hz完成。启动能力探测改每WebView一次并同步测试条件；源新增显示调用返回后的就绪握手，前台失效原始数据保留排除。前端316、Rust108通过（1VPS忽略）、Node11、源Rust9及Windows Release库检查通过；包严格Clippy仍22处既有告警，改动文件无告警，未冒称全绿。16次运行与复现见 `09_test/2026-12-05-视频IPC分段与直接交付实验.md`。下一步处理60Hz虚拟屏/高刷源及完整愿景验收。

- 更新：2026-12-05（缓存源与真实4K证据）：新增缓存/整窗源、进程内高精度计时器、实际尺寸/解码四角/OS前台门禁及观察器耗时。实际3840×2160源与解码原图、300码追踪已取得；4K源约44～54Hz，P95仍未达25ms。main/roi/roi-gpu分别153.4/66.8/108.2ms，读码自身P95约17～23ms；无光学读回的部分链路对照不输出总源延迟、禁止用于门禁。800×600新源带完整检查单轮P95 18.0ms，独立码约57.9Hz，不称144Hz或稳定通过。14次运行含失败留证，Node9/Rust9与严格Clippy通过。详见 `09_test/2026-12-05-低开销测试源与4K链路验证.md`；最终愿景仍进行中。

- 更新：2026-12-05（推送后延迟复核）：累计成果已以 `d93b010` 推送 `origin/main`。继续同配置原生300样本三轮，P95为24.2/25.2/26.1ms，后两轮未过25ms，未称稳定达标。新增源CPU绘制追踪，时间码+帧号关联300/300；初次追踪58ms失败保留，同一新二进制关/开为24.4/26.0ms。源整段绘制P95约68.5～82.7ms，时间码生成到EndPaint约1.24～1.26ms；这些不是GPU/DWM完成时间，不能从总延迟扣除。Node3项、工具Rust5项及严格Clippy通过；真实4K/144Hz、物理呈现及全部最终目标仍未完成。详见 `09_test/2026-12-05-延迟复核与源绘制追踪.md`。

- 更新：2026-12-05（实验室教学与测量边界）：新增13项连接方案、8组调优的折叠说明，逐项标场景/来源/对象/时机/模块/边界；更正“只改本机”说明。移动本机沙盒/A-B/全预设压测不再返回空成功或固定假指标，三个真实Android接口拒绝已在最终包验证；合成预览和模型估算显式标注，P99修正为99百分位。前端305项、TypeScript、Rust105项通过（另1项VPS忽略）；最终ARM64 APK重建/签名/安装及包内13项说明、双向强停、横竖屏安全区通过。SystemUI启动超时仍留证，全站教学/真实远控与性能门禁未全部完成。报告 `09_test/2026-12-05-实验室教学与测量边界验证.md`；未提交或推送。

- 更新：2026-12-05（原生偏好与系统栏）：模式改为原生文件同步并原子替换，保存完成后才更新界面；启动优先读取原生值。新ARM64 APK内高级/简洁切换后立即强停双向通过，Android横竖屏系统栏/刘海安全区通过；Windows新构建在三次独立WebView启动间双向恢复通过。前端303项、控制端Rust104项通过（另1项真实VPS忽略）。模拟器开机SystemUI超时和dump137仍留证，未宣称真机/长稳通过。报告与详细人工步骤：`09_test/2026-12-05-原生偏好与系统栏验证.md`；12月4日失败记录保留。4K/144Hz、P95延迟、Apple应用、VPS与多NAT、首次连接<30秒及教学覆盖仍进行中；未提交或推送。

- 更新：2026-12-04（移动布局与简洁模式）：修复手机地址框242px异常高度、首页宽度溢出及横屏残留桌面网格；移动端新增一键全局模式切换，默认隐藏实验室，已打开设置页和设备菜单即时同步；工具菜单按导航位置展开。浏览器320～1280px和实际ARM64 APK的竖屏/工具/文件入口/系统旋转已验证，前端294项通过。**原生整体界面仍未通过**：切换模式后立即强制停止会丢失模式，横屏状态栏与顶部内容仍重叠；SystemUI开机Keyguard超时另留证，选择等待不等于修复。重复打包的增量ZIP无效空间已通过Gradle定向cleanPackage处理，新Debug包仍约552MB。详见 `09_test/2026-12-04-移动布局与简洁模式验证.md`；最终愿景保持进行中，未提交或推送。

- 更新：2026-12-04（Android原生与共享核心）：新增可保留的Android原生工程，本机完成ARM64真实编译/链接/APK打包、签名检查和API36模拟器安装启动；修复移动端沙盒身份/日志初始化，接入API37局域网运行时权限提示。最终原生功能探针验证42帧绘制/41个CRC光学码、指定窗口点击、262281字节中文文件双向一致、真实PTY和重启身份/配对持久化；前端292项、Rust101项通过（另1项真实VPS跳过）。Android九个共享核心检查通过；macOS/iOS各七个可移植库仅元数据检查，不是Apple应用构建。模拟器SystemUI无响应、页面横向溢出与截图调试断连已留失败证据，移动界面稳定性/真机/API37权限仍未通过；未将5fps功能验证当4K/144Hz验收。详情 `09_test/2026-12-04-四平台与Android验证.md`，复现/真机步骤 `docs/android-build-and-validation.md`。仅生成本地Debug APK，未提交或推送；最终愿景继续进行。

- 更新：2026-12-04（SSH密码与实际WS中继）：新增独立 `rd-ssh`，设置/Lab支持密码及密钥/ssh-agent，首次/变化主机先核对指纹；密码经内存辅助通道、请求后清空，不存配置。真实Windows OpenSSH已验证认证、哈希上传、错误/超时/脱敏/拒绝错钥；原生Tauri证明二进制与安装脚本实际传输及故意退出73的正确反馈。中继共享密钥随地址保存，按地址用于HMAC握手，同地址保留/换地址清除通过原生实测。Docker脚本改为真实Node WS中继，修复Node状态只读赋值崩溃和长帧头错误；真实Node+生产QUIC双向指纹/控制消息通过。真实VPS、Docker/Caddy证书、重启跨网与Mac/手机仍待验收。详情 `09_test/2026-12-04-SSH密码部署验证.md`；未提交、推送或生成安装包。

- 更新：2026-12-04（真实链路与固定签名）：修复解码回执、强制Full导致白色发灰、GPU捕获纹理仍被持有时遭覆盖；采集默认144fps。原生探针改为新时间码首次成功绘制取样，接入WGC QPC/回调/采集队列/编码追踪；300样本总P95 **28.0ms，仍未过25ms门禁**，回调→Canvas P95 9.94ms。800×600源实际观察约17.88码/秒，不代表4K/144Hz；历史56.8ms更正为节流回执时画面年龄，不能作为提升对照。前端288、控制端Rust98、采集6、追踪3和真实鉴权连接4项通过；原始样本及色彩前后证据见 `09_test/2026-12-04-真实链路延迟验证.md`。Mac脚本已禁止缺固定证书时退回临时签名，签后核验实际证书及完整性，8种隔离场景通过，仍待Mac本机签名/TCC实测。最终愿景继续进行；未生成安装包、提交或推送。

- 更新：2026-12-04（快速启动首版）：主窗口「更多 → 工具 → 快速启动」支持本机/所选远端扫描、添加 EXE/LNK、常用持久化、搜索分页与打开应用。新增独立 `rd-launcher`，协议 tag 67/68，远端复用配对连接；暂停/断线复核，扫描不占用控制消息循环。本机扫描探针得到 723 项；本机及真实配对 Agent 启动无界面程序并读到标记文件。前端 272 测试、核心 10 测试、Agent 鉴权 4 测试、控制端 98 测试通过。详情和人工步骤见 `docs/quick-launcher.md`、`09_test/2026-12-04-快速启动验证.md`；完整未闭合目标见 `12_tasks/最终愿景执行台账.md`。Mac/移动端真机、4K@144Hz、SSH 密码部署等最终目标仍未验收；没有生成安装包或推送。

- 更新：2026-12-04（统一工具与双栏文件传输）：主窗口新增「更多 → 工具」，文件传输复用到独立工具页和会话内弹层；接入终端、端口映射、远程开机现有能力。双栏按对侧当前目录传输，支持队列、取消、重试、同名另存；高级模式展示场景/来源/作用端/时机/复用模块。工具目录位于 `src/tools/registry.ts`。快速启动随后实现，见上条更新。设计、兼容性和手测步骤见 `docs/tools-and-file-transfer.md`。

- 更新：2026-12-04（端口映射与 SSH 隧道）：新增跨平台 `rd-tunnel`，复用配对后的 QUIC 连接提供 TCP/UDP 回环入口；控制端新增「高级模式 → 隧道」，支持按设备保存、启停、统计与 SSH 预设。默认远端仅放行回环 IP，`[tunnel].allowed_ips` 可扩展；暂停共享终止活动流、断线关闭监听。使用与验收见 `docs/port-forwarding-and-ssh.md`；当前远控人工测试步骤见 `09_test/v0.4.7-双机测试执行单.md`。此处“实现”不代表跨平台/公网/真实 SSH 实测完成，最终自动核验记录另见本次验证报告。

- 更新：2026-12-02（**OpenScreens（iOS/macOS）借鉴与 Apple 原生屏幕共享新方案全链落地（`b69e871` / `8a41749`）**：新增跨平台协议 crate `rd-apple-screen`（RFB 3.889 + VNC DES 认证 + Raw/CopyRect/Zlib/DesktopSize 帧解码 + 键鼠注入 + 异步探测）并接入 Tauri `AppleScreenManager` 与前端 `#/apple-screen` 直连页及 RD Geek Lab 方案表；同步补齐 iOS/macOS `Info.plist`（120Hz ProMotion/本地网络/iPad 间接指针）、移动端帧率无关加速/双指三态锁/`ScrollMomentum`/`FlipFlopGuard`/`MobileTrackpadDeck`、`rd-mac` 多屏枚举、`rd://`/`vnc://` 深度链接与 `InputMapper` 字符模式；详载 `13_handoff/OpenScreens-iOS与macOS借鉴与改造计划.md`）

- 更新：2026-11-20（**虚拟屏二期合入（PR #5，3fe7fab）**：四块全落地——窗口实测选档联动（vdisplay 模块化拆分 + M-4 编排测试化 5 条竞态单测 + L-2 清偿）/触屏轻点窗口关闭钮（z 序核对 + 回退）/资源库视图（进程聚合卡片）/手势 scale 虚拟屏语义。审查发现 H-1 关窗回落失效（常规关窗不出需求表）打回修复（c29ed3a：shutdown 语义参数化）+ M-1 Handle 注入 + M-2 spawn 化广播后合并；遗留 M-3 换档 debounce 观感待真机评估（T-049 卡）；t16 真机关窗回落验证待空闲）

- 更新：2026-11-20（**虚拟屏一期合入 + 审查三收尾 + 控制端接线**：PR #4 审查无 CRITICAL/HIGH 后合入（3d693e0）；M-1 管道模式版本注记/M-3 未启用回 FAILED/M-2 打包 dev 证书守卫三收尾（27d03af）；控制端接线堵「零消费」缺口——更多菜单虚拟屏档位组 + 状态订阅 + 换档 RPC（a053b6d）；审查遗留归 T-049 二期卡）

- 更新：2026-11-19（**T-044 虚拟屏一期落地**：非管理员路线 A 全链闭环——新 crate `rd-vdisplay`（档位数学/管道客户端/CCD 换档）+ proto `VirtualDisplayState`(52)/`SetDisplayWidth`(53) + rd-agent 会话编排（引用计数建撤屏/窗口居中/换档强制 IDR）+ 驱动三件套随便携包分发 + e2e `t15` 全生命周期回归；提交 ad0628f/546bea4/644236c）

- 更新：2026-11-19（**snug 改造计划全项落地 + 操作入口审计**：改造项 A 缺块增量自更新（含自动检查）+ B 国内渠道发布 + C 手势翻译 crate + D 虚拟屏预研 + E 窗口还原/静默/恢复/探针四小项，T-044~T-048；全量门禁复绿，提交 5c4182a/a06b577/a76b45a/05052a4）

- 更新：2026-11-19（**首次 tag 发布实测收官**：v0.3.1 三轮 CI 四 job 全绿，Release 六资产齐全+minisign 验签 VALID，暴露并修复 4 个 CI 缺陷，提交 6612087/ae65ec5/d29ac23）

- 更新：2026-11-19（**手测清单自动化：§5 五项做成 e2e（t11~t14）**——t11a 纯库直测 + t11b/t11c 更新全链（自动触发+确认框直通钩子）+ t12 隐私屏恢复 + t13 挂死探针 + t14 账本崩溃还原；顺带修 4 个产品缺陷（Range 差一/chunked 缺本机块/.old 竞速/账本目录接线），提交 7488a70/ab5eea2）

## 当前状态
- **T-044 虚拟屏一期（2026-11-19）**：预研卡（一期步骤 2~7）全部落地。`crates/rd-vdisplay` 按 master Notify 协议自研管道客户端（建屏/登记档位/CCD 换档/撤屏，非管理员可用），`apps/rd-agent/src/vdisplay.rs` 做进程内引用计数编排（鉴权后异步建屏一次、最后会话断开撤屏、撤销在窗口布局还原之后），`window_session` 开窗/适配后窗口居中虚拟屏 + `SetDisplayWidth` 走 echo/SWITCHED/强制 IDR。驱动三件套（自签 master 0.4.0-dev + nefconw + 归属标记卸载脚本）已进 `driver/vdisplay/` 并由 `package-agent.ps1` 随包分发。e2e `t15` 覆盖建屏→落屏→非法档位→换档不掉线→新尺寸关键帧→撤屏还原（23.3s 通过；首个 WGC FramePool 冷启动 4.0s，open_window 单独 30s 超时）。**未实机验证**：`install-driver.cmd` 真机装/卸、便携包在无驱全新机器一键可用、肉眼可见性/换档观感——见手测 §5.10（需用户执行）。
- **T-039 Agent 侧收尾（2026-11-20）**：更新验签密钥正式化——keygen 生成 ed25519 对（seed 落凭据目录 rd-update-sign.seed 待转密码管理器），公钥锚定 UPDATE_SIGN_PUBKEY 替换全 0 占位；DEFAULT_UPDATE_ENDPOINT 锚定 GitHub Releases latest 平铺地址（update.json/.sig/pack 同 base，COS env 覆盖同构），更新功能默认开启（渠道未就绪期检查失败自动静默）；占位拒绝测试改锚定防回退锚；t11 更新链 e2e 回归 3/3。**T-039 剩余**：CI secret RD_UPDATE_SIGN_KEY（配好下个 release 即带 .sig）、COS 桶+secrets、驱动正式证书——均需用户外部资源（2381dc2）。
- **首次 tag 发布实测（2026-11-19）**：仓库获得远端后首跑 release.yml 全链验证。三轮 CI：首跑暴露 3 缺陷（FFmpeg 下载 URL 404；controller-windows 缺 FFMPEG_DIR/LIBCLANG_PATH 且 ffmpeg-bin/ 被 gitignore；controller-macos 因融合版 controller 链接 Windows-only 的 rd-agent 从未可编译→摘除），二轮暴露第 4 缺陷（bundle.resources 引用 studio/dist 构建产物被 gitignore），三轮 44466532480 **四 job 全绿**。Release v0.3.1：zip/pack/update.json(447 chunks)/setup.exe/.sig/latest.json 六资产齐全；pack_sha256 与 zip 逐字节一致实算验证；**minisign 验签两路 VALID**（minisign-verify crate 同 tauri 消费端实现，T-038 密钥对配对性首次实证）；TAURI_SIGNING_PRIVATE_KEY secret 已配（rd-updater.key 直传）。遗留归 T-039：RD_UPDATE_SIGN_KEY/COS secrets、agent 更新链签名、darwin 恢复条件。详见 RUN_LOG 2026-11-19 行。
- **手测清单自动化（2026-11-19）**：`09_test/手测清单.md` §5 的 5.1~5.3/5.5~5.7 六节固化为 e2e 自动回归（`cargo test -p rd-agent --test e2e`，tests/e2e/ 目录化 main.rs + cases_update.rs + cases_recovery.rs）：**t11a** rd_update_pack/updater 纯库直测（check 防回滚/坏签名、apply full+chunked、坏块注入、暂存残留、icacls 只读回退）、**t11b/t11c** 更新 e2e 全链（本地 Range 服务器 + 假发布三件套 + `RD_UPDATE_TEST_CONFIRM=1` 确认框直通 + `RD_UPDATE_TEST_AUTO=1` main.rs 自动触发 update_flow，断言对调重启新进程第二条 RD_LISTEN/无 .old 残留/HelloAck；chunked 实测只拉 0.6% 字节）、**t12** 隐私屏 ON 崩溃重启恢复 + OFF 对照（`RD_TEST_SILENT_NOTIFY=1` 直通知情框）、**t13** 挂死窗口探针（NtSuspendProcess + fit_window 1.006s 返回）、**t14** 账本崩溃还原 + 正常销账不动对照。**首跑即修出 4 个产品缺陷**：HTTP Range 半开/闭区间差一（chunked 对标准 Range 服务器必挂）、chunked 拼装缺本机共享块、.old 清理与旧进程映像锁竞速、账本目录接线断（记账写默认目录/恢复读 --config-dir）。人测仅剩：托盘菜单入口手感、5.4 COS（T-039）、5.8/5.9。e2e 全套 16 用例全绿（含 t05/06/07 注入与 t12 黑窗，用户空闲时段）。详见 RUN_LOG 2026-11-19 行。
- **snug 改造（2026-11-19）**：依 `13_handoff/snug-借鉴与改造计划.md` 五项全落地。**A（P0）**：新 crate `rd-update-pack`（FastCDC 切块 + pack 格式**有意不去重** + ed25519 验签 + 防回滚）+ Agent `updater.rs`（check fail-closed→apply 缺块 Range 下载→拼装→.old 对调→重启计划）+ `RD_UPDATE_MODE=full|chunked` 灰度 + 托盘「检查更新」+ release.yml 打包接线；**B（P0）**：COS 镜像（mirror.rs 官方固定向量锚定签名 + 内容寻址可中断重跑 + latest 指针防回滚）+ `scripts/rd-mirror.ps1` 补传 + CI mirror-cos job，密钥只经 secret/@文件；**C（P1）**：零依赖 crate `rd-touch-translate`（四相手势状态机 + 滚动惯性，13 测试）+ ContinuousScroll tag 51 **全链路接线**（2026-11-19 用户指令提前：控制端 touch.rs 翻译编排+60fps 惯性驱动、前端 pointerType 路由、被控端 scroll_pixel 1px=1delta；触屏轻点=点击/拖动=惯性滚动/长按=右键，手测 §5.9 待触屏真机）；**D（P1）**：虚拟屏预研报告 + T-044 卡（virtual-display-rs 首选，改造面 11 项两期；**一期已落地**，见当前状态首条）；**E（P2）**：窗口记账还原（ledger.rs 崩溃后放回窗口）+ 自扰静默（quiet.rs 黑窗事件风暴过滤）+ 隐私屏状态跨重启恢复 + 挂死窗口 1s 探针（会话不被拖死）。手测口径：`09_test/手测清单.md` §5（本地 HTTP 模拟发布端全链路等八节）。遗留：验签公钥占位/COS 真渠道验证归 T-039；e2e 前台注入类待桌面空闲。
- **T-043（2026-11-07）**：**EasyTier 组网接入**——第四种跨网路径（mesh 内置打洞/中继/多协议回退）。批次1 编排器：新 crate `switchboard/sdk/rust/switchboard-mod-easytier`（sb.easytier.mesh，process 绑定不引 easytier 依赖：TOML 配置生成 + easytier-core 进程托管含 Windows Job Object 孤儿防护 + cli route 发现 camel/snake 双兼容）+ SourceKind::Mesh + registry/spec07/原理卡/USAGE 注册；批次2 agent：agent.toml `[easytier]` 节（no_tun 默认 true 免管理员）+ 托管降级 + 虚拟 IP 进直连候选（relay 竞速零改动）；批次3 controller：融合版自动继承托管 + 转发候选接线（DeviceConn::connect extra_addrs，默认路径不变）+ 设置页 EasyTier 节。验证：rd workspace 297+52+67 测试、switchboard 60 测试、前端 198 测试、双 workspace clippy 零 error；e2e t04/t05/t09 失败为前台注入类测试环境性失败（memory 警告），待空闲复跑。待外部：easytier 二进制真机双机实测（09_test/手测清单.md 1.16）。详见 RUN_LOG 2026-11-07 行。
- **T-042/T-041（2026-11-07）**：**官网下载页**（website/ 单页静态站+隐私政策+Pages 工作流，OWNER 占位待仓库远端）与**发码台账**（license-ledger.ps1 半自动发码+发码SOP.md 含撤销泄露预案；正式种子实发一单验收通过）。批次 1 至此代码全部落地，详见 RUN_LOG 2026-11-07 行。

## 当前状态
- **T-040（2026-11-07）**：**崩溃上报**——新 crate rd-crash（panic hook→JSON dump 只记元数据无内存转储、list/clear/prune、预填 Issue URL）；agent 托盘「上报崩溃…」+ controller 设置页「崩溃报告」节 + crash_dumps/clear/report_url 命令；两端 RD_TEST_CRASH 验收开关；上报地址 OWNER 占位待 T-039。详见 RUN_LOG 2026-11-07 行。
- **T-038（2026-11-07）**：**自动更新接入**——tauri-plugin-updater 全链路（conf 公钥/端点占位/passive 安装 + restart_app 命令 + 前端状态机 hook/顶栏横幅/设置页手动检查 + 24h 静默节流）；CI 签名接线（secrets 待配）并顺带修复 release.yml 产物路径遗留 bug（F-2 后应在根 target/）；更新私钥在 C:\Users\blank\.rd-secrets\rd-updater.key（待转密码管理器）。剩余：端点 OWNER 占位替换 + 全链路升级模拟归 T-039（需远端仓库）。详见 RUN_LOG 2026-11-07 行。
- **T-036（2026-11-06）**：**正式授权密钥轮换 + 版本基线 0.3.0**——`LICENSE_PUBKEY_HEX` 换随机正式种子派生公钥（种子存 `C:\Users\blank\.rd-secrets\license-seed.txt`，**待转入密码管理器后删文件**，绝不进仓库）；验签规则：正式公钥唯一锚点 + debug 构建 dev 种子兜底（e2e 零改动）、release 编译期剔除（发布版拒开发码，双档位测试锚定）；新增 show_pubkey 派生工具；版本 0.1.0→0.3.0。旧 0.1.0 产物的开发码在新版失效，重发需正式种子重签。详见 RUN_LOG 2026-11-06 行。
- **V0.2 商业化底座（2026-10-27 收官）**：T-029（画质四档/审计/授权码）+ T-028 收官（F4 窗口侧边栏 / F9 隐私屏 / F10 录屏）+ T-030（e2e t09 FEC、安全自动化、配对协商位分裂修复）。此前路线图 F4/F9/F10 标 ⬜ 系文档滞后，已于 2026-11-06 核实 RUN_LOG 2026-10-27 行后修正。下一阶段为 V0.3「分发与留存」，任务卡见 `12_tasks/V0.3-分发与留存任务卡.md`（T-036 密钥轮换为全局卡点）。
- **T-035（2026-11-02）**：**直连候选发布 + 多路径竞速**——agent 采集直连候选（本机物理网卡 v4/v6 单播地址 + UPnP/IGD 外部映射，新依赖 igd）随 REG 上报，DIAL ACK 下发候选列表；控制端竞速升级为「反射打洞 + 逐候选直接 QUIC + 中继」全员同场，谁先握手完成用谁。打洞方案自此可插拔（IPv6/UPnP/未来方案=新候选来源，控制端零改动）。开关：RD_PUNCH 总闸 / RD_PUNCH_UPNP。详见 RUN_LOG 2026-11-02 行。
- **T-034（2026-11-02）**：**打洞（去 Tailscale 依赖主线第一步）**——rd-relay 协议扩展（DIAL ACK 带被控端地址尾巴 + PUNCH_NOTIFY 下发）+ rd-transport 双端探测竞速（`connect_via_relay_punch`：中继路径与打洞直连谁先握手完成用谁）+ agent 探测响应（pump 从探测包源地址学控制端真实映射，直连 socket 回探测）+ 控制端中继回退自动带打洞。**兼容性**：旧中继/旧端自动退化纯中继，Tailscale 路径不动；**定制**：`RD_PUNCH=0` 关打洞。全链路 e2e（打洞直连命中 + 无响应回退中继）连跑 5 轮全稳，workspace 0 失败。遗留：真机跨网成功率待实测；STUN/UPnP/IPv6 为后续插件（pump 事件通道已预留）；详见 RUN_LOG 2026-11-02 行。
- **T-032/T-033（2026-11-01）**：rd 原生中继 rd-relay 全链路（UDP 打标转发 crate + rd-transport 虚拟链路 + agent 一行配置 + 控制端自动回退与设置页「远程访问」）；WS 版（Cloudflare Workers 免费版 / Node+Docker 自动 HTTPS，参考 alma-relay）与三条路线部署套件（见 switchboard/deploy/rd-relay/）。经中继 e2e 标 ignore（握手挂起待查），协议基础由 rd-relay 单测锁定。总结见 13_handoff/UU对标与中继落地总结.md。
- **T-031（2026-10-31）**：文件传输（proto tag 45~50 + agent file_handler + 控制端 files 命令 + 会话内 FilesPanel 浮层）与 WOL 远程开机（HelloAck.mac_addrs + wake_device + 设备卡片菜单）全链路落地；e2e t10（推送+拉取逐字节比对）+ 双端单测全绿。详见 RUN_LOG 2026-10-31 行与 05_api §7。已知限制：推送分片在分发循环落盘（大文件传输期输入延迟上升，v0.3 拆流）；WOL 仅同网段。code-review 修复轮闭环（2H+6M+5L，backlog 仅剩唤醒去抖——已顺手实现 3s 去抖）。手测项：09_test/手测清单.md 1.14（文件传输）/1.15（WOL）。
- **M0**：完成（D-010 关卡结论：Tauri 2 + WebCodecs 维持；场景 D iPhone probe 已测，场景 A/B/C 延迟数据待用户补测）。
- **M1**：27 张任务卡全部执行完毕（含 FIX-1）。自动化验收全绿（2026-10-23 复验）：
  - `cargo test --workspace`：36 组全 ok（约 180 用例）
  - `cargo clippy --workspace --all-targets -- -D warnings`：零警告
  - `pnpm test`（控制端）：114 用例全过 + tsc 干净
  - `cargo test -p rd-agent --test e2e -- --test-threads=1`：16/16（旧 10 用例 + t11a/b/c、t12/t13/t14 手测自动化新用例）
- **D-013 五专家评审 + 全量四批改进（2026-10-22~23，提交 586b2cc/3482e5b/2f8609a）**：
  - 包1 小白可用：双击即用、弹窗自报地址、LAN 直连默认开、UDP 发现、开机自启、指纹收 tooltip、一键重配对
  - 包2 可靠性：会话保活、陈旧帧丢弃、持续退避重连、UIPI 反馈、销毁收场、save_placement 修复
  - 包3 安全：暂停覆盖终端、连接确认框、撤销信任入口、配对超时/并发上限、device_name 消毒、zip SHA256
  - 包4 协议 v0.1：ClipboardData/SessionState/view_only、码控丢包阈值化、砍 fmt=1（05_api §6）
- **T-026 验收**：待用户按更新后 `09_test/兼容性.md` 手测（**新增验证项**：扫描局域网→配对、连接确认框、暂停→终端终止、锁屏横幅、剪贴板互传、只看不控）+ 场景 A/B/C 延迟 + 1 小时稳定性，然后确认 M1 完成。

## 交付物
- Agent：`dist/rd-agent-0.1.0-win64.zip`（便携，exe+LGPL DLL+LICENSE，打包脚本 `scripts/package-agent.ps1`）
- 控制端：`pnpm -C apps/rd-controller tauri build`（NSIS/dmg 未签名）；CI release.yml 在 tag `v*` 时自动产出并挂 GitHub Release
- 回滚：git 按 tag 回退；Agent 便携 zip 直接替换

## 未决事项（M1 收尾/移交 M2）
0. **待用户手测**（09_test/兼容性.md 已重写为含 D-013 新功能的完整版；release 产物已预构建、C:\rd 联接与 C:\rd-test bat 已恢复）：兼容性矩阵（**扩充项**：扫描局域网→配对、连接确认框、暂停→终端终止、锁屏横幅、剪贴板互传、只看不控、撤销信任）、场景 A/B/C 延迟、1 小时稳定性。
1. 用户执行兼容性手测矩阵 + 场景 A/B/C 延迟（RUN_LOG 回填后关闭 P95 指标）。
2. 协议 v0.2 候选（05_api §6.4）：TerminalExit/TermClose、Agent 剪贴板变化推送、WindowEvent 状态事件、FitApplied、BBR 拥塞 A/B。**新增：视频切 fec-shards**（Switchboard `sb.moonlight.fec-rs` + quinn datagram 已在 switchboard 侧端到端验证，rd 侧收发管线切换待做）。
2a. **M2 已落地（2026-10-24）**：① `crates/rd-switch`——Plan 执行器选路 + rd 原生 QUIC（`plan_dial`，`RD_PLAN` 环境变量切入并已接入 `DeviceConn::connect`，默认行为不变）；② **码控 v0.2**：`rd-encode/src/rate.rs` 换 baseline-adaptive（RustDesk 1.5.0 QoS 规则：基线渐进适应/3 连坏才降帧/先码率后帧率/2 连好快恢复/低码率爬坡封顶），API 不变 window_session 零改动；③ **BBR A/B 开关**：`RD_BBR=0` 临时回退 Cubic（BBR 仍为默认，D-013 包5 结论）；④ `switchboard/` v0.1.4（规范+SDK 7 crate 36 测试+SB-Bench T0/T3/T4+**Studio 三页含运行态可视化与基准对比**+daemon+deploy/DERP 套件）；⑤ **T-027 任务卡**（视频切 fec-shards）已就绪待排期。
2b. **待外部资源**：自建 DERP 部署（`switchboard/deploy/derper/` 套件就绪，需港区 VPS）；实网 T3/T4 跑分出 L-C 分（需两台真机）。
3. NVIDIA 驱动 ≥610.00 后重跑 444 探针验证 nvenc/444 端到端（`cargo test -p rd-encode --test encode create_best_yuv444_local_probe -- --ignored --nocapture`；创建接口与前端解码配置已就绪。2026-10-22 实测驱动 572.70，仍阻塞）。
4. 零拷贝送硬编优化（当前 staging 读回 ~1.3ms/帧已达标）。
5. e2e 间歇性**已定位并修复（2026-10-24）**：套件内编码器冷启动（MFT 实例反复创建）使首帧超出 5s 等待预算——视频类等待放宽至 15s（首帧性能仍由 2s WARN 追踪，任务卡口径不变）；串行 e2e 连续两次 8/8。
6. macOS：cargo check 待 CI 首跑确认；keyring 身份存储待真机验证。
7. CI 推送变绿验证：仓库尚无远端（用户提供 GitHub 私有仓库后 push）。
8. 服务化（SCM+崩溃重启）为 M2 决策点（E5 建议，E1/E2 认为现阶段 HKCU Run 自启已覆盖帮家人场景）。

## 关键决策索引
DECISIONS.md D-001~D-013（自研、Tailscale、Tauri 2、文字清晰不依赖 4:4:4、终端只接管自启会话、免费 Apple ID、React 前端、仓库分离、CloseWindow 补全、M0 结论、FIX-1 插入、FIX-2 产出入 OUT_DIR、五专家评审与全量四批改进）。

# 本项目必须遵守的经验规则（lesson-gate 生成）
<!-- stack: rust | domains: auth, config, i18n, im-channel, release, security | 2026-12-07 | 相关经验 4896 条，列出 40 条 -->

写代码前逐条对照。每条经验一行；完整根因、错误与正确写法按规则 id 查 `.lesson-gate/manifest.json`（或 `lesson-gate rule <id>`）。等级来自证据：P0 拦下过真实错误，P1 在多个来源复现过，P2 目前只在一个来源里见过。

## P1 · 已在多个来源复现（违反须在 commit 正文写 `lesson-gate-waive: <规则id> <理由>`）

- 写平台条件编译/平台专属 crate 时，必须在 CI 或 hook 中对该平台 target 显式跑 cargo check/build；禁止只在默认 target 上验证后即声称编译通过。 `R-rust-g5b1cdf,R-rust-g77defb`（[来源](https://github.com/chandrasekar-r/aranet-monitor/commit/8d97afef2dc7)）
- 重命名公共 API 时必须同步更新 README 和文档中的内联代码示例，并把它们纳入编译检查；禁止把文档示例当作不会过期的静态文本维护。 `R-rust-g0a38d6,R-rust-g624dc8`（[来源](https://github.com/maxcountryman/axum-login/commit/fe33efdf27f3)）
- 写 shell 数据流水线时必须检查每个产出数据的中间命令的退出码，失败即中止并拒绝输出部分结果；禁止在输入可能损坏的场景下忽略失败并继续用残缺数据生成下游产物。 `R-univ-ge23d20,R-univ-g3e4549`（[来源](https://github.com/affaan-m/ECC/commit/63bcb324af6a)）
- 写版本号相关代码时必须从单一事实源（VERSION 文件/构建元数据）读取，禁止在脚本、测试、文档中复制粘贴版本字面量；发布流程必须包含一个能检测版本副本漂移的守卫测试，禁止靠人工 grep 逐处手改。 `R-univ-g0ca4bf,R-univ-geaee52`（[来源](https://github.com/nxtg-ai/forge-orchestrator/issues/118)）
- 写新增 git/外部依赖的变更时，必须同步检查所有离线构建、vendoring、锁定的打包配置（cargo config、spec、Dockerfile）并登记新依赖；禁止认为本地构建通过即代表打包可用。 `R-rust-g681392,R-rust-g6a1b60`（[来源](https://github.com/MasonRhodesDev/linux-multi-theme-toggle/commit/3caf8c1d213e)）
- 写 fork/复刻或引用外部 URL 的代码时，必须全局搜索原仓库 owner/路径确保没有残留硬编码指向；禁止把 raw.githubusercontent.com 等第三方资源地址当作不会失效的常量散落在字符串里。 `R-univ-g7f8899,R-univ-gb8ea53`（[来源](https://github.com/blankwz/Linux-NetSpeed/commit/c801d91d5044)）
- 写 use std::os::unix::* 或 std::os::windows::* 的导入时必须加 #[cfg(target_family)] / #[cfg(target_os)] 守卫，禁止无条件导入平台专属模块；引用其方法的所有调用点必须同样做条件编译。 `R-rust-gff7ff7,R-rust-g154fe5`（[来源](https://github.com/IsWladi/WatchCrab/commit/ae12921d5f3f)）
- 写文档注释时必须保证专有名词拼写正确；禁止依赖编译器/测试来发现注释里的文本错误。 `R-rust-g4ede84`（[来源](https://github.com/robbert-vdh/nih-plug/commit/400eb3156f22)）
- 写 manifest（Cargo.toml/package.json/pyproject 等）时必须保证所有依赖来源在任何机器可解析；禁止提交指向仓库外相对路径（../../xxx）的 patch/file/路径依赖。 `R-rust-gc8ee3d`（[来源](https://github.com/MatsDK/TauRPC/commit/97e8faa34684)）

## P1 · 应拦，但机器规则还在观察中（现在只提示）

- 写 LICENSE 或版权头时必须用范围年份（如 2022-2025）或在 CI 中校验年份是否为当前年，禁止裸写死单个历史年份且无任何更新机制。 `R-univ-g2f637c`（[来源](https://github.com/tauri-apps/awesome-tauri/issues/423)）
- 移动或重命名任何文件时，必须在同一变更中全局搜索并更新所有引用该文件名/路径的字符串，禁止只改被移动文件本身；删除文档前先列出全部引用方。 `R-univ-g9304c6`（[来源](https://github.com/Capnjbrown/c0ntextKeeper/commit/75c742b1c19d)）
- 写按大小截断字符串的代码时必须先确认切片/切分点是 char boundary（is_char_boundary 或基于字符的 API），禁止对可能含非 ASCII 的内容直接按字节下标 `s[..N]` 切片；截断逻辑必须用多字节字符跨边界的测试用例覆盖。 `R-rust-g4d23f0`（[来源](https://github.com/ultraworkers/claw-code/issues/3369)）
- 升级带 MSRV 的依赖时，必须全仓搜索旧版本号字面量并同步更新所有工具链引用；禁止只改依赖版本而留下硬编码的 toolchain/rust-version。 `R-rust-g3499aa`（[来源](https://github.com/formatjs/formatjs/issues/8252)）
- 写 Dockerfile 时必须把 healthcheck/entrypoint/调试脚本实际调用的每个二进制（curl、wget 等）显式装入镜像，禁止假设基础镜像自带。写 YAML 配置时必须删除不再使用的键，禁止留下空键（如 environment: 后无条目）。 `R-univ-gaad993`（[来源](https://github.com/instantbox/instantbox/commit/28dce7640fbd)）
- 写文档引用外部规范时必须使用官方 canonical URL，禁止硬编码镜像域名、临时路径或易过期的锚点格式；README 中的外链必须纳入 CI 链接检查。 `R-univ-g12f925`（[来源](https://github.com/alfiedotwtf/mintlayer_takehome/commit/6629b5530781)）
- 在文档、docstring、注释中引用标识符或配置项名称时，必须从代码定义处复制真实名字，禁止凭记忆或语义直觉拼写。 `R-univ-g4d02ba`（[来源](https://github.com/samuelcolvin/arq/issues/507)）
- 重命名或移动任何被文档/配置引用的路径时，必须先全仓搜索旧路径的所有引用点（包括翻译镜像、示例命令），逐一更新后再提交；禁止只改源目录就认为 rename 完成。 `R-univ-g30bdb7`（[来源](https://github.com/luongnv89/claude-howto/issues/128)）
- 写 CI 配置中的 template/include 引用路径时，必须先核对目标文件在仓库中的真实位置；禁止在移动/重命名文件后只改文件本身而不全局更新引用字符串。 `R-univ-ga34eab`（[来源](https://github.com/Boddlnagg/midir/commit/489a35c01303)）

## P1-O · 已复现且容易被忽视（测试全绿、上线才炸）

- 写安全/敏感内容检测规则时，必须区分'提及'与'执行/使用'两种上下文（print、注释、help 文案降级处理），禁止让正则的可选前缀组把模式退化成匹配一个常见英文单词。每收窄一个模式，必须同时保留真阳性回归测试证明真实威胁仍被命中。 `R-python-gc8a8f2,R-python-geca16a,R-univ-geca16a`（[来源](https://github.com/affaan-m/agentshield/issues/104)）
- 写凭据/API-key 前缀守卫时必须针对每种凭据格式逐一验证后再匹配，禁止用多种凭据共享的宽泛前缀做短路返回。写解析外部 API 响应的代码时，必须用真实抓取的响应做 fixture，且 200 解析为空时必须发出携带实际返回键名的告警；禁止用自己臆造的响应结构同时编写实现和测试，也禁止让静默 `return []` 同时充当'成功无数据'和'解析失败'。 `R-python-gf3ed0d`（[来源](https://github.com/ca1773130n/ai-accounts/commit/a19dc2a1175a)）
- 写成对出现的多值规则属性（remote/local、from/to 等）时，必须用位置 zip 并 clamp 到较短列表长度，禁止嵌套循环做笛卡尔积，除非语义明确要求全组合。写安全守卫（skip-empty、默认权重）时，必须先按 action 方向分析 fail-open/fail-closed：任何 skip 只允许朝'更收紧'方向 fail，禁止丢弃 Block/拒绝类条目；宽泛 Permit 规则禁止使用最高优先级权重。 `R-python-ge93836`（[来源](https://github.com/amrust/amwall/issues/10)）
- 写跨语句的状态变更（先判断条件再修改）时，必须把全部前置条件重新写进修改语句的 WHERE 里（或用事务内行锁覆盖整个判断-修改区间），禁止用 id/状态等弱谓词代替原始资格条件。删除行、取消任务、fencing 类操作尤其如此。 `R-python-gcec2f5,R-react-g0edc3e,R-react-gcec2f5,R-univ-gcec2f5`（[来源](https://github.com/hardbyte/awa/issues/869)）
- When reconstructing a request body after rewriting (any path that yields multiple chunks), you must implement/choose a body type whose size_hint reports the exact remaining length so the client keeps Content-Length framing; never reach for…（详见 manifest.json） `R-python-g54acc7,R-rust-gfdb1a7`（[来源](https://github.com/thusinh1969/BrighTO_Router/commit/729ada2cdcec)）
- 写任何拼接进 JSON/HTML/SQL/Shell 的字符串时，必须在唯一的序列化/转义函数里对原始值转义，禁止手工拼模板或在赋值时预先转义。用正则从 JSON 提取带引号的字符串字段时，禁止写 `[^"\\]*`，必须用 `([^"\\]|\\.)*` 这类跳过转义序列的模式；该字段若参与安全决策，禁止以'截断是已知限制'为由接受不完整解析。 `R-rust-g238e3c,R-rust-gb2edd6,R-univ-g238e3c,R-univ-gb2edd6`（[来源](https://github.com/luongnv89/claude-howto/issues/258)）
- 写任何修改用户配置文件的 installer/脚本时，必须先做严格解析校验、解析失败就 exit 非零且一个字节都不写，禁止用默认空对象/空值兜底后继续写入；判定配置项是否属于自己必须用结构化路径匹配（词元路径以规范路径结尾），禁止用子串包含；路径和环境变量必须与应用读取时使用同一来源（同一 env var），禁止硬编码默认路径；生成备份必须用独占创建（noclobber / O_EXCL）避免覆盖旧备份。 `R-rust-g3cb4e2,R-univ-g3cb4e2,R-univ-gde3f92`（[来源](https://github.com/W17ant/Claude-Office/issues/44)）
- 写跨平台能力检测时，必须为每个平台确认底层机制（如 Windows 控制台走 UTF-16、WT_SESSION 只在 Windows Terminal 出现），禁止把 Unix 专属信号（TERM/COLORTERM/LANG locale）的缺失当作'能力不存在'的结论。 `R-rust-g5dbc6d,R-rust-g7b10bc`（[来源](https://github.com/mijowi/edamame/issues/89)）
- 写'消息/响应在 fsync 前不能发出'这类门禁时，必须把豁免定义成对每类消息的完整穷举函数（附一句'该消息的读者依赖什么'的理由），禁止用'默认都等、个别角色特殊处理'的写法；改持久化/同步路径时必须同时在慢盘和真实多节点拓扑下测量，禁止只用内存文件系统或单节点基准验证性能修复。 `R-python-g03a29c,R-python-g7101ff,R-rust-g03a29c,R-rust-g7101ff`（[来源](https://github.com/timayz/evento/issues/530)）
- When adding drop-shadow() to an image or SVG with transparent corners or a rounded silhouette, you must instead put box-shadow + matching border-radius on a sized wrapper element;禁止 relying on content alpha for shadow geometry. Also, if the…（详见 manifest.json） `R-rust-gdc0223,R-univ-gdc0223`（[来源](https://github.com/msitarzewski/agency-agents-app/issues/113)）
- When writing loop/retry guards around tool execution, you must branch on whether the prior side effect already succeeded and whether the action is consequential (write/send), and finalize from the verified result; never convert an already-s…（详见 manifest.json） `R-rust-g3304ff`（[来源](https://github.com/shubhamjoshipromail-svg/AgentDock/commit/e1e9a3060a66)）
- 写 ESM CLI 的 main-module guard 时，必须先对 `process.argv[1]` 做 `realpathSync`（解 symlink）再与 `import.meta.url` 比较；禁止让 guard 不匹配时静默 `process.exit(0)` —— 要么执行 main，要么打印错误并不为 0 退出。 `R-python-ge0545d`（[来源](https://github.com/ca1773130n/ai-accounts/commit/9515a4134515)）
- 写任何把用户 URL/主机名交给其他进程或库去发请求的代码时，必须解析主机并按 IP 分类全部地址（link-local/loopback/private），禁止只做正则形状校验；且禁止只在写入入口校验一次，必须在每次实际使用该值的 chokepoint 上重跑同一校验。 `R-electron-ge7c5ae,R-python-ge7c5ae`（[来源](https://github.com/beenuar/AiSOC/issues/2058)）
- 写任何把存储路径传给系统 API（文件系统检查、图标、签名校验、内核策略）的代码时，必须先经过统一的 resolve/expand 边界；禁止在多个调用点各自决定是否展开环境变量，禁止在失败分支里静默 skip 而不打印原始值与解析值的差异。 `R-python-ge55c98,R-rust-ge55c98`（[来源](https://github.com/amrust/amwall/issues/11)）
- 写'判断命令行是否为某可执行文件'的逻辑时，必须比较 argv 的第 0 个元素（规范化类型后用 ==），禁止对整条命令字符串/列表做 in / substring 搜索来判断。接手参数类型不定的函数（str|list）时必须先在入口统一归一化，再写谓词。 `R-python-g8c4106`（[来源](https://github.com/ansible/ansible/issues/87272)）
- 写任何 lint/守卫规则时，必须先用一个真实违规样本证明它能 FAIL（红测试），禁止只凭规则'看起来能匹配'就当已生效；自定义检查必须挂进 CI 实际执行的入口，禁止只在本地脚本/手动命令里跑。 `R-go-gf6da2d`（[来源](https://github.com/freebatteryfactory/batpak_DEPRECATED/commit/2f9452f2a0d9)）
- When writing code that calls a third-party OAuth/API endpoint, must externalize the endpoint/API version as a typed config option with a default, and must normalize version strings before branching; never gate versions with `==`/`|` tricks…（详见 manifest.json） `R-rust-g1fb9a2`（[来源](https://github.com/howdyai/botkit/issues/1892)）
- 写"操作后通知/审计/日志"类 effect 时，必须在执行动作前捕获它依赖的可变状态（快照进 call context），禁止在 effect 里重新查询会被该动作本身修改的 live state；fallback 语义必须区分"无记录"和"默认归用户/外部"。 `R-rust-g4871fc`（[来源](https://github.com/browseros-ai/BrowserOS/issues/3938)）
- 写带质量阈值或前置条件的流程时，必须由流程编排方用代码独立测量产物后再放行不可逆操作，禁止让产出该产物的同一个 agent 通过自我声明的 'validated' 来决定是否继续。 `R-rust-gcf762f`（[来源](https://github.com/REMvisual/claude-handoff/commit/86e3c9e4d962)）
- 写 `thread::spawn` / `task::spawn` 等异步派发时必须处理其返回的 Result（至少记录日志或上报指标），禁止用 `let _ =` 丢弃 spawn 本身的错误——只处理闭包内部的错误不等于处理了 spawn 失败。 `R-rust-gdafd2f`（[来源](https://github.com/codewhale-hq/Codewhale/issues/7664)）
- When building a field-stripping or field-mapping layer for a third-party API that supports a subset of a standard, use an allowlist of supported fields (not a blocklist of known-unsupported ones), and add a guard test that iterates all keyw…（详见 manifest.json） `R-rust-g6600ec`（[来源](https://github.com/nhatbien/copilot-helper/commit/9414022facad)）
- When adding a rendering feature that mutates shared canvas/context state (shadow, clip, filters), you must enumerate its combinations with existing features and decide the caching strategy for each; never assume the cached path covers all c…（详见 manifest.json） `R-python-gea8320`（[来源](https://github.com/fabricjs/fabric.js/issues/11152)）

另有 4856 条相关性较低的经验未列出，完整清单见 `.lesson-gate/manifest.json`。
# 人工审查清单（lesson-gate 生成）

机器拦不住的条目，提交/评审前逐条确认。完整根因与示例按规则 id 查 `.lesson-gate/manifest.json`。

## auth
- [ ] 写第三方 API 鉴权代码时必须先查该服务官方文档确认 auth scheme（Bearer/Basic/自定义 header），禁止凭'大多数 API 都是 Bearer'的假设直接套用；写连接/集成文档时禁止让示例代码复用未经真实调用验证的 auth 头。（对 Atlassian Cloud API token 使用 Bearer auth，实际需要 Basic auth（email:token）） `R-univ-g5b2a7c`
- [ ] 写安全断言字段（verified/approved/authenticated 类布尔）时，必须让它由取得该数据的代码分支推导；禁止在回退分支或公共出口处沿用成功路径的常量值。（身份提供方将 email_verified 硬编码为 true，回退到未验证邮箱时未降级） `R-univ-g6d61c2`
- [ ] 写校验/验证逻辑时禁止混入来源不明的人为阈值（魔法数字）；任何长度/范围限制必须独立成规则、注明依据（RFC/文档），否则不要加。（校验器里硬编码人为长度上限导致合法输入被拒） `R-univ-gb2c4ed`
- [ ] 写'宽松匹配 + LIMIT 1 取最佳匹配'的 SQL 时，必须在 ORDER BY 中为每个 OR 分支显式指定优先级（精确匹配 > NULL 兜底 > 其他），禁止写只覆盖两种情形的 `CASE WHEN col = $param THEN 0 ELSE 1 END`；涉及可空列比较时禁止假设 `=` 返回 FALSE。（登录凭据查询用 NULL 宽松匹配却未保证精确匹配优先，导致用户名登录失败） `R-rust-gd68102`
- [ ] 写身份/授权比较逻辑时，必须先确认两侧表达式解析到同一类型和层级的标识符再比较，禁止直接用 == 比较不同对象的同名或近似同名属性。（授权判断比较了错误的字段层级：用数据集字符串 ID 与表对象的 dataset_id 混比） `R-univ-g9f97f4`
- [ ] 写任何会改变用户有效权限的入口时，必须调用与删除/降级相同的最后一管理员守卫；禁止假设某个入口（如'附加角色'）不会降级权限——先确认它对内置 role 字段的实际副作用。（为用户添加新角色/变更路径时遗漏最后一管理员守卫） `R-rust-g8b0c8b`
- [ ] 写按分隔符拆 key/value、凭证、header 等定长字段时必须使用 maxsplit=1 / partition / Cut 这类只切第一次的语义，禁止默认全量 split；凡是允许值字段包含分隔符字符的协议（凭证、cookie、CSV 引号字段），必须为值含分隔符的样例写回归测试。（解析凭证时对分隔符做无限制 split，截断含分隔符的字段） `R-univ-g3be10d`
- [ ] 写协议客户端或外部服务封装库的依赖时，禁止精确钉死小版本（除非有明确 CVE/兼容理由并注明），必须配合自动升级跟踪和一条打通真实授权/连接路径的冒烟测试。（精确锁死的协议库版本掩盖上游已修复的 bug，导致类型不匹配错误） `R-univ-gb98245`
- [ ] 在 match 分支里返回经方法链转换的类型（如 into_response、collect、try_into）时，必须用显式 `return` 或统一分支产物类型，禁止依赖尾表达式隐式返回并期望编译器自动统一各分支类型。（match 分支用尾表达式返回 Response 导致类型不一致，应显式 return） `R-rust-g0f094a`
- [ ] 写资格/授权检查（如开关、配额、上限）时，必须在执行动作的入口处实时重新校验，禁止只在页面加载或初始化时检查一次并缓存结果；用作决策依据的计数/状态禁止使用过期缓存值。（注册开关只在页面加载时检查一次，提交动作未二次校验） `R-univ-g62989c`
- [ ] 使用带'拒绝一切'类安全默认值的认证库（audience/issuer 校验器）时，必须先核对目标 IdP 文档化的 claim 行为并显式配置例外；禁止直接使用默认 verifier 上线。放宽任何 claim 校验时必须同时补充等效的补偿校验（如 azp==client_id），防止令牌混淆攻击。（OIDC ID-token 验证使用库默认配置，拒绝多 aud 合法令牌） `R-rust-g31ee9b`

## auth, backup, cli, concurrency, config, gateway, im-channel, performance, plugin-system, release, security, storage, testing, ui
- [ ] When multiple recurring scheduled jobs can all catch up after downtime, never let execution order or stored arguments decide final state — write a single pure 'select current state from wall-clock time' function and have every entry point c…（详见 manifest.json）（Persistent timer catch-up applies stale fixed theme instead of re-evaluating current time） `R-python-g8d538b`

## auth, backup, config, gateway, im-channel, plugin-system, security, storage, testing, ui
- [ ] When assigning a text color tier in a design system, use at least the secondary tier for any text the user must read to make a decision (descriptions, labels, values); reserve the tertiary/lowest tier exclusively for timestamps, placeholder…（详见 manifest.json）（Using lowest-contrast text tier for user-readable descriptive text） `R-python-gdef210`

## auth, backup, security, storage
- [ ] 写 fail-closed/降级状态机时，每个 Degraded 分支必须同时写清退出条件与周期性重试路径，禁止把降级写成单向死胡同；写错误透出字段时必须『为空才填』或追加详情，禁止用固定泛化文案无条件覆盖底层真实错误。（进入 Degraded/降级态时未建立自动恢复路径，且后续逻辑覆盖真实错误详情） `R-rust-gf3d3ba`
- [ ] 写涉及多租户/多分区/多 vault 的实体时，必须把归属 ID 声明为权威实体的一等必填字段并在写入入口显式赋值；禁止在后台对账、密封、迁移代码中用 first()/默认分区等启发式给资产分配归属，禁止丢弃调用方已传入的归属 ID 只做展示用。（归属/隔离属性必须显式记录在权威实体上，禁止在聚合阶段用默认值(如 first())猜） `R-dart-g9da285`

## auth, backup, security, testing
- [ ] 写加密备份/恢复的测试时，必须在凭据隔离的环境（独立 HOME/keyring/会话）中只用显式恢复凭据完成 restore 并断言失败关闭；禁止用与 export 相同的密钥来源或同进程配置来'验证'恢复成功。（Restore 测试复用原环境密钥，等于从未证明备份可独立恢复） `R-dart-gce6a7c`

## auth, backup, storage
- [ ] 写 MySQL DATETIME 列的时间读写/默认值 SQL 时必须显式使用 UTC_TIMESTAMP(6)，禁止使用 NOW()、CURRENT_TIMESTAMP 或依赖 ON UPDATE 自动填充；改列类型（尤其 TIMESTAMP→DATETIME）时必须逐点复查所有时间函数语义是否随之改变。（MySQL NOW()/CURRENT_TIMESTAMP 跟随会话时区，不能当 UTC 用） `R-rust-g4db818`
- [ ] 写『写入外部黑盒存储后销毁原副本』的逻辑时，必须在销毁前读回校验内容一致；禁止把子进程/系统 API 的成功退出码当作数据已持久化的证明。（外部存储写入必须回读校验，exit 0 不等于数据真的被保存） `R-rust-g45148e`

## auth, cli
- [ ] 写依赖外部 CLI/子进程结果做安全或门禁决策的逻辑时，必须同时校验输出的语义内容而非仅信任退出码，禁止把 stdout/stderr 重定向到 /dev/null 后只判 `$?`。（CLI 工具退出码不可信时，用退出码判断鉴权状态会漏检） `R-univ-g350309`
- [ ] 在为 CLI/API 操作编写 pre-check 时，必须探测将执行的实际操作（或其最小等效项），绝不能使用状态比目标操作更广的汇总状态命令；禁止将宽泛的健康检查退出代码视为权威的能力失败。（对状态类 CLI 的 pre-check 会因非活动账号的无效状态产生假阴性） `R-univ-g153a05`
- [ ] 写生成 JSON/YAML/SQL 等结构化文本的代码时，必须用对应语言的序列化库（json.dumps、yaml.safe_dump、参数化查询），禁止用字符串拼接/插值嵌入用户可控的值。（Shell 脚本用字符串插值手拼 JSON，特殊字符密码破坏请求体） `R-univ-gdc56cc`
- [ ] 写诊断/探针命令时，必须让它走与真实操作相同的沙箱和凭据路径；若有意在更宽松环境运行，禁止用"real/authoritative"措辞，必须显式列出该探针测不到的失败模式。（Auth probe 在非隔离环境运行却自称验证隔离通道，绿灯给出虚假信心） `R-univ-g7ef8b4`
- [ ] 写展示/日志脱敏时必须先区分 secret 与用户需要逐字使用的标识符，后者禁止套用 truncation/masking；引入依赖某个已显示值的新工作流时，必须同步给该展示面加 verbatim 守卫测试。（对需要用户逐字抄写的标识符套用截断/脱敏显示，破坏下游依赖完整值的工作流） `R-univ-g800501`
- [ ] 写 CLI 交互/输出代码时必须先用 process.stdin.isTTY（或等价物）区分人类与程序消费者：非 TTY 必须输出单行机器可读 JSON 且禁止 spinner、ANSI 彩色、自动打开浏览器。禁止把关键数据（URL、token）嵌在带格式的装饰文本里。（CLI 交互式输出必须按 TTY 分流：非 TTY 环境下 spinner 和人类格式输出会卡死自动化调用方） `R-univ-g830aef`

## auth, cli, concurrency, config, plugin-system, release, security, storage, testing
- [ ] When writing loop/retry guards around tool execution, you must branch on whether the prior side effect already succeeded and whether the action is consequential (write/send), and finalize from the verified result; never convert an already-s…（详见 manifest.json）（Runaway model loop turning a successful governed action into a failed run） `R-rust-g3304ff`

## auth, cli, concurrency, gateway, i18n, im-channel, performance, plugin-system, security, storage, testing, ui
- [ ] 写基于多探针/多信号一致性检测的判定条件时，必须先有至少一路信号给出'目标确实活跃'的正向证据，才能把另一路信号的缺失判为异常；禁止用多条信号的'取反缺失'组合直接构成告警谓词。（Multi-probe anomaly predicate treated absence-of-observation as evidence of anomaly） `R-python-g622697`

## auth, cli, config
- [ ] 写'判断命令行是否为某可执行文件'的逻辑时，必须比较 argv 的第 0 个元素（规范化类型后用 ==），禁止对整条命令字符串/列表做 in / substring 搜索来判断。接手参数类型不定的函数（str|list）时必须先在入口统一归一化，再写谓词。（Substring membership check for executable detection triggers on args containing the binary name） `R-python-g8c4106`

## auth, cli, config, gateway
- [ ] 写'先校验输入、再分支处理'的代码时，必须保证校验通过的每一种输入形态都有明确的处理路径（先归一化到规范形再校验，或校验只枚举处理逻辑已知形态）；禁止让凭据/认证的附加条件依赖对 URL 或字符串形状的隐式推断，必须由显式模式字段驱动，并为每个被接受的输入形态写端到端断言。（checkver 重构收紧 GitHub URL 校验，但校验接受面宽于归一化处理面，导致合法输入绕过处理） `R-univ-g9da425`

## auth, cli, gateway
- [ ] 写程序化 CLI argv 拼装时必须把生成选项插入到 `--` 分隔符之前（优先复用已有的 withFlag/withSettings 类 helper），禁止无条件 push 到末尾；写 HTTP 响应处理时必须先校验解析后 JSON 是预期形态（typeof === 'object' 且非 null）再访问字段，且错误分类必须以状态码为第一依据、body 形态仅做补充，禁止按 body 形态覆盖状态码语义。（argv 选项追加在 -- 分隔符之后失效；JSON null 被直接解引用抛错） `R-univ-gd3ff1b`

## auth, cli, plugin-system
- [ ] 写涉及可选依赖（可选 import、编译扩展、插件）的构造函数时，必须延迟到首次使用才加载，禁止在 __init__/new 中产生导入副作用；写结果过滤/裁剪逻辑时，必须保留所有携带错误语义的响应（如 407/5xx），禁止仅按 filtered 标志丢弃。（构造器中急切导入/实例化可选重型后端，把启动期崩溃提前到依赖缺失环境） `R-python-g2b9f6e`

## auth, cli, release
- [ ] 为'平台不支持 X'的假想限制写自建绕过层（中转 API、打包脚本）之前，必须先查该平台 CLI/SDK 的最新参数是否已原生支持；禁止为每个 agent/沙箱环境复制一份平行的 fallback 脚本。（无鉴权部署依赖自建中转端点，应优先使用平台官方的 no-auth 参数） `R-univ-gbdbff0`
- [ ] 写发布/CI 脚本时必须只校验当前执行路径实际消费的环境变量，禁止保留从其他职责迁移走之后不再使用的凭据前置断言；拆分发布职责时必须同步删除旧位置的校验代码。（发布流程拆分后未清理旧脚本的前置校验，导致上传步骤因无关凭据缺失而失败） `R-univ-ge9e1fa`
- [ ] 写 self-elevate / self-restart / exec 自身逻辑时，必须把当前全部有效参数从单一来源（$PSBoundParameters、argv、env）程序化透传，禁止手写参数子集或硬编码新调用；并禁止留下拼好却未使用的调用字符串。（脚本自我提升时丢弃原始参数，用硬编码占位参数顶替） `R-univ-g355a6a`

## auth, cli, release, storage
- [ ] 写 ESM CLI 的 main-module guard 时，必须先对 `process.argv[1]` 做 `realpathSync`（解 symlink）再与 `import.meta.url` 比较；禁止让 guard 不匹配时静默 `process.exit(0)` —— 要么执行 main，要么打印错误并不为 0 退出。（ESM main-module guard fails under npm bin symlink: argv[1] must be realpathed before comparing to import.meta.url） `R-python-ge0545d`

## auth, cli, security
- [ ] 写任何接受密钥/token 的 CLI 参数、curl 命令、sudo 调用或生成给用户复制的安装命令时，必须走 stdin、0600 文件或继承环境变量，禁止把 secret 拼进 argv、URL 或 `sudo VAR=x` 形式；生成粘贴式命令时优先用 shell builtin（如 printf）把 secret 送进管道。（密钥放在命令行参数里，通过 /proc/<pid>/cmdline 泄漏给本机所有用户） `R-rust-g762859`
- [ ] 写'发放凭证/票据/一次性码'的代码时，必须在发放入口检查该能力对应的开关状态，禁止把校验留给下游消费端兜底；写登出/注销时必须吊销服务端会话，禁止只清本地状态。（功能开关只在消费端校验，发放端（control socket）继续发放无效凭证） `R-rust-gde7bda`
- [ ] 写权限/安全判定时必须对输入做与执行端完全相同的规范化（join、去引号、展开）后再匹配规则，并在多个视图间取最严格结果；禁止对原始文本和规范化文本产生不同的安全结论，或只检查部分规则集（如只查 deny 漏掉 ask）。（权限判定只看原文行，行连接后才暴露的 deny/ask 规则被漏判） `R-rust-gf52a1b`
- [ ] 写错误处理/日志输出时必须假设错误消息里可能内嵌凭据（URL、connection string），离开进程边界前必须 redact；禁止把含凭证的原始 URL、env 值或底层命令 stderr 原样拼进 error message。（CLI 错误输出原样透传底层异常，泄漏嵌入在 URL/消息中的凭据） `R-univ-g38439d`

## auth, cli, testing
- [ ] 写鉴权/凭证流程时必须枚举所有运行环境（headless、CI、无 TTY）并各自验证或写守卫测试；禁止只在本地开发环境的默认模式下复现即宣布修复成功。（仅修复可见环境的登录路径，未覆盖 headless/无 UI 场景导致二次返工） `R-univ-gcc530b`

## auth, cli, ui
- [ ] 写面向用户的错误提示时，必须枚举产品所有修复入口（GUI 路径、CLI 命令、环境变量），把最易用的入口放在最前，并写守卫测试断言文案包含每个入口；禁止只从开发者/CLI 视角列修复方式。（错误提示只给 CLI 修复路径，遗漏了产品实际存在的 GUI 设置入口） `R-univ-g038770`

## auth, concurrency
- [ ] 写任何'客户端回传服务端签发/派生的令牌、版本号、游标'的校验时，必须在服务端按当前状态确定性重建期望值并做严格相等比较，禁止只用不等式范围检查或黑名单式拒绝。（客户端回传的令牌/版本只做了范围校验，没做来源重建校验） `R-rust-gfc2dc2`

## auth, concurrency, config, im-channel
- [ ] 写无限循环消费/轮询后台任务时，必须用 select 同时监听 shutdown/ctx 取消信号并 break 返回，禁止裸 `loop { x.next().await }` 或只依赖 stream 关闭作为唯一退出路径；写组件初始化时，必须把同一份配置/凭据显式传递给该组件间接创建的所有子组件，禁止只配置直接使用方。（无限循环消费循环缺少 shutdown 分支，进程无法优雅退出） `R-rust-g32296b`

## auth, concurrency, config, performance, storage
- [ ] 写 `thread::spawn` / `task::spawn` 等异步派发时必须处理其返回的 Result（至少记录日志或上报指标），禁止用 `let _ =` 丢弃 spawn 本身的错误——只处理闭包内部的错误不等于处理了 spawn 失败。（Swallowed spawn/thread-start failures hide silent feature loss） `R-rust-gdafd2f`

## auth, concurrency, config, security, storage, ui
- [ ] 写任何把存储路径传给系统 API（文件系统检查、图标、签名校验、内核策略）的代码时，必须先经过统一的 resolve/expand 边界；禁止在多个调用点各自决定是否展开环境变量，禁止在失败分支里静默 skip 而不打印原始值与解析值的差异。（Stored %VAR% environment-variable paths passed unexpanded to OS APIs that require real paths） `R-python-ge55c98`

## auth, concurrency, gateway
- [ ] 写涉及共享状态的复合操作时，必须把所有子步骤放进同一个锁作用域并下沉到状态所有者的单个方法里返回组合结果，禁止让 caller 串行调用多个各自加锁的 API 来拼装一个不变量；写只读查询/状态检查时禁止附带删除文件等副作用。（把互斥状态拆成多次独立加锁调用造成 admission/accounting/publication 竞态） `R-rust-g1ae297`

## auth, concurrency, gateway, im-channel, storage, testing, ui
- [ ] 写凭据/API-key 前缀守卫时必须针对每种凭据格式逐一验证后再匹配，禁止用多种凭据共享的宽泛前缀做短路返回。写解析外部 API 响应的代码时，必须用真实抓取的响应做 fixture，且 200 解析为空时必须发出携带实际返回键名的告警；禁止用自己臆造的响应结构同时编写实现和测试，也禁止让静默 `return []` 同时充当'成功无数据'和'解析失败'。（Prefix-guard over-matching and fixture-invented response shape combined to make a parser always return empty） `R-python-gf3ed0d`

## auth, concurrency, gateway, performance, storage
- [ ] 写中间件/装饰器时，禁止把池化资源（DB 连接、信号量、锁）的持有范围横跨 next.run 或被装饰的调用——校验完成后必须先显式归还再放行下游；给长持有点加耗时告警日志。（中间件持有池化连接横跨整个下游请求，慢请求拖垮连接池） `R-go-g5b3935`

## auth, concurrency, gateway, plugin-system, storage
- [ ] When writing code that calls a third-party OAuth/API endpoint, must externalize the endpoint/API version as a typed config option with a default, and must normalize version strings before branching; never gate versions with `==`/`|` tricks…（详见 manifest.json）（Third-party OAuth/API endpoint versioned upgrade: hardcode old URL and API method breaks silently when provider deprecat） `R-rust-g1fb9a2`

## auth, concurrency, gateway, security
- [ ] 写任何被 async 回调触达外部资源的代码时，必须给该 await 加超时竞速和 catch，并把超时/异常解析为保守的 fail-closed 结果（绝不默认放行）；禁止在持有全局锁、串行化队列或单实例互斥锁时裸 await 无界的外部 I/O。（异步策略/回调无超时且在全局锁内执行——挂起即阻塞整个系统且无 fail-closed 兜底） `R-univ-g3180a2`

## auth, concurrency, im-channel
- [ ] 写多步协议（消息间有依赖/排序约束）时，必须把每条派生消息的发布条件显式化为可持久化的前置确认（屏障/回声/完成帧），禁止在同一次发送循环里把父消息和依赖它的消息一起入队，禁止用『事后替换/重发』来补救已提前发布的副作用消息。（副作用消息在依赖它的前置协议步骤确认前就被发布） `R-univ-gafef7b`

## auth, concurrency, performance
- [ ] 写"提前加载/预取资源"的代码时，必须复用消费方判定是否使用该资源的同一谓词（或直接询问消费方），禁止在预取处复制一份手写的条件判断；重构改变资源的取值来源时，必须同步检查所有预取/预读点。（预读条件与实际消费条件漂移：两处独立判断同一资源导致不一致） `R-univ-g146774`

## auth, concurrency, storage
- [ ] 写 fallible 操作时必须以借用(&x.as_ref())方式读取缓存的一次性资源，成功后再用 take()/None 清空；禁止在带 ? 的调用前用 take()/remove()/pop() 等消费性 API 提前取走缓存或凭据。（解锁失败路径用 take() 提前消费缓存凭据，重试时资源已被丢弃） `R-rust-g09dbf9`
- [ ] 写缓存/派生数据时必须把记录绑定到产生它的身份（凭据指纹、主体 ID），身份变化或旧格式无法证明归属时必须拒绝读，禁止只按路径/名称匹配复用。写接受时间参数的接口时必须用携带完整时间上下文（快照+时钟）的结构体贯穿传播，禁止中途用 SystemClock 兜底替代调用方注入的时钟。（缓存记录未绑定产生它的凭据身份，凭据轮换/换登录后脏配额被当作新数据复用） `R-rust-g9d96e3`

## auth, concurrency, testing
- [ ] 写延迟/重试/兜底逻辑时必须先检查触发条件的真实状态（如'仍有待发数据'），禁止用固定毫秒数猜测其他异步过程的完成时机；测试中启动被测进程必须使用框架提供的绝对路径解析（如 redis_server_bin），禁止硬编码 src/xxx 相对路径。（定时兜底延迟释放客户端：用固定 100ms 猜测 I/O 完成时机，而非检查实际状态） `R-univ-g7dcf5f`

## auth, config
- [ ] 写任何对远程资源（项目/账号/仓库/租户）做探测和下结论的脚本时，必须先用只读 API 验证『已解析的身份确实能读该资源且归属一致』，禁止在归属校验前基于资源缺失给出『未开启/不存在』类结论；多源拼接 ID 时禁止丢弃本地已知的 owner 信息。（外部资源必须先做归属校验，再基于其产出结论） `R-univ-g148f28`
- [ ] 写 #[cfg(...)] 条件编译时必须把受控代码包进 { } 块，禁止让属性只作用于单条语句后再跟『看似同属分支』的代码。调用 libc:: 中不存在的 C 符号时必须显式 unsafe extern "C" 声明并 #[link]，禁止假设 libc crate 覆盖所有 POSIX API。（#[cfg] 不加块只作用于下一条语句，且 libc crate 不导出 crypt，需自声明 extern 并链接） `R-rust-g5fa912`
- [ ] 写外部服务端点/回退地址时必须注明来源并集中在一处配置，禁止手抄裸 IP+端口的字面量；凡配置里有 fallback/last-resort 端点，必须配一条连通性探活测试，禁止只在主路径上做验证。（硬编码回退鉴权服务器地址写错（IP 少一位且漏端口），无校验机制兜底） `R-univ-gafde41`
- [ ] 写调用 OS/特权 API（任务计划、注册表、服务、setuid 等）的代码时，必须显式处理权限拒绝类错误并提供低权限 fallback，禁止假设调用环境总是特权/默认配置。写设置开关的 UI 错误处理时，必须向用户展示失败通知，禁止只 console.error。（调用特权/系统级 API 时不处理 access-denied，无降级 fallback，导致普通用户环境下功能静默失效） `R-rust-gbd1b06`
- [ ] 写读取外部程序共享的 JSON/JSONC 配置文件的代码时，必须先剥掉 leading UTF-8 BOM（U+FEFF）再解析，禁止假设文件是本工具自己写入的无 BOM UTF-8；禁止把解析异常和“配置不存在/不可用”合并为同一个静默否定结果。（解析外部工具写的 JSON 配置前未剥离 UTF-8 BOM，把可用配置误判为不可用） `R-univ-g40852d`
- [ ] 写读取用户可编辑/跨工具共享的 JSON 配置文件代码时，必须先剥离开头的 UTF-8 BOM 再 JSON.parse；禁止假设解析失败等于文件无效或凭据缺失——需区分'字节层不可读'与'语义层不可用'两种失败。（JSON.parse 前 must strip leading UTF-8 BOM for cross-tool config files） `R-univ-gb6399c`
- [ ] 写配置校验时必须区分'文件里字段非空'和'运行时值可得'两件事：凡允许环境变量/默认值回退的字段，禁止在配置解析层做硬性 required 校验，校验应放在最终取值处。（配置校验强制要求全部字段，阻断'用 env 覆盖'的合法留空用法） `R-univ-g3226be`
- [ ] 写自托管/内网部署的 OIDC/SSO 配置时必须确认 issuer 域名在内网的解析结果，若指向私有地址必须显式开启 allow-local-issuer 类选项并注明原因；禁止在公网生产部署中开启该放行开关。（OIDC 客户端默认拒绝 LAN/本地 issuer，自托管内网部署需显式放行） `R-univ-gfdab2a`
- [ ] 写配置解析时，归一化值只能用于分发匹配，禁止用归一化后的值决定下游行为；凡原始 casing 有语义（scheme、enum 输出、标识符），必须同时保留 raw 值。（auth 配置大小写不应被静默归一化后丢弃语义） `R-univ-g3c3d0b`
- [ ] 写任何“清除/重置/注销凭证或状态”的代码时，必须先处理字段从未设置（None/未初始化）的分支；禁止假设重置只发生在已初始化状态之后。（重置/清除凭证类属性时未处理“未设置”状态导致 AttributeError） `R-univ-gef9da7`
- [ ] 写 process.env.XXX 消费代码时，必须与对应 .env/.env.example 中的变量名逐一核对一致，并在启动路径加缺失即抛错的校验；禁止只凭记忆手写字符串 key 且不做存在性检查。（配置代码与 .env 文件的环境变量名不一致导致静默读 undefined） `R-univ-g036130`

## auth, config, gateway
- [ ] 写任何持久化到 localStorage/配置文件/状态存储的引用 ID 时，必须在应用启动（或认证后、依赖加载前）对其目标做一次存在性校验并在失效时重置为安全默认值；禁止在读取路径无条件信任持久化的外部引用，禁止把'请求失败'当作'目标不存在'来触发重置（offline 时必须保守保留）。（持久化到 localStorage 的引用 ID 在远端资源被删除后不校验，导致所有后续请求携带悬空前缀） `R-univ-gbb993f`
- [ ] 写反向代理/网关路由（Caddy handle、Nginx location、Traefik router）时，'Set-Cookie + redirect'这类副作用指令必须平铺为带 matcher 的独立指令，禁止打包进互斥的 handle/route 块里依赖块内执行顺序；配置改完必须用真实 HTTP 请求验证重定向后的 Cookie 落地，禁止只看配置语法正确。（Basic Auth 场景下重定向路由块丢失请求上下文导致登录页无法加载） `R-univ-gd431b3`
- [ ] 写"字段全为空/全为无"之类的白名单谓词时，必须用穷尽匹配或集中定义的字段清单派生，禁止手抄字段名逐一 is_none()；给 struct/枚举新增限制字段时，必须同步为每个变体加一条"仅此一项生效"的守卫测试。（白名单式"无限制快速路径"枚举判断漏掉新加的限制字段（tpd），导致该限制从未生效） `R-rust-g4a0e34`
- [ ] 写容器网络配置时，必须对每个跨服务调用按'调用方所在网络 → DNS 解析结果 → 路由可达性'三步推演；禁止假设公网域名在所有容器网络内都可达，尤其当某容器挂了 macvlan/host 等与宿主同网段的网络时。（公网域名在容器内不一定可达：跨网络拓扑解析路径被忽略） `R-univ-g66f538`
- [ ] 写 docker-compose 网络配置时，若容器需要在本网络内以对外域名（而非服务短名）被访问，必须为该网络显式声明 aliases；禁止假设『接入网络即可让自定义域名解析』。（容器在多网络下默认只注册短服务名，跨网访问需显式网络别名） `R-univ-gba327a`
- [ ] 写 strip/trim 前后缀的逻辑时必须先校验字符串最小长度（>= 前缀长度 + 后缀长度），禁止只凭 startsWith + endsWith 同时为真就推断'成对出现'并做 slice。（引号剥离未校验最小长度：单个引号被 startsWith/endsWith 同时匹配，导致值被静默吞掉） `R-univ-gaba4cb`
- [ ] 写将 Option<T> 字段序列化为 JSON 发给外部 API 的结构体时，必须显式声明 None 的序列化策略（如 skip_serializing_none / skip_serializing_if = "Option::is_none"），禁止假设 None 会自动省略。（API 请求体序列化 null 字段导致服务端拒绝） `R-rust-g9581ae`
- [ ] 写配置开关驱动的认证/授权逻辑时，必须让开关语义覆盖所有输入类型（尤其默认/主流类型），禁止把开关判断写成与数据类型谓词的合取（enabled && !is_x）导致主流路径静默绕过；接入外部端点（如 UserInfo）时，host 桩返回 decline 必须视为未完成实现，禁止提交。（配置开关只被实现了半个路径：opaque token 走了 UserInfo，JWT 却从未调用） `R-python-g920776`
- [ ] 写枚举式分发（env/config 值 -> 行为分支）时，禁止把兜底分支写成 warning-then-drop；先判断该值域是封闭集合还是透传字符串，透传类必须把原始值交给下游裁决。同时禁止在读取配置后立即 .lower() 丢弃原始值——scheme 前缀是大小写敏感的，需保留 raw 值用于输出。（白名单式 auth-type 分支静默丢弃合法自定义 Authorization scheme） `R-univ-g3a84d6`
- [ ] 写基于持久化时间戳的过期/开关判断时，必须校验截止时间不超过业务最大合法窗口加容差（时钟可能偏快、NTP 可能回跳），禁止直接 `deadline > now` 就放行；同一请求内禁止多次读 now 或重复读取截止值，必须取一次结果贯穿判定与展示。（裸截止时间比较在时钟步进/偏快时失效，需夹紧到窗口上限并容忍校时） `R-univ-gcd9968`
- [ ] 写解析/序列化多字段数据时必须对每个字段独立判空并独立处理，禁止用单个组合布尔条件（&&/||）打包决定多个字段的写入；从外部输入构造结构化对象时必须为每个字段写带部分值（仅 user / 仅 pass）的测试用例。（URI 解析时用 and 合并字段校验导致仅设其一的凭据被丢弃） `R-univ-gf7ed45`
- [ ] 写动态拼接 JSON/配置时必须用结构化构造器（jq --arg、JSON 库）并集中定义字段模板，禁止在多个分支各自复制字符串模板或用 sed/字符串替换事后增删字段。生成配置后必须断言协议必需字段存在，禁止只做语法级校验。（VMess 多用户 alterId 缺失：协议字段拼装遗漏静默改变客户端语义） `R-univ-g2a14d4`

## auth, config, gateway, im-channel, performance, security, storage, testing, ui
- [ ] 写多租户/多 scope 系统时，必须把授权过滤（scope/tenant/org）收敛到一个共享的 query-builder 或装饰器，所有读取路径（含 fallback、fuzzy、in-memory、导出）都必须经过它，禁止在任何路径手写只含 user_id 的旁路查询；绕过 API 中间件的内部写路径必须显式补上授权标记，否则禁止写入。（Fallback/legacy read paths bypass authorization filters applied in primary paths） `R-python-g1975e2`

## auth, config, gateway, security
- [ ] 写「发现并复用/终止已有服务进程」的逻辑时，必须用内容级身份（可执行文件摘要或等价强标识）验证对端属于本构建，禁止只凭端点文件里的版本号或端口存活就复用、重启或 shutdown；校验通过后必须持锁/持句柄防止校验与使用之间镜像被替换。（IPC 端点只校验协议版本，未校验对端进程的构建身份，旧版/异版 daemon 会被误认兼容） `R-rust-gb28318`
- [ ] 写任何对外监听的服务时，绑定地址必须默认 loopback（127.0.0.1），远程访问由部署方显式 opt-in；鉴权检查必须 fail-closed，禁止把『凭证未配置』映射为放行或自动注册流程。部署模板中的认证变量禁止使用 `${VAR:-}` 空默认，必须用 `${VAR:?error}` 强制必填。（网络可达的默认配置（bind 0.0.0.0 + 空 token 即放行）造成无鉴权暴露） `R-rust-g13861b`
- [ ] 写携带凭据/API token 的网络客户端时，必须默认强制 https://，明文 http 只能作为显式 opt-in（配置项 + 明确的风险提示）；禁止把 URL scheme 校验写成'格式合法性检查'。凡是值里可能嵌 token 的字段（webhook URL 等）必须按秘密对待并纳入 redact 范围。（带凭据的网络客户端默认接受 http://，TLS 必须是默认而不是选项） `R-rust-gc69dcf`
- [ ] 写需要调用免费/公益第三方 API 的功能时，必须先按『全站所有用户共享服务器出口 IP』估算聚合请求量并与对方的公平使用政策对比，超限必须自建实例或换付费服务；禁止把所有用户流量经服务器代理打到免费端点，也禁止任何让浏览器直连以绕过对方限流/封禁的设计。写 fallback 逻辑时，必须区分『上游失败』与『合法空结果』，禁止对失败产生的空结果使用与正常结果相同的缓存策略。（把全站用户流量代理到免费公益第三方 API，耗尽其配额后被封禁且功能在生产全灭） `R-univ-g6fc76b`

## auth, config, gateway, storage
- [ ] 写由传感器状态触发的物理动作自动化时，必须要求一个独立的物理信号（门、运动等）在同一时间窗内佐证；禁止把可因基础设施故障（路由器重启、断连）抖动的派生信号当作真实世界事件的可信依据。（Automation infers physical event (arrival) from a flaky proxy signal (WiFi presence)） `R-univ-ge35210`

## auth, config, gateway, ui
- [ ] 写读取外部系统（API/远程服务）的代码时，必须把『读失败/不可读』与『读到否定结果』建模为不同的类型或标志（如 unknown/unread），失败时保留旧值或显示不确定态；禁止把 catch、403、解析失败映射成空数组、'denied' 等确定性否定事实。（把读取失败当作确定事实：403 被当作无权限，空/不可读列表被当作无 PR） `R-univ-gc8b899`

## auth, config, i18n
- [ ] 写表单 dirty/touched 状态时必须由『提交值非空或确实发生变化』驱动，禁止在 blur 事件里无条件置 true；写凭据保存逻辑时必须把空值视为『保持现状』，显式删除必须走单独确认路径，禁止把空提交隐式当删除。（表单失焦无条件置 touched，空值 blur 被当成显式删除，悄悄清掉已存密钥） `R-rust-g7fd4ca`

## auth, config, im-channel
- [ ] 写与外部服务交换一次性凭证/配对码的代码时，必须在发送前按对端的规范形式归一化输入，且缓存键必须包含完整目标上下文（host/port 等）；禁止直接透传用户原始输入或只用单一字段作去重键；发给外部服务的用户可控字符串必须做空白/空值兜底。（与外部服务配对时未按对端协议归一化输入，且缓存键遗漏目标标识） `R-univ-g7ff091`

## auth, config, im-channel, plugin-system
- [ ] 写平台声明式清单（.desktop/.plist/manifest/Info.plist 类文件）时必须按规范逐字段核对隐式默认值的语义（如缺字段码=隐式 %f），禁止假设'不写即无行为'。当同一集成点存在多处配置入口时必须让它们由同一数据源生成或做 parity 校验，禁止允许两份手写副本独立演化。（Linux 桌面入口 Exec 行缺字段码，deep link URL 静默丢失） `R-tauri-g386cde`

## auth, config, payment, security
- [ ] 写接受外部签发的凭证/授权/标识符的代码时，缺失必须显式抛错并停在配置点，禁止用 randomUUID、占位符或格式合法的假值做静默 fallback；格式校验通过不等于凭证真实。（用随机 ID 兜底掩盖缺失的外部授权凭证） `R-univ-g3dccef`

## auth, config, plugin-system
- [ ] 写任何『声明能处理外部输入』的注册文件（desktop entry、URL scheme、intent filter、file handler、webhook 注册）时，必须同时验证输入实际传达到进程的参数通道完整；禁止只写声明侧元数据而留空传参字段，也禁止用 dev 环境的并行通道（如 runtime 注册）作为唯一验证手段。（Linux desktop entry declares scheme handler but Exec lacks %u, silently dropping deep-link URLs） `R-rust-g0e44e3`
- [ ] 写 Cargo 互斥 feature 守卫前必须先确认 CI/test 配置不会用 --all-features 打开所有 feature；禁止为了让 CI 变绿而删除互斥守卫或语义约束，应改 CI 组合或引入调度 feature。（互斥 feature 用 compile_error 强约束，却与 CI 的 --all-features 惯例冲突，守卫被删） `R-rust-ga12daa`

## auth, config, plugin-system, security
- [ ] 写配置/策略/权限文件的读取代码时，必须区分"不存在"和"读不了/解析不了"两种错误：缺失可以给默认值，其他 Err 必须保留并让安全决策 fail closed。禁止用 unwrap_or(None)、unwrap_or_default() 或 catch-all Err 分支吞掉 Result 错误后继续走默认逻辑。（配置读取失败时静默回退为 None，把解析/IO 错误当成'无配置'处理，安全决策 fail-open） `R-univ-g2a4400`

## auth, config, security
- [ ] 写 IPC/RPC/API 更新接口时，入参必须是独立的窄化 patch/dto 类型（只含允许外部修改的字段），禁止把持久化实体类型直接作为更新入参或用整体赋值覆盖。跨边界类型必须从权威侧生成并同步，禁止手写重复定义。（IPC 设置更新接口接受整个配置对象导致受保护字段可被前端整体覆盖） `R-rust-g2764c5`
- [ ] 写安全校验（SSRF/私网/IP 段黑名单）时必须提供显式的配置开关作为逃生口，并让报错文案准确指向该开关；禁止写成无条件的硬 throw。（SSRF 防护（拒绝私网地址）必须给自托管/LAN 部署留逃生开关） `R-univ-g318d9b`
- [ ] 写远程锁定/kiosk/家长控制类配置时，必须先识别认证与恢复入口（锁屏、PIN、恢复码等），将其无条件硬编码为 always-on，禁止把任何'失去后设备/账户无法重新进入'的开关暴露为可选配置；同时必须确认这些开关在设备加密锁定/未解锁阶段的生效者是谁，若运行时进程无法兜底则更不允许做成可选项。（Kiosk/lockdown 模式不得把恢复认证通道做成可配置项） `R-kotlin-g11c839`
- [ ] 写任何 'fixed'/'periodic'/'quota window' 类时间约束时，必须在规格或代码里显式声明全局锚点（epoch、固定日历边界等），禁止默认从凭证/对象自身的创建或生效时刻起算；跨实体比较的窗口必须保证同参数 ⇒ 同窗口边界。（时间窗口未定义锚点：fixed window 从凭证起始时间而非固定纪元起算） `R-univ-g92f3f6`
- [ ] 写 docker-compose / env 模板时必须给所有凭证用 `${VAR:?msg}` 强制必填，禁止 `:-默认密码` 形式的兜底值；必须把宿主机端口映射写成 `127.0.0.1:host:container`，除非明确论证需要对外暴露；写服务 healthcheck 时必须携带真实认证凭证，禁止用无认证探测掩盖认证未启用。（默认凭证 + 0.0.0.0 端口映射：Docker/测试环境把无认证服务暴露成可远程攻击） `R-univ-gf8d6b7`
- [ ] 写 setter/状态更新时必须枚举所有依赖该状态的缓存或派生数据，判断其不变量是否被破坏，破坏则必须同步失效；禁止只更新主字段而让授权、令牌、句柄等安全相关缓存跨配置变更存活。（缓存的会话级授权在权限规则变更后未失效） `R-univ-gf42137`
- [ ] When writing backwards-compatible verification of a deprecated or weak credential/config format, you must emit a deprecation warning per affected item at load time with a migration command, and document the migration path; never silently ac…（详见 manifest.json）（Accepting weak/legacy credential formats silently instead of deprecation-warning + migration path） `R-rust-gfa6ef8`
- [ ] 解析外部工具输出、协议字段或第三方 API 响应时，必须先 split 保存并用 len() 校验字段数量，可选字段必须用文档中的固定正下标取值；禁止用 [-1] 等负下标假定'目标字段在末尾'，禁止对未验证长度的列表直接解包。（解析外部协议字段时用 [-1] 取尾字段，未校验可选参数是否存在） `R-univ-g414c54`
- [ ] 写安全/风险分类（如生产环境识别、危险命令检测）时必须先做归一化（拆驼峰、统一大小写、按非字母分词）再精确匹配 token，禁止用带 \b 的单词正则当作完备判定；测试用例必须包含下划线、驼峰、缩写等对抗性命名变体。（用单词边界正则识别危险环境名，漏掉 prod_eu / prodEU / prd 等变体） `R-univ-g90743e`
- [ ] 写沙箱/文件授权规则时，必须枚举目标程序对该文件的全部写形态（临时文件、锁文件、symlink、原子 rename 目标），禁止只按'逻辑路径'授权；凡是被沙箱的子进程静默失败的场景，必须加一条端到端守卫测试验证真实写序列。（沙箱只授信固定路径，漏掉应用原子写产生的 tmp/lock 文件导致认证静默失效） `R-rust-ge183ed`

## auth, config, storage
- [ ] 写'同一个约束有多个配置来源'的代码时，必须把有效值收敛为单一函数（取各来源更严格者），写路径与校验路径都必须调用它，禁止在任何调用点直接读取原始配置常量。恢复/加载持久化状态前必须先复算内容哈希或完整性校验，禁止直接信任解码后的数据；用布尔/集合显式追踪覆盖关系，禁止用业务值是否为零来推断'是否提供'。（写值和校验使用同一有效上限，取多个配置源中的更严格者） `R-rust-g0289c1`
- [ ] 写缓存失效时必须枚举所有依赖该数据的缓存条目（包括合并/派生视图），并把失效逻辑收敛为单个共享 helper；禁止在多个写方法里复制粘贴各自维护的失效代码。（部分缓存失效：写路径只清自己直接缓存的键，忽略派生/合并缓存条目） `R-univ-ga01919`
- [ ] 写'读-改-写'文件持久化时，必须把并发条件（revision/内容指纹）传入写入原语并在 rename 前复核；禁止把校验放在读取阶段后无条件 write/rename。进程内锁不能替代磁盘上的 compare-and-swap。（乐观锁只校验不落锁：revision 检查与原子写入之间存在 TOCTOU 窗口） `R-rust-g68be10`
- [ ] 写 GUI/服务应用的启动初始化回调时，必须把『必需外部依赖不可用』拦截在回调内并给出面向用户的退出路径（说明 + 非零退出码），禁止把这类错误原样上抛给框架的 setup/panic 处理；对外部 SDK 的错误做分类映射时，必须对每个错误变体写穷举单测。（启动关键依赖不可用时在 setup hook 直接返回错误，框架 panic 成无窗口静默退出） `R-rust-gc2f5c6`

## auth, config, storage, ui
- [ ] When setting an input's type (date/number/email), derive it from the stored value's format, not from the field's label; before changing a form widget, verify every existing value of that field round-trips unchanged — never let the renderer…（详见 manifest.json）（Date input silently swallows datetime expiry values on edit forms） `R-univ-gb5491b`

## auth, config, testing
- [ ] 写 serde 可反序列化的配置结构体时必须加 #[serde(deny_unknown_fields)]（或对关键字段禁止默认空值），禁止把'解析成功'当作'配置生效'的证据；测试校验配置时必须断言语义性质（如 enabled 蕴含非空约束），而非仅断言反序列化不报错。（配置字段拼错后静默反序列化为空约束：解析成功被当成配置生效） `R-rust-gdd6985`

## auth, gateway
- [ ] 写第三方 SaaS 集成的鉴权代码/文档时，必须先查该服务官方文档确认 auth scheme（Basic/Bearer/OAuth/HMAC），禁止凭'大多数 API 用 Bearer'的先验臆测；凡是对外部 API 的 curl 示例，必须附一条实测通过的验证命令及其输出。（SaaS API 鉴权写法被按'通用惯例'臆测：把 Confluence Cloud 的 Basic auth 写成 Bearer） `R-univ-g975fc6`
- [ ] 写中间件向请求上下文注入数据时，必须让'是否存在'由插入行为（条件插入具体类型）表达，禁止无条件插入 Option<T> 再让下游 unwrap；禁止在库代码里用 expect 把配置/装配错误变成运行时 panic。（中间件向外层传递的扩展类型不要包 Option，用'可能不存在就不插入'代替'总是插入 Option'） `R-rust-g24cfc8`
- [ ] 写错误处理/重试分类时必须用集中的数据表（错误码→动作的映射），禁止在调用点用裸数字或散落的 or 链做白名单；每新增一个错误常量必须同时声明它的恢复策略。（错误码处理清单是白名单思维：新 API 错误码不在 refresh 重试列表中导致无法自愈） `R-univ-gc4f74a`
- [ ] 写『A 不存在则回落到 B』这类路径分派时，必须先用无副作用的探测判定，禁止用带副作用的操作（如 select/write/allocate）抛出的错误码来推断是否该回落；带副作用的调用必须放在所有权限校验之后，避免被拒绝的请求留下残留状态。（用副作用操作的异常做回落信号：先 selectAccount 再 catch 402，导致误判与残留副作用） `R-univ-gc159b0`
- [ ] 写『浏览器导航会用到的端点』时，认证必须做成 handler 内可检查的调用而非强制 extractor，未认证时按 Accept 头分流（浏览器→登录重定向，API→401）；禁止在 extractor 层把所有未认证请求统一挡成 401。且重定向分支必须以登录功能已配置为前提，未配置时保持 401。（浏览器导航落在纯 API 鉴权路由上被 401 拦死，未按客户端类型分流重定向到登录） `R-rust-g1f12a5`
- [ ] 写类型化响应组装时，禁止用非类型化字段（message/默认文本）回退填充 typed payload——宁 500 不造假数据；写客户端错误分类（4xx vs 5xx）时，必须在请求准入处校验模型/资源与端点能力的匹配，禁止在响应 fallthrough 路径上用间接信号（如协议不等）推断请求错误，因为 variant/alias/canary 路由会让间接信号在合法流上误触发。（类型化端点在无 payload 时回退到通用文本，把模型错配伪装成 200 假转录；响应路径上的窄守卫又被变体路由击穿） `R-rust-g5627cf`
- [ ] 写对接外部 API 的错误码/枚举匹配时，必须把字符串比较建模为开放集合（集合成员判断 + 对未识别值的显式兜底），禁止对来自外部的字符串字面量用 == 精确匹配后就当作穷尽分类。（枚举外部错误类型时用 == 精确匹配单个值，遗漏服务端存在的别名/变体） `R-univ-gf4b289`
- [ ] 写带全局鉴权中间件的路由组时，必须把健康检查/探活等无凭证端点拆到独立 Router 再 merge，禁止把它们放进套了 auth route_layer 的 Router 内。（健康检查端点被裹进鉴权中间件，导致部署探活失败） `R-rust-g8b61fb`
- [ ] 在强类型宿主中执行 JS 表达式并断言为 bool 时，必须用 !!(...) 包裹整个表达式；禁止直接依赖 || 表达式的原始返回值做类型转换。（JS 表达式求值结果未强制布尔化，导致反序列化为 bool 失败/非预期值） `R-rust-g295204`
- [ ] 写带会话/指纹校验的第三方 API 客户端时，必须在唯一的 client 工厂里显式覆盖 User-Agent（或库默认头），禁止在业务代码里直接 Client::new() 或裸 builder 构造 HTTP 客户端。（HTTP 客户端库默认 User-Agent 泄露真实客户端指纹，破坏依赖 UA 一致性的会话鉴权） `R-rust-g7a4466`
- [ ] 写 HTTP 客户端发 multipart/x-www-form-urlencoded 请求时，必须显式按服务端期望的字段名逐字段构造（json! 宏或 Form::new().text(...)），禁止把输入结构体整体 .form(&struct) 交给 serde 决定表单形状；代码生成器里凡涉及多种 body 编码（json vs form）必须为每种协议建立独立的数据通道，禁止共用单个 body 槽位。（reqwest .form(&struct) 序列化形状与 API 期望的 multipart 字段不匹配） `R-rust-g9b3b67`
- [ ] 写删除/撤销父级授权（org、project、workspace）的端点时，必须枚举并回收由它派生的所有子级授权（team membership、子资源 key），且必须复用子级已有的删除函数而不是内联重写清理逻辑；禁止只删除父级自己的行就返回成功。（撤销父级授权时必须级联清理子级授权，否则被移除者保留残余访问权限） `R-univ-g54c956`
- [ ] 写反序列化外部/跨服务 JSON 的结构体时，除真正决定能否继续的字段外必须全部加 #[serde(default)]（或 Option），并禁止只拿自家服务的当前响应样例做测试 fixture——必须补一条对端省略可选字段的最小用例。（跨服务契约的反序列化结构体必须容忍字段缺失：外部 payload 每个非关键字段都要 #[serde(default)]） `R-rust-gab3637`
- [ ] 写基于 URL 形状的分类/拦截逻辑时，必须把『站点归属比较』（根域一致性）或协议级参数作为必要条件，禁止仅凭路径正则或硬编码主机白名单做全局判定；且禁止用宽通配（如任意 *.vendor.com）匹配厂商自己的营销/内容页。（URL 分类凭路径名/主机名硬编码，忽略跨站链接的语义上下文） `R-univ-g244eb7`
- [ ] 写'接受任意 HTTP 方法'的端点时必须使用框架的通配路由（any/all methods），禁止用逐方法链式注册的白名单来模拟通配；写此类端点测试时必须覆盖 PATCH 等扩展方法，禁止只复述路由中已注册的方法。（Forward-auth 端点逐个枚举 HTTP 方法，遗漏 PATCH 等导致上游代理 405） `R-rust-g58d629`
- [ ] 写被代理/中间件转发的端点时，必须先确认转发方是否会改写方法、路径等字段，无法确定就用方法通配符（any/fallback）并加注释说明；禁止凭直觉只注册单一 HTTP 方法，也禁止用手工枚举方法来'修'这类问题。（Auth endpoint hardcoded to GET while the proxy forwards the client's original method） `R-rust-gcff9a7`
- [ ] 写解析可选外部标识符（sid/token/路径 id）的代码时，必须区分'缺失'和'存在但非法'两种状态，非法必须返回错误；禁止用 .ok()、unwrap_or(None) 或空默认值把解析失败折叠成缺失。对外提供查找/会话类 API 时，malformed 引用的响应必须与 unknown 一致，而不是降级为新建。（解析失败的标识符被折叠成 None，与“不存在”混淆，导致错误输入静默升级为新会话） `R-rust-gd0295c`
- [ ] 写第三方 API 客户端的认证代码时，禁止只把令牌放在单个自定义头里或手拼认证 scheme 字符串；必须同时携带规范 Authorization 头与 legacy 头（收敛到单一工厂函数），并为「请求应携带哪些头部」编写契约测试，而不是只测响应。（第三方 HTTP API 认证仅兼容旧协议形态，未携带令牌的规范 Authorization 头导致新版本服务端 401） `R-rust-ga5b770`
- [ ] 写对接第三方 API 的 fallback/URL 构造逻辑时，必须先用响应中的能力/决策布尔字段（如 SupportsXxx）做门控，禁止仅凭某个字段非空（Path、残留 URL）就推定资源可用并覆盖对端已给出的决策。（用响应里的冗余字段自行构造播放/资源 URL，覆盖了对端已声明的决策标志） `R-rust-g29316b`
- [ ] 凡是用配置项引用某个映射（header/query/metadata）里的字段时，必须用它去索引实际数据取值，禁止把配置字符串直接当业务值写入下游负载；并补一个守卫断言：派生值 ≠ 配置 key 本身。（把配置里的 header key 当成值直接写入，而不是用它去索引真实请求头取值） `R-univ-g15166f`
- [ ] 写自动生成的 API 规范/文档时，必须为规范的关键不变量（scheme 引用有声明、参数有声明、约束与代码一致）写守卫测试，禁止只依赖单元测试和手动浏览文档；引用规范内的命名标识符时禁止用裸字符串字面量，必须用单一常量定义。（生成的 OpenAPI 规范与实际运行时行为脱节，缺少守卫测试验证） `R-rust-g9eb249`

## auth, gateway, i18n, im-channel, release, security
- [ ] 写「一个长生命周期 asyncio task 复用于多个请求/回合」时必须显式按消息快照并重入 contextvars（copy_context + ctx.run），或每条消息新建 task；禁止假设 create_task 之后入队的数据会自动带上新请求的 contextvars。（asyncio.create_task copies contextvars once: long-lived task producers run follow-up requests with the first request's c） `R-python-g8c0757`

## auth, gateway, im-channel
- [ ] 写公开的异步初始化/连接函数时，必须在最外层用 timeout 包裹整个操作，提供一个可配置的总超时预算；禁止假设内部每个 await 都自带超时、禁止让 connect 类 API 存在无上限的挂起路径。（异步连接函数缺少外层超时包装，依赖内部各自超时导致整体无限挂起） `R-rust-g8168c5`
- [ ] 写协议代理/subsystem/转发类代码时必须用真实客户端做端到端往返验证，禁止只复制现有同类分支的代码路径就宣称修复完成；新增数据通道时必须同时实现两个方向和关闭传播。（SFTP 子系统代理只复制了 exec 通道的代码路径，未按协议差异补全数据回路与真实端到端验证） `R-rust-gf40e5a`

## auth, gateway, im-channel, security
- [ ] 写协议握手/协商代码时，必须为每个已知的异常响应分支单独给出带阶段上下文的错误信息，禁止用单个 else 兜底把所有非预期响应折叠成一句通用文案。（协议握手失败被通用文案吞掉，丢失服务端诊断信息） `R-go-gd76f44`

## auth, gateway, im-channel, security, storage, testing
- [ ] 写安全/敏感内容检测规则时，必须区分'提及'与'执行/使用'两种上下文（print、注释、help 文案降级处理），禁止让正则的可选前缀组把模式退化成匹配一个常见英文单词。每收窄一个模式，必须同时保留真阳性回归测试证明真实威胁仍被命中。（Over-broad security patterns flag benign text (mention vs. execution)） `R-python-gc8a8f2`

## auth, gateway, performance
- [ ] 写按动态 key 创建的 map 条目、metric label、后台 spawn 时必须同时给出生命周期回收机制（RAII guard / Drop / CancellationToken+TaskTracker / label 白名单），禁止只覆盖 happy-path 的手写清理；开放输入（HTTP method、用户字符串、路径）禁止直接做 Prometheus label。（按 key 动态创建的 map 条目与 metric 标签会在长驻进程里无限累积） `R-rust-g3d2597`
- [ ] 写中间件/extensions/上下文透传时必须先用 grep 确认存在真实读取端，禁止只写写入端并用注释声称下游会消费；在同一请求处理器内新增查询前必须检查已加载的结构体是否已含所需字段，禁止对同一行发第二条 SELECT。（删除假装存在的中间件接线：写入 extensions 却无任何读者） `R-rust-g62814a`

## auth, gateway, performance, security
- [ ] 为已有服务新增转发/桥接端点时，必须复用既有端点的完整中间件管道（鉴权、限额、账户状态、用量记账），禁止内联复制转发逻辑而跳过横切关注点；在旧端点添加横切逻辑时必须同步检查所有兄弟端点。（新增网桥端点时漏掉鉴权、用量统计与账户状态联动） `R-univ-g1ad64d`

## auth, gateway, plugin-system
- [ ] 写跨层参数映射时必须区分每个字段在每层的语义，同名但异义的字段禁止原样透传；当一个身份字段需要表达'操作目标'和'操作发起者'两个角色时，必须拆成独立字段（如 target_* 与 by）并在边界层显式转换。（IPC 参数中的 actor_id 身份过载：调用者身份与目标身份混用同一字段，读终端读到的是自己） `R-rust-g2d73cc`

## auth, gateway, plugin-system, security
- [ ] 写安全守卫/权限检查时必须 fail-closed：凡是提及受保护目标的命令片段，识别不了就必须归入最严类别，禁止『解析失败/不认识 = 放行』。禁止用精确正则白名单去证明『未在运行』，只能用精确白名单证明『确证无害』（纯查询、纯文本引用）。（安全命令识别器只匹配直接调用，间接执行（变量/包装器/子进程）绕过审批） `R-univ-g2177db`

## auth, gateway, security
- [ ] 写中间件栈时必须把'防滥用型限流'（按对端地址）放在认证之前、把'配额型限流'（按已验证身份）放在认证之后；禁止让认证/授权拒绝路径完全绕过所有限流层，也禁止用未经认证产物验证的请求可控值（header、伪造字段）做限流键。（限流器放在认证之后，被拒请求绕过所有限制） `R-rust-gd80338`
- [ ] 写认证/授权校验时必须把所有凭据状态查询（撤销、封禁、subject cutoff）收进单一共享的决策路径，新增入口禁止复制校验逻辑而漏查状态，且状态存储不可用时必须 fail closed。选凭据哈希算法时必须先判断输入熵：高熵随机 key 禁止用 Argon2/bcrypt/scrypt 等密码拉伸，必须用 keyed 快速摘要 + 版本号前缀。（认证中间件漏接撤销检查 + 用密码拉伸哈希校验高熵 API key） `R-rust-g175899`
- [ ] 写包含第三方响应体的错误类型时，必须禁止把 raw body 放进 Display/格式化字符串，必须为每个面向（日志/用户/下游 agent）提供显式的脱敏出口函数；修一处泄漏时必须先枚举该错误字符串的全部消费点并逐一核验，禁止只改报 bug 的那个调用点。（Error Display 泄漏第三方响应体：按表面逐个打补丁而非枚举所有 sink） `R-rust-g092176`
- [ ] 写 catch 块时必须先把原始错误写入服务端日志/错误上报，再 throw 面向客户端的脱敏错误；禁止只返回静态错误消息而不留下原始错误的可观测记录。（catch 块吞掉原始错误，只返回静态 500，服务端无日志可诊断） `R-univ-g8f1fa4`
- [ ] 在已有前缀上新增「接管型」路由时，必须先列出该前缀下所有已注册路由并确认新路由不会遮蔽它们；handler 必须写成 (req, res, next) 管道式，不属于自己职责的输入禁止直接返回 4xx，一律 next() 交回。有副作用的中间件（认证、限流、槽位占用）禁止重复执行，必须放在职责归属判断之后。（共享前缀上的路由遮蔽：接管型 handler 缺 next() 会吞掉后续路由的全部流量） `R-univ-g61d1c8`
- [ ] 写沙箱 iframe（无 allow-same-origin）内嵌文档的资源加载时，必须假定 frame 无任何 cookie/凭证，并给文档注入 <base href> 指向一个 capability-token 读取器；禁止依赖改写 HTML 源码字符串来覆盖资源 URL，禁止用放宽 sandbox（allow-same-origin）或把凭证 token 塞 query 参数给鉴权 API 来'修'资源 401/404。凡需要在不可信文档内暴露本地资源，token 必须…（详见 manifest.json）（为无凭证的沙箱 iframe 预览资源改用目录级 capability token，而非字符串重写或放宽 sandbox） `R-rust-g647cbb`
- [ ] 写『仅限本地/内网』的授权判断时，必须组合多个不可被转发层伪造的信号（peer 地址 + Host authority + 无转发头），禁止只用连接地址或单个 IP 白名单做放行短路；写 WebSocket/SSE 等跨站敏感端点时，必须逐个端点接线 origin 校验，禁止留下恒真 stub 或『暂时禁用』的安全函数与其测试。（把对端地址当成本地凭证：同宿主隧道(ngrok/tailscale serve)以 127.0.0.1 身份绕过鉴权，WS 握手缺少 Origin 校验） `R-rust-g7fab06`
- [ ] 写鉴权中间件时，禁止用布尔信任标志（如 local_access/is_local/trusted）决定豁免，必须从 bind 地址等客观事实推导；新增 struct 字段时必须更新所有构造点和下游消费点，禁止依赖 Default 兜底。（AppState 字段新增后未传递到中间件，鉴权退化依赖错误的 local_access 假设） `R-rust-gee6896`
- [ ] 写任何日期/时间序列化（HTTP-date、Expires、JWT 时间戳、日志格式）时，必须先把 aware datetime 转成 UTC 或用 timestamp() 这类绝对时刻表示，禁止直接取 year/hour 等墙上时间字段拼字符串并硬编码 "GMT"/"Z" 后缀；禁止写测试去 pin 未做时区换算的输出。（HTTP-date 格式化时丢弃时区信息，把墙上时间当 GMT 发送） `R-python-gc6e2da`
- [ ] 写安全校验(尤其 origin/host/URL 比较)时，必须把解析失败(None/Err/异常)视为校验失败并显式拒绝，禁止用 unwrap_or/default/try-catch 吞掉后回退到默认值参与比较；禁止假设第三方解析器(如 http::uri::Authority)与目标规范(如 WHATWG URL/浏览器行为)同样严格，必须用属性测试与权威实现对拍。（Option/None 被当作默认值而不是无效输入：非法端口解析为默认端口导致 CSRF 校验被绕过） `R-go-g965984`
- [ ] 写安全控制（auth/attestation/sandbox/rate-limit）时必须让生产入口显式调用装配代码，并写一个走真实装配路径的 guard 测试断言配置能改变行为；禁止让安全机制以可选 builder/flag 形式存在而默认关闭且无运行时警告，禁止在文档中把未接线的安全设计描述为已交付能力——所有安全声明必须标注当前真实生效状态。（安全配置只存在但从不接线：模块写好、单测绿，运行时路径从未调用） `R-rust-g014ed7`
- [ ] 写认证失败、限流、封禁等需要被外部监控消费的失败响应时，必须真实返回 4xx/5xx 状态码，禁止用普通 3xx 重定向表达'失败'；同一逻辑的多个失败出口必须收敛到一个带状态码参数的辅助函数，禁止复制粘贴 header()+redirect() 三行组合。（登录失败重定向吞掉 HTTP 错误状态码，破坏 fail2ban 等依赖方） `R-univ-ge4fae9`
- [ ] 在集成第三方反爬虫/防机器人签名机制时，必须通过实验确定并基于本地认证上下文进行条件判断；禁止假设单一签名路径适用于所有请求状态。（对外部服务的反爬签名机制做了无依据的假设，硬编码签名策略） `R-rust-g8b044d`
- [ ] 对接带风控/指纹校验的第三方 API 时，禁止在开启 reqwest（或其他 HTTP 库）的自动压缩/解压特性的同时又手工插入 UA、Accept-Encoding 等指纹头；写 HTTP client builder 时必须审计该库会隐式注入哪些 header，并保证指纹头只有单一来源。（HTTP 客户端与手工 header 的指纹冲突：自动压缩/解压会额外注入 Accept-Encoding） `R-rust-g34e2c5`
- [ ] 写模拟浏览器请求的代码时，必须把 User-Agent、Cookie、Referer 等身份字段作为一个一致的指纹整体建模，凭据来自真实会话时禁止再用硬编码假指纹覆盖它们；禁止把会过期的指纹值（UA、版本号）硬编码为 static 常量。（Hardcoded User-Agent conflicts with cookie-jar session fingerprint） `R-rust-ga6b184`
- [ ] 写验证器时必须先用本地纯函数完成所有不依赖解析结果的声明检查（audience、时间窗、绑定关系），短路返回后才允许调用可能产生网络 I/O 或消耗资源的 resolver；禁止用攻击者可控的自报字段（kid、url、did）在验证通过前触发网络请求或副作用。（验证器在信任证明的声明前就解析了它点名的 key） `R-univ-g377a03`
- [ ] 解析协议 PDU 时，凡规范标记为 OPTIONAL 的字段必须显式用 Option 承载并定义缺失时的回退来源（通常是同一连接早前阶段已协商的数据），禁止对 Option 直接 ok_or/unwrap 抛错了事。实现自定义客户端协议时，必须对照参考实现（mstsc/官方客户端）确认每条消息的容错行为，禁止只按最常见服务器配置写 happy path。（协议解析器把可选字段当必有：许可证请求缺证书时直接报错而非回退到已协商的公钥） `R-rust-g964fb2`
- [ ] 写"同一启动/请求期限内的多个独立网络探测"时，必须用 try_join_all/join! 等并发原语组合，禁止在共享 deadline 的 async 块里逐个 await；为每个 deadline 计算 N×单次延迟的总和，不要只断言单次延迟。（串行鉴权探测吃掉整体启动期限：独立超时检查必须并行组合） `R-rust-g4fbb0b`
- [ ] 写安全约束（权限/配额/限制）时必须把它落到最终有权威做强制执行的层并持久化，禁止只在中间层校验后传给不认识该字段的下游；每新增一条旁路执行路径（队列、重试、子任务、自动续跑）时必须继承同样的约束；做 check-then-act 防护时禁止在检查与生效之间插入 await。（权限上限只在入口校验，未在被授权的执行端强制执行） `R-electron-g29fe2d`
- [ ] 写带 TTL 的内存缓存/限流表时，必须在 insert 之前做容量检查并在回收后仍超限时拒绝写入；禁止使用“先插入、超限后 retain 清理”的被动回收写法。（内存缓存“先插入后清理”导致容量上限失效、可被撑爆） `R-rust-g339e4d`
- [ ] 写'匹配 A 或 B'的正则时必须用括号分组 (A|B)，禁止把 | 写进 [] 字符类里；对安全/过滤类正则必须用正反样例做单测（应匹配和不应匹配各一组）。（字符类 [a|b] 被误用作交替：匹配单个字符且 | 无特殊含义） `R-univ-gcd2c5a`
- [ ] 当为具有可选认证的处理器（handler）编写 OpenAPI 生成的提取器时，切勿将裸的 `Option<AuthExtractor>` 传递给处理器；请使用具有显式 `OperationInput` 实现的专用包装类型，该实现会发出空（无认证）的安全需求。在信任任何生成的 OpenAPI 安全需求之前，请务必验证它。（Option<AuthState> 在 OpenAPI 生成中被标记为强制认证（aide/axum 泛型实现委托）） `R-rust-gb0b160`
- [ ] 写鉴权/IP 信任/凭证有效性等安全判定时必须收敛到唯一共享函数并在 doc 注释声明'唯一实现'契约，禁止在任何第二个调用点内联重写；当同一 SQL 谓词出现在多个 surface 时必须为'漂移即漏洞'的契约写跨 surface 守卫测试。（安全关键判定逻辑在多个调用面各写一份，副本悄悄丢失信任校验/关联条件） `R-rust-g65541e`
- [ ] 写鉴权/访问控制逻辑时，凭证（API key、token、secret）缺失或为空必须视为拒绝访问（fail closed）或启动时报错，禁止把'未配置'解释为'跳过校验'。写安全开关时禁止 `if not secret: allow` 或 `secret == '' → bypass` 这类把配置缺失降级为放行的分支。（鉴权中间件在凭证缺失时 fail-open：CRON_SECRET 未配置即放行） `R-univ-gad3b6e`
- [ ] 写路由级鉴权/签名校验时，必须用覆盖全部入口的单个 guard 加纯函数策略（默认拒绝、显式 allowlist），禁止把安全校验只挂在部分路由组上或依赖路由 merge/mount 位置来提供保护。代理转发请求时必须由代理端强制设置来源标记头并剥离客户端伪造副本。（安全校验依赖路由挂载位置，部分路由被合并到保护层外导致未鉴权可访问） `R-rust-g2c425a`
- [ ] 写任何序列化到协议格式（HTTP 头、cookie、CSV 等）的代码时，必须枚举并校验全部进入输出的字段，禁止只校验 name/value 类显眼字段；调用第三方序列化库时必须显式设置每一个有安全语义的字段，禁止让库默认值替你做决定。（Cookie/头部序列化只校验 name/value，漏掉 path/domain/expires 等次要字段导致属性注入） `R-python-gd81d9f`

## auth, gateway, security, storage, ui
- [ ] 写加密存储的 read-modify-write 功能时，必须在读端点做 redaction（密文换空值+加密标记）并在写端点把空值合并回已存密文；禁止在反序列化外部 JSON 时用 .ok()/unwrap_or_default() 吞掉形状不匹配——解密/反序列化失败必须打日志并显式跳过，禁止静默降级为空集合去发无认证请求。（加密 secret 的读写路径不对称：读取端点原样返回密文信封，写回后静默替换掉真实密钥） `R-react-g0fa810`

## auth, gateway, storage
- [ ] 设计列表过滤 API 时，允许模糊匹配的参数必须用 String 类型而不是强类型 ID/Uuid——类型选择即匹配语义承诺；写带手写 $N 占位符的 SQL 时，items 查询和 COUNT 查询的 WHERE 子句必须抽成共享片段或绑定同一参数列表，禁止复制两份独立维护；给已有 struct 增加字段时，必须用编译器搜索所有 struct-literal 构造点（含测试）而非全局 grep 旧字段名。（列表过滤参数被强类型 ID (UUID) 锁死成精确匹配，且新增过滤条件需手动同步 items/count 两条 SQL 与全部调用点） `R-rust-gb38e40`
- [ ] 写在循环、定时任务或每请求热路径上的错误处理时，必须考虑同一错误高频重复的可能：对持续性失败做限流/聚合日志（首次告警、重复降级、带计数恢复报告），禁止在每次迭代或每个请求里无条件打 warn/error。区分错误种类必须用错误码，禁止用可能逐次变化的错误文本。（高频循环中的失败日志必须限流，每次失败都 warn 会淹没问题） `R-rust-g50b8c7`
- [ ] 写在循环体、定时轮询或匿名可高频触发的处理器内的 warn!/log 调用，必须经带种类去重与限流的日志器（首次/种类变化/周期重提醒，其余降 debug），禁止每次失败裸 warn 一行；错误种类必须用错误码作键，禁止用错误文本；判定恢复必须要求失败消失超过静默间隔，禁止以单次成功立即清零。（持续重复的失败不得每次一行 warn，须经限流日志器按错误种类聚合） `R-rust-gb4d4d1`
- [ ] 写『数量受限的持久化资源』时，必须同时设计回收路径（TTL 或惰性清理），计数必须用『在用』口径而非『历史总量』；禁止只写 insert + count 而不处理流程中断遗留的行。（预写入计数的配额型资源缺少回收路径，废弃注册永久占满配额） `R-univ-g8c92c3`

## auth, gateway, storage, ui
- [ ] When building a field-stripping or field-mapping layer for a third-party API that supports a subset of a standard, use an allowlist of supported fields (not a blocklist of known-unsupported ones), and add a guard test that iterates all keyw…（详见 manifest.json）（Incomplete blocklist of unsupported JSON Schema fields when proxying to a third-party API） `R-rust-g6600ec`

## auth, gateway, testing
- [ ] 写对外 API（请求/响应结构、查询字段）时必须先逐字段对照契约文档或 OpenAPI/Postman 定义，禁止凭'更合理/更省空间'的直觉偏离契约；有契约测试集合时必须把它接入 CI 作为门禁，而不是手动跑一次。（API 按猜测实现而非按契约实现，直到对齐 Postman/契约测试才暴露） `R-rust-gd534c1`

## auth, gateway, ui
- [ ] 写错误处理/降级逻辑时，必须先区分'非法输入'与'合法但缺失'两类失败，非法输入必须在边界 fail-fast；禁止为了改善用户体验而吞掉校验异常并让原始输入继续流入下游解析。（处理外部/远程用户输入时未先校验合法性就继续走后续流程） `R-univ-g92e592`

## auth, i18n, security
- [ ] 写输入校验 allowlist 时必须先枚举真实威胁字符集和被校验数据的真实字符域（含 i18n/Unicode 用户名），再按字段分别定宽；禁止把'ASCII alphanumeric'当作通用安全白名单，也禁止只用实现同源的样本写测试。（安全 allowlist 用 ASCII 字符集校验输入，把合法的 Unicode 登录名/用户名整个拒之门外） `R-univ-g3c9b68`

## auth, im-channel, plugin-system
- [ ] 写 agent 工具的返回消息时，凡涉及等待用户/外部状态的场景，必须用祈使句显式命令模型终止本回合并说明何时恢复；禁止用被动描述性文案（"the user will see..."）隐含控制流。（工具结果用描述性消息让 LLM 自行推断控制流，导致模型在等待用户操作时继续调用工具） `R-univ-g16d950`

## auth, im-channel, plugin-system, security, storage, testing, ui
- [ ] 写『先清理旧节点/状态再插入新值』的逻辑时，清理必须放在最后一个 await 之后、与插入同步连续执行；禁止把清理放在 await 之前或依赖 async 函数开头的早退来保证唯一性。凡可能被并发触发的 DOM/状态更新，用『remove all matching, then insert』而不是『remove if exists』。（Remove-then-insert around an await lets concurrent async calls duplicate DOM elements） `R-dart-g6f1e45`

## auth, im-channel, security
- [ ] 写身份/信任判断时必须区分'密码学验证过的标识'与'客户端自报的标识'，禁止用 `??` 或 `unwrap_or` 把已验证字段为空时静默回退到自报字段；空/None 的已验证身份必须表示匿名并在所有信任决策（自动接受、配对、收藏匹配）中被显式拒绝。（Self-reported identity fields used as authenticated identity） `R-rust-g388b34`

## auth, im-channel, security, storage
- [ ] 写权限/准入逻辑时，必须把安全约束持久化到具体的工作单元（turn/请求/队列项）并在每个授权点用'当前值与约束取更严格者'判定，禁止依赖上游组件转发或读取会话级缓存快照；无法记录约束时必须 fail-closed（拒绝开始），禁止降级放行。（权限上限在 A 处计算却在 B 处按更宽松的存量值执行；归档检查读陈旧快照而非实时状态） `R-univ-gda4fdc`

## auth, im-channel, ui
- [ ] 写接收无线/网络广播的功能时，必须先查 OS 级配对或授权白名单再处理包，禁止把广播包自带的身份/名称字段当作可信显示来源。（BLE/无线广播信号必须先与 OS 配对/授权身份白名单比对再进入业务状态机） `R-rust-g780c19`

## auth, performance, security
- [ ] 写 token/API key/高熵凭证的哈希校验时，必须用 keyed fast hash（HMAC-SHA256/keyed BLAKE3）加常量时间比较，禁止复用密码 KDF（Argon2/bcrypt/scrypt）或任何 memory-hard 函数于每请求认证路径；认证/哈希等可能失败的请求路径函数禁止 expect/unwrap 或返回裸值，必须返回 Result。（API keys must use keyed fast hash, not password stretching algorithms） `R-rust-g0f652f`

## auth, plugin-system
- [ ] 写 Rust 声明宏时，宏体内所有路径必须通过 $crate 且逐段确认对应项在 lib.rs 中 pub 可见（确认 re-export 存在）；禁止在宏内引用'看起来应该存在'的模块路径，改完宏后必须用独立下游 crate 做编译测试。（宏内部路径引用了未再导出的模块，下游 crate 编译失败） `R-rust-ge6cffc`
- [ ] 处理外部系统（LDAP/API/文件）返回的结构化数据时，必须在入口处统一校验并过滤无效项，禁止让未验证数据流入递归、派生或聚合流程；对带 'count' 等元数据键的数组做数量判断时禁止用 count()，必须读元数据字段。（外部数据未在入口过滤，无效 DN 污染整个递归组解析链） `R-univ-g918d85`
- [ ] 写依赖外部系统当前状态的判断时，必须在判定点读取该系统的实时值，禁止把库对象暴露的缓存属性/快照当作真值，除非已验证其刷新条件在你的代码路径上成立；写多步 RPC 读取时，禁止跨调用持有可失效句柄（node id、索引），必须提供无句柄的降级读取路径。（Trust a live remote state's local snapshot copy for decisions instead of reading the source of truth at decision time） `R-univ-g18c9f9`
- [ ] 写依赖第三方/外部系统输入的代码时，必须在消费每个字段前校验其存在，禁止让 undefined/null 深入业务逻辑；写逆向或对接私有 API 的代码时，必须把密钥、版本号等契约常量集中到单点并注明验证日期，禁止散落在调用点。（逆向接口脚本硬编码服务端 API 契约，缺少依赖前置校验导致线上静默失败） `R-univ-gc460c3`

## auth, plugin-system, release
- [ ] 写 Windows Installer/WiX 自定义动作时，凡是调用需要管理员权限或修改系统的外部 exe，必须显式写 Execute='deferred' 且 Impersonate='no'，禁止依赖 immediate 默认值或只凭手动运行 exe 成功就认为安装可用；必须在干净虚拟机里完整跑一遍 msiexec 验证。（MSI 自定义动作用 Execute='immediate' 导致安装器在真实安装流程中执行失败） `R-univ-g5f351d`

## auth, plugin-system, security
- [ ] 写路径驱动的安全/授权检查时，必须先按目标工具的解析规则展开并归一化路径（展开 ~、拒绝或解析 ..、要求绝对锚定），且解析失败时 fail-closed；禁止把未展开的 ~ 或相对路径字面量直接 join 进 store 路径，禁止判断方与执行方各自独立推导同一配置根。（配置根目录未先归一化/展开就用来解析安全决策（如 trust 存储），导致错误的授权来源） `R-rust-g79abfa`
- [ ] 写"用户确认/批准/授权"类操作时，必须把用户确认时看到的完整快照（版本、来源、内容哈希）作为参数回传，并在服务端持锁后重新读取实际状态比对一致才落盘，不一致返回冲突；禁止只按 ID 对"当前状态"直接写入批准或生效记录。（审批批准只记了插件 ID，未绑定用户实际查看的版本/来源/内容摘要） `R-rust-g1c91d7`

## auth, plugin-system, storage
- [ ] 写遍历注册表/索引并对每条做 IO 加载的代码时，必须区分'记录缺失'（NotFound：跳过或记录警告）与'记录损坏'（解析/权限错误：向上传播），禁止对加载错误一律用 ? 直接透传或一律吞掉。真实错误不得被容错逻辑掩盖。（遍历注册表条目时把单条记录损坏当作整体失败） `R-rust-ga997ba`

## auth, release
- [ ] 写环境分支流程时，必须先做廉价探测（probe）再选择路径，禁止根据环境标签直接跳到降级/fallback 路径；校验步骤（checks）必须独立于鉴权/降级分支，任何路径都不得豁免。（环境捷径绕过前置校验：沙盒场景直接走 no-auth fallback 而跳过项目检查） `R-univ-gec148c`

## auth, release, security
- [ ] 写'加校验/加记录字段'类修复时，必须在同一 change 里把所有生产调用方改为实际传入新参数，并写一条端到端断言证明真实路径产出了新校验的结果；禁止把校验做成 opt-in flag 后不接线就宣布修复完成，禁止用 changelog 的'还没接'当遗留。（修复只加了校验能力和记录字段，但真正的生产调用路径没有接线，bug 原样存活） `R-univ-ged3d3f`
- [ ] 写审批/发布门禁类校验时，禁止把"查询不到记录"（NotFound）直接当作放行条件；必须先用独立于请求者权限的查询确认"该资源是否受此规则约束"，受约束但无完成记录就拒绝。禁止在校验器里吞掉任何查询失败或权限拒绝——fail-open 是安全漏洞。（校验门禁把 NotFound 当成"无规则"，取消或未发起的审批被当成放行理由） `R-univ-gac7299`
- [ ] 升级依赖时必须先用编译器/类型检查找出所有签名变化的调用点再逐个迁移，禁止只改版本号就宣布升级完成。（依赖大版本升级只改 Cargo.toml 版本号，漏掉构造函数签名从同步返回变为 Result 的所有调用点） `R-rust-g4c9306`

## auth, release, testing
- [ ] 写 pub re-export（prelude/lib.rs 公开 API）时必须让每个导出的 cfg feature 门与该类型的实现模块所需 feature 一致，并在新增公开类型的同时补 prelude 导出；禁止只在内部模块 use 而不进 prelude 就算'完成'，CI 必须至少用一个非默认 feature profile 编译下游示例代码。（Feature-gated public exports (prelude) drift: types gated under wrong feature or missing from re-exports） `R-python-g9e40e5`

## auth, security
- [ ] 依赖升级时，凡是替换被删除的 'strict/default-secure' API，必须逐字段显式重建原有安全语义，禁止改用名字相似的 'recommended' 类预设糊弄过去；升级 PR 必须列出行为的默认值变化，而不只是编译错误清单。（依赖升级时不得用 'recommended()' 预设顶替被移除的 strict 配置，默认安全语义会静默弱化） `R-rust-g051a66`
- [ ] 写签名/JWT/证书验证代码时，验证密钥必须来自参数或外部可信配置，禁止从被验证的数据内部读取密钥；写安全验证代码时必须加一条'攻击者重签并用自己密钥'的对抗性测试。（验证签名时信任被验证对象自带的公钥，等于没有验证） `R-univ-gecef89`
- [ ] 写自定义 DSL/配置中的操作符白名单时，必须以目标用户熟悉的通用符号集（SQL/主流编程语言）为基准逐项核对，并用表驱动+穷举测试覆盖；禁止自造非标准符号或依赖散落的 switch 分支漏项。（自定义 DSL 操作符集合与用户/文档约定不一致：自造 <> 却缺 = 与 !=） `R-univ-g7755a6`
- [ ] 写授权检查时必须让所有访问路径（包括自访问）走同一个集中式授权入口，禁止在调用点用『请求者 ID == 资源 ID』短路或跳过权限/租户校验；修『用户看不到自己数据』这类 bug 时优先扩展权限模型，禁止加身份相等旁路。（禁止用『请求者 ID == 资源 ID』短路授权检查） `R-rust-gdb03a1`
- [ ] 写 macro_rules! 宏体时必须对展开代码用到的每个 trait 显式 `use $crate::...`，禁止假设调用方环境已导入；宏内部转发调用其他宏时，禁止凭记忆写位置参数，必须照抄被调宏的签名逐位核对。（声明式宏内部转发调用时位置参数顺序写反且宏展开代码缺少 trait 导入） `R-rust-g0ee965`
- [ ] 写声明式宏（macro_rules!）的多个重载分支时，必须让所有分支委托/规约到唯一一个包含完整逻辑的规范分支，禁止在多个分支里各自内联复制核心逻辑。（宏的变体间逻辑复制漂移：permission_required 各分支行为不一致） `R-rust-g0d53e9`
- [ ] 写以'外部系统 ID'为键的查询时，必须带上完整复合唯一键（如 provider/driver + id），并把标识符归一化收口为单一函数供读写两端共用；禁止在多处内联处理同一标识符的 trim/大小写。（OAuth 身份查询漏掉 driver 维度导致跨驱动账户接管） `R-univ-ga2307b`
- [ ] 凡是处理用户手动输入/粘贴的密钥、token、API key，必须在客户端入口做 NFKC 归一化、不可见字符剥离和白名单字符集校验，禁止只调用 .trim() 就提交。写 e2e 登录测试时必须把'从编辑器复制粘贴'的污染（零宽字符、Unicode 形近字符、首尾空白）注入输入框，禁止用干净字符串自欺欺人。（凭证输入必须做不可见字符清洗与字符集校验，且冒烟测试要复现真实粘贴条件） `R-univ-g409452`
- [ ] 写日志/trace/回显输出时必须先判断数据是否敏感（密码、token、PII），禁止把用户输入或表单值原样拼进日志字符串；敏感值一律用长度或掩码占位。（调试/动作日志回显用户输入值，敏感字段（密码）明文进入 trace 与日志） `R-univ-g2b8f65`
- [ ] 写鉴权/令牌校验代码时，必须逐条对照协议 RFC 条目和参考实现（如 PyJWT）建立 differential test，禁止自创宽松规则（如把 null 当缺失、错误类型静默接受、数值按字面类型而非值比较、时间只用整数秒）。（自研 JWT 校验未逐条对齐 RFC 与参考实现：宽松类型处理让 null/错型/数值边界成为安全漏洞） `R-python-g74b427`
- [ ] 把授权/信任检查改成 fail-closed 时，必须同步走查并接通所有合法路径的证据生产与验证两侧，禁止只改判断逻辑而不改 builder 接线；并为『合法凭证 + 高级别策略』写一条端到端回归测试，禁止只依赖组件级单测。（安全门禁改成 fail-closed 后，忘记给合法调用方接上证据提供/验证的接线，功能静默全灭） `R-rust-g94c393`
- [ ] 写权限/策略规则匹配时必须给 deny 更高的优先级（deny 优先于任何 allow，与配置顺序无关），禁止用 first-match-wins 让安全结果依赖规则排列顺序；写危险命令的安全正则时必须枚举提权前缀（sudo）和所有 shell 上下文边界（`;`、`|`、`&`、`()`、换行），并用绕过用例做守卫测试。（权限/策略规则匹配按顺序返回首个命中，allow 顺序在前会吞掉更具体的 deny） `R-univ-ga4ae2d`
- [ ] 重构任何认证/授权流程时，必须先列出旧实现中的每一个安全前置校验（密码验证、权限检查、CSRF 等），逐项确认新实现仍有对应守卫，禁止只复刻成功路径。写敏感字段更新（密码/邮箱/2FA）时必须默认 no-op，仅在校验凭据通过后赋值。（重构认证流程时丢失旧密码校验，改密接口变为仅需新密码） `R-univ-g94f664`
- [ ] 写任何用于会话、令牌、CSRF、恢复码等安全上下文的随机 ID 时，必须使用密码学安全随机源（crypto.randomUUID、crypto/rand、secrets 模块等）；禁止使用 Math.random、自研 randomId/uid 工具函数或任何非 CSPRNG 来源。（自研随机 ID 生成器用于安全会话令牌，熵与 CSPRNG 无保证） `R-univ-ge32ea1`
- [ ] 写告警/通知逻辑时必须让『事件确认』到『通知发送』的路径不经过任何可选功能开关；禁止把 notify 调用嵌在被开关门控的处置分支内，通知文案必须与实际触发事件一致。（告警分支被配置开关门控，导致未启用封禁时频繁登录提醒静默不发） `R-univ-gf446ed`
- [ ] 写任何登出/注销/撤销凭证的代码时，必须先吊销该凭证的每一个服务端对应物（session、refresh token、API key），再清除客户端状态；禁止把登出实现为仅删除本地存储。新增会话签发能力时必须同时提供吊销端点并接入门户的登出路径。（Logout 只清客户端状态，服务端 session 未吊销） `R-react-g9d20de`
- [ ] 给 CLI 工具（git/curl/docker 等）注入凭据时必须使用非持久通道（环境变量、per-invocation 配置、header），禁止把凭据拼进会被工具持久化的 URL 或文件；包装外部命令的错误信息时必须先对可能出现的凭据做脱敏再返回给调用方。（GitHub token embedded in git remote URLs persists on disk and leaks in errors） `R-univ-ge0d982`
- [ ] 写向后兼容的安全凭证（密码哈希/token 格式）解析时，必须同时输出运维可见的弃用告警和文档化的迁移路径，且禁止把凭证材料本身写进日志；'verify-only 保持兼容'不能成为静默支持弱算法的理由。（Verify-only 弱密码哈希长期静默兼容，运营方无感知） `R-univ-gd407d2`
- [ ] 写向后兼容的认证/加密原语支持时，必须为每个被标记 deprecated 的弱格式在加载路径输出具名警告并附带迁移命令；禁止让兼容路径静默通过、禁止在日志或错误信息中输出哈希/令牌原文。（支持遗留弱口令哈希格式时必须默认静默可验证、并主动告警与给出迁移路径，禁止无提示地长期接受不安全格式） `R-rust-gb7e25e`
- [ ] 写兼容层支持已知弱格式（弱哈希/弱加密/弱协议）时，必须在加载或首次使用处输出弃用告警（含修复指引），禁止只保留功能而不留任何弃用信号；涉及凭据的日志禁止输出哈希/密钥原文。（保留弱密码哈希兼容时必须显式弃用告警并给出迁移路径） `R-rust-g0b785b`
- [ ] 写向后兼容旧凭据/旧格式（口令哈希、token、密钥）的代码时，必须同时加运行时弃用告警和文档化迁移路径；禁止静默继续接受已知弱格式且不告知操作者。告警里禁止输出凭据材料本身（哈希、token、密钥），只能输出用户名/标识符。（向后兼容弱口令哈希格式时，必须显式告警并给出迁移路径，而不是静默继续接受） `R-rust-g6e633c`
- [ ] 写多视角/多阶段的安全判定时必须先收集每个视角的完整裁决值并按强度（deny > ask > defer）优先短路，禁止用 any()/contains() 把不同强度的裁决折叠成单个布尔再统一返回。 deny 一旦在任何规范化视角命中，必须直接返回 deny，禁止降级为 passthrough/defer。（安全判定必须取多视角中的最强结果，不能合并成单一布尔） `R-rust-ge26375`
- [ ] 写检测/告警类过滤条件时，必须核对每个字面量值与规则语义（异常 vs 正常）的极性一致，并用一条已知阳性样本验证规则能命中；禁止只凭语法正确就认为规则有效——空结果不等于无风险。（安全检测规则把核心条件布尔值写反（suspicious=false vs true）） `R-univ-g547c2c`
- [ ] 写对外 API 响应时必须为业务数据附带其可信度元数据（verified/approved 等状态），或只输出已验证子集；禁止把内部未校验的数据当作可信数据直接序列化给外部客户端。（对外 API 返回未经验证的邮箱且不携带 verified 元数据） `R-univ-ga24975`
- [ ] 写凭证/授权对象的生命周期校验（过期、已用、已撤销）时，必须在所有能兑换或轮换它的入口（含 refresh/recovery 等旁路 grant）强制同一不变量，禁止只在主入口分支里检查。（OAuth 授权码状态校验只挂在主 grant 路径，被 refresh_token grant 旁路绕过） `R-univ-g25e9fc`
- [ ] 写有公共生命周期事件（登录、创建、删除等）的多分支认证/流程代码时，必须把每个事件的派发归属到唯一一层并在函数 docblock 中写明'调用方负责派发/本函数负责派发'；禁止在包装函数和被包装的多个实现分支里各自 dispatch 同一事件。（同一认证流程中多个代码路径各自触发同一事件，导致事件重复派发） `R-univ-gd3f3b4`
- [ ] 写会被截断或落库的序列化 payload 时，必须把不可丢失的定长关键字段放在最前并核对截断长度+列宽的总预算，禁止 append 到末尾；修改有多后端实现的方法时必须为每个后端补契约测试，禁止以现有套件全绿作为验证依据。（截断序列化元数据时未保护关键字段位置，且类型变更未经双后端测试验证） `R-univ-ge403d5`
- [ ] 写认证失败处理时，必须让所有认证方式（密码、token、API key、OAuth）经过同一个失败处理入口，禁止在某个验证分支里直接 return 401 而绕过节流/锁定/审计逻辑。（无效 Bearer token 未复用登录失败处理逻辑，绕过限流/防护） `R-univ-gfe8718`
- [ ] 写涉及密钥/token/凭据的代码时，必须从环境变量或密钥服务读取，禁止把任何真实 secret 硬编码进源码或提交；一旦发现 secret 已被推送，必须先 revoke/轮换密钥，禁止只删代码就当作已修复。（API 密钥硬编码进源码并提交到公开仓库，删除文件不等于密钥作废） `R-univ-g9e624f`
- [ ] 写任何按 ID 查询/返回敏感内容的函数时，必须把 viewer（或等价的当前用户上下文）作为参数并在返回前调用集中的授权检查；禁止只凭资源 ID 就返回数据、也禁止把权限判断内联散落在某个调用方里。（资源查询接口按 ID 直取数据，漏掉查看者身份导致越权读取） `R-univ-g5c0c5a`
- [ ] 写与 SET NX 这类'成功返回 OK、拒绝返回 nil'的存储命令交互的代码时，必须用 Option/可空类型接收返回值，禁止绑定为 bool；写凭证刷新流程时，禁止在刷新中重新执行只在首次登录才被服务端接受的注册/初始化副作用，且所有带副作用的 fetch 必须检查 res.ok 并在失败点显式抛错。（把 Redis SET NX 的 nil 拒绝结果绑定为 bool，且 token 刷新时轮换服务端拒绝覆盖的签名密钥） `R-rust-g4ce1f7`
- [ ] 写 OIDC/JWT audience 扩展信任时，必须在替换库内置 verifier 后显式补回标准规范要求的剩余校验（如 azp == client_id），并用独立纯函数封装；禁止让空配置路径产生任何与库默认行为不同的副作用，禁止假设库的 setter 是叠加语义而非替换语义。（OIDC 扩展信任 aud 时必须同步校验 azp，且空配置不得改变默认验证行为） `R-rust-g6cbe8e`

## auth, security, storage
- [ ] 修复涉及 secrets/凭据/敏感文件的 bug 时，必须同时检查该文件的默认位置是否在不可信代码（agent/插件/sandbox）的可达边界内；禁止只统一解析逻辑就把测试变绿当作完成。任何'把两处收敛为一个函数'的修复，必须问：收敛到的那个默认值本身安全吗？（统一了 secrets 路径解析，却仍留在 agent 可读的项目目录内——一致性修复掩盖了安全缺陷） `R-rust-g13c344`
- [ ] 写秘密/凭据存储时，默认路径必须落在不可信代理的沙箱可达范围之外，且必须注册拒绝清单做纵深防御，禁止仅依赖审批提示或可选加密。写共享状态文件时，必须先锁、重读再全量写，读/锁失败必须拒绝写入（fail-closed），禁止 warn 后继续覆盖。（秘密文件默认放在沙箱工作区内，靠提示而非硬边界保护） `R-rust-gbe18ff`
- [ ] 在编写创建/变更端点时，必须使默认（无标志）路径幂等，且在重复调用时不重生成秘密等副作用，并将破坏性行为放在显式标志之后（同时拒绝冲突标志）；禁止通过“资源是否存在”来推断调用者意图。（默认的幂等创建端点在重复调用时静默轮换了凭证密钥） `R-univ-g907735`
- [ ] 写带 {id} 路由参数的资源端点时，必须把 user_id/owner 约束放进模型查询或 policy，禁止在 action 里手写分支判断、更禁止依赖'记录挂在别的表上'间接鉴权；生成用户上传文件的访问链接时必须带 attachment 下载头（Content-Disposition/nosniff），禁止经公共盘直出可执行类型。（Route model binding silently skips ownership checks — every IDOR starts here） `R-univ-g924296`
- [ ] 写消费已存储/已签核数据（digest、签名、checkpoint）的代码时，必须在每个信任分支对参与决策的字段重算完整性校验（digest/签名），禁止把『digest 与历史记录匹配』当作字段本身未被篡改的证明；任何跳过验证的 fast-path 也必须至少绑定到重算后的摘要。（信任已存储的 entryDigest 而不重算摘要，使攻击者可在同一 digest 下改写核心字段） `R-univ-gb44beb`
- [ ] 写'生成/初始化密钥或凭据'的函数时，必须在任何写入前检查目标标识已存在并返回专用错误；禁止把存在性检查委托给其他关联文件（如 roster/config）来推断'目标为空'，禁止先写后校验。（密钥生成路径未检查已有身份，静默覆盖销毁唯一密钥） `R-rust-g97f396`
- [ ] 写外部资源（keychain/DB/queue）的 is_available 或健康检查时，必须执行一次真实只读 I/O 并把 '预期 miss' 当作可用，禁止把客户端构造函数的 Ok 当作可用性证据；定义错误枚举时必须按可恢复性区分 '存在但拒绝' 与 '不可达'，禁止合并为单一 Unavailable 变体。（用构造函数探测外部服务可用性会把 locked 误判为 missing） `R-rust-g1044b6`
- [ ] 写安全敏感能力的启用门控时，必须把全部削弱性前提收拢成单个具名谓词函数并为其写全组合真值表测试，禁止用单个布尔 if 内联在调用点；写入'学到即持久化'的凭据后必须在 rename 后对父目录 fsync；凡是能弹系统级 UI（Touch ID/授权面板）的功能，必须在入口检查应用活跃且窗口为 key window，否则拒绝。（安全能力只按单一开关门控，遗漏并行削弱前提（证书校验、窗口焦点、目录 fsync）） `R-rust-g8ddb0a`
- [ ] 写名为 ttl/duration/expires_in 的字段时必须存相对时长（目标时刻减去基准时刻），禁止把绝对时间戳直接赋给语义上是时长的字段；跨接口传递时间值时必须在字段名或类型上区分 Instant 与 Duration。（TTL 误存绝对过期时间戳而非相对剩余秒数） `R-rust-g7e928e`
- [ ] 写跨整数类型边界的转换（尤其加密/KDF/序列化参数）时必须用 try_from 显式失败处理，禁止用 as 做可能截断的强转；KDF 轮数、盐、密钥等持久化兼容性参数一经上线禁止随意改动取值方式。（pbkdf2 rounds 参数被隐式拓宽为 u32，超范围轮数被静默截断） `R-rust-g530a0f`
- [ ] 写'移动/删除实体'逻辑时必须同时识别并清理该实体在所有伴生存储（keyring、缓存、外部文件）中的派生数据，清理失败必须显式上报，禁止静默吞掉。写跨进程秘密传递时必须传引用+存储定位器并在使用点读取，禁止把明文秘密物化进中间结构体或临时文件。（资源生命周期变更时遗留派生数据：move 不清理源凭据、跨进程暂存文件持有明文秘密） `R-rust-g985496`
- [ ] 写会经过查询参数转换/中间件层的 populate/filter 时，必须先用该层的契约键（如 fields 而非 select），禁止把为直连 db 层写的查询对象直接复用到 transform 路径；任何时候中间件层会静默丢弃未知键，都要写断言最终生效参数的守卫测试。（查询参数转换层悄悄丢弃 populate 中的 select，导致关联用户全列加载（含密码哈希）） `R-univ-g0fd8b4`

## auth, security, storage, testing
- [ ] 写安全关键功能（加密、认证、密钥管理）时，必须为所有后端/降级开关做显式白名单校验并在启动最早期 fail-closed，禁止用未文档化的环境变量或 cfg!(test) 与生产共享同一降级分支来实现'方便测试'。（安全相关后端选择靠未文档化 env var 静默降级，且与 cfg!(test) 共用同一分支） `R-rust-g52425a`

## auth, security, testing
- [ ] 改依赖导致的 API 迁移时，必须保持每个安全/鉴权测试的断言仍打在原入口函数上；禁止为了让编译通过而把测试改指向新抽的 helper 或内部函数。（依赖升级迁移 auth API 时改写测试，使安全路径失去真实覆盖） `R-rust-g220612`

## auth, security, ui
- [ ] 写要嵌入结构化格式（QR、CSV、URI、shell 参数等）的内容生成器时，必须先列出目标格式的定界/保留字符并从字符集排除或做转义，禁止复用通用全字符集常量。（生成嵌入定界格式字符串的内容时，字符集混入格式保留字符） `R-rust-g20dca9`
- [ ] 写需要系统态数据（ARP、连接表、进程信息等）的代码时，必须优先调用平台框架提供的 API（即使要多写兼容分支），禁止直接读取 /proc、/sys 等权限受运行时策略控制的伪文件路径；调用这类 API 时必须兼容其返回格式的多个版本。（直接读取内核伪文件路径绕过 ACL，依赖会随守护进程版本失效） `R-univ-g75c4be`

## auth, storage
- [ ] 写列表/查询类 API 的每一层（resolver→service→repo→SQL）时，必须把调用方所有过滤参数逐层贯通并在测试中各传一次非空值断言结果被过滤；禁止在对象可见性/授权加载 SQL 中混入业务状态（status/enabled）条件——可见性只允许由软删除（deleted_at）门控，且必须与同类 loader 保持一致。（GraphQL 过滤参数逐层丢失与授权加载查询里混入状态门控） `R-rust-g158b81`
- [ ] 写返回 Result 的函数时，若尾表达式本身已是同签名的 Result，必须直接返回，禁止再包 Ok(expr?) 做无意义的展开重包；只在需要转换/合成新值时才用 Ok(...)。（Result 函数里多余的 Ok(expr?): 已有 Result 再包 Ok 加 ? 是冗余传播） `R-rust-g194592`
- [ ] 写动态目录/文件路径时，必须把外部输入（profile 名、账号名等）归一化为单一路径组件（去分隔符、加固定前缀），禁止把原始字符串直接 join 进路径或插入无语义的中间目录层级。（CEF 缓存目录混用 cefdata 中间层与未隔离的 profile 名，导致 Chromium profile 路径失效、登录态丢失） `R-rust-g595176`
- [ ] 写入任何被序列化为分隔符拼接字符串（CSV、逗号/冒号连接、编码的多值字段）的字段时，必须在服务端验证输入是否拒绝分隔符和超过存储的长度限制；禁止依赖客户端 maxLength 或空通用检查。（未校验写入以分隔符拼接的存储格式的用户输入） `R-univ-gfdfc04`
- [ ] 写'系统自动产生的内部记录'（对账、修正、日志、衍生数据）时必须以系统身份（sudo/service account）执行，禁止沿用当前用户的权限上下文；新增系统写入点时必须对照同流程已有写入点的权限处理方式保持一致。（系统级写入路径漏加 sudo/权限提升，非特权用户触发时炸 AccessError） `R-univ-gf41f87`

## auth, storage, ui
- [ ] 把文本输入改成受控类型（date/number/color 等）时，必须先确认该字段全部存量值都能被该类型无损表示，否则按值分派类型或保留原文透传；禁止让受控控件对无法显示的旧值静默回传空串。（switching text input to type="date" silently erases values that carry a time） `R-rust-gad7865`

## auth, testing
- [ ] 写多个分支汇入同一段共享组装代码时，必须保证各分支产出相同形状/语义的数据（或各分支自行算出最终结果），禁止让下游代码隐含某一分支的前缀/包装假设；实现协议的多模式支持时，必须为每种模式用规范官方示例向量写守卫测试，禁止只测常用路径。（多分支汇入共享哈希拼接时数据语义不一致：RFC 2069 路径 HA1 被双重拼接，无 qop 服务器摘要认证全部失败） `R-univ-gfbdb19`
- [ ] 写任何带容量/上限的组件（authenticator、连接池、缓冲区）时，必须让容量从外部配置显式派生并同步传给所有相关限制项，禁止在参数化场景使用带固定默认容量的 new()/默认构造。凡引入'默认值'的 API，必须在其上写一个超过默认值的边界测试。（Loadtest authenticator 硬编码开发默认容量，参与者数超过 64 时失败） `R-rust-g4dd368`

## auth, ui
- [ ] 写带 Auth 分支的路由时，必须先明确该路由本身是否公开，禁止在公开路由的未认证分支里默认 redirect 到 login；未认证分支的目标应路由语义独立决定，而不是复制受保护路由的处理。（Root route for guests redirected to login instead of rendering a welcome page） `R-univ-g987880`
- [ ] 写 logout/会话销毁逻辑时必须显式清除所有用户级状态（URL query、视图设置、过滤器、本地存储），禁止把当前页面作为 redirect 目标带过身份边界；除非能证明该回跳不泄漏上一用户上下文。（登出后清空 redirect 状态：会话切换时不得把上一用户的页面/过滤器带到新会话） `R-univ-gd6495d`
- [ ] 写局部 DOM 更新（fetch + swap）时必须让响应实际影响的区域决定更新范围，对跨卡片副作用（一次性密码、token、验证码）禁止默认只 swap 表单所在节点；只显示一次的内容必须显式标记并滚动到用户视野。（局部 DOM swap 丢弃其他卡片里的一次性密码横幅） `R-univ-g9006ab`
- [ ] 写重定向/回调 URL 时必须透传所有上下文参数（如 nextUrl/redirect/returnTo），禁止在新调用点直接引用裸端点常量；同一页面存在多个入口时，参数拼接必须收敛到单一工厂函数。（登录页按钮硬编码登录端点，未透传 nextUrl 导致深链接丢失） `R-univ-gaf38a0`

## backup
- [ ] 写基于 git 的自动同步/合并逻辑时，必须对每个引用的 ref 先验证目标路径存在（cat-file -e），禁止假设文件在被 checkout 的分支上一定存在；必须在同步循环开始前 git reset 清理残留 staged 状态，禁止假设上一次操作是干净完成的；修复'删除引发的问题'时必须枚举本地删/远端删/两边删所有组合并各写测试，禁止只修当前能复现的那一种。（修复删除文件同步失败时假设远端仍有该文件，导致回归（修复再修复）） `R-univ-gf6c6ea`

## backup, cli, concurrency, config, gateway, plugin-system, storage, testing
- [ ] 写诊断/doctor 类命令时，必须为每条检查结果显式标注严重级别（advisory/fatal），退出码只能从该级别聚合得出；禁止用'打印了警告'作为非零退出的依据，也禁止让渲染符号和退出码各自独立决定语义。（Doctor exit code contradicts documented advisory-vs-fatal contract for binary-path mismatch） `R-rust-g1c4f87`

## backup, cli, concurrency, performance, release, security, storage, testing
- [ ] 写'消息/响应在 fsync 前不能发出'这类门禁时，必须把豁免定义成对每类消息的完整穷举函数（附一句'该消息的读者依赖什么'的理由），禁止用'默认都等、个别角色特殊处理'的写法；改持久化/同步路径时必须同时在慢盘和真实多节点拓扑下测量，禁止只用内存文件系统或单节点基准验证性能修复。（Reply-without-flush correctness must be justified per message type, not per role: an optimization proven for the coordin） `R-python-g03a29c`

## backup, cli, config
- [ ] 实现 CLI 的全局前缀 flag（如 `prog --dry-run sub`）时，必须让每个有副作用的子命令通过同一个共享解析函数消费该 flag 的全部传递通道（argv 与环境变量），禁止在各子命令里手写只读自身 argv 的 boolean 判断；对布尔环境变量必须 fail-closed（只接受明确值，未知值报错）。（全局 CLI 前缀 flag 依赖环境变量传递，子命令必须读环境而非只看自身 argv） `R-univ-g181957`

## backup, cli, gateway, performance, storage
- [ ] When reconstructing a request body after rewriting (any path that yields multiple chunks), you must implement/choose a body type whose size_hint reports the exact remaining length so the client keeps Content-Length framing; never reach for…（详见 manifest.json）（Rewriting a body silently downgrades it to chunked/streamed transfer） `R-python-g54acc7`

## backup, cli, storage
- [ ] 在处理带有终端状态枚举的状态机时，禁止在每个查询点硬编码状态列表或状态到时间戳的映射；写共享常量/单个谓词构建器并从中派生每个查询，同时强制使用相同的谓词来实现预览（计数）和变更（删除），并确保基于状态的年龄过滤器使用 COALESCE 处理可空时间戳。（语义化的 "failed" 状态在各 SQL 谓词中被重复派生，而非使用单一共享定义） `R-rust-g1bf7e7`

## backup, cli, storage, ui
- [ ] 写跨平台能力检测时，必须为每个平台确认底层机制（如 Windows 控制台走 UTF-16、WT_SESSION 只在 Windows Terminal 出现），禁止把 Unix 专属信号（TERM/COLORTERM/LANG locale）的缺失当作'能力不存在'的结论。（Cross-platform capability detection inferred from Unix-only env vars produces false negatives on Windows） `R-rust-g5dbc6d`

## backup, concurrency
- [ ] 写错误分类/退避逻辑时必须区分「重试可修复」与「重试无意义」两类失败，禁止把永久性错误落进会触发共享资源惩罚的 catch-all 分支；新增错误类别时必须写守卫测试断言它不会落入既有兜底。（不可恢复错误落入 catch-all 分支，触发健康惩罚型退避） `R-rust-g28766d`

## backup, concurrency, config, plugin-system, release, storage, ui
- [ ] 写任何修改用户配置文件的 installer/脚本时，必须先做严格解析校验、解析失败就 exit 非零且一个字节都不写，禁止用默认空对象/空值兜底后继续写入；判定配置项是否属于自己必须用结构化路径匹配（词元路径以规范路径结尾），禁止用子串包含；路径和环境变量必须与应用读取时使用同一来源（同一 env var），禁止硬编码默认路径；生成备份必须用独占创建（noclobber / O_EXCL）避免覆盖旧备份。（Installer owns user config files: destructive write on parse failure, substring matching, ignored env overrides） `R-rust-g3cb4e2`

## backup, concurrency, gateway
- [ ] 写错误分类的 match 时，必须把'重试永远无效'的错误在 scoped（可退避）分支之前单独分类，且不得移动任何退避/窗口状态；禁止用 fall-through 兜底把未识别错误归入'对端不健康'，并对每种新分类加测试钉住'同类其他错误不被误吞'。（不可恢复的错误被归入目的地级退避，个别坏链拖慢对整个节点的追赶） `R-rust-g1f6436`
- [ ] 写初始化/恢复类带副作用的逻辑时，必须收敛到单一入口（single owner path），其他代码路径只允许读取状态或等待该入口完成；禁止在多个 handler 中内联复制同一套副作用初始化并各自加 timeout/flag 协调。（多个入口各自触发'确保就绪'逻辑，产生恢复/启动竞态） `R-univ-g6d2343`

## backup, concurrency, plugin-system, release, storage
- [ ] 写 parser/emitter/序列化器时必须按语法结构（body 是声明列表还是规则列表）分类节点，禁止用封闭的名称白名单枚举可变的语法类别；遍历容器节点时必须处理或透传未知类型的子节点，禁止静默丢弃未识别的 child，并默认让不认识的语法原样输出。（CSS emitter's enumerated allowlist for declaration-body at-rules silently drops newly specced at-rules (@view-transition） `R-rust-ge21b8b`

## backup, concurrency, release
- [ ] 写跨进程共享的状态标志（intent/lease/gate）时，必须枚举并封堵全部读写路径，禁止只修当前报错的那一个消费点；观察到共享资源状态变化时必须先区分成因并持久化带身份的证据，禁止用事后快照推断；等待外部系统确认时必须把超时判定为失败，禁止当作成功继续。（竞态修复只堵住已观察到的交错路径，未枚举所有「意图记录 vs 重启决策」路径，导致逐轮返工） `R-rust-g4b41e7`
- [ ] 写跨锁等待（sleep、权限弹窗、用户交互）时必须把锁内读到的所有权状态做成快照票据，取回锁后先比对票据再继续，禁止用等待前的旧状态读取做任何不可逆副作用；修复并发竞态时禁止只给单个失败分支打补丁，必须先陈述并实现统一不变量（如'每次放锁后重新验证 owner'）。（失败回滚等不可逆动作前未在锁内重新确认注册/所有权状态） `R-rust-g0359f2`
- [ ] 写错误恢复分支时必须先识别它和成功路径共享的不变量与收尾逻辑，提取成公共函数后调用，禁止把另一分支的代码块复制进 match arm；打状态机补丁时必须 grep 该错误/事件的所有产生点和消费点，逐一处理，禁止只修测试复现的那一条路径。（回滚在就绪前被外部 stop 打断：首修只补了一条错误路径，且把同一份 handoff 收尾逻辑复制内联，留下第二处不一致） `R-rust-g0f4b73`

## backup, concurrency, release, storage
- [ ] 写 shutdown/drain/重试循环时必须同时施加轮次上限和墙钟 deadline，并把'耗尽后仍剩积压'显式报告；禁止用'队列/任务为空'作为唯一退出条件，除非你已证明没有并发生产者会再写入。（关机排空循环必须有界，否则并发生产者持续重新入队时 flush 会挂死） `R-go-g997ffe`

## backup, concurrency, storage
- [ ] 在编写任何向磁盘持久化内存状态的函数时，遇到写入失败必须将实体加入重试队列，然后再传播错误；禁止让瞬态 IO 错误导致内存状态与持久化副本产生无法挽回的偏差。（持久化失败时未将写操作重新排队，导致内存状态悄然丢失） `R-rust-g7a9486`
- [ ] 写'本方 vs 对方'的冲突裁决时，必须从持久化元数据按记录 key 查出对端记录的真实归属 ID，禁止直接使用当前节点/进程自身的身份 ID 参与比较。写多节点同步测试时必须至少覆盖 3 个节点，禁止只用 2 节点拓扑（二节点下本方与插入方恒重合，会掩盖身份混淆）。（CRDT 并发比较应使用对端持久化的 site_id 而非本机当前 site_id） `R-rust-g5cb1bd`
- [ ] 写事件驱动的同步/复制逻辑时，必须用事件携带的路径定位并只处理受影响的条目，禁止在回调里做全目录双向扫描；写双向同步时必须先按路径前缀判定方向，禁止无方向判断地互相同步两个根目录。（双向同步在每次文件事件时全量扫描两个目录，导致回写风暴与互相覆盖） `R-rust-gdce00e`
- [ ] 写'移动文件但绝不能覆盖既有文件'的代码时，必须用 linkSync+unlink（或 rename 后立刻验证并完整回滚），禁止用 open(…,'wx') 预留 + renameSync 两步走；禁止认为 open 的独占性会延续到后续的 rename。（rename 之前的 O_EXCL 预留挡不住 rename 自身的覆盖：TOCTOU 窗口仍然会销毁外来文件） `R-univ-g8db04f`
- [ ] 写去抖自动保存/全量覆盖型持久化时，必须先检查是否存在未完成的应急 checkpoint 意图并让位，禁止无条件的按当前内存状态重写持久化文件。检测『异常关闭/崩溃』时禁止只用单一退出信号或退出码做判据，必须同时纳入环境证据（如进程刚收到 hangup/term 的时间窗口），并在信号处理函数中同步记录。（关机/挂断场景下异步去抖保存覆盖了应急 checkpoint，把会话持久化文件清空） `R-rust-gcb7766`
- [ ] 写依赖外部资源（挂载/网络/上游服务）的自启动配置时，必须同时提供故障后自愈机制（watchdog/timer + 显式 reset/restart），禁止假设 restart policy 或 systemd unit 会在依赖恢复后自动恢复。（unless-stopped 停机策略不会重启异常退出的容器，故障自愈脚本必须显式恢复） `R-univ-g8561bf`
- [ ] 写'获取资源/锁/租约'的代码时，必须保证任何一步失败后进程内状态与外部世界一致（失败即无痕），禁止在持久化副作用成功之前更新内存记账表；无法消除中间状态时必须显式回滚（remove_file/删目录/扣回计数）。（资源获取失败后内存状态残留：先记账后落盘，失败时不回滚） `R-go-gb52e79`
- [ ] 写共享资源缓存（fd、连接、句柄）时必须把"从缓存移除"与"关闭"分离，用引用计数（claim/retire）保证最后一个使用者才真正关闭；禁止在淘汰路径上直接 close 并丢弃其返回的 Result，禁止让检查点（commit/flush/drain）前的清理函数吞掉错误。（无引用计数的缓存资源直接关闭：并发使用者拿到已失效的 fd，且关闭失败被静默吞掉） `R-rust-g784d0e`
- [ ] 写'共享缓存的资源逐出/关闭'时必须引入引用计数或租约机制，在缓存锁内判定无在途借用后才真正释放，禁止在锁外无条件 close 一个可能仍被借用的句柄；资源释放函数必须返回并向上传播失败（Result），禁止用 drop() 或只返回计数的方式吞掉 close 的错误。（共享资源缓存的逐出与关闭未考虑在途使用者，且关闭失败被静默吞掉） `R-rust-g349b54`
- [ ] 写『从缓存/池中逐出资源』的代码时必须区分『移出缓存』和『无人使用』，用引用计数或 claim 对象确保最后一个使用者负责释放；禁止在清理函数里忽略释放结果（drop 错误、返回 ()/usize），凡是有后续阶段依赖清理完成（如快照、flush、checkpoint），必须让清理返回 Result 并把失败传播为阻断。（缓存持有文件描述符的关闭需引用计数与失败可感知，不能 fire-and-forget） `R-rust-g2f6126`
- [ ] 写涉及持久化的恢复/幂等逻辑时，必须让完成哨兵（tip、commit marker、done 标记）最后写入，禁止先写哨兵再写数据；使用批量写 API 前必须核实其原子性边界（是否跨 partition/连接拆分），禁止凭同名方法名假设全有或全无。（持久化正确性依赖写顺序与故障模型，缺省假设会被无声引入） `R-rust-g32bd35`
- [ ] 写跨进程唯一的名字/ID 时必须从 OS 熵源（RandomState、getrandom、uuid v4）取值，禁止用 pid、原子计数器、SystemTime 或对时钟失败 map_or(0) 兜底来拼唯一性。（进程唯一 nonce 不可依赖 pid/计数器/墙钟时间，应用 OS 熵源） `R-rust-gbf76fe`
- [ ] 写持久化/序列化函数时，必须让写入的数据源与目标文件/函数名语义一一对应，禁止在复制的函数体里只改文件名不改数据变量；涉及『暂停/恢复、断点续跑』的状态机必须有一条端到端守卫测试。（持久化续跑状态时写错数据源：remain.txt 被写入 success_list） `R-univ-g1d743a`
- [ ] 写事件缓冲/去抖/重排序层时，必须把每个被挂起的事件建模为'最终要么交付要么显式补偿（如合成缺失事件）'的承诺，禁止因未配对/未满足条件而静默丢弃或无限期阻塞同队列的后续事件。凡涉及路径、键或资源的'腾出-复用'，必须跟踪依赖链并保证交付顺序。（事件重排序/缓冲层丢弃被阻塞事件，破坏路径复用时的事件顺序与因果完整性） `R-rust-gbcc675`
- [ ] 写数据库备份/快照代码时，禁止用文件级拷贝（fs::copy / cp / read_to_string）复制处于 WAL 或其他 journal 模式的数据库；必须用数据库自带的一致性快照 API（SQLite backup API / pg_backup 等），并持久持有应用写锁覆盖整个导出窗口，且对副本做完整性校验、失败时不得报告成功或覆盖旧备份。（备份时 fs::copy 只拷贝 SQLite 主文件，WAL 中已提交数据静默丢失） `R-rust-g8c6e72`
- [ ] 写分布式/并发状态机的编排入口时，必须让"未分到任务"的分支也等待相关在途转换结算后再返回；禁止把 actions/work 列表为空当作系统已收敛的依据。（死亡处理竞争失败方直接返回，导致观察者看到半恢复状态） `R-rust-gc9fabe`
- [ ] 写清理/删除类操作时必须让返回值能区分『已确认完成』和『待重试』（如枚举 Outcome），状态戳（如 purged_at）禁止在副作用确认前置位；分页重试循环必须以成功计数为零作为停止条件，禁止只按取回行数前进；错误处理禁止用 `let _ =` 或 catch-后-Ok 吞掉后台清理失败。（Best-effort cleanup swallowed failures as success, causing reaper spin and orphaned objects） `R-rust-gd644be`
- [ ] 写队列/定时器/任何『认领资源→执行副作用→持久化结果』的持久化交付代码时，必须把认领与效果写入同一事务（或用 lease+幂等实现 at-least-once），并用故障注入测试模拟中间崩溃；禁止让每个 store 方法各自内部 commit 而不提供事务组合手段，禁止用『两个连续 commit』实现任何强于 at-most-once 的交付承诺。（Durable queue claim 与 effect 持久化分属两个事务，崩溃窗口静默丢失事件） `R-univ-g9c9eff`
- [ ] 写事件投影/checkpoint/游标逻辑时，必须按独立聚合或流分别维护进度，禁止用单个全局单调游标跨聚合推进，也禁止把序列号分配顺序当作提交顺序或可见性边界。（全局游标把分配序当提交序：事务乱序提交导致事件被永久跳过） `R-univ-g716fca`
- [ ] 写基于文件 mtime/元数据的'活跃/陈旧'判断时，必须只统计被监测主体写入的元数据，禁止把你自己的复制/应用/落盘操作会刷新的元数据计入信号（自写状态会永久重装门禁）。回放任何延迟/排队写入队列前，必须先与等待期间本地已发生的变化做冲突消解，禁止无条件覆盖本地新状态。（用目录自身 mtime 当活跃度信号：自己写入的状态会反过来喂自己的门禁） `R-rust-ge64724`
- [ ] 写依赖文件系统/网络事件推送通道的逻辑时，必须配一条独立的对账路径（定时全量扫描并与基线 diff），以磁盘/远端现状为唯一事实来源；禁止把事件流的缺省（无事件）当作'无变化'，禁止把事件序列的顺序折叠直接推导成删除。（将文件系统事件管道视为可靠：缺少周期性对账扫描导致 watcher 漏报时静默丢数据） `R-go-g7c2bc6`

## backup, concurrency, storage, ui
- [ ] 写自动保存/去抖写入时必须先检查'是否已有更新检查点且状态未变'（pending && !dirty 守卫），禁止让后台 saver 无条件覆盖刚写入的 checkpoint；判断进程异常退出时禁止只依赖 exit status/signals 单一证据，必须结合进程级外部信号（如 SIGHUP 时间戳）。（Debounced autosave must not overwrite a newer crash/shutdown checkpoint） `R-rust-g658d51`

## backup, config, gateway, security
- [ ] 在涉及长期运行进程的 TLS 设置、证书或协议版本时，必须核实该守护进程是否真正重新读取了它们（大多数仅在启动时读取一次 —— 需安排基于 mtime 对比进程年龄的重启收敛逻辑），并禁止仅通过回环测试来验证 TLS 数据路径。（TLS/证书热加载假设：守护进程只在启动时读取 TLS 配置和证书，且 TLS 1.3 后握手数据会截断只写不读的连接） `R-rust-g896e16`

## backup, config, im-channel
- [ ] 写'到期触发'的批处理/定时任务时，必须同时校验过期时长不超过业务容差窗口，禁止仅凭'due <= now'就补发或补执行。任何会积压重试的队列消费逻辑，恢复后必须能丢弃陈旧条目。（定时任务积压补发缺少陈旧度阈值，导致故障恢复后轰炸式发送过期通知） `R-univ-g2ecee3`

## backup, config, plugin-system
- [ ] 写卸载/还原逻辑时必须区分'工具独占的文件'（可整删）和'共享的用户配置'（只删自己写入的行/key，删除前用标记或值匹配确认归属）；禁止用可能跨会话残留的环境变量或一次性状态做运行环境检测，禁止把含用户自有设置的文件纳入整体备份-覆盖式恢复。（卸载/还原脚本误删或清空用户自有的共享配置文件，只能回滚工具自己写入的部分） `R-univ-gfac681`

## backup, config, plugin-system, release
- [ ] 写长驻进程（托盘/后台/服务）中的维护任务时，必须提供进程存活期内的时钟驱动触发（interval/timer/调度器），禁止只依赖启动时的一次性调用加节流戳；写'轻量检查'与'完整安装'两个入口时，必须让它们共享同一把互斥锁，禁止各自持独立锁并发改同一资源。（启动时执行一次的维护任务在长驻进程（托盘/后台常驻）中永不触发） `R-react-gc29ffe`

## backup, config, release
- [ ] 写跨组件匹配的标识符（键名、ABI/平台名、feature 名）时必须从一个共享常量或映射函数派生两侧值，禁止在发布端和消费端各自手写字面量。写聚合产物的构建/CI 步骤时必须显式声明依赖所有生产该产物的前置任务，禁止在并行发布完成前合并清单。（发布端与查询端的标识符各自手写、缺乏单一事实来源，且产物清单在全部发布完成前就被合并） `R-rust-ge68070`
- [ ] 写镜像版本/依赖版本时必须区分 desired（期望）与 observed（已验证运行）两类状态，未验证的候选禁止写成现状式表述或放入主配置。（把“期望的升级候选”与“实际运行的版本”混为一谈） `R-univ-g436641`
- [ ] 写 shell 脚本文件时必须直接产出未经转义的最终内容，禁止把脚本嵌进 heredoc/字符串模板再转义；写入后必须跑 shellcheck（或 bash -n）并确保 exec 位，禁止只靠 CI 里不执行部署脚本的测试放行。（生成式写入/嵌套 heredoc 导致 shell 脚本 shebang 与 ! 被反斜杠转义，脚本在部署时才失效） `R-univ-g8bc3a4`

## backup, config, release, storage
- [ ] 写 docker-compose/K8s 清单时，凡是挂载持久 volume 的有状态服务必须写死精确版本 tag（如 v4.20.7），禁止使用 `:latest`/`:stable` 等可变 tag；若必须浮动，禁止不做版本与数据格式兼容性说明。（有状态服务的 Docker 镜像不能浮动在 :latest 这类可变 tag 上） `R-univ-g875f11`
- [ ] 写升级/刷新/重装指令时必须显式确认其副作用不会删除用户数据；禁止把 'uninstall + install' 类破坏性命令当作常规升级路径写进文档或 CLI 帮助；用户状态文件必须放在卸载/重装不可触及的目录，且写入前先快照旧值。（升级/重装路径破坏用户数据：文档曾推荐 uninstall+install 作为标准升级配方） `R-univ-gfcfbd6`

## backup, config, security
- [ ] 写'替换既有凭证/密钥/slot'类代码时，必须让破坏性删除与建立新凭证合并为失败即保留旧状态的单一操作（或先建新、验证成功后再删旧），禁止先删后建；凡是授权校验与实际变更之间存在任何阻塞点（用户输入、网络、长等待），必须在阻塞点之后重新做完整校验并只用最终校验结果生成变更命令；长时特权任务必须与父 UI 进程生命周期解耦并串行化（拒绝并发而非排队）。（Destructive step executed before the replace succeeds, and validation stale across an unbounded user-input wait） `R-univ-gc5e91c`

## backup, config, storage
- [ ] 写容器/框架封装配置时，必须先确认下游 entrypoint 或 wrapper 会追加哪些 flag、追加顺序和覆盖语义，只用官方暴露的覆盖变量，禁止把同一 flag 同时写进通用 args 和依赖默认值的路径；凡是数据落盘路径，必须有部署后 `CONFIG GET`（或等价运行时读取）断言和重启存活测试。（配置参数被入口脚本静默覆盖：声明式 args 与 entrypoint 追加 flag 冲突时后者获胜，持久化数据写入临时路径） `R-univ-g96c675`
- [ ] 写崩溃恢复/遗留状态检查时，必须把「存在但损坏」建模为独立的枚举状态并与正常态走同一条安全恢复路径，禁止用 Result<Option> 二值 API 把 parse 失败挤进 Err 分支；写快照/状态文件时必须用 temp 文件 + 原子 rename，禁止直接 fs::write 到目标路径。（崩溃恢复检查把「文件损坏」当作 Err 返回，导致安全恢复路径被静默跳过） `R-rust-g9309d6`
- [ ] 写“备份/回滚”逻辑时必须先回答‘恢复场景要读回什么’，备份内容必须来自旧的主文件复制，禁止把新 payload 先写入备份文件再 rename；当本次会话的内存状态来自默认值/加载失败回退时，禁止执行会覆盖备份的保存路径，需用显式守卫标志拦截。（备份文件写的是新数据而非旧数据，失败回退路径会用默认值覆盖最后的好备份） `R-univ-g1bc16a`
- [ ] 写'写临时文件再 rename 替换'的持久化代码时，必须在 rename 前 fflush + fsync（各语言的 Sync/sync_all/os.fsync），并检查写入返回了完整字节数；禁止把 rename 的原子性当作数据已落盘的保证。写损坏恢复逻辑时，禁止只用 file_exists/existence 判断健康，必须加 size/content 校验；备份必须在确认源文件有效后才允许覆盖。（配置文件原子保存缺少 fsync：rename 原子但非持久，崩溃后留下 0 字节文件） `R-univ-g7f8964`
- [ ] 写任何'写临时文件再 rename 替换'的持久化代码时，必须在 rename 前 fwrite 校验全量字节数并调用 fflush+fsync（或语言等价的 sync_all）；禁止无条件覆盖备份文件——覆盖前必须校验被备份源（如非空、可解析）是健康的。（配置写入需 crash-safe：fflush+fsync 后再原子 rename，且备份仅在当前文件非空时覆盖） `R-univ-gbb9e33`
- [ ] 写解析外部系统配置/DSL 字符串的代码时，必须以对方文档声明文法为准实现（引号、转义、通配符位置、比较的大小写语义），禁止用 trim/split 启发式替代文法解析；对'某值只可能独占列表'这类位置假设，必须先查文档或写反例测试，禁止凭直觉写 `len()==1 && x` 型守卫。（手写的同步备库名单解析器与 PostgreSQL 实际语法不一致，导致 quorum 判定错误） `R-rust-g1408ce`
- [ ] 用 temp-file + rename 实现'原子写'时，必须把目标文件已有的 mode、owner/group 和 ACL/DACL 视为文件状态的一部分并在 rename 前还原到临时文件上；禁止只搬运内容就替换文件，禁止 chmod 失败时放宽权限兜底。（原子重命名替换文件时未保留原文件的权限模式与 ACL） `R-rust-gb03b76`
- [ ] 写 Dockerfile 时，凡是要在容器内预置默认数据文件的路径，必须假设它可能被 volume 挂载遮蔽：把默认副本放到独立路径并在启动脚本做空卷回填，禁止直接依赖挂载点路径下的镜像层文件。（Docker 镜像内默认数据未与卷挂载打通，导致挂载后关键数据文件缺失） `R-univ-gd4a7b9`
- [ ] 写同步/备份/清理逻辑时，凡是删除含用户历史或状态的数据（如 .git、缓存外的持久目录），必须先 rename 到备份路径并延迟真删，禁止基于'对方清单里没有'这一单一启发式直接 remove_dir_all/delete recursively。（同步工具单向删除本地 .git/ 目录，凭远端快照推断用户意图） `R-rust-g20deb0`

## backup, config, testing
- [ ] 写涉及外部资源（region、endpoint、版本、路径）的脚本时，必须在消费入口做配置一致性预检并 fail-fast，禁止静默 fallback 或在文件名/标签上报告与实际不符的值；所有影响结果的输入必须编码进输出文件名；多文件中重复的默认值必须在每处注释里点名'必须与 X 同步'。（同一资源的区域/版本等隐式默认值分散在多个文件且无一致性预检，脚本静默 fallback 后结果文件名与实际不符） `R-univ-g0a6bfa`
- [ ] 在生成可编辑/可合并的清单或基线文件时，仅存储源数据；禁止持久化任何派生字段（总数、长度、校验和），这些字段在文本合并时可能会失效——在读取时派生它们，并在需要时在读取时进行验证。（不要在机器可合并的 JSON 基线文件中存储派生总数） `R-univ-g5be046`

## backup, gateway
- [ ] 写针对外部 REST API 的请求代码时必须逐项核对该平台 API 合同中的必填请求头（如 GitHub 的 User-Agent），禁止假设底层 HTTP client 会自动补全；必须用守卫测试断言请求头集合完整。（GitHub API 请求缺少 User-Agent 导致 403） `R-rust-gc10988`

## backup, gateway, im-channel
- [ ] 写多节点/多副本 fan-out 逻辑时必须并发竞速（或带 hedge delay）而不是 for 循环串行 await，禁止让单个慢节点阻塞整体；在聚合结果的收口处禁止伪造底层节点错误（如 NotFound），必须定义并返回描述聚合结果的专用错误类型，per-node 原因只进日志。（逐个串行询问 validator 且失败后伪造错误，掩盖真实原因并阻塞于慢节点） `R-rust-g74dd69`
- [ ] 写重连/重试逻辑时必须先给失败分类（端点拒绝类→换端点或熔断，瞬时故障类→指数退避），禁止把所有异常塞进同一条退避路径；退避计数必须在一次稳定成功的会话后重置，禁止让它跨进程生命周期只增不减。（连接重试逻辑把'应用层拒绝'当作'网络故障'处理，导致退避撞同一台服务器） `R-univ-g2d3a73`

## backup, gateway, im-channel, storage
- [ ] 写带质量阈值或前置条件的流程时，必须由流程编排方用代码独立测量产物后再放行不可逆操作，禁止让产出该产物的同一个 agent 通过自我声明的 'validated' 来决定是否继续。（Self-validation by the same agent that failed: no independent enforcement of a quality floor） `R-rust-gcf762f`

## backup, gateway, release
- [ ] 写完整性/一致性验证时，期望集必须从独立于被校验对象的权威来源（本地 staging、schema、manifest）推导，禁止从被校验对象自身（远端响应、副本、缓存）推导期望值。校验签名/清单前先核对 staged 与远端的双向集合差。（验证器信任远端草稿而非本地 staging 目录，部分上传被当作完整资产集） `R-univ-g5626ec`
- [ ] 在实现更新或发布流水线时，必须将版本发现（真源）与下载宿主（镜像/CDN）分离，并明确声明对每个生成所需资产作业的流水线依赖；禁止将镜像或代理 API 的列表端点作为真源，也禁止让发布消耗流水线在没有 `needs` 的情况下并行生成的资产。（镜像站点既是发布发现源又是下载源，且流水线作业间缺乏依赖排序） `R-rust-g15c567`
- [ ] 写恢复/补偿逻辑时，凡是读到的跨进程事实（注册、lease、txn 状态）必须在第一个可失败检查之前持久化；禁止把 persist 放在 `if check()?` 这类可能提前 return 的 guard 体内。每新增一个提前返回路径，必须验证后续恢复方在该状态下不会重新执行被用户拒绝的动作。（Recovery intent must be journaled before any fallible check that can abort the path） `R-rust-gf59629`

## backup, gateway, storage
- [ ] 写任何 HTTP 客户端代码时必须同时检查传输层错误和 HTTP 状态码（仅接受 2xx），禁止只用 SDK/库的传输结果（如 CURLE_OK、err == nil）当作业务成功；网络响应体在验证合法性前禁止直接写入最终存储位置。（libcurl 返回 CURLE_OK 不等于业务成功：忽略 HTTP 状态码导致错误页被当成功数据落盘） `R-cpp-gb2107d`

## backup, i18n
- [ ] 写块内局部变量时必须保证不与外层参数/变量同名（尤其编码转换临时对象）；禁止新建变量重用外层已有名字，项目必须开启 shadowing 警告。（内层变量遮蔽同名外层参数导致转换结果被误用） `R-cpp-g5523b9`

## backup, im-channel, release
- [ ] 写部署/自动化脚本时，凡是'失败即意味着功能不工作'的命令必须 fail closed（不加 `|| true`、不用 `||` 做静默降级），并在最后断言期望的最终状态；禁止把关键验证命令的输出仅打印给人看。为定时/后台任务写代码时，必须同时部署一个独立于该任务本身的输出新鲜度检查（exit code 明确区分 missing/stale/ok）。（部署脚本吞掉关键命令的失败，静默导致调度任务未激活） `R-univ-g4f7291`

## backup, im-channel, storage
- [ ] 写带持久化的共享状态时，必须先构造新对象、落盘成功后才替换指针（copy-on-write + atomic publish），禁止先就地 mutate 共享对象再用 try/catch 手工回滚；长生命周期处理器禁止缓存 state 引用，每次读取须重新 get。（持久化失败时共享可变状态已被就地修改并发布，回滚不可靠） `R-univ-g9ef43f`
- [ ] 写任何 GC/压缩/清理逻辑时，必须先把所有引用（re/ref/parent）解析到传递闭包的根再计算存活集合，禁止按单跳直接引用逐行判断；保留规则每增加一项，必须同步定义其显式解除条件（final reply/close），防止数据被永久保留或被过早删除。（GC/compaction 判定保留时只看直接引用，遗漏间接引用链） `R-univ-gf442f7`
- [ ] 写双向同步/远端采纳逻辑时，必须盘点本地表中所有"服务器不知道"的字段和关联行，并在每次按远端数据重写本地行时显式处理它们；禁止假设远端元数据可以无条件覆盖本地行。（同步时盲目采纳远端元数据，覆盖本地特有的归属状态） `R-rust-g5573a6`
- [ ] 写回滚/undo 功能时，禁止对 append-only 日志、事件流或 CRDT 存储做物理截断或删除历史条目；必须实现为追加逆操作（墓碑/补偿 delta）。写此类破坏性操作的测试时，必须包含'操作后再与副本同步并验证收敛'的用例，只验本地 verify 不算覆盖。（把回滚实现为物理截断 append-only 日志：破坏 CRDT 收敛且非崩溃安全） `R-rust-g021308`
- [ ] 写跨文件/多步骤持久化操作时必须先持久化恢复所需的全部状态（write-ahead 意图记录）再执行目标写入，目标成功后才清理源记录；禁止先删除或移出源数据再补写副本。（跨文件多步持久化缺少先落地恢复信息的 write-ahead 意图记录） `R-univ-gda8db6`
- [ ] 写同步/复制/备份状态机时必须把“初始同步是否完成、对每个 peer 是否已同步”作为持久化一等状态显式落盘，禁止从“数据是否存在”或 watermark 之类的副作用隐式推断角色。区分缺失值语义时必须显式声明“零值/缺行”与“从未发生”是两种状态，并把缺省分支设计为不会覆盖已有数据的安全一侧。处理 dial 和 accept 两种方向的连接时必须注册对称的协议 handler，禁止只给其中一侧配流处理。（同步方向与进度不能从“数据是否存在”隐式推断，必须用持久化状态标记显式记录） `R-rust-g1248b6`

## backup, im-channel, testing
- [ ] 写跨 PowerShell 版本(CrossPlatform)字节读写代码时必须按 `$PSVersionTable.PSEdition` 分支：Core 用 `-AsByteStream`，Desktop 用 `-Encoding Byte`，禁止对已移除参数写死单一版本。写测试套件时禁止用平台检测直接静默 `return` 跳过核心场景；条件性跳过必须留下可在支持平台上真实执行的路径，且前置资源创建失败应 `throw` 而非吞错跳过。（PowerShell Core 中 `-Encoding Byte` 已移除，跨版本脚本必须按 PSEdition 分支使用 `-AsByteStream`） `R-univ-gd128fc`

## backup, performance, storage
- [ ] 写涉及时间序列/流合并的代码时，必须先定义'重复键时谁赢'的全局语义，并抽成单一共享函数供所有写入、合并、查询路径调用；禁止在各路径内联 `sort_unstable` 或用 `>` 做相等键的 tie-break，禁止把去重留给某个调用方'顺带'处理。（重复时间戳的合并语义在多条路径间不一致（first-write-wins vs last-write-wins）） `R-rust-gec984c`

## backup, plugin-system
- [ ] 写多步管线（hook、CI job、请求处理器）时必须先判断各步骤是否有数据依赖：无依赖的步骤禁止用 `?` 串联失败传播，必须逐个 `if let Err → log` 隔离。写有外层时限的进程时，内部任何锁/IO 等待的超时必须显式设为外层预算的严格子集，禁止直接复用默认/全局超时。（Hook pipeline 用 fail-fast 串联独立子任务，一步失败全链报废） `R-univ-gec15aa`

## backup, plugin-system, storage
- [ ] 写'创建持久化副本/缓存/快照'的代码时，必须在同一 PR 里为对应的删除路径补清理逻辑并加守卫测试；禁止让删除流程只枚举硬编码的资源清单而不审计磁盘上的派生产物。（删除实体时未级联清理其派生的本地数据副本） `R-rust-g0d8a10`
- [ ] 写导出/序列化格式时必须保证所有用户数据字段可 round trip——格式原生不支持的元数据要找注释、sidecar 等旁路承载，禁止静默丢弃；禁止把'字段变 None/默认值'写进测试当预期。修改任一端的解析/生成逻辑时必须两端同步改并跑对称测试。（导出格式缺字段导致数据在 round trip 中静默丢失） `R-rust-g91a5f2`
- [ ] 写任何"检查后删除/覆盖"逻辑时必须先确认底层 API 支持条件操作或有版本化兜底，二者缺一就禁止执行破坏性操作，改为拒绝并说明如何启用保护。检查与行动之间存在窗口时，必须在行动前最后一刻重验，并保证失败路径不丢任何一方数据。（不可条件删除的存储上做 copy-then-delete 会静默丢掉并发写入的新版本） `R-rust-g0b82e2`

## backup, release
- [ ] 写同步、备份、发布类 workflow 时必须使用 workflow_dispatch/repository_dispatch 等显式触发器，禁止挂在 push 或高频 schedule 上自动执行；生成 CI 配置时必须先确认任务性质再填 `on:` 块。（定时/自动同步 workflow 不该挂在 push 等高频事件上自动触发） `R-univ-g5f0190`
- [ ] 写会挂起、接管或退出当前进程的外部调用（自更新安装、reboot、exec 进程替换）时，必须加超时并把超时归类为'状态未知'而非失败，禁止在 await 之后放置成功才需要执行的清理/重启逻辑，禁止对状态未知的操作自动重试。（关键副作用操作（自更新安装）缺少超时与状态归属：挂起即永久卡死、成功也走不到收尾、超时被误当失败重试） `R-react-gd81044`
- [ ] 写 CI 发布/镜像流水线时必须给产物消费 job 显式 needs 依赖生产 job，并在上传前断言产物存在、检查远端是否已有 asset 以保证幂等；禁止把元数据列表 API 和产物下载绑死到同一宿主而不考虑各自的配额模型。（镜像环境下的发布流水线：列表接口与下载接口选型未按配额/职责拆分，CI job 依赖缺失） `R-univ-g72fa96`
- [ ] 写发布产物校验和时必须封装为单一的确定性辅助函数（固定编码/大小写/流式读取），禁止在多个调用点内联依赖版本敏感的 cmdlet 且各自做格式转换；关键摘要输出必须用独立实现做交叉验证测试。（Windows 发布流水线用 Get-FileHash 生成校验和，换成交叉环境一致的可移植 SHA-256 辅助脚本） `R-univ-g6dded6`
- [ ] 写可复现构建/发布脚本时，所有进入产物的随机标识符（buildId、nonce、时间戳）必须收敛到一个支持环境变量钉住的 resolve 函数，并在冻结→重构建→比对的链路上传递该值；禁止在校验产物一致性的构建路径中直接调用 randomUUID()/Date.now() 等非确定性源且不留注入入口。（发布前最终重构建必须复用冻结产物中的构建指纹，否则校验必然失败） `R-univ-g48fe9f`
- [ ] 写备份、导出、日志等不可再生文件的落盘路径时，必须在文件名中混入进程级唯一随机 ID（mktemp 后缀/UUID），禁止只用时间戳或计数器作为唯一性来源；覆盖已有文件前必须显式检查或加 `noclobber` 类守卫。（备份归档仅用秒级时间戳命名，同秒并发/连跑会静默互相覆盖） `R-univ-g02c364`

## backup, release, security
- [ ] 写 checksum/lockfile/manifest 等完整性文件时必须由真实产物计算生成并附自校验步骤，禁止手写或粘贴占位符（PASTE_*/TODO/CHANGE_ME）提交；生成完整性文件的代码必须在生成后立即回读校验。（占位符哈希未替换：PASTE_SHA256_HERE 直接进入完整性锁定文件） `R-univ-g900bdc`
- [ ] 写哈希/锁文件/commit SHA 这类"安全常量"时必须从可信源实际获取再粘贴，禁止凭记忆或凭空编造；不确定 SHA 是否正确时禁止 pin 裸 SHA，宁可浮动 tag 也不要写错的 SHA。（手写 SHA256/commit-pinned Action 未验证就提交，错 hash 反而锁死供应链） `R-univ-g8cb606`

## backup, release, storage
- [ ] 写跨工件（宿主/镜像、客户端/服务端、调用方/被调方）的副作用流程时，必须先用同一标准校验双方输入一致，再执行后断言最终状态满足期望，禁止只依赖执行器自身的 exit code 判定成功。（升级/迁移流程的副作用执行器与状态读取器来自不同工件，成功仅证明副作用执行器视角） `R-univ-g217cf4`
- [ ] 写数据库 schema/迁移就绪探测时必须让所有检查走同一条语句快照直接查询系统目录（pg_class/pg_proc 等），禁止用 to_regclass/to_regprocedure/pg_get_function_result 这类依赖会话缓存的名字解析做跨连接一致性判断。写 catalog 查询判断函数返回形状时必须用 proargmodes 过滤 OUT/INOUT/TABLE，禁止拿 proargnames（含输入参数名）当结果列。（用 to_regclass/pg_get_function_result 等名字查找做就绪探测会读到过期 catalog 缓存） `R-univ-gf96adf`
- [ ] 写派生文件名/sidecar 文件匹配逻辑时必须从源文件名（source_name）派生 stem，禁止在生成方和校验方各自硬编码文件名字符串；凡是同时出现'生成某文件名'和'匹配/清理同名文件'的代码，先确认两者引用同一个命名源头。（读取 sidecar/派生文件时硬编码文件名前缀，未从真实数据源文件名派生） `R-univ-gabb17f`
- [ ] 写“创建资源后还需多步配置”的代码时，必须在 catch 中把已创建的资源句柄挂到错误对象上（或先清理再 rethrow），禁止裸 rethrow 丢失句柄；对依赖“重命名腾位”的替换流程，必须先检查旧资源是否已残留上次失败的标记，禁止无条件再次重命名。（多步创建流程中途失败时丢失已创建资源句柄，孤儿对象占用规范名） `R-univ-g9e838f`
- [ ] 使用 bundled/vendored 特性引入依赖时，必须把它当作不随系统更新的内嵌第三方代码，主动跟踪并定期升级其上游版本；禁止以'API 变更麻烦'为由停留在带已知数据正确性 bug 的旧版本，应改为在项目内做薄适配层吸收上游 API 变化。（bundled/vendored 依赖不会随系统获得修复，必须主动跟进上游版本） `R-rust-g41442c`
- [ ] 写持久化顺序键（版本号、序号、迁移时间戳、事件序列号）时必须基于已存储的最大值单调递增（max(now, stored_max + 1)），禁止直接写入 Date.now()/new Date() 等非单调墙钟；读取此类键时必须校验可解析并对非法值显式报错，禁止静默任意排序。（墙钟时间戳被当作排序键，时钟回拨永久破坏迁移序列） `R-univ-g9e4a21`
- [ ] 在编写任何修改持久化用户数据的代码时，必须将审计/日志写入视为变更的前置条件（在提交变更前使用 await 等待其成功），严禁将其放入 `.catch(console.error)` 中来降级处理；每当引入此类不变量时，需添加一个守卫测试，故意破坏日志目标并断言未发生变更。（数据变更型迁移在审计日志写入失败时仍继续执行（吞掉的 .catch 掩盖了审计链断裂）） `R-univ-gfc9f33`
- [ ] 写依赖宿主/内核环境前提的更新或部署逻辑时，必须在入口处显式读取该前提并 fail-closed（读不到或解析出意外值一律报错），禁止静默缺省为'安全'值或用宽松 truthy 解析布尔内核参数。（对环境前提（内核/挂载参数）做布尔假设而不显式读取并 fail-closed） `R-go-ge88d55`

## backup, release, testing
- [ ] 写 CI 脚本/网络拉取类步骤时，必须先把已有防御性逻辑抽成可复用 helper 再写第二个使用者；禁止在某一个 caller 里内联实现重试/回退逻辑而让其他 caller 裸调用外部依赖（registry、包管理器、API）。当同类调用点已存在时，新增调用点前必须枚举全部调用点并统一走同一 helper。（CI 中对 registry 瞬态故障的防御只加固了一个入口，其余裸奔） `R-univ-ga782f0`
- [ ] 写任何 cron/定时任务时必须满足三点：失败路径主动发通知、每次退出（含崩溃前 finally）写心跳戳、由另一个任务上报心跳戳的年龄。禁止把'没有产出物'当作唯一的成功或失败信号。（Scheduled job whose only output is the artifact: failure and idle are indistinguishable silence） `R-univ-gf3ccb5`
- [ ] 写验证/自检/doctor 类命令时，必须让每个报告项都对应一次真实运行时探测（文件存在、命令可执行、签名匹配），禁止硬编码成功状态或用 try/except 把失败吞成默认 OK。（--verify 报告备份可用性时未先实测，输出了乐观而非诚实的状态） `R-univ-gcf784b`

## backup, release, ui
- [ ] 提交或修改任何图片/二进制资产时必须解码并断言其内容非退化（非全透明、非空白、尺寸与 bbox 合理），禁止仅因代码级测试全绿就视为已验证；同时必须确认该资产的源文件已被 git 跟踪，禁止让可编辑源只存在于单个工作目录。（Binary assets committed with zero validation: 5 fully-transparent PNGs shipped, and the only editable icon sources lived） `R-univ-g6c9988`

## backup, security
- [ ] 对导入的外部数据做转义时，必须先确认该数据是否已编码并先 decode 到规范形态，禁止直接叠加 encode。任何序列化/反序列化对必须配套 round-trip 测试。（JSON 导入时对已编码字段重复转义（& 变 &amp;）） `R-univ-gf45d61`

## backup, security, storage
- [ ] 写临时缓存/可再生产物时必须使用 os.tmpdir() 等系统临时目录下的专用子目录，禁止把它放进用户数据/配置目录再依赖命名约定防止误删；写递归删除函数前必须确认目标路径不可包含持久数据。（工具产物缓存目录写进应用数据目录，清缓存时误删用户数据） `R-univ-g1d12df`
- [ ] 写「写配置/状态文件」代码时必须用 同目录临时文件 + sync_all + persist（或等价 fsync-then-rename）并确保目录权限收紧；禁止只 write+rename 就声称原子持久化。（配置/状态落盘用 fs::write 临时文件+rename 假装原子，缺 fsync 与安全目录加固） `R-rust-g3487ba`
- [ ] 写 SELECT+INSERT 形态的行拷贝/合并 SQL 时，列清单必须来自单一常量或由 schema-parity 守卫测试比对 PRAGMA table_info，禁止在多个查询和 struct 里各自手抄列名；新增表列时必须同步更新所有拷贝该表的代码路径，并用全字段置位的往返测试验证标志位不丢。（备份 merge 的 SELECT/INSERT/struct 三处手抄列清单漏掉 is_sensitive，安全标志静默回落 DEFAULT 0） `R-rust-g2f89c4`
- [ ] 写扫描/遍历/批量采集类代码时，必须为每类失败保留原因分类（错误对象→枚举计数）并把覆盖度计入结果与缓存身份；禁止用 unwrap_or_default 或单一计数把"读失败"与"空/完整"合并成同一表示。（扫描失败被静默折叠成一个布尔 skipped_count，丢失原因、污染缓存并让部分覆盖伪装成完整结果） `R-rust-gc0021a`
- [ ] 写完整性/篡改检测校验时，基准状态必须来自独立于被验证数据的通道（外部签名锚点），禁止用本进程内存里的计数器、缓存或'我写过多少'来校验文件；实现安全契约时必须同时接线一个生产调用方，并写一条'独立进程读被篡改数据仍报 True'的红线测试。（完整性校验读写入进程内存状态，导致全新读取者无法发现篡改（audit verify 用 self._count 校验截断）） `R-univ-g325ba2`
- [ ] 写任何 bigint↔字节互转的密码学代码时，必须让字节缓冲区长度等于模数（或协议规定的固定块长），显式补前导零；禁止直接使用 to_bytes_be/from_bytes 这类变长表示作为定长协议块的编解码，禁止假设'数值转字节'保留宽度。（BigUint::to_bytes_be 输出无前导零，RSA 输出必须补齐到模数定长） `R-rust-g98f3c4`

## backup, security, testing
- [ ] 写恢复/备份解密功能时，验证必须在'原始凭据被删除或隔离'的环境中进行，并显式断言目标端凭据已激活；禁止复用源端密钥会话或默认配置来宣布恢复成功。任何以某依赖不可用为前提的功能，测试前必须先真正移除该依赖。（备份恢复用原始凭据在同一环境验证，导致假成功） `R-dart-gde0a3f`

## backup, storage
- [ ] 写跨平台'写临时文件再 rename 覆盖'代码时，必须显式处理目标文件已存在时的平台差异（Windows 只读/被占用即拒绝），并提供降级目标（新名字抢占）而非一刀切重试失败；禁止在一个操作系统上验证 rename 语义后就宣称该写入路径'原子且可靠'。（Windows 上 rename-over 并非可移植的原子写：目标文件只读或被占用且无 delete sharing 时直接失败） `R-rust-g1084da`
- [ ] 写『解析共享文件再回写』的代码时必须把原文件当作权威、只做增量追加或字段级 patch，禁止用解析结果重建全文整体覆写；无法保证无损时应先备份并在 diff 非纯追加时拒绝提交。（从解析结果整体重写共享文档会静默丢弃解析器不认识的内容） `R-univ-ga4d727`
- [ ] 写共享状态目录/卷的校验逻辑时，必须先枚举所有合法写入方及其临时产物并为它们定义生命周期（识别->验证->清理），禁止用"目录里只能有我写的文件"这种单写者不变量去约束多写者共享资源。（共享状态卷中遗留的临时探针文件导致快照严格校验失败） `R-univ-gbba192`
- [ ] 写清理/备份/迁移脚本时必须让文件名模式从运行时状态文件路径派生（${name%.ext}.），禁止把文件名前缀硬编码为字面 glob；凡是有命名演化历史的目录，必须为每个历史命名写一条清理场景测试。（清理逻辑的文件名模式硬编码了当前命名约定，未兼容历史遗留文件名） `R-univ-g1109fc`
- [ ] 写'校验失败即删除/重建'逻辑时必须先按错误类型分类：只有确认损坏/不一致的错误才允许触发破坏性操作，瞬态错误（busy/locked/IO/权限）必须原样透传。禁止用字符串子串匹配 DDL/配置文本来验证约束语义；必须用回滚探针、真实请求等行为测试代替文本检查。（损坏分类不能一刀切：SQLite 错误按语义分级，DDL 约束校验用探针而非子串匹配） `R-rust-ge6214b`
- [ ] 编写错误分类逻辑时，必须基于结构化的错误代码/枚举进行匹配，绝不能使用 `to_ascii_lowercase()` 后的消息子串匹配；在最终确定分类器之前，禁止对导致 `err.to_string()` 包含领域关键词（如 `corrupt`）的非匹配错误代码编写逻辑。始终添加一个“误导性消息”回归测试，将严重的关键词与良性的错误代码配对。（按错误消息子串分类 SQLite 损坏会误删可恢复的数据库） `R-rust-g541348`
- [ ] 写会在 Windows 上做文件 I/O 的 Rust 代码时，必须先区分'逻辑路径'和'OS I/O 路径'，所有 fs/Win32 调用统一经过一个集中的 extended-length 转换函数（含 `\\?\` 与 `\\?\UNC\` 分支）；禁止把 `PathBuf` 直接逐个散传给 `std::fs` 或 `MoveFileExW` 等 API，也禁止假设测试用的短路径能代表生产路径长度——凡路径由多个 ID/UUID 拼接的存储设计，必须附一条超过 260 字…（详见 manifest.json）（Windows 文件 I/O 直接使用逻辑路径，超过 MAX_PATH 260 字符时在真机才失败） `R-rust-gda78e1`
- [ ] 写 fs watcher/事件回调时必须先按事件类型（EventKind/event type）分派再执行动作，禁止把所有事件统一当作'修改'处理；处理路径前缀判断（starts_with/strip_prefix）前必须 canonicalize 根路径。（文件事件处理必须按 EventKind 分派，删除事件不能走同步逻辑） `R-rust-g1ba38d`
- [ ] 写文件同步/增量 patch 代码时，必须为需要读写的句柄显式 OpenOptions 并用 seek 跟踪每块偏移，禁止用 `if let Ok(_)` 吞掉 I/O 错误或把 hash/元数据的更新与实际写入解耦（无条件覆盖元数据）。若无法正确处理长度差异，直接退回'整文件比较+临时文件+rename 原子替换'，不要手写顺序补丁。（分块对比同步：File::create 截断后读、无 offset 的顺序补丁写、错误被 if let Ok 吞掉） `R-rust-g6c5f76`
- [ ] 写'把临时文件移到用户可见目录'这类修复时，必须先列出该目录的全部并发写者和生命周期事件（并发、失败、移除、旧数据迁移），禁止用 best-effort 清理 + 隐式共享目录来掩盖所有权问题。（临时文件写入目标目录但假设独占：共享 cache 目录的并发与清理竞态） `R-rust-g462215`
- [ ] 写'解析不带时区标记的时间戳'的代码时，必须先确认写入方的时区语义并在解析处显式声明解释时区（如按 Local 解释后统一 with_timezone 转 UTC 存储），禁止仅因某个构造函数签名能接受 naive 值就隐式盖上 UTC；依赖本机时区的逻辑必须在至少一个非 UTC 时区下有守卫测试。（导入 naive 历史时间戳时按 UTC 硬指派，实际是写入方本地时间，全部数据整体偏移一个时区） `R-rust-g162188`
- [ ] 写「读入时归一化、写出时统一编码」的转换层时，必须在归一化之前从原始字节记录那些归一化会抹掉且不可恢复的属性，并在写出口加守卫拒绝无确认的重写；禁止让任何新写路径绕过该 gate，取消提示时必须连带取消等待写完成的所有后续动作（如 quit）。（写入路径按统一行尾重编码时，破坏了文件中逐行混合的原始行尾） `R-rust-gd968d4`
- [ ] 写"生成不冲突的文件路径"时必须先用 path.extname 拆出扩展名、把唯一 id 插入扩展名之前，禁止对完整文件名或路径字符串直接追加后缀 token。所有生成文件名的逻辑都必须同时满足"路径唯一"和"扩展名语义不变"两个约束。（重名文件加后缀时把唯一 id 拼在整个文件名末尾，破坏扩展名） `R-univ-g9575de`
- [ ] 写文件恢复/回滚等'补救路径'代码时，必须对每个文件系统操作做 try/catch（至少捕获 IOException 与权限类异常），禁止在该路径中裸调用 IO API 或在操作完成前打印成功日志。（恢复备份的文件操作未捕获异常，失败即抛出并丢失已加载的数据上下文） `R-univ-gb2af8d`
- [ ] 写操作远程资源的函数时，必须使用资源自身的 owner/标识符作为参数，禁止用当前认证用户/全局账号变量代替资源归属者。（清理函数误用全局认证用户名代替仓库实际 owner） `R-univ-ge38363`
- [ ] 写失败/提前返回分支时必须让所有出口收敛到同一个 cleanup 收敛点（或在 return 前调用统一收尾函数），禁止只给某一条失败分支做资源清理；禁止用持久化黑名单/缓存永久跳过失败项来代替幂等的重试与修复。（错误处理分支只标记不清理，残留半成品资源且用持久化黑名单掩盖复发） `R-univ-gb59d2d`
- [ ] 在编写派生标志（如 any/all/is_err 汇总）时，必须将它们放在语义转换步骤之后，禁止在会重写结果含义的规范化逻辑之前进行聚合。每次调整错误处理顺序时，都要重新验证所有基于这些错误派生的标志是否依然符合新语义。（在处理目录错误的操作前就聚合错误标志，导致已删除目录下的失败 stat 被错误分类） `R-rust-g22bd25`
- [ ] 写任何与数据库存储的时间戳做比较的代码时，必须让阈值也来自同一个时钟（优先在 SQL 里用 NOW()/CURRENT_TIMESTAMP 计算），禁止用应用进程的时钟（Utc::now()、Date.now() 等）去和 DB 时钟写的时间戳比较。（Comparing DB-written timestamps against an application-clock cutoff breaks under clock skew） `R-rust-ga23118`
- [ ] 写任何与数据库存储时间戳做比较的 cutoff/阈值逻辑时，必须用同一数据源的时钟（SELECT now()），禁止用应用侧时钟（Utc::now()/SystemTime）去比较另一个时钟写出的时间。测试中如果需要 sleep 让'时间流逝'才能通过，禁止掩盖，必须视为时钟不一致的信号去修根因。（跨时钟比较时间戳：应用时钟 Utc::now() 对比数据库写入的 finished_at 导致归档提前/延后） `R-rust-g2b9d9a`
- [ ] 写“创建后异步填充资源”的流程时，必须为派生快照/基线定义显式的就绪屏障（ready 信号 + 持锁重置），禁止让定时消费者在数据就绪前消费并持久化临态；写覆盖率/截断逻辑时，禁止把“列表展示上限”算作“扫描不完整”。（异步流水线把“记录已就绪”和“内容已就绪”混为一谈，首个快照把半成品状态固化为基线） `R-rust-g045d67`
- [ ] 写持久化 ID/序号时必须用只增长且随状态一起持久化的计数器，禁止用「现存元素最大值+1」等从集合状态推导的公式；写操作要覆盖已存在的状态文件时，若读取/解析失败必须先把原字节转存备份（如 .bad），禁止静默视为空并直接覆写。（重派 ID 应持久单调，别用「现存最大值+1」；坏文件覆写前先留 .bad 备份） `R-rust-gfa3640`
- [ ] 写批量、不可部分失败的文件/状态变更时，必须先完成全部校验并暂存到可丢弃的中间状态，最后才执行删除或覆盖等不可逆动作；禁止在循环中'做一步校验一步'或先删后建。涉及路径冲突判断时禁止用路径字符串比较，必须用设备/inode 级的 same-file 检测。（批量文件变更先删后建、边执行边校验，中途失败导致文档已删而新文档未写入） `R-rust-g70bfdb`
- [ ] 写批量文件/资源变更时必须先快照将被触碰的目标并在任一步失败时恢复，禁止用 '?'. 逐个传播错误当作错误处理；新增 API/标志时必须考虑多目标中途失败的语义。（多文件批量写入中途失败不做回滚，留下半成品状态） `R-rust-g515d22`
- [ ] 写批量 DELETE/UPDATE 或代谢类任务时，必须把作用域隔离条件（scope/owner/类型排除项）作为每一条语句的必备前缀，禁止在多条语句中各自手写导致条件不一致；新增作用域维度（如 project_id、is_permanent）时必须回查同函数内所有语句并补齐。（批量清理/代谢查询遗漏作用域过滤条件，导致跨作用域数据被误删） `R-univ-g6a4c64`
- [ ] 写取消/异常/超时分支时，只允许做资源回收与重抛，禁止调用任何 '标记为完成/已处理' 类状态推进函数；副作用标记必须紧贴产生它的成功证据之后。（取消/中断分支误执行了成功路径才该做的副作用（标记已整合）） `R-univ-gc9a482`
- [ ] 写同步/镜像/备份类代码时，必须把远程资源不可达当作显式错误（fail loudly），禁止把读取失败或路径缺失返回为空集合；执行删除前必须以磁盘实际内容等正向证据确认'确实不存在'，禁止仅凭一次列举为空就批量删除；构造可复现的命令字符串时必须对参数 shell_quote。（缺失的共享存储被当作空存储，触发整库镜像删除） `R-rust-g947984`
- [ ] 写任何 `for i in 0..n` 的轮转/清理/逐代处理逻辑时，必须先为 n==0 写显式分支并确定其语义（空操作还是全部删除），禁止假设计数下限为 1；凡是“保留 N 份”类配置，0 是合法输入，必须有守卫测试覆盖。（轮转循环假设 generations >= 1，边界值 0 导致错删/误移动当前文件） `R-go-ge0e334`
- [ ] 写变更检测/摘要（digest、fingerprint、etag、heads）时必须枚举所有影响可观察行为的持久化状态，包括旁路表和标记行；禁止只哈希'主要指针'就声称'摘要相等即状态未变'。新增任何持久化写入路径时，必须同步检查并更新依赖它的覆盖/替换决策。（备份 heads 摘要漏掉了隐藏路径标记，导致 restore 判定未变更并覆盖掉隐藏状态） `R-rust-gbd4028`
- [ ] 写 SQL（尤其 Postgres/SQLite 迁移）拼接哈希或组合键时，必须使用 text 中合法的分隔符（如 chr(31)）或结构化类型（jsonb/array）；禁止使用 chr(0)/\u0000 作为字符串分隔符。（PostgreSQL text 不支持 NUL 字节，哈希分隔符不能用 chr(0)） `R-univ-g67a9d5`
- [ ] 写序列化/导出/round-trip 逻辑时必须用同一格式直接序列化目标数据，禁止经 serde_json::to_value 等中间表示转一手再换格式输出；凡行为依赖 cargo/编译 feature 的路径，必须在 CI 显式开启该 feature 跑针对性测试，禁止假设 --all-features 能覆盖用户实际组合。（serde_json::to_value + serde_yaml 双重序列化静默截断高精度数字，CI feature 组合盲区放行） `R-rust-g17ca82`
- [ ] 写文件删除/写入等多步不可原子操作时，必须只做一次入口身份检查然后接受并发竞态为已声明风险，禁止用 rename-into-staging、逐条目 mtime/size revalidate 或失败后回扫来伪造事务语义——这类机制引入新的环境前提（父目录可写）和新的失败模式，通常比原竞态更糟。（文件删除流程用 rename-into-staging 伪造事务语义，过度补偿并发竞态反而破坏正确性） `R-rust-gdd9ec7`
- [ ] 写跨进程/跨重启可见的临时文件名或锁名时，必须在名字里包含一个进程启动时固化的高分辨率时间 nonce（或等价的 run id），禁止只用 pid、线程 id、进程内自增计数器等生命周期随进程结束的标识来保证全局唯一。（Crash-recovery artifacts must not rely on process-lifetime identifiers for uniqueness） `R-go-g85c3e1`
- [ ] 写任何会删除/覆盖用户数据的清扫逻辑时，必须基于内容级所有权证明（由自己事先写入的标记文件）来判定可删对象，禁止仅凭文件名/前缀/子串匹配就删除。标记必须在重命名或状态转换之前写入，使崩溃遗留物同样可被证明。（Deletion sweep must require positive proof of ownership, not name matching） `R-rust-g17cfa2`
- [ ] 写跨平台序列化的路径型标识符（归档条目名、资源 key、URL 片段）时，必须在转为字符串后立即把 '\' 归一化为 '/'；禁止把 to_string_lossy 的结果直接当稳定 id 持久化。（Path separators leaked into portable identifiers） `R-rust-g0e2ed4`
- [ ] 写任何 open+mmap 后又要截断/重写同一文件的代码时，必须先用块作用域（或显式 drop）确保 mmap 在打开写句柄之前关闭，并把所需数据提前提取出来；禁止让 mmap 对象的生命周期跨越同文件的写句柄打开。跨平台项目必须假设 Windows 会因共享冲突拒绝第二个句柄。（Windows 上持有 mmap 的同时打开同文件写句柄导致 ERROR_SHARING_VIOLATION (os error 1224)） `R-rust-g6379cf`
- [ ] 写含 NOT NULL 列的 SQL UPDATE 时，必须在同一条语句内用 COALESCE/默认值保证每行赋值即满足约束；禁止拆成'先置可能为空的值、再跑第二条补丁语句'的两段式写法。（两段式 UPDATE 写回含 NOT NULL 列：中间态逐行校验会让补丁语句永远执行不到） `R-univ-g3b9d0e`
- [ ] 写批量删除/清理逻辑时，必须排除具有特殊语义的文件类型（通过显式的识别函数而非命名模式判断），禁止仅凭扩展名或用户可配置的通配符决定删除对象；每个 keep-count/阈值边界都要有'特殊文件不被清理'的守卫测试。（格式升级备份副本会被按通配符匹配的清理逻辑误删） `R-univ-gbdc3ec`
- [ ] 写任何按序回放的导出产物（SQL dump、迁移脚本、配置 manifest）时，必须先按元素间的依赖关系做拓扑排序再输出，禁止直接按输入顺序或字典序遍历生成。排序失败（环、元数据缺失）时必须保留全部元素并降级为原顺序，禁止静默丢弃。（SQL 转储按表名顺序输出，忽略外键依赖导致回放失败） `R-rust-g84d0c0`
- [ ] 写 Dockerfile 时，每新增一个包或命令必须确认它以哪个 USER 运行、要写哪些目录，并在 USER 切换前 chown 这些路径；写 healthcheck 时必须探测下游服务实际使用的资源（具体库/端点），禁止只探进程存活。凡引用 $$POSTGRES_* 等运行时变量必须与 docker-compose 环境逐一对齐。（Dockerfile 添加 CLI 工具后未同步授权；compose healthcheck 只探活不探业务依赖） `R-univ-g5f218b`
- [ ] 写任何绕过 write-then-rename、直写最终文件名的落盘代码时，必须显式 sync_all 文件并 fsync 父目录；禁止把持久化保证寄托在'其他路径用的是原子写'上而不检查当前路径是否共享同一机制。（绕过原子写路径的新建文件缺少 fsync 文件与父目录，崩溃后可丢失'已保存'数据） `R-rust-g6cf8c7`
- [ ] 写批量读取/扫描/导入时必须用『成功集合 + 失败列表』的返回形态并单独处理失败，禁止用 `?`/`collect::<Result<_>>`/`Promise.all` 让单个条目失败中断整批；同时必须区分批量降级路径与单条编辑路径的失败策略，禁止一刀切硬失败。（批量扫描路径用 fail-fast 错误传播，单个坏文件炸掉整个加载） `R-rust-g02c797`
- [ ] 写递归/批量删除用户数据目录的代码时必须默认整体移入回收站（rename），禁止用 remove_dir_all/remove_file 作为兜底路径；写"目标路径已存在"的分支时必须生成带后缀的唯一路径，禁止回退到硬删除。（删除目录时先 remove_dir_all 而不是整体移入回收站，销毁应用不认识的文件） `R-rust-g57c6f6`
- [ ] 写变更检测/去重逻辑时必须用多个独立信号（哈希、大小、时间戳）聚合判定，禁止依赖单一可被伪造或不单调的 metadata（如 mtime）做短路 early-return；用 Option 表示'可能拿不到'的观测值时，必须显式区分 Some(false) 和 None，禁止用 != 直接比较 Option 哈希。（PollWatcher 用 mtime 单调递增假设判定写入，漏报大小不变或 mtime 回退的写入） `R-rust-g82a19a`
- [ ] 写会修改被云同步/其他进程托管的文件的功能时，必须查明并复用宿主的写盘协议（必要时临时阻断同步方），禁止把这类文件当普通文件直接覆盖写；禁止在窗口/会话关闭事件里隐式触发保存。（就地编辑被云同步托管的存档文件时，必须模拟宿主应用的写盘方式，否则编辑被静默回滚） `R-univ-g0a6205`
- [ ] 写任何"覆盖已存在的文件"的代码时，必须先写临时文件再 rename（write-temp-then-rename），禁止直接对目标路径用 std::fs::write/File::create/File::write_all；当你声称"失败会保留旧文件"时，必须有一条测试注入写入中途失败来验证这句话。（In-place file writes truncate the old file before success: failed rewrite destroys the only copy） `R-rust-gf08a7b`
- [ ] 写'模式化（strict/partial/dry-run 等）批处理逻辑'时必须把每个模式的不变量写成单一代码路径或类型分支，禁止让排序、命名、编号各处独立硬编码模式判断；当字段可能缺失时，禁止用 `unwrap_or(常量)` 掩盖'该保留原值还是重新生成'的语义选择。（Partial 模式错误地重排/补齐序列号，破坏了用户已编号文件的编号） `R-rust-g76ee43`
- [ ] 写 OpenOptions/文件打开模式时必须显式声明全部意图 flag（尤其是 truncate(false)、append 隐含 write 的情况），禁止依赖默认值省略 flag；声明依赖前必须确认代码里有真实 use，禁止添加 phantom dependency。（OpenOptions 文件打开模式依赖隐式默认值，模式组合缺失关键 flag） `R-rust-g20d6d4`
- [ ] 写 rename-over-temp-file 式原子替换时，必须先用 realpath 解析目标（不存在时回退原路径）再建临时文件和 rename，禁止直接 rename 到调用方原始路径；同一项目里多处写同一类文件时必须收敛到同一个写函数，禁止各自实现写入逻辑。（原子写 rename 会静默替换符号链接本身而不是写入目标文件） `R-univ-gbadc30`
- [ ] 写同步/备份/发布类逻辑时，本地内容缺失必须 fail closed 并阻断计划生成与 publish，禁止把"读不到"静默 continue 或解释为"用户删除"；在读取（check）和写入（publish）两个时间点都要重新验证内容完整性。（同步导出静默跳过缺失的本地内容，将意外丢失误判为有意删除并同步到远端） `R-rust-g924e1d`
- [ ] 写文件系统内容指纹/遍历比较时，必须先 canonicalize 解析掉 symlink/junction 再操作，并保证同一指纹在所有调用点（安装、更新检查、恢复）走同一实现；禁止假设用户注册的路径就是实体目录。（路径哈希前未 canonicalize：符号链接/junction 根目录导致更新检查误报） `R-rust-g7dff0f`
- [ ] 给有'从磁盘重建/同步'机制的系统加用户自定义字段时，必须同时改：持久化 schema（带 serde default/skip）、所有重建路径的取值优先级链、以及所有手工构造该 struct 的位置（含测试 fixture）；禁止只写 DB 就认为持久化完成。（用户自定义元数据只存在内存/DB，未纳入同步与重建管线，重启即丢失） `R-rust-gee8d63`
- [ ] 写'解析/加载失败后删除文件'的恢复逻辑时，必须先用 rename 把原字节隔离保存（带原因和时间戳）再清理槽位，禁止对唯一数据源直接 remove/unlink；声明式登记（'已监视/已写入'）必须在外部系统实际接受之后才写入。（不可解析的持久化工件在 load 失败时被删除，而不是隔离保存） `R-rust-gfa8da9`
- [ ] 写'缺席/缺失即删除'的同步或清理逻辑时，必须要求每个缺席条目携带显式、对端可见的排除标记，禁止依赖本地环境（全局 gitignore、父目录配置、用户设置）造成的静默缺席作为破坏性操作的证据。配置遍历器时禁止一把梭 standard_filters(true) 或类似的全量过滤器，必须逐项列出并论证每条过滤对协议双方是否可见。（walker 采信机器本地 ignore 规则，导致文件静默缺席被解读为删除证据） `R-rust-g6e080c`
- [ ] 写任何会跨版本持久化的状态文件时，必须在字节流开头加带格式号的 magic header，读取时先校验 header、不匹配即视为空/首次运行；禁止把裸序列化字节直接落盘，也禁止用 unwrap_or_default 把格式错误静默吞成默认值。（持久化状态文件缺少格式版本头，旧/损坏格式被静默当作有效数据） `R-rust-g41586c`
- [ ] 写同步/备份/删除逻辑时必须把'文件消失'视为瞬态可能并返回非破坏性结果，禁止把缺席证据直接转换为 Delete/移除等不可逆操作；执行批量删除前必须逐项比对基线，保留含未同步本地变更的条目，并对未完全落地的删除回执失败。（把'文件消失'当作'对端要删除'来回应，破坏性同步指令被瞬态状态触发） `R-rust-g847037`
- [ ] 写跨平台事件处理/语义推断逻辑时，必须用 cfg 或运行时检查限定每个假设只在验证过的平台生效，禁止把单一平台的事件行为当作通用契约套用到所有平台。（把平台无关的语义假设套到所有 OS：rename 的 id 配对只在 macOS FSEvents 成立） `R-rust-ga72a6c`
- [ ] 写基于路径的同步/缓存状态时，遇到目录级删除或路径消失事件，必须级联清除整个子树的记录（用 starts_with 前缀匹配），禁止只操作单条路径键；任何残留条目都可能在后续轮次被当作'对端仍持有'的权威证据，触发破坏性删除。（目录级删除事件必须级联失效所有子路径的同步状态记录） `R-rust-g0eb4aa`
- [ ] 写与第三方 C/C++ 库交互的自定义类型时，必须用项目前缀命名，禁止借用或复刻库头文件中的标识符；调用有多个版本签名差异的库 API 时，必须封装进单一兼容垫层而不是散落直接调用；写平台/架构宏判断链时，必须有可降级的默认分支，禁止用 #error 穷举式白名单作为唯一守卫。（直接依赖第三方库的枚举名与函数签名，升级后全量编译断裂且只验证单一架构） `R-cpp-g36db81`
- [ ] 写『从根路径求相对路径』的代码时必须用语言内置 API（GetRelativePath/relative_to/strip_prefix/path.relative），禁止用 Substring/slice 按字符串长度手工裁剪路径前缀。（手写 Substring 前缀裁剪计算相对路径，破坏备份清单一致性） `R-univ-gf4320e`
- [ ] 写遍历/枚举外部数据源（磁盘目录、用户文件、第三方写入的存储）的代码时，必须把单条目的解析或读取错误降级为跳过并继续，禁止用 `?`/`unwrap` 让单个坏条目使整批操作失败；只有目录级或全局性错误才允许中止。（枚举外部数据源时单个坏条目导致整体失败：应逐项容错跳过而非整批报错） `R-go-g1098e2`
- [ ] 写任何"复制/移动/写入到目标路径"的代码时，禁止用路径字符串相等判断是否为同一文件，必须用 inode/dev（Unix）或 file id（Windows）等文件系统身份比较；在打开目标句柄之后必须做一次句柄级 distinct 校验（src 与 dist 的身份不同）才允许 truncate/写入。任何 identity 检查的 io 错误都要显式决定降级行为，禁止静默吞掉。（同一文件的判断用字符串路径相等（u == to），漏掉符号链接/别名父目录导致强制覆盖自毁文件） `R-rust-gb9f1c4`
- [ ] 把任意字符串写入行/分隔符定界的存储格式前，必须在存储层的唯一序列化 chokepoint 校验并排除分隔符（含 \r、\t、BOM），禁止只在某个业务入口散点校验；解析这类格式时禁止一条坏记录整体 bail，必须跳过坏行并保留其余数据。（行分隔存储格式改版时，未校验字段值可含分隔符，单个坏记录使整个数据库不可读） `R-rust-g660216`

## backup, storage, testing
- [ ] 写任何会创建/删除文件的测试脚本时，所有路径必须从注入的沙箱根派生，禁止直接读 APPDATA/HOME 等真实环境变量；删除前必须先做 containment 断言（path.relative 判界）。校验/对比脚本里，缺期望值或缺信号的分支必须算 failure，禁止降级为 note 或 skip。（测试夹具/清理脚本的平台路径从真实环境变量派生，越出沙箱 home 导致删除真实用户数据） `R-univ-g864ab8`

## backup, storage, ui
- [ ] 写目录/清单扫描与缓存同步时，必须区分“本次未观察到”与“确认已删除”（连续 N 次缺失或显式事件才失效缓存），并对瞬态 IO 错误（锁、替换间隙、403 抖动）保留上次成功值并标 stale；禁止单次扫描结果直接清除有效缓存。做文本标记解析（围栏/代码块边界）时闭合条件必须是整行精确匹配，禁止把带尾随文本的行当闭合。建立字符串键映射供 URL 等外部输入查询时，必须先做编码归一再比较，禁止原文精确匹配。（目录扫描瞬态缺失时清除缓存条目，导致编辑器原子替换间隙丢失正文/计划） `R-univ-ge97e41`

## backup, testing, ui
- [ ] 写周期性任务的监控/进度 UI 时，必须以调度触发时刻（cron 表达式或固定窗口）推导 prev/next 边界，禁止用『距最后一次成功执行的时间』来表示进度或剩余时间。（定时任务进度表不能用「距上次成功的时间」代替「下一次计划窗口」） `R-univ-g4a85a6`

## cli
- [ ] 写排序逻辑时必须显式实现与业务语义一致的比较函数（Ord/Comparators），禁止直接依赖底层类型（OsStr/bytes/string 码元）的默认 Ord 来充当领域排序；写 strip/trim 去前缀时必须只剥一层并处理 '.'/'..' 等保留路径；禁止在 bug fix commit 里夹带无关的行为变更。（sort_by_key(OsStr) 的字节序比较不等于 ls 的排序语义（忽略前导点、大小写/数字感知），且顺带偷偷改了 -F 指示符） `R-rust-g5ca352`
- [ ] 写 stream/file 处理工具（cat、cp、管道命令）时必须保持字节级透传（io::copy / Read::copy）；禁止为当前终端显示效果在数据路径里用 String::replace 或 read_to_string 改写字节流，终端适配必须放在渲染层。（cat 为适配 raw-mode 终端在数据路径里改写字节流） `R-rust-g05af44`
- [ ] 写读取 stdin 的代码时必须先确认终端处于 cooked mode（raw mode 下禁用行缓冲，Ctrl-D/EOF 语义失效）；禁止用 `let _ = disable_raw_mode()` 这类忽略结果的模式切换，必须用 RAII guard 或错误处理保证任何退出路径都恢复终端状态。（Raw-mode shell 里读 stdin 前未退出 raw mode，且修复用裸 enable/disable 忽略错误与 panic 路径） `R-rust-g14f6fc`
- [ ] 写文件类型判断时必须先用 symlink_metadata（lstat）拿到路径自身的类型，仅在需要链接目标属性时再补一次 metadata；禁止用 fs::metadata 的 is_dir/is_file/is_symlink 结果代替路径本身类型的判断。（symlink_metadata vs metadata：默认跟随符号链接导致文件类型判断失真） `R-rust-g34d33d`
- [ ] 调用外部进程时禁止把含空格的整条子命令作为单个 .arg() 传入，必须按 token 拆分；禁止对可能失败的子进程设置 Stdio::null() 于 stderr，除非显式说明理由——错误输出是失败诊断的唯一来源。（进程参数误整串传参 + stderr 被静默丢弃导致错误不可诊断） `R-rust-g257400`
- [ ] 写 CLI 参数解析时必须使用框架默认的 interspersed flag 语义（如 cobra/pflag/clap），禁止手写 argv 遍历或把全局 flag 限定在子命令之前的固定位置。（CLI 全局 flag 只允许出现在子命令前，位置解析硬编码导致后置参数失效） `R-go-ge57552`
- [ ] 写依赖缺失/blocker 类的用户提示时，必须以『缺什么数据、阻止了什么、降级方案能做什么、二选一』为中心，禁止出现产品名+付费状态+定价链接的组合（销售三件套）。把前置条件表述为工程约束（data dependency），不是升级机会。（面向用户的产品文案默认销售腔：把数据前置条件表述成升级推销） `R-univ-g06a4f3`
- [ ] 写 Node 子进程调用 npm 安装的 CLI 时，必须考虑 Windows 上的 .cmd shim：要么解析包的 JS 入口用 process.execPath 调用，要么显式验证平台差异；禁止默认 execFile('cli-name') 可跨平台工作，也禁止用 shell:true 作兼容手段。（execFile 在 Windows 上无法解析 .cmd shim，需经 node 入口调用 npm CLI） `R-univ-g97a8cd`
- [ ] 写 agent/LLM 指令中的条件分支时必须用'检查 X → 若成立做 A，否则做 B'的显式状态机形式，禁止用 'prefer / usually / if possible' 这类模糊偏好词描述互斥路径。（Skill/提示词中条件分支指令模糊：'prefer this over X' 被误读为先问 X） `R-univ-g55bba7`
- [ ] 写长时间运行的后台进程时，必须安装信号处理器并优雅退出，且用进程管理器（systemd/supervisor）或 daemonize 方式启动；禁止把常驻进程裸挂在终端会话或写无信号处理的死循环。（长时间运行的后台进程缺少信号处理/守护化，运行过久被系统或终端杀死） `R-univ-gbfe6bf`
- [ ] 写参数/分词解析时，判定'某 token 是值还是新 token'必须抽成带名字的谓词函数并覆盖歧义输入的测试，禁止用单个 startswith/正则前缀检查内联做语义决策。（Token value-detection uses crude prefix check, silently mis-parsing negative numbers as flags） `R-univ-g0b626c`
- [ ] 写自动化脚本调用包管理器等外部工具时必须把重复的 CLI 选项提取成公共变量统一引用，禁止在多个调用点内联相同选项；为'尝试安装后 fallback'的场景设超时时必须选短超时（秒级），禁止照搬交互式默认的长等待。（apt 锁等待超时设 60s 导致脚本卡住，且同项目多处调用只改了一处） `R-univ-g32e8b3`
- [ ] 编写 Bash 代码时，必须仅在函数体内使用 `local`/`declare`；禁止在顶层 if/循环中复制包含 `local` 的代码片段。交付任何 shell 脚本前必须运行 `bash -n` 或 shellcheck。（在 if 顶层使用 local 关键字导致 shell 脚本崩溃） `R-univ-g3f23b1`
- [ ] 写批量遍历/逐项处理的代码时，必须把「单个条目失败」作为可见事件上报（原因+计数），禁止用 `let Ok(x) = ... else { continue }` 或返回 None 静默吞掉错误并使其与「零结果」不可区分。（文件级错误被静默吞掉导致「跳过的文件」与「无匹配」不可区分） `R-rust-g141977`
- [ ] 写多路径分派的 CLI/处理管线时，必须在入口处校验用户提供的配置/标识符，禁止把校验推迟到'实际使用该资源'的分支；静默降级路径必须与主路径给出相同的配置错误和退出码。（Fast-path/plain-mode must validate user input that error-paths already validate） `R-rust-g2e852b`
- [ ] 写有 `auto`/环境依赖默认值的选项时，必须在使用点（输出/执行的最终装配处）重判环境条件，禁止在配置解析期把 auto 物化为静态值；新增任何旁路路径（如 force/always 旗标）时必须显式声明它是否豁免该 auto 逻辑。（自动/依赖终端的选项在改写输出路径时未跟随 stdout 是否为 TTY 重新求值） `R-rust-g8c46c2`
- [ ] 写 Rust 字符串切分时，凡是从 char 语义的匹配位置切片，必须用 `char::len_utf8()` 或 `char_indices()` 计算偏移，禁止用固定字节数（如 `split_at(1)`、`&s[i..i+1]`）切可能含非 ASCII 的输入。（用字节索引切分按字符匹配找到的位置，导致 UTF-8 边界 panic） `R-rust-g62dd7c`
- [ ] 写终端彩色输出时必须先检测/启用 ANSI 支持（Windows VT 处理）并尊重 NO_COLOR，禁止在多个调用点直接拼接或生成 ANSI 转义码；优先使用成熟的颜色库并让其自动处理能力检测。（硬编码 ANSI 转义码未检测终端支持，Windows 控制台原样打印乱码） `R-rust-ge1fb5c`
- [ ] 写 tmux 导航代码时，目标 pane 属于非当前 session 必须先 switch-client 再 select-window/select-pane；禁止假设 select-window 能跨 session 移动客户端，且对外部命令不要只信退出码，要断言效果。（tmux select-window 不切 session：跨 session 跳转必须先 switch-client） `R-rust-gd5da0d`
- [ ] 实现多值 CLI 选项时必须先为每个值分类：它是候选集成员（并集）还是局部修饰符（只精炼自己适用的类别）；禁止把修饰符写进全局布尔谓词。修复选项语义 bug 时必须按'值 × 值'的组合矩阵补回归测试，禁止只针对 issue 中出现过的具体组合打补丁。（把'修饰型'选项实现成全局过滤器，破坏多值参数的并集语义） `R-rust-g261528`
- [ ] 写处理用户输入模式（regex/glob/字面串）的辅助函数时，必须把 pattern 类型作为参数并在函数内按类型分支语义；禁止让某个 DSL 专用的启发式函数被所有 pattern 类型共用。（Smart-case 大小写检测未按 pattern 类型分支，glob/固定串复用了 regex 语义） `R-rust-g88d523`
- [ ] 写 CLI 参数别名/聚合 flag 时必须用解析器的声明式机制（条件默认值、requires/conflicts）表达派生关系，禁止在 parse 之后手写比较参数出现顺序的后处理覆盖逻辑。（CLI 别名展开标志不要手写后处理覆盖逻辑，用声明式 default_value_ifs） `R-rust-g6ca9df`
- [ ] 写 Windows GUI/CLI 双模式程序时，凡是 GUI 子系统 exe 的命令行分支，必须先 AttachConsole/重建 std 句柄并在帮助文本中说明 start /wait；禁止假设 println! 和 process::exit(code) 会被用户看到。（GUI-subsystem binary silently loses all console output and exit codes） `R-rust-g173c46`
- [ ] 写构造外部进程/CLI 调用的代码时，必须在所有选项之后、第一个用户提供或模板驱动的位置参数之前插入 '--' 分隔符；禁止把动态内容直接混入 flag 列表而不加终止符。（动态拼接的 CLI 参数中，用户/任务内容必须放在 -- 之后） `R-rust-g301367`
- [ ] 写处理相对路径的 CLI 时，必须在路径产生后立即解析到一个显式锚点（git root / 项目根 / 配置根）再返回或落盘，禁止把裸相对路径交给后续 I/O 依赖 cwd；并必须有一条"从子目录运行"的测试。（CLI 相对路径锚定 cwd 而非 git root，子目录运行时写错位置） `R-univ-gcb09fc`
- [ ] 写命令改写/适配层时，凡是无法逐语义等价转译的 flag 或隐式默认（无操作数的默认行为、抑制诊断的 flag、互斥校验），必须显式拒绝回退原工具，禁止静默吞掉或只映射显式参数。（命令翻译器必须处理隐式默认行为与诊断抑制标志，不能只看显式参数） `R-rust-g44bbc4`
- [ ] 在生成 Markdown 时（代码跨度/围栏），禁止使用固定的分隔符；务必先测量内容中出现的最长分隔符序列，并使用比它更长的分隔符（如有必要，添加填充以分隔前导/尾随分隔符）。通常，将用户文本嵌入到任何语法结构中时，必须转义或定界，以防止内容打破该结构。（生成 Markdown 代码围栏时未处理内容中包含反引号的情况） `R-rust-g7089cd`
- [ ] 写静默/verbose 开关时必须按消息等级过滤（错误永远输出、仅压制进度与噪音），禁止用一个布尔值一刀切关闭所有输出；写 CLI 提示与诊断信息时必须走 stderr，stdout 只留给程序主输出，并补一条『静默+失败仍有原因』的端到端断言。（静默模式不得吞掉错误：-q 统一压制了所有输出，包括失败原因） `R-rust-ga59279`
- [ ] 写 CLI/日志/报告输出时必须先定义结构化数据模型（enum 类别 + id + 字段），每种输出格式（人类文本、JSON、着色版）都做成该模型的渲染函数；禁止在 format! 字符串里把类别前缀和 id 拼死后再用 split/starts_with 反向解析。（CLI 输出重构时人读格式与机器可解析格式耦合，结构化数据藏在格式化字符串里） `R-rust-g4194cf`
- [ ] 写 shell 安装命令时必须按目标工具自身的 CLI 语法逐条核对，禁止把一个包管理器（yum/apt）的标志直接套用到另一个（pip/npm）。（pip 不接受 yum 风格的 -y 标志） `R-univ-ge994eb`
- [ ] 写输入/引用类型校验时，必须枚举所有语义子分类（含看起来像合法值的变体，如远程分支/派生标识符），禁止只按父类型或凭直觉列举的几个例子做判断。（校验分支类型时遗漏了'看起来像引用'的子类型（远程分支）） `R-univ-g40717a`
- [ ] 写面向用户的文档/帮助文案时，必须先读当前实现并只描述实际行为，禁止凭记忆、旧版代码或设计意图撰写行为承诺（如 'without running'、'will not...'）；改行为时必须同步搜改所有描述该命令的文案。（帮助文案描述的是'期望行为'而非'实际行为'，文档与实现漂移） `R-univ-g8b076c`
- [ ] 写支持一个选项接多个操作数的 CLI 子命令时，必须把通用位置参数与选项值合并处理，禁止只取选项后紧跟的一个参数；批量变更前必须先全量校验，禁止删到一半才失败。（变参命令选项处理器只消费紧跟参数，忽略 generalArgs 导致批量操作静默半途） `R-univ-gfe1015`
- [ ] 写自定义 CLI 参数解析器时，每个选项必须显式声明是布尔开关还是带值选项，解析行为由声明驱动；禁止「任何选项都取下一个 token 当值」的一刀切实现，也不要在各个命令里手工把被吞的词塞回去。（布尔型选项解析器无条件吞掉下一个词，吃掉位置参数） `R-univ-g67c9c0`
- [ ] 写 CLI/DSL 参数解析时必须为每个选项声明 arity（无值 flag 不吸参），禁止把解析器的 options map 当作最终真值直接消费而不校正被误吞的 token；测试必须覆盖『flag 在位置参数之前』的参数顺序。（无值 flag 被参数解析器吞掉下一个位置参数） `R-univ-g711b08`
- [ ] 写依赖 $0/argv[0] 推断角色的分发脚本时，必须处理"脚本被直接调用"的情况（从 $1 取参数或报 usage），并禁止让 case/switch 没有 default 分支静默穿透。（wrapper 脚本用 $0 推断子命令名，直接调用时 $0 不含子命令信息） `R-univ-ge04cbe`
- [ ] 写多入口分发脚本（用 $0/basename 做分支）时，比较字面量必须与实际文件名严格一致，最好用前缀通配（case $name in foo*)）代替全等比较；禁止凭记忆硬编码不含扩展名的入口名。（脚本按 $0 自判断入口名时与实际文件名不一致） `R-univ-gcf783b`
- [ ] 写命令包装器/转发层时，签名中声明的每个透传参数（flags、extra_args、env）必须在 builder 链中被实际消费，禁止'接收但丢弃'；添加新的内置固定参数时必须核对原有透传点仍然存在。（包装/转发命令时遗漏透传用户自定义参数） `R-rust-g99ecff`
- [ ] 遇到转义/编码导致的字符串损坏时，必须先定位转义发生在哪一层并把数据改走免转义的通道（stdin、临时文件、结构化 API），禁止在下游用正则替换'修复'上游转义错误；禁止对用户内容做有损的启发式清洗（如把字面 \n 全部替换成换行）。（用字符串预处理补丁修复转义问题，而不是修复传输层（应直接用 stdin/结构化传参）） `R-univ-g9297b6`
- [ ] 写跨平台脚本查找外部工具时，必须枚举多个候选安装位置并用试运行（--version）验证可用性，禁止从单一命令（如 npm prefix -g）的输出推导唯一可执行文件路径。在 PowerShell 中调用原生命令前必须临时设置 $ErrorActionPreference='Continue' 并在 finally 恢复，禁止依赖裸 $LASTEXITCODE 判断成败。（Windows 安装脚本用 npm 全局 prefix 猜测 pnpm.cmd 路径，且未校验 PATH 更新后的可发现性） `R-univ-g5b91a7`
- [ ] 写跨平台 trait 或平台分支时，每个平台的每个公开入口要么真正实现，要么从 CLI help 和文档里明确撤下，禁止用『not supported in this build path』错误配合对外宣称可用；错误消息里引用的配置键必须与实际生成的配置一致。（平台抽象层用 not-wired-yet 错误搪塞，而文档与 CLI 帮助却宣称功能可用） `R-rust-g2bd405`
- [ ] 写"调用同仓/同 workspace 其他二进制"的代码时，必须先用 std::env::current_exe() 就近解析兄弟产物并以显式用户配置为最高优先级，禁止把默认裸名直接交给 PATH 查找。（工具调用同仓兄弟二进制时只信 PATH，未按 current_exe 就近解析） `R-rust-gddcfe8`
- [ ] 写面向用户的诊断/错误消息时必须为列表型细节设截断上限（如前 4 项 + '+N more'）和规模阈值分支，禁止把不定长集合原样 join 进单条消息。（诊断输出拼接全部缺失项，路径多时淹没可执行提示） `R-univ-g780c4a`
- [ ] 写 CLI 子命令的选项透传时，必须把 flags 打包成单个 options 结构体整体传递，禁止在多个分支调用点手动逐一枚举参数；新增 flag 时必须搜索该命令的所有调用点逐一核对。（CLI 子命令分流时遗漏透传 flag，导致部分路径静默忽略用户选项） `R-rust-g65dcd3`
- [ ] 写 CLI 入口脚本时必须显式拒绝未知 dash 参数（非零退出、零副作用），禁止把参数合法性交给框架/宿主隐式处理或让未知 token 落入位置参数；在 PowerShell 中使用 [CmdletBinding()] 或注释帮助块前，必须验证目标宿主（尤其 Windows PowerShell 5.1 -File）对 -? 和未知参数的实际行为。（脚本被框架“接管”后，本方 CLI 语义被宿主行为悄悄替换，未知参数被当成位置参数执行副作用） `R-univ-g014150`
- [ ] 写脚本解析外部工具路径时，必须用解析出的变量执行命令，禁止在存在性检查后又用裸命令名（依赖 $PATH）调用；当脚本中途修改 PATH 或引入 fallback 查找目录时，必须在所有环境调整完成之后再做解析。（脚本花力气解析了工具的绝对路径，最后却按裸名字执行它） `R-univ-g9e96dd`
- [ ] 写含内联颜色/样式标记的帮助文本时，必须把每个参数的完整签名（flag 加占位符）作为整体放进同一个样式区间，禁止让占位符落在 reset 之后；新增 CLI 参数时必须与相邻条目的样式格式逐字符对齐。（CLI 帮助文本中占位符遗漏在样式区间外） `R-rust-g4da0aa`
- [ ] 写正则做字符串剥除/替换时，必须程序化枚举边界位置组合（开头/结尾/中间）并按字符类别动态选择 \b/\B，禁止手写单条正则静态穷举所有 case 后逐个打补丁；涉及用户自定义规则的正则必须配真实样本的参数化测试。（strip_exact 用整体匹配语义覆盖了词边界匹配，且 Regex::new unwrap 在闭包 static 中无编译期验证） `R-rust-g6b6e66`
- [ ] 写 clap（或类似声明式 CLI 框架）命令定义时，若包含可选位置参数或复杂的参数组合，必须显式设置 override_usage；禁止默认信任框架自动生成的 --help usage 输出。（clap 自动生成的 usage 帮助文本会误导用户，须手动 override_usage） `R-rust-gdff7f8`
- [ ] 写面向用户的错误/日志消息时，路径和文件名必须用 Display（target.display() 或 to_string_lossy），禁止用 {:?} Debug 格式；Debug 格式只留给开发调试输出。（错误消息中路径用 Display 而非 Debug 格式化） `R-rust-gad45da`
- [ ] 写 spawn/拼接外部命令的 argv 时，必须在所有 flag 之后、用户可控路径之前插入 '--' 分隔符；禁止把路径直接接在选项后面。（构造外部命令 argv 时未用 -- 分隔选项与文件名） `R-univ-g3399b3`
- [ ] 写用户可见字符串（help 文本、错误消息、提示语）时必须当作 UI 输出逐词检查拼写与空格；禁止认为文案不影响功能就不做审查。（帮助字符串单词粘连拼写错误（Numberof => Number of）） `R-univ-g09702a`
- [ ] 写命令包装/代理层时必须把输出契约与被包装命令严格对齐（相同参数、相同 stdout/stderr 字节、相同退出码），禁止向底层命令注入用户未请求的默认 flag 或额外输出段落。（CLI 包装工具给命令追加未经请求的参数，改变了与原命令的输出契约） `R-rust-g03eef9`
- [ ] 在封装外部二进制文件（grep、tar、sed 等）时，切勿假定其为 GNU 实现；必须优雅地处理非标准退出码/stderr，并回退到直接透传或更简单的调用方式。禁止将供应商特定的退出码语义硬编码为单一的错误路径。（假设外部工具始终为 GNU 版本，未针对非标准行为做回退） `R-rust-g5bcd2b`
- [ ] 写幂等早退守卫（'已存在就 return'）时，必须把用户显式指定的目标参数（版本、路径、ID 等）纳入判断条件；禁止在解析函数返回多段值时用 $null/_/占位符丢弃可能携带语义的段。（早退守卫忽略显式版本参数，导致已装 latest 时无法安装指定版本） `R-univ-g9338e6`
- [ ] 写布尔谓词函数时必须先写一句‘返回 true 的唯一定义’，再让所有早退分支对齐这一定义；禁止在数据/中间值取不到的分支上凭直觉返回默认值（如把缺失当成功）。（布尔辅助函数在空值/失败态上返回相反语义，导致失败状态被误判） `R-univ-g273a6d`
- [ ] 写 uninstall/reset/upgrade 等破坏性或依赖安装状态的命令时，必须先复用已有的 status/health 检查做前置守卫并明确退出；禁止让依赖先前安装产物的代码在空状态下执行。（卸载等破坏性命令未先校验安装状态，直接进入确认与删除流程） `R-univ-g6d5cfb`
- [ ] 写检测二进制是否存在的脚本时必须显式 export PATH 或用绝对路径探测，禁止依赖运行环境自带的 PATH；写完必须在非交互环境（cron/systemd/sh -c）里验证一遍。（脚本 PATH 与服务安装路径不一致导致 command -v 找不到二进制） `R-univ-ga157a7`
- [ ] 写 CLI 过滤选项（如 --symbol/--flag 筛选）时，必须让过滤条件沿整条调用链传递到每一个执行过滤的函数/闭包；禁止只在顶层调用点做过滤而中间层函数保留旧签名。当过滤逻辑出现在多处闭包时，必须收敛为单一过滤结构体再传递。（过滤维度与 CLI 选项未联动：新增过滤参数遗漏中间层过滤函数） `R-rust-ga26b0b`
- [ ] 写面向用户的错误提示/迁移示例时，必须从真实变量名或常量生成或逐字核对示例中的每个标识符；禁止凭记忆手打示例代码片段。（错误提示文本本身含笔误：迁移示例中的变量名与实际不符） `R-rust-ge3d6c3`
- [ ] 写 shell 补全的 flag 列表时必须只放以 '-' 开头的真实选项，禁止把 usage/帮助文本中的位置参数占位符（如 <NAME>）复制进 compgen 的 -W 词表。（shell 补全的 opts 字符串混入了位置参数占位符，导致占位符被当作可补全的 flag） `R-univ-gc93738`
- [ ] 写按枚举变体分发的逻辑时必须用穷尽 match（或 fallback 显式标注 'not checked/n/a'），禁止用 let-else/if-let 把未处理变体折叠进与成功状态不可区分的输出；新增 enum 变体时必须 grep 所有消费该 enum 的分发点并逐一补分支。（枚举匹配只写常用分支，其余变体落入与'已检查'相同渲染，静默跳过且不可区分） `R-rust-g9cba2e`
- [ ] 写“按枚举/来源分发检查”的逻辑时必须覆盖所有变体并对不支持检查的变体输出与成功路径可区分的显式标注（如 upstream n/a），禁止用 `let ... else` 把未知变体静默降级到与正常结果相同的输出；为任何缓存/查找表设计 key 时必须枚举所有能区分实体的维度（scope/host/类型），禁止假设同名即同实体。（match 只解构已知分支，未知分支静默落入与“正常”完全相同的展示路径） `R-rust-g395df1`
- [ ] 写批量/循环处理命令时，必须在循环内继续处理但单独计数 failed，循环结束后任一 failed > 0 就返回非零退出码；禁止把 Err 吞进 skipped/成功计数或无条件返回 Ok。（批量操作把失败当作 skipped，吞掉错误导致命令虚假成功） `R-rust-g7fe0f8`
- [ ] 写接受文件路径参数的代码时，必须在任何 glob/正则/模式展开之前先检查字面路径是否存在并短路处理；禁止把用户路径直接当作模式解释后在空结果时归咎于无关原因（如 gitignore）。（先 glob 展开、后字面路径回退：把含 [brackets] 的真实文件路径当成了匹配模式） `R-rust-gad72b3`
- [ ] 写批处理/重写用户输入的工具时必须保留输入项的顺序、边界标记和重复项，禁止为输出整洁排序、去重或省略 per-item 分隔；当输出与原工具逐字节不等价时必须在 stderr 披露差异。（多文件输出静默丢弃文件边界并重排文件顺序） `R-univ-gc19542`
- [ ] 写'总量受限的分批输出'时，必须区分总量预算与单文件配额，并在第一轮分配后把剩余预算回补给被截断的条目；禁止把总量约束静态拆成固定配额后不再回看剩余量。（批处理输出预算按固定单文件配额切分，小文件场景浪费大量预算） `R-rust-g389d63`
- [ ] 在编写行切分、截断或行计数逻辑时，必须处理所有三种换行约定（LF、CRLF、孤立 CR）——不要使用 `split('\n')` 或假设 LF 坐标的映射。禁止仅基于 `\n`/`\r\n` 进行字节级或行数计算，除非你已经明确验证过输入中不存在孤立的 `\r`。（文本管道按 \n 分行，忽略孤立的 \r（旧 Mac 风格换行），导致大文件只剩截断标记） `R-rust-g7b2ac8`
- [ ] 写解析文件路径参数的 CLI 逻辑时，必须以'参数文件所在的仓库/项目'为锚，而不是以进程 cwd 为锚；禁止在未定位目标文件自身上下文前就基于 cwd 上下文直接拒绝路径。（路径解析锚定当前目录仓库而非目标文件所在仓库） `R-univ-ga25dec`
- [ ] 写接受文件路径参数的 git 相关 CLI 时，必须按每个文件自身解析其所属仓库（在其祖先目录运行 git rev-parse --show-toplevel），禁止假设所有目标都在进程 cwd 的仓库里；当多个文件分属不同仓库时必须显式报错拒绝，而不是默默取第一个或 cwd 的仓库；且必须显式检查 GIT_DIR/GIT_WORK_TREE 等会改变仓库归属判定的环境变量。（CLI 工具假设用户文件永远在当前 cwd 的仓库里） `R-rust-g716091`
- [ ] 写任何截断/限流输出路径时，必须把结构性结尾字符（final newline/分隔符）当作候选内容在 fit 检查前计入预算，禁止把'最后补一个换行'留给隐式下游约定。度量用的尺寸构造必须与实际打印用完全同一函数，禁止 fit 用短版本、打印用长版本。（CLI 输出末尾缺 final newline，与 stderr notice 拼行） `R-rust-g1ad192`
- [ ] 写'根据环境/调用方式生成下游命令'的代码时，必须为每个未识别的分支显式处理（可推断则推断，推断不出则返回可操作错误），禁止在枚举链末尾静默 fallback 到假设默认环境。生成给外部系统（IDE 任务、脚本、crontab）的命令字符串时，必须验证其可执行性或至少 fail-fast。（CLI 通过间接方式（node 直接执行）调用时生成的任务假设了包管理器存在） `R-rust-g99166d`
- [ ] 写逐行坐标/偏移换算时，必须先确定每行的 start 再由 start 推导 end（end = start + length），禁止为不同行写不对称的 if 分支；禁止把 split 出来的空元素当作循环终止条件用 break 跳出。（多行节点逐行偏移时列坐标必须以行首为基准重算） `R-rust-g4bd5ac`
- [ ] 写编排型 wrapper 脚本时必须在入口收集额外参数（如 "${@:2}" 或 "$@"）并转发给所有子命令，禁止只调用固定参数的子命令。写'探测后清理'逻辑时，探测用的匹配模式必须与清理目标完全一致。（Shell 脚本透传用户参数被静默丢弃，glob 探测与清理路径不一致） `R-univ-g64b6ee`
- [ ] 写依赖命令输出做 grep/文本匹配的 shell 脚本时，必须在入口固定 LANG/LC_ALL（程序化解析用 LC_ALL=C），禁止假设用户环境是英文 locale 或用错误消息文本判断执行结果。（脚本依赖本地化输出解析，未固定 LANG 导致非英文环境下架构检测失败） `R-univ-ga380ef`
- [ ] 写平台相关代码（信号、进程 API、路径、终端控制）时，必须用 #[cfg(...)] 编译期属性和 [target.'cfg(...)'.dependencies] 门控，禁止用 cfg!() 运行时布尔判断来'跳过'平台不兼容代码。跨平台 CLI 需要在每个目标平台真实编译/测试（CI 矩阵），禁止只在本机平台验证后发布。（依赖 POSIX 信号的优雅关闭逻辑未经 cfg 门控直接编译进全平台代码） `R-rust-g4027e0`
- [ ] 写跨平台 Rust 时，凡引用平台专属 crate（libc 等）或 std::os::{unix,windows} 的代码，必须整段用 #[cfg] 属性排除并封装成按平台别名的同名函数；禁止用 cfg!(...) 的运行时 if/else 去包裹平台专属 API，也禁止用可变变量赋值来模拟编译期平台分支。（cfg!(target_os) 运行时分支包裹编译期平台专属代码导致非目标平台编译失败） `R-rust-g8fc606`
- [ ] 写平台专属 API 调用时必须用 #[cfg(target_os / unix)] 属性做编译期门控，禁止用 cfg!() 运行时 if 包裹；由平台门控推导出的状态变量必须单独用 cfg!(...) 初始化，禁止塞进同一个运行时 if 分支。（用运行时 cfg!() 包裹平台专属 API，而不是编译期 #[cfg] 门控） `R-rust-g11b268`
- [ ] 写 CLI 错误处理时必须用非零退出码（process::exit(非0) 或返回 Result）+ stderr，禁止只用 println/return——那会让调用方误判成功；禁止为打印文本而 spawn shell 子进程（echo/cat 等内建命令），直接用语言原语。（CLI 错误路径用 println+return 而非非零退出码，调用方无法感知失败） `R-rust-g747822`
- [ ] 写依赖用户机器系统配置（默认应用、关联协议、环境变量、注册表）的代码时，必须提供降级路径；禁止假设系统默认配置必然存在且有效。（bat 启动器硬编码依赖系统默认浏览器，缺少兜底路径） `R-univ-g7b7b12`
- [ ] 写 README 中的命令行示例时，必须逐字对照程序真实的参数解析定义（argparse/click/clap 等），禁止凭记忆手写含子命令和全局选项组合的调用；若可行，必须为 README 示例写一条可执行的验证测试。（README 手写命令行示例与真实 CLI 参数解析顺序不符） `R-univ-g7d8d21`
- [ ] 写 shell 的 sed/awk 替换时，把外部输入插入 replacement 前必须先转义 & 和 \（先转 \ 再转 &）；禁止把未处理的变量直接内插进替换表达式。能用 shell 原生参数替换（${var//pat/rep}）就不要用 sed 做插值。（sed 替换时未转义特殊字符（& 与 \）导致注入/报错） `R-univ-g98bb63`
- [ ] 写 CLI 输出到 stdout 时必须用返回 Result 的 write!/flush! 并显式处理 broken pipe（视为正常退出 exit 0），禁止用 print!/println! 假设 stdout 永远不会失败。（CLI 下游进程提前退出时，print! 静默丢失 SIGPIPE 导致随机 Broken pipe 报错） `R-rust-g212294`

## cli, concurrency
- [ ] When chaining external calls (APIs, subprocesses) as one logical step, enforce a shared timeout budget for the whole chain, not just individual calls. If the budget is spent, skip remaining calls.（Shared Timeout Budget for Sequential External Calls） `R-rust-ged2b8c`
- [ ] 在调用 `/bin/sh` 而非 bash 时，必须仅使用 POSIX 兼容的语法（禁止使用 `kill --`、`[[ ]]`、`local`）；在生成杀死进程的代码时，禁止通过 `2>/dev/null` 或 `let _ =` 掩盖 shell/进程的错误 —— 仅将错误重定向用于允许失败的良性的尽力而为的清理操作，且必须配有替代方案（如直接使用 `child.kill()`）。（假设 /bin/sh 是 bash：kill -- 在 dash 中不受支持，导致进程组清理悄悄失效） `R-rust-g9e4d18`
- [ ] 写终止/回收子进程的代码时，必须先带超时地 drain 其 stdout/stderr 读端到 EOF 再 kill，禁止拿到 exit status 或直接 abort reader 任务后就认为输出完整。对流式字节缓冲做大小截断时必须回退到 UTF-8 字符边界并设置截断标志。（杀掉子进程前未 drain 其输出管道，导致终端输出被截断丢失） `R-rust-gfdcb35`
- [ ] 写有『低层终止/错误信号』和『高层业务成功证据』两条判定的系统时，必须让低层信号携带细粒度分类（死因/终止类型），并且把依赖该信号的不可逆状态累积（重试计数、熔断）推迟到高层证据验证之后再记账；禁止用退出码或进程是否被杀作为最终失败结论、禁止让纯文本的成功声明绕过失败记账。（把『进程被终止』当成『迭代失败』，忽略业务语义上已成功的信号） `R-rust-g4ca1d8`
- [ ] 写基于子进程 stdout 的协议匹配时，必须将匹配锚定到行首（只允许 ANSI/空白/装饰前缀），禁止对协议消息用无锚点的 contains/substring 判断控制流；能用结构化通道（退出码、文件、JSON 行）确认事件时禁止解析人类可读文本。（在进程输出上用 contains 匹配协议消息会把“提及”误当“信号”） `R-rust-g99953e`
- [ ] 写包含平台专属 API（std::os::unix、creation_flags 等）的函数时必须加 #[cfg(target_family/OS)] 条件编译属性；禁止假设当前编译通过的 target 等于项目声明的全部支持平台。（平台专属函数未加 #[cfg] 条件编译，跨平台项目只在一侧编译） `R-rust-g895e03`

## cli, concurrency, config
- [ ] 写把外部输入（CLI 参数、配置、请求字段）用于乘法、容量、数量分配的代码时，必须先做语义上限校验且运算用 checked_mul/saturating 系列方法，禁止把'解析器通过了类型检查'当作'值可以安全参与运算'。（数值参数未经上限校验直接参与容量计算/资源分配，导致溢出 panic 或资源耗尽） `R-rust-g8e9b96`
- [ ] 写循环/调度器时，遇到'达到上限'类终止原因必须延迟到本轮产出（事件、输出）解析完成后再决定退出，禁止在上限判定处 early return 而跳过本轮信号处理；同时 defer 期间必须禁止启动任何新工作单元（worker/wave）。（预算终止先于本轮完成判定提前 return，掩盖最后一次迭代的成功） `R-rust-gf1dfb2`

## cli, concurrency, config, gateway, im-channel, plugin-system, security, storage, testing, ui
- [ ] 写静态校验/解析器时必须先归一化所有已证明等价的形态（辅助函数、管道过滤器、结果选择器）再做匹配，禁止把单一正则分支当作唯一合法形态并在不匹配时直接放弃追踪；当被校验的字符串会传给远端解释器（ssh/sh -s/eval）时必须跨越边界追踪其 argv，禁止只在本地语法层面下结论。（Static analyzers must trace printed values across output filters and interpreter boundaries (SSH argv)） `R-electron-ge03aff`

## cli, concurrency, config, im-channel, plugin-system, testing, ui
- [ ] 写测试时必须先列出测试依赖的运行环境前提（权限、路径格式、locale、环境变量），缺失就显式 skip 并说明原因；禁止对环境相关值（盘符大小写、绝对路径、权限可见的输出）做字节级相等断言，改断言语义不变量。（Platform tests must guard environment-dependent preconditions (elevation, path case)） `R-electron-g566f28`

## cli, concurrency, gateway
- [ ] 写轮询/重试循环时必须把共享 deadline clamp（min）到循环内每一个 await 的超时上，且 deadline 到期后禁止再执行 spawn 等副作用操作；禁止用固定 per-probe 超时冒充总预算，或让被调方回退到自身更长的默认超时。（readiness 轮询的每次探针超时未受总 deadline 约束，启动等待可无限延长） `R-rust-gea3b9d`
- [ ] 写修改 fd 状态标志（fcntl_setfl / O_NONBLOCK）的代码时，必须先确认目标 fd 是否与其他句柄（dup2 的 stdin/stdout/stderr、继承的 fd）共享文件描述；禁止假设标志只作用于单个 fd。凡是把标准流改为非阻塞的代码，必须在写入出口统一处理 WouldBlock/EAGAIN，禁止对 write 用 .expect()/.unwrap()。（对 stdin 设置 O_NONBLOCK 经由共享文件描述意外污染 stdout，导致大量输出时 EAGAIN panic） `R-rust-gbb16e5`
- [ ] 写 fan-out + fallback 的聚合逻辑时必须跟踪失败计数并定义'全部失败'的返回语义（通常应返回 Err）；禁止把所有子任务错误一律降级成 warning 后返回空成功结果。（扇出聚合层吞掉全部失败：部分失败降级必须保留『全失败即失败』语义） `R-rust-g0301a0`
- [ ] 写多步执行管道时，必须用 Result/? 让第一个错误中止并向最外层传播，禁止 catch/忽略后继续执行再统一返回成功。CLI 与服务器对外结果必须保留子进程的退出码和终止信号，禁止把它们归一成布尔成功值。（管道失败被吞掉：错误未向上传播导致 CLI/服务器虚假报告成功） `R-rust-g056f78`

## cli, concurrency, im-channel
- [ ] 写任何'向交互式进程自动写入'的代码时，必须先建立可验证的'对端就绪证据'（状态文件、屏幕内容、协议握手），未满足时持有并重试，禁止把'字节写入成功'当作业务送达。判定外部状态用的 HOME/env 解析必须收敛为一个共享函数并在 spawn 前锁定决策，禁止各处复制解析逻辑或在 spawn 之后才做判定。（自动化投递在无头 PTY 中盲写：未检测对端 TUI 是否处于可接收输入状态就写入并标记 accepted） `R-rust-gcc0498`
- [ ] 写子进程/流式输出的超时与关闭逻辑时，必须按输出协议区分'结束'的判定方式（显式终态消息 vs 输出静默），禁止用单个硬编码静默宽限定时器套用所有格式；引入与协议相关的超时常量时必须在命名和分支条件中体现协议限定。（进程关闭宽限期被硬编码为对所有输出格式生效，误杀需要安静期发出终态事件的流式后端） `R-rust-gc6d7a9`

## cli, concurrency, im-channel, performance, plugin-system, release, storage
- [ ] 调用返回 `Promise<T | undefined>` 或 `{ failure? }` 的安装/初始化函数时必须检查返回值并对 undefined/failure 分支处理，禁止丢弃返回值后直接报告成功；含可选子组件（native binary、plugin、sidecar）的安装器必须为每个降级路径输出显式警告，禁止让失败信息淹没在成功日志里。（Installer ignores its own hydration result, so a missing native binary fails silently） `R-rust-g294ae9`

## cli, concurrency, performance
- [ ] 写依赖升级 PR 时必须审查项目中所有绕过该库的 workaround/手写底层代码，检查新版是否已有原生替代并迁移，禁止原样保留；写持有输入锁的 async 事件流时必须避免任何会触发同步终端查询（光标位置、clear 等 TTY 问答）的路径，事件循环收到消息后必须 try_recv 排空队列批量渲染，禁止逐条渲染。（TUI 依赖升级后手写 ANSI 滚动逻辑被库新特性取代，且未排查与 EventStream 的锁竞争） `R-rust-g3eef22`
- [ ] 写 TUI/终端渲染代码时，必须检查所用 API 是否会同步查询终端状态（光标位置等）并与事件输入流共享锁；禁止在每条输出的热路径上调用会 clear/查询光标的 API，禁止逐条渲染突发消息而不是批量 drain 后一次渲染。（TUI 渲染路径调用会查询光标位置的 API，与持有输入锁的 EventStream 死锁） `R-rust-g167968`
- [ ] 凡是用户可控的数值会被用于内存分配、乘法容量计算或线程/进程创建时，必须在解析入口加上限校验，禁止只做类型/非零校验后直接信任；对 OS 资源调用（spawn、allocate）禁止裸 unwrap/panic，必须映射为用户可读错误。（Unbounded user-supplied numeric parameter fed directly into allocation/thread-spawn causes panic instead of usage error） `R-rust-gac23f4`

## cli, concurrency, plugin-system
- [ ] 写'运行外部子进程树'的代码时，必须为每个进程组建立父进程死亡时的 lifeline（close-on-exec 管道/FIFO + 守卫进程），禁止只依赖 'try_wait + 超时 kill' 来清理；并要求回归测试用真实信号（SIGTERM 和 SIGKILL）验证孙进程被终止，而不是只看直接子进程退出码。（杀掉父进程只杀了直接子进程：无 lifeline 的进程组会在 Ctrl-C/超时后留下孤儿孙进程） `R-rust-gddfb3b`

## cli, concurrency, release
- [ ] 写进程/服务重启逻辑时，必须轮询资源状态（端口释放、健康检查/ping、进程存活）代替固定 sleep；禁止对 spawn 的后台进程设置 Stdio::null() 而不留日志文件；禁止在未收到可验证的存活信号前打印成功消息。推断实体类别时必须用显式类型/kind 字段，禁止用 size==0、len==0 等代理值猜。（用固定 sleep 协调进程生命周期，并把子进程 stdio 置空掩盖失败） `R-rust-g066cb1`

## cli, concurrency, storage
- [ ] 写 acquire 后需要 release 的外部资源（进程/会话/锁/临时环境）时，必须用 RAII guard/defer 绑定到作用域，禁止把清理写在函数末尾的条件分支里。写共享状态文件时必须用 tmp+rename 原子写，禁止对最终路径直接覆盖写。（外部资源清理与状态文件写入必须原子化并覆盖错误路径） `R-rust-g9fad56`

## cli, concurrency, testing
- [ ] 写 tokio 信号等待（ctrl_c / signal.recv）时必须处理 Err/None 返回并降级为 pending，禁止把 signal.await 的 Err 当作收到退出信号；写依赖 TTY/控制台的逻辑时必须考虑无控制台的 headless/CI 环境。（signal::ctrl_c() 在无控制台进程返回 Err，select 后静默提前退出） `R-rust-g63e47a`
- [ ] 写 async 锁时必须遵循'取完即放'：凡 lock().await 之后跟着其他 .await 的，必须把临界区收窄到一条取出表达式中；禁止让 guard 存活跨过任何 .await（tokio::sync::Mutex 也不行）。给下游 CLI/解析器拼参数时必须按子命令/ schema 过滤 flags，禁止把统一参数盲传给所有入口。测试读写 std::env 等进程全局状态时必须串行或合并进一个测试。（在 async 中持有 Mutex guard 跨越 .await：长任务把锁占死，取消/并发入口全部阻塞） `R-rust-g121519`
- [ ] 写 CI/测试中的容器编排时，必须给 compose 项目名、网络名、宿主端口、临时路径加 run 唯一标识并动态分配端口；禁止在任何代码或 filter 中硬编码项目名/端口常量，发现实际端口必须通过 API（如 docker compose port）而非假定默认值。（CI 中 Docker Compose 测试栈使用固定项目名与固定端口，并发/污染环境下互相冲突） `R-univ-g3ad070`
- [ ] 在实现 CI-gating CLI 标志（如 --fail-on）时，必须将新的输出类别接入退出码计算路径，禁止让报告分支跳过计算 exit code 的路径。当函数同时负责“渲染报告”和“产生门控信号”时，必须返回一个机器可读的信号，供所有调用方通过 gate builder 进行处理，而不允许只返回显示文本。（新的输出分支（跨仓库目标）未接入失败门控路径，导致 --fail-on 静默通过） `R-rust-gbb400d`

## cli, config
- [ ] 写模板/DSL 时必须让表达式返回引擎的原生数据结构（列表、字典），禁止用字符串拼接制造 JSON/YAML/Python 字面量再期望它被解析为集合；凡是要 for 遍历的值，先确认它的运行时类型是容器不是 string。（模板里手工拼字符串模拟数据结构，Jinja2 native 模式下变成真字符串） `R-univ-g6e2bf2`
- [ ] 写依赖外部 SaaS/云 API 的代码时，必须避免硬编码易被废弃的资源端点和响应字段，必须对空返回集合和用户输入做带 actionable 报错的校验；禁止假设第三方 API 形状永不改变。（依赖外部云 API 的已废弃端点做发现，未做空响应与用户输入校验） `R-univ-g2e5266`
- [ ] 写幂等 CLI/脚本时，必须把『目标状态已满足、无需操作』视为成功（exit 0）；禁止将『未发生变更』编码为非零退出码。（CLI 等幂等场景下应返回成功退出码而非失败码） `R-univ-g020f06`
- [ ] 写跨平台配置/数据文件路径时，必须以文档承诺的路径为准并显式列出候选顺序，禁止把平台库 API（dirs、xdg、AppData 等）的返回值当作默认路径直接返回而不与文档核对。文档中写死的任何路径必须有对应测试锁定。（文档承诺的配置路径被 platform API 静默替换） `R-rust-gf3df1d`
- [ ] 写代码生成/构建配置时必须先确认每个条目的产物在仓库中存在且被引用，禁止保留指向远程 URL 的 schema 或数据源条目；删除生成代码时必须同步删除对应配置。（代码生成器配置里残留指向远程 URL 的无用 schema 条目，阻塞内网/离线开发） `R-univ-g61b502`
- [ ] 写 shell 安装/引导脚本时，禁止把安装逻辑复制进多个文件（抽成共享函数或单一脚本），禁止 curl/wget 不带 --connect-timeout/--max-time，禁止在非函数作用域使用 local，禁止依赖 snap 等非必需渠道作为唯一回退。（安装脚本重复维护导致 local 关键字泄漏到函数外、网络命令无超时、依赖 snap 等不可靠回退） `R-univ-g0eae52`
- [ ] 写调用 apt/dnf/dpkg 等共享锁包管理器的脚本时必须设置锁等待超时（如 -o DPkg::Lock::Timeout=N），禁止用 `|| true` 吞掉失败后不验证目标产物是否真的存在；任何'尝试安装'后必须跟 command -v 复检加用户空间 fallback。（安装脚本调用系统包管理器时未设置锁超时且不检查失败结果） `R-univ-g47a278`
- [ ] 写安装/引导脚本时必须假设目标机器无管理员权限：任何 sudo/winget/choco 调用前先探测权限并给用户级 fallback；禁止对安装命令用 || true、2>$null、Out-Null 之类静默吞错而不检查安装是否真的成功；安装到用户目录的工具必须同步加进 PATH 刷新列表。（安装脚本假设 root/winget 权限可用且 PATH 静态，无权限时静默失败） `R-univ-g584860`
- [ ] 写受 boolean flag 控制的功能路径时，必须在函数入口用 early return 把'关闭'分支整体短路，禁止把 flag 判断下推到取值表达式里而让该功能的校验/副作用在分支外照常执行。（Feature flag 未提前短路导致跳过路径仍执行无关校验） `R-rust-gc4e848`
- [ ] 写平台相关的字符串解析（路径、命令行）时必须抽成单一共享函数供所有入口复用，禁止在多个调用点重复内联调用平台不敏感的库函数（如 shell_words::split）；修复某入口的跨平台 bug 后必须搜索同一输入的所有解析点。（Windows 路径被 POSIX shell 分词吃掉反斜杠：同一输入多处重复解析） `R-rust-gd1b1ec`
- [ ] 写全局单例的 getter 时必须区分‘读取’与‘初始化’——禁止在 getter 里用 get_or_init 把默认值锁进 cell；写 setter 时禁止用 .ok()/let _ = 吞掉 set 的 Err，一次性的 set 失败必须 panic 或显式上报。（get_or_init 在配置就绪前初始化全局单例，把默认值永久锁死并静默丢弃 CLI 选项） `R-rust-g77b5de`
- [ ] 写跨平台 spawn/exec 调用包管理器安装的 CLI（bun/npm/pnpm 等）时，必须在 Windows 分支解析 .cmd 垫片背后的真实 .exe 并直接调用，且必须带解析失败兜底；禁止假设垫片名与原生二进制行为等价、禁止向垫片透传含 cmd.exe 特殊字符（: & | % 等）的参数。（Windows 下通过 .cmd 垫片调用工具链可执行文件会踩平台专属参数校验） `R-go-gd37a82`
- [ ] 写诊断/修复建议文案时必须用运行时实际值插值，禁止在常量字符串里硬编码示例路径或该场景下不可执行的命令；给出修复建议前必须确认该建议在当前模式/权限下真的可行。（Doctor 提示引用硬编码的示例路径与不可用的修复命令） `R-rust-gd30fab`
- [ ] 写 doctor/diagnose/audit 这类自检命令时，必须把'被检输入加载失败'作为一条报告发现返回（结构化输出 + 退出码 1），禁止用 `?` 或 panic 在产出报告之前直接退出。（诊断/自检命令在配置加载失败时应把错误作为报告产出，而不是直接退出） `R-rust-gd9452c`
- [ ] 写 Windows 命令行拼接（注册表 Run、计划任务、shell、第三方启动库）时，必须对每个插值的路径/参数套用 MSVCRT 引号规则（含空格加引号、引号前反斜杠翻倍、结尾反斜杠翻倍），禁止假设库函数会替你转义；能用接收 argv 数组的 API 就禁止手拼单条命令行字符串。（Windows 命令行拼路径未按 MSVCRT 规则加引号：含空格路径被按空格截断，自启动只在用户机器上静默失效） `R-rust-g2d1612`
- [ ] 写基于输入做启发式推断（如 smart case、自动检测）的代码时，必须在输入被规范化/展开/folding 之前采样原始输入，禁止用变换后的中间表示做决策；禁止让单个子句的内联开关提升为影响所有子句的全局设置。（内联正则标志 (?i) 会污染智能大小写推断，导致 --and 其他子句意外变成大小写敏感） `R-rust-g7984c3`
- [ ] 凡是对用户输入或外部数据做算术运算，必须使用 checked_add/checked_mul（或 saturating/wrapping 并显式说明语义），禁止对可变大小的数值用裸 * / + 并假设『单个值已校验所以组合也安全』。（解析外部输入后的整数乘法必须用 checked_mul 而非裸 *） `R-rust-g4c06d1`
- [ ] 写语法/源码属性检测（如'是否含大写'）时必须在未经转换的原始解析树（AST）上进行，禁止在已应用语义变换（case-fold、展开、规范化）的中间表示（HIR/IR）上检测源码层属性。（Smart-case 判定不应基于 case-fold 后的 HIR，而应基于原始 AST 字面量） `R-rust-gd8e87a`
- [ ] 写安装/初始化/迁移脚本时必须先查询目标系统的当前状态并按状态分支，禁止无条件执行有副作用的 install/setup 命令；每次修复须为"重复执行"路径补一个用例。（幂等安装脚本重复执行不可重入的安装命令） `R-univ-ga90bb7`
- [ ] 写 CLI flag 的废弃/拒绝逻辑时，必须挂在参数解析器（value_parser/validator）里让每次出现都触发，禁止在解析完成后只校验最终值；为带覆盖语义的 flag 写测试时必须包含"非法值 + 后续合法值"的组合。（向后兼容的拒绝必须在参数解析时逐次生效，而不是解析后在使用点检查） `R-rust-gc50474`
- [ ] 写依赖 pin/版本解析逻辑时，必须同时维护"我引用的每个外部符号/模块在哪个版本引入"的清单，并在运行昂贵构建前先做廉价存在性预检，失败时输出模块名、引入版本和修复命令；禁止把兼容性校验推迟给下游构建工具，禁止让诊断命令只检查工具不检查被 pin 的依赖内容。（预检缺失依赖版本：在昂贵构建前验证 pin 与所需模块的兼容性） `R-rust-g5f8353`
- [ ] 写「生成后再校验数量匹配」的逻辑时，必须先物化出实际列表再用其真实长度校验，禁止在生成前用 size_hint/预估长度代替；凡是预估长度与实际结果之间隔着变换（乘积、过滤、展开）时，预估必然不可信。（预计算参数数量与实际展开数量不一致：校验应基于物化结果而非提前估算） `R-rust-g1fddf5`
- [ ] 写接受数值的 CLI/API 参数时必须在解析入口显式声明语义范围（如 range(1..)），禁止让下游算术（n-1、切片、除法）成为边界的唯一防线；修复边界 bug 时必须补一个用 0/负值/边界值触发的守卫测试。（CLI 数值参数只在下游算术处隐式假设 >=1，边界值 0 未在入口校验） `R-rust-g184ee8`
- [ ] 新增参与既有成对/逐项协议（N 对 N 匹配）的条目类别时，必须审计所有按条目数量做的校验和循环并把新类别计入；禁止让校验只统计原始字面集合。（参数数量校验遗漏隐藏的附加项：reference 也计入 N 对 N 校验） `R-rust-gb17956`
- [ ] 写枚举到数值的转换（as u8/as i8 等）时必须先核对协议/FFI 对该数值的符号和宽度约定，并在枚举上声明 #[repr(T)]；禁止在 Display/serde 等对外序列化代码中凭直觉裸 cast。（Display 实现中 as u8 转换把枚举序列化成错误数值） `R-rust-ga15490`
- [ ] 写 shell 条件安装/条件初始化时，必须先确认检查函数返回值的语义（成功=已存在还是=缺失），禁止凭直觉用 `&&`/`||`，优先写成 `if ! command -v X; then ...` 的显式否定形式。（Shell 中把「存在性检查」误写成「失败时分支」：check_cmd X && { 安装 } 逻辑反了） `R-univ-gd3e842`
- [ ] 写 shell 条件分支时必须让『做事的代码』位于语义正确的分支，并用一个最小冒烟测试走通 if 和 else 两条路径；禁止只写单侧分支就把失败处理逻辑留在永远不可达的位置。（条件分支缺少 else：前置检查通过后的处理逻辑从未执行） `R-univ-ge0ec5d`
- [ ] 写 shell 脚本时必须记住：变量存命令必须用 `$VAR` 展开（或 eval/数组）才能执行，函数调用结果用 `if func; then` 或 `$?` 判断，顶层脚本禁止 `return`、禁止引用函数内 `local` 变量；禁止把函数名/变量名直接放进 `[[ ]]` 当值比较。（Shell 脚本中把命令名当函数结果比较、裸写命令字符串未加 $ 展开） `R-univ-g85814e`
- [ ] 写"修改外部系统状态"的代码时，必须让每个变更分支（创建、更新、删除）都设置同一个同步标记或触发同一个 sync 动作；禁止只在新增/写入分支后调用 reload/apply/invalidate 而遗漏删除分支。（删除 systemd 单元文件后忘记 daemon-reload，僵尸定时器继续触发） `R-univ-g5a84a9`
- [ ] 写 set -euo pipefail 脚本时，必须对每个'状态查询/枚举类'命令（shopt -p、grep、git config --get 等）加 `|| true` 或显式处理非零退出；禁止假设其非零返回一定是异常。写 npm install -g / corepack 等全局安装命令时，必须先确认目标目录的所有者（Node 安装方式决定），禁止默认以普通用户执行。（set -e 下把'查询类命令的正常非零退出'当错误，权限上下文错配导致 npm/corepack 装错位置） `R-univ-gf166df`
- [ ] 写幂等安装/初始化脚本时必须先捕获退出码、只对明确表示"已存在/已完成"的输出放行并重新抛出其他错误，禁止用 `|| true`、`grep -v already` 或忽略管道退出码来"实现幂等"；能查状态（list/sentinel/版本号）就不要解析报错文本。（幂等性用 `|| true` / grep 过滤实现，吞掉了真实失败） `R-univ-gfa8b2b`
- [ ] 写环境变量到配置键的映射时，必须先核对配置键的真实格式并保证映射可逆；禁止对单个键做 split/分隔符转换，也禁止为个别不匹配的键加特例而非修映射规则本身。新增配置 builder 时必须接入共享的配置来源，不要自己另拼一份。（环境变量名转换用分隔符 split 与配置键约定不一致，导致多词配置项被静默忽略） `R-rust-g1f4568`
- [ ] 写嵌套在 JSON/YAML 等配置里的 shell 命令时必须优先用单引号包裹 shell 参数以消除转义层，禁止在配置字符串里写需要 \" 转义的嵌套双引号；含变量插值时先单测命令原文。（JSON 内嵌 shell 命令的引号转义错误导致变量展开失败） `R-univ-g3ff191`
- [ ] 写 CLI/配置参数解析时，必须枚举所有能推导该参数的信息源（显式参数、持久化状态、兄弟参数映射）并按优先级串联，禁止在有唯一映射关系的兄弟参数存在时直接落到默认值兜底。（CLI 参数解析忽略了派生参数间的依赖：model 未参与 provider 推断） `R-rust-gaf743c`
- [ ] 写 `VAR=value cmd` 环境前缀时，赋值必须紧邻最终命令之前，中间不得插入 nohup/setsid/timeout 等 wrapper；禁止把赋值前缀放到任何 wrapper 命令之后。（环境变量赋值放在 nohup 之后不会生效，被当作 nohup 的参数而非 shell 环境注入） `R-univ-ge00596`
- [ ] 在 `set -u`/pipefail 的 shell 脚本中写会被多处读取的变量时，必须在作用域开头无条件初始化默认值，禁止把赋值留给某个条件分支或假设调用环境已存在该配置。（条件分支内赋值的全局变量在 set -u 下因首次运行缺配置而 unbound） `R-univ-g143d64`
- [ ] 写包含自然语言文案的 shell heredoc 时，必须用 IFS= read -r -d '' VAR <<'EOF' || true 读入，禁止用 VAR=$(cat <<'EOF' … EOF) 这种命令替换包裹形式；写目标为 macOS 默认环境的 shell 脚本时，必须以 bash 3.2 为兼容基线，禁止使用任何 bash 4+ 才能解析的嵌套展开/引号结构。（quoted heredoc 在 $( ) 内被 bash 3.2 的引号追踪破坏，单引号奇偶数导致 unexpected EOF） `R-univ-g5dd2ae`
- [ ] 写 CLI 选项或配置的 fallback 行为时，必须在代码中实现显式 try/except 回退并让 help 文本、README 同步描述同一条回退链；禁止让文档/help 成为与实现脱节的手工副本。（CLI fallback 行为在 help 文本与文档中描述不一致） `R-univ-g4c2858`
- [ ] 写需要按版本/平台分支切换多个 CLI 参数时，必须用返回完整参数列表的 inline 函数或 constexpr 数组；禁止用会展开成逗号分隔多 token 的 #define 去拼参数数组，禁止在 #define 的值里出现 `=` 等运算符，且两个分支必须让 CI 各编译一次。（用宏拼接多个 CLI 参数导致非 v5 分支产生 `= --config` 残留且绕过类型/数组元素语义） `R-cpp-gbf823c`
- [ ] 写 uninstall/teardown/cleanup 逻辑时必须把'删除程序'与'删除用户数据/配置'分离为独立可选项，且默认倾向保留用户数据；禁止用 ParamStr(N)/argv[N] 位置索引判断 flag，必须用统一的参数解析。（卸载流程硬编码破坏性清理，无保留配置的选项） `R-univ-gc8d96f`
- [ ] 写脚手架、代码生成器或任何用字符串路径读写模板文件的代码时，必须把文件名提取为与模板目录同源的常量或 manifest，并加守卫测试验证被引用路径真实存在；禁止在重命名/重写模板文件时只改文件本身而不 grep 所有对该文件名字面量的引用。（脚手架/代码生成器中引用的文件名与模板实际产物不一致） `R-univ-ge744af`
- [ ] 写过滤器/匹配器时必须让每个规则维度显式声明并使用其匹配目标（全路径、目录名、文件名、stem），禁止在多个维度间复用顺手变量；改字段语义时必须同步更新匹配输入和文档注释。（全局 include/exclude 过滤器误用 stem 而非完整相对路径，匹配语义与用户预期不符） `R-rust-g864471`
- [ ] 写 CLI 选项互斥/分组约束时必须引用真正构成互斥关系的那个选项本体，禁止凭记忆从同族近似命名的选项里挑字符串；约束条件必须有对应的守卫测试验证冲突真的会被拒绝。（clap 互斥约束写错目标：conflicts_with 指向不存在的选项而非真正的互斥对） `R-rust-g05a75a`
- [ ] 写『某标记/引用是否已存在』的检测函数时，必须按消费方的真实解析语义选择匹配粒度（子串 vs 整行），并为每个消费方单独定义谓词；禁止把为某一文件格式写的匹配规则当作通用谓词复用到解析行为不同的其他文件。（检测谓词跨消费方复用：AGENTS.md 的整行匹配被错误应用到 CLAUDE.md） `R-rust-gddb460`
- [ ] 写跨平台可执行文件查找逻辑时，必须区分「文件存在」和「目标进程能 spawn 它」：在 Windows 上遇到 .cmd/.bat shim 必须解析到其背后的原生二进制或返回 None 走回退路径；禁止把 PATH/npm 全局目录下的 shim 路径直接传给 Node child_process.spawn 等会校验可执行格式的下游。候选列表禁止把 .cmd/.bat 排在对应 .exe 之前。（Windows 下把 .cmd shim 路径交给 Node child_process.spawn 会 spawn EINVAL） `R-rust-g86bdca`
- [ ] 写守卫/前置条件检查时，对枚举值、状态名、字符串标识符必须用 allowlist 成员判断（-notin / !includes），禁止用 >、<、-gt 等关系运算符做"严格程度"比较；写版本/数值比较时必须确认比较对象是有序类型。（用 -gt 比较枚举字符串导致执行策略守卫误判/漏判） `R-univ-g91a2a2`
- [ ] 写环境/架构检测时必须查询目标环境本身的标准 API（如 Is64BitOperatingSystem），禁止用进程自身指标（指针宽度、sizeof、sys.maxsize）间接推断环境；若意图是查进程，必须显式用对应的进程级 API 并注明。（用进程指针宽度推断操作系统位数：进程位数 ≠ 系统位数） `R-univ-gd3baf0`
- [ ] 写'按名称查询已安装/缓存实体'的逻辑时，必须把查询到的记录与其来源（bucket/registry/repo）绑定校验，禁止假设名称唯一或来源一致。（scoop-info 显示已安装应用信息时未校验应用实际来自哪个 bucket） `R-univ-gbedd49`
- [ ] 把有序列表逐项 prepend/insert(0) 到累积变量时，必须先反转遍历顺序（或改为 append），禁止直接按声明顺序 prepend；凡是 fold 方向与目标顺序叠加的操作都要显式推演最终顺序。（PATH 追加顺序未考虑 prepend 语义导致条目实际顺序反转） `R-univ-gb7ee79`
- [ ] 写 PowerShell switch 且分支是互斥赋值/返回时，每个分支必须显式加 Break，或改用 if/elseif、hashtable 查表；禁止假设 switch 分支天然互斥。（PowerShell switch 分支缺 Break 导致 fall-through 覆盖返回值） `R-univ-gdcd12d`
- [ ] 写会被序列化成 JSON/YAML 且需要可 diff、可哈希、可入版本库的输出时，必须用显式有序结构（OrderedDictionary / PSCustomObject / 排序键），禁止依赖 hashtable/dict 的默认枚举顺序；同时记住单进程内测试无法暴露哈希种子随机化，必须跨进程验证确定性。（PowerShell 逐键赋值的 hashtable 枚举顺序受每进程随机哈希种子影响，序列化输出不确定） `R-univ-gfa5e74`
- [ ] 写条件分支引用外部模块函数时，必须让被调用函数在自己所在文件内保证依赖已加载（懒加载或统一入口加载）；禁止依赖各调用入口各自 import，禁止在并行/runspace 隔离环境中用文件级 import 传递函数定义。（函数依赖延迟加载的脚本模块，条件分支路径绕过加载点） `R-univ-ge810cf`
- [ ] 写 bash 条件判断时必须统一使用 `[[ ]]`（或全脚本统一 POSIX `[` 且每个变量加引号），禁止 `[ ]` 与 `[[ ]]` 混用、禁止 `[ ]` 内出现未加引号的变量。（POSIX [ ] 配合未引用变量做数值/字符串比较，遇到空值或多个词时条件判断崩坏） `R-univ-g8434ba`
- [ ] 写任何手动的 argv/参数预扫描时必须判断下一个 token 是否 flag-like（`-` 开头且非单个 `-`），flag-like 时视为缺值而不是吞为选项值；禁止让自研预解析层的语义与底层解析器（clap/argparse）不一致。能用解析器原生能力（如 `--flag=value`、`allow_hyphen_values=false` 默认行为）就不要手写扫描。（手写 CLI 参数预扫描时把下一个 flag 当成选项值吞掉） `R-rust-g4425ab`
- [ ] 写 CLI/配置解析时必须让显式指定的最具体参数（文件路径）优先于一般参数（目录）和默认回退；禁止用目录派生值覆盖用户显式输入。（显式指定的配置文件路径被忽略，反推出目录覆盖了用户输入） `R-rust-g8394b0`
- [ ] 写过滤/匹配 DSL 或 manifest 行的逻辑时，必须复用已有的 parser/解析函数对结构化字段判断，禁止用 trim、starts_with 等原始字符串匹配重新近似解析语义；如需暴露内部解析函数，把 parser 的私有函数改为 pub 而不是抄一份。（手工前缀匹配复制解析逻辑，忽视真实分隔符变体） `R-rust-g452ec2`
- [ ] 写批量循环处理外部/配置输入时，必须先确定整体失败还是部分结果（部分结果则用跳过+警告，且与代码库中同一错误类的既有策略一致），禁止在逐项循环体内用 ? 把单条可跳过的失败升级为整体错误；跨版本共享的配置文件必须按'可能含当前版本不认识的字段'设计所有读取路径。（共享辅助函数在逐项循环中用 ? 返回单条失败，把可跳过的局部未知项升级成整条命令失败） `R-rust-gd4e9d2`
- [ ] 写接受用户提供的 pattern/正则/路径等可解析输入的 CLI 参数时，必须在解析边界立即解析并把错误返回给用户（报错需回显原始输入）；禁止在下游用 `if let Ok` / `unwrap_or_else(默认值)` 静默丢弃解析失败项。写聚合型 warning 时必须能关联到用户请求的具体对象。（静默吞掉无效的用户输入：glob 解析失败时 drop 模式而不是报错） `R-rust-g7dd5f3`
- [ ] 写 Dockerfile 复制外部 CLI 工具时，必须枚举并复制该工具的全部入口点（查官方安装文档），并在镜像内 RUN which <每个入口> 做存在性断言；禁止只复制一个二进制就假定其他子命令入口自动可用。（uv 自带 uv/uvx 两个入口点，只 COPY uv 二进制导致 uvx 缺失） `R-univ-ge4f371`
- [ ] 写补全/文档/CLI 帮助等命令副本列表时，必须从命令注册表单一来源派生或加 parity 守卫测试；禁止在多个文件手写同一份命令名字面量列表。（新增 IPC 命令后忘记同步补全列表：平行常量数组漂移） `R-rust-g69119a`
- [ ] 写交互式多步 CLI 向导时，必须把每屏信息当作一页 UI 来设计（步骤间显式停顿、确认前回显全部已选项）；禁止把'字段可选'实现成'硬编码固定值'，可选字段的正确形态是'空输入回落默认，非空则用用户输入'。（多步 CLI 向导缺少步骤间暂停与关键输入的可选默认，用户来不及看清就进入下一步） `R-rust-g9fcefa`
- [ ] 生成多平台脚本（sh/bat/ps1/fish 等）时，必须在每个目标脚本分支内独立做引用与转义，禁止把一个平台转义后的字符串复用给其他平台。（生成多平台脚本时对同一路径值套用了单一 shell 引用规则） `R-rust-g4713d4`
- [ ] 写'新增一个类型/协议/变体'的功能时，必须先 grep 该类型集合在代码中的所有分支点并逐一覆盖，禁止只改安装/写入路径而漏掉查询/展示路径。（新增安装变体时只改了安装路径，未同步更新账号查看/查询路径） `R-go-g2e0eaf`
- [ ] 写读取外部文件的守卫条件时，必须把文件本身的存在性（-f/-d）和所有参与路径拼接的变量非空都纳入判断，禁止只检查部分变量非空就执行 jq/cat 等文件操作；写配置到目录前必须先确保目录存在（mkdir -p）。（读取共享配置前未校验文件与前提变量是否就绪） `R-univ-ga8ad8c`
- [ ] 给变量赋默认值后禁止再用条件分支重复赋同一个默认值；写 fallback 逻辑时必须把优先级收敛到一处，只覆盖更高优先级的来源。（为已有默认值的变量重复写 fallback 分支） `R-univ-g035f1a`
- [ ] 写生成 JSON/YAML/TOML 的代码或脚本时，必须用结构化数据序列化或生成后用解析器校验，禁止手写字符串模板中的逗号、括号；修改模板中的列表项时必须验证最终产物能被对应解析器成功解析。（heredoc 内嵌 JSON 数组末尾多余逗号导致生成的配置无法解析） `R-univ-g6da5e0`
- [ ] 写 shell 里向多个不同 schema 的 JSON 目标注入同一数据时，必须为每个目标单独净化/过滤字段（或改用 jq 的 del/--argjson 结构化操作），禁止让多个消费点原样复用一个只适配了其中一个目标的原始字符串。（复用聚合用户列表拼 JSON 时未按协议剔除 VLESS 专属字段） `R-univ-gdb8b6f`
- [ ] 写'安装/创建失败检测'时必须把后置校验条件写成前置触发条件的逻辑补集（成功=目标存在/命令 exit 0），禁止把进入分支的判断原样复制当失败判定；删除冗余代码时必须重走查保留代码的每个条件分支语义。（安装失败检测条件写反：安装后校验复用了'未安装'的判断，失败路径永不触发） `R-univ-g6a9eae`
- [ ] 写 CLI 参数处理时必须把『校验』和『默认值回填』拆成两个独立阶段，禁止用 if/else-if 链或 panic 把二者隐式耦合；写 main 的收尾时必须对每条路径显式 std::process::exit(code)，禁止假设函数 return 就等于进程按预期退出。（CLI 参数校验与默认值填充耦合在 if/else 链中，且 main 依赖自然 return 结束导致不退出/退出码不受控） `R-rust-g56ddc2`
- [ ] 在多平台/多环境分支里写提示文案时必须引用分支对应的变量（如 $os_name），禁止在复制来的分支体内硬编码其他环境的名称字符串。（复制分支时未改提示文案：Linux 分支输出 Darwin） `R-univ-gd84bc8`
- [ ] 写 shell 字符串拼接进 sed/awk 替换表达式时，必须转义全部元字符（分隔符、&、\）或改用字面量替换工具；禁止只转义部分元字符并默认输入不含分隔符。（sed 替换文本未转义分隔符 / 与 &，含斜杠的参数注入破坏替换） `R-univ-g315e16`
- [ ] 写提权/降权重启脚本时必须用 %~f0（或等价的脚本自身绝对路径）重新调用自己，禁止把后续命令内联拼进 Start-Process ArgumentList；交互式脚本提权重启用 /k 或加 pause，禁止 /c 直接退出。（dev.bat 管理员提权重启时丢失原脚本上下文导致 dev 流程断裂） `R-univ-gf1c84b`
- [ ] 写多条件守卫时必须先枚举所有布尔组合的真值表，禁止只围绕单一 happy path 追加条件。写文件迁移/软链重定向时必须先检查目标路径已存在的冲突态并显式 bail-out，禁止在冲突态下直接 rename 或覆盖。（条件守卫逻辑遗漏布尔组合分支，且文件迁移未处理目标已存在导致配置互覆盖） `R-rust-g135aa8`
- [ ] 写 Option<Vec>/Option<String> 配置合并时必须先区分 None、Some(空)、Some(非空) 三态；禁止把空集合当"未设置"直接跳过或无条件合并。（空 vec 被当作"未设置"：合并逻辑吞掉显式的空列表哨兵） `R-rust-g1fa547`
- [ ] 写 shell 脚本（尤其 init/eval 注入的脚本）时，禁止把 `cond && cmd` 用作脚本或函数的最后一条语句来表示"可选操作"；必须用显式 if 块，并保证所有合法路径的返回值为 0。（Shell init script: `cond && cmd` as last statement leaves exit status 1 when condition fails） `R-univ-g3b7485`
- [ ] 写可移植 shell 脚本时 shebang 必须用 #!/usr/bin/env <解释器>，禁止硬编码 #!/usr/bin/sh、#!/bin/sh 等绝对路径（除非明确只面向 FHS 保证的发行版并注明）。（shebang 路径不可移植：/usr/bin/sh 在部分系统不存在） `R-univ-g5dcb09`
- [ ] 写日志系统时必须把每条输出的可见性统一建模为可比较的严重级别（枚举 + 单一阈值），禁止只用布尔 debug 开关或让部分级别无条件输出；任何新加的日志级别枚举必须涵盖所有输出点。（日志开关不应是布尔型 debug 标志，而应是可比较的级别枚举） `R-cpp-g3c2f71`
- [ ] 写配置文档时必须先确认目标变量是宿主进程读还是子进程读，并按启动方式（CLI vs GUI app）分 surface 给出通道；禁止用子进程可见性（echo/print env）来验证主进程行为，禁止只给单一设置通道而不说明其作用面。（env var set in wrong channel silently does nothing: subprocess-visible ≠ applied to host process） `R-univ-ga8b696`
- [ ] 写布尔或字符串相等判断时必须先确认分支体与条件的极性匹配，翻转比较运算符时必须同步核对/交换 if 与 else 的函数体；禁止只把 = 改成 != 就提交并声称修复。（条件分支取反导致确认提示永远跳过/永远出现） `R-univ-g3fe8ab`
- [ ] 写匹配 OS/环境/外部文件文本的代码时必须做大小写不敏感匹配（grep -i、/re/i、re.IGNORECASE），禁止假设环境字符串的精确大小写。（系统识别用大小写敏感的 grep 匹配发行版字符串） `R-univ-g76d3af`

## cli, config, gateway
- [ ] 写帮助文本/示例/文档中的输入格式时，必须复制实际解析器接受的字面格式，禁止凭 URL/常见惯例手写示例。当同一字符串被宽松入口解析并持久化、又在别处被严格解析时，必须在写入点规范化为严格入口接受的形态。（帮助文档示例使用 URL 风格 scheme://host:port，而 CLI 解析器只接受 scheme:host:port） `R-rust-g67bd1d`
- [ ] spawn 后台/守护子进程时，必须捕获其 stdout/stderr 到文件或缓冲，并在 try_wait 检测到提前退出时把输出附进错误信息，禁止用 Stdio::null() 加裸超时报错；标记为'可选'的依赖（插件、metrics、webhook 端口）必须用 match 显式降级并记录原因，禁止用 ? 让它失败整个进程。（Spawned daemon 的 stderr 被丢弃且只用超时兜底，失败时只报 vague timeout；可选子系统失败不应阻止核心启动） `R-rust-gb4ec6b`
- [ ] 写卸载/清理流程时必须先停止所有会读写或持有目标资源的进程，再执行删除操作；禁止在 stop/kill 之前 rm 或 truncate 被服务使用的文件、容器、数据卷。（卸载流程先删配置后停服务，服务仍在写/持有配置） `R-univ-gee7cf3`
- [ ] 写任何表示时间/大小的配置项和文档时，必须显式标注单位（写进参数名、类型或 help/doc），禁止让单位只存在于默认值或作者记忆中。（时间类配置项文档/help 文本必须显式标注时间单位） `R-univ-gf34dbe`
- [ ] 写'从多态数组取第一条'的代码时，必须先按元素类型字段过滤（过滤条件用具名常量），禁止用固定下标 [0] 隐式假设类型；修复同类逻辑到第二个分支时，禁止原样复制含魔法数字的条件，必须逐字段核对语义。（jq 按 .Answer[0] 索引取 DNS 记录，未按记录类型过滤，且修复时 IPv6 分支复制了 IPv6 错误的类型判断） `R-univ-g27522d`

## cli, config, gateway, im-channel, plugin-system, security, testing
- [ ] 写成对出现的多值规则属性（remote/local、from/to 等）时，必须用位置 zip 并 clamp 到较短列表长度，禁止嵌套循环做笛卡尔积，除非语义明确要求全组合。写安全守卫（skip-empty、默认权重）时，必须先按 action 方向分析 fail-open/fail-closed：任何 skip 只允许朝'更收紧'方向 fail，禁止丢弃 Block/拒绝类条目；宽泛 Permit 规则禁止使用最高优先级权重。（Cross-product of rule clauses instead of positional zip, plus weight/skip semantics that silently changed firewall filte） `R-python-ge93836`

## cli, config, gateway, security
- [ ] 修安全/网络类功能时，禁止通过禁用或清空防护机制（关防火墙、跳过校验、关 TLS）来让功能通过；必须定位约束未生效的原因并做最小化、可验证的放行。（防火墙修复采用关闭防火墙而非放行端口，用削弱安全换功能可用） `R-univ-g73bdc4`

## cli, config, i18n
- [ ] 写用户可见的数字、限额、配额文案时必须从单一事实来源（常量或配置）引用或生成，禁止在 README、错误消息、CLI 输出中硬编码字面量；修改某常量时必须全局搜索该值的旧字面量并同步所有副本。（常量提升后文档/文案中的字面量未同步（2 MB vs 5 MB）） `R-univ-g065d4b`

## cli, config, plugin-system
- [ ] 写 spawn 用户项目构建/测试命令的代码时，必须让 RUSTFLAGS、CARGO_*、CFLAGS 等编译语义相关环境变量原样继承，禁止无条件 env() 覆盖；确需过滤输出应在进程 I/O 层处理，不得改用户环境。（子进程构建命令覆写 RUSTFLAGS，吞掉用户配置导致依赖特殊 flag 的代码库无法编译） `R-rust-g17c3ed`
- [ ] 写配置/环境变量文档时，必须先确认每个变量被哪个进程在哪个目录下读取，再指明目标文件路径；禁止假设'当前仓库根目录的 .env 就是生效配置'。（文档把配置指向错误的环境文件：仓库 .env 与全局配置 env 混淆） `R-univ-g29bf11`
- [ ] 写命令字符串、shell 脚本或任何引用环境变量/插值的路径时，必须给每个 `${VAR}` 加双引号；禁止假设变量值不含空格。（配置中的命令字符串对含空格路径未加引号） `R-univ-g0b4e1a`
- [ ] 写 non-interactive/CI/agent 模式时，必须把每个 prompt 调用点当作潜在死锁点：所有默认值推导必须只产出“当前模式下无需人工输入即可执行”的选项，且在每个 prompt 前加“non-interactive 即抛错”的安全网；禁止只靠配置合法性就认为自动推导路径可走通。（非交互模式声称不打扰用户，却把需要交互输入的选择器当作可自动推导的默认值） `R-univ-g648375`
- [ ] 写'按条件过滤/跳过条目'的批处理逻辑时，必须把跳过原因显式报告给用户，并额外校验'每个条目至少被处理一次'；禁止把'不匹配所以跳过'实现为无输出、无计数、不改变退出码的 continue。（Filter/map 静默丢弃不匹配项，操作循环里被跳过的条目零反馈） `R-rust-gfceedc`
- [ ] 写跨平台 spawn/exec 代码时必须为 .cmd/.bat 提供 cmd.exe（COMSPEC）包装分支；禁止让 boolean 开关（如 no_enforce）只在入口读取而深层逻辑自带默认值继续执行。写接受显式覆盖参数的函数时，必须优先使用显式值、探测逻辑只作 fallback。（Windows spawn of .cmd/.bat via child_process fails without cmd.exe wrapper; flag-gated paths not honored） `R-univ-g22f700`

## cli, config, release
- [ ] 写教程/脚本中调用外部 CLI 时必须钉精确版本号，禁止裸包名或 @latest/@preview 这类浮动 tag；凡以 subprocess/脚本方式调用非本仓库管理的 CLI，必须在同一文档/脚本内显式安装并校验 `tool --version` 与主版本。（文档/脚本中的 CLI 安装命令必须钉死版本并校验已装版本） `R-univ-g683c2f`
- [ ] 写安装脚本或给用户的命令提示时，必须实际验证过每条命令可执行（systemctl 不是 systemd）；禁止对 mkdir/mv/cp 等关键步骤无条件 `> /dev/null 2>&1`——只允许对'已存在/无权限也可接受'的步骤静默，且失败时不得继续声称安装成功。（安装脚本文档里的 systemd 命令写错（systemd --user 而非 systemctl --user），且用静默吞错掩盖 mkdir 失败） `R-univ-gb06b70`
- [ ] 写安装/引导脚本时，判断依赖就绪必须检查"版本 >= 所需最低版本"，禁止只用 command -v / Test-CommandExists 这类存在性检查当门禁；升级逻辑的每个 fallback 分支结束后必须重新跑同一个版本谓词确认，禁止假设安装成功即兼容。（安装脚本用"工具是否存在"代替"版本是否满足"作为就绪判据，导致旧版依赖通过检查） `R-univ-g7d35fc`
- [ ] 写有隐式版本耦合的工具链安装脚本时，必须把所有相关版本定义为相邻的具名变量并绑定升级（或用 digest 固定），禁止对任一组件单独用“latest/stable”动态取值；写幂等安装逻辑时必须校验已装版本与期望版本一致，禁止仅以“可执行文件存在”作为跳过条件；写 readiness 等待时必须覆盖所有关键组件，禁止只等默认等待的部分。（工具链组件版本各自独立解析，破坏了必须同步升级的隐式兼容契约） `R-univ-gac9af0`
- [ ] 写库代码时禁止 unwrap/expect/panic/todo!/unimplemented!，必须用 Result/Option 传播错误；确需 panic 必须局部 #[allow] 并写明理由。写 Rust 项目时必须在 CI 中启用 clippy::pedantic 及 unwrap_used/expect_used/panic 等 lint 作为默认门禁。（库代码依赖 unwrap/expect/panic，无 lint 守卫，panic 可能在生产路径被触发） `R-rust-g31dd96`
- [ ] 写版本号、镜像 tag、运行时名称到模板/生成器/常量时，必须引用单一来源（常量或配置文件），禁止在多个产物中重复硬编码字面量；改版本时必须搜索所有出现点并补 parity 守卫。（同一运行时版本被硬编码在多处，改了一处漏了模板） `R-univ-gd1174e`
- [ ] 写 shell 时禁止在单引号字符串里嵌入 $(...) 命令替换——先赋值给变量再在双引号中引用，构建 JSON 用 jq 或 heredoc；同一段逻辑需要第二次出现时必须抽成函数，禁止复制 curl/HTTP 测试块，也禁止用'假设成功'的占位赋值代替真实的失败路径。（Shell 单引号 heredoc 式 JSON 内嵌命令替换导致未闭合引号，重复代码掩盖语法错误） `R-univ-g9e71b0`
- [ ] 写 #[cfg(target_os)] 等平台分支时必须在 CI 中对所有目标平台至少执行编译检查（cargo check --target ...）；禁止用注释声明'未测试/AI 生成'来代替验证后合入。（AI 生成的平台特定代码未经实测即合入，只以 NOTE 注释标记'未测试'） `R-rust-g314236`

## cli, config, security
- [ ] 写解析或改写 CLI 参数/配置字段的代码时，必须先枚举该解析库接受的全部等价语法（`--flag v`、`--flag=v`、缩写、重复出现），并对每种形式写一条测试；禁止只按一种字面字符串形式做匹配就认为覆盖完整。（CLI 配置改写工具只匹配 flag 的空格形式，漏掉 --flag=value 内联形式） `R-univ-g0f6655`
- [ ] 写环境/权限/策略校验时必须用显式白名单加集合成员判断（-in/-notin、contains），禁止用 >、< 对枚举做数值推断或黑名单排除来判定合法性。（枚举与字符串直接比较导致执行策略白名单漏判） `R-univ-g9a6f68`
- [ ] 写安装/部署脚本复制第三方示例配置时，必须假设示例默认值与目标环境不兼容，逐一核对用户、路径、端口等指令并显式改写；复制后必须执行启动验证（如 systemctl is-active），禁止只 cp + enable 就当作安装成功。（照搬上游 systemd unit 时未按目标环境裁剪（User=nobody 导致服务无法启动）） `R-univ-gc55a8c`
- [ ] 在 GitHub Actions（或任何两段式模板系统）里生成 shell 脚本时，禁止把用户可控输入用 ${{ }} 直接内插进 run 脚本文本，必须先经 env: 传递再用 "${VAR}" 引用；对命令/模式类 input 必须做白名单（case）而非裸透传。（GitHub Action 中把 inputs 直接内插进 run: 脚本导致 shell 注入） `R-univ-ga82545`
- [ ] 写任何落点在项目根/用户目录内的文件时，必须先对路径做 symlink 解析并验证最终位置仍在根内，链接越界一律明确拒绝；禁止只对字面路径做前缀检查后就 fs::write/open；禁止在同一个程序里为多类文件各写一套路径安全检查——必须收敛到单一受审入口。（工具把符号链接目录当成普通路径写入，文件逃逸出项目根） `R-rust-gbba733`
- [ ] 写经过安全校验的文件路径时，必须让 check 的返回值成为后续 read/write 的唯一路径来源，禁止在校验后重新解析或另找一条 lookup；写安全类测试时必须驱动真实入口并对产物穷举断言，禁止手工镜像生产代码的文件清单。（校验过的路径必须在读写两端是同一个句柄：读一个路径、写另一个路径的 TOCTOU 拆分） `R-rust-gb604a2`
- [ ] 写权限/沙箱/安全策略解析代码时，必须对每条用户提供的路径或配置做校验并 fail-fast，禁止用 filter_map/map + .ok() 把解析失败静默丢弃。凡解析结果依赖 cwd 的路径，必须在入口处显式 resolve 并验证，而不是等到下游 silently 失效。（沙箱权限配置里静默丢弃无法解析的路径，错误被吞掉而不是 fail-fast） `R-rust-g3a9d74`

## cli, config, security, storage
- [ ] 写『配置读+写』代码时，必须为读取来源（env/file/default）与写目标（文件）各建独立视图，写盘只允许基于文件视图，禁止把合并后的运行时对象直接持久化；凡语义集合（如『失败状态』）或查询谓词被多处使用，必须提取为共享常量/函数，禁止在各调用点内联重写；破坏性命令（cancel/purge）的默认作用域必须选最安全的子集，dry-run 必须复用真实执行的谓词而非只打印参数。（CLI 在内存合并视图（env+file+default）上执行写操作，把 secrets 回写进 config 并破坏用户文件） `R-rust-g8d472f`

## cli, config, storage
- [ ] 写 Rust 字符串切片时必须使用 `str::get(..)`/`get(..n)` 或返回 Option 的 API，禁止对可能包含非 ASCII 内容的字符串（路径、用户输入、外部配置、注册表/环境变量值）使用 `&s[..n]`、`&s[a..b]` 或按字节下标索引；大小写不敏感前缀剥离禁止用 `trim_start_matches`，必须用 ASCII 校验 + 字节比较 + `get` 切片的组合。（用字节下标切片 UTF-8 字符串会 panic：中文/非 ASCII 路径必须用 str::get 做边界安全切片） `R-rust-g66a809`
- [ ] 写"拒绝外部输入"的错误路径时必须先以转义+截断方式保留原始输入到日志或持久化文件，再返回静态错误键；禁止只返回 cause 码而丢弃原始 payload。凡是把产出文件的生命周期挂在进程或临时状态上的，必须同时把它登记进归档/清理清单，禁止新增产出文件而不更新 retention 列表。（解析外部进程失败时只返回错误码而不保留原始回复） `R-univ-gee96a7`
- [ ] 写代码生成器/脚手架模板时，同一资源（数据库名、URI、凭据）必须从单一变量派生，禁止在多个配置段各自硬编码字面量；为新后端写默认配置时，必须逐项审视每个默认值在该后端语义下是否成立（如连接池大小、超时），禁止从旧模板惯性复制。（代码生成器模板中的默认值硬编码且互不一致：queue URI 用硬编码库名、连接池默认为 1） `R-rust-g882b49`
- [ ] 写交互式 CLI/向导时必须让提示中的选项集合与实际实现的分支一一对应；禁止在提示中列出未实现的选项再用运行时报错拒绝，应改为提示中直接说明支持的选项和手动替代路径。（交互式 setup 提供未实现的选项：提示 local/s3 却在选 s3 时才报错） `R-rust-gf7e1a2`
- [ ] 写 Rust 时，凡返回 Result 的函数调用其值被绑定给变量（尤其下划线开头的守卫/锁）时必须显式 `?` 传播或注释说明为何忽略；禁止用 `let _guard = f();` 吞掉 Result。（忽略返回 Result 的锁守卫调用导致错误被静默吞掉） `R-rust-g5fba78`
- [ ] 解析外部命令/服务的失败结果时，必须先区分'预期中的正常状态'（如资源尚不存在、首次运行）和真正的异常，用枚举或多分支返回值表达，禁止把所有非零退出码/异常折叠成一个笼统的'未知错误'再输出通用警告。（不要把外部工具的非零退出码一律当作同一种错误：按错误内容区分可恢复的正常状态） `R-univ-g6e4a26`
- [ ] 写“读取环境变量或配置文件得到路径”的代码时，必须在使用前检查 is_absolute 并用 current_dir/resolve/abspath 补全，禁止假设用户配置的路径一定是绝对路径。（环境变量返回的路径可能是相对路径，直接使用会相对于 CWD 意外解析） `R-univ-gb89fdf`

## cli, config, testing
- [ ] 写代码生成器、模板字符串或配置示例时，必须在测试里把产出内容喂给真实的反序列化器并断言无未知字段；禁止凭记忆手写配置示例而不回读验证。（代码生成器/模板产出的配置必须用真实 schema 反序列化验证） `R-rust-g9bc1f1`
- [ ] 在 shell 中给已处于双引号内的 CLI 参数传空值时，必须用 --flag= 结尾（或拼接变量），禁止再嵌套一层引号（--flag='' / --flag=""）——嵌套引号在双引号上下文里会变成字面字符传给程序。（在已加引号的 shell 字符串里再用引号表示空值，实际传入了字面引号字符） `R-univ-gb23aaa`
- [ ] 写 fallback/降级路径时，必须把触发回退的错误作为警告上报给校验/审计层，禁止用 unwrap_or / unwrap_or_default 等丢弃 Err 的写法静默吞掉结构化数据解析失败；strict/CI 模式必须把'存在但不可解析'视为失败，与'不存在'区分开。（解析失败静默回退到备用数据源，严格模式照样全绿） `R-rust-g57f6b8`

## cli, config, testing, ui
- [ ] Inlining or vendoring a minified module bundle, never paste it into the consuming module or expect its export names to exist; always load it as a separate module and bind its public API via import/destructure. When writing a recipe or doc t…（详见 manifest.json）（Minified bundle inlined into the host module leaves its renamed exports undefined） `R-python-g0d7031`

## cli, config, ui
- [ ] 写用户可见的命令提示或文档时必须与实际 CLI 入口/路由/参数值一一对应；禁止在 README 或 print 提示中出现已重命名/已删除的旧命令、端点或参数值，禁止罗列未在代码中注册的选项。（重构入口/移除依赖后未同步文档与提示文案，README 指导用户运行已废弃的命令） `R-univ-gfa5489`
- [ ] 写配置/环境变量文档时必须先确认目标消费组件从哪个通道读取该配置，并按启动面（CLI/桌面/守护进程）分别给出通道；禁止用'子进程可见'或'echo 能打印'作为配置已生效的证据，验证必须观察消费方的行为效果。（配置写进了'能被读到'的通道 ≠ 写进了'会被生效'的通道） `R-univ-ge54611`

## cli, gateway
- [ ] 写 URL 归一化/补全逻辑时必须先判断输入是否已含合法 scheme（用解析器或 "://"），禁止用"逐个枚举已知前缀 + 默认改写"的白名单兜底；凡是"未命中就转换"的默认分支，必须列出所有可能被静默破坏的输入类别。（内部浏览器 scheme 白名单用硬编码前缀列表，新 scheme（edge://）被当成普通 URL 强制加 https://） `R-rust-g4cc4d8`
- [ ] 写监听服务（server/bind host）时必须区分'监听地址'与'访问地址'：凡是拼接给用户可见的 URL（提示、自动打开浏览器、复制链接），禁止直接使用 0.0.0.0、::、空 host 等通配地址，必须映射为 127.0.0.1/::1 或提示用户用具体 IP；IPv6 host 拼 URL 时必须加方括号。（监听地址 ≠ 访问地址：0.0.0.0/:: 不能拼进用户可见的 URL） `R-univ-g4844d0`
- [ ] 写 CLI/服务入口时必须让可恢复错误沿 Result 上抛并在唯一出口统一转成退出码/响应；禁止对用户输入、文件 IO、外部系统调用使用 expect/unwrap/panic。（CLI 主流程用 expect/panic 处理用户可触发的错误，改为错误上抛 + 统一 exit code） `R-rust-gaae4c9`
- [ ] 写长期运行的开发容器/服务器启动脚本时，必须显式处理信号转发（`--sig-proxy=false` + trap，或 `-d` 后台运行），禁止依赖 `-it` 前台 tty 直通让终端信号自然传播到服务进程。（Dev 容器用 `-it` + 默认 sig-proxy 启动，把终端 SIGWINCH 转发给 Apache 导致 resize 即停服） `R-univ-gc6cfe0`
- [ ] 写模拟/重写另一个工具输出的代码时，必须逐条核对目标工具把每类消息（数据、警告、错误）打到哪个流，禁止假设带外消息与自己的默认一致。写依赖 cd 前缀的路径假设时，必须验证每个 cd 与目标命令之间是 &&（`;`/`||` 意味着 cd 可能失败而命令照跑），否则应拒绝或放弃假设。（重写命令时输出通道和 cd 语义与被模拟工具不一致：二进制警告混入 stdout 数据流、cd 前提未验证） `R-rust-g8d552f`
- [ ] 写拼接给外部解释器（shell/SQL/regex/JSON）执行的命令字符串时，必须让转义序列以字面形式到达目标解释器（宿主语言里写双反斜杠），禁止依赖宿主语言转义展开后的控制字符被目标端正确解析；为这类生成的命令补跨 shell/跨实现的集成测试。（Rust format! 提前展开 \n，导致发给远端 shell 的 printf 格式串含真实换行而非转义序列） `R-rust-g65948a`
- [ ] 写『spawn 子进程并喂大数据体』的代码时，必须用临时文件 + 子进程参数引用（如 curl -d @file），禁止用 piped stdin + write_all，除非 body 确定小于 pipe 缓冲区且理解 backpressure；用完临时文件必须清理。（异步写子进程 stdin 存在 pipe 缓冲/时序隐患，大请求体应走临时文件而非 @- 管道） `R-rust-g08bb67`
- [ ] 写批量模式（--multi / 多文件）的分支逻辑时，必须对每个条目独立分类并让所有条目走完各自的处理路径，禁止用 any()/some() 的布尔结果让整批共享一个分支；路径分类必须用肯定判据（在已知集合内），禁止用否定判据（不在 X 内）推断成员身份，否则不可解析的输入会被静默吞掉并 exit 0。（multi-mode 分支按整批而不是按条目分流，any-match 让坏目标静默成功、混合目标丢输出） `R-rust-ga35fba`
- [ ] 写任何网络 client/请求构造时必须显式设置 connect 和 read 超时，禁止依赖库默认值或只配置业务相关选项；使用新 HTTP 库时先确认其默认超时策略再写第一行请求代码。（构建 HTTP client 时未设置任何超时，死掉的端点会永久挂起整个命令） `R-rust-gb47f35`
- [ ] 当某条路径承诺逐字节保真（blob、下载、二进制 passthrough）时，禁止复用按 UTF-8/String 解码的通用子进程读取函数；必须为该路径提供并使用原始字节版本的捕获与输出 API，文本解码只在显式声明文本的调用点做。（子进程 stdout 按 UTF-8 解码会破坏字节保真承诺） `R-rust-ge7eac5`
- [ ] 写『连接后初始化/启动命令』这类面向交互会话的配置时，必须显式申请 PTY（ssh 用 -t）并在命令后接回登录 shell；禁止把该字段直接当作一次性 RemoteCommand 传递，也禁止把『无输出』当作连接失败来扣住连接画面——已认证即应揭示终端。（SSH 远程启动命令未申请 PTY 且替换了登录 shell，导致静默挂起或立即断开） `R-rust-g42e9b2`

## cli, gateway, im-channel
- [ ] 在编写解码协议一侧的模拟器、代理或转换器时，两个方向都必须从相同的协商状态驱动：禁止在发送方硬编码编码，而由接收方解析协商的编码；当故意缩小协议支持范围时（例如“仅限 SGR”），必须在文档和运行时中明确说明，并优先声明支持能力或以不同方式路由不兼容的应用。（终端模拟器强制使用 SGR (1006) 鼠标编码，忽略应用请求的旧版 X10 格式） `R-rust-g160aab`
- [ ] 写交互式远程会话（用户会看到终端）的 ssh/命令包装时，必须显式请求 PTY 并在用户命令后续接登录 shell（用换行拼接，禁止分号）；禁止把『用户命令执行完毕』当作会话结束，也禁止把『无输出』当作『连接失败』——已认证的静默会话必须揭示。（ssh 远程命令替换登录 shell 且无 PTY：交互式路径必须 -t 并续接登录 shell） `R-rust-g0c157f`

## cli, gateway, im-channel, release, testing, ui
- [ ] 写任何 lint/守卫规则时，必须先用一个真实违规样本证明它能 FAIL（红测试），禁止只凭规则'看起来能匹配'就当已生效；自定义检查必须挂进 CI 实际执行的入口，禁止只在本地脚本/手动命令里跑。（Vacuous gate: regex anchored to key can never match a value-only AST node, and check never ran in CI） `R-go-gf6da2d`

## cli, gateway, im-channel, storage
- [ ] 写处理分块字节流的状态机/解码器时，必须把解析器实例作为长生命周期字段持有并在各 feed 调用间复用，禁止在每次喂入函数内新建状态机实例；流式状态必须只有一个所有者，reset 路径必须清空该状态；必须补『任意字节切点分片喂入 == 整段喂入』的回归测试。（流式 feed 每次用新建解析器：状态机跨 chunk 的中间状态被丢弃） `R-python-g295f77`

## cli, gateway, im-channel, testing
- [ ] 写终态结算（settle/completion）逻辑时，必须用 provider 返回的证据分类结果，本地发出的请求（cancel/retry）只能作为修饰条件，禁止用它覆盖或吞掉对方的错误与 stopReason。写对结果列表做字符串匹配的聚合/统计时，必须把所有可能的状态值（含'无需处理'的特例）枚举进测试，禁止只匹配当时已知的子集。（Cancel 请求被当作取消成功的证据，覆盖 provider 的真实错误） `R-rust-g7f7e42`

## cli, gateway, plugin-system
- [ ] 写任何需要脱离父进程存活的子进程 spawn 时，必须显式设置新进程组/分离标志（process_group(0)、DETACHED_PROCESS），禁止假设 Stdio::null() 或'父进程先退出'就能让子进程存活；Windows 分离时禁止混淆 DETACHED_PROCESS 与 CREATE_NO_WINDOW 的语义和数值。（CLI 管理的子进程必须脱离父进程组，否则 CLI 退出时子进程被连带杀死） `R-rust-g4271f3`

## cli, gateway, security
- [ ] 解析 HTTP 响应时必须在读取任何字段前显式校验 body 是 object（`data !== null && typeof data === 'object'`），禁止把 response.ok 当作 body 形状正确的证据。构造命令行参数时，若 argv 可能含 `--` 分隔符，禁止用 push 追加生成的 flag，必须统一经 '插到 -- 之前' 的辅助函数。（HTTP 200 + 非 JSON-object body 被当作成功配额数据；CLI 注入 flag 时 push 到 `--` 之后） `R-univ-ge7aabb`
- [ ] 写任何把外部文本解析成数值的算术换算时，必须使用 checked_*/saturating_* 或先做范围校验，禁止对不可信输入的字段直接用裸 `*`/`+`/`-`；为每个解析外部文本的 parser 必须配一个 fuzz target 和一个超界输入的守卫单测。（解析外部文本中的时间戳时未用 checked 算术，恶意大数导致乘法溢出 panic） `R-rust-g65b63c`
- [ ] 写任何会被拼进子进程 argv 或 shell 字符串的用户可控字段（主机名、用户名、路径等）时，必须在所有写入入口（表单、CLI、导入、导出）用单一共享的白名单校验函数拒绝空白符和 shell 元字符，并禁止以 `-` 开头；禁止只在'连接'一侧做转义、禁止因数据'来自本地配置'而跳过校验。（用户可控的主机地址/用户名未做字符白名单校验就被拼进 ssh/mosh argv 和 ProxyJump shell，形成命令注入） `R-rust-g4758f9`

## cli, gateway, storage
- [ ] 生成'建议用户运行的命令'时必须收敛到单一推导函数并让命令解析器做 round-trip 校验，禁止在多个错误分支里手拼命令字符串；当无法构造出有效命令时，必须输出原因而不是打印一条会失败的命令。（错误恢复提示里手拼的修复命令没有统一构造器，逐条复制导致部分场景下命令无效） `R-univ-g9f6fa9`

## cli, i18n
- [ ] 写多格式回退解析时必须区分'格式不匹配'与'格式匹配但值越界'两类错误，越界时必须透传内层错误；禁止在分支链中间用 map_err(|_| generic_msg) 碾平错误信息。（多格式输入解析失败时吞掉内层错误，统一报泛化消息） `R-rust-g06bb91`
- [ ] 写宽松解析器（markdown/日志/配置）时，fallback 判定必须基于 '是否成功解析出语义字段'（如 any(...) 检查），禁止只用结构元素计数（列表非空/计数>0）判断解析成功；凡是可能遇到本地化或格式漂移的字段，必须为 '行匹配了但字段未识别' 的情况显式设置 has_xxx 标志。（Parser treats presence of sections as parse success, dropping fallback for unrecognized status labels） `R-univ-gbae1f1`
- [ ] 写需要字节保真的 CLI 输出时，必须全程用 Vec<u8>/OsString 传递并用 write_all 原样写出，禁止经 String 转码或 println!/println!（会隐式转码并追加换行）。用字符串模式枚举为外部工具语法做输入路由时，必须假设分类子集不完整，为所有'看起来像但不确定'的输入提供权威探测兜底和干净回退。（字符串前缀路由靠模式匹配分类输入，二元字节安全被分层丢失） `R-rust-gc06237`
- [ ] 写模板/示例时必须区分哪些字面量是下游机器解析的协议 token，并显式标注'勿翻译/勿改写'；写匹配失败的错误信息时必须包含匹配条件本身和实际看到的近似候选，禁止只输出'not found'。（机器可读的字面 token 隐藏在模板中，i18n 后断裂，错误信息又不揭示所查内容） `R-univ-g5f9e80`

## cli, i18n, im-channel
- [ ] 定义对外可见的标识符（命令名、路由名、CLI flag、事件名）时，必须在单一常量来源中定义，并让文档/测试从它派生或校验一致性；禁止在文档和代码里各自硬编码同一标识符的字符串字面量。（命令名/对外标识符漂移：多处硬编码字符串没有单一事实来源） `R-univ-gbf0fb2`

## cli, i18n, security
- [ ] 写 CLI 参数解析时必须把'格式/编码/校验'决策收敛到一个共享函数并让所有入口（JSON/batch/MCP）复用；禁止在校验错误消息中 format! 原始用户输入，敏感载荷（headers、token）必须脱敏后才能进任何诊断。（CLI 输出/编码/格式解析各处独立推断，缺少单一决策点导致口径漂移） `R-rust-gab6ee5`

## cli, i18n, testing
- [ ] 写'调用外部命令并解析其 stdout'的代码时，必须显式设置 LC_ALL=C/LANG=C（或改用 --porcelain/--json 等机器可读输出），禁止裸继承用户环境后按英文文案做字符串匹配。同理禁止依赖用户可改的默认值（如分支名、提示文案）作为断言依据。（解析子进程外部命令输出前未固定 locale（LANG=C），输出随用户环境本地化） `R-univ-g76acf5`

## cli, im-channel
- [ ] 写统一输出/格式化层时，必须为读命令的『空结果』提供与写命令『成功』互斥且可区分的输出与退出码；禁止用一个只为变更命令设计的 fallback 分支去兜住语义未知（不知道是读是写）的响应。（读命令输出复用写命令的通用成功行，使空结果被误读为成功） `R-go-gbee50b`
- [ ] 写 fallback/retry 分支时必须让每个分支走同一个'恢复/重建'入口函数，禁止在部分分支直接复用已消费的资源（stream、cursor、iterator）。解析外部进程或文件的输出时必须同时容忍 \n 和 \r\n，禁止只 strip 一种换行。（资源已被消费后仍用原始句柄回退：exhausted stdin 在 fallback 分支被静默丢弃） `R-rust-g677a1f`
- [ ] 写 quiet/silent 标志时必须区分'压成功噪音'与'压失败诊断'：失败信息必须始终有一条非退出码的输出通道；禁止让守护进程只凭子进程 exit code 记日志。（静默 CLI 子进程退出码掩盖真实失败原因（--quiet 吞掉错误行）） `R-univ-g67f634`
- [ ] 写基于文本的模式匹配来识别外部生成物（安装器、代码生成器、第三方模板）时，必须只锚定语义稳定的标记（入口点、关键 import/签名），把中间可变内容视为漂移区；禁止对整段生成文本做全等比较或把实现细节当契约。识别逻辑还必须显式拒绝相似但不同的形态（注释包裹、换 import、改参数），不能只测正向匹配。（进程指纹匹配整段脚本文本导致安装器升级后识别失效） `R-univ-g840f55`
- [ ] 写读取有上限的输入时必须读到'上限+1'并显式检测截断、报出含上限数值的错误；禁止让静默截断的数据流入解析器，也禁止在发送端只按字符数/条数裁剪而不按序列化后的字节数与接收方上限对账。（输入截断必须显式检测，不能让下游解析器报一个误导性的错误） `R-rust-g5bc94e`
- [ ] 写子进程/外部字节流解码时必须以数据特征（如 UTF-8 自校验）做分派，禁止按进程名、shell 名或平台枚举来猜测编码；处理外部输出时禁止假设'非 ASCII 即需转换'而不先验证字节是否已是合法 UTF-8。（不要按 shell 名猜测子进程输出编码，按字节流检测） `R-univ-g30cd1b`
- [ ] 写事件合成/协议字段填充时，必须以真实对端 (真实键盘/真实终端/参考实现) 的逐例测量为准建映射表，禁止用一个'通常如此'的观察统一填默认值；对每个例外组合必须写枚举式守卫测试。（合成按键记录时虚拟键正确但字符字段为 0，导致依赖字符分发的终端应用读错键） `R-rust-g7f39e8`
- [ ] 写'同一逻辑事件的不同触发路径'（typed 输入、命令注入、API 调用）时，必须先提取单一编码/序列化函数让所有路径复用，禁止在多个调用点内联重复的字节构造；修 bug 时必须列出并核对所有调用该逻辑的路径，禁止只改报 bug 的那条。（同一按键语义在多条写入路径各自编码，修复只改了其中一条） `R-rust-gbc6c0e`
- [ ] 写读取外部进程 stdout/stderr 的循环时，必须在字节层 split 行再逐行 lossy 解码（或显式区分解码错误与 EOF）；禁止用 BufRead::lines() 的 Err 作为终止条件。任何从外部世界（进程、网络、文件）进来的字节流都不得假定是合法 UTF-8。（BufRead::lines() 中途遇非 UTF-8 行会终止读取循环） `R-rust-g0a44f3`
- [ ] 写 shell 参数解析前必须先确认调用方传入的真实契约（每个参数的边界在哪），禁止凭想象假设位置参数已被空格切分；修 bug 时必须先用真实输入复现并打印中间变量验证假设，禁止在未验证的数据模型上叠修复。（shell hook 误用 $*/shift 解析参数，忽略多词单参数的真实调用契约） `R-univ-gdd8ee9`
- [ ] 写外部协议（键盘/终端/网络）事件到内部模型的转换时必须用 TryFrom 并显式拒绝无法表达的事件（Err 丢弃），禁止用 From + 启发式猜测；当源事件携带比目标模型更丰富的字段（如 text、shifted key）时，必须优先采用协议明确给出的值，禁止只看原始键码和修饰位推断。（解析终端输入时丢弃组合键的 text/shifted 字段，用原始键码猜字符） `R-rust-g4e44b7`
- [ ] 写二进制协议/位域解析时必须先剥离 flag/modifier 位再做精确常量匹配，禁止用范围比较或把修饰位算进掩码；解析器遇到『无值/Unknown』必须返回显式的 Unknown 枚举值而不是 None 或默认值，禁止下游对 Unknown 静默 drop；手抄协议常量必须配真实输入字节的 round-trip 回归测试。（手写协议常量与位掩码解析：魔数抄错、修饰键位未剥离、枚举语义映射错导致事件静默丢弃） `R-rust-gf77168`

## cli, im-channel, plugin-system
- [ ] 写基于屏幕/日志/文本抓取的失败检测时，必须锚定'操作目标仍处于未消费状态'这类本质证据，禁止只匹配某条固定错误提示文案；写带重试的副作用调用时，禁止把调用的 Ok/Err 当作重试门条件或用 let _ 丢弃，必须集中封装并结构化记录失败原因。（对屏幕抓取的静默提交失败检测，只锚定单一固定错误字符串，产品更新去掉提示后重试链路整体失效） `R-rust-g4dc929`

## cli, im-channel, security
- [ ] 写任何会进入 CI 日志（stdout/stderr/GITHUB_STEP_SUMMARY）的输出时，必须把不可信文本当作第二个解析器（runner 的 workflow-command 语法）的输入处理，逐行中和行首 ::（\n 和 \r 都算行界）；禁止把含用户/设备/错误文本的字符串原样 echo。（CI 日志里的 :: 行会被 runner 当作 workflow command：任何打印用户/设备文本的出口都要中和行首冒号） `R-rust-g350902`
- [ ] 写任何外部进程调用（Command/spawn/exec）并把用户输入作为参数时，必须在该输入前插入 `--`（或等效的选项终止符），并在工具支持时显式选择字面量/固定字符串模式；禁止把用户输入放在可能被解析为 flag 或模式语法的位置而不加隔离。（用户输入直接作为外部进程参数被注入 flag，需用 `--` 分隔并禁用正则解释） `R-rust-g0901c1`
- [ ] 写子进程 spawn 代码时必须显式决定每个可继承句柄/stdio 流的归属（继承、重定向或置无效哨兵），禁止留空依赖 OS 默认继承行为；当子进程有专用 I/O 通道（PTY、socket、管道）时必须补一条『父进程 stdio 已被重定向』的守卫测试。（ConPTY 子进程必须显式隔离父进程的 stdio） `R-rust-gc1f0ed`

## cli, performance
- [ ] 当用户显式选择加速器/后端（如 device=cuda）时，禁止在宽泛的 except Exception 里自动降级到另一个后端；必须 fail-fast 并在错误信息里给出修复步骤和显式的降级开关。（静默的降级回退掩盖环境缺陷并改变性能契约） `R-univ-g27e12b`
- [ ] 写依赖 FileType/is_file() 等抽象谓词的平台相关逻辑时，必须核实该谓词在所有目标平台对管道、socket、设备文件的真实语义，禁止假设 std API 的语义在 Unix 和 Windows 间一致；性能敏感的快速路径判定必须为每个平台写能复现非文件 I/O（pipe/NUL）的守卫测试。（Windows 上 std 将管道报告为常规文件，基于 metadata().is_file() 的 stdout 判断误判导致性能劣化） `R-rust-g9e468d`
- [ ] 写二进制/CLI 入口时必须复用 crate 库层的核心算法函数，发现函数私有就先加 pub 再调用；禁止在 bin/ 里复制粘贴一份'等价'算法实现。（CLI 重写了核心选文件逻辑，与库实现行为漂移） `R-rust-g6b5790`

## cli, performance, plugin-system, security
- [ ] 写捕获外部子进程 stdout/stderr 的代码时，必须用 take(limit+1) 或等价机制施加显式字节上限并并发 drain 两条管道；禁止在输出大小不受你控制时使用无界的 output()/read_to_end。越界时必须 kill 子进程且不得返回部分输出。（Command::output() 无界缓冲子进程 stdout/stderr，大输出导致内存膨胀） `R-go-ge7a770`

## cli, performance, release
- [ ] 写涉及外部二进制/CLI 的命令行参数时必须先验证目标版本支持每个 flag（--help 或冒烟测试），禁止把'性能优化'当作可以绕过功能验证的理由直接合并。（性能调优改 CLI flags 未经验证导致整个服务不可用，只能回滚） `R-univ-gcbe3fb`

## cli, performance, storage
- [ ] 写涉及预算/配额/上限的遍历代码时，必须先应用业务过滤谓词再逐条扣减预算，禁止在文件/批次级先行扣费；预算耗尽必须显式上报截断状态，禁止静默 return。（先计费后过滤：资源预算在时间过滤之前扣减，旧数据挤占新数据） `R-rust-gde62a2`

## cli, performance, storage, testing
- [ ] 写数据管道/CLI 时必须让每一层的失败用 ? 或返回值显式向上传播到进程退出码，禁止在中间层用 fallback、unwrap_or_default、忽略 Result 的方式把失败'洗白'成成功路径。（基准/数据管道中失败路径被吞掉当作成功，错误未向上游传播） `R-rust-gfecdf2`

## cli, performance, testing
- [ ] 写任何 before/after 或优化收益对比时，必须让两组样本经过同一个预处理/测量管道后再做差；禁止对'原始输入'与'已处理输出'直接比较并上报指标。（Before/After 对比必须以 like-for-like（同一预处理）为基准） `R-univ-gb49b91`

## cli, performance, ui
- [ ] 写会在后台启动子进程的代码时，必须显式处理 Windows 控制台创建（GUI 进程加 CREATE_NO_WINDOW / DETACHED_PROCESS，并封装为统一 helper），禁止在各调用点直接裸用 Command::new 而不带平台 flag 决策。（GUI 应用在 Windows 后台启动子进程必须加 CREATE_NO_WINDOW） `R-rust-g9c267b`
- [ ] 写任何 spawn 外部进程并读写其 stdin/stdout 的代码时，必须用非阻塞 I/O + deadline（或 wait_timeout）覆盖 stdin 写、stdout 读和进程退出三个阶段，成功必须以 exit code 0 为准，禁止无限期阻塞 read/write/wait。对外可能 fork 后代进程的命令必须 process_group(0) 并在清理时 kill 整个进程组且 wait 收尸。UI 成功提示必须绑定操作的真实完成结果，禁止在分发前预置…（详见 manifest.json）（给外部子进程调用加 deadline 并杀掉进程组，否则挂死的 helper 会冻结整个客户端） `R-rust-g8e4bca`

## cli, plugin-system
- [ ] 写 URL/字符串解析时必须显式处理字段缺失和格式变体（.git 后缀、SSH、非标准 host），禁止用固定下标 slice(-2)/[1] 静默假设输入形状。（用 split('/').slice(-2) 解析 Git URL，换 host 或带尾缀就取错字段） `R-univ-gb89a00`
- [ ] 写描述工具行为的文档时必须从当前实现的匹配/分支集合反推枚举，禁止凭记忆或旧版本文案罗列变体；凡文档硬编码枚举的，必须配一个断言“枚举覆盖实现全部变体”的守卫测试。（文档枚举行为变体时漏列别名（egrep/fgrep），与实现脱节） `R-univ-g2f6787`
- [ ] 写 tool/API description、README 示例或注释中的参数名时，必须只引用 input schema/函数签名里真实存在的名字；禁止在改动接口参数后只改 schema 不改描述文本。凡是'文本中反引号引用的参数名'都应能被守卫测试对照 schema 验证。（工具描述与输入 schema 漂移：文档声称的参数早已不存在） `R-rust-g35fe38`
- [ ] 写把文本内容传给外部进程/解析器的代码时，必须在消费点显式剥离或校验元数据头（如语言标签），禁止依赖展示层的开关配置来决定数据形状；禁止 Stdio::null() 吞掉子进程 stderr。（代码块语言标签行被当作内容传给外部处理器） `R-rust-gf817a8`
- [ ] 写通过 node 执行 node_modules/.bin 下包 CLI 的代码时，必须解析该包 package.json 的 bin 字段定位 JS 入口，禁止直接把 .bin 下的文件当 JavaScript 传给 node；解析包内相对路径时必须 canonicalize 并校验不逃逸出包目录。（运行 node_modules/.bin 里的 CLI 时假设它是 JavaScript 入口，被包管理器的 POSIX shell shim 破坏） `R-rust-g92c78b`
- [ ] 写跨平台子进程启动时必须直接用 Command::new(exe_path) 传结构化参数，禁止包一层 cmd.exe /c 或 sh -c 除非确需 shell 语法；需要隐藏窗口就用平台专属 creation_flags/CREATE_NO_WINDOW，不要为此引入 shell。（不要用 cmd.exe /c 包裹子进程调用：路径含空格时引号被剥离导致命令截断） `R-rust-g94d9cc`
- [ ] 写从 GUI 应用 spawn 外部命令的跨平台代码时，必须在 Windows 分支显式设置 CREATE_NO_WINDOW（creation_flags(0x08000000)）或等效机制；禁止假设 std::process::Command 的行为在各平台一致。（Windows 上直接 spawn 外部命令可能弹出控制台窗口，需 CREATE_NO_WINDOW 标志） `R-rust-g9c1d3e`
- [ ] 写'逐候选回退/重试'逻辑时，必须先把'成功'定义清楚（区分空结果与哨兵/占位值），禁止用集合非空作为提前 return 的唯一条件；重构选择类逻辑时，禁止把'收集多个候选再择优'压成'找到第一个就退出'的单变量 bestMatch。（回退补全在首个候选产生空结果时提前 return，破坏了'继续尝试下一个候选'的链式回退） `R-univ-g1dab57`
- [ ] 写新增数据来源/查询路径的代码时，必须让它复用主路径的全部校验（去重、过滤、限量），禁止为"另一个来源"单独拼一条直通结果的路径。（新增结果来源绕过既有的去重/过滤管道导致重复输出） `R-univ-g36e1b4`
- [ ] 写跨平台 shell 脚本时必须以 macOS bash 3.2 为最低基线，禁止在 ${var//pat/rep} 等参数扩展内联复杂转义字面量——先把 pattern/replacement 赋给普通变量再使用。（bash 3.2 不支持替换模式中的引号转义，${var//pat/rep} 内联字面量在 macOS 上解析失败） `R-univ-ga810fb`
- [ ] 在 PowerShell 中对任何 cmdlet 做容错处理时，必须写 -ErrorAction Stop 才能让 try/catch 生效；禁止裸写 try/catch 包裹默认产生非终止错误的 cmdlet（ConvertFrom-Json、Get-Content 等）。（PowerShell 非终止错误绕过 try/catch：容错解析必须显式 -ErrorAction Stop） `R-univ-gd0b13f`
- [ ] 写错误处理或兜底路径时，必须先探测其中用到的每个外部命令/依赖是否可用，禁止在 fallback 代码里假设主路径的依赖一定存在；依赖缺失时必须降级输出而不是抛新错误。（外部工具调用前必须先探测可用性，错误处理路径本身不能炸） `R-univ-g9e9c3e`
- [ ] 写多候选工具解析（fallback 链）时，必须把与功能名/用途完全匹配的专用实现排在候选列表第一位，通用套件只能作为回落；禁止仅凭包名或流行度决定查找顺序。（工具路径解析时通用套件优先于专用工具，导致调用错误的二进制） `R-univ-g6818fb`
- [ ] 写批量处理/安装/同步循环时必须保证每个被跳过的输入项都有可观测的上报（日志/warning/汇总计数），禁止'不匹配就 continue 且不产生任何输出'；写 validate 类命令时必须覆盖'输入存在但无人消费'的场景，禁止只校验格式合法性。（静默丢弃无法部署的条目：跳过路径存在但从未被上报） `R-rust-g06ef95`
- [ ] 调用任何带分页/默认 limit 的 search、list、query API 时必须显式传足够大的 limit 或循环翻页直到取完；禁止把'命令成功退出'当作'结果完整'的证明。（Silent default limits truncate search results — always pass explicit limit on list/search APIs） `R-univ-gce06a9`
- [ ] 写会拦截/改写用户参数的 wrapper CLI 时，必须先按 `--` 分界符把参数切成 "我拥有的" 和 "转发给子命令的" 两段，只在自有段里匹配自己的 flag（--help/-h/--version）；禁止对完整参数向量做 any() 式的 flag 匹配，也禁止把 "运行有限输出" 的分类判定复用为 "是否拦截帮助" 的分发判定。（CLI 帮助拦截未按 -- 分界符切分参数，吞掉了转发脚本的 --help） `R-rust-gcf6e8d`
- [ ] 写按状态机/枚举分发的恢复或续接逻辑时，必须先穷举该状态机的全部状态并为每个状态指定处理，禁止只对当下出现的某个状态写 if 分支；凡是在分支里执行可能改变状态的动作，禁止用先前缓存的局部变量判断后续分支。（恢复路径状态分支不完整：只处理了已知状态，遗漏对称的 input_required） `R-univ-g827eae`
- [ ] 写由宿主按名字调起外部解释器/命令的启动路径时，必须先用 command -v（或等价探测）确认存在并提供回退/静默降级，禁止假设开发机上存在的工具在目标环境也存在；同一脚本内多平台分支必须对齐相同的失败兜底策略。（Hook wrapper 硬编码依赖 bash，且只在装有 bash 的环境验证过） `R-univ-gf03211`
- [ ] 写按名字批量杀进程的脚本时必须先 pgrep 列出 PID 并排除 $$（和 $PPID）再逐个 kill，禁止直接用 pkill -f 一把梭；模式串要选不会出现在脚本自身命令行里的最小特征。（pkill -f 模式匹配会误杀运行卸载脚本自身的进程） `R-univ-ge021d9`
- [ ] 写涉及目录/文件重命名的改动时，必须全局搜索旧路径的所有引用（含字符串、注释、拼接）并全部更新，或把路径收敛为单一变量；禁止只改目录名而让字面量引用散落各处。（目录重命名后遗漏脚本内硬编码的旧路径引用） `R-univ-g5eac2c`
- [ ] 写与外部宿主/运行时版本相关的行为代码时，必须在同一变更中评估并抬升最低支持版本声明；禁止把支持版本号复制粘贴到多处文档而不设单一来源。（依赖外部宿主新行为却未同步最低支持版本，文档与实现脱节） `R-rust-g0f4b95`

## cli, plugin-system, release
- [ ] 写 spawn 宿主机子进程的代码时，必须经过一个统一的环境卫生层，剥离沙箱/bundle/容器注入的 LD_LIBRARY_PATH、PYTHONHOME 等路径变量；禁止让 spawn 点直接继承父进程环境，禁止用子进程 exit 0 作为环境正确性的证据。（AppImage 打包环境变量泄漏进宿主机子进程） `R-rust-g3313d0`
- [ ] 写版本/状态比较逻辑时，禁止用"值不相等"表达"需要同步/更新"的方向性判断，必须用有方向的谓词（祖先检查、semver 比较、版本号单调性）表达先后关系。写缓存时必须把比较逻辑依赖的所有外部输入写进缓存条目作为失效键，禁止只按时间 TTL 判新鲜。（版本比较只比 SHA 不等而不比祖先关系，叠加缓存不绑定本地状态导致更新通知误报） `R-univ-ge0d642`
- [ ] 写同步子进程调用（execSync/execFileSync/spawnSync）时必须把 timeout 作为必传参数按调用语境分别取值，禁止在共享选项工厂里用魔法数默认值覆盖所有调用方；写子进程失败处理时必须检查 error.code（尤其 ETIMEDOUT）并在用户文案中报出具体超时上限，禁止把所有失败笼统归为一句 'X failed'。（同步子进程超时被硬编码且不区分调用场景，慢环境（NFS）下更新必失败且报错不提超时） `R-univ-g60e98e`
- [ ] 写硬编码清单（支持平台/agent/插件列表）时必须从单一注册表派生并配 parity 守卫测试；禁止在安装/发布脚本中临时篡改 HOME/PATH 等环境变量而不做干净环境冒烟验证。（发布 commit 未同步更新 seed 数据与安装脚本的隐式耦合） `R-univ-g315cf9`

## cli, plugin-system, security
- [ ] 写命令级安全守卫（deny/allow hook、pre-push 检查）时，必须先结构化提取输入再匹配，并把引号、绝对路径、嵌套 shell、别名列为必测绕过用例；禁止用一条正则直接匹配原始命令文本就宣称“已覆盖”。守卫必须声明自己是 guardrail 而非安全边界。（用正则/字符串匹配守卫 shell 命令，被引号、路径、别名绕过） `R-univ-gd6a88f`
- [ ] 写路径沙箱/白名单判断时必须先 resolve（canonicalize）再做'目录包含'检查（父目录相等且路径分隔符衔接），禁止用 startswith 等字符串前缀匹配判断路径归属，禁止在检查与使用之间允许符号链接介入。（子进程/临时路径拼接须校验真实归属，禁止凭名字前缀推断安全） `R-univ-gdc5548`
- [ ] 写任何 exec/subprocess 调用时必须用参数数组形式并禁止 shell=True 或 f-string 拼接命令串；所有进入命令的值（分支名、文件名、env 变量）必须视为不可信外部输入，先校验白名单或用 shlex.quote 转义。（CLI 中把外部输入（git 分支名）未加转义直接拼进 shell 命令，导致注入/RCE） `R-go-ga49dff`

## cli, plugin-system, security, storage
- [ ] 写网络请求错误处理时必须在源头按 HTTP 状态码构造带类别和标识符（版本、平台、digest 等请求参数）的结构化错误，禁止把多种失败根因合并成同一条 generic 文案向上抛。（包管理器错误消息用同一 generic 文案覆盖 manifest 缺失与 archive 层缺失，导致上游 404 无法诊断） `R-univ-g6fd313`

## cli, plugin-system, storage
- [ ] 写'把用户输入转成内部标识符'的代码时，必须在消费点对照真实状态（图/磁盘）做消歧，禁止在解析期做有损规范化（如无条件剥扩展名）。修复这类问题时必须先收敛出单一的 resolve 入口再替换所有调用点，禁止逐点内联判断逻辑。做'存在才写'的文件创建必须用 create_new 等原子原语，禁止 exists()+write() 两步。（入口处有损规范化 key（剥扩展名）导致命令作用于错误文件，且逐调用点打补丁的修复方式必漏） `R-rust-g027e22`
- [ ] 写有多个入口（GUI command、CLI 子命令、API handler）的业务操作时，必须把步骤收敛到一个共享函数供所有入口调用，禁止在某个入口里保留带旧副作用的私有副本；为共享行为写『操作前后副作用不变』的守卫测试。（GUI 与 CLI 各自复制一份业务步骤，旧副本在功能演进后悄悄保留破坏性行为） `R-rust-g172dee`

## cli, plugin-system, testing
- [ ] 写跨层/跨模块的数据投影时必须保留源结构中所有语义字段（尤其多语言解析产物如 imported names），禁止只挑当前消费者用到的子集；写对聚合字段做匹配/过滤的逻辑时必须覆盖该字段的所有来源变体，禁止用单一字符串后缀启发式替代结构化匹配。（多语言依赖边只携带 import_path，--symbol 过滤丢失命名导入导致 JS 依赖者被整批漏报） `R-rust-gedd9e5`

## cli, release
- [ ] 写 shell 脚本使用非 POSIX 内置的外部命令（timeout、gtimeout、realpath、readlink -f 等）时，必须先用 command -v 探测并提供功能等价的回退路径；禁止把外部命令不存在当作业务失败处理。（Git hook 假定 GNU coreutils 存在，在 macOS 上 timeout 缺失导致探测必失败） `R-univ-g152d2a`
- [ ] 写任何会发起网络请求的脚本时，必须为每个下载/请求显式设置 connect-timeout 和总 max-time（或 TimeoutSec），并校验产物非空、失败时清理半成品文件；禁止裸调用 curl/Invoke-WebRequest/wget 而不带超时参数。（脚本网络下载缺少超时，安装脚本会无限挂起） `R-univ-gb23b24`
- [ ] 写分隔列表（PATH 等）的包含判断时必须先按分隔符拆分再精确比较元素，禁止用子串/通配匹配；写 shell 脚本时禁止用 TMPDIR、PATH、HOME 等标准环境变量名作为自己的变量名。（PATH 查重用子串匹配而非精确条目匹配，且脚本变量覆盖 TMPDIR 导致自删） `R-univ-g6d2a6f`
- [ ] 写 Makefile 时必须用 $(shell cmd) 执行 shell 命令，禁止直接写 $(cmd args) —— 那是变量引用，会静默展开为空；涉及发布/上传等不可逆命令的 recipe，必须用 make --dry-run 或 guard 测试验证变量非空。（Makefile 里直接写 shell 语法 $(cat ...) 而不是 make 的 $(shell cat ...)） `R-univ-g8ea692`
- [ ] 写安装/使用文档时必须让其中的命令在干净环境逐字跑通一次，禁止引用未发布的包名、未生成的路径或'假设已存在'的产物；把 dist/ 加入 .gitignore 时必须同时确认存在一条可用的交付路径（publish 流水线或文档中的 build 步骤）。（文档承诺的安装方式与仓库实际交付物不一致（npm 包被 gitignore，README 却教 npx）） `R-univ-g34e697`
- [ ] 写脚本文件（.sh/.py 入口等被直接执行的文件）时必须 chmod +x 并用 `git diff --cached --summary` 确认提交为 100755；禁止只用 `bash script.sh` 验证后就提交，这会掩盖 exec bit 缺失。（脚本文件以 644 模式提交，CI/环境中执行时 Permission denied） `R-univ-ge16adf`
- [ ] 写 `set -e` 下的 bash 计数逻辑时，必须用 `var=$((var+1))` 形式，禁止裸用 `((var++))`（或必须补 `|| true`）。写安装/卸载脚本里引用的 URL 分支名时，必须与仓库实际默认分支核对一致。（set -e 下 ((x++)) 自增在值为 0 时以状态码 1 退出，应使用 $((...)) 赋值） `R-univ-g7fc277`
- [ ] 写引用外部资源 URL/路径的脚本时，必须从单一事实来源（API、git 命令、配置）派生环境相关常量，禁止凭习惯硬编码分支名、版本号等会随仓库/环境变化的值；且必须用 CI 冒烟测试实际请求一次该 URL。（安装脚本默认分支硬编码与仓库实际默认分支不一致） `R-univ-g124507`
- [ ] 写版本号比较时必须先解析出全部 major/minor/patch 分量再比较，禁止把 'X.Y+ 约束'降级成只比 major；同一版本约束出现在多个脚本时必须收敛为一个共享的检查函数，禁止各脚本手写解析。（安装脚本只比较主版本号，22.5+ 的约束在 v22.0~22.4 上漏过） `R-univ-g5a5451`
- [ ] 写多目标构建（bin/lib/examples）时，本地验证必须跑 `--all-targets` 级别的检查；禁止只验证默认目标后就声称构建通过。新增或移动模块文件时必须把所有被 mod 声明引用的文件 git add 并入库。（bin 目标引用的模块文件缺失，本地只测 lib 目标而 mask 掉损坏的 bin） `R-rust-ga80602`
- [ ] 写 GitHub Actions 多 step 操作同一子目录时，必须用 job/step 级 defaults.run.working-directory，禁止在每个 run 命令里重复 `cd`；需要 Node/npm 的 job 必须显式 actions/setup-node 固定版本，禁止假设 runner 预装环境满足发布要求。（发布 workflow 中逐条 cd <dir> 脆弱且 npm 环境不完整，应使用 working-directory defaults 与 setup-node） `R-univ-gbb78ed`
- [ ] 写 curl（或其他 CLI）调用时必须遵守每个 flag 的位置语义，位置敏感选项（如 curl -q）必须放在第一个参数并加注释说明；禁止在 bash 中多处手写同一变量名而不使用 set -u 或引用同一处定义。（curl -q must be the first argument or it silently does nothing） `R-univ-gf0436d`
- [ ] 写 CI/DSL 脚本（nushell、bash 等）时必须以实际锁定版本的语法为准，禁止凭记忆使用旧版 API；引用构建产物名时必须从同一来源派生或加断言，禁止在两处手写可能不一致的字符串。（CI 依赖的工具链 API 过期且未在本地验证：nushell 0.80→0.95 语法破坏 + 产物名拼错） `R-univ-gfbdf15`
- [ ] 在 Nushell（.nu 文件）中写外部命令调用时必须用 `^前缀` 或 `run-external` 并逐个传参，禁止照搬 bash/PowerShell 的裸命令写法。（Nushell 中用 shell 语法调用外部命令（tar.exe -a ...）不会执行） `R-univ-g566bce`
- [ ] 写 shell 脚本时每个信号（EXIT/ERR/INT）只允许设置一次 trap，需要新增清理行为时必须扩展现有 handler 函数而不是再写一个 trap；禁止在脚本不同位置对同一信号重复 trap。（bash 多次 trap EXIT 后者覆盖前者，临时目录清理吞掉失败通知） `R-univ-g398270`
- [ ] 在生成文档/manifest/配置模板时，必须从唯一事实来源引用用户可见的标识符（命令名、包名、路径），禁止用另一个'恰好同名'的字段代替。（生成文档中用包名代替实际命令名，改名后文档指令失效） `R-univ-g7a0569`
- [ ] 写 shell/脚本代码时必须启用 `set -u`（或 `set -euo pipefail`），禁止引用未经定义校验的大写常量变量；新增使用某常量前必须先确认/添加其定义，并让 CI 校验所有变量引用都有定义。（新增日志调用引用了未定义的颜色变量（installer 脚本变量清单与使用点脱节）） `R-univ-gfad6bb`
- [ ] 写 PowerShell 脚本调用外部可执行文件时，必须在每次调用后检查 $LASTEXITCODE（$ErrorActionPreference=Stop 不会拦截非零退出码），禁止在失败时继续执行并打印成功信息；禁止硬编码单一命令入口名（如 pnpm.cmd），必须用 Get-Command 按候选列表探测回退。（PowerShell 脚本调用外部命令失败被静默吞掉且硬编码 .cmd 路径） `R-univ-gaa0e62`
- [ ] 写交互式确认/提示时必须先判断 stdin 是否为 TTY，非交互场景必须提供显式的自动确认开关（如 ASSUME_YES），禁止把空输入/EOF 直接当作"用户取消"处理。（交互式确认把非交互环境的空输入当作"用户取消"） `R-univ-gacd696`
- [ ] 写 shell/运维脚本调用外部命令时，必须先用 command -v 探测并提供回退或显式报错；禁止假设目标环境与开发机工具集相同，禁止用 2>/dev/null 掩盖 command not found。（运维脚本硬依赖单一外部命令（lsof），在最小化 Linux 环境直接失效） `R-univ-gadad60`
- [ ] 写 shell 脚本时必须对所有环境变量使用 `${VAR:-默认值}` 形式展开，禁止裸写 `${VAR##*/}`、`$VAR` 等假设变量存在的展开；分支匹配环境取值时必须提供兜底分支。（安装脚本假设 SHELL 环境变量总是存在） `R-univ-g601946`
- [ ] 写多行拼接日志/输出时，每个换行必须显式使用平台换行符（如 \n、#13#10），禁止依赖源代码的视觉换行；写『已成功/已删除/已保存』类消息时，必须放在对应操作返回值校验通过之后，禁止在操作前打印成功提示。（多行日志拼接遗漏换行符，且成功提示打印在操作验证之前） `R-univ-gc20855`
- [ ] 重命名任何用户可见的标识符（CLI flag、env 变量、公开函数名、配置键）时必须保留旧名作 alias 并标记 deprecated，禁止直接替换后随版本发布。（拼写修正式重命名（palletegen→palettegen）直接改公开 CLI 旗标与库名，未保留旧别名） `R-univ-g38c962`
- [ ] 写 CI/build 脚本修改源文件时，必须在替换后断言目标字符串确实出现在文件中（grep 验证），禁止依赖 sed 的退出码判断成功；禁止在正则里硬编码引号风格或按当前文件内容猜字符集，应捕获并复用引号、用宽松字符类保证幂等。（CI 脚本用 sed 改源文件时不验证替换是否发生，格式漂移导致静默 no-op） `R-univ-g7cc43c`
- [ ] 写 uname/平台名到发布物标识的映射时，必须让每个输出值逐字匹配下游命名约定（查证发布清单而非凭记忆），禁止把多个硬件变体合并映射到同一个粗粒度值或用宽通配符吞掉更精确的分支。（硬件架构枚举值不能凭假设合并：ARM 变体各自需要精确的发行物标识） `R-univ-g9e351d`
- [ ] 写依赖第三方发行资产（下载 URL、包名、二进制后缀）的映射表时，必须以该发行版实际发布的资产清单为准并在 CI 中对每个条目做存在性校验，禁止凭记忆或类比猜测命名。（硬件架构标识符必须跟随上游发行版的命名约定，不能凭记忆硬编码） `R-univ-g753c0b`
- [ ] 写部署/更新脚本时，覆盖任何二进制或被进程占用的文件前，必须先停止占用它的服务，或改用'写临时文件 + mv 原子替换'；禁止对运行中进程的可执行文件直接 cp/写入。（覆盖正在运行的服务二进制/替换文件前必须先停服务） `R-univ-g067ec6`
- [ ] 写安装/引导脚本时，必须在首次使用每个外部命令（wget、curl、jq 等）前用 command -v 检查并自动安装或显式报错，禁止假设环境已预装。禁止在 [ ] / test 中使用不加双引号的变量展开，尤其是 command -v 或可赋空值的替换结果。（安装脚本使用未先安装/校验存在性的外部命令，且未加引号的命令替换在空值时语法出错） `R-univ-g011d88`
- [ ] 写 shell 安装/依赖检查时必须显式判空（[ -z "$VAR" ] 或直接 if ! command -v），禁止对 command -v 的结果用未加引号的 [ ! -x $VAR ] 这类文件测试，因为它在变量为空时恒为假。（command -v 失败时空变量使 [ ! -x ] 恒为假，安装失败检查被静默跳过） `R-univ-g315fdf`
- [ ] 写 CLI 交互式代码（prompt、spinner、进度轮询）时必须先检查 process.stdin.isTTY / --json 标志并在非交互环境降级为非阻塞输出，禁止让任何 prompt 在无 TTY 时等待输入；写 --json 模式时必须保证 stdout 只有机器可读 JSON，禁止混入 spinner、进度条或装饰性日志。（CLI 交互式命令（prompt/spinner/轮询等待）未适配非 TTY / --json 环境，导致 CI 与 agent 调用时挂起） `R-univ-g0eda66`
- [ ] 写 cargo install（及 npm install -g、pip install 等全局工具安装）时必须先验证该包名在目标 registry 真实存在且是目标工具；禁止凭工具名臆测可从 registry 安装。（构建脚本依赖 crates.io 上不存在的工具包导致安装失败） `R-univ-g400da8`
- [ ] 写平台/架构探测代码时，凡平台存在二进制转译层（Rosetta、WOW64 等），必须用平台原生 API 二次确认真实硬件，禁止直接信任 uname -m / arch 等进程视角输出；发布目标和文档支持列表禁止多处硬编码，必须由单一来源生成或用守卫测试校验一致。（Rosetta 使 uname -m 报告 x86_64：架构检测误把进程架构当硬件架构） `R-univ-g639be5`
- [ ] 写前置环境/依赖检查时必须让它接收本次操作的目标作为参数并按需选择检查，禁止写无参的全量守卫对所有路径一刀切。（CLI 在目标不需要时也强制前置环境检查，把设备构建误绑到模拟器运行时） `R-rust-gd15815`
- [ ] 给路径追加扩展名时必须用 add_extension/with_added_extension；禁止对可能含点的用户可控文件名使用 with_extension 当作"加后缀"，除非明确要替换扩展名。（PathBuf::with_extension 会替换最后一个点之后的内容，给带点的文件名追加扩展名必须用 add_extension / with_added_extension） `R-rust-g8436be`
- [ ] 写重命名类改动时必须把工具/命令名提取为单一常量或配置项并在各处引用，禁止在输出文本、参数、文档中内联硬编码名称；重命名 PR 必须附带全文搜索旧名的 grep 守卫。（重命名 CLI/工具时只改入口文件，硬编码的旧名称散落在代码、文档与配置中未被同步更新） `R-univ-g1f4ce6`
- [ ] 写解析外部系统（上游发布页/API/HTML）的脚本时，必须用官方结构化 API 并对解析结果做非空与有效性校验，禁止假设第三方数据源的呈现格式稳定不变、禁止静默接受解析出的任何值。（解析外部 releases 页面 HTML 时未过滤 tag-only 条目，导致版本探测取到不可下载的 tag） `R-univ-g3bb7c7`
- [ ] 写 status/query/check 类 CLI 命令时必须把退出码定义为『命令是否成功执行』，禁止把查询到的业务状态（如 Running）映射为非零退出码，除非该协议被显式文档化。（status 查询命令的退出码被当作错误语义设计，导致健康服务返回非零） `R-univ-ga462a0`
- [ ] 在写 Windows batch 文件时，必须使用 `rem` 进行注释，禁止使用 `::`。必须使用无冒号形式 `goto label`，禁止混用 `goto :label`。（Batch 脚本中 :: 注释与 goto 带冒号标签在括号块内会破坏解析） `R-univ-gaa5e84`

## cli, release, security
- [ ] 写 new RegExp(str) 时必须对所有外部来源（参数、配置、URL 片段）的插值先做 escapeRegExp；禁止把未转义的用户字符串当作正则模式拼进去，且要用含元字符的输入写一条『不误匹配通配变体』的测试。（把外部字符串拼进 new RegExp 前必须 escapeRegExp，否则点号等元字符变成通配符） `R-univ-g352529`

## cli, release, storage
- [ ] 写 cfg!/cfg_attr 平台门控时必须先判断语义是 "Linux 专属" 还是 "非 macOS Unix 通用"，后者必须用 all(unix, not(target_os = "macos")) 或显式枚举 BSD 目标；禁止用 target_os = "linux" 兜底表达 "其他所有类 Unix 系统"。（Unix 平台判断漏掉 BSD：cfg!(target_os = "linux") 被当作 "所有非 macOS Unix" 使用） `R-rust-gd5d8a8`
- [ ] 写跨平台（cfg 条件）代码时，禁止用 _ 前缀重命名来消除 unused 警告；必须用 #[cfg_attr(...)] allow 或 `let _ = x;` 精确作用于未使用的平台分支。凡是被 _ 掩盖的参数，编译器将不再报『未使用』，相关逻辑会静默失效。（用 _ 前缀重命名参数静默化跨平台未用警告，导致权限逻辑被静默禁用） `R-rust-ge26efb`

## cli, release, testing
- [ ] 写 shell/lint suppress 注释时必须确认目标 CI 的 linter 版本并 disable 它会报的全部 code；禁止假设本地工具版本与 CI 一致，跨版本兼容性存疑的语法一律改写为显式 if。（Lint 工具版本不对齐：本地新版 shellcheck 通过，CI 旧版报错） `R-univ-g1c9b89`
- [ ] 提交任何生成产物（快照/录制/录屏）到仓库前必须先指认一个自动消费者（测试或 CI 校验）；禁止提交无人读取的生成物，也禁止用 linguist-generated 掩盖会腐烂的提交产物。（提交的 CLI 录制快照在重命名/输出变更后过时且无人消费） `R-univ-g339731`

## cli, security
- [ ] 写 shell 脚本拼接大段动态内容时，必须通过临时文件或 stdin 管道传递，禁止用未加引号的命令替换把内容塞进变量再当 argv；heredoc 含 $、反引号、<> 等字面量时必须使用带引号的定界符 <<'EOF'。（Git pre-push hook 把 $(cat <<EOF) 展开的 diff 当参数传递，导致 stdin 语义被破坏） `R-univ-g9790ed`
- [ ] 写任何'同一数据有 JSON 和 text 双输出'的 CLI/接口时，必须为每个 action 显式注册或匹配文本格式化器，禁止让新 action 落入只读单个字段的泛化 fallback；写错误消息时必须先脱敏可能含凭证的参数值，禁止把原始 payload（headers、token、JSON body）内插进 diagnostic 或日志。（结构化输出缺少 per-action 文本格式化器时，静默落入泛化 fallback 只打印一个字段） `R-rust-g7ebbde`
- [ ] 写 CLI/接口输入校验时必须在任何副作用（启动进程、写文件、发网络请求）之前调用一个统一的领域校验函数，禁止只做 JSON/语法级检查后把结构校验留给下游各处静默降级（filter_map/unwrap_or 丢弃非法值）；禁止在错误信息、日志、batch 结果中用 format! 内插含凭证可能性的用户输入，回显时只保留 flag 名并脱敏 operand。（在启动副作用之前完成所有输入校验，并禁止把含敏感信息的 CLI 参数回显到错误输出） `R-rust-g520e60`
- [ ] 停止后台进程时必须按启动时记录的 PID（pid=$!）kill，禁止用 pkill/killall/pgrep|xargs 按名称或模式匹配杀进程；写安全门禁/shell 白名单时必须覆盖命令调用的本地脚本文件内容，且禁止让拒绝规则与拒绝消息的承诺不一致（消息说允许的路径，规则必须真的放行）。（安全门禁只看命令行文本，模式级进程终止与被调用脚本绕过拦截） `R-univ-gb16434`
- [ ] 写命令白名单/豁免逻辑时必须把命令词解析到真实可执行文件（PATH 查找 + 拒绝相对路径和本目录同名文件）再做匹配，解析失败一律不豁免（fail-closed）；禁止对含 heredoc/子 shell 的命令在解析器中提前 return，必须扫完整行。（豁免判断信任命令名而不解析真实可执行文件，本地同名程序即可绕过安全守卫） `R-univ-g66df9d`
- [ ] 写'输出会被外部命令/解析器消费的字符串'的规范化逻辑时，必须把安全不变量收敛到单一出口函数并让所有变换路径复用，禁止在每个变换函数里独立调用通用 strip/normalize。修此类 bug 时必须排查所有产生同形输出的代码路径，禁止只修报告里提到的那个函数。（安全相关的路径规范化逻辑分散在多处，格式化函数绕过了既有守卫） `R-rust-gec4259`
- [ ] 写设备/环境能力探测时必须实现多信号源降级链（属性→服务状态→manifest/文件系统），禁止把单一属性或单一目录列表为空当作"不存在"的证据。（对系统状态信号做单源探测，未做设备碎片化兜底） `R-rust-gcfd4a9`
- [ ] 写从自由文本/命令行 token 提取“路径/实体候选”的启发式匹配时，必须在 yield 前做形状校验（含路径分隔符或文件扩展名），禁止把任意裸词直接交给可整串命中的锚定正则；每条匹配规则必须配一个“裸关键字误报”和“真实路径仍命中”的正反对照测试。（启发式分类器把任意 token 当路径候选，正则裸词匹配导致大面积误报） `R-univ-g103495`
- [ ] 写拼接用户输入到 CLI 命令行的 delegate 时，必须在用户输入前插入 `--`（end-of-options），禁止让用户输入的 `-` 开头参数可能被外层解析器吞掉；用子进程结果做安全判断时，禁止以『stdout 非空』作为放行信号。（Delegate 在调用子命令时必须用 `--` 终结选项列表，防止 option-like 命令被外层 CLI 吞掉） `R-univ-g99370d`
- [ ] 写通过 cmd/bash/zsh 间接执行外部命令的 wrapper 时，必须显式禁用 shell 初始化钩子（cmd 加 /d，bash 加 --noprofile --norc）；禁止裸用 `cmd /c`、`bash -c` 拼接执行不可信环境下的命令。（cmd /c 未加 /d 导致执行 AutoRun 注册表自启动程序） `R-univ-g8fcae3`
- [ ] 写启动外部命令的代码时，必须通过固定目录白名单解析出绝对路径再执行，禁止用裸命令名让 PATH 决定执行哪个二进制，也禁止把'检查存在'和'执行'分成两个独立步骤。写涉及 /var/run、/tmp 等别名路径的标识文件（PID/锁文件）时，必须在入口处先归一化到规范路径，禁止对同一资源允许两条路径各自派生锁。（按名字生成外部命令导致 PATH 查找可被劫持（TOCTOU）） `R-rust-g4bd8be`
- [ ] 新增安全相关的 CLI flag 或配置项时，必须从解析一路接线到运行时行为分支，并写一条'传 flag 后行为可观测改变'的守卫测试；禁止只添加字段/参数定义而不读取它，禁止安全降级是静默的。（CLI 安全开关字段已定义但未接入执行路径（--strict 静默无效）） `R-rust-gab3376`
- [ ] 写子进程等待逻辑时必须把'完成'与'成功'区分开，仅 exit code == 0 可映射为成功，信号/异常结束必须保留为独立的错误事件；禁止用 wait_check 的 Ok/Err 之外的手工位运算解码 wait-status，也禁止把任何 Err 分支的退出状态重新编码成 Done(0) 或默认成功。（wait_check_future 的 Ok(()) 被盲目映射为 Done(0)，子进程失败被吞成成功） `R-rust-gbb759a`

## cli, security, storage
- [ ] 写 launcher/部署脚本时必须 set -euo pipefail，且对可能失败的命令显式 `|| retcode=$?` 并在失败时跳过所有回写/清理步骤；禁止用 ignore_errors 或裸 set -e 掩盖失败。写二进制密钥/凭据的生成与复制时必须全程按 bytes 原样传递并校验格式，禁止经过文本编码、模板渲染或字符串管道。（脚本吞掉部署失败并污染二进制配置：错误码未传播、输出目录未预检、密钥按文本处理） `R-univ-g152d46`
- [ ] 写经过 adb/ssh 等传输层执行的远端命令时，必须每条只发一个无 shell 语法（无 &&、||、*、重定向、引号嵌套）的简单命令，在宿主语言里解析输出；禁止把本地 shell 复合语句（sh -c "..."、2>/dev/null || echo X）原样搬进远端调用，也禁止用 stdout 非空/等于哨兵字符串作为探测成败的唯一信号。（adb shell 中嵌套 sh -c 的引号与 2>/dev/null 依赖导致探测逻辑静默失效） `R-rust-ge0f21f`
- [ ] 写共享/世界可写目录下的文件时必须先用 symlink_metadata 校验已有条目的类型、uid 和权限，禁止'create_dir_all 成功即安全'；写缓存键时必须把所有影响输出的输入都编入键并由读写共用的单一函数生成，禁止手工拼字符串时凭记忆加参数；调用外部二进制的新版旗标时必须对'未知旗标'失败做降级重试，禁止硬性要求环境版本。（发布到共享父目录前未校验目录所有权与类型，缓存键遗漏了影响输出的参数，CLI 新旗标无降级回退） `R-rust-g2ba1d1`
- [ ] 写任何 Path.join/build_path 时必须先对所有外部输入做文件名清洗（剥离路径分隔符与 '..'），禁止把原始 CLI 参数/请求字段直接拼进路径；同一输入的多个 join 点必须统一走同一个 sanitize 函数。（用户输入直接拼进 PathBuf::join 形成路径穿越） `R-rust-g399b72`
- [ ] 写 DSL/配置解析器时，遇到可作用于后续条目的前缀标记（TAG:、flag、directive）必须用带状态的循环消费它，禁止把它当作数据的一部分匹配。写审计/扫描/备份类遍历代码时，单个目录或文件不可读必须降级为 skip+warning 继续扫，禁止让单点 OSError 中断整个扫描；禁止假设 list 后 stat 一定成功。（解析器把状态标记 token 当作数据吞掉，且遍历目录时单点失败导致整体崩溃） `R-univ-g3ede80`
- [ ] 写路径/命名等安全校验时必须按危险字符或白名单字符集判定，禁止对'位置固定的某个字符'或逐个枚举的恶意样例做黑名单拦截；同时任何安全校验函数必须附带覆盖已知绕过形态的守卫测试。（校验输入时用黑名单枚举模式，而非按危险字符/白名单判定） `R-rust-g173686`

## cli, security, testing
- [ ] 写安全拦截/过滤正则时，必须同时为"必须拦截"和"必须放行"（尤其是你推荐的替代方案本身）写双向断言测试；禁止在无词尾终结符保护的情况下用 \b 或裸 .* 扫过命令分隔符去匹配危险标志。（安全拦截正则只验证了"会命中"未验证"命中正确"：\b 边界误伤 --force-with-lease，且未锚定命令边界导致误伤同行内容） `R-univ-g5fcecd`

## cli, security, ui
- [ ] 写终端输出/转义/净化函数时，必须按渲染语义显式枚举需处理的字符集（至少包含 U+2028/U+2029/U+202E 等非控制但有副作用的字符），禁止用 is_control() 等标准库谓词作为安全边界的唯一判定。（输出净化器用 is_control() 判定转义，遗漏 U+2028/U+2029 行分隔符） `R-rust-g6deab3`

## cli, storage
- [ ] 写示例/脚手架代码时，数据文件路径必须显式、可配置或锚定到文档声明的运行目录，禁止裸相对路径；禁止把 *.db、*.sqlite、*-wal、*-shm 等运行时生成物提交进仓库，应写入 .gitignore。（示例项目 SQLite 数据库文件被提交到错误目录，相对路径随 CWD 漂移） `R-rust-gc798ae`
- [ ] 写 Tauri invoke 调用时必须让参数名与 Rust command 签名的 snake_case 参数名逐字一致，禁止沿用 JS 的 camelCase 习惯；跨语言 IPC 边界必须用类型化 wrapper 或守卫测试覆盖每个命令的参数名。（Tauri invoke 参数命名不匹配：前端 camelCase vs Rust snake_case） `R-react-g643ad8`
- [ ] 写路径/URL/任何带前缀语法的值时，必须用其结构化 API（components、前缀枚举、URL 解析器）按分支转换，禁止用 trim_start_matches/replace 等字符串操作删除协议或平台前缀；禁止用 to_string_lossy 承接文件路径等非保证 UTF-8 的数据。（用字符串 trim 处理结构化路径前缀导致 UNC 盘符路径失效） `R-rust-gd520c0`
- [ ] 写健康检查、监控报表或 dry-run 时，必须复用与实际变更/恢复动作相同的判定谓词（提取共享的 selector/predicate），禁止用另一套时间阈值或启发式重新定义同一概念；当某条规则变更时，必须搜索并同步所有实现该规则语义的调用点。（健康检查/统计与实际恢复逻辑使用不同的"stale"判定规则） `R-rust-g5cde4e`
- [ ] 写解析外部命令/协议结构化输出时，必须用内容中被协议排除或可转义的字节做帧界（如 NUL/-z、长度前缀），禁止用换行或'通常不出现的可打印字符'当分隔符；接口承诺相对某基准目录的路径时，必须显式锚定该基准（pathspec top、abs path、chdir），禁止依赖进程 CWD 隐式成立；解析到不完整记录时必须报错，禁止静默丢弃当空结果。（用可打印分隔符拼接子进程结构化输出会把字段内容里的字符当成帧界） `R-rust-g9b4583`
- [ ] 写 dry-run/preview 分支时必须复用与真实执行相同的校验流水线：先算结果、先跑全部校验，再在写入点判断 dry_run 早退；禁止把校验放进 `if !dry_run` 块内或让预览走独立的早退 return。（dry-run 提前 return 跳过真实写入路径上的校验，导致预览与实跑行为分叉） `R-rust-gf0c20e`
- [ ] 写 parse→render→write 回环的工具代码时，必须在写入前用最终渲染结果与原始文件字节比较来判定 no-op；禁止在各业务路径分别用中间数据结构判等，禁止让同一 no-op 语义在多个入口重复实现。（写回类工具必须以最终渲染结果与原文件字节比较来判定 no-op，而不是在中间层比较） `R-rust-g56ba6d`
- [ ] 写 CLI 命令分类/副作用触发逻辑时，必须先排除 --help、-h、--version 等纯打印参数再执行删除、写入等破坏性操作；禁止只根据命令词匹配就触发副作用。用守卫函数集中处理而非在每个调用点散落判断。（CLI 副作用判定只看命令名，忽略 --help/-h 等非执行参数） `R-univ-gbab3ea`
- [ ] 写批量逐条处理的循环时，禁止用 `?`/异常直接抛出单条错误，必须 match/try-catch 收集失败并继续，把失败计数和明细放进最终报告。写有回退路径（默认值/降级解析）的解析代码时，必须把每次回退显式上报为 warning，禁止静默降级。（批量导入循环中 `?` 提前返回，吞掉整批进度报告） `R-rust-g9bb82a`
- [ ] 写幂等 CLI 子命令或运维脚本时，必须区分『已完成』与『不存在』两种状态：目标已处于最终状态时返回 success，禁止把它当 'unrecognised/not found' 抛错误退出码。校验前必须同时查询目标所在的所有状态集合。（幂等操作被当成错误处理：已执行的状态不应返回 error exit code） `R-univ-gbac84a`
- [ ] 写'判断字符串是否以某语法 token 开头'的逻辑时，必须验证 token 的完整边界（如点号后必须紧跟分隔符或到结尾），禁止用单个前缀字符（如 StartsWith('.')）代替结构判断——该字符可能同时是合法的数据内容。（用 StartsWith('.') 判断相对路径 token，把点前缀文件名误当成相对路径标记） `R-univ-gbde59e`
- [ ] 写 libc / FFI 绑定时必须按最窄的 target_os/target_vendor cfg 声明可用性，禁止把符号存在性绑定到 cfg(unix) 或 target_vendor="apple" 这类宽泛条件；引用平台特有符号前必须先确认它在所有声称支持的目标上存在。（假设所有 unix 目标都提供同一个 libc API：os.system/SYSPROTO_CONTROL 在 iOS 系列平台不存在导致编译失败） `R-rust-g9d72ef`
- [ ] 写'查询某状态是否成立'的谓词时，必须先校验该状态依附的实体（目录/文件/表行/缓存键）真实存在，不存在时返回'未发生'而非沿用持久化记录；禁止把元数据记录单独当作事实来源。（谓词函数未先验证前提实体存在，导致对不存在状态误判） `R-univ-gb7e18c`
- [ ] 写跨进程持久化的文件路径（shim、快捷方式、配置里的可执行路径）时，必须考虑写入方与读取/执行方进程位数不同导致的文件系统重定向；禁止把依赖当前进程视角的路径（System32/Sysnative/SysWOW64）不加转换地落盘，并禁止假设虚拟别名（Sysnative）对所有进程可解析。（写入 shim/持久化路径时未考虑 WoW64 文件系统重定向，x86 进程读写 System32 路径彼此不可见） `R-univ-gb564e8`
- [ ] 写 try/finally 清理代码时必须对每个被清理的变量做非空守卫（或改用语言级的 using/dispose/defer），禁止在 finally 中假设 try 内的赋值已成功。新增可释放资源时必须同步更新 finally 清理清单。（finally 块中对可能未初始化的资源对象无条件调用方法） `R-univ-g37bf55`
- [ ] 写 Git fetch refspec 时必须给非 HEAD 固定场景的 refspec 加 `+` 前缀（如 `+refs/heads/*:refs/remotes/origin/*`），禁止依赖默认的仅 fast-forward 更新来同步远程跟踪分支；并禁止假设 fetch 成功即引用已更新。（Git fetch 未加 + 前缀导致 force push 后分支不更新） `R-rust-g6a2852`
- [ ] 写校验/比对函数时必须让『失败』与『否定结果』类型可区分（用枚举或具名错误），禁止在布尔判断处用 unwrap_or(false)/ok(false) 吞掉 Err。扫描多条目状态时禁止在第一个命中处提前 return，必须先完成全部不变量校验。（布尔吞错把补丁失效伪装成干净状态） `R-rust-ga8ea93`
- [ ] 写任何带模拟/只读模式（--dry-run、--plan、--dry、check-only）的函数时，必须在函数入口、任何网络请求或磁盘写入之前检查该标志并提前返回；禁止把模式检查放在某个具体分支的 fallback 位置，也禁止让模式标志只拦截其中一条代码路径。（dry-run 短路检查必须放在会产生副作用的路径之前） `R-rust-ga364ba`
- [ ] 写语言/格式识别时，language 判定和 parser/grammar 选择必须分开建模，凡是某语言存在超集变体（jsx/tsx、gyp、方言）必须有按扩展名或内容选变体的机制。禁止只靠解析成功与否判断正确——解析器在错误语法下也『成功』产出 ERROR 树，任何基于解析的功能必须有一个 fixture 断言 root 无 ERROR 节点。（扩展名→语言映射吞掉子语法变体：.tsx 被当作 TypeScript 解析，JSX 静默降级为 ERROR 树） `R-rust-gea86b2`
- [ ] 写'透传/转发/原样输出'的代码路径时，必须从入口到出口全程走字节通道（bytes -> bytes），禁止混入 String 解码、trim、换行规范化或任何行级 scrub。写按路径读文件的代码时，必须默认把路径当字面字符串打开，禁止先过 glob/正则解释，除非该参数被显式声明为 pattern。（工具把'路径/字节透传'误当'文本/模式'处理：glob 元字符路径、UTF-8 lossy 解码、换行规范化破坏了本应保真的输出） `R-rust-gc3f92f`
- [ ] 写目录遍历/文件扫描逻辑时必须把 read_dir、entry 元数据等每一步的 Err 当作带路径的一等结果向上传播（fail-closed 报'无法判断'），禁止用 flatten()、.ok()、filter_map(Result::ok) 等把 Err 静默吞掉后当作'条目不存在'。（目录遍历用 flatten()/忽略 Err 吞掉 IO 错误，把'读不了'误判为'不存在'） `R-rust-gad447a`
- [ ] 写'打开文件再操作'的代码时必须用 create(true) 或显式确保文件存在；禁止对'可自动补齐的环境前置条件缺失'使用 panic/崩溃处理。（文件路径校验默认假设文件已存在，导致首次导出时崩溃） `R-rust-g97603f`
- [ ] 写'修饰输出名/路径'类功能时，必须把命名逻辑收敛到一个单一函数并在所有命名来源（默认名与用户指定名）统一调用；禁止只在默认分支打补丁、漏掉用户显式指定的路径。修完必须补一个覆盖所有相关选项组合的测试。（CLI 输出文件名后缀逻辑只改了默认路径分支，漏掉 -o 自定义文件名分支） `R-univ-g57e49c`
- [ ] 写跨平台代码处理路径/句柄等 OS 返回值时，必须在所有目标平台上验证其字符串形态（尤其是 Windows 的 \\?\ 前缀），禁止假设库返回值可直接作为普通字符串使用。凡涉及 Windows-only 行为的修复，必须在测试或 CI 中说明其验证方式。（Windows 文件监视事件路径含 \\?\ 前缀，未剥离导致命令匹配与输出路径不合法） `R-rust-gcc9cc3`
- [ ] 写字符串拼接生成 shell 命令时必须选定一种引用策略（统一单引号包裹或统一转义），禁止同时叠加反斜杠转义和双引号包裹；含空格/特殊字符的路径永远整体加引号而不是逐字符替换。（shell 命令拼接路径时用反斜杠转义空格，双引号内转义失效） `R-cpp-g261a19`

## cli, storage, testing
- [ ] 写重试/搜索循环的终止条件时，必须直接验证你真正关心的性质（如往返重建逐字节相等），禁止用文件大小、长度、时间等代理指标判成功；凡是有重试的循环必须同时有总尝试次数上限和失败时的诊断输出，禁止只依赖单一参数 cap。（用代理指标（文件长度）代替真实验证（往返重建相等）作为循环退出条件，导致无限循环） `R-go-g56e5ed`
- [ ] 在写入结构化记录（日志/审计/结果行）时，必须将记录器独占了解的每个结果事实（超时、终止信号、退出代码）捕获为显式字段；禁止通过下游匹配输出字符串来推断它们。（Never infer process outcome from output text: carry termination status in structured data） `R-rust-gbed781`

## cli, storage, ui
- [ ] 写归一化/清洗流水线时必须把『会改变值的操作』（resolve、join、canonicalize、decode）放在前，幂等的 normalize/clean 放在最后收尾；禁止对中间产物假设『上游已归一化』。生成新值的每个返回点都要重新过一遍归一化。（路径/URL 归一化步骤顺序错误：normalize → resolve 后未再 normalize） `R-rust-gbe07c4`

## cli, testing
- [ ] 写解析用户输入 DSL（选择器、路径、表达式）的代码时，必须把所有语法分支收敛到一个统一入口函数，并列出所有调用方共用；禁止在个别 handler 里内联自己的 fallback 解析或把未识别语法静默降级。文档承诺的每种语法必须有一条跨命令入口的端到端守卫测试。（公开文档的选择器语法必须与实现端到端对齐，禁止只走 querySelector 单通道） `R-rust-gae3b33`
- [ ] 写按位置（file/line/column）去重或匹配的代码时，必须在键里加入语义区分字段（kind、name、receiver、target）；禁止假设一行/一处只对应一个逻辑实体。（去重键太粗：用 file+line 当身份把同行的不同调用误合并） `R-univ-gc9ba0b`
- [ ] 写批量文件遍历/处理循环时，禁止把单个条目的错误静默折叠成 None 或裸计数——必须保留 (条目标识, 原因) 并向上报告；禁止在任何 I/O 成功之前输出该条目的成功状态（如语言、大小、已扫描标记）；遍历器错误携带的路径入账为『文件』前必须验证 is_file()，目录错误不得计入文件统计。（文件遍历器静默吞掉读文件错误，只计数不报告原因） `R-rust-g924d04`
- [ ] 写批量文件/网络处理循环时，必须把每条的读取失败捕获为该条目的 status:'error' 结果并累加错误计数，禁止让单条 IO 异常中断整批或被静默吞掉；CLI 的退出码必须由错误计数而非第一个异常决定。（批量检查遇文件级错误不应整体吞掉或崩溃，需保留每项错误结果继续处理） `R-univ-gcf5c69`
- [ ] 写涉及外部进程/IO 的测试时，必须把 timeout/sleep 设为最慢合法环境的上界（秒级而非毫秒级），禁止用本地耗时加小余量；只有当"超时本身是被测行为"时才允许用极短超时。断言 interrupted/超时类布尔值时必须附带 stderr 等上下文信息。（单元测试中的进程/命令超时必须覆盖最慢合法环境，不能按开发机耗时设阈值） `R-rust-g54df2f`
- [ ] 编写面向用户的文档、工具描述或提示技能时，如果其中描述了数值阈值或风险级别，必须从运行时使用的共享常量/固定装置中获取它们，并添加一个解析文档并在边界处断言评分器行为的一致性测试。禁止使用分类确定性措辞（如“将会失败”、“保证安全”等）描述启发式或图/静态分析结果——将边缘/匹配表述为验证线索，并记录不完全性（部分结果、截断、动态调度）限制。（文档中的阈值和确定性措辞偏离了运行时评分器） `R-univ-ga5e6d5`
- [ ] 写'引用/依赖指向另一个配置实体'的功能时，必须让引用解析为已有实体的具名条目并在产生任何副作用（运行、写文件）之前做存在性与唯一性校验；禁止为被引用对象单独构造一条未经过同一变换管线（参数展开、列对齐）的平行执行路径。（跨组合特性（参数扫描 × 基准引用）各自正确但组合维度未对齐） `R-rust-g3e1258`
- [ ] 解析分事件类型的流式输出（stream-json/NDJSON）时，必须先按事件 type 分流，最终结果字段只允许 last-wins 覆盖赋值，禁止把中间事件的文本块与最终结果累积拼接；除非明确需要全文 transcript，才可聚合所有 text 块。（流式 JSON 解析把中间叙述文本拼进最终结果，应只取 result 条目） `R-univ-gb18671`
- [ ] 写解析器/校验器时必须让输出显式区分'合法空值'与'解析失败'（malformed/error 标志通道），禁止把无法识别的输入静默折叠成零值后走成功路径；凡是为 gate 做决策的解析，异常输入必须 fail-closed。跨脚本共享的正则禁止使用 locale 相关字符类（[[:alnum:]]、\p{L}），用显式 ASCII 类并固定 LC_ALL=C。（解析器把无法识别的输入静默归零并按'无数据'成功退出，而不是标记未知状态） `R-univ-g9f8058`
- [ ] 写 CLI 参数改写/过滤逻辑时，删除关键字必须限定位置（仅第一个位置参数）并在匹配前跳过 flag 及其取值；禁止对任意位置的参数做无条件值匹配后丢弃。（CLI 参数改写时用全量匹配删除子命令，误吞同名标志值） `R-rust-g9ff69a`
- [ ] 写解析外部工具输出（cargo/go test/npm/gcc 等诊断）的代码时，必须在做任何前缀、正则或关键字匹配前先剥离 ANSI 转义序列；禁止假设工具输出永远是纯文本。（解析外部命令输出前必须先剥离 ANSI 颜色码） `R-rust-g49835f`
- [ ] 写任何校验/状态报告命令时，必须先按对象的生命周期状态判断它是否还能执行补救动作，只对可补救的对象报 blocker 并影响 exit code；禁止对终态对象（archived/retired/deleted/disabled）报告要求其执行修复的违规。（校验/状态命令对所有生命周期状态的记录统一套用阻塞规则，忽略'该状态是否还能执行补救动作'） `R-univ-gff54c3`
- [ ] 写'宁可存疑/降级为 cannot-tell'逻辑时，必须先验证不确定性来源属于可能改变结论的证据集合（如 tracked/权威来源），禁止让不可恢复证据的读取失败掩盖确定性结论；遍历文件系统时禁止用 flatten()/unwrap_or_default() 吞掉每个条目的错误，必须保留错误及其路径。（IO 错误被 flatten/过滤吞掉后，检查器把'读不到'当成'确凿丢失'，反而掩盖真实问题） `R-rust-gcb9701`
- [ ] 写'解析文件→修改→重写原文件'的代码时，必须在中间结构里保留所有影响输出格式的原始字面细节（分隔符、后缀、缩进风格），禁止用硬编码默认格式重建用户文件。改这类代码时必须补往返一致性测试。（重写解析过的文件时丢弃分隔符后缀，破坏往返一致性） `R-rust-g9b13f2`
- [ ] 写 DSL/配置/测试头这类非结构化输入解析时，必须区分'不认识的行'和'认识但格式错的行'，后者必须告警或报错；禁止用 strip/正则匹配失败作为静默跳过的依据。参数解析后必须校验非空等基本有效性。（宽松前缀/后缀 strip 链把格式错误的 DSL 属性静默解析失败当作'不存在'） `R-rust-gc248b6`
- [ ] 写 push/pop、lock/unlock、enter/exit 等栈式配对操作时，必须保证 pop 与 push 在同一控制流条件下执行（用同一 bool 标志或 RAII guard）；禁止条件 push 之后无条件 pop。（栈式状态回退（push/pop 配对）必须在未 push 的分支跳过 pop） `R-rust-gedf85d`
- [ ] 写解析/校验函数时必须区分'正常缺省'和'非法输入'：前者可用 Option，后者必须用带上下文的 Result 并在调用点用 ? 传播；禁止用 `if let Some` 吞掉解析结果，也禁止在解析函数体内用 `?` 把错误静默降级为 None。（解析器用 Option 返回吞掉'缺少分隔线'错误，畸形测试文件被静默跳过） `R-rust-g52e1af`
- [ ] 写解析器对空行/分隔符做合法性判断时，必须向前看下一个有效 token 再决定是否拒绝，禁止只凭当前行内容立即返回错误。（解析器拒绝空白行时未考虑其后是否为合法前置内容（属性行）） `R-rust-gafb10d`
- [ ] 写带手写标签/键名的多分支格式化时，禁止让标签字面量与插值变量在不同分支间靠人工对应；必须用辅助函数或常量把标签与数据绑死，并为每个分支写输出断言测试。（模式匹配分支里手写标签与变量错位） `R-rust-gb38f0d`
- [ ] 写任务/脚本入口时必须参数化复用已有的 setup 实现，禁止为子集场景复制粘贴流水线步骤；shell 里必须先单独执行并检查探测类子命令的退出码，禁止把 "$(cmd)" 直接嵌在比较表达式中掩盖失败。（任务脚本重复实现同一套 setup 逻辑，副本悄悄缺失关键步骤） `R-univ-gc5d779`

## cli, testing, ui
- [ ] 写统计/报表展示时，必须让数据来源的每个分支都携带对应的口径标签（尤其降级分支），禁止同一标签覆盖多个数据源；任何静默降级路径必须能从输出文本中被用户识别。（降级数据源时沿用旧标签，误导统计口径） `R-univ-g17a0c1`

## cli, ui
- [ ] 写终端/文本表格输出时必须为每个字段先构造转义后的 display 字符串，列宽计算和打印必须用同一个 display 值；禁止把用户可控的原始字符串（文件名、路径、输入）直接 print。另外禁止用字节长度 .len() 代替显示宽度做对齐计算。（输出含换行的文件名时未转义，破坏终端列式输出） `R-rust-gf7e5e2`
- [ ] 写表格式/列对齐输出时，必须先枚举该列所有可能的内容类型并分别测量宽度后取 max，禁止让某一列对部分行退化为手工拼空格或借用其他语义的宽度。禁止把调试用 println!/print! 留在提交里。（ls -l size 列复用同一宽度，设备文件 major/minor 显示错位） `R-rust-g0978a1`
- [ ] 写面向用户的提示、问句、选项 label 时必须用用户视角的词汇（任务目标、得到什么、代价是什么），禁止把内部变量名、概念名（budget/threshold/signal/candidate）或实现分支逻辑直接写成文案。（面向用户的提示文案泄露内部实现术语，把工程决策包装成用户选项） `R-univ-g2d6322`
- [ ] 生成'自包含'产物（SVG/PDF/邮件 HTML/静态页）时必须假设离线、无网络的下游渲染器：禁止 @import 或引用任何远程资源，每个 var() 必须带字面 fallback 或 :root 兜底值；当同一产物会被多个能力不同的解释器消费时，必须按能力最弱的一个设计。运行时依赖必须 pin 版本并写明失败时的降级行为。（为浏览器渲染生成的 SVG 内联了远程字体与 var() 颜色，离线渲染器（sharp/librsvg）得到黑图且依赖解析失败） `R-univ-g8b37a3`
- [ ] 写 panic hook、signal handler、Drop 清理代码时，所有 I/O 必须用忽略错误的写法（如 `let _ = writeln!(...)`）；禁止在其中使用 println!/eprintln!/unwrap/expect 等任何可能 panic 的调用。（panic hook 内禁止使用可 panic 的 I/O（println!/eprintln!），必须忽略写错误） `R-rust-g49d280`
- [ ] 生成会被用户复制执行或写入脚本的 shell 命令时，禁止加只在单一 shell（如 POSIX 单引号）下合法的引用/语法；必须选用跨 shell 通用的最小形式。（生成的 shell 命令字符串里加了 CMD 无法解析的引号） `R-rust-ga1808e`
- [ ] 写 match/switch 分发外部系统传来的字符串枚举时，必须为 None/undefined（字段缺失）和 _/default（未知新值）分别提供兜底 arm，且兜底 arm 必须返回有意义的输出而非 None；禁止在用户可见的消息函数里让未知值返回 None 或复用其他具体 case 的文案。（对可能缺失或未知的枚举字段做 match 时，未知/缺失值静默落入 None/default，用户得不到任何解释） `R-rust-gef7403`
- [ ] 写双击可直接运行的批处理脚本时，必须用 `call :main` + 末尾 `pause` + `exit /b %errorlevel%` 包裹入口，禁止让脚本顶层自然走到文件结尾；定义 cmd 标签时必须写 `:label` 形式，禁止 `label:` 后置冒号写法。（双击运行的 .bat 脚本执行完立即关窗，且顶层 goto 标签缺少冒号导致标签永不生效） `R-univ-g9ea6bb`
- [ ] 写 shell-out 调用外部命令时，必须使用该命令的机器可读/结构化输出模式（如 --listmonitors、--json），禁止 grep/cut/awk 切割人类可读输出后当作参数或数据源；必须检查退出码并记录 stderr，禁止只取 stdout 后静默忽略失败。（调用外部命令解析其输出时，未按机器可读接口解析且忽略 stderr 与失败退出码） `R-rust-g22b135`
- [ ] 写 shell 命令拼接时必须对所有含空格可能性的参数（路径、URL、文件名）加引号，并优先使用参数化 API（shell=False / 参数数组）；禁止把用户可控字符串直接拼进命令行字符串。（通过 shell 拼接传路径时未加引号，特殊字符路径被 cmd 拆词或注入） `R-univ-gfaa9c0`
- [ ] 写 TUI 或任何需要"重建视图"的逻辑时，必须把内容的原始来源（文件路径、stdin、内存字符串等）持久保存在状态里并按来源分支重载；禁止假设内容一定能从磁盘重新读取。（TUI resize handler only reloads file-backed documents, silently dropping piped stdin content） `R-rust-g69e6e7`
- [ ] 写调用外部命令（open/xdg-open/explorer/start 等 OS 专属工具）时必须用条件编译或跨平台库按目标平台分发，并收敛到唯一函数；禁止为单平台 API 写无分支的直接调用。（硬编码平台命令 open 而不按目标平台分支，非 macOS 上打不开目录/URL） `R-rust-g133ec9`
- [ ] 写输出 ANSI/控制序列的跨平台 CLI 时，必须在发出序列前处理 Windows VT 模式启用（如 SetConsoleMode / crossterm supports_ansi），禁止把 is_terminal() 或 TERM 环境变量当作「支持 ANSI」的充分条件。（Windows 控制台未启用 VT 处理就输出 ANSI 转义序列） `R-rust-g9d220f`
- [ ] 写 TTY/终端检测时必须按流（stdin/stdout/stderr）分别建模，禁止用单一 isatty 结果代表整个程序交互性；写测试需要改环境变量或全局静态时必须把用例序列放进隔离子进程执行，禁止依赖 #[serial] 来掩盖共享状态。（检测终端交互性只检查 stdin，遗漏 stdout/stderr 被重定向的情况） `R-rust-g72dbc9`
- [ ] 写持有副作用的 RAII 守卫（终端 raw mode、锁全局状态、改变工作目录）时必须用命名绑定并在作用域内的最终 I/O 之前显式 drop()；禁止用 `let _guard` 匿名绑定后又在同一作用域内输出依赖干净状态的打印结果。（RAII 终端守卫未在最终输出前释放，导致 stdout 内容被破坏） `R-rust-g681462`
- [ ] 写坐标/索引定位代码时必须先确认该 API 的索引基（0 基还是 1 基）以及坐标是字符格还是像素，禁止凭视觉直觉硬编码偏移魔数。（终端光标定位偏移错误：MoveTo 使用了错误的 0 基坐标偏移量） `R-rust-g24b2cf`
- [ ] 写任何用「总量减已用量」推导长度/大小/索引的代码时，必须用 max(0, ...) 钳制下界；禁止把裸减法表达式直接作为数组长度、乘法次数或切片参数。（终端宽度减法算填充长度未钳制为非负，短行导致负值引发异常/乱码） `R-univ-g8093b6`
- [ ] 写 GUI 错误处理时必须让每条错误同时进入日志/stderr 和 UI，禁止把错误文本只绑定到界面控件；修同类问题时优先抽统一的 report_error 出口，禁止在每个分支手工补 print。（GUI 错误信息只写进控件，终端/日志里完全看不到） `R-univ-g891f8d`
- [ ] 写 TUI/富文本换行时必须基于 grapheme 的显示宽度直接产出源行字节区间（Range），禁止先用通用文本库转成 String 再用 find 反推偏移；写单行标题/摘要字段时必须显式截取首行或截断，禁止把可能含换行的原始消息整段赋值。（第三方换行库丢弃缩进与空白，且 emoji 宽度计算错误导致滚动偏移错位） `R-rust-g7dca72`
- [ ] 写 TUI 修饰键组合（如 Shift+Enter/Ctrl+Tab）时，必须先在终端初始化时启用键盘增强协议并在退出时 Pop 恢复；禁止只写事件处理侧的 modifiers 判断而假设终端会上报修饰符。（TUI 里检测 Shift+Enter 未启用终端键盘增强协议，导致按键永远收不到修饰符） `R-rust-ga54df2`
- [ ] 写折叠、汇总、合并类的显示层逻辑时，必须先显式计算『最新/最后一条重要条目』并把它排除在折叠之外；禁止只按内容类型无条件聚合，禁止把工具活动行、pending 占位等非对话消息当作新回合的开始。（折叠/汇总渲染必须豁免最新一条重要条目） `R-rust-g8e32a0`

## concurrency
- [ ] 写生成子进程/子代理/后台任务的启动提示或配置时，必须显式声明其工作目录和可写范围；禁止假设子执行体会继承正确的 cwd 或自行推断仓库根。同时指明应使用哪一份工具/协议副本，禁止让子执行体使用其工作目录内可能过期的副本。（Spawned worker prompt omits explicit working directory, causing writes to leak into the wrong checkout） `R-univ-g135b08`
- [ ] 写 try_send 到有界 channel 时必须区分 Full 与 Disconnected：对状态同步类消息，Full 必须触发 pending 重试机制，禁止用 `let _ =` 或只 match Disconnected 就静默丢弃。（try_send 到有界 channel 遇 Full 被静默丢弃，导致 UI 状态与后台 worker 永久失步） `R-rust-g2f9cda`
- [ ] 在 Rust 异步代码中，避免使用 `AtomicBool` + `Notify` 组合来同步状态与等待，改用 `CancellationToken` 消除检查与等待之间的竞态窗口。（Async Closure Signaling Race Condition） `R-rust-gc6cd49`
- [ ] 写 spawn/exec 子进程代码时必须确保所有非必要 fd 带 FD_CLOEXEC（打开时就设置，或在 spawn 前全量清扫）；禁止假设第三方库/框架自己会清理继承 fd。（spawn 子进程前未设置 FD_CLOEXEC，导致继承的 fd 泄漏使父进程/管道 hang） `R-rust-ga4ccbb`
- [ ] 写读取共享/竞争性系统资源（剪贴板、文件锁、设备句柄）的 watcher 或消费者时，必须用有限次退避重试包裹首次读取，只重试瞬时 Err，成功与明确的空结果立即返回；禁止单次读取失败就记日志并永久丢弃该事件。（剪贴板 watcher 单次读取共享系统资源：瞬时句柄竞争被当作终态错误，变更事件被永久丢弃） `R-rust-g7be8ac`
- [ ] 写带预算/配额的循环时，必须在每次执行外部调用或消耗性操作之前检查预算并 break，禁止把限额检查放在整批处理完之后作为"下一轮"的开关。（工具调用/预算上限在整批处理完后才检查，多出的调用在限额生效前已全部执行） `R-univ-gfa057f`
- [ ] 写进程停止/清理逻辑时，必须等待实际持有资源的进程（或整个进程组）退出，禁止仅以 leader/父进程的存活作为「已停止」的判据；且使用 kill(pid,0)/kill(-pgid,0) 探测时必须处理 zombie、EPERM、ESRCH 在不同平台和容器（PID 1 不 reap）下的语义差异。（进程停止只等待 leader 退出，未等待整个进程组释放资源） `R-univ-g08b710`
- [ ] 写 catch_unwind 包裹 C 回调的 FFI 代码时，必须把用户状态和 panic 槽一起放进经 data 指针传递的 struct，禁止用 thread_local 或全局 static 做跨 FFI 通道，禁止自造魔数返回码模拟控制流。（跨 FFI 边界传递 panic 时不要用 thread_local + 全局哨兵值） `R-rust-g6ba542`
- [ ] 写往 LLM/agent 消息序列追加 system/user 提醒的代码时，必须先检查序列尾部消息类型（tool_result 后禁止追加独立 user message，应织入 tool-result 的附加文本）；禁止把消息 push 埋进共享函数内部而不暴露插入位置语义。（Consecutive user messages after tool results: forced reminders must be woven into the tool-result turn） `R-univ-g852607`
- [ ] 写多阶段状态机时必须把'需要付出代价才能确认的事实'作为显式字段随记录传递，禁止在下一个阶段仅凭重新读取可变外部状态来重新推断同样的事实。凡是两条路径观察到相同表象但语义相反时，必须引入区分字段。（验证阶段确认的事实必须在回滚/后续阶段延续，不能重新推导） `R-rust-g709407`
- [ ] 写竞态佐证/确认逻辑时必须逐字段核实证据：Option 字段为 None 时视为无证据，禁止把『路径走到了某分支』当作『观察到了差异』。凡是把 Option/nullable 字段直接转成 bool 判断的地方，停下来问 None 的语义。（把『读到了但字段为空』当作『读到了且一致』来采信佐证） `R-rust-g899d8e`
- [ ] When sharing mutable state across threads, you must use `Atomic` types or `Mutex`/`RwLock`. Never write raw pointers or non-atomic fields concurrently without explicit synchronization.（Data Race in Shared Index Set without Atomic Synchronization） `R-rust-gb43708`
- [ ] 写 async 并发流水线时，凡消费端 await 可能因下游背压而长时间挂起（channel send、下游写库），必须把该 await 放进每个任务自己的 future（for_each_concurrent / JoinSet spawn），禁止用 buffer_unordered + 含 await 的 for_each 组合假装是并发。（buffer_unordered 搭配下游背压 send 会让整个并发流被卡死） `R-rust-g16f648`
- [ ] 设置基于超时的锁/TTL/租约时，必须先问『持有者在释放前最多可能占用这个锁多久？』——禁止将租约等同于单次操作的超时。（锁租约只覆盖单次执行时长，未考虑 worker 领取多个任务后的排队等待） `R-rust-g3dff49`
- [ ] 写对外部系统（进程表、文件系统、网络流）返回的集合做逐项匹配/解析时，必须把单条不可读/不可解析当作脏数据过滤掉，只允许集合级读取失败向上传播错误；禁止用 and_then/collect::<Result> 把行级失败提升为整体失败。（进程扫描遇单条不可读记录时整体失败，应跳过坏行只匹配可读行） `R-rust-g24a67a`
- [ ] 在解释任何外部可变源（procfs、套接字、流式文件）时，你必须将 '已证明缺失' 与 '读取不完整' 区分开——通过独立元数据验证完整性或返回错误；禁止将单纯的查找未命中映射为确定性的否定结果。（将不完整的 /proc/<pid>/environ 读取误判为环境变量缺失） `R-rust-g75cda8`
- [ ] 写 spawn 子进程的存活监测时，必须保留 Child 句柄并用 try_wait 检测退出（它同时 reap 僵尸），禁止 drop 句柄后只用 pid/kill(0)/proc 判断存活；存活探测逻辑必须写一个真实杀掉子进程的回归测试，禁止只测"进程还活着"的正向路径。（丢弃 Child 句柄后用 pid 判断存活：Unix 上僵尸进程使探测永远报活） `R-rust-g380653`
- [ ] 写 tokio JoinHandle.await 的错误处理时必须先用 is_panic() 区分 Cancelled 和 Panic，禁止对 JoinError 无条件调用 into_panic()/unwrap()/expect()。（JoinError 的 Cancelled 与 Panic 未区分，把正常的任务取消/关停误报为 panic） `R-rust-g220755`
- [ ] 写与 OS/框架回调（FFI、事件、signal handler）共享的锁时，必须先确认回调是否会在当前持锁调用链上被同步重入；是则禁止使用非重入 Mutex 并改用 ReentrantMutex 或无锁回调路径。（在系统回调线程中重复加锁同一非重入 Mutex 导致 close 时死锁） `R-rust-g72e6bc`
- [ ] 写事件回调、循环体逐项处理和 close/Drop 清理代码时必须把 Result 降级为 skip+log 或 warn，禁止使用 expect/unwrap/panic!。只允许在初始化等「失败即无法继续且无副作用」的路径用 expect。（回调与资源清理路径中禁止 expect/unwrap，应降级为跳过或日志） `R-rust-g4bfcc2`
- [ ] 写包含裸指针、FFI 句柄或 unsafe 块的包装类型时，必须逐一分析并显式声明 Send/Sync（附 SAFETY 注释说明依据），禁止依赖编译器的保守 auto-trait 推导来隐式决定线程语义。（含裸指针的 unsafe 包装类型缺少 Send/Sync 的 unsafe impl，导致类型无法跨线程传递） `R-rust-gef7b70`
- [ ] 写 Rust 时，凡是引用了锁守卫（MutexGuard、DashMap read/write、自定义 TaskGuard 等）内数据的代码，必须在调用任何可能重新获取同一把锁（含递归、回调、遍历子项）的函数前 clone 出自有数据并显式 drop 守卫；禁止在持有分片锁期间调用会按 key 再加锁的 API。对可能被 GC/最终一致性删除的条目必须用 try_* 降级路径返回占位错误，禁止 unwrap/panic。（借用锁守卫的引用在递归调用中存活，导致同锁递归获取 panic/死锁） `R-rust-g1708f3`
- [ ] 写多后端/多实现可切换的公共 API 时，必须以一个权威实现或共享契约文件为命名基准，禁止各后端独立发明相似但不同的名字；每新增一个 feature×backend 组合必须在 CI 编译验证。（跨后端/跨实现对等 API 命名不一致：libc 后端的 fork 后设 ID 函数名与 linux_raw 后端不匹配） `R-rust-g49f314`
- [ ] 编写针对特定架构的汇编/FFI 存根时，必须根据其精确的 ABI 契约命名和记录每个变体（例如 `_noinfo` 与 `_rt`），并且当变体被拆分时，禁止保留通用名称或从同级变体复制粘贴文档/系统调用编号。（noinfo 信号处理器返回函数错误复用 rt_sigreturn 路径，破坏栈帧布局） `R-rust-g065110`
- [ ] 写 unsafe/FFI 代码时必须对来自外部层的裸指针先做 is_null 检查再解引用；禁止把'上游依赖通常保证有值'当成无条件成立的前置条件。（解引用可选的底层指针（如 TLS 初始数据地址）前必须判空） `R-rust-g998158`
- [ ] 升级依赖大版本后，必须检查所有受影响调用点并对新增的 Result 返回值显式处理（let-else、? 或 expect），禁止沿用旧签名直接绑定变量。对进程/系统探测类辅助函数，失败时必须返回保守默认值（如 false），禁止 panic。（升级依赖后被忽略的 Result 返回值：System::new_all 签名从同步返回值变为 Result） `R-rust-g03d610`
- [ ] 写任何 .await 等待外部子进程（Command::status/output/spawn）时必须用 timeout 包裹并定义降级路径，禁止裸 await 一个完成时间不受自己控制的外部命令。（对外部进程调用 .status().await 无超时包裹，子进程挂起会永久阻塞整个停止流程） `R-rust-g9696cf`
- [ ] 写基于共享状态的生命周期判定/资源复用逻辑时，必须交叉验证至少两个独立信号，且发现「正在退出」迹象时必须等待清理真正完成（guard drop / slot 清空）后再复用；禁止只凭单一二值标志（如 Option::is_some）判定存活并立即行动。修竞态时禁止用「删除/压缩退出路径上的日志等代码来缩短窗口」这种治标手段，必须用等待-握手机制消除窗口。（复用进程级共享状态（如 waker slot）做存活判定时，忽略「 dying 中 」的过渡态） `R-rust-g3ebe58`
- [ ] 写涉及层级/优先级比较的合并逻辑时，必须为『相等』这一对称情况单独声明语义，禁止用裸的 `a <= b` 直接决定是否覆盖对方状态；写有向映射（src→dst）的查询时，必须只按语义上合法的一端匹配，禁止 `x==src || x==dst` 的对称或判断。（tier 相等(0,0)时误走 clear_local 合并，且 has_translation 把 dst 端也当匹配源） `R-rust-g108398`
- [ ] 写数值区间时必须先确定端点是 inclusive 还是 exclusive，推算出的'下一个/上限'值只能配 `..`；禁止在心算端点后直接补 `=` 改成 `..=`。涉及生成集合元素时必须加断言元素个数的测试，禁止只靠 println 肉眼比对。（闭区间 ..= 与半开区间 .. 混用导致 off-by-one：多插一个元素） `R-rust-g4ffe56`
- [ ] 写 Rust FFI 回调注册时，必须先检查 C API 是否用 NULL data 表示'未注册'，若是则注销/空注册路径禁止传任何函数指针，必须显式传 None/空指针；多步 FFI 状态变更（preset + set_clientdata 类两段式）必须为每一步失败编写回滚代码，禁止假设前一步的副作用可以留着。（FFI 回调注销时传 Some(dangling_fn_ptr) 而非 None：OOM 路径下把悬空函数指针注册给 C 库） `R-rust-g16aea7`
- [ ] 写并行/子进程/isolate 执行体时必须把它当作全新环境，显式加载所有传递依赖（imports、初始化、env），禁止因主进程测试通过就假设共享状态可用。（并行 runspace/script block 必须重新加载其调用链依赖的所有共享库） `R-univ-gc58e66`
- [ ] 替换并发系统中'谁消费事件、谁执行副作用'的机制时，必须先论证新旧路径在调用次数、时序、生命周期上的等价性并配守卫测试；禁止凭'新设计更中心化/更优雅'直接替换已验证的分布式约定，回滚时也必须完整回滚到同一契约，禁止新旧约定混用。（回滚并发修复时凭设计文档'应当正确'复活旧方案，未验证它是否等价于已验证的方案） `R-rust-gbf8bf9`
- [ ] 写 lint 修复时必须保持行为零变化，宁可 #[allow] 加注释说明原因；禁止为了消 clippy 告警而重排状态机/副作用代码顺序，任何此类重排必须伴随时序等价性测试。（为消 clippy lint 而重排状态机副作用时机，应优先 #[allow] 保持逻辑零变化） `R-rust-g86d206`
- [ ] 写持锁临界区时必须确认段内只含纯内存操作（读写自身数据结构），禁止在持有锁时调用对话框、用户输入等待、网络/IPC 请求或任何 unbounded 阻塞的 channel recv；需要串行化这类慢操作时用队列/专用线程 + 回传 channel，而不是用锁。（持有锁跨越用户交互/无限等待导致死锁与界面冻结） `R-rust-g9797e9`
- [ ] 写关闭/终止并发资源（子进程、任务、连接）的函数时，必须在返回前显式 await/join 负责回收状态的后台任务，并用 timeout 兜底；禁止假设 'kill 成功 = 状态已回收'。（关闭 PTY 前必须等待 reaper 发布退出状态，否则 is_alive() 短暂为真） `R-rust-g1de7ed`
- [ ] 写 errno/错误码映射时，必须确认每个错误码只有一种语义；当一个码同时表示'无害完成'和'操作没送达'时，禁止直接映射为成功，必须按备用路径重试或显式区分。写测试时禁止通过增加等待/延时来绕过竞态，应用例断言竞态窗口本身。（kill() 向进程组发信号时把 ESRCH 当作无害 no-op，掩盖了子进程尚未 setsid 的竞态） `R-rust-ge412df`
- [ ] 写 tokio::select! 或等待循环搭配 Notify/condvar 时，必须在读取被等待的状态之前创建 notified() future（订阅先于检查）；禁止在 select 分支或循环体内现场调用 notify 类方法后再读状态。（select 等待循环中先读状态再创建 notified() 导致错过唤醒） `R-rust-g8c84a1`
- [ ] 写带上限的原子计数/槽位分配时，必须用 compare_exchange_weak 循环（或项目版本明确支持的高级原子 API），禁止随手选用废弃中或高于项目 MSRV 的原子 API；选原子 API 前先核对 MSRV 与废弃状态。（用 fetch_update 做带上限的原子计数导致 API 兼容性炸弹） `R-rust-gb858bc`
- [ ] 写需要向全局注册表/驱动注册的资源类型时，必须在构造函数里把注册上下文（handle/凭据）存为字段，并在 Drop 里自动注销；禁止把 handle 作为每个方法的参数传入、禁止用'调用方保证已 elapsed/已 cancel'式的 unsafe 前提替代 RAII。（重构定时器时把取消职责从 RAII 移交给调用方，导致已注册条目可能泄漏/UB） `R-rust-gaabff1`
- [ ] 写异步状态机中需要'重新计时'的定时器时，必须复用已存储的 `Sleep` 并调用 `.reset()`，禁止用 `set(sleep(...))` 换新 future 来表达重置。写任何 `Instant + Duration` 裸加法前，必须对用户可控的 duration 做饱和钳制（如 `.min(MAX_SAFE)`），禁止假定输入是合理范围。（为可重置定时器复用 `sleep(...)` 新实例而不是 `.reset()`，且未钳制 `Duration::MAX` 导致溢出 panic） `R-rust-g7ad847`
- [ ] 写重试/阈值边界判断时必须先明确阈值的语义（'最多尝试 N 次'用 `>=` 达到即触发），并禁止在传给类型化查询宏（sqlx::query! 等）时手工 `as` 窄化数值类型；必须为计数等值边界补一条守卫测试。（重试阈值 off-by-one 与 sqlx 类型绑定不匹配：边界语义未对照 max_attempts 含义，手工 as 强转掩盖编译检查） `R-rust-ga521c7`
- [ ] 写定时/周期性副作用任务时，必须在执行副作用前先原子认领（CAS/原子标记/mutex 占位），禁止'先检查条件、执行完再写状态'的 check-then-act 写法。（并发循环任务缺少原子认领，导致多实例重复触发副作用） `R-univ-g4b7724`
- [ ] 写批量任务完成聚合（all-done 回调）时，必须用计数/集合判断完成数量，禁止用 slice/every + '排除最后一个元素'这类依赖遍历顺序或完成时序的写法；任何隐式顺序假设都要写成显式注释并验证。（completion-callback-fragile-slice-assumption） `R-univ-gf2cb1c`
- [ ] 实现 monotonic 时钟时必须使用单调时间源（performance.now、Instant、CLOCK_MONOTONIC），禁止用墙上时钟 API（Date、Local::now、System.currentTimeMillis）代替；凡 f64 到整数时间戳的转换必须先检查 NaN/Infinity/范围，禁止裸 `as` 转换。（浏览器环境实现 WASI monotonic 时钟误用本地墙上时钟） `R-rust-g97ca0b`
- [ ] 写 tokio 异步代码时，禁止把 tokio::process::Command::spawn 等 runtime 感知的 API 包进 spawn_blocking；spawn_blocking 只装纯阻塞工作（文件系统检查、CPU 计算），结果通过 await 取回后再执行异步调用。（不要把 tokio 异步进程 spawn 包进 spawn_blocking） `R-rust-g667bda`
- [ ] 写'等待 OS 对象'的逻辑时必须用事件驱动原语（WaitForSingleObject/Event/notify watch），禁止用 sleep+轮询模拟；写跨平台 I/O 抽象时必须为每个平台后端验证共享契约（如 EOF 何时发生），禁止假设 Unix 语义在各平台成立。（轮询 GetExitCodeProcess + 忽略平台 EOF 语义：Windows ConPTY 退出检测与读终止路径不可靠） `R-rust-gb61c28`

## concurrency, config
- [ ] 写带聚合的 SQL 时，WHERE 只允许放'实体是否参与'的条件，禁止把'字段是否存在/有效'写成 WHERE 行过滤——缺失字段若有隐含默认值，必须在聚合表达式内 COALESCE/CASE 成默认值后再聚合。（SQL 聚合前先过滤掉'缺字段'的行，会改变聚合语义：缺失应折算为默认值参与聚合，而不是被剔除） `R-univ-gc60fe6`
- [ ] 写 single-instance / second-instance 回调时必须先用回调参数里的 argv 区分启动来源，系统自启动等机器发起的二次启动必须静默退出，禁止一律当作'用户手动再次打开'而弹窗或聚焦；禁止用当前进程的 env::args() 或经前端 IPC 中转来回答另一个进程的启动来源问题。（单实例回调把所有二次启动都当作用户动作：自启动并发拉起的第二实例误弹偏好窗口） `R-electron-gad1897`
- [ ] 写文本/配置中的路径或标识符解析时，必须显式枚举所有等价拼写（裸名、尾斜杠、通配）并在入口处归一化到规范形式；禁止依赖下游函数只认识一种拼写、禁止让未匹配变体静默落入语义更宽的默认分支。每个别名拼写必须有一条对应测试。（路径别名/简写未归一化：解析器只认一种拼写导致目录声明过宽） `R-rust-g91bfb1`
- [ ] 写错误处理时必须区分'配置/静态错误（不可重试）'和'瞬态错误（可重试）'，为加载/解析失败提供独立错误类别；禁止让文件缺失、路径错误等确定性失败走重试循环或复用瞬态错误码。（配置型错误被误归类为可重试的瞬态错误，浪费重试并返回误导性错误类别） `R-univ-gfc9d5f`
- [ ] 写事件通知/回调驱动的 channel 时，若生产者在同步回调或事件绝不允许阻塞生产者，必须用 unbounded_channel；禁止在容量小且消费速率未知的场景默认选有界 channel，除非明确需要背压且两端都是可 await 的异步任务。（有界异步 channel 作为事件生产者/消费者易死锁或阻塞回调线程） `R-rust-gedfd80`
- [ ] 写跨平台进程 spawn 的 env 参数时，必须用 Option/枚举区分“继承”与“显式空/列表”，禁止用空 slice/dict 的 is_empty() 魔法化重载语义；需要原生继承时用 vars_os()/NULL 路径，禁止用 std::env::vars() 快照替代。（空 env 切片被重载为“继承父环境”，跨平台语义不一致） `R-rust-g77f0f5`

## concurrency, config, gateway
- [ ] 写重启/替换后台服务的脚本时，必须在执行 kill 或重启前等待该服务生命周期所依赖的全部产物（配置文件、状态文件、握手信号）就绪并设置超时；禁止只用端口探测作为唯一就绪信号。（重启/替换后台进程前未等待依赖其产物（配置/状态文件）就绪） `R-univ-gbbb2e9`

## concurrency, config, gateway, im-channel
- [ ] 写长轮询/流式请求的客户端超时阈值时，必须将其表示为'用户可配置的后端超时 + 协议内的服务器持有时间'之和，禁止用固定常数余量（如 +2s、+5s）兜住网络开销；任何依赖真实耗时小于硬编码上限的代码都视为潜伏 bug。（长轮询读超时不可用固定余量（+2s）补丁，必须由后端配置派生） `R-rust-gfe51a8`

## concurrency, config, i18n, performance, storage, ui
- [ ] 写表单/构建 API 对象时，每个可由用户编辑的字段必须从 payload 读取（空值时才回退到模板默认值）并做长度校验，禁止把模板常量无条件写入存储字段；序列化器输出的字段与构建器读取的字段必须一一对应。面向用户的文案描述必须从实际查询/实现范围推导，不得凭意图夸大。（User-supplied fields must round-trip: hardcoded template copy silently overwrites user input） `R-python-g8a6246`

## concurrency, config, im-channel, plugin-system, security, storage, ui
- [ ] 写跨语句的状态变更（先判断条件再修改）时，必须把全部前置条件重新写进修改语句的 WHERE 里（或用事务内行锁覆盖整个判断-修改区间），禁止用 id/状态等弱谓词代替原始资格条件。删除行、取消任务、fencing 类操作尤其如此。（Rescue cancellation re-checked id and state but not the rescue condition, cancelling a healthy attempt） `R-python-gcec2f5`

## concurrency, config, security
- [ ] 写任何 `DateTime/Instant + Duration`（或时间戳加法）时必须用 checked_add/saturating 形式并返回错误，禁止对用户可配置的 duration 使用裸加法。给配置 struct 加 bool/option 字段时必须同步实现从字段到行为的代码路径并有一条端到端测试证明开关确实改变行为，禁止只加字段+文档就交付。（Unchecked time arithmetic and unguarded broadcast subscribers turn "working" defaults into silent panics and feature no-） `R-rust-g875280`
- [ ] 写有 shell/no-shell 之类执行模式开关的代码时，必须让该开关决定实际的 spawn 路径（参数列表直执 vs shell 字符串），禁止为图省事把所有命令统一送进 `sh -c`/`cmd /C`；解析用户命令字符串时用专门的 tokenizer（如 shlex），解析失败必须在配置加载/启动期报错，禁止留到任务触发时。（shell:false 的任务仍被送进 shell 执行，语义与配置意图相反） `R-rust-g5f3363`

## concurrency, config, storage
- [ ] 写后台周期任务时必须让它经过与其它周期任务相同的全局控制门槛（pause/kill switch）检查，禁止在循环体里直接执行副作用而不查询控制状态。实现"暂停"类控制面时必须枚举并测试所有受影响的执行路径，禁止只验证状态字段的读写。（调度器 pause 只挡住了被修的那条路径，旁路周期任务（alarm-repair sweep）继续跑） `R-rust-g0abc53`

## concurrency, config, ui
- [ ] 写后台 worker/daemon 启停逻辑时，必须把'循环存活条件'相关状态字段封装进单一的 begin/stop 函数并配守卫测试断言，禁止在多个调用点散落手工赋值状态标志；spawn 线程的路径必须同时更新对外可见的 running 状态。（后台 worker 启动时未同步状态标志：spawn 成功但 enabled/running 仍为初始值，功能静默失效） `R-go-gf6fdc2`
- [ ] 写跨进程哨兵/锁文件做崩溃检测时，必须用 flock + 所有权校验区分'活持有/已死/非我所有'，并在设计时枚举所有进程生命周期路径（并发启动、隐藏启动、主动退出、异常终止）；禁止用'文件存在即崩溃'的裸判断，禁止在 UI/业务层散落调用裸 exit(0) 绕过统一退出清理。（用哨兵文件检测崩溃时，误判并发/干净退出/隐藏启动等边界条件） `R-cpp-ga77bc1`

## concurrency, gateway
- [ ] 写'失败则回退'的错误处理时，必须先审计回退路径依赖的资源是否已被主路径的副作用破坏（流已读、句柄已关、状态已改）；禁止在回退分支直接复用主路径消费过的资源。（Fallback 路径消费 stdin 后未缓存，失败回退时 stdin 已被耗尽） `R-rust-g4fd4c0`
- [ ] 写限流/降级/熔断逻辑时，必须以『明确指示被拒绝/受限的那个子信号』为权威来源，聚合或代表字段只作兜底；禁止把聚合头、汇总字段的字面值直接用于长时间（小时/天级）的自动禁用决策，兜底路径必须钳制最大时长。（429 限流 reset 直接采信聚合头，把短窗口耗尽记成数天级封锁） `R-univ-g592ce3`
- [ ] 写有依赖关系的处理管道时必须按序串行执行并显式传递上一步输出，禁止用 map 遍历、Promise.all 或并发 fan-out 来'顺手并行'顺序敏感的步骤；除非能证明各步骤完全独立。（顺序执行的 guardrails 被实现为无序执行，处理顺序不再受控） `R-univ-g8f75bf`
- [ ] 写跨 await 的多次外部状态读取时，必须把『两次读取结果不同』建模为独立的枚举分支或错误，禁止用 bool 快照折叠转换；在对作业/进程/锁做判定前，禁止在两次读取之间插入有副作用的 await 而不重新验证基线。（布尔返回值吞掉两次读取之间的状态变化：TOCTOU 双读被折叠成 needs_bootstrap=true） `R-rust-g7be5a6`
- [ ] 写 C++ lambda 时必须显式列出它用到的每个外部变量（尤其是 shared_ptr），禁止用 [=] 或 [.] 隐式捕获来'省事'。（Lambda 捕获列表漏捕获 shared_ptr，导致依赖隐式捕获 this/局部变量且生命周期悬空） `R-cpp-g957fcc`
- [ ] 写解析 C ABI / 内核结构体的代码时，必须先从官方 ABI 文档确认 union 的真实 discriminant 字段，禁止用语义上相邻的字段（如 family、type、mode）代替；当 discriminant 是可叠加的位标志时，必须显式声明检查顺序并写一个 pin 该顺序的测试。（用 socket family 字段选 union 分支导致 IPv4-mapped 地址读错槽位） `R-rust-g7109be`
- [ ] 写 shutdown/teardown 序列时，每一步可能被外部（对端连接、子进程、锁持有者）无限阻塞的 await 必须用 tokio::time::timeout 或 select 加上界；禁止在关机路径内联 await 无界的 graceful-drain 类 API（with_graceful_shutdown、wait、join 不带超时）。（graceful shutdown 必须有超时上界，否则无尽的 drain 会吞掉后续 teardown） `R-rust-g57b048`
- [ ] 写超时/错误清理路径时必须使用非阻塞发送（try_send / try_send 失败降级为日志），禁止在清理路径上 await 可能无限等待的 channel send。写协议消息路由时必须先把对端回传的字段归一化再匹配，禁止只匹配自己发出的那一种表示形式（JSON-RPC id 同时接受 number|string）。（超时路径中的阻塞 send 使 cancel 反而拖垮超时；对 Id 做窄匹配导致代理回传的字符串 id 被静默丢弃） `R-rust-g82b19d`
- [ ] 写『复用某个地址结构作为 bind/connect 目标』的代码时，必须显式清零所有非语义字段（尤其端口、scope_id），禁止把来自 getsockname/getpeername 等查询结果的结构原样复用。（源地址探测复用 getsockname 端口导致所有连接绑定同一 4 元组） `R-univ-g63c91d`
- [ ] 写 fast-path/增量路径时禁止直接复用带阻塞等待或'凑不满返回空'的 cold-start 查询；必须给查询加显式的跳过等待/降级参数，并禁止把空结果静默吞掉——凡未成功必须输出与'无候选'可区分的原因。用 fake 替身测选择逻辑时，必须先确认替身实现了被测路径依赖的语义（如等待），否则改用真实实现。（复用带阻塞等待的查询去做'轻量补选'，导致 fast-path 永远选不到候选且静默） `R-univ-g69ad3e`
- [ ] 在编写基于 pid 的进程停止/重用逻辑时，必须捕获进程启动时间（或 child handle）并在每个信号/重用点重新验证它；严禁将裸 pid 匹配、.pid 文件新鲜度或 TCP 端口可达性视为进程身份。（以 pid/端口存在作为进程身份凭据，导致误杀复用 pid 的无辜进程或复用陈旧后端） `R-rust-gdfcfee`
- [ ] 写子进程启动等待逻辑时必须用 RAII guard 拥有句柄（Drop 即 kill），必须在轮询端口前先 try_wait 检查子进程存活，并把退出状态单独归因、禁止与超时混为同一错误；禁止按条件省略声明进程所有权/隔离的 flag（如 --isolated），除非确证默认语义安全。（条件化进程隔离标志 + 子进程句柄裸移交导致 gateway 启动泄漏与误报超时） `R-rust-g8580ec`
- [ ] 写 process::exit / abort / os.Exit / std::process::exit 等硬退出时必须先收口到单一的 shutdown 函数并在其中集中做清理等待，禁止在多个调用点各自复制"清理+exit"或事后逐点补插清理代码。（散布式 process::exit 逃生口使优雅关闭必须逐点手补） `R-rust-g7a9c04`
- [ ] 写带重试的状态机时必须给每个状态设超时并在超时后重置会话级标识符，禁止让初始/等待状态无限循环重发。（DHCP client stuck in SELECTING: protocol state machine lacks timeout/reset path） `R-univ-g673c1d`
- [ ] 写有限位序号（u8/u16/u32 序列号、消息 ID）的比较时必须用 wrapping_sub 差值的有符号判断，禁止裸 <、>、<= 假设序号单调递增；遍历序号区间必须用 wrapping_add 并保证在回绕到 0 时能终止且不 panic。（u16 序号回绕时用裸比较和单调区间遍历，导致重传循环越过回绕点） `R-rust-g2866f1`
- [ ] 写任何网络 I/O（尤其 UDP/不可靠传输）循环时必须显式设置 read/write timeout，并把超时错误当作可重试路径处理；禁止在面向不可信网络的循环里使用无超时的阻塞 recv/send。（UDP holepunch 循环使用无超时的阻塞 socket 导致死锁） `R-rust-g47ec44`
- [ ] 写任何依赖'等待对方响应'推进的协议/循环时，必须用绝对时间戳检测累计静默时长并定义链路失效恢复动作（重发/重连/报错），禁止只依赖单次 read/write timeout 的返回值作为唯一超时机制。（UDP/无连接协议缺少链路死活检测：对端消失后发送循环无限挂起） `R-rust-g05a539`
- [ ] 写从 channel/队列消费资源的循环时，必须区分'单个资源失败'（丢弃、重取、必要时向生产者请求补充）和'资源源关闭'（才允许退出主循环），禁止把元素级错误直接当作整个池/流的终结条件。（资源池消费者遇坏资源应丢弃并重取，而非让整个池退出或串行阻塞） `R-rust-g3432f5`
- [ ] 写容量/上限检查时必须用严格小于（`used < limit`）表达"还有空位"，禁止用 `<=` 判断是否可继续分配；凡涉及资源上限，必须附带一条"恰好分配到上限后下一次必须失败"的边界测试。（容量判断用 <= 而非 <: off-by-one 导致资源池多分配一个） `R-rust-g34af61`
- [ ] 写 mpsc/channel 缓冲容量时必须用命名常量并集中定义，禁止在调用点内联魔法数字；用 try_send/try_send 失败路径时禁止只打日志后继续，必须显式决定重试、阻塞或带指标的丢弃。（通道容量用魔法数字替代共享常量，backpressure 压力下 try_send 静默丢消息） `R-rust-gd9502a`
- [ ] 写外部服务（HTTP/LLM/DB）调用时必须封装统一的重试逻辑（带次数上限、退避和错误日志），并在耗尽后返回错误而非 panic/unwrap；禁止在异步主流程里用 expect/panic 作为失败兜底。（外部服务调用缺少带日志的多级重试，且靠 expect/panic 裸崩） `R-rust-g572731`
- [ ] 写分布式/异步协议状态机时必须对每条消息先检查'当前状态是否为该消息的合法前置状态'，不合法就缓冲挂起而非直接消费或丢弃；禁止假设消息按阶段顺序到达，也禁止把跨状态不变量（如'死对端不得持有资源'）的清理散落在个别分支，必须封装成单一兜底函数在所有终态路径调用。（消息乱序到达时立即处理导致协议状态机竞态：必须对未到达时序的消息做缓冲/挂起） `R-rust-gb310f2`
- [ ] 写网络/IO handler 的 try 块时必须只捕获已预期、可恢复的具体异常类型（如 OSError、TimeoutError），禁止用 except Exception / except BaseException 兜底来'消除报错'；确需顶层兜底时必须区分错误类别并保留 traceback。（网络 handler 中把 (OSError, IOError) 放宽为 except Exception，吞掉所有异常掩盖真实 bug） `R-python-g23006b`
- [ ] 写'插入注册表、等异步回调取回'的结构时，必须为每条路径（成功、超时、消费者被 drop）设计移除策略，或加入基于存活检测的清扫；禁止假设唯一 remove 点能覆盖所有退出路径。（注册类 map 只在成功路径移除条目，取消路径导致无界内存泄漏） `R-rust-g96ecba`
- [ ] 写持有所有权类型的 raw fd 代码时必须用 into_raw_fd/from_raw_fd 显式转移所有权，禁止对 Rust File/OwnedFd 包装的 fd 手动调用 close(fd)；凡 dup2 到 0/1/2 的分支必须显式处理 Drop 会不会关掉 stdio。（守护进程 stdio 重定向中 raw fd 手动 close 与 Rust File RAII 所有权冲突） `R-rust-g428ece`
- [ ] 写 tokio::select! 事件循环时，必须把 `changed()` 返回 Err（sender 全部 drop）当作降级信号处理：关闭该分支、保留兜底轮询路径；禁止把它当作终止条件直接 break/return。（Treating watch channel closure as terminal instead of falling back to polling） `R-rust-gf97c6d`
- [ ] 写 async 取消/drain 逻辑时必须用 Drop 守卫在 future 被中止时兜底发出取消信号，禁止把取消副作用裸放在 await 之后。写共享配置的读-改-写时必须在锁内一次性发布完整连贯快照（可带 generation/版本号拒绝 stale 写入），禁止多来源各自 rcu 只改部分字段。spawn 子进程时必须加 timeout 与 kill_on_drop(true)，读取'全局'计数时必须从权威聚合源取，禁止用单个分片的原子量冒充全局。（异步任务取消/所有权泄漏：无守卫的取消逻辑在 await 被中止或提前 drop 时丢失） `R-rust-g303866`
- [ ] 写生命周期/状态机代码时必须区分『真不变量』（违反即 bug，可 assert/throw）和『合法中间态』（必须容错处理），禁止对后者 throw；给已有流程新增 throw 守卫前必须枚举所有调用路径证明前提恒成立。（为内部不变量加 throw 守卫反而使合法路径崩溃（suspended listener 场景）） `R-univ-g0f480f`
- [ ] 在共享 actor/后台任务循环里向 result/oneshot channel 发送结果时，必须把发送失败当作可忽略的业务事件（记日志继续），禁止用 `?` 把它上抛终止循环；只有通道整体关闭（receiver 端不存在）才允许退出。（Actor 循环里把 result channel 发送失败当作致命错误导致整个服务退出） `R-rust-g292ba1`
- [ ] 写任何重试/轮询循环（尤其是第三方 retry 库的 async 版本）时，必须在每轮迭代前检查取消/shutdown 信号并支持提前退出；禁止把长时重试交给不暴露 cancellation 点的黑盒闭包 API。（重试循环必须检查关闭信号，否则任务在 shutdown 后仍无限重试） `R-rust-g9cff73`

## concurrency, gateway, im-channel
- [ ] 当某共享状态已有一条串行化/加锁写路径时，写该状态的所有新代码路径必须走同一把锁或队列，禁止直接读写；为竞态写守卫测试时必须让存储返回深拷贝/可注入延迟，禁止用返回共享引用的 mock 验证并发正确性。（同一资源的多条异步写路径绕过已有串行化队列，导致读改写竞态） `R-univ-gc0f2f2`
- [ ] 写'读输入流+spawn 工作线程'的进程时必须保存所有 JoinHandle，并在输入 EOF 后先唤醒/取消阻塞的等待者、给在飞请求一个宽限期再退出；禁止把 spawn 返回值丢弃或将 EOF 直接映射为进程立即退出。（stdin/输入流关闭即退出，不带落在飞行中的请求线程） `R-rust-ga95537`
- [ ] 写有界队列/背压发送时必须区分 Full（跳过或重试，continue）与 Closed（终止，break）两种错误分支；禁止用 `is_err()` 或粗粒度 catch-all 把可重试的瞬态失败当作不可恢复错误处理。（try_send 的 Full 与 Closed 被混为一谈：有界队列瞬时满载永久杀死后台循环） `R-rust-g56937f`
- [ ] 写重试/退避的 jitter 时必须用真正的随机源（OS RNG、rand crate），禁止用时钟的亚秒位（subsec_nanos、micros 取模）充当随机数；且必须保证 jitter 为 0 时退避仍有基础延迟，禁止让 jitter 成为延迟的唯一来源。（时钟亚秒位不能当随机源：低分辨率时钟上 jitter 恒为零） `R-rust-gfa1f97`
- [ ] 写 WebSocket/长连接的优雅关闭时，必须在发送 close 后带超时地把读侧 drain 到对端的 close 帧，禁止发送完就直接 drop socket——内核对有未读数据的连接发 RST，会让对端丢失你刚发的关闭帧。任何协议的『通知对端』都不能只写不确认可读。（WebSocket 关闭握手不完整：发送 close 后立即 drop，内核 RST 会毁掉对端未读的 goaway/close 帧） `R-rust-g5cb5c7`
- [ ] 写多节点/多副本网络重试时必须使用项目现有的并发竞速或扇出原语，禁止手写顺序 for 循环逐个 await 远端节点；新增恢复路径时必须加一条'部分节点离线'的测试。（对节点列表逐个顺序重试而非并发竞速，单个慢/离线节点阻塞整体恢复） `R-rust-g04ec13`
- [ ] 写 join_next()/FuturesUnordered/JoinHandle 等 task 汇聚代码时必须把 Err(JoinError)（panic）当作一等失败结果处理，禁止只匹配 Ok 分支或让 select! 臂静默跳过；管理'每个槽必须有运行者'的子系统时，panic 应转为可重试失败或 re-raise 使进程崩溃，禁止吞掉 panic 后继续维持占用状态。（Task join 处只匹配 Ok 分支，panic 导致队列永久静默卡死） `R-rust-g62c395`
- [ ] 写网络转发/隧道/长连接桥接代码时，禁止用固定 idle timeout 主动拆除静默连接；超时参数必须用 Option<Duration> 类型，默认 None（跟随对端关闭），只有显式配置才启用空闲回收。给连接加超时前必须核对参考实现（如 OpenSSH、主流数据库驱动）的默认语义。（转发隧道加任意 idle timeout 会误杀静默但存活的 TCP 连接） `R-rust-gb059f4`
- [ ] 写网络/可靠传输协议状态机时，必须为每个'查不到对应状态'（缓存已清理、包已确认）的分支写出降级处理，禁止用 expect/unwrap 当作对端行为的断言；任何重发/等待循环必须有超时退出路径，禁止依赖对端永远在线。（重传路径对已确认包 panic 与 End 包无限阻塞：可靠传输协议的状态边界未设默认行为） `R-rust-g02284b`
- [ ] 写重试逻辑时必须优先使用成熟库（如 backoff）的原生 async API，并用 select! 竞争取消信号；禁止用 macro_rules! 复制库已有功能，禁止在重试闭包里用 try_recv 轮询 shutdown。（手写宏模拟异步库 API 导致信号缺失：轮询 shutdown 与闭包语义不匹配） `R-rust-g57764c`
- [ ] 写内层连接/任务循环时，必须把心跳超时、握手失败等连接级故障 return Err 上抛给持有重连职责的外层；禁止对致命故障仅 warn+break，禁止让外层无法区分正常退出与故障退出。（长连接守护循环中心跳超时应向上返回错误而非 break 重置本地状态） `R-rust-g2b4ae6`
- [ ] 写异步网络代码时，凡是'写入后期待对端响应'的命令、握手或信令消息，必须在 write_all 后显式调用 flush（或封装成 write_and_flush 统一使用）；禁止对带缓冲的 writer 只做 write_all 就认为消息已送达或连接仍存活。（异步写缓冲后未 flush，探活命令滞留内核缓冲区） `R-rust-g5d3d02`
- [ ] 写 async 通道（oneshot/mpsc）接收代码时必须返回或 match Result，禁止用 unwrap/expect 处理可恢复的对端关闭错误；定义 trait 签名时禁止把可能失败的操作声明为返回裸值。（oneshot/异步通道接收结果被 unwrap，panic 被推迟到运行时） `R-rust-g865681`
- [ ] 处理『暂时性不可用』类状态（activating/reconnecting/loading）时，必须将请求挂起重试或显式回传协议级错误，禁止仅打日志后 return 错误让请求静默丢失；构造对外错误响应时必须遵守传输协议的 error 格式（如 JSON-RPC error 对象），禁止用内部 Result::Err 代替。（激活中的插件请求被直接当错误丢弃，且错误被吞进日志不回传） `R-rust-gbe63a3`
- [ ] 写长连接处理器（SSE/WebSocket/流式循环）时必须让它监听应用级停机令牌（如 CancellationToken），禁止只依赖客户端断开来终止循环。写优雅停机路径时必须给 drain 和 worker join 都加显式 timeout 兜底，禁止只传超时配置参数而不消费它。（开放-ended 长连接处理器（SSE/流式）未接入应用级取消令牌，导致优雅停机永久挂起） `R-rust-g479ba4`
- [ ] 写 fan-out/广播分发循环时，必须隔离单个消费者的错误（log-and-drop 或重试），禁止对逐消费者的 send/try_send 结果使用 unwrap/expect/panic。判定标准：如果这个错误只影响一个消费者，处理函数绝不能 panic；panic 只允许用于影响整个进程的不变量被破坏。（共享分发任务中 try_send().unwrap() 让单个慢消费者 panic 整个调度器） `R-rust-g26dce9`
- [ ] 写传输/协议降级回退路径时必须把'单次尝试失败'和'会话/资源终结'分开处理，失败只丢弃尝试并在 finally 路径回滚临时状态；禁止把回退路径上冒泡的错误统一接到 close/kill 语义上，也禁止对互斥状态做 store-only 而无回滚的设置。（传输升级失败被当作会话级错误处理，摧毁了健康回退路径） `R-rust-g99ef0c`
- [ ] 写'合并/遍历多个成员集合并 union 语义'的代码时，必须处理集合间交集（用 seen 集合或真 Set 合并），禁止直接 flat_map/concat 多个集合。当迭代元素的个数会驱动下游行为（ack 计数、消息投递次数）时，重复元素是协议错误，不是性能问题。（多目标集合合并时按引用身份去重缺失：flat-map 串联多个成员集合会产生重复元素） `R-rust-gf60bc5`
- [ ] 写有界通道承载活性/确认类信号时，必须把发送失败按错误类别区分处理（Full=可丢弃的冗余，Closed=真故障），禁止把 try_send/send 失败不加分类地 map 成协议级超时或对端失活错误。（有界信号通道满即判死：try_send 失败被误映射为心跳超时） `R-rust-g3212c2`
- [ ] 写跨节点/跨进程消息转发时必须把调用方语义参数（超时、重试、截止时间）显式加入协议结构体并在远端透传，禁止在接收端硬编码 None/默认值替代调用方传入的参数；给 wire 协议加字段时必须用 skip_serializing_if + serde(default) 保证新旧节点互通，并为旧格式写出回归测试。（跨节点 RPC 参数（超时等调用方语义）未随消息携带，远端静默回退到本地默认值） `R-rust-g70c951`
- [ ] 写按 ID/键的延迟清理或异步 remove 时，必须在删除前校验当前条目与触发清理的实例是同一代际/同一句柄，禁止仅凭键相等就删除；所有 remove 操作必须设计为幂等，并在测试中覆盖'替换后旧清理触发'和'重复删除'两个场景。（按 ID 的清理逻辑会误删同 ID 的替换订阅者） `R-rust-gde5ff2`
- [ ] 写任何可能超过客户端超时阈值的 await 时，必须用 select!/interval 包一层心跳或进度重放，并把取消检查放进 await 循环内；禁止对长任务裸 await 或只在任务边界读一次取消标志。（长时间异步步骤无心跳，对端因超时误判请求丢失，且取消信号无法触达执行端） `R-rust-g46a2be`
- [ ] 写 tokio::select! 驱动的父任务时，必须把每个关键子任务的 JoinHandle 也作为 select 分支（或加独立无进展 watchdog）；禁止只在 cleanup 阶段 join 子任务并假设它们会活到主循环退出。（tokio::select! 之外子任务终止无人观察，父任务空等造成静默挂起） `R-rust-g473eb0`
- [ ] 写异步连接/握手状态机时必须区分「已升级（onopen 完成）」和「未升级」两种失败并走不同路径，且用 settled 一次性守卫防止 timeout/onclose/onmessage 重复收尾；禁止在 onclose 里无条件走成功/提交路径。（WebSocket 关闭处理器不区分握手前后，把升级失败误当作已提交通道回收） `R-univ-gf232a1`
- [ ] 写连接/会话关闭逻辑时，必须区分"发起关闭"与"优雅关闭"：优雅关闭必须持有 socket/endpoint 所有权并对其关闭信号做有界 await，禁止在 close 后立即 drop 传输对象或关停拥有它的 runtime；禁止把 fire-and-forget close 当作对端已确认。（关闭连接时丢弃 Endpoint 导致 QUIC close 帧无法发出，对端只能等 idle 超时） `R-rust-ga57800`
- [ ] 写协议握手/协商字段时必须把地址、能力列表建模为多元素列表并提供 fallback，禁止把'当前连接的本地地址'当成对端唯一可达路径；禁止用调大超时/重试来掩盖协商信息不足，且 capability 探测类依赖（如枚举本机网卡）禁止放进平台专属 cfg 门控。（协议协商中只广播单一本地地址，双栈发送方永远无法建立时钟通道） `R-rust-g91e19a`
- [ ] 写流/通道/长连接的消费循环时，必须用 match 区分 Some(Err)（记录、继续）和 None（才退出）；禁止在事件循环里对单条 Err 执行 break/return/panic。（事件流消费循环把单条 Err 当致命错误 break，导致浏览器/连接整体失效） `R-rust-g8e8451`

## concurrency, gateway, im-channel, payment
- [ ] 写 HTTP handler 时必须把不可重建的副作用（持久化、计费、外部资源创建）放进服务器拥有的独立任务，禁止让它们的生命周期直接依赖客户端连接；凡是'先原子 claim 再执行结算'的写法必须保持 claim 与结算在同一个任务里完成。（HTTP handler 被 drop 时，跟随请求生命周期 spawn 的异步副作用（持久化/计费）也被取消，留下永久部分状态） `R-rust-g315056`

## concurrency, gateway, im-channel, performance
- [ ] 写任何服务端向客户端推送数据的缓冲队列时，必须设置按连接的字节上限，并在超限时执行明确策略（丢弃可覆盖帧或断开连接）；禁止实现无限增长的 VecDeque/Channel 且不对『对端停止读取』设防。可覆盖的全量快照类消息禁止排队累积，只保留最新一份。（服务端按连接的出站队列无上限积压：慢/停读客户端导致内存无限增长） `R-rust-g474dd9`

## concurrency, gateway, im-channel, performance, plugin-system, security, storage, ui
- [ ] When adding a rendering feature that mutates shared canvas/context state (shadow, clip, filters), you must enumerate its combinations with existing features and decide the caching strategy for each; never assume the cached path covers all c…（详见 manifest.json）（Disable-path rendering bypasses cache assumptions: decorated text loses shadow when objectCaching is off） `R-python-gea8320`

## concurrency, gateway, im-channel, plugin-system, security, storage, ui
- [ ] 写任何把用户 URL/主机名交给其他进程或库去发请求的代码时，必须解析主机并按 IP 分类全部地址（link-local/loopback/private），禁止只做正则形状校验；且禁止只在写入入口校验一次，必须在每次实际使用该值的 chokepoint 上重跑同一校验。（SSRF via shape-only validation when user URL is executed by another process outside the egress guard） `R-electron-ge7c5ae`

## concurrency, gateway, im-channel, security
- [ ] 在编写任何基于消息/请求的入口点来改变状态时（连接、注册、应用、webhook 处理程序），在运行任何处理程序或副作用之前，必须使其针对已提交状态和进行中状态具有幂等性；禁止依赖可能滞后于异步工作的单一“已提交”检查来检测重复项。（连接处理器缺少重复请求幂等守卫，且存在检查到注册间隙的 TOCTOU 竞争） `R-rust-ge42324`

## concurrency, gateway, performance
- [ ] 写 accept/recv/poll 等资源获取循环时，错误分支必须引入退避（sleep/退避计数）或区分错误类别，禁止 Err 后裸 continue/retry；把'错误会不会在下一轮立刻复现'当作默认假设是'会'。（accept/error 循环里 Err 后直接 continue 造成忙转（fd 耗尽时 100% CPU）） `R-go-g1ba8d8`
- [ ] 写任何'失败后收缩候选集/加约束再重试'的循环时，必须在每次 continue/re-loop 前检查循环状态是否真的前进（排除集增大、约束收紧、计数变化），任一轮零进展就立即以明确错误终止；禁止把终止完全寄托在可配置为无限（max_retries=0、无上限重试）的外部上限或限流上。（重试循环在唯一候选节点反复拒绝时无限自旋——必须在循环内做“无进展守卫”） `R-rust-g6b6f4b`
- [ ] 写基于 unwind 构建的异步运行时（Tokio 等）服务时，必须在启动路径安装 panic hook，把 panic 上报到结构化日志并递增一个启动即初始化（force）的计数器；禁止把 lazy 指标首次出现在第一个事件之后——零必须可观测。写 spawn 的关键子系统任务时必须显式决定 join 者是 re-raise 还是 contain，禁止静默吞 panic；panic!/unwrap/expect 只能用于自身不变量，禁止用于外部输入路径。（Tokio 任务 panic 被静默吞掉：缺全局 panic hook 上报与指标，且懒注册指标首值前无序列） `R-rust-g5d4cd9`
- [ ] 写配额/预算/计费逻辑时，必须在资源被消耗的那一刻（dispatch/请求发出处）记账，禁止把记账放在成功分支或 catch 之外的结果处理里。为重试/失败路径补一条守卫测试，断言失败 attempt 也产生计量。（资源计量只在成功路径记账，失败/重试路径漏计导致预算越界） `R-univ-gae9f6e`
- [ ] 写 ACK/确认跟踪逻辑时必须先确认协议是逐包确认还是累积确认，累积确认时禁止用 `ack == expected_id` 精确匹配作为唯一解除阻塞条件；凡有 in-flight 跟踪表，收到水位线推进必须批量清理而非逐条 remove。（逐包 ACK 跟踪未利用累积确认语义，导致弱网下窗口停滞） `R-rust-g9074d7`
- [ ] 在多个工作线程使用每个线程各自的队列时，禁止使用固定绑定（round-robin atomic counter）进行分发；必须使用一个由所有线程竞争获取的共享队列，以便请求能够传送到空闲的工作线程。在解析跨系统 API 的值时，必须支持生态系统规范的格式（如 Go duration、RFC3339），并添加属性测试，而不仅仅是针对你自己的示例进行测试。（为多工作线程使用按 worker 轮询的分发模式导致队头阻塞） `R-rust-g395c16`
- [ ] 写多 worker 任务分发时必须用共享队列（多消费者竞争取任务），禁止在处理时间不可预估的场景用固定轮询分发；给无认证或健康检查路径调用的一切下游操作必须加超时，禁止无界等待。（固定轮询分发请求导致队头阻塞与共享队列竞态） `R-go-g1f70b9`

## concurrency, gateway, performance, storage
- [ ] 写多 worker 派发时必须用单共享队列让空闲 worker 竞领取任务，禁止为每个 worker 建独立队列再用轮询/取模选队列；暴露在无认证端点（/health、/metrics）上的内部调用必须包 timeout，禁止裸 await oneshot 回复；写范围查询时必须区分 start（精确下界）和 end（闭区间上界，需补满最小时间粒度）；解析外部协议字段时必须按对端规范实现（如 Go duration 语法含小数、组合单位、µs），禁止只枚举自己常用的后缀。（轮询派发 worker 造成队头阻塞，无认证健康端点却无超时） `R-rust-gd75a44`
- [ ] 写多 worker 任务分发时必须用共享队列让 worker 竞争取任务，禁止用计数器取模做固定轮询；被无鉴权/健康检查端点调用的跨 worker 请求必须包超时，禁止无限 await。（多 worker 固定轮询分发导致慢请求阻塞健康检查；应共享队列竞争取任务并对无鉴权端点加超时） `R-rust-gf74393`

## concurrency, gateway, plugin-system
- [ ] 写传递依赖/传递闭包判断时，必须用不动点迭代遍历全图，并把'被 provide 的别名'视为依赖边，禁止只做一层直接匹配；写'进入时+1/完成后-1'的 in-flight 计数器时，必须让释放逻辑覆盖所有退出路径（try-finally / pcall），禁止只写在成功分支。（依赖闭包只看直接依赖，且回调内错误会永久卡死计数器） `R-univ-g06d96e`

## concurrency, gateway, security
- [ ] 写异步副作用（spawn、IO、网络请求、延迟任务）时，必须在副作用生效点重新校验主体仍有效（连接、权限、配额），禁止只在入口做一次性守卫；限额计数必须覆盖'已发起未完成'的状态。（限流与守卫校验只挡在入口，异步 spawn 完成后不再复核状态） `R-univ-g763201`
- [ ] 写'把请求级上下文暴露给全局读取'的代码时，必须用回调/作用域包裹并在 finally 中恢复旧值（或用 AsyncLocalStorage 等执行流隔离机制）；禁止用共享变量 + 微任务/定时器延迟清空来模拟作用域。（用微任务延迟清除替代作用域内恢复，导致模块级请求上下文跨请求泄漏） `R-univ-g62efdf`
- [ ] 写'将上下文注入全局/模块级变量'的代码时，必须用 try/finally 在同一同步栈内设置和恢复，禁止用 Promise.resolve().then / nextTick / setTimeout 等异步方式清除——异步清除窗口会把上下文泄漏给并发请求。若 fn 是 async，禁止假装同步包裹能覆盖其 await 之后的执行，应改用 AsyncLocalStorage 等原生 ALS 机制。（用微任务清空全局上下文导致跨请求泄漏：异步 clear 代替同步作用域包裹） `R-univ-gfab0cb`

## concurrency, gateway, storage
- [ ] 写可被取消（select!/timeout/drop future）的流式或长任务时，必须把'已经对外呈现/已产生副作用'的累积状态放在任务外部的缓冲里传入，禁止把它只存为任务局部变量后依赖任务正常完成来读取；写错误/取消处理分支时必须问一句'此刻用户已经看到了什么、它存下来了吗'。（取消时丢弃的 future 连同其局部累积缓冲一起销毁，导致流式部分结果不持久化） `R-rust-g73f2ff`
- [ ] 写优雅关闭（SIGTERM/drain）时必须在信号分支显式通知并带超时地 await server task，禁止只做清理就返回 Ok(())；写带 deadline 的重试循环时必须把剩余时间作为 timeout 包住每一次可能阻塞的 IO 调用，禁止只在循环边界检查时间。（优雅关闭必须等待 server drain 并受 deadline 约束，否则 SIGTERM 直接丢在途请求） `R-rust-g7315bd`
- [ ] 设计熔断/限流等状态存储的 key 时，必须先枚举故障隔离的完整维度并把每个维度编码进 key，禁止让一个维度的故障通过共享 key 惩罚其他维度。（熔断健康键按账户粒度而非（账户，模型）组合粒度设计） `R-rust-gdcfc45`
- [ ] 写先读后写的 SQL 事务时，必须对被依赖的行显式 `FOR UPDATE` 加锁（清理用 `SKIP LOCKED`），禁止依赖隐式快照判断存在性或归属；删除/更新语句必须带上“快照未被并发修改”的条件校验。（多语句写路径缺少显式加锁/快照一致性，导致定时任务、取消和清理的竞态） `R-univ-gb69817`
- [ ] 写多步状态时，必须让 writer 显式获取与 reader 相同的 advisory lock（同一把锁键，事务提交前持有）；禁止用单行 UPDATE 的隐式行锁或 `IN (子查询)` 的旧快照来假设读写互斥或行未被并发移动。（配置修改与并发读取缺乏共享锁：写操作必须获取与读者相同的锁才能保证线性一致性） `R-univ-gf4a13e`
- [ ] 写共享缓存且缓存值是系统资源句柄（fd、锁、连接）时，必须把'缓存条目'和'使用中的租约'分开：驱逐只标记 retire，最后一个持有租约者负责真正释放；禁止在驱逐路径直接 close 一个可能被并发请求借用的裸句柄。批量排空（drain）操作必须传播每个 close 的失败结果，禁止吞错后宣称排空完成。（缓存的无状态服务端隐式描述符被驱逐/关闭时不检查并发借用户，READ 期间描述符可被关闭） `R-rust-gb9dd97`
- [ ] 写长驻后台消费任务（worker/消费者/poller）时，必须把连接视为可失效资源：任何 I/O 失败走重连+指数退避+无限重试直到 shutdown，禁止在任务体内用 return/error-and-return 结束唯一消费者。写依赖库的连接/超时调用时必须显式设置超时配置，禁止裸调用依赖库手写 Default 的 API 并继承其隐式超时值。（后台 worker 消费循环中连接失败即退出且连接死亡后永不重建） `R-rust-g179ac0`
- [ ] 写多阶段优雅关停时，必须在收到信号的瞬间取一个总 deadline，让每个等待阶段只消费剩余预算，禁止每个阶段各自引用配置里的完整超时值；写盘等不可丢副作用必须排在所有可能被放弃（timeout 掉）的等待之后，禁止放在一个可能永不返回的 await 之后。（关停序列的每个阶段各自拿一份完整 timeout，且数据保存在 drain 之前执行） `R-rust-g47b81e`
- [ ] 写'读快照再清理索引/注册表'的代码时，必须在删除原子块内对成员当前值与快照观察值做 CAS 再校验，禁止基于过期快照无条件删除共享存储中的条目；写多个周期性后台任务时，必须给每个任务独立的定时器并在迭代间保持其状态，禁止在共享 loop 里每轮重建 sleep/interval。（Snapshot-then-delete races: pruning Redis index members from a stale read snapshot deletes concurrently-refreshed entrie） `R-rust-gbfd6c1`

## concurrency, gateway, testing
- [ ] 为同一目标（如驱动浏览器输入）新增操作路径时，必须先盘点已有路径上处理过的阻塞/中断条件（dialog、超时、断连），并复用共享原语而非复制'发命令-等ack'模板；禁止只给某一条路径（如 click）打补丁，把恢复逻辑留在单命令私有函数里。（键盘输入路径未复用点击路径的 dialog 中断检测，导致按下打开 confirm 的按键时阻塞至超时） `R-rust-g88207c`
- [ ] 写带清理逻辑的启动/serve 函数时必须先把中间步骤的 Result 存下来、统一执行 teardown 后再返回错误，禁止在 teardown 之前用 `?` 提前返回。测试中管理子进程时必须持有进程句柄（如 `kill_on_drop(true)`），禁止只按裸 pid 做 Drop 清理。（监听器早期失败时用 `?` 直接返回，跳过 teardown 且子进程清理依赖可能被回收的 pid） `R-rust-g6a37b7`
- [ ] 写优雅关机（SIGTERM 处理）时必须先终止/排空所有阻塞中的任务获取（long-poll/fetch）循环，再执行 requeue/清理，禁止在未停止 fetch 的情况下把任务推回队列后继续 kill 处理线程；写涉及超时/预算参数的逻辑时必须对参数的极端取值（最小值）做测试，禁止只用默认参数验证。（优雅关机超时过短时，requeue 的任务被同进程仍阻塞的 fetch 立刻取走后丢弃，造成任务静默丢失） `R-univ-gc346af`

## concurrency, gateway, ui
- [ ] When a record stores a status derived from an async job/task, write code that reads terminal state from the job at render/reply time instead of copying it back; forbid multiple writers to the same status field, and make sure display-listing…（详见 manifest.json）（Status fields copied at spawn go stale: derive terminal state from the source of truth at read time） `R-rust-ga5c280`
- [ ] 写'响应外部系统事件并修改该系统状态'的代码时，必须先读当前状态判断是否需要写（read-before-write），并把事件匹配收紧到目标窗口本身、排除子窗口/创建期事件；禁止在事件回调里无条件执行有副作用的写操作，禁止每个请求各自 spawn 独立重试线程而不做 single-flight 去重。（事件驱动的系统状态修改缺少幂等/去重，形成反馈循环打爆外部进程） `R-rust-g21d960`

## concurrency, i18n, security, storage, testing
- [ ] 写引用其他仓库/外部资源的检查脚本时，必须通过候选列表解析目标（env 覆盖优先），禁止硬编码绝对 home 路径；任何 PASS 类检查必须输出它实际扫描的目标路径和版本，禁止输出无出处的 green。（Hardcoded path to a machine-local clone made a health check green-scan stale code） `R-python-g5e9ceb`

## concurrency, im-channel
- [ ] 写跨多个锁域的状态机/生命周期事件时必须把'改状态→读全局→发事件'整段用一把专门的串行锁保护且锁内禁止 await，禁止只依赖每个资源各自的锁就下'全局只剩我'的结论；任何'等待后续事件才释放'的挂起状态必须配一个超时兜底，禁止假设释放事件一定会来。（跨 pair 的生命周期事件缺少全局串行化，导致竞态下 hold 永不释放） `R-rust-gb54957`
- [ ] 写持有长生命周期资源（流/连接/句柄）的循环时，必须周期性轮询该对象暴露的错误状态；禁止只在错误回调里记录状态而不在持有方消费，也禁止用粗粒度的外部事件（设备切换/配置变化）替代流自身的健康检查。（状态对象已记录不可逆失败，但持有者从不轮询它，导致死流被当成静音无限保留） `R-rust-g1aec78`
- [ ] 写重试/重连/退避循环时，每一个可能长阻塞的 await（connect、sleep、read）都必须用 tokio::select! 与取消信号竞速，禁止裸 await；为优雅关闭写测试时，必须构造一个『连接成功但永不响应』的 stall 场景，只测正常关闭是不够的。（长阻塞 await 必须与取消信号 select 竞速，否则优雅关闭被卡死） `R-rust-gb2e883`
- [ ] 写『分配唯一递增 ID』的代码时必须用独立单调计数器（原子计数器或数据库序列），禁止用集合的 len()/size() 派生 ID，只要该集合存在删除或清空的可能。（用集合当前长度做分配 ID，并发/重删时必然冲突） `R-rust-gb16fbb`
- [ ] 写'带 next_retry_at 的重试队列'时必须按 id/到期时间扫描选取元素并用 id 定位回写，禁止只取 front() 并在首个失败时 break；写可被多线程/定时器并发触发的 flush/drain 函数时必须加 try_lock 类重入守卫，禁止裸跑。（重试队列只处理队首并在首次失败后 break，且 flush 无重入锁，导致后续到期事件饿死与并发重复投递） `R-rust-g0f1714`
- [ ] 写消息路由/投递逻辑时，必须把 '消费者是否真的在消费'（独立的 read/ack 时间戳）与 '进程是否可达'（心跳）分开判定，禁止只用 heartbeat/连接状态作为可投递的充分条件；队列积压超时的死信必须有自动重路由或显式报错的兜底路径。（向一个 session 发消息时只看进程存活，不看它是否真的在消费消息） `R-univ-g132087`
- [ ] 写多实例并发会话时，必须让每个实例的资源路径/socket 名由实例唯一 ID（带进程随机种子）派生，禁止使用进程级 const 路径或固定种子的全局计数器；启动失败返回错误时必须附带底层进程的有界 stdout/stderr，禁止只返回连接层错误。（全局共享固定资源路径让并发会话互相销毁） `R-rust-gc40c22`
- [ ] 写 select! 且其中一个分支是取消/关闭信号（cancelled/ctrl_c/shutdown）时，必须把该分支放在第一位并加 biased; 禁止在多个函数里内联复制同一 select 竞态——抽成单一命名 async helper。（多处手写 select! 分支顺序不一致导致优雅关机行为不可预测） `R-rust-g19281b`
- [ ] 写锁时必须先分析临界区内是否会同步重入同一把锁（回调、C API 触发的重入、递归调用），会重入就必须用可重入锁或重构持锁范围；禁止默认 std::sync::Mutex 与平台重入锁语义一致。（回调与持锁路径共享同一 std::sync::Mutex 导致非重入死锁） `R-rust-g817dc1`
- [ ] 写轮询/非阻塞 API 的消费循环时，必须把返回 0（无数据）当作独立分支显式处理并 sleep/backoff，禁止只判负数错误码就让 0 与成功共用处理路径；当 API 文档说明 0 时不写 out 参数，禁止复用上轮迭代残留的输出变量。（轮询 API 返回 0（无数据）时未清空/重置 out 参数，陈旧数据被当作新消息反复处理） `R-cpp-g27d708`
- [ ] 写异步资源生命周期代码时，必须先把资源原子提交到注册表并检查提交结果，再触发任何依赖该资源的刷新、广播或事件绑定；禁止把注册移到回调末尾或忽略注册失败。（重建状态前未注册资源，导致广播/事件绑定在重开终端时丢失） `R-rust-ga9e7f0`
- [ ] 写'等子进程/任务结束后发汇总事件'的代码时，必须先把产出该事件数据的所有 spawned 任务 join 完（JoinHandle 不得丢弃），且对 join 加上限超时以防孙进程持有继承的 fd；禁止假设 wait()/exit 等于管道数据已读完。（exit-event-overtakes-log-drain-race） `R-rust-g9a2558`
- [ ] 写多条并发路径共同访问的锁时，必须定义全局锁层级并集中到唯一的加锁入口（lock manager / lock_both），禁止让每个调用点自行决定加锁顺序或直接嵌套获取多把共享锁。凡是能在持锁状态下触发另一条加锁路径的设计（如 Ctrl+C 复用阻塞的输入通道），必须提供不依赖该锁的独立逃生路径。（多个路径共享互斥锁时未约定全局获取顺序导致死锁） `R-rust-g14d928`
- [ ] 写事件驱动状态机时，收到消息但目标状态/订阅者未就绪时必须缓冲待重放，禁止直接丢弃；禁止用'消息已经在队列里、之后会被处理'这类未经证实的假设代替对乱序情况的实际处理。（事件驱动状态机假设'消息先于状态注册不会到达'，忽略乱序帧导致 transfer 竞态） `R-rust-gc465f2`
- [ ] 写多生产者/多通道唤醒信号时必须让每个生产者无条件发送、由消费端用幂等状态做去重；禁止在生产端用一次性标志（如 try_xxx 赢家才发送）压制信号，除非能证明消费者只在唯一通道上等待。（条件竞争的去重门（"只有赢家才上报"）在多阻塞路径下会丢信号） `R-rust-g6c9c33`
- [ ] 写 fork/exec + socketpair/pipe 代码时必须：spawn 之后在父进程侧 drop 所有子进程端的 OwnedFd（用 as_raw_fd 借用给预执行钩子，不要 into_raw_fd 转移所有权）；禁止在 spawn 前用 into_raw_fd 交出 fd 所有权且不留关闭路径。（用 into_raw_fd 转移子进程 fd 所有权后父进程残留 socketpair 对端，导致 EOF 永不触发） `R-rust-g4995e6`

## concurrency, im-channel, performance
- [ ] 写'每个事件触发一个后台副作用'的代码时，必须识别副作用耗时可能超过事件间隔，按实体键做 single-flight/合批；禁止让同一实体的两个副作用写并发跑或靠重试收敛。修合并类 bug 时必须显式审计延迟窗口内的实体删除、崩溃丢失上限和配置/凭据解析时点，不能只当速率优化。（事件驱动的后台副作用任务未按实体做 single-flight/coalesce，导致重复执行与并发写冲突） `R-univ-gb24f2d`
- [ ] 在事件循环/回调里消费 channel 或队列时，必须用 while 循环 drain 到 Empty 为止，禁止用单次 if let try_recv/try_lock 只处理一条。暴露公共 API 时禁止用 todo!()、unimplemented!() 占位主体来'先让编译过'，应先实现底层消息协议。（音频回调中单次 try_recv 只处理一条消息，积压消息被静默滞留） `R-rust-g16d516`

## concurrency, im-channel, storage
- [ ] 写状态/健康投影时必须区分'观测到的事实'和'从弱信号推断的结果'，推断不出就上报 unknown/null，禁止把'进程活着/端口通/文件存在'这类弱信号直接编码成 idle/ok 等确定枚举值；派生谓词（如 is_done/is_blocked）必须提取为模块级单一函数并全局引用，禁止在多个 call site 内联重写同一判断。（从弱信号推断出的状态被当作确定事实上报（进程在跑≠idle）） `R-rust-ga9e5bd`
- [ ] 写任何『检查后决定是否执行副作用』的逻辑（限流/冷却/去重/单飞）时，必须把检查和占用（标记）放在同一个写锁临界区内原子完成，禁止先读锁查询、执行副作用后再补写标记。给注册型资源（订阅、监听器）实现 Drop/shutdown 时，必须反注册到中央注册表，禁止假设 Drop 就等于注销。（限流/冷却判定用读锁先查后写，并发下全部通过，告警重复发送） `R-go-g93fbc9`
- [ ] 写'用远端数据覆盖本地行'的同步代码时，必须先检查该行是否被未完成的本地 pending/intent 动作拥有；禁止仅凭'记录已存在'就覆盖本地用户编辑。（同步覆盖本地草稿编辑：未检查待处理本地动作就把远端状态写入本地） `R-rust-g546ff7`
- [ ] 写事件驱动唤醒（LISTEN/NOTIFY、消息推送）时必须为每一条触发唤醒的状态迁移逐一核对通知条件，并强制配置一个不超过可接受延迟的兜底轮询；禁止把 fire-and-forget 通知当作唯一投递保证，禁止兜底间隔凭感觉取大值。（事件驱动的 NOTIFY 触发器覆盖不全 + 兜底轮询间隔过长，导致重试任务长时间滞留） `R-rust-g20e35a`
- [ ] 写状态机终态迁移（死亡/关闭/取消）时，必须先枚举并处理该实体所有挂起工作（恢复或显式 abort），禁止在 handler 入口用单一存活性/关闭标志短路 return 而跳过补偿逻辑。（对端死亡状态迁移不应先于挂起转账处理：先终态再补偿导致转账静默丢失） `R-rust-g9f9462`
- [ ] 写覆盖共享存储的代码时必须在写入前重新读取最新状态并做增量合并，禁止用内存旧值整体覆盖；用户输入驱动的提交动作必须先守卫空/无效输入，禁止空负载触发状态写。（发送前未刷新共享状态且允许空消息覆盖，导致并发下消息丢失） `R-univ-g8da6c7`

## concurrency, im-channel, testing
- [ ] 写轮询/ watchdog 循环时，sleep 周期必须严格小于超时截止时间（惯例取一半），禁止 sleep( deadline ) 后才检查。为多个客户端/协议场景设置超时必须从基础值按场景显式派生（带注释说明倍率），禁止对所有场景复用同一个 timeout 常量。调用两个签名相同的相似函数时，必须在调用点用注释或 assert 标明意图，防止顺序写反。（超时轮询按原始周期 sleep，导致错过截止时间且与读超时不匹配） `R-rust-g4d2274`
- [ ] 写网络/IPC 消息循环时必须显式 match Result 并区分"正常关闭"与"错误"，禁止用 `while let Ok(..)` 或 `_ = expr` 吞掉任何 Result；对"静默无效果"的输入（空表、pid 不匹配）必须打 warn 日志。（异步消息循环里用 `while let Ok(..)` / `_ =` 静默吞掉错误，导致热更新失败无从诊断） `R-rust-gc0b968`
- [ ] 写异步事件处理时必须先检查初始化状态位：未就绪就入队、初始化完成点统一回放，禁止在 ready 前直接应用副作用或丢弃事件；同时禁止用 `while let Ok(...)`、`if let Ok(...)`、`_ = expr` 隐式吞掉 IO 错误分支。（初始化完成前到达的异步事件被直接应用/丢弃，必须排队并在初始化完成后回放） `R-rust-g332fda`
- [ ] 写异步/并发测试时必须断言系统契约（不变式、非法态排除）而非具体实现路径的终态；禁止用加长 sleep、缩减断言或 ignore flaky 来掩盖时序问题。（异步终态测试断言过窄且依赖固定轮询窗口，导致 flaky 与误报） `R-rust-gdeb8c3`

## concurrency, im-channel, ui
- [ ] 写'重连/恢复'功能时必须为 in-place 重启提供独立入口（enum 区分重连类型 + 新会话继承旧会话状态），禁止把重连当作'重新创建'的别名；写异步取消/清理回调时必须先检查目标资源的当前生命周期，禁止对可能已被替换的目标无条件 cancel。（Reconnect reused open/creation path instead of in-place session restart, so terminal history and pane identity were lost） `R-rust-g56ccf1`
- [ ] 写错误恢复/超时兜底路径时必须把'期望的状态缺失'当作合法分支用 if let/match 降级处理，禁止用 expect/unwrap/panic。写浮点数到无符号整数的 as 转换时必须先 clamp 到目标类型的合法区间，禁止信任'值一定在范围内'的假设。（恢复路径里 .expect() 假设状态必然存在 + f32 可能微负被 as u32 回绕） `R-rust-g1d843c`

## concurrency, payment, storage
- [ ] 写幂等/重发逻辑时，必须显式区分『确认未发生』与『尚未确认』（null、超时、异常）三态，未知时必须阻塞重试，禁止把 null/undefined 当作 falsy 落入可执行副作用的分支。（幂等重发判定把『查询失败/无结果』当成『未提交』，导致重复发送批次） `R-univ-g74bf8c`

## concurrency, performance
- [ ] 写基于浮点推导的时间量算术时必须使用 saturating/checked 语义（checked_sub、saturating_sub 或先比较再减），禁止假设'数学上恒为正'而对 Duration 等非负类型直接用 `-`。（Duration 相减未做饱和处理，浮点反推时间可导致 underflow panic） `R-rust-g577777`
- [ ] spawn 长驻外部进程时必须把 Child 存入可全局访问的注册表，并在重新 spawn 前先 kill+wait 旧实例；禁止把长驻子进程的句柄留在局部变量里任其泄漏。（重复 spawn 外部长驻进程不 kill 旧实例，导致硬件资源（编码器/端口/锁）争抢） `R-rust-gc6205e`
- [ ] 写查询/比对逻辑时必须使用无副作用的纯读取 API，禁止为图方便在只读路径调用 get_or_create/entry().or_insert 之类会写入共享状态的获取方法。（读路径误用 get_or_retrieve 导致隐式修改共享 proc 表） `R-rust-g34e963`
- [ ] 写长耗时阻塞循环（扫描、遍历、批处理）时必须接受 deadline 和 cancel 参数并在每次迭代检查，配一个线程安全的 progress 快照使超时返回部分结果；禁止只靠外层 wait_for/timeout 兜底而不传递取消信号，也禁止把同一个超时/预算常量在代码、安装器、文档多处独立硬编码。（Unbounded scans abandon worker threads under load; bound work by deadline and return partial results） `R-univ-g9ced5e`
- [ ] 写周期性遥测/采样代码时，必须把不同节奏、不同失败域的每个数据源放进独立任务，禁止为省线程把多个原生查询串在同一个 worker 的关键路径上；跨任务共享采样结果必须传 Arc 快照，禁止共享可变 Vec。（共享采样 worker 让慢传感器互相拖累，应按数据源拆分独立任务） `R-rust-g1ff237`
- [ ] 处理流式/回调缓冲时，必须用回调实际传入的长度推导帧数并断言不超过声明容量，禁止把配置或设备声明的 buffer_size 当作本次实际长度使用；在帧×通道之间转换时禁止用 flat_map/zip 隐式展平，必须用显式 ch/frame 索引。（音频后端忽略宿主实际帧数，按设备 buffer_size 读写交错缓冲） `R-rust-gb71141`
- [ ] 写宽限期/debounce/超时这类跨调用计时状态时，必须把起点与具体实体绑定（结构体字段或按 id 索引），需要跨重启生效时必须持久化；禁止用无键的进程级 global static 存时间状态，也禁止让它的重置依赖"周期检查恰好连续观察到稳定状态"。（用无键的进程级 global static 存宽限期计时起点，状态不与实体绑定也不持久） `R-rust-g6d86b3`
- [ ] 写跨多个并行生产者共用的进度/计数状态时，必须给每条写入绑定所有权标识（generation/epoch），并且禁止把『重置共享状态』放在『所有权转移』之前单独执行——两者必须在同一个锁或同一原子操作内完成；新所有者接管前禁止让接管者开始生产。（共享进度时钟被新旧两个音频源同时推进，且重置时机不在所有权交接点） `R-rust-g6ec225`
- [ ] 写非阻塞 I/O 重试循环时，遇到 WouldBlock/EAGAIN 必须用 poll/epoll/async 的可写事件等待（POLLOUT/writable readiness），禁止用 yield_now/sleep 自旋重试；并禁止假设对 stdin 设 O_NONBLOCK 只影响读端（POSIX 下同文件描述的标志是共享的，会连带 stdout）。（非阻塞 I/O 遇到 WouldBlock 用忙等 yield_now 而非事件驱动等待） `R-rust-g31bd6f`
- [ ] 写'按数量裁剪/映射集合'的代码时，必须以容器真实的 key 为准选取要删/要写的条目，禁止把保留数量推导出的 range（`keep_from..len()`）直接当作 key 范围使用；用外部 ID（uid/index）索引定长缓冲前必须先做 `idx < len` 边界检查，禁止裸下标写入。（按 uid 当作集合索引做范围删改，导致 off-by-one 与越界写入） `R-rust-g59ff72`
- [ ] 写带超时/截止时间的组合子或状态机时，必须列出所有'产出结果'的退出路径，并在每条路径上显式取消/重置定时器；禁止只在某一条分支（尤其是超时分支）处理定时器清理。需要清除 pin 字段时用 as_mut().as_pin_mut() 而非只读借用。（超时/截止定时器在产出结果后必须显式取消，否则遗留的 waker 会虚假唤醒） `R-rust-g66df4d`
- [ ] 写向全局驱动/注册表（timer wheel、事件循环、连接池）注册自身的组件时，必须在组件内持有该驱动的拥有引用（Arc/Handle），并用 Drop（PinnedDrop）成对执行注销；禁止为了精简 API 而把 handle 从字段/签名中删掉、改为依赖调用方传参或线程局部 context 补齐，禁止删除 cancel 逻辑而不提供等价的 drop 时注销路径。（从对象签名中移除资源句柄并依赖环境上下文，破坏了注册生命周期耦合） `R-rust-g4bbc52`
- [ ] 写 LLM/外部服务批处理时必须用 None（或异常/Result）与空集合区分'失败'与'空结果'，禁止 catch 后返回 []；凡失败会导致持久化状态推进（标记已处理/去重/幂等键）的场景，必须只对成功批次写状态，保证失败可重试。（AI 批处理失败被吞成空结果：'无匹配'与'调用失败'不分，下游静默丢数据） `R-univ-gec34bc`
- [ ] 写多等待方共享的异步等待逻辑时，必须把截止时刻（绝对 Instant/Instant + defer 语义）建模为共享状态并收敛到同一个 deadline，禁止在每个调用点各自传相对 timeout 时长或用与代次脱钩的布尔完成标志。（用「每次等待固定超时」替代「共享绝对 deadline」，导致多阶段等待超时叠加） `R-rust-g91278b`

## concurrency, performance, release
- [ ] 遇到 `thread 'main' has overflowed its stack`：先看线程名——`main` 走链接器 `/STACK`，其他线程走 `RUST_MIN_STACK`，两条路别混（RUST_MIN_STACK 管不到主线程栈（PE /STACK 决定） Main-Thread Stack Set by PE Header） `R-rust-g378ffd`

## concurrency, performance, storage
- [ ] 在长事务/批处理热路径中写 upsert 前必须先判断目标行是否已知且无变化，已知则只读返回；禁止把 upsert 当作每次都执行的无脑幂等写入，因为 DO UPDATE 会对已存在行加写锁并持有到事务提交。（热路径 upsert 当写入用：无变化也加行锁，导致并发批次串行排队） `R-univ-g3574e3`
- [ ] 写重试循环时必须给失败项加退避或重试上限，禁止让持久性失败的工作项在每次触发时无条件重新入队；修竞态类 bug 前先确认重试/调度策略本身是否有终止性，否则修了时序也修不好死循环。（把『失败的任务』计为可无限重试，导致永远完不成的扫描） `R-rust-ga6de9a`
- [ ] 写共享资源缓存（fd、连接、句柄）时必须把'淘汰'与'关闭'分离，借出时发引用计数 claim，最后一个引用释放才真正关闭；禁止在缓存淘汰路径上直接 close 或丢弃 close 的错误结果——必须把它作为显式失败传递给依赖该清理完成的后续阶段。（共享缓存的文件描述符被 eviction 时无引用计数，未完成的读操作可能关闭正在使用的 fd；且关闭失败被静默吞掉） `R-rust-g439132`
- [ ] 写带自愈/重试机制的后台任务时，必须保证每个 return/Err 早退分支都执行 re-arm（或用 defer/Drop/finally 统一兜底）；禁止只在成功路径末尾放置状态续期或资源释放。（错误处理分支吞掉了自愈机制的重试：失败路径跳过 re-arm 导致状态永久标记为已修复） `R-rust-ge7912b`
- [ ] 写目录枚举（read_dir/fs::read_dir/HashMap 遍历）且顺序会影响输出或缓存时，必须在消费前显式排序；禁止把文件系统迭代顺序当作可复现的隐式顺序直接写入产物、有序集合或覆盖型 map。（目录枚举顺序泄漏进结果：依赖文件系统迭代顺序导致构建产物不确定） `R-rust-g5ce1b6`
- [ ] 写'周期性探测后做关停/退出判决'的逻辑时，必须把昂贵探测放到独立后台路径并显式暴露结果的新鲜度（三态或快照时间戳）；禁止在请求处理热路径上做带节流的探测，禁止把'本轮未探测'当作肯定性的判决依据。（把昂贵探测节流后跑在请求处理线程上，并把'本轮没探测'当作肯定结论） `R-rust-gad9f75`
- [ ] 写事件驱动循环时必须保留错误分支的日志与退避，禁止用 `while let Ok(...)` 替代 match 来吞错误；用通知（LISTEN/NOTIFY、消息队列、channel）替代轮询时，必须保留低频兜底轮询，禁止假设通知必然到达。（把轮询循环改成事件驱动时，用 while let Ok 静默吞掉错误且只靠通知驱动取任务） `R-rust-g42508f`
- [ ] 在共享连接上写后台/维护任务时，必须显式设置该任务自己的超时（用完恢复），禁止隐式依赖连接级 busy_timeout 或为前台语义调好的等待预算；能选非阻塞模式（如 PASSIVE vs TRUNCATE）时优先选非阻塞变体。（后台维护任务继承连接级 busy_timeout，把 5 秒写阻塞藏进周期任务） `R-rust-g001abb`

## concurrency, performance, testing
- [ ] 写示例、bench、多进程/多线程 demo 时必须保留或显式实现跨端等待逻辑（轮询+超时），禁止用注释掉 sleep 的方式'临时禁用'时序依赖；生成此类代码时禁止输出被注释掉的关键同步调用。（示例/bench 代码中被注释掉的关键等待逻辑导致 receiver 未就绪就连接） `R-rust-ga2b17c`

## concurrency, performance, ui
- [ ] 写 async 事件循环/主任务时必须把所有可能阻塞的同步 IO（文件/stdout/DBus/网络直写）放进 spawn_blocking、独立线程或加预算限流；禁止在 select!/interval.tick() 循环体内直接调用任何同步 flush/show/write 类 API。任何名字含 show/flush/write 的同步函数若会被 async 代码调用，必须改造成 non-blocking 并在命名中体现。（在 async 事件循环中调用阻塞式 stdout 写/刷，导致整个 tokio 运行时卡死） `R-rust-g737b81`
- [ ] 写 async 事件循环时，禁止在任务体内直接调用阻塞式 write/flush（stdout、pipe、文件、网络）；必须用 spawn_blocking/专用线程隔离，或对输出路径做基于实测耗时的自适应限流。禁止用 select 优先级或 tick 行为来'修'阻塞问题——那治不了线程被卡住的根因。（在 async 事件循环里做同步阻塞的 stdout 写入/flush，导致整个运行时被背压卡死） `R-rust-gcd21a6`

## concurrency, plugin-system
- [ ] 在调用 Command::new().spawn() 或等效子进程启动 API 时，必须针对 io::ErrorKind::ExecutableFileBusy（ETXTBSY）实现带退避的有界重试（如 5 次、20ms 线性退避）；禁止将所有 spawn 错误不加区分地直接上抛为致命错误。（Spawn 前未针对 ETXTBSY 做有界重试，进程被其他句柄占用即失败） `R-rust-g8414aa`
- [ ] 写 spawn 子进程并喂 stdin 的代码时，必须容忍 ErrorKind::BrokenPipe（子进程可不读即退出），并以 wait() 的退出码为准判断成败；禁止把任何一次 write 错误用 `?` 直接升格为整个子进程失败。（向子进程 stdin 写大 payload 时把 BrokenPipe 当致命错误） `R-rust-ga16d94`
- [ ] 在 Rust 中编写 Mutex 访问代码时，严禁使用 `.lock().ok()`（或任何将 PoisonError 折叠为“无数据”的类似方法），要么通过 `poison_err.into_inner()` 显式恢复内部值，要么传播错误；禁止将 poisoned 锁视为与空数据相同。（Rust 中用 .lock().ok() 静默丢弃 Mutex poison 导致数据丢失） `R-rust-g140228`
- [ ] 写框架/宿主代码调用用户注册的回调（hook、插件、listener）时，必须默认它会 panic 并用 catch_unwind/guarded future 包裹后降级为日志；禁止让第三方回调与核心长驻循环（worker loop、actor loop、server accept loop）共享同一个 task 的生死。（用户注册的回调（hook/collector/handler）未经 panic 隔离直接在核心长驻任务里调用） `R-rust-g61b1f2`
- [ ] 写事件钩子/回调时必须假设同一逻辑事件会被多条路径触发，副作用执行前必须做幂等去重（时间窗或状态文件）；禁止在有副作用的昂贵操作上不加任何'已处理'标记。（事件钩子未做幂等去重，同一逻辑事件触发多次时重复执行副作用） `R-univ-g15233f`
- [ ] 写 agent/任务循环时，run 级终止必须校验任务级状态（计划/清单是否完成），禁止只凭『本轮无工具调用』就宣布任务结束；任何自动续跑必须有上限计数并在真实工具执行时重置，禁止无限 continue。（Agent 循环把纯文本预告当最终答复，未完成计划被提前收束） `R-rust-g52e04f`
- [ ] 写依赖运行时可变状态（激活/懒加载/初始化标志）返回不同内容的模块时，必须为不具备触发该状态能力的消费方（build 期工具、独立进程、一次性校验）提供显式的"视为已就绪"选项；禁止让单一全局状态决定所有图/连接的行为，也不得在可重入回调里重复做一次性的版本/状态比对。（懒加载模块的状态判断遗漏了"无激活能力的消费方"，导致 HMR 版本误判与 loader 重复求值） `R-rust-g2f92f6`
- [ ] 移动/迁移共享状态时，必须 grep 所有引用点（含错误、超时、清理等异常路径）并同步改写，禁止保留对旧存储的任何读写，迁移完成后立即删除旧字段而不是留空壳。（移动缓存到新服务后未同步更新旧缓存的所有调用点） `R-univ-gd20ff9`
- [ ] 写带 early-return 分支的初始化/启动函数时，必须先识别 return 之后是否还有所有路径共享的后置步骤，有则禁止在该步骤之前 return，改为用 if 包裹分支逻辑或提取独立函数；禁止用 info 级日志掩盖'功能被静默跳过'，静默降级必须与团队约定一致并显式注释。（提前 return 把公共后置逻辑（调度器启动）一起静默跳过） `R-rust-g3c7a87`
- [ ] 写进程清理逻辑时必须在 spawn/创建时刻捕获进程组句柄（pgid、Job Object 等），禁止在 kill 时刻通过 getpgid 等运行时查询重新推导，因为 leader 可能已退出。写基于 errno 的错误分支时必须用 raw_os_error() 比对具体 errno，禁止依赖 std ErrorKind 映射（多数 errno 落入 Uncategorized）。（kill 进程组时在 kill 时刻解析 PGID，leader 退出后 getpgid 失败导致孤儿进程） `R-rust-g6567d7`
- [ ] 写基础设施/跨层分发函数时，禁止对『可选资源缺失』使用 expect/unwrap panic；必须走下游已支持的空值/错误路径，让调用方拿到 Result。只有在不变量被类型系统或构造器真正保证时才允许 expect。（Android dispatch 在无 activity 时用 expect 导致 panic，应降级为可传播的错误路径） `R-kotlin-g7cc13d`

## concurrency, plugin-system, release
- [ ] 写轮询/等待/重试逻辑时，必须把调用方在等待前已观测或已触发的事实作为参数传入，禁止让等待函数仅凭首次采样重建初始状态；凡有'未加载→自动引导'之类自愈分支的等待，必须先问'首读前的停止会被误判为初始未加载吗'。（等待循环丢失'已见过/已启动'上下文：首读前的停止被当作初始状态重新引导（heal）） `R-rust-gc97158`

## concurrency, plugin-system, release, security, storage, ui
- [ ] 写多轮重试循环时，必须把「放宽重试预算的条件」累积成跨迭代的粘性状态，禁止只读上一次迭代的失败码；每次发起重试前必须先校验剩余时间/预算是否够这次重试产生价值，禁止无条件重试。（Retry-eligibility based on last failure only loses earlier marker failure; retry without enough time budget burns the de） `R-python-geb4268`

## concurrency, plugin-system, storage
- [ ] 写 prepare/commit 两阶段或任何'先占名额、后兑现'的事务时，必须把资源释放建模为所有终态的必经出口（成功 + 每种失败都要释放），禁止只在 happy path 末尾写 remove/cancel/close；实现后必须补一条'失败一次后配额计数归零、合法重试能成功'的守卫测试。（失败路径必须释放两阶段事务的 pending 资源，否则配额泄漏阻塞后续请求） `R-python-g093ca9`
- [ ] 写过期/失效判定（stale、timeout、quota）时必须先全局搜索同类判定，把规则收敛为单一共享函数；禁止用 or 并列两个独立失效条件而不考虑组合语义，禁止让可自动执行的修复动作直接消费一个可能误判的 fixable 标记。（同一不变量在两处重复实现，修了一处另一处悄悄漂移） `R-univ-gff41e6`

## concurrency, release
- [ ] 写跨进程协调（gate/marker/intent 文件）时必须在入口采样状态、只在 dispatch 前的同一临界区内重读并按采样值 supersede，禁止用无条件 read-then-clear 或把外部副作用的成功默认归因给自己；对外部命令的结果必须区分"我做的"与"已被别人做掉"，任何不确定路径必须 fail-safe。（跨进程竞态用"一次性读取后清除"守卫，未覆盖读取间隙内新到达的意图） `R-rust-ge72df3`
- [ ] 写依赖底层 ABI/链接行为的代码时必须使用有契约保证的机制（如 __ehdr_start、ELF header 字段、显式 relocation），禁止依赖编译器实现细节（如静态初始化器恰好生成 R_RELATIVE）或硬编码寄存器名；平台被 #[ignore]/cfg 掉的功能必须在本次修复时恢复而不是继续搁置。（依赖编译器隐式实现获取未重定位地址（静态变量存函数地址）在 nightly 升级后失效） `R-rust-g520c3f`

## concurrency, release, storage
- [ ] 写数据库 schema 初始化/迁移启动代码时，必须用 advisory lock（如 pg_advisory_xact_lock）串行化多实例并发；禁止假设 IF NOT EXISTS / IF NOT EXISTS 类幂等语句在并发下是安全的。（CREATE SCHEMA IF NOT EXISTS 并发启动竞态需 advisory lock 串行化） `R-rust-g18604e`
- [ ] 在 systemd 服务进程内写会触发该服务自身停止/重启的命令（systemctl reboot/restart/daemon-reload 等）时，必须检查并显式设置单元的 KillMode=mixed（或让客户端脱离 cgroup），禁止默认假设同步命令能安全等到返回。（systemd 服务默认 KillMode=control-group 会在重启完成前杀死同步 reboot 客户端，造成假失败） `R-rust-g0349b9`

## concurrency, release, testing
- [ ] 写跨模块/FFI 边界的身份标识（tag、salt、handle key）时，必须用语义上唯一且编译器保证稳定的值（TypeId、显式编号、内容哈希），禁止用 &str/static/函数的内存地址当标识。凡代码依赖 LTO 或 codegen-units=1 才正确的行为，必须把用户的默认构建 profile 加进 CI 测试矩阵。（用静态字符串/函数的地址做跨单元身份标识，在多 codegen unit 构建下不唯一） `R-cpp-g1cd326`

## concurrency, security
- [ ] 写持锁代码时必须保证临界区只含内存读写，禁止在锁内做子进程/网络/文件等慢 IO。写'同步外部状态到内部意图字段'时必须先回查核验生效再写意图，禁止把执行调用本身当作成功依据；执行结果为 0/空时必须区分'无事可做'与'执行失败'。（副作用执行失败仍写入意图状态：持锁跨 IO + 先写后验导致失败被永久记成已同步） `R-rust-g07454f`
- [ ] 写'查找进程→随后终止/发信号'的代码时，必须用进程创建时间、打开的 HANDLE 或 (dev,ino) 等稳定身份凭证在操作前二次核验，禁止把早前查到的 PID 直接用于 kill/taskkill/TerminateProcess；凡是'查到标识符→延迟使用标识符'的场景都要怀疑标识符可被系统回收复用。（按 PID 管理外部进程时必须核验进程身份（创建时间/句柄），禁止裸 taskkill/kill） `R-cpp-g8fc65c`
- [ ] 写任何把外部输入（syscall 参数、反序列化字段、FFI 结构）转成 Duration/usize 等无符号或带约束类型时，必须先显式校验范围并用 Result 返回错误码，禁止裸 `as u64`/`Duration::from_*` 直接转换。模仿内核/标准库语义时必须核对它的参数校验顺序和 errno，不能只翻译 happy path。（Unchecked signed-to-unsigned conversion of guest timespec panics on invalid syscall input） `R-rust-g05a4dc`
- [ ] 写任何共享集合的读取或删除代码时，必须先找到所有修改/释放该集合条目的路径并复用它们使用的同一把锁，禁止按结构体/字段名字面意思另选一把'看起来对应'的锁；为新锁协议写代码时必须同时更新结构体文档和并发守卫测试。（IP 表枚举/删除必须与写入方使用同一把锁（MacHashTable）） `R-univ-g8c26a2`
- [ ] 写 unsafe impl Send/Sync 时必须附 SAFETY 注释逐条论证指针解引用点与生命周期保证，禁止以'编译器不让我 spawn'为由裸打洞；能借类型系统（生命周期参数、PhantomData）表达的约束禁止降级为注释约定。（手动 unsafe impl Send 必须随附 SAFETY 注释论证生命周期与线程约束） `R-rust-g67a425`

## concurrency, security, storage
- [ ] 写'先校验再写入'的资源变更逻辑时，必须把状态守卫放进写入语句自身的条件（或同一事务/行锁）中；禁止依赖单独读取的快照做检查后再执行另一条写入语句。（状态检查与写入分离导致 TOCTOU 竞态：删除操作绕过过期的归档检查） `R-univ-g03d4a9`
- [ ] 写数值/时间戳计算时必须先做域校验（零值、上限、checked/saturating 运算），禁止对用户输入直接 unwrap 或裸乘除；写 SQL 外键时必须核对业务层是否有引用该行的未完成实体，禁止只依赖默认 ON DELETE 行为；任务队列 fetch 必须一次性取整批并提交释放行锁，禁止流式持有锁执行任务。（用户输入整数直接参与算术/时间计算，依赖 unwrap 而非使其 total（溢出、panic、非法区间）） `R-rust-g39c74b`
- [ ] 写"等待进程/资源消失"的轮询逻辑时，必须要求目标状态持续静默一段时间（或连续 N 次确认）才返回成功，禁止用单次瞬时观测判定完成。写终止/杀死进程的代码时，必须在发起前 fail-closed 校验属主与关键进程保护（如 IsProcessCritical），禁止只凭路径或 PID 匹配就发信号。（进程强制终止存在竞态与越权信号：首次空快照即报成功、未校验进程属主） `R-rust-ga456f7`
- [ ] 写「一次性/限次读取」等有竞态敏感的删除逻辑时，必须让 DELETE 返回受影响行数（Result<bool> 或 rows-affected），0 行必须当作 NotFound 处理；禁止把 execute 的 Ok(()) 当作「条目确实存在且被删除」的证据。（读后即焚检查受影响行数：delete 返回 () 掩盖了「没删到」的竞态窗口） `R-rust-ge16443`
- [ ] 写 Rust 中锁保护外部副作用（文件写入、日志追加）的 Mutex 时，必须处理 PoisonError 的恢复路径（unwrap_or_else + clear_poison 或 into_inner），禁止把 poison 直接当作永久性错误向外传播；恢复前必须论证共享状态没有半更新风险。（Mutex poison 被当作永久性致命错误，一次 panic 导致审计链永久中断） `R-rust-gefc9d4`

## concurrency, storage
- [ ] 对共享持久状态（文件/manifest/DB 行）做 read-modify-write 时，必须在所有写者与回收器（GC/cleanup）共用的同一把锁内完成'读-校验-写回'，禁止用只互斥部分参与者的另一种锁（如仅排除其他租约持有者的 lease）代替；任何锁/租约的获取必须先于对被保护状态的读取，禁止先读后锁。（共享状态文件的 read-modify-write 未用所有写者（含 GC）共用的同一把锁，导致已结束会话被复活与孤儿目录） `R-rust-g189a7b`
- [ ] 写共享/持久化状态时必须在第一次读之前取串行化锁，并把整个检查-读-改-写放在同一把锁内，落盘必须走临时文件+rename（禁止原地 set_len/truncate 后写）；生命周期未结束禁止释放 ID 或句柄（cancel ≠ finish），删除『副本』前必须做字节比较而非存在性判断。（共享状态上的 check-then-act：先读后锁、存在性当内容、原地截断写、生命周期未完就释放 ID） `R-rust-gd2cc34`
- [ ] 写跨生命周期（重启/remount/reconnect）恢复持久化映射的代码时，必须先校验持久化的 id 在当前内存缓存/存活集合中有对应条目，禁止无条件沿用旧 session 的内部句柄或缓存索引。（持久化句柄/映射跨 session 复用时引用了失效的底层标识） `R-rust-g3d8176`
- [ ] 写带外部缓存副本的存储/FS 层时，必须在每个变更操作（create/delete/rename）成功路径上主动向缓存副本发失效；禁止用『我是唯一写者、TTL 无限』来替代失效调用。修复时禁止在请求处理线程内同步向协议设备写通知（会死锁），必须经独立线程异步发送。（FUSE 变更操作后未主动失效内核 dcache，TTL=MAX 放大陈旧目录项） `R-rust-g69f766`
- [ ] 写 check-then-act 的'不存在则创建'逻辑时，必须用互斥锁覆盖检查与创建全过程并在锁内重新检查，或使用底层原子原语（CREATE IF NOT EXISTS）；禁止把'检查失败'当作创建的前提条件而无保护地直接创建。（create-if-missing 首次使用竞态：检查与创建之间没有互斥，并发首次写入会双重建表） `R-rust-g945ce7`
- [ ] 写日志 rotate/压缩时必须先确认所有写手的句柄来源：凡是 fd 被继承或跨进程共享的文件，禁止 rename/create 换 inode，只能原地覆写 + set_len。写「持续 drain 直到空」的消费循环必须给每轮加容量上限，禁止无限 loop；读取端 seek 前必须按 metadata().len() clamp 偏移。（守护进程日志无界增长，且压缩时误用「替换文件」会切断继承的 append 句柄） `R-rust-gd91c29`
- [ ] 写 spawn 到 tokio runtime 的后台任务且任务登记在 runtime 之外的全局状态时，必须让任务携带 Drop guard（含 generation/token 防误删）自行清理，禁止依赖 JoinHandle::is_finished 或任务体末尾的清理逻辑兜底。需要'事件可提前唤醒的定时等待'时必须用 tokio::sync::Notify/Select 配合 sleep，禁止裸 sleep。（后台发送任务持有全局状态的生命周期错误：runtime 关闭后残留句柄与克隆） `R-rust-g0d68da`
- [ ] 在编写包含 parent/child Arc 链接（自引用树/链表）的类型时，必须实现迭代式 Drop 并输出非递归的 Debug（父指针使用 id）；禁止对父指针属于递归所有权结构一部分的类型派生 Debug，或依赖默认的递归 Drop。（RAII 节点递归 Drop 导致深链成栈溢出并 abort 进程） `R-rust-ge7d590`
- [ ] 写'检查存在后下载/写入固定缓存路径'的函数时，必须先用进程级锁包住整个检查+写入关键区，并在拿到锁后重新检查一次；禁止把 exists/is_file 检查放在锁外或省略 double-check。（检查-然后-下载到固定路径缺少进程级互斥与二次检查） `R-rust-ge5ec06`
- [ ] 写文件锁（flock/fcntl）guard 时必须实现显式 unlock 的 Drop，禁止依赖 close 隐式释放；持有锁的代码路径涉及 try_clone/fork/线程 worker 时必须补一个 dup-描述符的释放回归测试。（文件锁依赖 Drop 时隐式 close 释放，被 dup/继承的描述符卡住锁） `R-rust-gb010bc`
- [ ] 写'整文件重写的持久化状态'时，剪枝/压缩阈值必须与写入守卫用同一维度（字节或条数二选一），禁止一边按字节硬拒一边按条数剪枝；禁止把大体积 blob（消息历史、命令输出）内联进有大小上限的状态文件；persist 失败影响业务正确性时必须 fail-closed，禁止降级为 warning 继续。（整文件重写式状态存储：字节上限守卫 + 按条数剪枝 + pretty-print，三者错位导致静默丢结果） `R-rust-gfd4644`
- [ ] 写'内存状态 + 持久化快照'的双写路径时，必须用同一把 per-id 锁串行化所有写者与删除者，且必须先持久化成功再更新内存；禁止把快照文件的写/删分散到不同锁保护或 spawn 出的后台任务里。（内存状态更新与磁盘快照写/删未串行化，导致并发下快照覆盖或残留） `R-rust-gc09ace`
- [ ] 写去抖/批量异步持久化时，必须在每一条进程退出路径（信号、错误、panic 后的清理）显式 drain pending 队列并落盘，把 flush 做成 shutdown 函数的一部分；禁止让『最新版本判断』依赖时间窗口与调用间隔之间的隐含时序假设，用集合去重或状态快照代替 seq 比较。（去抖/异步落盘缺少关停时 flush，进程退出即丢数据） `R-rust-ga1db95`
- [ ] 写任何有界整数（u8/u16/u32/u64）的累加/递增时必须使用 saturating_add/wrapping_add 等显式溢出 API，禁止裸 `+`/`+=`；若是用于排序的单调计数器，还必须定义饱和后的进位策略，禁止依赖测试中不会触发的「够用」假设。（有界整数计数器用裸 + 累加，逻辑时钟/CRDT 计数溢出静默回绕破坏单调性） `R-rust-g502b34`
- [ ] 写需要在多行/多次写入间保持唯一递增的序号（seq、version、ordinal）时，必须把递增放在数据库语句内部原子完成（SQL 函数/自增），禁止在调用方先读再传参；写参数化 SQL 绑定时禁止手数位置索引（i+3 这类魔法偏移），加删参数必须同步全部绑定索引或改用命名参数。（SQL 触发器/语句中全局序列号应原子递增，而非调用方计算后按位置绑定） `R-rust-g4f4dcd`
- [ ] 写单调序列号/ID 分配时，必须在实际产生每个事件的代码处就地分配，禁止在函数入口预分配后给多个事件复用；凡是计数器递增与'分支内事件数量'耦合的逻辑，必须让分配次数与事件次数由同一结构保证。（序列号在分支外预分配，导致事件顺序编号与实际写入错位） `R-rust-g0aa89b`
- [ ] 写'先批量读取、再逐条写回'的代码时，必须在每条写入前重校验该条目仍存在且未变，并禁止把读取前算出的时间戳/版本号直接覆盖已有值——一律取 max(existing, new)+1 保证单调。写保留 mtime 的 bookkeeping 更新时，必须提供一条读全量的对账路径兜底。（批量写操作的 TOCTOU 与时间戳单调性：读后状态可变的页面集合不能整批假定不变） `R-rust-g28d783`
- [ ] 写 Windows/Rust 目录体积扫描时，必须用 DirEntry::metadata() 复用系统遍历缓存并并发执行，禁止单线程对每个文件调用 fs::symlink_metadata 且必须跳过不可操作的系统核心目录。（Windows 递归扫描大目录误用 symlink_metadata 与单线程硬扫系统目录导致界面卡死） `R-rust-extb4cf9df`
- [ ] 写“结果相同就跳过/去重”的幂等逻辑时，必须同时校验操作者读取时的版本是否为当前版本（读集/版本号/ETag），禁止仅凭写入内容与目标相等就判定已应用；写增量类操作时必须用 CAS 或先重读。（幂等性“已存在则跳过”检查不能只比较写内容，必须核对读版本是否过期） `R-univ-g8d88ab`
- [ ] 写 read-modify-write 逻辑时必须使用版本号/CAS/锁保证写入基于最新状态，或在锁内完成整个读改写；禁止把先读到的快照缓存后多轮修改再整块覆盖写回。（重复编辑基于过期读取，造成丢失更新（lost update）） `R-univ-ga3b3d2`
- [ ] 写'读取多行推导聚合/父实体状态'的事务时，必须先用 SELECT ... FOR NO KEY UPDATE（或等价锁）锁定聚合根行再读；禁止对无锁快照读的结果做'无变化则不写'的判断，除非能证明不存在并发写同一聚合的路径。（事务内读-推导前未锁定聚合根行，并发兄弟分支各读到旧快照导致状态机卡死） `R-univ-g58bace`
- [ ] 写依赖外部命令/远程查询的判断时，必须先检查退出状态再解析输出，且结果类型必须能表达“未知”；禁止把空输出或查询失败当成否定答案参与决策。（lsof 空/失败输出被当作“未占用”而不是“未知”） `R-rust-g165410`
- [ ] 写互斥锁时必须先量化关键区长度：若临界区是微秒级短操作，默认一把全局 Mutex，禁止按资源 key 手写 Vec+Condvar 条件锁，除非有实测的并行收益且 key 等价判定可被证明完备。（Per-destination conditional lock over-engineered where a single global lock suffices） `R-rust-g938a1b`
- [ ] 写状态机/恢复逻辑时，必须把'副作用持久化'类不变量收敛到所有路径共享的出口（单一 close/commit 函数），禁止只在触发 issue 的那条分支打补丁；修 bug 时必须枚举到达同一状态转移出口的所有入边，并为每条入边补守卫测试。（修复只打了复现路径：状态外效应（journal/landing evidence）没有覆盖所有到达同一 close 的分支） `R-rust-gcad423`
- [ ] 写对外暴露的状态字段时，必须让它表达对客户端的承诺（请求已受理且未完成），禁止直接镜像内部实现细节（线程在跑/锁在持有）。写等待/轮询逻辑时，必须显式建模瞬时中间态（如 loaded-not-yet-running），禁止把'缺少完整证据'当否定结论。（布尔状态用内部实现字段（pass 在跑）而非对客户端的承诺（sweep 已欠）作为契约，第三方操作插入时刷新请求丢失） `R-rust-gc3af5d`
- [ ] 写基于 ref/指针/版本比较的同步或合并逻辑时，必须显式区分"相等 / 领先 / 落后 / 真分叉"四种拓扑状态（通过遍历祖先链判断），禁止把"值不相等"直接当作"冲突/分叉"；同时禁止把不可信的外部标识（地址、主机名、用户输入）未经字符清洗直接拼入文件名、ref 名或路径。（同步分支状态只做相等比较，把 fast-forward 误判为分叉） `R-rust-gbd7b29`
- [ ] 写'失败/中断状态记录'时必须在流程开始就写入占位（未完成视作失败），结束时覆写或清除，禁止只在错误分支里落盘；禁止把'是否已通知用户'这类派生标记与核心事实存同一文件并整条回写，应拆独立文件并用内容 key 校验新旧。（仅在成功路径收尾时记录状态：进程被杀则失败记录永远缺失） `R-rust-g54ae6e`
- [ ] 写『DELETE...RETURNING 后继续解码或再写其他表』的代码时必须包 SAVEPOINT（非 BEGIN），并逐字处理 ROLLBACK/RELEASE 的失败结果，禁止 let _ = 吞掉回滚错误。区分『行不存在』(.optional()?→None) 与『行存在但读取失败』（必须传播），禁止用 .ok()/unwrap_or(None) 同时吞掉两者。返回 Err 前必须保证连接不在悬挂事务中。（错误传播不等于原子性：DELETE...RETURNING 后解码/写入失败仍丢数据） `R-rust-g9b5310`
- [ ] 写并发任务队列/租约的 ownership 检查时，必须用带完整守卫条件（id、worker、state、租约未过期、次数上限）的单条 UPDATE/DELETE ... RETURNING 完成检查与变更，用受影响行数判断成败；禁止先 SELECT 再在应用层判断后写回的多语句 read-then-write 模式，禁止依赖 busy_timeout 兜底 SQLITE_BUSY_SNAPSHOT(517)。（SQLite WAL 下先读后写非原子：所有权检查必须合并进守卫式写语句） `R-rust-g05abd2`
- [ ] 写嵌入 SQL 引擎/事务系统的函数时必须把'只能在哪些 SQL 上下文调用'当作显式 API 契约：报错点名函数名并给出正确调法，文档与测试覆盖每种受限上下文；禁止在事务性操作失败时静默降级（跳过 savepoint）来'修好'报错——那会破坏回滚保证。（SQL UDF 依赖 savepoint 时未声明并诊断其调用上下文限制） `R-rust-g87f22f`
- [ ] 写 read-modify-write 状态推进时必须用条件 UPDATE（WHERE 带 old 值）或同事务写锁实现 CAS，禁止先写副作用再无条件回写状态，也禁止假设调用方会包事务——核心函数必须自身原子。（read-then-write scheduler tick is not atomic: boundary can be enqueued twice） `R-univ-g2d366c`
- [ ] 写多步状态迁移（读→写多条语句）时，必须把全部副作用包进单个事务/savepoint，并用首条写语句抢占写锁来避免 deferred 事务的 stale 快照；禁止把原子性留给调用方自行包事务，也禁止在无外层事务时逐条 autocommit 写入。（调度 tick 多步写操作在 autocommit 下非原子：先读后写导致重复入队与孤儿 job） `R-univ-g1bd92e`
- [ ] 在支持 unwind 的语言里写事务/锁/临时状态等资源清理时，必须用 RAII drop guard（Rust）或 try/finally（Python/Java 等语言）承载清理，禁止把回滚逻辑只写在 match 的 Ok/Err 分支或紧跟调用之后的顺序代码里。凡 body 是用户传入闭包的场景，必须假设它可能 panic。（事务/Savepoint 回滚只挂在错误返回路径上，panic 展开（unwind）会跳过清理，泄漏事务） `R-cpp-g9265ee`
- [ ] 写'认领/占用/锁'类逻辑时必须用带条件的原子写（conditional UPDATE / upsert）+ 重试，禁止先 SELECT 判断再写入；任何 check-then-act 序列默认视为竞态。（先读后写的所有权认领存在竞态，应改为 write-first 原子写入） `R-univ-g0d02b6`
- [ ] 写基于读取快照的有状态变更时，必须把读和写放进同一事务，并在写语句的 WHERE 中复验所有权/租约/状态，同时检查受影响行数；禁止先 SELECT 后用只按主键匹配的 UPDATE/DELETE 无条件覆盖，禁止忽略 DELETE 返回的影响行数就执行后续 INSERT。（队列任务的读-改-写必须放在同一事务并用 WHERE 复核所有权与租约） `R-univ-g054388`
- [ ] 写'父资源拥有子资源'的代码时必须在父资源中维护子资源注册表并在父 close 中级联关闭、对已关闭父资源拒绝创建新子资源；禁止用数据变更信号（如 signal_update/broadcast）来传达取消/关闭语义，取消必须走独立通道并让阻塞等待循环显式检查取消回调。（关闭父资源时未级联关闭子资源，且复用'有更新'信号来唤醒导致虚假唤醒） `R-univ-g0b3726`
- [ ] 写共享资源（DB 连接、HTTP client、配置）时必须在初始化后以参数显式传递（Arc/池/handle），禁止用 static 全局 Mutex 单例做隐式入口；嵌套调用链中禁止各自重新获取同一把锁，必须复用传入的连接/守卫；初始化失败时必须 fail-fast 终止，禁止 log 后继续让后续调用 panic。（全局单例 DB 连接代替显式传递连接池：隐藏的锁竞争与死锁） `R-rust-g2b384b`
- [ ] 写系统调用、FFI 构造等资源分配代码时必须把失败路径建模为 Option/Result 并逐个检查返回值，禁止用 assert!/expect!/unwrap 把可恢复的资源分配失败变成 panic；设计 FFI/ABI 边界签名时必须为可失败操作预留错误返回通道（错误码 + out 参数或 Result 映射），禁止返回裸构造值。（FFI 边界把可失败构造断言成 panic，错误必须穿透边界返回而非 assert） `R-cpp-gda1841`
- [ ] 写「认领/抢占/状态转移」类操作时，必须在同一条语句（同一快照）内返回后续所需的全部数据；禁止把回表补读留给调用方或拆成第二个查询。涉及并发表队列时尤其注意函数内外的快照差异。（将「认领任务」和「读取任务内容」拆到不同快照，导致认领结果被外层 JOIN 丢弃） `R-univ-g3c2c56`
- [ ] 写幂等/冲突兜底时必须按插入分支的实体类型选择对应的查找查询，禁止用一个通用 lookup（或放宽 WHERE 加 OR）去覆盖 key 语义不同的多种实体。（Idempotency-by-key lookup must follow the entity's identity model, not reuse the same table/query） `R-rust-g51610f`
- [ ] 写有状态变换（IIR/计数器/游标）时必须对每个输入项无条件推进状态，禁止只在'被选中'的子集上调用；向下游传带单位的参数时必须在类型名/字段名/文档中标注单位（如 _symbols/_bytes），禁止裸传整数；写重试循环时每次失败必须输出可定位的诊断（长度、哈希、首个差异点），禁止静默 continue。（有状态变换按条件跳过推进 + 重试循环静默失败：单位错配导致无限重试） `R-rust-g733c77`
- [ ] 写多阶段持久化操作时，必须为每个不可回滚的阶段边界定义携带恢复状态的错误变体，禁止把 commit 后的清理失败折叠进统一错误类型或用 `let _ =` 丢弃；恢复逻辑必须显式枚举合法中间态，禁止用代数差值推断状态。（多阶段提交操作的清理失败被吞进同一个错误类型，导致已落库的结果不可恢复） `R-rust-g45b0ed`
- [ ] 写包装错误类型实现分类谓词（must_reload/is_retryable/is_fatal 等）时，必须用穷举 match 覆盖所有变体，透传变体（Inner(E)、Source(E)）必须委派给内部错误的同名方法；禁止用 matches! 只匹配本层变体而让其余变体隐式落到 false。给每个这样的谓词配守卫测试验证委派行为。（包装错误类型未委派错误分类谓词，静默遮蔽后端的 must_reload_view 分类） `R-rust-g039223`
- [ ] 写 FSEvents/CFStream 等无 owner 亲和性的原生回调资源时，必须把 Stop/Invalidate/Release 全部提交到回调绑定的 serial queue 上同步执行，禁止在创建者线程直接调用原生销毁 API 后仅用排空队列来'假装'串行化。（macOS FSEvents 流的 teardown 未与回调队列串行化，导致释放期竞态崩溃） `R-rust-g925d12`
- [ ] 写 spawn/spawn_blocking 任务时，必须在任务内部用 Drop guard（或等价 RAII）处理 panic unwind 的状态补偿，禁止把失败恢复逻辑只放在调用方 await JoinError 之后；补偿必须与锁的释放处在同一受控作用域内。（修复路径在外部 await 端兜底，但 panic 时任务内状态已不一致） `R-rust-g5e726e`
- [ ] 写'读-改-写回持久状态'的代码时必须区分本进程独有字段与多方共享的累积字段（计数、时间戳、版本号）：共享字段禁止整对象覆盖写回，必须在锁内以磁盘最新值为基线做 max/字段级合并；禁止在锁外采集快照、锁内直接使用。实现'修复持久化'时禁止用把旧值连同写回的方式'顺手保存'某个字段。（基于陈旧快照整对象写回持久层，把共享累积字段（计数/时间戳）回滚成旧值） `R-univ-ge67083`
- [ ] 写函数内部发生多次写且后续写可能修改返回字段（时间戳、版本号、状态）时，必须在全部写完成后重新读取再返回；禁止直接返回第一次写得到的旧副本。凡是依赖隐式副作用更新字段（如 update 自动刷新 updated_at）的代码，禁止假设手头的副本仍然新鲜。（写操作后返回本地快照而非重新读取，跨秒时返回陈旧时间戳） `R-rust-g29d117`
- [ ] 写 `fn main() -> Result<...>` 时必须在返回前把错误写入持久日志（或拆出 run() 包一层），禁止只依赖 stderr；写后台工作线程时必须为其设置 panic 观测手段（panic hook / join 检测）和有界自动重启，禁止假设线程永不 panic；写共享运行状态时必须同步落盘一份，禁止只在内存 Mutex 中持有；写 SQLite 连接初始化时必须把 busy_timeout 放在 open 之后、任何 pragma 和迁移之前。（后台线程 panic 与入口错误静默消失：无 panic hook、无持久化快照、main 返回 Err 不落日志） `R-rust-g9cc488`
- [ ] 写依赖平台 ABI 的内存布局代码时，必须为每个架构显式声明 tp/寄存器的锚点字段并从该锚点派生所有偏移；禁止假设指针寄存器指向结构体首地址，禁止手写 sizeof/offset 算术而不绑定到命名锚点字段。（线程指针必须指向 ABI 约定的锚点，而不是结构体首地址） `R-rust-g7a170b`
- [ ] 写「重新排队/重置重试」逻辑时必须只增加预算上限（max += used），禁止把已尝试次数（attempts/retry_count）清零；观测和退避依赖该计数的连续性。（重试队列 requeue 时重置计数器会抹掉历史，应推进预算而非清零） `R-univ-ga01577`
- [ ] 写互斥锁时必须让所有竞争方使用同一个原子原语（O_EXCL/硬链接/rename）争抢同一目标，禁止'探测能力后回退到另一种锁机制'的降级路径——无法保证原子性时必须报错退出。写临界区时必须把锁建模为作用域（with/callback/contextmanager 包裹全部共享状态变更），禁止 acquire 和 mutate 分散在不同函数让调用方决定顺序。（锁机制探测回退破坏互斥语义，且临界区状态变更被留在锁外） `R-univ-g2d1c62`
- [ ] 写'可选关闭某个终止/清理行为'的代码时，必须显式解除（disarm/release）所有与资源生命周期绑定的自动终止机制，而不是只跳过调用点；禁止让 armed 的句柄语义、deferred hook 或析构副作用替你保留一个与之矛盾的 opt-out。涉及 OS 亲和性行为（job object、process group、detach）时必须在多种宿主环境（不同安装来源的 shell/解释器）下做存活测试。（KILL_ON_JOB_CLOSE persists after an opt-out decision, silently killing backgrounded children on drop） `R-rust-g65f93c`
- [ ] 写'条件成立才写'的 SQL fence 时必须用 FOR SHARE/FOR UPDATE 行锁读条件并从锁 CTE 写入，禁止用裸 EXISTS 做快照检查；凡一条语句既要等行锁又要删改另一张表，必须拆成同一事务内的两条语句，禁止依赖多 CTE 共享单快照的假设。（Fencing / 清理逻辑写成'快照检查 + 写入'而不是'锁住再写'，单条多 CTE 语句依赖一个起点快照） `R-univ-g8be3a9`
- [ ] 写“发布状态 + 清理/重置其派生来源”这类成对持久写时，必须折叠进同一个事务原语；禁止把它们拆成两个独立可调用的 API 或按顺序两次 commit。任何失败的写路径必须留下可重放收敛的状态组合，设计时先枚举每个崩溃点的落盘组合。（两个相互依赖的持久化状态必须在同一事务提交，否则崩溃窗口留下无法恢复的组合） `R-univ-g85160a`
- [ ] 写并发去重时必须让互斥原语与竞态边界同层：进程内 Map/Promise 缓存只对单进程有效，跨进程/多 worker 共享文件系统资源必须用文件锁或 O_EXCL；禁止用 stderr 字符串匹配加固定时长轮询来"等待另一个进程完成"，那只是掩盖缺少真正互斥的设计缺口。（进程内 in-flight Map 无法防跨进程竞态，靠错误字符串+轮询等待是脆弱补丁） `R-univ-g99fd5f`
- [ ] 写嵌套元组解构/多重循环时，必须给每层同名计数器加归属前缀（如 token_n、elem_n）再使用；禁止在数值运算中引用语义上不属于同一实体的同名变量。提交信息中的'translation'要先确认是领域术语（如 CRDT 翻译记录）还是 i18n，别按字面预判。（CRDT 翻译计数器用错变量来源：同构元组解构中语义相近的 n 被张冠李戴） `R-rust-g00689e`
- [ ] 写等价重构（改数据结构/索引方式）时必须先用测试锁定现有行为再动手，禁止在同一次改动中悄悄改变核心谓词的短路或回退逻辑；对合并/收敛类函数，禁止只写 'TODO to test' 注释而不写测试。（将扁平 (key, counter) 向量时钟改为嵌套 HashMap 时语义被静默改变） `R-rust-g404854`
- [ ] 写多阶段有序合并/管线方法时必须把步骤顺序视为语义的一部分，重排前推导每步对前序步骤输出数据的依赖；禁止在 A 对象的方法里用 B 对象的内部字段做条件判断，必须封装成语义化谓词（如 other.has_updates()）。（Merge pipeline 内步骤断序与 self/other 混用导致 CRDT 合并丢更新） `R-rust-ge43d0b`
- [ ] 在遍历以复合键（如 (src, dst)）索引的映射并写入条目时，必须用循环解构出的真实键构造新条目，禁止用函数参数/上下文变量（other/self）臆造键。修复 bug 时禁止注释掉功能代码或删除失败测试来换取绿灯。（合并逻辑用函数级假设（other/self）替代真实数据键（src/dst）构造映射条目，并用注释掉代码/删测试的方式换取绿灯） `R-rust-g703983`
- [ ] 写'遍历复合键 (a,b) 再做查找'的代码时，必须用键的分量（如 src）做查找，禁止回退到外层对象字段（如 other.id）；写 merge/fill/apply 类状态合并函数时，必须先检查该事件是否已被应用或翻译（幂等守卫），禁止无条件插入。（fill_slots 用 other.id 代替元组中的 src 查 slots，且无已翻译守卫导致删除元素复活） `R-rust-g7a83d2`
- [ ] 写多副本合并/裁剪逻辑时，必须在过滤或汇总前检查每条状态条目的来源归属（src 是否为 self 或 other），禁止假设 other.cc/other 状态与自己所有条目都存在因果对应关系；凡涉及副本数、来源节点的行为，必须用 ≥3 节点的测试验证，禁止只用两节点场景。（CRDT 翻译丢弃/令牌汇总未做来源归属判断，导致他节点状态被错误合并或丢弃） `R-rust-g9baace`
- [ ] 写'按版本/时间戳合并进 map'的 upsert 时，必须用 entry().or_insert() 先保证条目存在，再单独比较版本字段取较大者；禁止用 contains_key + 索引的手写 if/else 分支表达三态逻辑，禁止在任何分支里直接索引可能不存在的 key。（merge/upsert 手写 contains_key+索引导致 panic 路径与版本比较语义反置） `R-rust-gb272bb`
- [ ] 写状态机时，凡是长时状态必须同时写一个'进入该状态的时间戳'列，退出或回收该状态时必须清空它；禁止用 updated_at 或状态字段本身做超时判定，禁止实现没有时间依据的 stale-reaper。（任务队列 reaper 仅凭 status='processing' 回收会误杀运行中的任务，必须有开始时间戳做依据） `R-rust-g92f386`
- [ ] 写运维 SQL 重置任务状态时，禁止把任何用作 fencing token 或乐观锁版本的单调计数器清零；授予重试必须扩大上限字段（max_attempts += N），不得回退计数。（重置 attempts 等于销毁 fencing token：重试预算应通过调大 max_attempts 给予） `R-univ-g972b43`
- [ ] 写事件驱动的恢复/回滚/补偿逻辑时，必须把'状态转换+副作用+资源清除'识别为一个不可重入事务，用按事务标识的守卫锁串行化执行；禁止仅因为状态转换是幂等的/有锁的就认为整条副作用链并发安全，禁止用 try_lock-跳过代替阻塞等待。（恢复路径的状态机转换与物理副作用必须串行执行，否则并发死检测会观察到半恢复状态） `R-rust-gfd3688`
- [ ] 写重试/自动检查循环时必须为『不可恢复的 NotFound/Deleted』定义显式终态并让调度器跳过它，禁止把所有 NotFound 一律归入可重试错误；终态必须保留用户资产并提供显式重试出口（--force），禁止把『重试失败』当作用户唯一的删除理由。（上游资源被删除被当成可重试错误，导致永久重试循环与每轮克隆） `R-rust-gbeb349`
- [ ] 写包装/组合层 API 时必须把语义转发到所有持有独立状态的组件；写平台特定 Drop/清理时必须先对照另一平台的实现保证语义等价，并遵守'先终止资源、后释放句柄'的顺序；禁止让两个平台各自独立演化清理逻辑。（平台特定 Drop/包装方法漏掉半边资源语义：Windows Drop 不杀子进程、session.resize 不同步 emulator） `R-python-g3067f2`
- [ ] 写'副作用抑制/回声抑制'状态时必须区分动作的发起来源（本地主动 vs 远端指令），禁止让一个调用方共用的标记函数同时武装安全守卫和回声抑制；凡带时间窗的守卫必须在查询点检查 TTL，禁止依赖事件驱动的清理路径来过期。（对端指令触发的删除复用了'本地删除'抑制状态，导致同一有序流上稍后的重建被当作 stale 丢弃） `R-rust-g1388f6`
- [ ] 写『等待配对/等待另一半事件』的临时缓存时，必须给每个条目记录时间戳并在匹配前校验 TTL（上限由事件到达的实际时间尺度决定），禁止用容量上限或无限期存储替代时间语义。凡是 key 可能被系统复用（inode、fd、连接 id、session id）的缓存，禁止假设旧 key 的到来者就是原来那个实体。（无 TTL 的 inode 复用缓存会把过期删除配对成错误 rename） `R-rust-g7ad779`
- [ ] 写异步/延迟执行的任务时，必须在调度前捕获不可变句柄或版本 token 并对它操作，禁止在闭包内按名字/键重新解析当前状态；做'是否仍然有效'的守卫检查时必须包含单调递增的 revision/generation，禁止只用内容哈希或名字相等判断（会被 ABA 骗过）。（延迟解析的操作目标：按名字重查句柄导致 ABA，旧任务重置新配额） `R-rust-gc94648`
- [ ] 写基于外部持久态的内存缓存时，必须先确认该存储是否可能被多个进程/连接共享，可能共享就必须带版本计数并在每次规划写入前比对失效；禁止假设缓存快照永远有效，也禁止用会随事务回滚回退的计数器直接做相等性判断（必须处理 ABA）。（多写者共享存储时，内存索引缓存缺少代际校验，陈旧索引规划写入导致误删他人数据） `R-rust-gab1c1d`
- [ ] 写系统调用/内核接口的错误处理时必须区分瞬态 errno（EINTR/EAGAIN/EBUSY）并带 drain-后重试的循环，禁止用 expect/unwrap 把它们当致命错误；在 Drop 或资源回收路径里 panic 前必须先保住内核/FFI 侧仍持有的内存。（Drop/关闭路径中把可重试的 syscall 错误当致命错误 expect 掉） `R-rust-g97e011`
- [ ] 写 Drop/cleanup/shutdown 路径时必须把 EINTR/EBUSY/EAGAIN 等瞬态 errno 识别为可重试并循环重试，禁止对系统调用返回值直接 expect()/unwrap()；当资源可能被内核或外部执行者引用时，panic/放弃前必须 mem::forget 泄漏所有权，禁止让 unwind 释放它们。（Drop/cleanup 路径中用 expect() 处理可重试的系统调用错误，且 panic 时泄漏被内核占用的资源） `R-rust-g9aaa2a`
- [ ] 写状态守卫/防御性检查时必须先确认该分支可达（存在真正置位且绕过前置检查的路径），禁止为已被更早检查蕴含的状态追加冗余分支；删死分支时必须同步清理对应的异常类型、docstring 和文档，禁止留下描述不存在行为的契约文字。（不可达的 ended-context 守卫分支：为已由统一 closed 状态覆盖的生命周期终点重复加检查） `R-univ-g492a6d`
- [ ] 写多线程共享的日志/输出文件时必须用 Mutex、channel 单写者或一次 write_all 原子写入；禁止在并发上下文中各自 open-append 写同一文件并假设 append 天然安全。（多线程追加写同一日志文件缺少互斥锁，交错写入导致 JSON 行损坏） `R-rust-ga22129`
- [ ] 写'移动/删除/重排'类副作用时，禁止在同一函数里无条件创建兜底默认记录；不变量修复必须先查询现状、按需执行，并使用确定性 ID 或原子 upsert 保证并发幂等。（修复副作用操作时禁止无条件创建兜底默认记录） `R-univ-g715d0d`
- [ ] 写异步读-应用流水线（hydration/加载/缓存刷新）时，必须让所有'清空/删除/重置'入口推进同一个 generation/version 计数器，且在第一个 await 之前推进；禁止只做物理删除而不管并发在途的旧读结果。（清空/失效操作未使并发异步读结果失效，旧值回写复活被删数据） `R-univ-gd25996`

## concurrency, storage, testing
- [ ] 写并发/重试测试时必须把错误码按语义分类断言（可容忍的 continue，违例的 assert_ne），禁止用 unwrap 或单一 assert 把不同错误的语义抹平；测试走直接 API 而非会包装错误码的间接路径。（并发压测只断言'不报错'，掩盖了必须区分的错误码语义） `R-rust-gccd6e8`
- [ ] 写连接池/资源池配置时，必须把连接建立过程中所有内建的等待项（busy_timeout、重试退避、TLS 握手等）累加进外层 acquire/deadline 超时；禁止让两个互不知晓的超时嵌套而外层更短。任何'打开可能等待锁/重试'的资源，必须有针对'持有锁超过外层超时但仍小于内层预算'的守卫测试。（SQLite 连接打开的锁等待被算进池 acquire timeout，导致启动间歇性 PoolTimedOut） `R-rust-g36d64e`
- [ ] 写测试对共享外部存储的清理/写入时必须带重试与退避并容忍 NotFound，禁止单次调用 expect/unwrap；构造带自定义 endpoint 的 HTTP client 时必须显式设置请求 timeout；断言后台异步任务产物前必须轮询等待条件成立，禁止固定短 sleep 或假设同步完成。（集成测试对共享存储/后台索引缺弹性：无重试清理、无超时预算、测试竞态等待过短） `R-rust-gb178a7`
- [ ] 写回滚/失败路径测试时必须为每个副作用通道（表行、通知、缓存、外部调用）各写一条断言，禁止只断言主存储状态就认为'无副作用'已覆盖。（事务回滚的副作用测试只查了数据库行，漏掉了通知通道） `R-rust-g73ad6b`
- [ ] 写子进程/退出码测试时必须断言精确的 status.code() 和错误标记，禁止只用 !status.success() 这类弱断言；写文件锁时必须与配对方共享同一显式契约（谁加什么锁、何时释放），并在返回前显式 drop 句柄，禁止持锁做解析等与锁无关的工作。（测试断言弱于生产契约：宽松的成功检查掩盖了精确退出码/锁生命周期不一致） `R-rust-g07fc0e`

## concurrency, storage, ui
- [ ] When adding drop-shadow() to an image or SVG with transparent corners or a rounded silhouette, you must instead put box-shadow + matching border-radius on a sized wrapper element;禁止 relying on content alpha for shadow geometry. Also, if the…（详见 manifest.json）（drop-shadow on transparent-corner image clipped by Safari to its square box） `R-rust-gdc0223`
- [ ] 写任何 load-modify-save 的共享状态（文件、DB 行、单例）时，必须用一个覆盖完整 RMW 序列的互斥体把整个命令包起来，禁止只在命令内部各步骤间『 assumed 顺序执行』。暴露可延迟执行的操作给 UI 时必须传零参 thunk（() => Promise<T>），禁止直接传 Promise 实例；对 Option 参数写过滤谓词时必须显式覆盖 None 分支的业务语义（如跳过已撤销项），禁止用 is_none_or 把 None 当『全部匹配』。（读-改-写状态被并发异步命令无锁共享，交错执行导致更新丢失） `R-rust-g6f5fa6`
- [ ] 写'抑制/去重/防回环'逻辑时必须在触发副作用（写剪贴板、发消息、写文件）之前建立抑制状态（RAII 守卫或标志位），禁止先产生副作用再补登记抑制条件。写多个视图共用一个查询时，必须把视图间语义差异做成查询函数的显式过滤参数并在 count/list/分页同一条路径生效，禁止在前端用参数拼凑或复制过滤逻辑。（内部写剪贴板后注册抑制序号存在竞态窗口，且列表查询复用导致过滤条件缺失） `R-rust-g14a2d7`

## concurrency, testing
- [ ] 写测试中对异步任务/join/超时等待函数的调用时，必须链上 .expect()/.unwrap() 或显式 assert 其 Result；禁止丢弃任何 #[must_use] 的返回值让测试在'等待失败'状态下继续跑。（测试中吞掉 wait/join 的 Result 导致断言形同虚设） `R-rust-g59e76d`
- [ ] 写涉及进程/PTY/信号/终端交互的代码和测试时，必须把 ErrorKind::Interrupted (EINTR) 当作可恢复错误显式重试；禁止把任何 Err 一律当作致命失败直接 panic 或传播。等待异步结果时禁止用固定 sleep 或对执行时序做精确假设，要用带超时的轮询。（PTY/终端读取把 EINTR 当致命错误，导致测试在负载下偶发失败） `R-rust-g7f683a`
- [ ] 写测试中任何阻塞等待（recv/join/条件轮询）时必须用带超时的变体（recv_timeout、while+deadline），禁止裸recv()或无上界轮询；写事件驱动的观察窗口测试时必须用自截止的测试桩输入源，禁止依赖后台线程在固定sleep后发按键来结束测试。（测试里的无限等待recv()和忙轮询导致CI挂死） `R-rust-g4f8cf1`
- [ ] 写 Promise 缓存/注册表时必须在所有终态（用 .finally 或等价方式）执行清理，禁止把清理逻辑只挂在 .then 成功回调上；新增 catch 修复时必须先搜索该资源是否有其他注册/清理路径，禁止只补单一调用点。（Promise 缓存注册表只在成功路径清理，reject 时泄漏导致无限等待/循环） `R-univ-g8c462a`
- [ ] 写依赖超时/间隔等时序参数的逻辑时，必须把这些参数放进可注入的 Config 并给生产默认值，禁止在热路径直接引用 const 常量；写这类逻辑的测试时，必须把时序缩到毫秒级由测试自己控制，禁止用『略大于生产常量的外层 timeout』来等待生产阈值到期。（重连测试硬编码生产超时常量，测试只验证了生产阈值恰好先到期） `R-rust-g451e5d`
- [ ] 写带策略/置信语义的回调数据时，必须把语义作为字段编码进数据结构本身，禁止用布尔参数在调用点硬编码分支；写遍历复合类型字段的分析代码时，必须在每个投影步骤检查字段可见性（field.vis.is_accessible_from），禁止对 all_fields() 结果假设全部可访问。（静态分析建模抽象泄漏：递归分析靠布尔 hack 区分调用方，字段敏感分析枚举私有字段导致越界污染） `R-rust-g891029`
- [ ] 写竞态/非确定性测试时必须枚举所有合法结局并断言实际结果命中其中之一（matches! 集合），禁止只断言计数、互斥等宽松不变量。（并发/竞态测试用宽松不变量断言，掩盖多种合法结局之间的语义差异） `R-rust-g01b595`
- [ ] 写测试/CI 超时必须按『最慢合法环境（共享 runner + 全量并行）』取值，禁止用本地开发机的速度定超时或把紧超时当正确性断言；写需要特殊 feature 的测试二进制必须在 CI 预构建后经环境变量注入，禁止在测试运行时现场调用 cargo build。（CI-only timeout values tuned for local dev flake under shared/load CI runners） `R-rust-g7df258`
- [ ] 配置测试并行度时必须先盘点所有会同时压到同一共享资源（数据库/容器/runner）的泳道，按总预算反推每条泳道上限；禁止为每个服务孤立地设 max-threads。（并行测试分组的资源容量按孤立服务估算，忽略共享基础设施的叠加负载） `R-rust-gd50cb3`
- [ ] 写周期性检测/巡检循环时必须让每轮从上一轮结束时刻起算间隔（sleep after run），禁止用对齐固定网格的 interval/ticker + missed-tick 行为去推断'缺席持续时长'；任何'状态持续 N 秒才告警'的逻辑，其宽限期计时必须锚定在实际观测间隔上。（定时循环用 Interval 固定拍点 + MissedTickBehavior::Skip，停顿后立即补跑会吞掉后续节点的宽限期） `R-rust-g2e47f7`
- [ ] 写依赖真实时间/重试循环的测试时必须只断言最终结果或次数范围，禁止对时间预算边界上的精确迭代次数做 assert_eq；为超时参数留出余量，禁止让断言恰好落在边界值上。（测试不要对时间敏感的重试过程断言精确迭代次数） `R-rust-g82f2cd`
- [ ] 写异步测试/异步代码时必须用 async 感知的 sleep 和 channel（tokio::time::sleep、async_channel 等），禁止 std::thread::sleep 和 std::sync::mpsc；测试里等待某个异步效果时必须轮询条件直到成立（带重试上限和明确 panic），禁止睡固定时长后直接断言。（异步代码用固定 sleep 和阻塞 mpsc 做“等一等再断言”，导致测试时序脆弱） `R-rust-gd23983`
- [ ] 写测试时必须把昂贵 setup 与被计时的活动分开：凡 fixture 构造参与时间敏感断言，必须改为延迟工厂闭包，禁止在计时起点前构造。写超时辅助线程时必须保证失败路径先完成 shutdown/cleanup 信号再 panic 或返回错误，禁止让 unwrap 失败短路掉清理代码。（测试夹具在计时起点之前做昂贵 setup，且 panic 抢在 shutdown 信号前导致监控线程悬挂） `R-rust-g935198`
- [ ] 写'创建后修改属性（权限/内容）'这类多步文件操作时，必须保证中间态对并发子进程不可见（原子写入、临时文件+rename、或单进程内一步完成），禁止假设两步之间没有并发观察者；任何需要跨异常/取消存活的外部资源（进程退出码、输出流），禁止用会被自动取消的 withAsync 包裹等待操作。（Write-then-chmod 创建可执行文件在并行环境下因 fd 泄漏进子进程而竞态） `R-univ-gb4d6f6`
- [ ] 写测试断言跨进程/跨线程共享资源的终态时，必须在断言前轮询等待状态收敛并设置 deadline 超时；禁止在 drop/close/stop 之后同步断言全局状态。（异步清理后立刻断言：测试未等待共享资源真正释放） `R-rust-g8de33e`
- [ ] 写被 #[cfg]/feature 门控的内部函数时，必须让函数自身的 cfg 条件等于其所有调用方 cfg 条件的并集（any(...)）；禁止只按单一配置想当然地省略门控，导致其他配置下出现 dead_code。（跨平台条件编译的 pub(crate) 函数在非目标 arch 上触发 dead_code 警告） `R-rust-g9a0e4c`

## concurrency, ui
- [ ] 写任何基于软删除数据结构的遍历/计数/索引计算时，必须显式处理 isDeleted（或等价的软删除标记），禁止把墓碑元素当作有效数据参与位置计算或排序比较。（插入索引计算忽略 isDeleted 软删除元素） `R-univ-g8c343c`
- [ ] 写 memory_mut/lock闭包 等持锁 API 时，必须先在闭包外求值所有会再次触碰同一把锁的调用，闭包内只做纯写入；禁止在持锁回调里调用任何经过同一 context/ui 的读取函数。（UI 立即模式框架：在获取锁的闭包内部再次读同一把锁导致自死锁） `R-rust-g29d1a3`
- [ ] 写异步轮询/状态机时，必须区分『否定证据』与『不确定读』：只有正证据才能清除 pending 状态，错误/超时默认保持 pending。禁止把恢复入口等关键 UI 状态嵌在可选探测结果的分支内发布；修 bug 时必须先找共享同一根因的所有路径，而不是只 patch 报错的那一条。（Inconclusive async probes must not clear pending state or gate critical UI; first fix patched one call site and missed t） `R-rust-g4a0943`
- [ ] 写 debounce/throttle/setTimeout 等延迟回调时必须把句柄保存到实例字段并在 destroy/dispose 中逐一 cancel/clear；禁止在构造或 init 里用局部变量创建延迟回调、禁止 destroy 只取消其中一个而遗漏其余。（销毁时必须取消所有去抖回调，而非只取消其中一个） `R-univ-gd19ef0`
- [ ] 生成或通过管道与任何外部进程进行交互时，必须设置截止时间（非阻塞式管道 + 轮询 try_wait 循环），并在进程组上安装 kill-on-drop 清理机制；禁止使用无限制的 write_all/read_to_end/wait()，禁止在辅助进程调用成功返回之前发出成功 UI 反馈。（无界等待外部 CLI 助手（wl-copy/wl-paste）会永久挂起客户端） `R-rust-g4bf44b`
- [ ] 写'按外部数据源同步本地列表'的逻辑时，必须把'源中缺席'细分为 pending、采样失败、确认缺席三种情况并分别处理，禁止用单一的 filter 或无条件保留来一刀切；对组件发起的异步操作必须维护 pending 标记并在 onBeforeUnmount 释放，禁止假设组件在 IPC 返回前一定存活。（进程退出判定误用单一信号源：把一次 wake/刷新当成行清理，且前端把排名稳定性错误地扩展成僵尸行保留） `R-rust-g4a94ca`
- [ ] 写含提前 return 的状态处理分支时，必须把状态复位放在所有 return 之前（或用 defer/finally/统一出口）；禁止把清理逻辑放在 return 或异常路径之后。（提前 return 的分支里遗留了未清理的互斥状态，导致下次进入时状态机需要多走一轮） `R-univ-g03a139`
- [ ] 写 OS 原生事件/消息处理时，禁止在同步回调里直接调用框架层回调或触碰框架内部状态；必须通过 executor/队列将其派发到异步边界之后，与同类事件的处理时机保持一致。（在 Win32 同步消息处理中直接回调会撞上框架内部锁/借用，事件派发必须延迟到异步边界之后） `R-cpp-g5d3d85`
- [ ] 写全局事件处理器（失焦隐藏、popup 抢焦点、自动关闭）时必须先检查用户是否正在交互/窗口是否可见，禁止无条件执行副作用。异步操作后需要反映设备/远端状态时，必须轮询确认目标状态达成（带重试上限），禁止用固定 sleep 单次刷新来猜测结果。（异步操作期间不要让全局事件处理器关闭用户正在交互的窗口） `R-react-g9fa30e`
- [ ] 写'运行时可替换的资源句柄/计数器/ID'时，必须把'哪个是当前生效的'收敛到一个带版本标签的共享槽位并提供单一解析入口，禁止在某个后台任务里用本地变量重绑 Arc 克隆来私下切换生效对象。（共享状态指针被后台任务悄悄换掉后，其余读取方仍持有旧句柄） `R-rust-gcd5305`
- [ ] 写实时回调/热循环闭包时，禁止按值捕获会随后台状态更新的数据快照，必须捕获共享句柄并在每帧轮询比对后重建；任何「UI dispatch 更新数据」的设计必须先回答数据如何到达实时线程。（音频实时回调闭包捕获旧 buffer 副本，状态更新无法触达实时线程） `R-rust-g05fb6d`
- [ ] 写依赖异步加载数据的初始化/推荐逻辑时，必须在每次相关数据更新后重新应用（或在输入未就绪时显式跳过/禁用），禁止写成只在启动时调用一次的副作用。（异步初始化与一次性推荐逻辑的启动竞态：推荐计算在数据就绪前执行且永不重算） `R-univ-ge56dce`
- [ ] 写跨线程共享结构时，必须把线程亲和（main-thread-only）资源的强引用只放在拥有该线程生命周期的根对象里，其余共享点一律用 Weak + 在正确线程 upgrade；禁止把 !Send 语义的资源放进可被 Clone 或经 channel 发送的强引用字段，也禁止用 unsafe impl Send 绕过编译器来'解决'它。（非主线程持有 GUI 事件循环强引用导致跨线程 drop 崩溃） `R-rust-gd988d9`
- [ ] 写 exclusive/debounce/取消旧任务的异步任务时，必须在每次写共享状态之前显式检查自己是否已被取消或是否仍是最新请求；禁止依赖框架的取消机制自动防止结果交错写入。（排他 worker 取消旧任务后，新任务写共享状态前未检查自身是否已被取消） `R-univ-g4ebd4f`
- [ ] 在协作式取消/中断的循环里写副作用代码时，必须把取消（cancel/abort/关闭信号）检查放在循环体最前面、任何副作用之前；禁止把取消检查放在循环末尾或函数末尾当作兜底。（取消检查放在循环末尾导致已取消的 worker 仍产生重复/无效条目） `R-univ-gef13fa`
- [ ] 写会在回调/消息泵内执行的同步代码时，必须用 try_borrow_mut/try_lock 等非阻塞获取并把失败当正常路径降级处理；禁止在持守卫期间调用可能重入的 API，禁止对 Mutex 用 .expect()/.unwrap() 把毒化变成永久 panic。（在可重入回调里用 borrow_mut()/lock().expect() 持锁，重入即 panic 或污染） `R-rust-gb3ba53`
- [ ] 写持有 RefCell/Mutex 状态的代码时，必须在任何可能泵消息或回调进本线程的外部调用（COM 跨 apartment 调用、原生窗口 API、JS 回调）之前释放借用，用快照/take-transfer 模式，禁止让 borrow guard 活过这类调用；所有运行期借用一律用 try_borrow 使失败降级而非 panic。（在跨 COM 调用期间持有 RefCell 借用，被消息泵重入后 panic） `R-rust-g71ad31`

## config
- [ ] 写 Dockerfile 时必须把 healthcheck/entrypoint/调试脚本实际调用的每个二进制（curl、wget 等）显式装入镜像，禁止假设基础镜像自带。写 YAML 配置时必须删除不再使用的键，禁止留下空键（如 environment: 后无条目）。（容器健康检查依赖 curl 但镜像未安装；docker-compose 残留空 environment 键） `R-univ-gaad993`
- [ ] 写 shell 解析 KEY=VALUE 文件时必须把分隔符后所有内容当作值（IFS='=' read -r key value），禁止用 cut -f 取固定字段；必须处理或显式声明不支持引号包裹的值。（用 grep+cut 解析 .env 时值中的 '=' 被截断、且忽略引号与上下文） `R-univ-g7dd01e`
- [ ] 写合并'框架字段 + 用户可扩展字段'的配置结构时，必须避免 #[serde(flatten)] 直接承载需要良好报错的自定义类型，改用对同一 provider 的多次根级 extract；使用 flatten 时必须显式验证两类错误路径：值级错误是否保留键路径、未知键是否仍被捕获。（serde flatten 经 Content 缓冲重放反序列化，导致外层 deserializer（figment）附加的键路径等错误元数据全部丢失） `R-rust-g24380b`
- [ ] 写配置文件反序列化结构体时必须加 #[serde(deny_unknown_fields)]（或等效的严格模式/unknown 字段校验），禁止让未知键静默落入默认值；需要用户自定义扩展时只允许在根级别用 flatten 收集。（配置结构体缺少 deny_unknown_fields，拼写错误的键被静默忽略） `R-rust-gc01e53`
- [ ] 写作用外部身份/环境的资源解析逻辑时，必须把'解析结果含糊'当作错误处理，禁止静默回退到当前登录身份或取列表第一项继续执行。（Ambiguous project scope silently falls back to current CLI identity instead of failing） `R-univ-g235929`
- [ ] 写 Ansible `assert.that`/`when` 条件时必须用 `is <test>` 形式的布尔测试，禁止把返回非布尔值的 filter（管道形式）当作谓词；凡校验类断言先确认表达式求值结果一定是 true/false。（Ansible assert 条件误用返回字符串的测试 filter，导致 assert 永远以字符串真值求值） `R-univ-g3f0224`
- [ ] 写第三方/云 API 集成时必须在调用前显式校验响应形状、非空与分页完整性，并优先按 ID 取单个资源而非遍历列表取 first；禁止对端点 URL、参数名或 legacy hostname 做未验证的静态假设，vendored 依赖副本必须与依赖清单版本对齐。（云供应商 API 集成依赖退役端点和过时参数，部署前缺少结果校验） `R-univ-gc36077`
- [ ] 写配置字段校验时必须用 `is not None`（或显式 sentinel）区分'未提供'与'提供了非法值'，禁止用真值判断 `if x:` 让空字符串/空集合静默走'未配置'分支；非法输入必须显式报错而不是静默降级到默认行为。（用 if var: 做'存在性'判断，把空字符串误当'未设置'） `R-univ-gb9362d`
- [ ] 写'剥掉字符串末尾定界符'的解析代码时，必须用 strip_suffix（或单次剥离），禁止用 trim_end_matches 等重复剥离 API——除非你明确想清掉所有尾随字符。凡是解析'外层语法包裹内层内容'的字符串，必须有一条内容本身以定界符结尾的测试用例。（用 trim_end_matches 剥离定界符会吃掉属于内容的同名字符） `R-rust-g19d904`
- [ ] 实现有外部规范（semver、RFC、协议）的解析逻辑时，写分支条件前必须从规范文档抄出每个输入类别的期望输出，并把规范中的极端值（全零、空、占位符）逐条写成测试；禁止把不认识的输入静默落入宽松 fallback 分支。（实现第三方规范时用 fallback 分支代替查规范：caret 范围的 0.0.0 特例被静默错误展开） `R-rust-g034305`
- [ ] 写'从模板列表派生另一环境配置'的代码时，必须先逐字段判断哪些字段是环境相关的并显式映射，禁止假设'除 X 外全部一致'直接展开；测试禁止把错误假设写成断言（测试要验证业务规则，不是验证实现现状）。（镜像派生配置列表时逐字段复制改动，遗漏特定条目需要的字段差异） `R-univ-gddcf4f`
- [ ] 写示例/模板配置时，所有跨文件引用的名字（模型、服务、卷、网络）必须在仓库内有对应定义，提交前必须做一次引用可解析性检查；禁止只改定义方而不管引用方的命名漂移。（示例 Compose 文件引用了部署模型中不存在的资源，导致用户开箱即失败） `R-univ-gd4d603`
- [ ] 写针对同一实体属性的多分支判断时，必须把谓词提取为单一具名函数并让所有分支复用，禁止在各分支内联 `.any(...)` 重复实现；当数据源可能部分缺失时，必须显式区分"确认否"与"无法确认"两种语义，禁止把不可见默认当作否。（多个函数对同一概念（optional）各自实现谓词，未知名称被当作非 optional 处理） `R-rust-g5b4ce1`
- [ ] 写 CDN/外部资源清单时必须把同一依赖的版本号抽成单一变量或由 helper 统一生成 URL，禁止在多条 URL 里重复硬编码版本字符串。（CDN 外部依赖升级时 js 与 css 版本号脱节） `R-univ-g108fda`
- [ ] 写站点/域配置时必须先搜索已有相似条目并优先用通配符归并，禁止为同一品牌的多个域名复制粘贴独立块；删除重复配置块前必须逐条确认其中的差异规则已迁移或明确废弃。（同域多站点配置逐个枚举而不使用通配符，导致配置重复漂移） `R-univ-gfdc59c`
- [ ] 写与外部工具链交互的代码时，必须通过该工具的官方接口（如 cargo metadata）获取路径和配置，禁止手工拼接工具的私有目录布局或写死路径假设；比较外部工具生成的标识符（包名/目录名）时必须先归一化 '-'/'_' 等命名变体，并对'删除/读取失败'这类静默操作加断言或守卫测试。（硬编码工具链内部目录布局：依赖 target/.fingerprint 等私有路径且不跟随工具链配置） `R-rust-g98a00e`
- [ ] 写平台相关代码时必须为每个目标平台提供实现分支，禁止用 #[cfg] 排除函数让某平台编译通过但功能缺失；替换上游依赖时禁止直接改成个人 fork 的 git URL，必须用 [patch] 并注释原因。（用 git fork 替换上游依赖并用 cfg 门禁绕过平台编译错误） `R-rust-g915283`
- [ ] 写文档/示例中的正则时必须按目标运行引擎（如 JS `new RegExp`）验证语法，禁止照搬 PCRE/其他方言的写法（如 `(?i)`）；写批量数组校验时必须在错误信息里包含元素下标，禁止只报内容不报位置。（文档示例中使用了 JS RegExp 不支持的 PCRE 正则语法，且校验错误缺少下标定位） `R-univ-g4f13ff`
- [ ] 写自启动/开机项/系统服务这类落盘到系统存储的开关时，必须显式固定写入目标（用户级 vs 系统级），禁止依赖第三方库会随进程权限或环境变化的默认行为；且必须在启动时用应用内持久化状态对账并清理系统侧全部可能位置的残留条目，enable/disable 必须幂等并把『目标不存在』当成功。（自启动写入目标随进程提权漂移（HKLM/HKCU 双条目并存），且应用内设置与系统侧状态无启动对账） `R-rust-gba58df`
- [ ] 写 serde Deserializer 时必须显式实现 deserialize_option（或证明 deserialize_any 正确处理 it），禁止把 option/identifier 等有特殊语义的方法塞进 forward_to_deserialize_any! 批量转发列表而不加测试；每新增一个受支持的 serde 类型必须配一个反序列化守卫测试。（自定义 Deserializer 转发宏里遗留 option，导致 Option<T> 被静默错误处理） `R-rust-g44df54`
- [ ] 写环境探测/路径定位脚本时必须向工具查询其自身标准位置（如 brew --prefix、command -v），禁止把某一架构或发行版的默认安装路径硬编码为平台判断依据；当一个守卫依赖探测结果时禁止让探测失败静默通过。（硬编码平台特有路径导致跨架构环境检测失效） `R-univ-g000e95`
- [ ] 写 .gitignore/.dockerignore 等逐行解析的配置文件时，注释必须独占一行，禁止在模式行尾追加 '#' 注释；生成含否定规则（!pattern）后必须用 `git check-ignore` 验证目标文件确实未被忽略。（.gitignore 内联注释使否定规则失效，.env.example 仍被忽略） `R-univ-gfc7158`
- [ ] 新增公开配置字段/开关时，必须让它接入单一决策点并在同一次改动里写“开启该选项→断言可观察效果”的正向测试；禁止只加字段、文档和默认路径测试就收工。（配置字段/过滤器声明了却从未接线：include_payload 永远是静默 no-op） `R-rust-gb10af8`
- [ ] 写路由别名/重定向映射时必须从真实存在的文件路径清单生成或校验，禁止手写键值后不做 parity 断言；当目标系统对未命中路由有静默回退时，禁止依赖『反正能渲染』而不验证最终命中的页面。（Docsify 路由别名与实际页面路径不一致导致静默回退到 README） `R-univ-g61f9e2`
- [ ] 写规则引擎/自动化编排的条件时必须先确认该 condition 失败是中止整个流程还是仅当前分支；禁止把全局前置守卫放进 choose/子分支的 sequence 里并指望它取消全局。（Home Assistant choose 分支内的条件失败只中止该分支，不中止整个自动化） `R-univ-g82ddef`
- [ ] 写跨脚本/跨模板/跨进程调用传递 dict 或 list 时，必须在发送方显式 to_json（或等价序列化），禁止假设模板引擎会保留对象类型；接收方应对 object 类型参数做 is mapping 守卫并 from_json 归一化。（跨脚本边界传递结构化数据时未序列化为 JSON，接收方拿到的是不可解析的对象字符串） `R-univ-gb1d71b`
- [ ] Writing Home Assistant automations (or any event-driven rule engine): veto/safety conditions must go in top-level `conditions`/predicates, never inside branch constructs whose failure only skips that branch. Prohibit treating `choose`/`if`…（详见 manifest.json）（Home Assistant automation guard inside `choose` sequence only kills the branch, not the run） `R-univ-g05aeb5`
- [ ] 写会被模板引擎/Jinja/字符串化管线二次处理的配置值时，必须警惕 0、false、空串被当 falsy 丢弃；禁止在目标值恰为边界值时直接写 0，改用语义等价的非零值并注释原因。（Hue 0 被 Home Assistant 渲染时丢弃：向模板引擎传值时避开 falsy/零值边界） `R-univ-gf6c157`
- [ ] 修改函数/构建入口的参数列表或 inputs 声明时，必须全局搜索函数体内对被删符号的所有引用并同步更新；禁止只改声明不 grep 引用，且改动后必须执行一次入口级求值命令（如 nix flake check）再提交。（Nix flake outputs 引用了被删掉的 input/lib，改动 flake 后未验证 flake 可求值） `R-univ-g89e2fd`
- [ ] 写"禁用某功能"的配置映射时必须验证空对象在目标引擎里的语义（通常是应用默认值而非禁用），禁止用 `{}` 表达 false；目标 API 无原生关闭开关时必须用"条件永假 + 显式关闭内置默认项"的组合，并配一个断言产物行为的守卫测试。（禁用型配置返回空对象 ≠ 关闭功能：splitChunks:false 被 {} 静默覆盖为默认行为） `R-univ-ga213b4`
- [ ] 写领域数据/协议常量（状态名、枚举值、配置键）时必须以官方文档为准；禁止凭记忆用'更现代/已废弃'的叙事替换现有取值，不确定就保留原值并显式标注 TODO 待核实。（AI 用'听起来合理'的领域知识覆盖正确数据，未经来源验证（slab 状态应为 top_slot_bit）） `R-univ-g4dbfc6`
- [ ] 添加非脚本数据/配置/资源文件时，必须明确将其权限设置为 0644；禁止让执行权限由工具默认值或复制现有的模式来决定。（仓库模式权限错误地使用了 0755 而非 0644） `R-univ-g0d00d2`
- [ ] 写序列化/导出配置的代码时，必须从 schema 或类型定义生成字段清单，或用守卫测试验证覆盖完整性；禁止手工枚举字段清单后再无同步机制。（手动镜像字段清单与源 schema 脱节，dump 输出缺字段且残留硬编码默认值） `R-univ-g04e298`
- [ ] 写 PromQL/监控查询时必须从 exporter 注册代码（namespace 前缀）和 prometheus.yml（job、relabel 产生的 label）核对指标名与标签后再落笔，禁止凭记忆或猜测手写 metric 名与 label。（Grafana 面板引用不存在的指标名与标签：跨配置契约凭记忆手写） `R-univ-g074716`
- [ ] 写解析外部工具/上游服务输出的代码时，必须用带版本的强类型 schema（或显式多格式兼容），禁止用 get()/as_str() 逐层下钻假设对方 JSON 形状；必须把"schema 不匹配"和"数据为空"区分为不同错误，禁止合并成一个 "No colors found" 类消息。（外部工具 JSON schema 升级后按旧结构解析，错误路径字段缺失被当空结果） `R-rust-ga0abb2`
- [ ] 写『至少填了一个配置项』这类校验时，必须用集合/数组驱动的迭代判断，禁止把变量名逐个硬编码拼进长条件表达式；新增功能变量时必须 grep 该变量的所有校验点，确认无散落副本。（新增通知渠道变量未同步加入『未填任何密钥』校验的白名单拼接列表） `R-univ-gc4ee42`
- [ ] 写依赖外部命令（包管理器、系统工具）的脚本时，必须先用 command -v 探测并分支处理，禁止把单一工具当作环境不变量，也禁止用 2>/dev/null 吞掉整条命令的错误——只抑制预期的 stderr 噪音。（脚本硬编码单一包管理器，OpenWrt 切换 apk 后版本探测静默失效） `R-univ-g8b4f66`
- [ ] 写按版本/平台切分的依赖条件（environment markers、条件依赖）时，必须让相邻分支边界互补（一侧 <X、另一侧 >=X），禁止使用排他不等号（> 与 <）切分同一区间；写完必须对每个边界值逐一验证条件覆盖。（依赖约束按 Python 版本切分时条件区间出现缝隙/重叠） `R-univ-g9ec971`
- [ ] 写多来源配置加载（文件 + 环境变量 + 默认值）时必须收敛为一个唯一函数供所有调用方使用，禁止在第二个模块里重新拼装 builder；新增配置消费点时必须复用现有装载入口而不是复制其实现。（配置加载逻辑多处复制，某个副本漏掉 environment source，导致 MDT_ 环境变量对部分配置项失效） `R-rust-gc7994d`
- [ ] 编辑 .env.example 等示例配置时，必须把变量与其所属的分组注释视为一个整体移动，禁止只搬键值行而让注释留在原处或重复。（示例环境文件重排后丢失变量分组注释，结构漂移） `R-univ-g8d7f35`
- [ ] 写数据同步/升级脚本时必须把目标文件中的本地生成字段（UUID、内部 ID、时间戳）列为保留字段并在合并时显式回填，禁止用新数据整体重写旧文件。（更新数据文件时整体重写丢失不可再生成的稳定标识符（UUID）） `R-univ-g6197a5`
- [ ] 写 JSON/YAML 数据契约文件时，标识符、枚举 ID、版本号等字段必须加引号写成字符串，禁止因为它们"看起来是数字"就写裸数字字面量；生成此类文件时必须同时提供 schema 校验。（数值型枚举 ID 在 JSON 数据契约中必须用字符串而非数字字面量） `R-univ-g1d4a1a`
- [ ] 写任何 JSON/YAML/文本文件时必须以换行符（\n）结尾；禁止直接把序列化/生成的字符串不经格式化工具直接落盘。（JSON/文本文件缺少文件末尾换行符（no newline at EOF）） `R-univ-g933f4f`
- [ ] 写清单/元数据中的资源标识符时，必须使其与目录名或文件路径一致，或用 CI 脚本自动校验两者相等；禁止在多处独立硬编码同一标识符字符串而不加一致性守卫。（资源标识符必须与目录/文件名一致：命名与物理位置漂移无校验） `R-univ-g8fbe25`
- [ ] 写结构化数据文件（JSON/YAML）时必须用 JSON Schema 或等价守卫校验必填字段与格式（uuid/uri/date）；禁止依赖'JSON 能解析'作为正确性证明。（固定数据条目缺少必填 uuid 字段） `R-univ-g933455`
- [ ] 写带机器标识的元数据文件（namespace/id/slug 等）时，必须从其承载实体（目录名/包名）派生或与之一致，禁止从旧模板复制后留残值；复制元数据文件后必须逐字段核对标识类字段。（machinetag namespace 与目录名不一致导致标识符漂移） `R-univ-g7ebd45`
- [ ] 写 UUID 时必须用标准库生成（uuid4 默认，确定性场景才用 uuid5 并真实计算），禁止手写或拼凑 UUID 字符串常量；提交含 UUID 的数据文件前必须跑格式校验（解析成功且版本/变体位合法）。（手写 UUID 导致非法版本/变体位，必须用库生成并校验） `R-univ-g805012`
- [ ] 写输入合法性校验时，禁止把某个解析/查找函数的空返回当作唯一判据；必须枚举解析器覆盖不了的特殊合法值并显式豁免，且校验前先做规范化处理。（热键名称校验过于依赖 GetKeyName，导致 AltTab 等特殊键名被误判为非法） `R-univ-g29c864`
- [ ] 写文件监视回调时必须对 event.paths 逐个按文件名过滤，只要监听的是目录而非单个文件；禁止把目录级事件无条件当作目标文件变更处理。（文件监视器按目录监听后未按文件名过滤事件，兄弟文件变更误触发重载） `R-rust-gb7a4fe`
- [ ] 写安全/护栏类工具时，必须将“无法解析输入”视为运行时风险而非致命错误：降级到最小安全集继续工作，禁止因输入不可读而直接退出或静默停止保护。写共享配置/文件时，必须在每次写入前校验文件内容归属（是否为自己生成的格式），禁止仅凭路径匹配就覆盖或追加。（安全护栏遇到不可解析输入时全量拒绝，反而使保护静默失效） `R-univ-g951fb7`
- [ ] 写 option/defaults 合并时，凡调用方可能透传 `x: config?.x` 这类可能为 undefined 的字段，必须用 `??` 逐字段 fallback（或条件展开），禁止用 `{ ...DEFAULT, ...opts }` spread 合并来提供默认值。（JS spread `{ ...DEFAULT, ...opts }` 不跳过显式 undefined，默认值被覆盖） `R-univ-g7aa663`
- [ ] 写启动/编排脚本时必须把 liveness（端口连通）与 readiness（依赖就绪）分开探测，宣告成功前必须通过 readiness；禁止把『能 curl 通』当作服务可用的判据，禁止无条件清理未由本脚本启动的进程。（把进程『启动成功』当成『服务就绪』：liveness 被误用作 readiness 门禁） `R-univ-g748dc2`
- [ ] 写目录下同构的配置/清单文件时，必须以既有条目为模板复制派生并逐字段核对权威来源（品牌拼写、URL 规范、资源规格）；禁止凭记忆从零手写且不做 schema 校验。（配置文件新增条目未对齐既有 schema 与数据规范） `R-univ-g6f68a5`
- [ ] 新增配置选项时必须先建注册表或清单，让 getter/setter/布尔表/副作用判定全部从同一来源派生；禁止只在某一个 match 分支里加名字而其余分支靠'记得再补'。（新选项加入状态后未补齐 getter/apply/respawn 全链路，各分支静默缺一臂） `R-rust-gcff67d`
- [ ] 写安装脚本或搭建工作区时，必须把 git 克隆、node_modules、构建产物等需要完整落盘的目录放到云同步（iCloud/Dropbox/Drive）路径之外；禁止把 'module not found' 一律当作代码 bug 或 auth 问题来修——先核对依赖目录体积再定修复方向。（把需要完整落盘的工作目录（git 克隆 / node_modules / 运行时）放在 iCloud 等云同步路径下） `R-univ-g7a420f`
- [ ] 写配置/环境变量指导时必须先确认消费方从哪个作用域读取（启动环境 vs 子进程 env vs 配置文件），禁止用『子进程能打印出该值』作为配置生效的证据；验证配置必须观察消费方的实际行为。（配置经由错误通道注入，子进程可见但对目标组件静默失效） `R-univ-ga2ef14`
- [ ] 在 Dockerfile 里用 pip 安装可能含 C 扩展的包时，必须显式安装构建工具链并在同一 RUN 中清理；禁止假设基础镜像自带 gcc/python-dev，尤其升级基础镜像版本时必须逐条核对安装步骤的隐含依赖。（安装需要编译的 pip 包时缺少构建工具链） `R-univ-g78b6fc`
- [ ] 写'根据配置生成提示词/文案/模板'的代码时，必须把解析后的相关配置作为参数显式传入生成函数，并按配置分支产出文本；禁止在生成函数里内联依赖默认配置的措辞字面量。新增配置项时，必须同步搜索并更新所有引用该概念字面文本的路径。（Prompt/文本生成层硬编码默认假设，未随配置解析结果参数化） `R-rust-g71d01c`
- [ ] 写 file watcher 监听可能被编辑器/部署工具原子替换（rename）的文件时，必须 watch 其父目录并按 file_name 匹配事件路径，禁止直接 watch 文件路径或仅匹配单一 Modify 子类型；验证热重载必须模拟 rename 替换，禁止只用原地写入测试。（监听文件 inode 失效：编辑器原子替换配置文件后 file watcher 静默失联） `R-rust-gf23c53`
- [ ] 调用文件系统 watcher、挂载、路径解析等平台相关 API 时，必须先把路径显式转为绝对/规范形式，禁止依赖某一平台实现内部的路径归一化或用吞错误的方式绕过平台差异。（跨平台依赖的库实现差异：把 Linux 端验证过的输入假设直接用到其他平台） `R-rust-gee3435`
- [ ] 写事件/消息转发通道时必须先确认生产者能否承受背压：同步回调或无法重试的生产者禁止接小容量有界 channel；容量必须是显式论证过的数字而非默认值，且 send 的 Err 必须处理而不是 let _ 丢弃。（文件系统事件转发通道用有界 mpsc 且缓冲过小，事件风暴下静默丢弃） `R-rust-g386014`
- [ ] 写返回类型为无符号整数的函数时，禁止用 -1 作为错误码；失败信号必须通过 out 参数、bool 返回或有符号类型/专用错误通道表达，且不得用与合法结果冲突的 0 当哨兵。（错误码用 -1 污染无符号返回值，边界失败路径返回 0 冒充成功） `R-cpp-g4dc5b6`
- [ ] 写 memcmp 比较 C 字符串时必须先比较长度相等（或改用 strncmp/strcmp），禁止用 memcmp(buf, s, strlen(s)) 当作全等比较；复用定长 char[] 缓冲区前必须 memset 清零或补 NUL 终止；手写 memcpy 长度表达式时必须逐项核对边界，禁止靠心算。（C 字符串比较用 memcmp 仅比对前缀长度，残留旧数据导致假匹配） `R-cpp-gc72f11`
- [ ] 写带 out 参数/多提前 return 的函数时，必须在每条 return 路径前确认输出变量已被赋值；禁止把赋值放在分支外假设它覆盖所有路径。（赋值语句写在分支外导致变量未初始化/被覆盖即返回） `R-cpp-g887b35`
- [ ] 写跨构建系统的路径引用时，必须把路径作为变量从知道真实值的一侧显式传入，禁止在消费方脚本里硬编码上游工具的默认输出目录。（CMake 硬编码 Gradle build 目录路径，build 目录被外部重定向后找不到生成的头文件） `R-univ-g1b646b`
- [ ] 写包管理器专属配置时，必须先确认目标文件在该项目形态（monorepo/单包、工具版本）下确实会被读取并匹配 schema；禁止凭记忆把配置塞进'名字看起来像'的文件。（配置项放错文件：pnpm 专属配置被写进 pnpm-workspace.yaml 导致解析失败） `R-univ-g26255d`
- [ ] 写解析器时，凡对输入做剥离（前缀、后缀、空白）后必须检查剩余是否为空并显式返回 no-op，禁止把退化输入直接送进编译器。实现兼容某个参考实现的语法时，必须逐行核对参考实现的'无效/空输入是 no-op 还是报错'语义，禁止假设空模式无害。（Bare '!' gitignore line compiled to whitelist matching everything） `R-rust-g2cee2b`
- [ ] 写基于字符串枚举/标志位的分支逻辑时，必须每个枚举值有独立可断言的输出（查表或独立分支），禁止用 || 把语义不同的枚举值合并进同一分支；新增枚举值或能力字段时必须重新核对该分支对每个值的假设是否仍成立。（模式分支用字符串枚举合并处理了语义不同的回退路径） `R-univ-g14a37b`
- [ ] 写解析外部数据源的 enum 白名单时，必须以权威数据全集生成/校验名单，且未知值必须保留透传或显式告警；禁止用 valid.includes(x) ? x : default 这种静默 coerce 的兜底写法。（Parser whitelist coerces unknown enum values to a default instead of preserving them） `R-univ-g80f0fb`
- [ ] 写 PowerShell 操作可选配置字段（数组）时必须先用 if ($x) 或 ?? @() 收敛 null，再调用 [Array]::Reverse 等静态 .NET 方法；禁止假设 manifest/配置里的数组字段永远存在。（对可能为 null 的配置数组直接调用 [Array]::Reverse 导致安装崩溃） `R-univ-gd28017`
- [ ] 给可能被用户配置的变量赋默认值时，必须使用'仅在未设置/为空时赋值'的语义（??、setdefault、if (-not $x)），禁止用无条件赋值覆盖已有配置；修改一条代码路径时必须同时检查它与所有可组合特性的交叉情况。（默认值覆盖不应凌驾于用户显式配置之上） `R-univ-g6defa6`
- [ ] 写代理工具模块/插件的可合并配置段时，必须显式声明追加/合并语义（如 %APPEND%），禁止裸赋值覆盖宿主全局配置。（Surge 模块 MITM hostname 缺少 %APPEND% 导致覆盖用户已有 MITM 配置） `R-univ-gcdaa97`
- [ ] 写生成配置文件的模板/heredoc 时，凡是脚本已知的环境参数（路径、端口、用户）必须引用脚本变量，禁止内联从文档或别的项目复制来的字面值。（heredoc 生成 nginx 配置时硬编码环境相关路径，未用脚本已有变量） `R-univ-g9578fb`
- [ ] 写"启动后验证服务状态"的脚本时必须用带超时的重试轮询，禁止在 restart/reload 后立即做一次性存在性检查；写卸载/清理逻辑时必须覆盖目标系统派生的所有产物（enable 的 symlink、日志、缓存），禁止只 rm 手写过的主文件。（服务健康检查缺等待期、卸载残留 symlink 修正：脚本对异步系统状态做了同步假设，且资源清单不完整） `R-univ-g4a6e90`
- [ ] 写诊断/check/告警类提示文案时必须区分'哪些场景是安全的、哪些需要处理'并给出可直接执行的具体修复动作（含参数取值范围）；禁止只输出状态描述让读者自行判断是否需要处理。（面向运维者的提示文案必须给出可操作的判断分支，不能只陈述状态） `R-univ-gffdef9`
- [ ] 写引用外部仓库/包/模块的文档时必须给出可验证的 repo+path（URL 要能指向真实存在的文件），禁止只写本仓库相对路径或假设上游 monorepo 布局不变；上游改名/迁移时必须全仓搜索旧名字逐处更新，不能只改一处。（Router 文档引用已迁移到独立产品仓库的上游 skill 时，仍指向旧的聚合仓库路径） `R-univ-g10f4d5`
- [ ] 在编写跨多个文件出现的实体标识符（品牌名称、产品标签、组件 ID）时，必须先从单一的规范来源进行复制，或针对枚举/白名单进行验证；禁止在 JSON/表格/yml 中从记忆中重新键入显示名称。（产品展示名称未以规范的产品主名（canonical product name）为准） `R-univ-gdc8db5`
- [ ] 写依赖声明时必须先核对目标 crate 在锁定版本下真实存在的 feature/配置名，禁止凭记忆添加可选 feature。写环境引导脚本时必须覆盖所有声明支持的平台并给出显式的不支持分支，禁止只写单一包管理器的路径。（环境搭建文档和依赖声明只按单一平台/版本书写，导致新环境必然破坏） `R-rust-gf8750f`
- [ ] 写第三方 API 调用时必须把易变的资源标识符（model、engine、api-version）提取为集中配置项并支持环境变量覆盖，禁止把字面量直接内联在请求体里；对依赖外部生命周期的标识符，CI 中应加最小化的真实冒烟调用。（外部 API 模型/资源标识符硬编码，供应商淘汰后静默失效） `R-univ-gf16c3a`
- [ ] 实现已有外部格式的解析器时，必须逐条对照规范实现 token 语法（含可选分隔符如 `=`），禁止用单次 split/正则近似合法变体；遇到'权威实现可用'的格式，必须写 round-trip 测试与权威实现对拍。（手写解析器把可选分隔符当内容：将 '=' 留在解析结果里） `R-univ-gb36680`
- [ ] 实现 glob/通配符/模式匹配等有既定标准语义的功能时，必须以参考实现（glob(3)、shell）的行为为准逐条对齐（包括 * 与前导点、排序、逐段展开），禁止按'最常见用法'只实现特例路径。模式匹配失败必须区分'无匹配'与'路径不存在'，禁止静默返回空集掩盖实现缺陷。（手写 glob 只展开最后一段组件，且让 * 匹配点文件，偏离 glob(3) 语义） `R-rust-g00d95c`
- [ ] 写任何已有规范的配置/DSL 解析器时，必须先查参考实现的词法规则（引号、转义、注释），禁止用 split_whitespace/split(' ') 代替真正的 tokenizer；解析失败的行必须显式跳过或告警，禁止静默吞掉后表现为数据丢失。（解析已有 DSL/配置文件时不能假设'按空白切分'，必须实现其原生引号与反斜杠转义规则） `R-rust-g00dbfe`
- [ ] 写 YAML/配置文件时，所有含冒号、#、括号或看起来像 URL/ARN 的标量值必须加引号；禁止凭视觉判断裸标量'应该能解析'。（YAML 标量值含特殊字符未加引号导致解析歧义） `R-univ-g79887a`
- [ ] 写跨平台/ABI 边界的序列化代码时，必须先按目标格式的键唯一性规则归一化输入（Windows 环境键 ASCII 大小写不敏感，取 last-wins），禁止把宿主语言容器直接编码透传；跨语言传有序数据时禁止用无序容器（HashMap/dict 视图）中转。（构造平台 ABI 数据（如 Windows 环境块）前必须先归一化重复键） `R-python-g0954d5`
- [ ] 写 file watcher / 事件订阅时，凡是依赖外部可变状态（symlink 目标、env、配置路径）派生出的路径或句柄，必须把解析放进可重启的流内，禁止在初始化时解析一次后固化引用。（symlink-resolved-once-stale-watch） `R-univ-gcfbec1`
- [ ] 修改或 vendored 第三方依赖时，必须同步把 package.json 中的声明改为指向实际使用的来源（file:/patch/精确版本）；禁止让 semver 范围静默解析到未经修改的 registry 版本。（npm 依赖声明与 vendored 补丁版本不一致） `R-univ-g18e940`
- [ ] 修复配置类 bug 时必须先列出该配置项从默认值到校验的完整路径并逐层检查，禁止只改报错指向的一处；每个 bug 修复 commit 必须附带能复现原 issue 的回归测试，否则不得合入。（配置项修复只改了表面默认值，未覆盖校验与文档一致性，导致二次修复） `R-univ-gf7877f`
- [ ] 写领域查询（'哪条配置适用于这个实体'）时必须抽成单一具名函数并在所有调用点复用，禁止在调用点内联 `iter().find`/`.any` 并手写匹配谓词或优先级。凡是同一条匹配规则已出现第二次拷贝，必须先收口再继续加功能。（同一配置语义存在多份手写查找实现，新增匹配维度时部分路径被漏改） `R-rust-g2fc756`
- [ ] 写调用外部 CLI 的代码时，凡影响共享产物的行为必须显式传参固定下来，禁止依赖该工具的默认配置；需要兼容旧版本时，先尝试显式参数、失败再回退到裸调用。（依赖机器级默认值（git init 默认分支）导致团队行为不确定） `R-univ-g99ac87`
- [ ] 写解析用户配置的代码时，同一配置概念的所有读取/匹配点必须复用同一个 parse 与 match 函数，禁止在旁路用 `x.lower() in y` 之类的手写匹配复制逻辑；当两个列表的元素类型注解不一致（List[str] vs List[Dict]）时必须先怀疑是逻辑漂移。（同一配置字段在多个消费点用不同解析/匹配逻辑，导致文档承诺的语法只在一处生效） `R-univ-g42c808`
- [ ] 写类型查表/映射时必须让类型本身提供规范化的标识（如 nested id 方法），禁止在手写调用点拼字符串字面量当键。写代码生成器时必须把生成的符号名收敛为单一映射表并在文件级一次性输出，禁止把符号名硬编码在多个分支、靠可变 flag 决定输出位置。（硬编码字符串键匹配嵌套泛型类型，且生成器发出的符号名是隐式契约） `R-rust-g47d00b`
- [ ] 写按枚举/变体分发的配置表（URL、端点、路径）时，必须用具名常量或单一配置源，禁止在 match/switch 分支内联字符串字面量；新增变体时必须逐条核对每个分支的值与该变体对应，不得只复制分支结构。（Framework-specific URLs hardcoded per-match instead of centralized constants） `R-rust-gf0eede`
- [ ] 写 From/Into 等转换实现时必须逐字段从源实体取值，禁止用枚举 Default、空串、0 之类硬编码值替代源字段；为转换写测试时必须覆盖源实体所有枚举变体，禁止只测默认值路径。（From<Installation> 转换硬编码枚举默认值，丢失实体携带的变体信息） `R-rust-gc6eca9`
- [ ] 写重复出现的 URL/配置串时必须定义一次再多处引用，禁止在每个输出点重复手写完整字面量或手工维护其编码变体；编码必须由工具函数从原文派生。（同一 URL/配置串在多处手工拼接，新增参数漏改部分副本导致订阅缺字段） `R-univ-g4255bb`
- [ ] 写含可选查询参数的 URL/配置模板时，必须先把每个可选片段按条件构造成独立变量再插入模板，禁止在模板字面量里直接展开可能为空的可选值；同一参数的编码/明文两种形态禁止手工复制，必须由同一来源派生。（可选 URL 查询参数无条件拼接，空值产生 pqv= 破坏节点链接） `R-univ-gec98c8`
- [ ] 写配置文件解析器时必须先查目标格式规范里键是否允许重复及重复的语义（覆盖/追加/报错），禁止无条件用 dic[key] = value 吞掉重复行；对允许重复的键必须显式声明并合并。（INI/键值解析用字典覆盖同键导致可重复键丢失） `R-univ-gbfbfdb`
- [ ] 写脚本引用外部文件时必须先做存在性/副作用检查（exist、defined、|| exit）再使用；禁止让 call/source/include 的失败被静默吞掉后继续执行；从现有文件复制新脚本时禁止照抄其中引用的文件名，必须核对目标文件真实路径。（批处理脚本引用拼错的文件名 envirment.bat，call 失败被静默吞掉） `R-univ-gc08d5c`
- [ ] 写日志/文件输出配置时必须使用框架提供的语义化目录 API（LogDir/AppData 等），禁止硬编码 "/xxx" 这类根相对绝对路径字面量。（日志目标使用绝对根路径 /logs，在 Windows 上写到错误位置） `R-rust-g89667a`
- [ ] 写代码或配置文件时必须只用 ASCII 直引号 " 和 '，禁止输出弯引号 “ ” ‘ ’；生成含引号的示例文档时必须在 CI 中对该文件做语法校验。（排版引号（“ ”）混入代码/配置文件导致属性解析失败） `R-univ-gbb5598`
- [ ] 写创建 venv/虚拟环境/工具链环境的脚本时，必须显式指定解释器版本并与包元数据（requires-python/engines）保持一致；禁止依赖宿主或平台的隐式默认版本。（运行时脚本里未固定 venv 解释器版本，依赖宿主默认 Python 导致环境降级） `R-univ-g6f1ca5`
- [ ] 写 is_xxx/状态查询函数时，禁止把空集合、空列表等退化输入短路返回'未生效/无风险'；必须区分'没有可检查的输入'和'真实状态未生效'，前者应回退读取 ground truth。前端显示状态时禁止用派生计数（active count > 0）作为生效条件的与项。（状态查询依赖输入集合非空的前置条件，空集合时误报'未生效'） `R-react-g856f42`
- [ ] 写针对 Option/可空/可选字段的比较校验时，必须先显式 match 解包并声明 None 的语义（不约束/报错/取默认），禁止直接用派生的 Ord/PartialOrd 或 unwrap_or 默认值把"缺失"静默编码成一个具体数值。若字段在匹配/执行路径按"缺失即通配"处理，校验路径必须保持同一语义。（Option 派生的 Ord 直接比较会把 None 当成极值） `R-rust-g615f82`
- [ ] 写语法树 token/节点的语义比较时必须用去除 trivia 的文本（如 text_trimmed()），禁止直接用 text() 与字面量比较后再决定行为。（CST token 比较用 text() 而非 text_trimmed()，trivia 导致值判断错误） `R-rust-g31fe1e`
- [ ] 写自定义 Deserialize 的字符串别名映射时，必须让广告名（schema/文档）与接受名来自同一数据源，或加一条穷举守卫测试遍历所有广告名；禁止手写 match 分支后不做全名清单比对。（Schema 广告的枚举别名未同步进手写 Deserialize 的 match 分支） `R-rust-gb562b0`
- [ ] 写跨层查找用的字符串键（YAML/JSON key、dict key、配置名）时，必须与消费方使用同一常量或经 schema/白名单校验；禁止手打完整名称而不做存在性验证。（配置键名拼写错误导致冲突检测静默失效） `R-univ-g42d717`
- [ ] 写 toJson()/fromJson() 或任何字段级映射时，必须把序列化调用放在全部字段赋值之后，并让每个持久化字段的读写收敛到同一个转换函数；禁止在多个调用点手写逐字段拷贝（新增字段时编译器无法帮你补齐遗漏的那份）。（序列化/反序列化不对称：balancer strategy 字段在保存与加载路径中被各自手写、互相遗漏） `R-cpp-g52e5a3`
- [ ] 写 endswith/startswith 类判断时必须显式校验源字符串长度不小于（且大于）匹配串，禁止用 ${var:0-N} 等固定偏移切片后直接 == 比较来代替 endswith。（用固定偏移量做后缀匹配未校验字符串长度，短字符串被误判） `R-univ-g144007`

## config, gateway
- [ ] 写'从多个候选地址/端点中选一个'的逻辑时，必须基于可达性或环境语义做显式选择，禁止用 .next()/[0]/first() 依赖集合迭代顺序。凡依赖本机网络状态的选择，必须把环境信息作为参数注入而非在核心函数里直接读取，否则无法离线测试。（从多个候选地址中取第一个时忽略环境路由语义，导致选中不可达的虚拟网卡地址） `R-rust-g7439ef`
- [ ] 写调用带 owner/team/org 作用域参数的 API 时，必须先区分标识符的类型/前缀（team_ vs usr_ 等）并按类型分支拼参数；禁止把单一 owner 字段无条件套进一种端点参数模板，禁止只做空值检查就复用面向团队的路径。（API 作用域参数默认按“团队拥有”假设传递，漏掉个人账号拥有的资源） `R-univ-g37fb34`
- [ ] 在根据名称从外部/供应商维护的目录中过滤条目时，必须编写一个断言所需不变量的正向白名单（例如 `contains("flash") || contains("pro")`），并且仅将黑名单作为第二道防线；禁止仅依赖 `!contains(...)` 排除列表，因为目录会增长。此外，始终包含一个对于极限/病态目录（未知的代码名称、所有非聊天变体）排序最高的 fixture 测试。（从外部目录筛选模型时使用黑名单（排除法）而不是白名单（允许法）） `R-rust-g27f628`
- [ ] 修复'某输入值校验缺失'类 bug 时，必须先枚举该字段的全部摄入路径（API、CLI、配置文件、env 覆盖、持久化状态回读）并逐条应用同一规范化；禁止只修 issue 报告的那一条路径。写读取 env var 或持久化 JSON 的代码时，必须将空白视为与空字符串同义的'未设置'。（只堵一个入口的空白输入校验：同构输入的其他摄入路径全部漏掉） `R-univ-gecbd42`
- [ ] 写任何 Display/序列化 impl 时，必须保证 parse(format(x)) 对所有变体成立（round-trip 不变量），并为每种输入形态（包括交叉形态如 IPv4-mapped IPv6）写守卫测试；禁止在渲染端做与解析器分发规则不一致的“美观”特判。（Display impl must satisfy parse(format(x)) == x round-trip for all variants） `R-rust-gc4c7e8`
- [ ] 写可选模块（由配置开关控制）的启动代码时，必须把'创建实例'和'调用其方法'放进同一个条件块，禁止在 if 守卫外引用守卫内才赋值的变量。（可选组件未启用时仍无条件调用其 start()，引用 undefined 实例导致启动崩溃） `R-univ-g4a9a78`
- [ ] 写按协议/scheme 分支的代码时，必须让所有分支消费同一份已解析的配置（单一事实来源），禁止在任何分支里重新引入独立的默认值或硬编码端口。（WSS/secure 通道未复用协议端口配置，secure scheme 走硬编码端口） `R-univ-gc5dd82`
- [ ] 写要返回给客户端/外部系统的绝对 URL 时，必须从请求的 Host 头、forwarded 头或用户显式配置的对外地址派生；禁止用本机 IP（ip.address()、net.Interface、os.hostname 等）拼接对外 URL。（对外生成的 URL 必须来自请求 Host 头或用户配置，而不是本机网卡 IP） `R-univ-gbacaea`
- [ ] 写任何与外部工具语义对齐的匹配/解析逻辑时，必须先以该工具的规范行为（trace、文档或实测）定义测试用例再写实现，禁止按'最常见的输入形态'简化数据表示——如果表示法无法承载规范允许的某个输入形态（如 `*` 在中间、多个候选），就说明表示法选错了。用前缀/strip 实现键匹配时，无通配符的键必须做全等比较，禁止裸 strip_prefix。（Reimplementing a well-specified matcher from a simplified mental model） `R-rust-g27c171`
- [ ] 写模式匹配/别名解析时必须在匹配替换完成之后再做路径拼接和规范化，禁止在解析/构造阶段按"目标是否可用"淘汰条目；凡是被淘汰的候选项仍参与优先级排序的，必须保留。（Eagerly normalising path-alias targets at parse time ate characters and dropped keys that still win matches） `R-rust-gca1dae`
- [ ] 写生成外部消费者（其他程序/上游核心/CLI）解析的配置或 payload 时，必须以对方的当前 schema 为事实来源，禁止只信任本仓库手写的类型定义；凡引入枚举限制的字段，生成前必须做白名单校验，禁止把超出枚举的值透传出去。（生成外部消费者配置时未按目标软件版本校验字段合法性，发出旧协议已不支持的 payload） `R-univ-g7fe194`
- [ ] 写内置默认目录/编目时必须用结构化数据（结构体或带类型的条目），禁止把多条记录塞进一个管道/逗号分隔的魔法字符串靠手工维护尾部位标志；新增提供者必须同步校验 enabled 标志与其结构字段一致。（内置默认目录中新增提供者时保留 enabled=0，导致默认目录与实际支持能力不一致） `R-rust-g5d2e44`
- [ ] 拼接任何用户可配置的 base_url 与 API 路径时，必须先确认并处理 base 是否已含版本路径段（如 /v1），禁止假设固定一种惯例直接 format!；凡产生 URL 的拼接必须有覆盖两种 base 形态的单测。（健康检查探测 URL 拼接假设 base 不含 /v1，导致已带版本路径的 v1 后端永远被判不健康） `R-rust-g359d4b`
- [ ] 写 URL/路径拼接时必须先对输入做规范化（剥离或统一 scheme），禁止对'可能已含前缀的字符串'无条件 format! 追加 scheme；配置解析边界处要测试带 scheme 与不带 scheme 两种输入。（URL 拼接时对已含协议前缀的字符串二次追加 scheme，生成 http://http:// 双前缀导致请求必败） `R-rust-ge9a0ce`
- [ ] 写第三方资源标识符（模型名、API 版本、region、事件名）的校验时必须用前缀/家族匹配或可配置清单，禁止硬编码封闭枚举；凡是依赖外部方演化的集合，必须给未知值留兜底分支或告警。（模型校验用硬编码白名单/精确匹配，新模型名无法通过） `R-univ-gdc949e`
- [ ] 写端口、URL、密钥等配置时必须定义为单一常量或从 process.env 读取，禁止把同一字面量复制到多个调用点或日志文案里。（端口常量多处硬编码，改一处漏一处（日志文案仍是旧端口）） `R-univ-g5503ca`
- [ ] 写跨服务/跨进程集成代码时必须把传输协议和 URL scheme 显式声明（完整 http(s):// URL、显式 transport 配置），禁止用字符串前缀启发式猜测协议或硬编码依赖方的旧契约；升级依赖版本时必须同步核对它的接口契约变更，不能只改版本号。（MCP 网关升级后沿用过时的传输协议与裸主机名 URL） `R-univ-g51494e`
- [ ] 写 docker-compose/kubernetes 网络配置时必须显式声明 ipam subnet（或至少确认默认池与目标环境无冲突），禁止依赖运行时的默认地址分配；凡是与部署环境状态耦合的隐式行为，必须显式固定。（Docker Compose bridge 网络未固定子网，依赖默认分配导致地址冲突） `R-univ-gf0c8f9`
- [ ] 写基于 errno/ErrorKind 的资源状态探测时必须用黑名单判定：只把『明确证明资源可用』的错误当空闲，其余一律视为占用/失败；禁止 `err == SpecificKind` 的白名单写法。判定逻辑要抽成可单测的纯函数，并把每个错误分支（含跨平台差异如 WSAEACCES）写成断言。（端口占用探测只白名单 AddrInUse，漏掉 Windows 的 PermissionDenied） `R-rust-g8b1328`
- [ ] 写前端内部 API/资源路由时必须经由统一的 base-path/mount-prefix 帮助函数派生路径，禁止在业务代码里直接写以 `/` 开头的绝对路径字面量；实现反向代理感知的后端时必须同时支持 x-forwarded-prefix 这类通用标准头并对插值进 HTML 的值做字符白名单校验。（硬编码根绝对路径（/preview/...）在反向代理路径挂载下逃逸 mount 前缀） `R-rust-gb9a6a4`
- [ ] 写反向代理配置时必须显式区分 API 路径与人类访问路径（handle 分流 + 兜底可读响应），禁止让裸域名/根路径直接透传到后端服务。写面向用户的文档、README、UI 示例时必须引用稳定域名或环境变量，禁止硬编码具体 IP 地址。（反向代理裸域名全量转发到 API，且示例硬编码 IP 而非稳定域名） `R-univ-g3cec74`
- [ ] 写涉及本机网络地址的逻辑时，必须枚举所有网卡候选并按业务规则过滤/打分（排除 VPN、虚拟化、CGNAT 接口）且提供用户手动选择；禁止把 local_ip() 等单一 API 的返回当作权威值直接使用。（本机 IP 探测信任 local_ip() 首个路由，VPN/虚拟网卡环境下静默拿到错误地址） `R-rust-ge2a22d`
- [ ] 写 systemd unit 时，凡服务启动阶段需要网络（DNS 解析、连接外部服务），必须用 Wants/After=network-online.target，禁止只写 network.target；同时禁止对启动失败即退出的服务省略 Restart=。（systemd 服务依赖 network.target 但启动时需要真实可用的网络） `R-univ-gac898b`
- [ ] 写 nginx/网关等声明式配置时，必须把 'nginx -t'（或等价的语法/启动自检）纳入改动流程和 CI；禁止把静态资源 root 直接加在反代主 location 上，禁止依赖肉眼检查拼写。（手工编辑 nginx 配置引入拼写错误（listen 80;d、/urs/icon）且未经语法校验） `R-univ-g8f8473`
- [ ] 写网络监听代码时必须先查同仓库/同部署单元内已占用的端口（集中注册表或 grep 既有 bind 代码），禁止为'新组件'随手硬编码一个默认端口；绑定地址能用 127.0.0.1 就禁止用 0.0.0.0。（新增监听服务时未检查与同机其他组件的端口占用冲突） `R-univ-g471992`
- [ ] 写需要监听 TCP/WS 端口的代码时，必须先检索同仓库/同机器内其他服务的端口占用并把端口登记到集中注册表；禁止凭感觉硬编码 8080/3000/8765 这类惯用端口，禁止绑定失败时静默吞掉 EADDRINUSE。（多服务同仓时硬编码端口，未检查与其他本地服务的端口冲突） `R-univ-g15ea42`
- [ ] 写数据采集/扫描管线时，必须让每个条目（含失败、未知类型、空结果）都留在主数据结构里并携带其状态，禁止把失败项过滤到旁路通知列表后再用成功计数推断『数据完整』。写『标记为失效/缺失』类逻辑时，必须区分『没看到』和『确认失效』，任何被跳过或返回空的来源都禁止触发确认性判定。（部分数据缺失被当成全量数据：把「跳过/空读」折叠成正常结果导致错误的 stale 判定） `R-rust-gd0d673`
- [ ] 写多入口的请求解析时，必须先枚举既有入口的全部语义约定（大小写、空串、边界值、默认值、存储格式）并逐一对照，禁止为新入口单独实现一套校验或在校验后重建已校验的对象。校验 JSON 字段时必须同时用类型检查（jsonb_typeof）和内容正则，禁止假设字段一定是字符串。（请求入口反序列化与已有 API（enqueue_v1）语义不一致：大小写、空串、边界值、存储格式各自漂移） `R-rust-gf83ee2`
- [ ] 写从 OpenAPI/Proto 等中间格式生成代码的逻辑时，必须警惕服务端隐式序列化注解（@JsonValue/@JsonCreator/自定义 serializer）导致的 schema 失真，遇到语义可疑的 wrapper 类型必须用显式 override 机制替代生成，并禁止用已知前缀做配置文件的段落边界判断（按通用语法识别段头）。生成的类型与 wire format 不一致时编译器不会报错，禁止以'能编译'为正确性依据。（生成器盲目信任 OpenAPI spec：把 Jackson @JsonValue 包装类渲染成其泄漏 getter 的结构体） `R-rust-gd125a0`
- [ ] 在包装或委托给拥有自己的响应逻辑的服务/处理程序时，必须验证委托的输出（状态码、Header）是否符合你组件的契约，并覆盖冲突的字段；禁止将“重用现有服务”与“遵守配置”混为一谈。禁止编写将意外行为（如文件服务返回 200）固化下来的测试——针对契约进行断言，而非针对当前行为。（包装现有服务时被其自身的 200 状态码覆盖了配置的回退状态码） `R-rust-gce3779`
- [ ] 凡是基于'将要执行/发送/持久化的数据'做分类或决策，必须复用同一套解析/规范化函数，禁止再手写简化版 split/trim/正则重新解析一遍。（Parsing a command string with a different splitter than the one used to launch it causes misclassification） `R-rust-g60c0d9`
- [ ] 修改容器内服务的监听端口时，必须同步更新 Dockerfile 的 EXPOSE 与配置文件中的 listen 端口；禁止依赖基础镜像继承的 EXPOSE 元数据当作实际端口。（Dockerfile EXPOSE 必须与镜像实际监听端口一致） `R-univ-gd8127f`
- [ ] 写 clamp/下限校验时必须区分'约束用户输入'和'约束远端返回值'：对外部服务返回的数据禁止按文档假设取 max/min 或强转，必须以其真实返回值驱动后续逻辑。（不要假设协议/服务端会满足你文档里写的参数下限） `R-univ-gb68f21`
- [ ] 实现基于外部规范（SOAP/UPnP/RPC/REST API）的请求时，必须严格按规范文档列出全部必填参数，即使字段值是空或通配也禁止凭'逻辑上没用'省略；对必填参数集合应对照规范原文逐项核对。（SOAP/UPnP 动作参数遗漏必填字段：只实现字段的'有效值'而漏掉'协议必填位'） `R-univ-g3bdd2f`
- [ ] 写读取用户选项/配置的布尔逻辑时，必须区分「未提供（nil/None/undefined）」和「显式 false/0/空」，禁止用 `if not x` 或 truthiness 简写合并二者；对三态语义必须写显式比较并加注释说明为何不能简化。（Options 布尔量未区分 false 与 nil，导致「未启用」与「显式禁用」语义被合并） `R-univ-gc15860`
- [ ] 写数值字段范围校验时必须为每个字段查协议规范并定义独立的命名常量，禁止复制相邻字段的字面量边界；写校验失败分支时必须显式报错或返回可检测的失败信号，禁止静默返回空结果冒充成功。（输入验证复制了邻近字段的取值范围，而不是查协议规范） `R-univ-g80aedd`
- [ ] 写『从集合中查找匹配项并据此判断功能是否开启』的逻辑时，必须显式设置独立布尔标志（如 enabled），在循环前初始化为 false；禁止用默认构造对象端口号>0 或其他数据值反推开关状态，禁止将未经范围校验（0<p<65536）的端口拼进下游配置。（用『默认构造的哨兵对象 + 端口号>0』推断功能开关，导致未启用时读到随机垃圾值） `R-cpp-g73c362`
- [ ] 写错误返回时必须用携带具体阶段/操作的专用变体并保留底层 cause，禁止把任意失败降级映射到'语义近似'的通用变体（如 NotInitialized/Unknown）；写有隐式外部约定的配置字段时必须在 doc comment 里写清完整格式和与其他字段的手工对齐关系，禁止依赖调用者猜。（错误被降级映射到误导性的通用错误变体，掩盖真实故障原因） `R-rust-g3361ae`
- [ ] 写依赖外部系统返回文本的正则时，必须只锚定最小稳定 token 并补充真实样例的守卫测试，禁止匹配含修饰词的完整句式（如"仅限…"）或依赖措辞不变。（正则用"仅限XX区"匹配区域标识，上游改了标题措辞就静默失配） `R-univ-gb7f95b`
- [ ] 写功能说明、配置示例或硬编码 URL 时，凡是功能运行必需的资产必须自托管并纳入本仓库版本控制，禁止指向第三方仓库的原始文件路径；若必须引用外部资源，必须写明来源并在代码中做可用性检测/降级。（外部托管配置单点依赖：功能靠第三方仓库的规则列表才能工作） `R-univ-gfcef03`
- [ ] 写运维/安装脚本时，凡是依赖部署环境（init 系统、面板、包管理器、路径布局）的操作必须在入口探测一次并封装成函数或变量，禁止在多个调用点内联 systemctl/特定路径等环境相关命令。（运维脚本对同一服务硬编码 systemd 命令，未抽象出环境相关的服务管理封装） `R-univ-gaba621`
- [ ] 写跨平台/多发行版部署或配置生成代码时，必须把每个环境差异值（用户、路径、服务名）先探测后注入模板；禁止在模板/配置字符串里硬编码仅在某平台成立的字面量。（配置模板硬编码发行版特定系统用户（nginx user）） `R-univ-g73a6c0`
- [ ] 在集成支持标准环境变量（OTEL_*、AWS_*、HTTP_PROXY 等）的 SDK/库时，禁止为这些变量重新读取并传递给显式的构建器调用；仅在 SDK 未获取时才进行读取以进行验证/错误提示。禁止在标准变量旁引入包装标准变量的自定义环境变量别名，除非有明确记录的原因。（手动中转 SDK 已原生支持的环境变量导致语义改变（路径丢失）） `R-rust-ge9870a`
- [ ] 在配置请求体/负载限制时，必须配置该框架 ALL（所有） enforcement points（中间件和提取器/验证器）；严禁假设单一中间件或一个配置键能够控制框架内置的默认值。在交付前，务必通过一个超过框架已知默认值（例如 axum 的 2MB）的请求来验证限制。（框架内置默认请求体限制与自配置的 payload 限制中间件相互独立，导致配置被静默忽略） `R-rust-g3955fc`
- [ ] 写外部 CLI 错误分类时必须按（二进制、参数形态、消息结构）三元组匹配，禁止只对消息做全局 contains 判断；用字符串诊断做幂等语义判断时，必须为每个已知后端/版本的输出格式写 fixture 测试，并拒绝混杂/多余内容的消息。（外部工具错误分类要绑定具体命令形态，防止把'对象不存在'误判为致命失败） `R-rust-g5de8cf`
- [ ] 写 URL 拼接时必须对所有用户/配置输入在单一构造点先归一化（trim 尾斜杠或用 url join），禁止在多个路径各自手写 format! 拼接。写健康检查/探针时必须复用生产代码的同一构造逻辑，禁止为校验单独实现一遍。（User-supplied base_url trailing slash breaks format!-concatenated endpoints） `R-rust-gff3db8`
- [ ] 启用带 feature flag 的库时必须核对其 feature 列表与运行环境的实际网络/能力需求，禁止只按最小示例复制 features；凡涉及 proxy、TLS、压缩等可选能力的配置，必须写一条激活该路径的回归测试。（HTTP 客户端能力被 cargo feature 门控，未启用时只在代理/受限网络环境才失败） `R-rust-g72ad6b`
- [ ] 写初始化/安装脚本生成配置文件时必须先判断目标已存在再决定覆盖策略，禁止用无条件 `>` 重定向覆盖可能含用户自定义内容的配置；同一配置文件必须只有一个写入者（单一所有权），删除共享配置前必须校验无引用。（初始化函数无条件覆写配置文件，重装/升级时冲掉用户与策略写入的分流规则） `R-univ-g99afa3`
- [ ] 写多后端/多实现共存的配置读取时，必须先在一个函数里显式判定资源归哪个后端所有，产出单一权威变量；禁止在每个调用点各自写 VAR_A:-VAR_B 形式的静默 fallback，禁止读取全局状态前不先清零变量，禁止把字段值存入名字与语义不符的变量（如 down_mbps 存进 upload 变量）而不加映射注释。（多核共存时用静默 fallback 变量猜测配置归属，导致读错核心的端口/带宽） `R-univ-g0cb35c`
- [ ] 写自动生成的路由文档/元数据（OpenAPI、GraphQL schema、sitemap）时必须基于最终对外 URL 计算，禁止假设注册路径等于服务路径；凡是路由会被 nest/mount/rewrite 的框架，生成 spec 后必须对路径做统一的前缀改写，并对所有前缀配置做归一化（补开头 /、去结尾 /）。（生成的 OpenAPI spec 和 UI fetch URL 未包含全局路由前缀） `R-rust-g92b765`

## config, gateway, i18n
- [ ] 写 API 序列化/反序列化时，对外暴露的标识符必须用稳定不可变的值（ID/常量），禁止把本地化、格式化、派生的展示名当作可回传的查找键；如果必须按名字解析，必须在解析入口覆盖输出侧产生过的所有表示形式，并用非默认语言写回归测试。（API 输出与查找使用不同的名字表示层（本地化 vs 存储名）导致往返失败） `R-univ-g6b5d8b`
- [ ] 写'从字符串中识别某种编码/格式'的代码时，必须先用严格语法校验（如 BCP47 正则）过滤输入，再套用宽松 matcher；禁止把为其他输入（HTTP 头、用户配置）设计的模糊/前缀匹配器直接复用到有明确格式假设的结构化输入（URL 段、路径、文件名）上；模糊匹配结果必须携带置信度信息（exact/prefix），供调用方决定是直接使用还是重写。（复用宽松匹配器解析路径段，把普通路由误判为语言代码） `R-univ-g9b5be8`

## config, gateway, im-channel
- [ ] 写超时/重试/缓冲区等容量型默认值时，必须基于被保护操作的最坏情况耗时或负载推导并留裕量，禁止凭直觉填 1/2/3 这类小整数；帮助文本必须写出默认值及其适用场景。（默认超时值拍脑袋设定，未按协议最坏路径时长校准） `R-rust-gad218c`
- [ ] 写协议握手/反序列化代码时必须在解析后立即校验版本号与消息类型，不匹配必须返回带两端版本值的显式错误；禁止把'某个上游已检查过'当前提写成 assert 或注释，禁止让类型错配静默走默认分支。（协议握手后不校验对端类型/版本，错配静默走到错误转发路径） `R-rust-gb9d229`

## config, gateway, im-channel, performance
- [ ] 写代理/转换层时必须把无法识别的客户端字段透传（flatten+extra 或等价机制），禁止把'非标准形态'静默折叠或丢弃——只在目标协议明确不支持时做显式降级。写自动增强逻辑（缓存标记、默认值注入）时必须在最终 body 上'补空位'而不是无条件覆盖，禁止假设客户端什么都没发。（代理归一化客户端请求时丢弃无法识别的字段与非标准消息形态） `R-go-g676779`

## config, gateway, performance
- [ ] 写网关/代理超时配置时，必须按路由逐条校准并以上游最慢路径的实测耗时为下限（且不得超过客户端超时）；禁止把默认短超时静默应用到可能长耗时（批处理、大模型思考、慢查询）的路由上。（网关为 LLM 思考型路由配置的首字节超时远小于真实生成耗时） `R-univ-gdb51c5`
- [ ] 写'从请求字段推导资源预算/超时/限额'的代码时，必须为字段缺席的分支使用供应商文档化的默认值（最坏情况），禁止用 unwrap_or(0) 等最小值静默兜底；凡是上游会对可选字段套用自己默认值的地方，预算必须按默认值计算。（从请求显式字段推导超时预算，忽略了上游的隐式默认值） `R-rust-gd9db71`
- [ ] 写对外部服务的超时设置时必须把超时值提取为单一常量/配置项并只在一处使用，禁止凭直觉写魔法数字（尤其秒级小数值）且多处复制。（硬编码的短超时未按外部 API 实际延迟校准，且同一超时值在两处重复定义） `R-rust-g1bf47c`
- [ ] 写'启动时确保/收敛基础设施状态'的代码时必须先做 diff 检测，只对真正变化的对象施加最小强度的动作（Nothing < reload < restart），并把同一实例的多个需求合并成一次最强动作；禁止让写配置的函数内嵌服务重启/重载副作用，禁止对同一 daemon 背靠背连发 reload 和 restart。（启动/收敛路径无条件重启服务：幂等检查缺失叠加 reload-then-restart 信号竞态） `R-univ-gf121ce`
- [ ] 写参数解析时必须把'显式提供'与'使用默认值'区分为独立信号并贯穿后续逻辑；禁止对所有请求统一应用只为默认/推断路径设计的宽容或降级策略。资源超限时必须显式报错，禁止静默截断或返回部分结果。（显式参数被默认值静默覆盖：step 一律走推断/放宽路径，显式请求失去精确语义） `R-rust-gac7d9c`

## config, gateway, plugin-system
- [ ] 写第三方客户端错误分类时必须枚举并显式处理每个会影响用户操作的 gRPC/HTTP 状态码，且检查异常 cause 链中的包装错误取真实状态码；禁止把未识别的失败形态丢进与某一具体错误绑定的兜底分支。（连接测试吞掉 PERMISSION_DENIED：只按 databaseId 分支返回模糊错误） `R-univ-g1b1e91`

## config, gateway, release
- [ ] 写依赖 cfg(feature)/编译条件自动装配的代码时，必须让改变请求结果的行为（限流、鉴权、重试）默认关闭，或至少在启动日志 INFO 以上暴露生效姿态；禁止让默认配置布尔值在调用方未声明时激活副作用，并假定 feature unification 会让同一 crate 在不同构建下行为不同。（Cargo feature unification 静默激活默认开启的中间件：有副作用的行为必须显式 opt-in 并在启动时记录） `R-rust-g1cda88`
- [ ] 写服务端/CLI 代码定位项目内文件时，必须用应用入口或显式传入的根目录推导路径，禁止用进程工作目录（Deno.cwd()/process.cwd()）作为默认根；可选的 root 参数不得静默回落到 cwd。（以 Deno.cwd() 作为应用根目录导致部署环境下路径全部解析错位） `R-univ-g6cdec4`
- [ ] 写 docker-compose 时，所有跨容器/跨 stack 的网络连接必须声明在 networks 段（共享网络用 external: true）；禁止用 `docker network connect` 等运行时命令作为持久拓扑方案。（docker network connect 是一次性操作：跨容器连接必须声明在 compose 里） `R-univ-gbe6e40`
- [ ] 写 readiness/health probe、连接或请求超时必须做成可配置项并配重试+退避，禁止把单次实测耗时刻成硬编码魔法数字当作全局不变量。（就绪探针超时用拍脑袋的固定值，负载变化下不可靠） `R-univ-gc82523`
- [ ] 写安装/部署脚本时必须把“清理历史残留与覆盖配置”纳入幂等化步骤（尤其 systemd *.service.d 目录），禁止假设目标环境从未被安装过或只受本脚本影响；修改 systemd unit 后必须 daemon-reload 再重启。（安装脚本重复执行时残留 systemd drop-in 覆盖导致服务无法启动） `R-univ-g072b62`
- [ ] 写平台配置文件（vercel.json、netlify.toml 等）时，凡显式设为 null 关闭自动探测，必须同时显式声明其隐式默认值（输出目录、运行时等）；禁止只设 framework: null 而假设平台默认行为正确。（API-only 项目必须显式声明静态输出目录） `R-univ-g1ce6a8`

## config, gateway, security
- [ ] 写 systemd 沙箱配置时必须先确认服务实际使用的内核接口（netlink/stroke/vici），禁止把 /proc、/sys 下进程相对路径放进 ReadOnlyPaths/ReadWritePaths 等 mount 类指令；改 unit 文件后必须保证 daemon-reload 先于 start/restart（用 systemd 模块的 daemon_reload: true，禁止拆成独立 handler）。（systemd 沙箱里 mount /proc/net/pfkey 导致 226/NAMESPACE 启动失败） `R-univ-gb0ce95`
- [ ] 写默认拒绝系统的例外/permit 规则时，必须把限定其作用域的所有条件标志一并 AND 上，禁止只按主键（地址、路径、ID）单条件放行，尤其是高权重/优先放行路径。（Permit 规则只按地址匹配、漏掉配套条件标志，导致 default-deny 被最高权重 permit 静默绕过） `R-rust-g085f8d`
- [ ] 写健康检查/探测驱动熔断的逻辑时，必须区分『检测失败（Unverified）』和『验证到违规（Fail）』两种语义，禁止把传输错误直接映射为最严厉的判定；在执行 kill/isolate 等破坏性动作前必须显式枚举并排除所有『证据不足』的场景。（网络瞬时抖动被当作策略违规 Fail，触发熔断误杀进程） `R-rust-gdf1a01`
- [ ] 写黑名单/白名单/查找表匹配时，必须在匹配前先把输入规范化到解析层的规范形（如剥 FQDN 末尾点、统一编码），并用语义等价变体写守卫测试；用外部输入做键的查找表必须用 Object.create(null)，禁止普通对象 + '|| 默认值' 兜底；修 bug 时禁止顺手关闭正确的推断路径来消除症状，只回退错误的数据来源。（主机名黑名单在规范化之前匹配，末尾点等 DNS 等价变体即可整体绕过） `R-univ-g973d4c`
- [ ] 写 docker/k8s 端口映射时必须显式写明绑定接口（如 127.0.0.1:host:container），除非有明确对外暴露需求；禁止使用裸 "host:container" 短语法。（Docker 端口映射默认绑定 0.0.0.0，将内部服务暴露到公网） `R-univ-g3641ba`
- [ ] 写 systemd 安全加固时，必须逐个枚举主进程和所有子进程（浏览器、helper、沙箱）的实际写路径后做最小 ReadWritePaths 放行；禁止为修 Permission denied 而关闭 ProtectHome/ProtectSystem 或把 /root、/ 等大范围路径加入白名单。（systemd 安全加固遗漏 Chrome 沙箱写路径，修复时靠全关 ProtectHome 打补丁） `R-univ-g775872`
- [ ] 写依赖外部服务/环境的代码时，遇到必填配置缺失必须显式失败（503/启动报错）并指出缺失的配置项，禁止用硬编码的第三方 URL 或公共兜底服务静默顶替。（未配置的外部依赖不应静默重定向到第三方服务） `R-univ-g3939b7`
- [ ] 写脚本解析/获取关键数据时，禁止用无鉴权第三方端点替代本地工具，除非有显式回退；任何外部输出写入系统级文件（/etc/hosts、crontab 等）前必须做严格格式校验并给 curl 加 --max-time。（用无鉴权第三方 HTTP 接口替代本地解析，且未校验输出直接写入 /etc/hosts） `R-univ-g7781ce`
- [ ] 写 workaround/兼容性开关时必须默认关闭（opt-in），禁止把只针对特定环境（驱动/版本）的修复设为全局默认行为；修改默认值时必须评估已持久化配置不会随升级更新这一事实。（Workaround flags must not ship enabled-by-default: a crash workaround for one environment poisoned every fresh install） `R-univ-ge9e76f`
- [ ] 写参与安全派生或路由匹配的可配置标识（路径/主机/前缀）时，必须用原始字节精确绑定并测试大小写/别名变体互不等价，禁止先 normalize/小写再派生；写热重载时必须先全量校验再原子发布，禁止发布后再校验或部分回滚。（可路由的路径/凭据参数变更时，派生身份（capability/token）未与路径绑定且缺乏 reload 拒绝与凭据泄漏测试） `R-rust-gceba9a`
- [ ] 写 origin/CORS/host 校验等安全策略时，必须把'默认规则'和'显式例外'建模为可组合的两个维度（基线 + 有界的精确例外清单），禁止用互斥枚举开关表达；例外条目必须禁止通配符、强制 canonical 序列化相等比对、设数量与字节上限，匹配不到一律 fail-closed。（放宽跨域安全策略时把通配模式与新例外写成互斥选项，导致合法本地开发源无法与生产 HTTPS 共存） `R-rust-gddefa7`

## config, gateway, storage
- [ ] 写多通道副作用分发（日志/导出/通知）时必须逐通道检查各自的开关，禁止用一个总开关代表所有通道。写 builder 或服务注册层时必须把应用共享状态（AppState/Config）作为一等参数传递，禁止在框架边界处静默退化为空/默认状态。（子系统的导出/副作用开关必须被传递方强制执行，且默认构造不应丢弃用户上下文） `R-rust-gafe9f8`
- [ ] 写'创建资源+校验附属内容'的接口时，必须先用与提交/保存完全相同的校验器完成全部校验，校验通过后才允许第一条写语句；禁止在写入后校验、禁止让校验失败路径留下任何持久化状态。多字段必填的实体必须显式提供默认值，禁止把默认值缺失交给数据库 NOT NULL 约束报错。（先写库后校验导致非原子创建：校验失败仍留下半成品记录，重试撞唯一约束） `R-univ-gc09903`
- [ ] 写任何'替子进程选择路径/目录'的逻辑时，必须对最终选中的路径做一次真实 I/O 探测（写后删探针文件），禁止用 create_dir_all 的返回值或字符串校验代替可写性检查；校验失败必须回退到安全默认行为而非让子进程硬失败。（验证缓存目录可用时漏检可写性，只读路径被当作可用分配给子进程） `R-rust-gf29740`
- [ ] 写'从持久化状态恢复/匹配运行时对象'的逻辑时，匹配键必须是稳定主键（id/username/uuid），禁止用用户可编辑的展示字段（name/label/location）做身份判断；涉及累计计数器（流量、用量）时必须显式定义断连、重启、改名三种情况下的基线语义。（用可变展示标识（name/type/location）做节点状态匹配键，重命名即丢月流量与在线状态） `R-univ-gda003f`

## config, gateway, storage, ui
- [ ] 在编写从持久化配置结构体读取数据的 UI/表单代码时，必须将保存处理程序明确分为：设置 null（清除）、保留原值（untouched）或替换；禁止通过从单个字段重新派生 'unlimited' 并静默重新合并 UI 未展示的字段来丢失或保留用户不可见的状态。对于 seed/idempotent 安装脚本，请编写 'insert default only if absent, never overwrite'（仅在不存在时插入默认值，从不覆盖），并将默认值设为无限制/关闭，除…（详见 manifest.json）（预算'清除'并未真正清除：UI 按最大 token 推断预算模式，暗中保留隐藏上限，且过期的 gauge 依旧存在） `R-rust-g10ff0f`

## config, gateway, ui
- [ ] 写基于外部 API 数据的分类/过滤时，必须优先用 API 返回的结构化元数据字段，禁止用模型名/错误文案的子串或前缀匹配来猜测语义；若必须启发式，禁止在多个模块复制同一套字符串名单，且禁止用黑名单拦截（会误杀未知合法项）。（用模型 ID 子串/前缀启发式分类 API 实体，把外部服务的语义编码进硬编码字符串匹配） `R-react-g16cf59`
- [ ] 写用户输入解析时，归一化（大小写/trim/编码转换）必须只作用于叶子字面量 token，禁止在解析入口对包含 DSL/正则/表达式语法的整段文本做统一变换；对大小写不敏感需求优先用正则引擎的 (?i) 标志而不是预处理文本。（对整段查询统一 to_lowercase 破坏正则语义：大小写转义类（\D、\S）与显式区分大小写分组被悄悄改写） `R-rust-g4a47f0`

## config, i18n
- [ ] 写配置文档时必须从模板/代码的 Default、MinValue、MaxValue 等定义中读取数值再写入文案，禁止凭记忆或旧文档手抄默认值。（文档中的参数默认值与模板实际 Default 值不一致（60 vs 300）） `R-univ-gc09092`
- [ ] 写任何用户可见文案（label、描述、报错信息）时，必须同一次提交内更新所有 i18n locale 文件；禁止只改默认语言或代码内字符串就提交。（新增用户可见文案时遗漏 i18n 翻译文件同步） `R-univ-g8a854d`
- [ ] 写配置项的 title/description 时必须描述该配置实际控制的行为，禁止从相似配置复制文案不改语义；改 description 必须同步更新所有 i18n locale 文件中的同名 key。（配置项 description 与实际行为不符：复制粘贴文案未随功能更新） `R-univ-g7a7e1f`
- [ ] 写或翻译含变量赋值的示例命令时，必须逐个核对行内所有标识符与主变量一致，禁止只改一部分就粘贴到相邻行。审阅相邻结构相同的行时，必须专门对比标识符差异。（文档化命令示例中复制粘贴变量名：pve_port 的 fallback 错写成 pve_host） `R-univ-g507202`
- [ ] 写读取系统共享资源（icons/themes/locales/zoneinfo 等）的代码时，必须通过 XDG_DATA_DIRS/TZDIR 等环境变量或平台 API 构建搜索路径列表；禁止在业务代码里硬编码 /usr/share、/usr/lib、/etc 等绝对路径字面量，也禁止用假路径字符串当兜底返回值。（硬编码 /usr/share 系统路径导致非标准发行版和重定位打包下资源查找失败） `R-rust-g49e75f`
- [ ] 写配置文件/序列化输出时必须使用 canonical（非本地化、语言无关）的标识字段，禁止把 API 返回的显示/本地化字符串当持久化值。凡是名字带 'Name'/'Standard'/'Display' 且文档标注 localized 的字段，先查文档确认 locale 稳定性再用。（用本地化的时区字段写入配置：StandardName 随系统语言变化，TimeZoneKeyName 才是稳定标识） `R-cpp-gefbb2f`
- [ ] 把时区/语言/区域等值写入配置或持久化数据时，必须使用 locale 无关的稳定标识符（如 TimeZoneKeyName、IANA ID、BCP-47 code），禁止使用显示名类字段（StandardName、DaylightName、DisplayName）。（时区值误用本地化 StandardName，应改用稳定的 TimeZoneKeyName） `R-cpp-g3c4e01`

## config, i18n, im-channel, storage
- [ ] 写『空值跟随默认』的配置持久化时，必须在存储写入边界把与默认值相同的输入归一化为空/缺省，并为存量数据写迁移；禁止把 UI 回显的默认文本原样持久化，也禁止对所有配置项一刀切（机器消费的格式类配置必须原样保存，不跟随默认）。（回显默认值的配置被原样持久化，把发布时的默认文本钉死在用户数据里） `R-rust-g66b020`

## config, i18n, plugin-system
- [ ] 写模板/示例配置时必须先核对模板引擎实际注册的变量集合，禁止凭直觉或从其他框架移植未验证的占位符；示例配置必须有一条渲染守卫测试。（模板占位符使用未注册变量导致运行时渲染失败或字面残留） `R-univ-gaffe8e`

## config, i18n, release
- [ ] 写 Tauri v2 插件集成时必须同时更新 Cargo.toml 依赖、Builder::plugin 注册和 capabilities JSON 三处，禁止只改其中一处；写 store/事件回调中的用户可见字符串时必须走 i18next.t()，禁止硬编码文案；写会被 React StrictMode 或多触发源调用的异步副作用时必须在入口检查状态标志实现幂等。（Tauri 插件声明三件套缺失与 store 内硬编码文案/无并发守卫） `R-react-g9e10f4`

## config, i18n, ui
- [ ] 凡是把用户可增长的数据集（自定义主题、语言、最近文件等）渲染成菜单/列表时，必须套滚动容器并按视口高度 clamp；禁止假设条目数量有界而直接累加高度决定面板尺寸。（长列表菜单硬编码无滚动，条目增长即溢出视口） `R-rust-ga398aa`

## config, im-channel
- [ ] 修复环境相关问题时，禁止把本地专用值写进共享配置或代码默认值；必须通过环境变量/本地覆盖文件解决，并确认改动对其他环境无损。（为修复本地环境直接改共享配置，最终被回滚） `R-univ-g748aa3`
- [ ] 生成需要按 shell/解释器类型变化的命令时，必须先归一化识别目标 shell（含别名路径）并按其语法分发；禁止用宿主 OS 常量推断目标 shell 类型，禁止对未识别的 shell 静默 fallback 到某个默认语法——必须返回空/显式失败让调用方提示。（用平台常量推断本地 shell 类型，跨平台终端命令按单一假设生成） `R-univ-gbf2a18`
- [ ] 新增配置选项时，必须在行为代码里读取它并写一条'开启后行为改变'的正向测试；禁止只加字段/builder 而不接线，禁止只测默认路径。（配置项存在但从未被读取：include_payload 设了也没效果） `R-rust-g30b3a4`
- [ ] 写包含 IP/MAC/主机名等外部基础设施事实的配置时，必须注明来源并确保存在与事实源核对的守卫；禁止凭记忆或旧值裸抄不改地迁移这类常量。（硬编码设备 IP 漂移：改配置 IP 不核对 DHCP 预留事实） `R-univ-g7a3fe1`
- [ ] 写 shell 早期 return 时，一条 && 链上的条件必须属于同一个策略判定，禁止把不相关的配置开关串进去做门闩；多模式分支必须用 if/elif 显式覆盖全部组合，禁止依赖『未命中就掉进下面的分支』这种隐式 else。（shell 条件链把互不相关的开关耦合在一条 && 早期 return 里，导致白名单 IP 通知逻辑走错分支） `R-univ-g886d0a`
- [ ] 写对外/序列化数据结构时必须以协议规范文档为类型事实来源，禁止根据内部数据形状臆断字段类型（单值 vs 数组、命名 camelCase vs snake_case）；内部集合不得直接当作 wire format 字段。（实现自造类型而未对照协议规范，agePolicy 序列化成数组导致下游解析失败） `R-rust-g6fa960`
- [ ] 写环境变量读取时必须先检查同功能族已有变量的命名前缀并保持一致，禁止对同一功能使用两套前缀；配置键缺失时的 ?? 回退只能用于可选配置，必需配置缺失必须显式报错或警告。（环境变量名与同类变量前缀不一致：NOTIFY_URL vs NTFY_URL） `R-univ-ge17f41`

## config, im-channel, performance, plugin-system, security, storage, testing, ui
- [ ] 写恢复型/续传逻辑时，必须区分'冷启动'与'热重启'两条路径：只有存在可恢复的前置状态时才从快照位置恢复，冷启动必须走原生 start-from-now 语义；禁止把为重启设计的 fallback 位置无条件套用到首次初始化，因为底层 API 对两种起点可能有数量级的性能差异。（resume-from-event-id applied to first watch makes FSEvents latency balloon） `R-go-g185c8f`

## config, im-channel, release
- [ ] 写 CI/构建配置时，同一环境端点（URL、host、地址）必须只定义一处（variables、env 文件或生成脚本），其余地方一律引用变量；禁止在多个 workflow、测试、文档里重复内联同一字面量，迁移域名时必须先全局搜索旧值确认清零。（环境端点 URL 硬编码多处副本，迁移域名时漏改导致内部构建指向死地址） `R-univ-g99c33d`

## config, im-channel, security
- [ ] 写任何 JSON 生成代码时必须用语言提供的序列化函数或完整实现 RFC 8259 转义（含控制字符），禁止用字符串模板内插不可信值；写守卫/过滤/解析逻辑时正则必须能匹配转义序列（`([^"\\]|\\.)*`），禁止假设字段值不含 `\"`；写权限白名单/allowlist 时必须逐条核实每个命令在任意参数下的副作用，禁止给有写文件或执行子命令能力的工具配尾部通配符。（用正则/字符串拼接处理 JSON 与旁路权限白名单：不可信输入未经编码嵌入 JSON，通配符权限规则把有写副作用的命令当只读） `R-univ-g50ca0e`
- [ ] 写“离线/禁网”类网络配置时，必须枚举并逐一关闭所有独立的外部通信通道（中继、发现、DNS、遥测），并在测试里断言端点/客户端的实际终态（如查询到的 lookup services 为空）；禁止只关一个开关就推断整体策略已生效。（关闭中继传输不等于关闭托管发现服务：离线策略必须显式清除 address lookup） `R-rust-gc466f0`

## config, im-channel, storage
- [ ] 写'仅在另一字段取某些值时才有意义'的字段时，必须建模为 Option 并在单一入口（serde 转换或一个构造函数）归一化，禁止在多个构造点各自硬编码占位值。写'归因/原因'类字段时必须用 get_or_insert 保留首个真实归因，禁止无条件覆盖。（依赖性字段的语义没做归一化：coverage 已是 Reported/NotDispatched 时仍序列化 missing_reason，误报 unpriced 原因） `R-rust-g015764`

## config, im-channel, storage, ui
- [ ] 写‘用户偏好 + 自动回退’逻辑时，必须把持久化偏好、确认状态机和当前实际采样源分成三个独立状态，且回退时不得改写偏好；禁止在纯查表函数里把‘偏好不可用’直接当作整体失败/断连处理；禁止用连续性标志（如 gap_before:false）掩盖采样源切换。（手动选择的接口断开时整体选择器返回 None，而不是回退到可用接口并保留用户偏好） `R-rust-g00cd15`

## config, payment
- [ ] 修改任何会被自动同步/生成进程覆盖的配置或数据文件时，必须同时登记例外（pin/override 及其来源证据），禁止只改值而不登记；改一个实体的价格/属性时，必须枚举它的所有别名、弃用名和 base_model 入口逐一处理，禁止只改主名。（上游静默改计费后，同步的价目表把旧价写回来：外部事实变更必须配 pin，而不是只改数） `R-univ-gd9bc29`
- [ ] 写接受时间/日期字符串的配置或 API 字段时，必须只接受完整的时间戳（含时刻和时区偏移/Z），禁止接受裸日期并用隐式默认时区补全；解析失败时禁止静默跳过而不留日志或校验错误。（接受裸日期作为定时生效时间会隐式默认 UTC 零点，静默改价） `R-python-gb3d488`
- [ ] 写 spec/文档对账脚本时必须让集合运算忠实反映序列化语义（flatten、skip、rename 都要在加载阶段标注并相应过滤），禁止用裸字段名集合直接做差。遇到对账报出的多余字段时，禁止通过删除类型字段来"让检查变绿"——若删除会破坏外部消费者，必须在对账工具里建带理由的显式 allowlist。（文档一致性检查器把 serde(flatten) 字段当 wire 字段、把已知偏差一刀切忽略，造成假阳性和假阴性） `R-python-gba8105`

## config, performance
- [ ] 给功能声明依赖时，必须声明满足其数据需求的最低资源档位，禁止为了让'读几个文件'而复用全项目扫描这类最粗粒度的能力开关；性能敏感的开关（扫描/watch/遍历）必须由集中计算的策略统一选择，禁止散落在各功能的标记里。（为单个功能开启全局扫描：把'可选优化依赖'实现成'全项目遍历'） `R-rust-g784662`
- [ ] 写 LLM prompt 拼装时必须对每个动态字段设截断和条数上限，并校验总 token 预算；禁止把外部数据（DB 示例值、日志、文件内容）未加预算地直接内插进 prompt。（NL2SQL schema 示例值未设上限，导致 prompt 膨胀/token 超限） `R-univ-g5a6a7a`
- [ ] 写依赖工具链目录的代码时，必须从该工具的官方查询命令（如 `cargo metadata`）一次调用中取全部路径，并对新增可选字段做回退；禁止用 `join("target")` 或硬编码约定俗成路径替代工具声明的目录，禁止对同一信息发起多次独立查询。（假设构建产物目录等于 target-dir，忽略 Cargo build-dir 拆分导致指纹写错位置） `R-rust-g3d13cb`
- [ ] 写 linter/formatter 的文件范围配置时，必须显式排除所有构建产物和生成目录（dist、build、.output 等）；禁止假设默认排除已足够。（Linter 文件范围未排除构建产物 dist，导致扫描/索引巨大生成目录引发内存暴涨） `R-univ-g711fbc`
- [ ] 写与系统/helper 共享的硬件控制时，禁止在 App 侧缓存'期望状态'并在生命周期事件（sleep/wake/resume）自动回放；交出控制权必须是一次性的、不可撤销的，用户偏好恢复只能由显式用户动作触发。（App 层缓存硬件状态并在生命周期事件时回放，与系统托管权竞争） `R-rust-ga517e3`
- [ ] 写上下文/快照/汇总对象构造时，必须先确认每个字段的消费方存在，再发起取数（尤其是网络/IPC/进程调用）；禁止'按字段清单顺手全取'的模式，禁止让无人读取的取数调用留在热路径里。（为未被消费的字段发起远程 IPC 调用：metrics 上下文中的 get_timezones 冗余调用） `R-rust-g4d1066`
- [ ] 写多入口共用业务决策时必须抽成单一决策函数供所有路径调用，禁止在某条路径（如批量/CLI/定时任务）内联复制另一条路径的逻辑副本。（聚合入口绕过推荐的策略选择逻辑，硬编码单一计算路径） `R-univ-g7e8ac8`
- [ ] 写状态合并/去重/缓存键逻辑时，必须枚举所有'匹配行为依赖输入或求值顺序'的退化成员（空匹配、零长度、短路值），把它们作为合并的前置条件显式检查；禁止只用集合成员资格或冲突表判定等价性。（合并等价状态/集合时忽略边界退化输入（如空匹配）导致语义改变） `R-rust-g77f5a6`

## config, performance, release, testing
- [ ] 裁剪'未使用'模块时禁止用 #[cfg(feature)] 门控，要么直接删除死代码，要么保持 default feature 语义不变并在 CI 校验 all/no-default-features 两种组合。（Feature-gate 非死代码：模块缺省编译导致下游引用与测试静默失效） `R-rust-g821516`

## config, performance, security
- [ ] 写监控/统计代码时必须在采集后立即把结果回写到对外暴露的状态对象，并至少写一条端到端断言验证字段会随时间变化（禁止只有采集测试没有应用测试）。写文档时必须先核对实现里存在对应的函数/参数/端点，禁止描述未实现的'虚构功能'。写面向网络的管理 API 时必须默认加鉴权中间件，禁止提供可执行任意命令的端点。（文档写了未实现的功能 + 采集到的监控指标没有回写进程对象（uptime 恒为 0s）） `R-rust-g059785`

## config, performance, storage
- [ ] 写'资源放在哪里'（临时文件、缓存、日志、锁文件）这类涉及磁盘/环境权衡的逻辑时，必须抽成单一决策函数并提供可配置策略或基于运行时探测（空闲空间、介质类型）的 auto 分支；禁止为修复一个环境下的故障而把路径硬编码成反方向的另一个假设。当策略可能被修改时，清理/迁移代码必须枚举所有历史候选位置。（把临时文件位置硬编码到另一个极端，用一个环境假设的 bug 换来另一个） `R-rust-g350f87`

## config, performance, testing
- [ ] 写 PromQL/dashboard/Grafana JSON 时，指标名和 label key 必须与代码中注册的常量逐字对齐，并加 CI 守卫验证其存在；禁止凭记忆手写指标名，禁止把仪表盘当可自由编辑而不同步代码的文件。（Grafana dashboard queried metric names/labels that don't match instrumentation） `R-rust-g085e1b`

## config, performance, ui
- [ ] 写外部 CDN/资源 URL 清单时必须对所有条目使用同一种产物变体（生产环境统一 .min），并加一条断言所有生产 URL 符合统一命名模式的守卫测试；禁止在无环境区分的静态列表里手写不同变体的 URL。（CDN/外部资源 URL 配置中混用开发版与生产版产物） `R-univ-g742910`
- [ ] 写状态变更命令时必须『写入→回读→与请求目标值比对』后才确认和发布，禁止把写入前采样的读数或无校验的回包当作命令成功结果；凡有定时缓存读数的中间层，状态变更时必须立即失效缓存。（写命令用写入前的旧读数作为成功确认，导致 UI 停留旧状态） `R-rust-g1ec63b`

## config, plugin-system
- [ ] 写库代码初始化进程级全局单例（global subscriber、tracer provider、panic hook、全局 allocator）时，必须使用 try_init()/失败即让步的 API 并提供显式 opt-out，禁止使用会 panic 的 init() 或把 Once 标志当作'全局唯一初始化'的证明。禁止在构造函数/build 等隐式路径上安装全局状态。（库代码强行抢占进程级全局单例：init/ Once 守卫只看见自己，看不见宿主已装的 subscriber） `R-rust-g67f6ba`
- [ ] 写框架/库初始化代码时必须先探测全局单例（subscriber、metrics registry、配置 provider）是否已被使用方占用，并复用或包裹，禁止无条件 set。写配置反序列化时必须用 flatten 透传使用方自定义 key，禁止用严格 schema 静默丢弃未知配置。（框架层不得独占全局状态或静默丢弃使用方配置） `R-rust-g8f716c`
- [ ] 写外部工具的安装/配置路径时必须查该工具官方文档或其自带安装器的实际读写位置，禁止按 `~/.config/<tool>` 惯例臆造；让更新沿用历史安装路径时必须先过滤出仍是当前有效目标的路径，禁止无条件信任旧记录。（写入工具配置目录前必须核对真实工具的读取路径，禁止凭惯例拼 ~/.config/<tool>） `R-rust-gc448b0`
- [ ] 写基于配置项的条件分支时，必须让分支体内的计算以该配置的值（而非进程级隐式全局或默认来源）为数据源；禁止把配置项只当 boolean 开关却继续读取旧的隐式全局值。（deploy 插件 moduleMain 分支把应用目录错误地取自 Deno.mainModule 而非调用方传入的 moduleMain） `R-univ-g851b1b`
- [ ] 解析 YAML/JSON/TOML 等结构化内容时必须用真正的解析器并用类型化结构（如 Mapping）查键，禁止用行前缀/字符串包含近似匹配键名；依赖'磁盘当前内容'做决策时必须在所有写入操作完成之后再读取，禁止先读后写再用旧读数判断。（用行前缀匹配代替 YAML 解析，且在写入前用旧磁盘内容做判定） `R-rust-g0c665d`
- [ ] 写同一命令/功能的多个入口路径（主配置路径、ad-hoc 参数、stdin）时，必须让它们共享同一个显式的上下文初始化函数，禁止把全局依赖的注册埋在主路径某个步骤的副作用里或用 Default 空值绕过；新增入口时必须为它单独写守卫测试，不能只依赖主路径已有的测试。（ad-hoc 输入路径绕过共享上下文注册：每条规则加载路径各自构造依赖，漏掉全局 util） `R-rust-g75565a`
- [ ] 编写 macOS 登录项/自动化启动命令时，如果目标应用程序可能是常驻的（托盘/后台 UI），必须传递 `open -n` 以确保新的进程启动；禁止假设在已运行的应用程序上运行 `open` 会产生新的进程或转发 argv。（macOS login launch swallowed by resident app instance because open -g lacks -n） `R-rust-ga04511`
- [ ] 写 feature-gated API 的 re-export 时必须在 doc comment 里写明本 crate 的实际 feature 名（若与上游不同）；禁止让上游文档中的 feature 名原样暴露给用户。（Re-export 改名后文档未同步 feature flag 名称） `R-rust-gf69c81`
- [ ] 写配置/记忆/优先级类机制的文档时，必须核实实际合并语义（替换 vs 合并 vs 冲突胜出）并分别说明冲突与非冲突行为；禁止直接照搬类比系统（CSS/K8s）的 override 语义。（文档把分层配置机制写成"高层覆盖一切"，实际是冲突才覆盖、非冲突全保留） `R-univ-gcedac0`
- [ ] 编写外部工具所消费的 manifest/config 文件时，必须将每个字段追溯到该工具已记录的 Schema，并忽略任何在运行时行为中无法验证的字段；禁止仅因为其他运行时或训练数据使用了该字段，就将其复制到不同格式的 Schema 中。（向 manifest 添加来自其他运行时或 AI 记忆的字段，而非权威 Schema） `R-univ-gb346d0`
- [ ] 为 hook、健康检查或辅助进程编写超时设置时，必须根据冷启动/慢速机器的开销来调整大小，而不是基于正常运行时的延迟，并且必须验证失败或超时究竟是显式的还是静默的；禁止基于 p50 延迟设置严格的超时预算。（为关键路径钩子/辅助进程设置过紧的超时预算） `R-univ-gd6edcd`
- [ ] 写 installer/配置合并脚本时必须做条目级（item-level）幂等 upsert，禁止用文件级存在性检测（grep 文件名、检查 key 是否存在）命中后 early-return——那会把旧版本用户锁死在过期配置上。任何『safe to re-run』声明必须覆盖『从旧版本升级』这条路径。（Installer treats 'script name present' as 'config complete', freezing stale installs） `R-univ-g239189`
- [ ] 写动态上下文（prompt/报告/元数据）时必须注入运行时实际解析的值，禁止用硬编码常量或『当前最新版本』充当动态数据；凡是缓存了由某输入派生的对象，必须在该输入变更时同步重建或失效，禁止只更新输入字段。（System prompt 硬编码具体模型版本号，且模型切换后不重建 prompt） `R-rust-g86868f`
- [ ] 写'注册/登记 + 外部副作用'类代码时，必须让 add/remove 在所有生命周期状态下成对、对称地回滚（本地表和外部 registry 都要清理），禁止只在一个分支（如 activated 分支）处理副作用而遗漏簿记的对称清理。（资源注册/反注册必须在生命周期任意阶段保持一致，不能只在 activated 分支处理） `R-univ-ga690c6`
- [ ] 写针对'某项为何缺失/被拒'的诊断消息时，必须接收产生该结果的完整策略/配置对象，禁止只传其中单个字段去复现判定；凡是有 allowlist+denylist 两种排除方式的系统，诊断必须为每种排除方式给出独立的、指出具体列表的消息。（诊断消息只看单一策略字段，忽略决定同一结果的另一字段） `R-rust-gb38120`
- [ ] 写「读取可选元数据并决定行为」的代码时，必须把「数据不存在」和「数据存在但解析/读取失败」建模为不同的枚举分支，禁止把 Err(_) 折叠进「无数据」的默认值；为「无法读取」选择的默认值必须符合 fail-safe 语义（本例是保持作者声明的标记），并发出可见的 notice。（解析失败的元数据标记被静默吞掉并回退到错误默认值） `R-rust-g044101`
- [ ] 写增量同步/缓存失效逻辑时，必须从派生输出实际依赖的输入集合推导触发条件（包括首值缺失和语义等价但来源不同的中间态），禁止只枚举用户直觉上的几个顶层字段；拿不准时偏向触发而不是跳过。（增量同步的触发条件漏掉了派生输出依赖的输入） `R-univ-g3ebb83`
- [ ] 写集成外部包/插件/二进制的代码时，必须优先从运行时探测（dumpsys/清单/查询命令）获取其内部标识符，禁止把对方版本敏感的类名、路径、常量硬编码为字面量；若必须硬编码，须注明来源版本并提供探测回退。（硬编码外部 App 的组件类路径导致按版本失效，应先从 dumpsys 探测再拼接） `R-rust-g600da7`
- [ ] 写状态探测时必须先查询权威配置源、把派生/marker 文件降级为回退路径；禁止让任何'存在即真'的文件检查短路更权威的读取。（状态探测多来源回退时把易失的 marker 文件放在权威配置之前） `R-univ-g6bc0f9`
- [ ] 在编写文档提到具体文件路径、npm 脚本或导出名称时，必须在合并前验证它们在当前树中存在（grep/ls），禁止凭记忆或旧版本文档照抄路径和命令。禁止在同一 PR 重命名文件/脚本时跳过更新所有引用它的文档。（贡献指南在代码重构后引用了已删除的文件名/脚本/命令，且从不同步） `R-univ-g0b84c2`
- [ ] 写向第三方工具的配置目录写文件时，必须先查该工具文档确认其路径解析优先级（专用环境变量、XDG_CONFIG_HOME 等）并完整实现，禁止硬编码 `~/.config/<tool>` 默认路径。（硬编码 ~/.config/xxx 绕过 XDG_CONFIG_HOME 和工具自身覆盖环境变量） `R-rust-gc6356a`
- [ ] 写数据写入/持久化路径的校验时，必须复用运行时消费该数据的同一个解析/编译函数（含运行时依赖），禁止另写一套更宽松的 schema。所有能产生该数据状态的入口（create/update/restore/import/publish）都必须过同一校验。（保存校验与运行时校验用不同 schema，导致能存不能跑） `R-univ-gc95de6`
- [ ] 写映射外部 API/IPC 输出的反序列化结构体时，必须给每个非核心字段加 #[serde(default)] 或用 Option，并写一条'字段缺失'的守卫测试；禁止假设外部 JSON 的字段集合永久不变。（serde 结构体新增字段必须加 #[serde(default)] 以容忍上游字段被移除） `R-rust-g1ca313`
- [ ] 编写消耗运行时依赖（node_modules、venv、生成的产物、gitignored 缓存）的代码时，必须处理它们在全新安装中缺失的情况——增加自修复引导或显式的不可用错误。禁止仅探测工具链（存在 node/npm/python）就断定模块/依赖可解析；探测的粒度必须等于代码将要 `import` 的目标。（运行时依赖被打包/发布边界外的环境假设吞掉——gitignored node_modules 让安装副本的兜底路径永远失效） `R-univ-g4a2ac4`
- [ ] 写依赖 0.x/非 semver 兼容库的调用代码时，必须通过薄封装层隔离第三方 API 签名，并锁定确切版本；禁止在业务代码中直接调用库的内部启发式/匹配/评分函数，禁止升级依赖时只改签名而不核对每个变更参数的新语义。（依赖升级后沿用旧 API 语义导致匹配逻辑静默失效） `R-rust-gc73f88`
- [ ] 向脚本/DSL 引擎暴露宿主 struct 时，凡是被 Option 包裹的字段，必须同时注册内部类型并提供显式 getter，脚本里禁止不经判空直接链式访问可空字段。（嵌入脚本引擎访问 Option 类型字段：未注册内部类型且未判空导致运行时才炸） `R-rust-gadb382`
- [ ] 写任何引用状态/缓存/运行时目录的代码或 prompt 文档时，必须通过统一的解析函数（或 helper 脚本）动态获取路径，禁止在字面量、模板字符串、markdown 指令中硬编码该路径。（状态路径硬编码为项目内相对路径，迁移 state 目录后引用残留） `R-univ-g8aa60a`
- [ ] 写 shell 默认值回退时必须每层单独赋值一行，禁止在单个参数展开里嵌套两层以上的 :- 回退。（嵌套环境变量回退表达式脆弱，应拆成逐步赋值） `R-univ-g926eec`
- [ ] 写有版本号或 uuid 标识的数据文件（taxonomy、manifest、schema）时，凡改动内容字段必须同步递增 version 并重新生成受影响条目的 uuid；禁止只改内容而保留旧标识，也禁止同一 version 信息在多个文件中只更新其一。（修改数据实体时未同步更新版本号与派生标识符） `R-univ-gf076f5`
- [ ] 写派生索引/清单文件（manifest、registry、index）时，必须由源实体自动生成或在 CI 中做双向一致性校验，禁止手工单独编辑后提交。（新增实体/资源时忘记同步注册表索引（MANIFEST）） `R-univ-ge16ee8`
- [ ] 写环境装配/安装脚本时，必须检查目标工具的 peer 与传递依赖是否需要宿主提供特定版本，禁止只装目标包就认为安装成功；对包管理器的 peer-dep 警告要当作错误处理。（Installing a tool without satisfying its transitive peer-dependency version constraint） `R-univ-g35676a`
- [ ] 写 Cargo.toml（或任何包管理器清单）时，同一个包只允许出现一次，feature 和版本必须显式完整，禁止用另一段依赖声明的隐式合并来补 feature。禁止在生产依赖中钉死他人 fork 的 git 分支；必须钉时要在旁边注明对应的上游 PR/合并计划，并把该平台的目标加入 CI。（依赖声明分叉：同一 crate 在 dependencies 与 dev-dependencies 用不同版本/features，且 fork git 分支长期钉死导致构建腐化） `R-rust-g504ecc`
- [ ] 写'配置变更需要重生成/重生进程'的逻辑时，必须把受影响配置收敛为单一数据源（结构体+一张传播策略表），禁止在每个分发点手写独立的 match 臂或位置式 tuple——每多一份手写清单就多一处静默漏项点。（配置项影响启动进程的手工枚举清单：新增/修复只补局部 match 分支，漏掉其它出生路径） `R-rust-ge27b98`
- [ ] 写 YAML/JSON/TOML 等结构化文件中的自由文本字段（description、title、备注）时，值必须显式加引号；禁止把含冒号、`#`、行首特殊字符的裸标量直接写入结构化文件，且必须用真实解析器做生成后校验，不能靠肉眼检查。（YAML frontmatter 含冒号的 description 未加引号导致解析失败） `R-univ-g420403`
- [ ] 写 shell 调 python/解释器处理文件路径时必须用 os.path.expanduser 或 cygpath 转换路径，禁止把 $HOME 展开后的 POSIX 路径直接内插进原生 Windows 程序的参数；禁止用 2>/dev/null || echo 默认值 掩盖读取失败——兜底值必须能被区分于『解析成功』。（shell 把 $HOME 展开成 POSIX 路径传给原生 Windows Python，路径打不开且错误被 2>/dev/null 吞掉静默回退） `R-univ-gc95700`
- [ ] 写 shell 时禁止用 `$(cat <<'EOF')` 包裹含引号/撇号的文本负载，必须用 `IFS= read -r -d '' var <<'EOF' || true` 模式；目标解释器含系统自带旧版（如 macOS bash 3.2）时，必须在最老版本上跑 `bash -n` 而只在开发机新版上验证。（把纯文本负载包进 $(cat <<'EOF') 使解析结果依赖负载内容（bash 3.2 引号计数 bug）） `R-univ-g43f86d`
- [ ] 写“写文件 + 通知/重载外部进程”这类复合函数时，必须把副作用做成显式参数或独立函数，禁止让批处理/生成类调用方隐式继承 IPC 广播等副作用。（生成/导出路径复用“应用+副作用”函数，导致写入新文件时触发 reload 广播到已有会话） `R-rust-g8c50df`
- [ ] 写构建插件/脚本时，发现项目文件必须使用调用方显式传入的 root（按工具语义 resolve 后再 realpath），禁止直接用 process.cwd() 当根目录，除非它是显式 fallback。凡涉及向上遍历目录查找 package.json/配置文件，必须先 realpath 以防符号链接把祖先目录指到错误位置。（用 process.cwd() 当项目根：从别处调用时找不到应用配置） `R-univ-g53c01c`
- [ ] 在编写标识可执行文件、文件或路径片段的字符串比较代码时，必须考虑到文件系统的大小写折叠（Windows/macOS 默认不区分大小写）——对文件名片段使用 eq_ignore_ascii_case（仅在平台折叠大小写时使用 cfg!(windows) 进行限制），而对命令动词等字面量 CLI 令牌保持精确匹配。禁止假设用户输入的路径保留了你发布时的大小写。（文件名比较必须是大小写不敏感的，尤其是在 Windows 上） `R-rust-gcd6047`
- [ ] 写'复制/引用 vendored 二进制或资产文件'的代码时，必须把路径解析收敛到一个带配置覆盖和未知值告警的单一函数，禁止在调用点内联具体资产路径。为工具选择添加可配置项时，switch 必须显式处理所有合法枚举值并给 default 分支打 warning。（可替换资产（shim/驱动/二进制）路径被硬编码，无法按配置切换变体） `R-univ-g08ae15`
- [ ] 写引用外部资源/可替换实现的代码时，必须通过集中的解析函数按配置选择路径，禁止把实现的具体物理路径内联在多个调用点。（资源路径硬编码导致无法替换实现，应抽取为带配置解析的选择函数） `R-univ-gdc2b0a`
- [ ] 编写回退/默认值初始化时，必须仅在不存在持久化的来源（url、显式路径、配置条目）时应用它；禁止无条件设置硬编码的默认值来遮蔽已记录的查找位置。（回退默认值不得覆盖已持久化的来源信息：默认 'main' 桶遮蔽了记录的安装 url） `R-univ-gd9a54b`
- [ ] 写能力检测（feature detection）时必须用环境的固有属性（配置模式、硬件、版本），禁止用可授予的每主体权限或瞬态授权状态做信号；信号未知时禁止默认'不可用'——应乐观放行并在运行时暴露平台自身的错误。（用可授予的权限（entitlement）作为能力检测信号，误判环境真实能力） `R-univ-ge3e119`
- [ ] 在扫描文本寻找多个候选 token 时，若语义是'取最早出现者'必须对每个 find 结果做 min/flattened-merge，禁止用 or_else 或 || 链——回退语义只在'优先级'而非'位置'排序时合法。（多模式文本扫描用 or_else 偏向第一个模式，跳过更早出现的其他模式） `R-rust-g93663e`
- [ ] 写与外部工具布局耦合的常量（路径、配置名、协议字段）时，必须在注释中标注依据的来源和日期，并配守卫测试或发布检查校验其仍有效；禁止凭训练记忆直接硬编码第三方工具的文件路径而不留溯源。（第三方工具的配置文件路径是会变的外部契约，硬编码副本必须显式溯源与定期校验） `R-univ-gba0e31`
- [ ] 写分类/枚举字段映射时，必须提供显式的声明式映射（机器值与显示名分开两个字段）并在加载期校验枚举成员，禁止用名称巧合相等做隐式匹配后 fallback 到启发式/AI 补全。修改枚举值时必须先对已有数据应用新值再校验，禁止让一次枚举改名使整条记录失效。（用显示名隐式推断产品分类导致字段错标——应显式声明映射而非靠名字巧合匹配） `R-univ-g84c428`
- [ ] 写供外部宿主消费的配置（MCP/plugin/manifest）时，禁止使用宿主未明确支持的模板插值语法（${VAR} 等）；环境变量传递必须依赖宿主文档化能力或程序自身读取进程 env。（MCP server config 不应内嵌未保证可解析的 env 变量插值） `R-univ-g8d9989`
- [ ] 写依赖 feature-gate 的 crate 时必须按'所有消费方（包括 build.rs/schema 生成）需要的最大 feature 集'声明，禁止只按最小可运行集声明；用 build.rs 枚举类型时必须确保对应 feature 在依赖里已显式开启。（示例/插件项目未启用全部 cargo feature，导致 build.rs schema 生成覆盖不全） `R-rust-g94230d`
- [ ] 写框架回调、事件监听器、trait 实现等"错误最终去向未知"的边界函数时，必须对 Err 分支做日志观测（log-and-reresolve/rethrow），禁止裸透传或 let _ = / .ok() 吞掉错误。（框架事件回调中的 Result 错误被静默吞掉，无日志即丢失） `R-rust-g3b3f9c`
- [ ] 写查找外部程序/资源路径的逻辑时，必须从运行时锚点（已在 PATH 的兄弟工具、XDG 目录）动态推导安装前缀，禁止把某个环境的绝对路径（/usr/lib、/usr/libexec 等）硬编码成探测列表。写有多个事件源触发同一副作用（如切换命令）的代码时，必须加'目标状态未变则跳过'的幂等守卫，禁止各事件源独立直触副作用。（硬编码发行版专属绝对路径，导致跨发行版部署时工具找不到） `R-rust-g6ae852`
- [ ] 写从脚本位置回溯仓库根的路径时，必须用仓库标志文件（如 package.json/.git）验证解析结果并在不匹配时 throw，禁止假设脚本永远在固定层级；引用仓库内其他文件路径时，必须在改动目录结构的同时搜索并更新所有引用字符串。（脚本按自身目录层级硬编码相对路径，目录移动后 repo root 解析错位） `R-univ-gcd61eb`
- [ ] 写 builder/配置合并逻辑时必须用 or() 之类的方式保留已有值，禁止对 Option 字段无条件赋值覆盖；写初始化流程时必须把文件写入等副作用做成显式 opt-in（仅配置存在时执行），禁止绑定到无条件执行的默认路径。（Builder 合并无条件覆盖 Option 字段，丢失'未设置'语义并触发副作用） `R-rust-g7b9cdd`
- [ ] 写 merge/combine/extend 类方法给 Option 字段赋值时，必须用 `.or()` 或 `is_some()` 守卫保留已有值，禁止无条件覆盖（None 也是一次覆盖）。（merge 路径中无条件覆盖 Option 字段，把已有配置清空） `R-rust-g1b3daf`
- [ ] 写自定义文本配置解析时，必须利用序列化格式的确定性特征（引号、闭合符）区分列表与标量，禁止用 starts_with/contains 之类的启发式猜测值类型；类型猜不准时必须按标量保留原文并警告，禁止丢弃或剥离用户数据。写 Option 相等匹配时必须先检查 Some，禁止让 None == None 意外为真。（把以 [ 开头的标量值误当列表解析，导致匹配器静默丢弃） `R-rust-g3d9203`
- [ ] 写事件监听器/回调/watcher 处理器时，必须把整个回调体包在 try/catch 里并只打日志不重抛，禁止让异常冒泡到事件循环；凡是处理'外部输入'（被监听文件、消息、信号）的回调，默认假设输入是坏的。（文件监听热重载回调缺少 try/catch，异常导致 watch 进程崩溃） `R-univ-gca4a69`
- [ ] 为沙箱/容器应用（Flatpak/Snap/AppArmor）声明文件系统权限时，必须枚举规范定义的所有候选路径并评估是否需要 :create，禁止只按当前代码触达的单一路径最小化声明。（Flatpak sandbox 权限需覆盖实际写入路径且带 :create） `R-univ-gaa95e4`
- [ ] 写调用系统二进制/系统路径的代码时，必须考虑目标分发形态（沙箱、容器、前缀重定向）并显式处理环境差异；禁止在打包类应用里裸写 /usr/bin/... 绝对路径或假设开发环境 == 用户环境。（沙箱化应用（Flatpak/Snap 等）内调用系统命令必须显式桥接到宿主） `R-rust-g63b37f`
- [ ] 从外部输入（桥接参数、请求体、CLI flag、环境变量）读取带默认值的数值时，必须同时用 clamp 把它约束到合法值域（如 max(1, x)），禁止只写默认值就当作已校验；语义上"数量"类参数的下限应是 1 而不是 0。（可选的数值参数必须对显式传入的 0 / 负值做下限钳制） `R-swift-gf333b6`
- [ ] 写文档中的示例配置时，必须先用真实 CLI 加载或校验一次，再粘贴真实输出；禁止编造安装输出、命令名或文件路径，禁止让示例依赖未发布或未声明的资源。（文档示例代码从未被实际加载/运行，与真实平台行为脱节） `R-univ-g3bb36e`
- [ ] 写 JSON Schema（或任何用户数据与结构混在同一棵树的格式）的递归转换时，必须按关键字白名单只遍历 schema 位置，禁止对对象的全部 values() 盲目递归或改写 default/const/enum/examples 等字面量。同时测试必须包含『用户字段恰好叫关键字』的用例。（递归遍历 JSON Schema 时把参数名和字面量当子模式改写） `R-rust-g32f675`
- [ ] 写 prompt/preset/配置文档时，路径必须引用单一常量或经守卫测试校验，禁止把目录路径作为字面量复制到多个文件；修改目录结构时必须同步更新并测试 .gitignore 的 ignore/negation 规则（反选顺序敏感）。（硬编码的 artifact 路径散落在多份文档/预设里，迁移目录时逐处手改导致遗漏） `R-univ-gc67c5d`

## config, plugin-system, release
- [ ] 写回任何有上游/共享来源的文件前，必须先与上游版本比对并做合并，禁止用本地缓存副本整文件覆盖；发布/提交前必须校验版本号单调递增，发现回退即视为数据丢失事故处理。（拉取/同步时用本地旧副本整体覆盖上游文件，回退版本并丢失上游新增内容） `R-univ-ge426d4`
- [ ] 写 Cargo feature 时必须同步检查所有依赖该 crate 的打包/FFI crate 的 default features 并将其纳入；给被 feature-gated 代码调用的 helper 必须加相同的 #[cfg(feature)]，禁止只门控调用方不门控定义方。（FFI/扩展 crate 新增功能默认未纳入 feature 集，且辅助代码未按 feature 门控） `R-rust-g36c2e3`
- [ ] 写发行版/外部生态的依赖清单时，必须只声明直接依赖并配上对真实环境的冒烟安装测试；禁止把传递依赖或已废弃包名硬编码进静态列表。（Arch 引导包列表漂移：上游仓库变更后硬编码依赖清单未同步） `R-univ-ge0edeb`
- [ ] 写脚本消费第三方 CLI 数据时，必须优先从自己拥有的配置/状态文件读取；确需解析 CLI 输出时禁止解析人类可读格式，必须用 --json 等机器可读模式并断言解析结果的 schema。凡是用 awk/cut/split 去 grep 第三方 CLI 的 stdout，先停一下问：这个数据是不是我自己就持有？（不要解析输出格式不稳定的第三方 CLI 来获取本可从配置源读取的数据） `R-univ-gd5fc6f`
- [ ] 打包/分发外部工具（symlink 的 bin 入口、脚本文件）时，必须通过真实可执行二进制驱动脚本（如 node xxx.js），禁止依赖资源打包器保留 symlink 或 exec-bit；解析可选外部依赖（npm、编译器等）时必须延迟到真正需要的分支且允许失败跳过，禁止在启动路径上把它变成硬性错误。（Bundled symlinked executables (bin/npm) get flattened by the packager; do not depend on symlink/exec-bit integrity of bu） `R-electron-g608bac`
- [ ] When changing any dependency in a project that also carries a generated/vendored manifest (generated-sources.json, vendor dir, committed lockfiles per platform), you must regenerate the derived artifact from the canonical lockfile in the sa…（详见 manifest.json）（Hand-edited vendored manifest drifted from Cargo.toml causing Flatpak build to resolve wrong crate versions） `R-rust-g950bcb`
- [ ] 写 feature-gated 代码时必须按'编译依赖'而非'使用场景'划分 cfg 门控，凡是无条件编译的基础模块提供的能力，禁止挂到可选 feature 之下；写配置解析时必须对 feature 关闭时出现的配置段显式报错（禁止静默忽略），对 feature 开启时的可选段加 serde(default)；写接受数值的构造器/setter 时必须把 0 视为非法或显式语义并用 Result 传播校验失败，禁止 clamp 到默认值掩盖错误。（核心功能被错误地耦合到可选 feature 门控之下，且 feature 关闭时配置被静默忽略） `R-rust-g4ecf23`
- [ ] 写构建期副作用（代码生成、导出文件）的守卫时，必须使用运行时/框架的环境判断（如 is_dev()），禁止用 cfg(debug_assertions) 等编译期开关替代，因为它由 cargo profile 决定且可被自定义 profile 覆盖。（用 cfg(debug_assertions) 生成构建产物，release 发布时产物缺失） `R-rust-g457c7a`

## config, plugin-system, security
- [ ] 写 skill/插件/prompt 需要引用外部规则或配置时，必须打包版本固定的快照（记录 URL + commit + SHA-256）并在本地读取，禁止在运行时从可变分支（main/master/HEAD）的网络地址拉取；发布产物必须从同一源重新生成并校验内容一致。（运行时从可变上游拉取规则/配置，未固定到打包快照） `R-univ-g0c9d01`
- [ ] 写安全/审计门禁时必须用'类别 + 白名单'判断（如'仅 hex 来源通过'），禁止枚举已知危险形态做黑名单；缓存命中只允许跳过其凭证覆盖范围内的检查，安全规则必须无条件执行；绕过机制必须由被judged方无法单方面触发的路径执行，禁止在阻塞提示里给被审计的 agent 一条它自己能输入的解除命令。（安全门禁的枚举式检测 + 可跳过的缓存 + 被判方自能触发的绕过提示） `R-univ-g70667f`
- [ ] 写资源创建/安装/初始化代码时必须显式考虑后续消费者（服务账户、其他进程）的访问权限，创建后主动设置 ACL/权限，禁止依赖目录继承的默认 ACL；同时禁止调用 SetEntriesInAcl/SetNamedSecurityInfo 等失败即静默（必须检查返回码并 LocalFree 分配的 DACL）。（Installer 创建目录后未授予 SYSTEM/服务账户 ACL，服务以权限拒绝失败） `R-univ-gabdc1c`
- [ ] 写关闭认证、关闭沙箱等放宽安全的开发/测试模式时，必须同时把监听地址显式绑定到 127.0.0.1；禁止让无认证实例继承默认的 0.0.0.0 绑定。（Dev/test 实例关闭认证时必须绑定 loopback，禁止监听 0.0.0.0） `R-univ-g88e3aa`
- [ ] 写沙箱/权限边界内的文件路径时，必须让'要写的路径'与'被授权的路径'派生自同一单一信任来源，禁止混用环境变量与库函数等不同来源；写 sandbox 白名单/ACL 时必须按需枚举具体路径，禁止为省事授权整个目录树（如 /dev）；实现带开关的副作用（如写 home 目录）时，必须将副作用代码与开关绑定在同一分支，禁止让 flag 组合绕过检查。（沙箱/安全边界混用多个 home 目录来源，且权限授予粒度过宽（整个 /dev）） `R-rust-g3f3b68`
- [ ] 写 Command/ProcessBuilder 调 shell 时必须用独立参数或位置参数（$1）传入不可信路径，禁止用 format!/字符串拼接把路径嵌进 -c 的脚本体；切换执行模型（spawn ↔ shell 解释）前必须核对权限位、shebang、引用转义三件事。（用 Command::new 直接执行脚本前未考虑 shebang/可执行位，修复又引入路径注入） `R-rust-ge35f6a`

## config, plugin-system, security, storage
- [ ] 写代码向外部工具的配置目录写入文件时，必须复刻该工具自身的配置解析优先级（工具专属环境变量 → XDG_CONFIG_HOME → 默认路径），并用一个共享 resolver 供 install/status/uninstall 使用；禁止硬编码 `~/.config/<tool>` 之类的字面默认路径。（Integration install paths hardcoded to ~/.config instead of honoring XDG_CONFIG_HOME） `R-rust-gf66702`

## config, plugin-system, storage
- [ ] 写持久化或状态提升入口时，必须复用最终消费者（编译器/执行器）的完整校验，禁止只做语法级或局部校验就放行；当存在校验前已入库的存量数据或依赖项可被卸载时，必须在每个状态提升点（发布/启用）重新校验。（写入入口与执行入口验证不对称：保存时只做轻校验，可运行性留给发布/运行时才发现） `R-univ-g318645`
- [ ] 写'合并用户导入数据到内置集合'的代码时，必须给导入项加命名空间前缀并在合并前做唯一性检查，禁止让两种来源共享同一扁平 key 空间。写 defaultData/出厂默认值时必须返回空状态，禁止把演示或示例内容硬编码为默认值。（导入/持久化数据的 key 与内置预设共用命名空间，静默覆盖内置默认值） `R-univ-g9f55ef`
- [ ] 写卸载/清理/迁移逻辑时，删除任何共享生成物前必须先枚举所有可能指向它的引用（所有文件名变体、所有安装位置副本），并由核心下发完整的删除目标清单；当无法确证前驱/依赖已消亡时，禁止继续删除，必须 fail-closed 拒绝并提示重定向。（卸载/迁移共享生成物时只枚举部分引用路径，删除后留下悬空指针） `R-univ-gf151e8`
- [ ] 写跨实例共享的持久状态（锁、缓存、进度文件）时，必须把 cwd/session/project 等作用域标识编入 key 或路径；禁止用全局固定文件名存放会被多个工作目录读写的可变状态，改名时必须提供带归属校验的迁移逻辑。（全局单例状态文件必须按工作区/会话维度隔离，否则多实例互相覆盖） `R-univ-gcdce0b`
- [ ] 写 rm/unlink 类清理逻辑时必须用 realpath 比较确认目标不会解析到受保护的源路径，禁止只用 lstat/isSymbolicLink 判断最后一个路径组件来决定是否递归删除。（递归删除前必须验证 realpath：透过符号链接父目录会删掉规范数据源） `R-univ-gf8a44b`
- [ ] 写'探测结果写入缓存'的代码时，必须先校验数据来源对象是真实数据（检查 is_dummy/占位标记等），禁止把占位文件的临时探测结果持久化。写异步流与请求列表的对应关系时，必须显式绑定条目与结果，禁止用独立递增索引隐式对齐。（不要为虚拟(dummy)占位文件缓存派生元数据） `R-rust-g0842dd`

## config, plugin-system, testing
- [ ] 给配置结构新增一个模式分支（如 scripted/offline/demo）时，必须立即在所有消费该配置的入口（尤其 boot/init 类函数）写出显式的分派分支并抛出未知分支错误，禁止让新字段静默落入默认主路径。（boot() 忽略 scripted 配置导致离线模式走真实 provider 解析） `R-rust-ga4f757`

## config, plugin-system, ui
- [ ] 写文档/README 里的示例代码时必须按可执行代码对待——从真实能跑的版本复制并逐一运行验证，禁止凭记忆手写配置结构或假设示例输入的字段一定存在；对可能为 null/undefined 的可选字段必须做防御性检查。（文档中的代码片段未经运行验证即发布） `R-univ-g7a10c5`
- [ ] 写选择器/预设类状态时必须用'完整限定标识'（provider+scope+id）做键，且把用户显式选择与自动推导默认分成两个状态、显式选择优先；禁止在 watch/重置逻辑里无条件覆盖用户已做的选择，禁止用生成名字直接 create 而不在事务内查重。（选择器状态用裸 model ID 做键，忽略 provider 限定与用户显式选择，导致用户预设被自动推导覆盖） `R-univ-g0ad577`
- [ ] 写"检查-去重/缓存"逻辑时，必须在 contains 判断后立即 insert，再做其他过滤；禁止把状态写入推迟到多个早退分支之后。涉及多来源（系统/沙箱/用户覆盖）的同名资源时，禁止用裸 id 做去重键，必须用带来源限定的键。（Desktop entry dedup used raw appid, letting overrides shadow originals and NoDisplay leak） `R-rust-g0b021c`
- [ ] 写调用外部程序/可选依赖的代码时，必须使用能返回 None/Err 的构造或探测 API 并对每个使用点做缺失降级，禁止假定依赖已安装而直接 unwrap/panic。（外部依赖可选时必须用返回 Option 的构造器并全程容忍 None） `R-rust-g888ff5`
- [ ] 写跨平台 cfg 分支时，未实现平台的读取类命令必须返回明确错误或携带 supported 标志，禁止用空数组/空对象假装成功；同一模块内所有平台不支持路径必须采用同一种策略。（跨平台命令的平台分支用空成功值假装支持，Windows 上静默返回空列表而非明确报错） `R-rust-gd93277`

## config, release
- [ ] 升级带 MSRV 的依赖时，必须全仓搜索旧版本号字面量并同步更新所有工具链引用；禁止只改依赖版本而留下硬编码的 toolchain/rust-version。（升级依赖 tag 时 MSRV 与全仓工具链版本必须同步更新） `R-rust-g3499aa`
- [ ] 写依赖声明（flake inputs、package.json registry、go module proxy）时必须优先指向官方/上游源；禁止把锁定性依赖指向个人或临时镜像 URL，除非有 lock 文件兜底和回退方案。（flake 输入依赖自定义镜像 URL，镜像路径变更导致构建源失效） `R-univ-gb844ec`
- [ ] 修改任何由工具生成的文件（autogen 头注释存在即算）时，必须改其生成源并用工具重新生成，禁止直接手改生成物；升级生成工具版本时必须同时重新生成全部模板输出。（手工编辑 autogen 的发布工作流导致生成物漂移） `R-univ-ge7f78d`
- [ ] 写锁定哈希（sha256/fakeHash）引用外部清单文件时，必须把'更新清单内容'和'更新哈希'视为同一原子操作，或禁止手抄哈希、改用自动回填脚本；禁止只改 channel/version 一侧。（升级固定版本工具链时忘记同步更新 Nix 锁定哈希） `R-rust-g9dde3b`
- [ ] 写构建/依赖配置时必须优先指向官方上游源，禁止在无明确需求时保留脚手架生成的兼容 shim 或个人 fork 源；删除入口文件前先确认没有 CI/文档引用它。（维护个人/遗留依赖 shim 与 fork 源，偏离上游标准路径） `R-univ-g195689`
- [ ] 写 docker run 构建脚本时必须显式考虑宿主安全模块（AppArmor/SELinux）并注释安全参数取舍；禁止假设脚本只在开发机环境运行——涉及发布的脚本必须在真实发布宿主上至少端到端验证一次。（Docker 构建容器默认受宿主 AppArmor 约束，嵌套虚拟化/容器环境下发布脚本静默失败） `R-univ-g043558`
- [ ] 写宽泛的 .gitignore 通配规则（如 `**/Dockerfile`）时，必须同时提供 CI 级守卫验证必需构建资产确实被跟踪；禁止依赖逐目录白名单 + 人工记忆来豁免新目录。新增可部署示例/服务目录时，必须运行 `git check-ignore` 确认其构建文件未被忽略。（Repo-level gitignore 通配规则静默吞掉新样本的 Dockerfile，合并时无感知） `R-univ-g1f8a30`
- [ ] 生成内容跨多个文件引用同一派生统计（计数、版本、总数）时，必须识别它为派生量并加自动化同步脚本或用占位符，禁止在多处硬编码字面量靠人工记忆同步。（派生计数（754/753/762）与版本号在 README/manifest 中手抄多份，靠人肉同步必然漂移） `R-univ-g1dc32f`
- [ ] 写文档或元数据中的统计性数字（计数、总数、版本对应关系）时，必须从唯一真实来源派生或让 CI 自动生成，禁止在多个文件里硬编码同一个派生数字。（文档/清单中的硬编码计数与真实来源脱节） `R-univ-g3cc09a`
- [ ] 写 CI workflow 的 on: 触发器时必须写全每个事件必需的字段（如 release.types），并删除而非注释掉不用的触发器；禁止提交从未被真实触发验证过的触发配置。（Workflow 触发器写错/过宽导致流水线按错误事件触发） `R-univ-gf550da`
- [ ] 写依赖声明时必须固定到具体补丁版本并提交 lockfile；禁止在 CI 中使用未锁定的宽版本范围让外部注册表决定构建结果。（CI 依赖最新发布的 crates.io 版本导致 CI 失败，应显式固定版本并在 CI 中验证） `R-rust-g83b7c0`
- [ ] 写包管理器/构建配置时，禁止为了减小体积或加快安装而启用未成为稳定默认的 dedupe/合并类实验选项；启用任何改变依赖解析语义的选项前，必须验证其合并键不丢失上下文，并确认上游未弃用。（启用实验性包管理器 dedupe 选项会静默合并 peer 副本） `R-univ-g495fc7`
- [ ] 写 CI/发布流水线时，凡是'job A 修改文件、job B 消费文件'的链路必须用显式的数据通道（artifact / workflow inputs / needs），禁止用独立触发（gh workflow run）隐式假设下游能拿到上游状态。写带 --output/--out 类参数的命令时必须传文件路径，禁止传目录；写会生成只读缓存的构建工具步骤时，必须在清理前加 chmod u+w。（CI 触发的构建不继承发布产物版本，且 eas build --output 指向目录导致覆盖源码） `R-univ-g96a7c3`
- [ ] 写发布/提交类配置（eas.json、fastlane、CI deploy 配置）时，必须逐一核对目标平台文档声明的必需字段并显式填写；禁止留下空对象或空配置块当作『以后再补』的占位。（eas submit 缺少平台级必需字段（ascAppId）导致提交静默失败） `R-univ-g93df3b`
- [ ] 写 YAML/配置文件时，凡是不想被当作数字/布尔的内容（版本号、以 0 开头的值、on/off/yes/no）必须加引号；禁止裸写形如 x.y 的版本号。（CI 配置中的版本号被 YAML 解析为数字而非字符串） `R-univ-g23bbd0`
- [ ] 写版本号类配置（edition、rust-version、target 等）时必须先查询实际安装的工具链版本，禁止凭'最新版'印象填值；同一版本号出现在多个配置文件时必须用脚本/CI 校验各处一致。（Rust edition 在多个配置文件中不一致且写了工具链不支持的版本） `R-rust-gae499b`
- [ ] 写 YAML 时复制现有条目再新增一条时，必须同时检查映射键名、锚点名和别名三处是否需要更新；禁止只改锚点/值而留下重复键。（YAML anchors 共享映射中复制键名忘了改键导致 duplicate key） `R-univ-g0edc2f`
- [ ] 写生成器输出 URL/路径时，必须从仓库的真实目录结构或单一派生变量生成，禁止在同一脚本里对同一标识符做多处独立格式化拼接；凡含 $id/$ref 等自引用字段的生成物，必须有校验其指向真实存在的守卫测试。（生成式写入的 URL 与仓库实际路径不一致：同一版本号在两个格式间漂移） `R-rust-g4b889f`
- [ ] 在 Cargo.toml 写自定义 feature 时，必须把该功能真正依赖的下游 crate feature 一并写进数组（如 myfeature = ["dep_x/feat"]），禁止留空数组只当开关。涉及 feature 组合改动时，必须至少跑一次交叉编译或多 target check（cargo check --target / cross build）验证。（feature 门控依赖需显式转发下游 feature（gpu = ["sysinfo/gpu"]），否则交叉编译/特定 target 才会炸） `R-rust-gf8aa1c`
- [ ] 修改配置默认值时，必须同时处理"旧默认值已被写入用户配置文件"的情况（保留旧值常量并在迁移中匹配）；禁止只把空值和占位符当作可替换对象。（旧默认值迁移必须覆盖所有占位符值，包括历史生成的真实默认） `R-univ-g96badb`
- [ ] 写 Dockerfile 或任何进入容器的脚本/模板时，必须添加 .gitattributes 强制 `eol=lf`，并在构建中加 `sed -i 's/\r$//'` 兜底；禁止假设源文件行尾与检出环境无关。遇到 'exec xxx.sh: no such file or directory' 但文件确实存在时，必须首先怀疑 CRLF 而不是找路径。（Windows CRLF 污染容器内 shell 脚本导致 exec 失败） `R-univ-gad61ea`
- [ ] 写交叉编译/多目标构建配置时，必须为每个发布 target 显式声明运行时依赖（linkLibC/compiler-rt）并在 CI 中逐 target 构建验证；禁止只用宿主平台的构建结果作为可发布依据。（Zig 交叉编译产物缺 compiler-rt 符号导致链接失败/运行崩溃） `R-univ-g5d00d3`
- [ ] 写包含版本号、导出列表、功能计数的文档或源码字符串时，必须引用 package.json 或代码中唯一的单一事实来源；禁止在多处复制粘贴字面量数字和版本号。（版本号与功能计数硬编码导致文档/API 与代码事实漂移） `R-univ-g743674`
- [ ] 写'遍历/校验某类集合成员'的逻辑时必须从目录结构或配置文件动态推导成员列表，禁止用字面量数组手工枚举；将被外部替换的值（模型名、端点、版本号）必须提取为可配置选项或常量，禁止内联在调用处。（发布校验脚本硬编码包列表，新增 workspace 包后版本一致性检查静默漏检） `R-univ-gf33003`
- [ ] 写 CI workflow 的 bash run 步骤时必须以 `set -euo pipefail` 开头；禁止在未设 pipefail 的脚本里把关键命令通过管道接 tee/logger 等必定成功的命令。（CI bash 步骤默认无 pipefail：管道左侧命令失败被右侧 tee 吞掉） `R-univ-g9afe98`
- [ ] 写项目元数据（pyproject/package.json/Cargo.toml 中的 URL、repo 字段）时必须与 git remote 的实际 owner/repo 一致，禁止从模板、上游仓库或记忆中的示例原样复制 URL。（Fork 元数据沿用上游仓库 URL） `R-univ-g577c1a`
- [ ] 写跨平台/交叉编译脚本时必须检查 rust triple 与 clang 目标名的命名差异（如 `-sim` vs `-simulator`），为 bindgen 等透传工具显式设置 *_EXTRA_*_ARGS 环境变量；禁止假设工具链之间 triple 命名互相兼容。（iOS simulator 构建需显式映射 BINDGEN triple 的 -sim 后缀为 clang 的 -simulator 目标） `R-rust-g24ea7b`
- [ ] 写安装文档或环境清单中的依赖版本时，必须从单一来源引用或生成，禁止在多个文件里手写同一版本号字面量；升级版本时必须全局搜索所有出现点或直接改单一来源。（文档与 CI 构建配置中的包版本未从单一来源引用，导致手动同步漂移） `R-univ-g84e1d8`
- [ ] 写外部二进制/依赖的下载 URL 时必须用常量或模板变量注入版本号，禁止把版本字面量嵌进 URL 字符串；发版 commit 禁止顺手改动与应用版本无关的依赖版本字段。（硬编码带版本号的外部二进制下载 URL 与应用版本号双写漂移） `R-univ-ge986a8`
- [ ] 写 CI 里查找构建产物的路径时必须基于构建系统实际布局（monorepo/workspace 的产物在根 target，不在子包内）并用失败即退出的显式检查，禁止 find|head 后静默使用；写发版版本号时必须先确认目标打包格式（MSI/AppImage）接受的 semver 形态，禁止在未验证的情况下携带 -beta/-rc 后缀。（CI 构建产物路径硬编码假设了目录结构，版本号带 prerelease 后缀导致 MSI 打包失败） `R-rust-g2fb910`
- [ ] 写 Dockerfile/RUN 安装命令时必须显式设置非交互环境变量（CI=true、DEBIAN_FRONTEND=noninteractive 等），禁止依赖包管理器在无 TTY 时的默认行为。（Docker 构建中的 pnpm install 因缺 CI 环境变量而交互挂起） `R-univ-g13d16e`
- [ ] 写 #[cfg] 平台条件编译的函数/结构体时，必须同时在定义处加带注释的 #[allow(dead_code)] 或 #[allow(unused_variables)]；禁止让全局 deny(warnings) 与平台门控代码裸露组合。写 CI 安装系统依赖时，必须锁定 runner 版本并把依赖视为会随镜像消失的隐式耦合。（cfg 条件编译的平台专属代码在其他平台触发 dead_code/unused 告警导致构建失败） `R-rust-g1e60f4`
- [ ] 写平台 workaround（env 变量 hack、GPU/驱动检测、平台专属依赖）时必须在 PR 中登记它触及的全部层（代码、Cargo/npm manifest、打包脚本、文档）；禁止在更换底层组件/后端时只删除编译期可见的代码而留下打包依赖和文档 workaround。（更换 WebView 后端后遗留旧后端的 workaround 与打包依赖） `R-rust-ga1456a`
- [ ] 写 Dockerfile 的 COPY/ADD 路径时必须先确认 CI/部署平台传入的 build context 是什么（根还是子目录），禁止凭仓库目录结构直觉写相对路径。（Dockerfile COPY 路径与构建上下文不匹配导致依赖安装找不到文件） `R-univ-ga6e0e7`
- [ ] 写平台注入的环境变量（PORT、DATABASE_URL 等）读取时，必须快速失败（必选无默认）或从单一配置源生成默认值，禁止手写一个与部署平台约定无关的 magic 默认值。（本地默认端口与部署平台配置漂移（commit 信息与 diff 不符，证据不足以支撑 CORS 教训）） `R-univ-gd95e4f`
- [ ] 写 include_str!/include_bytes!/build 脚本引用生成产物时，必须确认该产物被版本控制（或 CI 先生成），并把对应 .gitignore 从目录级改为通配+反豁免；禁止在添加忽略规则时只看'这是输出目录'而不检查是否有代码反向引用其中的文件。（gitignore 目录级忽略会连带吞掉被 include_str! 编译期依赖的生成产物） `R-rust-g8b1dec`
- [ ] 写 #[cfg(windows)] 门控代码时必须意识到被排除平台会产生 dead_code，要么给对应项加带原因注释的 #[allow(dead_code)]，要么把测试调用也纳入同一 cfg；禁止只在单一 target 上跑 cargo check/clippy 就认为编译通过。（只在单一平台跑 cargo check，导致其他平台目标的 dead_code 编译错误漏到 CI） `R-rust-g4bdb32`
- [ ] 写部署配置时必须区分'本地/CI 可发布'与'生产绑定'两类配置，禁止把需要 zone/凭据前置条件的 routes 等绑定项硬编码进 CI 共用的配置文件；删除或添加配置前必须在同一环境跑一次真实发布命令验证。（Wrangler routes 与 workers_dev=false 冲突导致 CI 部署失败） `R-univ-ge0c2f6`
- [ ] 写版本号、发布工件文件名、release notes 时必须引用唯一事实来源（package 清单、workflow output 或动态 API），禁止在文档/badge/模板里硬编码具体版本字符串；CI 中多个步骤需要同一元数据时必须用一个 id 的 outputs 共享，禁止各自重复解析。（版本号/工件文件名硬编码散落在 README、badge 和 Release 模板中，随发版必然过期） `R-univ-g8eb8ff`
- [ ] 写任何发布/打包清单时，引用的 tag、commit、版本号必须指向已存在于远端的真实 ref，且最新 release 声明必须等于实际构建版本；禁止提前填写'将要发布'的版本号或声明应用未实现的能力（MimeType、%U 等字段码）。tag 必须同时附 commit 以保证可复现。（打包清单引用未发布的版本：写死未来 tag v4.5.0，构建永远失败） `R-univ-ga9a83b`
- [ ] 写发布/一致性校验脚本时必须用递归发现（glob/find）列出校验对象，禁止用硬编码路径或单层正则白名单枚举仓库结构；若确需白名单，必须附带一个断言'未覆盖的新 manifest 数为 0'的守卫。（发布校验脚本用硬编码路径枚举仓库内 package.json，新增子包后被静默漏检） `R-univ-gd20580`
- [ ] 写跨平台/跨生态标识符（ABI、架构名、包名、产物文件名）时必须在边界处显式映射到目标平台的官方命名，禁止把构建工具链的原生标识符直接透传为对外契约的键。写 CI 聚合/汇总类 job 时，needs 必须覆盖其读取的全部产物来源 job，禁止只依赖部分来源。（跨系统 ABI 命名未做词汇映射，且 manifest 生成任务缺少对发布源的依赖） `R-rust-g824b75`
- [ ] 写分发/安装脚本时必须把安装版本硬编码为脚本内的命名常量，并配守卫测试锁定该常量；禁止用 releases/latest、'latest' tag、HEAD 或浮动版本范围作为默认安装目标——升版必须是一次显式提交。（安装脚本用 releases/latest 动态解析版本，破坏已冻结的版本配对） `R-univ-g01286a`
- [ ] 修改包元数据（keywords、description、badges）时必须与实际对外暴露的工具/命令名核对一致；禁止把内部标识符当作对外搜索关键词，禁止只在改功能时更新 description 而遗漏同文件的离散枚举字段。（Cargo keywords 引用已弃用工具名（gemini）而非实际启动的 CLI（antigravity）） `R-rust-g39fab9`
- [ ] 写框架/工具链配置迁移时必须删除所有被新版本废弃的旧键，禁止保留'以防回滚'的残留配置；升级后必须跑一次能对未知键报错的 dry-run 或严格 schema 校验，禁止只看构建是否通过。（框架升级后残留的旧配置键未清理，wrangler 忽略未知键导致静默失效） `R-univ-g86defd`
- [ ] 写安装/CI/打包脚本时必须从 git remote 或环境变量推导仓库 URL，禁止凭空编造组织名或把 URL 硬编码到多个文件；禁止用 `|| true` 掩盖依赖安装失败。（文档与 CI 中硬编码的仓库 URL 指向不存在的组织（虚构/模板占位未随 fork 修正）） `R-univ-g2aa2a3`
- [ ] 写任何有 schema/规范的清单文件（manifest、元数据、README badge）时，必须先查对应 schema 的长度/格式约束并在本地跑一次校验；禁止凭自然语感写完直接提交。（registry 元数据 description 超过上游 schema 字数上限导致提交被拒） `R-univ-gc48a9d`
- [ ] 写或修改 LICENSE/版权声明时，必须先确认作者在 manifest（package.json/Cargo.toml 等）中的注册名并以它为准，禁止凭对话或猜测手写版权实体文本。（LICENSE 版权人姓名与项目实际作者/注册名不一致） `R-univ-gf8aa6f`
- [ ] 写有版本耦合的多个组件（客户端/服务端/镜像）时，必须把它们钉到同一条版本轴（同 commit/变量一起 bump），禁止对其中一个单独用 latest/stable 浮动引用；写'等环境就绪'的脚本时，必须显式 wait 到你实际要用的资源（--all / 指定 condition），禁止依赖工具默认的等待范围当成就绪判据。（kubectl 按 stable.txt 漂移安装，与 kind 节点镜像 minor 版本脱钩） `R-univ-g28e014`
- [ ] 写容器镜像引用时必须 pin 到完整具体版本 tag（并在 CI 验证该 tag 真实存在），禁止凭'主版本号应该有'的直觉写 :major 或 :major.minor 这种未验证的短 tag。（Docker 镜像 tag 写成不存在的次级版本号，首次部署才暴露） `R-univ-g7fc1d2`
- [ ] 写镜像引用、包版本号或任何外部资源标识符时，必须先向 registry/API 查询确认该标识符存在，禁止凭命名约定或记忆假设 tag 存在；无法查询时应注明『未验证』而不是当作可用。（Docker image tag written from memory without verifying it exists on the registry） `R-univ-g6b0e25`
- [ ] 写部署/同步命令时必须让目标状态完全收敛（如 docker compose 加 --remove-orphans），禁止使用只增不删的更新方式；服务改名或删除时必须同步提供清理路径。（docker compose up -d 部署时未加 --remove-orphans 导致孤儿容器残留） `R-univ-gdb17c4`
- [ ] 在 Nix/容器/沙箱派生脚本里写文件操作时，所有对源码树的路径引用必须显式加 `$src`（或先 cp 到构建目录）；禁止假设构建 CWD 等于仓库根目录；shell glob 循环处理应有产物数量断言。（Nix 派生脚本内 glob 相对路径指向构建 CWD 而非源码目录） `R-univ-g9795a9`
- [ ] 写第三方注册表/商店/平台的发布清单时，必须先获取其官方 schema 或文档中的完整示例并照抄结构，禁止凭记忆手拼字段；本地验证必须包含一次 schema 校验或 dry-run，'JSON 能解析'不算验证通过。（为第三方发布清单手拼 schema 假设，未对照官方 schema 验证就发布） `R-univ-g255c85`
- [ ] 写包含模板变量的注册清单/配置时，必须把模板字面量本身当作可能被外部系统做唯一性校验的 key，变量名加项目专属前缀；禁止使用 {host}、{name}、{id} 这类通用变量名作为发布型标识符。（注册表唯一性键是模板字面量而非占位符语义，通用变量名易撞车） `R-univ-g741794`
- [ ] 写部署脚本时必须把'生成/获取构建产物'与'挂载/引用它'放在同一处并有存在性断言（[ -d ... ] || exit），禁止跨脚本硬编码由另一个步骤才产出的路径；禁止用代码凭字符串 key 盲改 YAML/配置，改后必须加载回读校验。（部署初始化逻辑分裂在脚本与 compose 之间，bind mount 指向构建产物时无存在性校验） `R-univ-gc0faed`
- [ ] 写 pnpm 构建脚本白名单时，必须使用官方 schema 中的确切键名（onlyBuiltDependencies / pnpm.onlyBuiltDependencies），并只在一个声明处（pnpm-workspace.yaml）维护；禁止凭记忆发明配置键名或在多个清单文件间重复同一配置。（pnpm 构建依赖白名单配置写错位置和键名导致 CI 报错） `R-univ-g41f813`
- [ ] 写 Nix fixed-output fetcher（fetchPnpmDeps/fetchYarnDeps/fetchCargoDeps 等）时，必须把 fetcherVersion/hash/依赖管理器版本视为一个原子三元组一起更新；禁止只改其中一个字段就提交，且必须在 CI 中做无缓存冷构建验证 hash。（Nix fetchPnpmDeps fetcherVersion 未随 pnpmDeps 实现升级同步更新） `R-univ-g025ce8`
- [ ] 写 Nix derivation 时必须使用 nixpkgs 顶层的公开 API（如 pnpmConfigHook、fetchPnpmDeps），禁止通过 pkgs.<pkg>.<attr> 戳包内部属性；包/模块对接必须用 callPackage，禁止手写 import {inherit pkgs;} 传参；更换 fetcher 函数时必须把 hash 与 fetcherVersion 一起视为整体失效、重新计算。（Nix 打包直接引用 pkgs 内部属性且沿用旧 fetcher 的锁值，产生 eval 警告并埋下失效隐患） `R-univ-g59848d`
- [ ] 写发布用元数据（server.json、package.json、manifest 等）时必须先确认目标平台的字段长度/格式上限并在本地加校验；禁止把受限字段当自由文本堆砌详情。（注册表描述超出平台字段长度上限） `R-univ-g082fb1`
- [ ] 任何"本地改了配置/脚本后推 CI"的操作，推送前先 `git ls-files <修复文件>` 确认它进仓库了——尤其当修复落在历史 gitignore 覆盖的目录里（修复文件被 .gitignore 挡在仓库外（CI 永远拿不到） Gitignore Blocks Own Fix） `R-rust-g213ad3`
- [ ] 写 shell 脚本解析 JSON 时，必须用 jq（或等价解析器）按显式路径（如 '.Self.field // empty'）取值，禁止用 grep/head 正则匹配 JSON 字段；在 set -euo pipefail 脚本中写 `var=$(cmd)` 赋值时，必须确认失败路径会到达你自己写的错误检查分支而非被 set -e 静默终止；脚本依赖的任何外部工具必须显式加入安装/前置依赖清单，禁止因为本地交互会话里有就假设目标机器存在。（在 set -euo pipefail 下用 grep 解析 JSON 提取字段，无匹配时静默退出且可能取错记录） `R-univ-gf52d54`
- [ ] 升级构建工具或框架版本时，必须核对被依赖的配置/manifest 段在新版本中仍然生效（必要时读 changelog 并本地构建验证），禁止沿用可能被静默忽略的旧配置；部署产物缺失资源时必须在构建配置层修复，禁止用 CI 脚本对生成文件做 sed 文本补丁掩盖。（构建工具升级后静态资源注册方式失效，部署产物缺 CSS 且用 CI 脚本打补丁） `R-rust-g868a8c`
- [ ] 写 SPA 静态部署配置时必须把 base path / 初始化脚本放进构建工具的官方配置项，禁止在 CI 里用 sed/正则对构建产物做文本替换；任何构建后处理必须紧跟产物校验（grep/断言），否则 CI fail。（SPA 部署产物缺少路由初始化脚本与基础路径资源注入，依赖 CI 里 sed 后处理补救） `R-rust-g72dde8`
- [ ] 写 git 依赖时必须钉 rev/tag，禁止裸 git URL；生成 vendor/offline 配置时必须与 Cargo.toml 的依赖声明逐字段对齐；新增构建产物时必须同步更新发布/打包清单，禁止只写入不登记。（依赖必须钉死 rev，发布物必须包含全部派生产物） `R-rust-g0d4ad0`
- [ ] 写版本号等会被多处引用的字面量时必须提取为单一常量并显式派生不同格式，禁止在下载/安装/校验各处重复硬编码或事后用补丁注释掩盖格式不一致。（版本号以字面量散落在下载/安装/检测多处，且格式不一致（连字符 vs 下划线）） `R-univ-g6a45ca`
- [ ] 写 Dockerfile 时必须记住 ARG 是 per-stage 作用域：FROM 之后每个用到某 ARG 的 stage 必须重新声明它；禁止假设 FROM 前声明的 ARG 在所有 stage 中可见。（Dockerfile 多阶段/多 FROM 构建中 ARG 在新 stage 作用域失效） `R-univ-g1105f4`
- [ ] 写固定版本（尤其 EOL 版本）的基础镜像 Dockerfile 时，必须同时处理对应版本的 apt 源（EOL 则切 archive 并关 Check-Valid-Until）；禁止假设默认软件源永久可用。（EOL 基础镜像构建未切换 archive 源导致 apt 解析失败） `R-univ-g16c42b`
- [ ] 写安装器/启动器脚本时，必须把将要由其他身份（SYSTEM、cron、service、容器）执行的命令解析为绝对路径，并在注册前以与目标环境相同的条件做一次导入/执行冒烟验证；禁止假设编写脚本时的 PATH、虚拟环境或已安装依赖在目标运行环境中同样存在。写“播种配置/部署文件”逻辑时，必须显式检查源与目标是否存在、只在目标缺失时写入，禁止静默假设前置步骤已发生或覆盖已有用户配置。（安装脚本以管理员交互环境假设 SYSTEM 运行时环境：PATH、依赖与部署完整性均未验证） `R-univ-g0902fc`
- [ ] 写 shell 脚本 source 第三方/用户提供的文件时，必须在 source 返回后立即恢复脚本依赖的 shell 选项（set -eu 等），禁止假设被 source 代码不会修改全局 shell 状态；能在子进程里跑的就用子进程隔离。（sourced step 关闭 shell 选项后污染 entrypoint 后续步骤） `R-univ-g108ea0`
- [ ] 写 feature-flag/开关的关闭分支时，必须把它当作输出集合的过滤器（关闭 => 被禁用项不得出现在任何返回数据中），禁止只在开启路径加逻辑而让关闭路径复用未过滤的原始数据。（开关关闭时应过滤而非仅跳过相关条件，避免残留数据被误当作门禁） `R-rust-gaf57ba`
- [ ] 写支持 no_std 的 crate 时必须给依赖加 `default-features = false` 并通过自身的 feature 显式转发依赖的 std feature（`std = ["dep/std"]`）；禁止把仅在某个 feature 下使用的符号写进无条件 `use`，必须加 `#[cfg(feature = ...)]` 门控。（no_std crate 依赖未关 default-features，未用导入未按 feature 门控） `R-rust-g1140d1`
- [ ] 写派生清单（MANIFEST/lockfile/index）时必须用生成脚本重建或用规范序列化工具（jq/prettier）写回，禁止手工编辑并直接提交；凡修改 JSON 文件必须保证以换行符结尾且键序缩进与仓库既有格式一致。（手工编辑生成的 MANIFEST 导致版本/描述漂移与 EOF 缺换行） `R-univ-g003d60`
- [ ] 写许可证、版权等法律性元数据时必须从仓库内的权威文件（LICENSE、package.json 的 license 字段）读取或引用，禁止凭记忆填入许可证名称。同一事实出现多份副本时必须用生成器派生并在 CI 校验一致性，禁止在多处手写。（许可证元数据凭记忆填写，与 LICENSE/package.json 等权威声明文件不一致） `R-univ-ge13fd5`
- [ ] 写 Dockerfile 新增 COPY/ADD 时必须检查 .dockerignore 及同类 ignore 文件（.gitignore、.npmignore）是否排除了目标路径，禁止只改一侧的隐式契约文件。（.dockerignore 白名单与 Dockerfile COPY 不同步导致发布构建失败） `R-univ-g37b75a`
- [ ] 写安装/升级脚本时必须把所有可失败的步骤（下载、校验、写入、备份）放在停服务/覆盖生产文件之前完成，停服务后只做 rename；禁止按模板重写配置文件而不解析旧文件中会丢失的用户自定义项并提示或拒绝；在 POSIX shell 中依赖 EXIT trap 清理时必须先 `trap 'exit 1' HUP INT TERM` 把信号转成退出。（安装器先停服务再下载/写入，中断与磁盘满会让服务停在残缺状态且静默重置用户手改配置） `R-univ-g8d9289`
- [ ] 写包管理器依赖声明时，凡涉及 checksum/完整性校验的外部依赖必须固定精确版本并纳入自动升级/验证流程；禁止长期停留在模糊大版本（如 x.y 不带补丁号）或过期版本上。（Chocolatey 依赖固定模糊版本号导致 checksum mismatch） `R-univ-ga8ce31`
- [ ] 写安装/部署脚本时必须以对最终交付物和运行状态的成功验证结尾，禁止把部署步骤留给"next steps"提示或用 `|| true` 吞掉关键失败。（安装脚本只准备环境不交付产物，声明成功但服务从未安装） `R-univ-g078d3a`
- [ ] 写'移除依赖 pin/override/lockfile 变更'的提交时，必须先在无 node_modules 的干净环境从零安装并构建；禁止把'现有依赖树下的构建通过'当作移除 pin 的安全性证据。（移除原生 addon 依赖 override 后，脏 node_modules 让 CI 全绿但干净安装才炸） `R-univ-gb47e08`
- [ ] 写多包仓库的示例/子包时必须让依赖版本走单一来源（workspace 协议或 catalog），禁止在各 package.json 里手写精确版本号；改依赖版本时必须同步全部 package.json 并验证。（示例项目依赖版本漂移且 CI 只校验根包） `R-univ-g268d69`
- [ ] 写版本号/常量副本时必须从单一事实源（package.json/Cargo.toml 等）派生，禁止在第二个文件里手抄一份通用命名的常量；守卫校验必须放在 CI 或所有执行路径上，禁止只塞进可选的 check 子命令。（硬编码的通用名 version 常量与包版本重复维护，导致发布通知循环触发） `R-univ-g5c168f`
- [ ] 写 Cargo.toml 的 dependency features 时，必须逐条对照代码里实际 import 的 feature-gated 模块路径，声明齐全；禁止假设 workspace 里其他 crate 会补齐缺失的 feature。（workspace 联合构建掩盖了单 crate 的 feature 依赖缺失） `R-rust-g422cb3`
- [ ] 写 Dockerfile/启动脚本时必须只安装代码当前实际调用的依赖；禁止在架构重构后保留旧方案的安装、env 和启动分支——删功能必须连带删它的 infra 依赖。（Dockerfile 里保留了架构转向前的旧依赖栈（Playwright/Xvfb/VNC），拖垮生产镜像构建） `R-univ-gc30588`
- [ ] 写 Cargo.toml 可选依赖时必须用 dep: 语法显式引用，禁止依赖与依赖同名的隐式 feature 联动；依赖是否启用必须挂在编译器 cfg（如 panic = "unwind"）而非业务 feature 上；变更 feature 语义时必须在 CI 中对每个 cfg 组合（含 panic=abort）各跑一次构建。（feature 门控依赖必须用 cfg(panic="...") 等编译器已知 cfg，且不能隐式依赖 feature 同名联动） `R-rust-g9a0e50`
- [ ] 写 `#[cfg]` 条件取反或重组 feature 门控时，必须按德摩根律展开补集（not(all(A,B)) = any(not(A),not(B))），并用 CI 对每个 feature 组合跑 `cargo check`；禁止只验证当前启用的 feature 组合就宣布修复完成。（cfg 条件互补重写时遗漏另一分支，导致默认 feature 组合下模块消失） `R-rust-g567d69`
- [ ] 写 Cargo.toml 的 optional/target 依赖门控时，必须让 cfg 谓词与源码中 #[cfg] 分支使用的条件完全一致；禁止用某个 umbrella feature（如 nightly）间接代表另一个 feature 的存在与否。凡是有多种 feature/panic 配置组合的 crate，必须为每个关键组合提供编译型 example 或 CI matrix。（依赖被 cfg(feature) 门控，但未考虑 panic=abort 等编译配置，导致默认构建链接不需要的依赖） `R-rust-g8cff10`
- [ ] 写跨平台构建配置时，必须把共享 profile/manifest 的默认值设为'错误时只损失体积或性能而非功能'的安全值，再由按平台的构建代码注入覆盖；禁止为修单一平台的问题直接改全局共享配置值。（按平台覆盖 Cargo panic 策略：profile 用统一值修平台特有崩溃会牺牲其他平台） `R-rust-gcd9b39`
- [ ] 写 cargo/npm/pip 等工具的仓库级配置文件时，必须只包含对所有环境（CI、其他开发者）都成立的配置；禁止把 registry mirror、proxy、本地路径等个人环境配置提交进版本库——这类配置放用户级配置文件（如 ~/.cargo/config.toml）。（本地镜像配置（.cargo/config.toml registry mirror）被提交进仓库，覆盖 CI 的官方 registry） `R-rust-g44e5c4`
- [ ] 写构建/配置开关时必须把'开关只影响新生成物、不影响已有产物'当作默认假设；禁止只加属性/开关就认为问题解决，必须显式清理或验证输出目录中不残留旧文件。（构建属性只能禁止生成产物，不能清理已有产物） `R-univ-g0fdae3`
- [ ] 写安装器前置条件（bal:Condition、LaunchCondition 等互斥检查）时必须对“bundle 已安装/维护模式”加豁免（如 OR WixBundleInstalled），禁止让同一条件无差别拦截首次安装和卸载/升级路径。（安装器状态互斥条件必须豁免“已安装后的卸载/维护模式”） `R-univ-g5d4477`
- [ ] 写互斥/防重复安装的守卫条件时，必须同时覆盖'全新安装'和'维护/卸载'两种模式并给后者加显式豁免（如 WixBundleInstalled）；禁止把只适用于首次安装的条件作用于所有安装模式。（安装器互斥条件未豁免维护模式，导致混合安装范围下卸载死锁） `R-univ-g8c8320`
- [ ] 写 CI/发布流水线的版本号或编号逻辑时，默认路径必须选无状态固定值，禁止把依赖计数器/日期等有限资源自动派生的逻辑设为 fallback；给这类脚本补测试时必须包含'序列/计数器耗尽后仍成功'的用例。（CI 自动构建缺省走动态日期派生版本号，序列耗尽打红 CI，应改为固定 train 版本） `R-univ-gfebb41`
- [ ] 写构建钩子/CI 脚本里的文件遍历时，必须用工具提供的绝对根路径（如 installer.sandbox.root、$CI_PROJECT_DIR、脚本自身路径）锚定 glob 或 find，禁止裸相对路径；当循环预期至少处理一个文件时，必须对空结果显式报错，禁止静默跳过。（构建钩子脚本中的相对路径 glob 在不同工作目录下静默命中 0 个文件） `R-univ-g31130d`
- [ ] 写文档/示例配置时，凡是会随版本、环境、安装位置变化的值，必须用占位符并注明取值来源，禁止硬编码具体版本号或路径；发布检查必须包含"全仓搜索旧版本字符串"一步。（文档中的示例配置值硬编码旧版本号，随发布更新被遗忘而失真） `R-univ-g69acb9`
- [ ] 写部署配置（wrangler.toml、vercel.json、fly.toml 等）中的项目/资源标识符时，必须照抄云平台控制台中已创建资源的真实名称，禁止按本地仓库命名习惯自造；重命名这类字段时必须先确认外部平台侧的对应名称。（wrangler.toml 的 name 必须与 Cloudflare Pages 项目名一致，改名会部署到不存在的项目） `R-univ-gb041b4`
- [ ] 写 Dockerfile 时必须用显式 ARG 变量锚定所有 WORKDIR/cd/COPY 路径，禁止依赖裸相对路径（如 cd ..）表达跨 context 的目录关系；修改 docker-compose 的 build context 或 env 文件名时必须同步检查 Dockerfile 路径和调用命令中的 --env-file。（Dockerfile 构建上下文与 WORKDIR 相对路径脱节导致构建/部署失败） `R-univ-gdc7bdb`
- [ ] 写容器编排文件时，必须逐一核对应用启动脚本/代码读取的每个环境变量，并在 compose 中用 env_file 或 environment 显式注入；禁止只提交 .env 文件而不在编排里引用它。（docker-compose 服务缺少 env_file，容器内读不到环境变量） `R-univ-g60186f`
- [ ] 写 CI 配置中的字符串枚举（环境名、平台名）时必须让机器在运行时校验取值合法性，禁止只把合法值写在 description/注释里、而 default 和调用方各自硬编码。（CI 流水线引用了已废弃的环境枚举值 staging，环境名在多文件间靠注释/文案硬编码同步） `R-univ-g69b4e4`
- [ ] 写脚本修改源码/配置文件时必须兼容所有合法的书写变体（如单双引号、空白），并在每个有副作用的替换/写入命令后立即验证结果，禁止假设 sed/替换'没报错就是成功了'。（sed 正则硬编码引号风格导致版本戳写失败且无失败检测） `R-univ-gea994d`
- [ ] 写仓库 URL、clone 命令、badge、homepage 时必须从单一权威来源（Cargo.toml / git remote / CI 变量）派生或校验，禁止在文档和站点里手写硬编码的完整仓库 URL 字面量。（仓库元数据/文档中的 GitHub 用户名 URL 过期未随账号迁移更新） `R-univ-gf9328c`
- [ ] 写 .gitignore 新增条目时，必须先用 `git ls-files <dir>` 检查该目录是否已有文件被跟踪——已跟踪文件必须显式 `git rm --cached`，禁止以为加 ignore 行就能让文件离开版本库；引入任何会生成本地状态目录的工具（agent 记忆、缓存、session 文件）时，必须在第一次提交前先配置 ignore，而不是事后补救。（Agent/工具本地状态目录 (.serena/) 被 gitignore 前就已提交进正常分支） `R-univ-g63d2c1`
- [ ] 写依赖声明时必须把实际需要的最低补丁版本写进版本下界（如 "0.2.14" 而非 "0.2"），禁止用 CI 里的版本钉扎（--precise/pin）来替代 manifest 的版本约束——下游用户看不到你的 CI。（依赖最小版本边界声明过低：semver 范围未包含实际需要的补丁版本） `R-rust-g37feb2`
- [ ] 写 CI/构建配置时必须让每个构建目标有独立的输出目录，禁止多个构建流程写入会被 build 工具清空的共享目录；在 GitHub Actions 中生成含版本/commit 信息产物时必须显式设置 checkout ref 为 PR head sha，禁止依赖默认 merge commit。（CI 构建产物写入共享目录 book/ 被 mdbook 清空，且 PR 构建的是 merge commit 而非 head commit） `R-univ-g7612f7`
- [ ] 写 YAML/JSON/TOML 等缩进敏感的配置文件时，必须以语法节点为单位增删，禁止按视觉行块整段复制/删除；每次修改后必须重新解析校验目标键和它的兄弟键都完整存在。（RTD 配置删除字段时误删了兄弟键） `R-univ-g83c207`
- [ ] 写外部命令封装（wrapper）时必须显式钉死影响语义的关键 flag，禁止依赖用户全局配置或环境变量决定封装函数的行为。（封装外部命令时必须显式钉死关键参数，不能依赖继承的 git 配置） `R-univ-gbb4e67`
- [ ] 写 pre/post hook 或清理类 shell 命令时必须假设目标服务可能未运行，幂等的 stop/cleanup 必须 `|| true` 兜底；禁止让非关键前置步骤的非零退出码中断主流程。（外部命令 hook 的退出码未兜底：被管理的 nginx 可能没在跑，stop 失败即中止证书签发） `R-univ-gf306fb`
- [ ] 写需要出现在多个文件里的同一配置值时，必须抽成单一常量/变量或由脚本生成副本，禁止把同一字面量手工粘贴到多个文件后再逐个微调；改完后必须用 diff/grep 比对所有副本一致。（同一行配置手工复制到多个文件，最后一个抄错 TLD（protonmail.sh ≠ protonmail.ch）） `R-univ-g266490`
- [ ] 写跨 OS 版本分叉的安装脚本时，必须为每个分支选择该版本原生的包管理器（el8+ 用 dnf，勿沿用 rpm/yum 直装）；禁止在同一 else 分支只改版本号字符串而复制上一分支的命令。（RHEL8 分支上用 rpm -iUh 安装 repo 包导致依赖解析失败，应改用发行版包管理器） `R-univ-g0efa2c`
- [ ] 写 CI/Dockerfile 校验构建必需文件时必须让缺失直接 fail-fast（优先用 COPY/test 而非 echo 警告），禁止给关键输入校验加 continue-on-error、|| true 或 2>/dev/null 吞错。（Docker 构建上下文缺关键数据文件时静默降级而非硬失败） `R-univ-g681254`
- [ ] 写 CI 发布流水线时，必须让关键构建/打包步骤在 PR 上以'构建但不发布'的方式预演，禁止把整条链路的首次执行留到打 tag；发布脚本里的产物名、镜像 tag 必须从单一配置/变量推导，禁止在多处硬编码字符串副本。（发布流水线只在打 tag 时才第一次真正运行：生产 Docker 构建与发布打包从未被 CI 预演） `R-univ-ga44c42`
- [ ] 写部署文档时，docker run 示例必须与 compose 文件的运行参数（namespace 挂载、环境变量）逐项一致，且从同一来源生成或校验；禁止给容器环境变量使用 USER/SERVER/PATH 等与 shell 或常见工具冲突的裸变量名，必须加项目前缀。（Docker client 部署文档缺 --pid=host 导致容器内无法读取宿主进程数） `R-univ-gae4d15`
- [ ] 写 Cargo.toml 的显式 [[bin]]/[[test]]/[[bench]] 声明前必须确认对应源文件已在仓库中；禁止删除或未提交 src/bin 下的文件时保留 manifest 中的对应 target 段。（Cargo.toml 声明了不存在的 [[bin]] 目标导致构建失败） `R-rust-geb9ad8`
- [ ] 写任务运行器（mise/just/tox等）的环境配置时，必须把工具链选择变量（解释器、版本偏好）放在需要它的最小作用域（task/job 级 env），禁止在全局 [env] 段设置会影响多个消费者的解释器偏好。（工具链环境变量全局设置污染所有下游任务） `R-univ-gd595be`
- [ ] 写依赖声明时必须优先用官方 registry 的具名版本；禁止把依赖 pin 到个人账号的 fork git 仓库，确需 git 源时必须 pin 到组织仓库的具体 rev。（不要在依赖声明里 pin 个人 fork 的 git 仓库） `R-univ-ga08e14`
- [ ] 写带 bundled C/C++ 依赖的 Rust 项目时，必须先确认所有发布 target（尤其 musl/交叉编译）是否可用，不可用就用 target-specific dependency 加统一 cfg 门控；禁止在 CI 里通过安装编译器工具链去硬救不可移植的原生依赖。（C 依赖库默认无差别编入所有 target，musl 交叉编译才炸） `R-rust-gd21194`
- [ ] 写 Dockerfile 时必须对每个 COPY 进镜像且运行时被非构建用户访问的目录显式 chmod（含遍历位 x），禁止只 chmod 代码文件；涉及容器化交付时必须加一条 CI 步骤真实 docker run 验证运行态权限，禁止只 docker build。（Dockerfile COPY 进 /opt 的只读配置目录未设置可执行/遍历权限，且缺少镜像构建后权限验证） `R-univ-g6d39eb`
- [ ] 写 Dockerfile 时必须在安装任何语言级依赖（pip/npm/cargo/gem）之前安装系统级依赖和编译工具链；禁止 apt-get install 不带 -y，禁止把 update 和 install 拆成多条 RUN 造成缓存与层数浪费。（Dockerfile 中系统依赖安装在 pip install 之后，导致构建期缺 gcc/ffmpeg） `R-univ-g050484`
- [ ] 写环境变量名时必须全大写 SNAKE_CASE 并声明为单一常量供代码和测试引用，禁止以字面量分散硬编码、禁止用包名小写直接拼 `_ENV` 后缀。（环境变量名按项目名机械拼出混合大小写，且代码/文档各自硬编码字符串导致漂移） `R-rust-g402cbc`
- [ ] 写 Dockerfile/CI 时必须把基础镜像锁定到补丁级版本 tag（最好带 digest），禁止使用 latest、major-only 或 minor-only 等浮动 tag 来定义可复现环境。（Dockerfile 基础镜像使用浮动 tag 导致上游更新时构建/运行时悄悄漂移） `R-univ-g12dcdc`
- [ ] 写 Debian 打包依赖（shlibs、控制文件版本约束）时，最低版本必须加 ~ 后缀（>= X.Y.Z~）；禁止直接照抄上游 release tag 作为 dpkg 版本约束。（Debian shlibs 依赖版本约束缺少 ~ 后缀导致严格版本比较） `R-univ-gc52da1`
- [ ] 写多文件发布元数据（VERSION、契约 JSON、README badge）时，必须确立单一来源并用 CI parity 校验所有副本；禁止在 PR 里只手动改其中一处版本号。（版本号散落在多份契约/文档文件中导致发布时状态不同步） `R-univ-g65e9b7`
- [ ] 写复制粘贴生成的安装/部署函数时，必须把服务名、路径等可变标识符提取为局部变量并只声明一次，禁止在函数体内硬编码来自模板的具体名字。（复制粘贴函数模板后未替换其中的服务名，systemctl enable 目标错误） `R-univ-g4d3f30`
- [ ] 写打包/安装清单里的最低依赖版本时，必须从构建产物实际推导（如 ELF 符号版本），或硬编码时注明推导来源并加 CI 校验；禁止把支持矩阵、发行版 glibc 版本等策略性数字直接抄成依赖约束。（打包依赖版本号抄支持矩阵下限，而不是产物实际需要的最低 glibc 符号版本） `R-univ-g58a7c2`
- [ ] 写包依赖版本约束时必须以产物实际依赖的符号/ABI 或最低支持目标平台为准，禁止照抄当前构建机环境的库版本；无法确定时取已验证的最低值而不是猜一个高版本。（Deb 依赖版本约束按构建机环境随手写，未取实际最小需求） `R-univ-g4ff7a1`
- [ ] 写 CI 的 apt/pip/curl 等网络依赖安装步骤时必须加 Acquire::Retries、Acquire timeout 和有界的重试循环（失败后清理缓存），禁止裸跑一条 `apt-get update && apt-get install` 长命令；为发版专用的 workflow 必须先在普通 PR/手动触发上跑通，禁止让首次执行发生在正式发版时。（CI 中 apt 安装步骤无重试/超时机制，导致发布流水线因网络抖动随机失败） `R-univ-g541477`
- [ ] 修改某个配置/机制的实现方式时，必须全局搜索并同步更新所有描述该机制的注释和文档；禁止只改生效代码而不改引用它的说明文字。（配置注释描述的实现方式与实际调用方式脱节（文档漂移）） `R-univ-g96fed4`
- [ ] 写 shell 逐行读取文件用于精确比较时，必须先剥离行尾 \r（${var%$'\r'} 或预处理 dos2unix），禁止假设行尾永远是 LF；跨平台仓库中的脚本要对 CRLF 输入显式防御。（校验脚本按行读取输入未剥离 CR，CRLF 文件导致 grep 精确匹配失败） `R-univ-gcc0764`
- [ ] 修改 Cargo.toml 或依赖锁、且新依赖涉及 *-sys crate 或系统 C 库时，必须在同一提交里同步更新打包清单（nix derivation、Dockerfile、CI 安装包步骤）并跑一次干净环境构建；禁止只在本地已装好系统库的环境里验证通过就合入。（新增依赖 C 系统库的 crate 后未同步更新打包声明的 nativeBuildInputs/buildInputs） `R-rust-g6df447`
- [ ] 写 Rust workspace 时必须给每个成员加 `[lints] workspace = true`；配置 Dependabot 自动更新时必须把 semver-major 从组里排除（单独出 PR 或 ignore）；改 Cargo.toml 依赖时禁止不同步提交 Cargo.lock。（Workspace 成员缺 lints 继承 + Dependabot 组不隔离 major + Cargo.lock 漂移） `R-rust-g7c53e8`
- [ ] 设计 env-var→config-path 映射时，禁止把键名中合法出现的字符（如 `_`）同时用作层级分隔符；必须用无歧义分隔符（如 `__`），并且必须让『覆盖变量匹配不到任何配置键』成为显式错误或告警，禁止静默丢弃。（环境变量分层分隔符与键名内下划线冲突，覆盖静默失效或加载失败） `R-rust-g458091`
- [ ] 写平台/包管理相关脚本时，必须通过包管理器的查询命令（brew --prefix、pkg-config 等）解析路径，禁止硬编码任何含架构或发行版特征的绝对路径（如 /opt/homebrew）；给硬编码路径加存在性检查不算兼容性处理。（安装/构建脚本中硬编码平台相关绝对路径导致特定架构失效） `R-univ-gfe3bf3`
- [ ] 写跨平台 shell 脚本时必须显式处理 GNU/BSD 工具差异（或选用 python 等可移植实现），禁止只在单一 OS 上验证就交付；凡有'源文件 → 生成产物'关系时必须从源生成，禁止手改产物。（构建脚本依赖 GNU/macOS 特有工具行为，未在目标平台实测） `R-univ-gb8385e`
- [ ] 写版本比较/更新决策逻辑时必须把'当前版本、构建类型、构建 id'作为函数参数注入，禁止在决策函数内部直接读编译期常量或全局 build_info；更新器替换二进制或跑安装器之前，必须先把需要跨安装保留的用户意图落盘，禁止依赖安装器不动你的配置。（更新通道决策硬编码编译期 build_info，导致预览通道拿不到更新的稳定版） `R-rust-gfa7364`
- [ ] 写条件编译约束或环境合法性校验时，必须使用语言提供的一等机制（Rust 用顶层 compile_error!），禁止用制造编译副作用的间接模块/占位文件来传递错误信息。（特性组合约束应直接用 compile_error! 而非间接宏模块） `R-rust-g99876c`
- [ ] 写 #[cfg_attr(docsrs, doc(cfg(...)))] 时必须把谓词逐字符与对应的 #[cfg(...)] 保持一致，禁止凭记忆或复制邻近条目近似填写；提交前用 cargo doc 验证 docs.rs 标注。（cfg 与 doc(cfg) 条件不一致导致 docs.rs 特性标注失真） `R-rust-g255bbe`
- [ ] 写部署/安装器/进程清理逻辑引用应用二进制或资源路径时，必须把路径视为跨模块契约：框架迁移或输出布局变更的 PR 必须全文搜索所有硬编码副本（进程名列表、WXS/WiX 目录定义、生成脚本 depsPath）并同步更新；禁止只改应用代码就提交。（框架迁移后硬编码的部署路径/进程名未同步更新，导致安装器与清理逻辑引用不存在的资源） `R-cpp-g06b76f`
- [ ] 写部署/安装脚本时必须先验证 git ref（tag/分支/SHA）在远端真实存在再写入，且必须锁定不可变引用（tag 或 SHA）；禁止在克隆失败后用'去掉版本锁定'来修复。（部署脚本硬编码不存在的 git 分支，修复方式却是去掉版本锁定而非改对引用） `R-univ-g06ca91`
- [ ] 写 CI/bot 配置（dependabot、renovate、workflows）时，必须让其中引用的每个路径在 CI 里做存在性校验（guard step），禁止只靠'工具会自己报错'的假设；仓库根的 manifest 移动时必须全局搜索引用它的配置文件并同步更新。（Dependabot directory 指向不存在 Cargo.toml 的路径，依赖更新静默失效数月） `R-rust-g3da910`
- [ ] 写 Rust 项目的 .gitignore 时必须先确认是 binary 还是 library crate：binary 必须提交 Cargo.lock，禁止照抄模板把 Cargo.lock 忽略掉。同理，任何 lockfile（package-lock.json、Cargo.lock、go.sum）忽略与否必须由项目类型决定，不能默认。（应用程序仓库误把 Cargo.lock 加入 .gitignore，导致构建不可复现） `R-rust-g227782`

## config, release, security
- [ ] 写 Terraform local-exec / shell 命令字符串时，必须把用户可控变量通过 environment 块传入（command 里引用 $VAR），禁止把 var 插值直接拼进 command 字符串；所有进入 shell 的字符串变量必须配 allowlist 正则 validation。（Terraform local-exec 把变量插值进 shell 命令字符串导致命令注入） `R-univ-g3dcc8c`
- [ ] 写依赖自动升级（Renovate/Dependabot）配置时，必须与包管理器的供应链策略（minimumReleaseAge、registry 白名单等）逐项对齐；禁止只在消费端设置安全门禁而让升级机器人绕过它。（自动依赖升级绕过发布延迟门禁） `R-univ-gdab70a`
- [ ] 写 Dockerfile/构建脚本时，遇到需要改上游包内容的情况，必须先检查上游是否已修复并优先升级包/版本，禁止用 sed/grep 之类文本工具硬编码修改上游文件且不留移除条件。（手工 sed 禁用 CA 证书代替升级 ca-certificates，上游修复后变成永久冗余配置） `R-univ-g79881e`
- [ ] 写涉及信任库/凭据/权限的安全修复时，必须在同一步骤里加'存在即失败'的验证断言；禁止用 sed/正则文本手术替代删除或包版本升级，禁止把修复正确性寄托在 base image 的包版本时序上。（Docker 镜像里用 sed 篡改信任库来处置 CA 失信，且无任何构建后验证） `R-univ-gdcd15c`
- [ ] 写死外部产物的校验和/版本 pin 时，必须同时添加一个 CI 校验步骤（定期实际下载并校验），禁止假设 release 资产永久不可变；升级版本号时禁止只改哈希而不考虑其会再次过期。（Dockerfile 中硬编码的上游二进制 SHA256 会随上游同版本重发布而过期，且只有 docker build 才会暴露） `R-univ-gad4044`
- [ ] 在 CI 脚本中写涉及用户输入的 shell 命令时，必须通过 env: 传入并用引号引用变量，禁止把 `${{ inputs.* }}` 直接内插到 run 脚本里；写密钥/临时资源清理时必须用 trap EXIT，禁止依赖脚本末尾的顺序命令。（GitHub Actions 中用字符串插值嵌入 inputs 导致 shell 注入与密钥清理失败） `R-univ-g951e4b`
- [ ] 写配置豁免/例外条目时必须注明删除条件（issue、日期或验证命令），禁止留下无过期机制的'temporary'/'todo' 豁免；修复原因消失后立即删除该豁免。（依赖例外/豁免条目用完即删，避免成为永久性配置） `R-univ-g0e7ad9`
- [ ] 写安全扫描/审计类 CI 步骤时，必须信任工具退出码并用 step outcome 判成败，报告落盘一律用工具自带的 --output/--report 参数；禁止用 `|| true` 吞掉退出码、禁止用 grep/正则解析 JSON 输出来决定 pass/fail。（安全扫描 CI 用 `|| true` 吞掉失败并用 grep 手工解析 JSON，导致漏洞不阻断） `R-univ-g20884e`
- [ ] 写发布/CI 脚本引用外部工具时必须用可被环境变量覆盖的默认入口（${VAR:-default}），禁止硬编码绝对路径、用户名或内网 IP；调用签名/公证/上传等外部网络服务时必须做有界重试并校验重试参数，禁止单次调用视为必成功。（发布流水线硬编码远程签名入口且对外部服务零重试） `R-univ-g5790a9`
- [ ] 写静态部署目录（无构建步骤的 assets/dist/public 目录）时，必须在目录内声明排除文件（.assetsignore 或白名单），禁止把内部文档、笔记、临时文件裸放在其中且不做清单校验。（Deployment asset dir ships internal docs when only excluded via platform config） `R-univ-g80a7a3`
- [ ] 写 Dockerfile 时必须假设任何层写入的文件永久随镜像分发，禁止依赖后续层的 rm 清理缓存、日志或临时文件；发布镜像前必须在 CI 中逐层扫描禁止文件与密钥，而不是只检查最终文件系统。（Docker 缓存文件永久留在镜像层：后期 RUN rm 删不掉，必须不生成或同层删除并自动校验层内容） `R-univ-g9db16d`
- [ ] 写无编译器的最小化镜像里的依赖安装时，必须用 --only-binary 加版本上限（如 'pkg>=x,<y'）把解析约束到有预编译 wheel 的版本线，禁止裸写包名让 pip 自由解析到 source-only 最新版。写镜像漏洞扫描 CI 时，必须从第一天就配置带作用域和理由的结构化豁免文件，禁止让门禁对所有传递/vendored 依赖无条件报警。（Docker 镜像内无编译器环境下 pip 解析到 source-only 新版本导致构建失败，且漏洞门禁缺少带理由的豁免机制） `R-univ-gd6715e`
- [ ] 写涉及安全/合规/品牌等不可逆发布的流程时，必须把检查做成自动门禁（pre-commit、构建前置、部署前置），禁止依赖人工记得运行或依赖存在豁免路径的检查覆盖被豁免的文件类别。（用人工纪律替代结构性校验，导致同一类错误重复发生） `R-univ-gbae55f`
- [ ] 写或改任何依赖清单/锁文件时必须同时在 CI 加入对应生态的漏洞审计门禁（cargo audit、npm audit --audit-level=high、govulncheck 等），禁止只依赖人工 Dependabot 提醒。（依赖安全漏洞被动修复：缺 CI 门禁导致 CVE 只能事后手工补） `R-go-g119984`
- [ ] 写 Dockerfile 安装 Go/编译型工具时必须锁定确切版本；修复依赖漏洞时禁止只重跑 `go install @latest`，必须 `go get dep@fixed` 后从源码重建，并把发布产物（镜像 tag）与引用它的所有默认配置同步 bump。（镜像内二进制依赖上游源码构建，间接依赖漏洞未被补丁；需锁定版本并显式修补后重建） `R-go-g1539aa`
- [ ] 写安全/身份校验时必须先解析出目标字段再做全等比较（==/-cne），禁止用'不匹配某子串'（-notmatch/-notlike/includes）当否定断言。写安装器/CLI 等可静默运行的程序时，所有模态交互必须走支持静默模式的 API（如 SuppressibleMsgBox）或显式检查静默标志提前返回确定性结果，禁止裸调阻塞式对话框。（安装器交互分支未覆盖静默模式，签名校验用子串匹配放过仿冒组织名） `R-univ-g6011f6`
- [ ] 写依赖审计修复时，必须先确认告警工具读取的数据源（lockfile 文本、build graph 还是 manifest），再在同一个数据源上动手；禁止用某个审计工具的 ignore/注释去'解决'其他独立扫描器（Scorecard/OSV/audit）仍能读到的依赖条目。（用工具配置豁免清单号解决不了读 lockfile 的扫描器告警——必须让被扫依赖真正离开依赖图） `R-rust-gc82854`
- [ ] 加载 .env/环境文件时必须用字面量 KEY=VALUE 解析（或专用 dotenv 工具），禁止用 source/.（dot）/eval 加载任何非代码文件；同时禁止让配置文件能覆盖 PATH、NODE_OPTIONS、LD_* 等进程控制类变量。（Shell source of .env executes file contents as code） `R-univ-g169558`

## config, release, security, storage
- [ ] 写 staging/dev 环境配置时必须让所有资源 ID/标签留空或显式 staging 值，禁止内联任何 production 资源标识或占位符（REPLACE_WITH_*）进入可部署配置；凡涉及跨环境数据复制的代码，必须加运行时断言：非 production 环境引用 production 资源时直接抛错。（staging 配置默认值指向 production 资源，环境隔离靠约定而非守卫） `R-univ-g128bb8`

## config, release, storage
- [ ] 写"执行外部进程/容器里的迁移或脚本"的代码时，必须在执行前比对执行器可见的输入集（文件名+内容哈希）与调用方期望集，并在执行后用独立通道验证后置条件（状态表/落库记录）；禁止把子进程 exit 0 单独当作升级或部署成功的依据，禁止跳过后置检查直接启动服务。（迁移成功只证明"它找到的都执行了"，不证明"它和代码一致"——升级前必须比对输入并验证后置条件） `R-univ-g045009`
- [ ] 写容器部署清单（compose/K8s manifest/Helm values）时，凡挂载持久卷的服务必须 pin 到精确版本 tag，禁止 :latest/:stable 等浮动 tag；破坏性大版本升级必须走'备份+数据副本验证'的显式文档步骤，禁止当作例行 pull。（有状态服务的容器镜像引用可变 tag（latest），上游发大版本导致存量卷加载失败、容器重启循环） `R-univ-g5ba316`
- [ ] 写生成产物（编码 blob、minified 代码）时必须由脚本从源文件生成并附校验和守卫测试，禁止手工编辑或让 formatter/linter 接触这类文件。（手改/工具污染 base64 生成产物导致字节级不一致） `R-univ-g12d96b`
- [ ] 写『重命名持久化资源/落盘文件』时，必须把对外标识名与存储名解耦成两个独立常量，并让读取端同时认新旧名；禁止只新增写路径而不给存量数据留兼容解析和改名失败的退路。凡是触发存量数据布局变更的改动，默认要附带幂等迁移 + 失败可回退的方案。（重命名落盘资源时必须把「对外标识名」与「存储名」解耦，并为存量数据写兼容解析 + 失败退路） `R-univ-g65586b`
- [ ] 给 GUI 或后台常驻进程配置日志时，release 构建必须只使用文件类 sink，禁止保留 stdout/console sink；集成自带默认日志的库（ORM/DB/HTTP 客户端）时必须显式调低其日志级别，禁止让逐条 INFO 日志直通全局 logger。（GUI Release 构建保留 stdout 日志 sink：管道灌满阻塞线程致应用卡死，强杀进程损坏 SQLite） `R-rust-g409c44`
- [ ] 写数据库连接配置时必须先确认框架已有对应的结构化字段（ssl_mode、pool 大小等），禁止在 DSN 里重复携带框架已管理的 query 参数；从云服务文档复制连接串前必须剥掉与本地 schema 重叠的部分。（数据库连接串里混入 query 参数导致托管平台解析失败） `R-univ-g202494`
- [ ] 写资源/数据文件路径时必须使用已纳入版本控制、不含空格的稳定相对路径，并在所有配置入口（默认值、env 样例、容器编排）保持同一路径；写 fallback 探测循环时禁止静默穿透，所有候选耗尽必须打日志或抛错。（数据文件路径硬编码且含空格/未版本化，导致 docker 部署与自动灌数据失败） `R-univ-g93016a`
- [ ] 写安装/部署/升级脚本时，必须把所有文件写入先落到本次运行独有的暂存路径，停服务后只做 rename；禁止在下载或写盘等可能失败的操作之前执行停服务、消耗一次性配额等不可逆动作；禁止用 command -v 判断 init 是否可用，必须用运行时标志（/run/systemd/system、/run/openrc/softlevel）。（安装脚本先停旧进程再写文件，中途失败导致服务停摆且磁盘满/未运行 init 场景无法提前退出） `R-univ-g434792`
- [ ] 写任何'由其他文件派生的清单/锁文件/代码生成物'时，必须在 CI 或守卫脚本里加入'重新生成后与提交版本比对'的一致性检查；禁止只依赖人工记得在发布前重新生成，也禁止 CI 只监控派生文件自身路径而不监控其来源文件。（衍生依赖清单（Flatpak sources、npm lockfile）不会随 Cargo.lock/package.json 自动同步，必须加漂移检查） `R-univ-g4e73e7`
- [ ] 写依赖升级（改动 Cargo.lock/package-lock 等锁文件）时，必须同时重新生成所有由它派生的清单文件（vendor 列表、sources.json 等）；禁止只改锁文件而让派生物停留在旧版本。（生成式清单文件（cargo-sources.json）随 lockfile 漂移后未同步再生成） `R-rust-g80af8e`
- [ ] 写资源保护阈值（磁盘/内存/配额）时必须用绝对单位（bytes/MB），禁止用百分比；重命名或改语义配置键时必须为旧键提供包含新旧键名与单位的解析错误提示，并在启动期校验绝对值不超过宿主实际容量。（磁盘水位阈值用百分比而非绝对字节预留，容量无关性被破坏） `R-rust-gc88c2e`
- [ ] 写 CI/容器里的工具安装时必须钉住具体版本（如 pnpm@9），禁止裸 install -g 不带版本号；写启动脚本时必须让 migrate/check-migrations 这类幂等命令无条件执行，禁止用文件或目录是否存在来代替工具自身的状态判断；选用 EOL 基础镜像时必须同时修复 apt 源。（Docker/CI 中未钉住工具版本且迁移被条件跳过，EOL 基础镜像源失效） `R-univ-g790b16`
- [ ] 写数据库迁移 DDL 时必须使用幂等形式（CREATE ... IF NOT EXISTS / DROP ... IF EXISTS），禁止假设迁移只会执行一次或依赖工具的执行记录；无法幂等的语句必须显式处理已存在的情况。（D1/SQL migration must be idempotent: bare CREATE INDEX breaks DBs predating the migrations journal） `R-univ-g02b213`
- [ ] 写 Dockerfile 时必须为每个 volume 挂载点在镜像内 mkdir -p 并设置运行用户可写权限，禁止只 chmod 父目录就假设子目录可写；写 docker-compose 时禁止启用注释掉的 volume 而不核对镜像内挂载点存在且权限正确。（Dockerfile 只 chmod 容器内目录，未在镜像中预建 volume 挂载点目录） `R-univ-ge59ce2`
- [ ] 解析构建工具生成的路径（OUT_DIR、CARGO_*、缓存目录等）时，必须用语义锚点（具名目录/特征文件）定位，禁止用 ancestors().nth(N) 或硬编码层级深度。凡依赖外部工具目录布局的代码，必须同时测试新旧两种已知布局。（通过固定祖先层级推导 OUT_DIR profile，在 Cargo 构建目录布局变化时静默失效） `R-rust-g6dbd51`
- [ ] 写配置文件中的文件/目录路径时，必须以打包脚本或常量定义的实际布局为准并加存在性校验，禁止凭记忆硬编码目录名；初始化/种子 SQL 必须只保留一份事实来源，禁止在文档中复制完整 SQL 副本。（配置文件中环境路径与实际部署目录不一致（config vs conf），且种子 SQL 在脚本与文档间漂移） `R-univ-g27e815`
- [ ] 写有状态服务的容器挂载时必须以该镜像当前版本的数据目录为准（查官方文档或显式设置 PGDATA/DATA_DIR 类变量），禁止在升级镜像大版本时沿用旧挂载路径而不核对。（Postgres 18 镜像 PGDATA 路径变更导致 volume 挂载点失配，数据不持久化） `R-univ-g0f1710`
- [ ] 写依赖迁移时必须先枚举旧库的语义契约（格式串、解析规则、时区/精度/序列化行为）并为每条契约写守卫测试，禁止只做 Cargo.toml 换名加调用点机械替换。（依赖迁移时用格式化/解析层兼容替代，禁止只在 Cargo.toml 换名字） `R-rust-gc26aa5`
- [ ] 写版本号、schema 版本、协议号等必须与外部发布状态对齐的常量时，必须从单一事实来源生成或用 CI 守卫测试校验，禁止手工硬编码依赖发布时人工同步。（版本号常量未随发布同步更新，自记录版本落后于实际发布版本） `R-univ-g44cb10`
- [ ] 写安装/流水线编排脚本时，必须用显式开关变量或步骤清单控制步骤启停，禁止用注释掉调用行的方式临时禁用步骤；对关键步骤（证书续期、定时任务、清理）必须留守卫测试断言其调用存在。（安装流程中被注释掉的步骤调用未随功能恢复，导致 cron 任务静默缺失） `R-univ-g996093`

## config, release, testing
- [ ] 移动测试到新 crate/模块时，必须同步迁移其 feature 声明、optional 依赖和 CI 触发规则，并在 PR 中对比迁移前后实际执行的测试数量；禁止只搬运源码后宣称'覆盖不变'。（移动测试代码到新 crate 时因依赖差异导致原覆盖静默失效） `R-rust-g969892`
- [ ] 写环境回退/容错脚本时必须统计改写/替换的命中数并在零命中时显式报警，禁止假设当前 runner/架构/镜像名是唯一合法变体；枚举环境变体时必须覆盖所有相关维度（架构、供应商、镜像源），禁止只按自己见过的环境写白名单。（环境假设硬编码进 CI 回退逻辑：镜像名和架构未枚举导致回退静默失效） `R-univ-g2ab743`
- [ ] 写'把验证委派给上游 CI/其他流水线'的逻辑时，必须为每类运行显式声明它证明什么（预览 vs 正确性证明），并用 (mode, verdict, 证据形态) 的白名单校验收据，默认拒绝；禁止用'本地命令存在'或'本地命令跑过且绿'来替代上游流水线的完成状态，也禁止让一个布尔标志隐式改变验证语义。（本地 scoped 选择器运行被误当作 CI 验证证据：admission 预览与验证证明被混为一谈） `R-rust-gac4d39`
- [ ] 写容器化/沙箱执行脚本时，凡代码新增读取外部文件或环境变量，必须同一次修改中把该变量加入 --env、把其所在目录加入 --mount，并加存在性/绝对路径的 fail-fast 校验；禁止假设宿主机测试通过就等于容器内可用。（发布 dry-run 容器未透传构建所需的 fixture 环境变量与挂载） `R-univ-g09f091`
- [ ] 写本地检查脚本（dev-check、pre-commit 等）时必须与 CI 逐字逐 flag 等价或由同一份配置生成，禁止在任一端独立增删检查或改参数；禁止任何 skip/降级路径以 exit 0 结束——工具缺失、依赖脚本不存在、断言数为零都必须视为失败；新增构建目标或平台时必须同时补 CI job、required-check 条目和非平凡产物断言，三者缺一不可。（本地检查脚本与 CI 检查集合漂移，'本地绿'不再蕴含 'CI 绿'） `R-univ-g43c59d`
- [ ] 写本地 pre-check/dev 脚本时必须逐字复用 CI 的命令和 flag（抽成单一来源变量），禁止静默 skip 缺失的工具链或自行增删检查项造成'本地绿≠CI绿'。（本地 dev 脚本与 CI 检查静默漂移：'绿了本地'不等于'绿了CI'） `R-univ-gc6635e`
- [ ] 写文档/教程中的代码示例时必须让每个示例通过编译或与源码签名做自动比对，禁止凭记忆虚构 API 或把危险配置（如 panic=abort、裸 unwrap 示范）当推荐写法而不加警示。写文档测试时必须包含断言，禁止只'跑到结尾'。（文档代码示例与真实 API 漂移：无机器校验的文档必然过时） `R-rust-g499037`
- [ ] 写派生数据（计数、索引、映射清单）时必须从单一事实来源生成或用 CI 守卫测试校验一致性，禁止在多个文档中手工硬编码聚合数字并靠人工记忆同步。（手工维护的计数与映射清单在删除实体后未同步更新，产生文档/配置与实际的偏差） `R-univ-gdf91ad`
- [ ] 写『新增子项目/目录』时必须同步更新所有登记该路径的清单文件（白名单、lint 覆盖、workspace 成员）并在同一次提交里重生成 auto-generated 文件；禁止只提交新文件而跳过 `generate`/`verify` 步骤。（新增子项目目录时未同步工具链清单文件与自动生成产物） `R-univ-ged81fd`

## config, release, ui
- [ ] 生成的任何产物若可能被非浏览器工具消费，必须只用自包含、离线可渲染的特性，禁止 @import 远程资源和依赖高阶 CSS 能力。多步转换必须封装成'一条命令内部完成前置步骤'，禁止把'记得先跑 X'写在文档流程里指望人执行。（SVG 依赖网络资源与非浏览器渲染器不支持的 CSS var()，导致 PNG 转换离线不可用且颜色丢失） `R-univ-gbe3830`
- [ ] 写指向由环境变量/feature flag 条件启用的路由的链接时，必须让链接渲染条件复用同一个 flag（共享常量或组件），禁止把路由路径写成裸字符串字面量；同时 CI 必须包含内部链接完整性检查。（硬编码内部链接指向受环境开关控制的路由，生产环境 404） `R-univ-g08b138`
- [ ] 写 Tauri v2 应用的 Cargo.toml 时必须声明 [features] default = ["custom-protocol"] 并转发到 tauri/custom-protocol，禁止只依赖脚手架默认而手写精简后的 manifest；修 Linux WebKitGTK 渲染崩溃时，禁止把 env::set_var 放在 GUI 初始化之后。（Tauri 自建 Cargo 项目缺 default custom-protocol feature，release 产物白屏） `R-rust-g5b33e0`
- [ ] 写桌面应用（Tauri/Electron）启动逻辑时必须显式创建窗口并处理创建失败（重试+落盘诊断日志），禁止依赖框架隐式自动建窗而不捕获失败；凡涉及开机自启/后台拉起的入口必须考虑非交互桌面会话场景。（Tauri 多窗口应用盲信自动建窗，窗口创建失败时无诊断且无重试） `R-rust-gb2e02b`
- [ ] 在模板/HTML 里写第三方依赖的 CDN URL 时，禁止手写版本字面量；必须从构建配置注入版本，或添加 CI 守卫测试比对所有出现该依赖名的版本号一致。（外部 CDN 引入的编辑器版本与 package.json 依赖版本漂移） `R-univ-gbf207a`
- [ ] 写平台/渲染层 workaround 时必须放进对应部署目标的配置（manifest、launcher、service 文件），禁止在 main/入口代码里无条件 std::env::set_var 硬编码。（沙箱化 GUI 应用在代码里硬编码环境变量修补渲染器崩溃，应放到打包清单 finish-args） `R-rust-g2977c2`

## config, security
- [ ] 写随机字符集/密码生成器时必须先枚举该值最终被拼入的字符串格式的全部分隔符并从字符集排除（优先用格式语法推导而非人工补漏），禁止只按"可打印 ASCII"这类局部标准选取；为生成器补一条往返解析守卫测试。（生成字符集时未排除下游格式中的分隔符字符） `R-rust-g6cbf78`
- [ ] 写 Ansible（或任何声明式编排）时，禁止用 ignore_errors / broad catch-all 吞掉失败；必须用 failed_when 精确声明哪些失败是预期内的，并用模块替代 shell 命令。同理在通用代码里禁止裸 except: pass，必须 narrow 异常类型并注释原因。（用 ignore_errors 吞掉所有失败，而不是用 failed_when 精确声明“允许失败的语义”） `R-univ-g1847fc`
- [ ] 写 Dockerfile 或容器入口时，凡是以 --cap-drop=all（或大量裁剪 capabilities）运行，禁止用 chown 把应用自身的可执行文件/代码目录交给非 root 用户；只把需要写入的目录 chown 给运行用户。对每个安全加固选项，必须单独验证与其他安全设置组合后仍能工作，禁止只测默认运行方式。（加固容器（--cap-drop=all）时 chown -R 掉默认用户导致运行时权限失败） `R-univ-g7d75b3`
- [ ] 在模板/YAML 条件里引用外部布尔配置时，必须显式做布尔转换（如 | bool 或类型断言），禁止裸引用依赖隐式 truthy/falsy；default() 类兜底必须传 truthy 第二参数以覆盖空字符串，不能假设空值会触发默认值。（模板里布尔变量必须显式 bool 转换：非空字符串在原生 Jinja 下恒为 truthy） `R-univ-gd5f270`
- [ ] 写 AWS IAM 策略给某服务做集成（如 Firehose→OpenSearch）时，必须从该服务的官方文档/托管策略复制动作清单（含 Describe 类控制面权限），禁止凭直觉手写动作集；Resource 必须同时包含资源 ARN 本体和 ARN/* 通配，只写其中一个是错的。（IAM 策略缺失 Firehose 交付到 OpenSearch 所需的 Describe 权限，且 ESHttp 资源未覆盖域名 ARN 本体） `R-univ-g452d25`
- [ ] 写安全/风控相关配置的加载代码时必须在解析入口做 fail-closed 校验（资源存在、可解析、可编译），禁止用 unwrap_or_default、`Err(_) => 默认值` 等宽容回退吞掉错误；非关键路径才能 fail-open，且必须显式注释残留的 fail-open 路径。（配置解析层吞掉资源加载错误，安全控制变成静默失效） `R-rust-g671226`
- [ ] 写会被非标准解析器或逐行工具读取的脚本时，必须让每条字符串独占一行（printf 一个参数一行），禁止 heredoc 和跨行引号字符串；若消息含括号/引号等语法字符，要按"最笨的逐行 reader 会怎么解析"来校验。（Hook 脚本中的 heredoc 与跨行字符串会被非标准解析器读错） `R-univ-g2a8fb8`
- [ ] 写告警/通知副作用时必须先检查对应的配置开关，禁止只依据内部状态变化就发出告警；阻断类错误消息必须附带关闭或绕过该检查的操作指引。（告警/日志未按配置开关门控，可选核验被硬编码为强制，产生告警噪音） `R-rust-gaa714b`
- [ ] 运行任何会生成本地数据/凭证文件的初始化命令后，必须立即将该路径加入 .gitignore 并用 git status 验证；写文档、示例、commit message 时禁止出现真实项目名、路径或凭证，一律用占位符。（工具生成的凭证密钥文件未被 .gitignore 覆盖，私有数据（真实项目名、密钥）被提交进仓库） `R-univ-g8d9bba`
- [ ] 写权限白名单/allowlist 时，必须逐项评估该命令在最坏参数下的副作用，禁止仅凭工具名的常见印象用前缀通配规则授权带副作用的 CLI（-exec/-delete/-o/打印环境变量类）。（前缀通配权限规则误标“只读”：宽松 CLI（find/sort/env）被纳入安全基线） `R-univ-gaea765`
- [ ] 写'默认启用的工具/命令名白名单'时，必须枚举所有目标平台的等价名字（bash↔pwsh/powershell、tar↔Compress-Archive 等），禁止只写自己开发平台上出现的名字；并把'默认值在每个目标平台上至少命中一个真实工具'写成守卫测试。（平台相关配置默认值只枚举了开发机上测试过的平台（bash/write 缺 pwsh/powershell）） `R-univ-g8fba66`
- [ ] 写平台 API 调用的错误处理时，必须先按错误码区分"预期内缺失/瞬时失败"和"真故障"，前者降级为可重试状态、后者才中止；禁止用 `let _ =` 吞掉启动/安装类调用的返回值，禁止把所有 OS 错误归入同一个错误变体。注册系统服务时必须声明对关键依赖服务的依赖并向 SCM 完整上报生命周期状态。（错误处理区分"预期内的资源缺失"与"真正的系统故障"，缺失类错误应降级为可重试的延迟状态而非中止/误报） `R-rust-gb58fb0`
- [ ] 写示例/文档中的配置文件时，必须使其键名由配置 schema 单一来源派生或用守卫测试校验可解析且无未知键；禁止让配置解析器静默忽略未知键而不产生任何告警。（示例配置文件中的配置键名拼写错误（keep-first-per-processes vs keep-first-per-process）） `R-rust-gc3affb`
- [ ] 写默认权限/能力配置时必须对照产品功能清单逐项枚举全部所需组，禁止凭记忆只写'常见的那个'；新增依赖某权限的功能时必须同步更新默认配置。（默认配置只授部分权限组：privileged_groups 遗漏 aid_sdcard_rw） `R-univ-g6cd6e7`
- [ ] 写运行时能力/后端检测时必须探测实际执行入口（command -v 二进制、读内核接口），禁止通过 grep 包管理器列表输出推断。写防火墙规则时必须针对每个后端（nftables/iptables）确认规则顺序语义并显式分支，禁止假设两种后端行为一致。写'检测-然后-清理'逻辑时必须区分命令失败（保留重试）与结果为空（可清理），禁止把非零退出码当作'不存在'。（用包管理器列表探测 firewalld/nftables 后端，改用命令存在性检测并区分规则列举失败与规则不存在） `R-univ-g93c337`
- [ ] 写环境/能力探测时必须直接探测目标工具本身（command -v、试运行、读运行时状态），禁止用某个包管理器的查询结果作为唯一判定依据；探测失败时禁止静默回退到另一个行为不同的实现分支，必须显式报错。（环境/工具能力探测依赖单一包管理器的输出，导致在变体系统上走错分支） `R-univ-g79c92b`
- [ ] 写任何凭据（密码/密钥/token）时必须只从环境变量或密钥管理器读取，默认值只能是空串并在缺失时显式失败/降级；禁止把真实或示例密码写进 README、代码默认值、compose 兜底值，哪怕标注'dev only'。（把默认密码硬编码进设置和文档，凭据必须只来自环境变量） `R-univ-gb860b5`
- [ ] 写按多键查找/匹配的逻辑时，必须按区分度从高到低排列 key（实体专属 > 会被多个实体共享的硬件/容器标识），禁止先匹配宽泛 key 提前 return。写状态同步时必须写成 'desired != current → set(desired)' 的对称迁移，禁止只写 enable 方向的单向 if。（Lookup key priority: match context-specific identifier (SSID) before shared hardware identifier (adapter GUID)） `R-rust-g49f79b`
- [ ] 写沙箱/容器/权限白名单配置时，必须为每个新引入的工具枚举其全部读写路径并同时解除黑名单与加入白名单；禁止只加 whitelist 不加 noblacklist（firejail 中 blacklist 优先于 whitelist）。（沙箱白名单遗漏新工具所需的 home 目录） `R-univ-g2e3f8d`
- [ ] 写 package.json 依赖版本修复安全 advisory 时，必须把版本下限提到含补丁的最低版本，禁止用'仅 patch 一位小版本'的模糊 range 表达；同时必须检查传递依赖是否也被修复覆盖。（依赖版本下限未锁定安全补丁，^range 允许旧版本绕过 advisory 修复） `R-univ-g35d632`
- [ ] 写校验器时禁止用注释"临时禁用"断言，必须改为显式放宽条件或跳过标记；配置新增必填项时必须同步更新校验清单，且清单必须从单一 schema 派生，禁止两处手工维护。（配置校验器被注释掉后被遗忘，导致安全/合规约束静默失效） `R-univ-ge7391c`
- [ ] 写宽限期/学习期/冷启动抑制逻辑时必须同时锚定'记录首次出现'和'功能被启用'两个时间点并取较晚者，且功能开关关闭时必须重置启用时间戳；禁止只依赖数据自身的 created_at/first_seen 判断是否仍在宽限期。（启用基线后瞬间泛洪告警：学习期只锚定程序首次出现时间，未锚定功能启用时间） `R-rust-gd59cf5`
- [ ] 写批量操作外部资源（防火墙规则、文件、DB 行）的循环时，必须逐条继续并收集/延迟上报错误，禁止在循环体内用 `?` 提前返回；写按名称查找/修改外部系统资源的代码时，必须假设名字可能不唯一，禁止把查找键的唯一性当作既定不变量。（按名称操作资源时假设名字唯一，且批量操作遇错即中断） `R-rust-g01b5a2`
- [ ] 写共享配置文件（wrangler.toml、docker-compose.yml、terraform tfvars 等）时，禁止把账户级资源 id、token、账号名等环境特定值硬编码进去，必须用占位符并外置真实值；生成 setup 步骤产出的值时先确认目标文件是否会被提交。（环境特定资源 ID 被硬编码进共享配置文件） `R-univ-g974665`
- [ ] 写与外部系统（API 方法名、日志字段值、云服务枚举）做精确字符串比较的代码时，必须从官方文档或真实数据样例逐字复制该常量，禁止凭记忆或命名习惯手写 camelCase/PascalCase。涉及日志/事件匹配的查询必须有'至少匹配到一条数据'的守卫测试。（外部字符串常量（API 枚举/日志字段值）的大小写写错导致查询静默匹配不到数据） `R-univ-g404013`
- [ ] 写 docker-compose.override.yml 等有隐式自动加载语义的约定文件名时，必须将其加入 .gitignore，禁止把环境特定配置（dev 开关、密钥、镜像来源）提交进去；需要共享的可选配置必须放入显式 -f 加载的命名文件。禁止在共享配置里设置会覆盖用户 .env 中密钥/凭据的硬编码值。（开发者个性化配置被提交到 docker-compose.override.yml，通过 Compose 自动加载机制静默污染所有克隆者） `R-univ-gb6fc20`
- [ ] 写基于字段值的匹配规则时，必须先确认每个字段的真实取值格式（路径 vs 裸文件名 vs 已解析字段），禁止把一个字段的字面量（含分隔符/前缀）直接复制到语义不同的另一个字段；改动匹配值必须用正反两类真实事件样本验证命中数变化。（OriginalFileName 值误加路径前导反斜杠导致分支永不匹配） `R-univ-gad510f`
- [ ] 写字符串字面值去匹配外部数据（路径、正则、URL）时，必须先拿到一条真实样本值再逐字符转义，禁止凭记忆手拼写；为每条过滤/匹配值必须有正反样本守卫测试，本地'校验通过'不代表字面值真的命中。（匹配字面 Windows NT 路径时转义层数算错导致过滤器永不命中） `R-univ-gf774c5`
- [ ] 写声明式 DSL（Sigma/YAML 查询规则等）时，匹配修饰符（endswith/contains/startswith）必须挂在被匹配的字段键上，禁止挂在 selection/case 名称上；提交涉及匹配语义的规则时必须附带正/反例行为断言，禁止只依赖语法校验。（匹配修饰符（如 endswith）挂错了层级：附在选择名而非字段上，导致语义静默退化） `R-univ-g05198a`
- [ ] 写任何接受路径输入的校验/加载逻辑时，必须先 resolve 到根目录并用 path.relative() 拒绝逃逸结果（以 .. 开头或为绝对路径），禁止只用 exists/access 存在性检查当作安全边界；glob 分支同样要做边界校验。（文件路径校验用 access() 存在性检查代替仓库根目录 containment 检查） `R-univ-ga06fcb`
- [ ] 生成任何 init/service 模板时，禁止对共享系统目录（/var/run、/run、/tmp、/var/lib 等的父级）做 chown/chmod/授权——只能为该服务创建专属子目录；写降权时必须确定单一归属层（init 的 User= 或 daemon 内部 drop，二选一），并针对目标平台使用其规定的路径（FreeBSD 用 /var/db、/var/run/<name>）。对生成脚本必须写『执行 + 断言权限不变量』的守卫测试，不能只测退出码。（Generated init scripts must never chown shared system directories and must privilege-drop in-process, not via ${name}_us） `R-rust-g854298`
- [ ] 写 shell 清理命令时禁止把含 glob 的路径整体放进引号（引号内 * 不会展开）；写'删除后重试/重装'逻辑时必须覆盖该资源的所有落盘位置，且必须给递归或循环加次数上限。（证书清理不彻底且引号吞掉 glob，过期分支无限递归重装） `R-univ-g13dee1`
- [ ] 写平台能力检测时必须基于'机制在该平台确实可写且可持久化'，禁止用 cfg!(target_os) 之类的编译目标静态声明能力；写'重启后状态是否仍有效'的判定时必须只依赖持久化存储（文件/注册表），禁止复用包含易失层（防火墙规则、进程内 policy）的运行时聚合状态函数。（用编译目标代替机制验证：平台能力被 cfg!() 声明而非被验证，跨重启状态误判导致用户配置被清空） `R-rust-g10b424`
- [ ] 写配置合并/加载逻辑时必须让编译器证明所有字段都被消费（穷尽 match 或逐字段显式处理），禁止用 `let _ = field` 压掉未使用警告；写进程级副作用初始化（set_var、建目录）时必须包在 Once/init 函数里保证幂等，禁止内联在业务路径中重复执行。（profile 新增字段未接入 apply_profile 合并逻辑，被 let _ 静默吞掉） `R-rust-gdf6bd0`
- [ ] 写 std API 调用时必须核对当前工具链版本的真实签名（cargo check 是最低门槛），禁止凭记忆调用不确定存在的方法。写修改进程级全局状态（env、cwd、umask）的守卫时，必须在构造时保存原值并在 Drop 中还原，或干脆禁止改全局、改为显式传参。（对标准库类型凭记忆调用不存在的 API，且临时副作用未在 Drop 中还原） `R-rust-ge62038`
- [ ] 维护 fork/downstream patch 时，禁止修改或删除上游测试来让 CI 变绿；偏离上游行为必须用独立的 divergence 声明文件和 fork 自有正向 guard-test 记录，且同步脚本禁止用 `|| true`、`2>/dev/null` 吞掉构建/格式化失败。（Fork 维护时改写/删掉上游测试来迁就本地 patch，使行为偏离失去护栏） `R-rust-g15d634`
- [ ] 写复制粘贴式配置表时必须为每行校验字段间隐式耦合（如算法名 vs 密钥长度），禁止只改部分字段后照抄其余；写组合式加密对象时必须让最外层对象独占全部子对象所有权，禁止把中间依赖存成类成员再用 .get() 串联。（复制粘贴 AEAD 密码条目时密钥长度与算法名不匹配，且用持有原始指针的临时对象构造 KDF） `R-cpp-g18dd58`
- [ ] 写"检测到非法状态则终止"逻辑时必须使用显式 abort/fatal/panic 并输出原因，禁止通过解引用空指针、越界访问等未定义行为来制造崩溃。（不要用解引用空指针作为主动崩溃/中止手段） `R-cpp-g1d345b`
- [ ] 写'配置值是指向另一配置的键名'这类间接引用时，必须做两步查找后再使用，禁止把键名字符串当数据写入/执行；写'读配置失败时的默认值'时，若该配置控制有副作用的危险行为，禁止默认 true，必须默认 false 显式 opt-in；复制粘贴分支后必须逐个核对版本号/枚举类字面量。（把间接引用值（配置键/名字）当直接数据使用，配置缺失时默认值取反成 true） `R-cpp-g93881f`
- [ ] 写成对相邻赋值语句时必须逐行核对左值变量名各不相同，禁止复制行后只修改右侧值；对关键路径变量使用 ${VAR:?} 强制非空校验。（复制粘贴导致 CERT_FILE 被赋值两次，KEY_FILE 从未被赋值） `R-univ-g18f918`

## config, security, storage
- [ ] 写需要多租户/团队作用域的 CLI 或 API 调用时，必须先把存储层 ID 解析为目标工具可寻址的形式（slug/username），禁止把原始 ID 直接透传给参数；禁止在作用域无法确定时降级为不带 scope 继续执行，必须硬失败并给出修复指引。（CLI scope 必须解析为 slug 而非透传原始 ID，且解析失败必须中止而不是裸跑） `R-univ-g3ee12b`
- [ ] 写任何接收用户/配置文件路径并交给 fs API、系统调用或跨来源匹配的代码时，必须先经过统一的解析/规范化函数（env 展开 + 大小写归一），禁止直接使用原始存储字符串；当存在现成的解析工具时，禁止只在新代码局部调用而遗留旧通路不接。（用户输入的路径直接用于文件系统/内核调用，未先解析环境变量） `R-rust-g41e1e0`
- [ ] 写初始化/流水线代码时必须把所有可失败步骤排在任何不可逆副作用（删除、覆盖、truncate）之前；禁止让错误路径穿过已执行的数据销毁操作，并用'坏输入到达时数据还在吗'做守卫测试。（先删数据后校验配置：销毁性副作用应排在所有可失败步骤之后） `R-rust-g42fe5b`
- [ ] 写任何 rm -rf/remove_dir_all/清空目录逻辑时，必须先用目录内 marker 文件或路径前缀校验目标身份，禁止对相对路径或环境派生路径直接做破坏性删除。写本地/演示服务时绑定必须默认 loopback，禁止默认 0.0.0.0；配置文件解析失败必须报错退出，禁止 unwrap_or_default 静默回退。（启动时无条件 rm -rf data 目录 + 默认 0.0.0.0 绑定，把破坏性副作用和公开暴露做成了默认行为） `R-rust-g853aa6`
- [ ] 写 docker-compose/Kubernetes 等端口发布配置时，凡是本地开发基础设施（数据库、缓存、管理 UI）必须显式写 host_ip 为 127.0.0.1，禁止省略 IP 前缀或默认 0.0.0.0；需要外部访问时必须显式配置并附带认证/网络控制说明。（Compose 端口发布省略 host_ip 默认绑定 0.0.0.0，无认证数据库暴露到所有网卡） `R-univ-gcfd91a`
- [ ] 写或修改 .gitignore/.npmignore 等逐行配置文件时，必须先校验原文件以换行符结尾再追加，禁止做不带边界检查的纯文本拼接；凡新增 ignore 规则，必须用 `git check-ignore <path>` 验证规则生效后再提交。（手工编辑 .gitignore 时未处理行尾换行，导致新条目拼接进旧行使 ignore 规则失效） `R-univ-gd973d1`
- [ ] 写守卫型计数器（预算/配额/限流）的原子累加时必须用 saturating_add 或 CAS 饱和循环，禁止裸 fetch_add/+=（回绕会把'已耗尽'翻转成'未耗尽'）；恢复持久化状态时必须让每个合法分量独立恢复自己的上限，禁止因'总和可能溢出'而丢弃任何单条合法记录。（预算/计数器恢复与累加禁止用会回绕的 fetch_add，溢出必须饱和而非归零） `R-rust-gfb0d6a`
- [ ] 写自托管/内部对象存储等基础设施配置时，必须用 ${VAR:?} 引用真实密钥并给每个服务独立的最小权限密钥，禁止出现 'any'、'changeme' 等占位凭证；当两个服务需要交换数据时，必须先验证它们的 endpoint/bucket 指向同一存储（写成守卫测试），禁止默认两个存储自动一致。（Self-hosted storage ran with accept-any credentials shared by writer and reader, so symbol sets never met and every cont） `R-univ-g883188`
- [ ] 写错误检测/自动修复逻辑时，必须先把证据归因到具体配置实体（unit/device/resource），区分错误变体再分支处置；禁止基于全局日志正则命中就断言根因并触发破坏性动作。（基于单条日志正则就断言根因并自动执行修复性变更） `R-univ-g5c54d5`
- [ ] 写'截断结果列表'的上限常量时必须把它和纯性能预算常量区分开并加完整性注释，禁止在批量重构/清理其他常量时顺手改动它；凡是被 [:N] 截断的输出必须有一条'输入超限仍不丢数据'的守卫测试。（批量重构时随手调小防御性常量，静默截断输出且无守卫测试） `R-univ-g405470`
- [ ] 写前后端共享的校验规则（如上传类型、字段长度、正则）时，必须以一处为单一事实来源并导出给另一侧，或加一致性守卫测试；禁止在两侧各自硬编码同一份白名单。（文件上传类型白名单在前后端各写一份，未保持同步） `R-univ-g147e07`
- [ ] 写 SELinux/AppArmor 等细粒度权限策略时必须枚举操作的完整语义（relabel 成对给 relabelto+relabelfrom，rename 隐含源/目标两侧），禁止假设单个权限词覆盖整个业务动作；改完必须在 enforcing 模式的目标环境验证，禁止只在 permissive/无 MAC 的 CI 上认定通过。（SELinux relabel 权限只配 relabelto 漏掉 relabelfrom，原子写换文件被 enforcing 拒绝） `R-univ-g953c03`
- [ ] 写配置文件加载时必须区分预期内的 NotFound 与其他读取错误，仅对 NotFound 使用默认值，禁止用 `if let Ok` / `.unwrap_or_default()` 等吞掉错误类型的写法把所有失败都静默回退到默认配置。（配置读取失败被静默回退到默认值） `R-rust-gb4ecf1`
- [ ] 写包含敏感内容的文件时，必须在 open 调用处（OpenOptionsExt::mode 或等价的 O_CREAT mode 参数）施加目标权限，禁止先以默认权限创建、写完后再 chmod；必须在权限归一化成功之后才执行 truncate/set_len，禁止先截断后设权限。（create-then-chmod 文件写入存在权限窗口期） `R-rust-gadad41`

## config, security, testing
- [ ] 写 CI 中修改宿主系统状态的步骤（加 profile、装内核模块、改 sysctl）时，必须把授权与撤销封装在同一个可复用单元并让守卫测试遍历所有使用方，禁止在多个 workflow 里手抄成对的 cleanup 步骤。（CI 提权副作用靠手工复制 cleanup 步骤配对，易漏 job 且依赖脆弱的 env 传递） `R-univ-g8240a7`
- [ ] 写平台条件行为（如 cfg(windows) 加密/路径/权限）的测试时，必须把所有依赖该行为的断言放进同一个 cfg 块；禁止对'仅部分平台成立'的安全保证写平台无关断言。（跨平台条件加密导致平台无关断言在非目标平台失效） `R-rust-gf39249`
- [ ] 写守卫/校验代码时必须同时写一个'非法输入被拒绝'的负向测试，禁止只验证合法输入通过。写子串/glob 匹配守卫时禁止用空串或过宽通配做 needle，必须锚定到具体字面量并加守卫自身的防漂移测试。（守卫条件写成恒真/过宽匹配，校验逻辑形同虚设） `R-univ-gddf204`

## config, security, ui
- [ ] 写事件处理器时，凡是会变更配置/数据源的操作（导入、刷新、重置），必须在末尾重新触发所有已激活的派生副作用，禁止只刷新 UI 展示层就报告成功。有多个入口修改同一数据源时，必须收敛到单一的 apply/commit 函数，禁止每个 handler 各自手动拼副作用步骤。（Import/Refresh 只更新 UI 数据，未重新下发生效的过滤规则集） `R-rust-g86e75b`
- [ ] 写'清除/关闭某个状态'的代码时，必须先确认该状态隐式控制的其它标志并一并恢复；禁止把状态机转换简化成单字段赋值。凡涉及'权限/放行被临时提升'的功能，清除提升时必须显式收回。（关闭定时器只清字段不恢复前置状态，导致应用意外保持放行） `R-rust-g14674c`
- [ ] 写任何'回显用户输入的错误提示/通知/日志消息'时，必须对插值部分显式做上下文转义（HTML 用 htmlspecialchars），禁止因为'这是系统文案'而跳过转义。凡是接受枚举类配置项（view_mode、theme、sort 等），必须对照白名单校验，非法值拒绝写入，禁止原样持久化。（错误通知中回显用户输入未经 HTML 转义导致注入（防御应在源头：白名单校验 + 输出转义双保险）） `R-univ-g500afc`
- [ ] 写'保留提交中缺失项'的 reconcile 逻辑时，必须为每个保留分支补充独立的状态判别条件（该项是否仍处于 pending/有效状态），禁止把'未出现在提交里'直接当作'应保留'，否则自清理路径会被静默关闭并放大权限。（Preserve-anything-missing logic conflates 'not rendered' with 'still wanted', resurrecting stale allowlist entries） `R-rust-g868625`
- [ ] 写任何展示敏感凭据（secret/key/token）字段的视图时，必须使用密码控件或脱敏计算字段；禁止在列表、表单、导出的任一出口以明文渲染凭据字段。（视图列表中密钥字段未用密码控件，导致凭据明文可见） `R-univ-g4a99a5`

## config, storage
- [ ] 写'同一模板的多个实例'时必须用参数化/blueprint 机制生成，禁止复制粘贴出 N 份仅字面量不同的文件；重命名配置契约键时必须在同一改动中原子更新所有读取点，禁止只改一边或事后回退。（用 56 个复制粘贴的 SQL 模型代替参数化 blueprint，schema 改动需人工同步所有副本） `R-univ-g5828d4`
- [ ] 写外部系统（第三方工具/平台）的配置解析器时，必须以官方文档的 schema 为准并兼容多版本形状，禁止只用自己编写的 fixture 验证；解析结果为空而输入声明非空时必须显式告警，禁止静默返回空集合。遍历文件系统时必须用不抛错的 stat 包装并区分 lstat/stat 与不同 errno，禁止裸 statSync 或 catch-all 一律归类为'不存在'。（解析外部配置只支持自己假想的 schema，真实用户配置被静默解析为空） `R-univ-gcf1602`
- [ ] 写幂等重跑/增量更新流程时，必须把所有被外部依赖的派生值在首次生成时持久化并在后续运行加载，禁止用运行时事实（fqdn、主机名、时间）作种子在每次运行重新生成；写运维入口 tag/task 选择器时，必须只挂真正需要的最小任务集，禁止让局部操作复用包含升级、重启、删除等全局副作用的任务文件。（派生值未持久化：二次运行时用非确定性种子重新生成关键配置） `R-univ-gac2828`
- [ ] 写 shell 路径时，必须用 "${HOME}/..." 或写成 ~/"..."（~ 在引号外），禁止把 ~ 放进双引号字符串内部指望它展开；路径变量后续 mkdir/cd 时禁止不加引号使用。（shell 双引号内 ~ 不展开，被当成字面目录名） `R-univ-g728cf9`
- [ ] 写按名字查找配置/策略的代码时，必须先确认该名字是逻辑实体还是分片/副本等物理实体，并为物理→逻辑归一提供单一的规范函数，Rust 与 SQL 两端复用同一规则；禁止对可能带分片后缀的名字直接精确匹配（=、!= ALL）或用未转义的 LIKE 前缀匹配。（分片/sharding 后按物理名查询逻辑配置，导致 per-queue 覆盖失效） `R-rust-gb9b72c`
- [ ] 写忽略/glob 路径匹配时，必须先把路径 strip_prefix 到明确的基准根目录再匹配，禁止对绝对路径全量 component 匹配；strip_prefix 失败时禁止用 unwrap_or(path) 静默回退到原始路径继续走匹配逻辑，必须显式处理该分支。（忽略规则匹配整条绝对路径导致项目根目录的祖先目录误触发忽略） `R-rust-g7e20f2`
- [ ] 写 XML/HTML/JSON 等自描述格式的逐事件解析器时，必须在处理内容事件前先跳过纯 XML 空白的 Text 节点，并按元素深度区分结构空白与数据空白；禁止把未识别事件一律当错误，也禁止用全局 trim 代替层级判断。（XML 解析严格匹配事件时忽略结构性空白文本节点） `R-rust-g667069`
- [ ] 写过滤/可见性谓词时必须收敛为单一函数并让所有数据入口（初始加载、缓存回放、增量事件、搜索）复用同一函数；禁止在多个调用点内联复制过滤条件或传递裸布尔开关代替语义化条件集合。（文件可见性过滤逻辑散落在多个调用点，布尔开关被硬编码导致配置覆盖只在部分路径生效） `R-rust-g538433`
- [ ] 从行/结果集中按索引取值时，必须先用常量命名列序并让写入和读取两侧引用同一常量，禁止在两处各自硬编码魔法数字；使用返回值表示比较结果的 C 风格函数（stricmp/strcmp/memcmp）时必须显式检查 ==0 表示相等，禁止把返回值当布尔'相等'用；任何'持久化配置加载'功能必须配一条 close→reopen→验证的 round-trip 测试，禁止只用 :memory: 验证。（配置持久化加载时列索引错位导致 config 初始化读取错误值） `R-univ-g85f2ca`
- [ ] 写任何原子写文件（tmp+rename）逻辑时，必须先处理路径是符号链接的情况：rename 必须落在解析后的真实目标上并保留目标权限；禁止对用户可自定义路径的配置文件直接 rename，也禁止用『检测到 symlink 就跳过写入』来掩盖而不是修复。（写入符号链接指向的配置文件时把链接替换成普通文件） `R-rust-g12960d`
- [ ] 写以路径为键的记录/缓存时，必须先把路径解析到文件系统唯一形态（canonicalize 已存在部分 + 拼回不存在尾部 + 平台 case fold），禁止用 absolute/display 的原始字符串直接做身份键或等价比较。（用未解析的路径字符串做记录键，同一文件多种拼写产生多条记录） `R-rust-g6de55f`
- [ ] 写「从持久化存储恢复配置/状态」的代码时，必须对每个字段做存在性检查并提供默认值兜底；禁止假设存储结构与新代码的字段定义一致。给已持久化的对象新增字段时，必须同步更新读取端的向后兼容逻辑。（从持久化设置恢复状态时未处理字段缺失，直接覆盖默认值） `R-univ-ga09b51`
- [ ] 写 Dockerfile 时，凡设置 TZ 或依赖本地时间的，必须同时安装 tzdata；禁止假设 slim/alpine 基础镜像自带时区数据。多服务 compose 中时区必须通过同一变量（如 ${TZ:-UTC}）透传，禁止各服务硬编码不同时区。（容器时区依赖未安装的 tzdata，TZ 设置静默失效） `R-univ-gacf219`
- [ ] 写配置默认值（尤其指向 DB 名、队列名、topic 等外部资源）时必须引用基础设施初始化脚本核对真实资源名；禁止凭想象硬编码默认资源名。（默认 DB_NAME 硬编码了一个未与基础设施对齐的数据库名） `R-univ-gfdc8c8`
- [ ] 写「恢复持久化状态」的代码时，必须在恢复前与当前真值对账，禁止盲信缓存路径仍然有效。写跨 Windows/POSIX 的路径比较时，必须统一去掉 \\?\ 前缀并按平台决定是否忽略大小写，禁止裸字符串 startsWith/===。写递归渲染组件的事件处理器时，必须用 depth/层级守卫加 stopPropagation 保证一个事件只被处理一次，禁止每层独立 emit。（持久化 UI 状态不与后端真值对账；Windows 路径跨端未做规范化和大小写处理；嵌套组件递归重复处理同一事件） `R-rust-gded7c6`
- [ ] 写『读历史/持久化数据 + 查当前注册表/配置映射』的代码时，必须先用 contains/in 判断实体仍存在，否则降级为默认展示；禁止对任何可能随时间演化的注册表直接下标解引用。为这类代码写测试时必须包含『实体已被移除』的用例。（读取历史数据前必须防御注册表/映射中实体已被移除的情况） `R-univ-g3f84ae`
- [ ] 写跳过检测/短路逻辑时，必须先证明被跳过的场景真的不需要检测，禁止把『看起来不变』（精确版本号、固定文件名）当成不可变保证。写面向用户的状态提示时，必须从实际生效的配置分支派生文案，禁止复制主路径的说明而不校验当前分支是否真的走了该机制。添加配置别名时必须验证它在所有输入来源（env、yaml、label）下的可达性，禁止保留静默无效的兼容键。（Pinned tag 被当作不可变导致 digest 监控被静默关闭，功能彻底失效且提示误导） `R-univ-g41416b`
- [ ] 写配置加载时必须在返回前把所有相对路径（含用户显式配置的）解析为绝对路径，锚定到模块/项目目录而非 process.cwd()；禁止把相对路径原样透传给文件操作或多进程共享的状态存储。（配置中的相对路径按 cwd 解析导致多进程分库脑裂） `R-univ-g29b580`
- [ ] 写批量写入/删除/重置类操作时必须显式枚举每个目标键，禁止用空集合表示"恢复默认"或"清空"；为返回空集合的构造函数加非空断言或调试检查。（Empty input treated as "write nothing" instead of "write defaults" in batch operations） `R-rust-g60132d`
- [ ] 写基于外部数据源的『缺席/删除/降级』判定时，必须显式区分『源返回空』与『确认不存在』（加 inconclusive/empty 标志并让空扫描重置连续缺席计数），禁止用结果列表长度直接推断资产被删除。（空结果被当成事实：数据源返回 0 条与『确认不存在』语义混淆） `R-univ-g181eea`
- [ ] 写 debounce/防抖逻辑时必须锚定在第一个变更上（first-change anchor），禁止 trailing-edge 每次调用重置计时器；在逐帧/轮询路径里调用 mark-dirty 类 API 时必须先比较值是否真的变化（幂等守卫），禁止无条件调用；同一延迟窗口的打时间戳和轮询必须使用同一个单调时钟源。（逐帧 mark-dirty + trailing-edge 防抖 = 永不落盘） `R-rust-g466b19`
- [ ] 凡是处理点分/括号等层级路径（树/嵌套状态/配置键/路由）的匹配、删除或遍历，必须按分隔符切分 token 或强制前缀后跟分隔符；禁止对层级键直接用 startsWith/includes 等裸字符串前缀判断。（字符串前缀当路径匹配：startsWith 误杀兄弟字段） `R-univ-gb79716`
- [ ] 写 PHP 合并关联数组时，若 key 是字符串语义（名字、ID、slug），必须用 + 或 foreach 保留 key，禁止用 array_merge()（它会重排整数/数字字符串 key）。凡是用用户数据当 array key 时，必须考虑 PHP 的数字字符串→int 隐式转换。（array_merge() silently reindexes numeric-string keys） `R-univ-g57d4da`
- [ ] 写 SQLite/数据库 schema 变更时必须用版本化迁移机制（user_version/migration 表）且 SELECT 用列名索引，禁止用 `let _ = conn.execute(ALTER...)` 吞错误当正常流程、禁止按位置 row.get(N) 读列、禁止在读取端用 unwrap_or(default) 静默吞掉 schema 错误。（Schema 演进靠 "CREATE TABLE 全量重写 + ALTER TABLE 忽略错误" 双轨同步，读取端再用 unwrap_or 吞错兜底） `R-rust-g9e1f78`
- [ ] 写『读取-修改-写回』用户配置的逻辑时，必须区分 ENOENT（可初始化）与其他错误（中止/上报），禁止把 parse 失败静默降级为空对象后整文件覆盖；写回已有用户文件时必须用临时文件+rename 的原子写，禁止直接 writeFileSync 覆盖原文件。（读改写用户配置文件时，解析失败必须中止而非重置为空对象，且写入需原子化） `R-univ-gc42077`
- [ ] 写'从路径/名字派生唯一键'的代码时，必须在写入 map/config 前显式处理同名冲突（合并、加前缀或报错）；禁止把 basename、末段、slug 等非唯一派生值直接当唯一标识符。（用路径末段做唯一键，未考虑同名包导致生成的配置自相冲突） `R-univ-g8601d7`
- [ ] 写声称 lossless/round-trip/透传语义的转换代码时，禁止引入有损中间表示（f64/float/重新格式化）作为快捷路径；若必须走捷径，必须先验证输出与原表示逐字符一致，并为边界精度值（>15 位有效数字）写往返守卫测试。（serde_json Number 反序列化在 arbitrary_precision 下丢失精度（f64 快捷路径破坏无损往返保证）） `R-rust-gbb0a99`
- [ ] 写『基于配置文件路径派生子目录』的代码时，必须先 path.parent() 再 join，禁止把文件路径当目录路径直接 join。引入 log crate 的项目必须在入口显式初始化一个 logger 实现（如 env_logger::init()），否则所有日志静默丢失；关键副作用失败禁止只写 log::error 后继续。（脚本目录路径从 config.toml 文件路径 join 导致创建到无效位置，且 log 未初始化使错误静默） `R-rust-gbc3e36`
- [ ] 写 Cargo.toml（或任何 lockfile 管理的依赖声明）时必须指向上游官方仓库，禁止指向个人 fork 的 rev，除非注释说明原因并计划合并；升级依赖主版本时必须全仓检索被移除/改名的 API 与枚举变体并逐一迁移，禁止只改版本号。（git fork 依赖锁定私有 rev 且错过上游 API 变更，升级 redis 主版本后错误匹配与连接类型随之失效） `R-rust-gd54b9a`
- [ ] 写解析 DSL/字符串格式的正则时，必须逐一检查相邻 token 的字符集是否有交集，有交集就必须用惰性量词、边界断言或分组结构消除二义；禁止在共享字符（如 e 既是指数标记又是单位前缀）上使用贪婪匹配。（正则贪婪量词吞掉与单位前缀重合的字符（E 既是指数标记又是单位前缀）） `R-univ-g8a2faa`
- [ ] 写任何会被多处引用的路径/URL/目录位置时，必须收敛到一个 helper 函数或常量并全部经它解析；禁止在不同文件里重复字面量路径，禁止在迁移资源位置时仅靠手动搜索替换。（资源路径迁移后残留硬编码旧路径，缺乏单一来源解析） `R-univ-g8807e9`
- [ ] 写任何要求格式合法的标识符（UUID、ULID、邮箱、URL、版本号）时，必须用生成器生成真实值或复用已有合法值，禁止手敲"长得像"的占位串。数据/配置文件中出现的结构化字段必须在 CI 有 schema 校验，禁止只靠人眼评审格式。（手工编造的 UUID 占位串不符合 UUID 格式，未被校验即入库） `R-univ-ge597bd`
- [ ] When writing persistent state, first state its scope (process / instance / machine / user) in a comment and verify the chosen directory's scope matches; never store machine-shared data under a directory whose path depends on which instance…（详见 manifest.json）（Machine-scoped state stored in a per-instance state dir silently disappears when another instance takes over） `R-univ-gcba4ac`
- [ ] 写持久化配置的开关/模式字段时必须校验其依赖的必填字段后才允许落盘；在启动失败恢复路径里禁止只 Exit 而不回滚或持久化（Save()）修复后的状态——任何改变内存中配置的分支都要问'这个状态下次启动还在吗？'。（持久化设置在恢复路径失败后未回滚，导致启动崩溃循环） `R-univ-gfa2562`
- [ ] 凡是把配置/用户输入当格式模板（strftime、regex、datetime format）传给格式化 API 时，必须先用该库的解析器预解析并显式拒绝 Item::Error/解析失败，禁止直接把原始字符串交给惰性格式化。优先使用 format_with_items 这类复用同一份解析结果的 API，避免两次解析不一致。（用户可控的 strftime 模板未先解析校验就直接格式化，坏 token 导致运行时 panic） `R-rust-g520ee5`
- [ ] 写基于时间阈值在外部数据源间切换的逻辑时，必须为边界附近的条目提供对端回退，禁止把外部系统的可用性假设当作确定性条件且在空结果时静默返回。（基于时间阈值选择数据源时，边界附近数据可能尚未就绪，需带回退而非静默返回空） `R-rust-g614030`
- [ ] 写 std::io::Write 的写入代码时必须用 write_all（或显式检查 write 返回的字节数并循环补写），禁止把单个 write 调用当作'已完整写入'。（std::io::Write::write 不保证写完全量，流式写出必须用 write_all） `R-rust-gd4cc45`
- [ ] 写文件名/路径变体匹配时必须先收集真实样本穷举命名成分的所有排列组合，禁止只按当前架构或单一已知惯例写 if/else 分支；留下'没有真实例子不确定'的 TODO 时必须立即找真实样本验证，禁止带着未验证的枚举合入。（macOS 版本化 dylib 的架构变体候选枚举不全：只在 arm64 分支里设想命名，漏掉 arch 夹在版本号前的形态） `R-univ-g6fe787`
- [ ] 写『不存在则初始化默认值』逻辑时，必须同时把『文件存在但内容为 null/空/反序列化失败』视为未初始化；禁止用单纯的文件存在性检查作为有效性判断。（JSON 默认值初始化只检查文件是否存在，漏掉内容为 null 的文件） `R-rust-g1becbc`
- [ ] 写外部 API 响应解析时必须按 tagged enum 处理所有已知变体并显式兜底未知变体，禁止假设响应数组结构固定或用 first()/[0] 取唯一值。写带采样参数的 LLM 请求体时必须先按模型类别判断参数兼容性（reasoning 模型禁发 max_tokens/temperature），所有可选参数用 Option + skip_serializing_if。改枚举/别名常量时必须为已持久化的旧值编写带守卫的数据迁移和迁移测试。（外部 API 响应解析假设首个 content block 即完整文本，且请求参数按单一供应商格式硬编码） `R-rust-g48e812`
- [ ] 写破坏性或状态判定操作（drop/uninstall/delete/verify）时，必须复用与创建/读取操作同一个守卫函数作为第一条语句；禁止把安全前置条件以内联代码形式只嵌在单一入口函数里。新增任何触碰共享资源的代码路径时，先列出所有已存在路径的前置检查并逐一对照。（破坏性 DDL 操作（uninstall/drop）绕过了 install 已有的 schema 归属守卫） `R-univ-g74209d`
- [ ] 写 Windows 平台代码时必须直接使用 WinAPI 的确切类型名（BYTE、DWORD、ULONG 等，含大小写），禁止自定义仅大小写不同的同名小写类型；自定义基础类型别名一律加 _t/My 前缀后缀，禁止使用 byte、word 等与平台/标准类型撞名的裸名。（自定义 byte 类型遮蔽 Windows BYTE 导致字段宽度减半） `R-cpp-g37a903`
- [ ] 写配置/注册表/环境值的匹配校验时，必须假设输入有多种合法格式变体，先归一化（大小写、扩展名、参数）再匹配核心标识；禁止对未归一化的原始字符串做单一字面量子串匹配并据此拒绝。允许列表要枚举已知的合法变体，而不是只认一种。（安装器校验注册表 ImagePath 时未兼容无扩展名/变体的 svchost 写法，导致合法环境被误判为不支持） `R-univ-g8401e1`
- [ ] 写'解析后回写用户配置文件'的代码时，必须保留所有无法解析的原始行（Raw/Any 分支），禁止让解析失败的输入静默消失；覆盖用户文件前必须先备份并支持失败恢复。（配置文件解析器静默丢弃无法识别/畸形的行，回写时销毁用户配置） `R-rust-g1e87e1`
- [ ] 写代码访问配置/请求字段时，必须引用 schema/接口声明处的同一常量或属性，禁止在方法体里重新硬编码字符串键名；继承父类时禁止凭记忆猜测父类定义的字段名，必须先读声明。（子类覆盖方法时引用了与父类 schema 不一致的配置键名） `R-univ-g4b5f41`
- [ ] 写配置/JSON 深度合并时必须先实现一个通用的递归 merge 函数和 Option 包装器，禁止在每个字段的手写 match 分支里内联合并逻辑或遗漏类型组合；为 serde 结构体字段写非 snake_case 对应的 JSON 键时必须加 #[serde(rename = ...)]，并写守卫测试断言每个可配置键都能被反序列化。（合并配置字段时手写分支只覆盖顶层 Option，导致深度合并/去重逻辑缺失且各字段行为不一致） `R-rust-g230d21`
- [ ] 写'同一份数据有 wire/存储两个类型'的代码时，必须指定唯一一个类型拥有持久化格式，其余类型只做显式转换，并必须为 write→read round-trip 写守卫测试；禁止在读取路径用另一个类型调 from_value 然后手动补字段。（读库与写库用了两种类型，round-trip 时字段静默丢失） `R-rust-gc25b40`
- [ ] 写持久化（DB JSON 列、文件、缓存）的序列化类型时，必须定义独立的 storage/domain 类型并唯一拥有 encode/decode 路径，禁止把 API request/response DTO 直接用于存储解码；wire 与 storage 之间用双向 From 转换并配 round-trip 守卫测试。（持久化解码复用了 API wire 类型，导致存储格式与线格式漂移） `R-rust-gabf3cc`
- [ ] 对文件/目录计算 hash、缓存 key 或做变更比较时，必须先用 canonicalize/realpath 解析符号链接再取输入；当同一资源有多个检查入口（CLI/桌面/预览）时，禁止各自独立实现比较逻辑而不共享同一条 canonical 化路径。（对符号链接目录做内容指纹前未先解析真实路径，导致多条路径对同一内容给出不一致的更新判定） `R-rust-g5bc578`
- [ ] 写修改持久化配置的代码时必须先读旧值并检查新值是否改变配置的语义；凡配置隐含描述磁盘/外部存量状态的，禁止只写设置值而不触发存量迁移。判断'某物是否需要重做'时禁止只用状态字段（status==ok）过滤，必须同时校验其记录的语义是否仍满足当前配置。（改持久化设置时只写新值，不迁移已按旧值落盘的存量数据） `R-univ-g2b0484`
- [ ] 写幂等跳过/变更检测逻辑时，必须让报告计数的谓词与实际执行重写的谓词出自同一个函数或覆盖同一字段集合，禁止两处各自手写子集判断。写“修改模式/策略类设置”时，必须同时迁移或重同步按旧值生成的持久化产物，禁止只更新设置字段。（跳过判定只比较部分字段，导致实际执行了变更但报告/审计计为 0） `R-rust-gba536d`
- [ ] 写多个写入者共享的状态文件（配置、元数据、清单）时必须写临时文件后 rename 原子替换，并收敛到一个统一的 save 函数；禁止直接用 fs::write/File::create+write 覆盖这类文件，禁止把序列化+写盘 inline 在多个调用点。（就地截断写配置文件在并发/崩溃下产生损坏文档） `R-go-g73d098`
- [ ] 写部署到只读根文件系统运行时（Lambda、不可变容器、只读挂载）的代码时，必须把所有缓存/临时/日志写路径显式重定向到平台可写目录（如 /tmp、TMPDIR）；禁止用 chmod/mkdir 试图『修复』只读文件系统上的写权限。（容器/Serverless 环境硬编码 HOME 写路径，未显式重定向可写缓存目录） `R-univ-g82b49a`
- [ ] 写持久化/IO 初始化时必须从调用方显式接收路径等关键配置参数，禁止在函数内部直接调用全局/环境 API（get_user_data_dir、HOME、env::var）来决定数据落盘位置。（服务内部自行推断持久化路径，忽略注入的配置 data_dir） `R-rust-g24292b`
- [ ] 写初始化函数时必须通过参数接收已在调用方可用的配置值，禁止在函数体内绕过传入的 config 去调用全局默认推导函数（如 get_*_dir()/env fallback）重新获取同一资源。（hook 子命令绕过 config 重复推导数据目录，导致与主服务读到不同的数据位置） `R-rust-g1be709`
- [ ] 写依赖 XDG_CONFIG_HOME/XDG_DATA_HOME 等环境变量定位用户文件的应用时，必须考虑沙箱/容器可能重写这些变量并在 main 早期校验其路径前缀，禁止无条件信任标准环境变量指向真实用户数据。（沙箱环境默认继承 XDG 变量导致修改的是私有副本而非真实用户配置） `R-rust-g05ad1e`
- [ ] 写 try/catch 处理 IO 或持久化时，catch 块禁止为空或只写注释'忽略'；决定降级不崩溃也必须输出带上下文的警告日志或上报错误。（静默吞掉持久化写错误，故障只在上线上可见） `R-univ-gd4c5bd`
- [ ] 写「字符串 A 不该被当数字解析」这类守卫谓词时，必须以底层解析器接受的全部语法变体（前导零、科学计数法 e/E、正负号、小数点）为枚举清单，禁止只按 issue 报告的样例特征写条件。（按症状特征收紧谓词而非枚举所有变形：is_zero_padded 漏掉科学计数法 1E0000） `R-rust-g38e0ac`
- [ ] 实现"不覆盖已有值"语义时必须先区分值的来源（内部创建 vs 外部/内置），并显式处理"同一来源的重复定义"分支；禁止用单个 nil 检查把所有 else 情况静默丢弃。凡是被外部工具（eval/CLI）读取的求值结果，必须与实际应用的行为一致并有用例覆盖二次定义。（只写-if-nil 导致同名 section 二次定义静默丢失合并） `R-rust-g63d0f8`
- [ ] 写 From/Into 等对象间转换时必须逐字段从源对象取值，禁止用硬编码默认值/字面量替代源字段；凡是源类型携带枚举变体（variant/flavor/profile）字段，转换输出必须保留它。（From/转换构造函数硬编码默认枚举值，丢弃源对象的变体字段） `R-rust-g3ed7f3`
- [ ] 写「用当前定义重放历史事件」的逻辑时，必须校验每条被引用定义的事件时刻快照有效性（存在 + updated_at_ms ≤ 事件时间），任一失效就把整条记录的归因置空；禁止假设可变对象在历史时刻就是现在的样子，禁止用当前列表顺序代替事件记录的触发顺序。（按 ID 重放可变定义时未校验其自事件后未被修改，把旧效果误归因到新来源） `R-rust-g2cc494`
- [ ] 写'布尔开关 + 详细配置对象'并存的双入口 API 时，必须保证开关路径也合并用户传入的详细配置；禁止在某一条分支里只消费默认值而静默丢弃用户配置。（配置开关（如 storage:true）绕过用户显式传入的配置对象） `R-univ-gc00df1`
- [ ] 写跨平台路径代码时必须先明确数据的归属层级（per-user / all-users / roaming），再为每个目标平台选择对应的层级目录，禁止用『非某平台就走默认分支』的方式让一个层级冒充另一个层级；拆分 cfg 分支后必须收紧兜底条件，禁止遗留过宽的 #[cfg(not(...))]。（用 ~/Library 混淆了用户级与系统级配置路径，多用户场景下配置不共享） `R-rust-gc20e11`
- [ ] 写 read-modify-write 文件逻辑时，必须先用 symlink_metadata 检查目标是否为 symlink（以及是否指向不可写/系统文件），禁止不加区分地对用户提供的路径直接 fs::write 覆写。（写入 symlink 目标路径前未处理符号链接，导致覆盖源文件或 Permission denied） `R-rust-g7b4373`
- [ ] 写 memcpy/memmove 到宽字符（wchar_t/char16_t）缓冲区时，必须使用带 L 前缀的字面量并配 wcslen/sizeof(wchar_t) 计长度；禁止对窄字符串字面量做 strlen(...)*2 这类手工凑字节的宽窄混搭，优先改用 wcscpy_s 等类型化 API 让编译器把关。（把窄字符字符串字面量按宽字符复制进 wchar_t 缓冲区（缺 L 前缀）） `R-cpp-g4e5ec4`
- [ ] 写'读旧值→合并→全量重写'的配置更新逻辑时，必须把'文件不存在'与'文件不可读/解析失败'分成两条路径（缺失返回默认，损坏返回错误并中止写入）；禁止在会覆盖文件的写入路径上用 unwrap_or_default()/ok() 之类的容错读取。（配置读取失败静默回退为默认值，导致重写时丢弃用户原有配置） `R-rust-gc70cba`
- [ ] 写从配置文件或环境变量读取的路径解析时，必须让所有消费点经过同一个 ~ / 环境变量展开函数，禁止在某个消费点直接 PathBuf::from / Path(...) 裸构造字符串。（配置路径直接 PathBuf::from 而不做 ~ 展开，日志写到字面量 '~' 目录） `R-rust-g0778dc`
- [ ] 写手动文本/行解析时必须以 '\n' 作为行终止符并把 '\r' 当可选字符处理（或加载时先归一化换行），禁止用 '== '\r' && next == '\n'' 作为唯一分行条件；同时禁止在循环里读取 index i+1 而不检查越界。（手动解析文件行时假设行尾只有 \r\n，不兼容 LF-only 文件） `R-cpp-gfd0d86`
- [ ] 写手动解析文本文件的代码时，必须先归一化换行符或同时兼容 '\r\n' 与 '\n'，禁止把单一行尾样式当作输入前提或把行尾长度硬编码进偏移量。（INI 解析器硬编码 CRLF 行尾，LF 文件整段解析失败） `R-cpp-g7513e8`
- [ ] 写 URL/URI 转本地路径的代码时必须用类型库的专用转换（Url::to_file_path 等），禁止直接读 .path()/.segments() 后手拼 PathBuf；同时为转换失败保留显式错误分支。（URL path 被当作本地路径使用，percent-encoding 未解码导致文件找不到） `R-rust-gecbef4`

## config, storage, testing
- [ ] 写任何“配置路径 join 到基准目录再读写”的代码时，必须在 join 前校验路径组件（拒绝 ..、绝对路径、空路径），禁止信任配置中的相对路径会落在基准目录内。涉及 symlink 可达的写入边界时必须 resolve 后再判断。（配置的输出路径未校验越界，写出的文件下次读不到） `R-rust-g748128`
- [ ] 写并行测试时，凡是 set_env/修改进程级全局状态或读写固定共享文件路径的测试，必须先获取绑定到该资源的全局 Mutex；禁止假设每个测试有独立环境。锁的 guard 变量要绑定到 _ 命名的变量以延长生命周期到测试结束。（并行测试共享 env var + 文件路径时未用互斥锁序列化，导致快照文件互相污染） `R-rust-g75c331`
- [ ] 写监控 SQL（exporter 查询、dashboard JSON 的 rawSql）时必须使用与 schema 定义完全一致的列名和带 schema 限定的表名，禁止凭记忆写列名或在配置类 JSON 中保留 __inputs/__requires 等导出残留。新增或修改 schema 列时必须同步搜索所有 SQL 字符串和 dashboard JSON。（监控 SQL 引用不存在的列/schema，且无集成测试时静默输出零值） `R-univ-ge7fb3c`
- [ ] 写测试 spawn 子进程时必须剥离工具专属环境变量（经共享 helper），禁止直接 Command::new 继承调用者环境；写自动提交/批量 stage 时必须显式列举路径并过滤运行产物，禁止 git add -A 式的宽泛 glob；写安全阈值（预算/限额）时必须用真实聚合值，禁止对缺失数据静默默认为 0。（git add -A 和测试进程环境继承把运行产物与外部状态泄进主流程） `R-rust-g0606e1`
- [ ] 写版本间 diff/比较逻辑时，读取每一侧的数据必须只用该侧自身（commit、快照、配置）确定的作用域，禁止把当前工作树的配置或路径合并进历史侧的读取范围；'现在去哪找'和'过去哪些有效'必须是两个独立的函数。（跨版本比较时用当前配置推导历史侧的作用域） `R-rust-gb585e7`

## config, storage, ui
- [ ] 写日期过滤/分组时必须先确定存储时区与业务时区，并在两处显式转换：查询侧把业务时区的日边界转成 UTC 区间（startOfDay/endOfDay + whereBetween），展示侧把 UTC 时间戳转到业务时区再取 Y-m-d。禁止对 UTC 存储的时间戳直接用 DATE()/whereDate 或无时区参数的 parse()。（日期过滤/分组忽略时区：在 UTC 存储上直接 DATE() 导致按天边界错位） `R-univ-g482399`
- [ ] 写'外部数据热重载/外部事件更新真相源'的代码时，必须同时失效所有从旧 state 派生的编辑态（打开的表单、modal、未保存 draft），禁止只更新主 state 就认为完成；失效时必须给用户可见反馈。（外部热重载未失效打开的编辑态，导致过期草稿在保存时静默覆盖外部修改） `R-rust-gfa9de8`
- [ ] 写接受 boolean|object 联合类型的配置项时，必须先归一化（isBoolean ? {} : obj）再与其他配置合并，禁止用一个 boolean 标志同时决定"功能开启"和"关联配置是否生效"。（布尔开关与配置对象合并时，storage===true 被误当作"全部默认开启"而忽略 storeOptions） `R-univ-g1927b7`

## config, testing
- [ ] 写集成测试时必须通过注入参数控制所有环境分支（文件存在性、路径、外部服务），禁止让被测函数在测试内做相对路径/环境探测；重复出现的路径或配置字符串必须收敛为一个常量。（集成测试依赖工作目录与环境状态（ui/dist 是否存在），非 hermetic） `R-rust-g1fba32`
- [ ] 写生成器/模板渲染代码时，必须把'每类输出字段的合法性约束'作为显式校验放进生成器并配守卫测试；禁止让合同类约束只存在于文档或提示中而不被机器检查。（矩阵生成器允许未挂钩审核记录的跨 Skill 语义关系断言） `R-univ-g2e9418`
- [ ] 修生成文件/派生文件的不一致时，必须把修复落在数据源与校验器上，禁止直接手改生成产物来'对齐'；改契约前必须先让校验脚本能抓住这类不一致。（对齐契约时手改生成物而非源头与校验器，对齐是点的、会再漂移） `R-univ-gf26b6a`
- [ ] 写容器 healthcheck 时必须让它区分'初始化中/初始化失败/已就绪'三种状态（走外部通道而非 socket，并校验初始化最后创建的产物），禁止只用 ping 级探活（pg_isready、TCP 端口通）当就绪信号。写 CI smoke 时必须走与用户相同的真实 setup 入口，禁止手写 cp/sed 快捷路径绕过真实初始化。（健康检查探测的是容器的存活信号而不是业务就绪状态，把半初始化的依赖层报告为健康） `R-univ-g7580f9`
- [ ] 写文档/模板时必须避免硬编码从数据派生的计数和结构描述，改为引用 schema 或用守卫测试从唯一数据源断言一致；禁止把同一事实复制到多处手工维护。（文档/模板中硬编码的计数值与真实数据漂移，产物缺 schema 导致契约不可校验） `R-univ-gb3afc4`
- [ ] 写资源/文件加载路径配置时必须先确认框架按哪个基准（CWD、可执行目录、模块目录）解析，并用编译期锚点生成绝对路径；禁止凭'本地从某目录运行能跑通'而使用相对路径。（Bevy AssetPlugin file_path 相对可执行目录而非 CWD，相对资源路径在打包/异目录运行下失效） `R-rust-gdd7e26`
- [ ] 写嵌套模板（Ansible/Jinja 里嵌 Go template 等）时必须用 {% raw %} 块显式隔离外层引擎，禁止手工堆反斜杠转义；给命令加 no_log 时必须同时提供 register + failed_when: false + 脱敏的 fail 任务，禁止让失败既触发又无法诊断。（Ansible 双重模板引擎嵌套转义：手工背斜杠而非用 {% raw %} 隔离，且 no_log 掩盖真实报错） `R-univ-g3ba8d9`
- [ ] 写镜像外部系统输出（CLI/HTTP/IPC JSON）的 struct 时，必须用 #[serde(default)]/Option 并用 flatten 兜底未知字段，且必须有对真实样本输出的契约测试；禁止把外部 schema 当成自己可完全控制的封闭类型逐字段必填硬编码。（外部 API 输出结构演进时镜像 struct 未同步，导致反序列化失败） `R-rust-gbb72d9`
- [ ] 写 JSON Schema 时，required/enums 等校验关键字必须放在与 properties 同级，禁止写进 properties 内部；每次编辑 schema 后必须用一个缺失必填字段的负例样本实际验证 required 生效。（JSON Schema required 关键字被误嵌套到 properties 内导致校验失效） `R-univ-g29e388`
- [ ] 写持久化状态快照（counter/checkpoint/cache 文件）时，写条件必须是「值 != 旧值」而不是「值 > 旧值」，可逆状态禁止用单调比较决定是否同步；禁止把「写快照」和方向性副作用（重置计数、解锁）放在同一个条件分支里。（持久化进度计数器只在增长时回写，导致状态回退（reopen）后缓存永远过期） `R-univ-gf58688`
- [ ] 写 linter/CLI/工具链配置时，必须启用工具对未知选项/未知 ID 的报错模式并在 CI 里校验，禁止假设拼错的配置项会被静默忽略而无副作用。（linter/工具链配置中的静默 typo：唯一候选被框架'好心'接受，错误永不报错） `R-univ-g86d876`
- [ ] 声明验证、解析、加密等正确性敏感依赖时必须用精确版本（不带 ^/~），升级必须走显式 diff 并逐条读上游 changelog；禁止假设 semver minor 只含兼容改动。遇到'非法输入被放行'的边界路径必须补测试，禁止只测 happy path。（caret 语义化版本范围让验证类依赖静默升级到行为破坏的 minor 版本） `R-univ-g1d651d`
- [ ] 写 builder/config setter 时，build() 必须显式消费每个已存储的可覆盖字段；禁止只写'字段被保存'的测试，必须至少各有一条断言覆盖'设置了 X'与'未设置 X'两种最终产物状态。（Builder stores config field but never applies it at build time） `R-rust-g9e39ef`
- [ ] 写文本/协议关键词校验时必须按'整词 + 任意空白（含换行）'匹配（split_whitespace 或 \b 正则），禁止用带具体空白字符的字面子串（如 " X "）或行首 starts_with 判定；并补一条 reflow 不变性守卫测试。（文本协议校验用带空格的字面子串匹配，换行折叠后关键字落在行边即误判） `R-univ-gd0cb69`
- [ ] 写多个校验/检查的聚合流程时，必须让每个检查独立产出结果再合并，禁止把上游校验失败写成提前 return 而静默跳过与之无关的下游检查；每个检查必须明确声明对无效输入的行为（跳过/降级/报错）。（提前 return 跳过独立检查：输入无效时把无关的失败也静默吞掉） `R-rust-g7ff895`
- [ ] 写涉及文件系统/进程/环境等系统调用的初始化代码时，必须考虑测试解释器（Miri、沙箱）的隔离模式，并用 #[cfg] 显式排除且注明原因；禁止让测试环境的执行路径依赖不受支持的原生系统调用。（关键初始化代码未用 #[cfg(miri)] 规避不兼容的系统调用，导致 Miri 下测试崩溃） `R-rust-g67cd4b`
- [ ] 写解析器或配置加载时，对封闭集合的取值（属性名、flag、配置键）必须做白名单校验，未知值必须返回结构化错误并 fail-fast；禁止用 warn!/log-and-continue 吞掉未知输入。（解析器对未知输入只发 warning 而不报错，拼写错误静默通过） `R-rust-gede9e8`
- [ ] 写'从文件内容推导全局配置'的代码时，必须用结构级谓词（完整记录/完整块）而非行级匹配来确定第一个锚点；禁止用 find_map/find 对单行局部匹配的结果直接作为全文件参数。（分隔符后缀从任意匹配行提取，而不是从第一个合法 header 提取） `R-rust-g970ead`
- [ ] 写依赖可选 feature 才生效的配置字段时，必须显式启用对应 feature 并用断言'配置被实际读取/生效'的守卫测试验证；禁止只断言构造成功（不报错）就认为配置生效。启用/变更 feature 时必须同步更新 NOTICE/license 清单。（kube proxy-url 配置被静默忽略：依赖默认关闭的 crate feature 未显式启用） `R-rust-gf8b230`
- [ ] 写示例、demo、文档内嵌代码时，禁止凭记忆硬编码文件路径与字段名，必须先核对当前仓库实际目录结构和 schema 定义；重命名或移动文件时必须把 examples/docs 当作受影响面一起 grep 更新。（示例/脚本中的硬编码相对路径与字段名随目录重构漂移） `R-univ-g29ce97`

## config, testing, ui
- [ ] 写依赖时长的测试时必须从被测对象的配置/plan 派生所有时间窗口，禁止在测试里复制魔法毫秒数或用绝对 sleep；写状态机展示逻辑时，已进入后继阶段即应推断当前阶段终态，禁止要求每个状态都显式上报。（测试与代码里硬编码时间常量，参数化配置一改就全炸） `R-rust-g8b8d6e`

## config, ui
- [ ] 写报告/汇总输出时，必须区分“查询失败”、“未采集”、“查询成功但为空”三种状态并保留错误码，禁止把缺失信号用 `??` 折叠成 boolean 后直接断言结论（如“未启用”“无数据”）；测试“数据缺失”场景时必须断言 doesNotMatch 不该出现的误导性文案。（报告渲染把“未采集/失败”的数据降级文案当作真实结论输出） `R-univ-ga9292c`
- [ ] 写按名称分类的谓词时必须区分'精确名/前缀/后缀'三种语义并选对应匹配方向，禁止用 contains 做子串近似；凡是'看名字猜类型'或'看邻居方块猜用途'的启发式，必须为误伤和漏报各写一个反例测试。（substring 匹配标识符集合：contains 把不含目标的词误伤、漏掉后缀变体） `R-rust-g77173e`
- [ ] 写配置覆盖/用户输入分支时，必须用 `x !== undefined`（或 `!= null`）做存在性判断；禁止对可能合法为空字符串、0 或 false 的字段使用 `if (x)` 真值判断。（truthiness 检查吞掉空字符串配置：`if (rule.message)` 让 message: '' 失效） `R-univ-ge522ae`
- [ ] 写『可选增强能力』（如终端/浏览器/平台特性）的初始化时，必须探测并捕获『能力不支持』类错误（ErrorKind::Unsupported、feature-detect 失败）后降级继续，禁止用 ?/expect/unwrap 使其成为启动失败条件。写清理/teardown 逻辑时，必须以初始化时记录的真实启用状态为依据逐项对称关闭，禁止硬编码固定的 Disable 列表或对配置布尔值随手取反。（终端能力探测失败应当降级继续，而不是让启动 panic；同时清理逻辑必须与启用状态对称） `R-rust-g288834`
- [ ] 写可选字段的校验时必须先判空短路，再做格式校验；禁止把 isEmpty 交给格式校验器（isDomain/isEmail 等）隐式处理。（表单校验把空值当成非法值：可选字段必须先判空再做格式校验） `R-univ-g4f0a65`
- [ ] 写导航/菜单/分组等结构化配置时必须当场填全所有用户可见的必填字段，禁止用空字符串占位提交；为必填展示字段配置 minLength/schema 校验。（导航/分组配置中的空字符串占位被当作有效值提交） `R-univ-g8564cb`
- [ ] 写依赖页面/请求上下文的代码时必须先枚举所有加载协议（http/https/file/data/blob/extension）并显式处理无响应头、无网络层的场景；禁止把 http(s) 专有的前提（响应头、可重载请求、默认注入）当作普适假设。（扩展程序在 file:// 协议下假设存在 HTTP 响应头/标准页面上下文，导致编码修改逻辑失效） `R-univ-gd329ed`
- [ ] 写调用外部进程（launchctl/systemctl/registry/任何 CLI）并声称成功时，必须检查 returncode 和 stderr 并如实上报失败；禁止用语义不同的替代文件/路径推断副作用状态，写后必须读回验证。配置守护进程的 KeepAlive 类选项时，必须区分"崩溃重启"与"用户退出"（如 macOS 用 {SuccessfulExit: false} 而非 true/false）。（外部进程/注册结果被丢弃，副作用成功与否凭假设上报） `R-univ-gcbd41c`
- [ ] 写 workaround 时必须在标题/注释标注根因未明并附跟踪 issue，禁止把按实例（域名、URL、类名清单）枚举的补丁当作根因修复合入；当多个报告指向同一模板/组件家族时，必须按特征抽象修复而不是逐实例复制补丁。（逐站点硬编码 sitefix 修补浏览器特有 bug，根因未明导致同类站点反复复发） `R-univ-g66599c`
- [ ] 写'为资源集合新增成员'的代码时，必须梳理哪些根级/全局配置应被子成员继承，并显式写继承逻辑（子级显式覆盖优先）；禁止把子成员的 builder/配置当成与根配置完全独立的默认值。（子视口未继承根视口的 transparent 设置，导致 wgpu 下透明子窗口失效） `R-rust-g61a44e`
- [ ] 写'不属于集合'的否定条件时必须用 `!allowed.includes(x)` 或 `&&` 连接多个不等式，禁止用 `||` 连接对同一变量的多个 `!==` 判断；引入环境相关路径逻辑时必须在每个目标环境各验证一次，不能只验证开发环境。（hostname 判断条件永真：|| 应为 &&） `R-univ-gd63289`
- [ ] 写『值不等于多个候选之一』的条件时必须用 && 连接多个 !==，或收敛为 `![...].includes(x)`；禁止用 || 连接两个针对同一变量的 !== 比较。（域名白名单条件误用 || 导致非生产环境判断恒真） `R-univ-g1d50f6`
- [ ] 写文本解析器时，遇到'按分隔符切分'必须先确认分隔符不会出现在被引号或括号包裹的值内部；禁止对包含字符串字面量/嵌套语法（url()、data: URI）的输入直接用 split/regex 切分。（解析 CSS 样式字符串时用简单的 split(';') 切分声明，破坏含分号的 url() 值） `R-univ-g5e1555`
- [ ] 写库/框架配置时必须以该版本的类型定义或文档为准，禁止凭记忆或旧示例引入无法确认存在的选项；发现疑似无效的配置键时必须删除或换成官方替代，禁止保留静默无效果的死配置。（演示代码使用已废弃/无效的配置选项拼写，静默无效） `R-univ-gb50cfb`
- [ ] 写主题/样式覆盖配置时必须穷举目标键的完整状态组合矩阵后再逐项赋值；禁止只覆盖肉眼可见的主状态而依赖引擎默认值兜底。（主题变量部分声明导致 disabled 等状态回退到默认浅色） `R-univ-g0f009f`
- [ ] 写按枚举组合生成的配置（主题、皮肤、feature flag 矩阵）时，必须程序化枚举全量键集合并校验每个配置文件覆盖完整，禁止凭记忆手工补键或依赖静默回退。（主题/配置文件新增状态键后未补全所有组合的默认值） `R-univ-g708637`
- [ ] 写 shell/启动脚本时，禁止硬编码会话或机器相关的环境变量值（DISPLAY、WAYLAND_DISPLAY、DBUS_SESSION_BUS_ADDRESS 等）；只设置能从运行时推导的变量，其余必须依赖继承。（不要硬编码会话特定的环境变量（DISPLAY=:0）） `R-univ-g8569b7`
- [ ] 写 macOS/Linux 平台专属的运行时行为配置（如 set_activation_policy、托盘）时必须用 #[cfg] 属性显式保留在启用状态，禁止把这类配置行注释掉当'临时关闭'遗留；跨平台应用中每个平台的形态配置必须在代码评审清单中逐平台核对。（macOS 无窗口/托盘应用未调用 set_activation_policy(Accessory)，导致 Dock 出现主图标且窗口行为异常） `R-rust-ga03e41`
- [ ] 写 position/find 第一匹配的选择策略时，必须显式写出完整回退链并返回 Option，禁止用 unwrap_or(0) 把'找不到'悄悄映射成 index 0；当策略须与外部组件保持一致时，必须在两处加互指注释或共享常量。（GPU 选择策略把 fallback 优先级硬编码成 unwrap_or(0)，忽略'默认独显'组合） `R-rust-g34d714`
- [ ] 写构建工具（Dioxus/打包器等）的资源配置时，必须先查当前版本的配置 schema，并按 dev/release 等 profile 显式拆分声明；禁止依赖记忆写出未验证存在性的配置段，且每种 profile 构建产物必须验证资源已注入。（Dioxus.toml 中 [web.resource] 静态资源配置在 dev/release 构建间不生效） `R-univ-ge67130`
- [ ] 写枚举/可选值列表时必须使用与消费方共享的常量或单一事实来源，禁止在 schema、UI、解析器中各自手写大小写敏感的字面量字符串；写'修改配置的工具'时必须在保存后显式调用生效逻辑或提供原子 write-and-apply API，禁止假设配置改动会被系统自动感知。（枚举值大小写与持久化默认值漂移，配置写完后不重新应用导致 UI 与实际状态脱节） `R-rust-g304e3a`
- [ ] 写'向有状态服务批量写多个键'的代码时，必须识别每个写入是否会触发监听者重评估，并把权威/最终键放在最后写；禁止手动伪造服务自有的通知信号（如 D-Bus emit、自定义 broadcast），只能写状态并从真实源读回验证。（伪造 D-Bus portal 信号与顺序敏感的 gsettings 写入：向有状态桌面服务重复广播权威状态） `R-univ-g43da5b`
- [ ] 写用户可自由输入的字段时，必须让 placeholder/文档示例只展示解析器已实现并通过测试的格式；禁止在示例中宣传未实现的'便捷简写'，解析器必须对非法输入显式报错而不是静默采用错误值。（输入示例与解析器脱节：占位符宣传的简写 IP 范围格式后端根本不支持） `R-univ-g5e23c5`
- [ ] 写主题/配置解析时必须对'渲染结果不可见'的退化值（如全 Reset）设兜底样式，禁止假设配置永远有意义；写'重新加载/重解析'逻辑时必须同步检查并重置所有依赖旧数据的交互状态和模式，禁止只更新数据层而保留派生状态。（主题配置允许'空样式'静默通过，重解析时丢弃交互状态导致模式卡死） `R-rust-g66d297`
- [ ] 迁移模板/DSL 引擎时，必须先列出旧引擎专有特性清单（方法调用、解包赋值、转义序列）并逐个改写为兼容写法或宏分支，禁止假设语法相同即语义相同；遍历外部配置数据时必须在循环体内对键值做空值守卫。（模板引擎迁移时沿用宿主方言专有语法（元组解包、字符串方法调用、\x 转义）未按新引擎语义重写） `R-univ-g57f9b8`
- [ ] 写多来源资源服务时必须为'缺失即回落'的资源维护单一统一的路径集合判断，禁止按资源类别写独立的 fallback 分支或让未知路径落入通用的 HTML 兜底；生成带缓存戳的引用时必须用实际响应方的 ETag/摘要打戳，禁止复用外壳自身的摘要。（磁盘主题缺图标时错误地回 HTML 外壳而非回落内置主题） `R-rust-gd223af`
- [ ] 写 settings/hot-reload 应用函数时，必须把'每个派生状态归属哪个配置字段'列成清单并在值变化时重建（而非赋值）；禁止让可变状态只在构造函数初始化一次，禁止 append 型容器跨 reload 只增不清。（apply_settings 只做增量赋值，不重置依赖旧配置派生的运行时状态） `R-rust-g61013d`
- [ ] 实现"禁用 X"类配置项时，必须在所有相关代码路径的公共入口处做统一 guard（early return），禁止把拦截条件写进某一个具体分支内部导致其他路径绕过。新增事件/输入子路径时必须先确认它位于已有 disable guard 之后。（禁用开关只在单个入口拦截，鼠标事件有多个分发路径全部漏掉） `R-rust-g303f06`
- [ ] 写基于共享筛选状态的计数或列表时，必须复用与渲染完全相同的过滤谓词，禁止为某个视图单独写一套过滤条件。新增任何消费全局筛选状态的视图时，必须同时补'筛选激活可见且可清除'的 UI 提示。（全局筛选状态只改数据不改 UI，多布局视图各自过滤导致状态不可见且不一致） `R-rust-gf138ee`
- [ ] 写应用启动/初始化代码时，禁止对依赖用户环境的操作（快捷键、端口、剪贴板、单实例锁等）使用 expect/unwrap/panic；必须逐项降级处理并打日志。写桌面应用时，'最小化到托盘' 的默认行为必须区分平台，且手动启动必须显示主窗口，禁止让所有启动路径都静默驻留托盘。（启动关键路径上用 expect 一步失败即退出，且默认以静默托盘方式启动导致用户以为程序没打开） `R-rust-g7961de`
- [ ] 写窗口定位+显示的代码时，必须假定框架的 set_position/move 是异步的：需要严格顺序时用原生同步 API（SetWindowPos 等）或 run_on_main_thread 打包成原子操作。写配置文件解析时，必须在解析前 trim_start_matches('\u{feff}') 剥 BOM，并禁止用 unwrap_or_default 无日志地吞掉 parse 错误。（Tauri 窗口 set_position 是异步的且用户配置文件可能带 UTF-8 BOM） `R-rust-g0d30cf`
- [ ] 写接受 string_view/string_span 的解析函数时，禁止把 data() 直接传给任何 C 风格字符串 API（stoll/stoi/atoi/strcmp/printf %s 等）；必须先拷贝成 null 结尾字符串，或改用带显式长度的 API（如 std::from_chars）。为这类函数写测试时，必须包含'view 是长缓冲区切片'的用例。（向 std::stoll 传入 string_view::data()：非 null 结尾的 UB） `R-cpp-g77890e`
- [ ] 写配置校验时，凡是校验某个可选功能的子字段，必须先判断该功能的启用开关，禁止无条件校验；同类校验超过两条时应提取为独立的 validate 函数返回错误信息，而不是堆在 if-else 链里。（tproxy 校验漏了 useTPROXY 开关判断，未启用时也报错） `R-cpp-ga1943d`
- [ ] 写生成目标语言/API 代码的模板时，所有字面量键名和标识符必须从目标 API 文档逐字抄录并注明出处，禁止凭英语语义自造名称；凡生成外部配置，必须配一个加载后验证生效的冒烟测试。（生成目标端代码时用自造键名而非目标 API 真实标识符） `R-rust-g25945f`
- [ ] 写涉及桌面环境/系统集成的跨平台代码时，必须按运行时探测（环境变量、命令存在性）分支选择后端，禁止假设单一桌面环境或单一命令在全平台可用。（Linux 平台壁纸设置失败：跨平台代码未按桌面环境/环境变量分支处理） `R-rust-g7d7c2b`
- [ ] 写 glob 匹配规则时必须先确认匹配目标字符串的完整形态（是否含 hostname、前缀），并据此选择 * 与 **；禁止凭 pathname 直觉写模式。配置 URL 重定向时必须指向真实存在的目标（含锚点），禁止假设某个页面存在。（Glob patterns for URL matching: ** vs * leading wildcard mismatch） `R-univ-g7353b6`
- [ ] 写 UI 文案、tooltip、帮助文本时，凡是复述了某个可变行为（阈值、开关、默认值、'不会发生 X'式的承诺），必须视为随行为过期的派生物：要么拆成最小行并指向唯一配置入口，禁止把多条行为假设压进一句复合描述；改行为的 PR 必须同步检索并更新所有提到该行为的字符串。（UI 文案复述行为却不受行为约束，行为改了文案悄悄变假） `R-univ-g9e55eb`
- [ ] 写依赖外部系统状态（注册表、配置中心、环境注入的数据）的代码时，必须把该状态建模为 Option 并提供无值时的降级路径（隐藏单个功能而非丢弃整个实体）；禁止用外部持久化 ID 充当内存主键或事件/回调标识，必须生成自己可控的会话 ID。（把可选的外部系统元数据当必需依赖：无注册表项的系统托盘图标被全部丢弃） `R-rust-g1cadd2`
- [ ] 生成条件性输出的数组/对象字段时，'禁用/无值'分支必须返回空集合或直接省略键，禁止用空字符串、null 等占位值塞进集合类型。同时禁止对同一个配置值在同一函数里重复读取多次，应提取为局部变量。（条件性数组字段用空字符串占位导致 JSON 输出脏条目） `R-univ-gf4483b`
- [ ] 当枚举结果会被交给外部工具/进程消费时，必须让双方共享同一个路径/配置解析函数并显式注入环境变量；禁止两侧各自内置默认值。（枚举与消费两侧目录来源不一致：列表接口与外部工具对搜索路径的隐式假设分裂） `R-univ-g6fe0b7`
- [ ] 写用于校验外部/序列化输入（HTML 属性、header、配置、URL）的锚定正则时，必须先 trim 或在 ^ $ 处允许空白字符类；禁止假设输入已规范化，且禁止在匹配失败时静默丢弃而不留日志。（锚定正则校验外部输入时忽略首尾空白导致静默丢弃） `R-univ-g5124c8`
- [ ] 写'运行时开关 vs 声明式配置'并存的状态时，必须先写一个集中的优先级裁决函数并让所有 apply 路径复用，禁止只在某一个触发点加 if 补丁而其余写入路径维持旧逻辑。（toggle-touchpad 只在触发瞬间检查 enabled，全局开关状态与设备配置的优先级没有集中裁决） `R-rust-g1cc7ba`
- [ ] 写热重载/资源替换逻辑时，必须在替换调用前对运行时用户状态做快照并传给恢复路径；禁止把状态恢复只挂在'某个可选缓存存在'的分支上，禁止替换后凭空假设新实例继承了旧状态。（热重载替换资源状态时，必须先快照旧状态再替换，否则用户运行时状态被静默重置） `R-rust-gdbf021`
- [ ] 重命名配置项/设置字段时，必须全局搜索所有使用点（含解构、序列化 key、存储迁移）一并修改，禁止只改定义处；对解构出的设置值做存在性检查，禁止让 undefined 在 === false 之类的宽松比较中静默通过。（解构重命名绕开了设置项改名的全局同步） `R-univ-g7e6be1`
- [ ] 写文档示例代码时必须与当前框架版本的 API/格式保持一致，禁止照抄旧版本语法或写死"支持/不支持"类结论而不引用实现。（文档未随框架版本同步更新（HSL→oklch、@layer base 移除、FAQ 答案过时）） `R-univ-g08045f`
- [ ] 写读取配置/环境/用户输入的代码时必须假设字段可能不存在，禁止直接对可能为 None 的值链式调用字符串方法；写'首次运行'路径时必须用干净环境（无配置文件）验证，禁止只在本机已有配置的状态下测试。（首次运行时 None 配置值直接参与字符串方法调用导致启动崩溃） `R-univ-g37b99c`
- [ ] 写 struct 字段和其对应的外部配置键时必须保持拼写逐字符一致，最好用常量绑定；禁止手写多文件重命名，必须用 IDE/lsp rename 或编译错误驱动改全。（拼写错误贯穿多文件：Rust 编译器能拦同一 crate 内的重命名，但字符串键与外部引用会漏网） `R-rust-gae5d7a`
- [ ] 写 C++ 时，禁止把 string_view 的 data()/指针直接传给要求 null-terminated 的 C API（stoll、fopen、printf 的 %s 等）；要么先拷贝成 std::string/wstring，要么改用按 (begin, end) 或长度解析的 API（如 from_chars）。写解析函数时必须增加一个『view 是长缓冲区切片、不以 null 结尾』的回归测试。（把 string_view::data() 当 C 字符串传给需要 null-terminated 的 API） `R-cpp-gbfb50b`

## gateway
- [ ] 写任何把外部字节解码为文本的代码时，必须先消费传输层声明的编码（Content-Type charset、meta charset），禁止默认 `from_utf8_lossy`/`errors='replace'` 且不产生任何警告或错误路径；当同一工具存在两条取同一资源的路径时，必须让它们共享同一个解码函数。（HTTP 响应体解码时硬编码 UTF-8，用 from_utf8_lossy 静默损坏非 UTF-8 页面） `R-rust-g9eda2d`
- [ ] 写 URL/路径/标识符的拼接或补全逻辑时，必须先解析输入并检测其是否已是完整形态，禁止按协议或外部标志硬编码假设输入格式唯一。（假设 req.url 永远是相对路径导致代理拼接出错误 URL） `R-univ-gcb3f9a`
- [ ] 写 URL/路径拼接时必须先用解析器检测输入是否已包含 scheme/host，禁止仅凭外部状态（协议、分支变量）假设输入是纯相对路径。（代理/转发层拼接绝对 URL 时丢弃请求自带的绝对形式 URL） `R-univ-g1b9071`
- [ ] 写解析/转发外部输入的 URL、路径、地址时，必须先校验或分支处理其所有合法形态（如 absolute-form vs origin-form），禁止根据当前测试样例的形态做隐式假设后直接拼接。（代理转发时假设 HTTP 请求 URL 是相对路径，未处理绝对形式 URI） `R-univ-g9c390b`
- [ ] 写 URL 时必须用 URL 构造器或对每个可选组件（端口、路径、query）做空值兜底后再拼接；禁止直接把可能为空/undefined 的变量嵌进 URL 模板字符串。（拼接 URL 时对默认端口 80/443 强行附加 ":port" 导致连接失败） `R-univ-g2d9b73`
- [ ] 写任何输出位置/偏移/数值的单位语义（列、字节、时间戳、时区）时，必须把单位作为协议字段显式声明给消费者，禁止依赖内部约定或默认值兜底；同时禁止只用 ASCII 输入做这类输出的测试。（SARIF 输出缺少 columnKind，消费者按错误列单位解读位置） `R-rust-g812bdc`
- [ ] 写帧/消息流消费循环时，遇到非目标类型的帧必须 continue 跳过，禁止用 return/break 提前终止整个读取；同一流的多个提取/消费路径必须抽成共享函数，禁止各写一份循环。（帧流循环遇非数据帧提前 return 导致静默截断） `R-rust-g9baaa0`
- [ ] 写合并/拼接集合类值的代码时必须复用已有的去重或校验辅助函数，禁止在第二条路径上重新写裸拼接。若现有辅助函数的参数签名（如 &'static str）过严，优先放宽签名复用，禁止绕开它另写一份逻辑。（合并路径绕过构建路径已有的去重守卫，导致重复集合元素） `R-rust-gb885f6`
- [ ] 写错误链/wrapper 解包代码时必须用循环剥离到链尾，禁止按当前调用路径的包装层数硬编码固定次数的 downcast/getCause/unwrap 嵌套；当解包失败会落入兜底分类时，禁止静默吞掉而是要让类型判定可达根错误。（硬编码解包层数的错误下穿（downcast）在多层包装下静默失败） `R-rust-g0872c9`
- [ ] 写遍历 error/source 链做类型判断的代码时，必须用 while/loop 而不是固定次数的 .source() 调用，禁止假设错误链只有一层。修复某处错误链逻辑时，必须 grep 同一模式的拷贝副本并同步修改，禁止只改发现 bug 的那份。（错误链固定剥一层导致嵌套包装错误被误判为 500 而非 413） `R-rust-g94388b`
- [ ] 写探活/健康检查请求时必须只包含协议 schema 强制要求的字段，禁止为了'省 token'或'返回快'而塞入对模型语义敏感的可选参数（max_tokens、max_output_tokens、response_format 等）。修复这类 400 时禁止按当前已知模型逐个加常量，必须按协议 dialect 分流并注明外部契约来源。（Connection probe hardcodes token limits that specific model families reject） `R-rust-g9bc2cc`
- [ ] 写任何出站网络客户端时，必须在拨号前经过显式的路由决策函数来处理代理环境（HTTPS_PROXY/NO_PROXY），禁止让第三方 matcher 的失败或部分能力（IP 字面量、认证字段）静默降级为无代理直连；不支持的模式必须显式失败，不能回退到安全性更弱的路径。（出站连接忽略代理环境变量，且解析失败时静默降级为裸公网路径） `R-rust-g2a6b15`
- [ ] 写'缺失字段补默认值'的代码时，必须查证协议/规范规定的正确默认值或基于内容推断，禁止用最常见场景的典型值充当兜底（那是隐藏的类型假设，不是默认值）。（为缺失 Content-Type 的响应补默认值时，把兜底类型硬编码为 text/html，导致纯文本被当 HTML 渲染而破坏格式） `R-univ-g3ee633`
- [ ] 写依赖宿主/平台版本的可选能力参数（extraHeaders、权限 flag、枚举常量）时，必须用 hasOwnProperty/feature detection 在运行时探测后再追加，禁止硬编码固定的参数数组。（浏览器扩展调用平台 API 的 opt-in 参数必须做能力检测，而不是写死参数列表） `R-univ-g05523a`
- [ ] 在与其他路由共享前缀下新增端点时，必须让不属于本功能的请求 next() 放行给后续 router，禁止写不带 next 的终结式 handler 假设独占该路径；有副作用的中间件（非幂等鉴权、计数、占槽）禁止写成路由级前置中间件导致同一请求执行两次。（新增路由遮蔽同前缀既有端点：无 next 的兜底 handler 抢占所有请求） `R-univ-g80dd03`
- [ ] 写任何 HTTP 客户端代码时必须在读取响应体之前校验状态码（error_for_status 或显式 2xx 检查），禁止把 send() 成功当作业务成功；写宽松/兜底的 HTML 解析器时必须过滤指向源站自身的链接，禁止无来源过滤地接受所有 <a href>。（HTTP 响应未校验状态码就解析 HTML，非 2xx 垃圾页面被当成有效结果） `R-rust-g9fcc30`
- [ ] 写'应该 X 的判定函数'时必须立刻检查它在唯一消费点（错误构造/决策处）被实际引用，禁止只定义函数加注释就交付；写可重试/可信状态码白名单时必须查证 provider 文档中的非标准码并在注释中标注来源，且测试必须通过真实调用路径断言行为，禁止只单测分类函数。（重试判定函数是 dead code：分类逻辑存在但从未接线到错误处理路径） `R-rust-g164926`
- [ ] 写条件请求（ETag/304）时必须让验证器覆盖响应体中的每一个数据源，禁止只基于主资源计算 ETag 而把其他来源的数据塞进同一个 body；同时读验证器和写验证器（If-Match）语义不同时必须显式分离。（ETag 只覆盖文档自身内容，遗漏了同响应体里来自外部源的动态数据） `R-rust-gba21e1`
- [ ] 写 HTTP 服务端时必须显式考虑半关闭客户端（请求后关闭写半边）并保证响应仍会完整写回；禁止把客户端 EOF/FIN 当作取消 in-flight 响应的理由，禁止只靠普通客户端和健康检查验证连通性。（HTTP/1.1 半关闭（client EOF）被当作断连，服务端丢弃仍在计算的响应） `R-rust-g34d9b1`
- [ ] 解析任何外部来源的数值头/字段时，必须先校验 is_finite 并 clamp 到业务上限，禁止直接传入有 panic 前置条件的 API（如 from_secs_f64）；指数退避必须对 attempt 指数设上限。（解析不可信的外部数值头时未防御非法/非有限值导致 panic） `R-rust-gd63e76`
- [ ] 写依赖 Intl/ICU/OS 时区映射的代码时必须允许查表 miss（返回 undefined 并让调用方省略该字段），禁止在请求关键路径上对 undefined 抛致命错误；打包自带 Chromium/Electron 时禁止假设其 ICU 数据覆盖最新 OS 更新。（Intl.timeZone 为 undefined 时直接抛错而非降级：依赖 OS/ICU 时区映射链路的代码必须对未映射 ID 兜底） `R-electron-g86bd8b`
- [ ] 拼接 URL 时必须先确认各字段是否已包含分隔符（`search`/`hash` 自带 `?`/`#`），优先使用现成的整体字段或 URL 构造 API；禁止对自带分隔符的字段再硬编码 `?`、`#`、`/` 等分隔符。（手工拼接 URL 时硬编码分隔符 `?` 和 `#`，与浏览器 location 属性已有的分隔符重复） `R-univ-g359017`
- [ ] 写依赖重定向的下游逻辑时，必须显式传递并使用最终 URL（response.url / final_url），禁止从 history[0] 反推原始请求 URL 来代替当前坐标；跨语言 FFI 结构体新增字段时，必须给消费端实现空值兜底或默认回退到请求 URL，并禁止在构造点集群里散落裸空值而无人校验。（跟随重定向后仍用原始 URL 推导路径，丢失 final_url 导致递归逻辑失效） `R-python-gc4724b`
- [ ] 写网络响应/字节流处理时，必须使用协议声明（charset/Content-Type）解码并把所有 chunk 拼齐后再判断，禁止用硬编码编码或 NUL 等字节特征猜测二进制；过滤/匹配逻辑必须放在解码之后，未知编码必须 fail-safe 上抛而不是静默截断。（响应体解码硬编码 UTF-8 且用 NUL 判断二进制，忽略声明 charset） `R-python-g20b07e`
- [ ] 写文件名/资源名推导逻辑时必须把所有输入源（HTTP 头、URL、用户对话框返回值）汇入同一个 sanitize→resolve→dedupe 管道，禁止在调用点各自用 filepath.Base/split('.') 就地取名。从带 '.' 的字符串切分扩展名前必须验证后缀确是扩展名（如版本号 app-v1.11.1 的 '.1' 不是），禁止裸 split('.').pop()。（Derive download filenames from server metadata, not raw URL path） `R-univ-g4e34b4`
- [ ] 修 lint 警告时必须先弄清原检查的语义（防什么、放行什么），禁止用表面相似但条件不同的表达式替换；遍历请求对象属性时优先用 Object.keys/Object.entries 替代 for-in + hasOwnProperty。（修复 no-prototype-builtins lint 警告时误删了 hasOwnProperty 过滤，改变查询过滤语义） `R-univ-g4dea29`
- [ ] 写错误处理响应时必须在 body 中返回结构化错误信息（如 {error: msg}），禁止只用 .end()/空 body 结束响应；凡是发送响应的地方，确保测试真的断言了响应体的内容而不只是状态码。（错误响应调用 .end() 不带响应体，客户端拿到空 body 无法解析错误信息） `R-univ-g578d8c`
- [ ] 写协议翻译层时必须把「显式关闭」与「未传」区分成不同的内部值，禁止把显式禁用折叠成 Option::None/缺字段交给外部系统默认；修复一个映射 bug 时必须枚举该语义能到达的所有出口路径并逐一加测试，禁止只修复现的那条 wire。（把「不发送参数」当成中性语义：vendor 默认值一变，省略即等于启用） `R-rust-g436530`
- [ ] 升级 0.x 依赖的大版本时，必须先查阅该版本的 breaking changes 清单并逐一核对调用点，禁止只改 Cargo.toml 版本号然后靠编译器报错被动修补。（依赖大版本升级时未系统性适配破坏性 API 变更（reqwest 0.12→0.13 query 参数构造方式）） `R-rust-ga2ff37`
- [ ] 写 axum（0.13+）路由时必须使用 `{param}` / `{*wildcard}` 语法，禁止 `:param` 和 `*wildcard`；跨框架迁移路由定义时禁止照搬旧语法字符串，必须核对当前框架的路径参数规范。（axum 0.13+ 路由参数语法从 :id 改为 {id}，旧写法静默失效） `R-rust-ga0b121`
- [ ] 写轮询/等待外部任务状态的循环时，必须只把显式确认的失败状态当作失败条件，未知状态默认继续轮询并靠 deadline 超时兜底；禁止对未枚举的中间状态直接抛错。（轮询循环用封闭状态白名单，未覆盖的中间状态被误判为失败） `R-rust-g652f17`
- [ ] 对接外部 API 的轮询/状态机时，必须先枚举协议文档中的全部状态常量（含成功态），未知状态单独处理而非一律当失败；透传错误时必须优先使用上游结构化错误字段（如 starling key/message）并原样透传 code 与 message，禁止自行拼接英文叙述句替代。（轮询状态机未覆盖上游成功态，且错误信息拼接缺少协议字段） `R-rust-g2f06e9`
- [ ] 写 reqwest/HTTP 客户端 query 参数时必须传入可序列化为对象形状的值（&[(k, v)] 切片或 struct），禁止把单个 &(k, v) 元组直接传给 .query()。（reqwest .query() 误传元组导致参数序列化错误） `R-rust-g68b7a0`
- [ ] 写无 body 的 PUT 请求时必须显式设置 Content-Length: 0（或发送空 body），禁止依赖 HTTP 客户端库的默认头行为。维护 HTTP 客户端代码生成器时，必须按"有无 requestBody"分支生成差异化的请求构造，禁止让所有方法共用同一模板。（无 body 的 PUT 请求未设置 Content-Length: 0，服务器可能拒绝或挂起） `R-rust-gc01162`
- [ ] 写缓存型 HTTP 客户端/会话时必须设连接池空闲上限和超时，且失败路径必须 drop 会话并用新会话重试一次；禁止用 e.to_string() 作为最终错误消息——必须遍历 source() 链保留根因。（复用带缓存的 keep-alive HTTP 会话时缺少失败重试与完整错误链） `R-rust-g9afd85`
- [ ] 写 HTTP/IPC handler 里的 IO 调用时必须用 match/Result 显式处理失败分支并返回错误响应，禁止 expect/unwrap/panic；禁止把 exists() 等前置检查当作后续 IO 成功的保证。（HTTP 处理器中禁止 expect/unwrap：IO 失败必须转为错误响应而非 panic） `R-rust-g196395`
- [ ] 解析系统/内核结构体或外部二进制格式时，必须用直接描述该记录布局/版本的标志位（vflag、version、type 字段）做分支，禁止用语义相近但来源不同的字段（如地址族、调用方上下文）来推断布局。（解析系统结构体时应按协议版本/类型标志选择字段布局，而非按看似相关的来源字段推断） `R-cpp-gbc427e`
- [ ] 写外部 API 客户端时必须把 host 与 API 版本分成独立常量（或单一 URL 构造函数），并让测试从该构造函数派生 URL；禁止在测试里重新硬编码与源码重复的完整端点字符串。（第三方 API base URL 硬编码且带版本路径，升级 feed 只能全库改字符串） `R-univ-gfd496b`
- [ ] 写基于 DOM 状态的事件守卫时，必须考虑同一次事件传播中页面代码会修改该状态：凡'不接管'会让下游监听器产生副作用的属性（如 target="_blank"），必须无条件接管，禁止以'此刻还缺少某属性'为由放行。修复用户报告的 bug 前，必须先在真实站点上用探针复现并读出页面真实 DOM 形态，禁止仅凭 issue 描述构造模型。（链接守卫只看点击开始时的状态：href 为空的 _blank 链接在冒泡途中被 shell 插件打开） `R-univ-g0ec666`
- [ ] 写需要被外部（非本机进程）连接的 socket 时，必须 bind 到 0.0.0.0/[::] 或从配置读取 bind 地址；禁止把 127.0.0.1 作为网络服务代码的默认 bind 硬编码。（UDP 绑定 127.0.0.1 导致跨主机通信失败（OS error 22）） `R-rust-gc3ca5a`
- [ ] 写'遍历全部配置并实例化资源'的通用路径时，必须先盘点并显式排除已被专用路径创建的类别，或改为单一幂等注册表（get_or_create）；禁止让两条代码路径各自创建同一资源而无去重守卫。（通用 endpoint 构建循环未排除已单独构建的实例，导致同一 Thunder Broker 重复创建） `R-rust-g0c32ec`
- [ ] 写 anyOf/oneOf/union 类型的运行时取值或 schema 解析时，必须用实际数据（key 重合度、discriminator 字段）选择分支，禁止按数组顺序取第一个能解析成功的分支；禁止用'把整个 payload 塞进某个字段'这类启发式兜底掩盖分支选错。（anyOf 多分支 schema 盲取第一个分支导致返回值被错误映射/重复） `R-rust-g4b202b`
- [ ] 写重构代码时必须把原有日志/trace 当作不可丢失的契约随代码路径迁移，禁止在改写调用点、错误处理（如 `?` 改 match）时静默删除关键路径的日志语句。（重构调用点时丢失关键路径的可观测性日志（Rule Found）） `R-rust-g74739d`
- [ ] 写爬虫/数据聚合的列表→详情两级抓取时，必须在解析前校验详情页关键结构存在，缺失时返回 null 并在列表层过滤；禁止对选择器结果用非空断言直接 `.trim()`/`.length` 取值。（聚合列表页抓取详情时未处理已删除/跳错误页的条目） `R-univ-ga09614`
- [ ] 写循环内批量拉取外部资源的代码时，必须为单条请求加错误边界并对可恢复错误（404/超时）降级保留已有数据，禁止让单条目异常向上传导导致整个聚合失败；只捕获你明确能处理的错误类型和状态码，其余必须 rethrow。（列表页拉详情时未对上游 404 容错，一条失败炸掉整个 feed） `R-univ-gfb5efd`
- [ ] 写对 IP/地址做外部查询（DNS、PTR、geo、whois 等）的代码时，必须在查询函数入口处按完整地址类别集合（unspecified/loopback/link-local/broadcast/multicast/mapped）统一短路，禁止只按个案清单打补丁或只在单个调用点过滤；所有可能触发查询的公开入口必须走同一个谓词。（对特殊用途 IP（0.0.0.0/广播/组播）执行反向 DNS 查询，被 /etc/hosts 黑名单污染解析结果） `R-rust-ga64172`
- [ ] 调用无文档/无版本保证的第三方 API 时，必须在请求体旁注释字段契约来源和日期，并对响应/状态码做显式校验与带契约信息的错误提示；禁止假设当前字段集就是完整契约。（调用第三方隐藏 API 时请求体缺少服务端要求的必要字段导致下载失败） `R-univ-ge2e13e`
- [ ] 写含 spread 合并的对象时，必须把默认值填充放在合并完成之后用 || / ?? 显式兜底，禁止把默认值硬编码在被展开对象之前的字面量里。（构造响应对象时硬编码默认字段写在展开前面，导致上游数据被覆盖且缺省时无兜底） `R-univ-gb4319b`
- [ ] 写基于路径的扩展名/后缀判断时必须先取 basename 再匹配，禁止对完整 path 用含 `\.` 的正则直接判定。（用全路径正则检测文件扩展名，误伤含点号的目录） `R-univ-g4fb961`
- [ ] 写正则判断路径/URL 末尾特征（如扩展名）时，必须用否定字符类排除路径分隔符（如 `[^/]*$`），禁止用 `.*$` 这类会跨路径段匹配的贪婪通配；测试用例必须包含路径中带点但末段无扩展名的场景。（Regex 匹配文件扩展名时用 `.*` 误吞路径中的点，导致含点路径无法命中 extensions 逻辑） `R-univ-gbcb429`
- [ ] 写路径/文件标识匹配时必须先 canonicalize 两边再比较绝对路径，禁止用 ends_with、后缀截取或字符串包含来判断两个路径是否指向同一文件。当同一逻辑出现在多个入口（CLI/服务/工具）时，必须抽成单一共享函数。（用字符串后缀匹配文件路径，同名文件跨仓库串扰） `R-rust-g20f572`
- [ ] 写 URL/query 编码、转义、过滤时必须按规范的白名单放行、其余全部编码，禁止用黑名单枚举'已知危险字符'；优先复用语言标准库或成熟 crate（percent-encoding、encodeURIComponent），不要手写编码器。（URL 编码必须用 unreserved 白名单，不能靠黑名单枚举危险字符） `R-univ-g75213e`
- [ ] 写路径/前缀匹配时必须检查前缀后的边界（结尾或 '/'），禁止直接用 starts_with/startsWith/startswith 决定路由归属；必须为'共享前缀但不属于'的相邻路径补一条反例测试。（路径匹配用 starts_with 前缀判断，吞掉共享前缀的无关路由） `R-rust-g8285d0`
- [ ] 写协议消息构造/发送代码时，必须以接收方的消息尺寸限制（协议常量或对端实现缓冲）为唯一上限并按协议规定的续接机制分片，禁止只按发送方缓冲区大小一次性整块发送。跨缓冲复制时必须保证目标容量 ≥ 源容量且长度计算包含终止符（StrSize/sizeof，禁止 StrLen/strlen）。（协议消息超过对端接收缓冲区上限导致静默丢弃，必须按对端协议限制分片） `R-cpp-gb40088`
- [ ] 写'字符串转 IP/地址'逻辑时，必须区分字面量解析与 DNS 名字解析两条路径，字面量失败必须显式 fallback 到真正的 resolver；禁止把仅接受字面量的工具函数当作完整 resolve，也禁止把原始主机名透传给已假定拿到 IP 的下游接口。（DNS 解析辅助函数被误当作'仅接受 IP 字面量'的判定，主机名走 UDP/R-UDP 路径静默失败） `R-univ-gf13bfc`
- [ ] 写网络代码时，解析地址所用的 API 必须与 socket 的地址族专用 API 一致（用 GetIP4/AF_INET 对配 IPv4 socket），禁止用通用解析函数的返回值直接喂给硬编码地址族的 socket；组合两个组件前必须显式校验地址族/协议版本匹配，不匹配时显式降级或报错。（syslog UDP socket 绑定默认 ListenIP 导致 IPv4-only 发送静默失效） `R-univ-g103924`
- [ ] 写 HTTP method 分派/守卫逻辑时，必须把 HEAD 视为 GET 的等价路径（除非有明确 HEAD handler）；禁止对 method 做枚举特判时只写 "GET" 字面量而不考虑 HEAD。（HEAD 请求被当作独立方法处理，遗漏了 HTTP 语义中 HEAD=GET 的等价性） `R-univ-g191407`
- [ ] 写带可配置外部契约（如 0/1-based 编号、枚举命名风格）的代码时，必须让该配置贯穿所有出入站边界（解析、序列化、派生方法），禁止只在解析侧应用后让内部表示直接泄漏到响应。（配置开关只应用到入站解析，未贯穿出站序列化，导致 API 契约不对称） `R-rust-g9be4cf`
- [ ] 写 nginx/反代配置代理 WebSocket 时必须设 proxy_http_version 1.1、用 map 生成 Connection 头、复写整组 proxy_set_header，并把 read/send timeout 提到长连接级别；禁止在已有 proxy_set_header 的块里只新增一条头并依赖继承。（nginx 反代 WebSocket 缺少 Upgrade/Connection 头与超时配置） `R-univ-gc15630`
- [ ] 写解析器/查询预处理时必须让语法识别与重写逻辑共享同一套语法单元认知（修饰符可在任意位置），禁止把某种字面量复用到另一种字面量的处理路径；解析不可信输入的入口必须 catch_unwind 兜底转为 Err，禁止让底层 panic 冒泡成连接/进程级故障。（手写解析器只覆盖常见语法形态且把底层 panic 暴露给不可信输入） `R-rust-g6df4bd`
- [ ] 写对第三方服务的新 HTTP 端点调用时，必须复用该服务已有的统一请求封装（含 headers/认证）；禁止手写裸 requests.get/fetch 而绕过公共客户端。（新增第三方 API 端点调用时遗漏必需的 HTTP 头） `R-univ-ge443c7`
- [ ] 写接收/返回 URL 的回调式 API 时，必须明确契约允许的成分（pathname 还是 path），并在边界处 parse 校验成分，禁止把含 search/hash 的字符串当 pathname 做字符串拼接合并；合并 query 时必须参数级 merge，禁止直接 `a + '?' + b`。（URL 拼接时把含 search/hash 的目标当作纯 pathname 处理，导致二次 `?` 或 query 落入 hash） `R-univ-gdcf326`
- [ ] 写 URL 重写/重定向/拼接逻辑时，必须先 parseUrl 把目标拆成 pathname/search/hash 组件再合并，禁止把含 query 或 hash 的目标当作纯 pathname 做字符串级追加。合并 query 时必须参考标准语义（QSA：保留双方、目标在前），hash 必须永远放在合并后 query 的最后。（字符串拼接 URL 时未解析目标中的 query/hash，导致 request query 被拼在整串之后） `R-univ-g31b00d`
- [ ] 写调用 LLM chat API 的客户端时，必须按模型家族分支处理预算：对推理模型（gpt-oss/o1/r1 类）必须加 reasoning token 余量并显式传 reasoning_effort，禁止对所有模型复用同一个 max_tokens；且必须在检查文本前检查 finish_reason=='length' 并把它视为截断失败，禁止把空正文当作普通错误吞掉。（推理模型把 reasoning 算进 max_tokens，200 + finish_reason:length 掩盖了空回答） `R-python-g90b9ca`
- [ ] 写自定义解析器（URL/分隔符文本/协议帧）时，必须先按原始分隔符切分出字段，再对每个字段单独反转义/解码，禁止对整段原始文本先 decode 再切分；能用语言标准库（如 URLSearchParams）就不要手写。（手写 query 解析先 decode 再按 '=' 切分，破坏含 '=' 的编码值（如 base64）） `R-univ-g59bc94`
- [ ] 写 URL 路由/匹配逻辑时必须保留输入路径的原始形态（尤其尾部斜杠），等价性归一化只能在显式、可配置的兼容层做；禁止在框架核心静默 strip/normalize 用户输入中可能有语义的字符。（路由器匹配前归一化 URL 会抹掉尾部斜杠的语义） `R-rust-ga13a2b`

## gateway, i18n
- [ ] 写错误文案/诊断提示时必须枚举该错误码下所有 details/cause 变体并逐一检查措辞是否仍然成立；禁止让最显眼的成因的措辞覆盖整个错误码。（一个错误码只配一条文案，掩盖了其中完全不同的具体成因） `R-univ-g5a9807`
- [ ] 写'按名称查找实体'的逻辑时，必须先识别哪些实体有固定 ID 且对外暴露本地化/显示名，并在查找入口将其别名归一到 ID；禁止让外部 API 暴露的名字直接与数据库存储名做精确等值匹配。（按名称查找特殊实体时忽略本地化名称） `R-univ-g3e700c`

## gateway, i18n, security
- [ ] 写模板时禁止设置 escape="none"/|safe 来'方便'内插动态数据；确需关闭转义时必须先证明该变量不含用户输入。所有进入 URL、HTML 属性或 HTML 片段的用户可控字符串必须在入口处做字符白名单校验，禁止依赖 i18n 占位符或字符串拼接来传递动态数据进标记语言。（把用户输入通过 i18n 字符串拼接进 HTML 属性，模板转义被显式关闭导致 XSS） `R-rust-g9c2258`

## gateway, im-channel
- [ ] 写'记录来源/回执目标'这类路由元数据时，必须先定义合法目标集合（白名单：用户可达的终端会话），禁止用黑名单排除法并接受任何'非内部'会话；当操作可以嵌套发生时，必须写出递归继承规则，禁止只处理一层。（记录'消息来源'时接受了同为会话的嵌套来源，导致回执路由到无法运行会话的共享 DM） `R-rust-g396157`
- [ ] 写处理'可能是路径也可能是完整 URL'的字段时，必须先用 url.parse/等价探测 scheme+host 再分支处理，禁止按单一假设直接拼接；解析结果中的 hostname/origin 为 undefined/空时禁止继续向下传递。（代理转发器假设绝对 URL 与相对 URL 同构，解析时 host 丢失导致回环连接） `R-univ-g66c36a`
- [ ] 写协议超时/失败路径时必须先问'这个状态可恢复吗、本机能否补偿'，禁止把对端未观察到的行为差异直接编码成终止连接的致命错误；任何 fail-fast 前必须有真实对端的抓包/日志证据支持该假设。（把'对端不按预期行事'编码成硬超时直接杀死连接，而不是降级为警告并补上缺失的协议角色） `R-rust-gb83c90`
- [ ] 写流式代理/协议转换层时必须把上游输出视为可能违反下游 schema，对分片类字段（index/part/sequence）做有状态校验与合成，且对携带完整字段的帧保持字节级透传；禁止用帧内位置或数组下标等不可靠信息推断分片归属，禁止假设上游实现与官方 schema 一致。（SSE 代理透传 delta 帧时未补齐下游 schema 必需的分片字段（index），导致并行分片被客户端合并） `R-rust-g441779`
- [ ] 写二进制/多字段定界解析时，必须让每次字段查找以当前游标为起点，游标只按消费的字节数精确推进；禁止从头 indexOf 重新搜索并用 +2 之类的魔法数补偿偏移。（解析二进制多字段时重用全局 indexOf(0) 与偏移量算错，导致后续字段错位） `R-rust-gaf78a0`
- [ ] 写定长帧/头解析时必须用 read_exact（或等价的 fill_buf 循环）而不是单次 read 并假设读满；禁止用 read() 的返回值之外的缓冲区内容做协议解析。（read() 一次调用不保证读满缓冲区：定长协议头必须用 read_exact） `R-rust-g0236e8`
- [ ] 写「判断是否同一资源」的逻辑时，必须以稳定 id（从路径解析出的实体标识）为准，禁止用完整 URL/path 字符串做相等比较；URL 比对只允许作为无 id 时的回退，且必须先锁定 scheme/host/port。（Compare resource identity by stable id, not by route-qualified URL string） `R-rust-g8d6d96`
- [ ] 写 URL/路径/文件等'同一资源的多种表达形式'的相等比较时，必须先解析出稳定身份字段（host、资源 id、canonical path）再按字段比较，禁止对规范化后的整串直接判等。（URL 相等性比较必须基于资源标识（id）而非完整 URL 字符串） `R-python-gda4f78`
- [ ] 写 starts_with/ends_with 形式的多前缀白名单时，必须把前缀集合提取为单一常量并用循环匹配，禁止在判定函数里逐条内联硬编码；凡存在 URL 编码变体（如 %3A）的输入，必须为每个合法值同时覆盖编码与裸形态。（前缀/枚举白名单新增来源时未同步所有判定点） `R-rust-g80331a`
- [ ] 写用于网络传输的 serde/多态枚举时必须显式声明 tag 判别字段并在 API 文档中注明；禁止只加 rename_all 就把多变体 enum 直接当 wire 协议发出。（serde 多变体 wire enum 缺少 tag 判别字段，客户端无法区分消息类型） `R-rust-g5a9efb`
- [ ] 写代理/中转层转发 SSE 或 chunked 响应时，必须逐跳透传原始字节流（ReadableStream/chunk 事件），禁止 await 完整 body、JSON 重组或静默降级到缓冲协议；降级必须显式失败（如 425/426）而不是静默回退。（代理链中转层把 SSE 流降级为缓冲响应） `R-rust-g34f44c`
- [ ] 写流式消息聚合/持久化时必须把 turn 建模为有序 segment 列表，遇到工具、状态等屏障事件必须封口当前文本段并让后续内容落入新段；禁止用单个可变行无差别累积全部 delta。（流式消息持久化把整个 turn 的 assistant 输出当成单行累加，跨工具事件的时序被打乱） `R-rust-gf86adc`
- [ ] 写跨平台 socket/pipe I/O 时必须按平台分派读写策略，禁止把 Unix 的非阻塞轮询 + Ok(0)==EOF 语义直接套用到 Windows named pipe；遇到底层是 overlapped I/O 的对象时必须用等待+取消机制区分 pending 与 closed。（不要在 Windows 命名管道上用非阻塞轮询读：把 ERROR_IO_PENDING/zero-read 当成流结束） `R-rust-ge70436`
- [ ] 写服务器端提取/解析外部输入的代码时，禁止对任何可能因客户端行为失败的 Result 使用 unwrap/expect；必须用 ? 冒泡为 HTTP 错误响应，并与同函数内相邻代码的错误处理风格保持一致。（服务器代码在处理外部输入路径时用 .unwrap() 导致不完整请求体直接 panic） `R-rust-g46a73f`
- [ ] 写流式/SSE 解析时必须把错误帧提升为请求级终态（terminal error）并结算已产出用量，禁止把传输层建流成功当作业务成功。写错误归属/重试/熔断判断时必须在单一归一化出口完成分类，禁止在调用点散落 http_status 或错误码白名单比对。（流内错误帧被当作成功：把'传输层成功'误当'业务成功'，且用硬编码错误分类打补丁） `R-rust-g42babc`
- [ ] 写流式协议转换/适配层时必须先枚举并处理所有失败帧（error、failed、aborted）再写成功帧，禁止用默认空分支吞掉未知的 type；写 finish/状态判定时必须让'截断/不完整'语义优先于结构特征（如有无工具调用），并为每种失败帧形状写 failure-first 测试。（跨协议适配器只映射成功路径，错误帧与截断语义被静默吞掉） `R-rust-gf49261`
- [ ] 写错误/降级分支时必须同时产生一条服务端可观测记录（日志/指标），禁止只把错误转发给客户端就当处理完毕；写对外 wire 协议时必须同时考虑客户端宽容 fallback 会静默吞掉不匹配形状（必要时双形状发送）；写带关联 ID 的日志时必须在构造点就填好 ID，禁止依赖 Default 留空等下游回填。（流式失败路径只把错误发给客户端，服务端日志与其他消费者全盲） `R-go-g849e16`
- [ ] 写 HTTP 响应解析时必须先按 method(HEAD) 和 status(204/304/1xx) 判断是否该有 body，禁止只信 Content-Length/Transfer-Encoding 的字节数。写会重试 IO 错误的封装层时必须把『调用方超时』实现为独立 deadline 并在重试点检查，禁止让底层 timeout 语义静默降级为重试间隔。（HEAD/204/304 响应被当作有 body 处理，TLS 读循环又吞掉超时，导致读取挂死） `R-rust-gd319c1`
- [ ] 写 IPC/socket 客户端读取时必须基于协议消息边界（长度前缀/分隔符/短读）判断结束，禁止对不关闭连接的对端使用 read_to_end/read_until EOF 这类依赖对端 close 的阻塞读取。（Unix socket 上用 read_to_end 等待 EOF 导致永久挂起） `R-rust-gce1416`
- [ ] 写 FFI 内核结构体（libc/Dk/handle 类型）初始化时必须用 mem::zeroed() 后逐字段赋值，禁止用结构体字面量枚举全部字段；跨平台长度字段赋值时必须显式 `as _` 转换，禁止直接赋 usize。（手工逐字段初始化 libc::msghdr 等内核结构体导致 musl 平台编译失败） `R-rust-g3f3cef`
- [ ] 使用 reqwest（或任何 feature 门控能力的 HTTP 客户端）请求外部 API 时，必须同时启用对应解压 feature 和 builder 解压开关，禁止只改其中一处；对未压缩 fixture 的单测不能作为解压能力的验证，必须有打真实/压缩响应的集成测试。（reqwest 客户端未启用解压 feature，导致压缩响应处理失败） `R-rust-g430216`
- [ ] 写第三方 API 解析代码时必须以抓取到的真实响应样本为准命名字段，禁止凭想象罗列多个猜测键名并用 or_else 兜底链掩盖不确定性；所有解析分支必须覆盖 None 情况（日志或显式错误），禁止静默返回空值。（Guessing upstream API field names instead of extracting them from real responses） `R-rust-gabd93f`
- [ ] 写跨层错误传递时必须在边界保留结构化的错误原因（枚举/cause 字段）供上游分类，禁止把 ErrorKind 等机器可读信息折叠成字符串后用 message.contains 反向猜测语义。（把传输层错误压扁成单一 refusal 字符串，下游只能靠 message 子串猜原因） `R-rust-gcefd5b`
- [ ] 写跨层错误传播时，必须在错误类型里保留机器可判别的结构化原因（枚举、ErrorKind、错误码），展示消息字符串只许给人读；禁止上层用 contains/正则匹配错误消息文本来做程序分支。（错误分类依赖匹配错误消息文本，而非保留结构化的失败原因） `R-rust-ge93826`
- [ ] 写可取消的异步 I/O 时必须把从发起请求到读完响应体（含错误响应体）的整个 future 包进同一个 select!/CancellationToken 作用域，禁止只竞速第一个 await 而让后续读取步骤逃逸取消保护。（Cancellation must cover the entire request lifecycle, not just the send() future） `R-rust-gc692e9`
- [ ] 写排序/优先级逻辑时，禁止用类别成员资格的布尔（is_xxx）做排序键；必须把每个候选值按实际后果显式分级（如 u8 preference），并用表格化测试逐一断言每级的样例输入。（排序键用粗粒度布尔标志（is_ipv6）导致错误优先级：把 link-local IPv6 排在可用的 IPv4 之前） `R-rust-gfa79ca`
- [ ] 写错误传播代码时必须在源头定义结构化错误类型（enum/kind/code），禁止把错误类别编码进人类可读消息再在下游用字符串匹配恢复语义；若消息必须穿越非类型化通道，类别标记必须由单一边界函数统一加/剥，且配守卫测试锁定映射。（领域层错误用裸字符串穿透 HTTP 边界，CI 拒绝被映射成 500 而非 409） `R-rust-g45ade9`
- [ ] 写心跳/keepalive 时必须成对配置'发送间隔'与'失活判死超时'（timeout = interval × 允许 miss 次数），禁止只发 ping 不校验 pong；把上游契约简化移植时，禁止在删除失败/终止路径时不显式论证该路径在本场景不需要。（心跳简化成 ping-only 保活：ws_ping_timeout=None 让僵死连接永不回收，语义静默漂移） `R-univ-g5dbb46`
- [ ] 写跨平台 socket 代码时，accept 之后必须显式 set_nonblocking(false)（或断言模式）再设超时，禁止假设 accepted socket 继承了期望的阻塞模式。协议设计时，readiness/auth 信号必须在服务完全初始化之后发送，禁止在慢初始化（启动 tracing、加载资源）之前发出。（Windows 上 accept 出的 socket 可能继承 listener 的非阻塞模式，且握手时机不能早于服务就绪） `R-rust-gf6422b`
- [ ] 写'每次建立会话/连接都必须生效'的初始化逻辑时，必须收敛为所有进入路径（首连、重连、恢复、自动重试）共用的单一构建函数；禁止在某个调用点为可选初始化参数硬编码 None 或默认值。新增任何'再次进入'路径（reconnect/retry/restore）时必须逐项核对初始化参数与首次路径一致。（重连路径绕过初始化逻辑：同一语义（打开终端）存在多条代码路径时，只在最初实现的那条上挂了初始化副作用） `R-rust-g297c18`
- [ ] 写按键/事件投递代码时，必须先确认接收端支持的输入协议（字节流 vs 富记录），有富协议就用无歧义编码而非裸字节；禁止只在一条调用路径上修 bug——同一动作存在多个写点时必须收敛到共享函数后统一修改。（向支持富协议的接收端发送裸字节：原始控制字节被 VT 解析器重映射成别的键） `R-rust-g438beb`
- [ ] 写基于时间间隔的事件分类/防抖/粘贴检测逻辑时，必须用消息到达时间（读前采样队列计数）或批量读消除积压，禁止用事件循环里的本地 elapsed() 当输入间隔；禁止对有固定每次调用开销的逐条读取 API 在高吞吐场景下不做批量化。（用处理时间当作到达时间：逐条慢速读取让真实输入间隔被抹掉） `R-rust-g71af15`
- [ ] 写 NAT 打洞/P2P 穿透逻辑时，必须让中间服务器交换双方的**公网映射地址**，并让两端用**同一个 socket 循环发包**直到收到对端回包；禁止用『服务器告诉我自己的端口，再在本地按这个端口新开 socket』的方案，禁止假设本地绑定端口等于 NAT 公网端口。（Holepunch helper assumed client already knows its own NAT port, so punched hole connected nothing） `R-rust-gccb64c`
- [ ] 写 UDP/无连接 socket 代码时必须把 timeout、EWOULDBLOCK、TimedOut 和短包(<最小包头)都视为瞬态事件纳入重试循环，禁止把 recv 的 Err 或任意 Ok 字节数直接映射为'连接断开'；禁止在每次请求路径内 set_read_timeout/set_write_timeout，套接字配置只能在建连阶段设置一次。（UDP 会话中途改读超时与忽略 recv 错误/短包导致误判断连） `R-rust-gb709ad`
- [ ] 写网络握手/连接确认逻辑时必须做双向、带序号（或 magic/session id）的多轮确认，禁止把'收到一次应答'当作连接建立的充分条件；UDP 打洞场景下禁止握手一结束就停止互发流量。（UDP 打洞确认把单包响应当成功，无双向确认导致假连接） `R-rust-g5ba63b`
- [ ] 写任何代理/shim/复用器层时，必须把'子进程会等待应答的协议查询'当作必须处理的职责：要么生成合法应答回传，要么显式论证该查询无需应答；禁止把未识别的查询序列静默忽略或只记日志。（中间层静默丢弃对端协议查询导致下游阻塞超时） `R-rust-g694f83`
- [ ] 写流式/增量解析器时，unrecognized 或 invalid 分支必须消费（drain）输入或声明 'need more input'，禁止返回不匹配而把字节留在缓冲区；错误路径必须有自己的测试用真实世界的非法字节驱动。（Parser 对无法识别的序列不消费输入导致死循环 freeze） `R-rust-g27b976`
- [ ] 写序列化/编解码代码时必须保证每个写入的 flag/字段都有对称的读取逻辑，并用 round-trip 测试覆盖各字段组合（含边界：全有/全无/混合、id 与编号不一致）；禁止用代码中相邻但语义无关的条件（如 id==port 是否相等）来决定某个不相关标志的编码路径。（位标志优化条件误写：用端口号/id 是否相等来判断 pre_connect_all，混淆了两个独立语义） `R-rust-ge463d1`
- [ ] 写 WebSocket/HTTP 握手或协议协商代码时，必须检查客户端请求头中的每一个协商类头部（Sec-WebSocket-Protocol、Sec-WebSocket-Extensions、Accept 等）并在响应中回显；禁止假设框架的默认握手已处理所有头部协商，禁止把回调里的 response 参数声明为不可变绑定。（WebSocket 握手回调未回显 Sec-WebSocket-Protocol，忽略协议协商请求） `R-rust-gc3f532`
- [ ] 写第三方 API 客户端绑定时，必须逐字段对照官方规范（方法存在性、参数名、类型、必选/可选），禁止凭训练记忆或推断添加参数；可选参数禁止写成必填构造参数。（API 客户端参数以官方规范为准，不得凭推断虚构字段或把可选参数做成强制） `R-rust-g4409cf`
- [ ] 在 async 函数中向共享表注册回调/句柄时，必须在紧接插入之后、任何会 `?` 返回或被取消的 await 之前挂好 Drop/清理 guard；禁止把清理逻辑的创建推迟到下一个 await 之后。（远程 adapter 广播 ACK：先注册清理逻辑再执行会失败/被取消的 await） `R-rust-g3c7b86`
- [ ] 写 WebSocket/SSE 等面向不可信对端的发送循环时，必须让每段 await 都处于可取消范围（select arm 或 with_cancellation_token 包裹），并在释放共享锁/资源前对所有 flush/close 加 timeout；禁止在对端可控的 I/O await 之后、锁释放之前留下无界等待。（select! 分支体内不可取消的 await 会死锁会话收尾） `R-rust-g4e560c`
- [ ] 写二进制协议的 skip/长度计算时，必须逐类型核对格式规范中 length 字段覆盖的确切范围（有无隐藏的 type/tag 头部字节），禁止把 length 语义不同的 wire 类型合并进同一个 match arm；长度偏移修正时用饱和加法防止 usize 溢出。（skip-ext-value-forgets-type-byte） `R-rust-gd61124`
- [ ] 写『地址/句柄创建后长期使用』的代码时必须在创建点检查 NULL 并记日志，禁止让 NULL 沉默地流向每次发送/调用；把 family-agnostic 的解析/地址函数接入 family-fixed 的 socket 链路时必须显式转换或校验地址家族，禁止直接透传。（IPv4-only socket/receiver 链路上静默混入 IPv6 地址，发送静默失败且无错误日志） `R-univ-gc59895`
- [ ] 写消费者/队列处理代码时，必须在每个 return、异常分支和提前退出点处置已预取的消息（ack 或 nack），禁止只在 happy path 里 ack。凡是从队列/锁/租约获取的带生命周期资源，'决定不处理' 不等于 '可以不释放'。（消费端早退分支必须 ack 已预取的消息，否则消息永久滞留 pending） `R-univ-g0f5e09`
- [ ] 实现协议代理/网关命令时必须对照协议规范列出该命令需要发送的全部消息（numeric 响应、事件回显、广播），禁止假设客户端只依赖单一响应码路径。（IRC 代理实现 JOIN 时只回 RPL_NAMREPLY，缺少 :nick JOIN 回显导致客户端挂起） `R-univ-gcdcbc8`
- [ ] 写涉及'断开/拒绝/禁用'等意图的分布式或 P2P 逻辑时，必须让该意图成为协议消息或双方可见的持久状态，禁止只写本地内存集合就认为对端会知道；新增协议帧时必须提供未知帧的降级处理（skip/keepalive）和 round-trip 测试。（对端发起的断开意图必须通过协议显式告知，否则对方自动重连会把'请勿连接'变成连接风暴） `R-rust-g688d08`
- [ ] 解析外部系统发来的协议/序列时，禁止对可选或附属字段用 fail-fast 校验导致整条事件丢弃；必须 best-effort 过滤非法部分并保留有效部分，只对核心字段返回错误。（解析外部协议输入时把格式不符当作硬错误，而不是容忍并降级） `R-rust-g937adc`
- [ ] 写互操作协议解析器时，规范中标为可选/厂商差异的字段必须降级容忍或打日志放行，禁止按自己实现的构造输出反推必填约束。自定义错误枚举必须携带可读 reason（&'static str 至少），禁止用 Result<(), ()> 式无信息错误包装解析失败。（协议解析对可选字段过度严格：timingPeer 地址缺失被当作无效请求拒绝） `R-rust-gea2826`
- [ ] 写 SOCK_SEQPACKET/SOCK_DGRAM 的 sendmsg/recvmsg 时必须保持一次调用=一条完整消息，把元数据并入同一帧（消息体前部或 cmsg）；禁止像 stream socket 那样拆成'头帧+数据帧'的多次 sendmsg/recvmsg 协议。错误判断必须用 `r < 0` 且同时检查 MSG_TRUNC 和 MSG_CTRUNC，禁止用 `r < 1` 或只查其中一个标志。（Unix socket 私有协议用带外消息做元数据前置头，破坏消息原子性） `R-rust-g227221`
- [ ] 写任何 recv/read 系统调用或流读取时，必须把返回值 0（或 Ok(0)）显式当作 EOF/断开处理，禁止只判负数就认为'读成功'。（recvmsg/recv 返回 0 表示对端关闭，只判 <0 会漏掉 EOF 导致挂死） `R-cpp-g36c58e`

## gateway, im-channel, payment
- [ ] 写错误处理时必须对类型化错误枚举做 match，禁止对 format!/to_string 后的 Debug/Display 输出做 contains/startsWith 嗅探；写对外报告的金额、支付、状态字段时必须从真实结算/事务结果派生，禁止用硬编码常量或 if 分支占位。（用 Debug 字符串子串匹配分类错误，并把 paid/escrow 写死而非源自真实结算状态） `R-rust-g9f7559`

## gateway, im-channel, performance
- [ ] 写任何 socket/stream/EventEmitter 的消费代码时，必须在注册 data/message 等事件的同时注册 'error' 监听并做优雅降级；禁止假设运行时会提供默认 error 回调或'以前没报错就安全'。（socket/stream 升级或重用时必须显式挂 error 监听，禁止依赖运行时的默认回调） `R-univ-g0c9b60`
- [ ] 实现有状态协议（PTP/NTP/RTSP 等）的一端时，必须枚举对端可能发起的所有报文并给出应答或显式拒绝；禁止用 `_ => {}` 静默丢弃未知/未实现的请求报文。互操作类功能（与 Apple/macOS 等第三方对端）必须以真实对端行为验收，不能只靠本地字节级单测。（PTP 从端需要 Delay_Req/Delay_Resp 应答，只发 Sync/Follow_Up 不足以让对端锁定时钟） `R-rust-g258aff`
- [ ] 写二进制协议实现时必须以真实对端的抓包数据核对每个字段值，禁止仅凭标准文档硬编码；涉及多地址（IPv4/IPv6、link-local）的会话必须记录并匹配对端通告的全部地址，禁止假设 PTP/媒体地址与控制连接地址相同。（协议实现照抄标准字段值/IPv4 假设，忽略对端实际抓包行为） `R-rust-g535071`
- [ ] 实现依赖对端响应的协议客户端时，必须设计"对端不动怎么办"的路径：允许有限主动握手去解锁静默对端，并设置"建立后 N 秒内零关键消息即终结并报错"的兜底超时；禁止把参与者写成纯被动观察者却不加永不就绪的超时判定。（被动观察者须对协议对端主动参与：只收不发导致静默 grandmaster 卡死会话） `R-rust-gc7ceb6`
- [ ] 写代理/中间件改写响应体时，必须优先实现流式逐块改写（保留 chunk 边界的 pending buffer），禁止为了全文 regex 替换而把上游 body 整段 collect 缓冲后再返回；凡是改动了 body，必须同时删除 Content-Length。（代理/中间件对流式响应做整体缓冲改写，破坏逐块下发） `R-rust-g4ffbf2`
- [ ] 写长连接/连接池时必须先确认对端是否静默丢弃空闲连接：无心跳探测就禁止跨请求复用 socket；写超时+重试时，超时预算必须大于依赖服务的真实 P99 延迟，否则禁止立即重试（会放大故障）；移植/对接第三方协议签名时，必须用参考实现的固定向量钉住测试，禁止只靠抓包快照写死。（长连接 WebSocket 会话在免费/不可靠端点上因空闲断连而挂死，且硬超时过短导致整本书导出失败） `R-rust-gba23bc`
- [ ] 写服务器→客户端的发送队列时必须设定每客户端内存上限并计入排队字节数，超限时丢弃可合并消息或断开连接；禁止向无界 VecDeque/channel 无条件 push 而不检查积压量。对'最新状态'类消息（快照、光标位置、进度）必须用覆盖式单槽缓冲而非逐条排队。（per-client outbound queue 缓存无界增长：对慢/停读客户端无限缓冲导致服务器内存耗尽） `R-rust-g6d88b4`
- [ ] 写连接/会话断开清理时，必须枚举该会话在全系统持有的所有标识符（连接 id、会话 id、应用 id 等），并在每个以这些 id 为键的注册表上逐一调用清理；禁止让清理函数对键不匹配静默 no-op——要么返回删除条数，要么在未命中时打日志。禁止先删除注册表索引再经由依赖该索引的路径发送注销命令。（会话断开清理只覆盖单一标识符，导致订阅/监听器条目永久泄漏） `R-rust-g4f7d62`
- [ ] 写二进制协议解析器时必须'全有或全无'：任何必需字段缺失、越界、非法值都要返回 None，禁止用默认值/截断 offset 静默继续。写多协议分发时，唯一性强的结构签名（magic cookie、固定头部）必须排在端口推断之前。（宽松的协议解析器把畸形/伪装包误判为已知协议，污染下游统计） `R-rust-gf160d5`
- [ ] 写 worker 池时必须让所有 worker 从一个共享队列竞争取任务，禁止为每个 worker 建独立 channel 再用轮询/取模分发；写面向外部（尤其未鉴权）的端点调用内部 worker 时必须加超时，禁止裸 await 任何可能被慢任务阻塞的 oneshot/reply 通道。（轮询分发的 reader 池让一个慢查询拖垮固定槽位上的请求，且无界健康检查可被无限阻塞） `R-rust-g50144d`

## gateway, im-channel, performance, storage
- [ ] 写会话级缓存（按连接/会话生成的元数据）时必须订阅其生命周期事件并在开始/结束时重置或清除，禁止让'只有消费者成功时才刷新'成为唯一更新路径；定义了 cleanup/ended 函数时必须确认它有调用点，否则视为死代码删除。（会话级缓存状态必须绑定发布生命周期，否则陈旧元数据永久污染下游决策） `R-go-g4a9631`
- [ ] 写 async 代码时，凡是文件/网络的同步阻塞调用（std::fs、std::io::Read、reqwest::blocking 等）必须放进 spawn_blocking 或换成 async 版 API，循环体内的每次 IO 都要包裹；禁止在 async fn 中裸调用同步 IO。（在 async 网络线程里做同步文件 IO，慢盘会卡死整个事件循环） `R-rust-g3ff194`

## gateway, im-channel, plugin-system
- [ ] 写"操作后通知/审计/日志"类 effect 时，必须在执行动作前捕获它依赖的可变状态（快照进 call context），禁止在 effect 里重新查询会被该动作本身修改的 live state；fallback 语义必须区分"无记录"和"默认归用户/外部"。（Effect reads mutable state after the action already destroyed it） `R-rust-g4871fc`
- [ ] 写任何长连接（SSE/WebSocket/stream）处理时，必须在建立处把连接对象登记进实例持有的 Set，并在 close/stop 路径遍历显式 end/close；禁止只依赖客户端断开事件做被动清理，禁止在 req 上监听却清理 res 上的资源。（SSE 长连接资源未在 transport 层登记，close() 只清定时器不结束响应流） `R-univ-g4e79b4`

## gateway, im-channel, plugin-system, storage
- [ ] 写资源清理/释放接口时，必须显式声明其作用范围（如传入属主列表），禁止在多个组件共享的底层连接/句柄上使用通配符或全局清理命令（UNLISTEN *、close all、drop table 前缀批量等）。（共享连接上用全局清理命令（UNLISTEN *）会殃及其他持有者） `R-rust-g6a1cd8`

## gateway, im-channel, security
- [ ] 写健康检查/探测判决时必须区分"确认违规"与"证据不足"（超时、不可达一律归为 Unverified/unknown，绝不触发杀进程、熔断、删除等不可逆动作）；禁止对探活失败直接返回失败判决，禁止在无重试去抖的情况下用低连续次数阈值触发强惩罚。（健康探测把传输层超时当作策略违规，导致瞬时网络抖动误触发熔断） `R-rust-g91ce86`
- [ ] 写 accept()/派生句柄后的会话处理时必须显式设置阻塞/非阻塞模式，禁止假设新连接继承或拥有某种默认 I/O 属性；且首字节前的握手（认证、就绪信号）禁止套用正常请求超时。（Inherited nonblocking socket from accept() breaks first handshake (WSAEWOULDBLOCK 10035)） `R-rust-g688d82`
- [ ] 写二进制协议解析时必须先写出逐字节布局（每个字段的偏移与长度），再推导切片边界；凡是把 byte-count 直接喂给 inclusive 区间 API（string.sub / slice[a:b]）必须补 -1。解析固定头部前必须校验缓冲区最小长度，禁止裸 unpack。（Off-by-one in binary packet payload slicing due to inconsistent boundary accounting） `R-cpp-gb5ee48`
- [ ] 写告警/评分/关联逻辑时，必须对上游数据的缺失字段、设备自身地址、例行/信息类条目显式建立豁免与推断规则，禁止把 API 默认值或原始记录直接当作可信证据参与打分。（IDS 评分规则未对数据源缺陷与噪音源建模：上游 API 缺字段、设备自身 IP、信息类签名、广播/例行端口全部被当作攻击证据打分） `R-rust-g414851`
- [ ] 写鉴权/限流/配额校验时必须放在 body/资源 extractor 之前（框架里用 header/extractor guard，中间件里在 body 读取前），禁止在 handler 体读取请求体之后再校验。写任何用作访问凭据的 ID 时必须用 CSPRNG，禁止用时间戳、计数器、哈希可枚举输入等可预测来源，且禁止 fallback 到可预测的降级方案。（鉴权必须在读取 body 之前完成；可枚举 ID 不能用于安全令牌） `R-rust-g8f1ecb`
- [ ] 处理协议中的地址族/端点字段时，必须从该字段在协议中实际描述的那一端推导，禁止复用同一函数里顺手的本地连接属性；当上下文存在多个同族概念（本地 vs 对端）时必须显式命名变量来源。（SOCKS BND 地址族被错误地用本地 TCP 连接的地址族决定，而非 ME 对端地址族） `R-rust-gaa04c7`
- [ ] 写按 IP 限流/审计时，必须把「客户端地址」抽象为可配置的解析函数并默认信任零个代理；禁止直接使用 TCP peer 地址作为身份，也禁止无条件读取 X-Forwarded-For 等可伪造头。部署在反向代理后是常态，须在 runbook 中写成部署必填项。（按 TCP 对端做每 IP 限流，代理后所有用户共用一份额度） `R-rust-g284d48`

## gateway, im-channel, storage
- [ ] 写消息压缩、历史裁剪或任何丢弃带 id 关联实体的过滤逻辑时，必须先收集被删 id 并级联删除/保留其配对引用（请求/响应、父/子），禁止只删一半；写'从结构中提取事件/操作'的函数时，禁止把响应/结果类型的块当作独立事件参与时间戳或新旧判定。（压缩/过滤消息时必须保持 tool_use/tool_result 配对完整性） `R-rust-g36385d`
- [ ] 写错误处理分支时必须先按'可重试性'（暂时性 vs 永久性）分类，而不是按错误来源复用模板；暂时性资源错误（busy/timeout/overloaded）禁止映射为 fatal/断连，必须返回带重试线索（如 expected_seq/retry-after）的非致命错误，并对伴随日志做限频。（把可重试的 Busy/过载错误当成致命错误关闭连接，客户端被迫重连而不是从断点重发） `R-rust-ge47038`
- [ ] 写网络客户端错误处理时，必须先按错误码/严重性分类，把『服务端可恢复拒绝（busy/overloaded/throttled）』与『链路故障』分开计数并使用各自的退避策略；禁止把所有错误塞进同一个 failed 计数并共用一条退避曲线或失败上限。（busy/overloaded server response treated as a transport failure instead of a wait-and-retry signal） `R-rust-g07c549`
- [ ] 写解码外部来源（IPC、socket、文件、进程输出）字节流的代码时，必须显式决定非 UTF-8 字节的处置策略（验证/探测/报错），禁止无脑用 from_utf8_lossy / TextDecoder({fatal:false}) 这类静默替换型 API 掩盖编码问题。（IPC/外部字节流用 from_utf8_lossy 直接解码会把非 UTF-8 数据静默替换成 U+FFFD） `R-rust-g4fbf4a`
- [ ] 写跨层错误传递时必须在源头保留结构化失败原因（枚举/错误 kind），只把人读的 message 当附件；禁止下游用 message 子串匹配或 code 文案来推断失败类别，除非是对无法改造的外部/旧版本输入的保守回退。（用错误消息字符串反推失败原因：丢失的失败模式应作为结构化 cause 贯穿传输层） `R-rust-gfefd1a`
- [ ] 在编写重试/退避/速率限制逻辑时，必须先定义一个不可恢复的范围，禁止让兜底分支将未知错误归入最宽的惩罚桶中；如果故障是针对单个项目（链/密钥/记录），严禁在共享状态（目的地/客户端/连接）上应用退避。（未恢复性错误被归类为目的地级故障，健康节流惩罚了无关工作） `R-rust-g23b7a7`
- [ ] 写任何『过了多久』的判断（超时、宽限期、节流窗口、重试退避）时必须用单调时钟或定时器拍点计数，禁止用墙钟时间戳做差值测时长；墙钟只用于展示给人看的时间戳，且盖章时必须 min(now) 钳制防止产生未来时刻。（用墙钟时间衡量持续时长，系统时钟被 NTP 校正后离线告警被推迟/跳过） `R-rust-g998dd3`
- [ ] 写任何解析/转换外部输入的函数时，parse 失败必须作为错误向上传播（返回 Result/Err），禁止吞掉错误后返回原始输入或空值当默认值。协议代理在转发上游 body 前必须校验其符合目标格式，不符合时必须改写状态码（如 502）并生成协议规范错误体，禁止原样透传。（协议转换层把不可解析的上游 body 透传并套 200，掩盖真实错误） `R-rust-g1e8cb6`
- [ ] 写'列表 + 计数'这类成对读接口时，必须保证两条路径对'哪些行可见'的判定走同一逻辑，禁止在行映射中用 Option + filter_map 把解码失败静默变成'行不存在'。任何反序列化失败必须降级为'字段缺席'（payload: Option<T>），而不是整行缺席。（容错反序列化 + Option 化行映射导致列表与计数静默分歧） `R-rust-g0351d6`

## gateway, im-channel, testing
- [ ] 写重试/循环中的事件回调时，必须把触发点放在所有控制流分支收敛之后（确定"这次真的发生重试"才触发），禁止在分支判断之前用启发式条件（如 attempt > 1）提前触发副作用。（重试回调在知道结果之前就触发，导致重复/虚假的 retry 通知） `R-univ-g65725f`
- [ ] 写涉及 HTTP 连接持久化/keep-alive 的代码时，必须按协议版本（HTTP/1.0 vs 1.1）分别确定默认值，禁止把 1.1 的默认 keep-alive 套用到 1.0 响应；必须为'1.0 无显式 Connection 头'补一条断言复用行为的回归。（HTTP/1.0 响应被按 HTTP/1.1 默认语义复用连接，缺显式 keep-alive 时应默认关闭） `R-rust-gc9893d`

## gateway, im-channel, ui
- [ ] 写需要区分失败原因（超时/断连/被拒）的代码时，必须在错误类型的源头就携带结构化 cause 枚举并逐层透传；禁止在下游用 message 文案的 substring 匹配来推断错误类别。（跨层错误分类靠 message 字符串嗅探（contains "in time"），不保留原始失败原因） `R-rust-g03ad7f`
- [ ] 写对外部网络/进程的 await 时必须包超时（人工交互段用信号条件暂停计时，而不是省掉超时）；禁止给“进行中/连接中”状态只留成功路径——必须同时提供用户可触发的取消出口，且取消/断开时同步清理关联的锁、排队请求和迟到结果。（网络 await 无超时且无取消出口：弱网下连接任务永久卡死，UI 不可恢复） `R-rust-g83d159`
- [ ] 写协议/文件格式的字符串字段解析时，必须先查规范中关于 padding、尾随 NUL、C 字符串约定的条款并在解码处显式规范化，禁止把原始字节直接解码后当规范化值使用；解析边界必须为'值末尾带 NUL/padding'写守卫测试。（协议字符串字段直接按原始字节解码，未按 RFC 规范剥离尾随 NUL） `R-rust-g2aa5a1`
- [ ] 写事件驱动的归属/标注逻辑时，必须订阅实体的创建（生命周期）事件并缓存身份，禁止只依赖处理时刻的实时查询快照——实体可能早已消失。禁止对查询失败静默回退到占位标签而不留后续修正路径。（进程身份只在事件流里按 pid 快照查询，进程退出后归属丢失为 Unknown） `R-rust-g827835`
- [ ] 写探测本机/环境状态的函数时必须用 Option/null 表达'不存在'这一预期状态，禁止用 Err 或让依赖的外部调用失败向上传播；写 promise/async 初始化时必须在 catch 中终结加载状态机，禁止只写 then。（把'离线'当成错误：用 UDP socket 探测本地 IP 在无网络时崩溃） `R-rust-gaa1acf`
- [ ] 写跨进程/跨边界的事件或报告类消息时必须做成带幂等键的可重试投递（拒收退避重发、无回应超时重发、有次数上限、接收端按键去重），禁止用 `.catch(() => {})` 或空 catch 把发送失败静默吞掉后当成已送达。（一次性 fire-and-forget 的 IPC/事件报告在拒收或无回应时静默丢失） `R-rust-g22ebf2`
- [ ] 写外部协议/IPC/序列化解析器时必须先区分'必填字段'与'可选字段'，可选字段用默认值或显式 None 分支处理，禁止在消费点用 `?`/`.unwrap()` 逐个解包导致缺失即静默丢事件；解析外部契约的字段类型宽度必须对齐协议规范，禁止随手用 u8/usize 收窄。（外部协议解析器把可选字段当成必填，缺失即静默丢弃整个事件） `R-rust-g64675b`

## gateway, performance
- [ ] 写基准/性能对比时必须保证基线与被测路径只差一个变量（走同一代码路径的退化配置），禁止拿结构性不同的路径当 delta 对照；写条件触发昂贵操作（如 JSON 解析重写、序列化）时必须把『是否需要做』提为独立谓词并在操作前判断，禁止先做再在失败分支里补救检查。（基准对照基线选错了可比对象：跨代码路径比较产生负 delta 被 gate 拒绝） `R-python-gf169cb`
- [ ] 对限制/配额状态进行建模时，必须包含所有失败模式的独立信号（例如拒绝计数），不能仅凭单一指标（支出/增速）推导状态。禁止仅从速率外推来断定健康状态。（预算预测在出现拒绝时未将预算视为“超标”） `R-rust-g57cf4f`
- [ ] 写熔断/健康/重试状态存储时，必须先枚举故障真正作用到的维度并把它们全部编进 key（如 record_failure(account, model)）；禁止用单一实体名做 key 存储跨维度共享的状态，也禁止用"最后一个资源豁免"这类特例来掩盖粒度错误。（熔断/健康状态的 key 粒度过粗，把局部故障放大成全局惩罚） `R-rust-g1b3902`
- [ ] 写任何发起外部请求/产生副作用的循环时，必须先对输入做去重与空值过滤（归一化放在副作用边界之前），禁止假设上游生成器已保证输入唯一或非空。（多查询变体在调用外部源前未去重，导致重复请求与计数虚高） `R-univ-gfc6271`
- [ ] 写监控/计费/日志回调时，必须区分'字段缺失是错误'与'字段缺失是该调用类型的正常形态'，把无载荷的 call_type 收进单一具名白名单并在多处（含其他语言实现）复用；禁止在条件表达式里用 `==` 逐个硬编码例外 call_type，禁止把哨兵值 None 无条件 raise。（回调把'本无日志载荷的成功请求'误判为失败，污染错误日志与 Prometheus 失败指标） `R-python-g59dcf9`
- [ ] 写 HTTP 重试逻辑时必须按错误语义分类：只重试暂时性错误（429、5xx、网络错误、408），禁止把整个 4xx 区间当作可重试；遇到 429 必须优先尊重 Retry-After 头而非只用固定指数退避。（HTTP 4xx 错误不区分语义，一律重试导致无效请求被放大） `R-univ-gf22b66`
- [ ] 生成/拆分 JSON Schema 子对象时，禁止把根 $defs 全量拷贝进每个输出；必须从 $ref 路径出发做传递闭包（BFS 收集所有被引用的 def）后过滤。对会序列化给外部客户端的 payload（tools/list、OpenAPI 等），必须加一条上界守卫测试防止体积回归。（Embedding entire root $defs into every tool schema bloats MCP tools/list payload） `R-rust-geb0fe8`
- [ ] 写网络/传输默认配置时必须按目标应用的主要流量模型选择默认值（交互式流量默认 TCP_NODELAY on），禁止照抄 OS/库的保守默认；修改任何用户可感知的默认值必须同步提供 opt-out 配置项并更新文档说明 trade-off。（TCP 默认关闭 TCP_NODELAY 导致交互式应用延迟高） `R-rust-ga7d7ce`
- [ ] 实现 Prometheus 指标时必须先对照官方客户端库中同名/同语义指标的类型，凡名字以 _total 结尾的量必须用 Counter 而非 Gauge；禁止仅凭 Rust/语言原生类型（f64 可增可减）来决定指标类型。（把 *_total 指标实现为 Gauge 而非 Counter，偏离 Prometheus 语义约定） `R-rust-g6c5092`
- [ ] 写'忽略/排除某类事件'的分支时，必须审计该事件在状态机上武装或挂起的所有衍生状态（pending probe、in-flight 计时器、待归因记录），逐一清除；禁止只处理该分支直接针对的那个统计量。（Heuristic bypass branch must clear stale measurement state, not just skip counting） `R-rust-g081b7f`
- [ ] 写依赖全局单例初始化的库（metrics recorder、tracing subscriber、panic hook 等）时，必须在库自身的确定性入口点安装它，禁止把初始化责任留给调用方的 main；凡是'example 里多一行 init 调用'的写法都视为 bug。（惰性初始化的全局 recorder 依赖库外显式调用，导致首个观察点之前的数据全部丢失） `R-rust-g34c0aa`
- [ ] 写重试、重放或并发扇出外部请求的代码时，必须逐一审查会继承的请求头并剥离 Cookie 等会话状态字段，禁止原样透传原始 headers。（并发重试外部搜索请求时未清除 Cookie，导致命中旧会话被判人机验证） `R-univ-g918b1f`
- [ ] 写内容协商/变体选择逻辑时，传给协商函数的候选集必须精确等于实际能提供并会返回的变体集，禁止列出任何没有对应实现的选项；新增一种编码/压缩变体时，必须同步排查所有按后缀分支处理的地方（MIME 推断、缓存键、路径还原），禁止让新变体落入只认旧后缀的硬编码逻辑。（内容协商时把不支持的变体塞进候选集，导致次优匹配吞掉最优匹配） `R-univ-g5d9f60`
- [ ] 写"是否值得执行"类调度/过滤逻辑时，必须让判定条件覆盖所有决定收益的输入维度（含从源头元数据可得的数值），禁止用单一 proxy 维度代替完整收益比较；对来源不可信的元数据必须先做范围校验再使用。（转码调度只看分辨率/帧率，不看源码率，导致饿源被放大转码） `R-rust-g27c659`
- [ ] 写依赖内核网络行为的代码时，必须用实测（getsockopt/tcp_info 抓包计数）验证效果，禁止假设 setsockopt 在连接已建立后仍改变内核钳制值；写分块/切包逻辑时，必须只对满足需求（如 DPI 特征规避）所需的最小前缀应用小块策略，禁止对整个响应套用导致丢包概率随段数放大。（TCP_MAXSEG on established socket doesn't clamp outgoing MSS; over-chunking the whole response, not just the DPI-sensitiv） `R-rust-g41dae4`

## gateway, performance, plugin-system
- [ ] 写从共享定义池生成子 schema/payload 的代码时，必须只复制被引用的传递闭包（$ref 依赖图裁剪），禁止整池 clone 进每个子项；凡是有对外 payload 的接口，必须加尺寸上限的守卫测试。（MCP tool schemas inline full $defs per tool, bloating tools/list to 2.4MB and breaking clients） `R-rust-g0ee5bd`
- [ ] 写可嵌入的库（library crate / npm 包）代码时，凡是 set 全局单例、安装全局 handler、注册全局 hook 的 API，必须把『已被别人占用』当作正常分支处理（warn + 降级），禁止用 expect/unwrap/panic；只有在自己拥有的进程入口（bin/main）里才允许 expect。（嵌入式库代码禁止 .expect() 安装进程级全局单例（如 metrics recorder）） `R-rust-g536cd8`

## gateway, performance, security
- [ ] 写「响应头值依赖某请求头」的中间件时，必须先在每个分支（含拒绝、缺头、错误、重定向）统一声明 Vary，再决定是否写值；禁止把 Vary 的添加与校验通过绑在同一分支，或在校验前用早返回跳过头部逻辑。仅当该头的值是请求无关的静态常量时才可省略 Vary。（条件性响应头只在「命中」分支添加，缓存键不完整的分支漏发 Vary） `R-go-g82a7e2`
- [ ] 写有界缓存/限流状态的清理逻辑时，必须先按'删除该条目是否改变任何观察结果'分级，只删无状态等价条目；禁止无序删除承载已消耗配额等不可再生信息的条目。并发触发的清理必须串行化并在持锁后重新校验触发条件。（清理缓存淘汰无状态等价于新建的条目必须先删，且清理需串行化） `R-rust-g9351d1`
- [ ] 写自动惩罚系统（suspend/ban/计分）时，只能统计被惩罚主体自身导致的拒绝；共享/池化限制的拒绝必须使用独立错误码并被排除。写多级限流链时，必须先检查最具体（per-key）限制再检查共享池，使超限归因正确。（共享池限流拒绝被记入无辜 key 的滥用惩罚，导致旁观者 key 被自动封禁） `R-rust-g8ff553`
- [ ] 生成客户端 bundle 的导出/pick 白名单时，必须显式排除所有已知 server-only 的符号集合（如 HTTP 方法名），禁止只按'全量具名导出减个别名字'机械生成；凡同一文件被多个运行时消费，必须为两端写守卫测试断言名单一致。（客户端 bundle 的 pick 名单未过滤服务端 API handler，导致服务端代码及其依赖被打进客户端） `R-univ-g2f4c8d`
- [ ] 写'是否值得转码/降级/压缩'类决策时，必须比较源的输入码率与输出的有效码率（经形状缩放后的真实值），至少低于源码率才有收益；禁止只用分辨率/帧率等几何维度判断质量。凡是被多个组件用于同一决策的换算/派生函数，必须收敛为单一共享实现（pub(crate) 级别），禁止在两侧各自复制。（转码/降级决策只看分辨率和帧率，遗漏码率维度，导致劣质源被放大） `R-rust-g41109b`
- [ ] 写代理/中间件时必须在缓冲响应体之前检查 body 的 size_hint/Content-Length 是否已知，未知长度的流必须逐 chunk 透传；禁止为了签名、日志、改写而对整个响应体做 `.await` 收集——除非你能证明所有路由都不是流式，且文档里写明这个前提。给 body 加 metadata（签名头等）前先确认消费方真的会读它。（中间件为签名而整段缓冲响应体，破坏流式语义） `R-rust-g4403f0`

## gateway, performance, security, storage
- [ ] 写流式协议的防御/预算校验时，必须把校验实现为跟随帧/消息边界的全流状态机，并在消费掉流首的任何前缀（如 stream type / 消息 ID）后再开始帧校验；禁止只校验第一个单元然后无状态地转发剩余字节。（Streaming guards that validate only the first framed unit leave the rest of the stream unchecked） `R-rust-g3fde1b`

## gateway, performance, storage
- [ ] 写任何改写响应体（压缩/转码/加密/裁剪）的中间件时，必须把它当作生成了新表示：弱化强 ETag、对所有可能协商的分支（包括返回原文的分支和 304）保证 Vary 完整、并让 HEAD 与 GET 的缓存头一致；禁止只在实际改写时才补协商头、或在中间件上游用空 body 冒充 HEAD。（压缩/内容协商改变响应表示时，未同步缓存校验头（ETag/Vary/HEAD 头）） `R-go-gc8290d`
- [ ] 写"预留/释放"（reserve/settle、acquire/release、lock/unlock）配对逻辑时，必须在获取时刻捕获目标资源（桶/窗口/计数器）的标识并随句柄一路传到释放点，禁止在释放时用当前时间或当前状态重新推导目标；修正计数一律用增量调整，禁止整值覆盖共享计数器。（配额结算落在错误的时间窗口：结算时重新取"当前窗口"而不是保留预留时返回的窗口标识） `R-go-g663bee`
- [ ] 写缓存/超时/重试的 TTL 判断时必须考虑休眠与时钟回拨：跨休眠应有效的时限用墙钟时间戳（配合 checked_sub 防倒退），禁止只用 Instant::elapsed()/SystemTime::now() 单一路径下结论。（缓存过期只用单调时钟，系统休眠导致缓存永不过期） `R-rust-gb5f259`
- [ ] 写长驻服务（server/daemon）的请求处理代码时，禁止在 handler 内部构造连接池、文件句柄等重型资源；必须在启动时构造一次并通过状态（Arc<State>/DI）注入。一次性 CLI 入口允许入口即构造，判断依据是构造物的生命周期是否等于进程生命周期。（长驻服务内按请求构造重型资源容器导致连接池/句柄无限增长） `R-rust-g78c801`

## gateway, performance, testing
- [ ] 调用外部 API/LLM 做批量请求时，必须按所有已知限制（条数、字节、token）多维切分，禁止只用固定条数 chunk；写上限约束时必须留出边距（≤ N-1 或显式断言），禁止取等号边界；新增批量逻辑必须附带一条超大数据的守卫测试。（外部 API 批量调用只按条数分批、不校验字节/条目硬上限，边界值差一） `R-univ-g421cf9`
- [ ] 写计时/度量代码时，同一 span 的所有子指标必须来自同一测量源（同一条记录或同一事件流），禁止用外层挂钟包住含簿记的调用去充当某个子指标的值；且必须保证派生不变量（如 total >= 各子项）并写成断言。（计时口径混用：total 用挂钟包住整次调用，ttfb 却取自收据，同一 span 两个时钟源） `R-rust-gc26e34`

## gateway, plugin-system
- [ ] 写消息历史到 wire 协议的转换时，必须先查协议对相邻消息的分组约束（如所有 tool_result 必须在同一条消息），并写并行多工具调用的 roundtrip 测试；禁止逐条 1:1 映射带分组约束的消息流，也禁止在 fold/merge 累积器里只校验累积侧而不校验 incoming 侧。（并行 tool-result 必须合并进紧随 assistant 的同一条消息，逐条发会被 API 拒绝） `R-rust-gc1f272`
- [ ] 写可选/加速型扩展加载时必须延迟到首次使用并在 try/except 内降级，禁止放在模块顶层 import。写跨 FFI 边界的结果批量处理时必须原样传递状态码和错误信号给宿主语言，禁止在 native 层按业务语义提前丢弃响应。（模块导入路径上的可选原生扩展应在首次使用时延迟加载，而非进程启动时 eagerly import） `R-python-g3842f4`
- [ ] 写身份归属/状态记录逻辑时，必须以真实分发通道（调用名、连接对象、路由键）为准，禁止信任调用方可控的同名参数字段；当字段存在双重来源时必须显式定义并测试优先级。（健康检查等归属逻辑必须优先使用真实分发标识，而非可被参数覆盖的字段） `R-univ-g16094c`
- [ ] 写对外部系统/协议的 API 包装层时，必须先列出上游全部命令再逐一映射实现，禁止凭'常用功能'直觉只挑正向操作（load/create/add）而漏掉对称的清理反操作（unload/remove/revoke）。（包装外部接口时只实现部分命令，漏掉对称的 unload/destroy 反操作） `R-rust-g1f1208`
- [ ] 写字符串分类/路由逻辑时，必须先归一化一次并在归一化后的单一变量上做所有匹配，禁止在原文与 lowercase 副本之间混用 contains；能拿到结构化错误码时禁止用子串匹配代替精确匹配。（错误分类器基于大小写转换后的字符串做数字码匹配导致规则失效） `R-rust-g647615`
- [ ] 实现协议响应/清单输出时必须先对照一个已知可用的实现逐字段对齐，不得因为字段在 spec 里是 optional 就省略；凡是向客户端暴露的结构化对象，禁止只填必填字段。（给外部协议暴露对象时漏掉客户端依赖的 optional 元数据字段（annotations）） `R-univ-gdb9051`
- [ ] 写「实体 + 可选稳定 id」的注册/寻址逻辑时，必须为缺 id 的实体生成带显式临时标识（如 temp/nonce）的唯一 id，禁止用 None 让它从可寻址资源中静默消失；下游选择默认目标时，禁止把不可寻址（id 缺失会退化为 unknown）的实体当作候选。（资源寻址依赖可选 ID：临时实体缺 ID 时静默退化为不可寻址资源，导致 AI/工具读到错误目标） `R-rust-g0186cd`
- [ ] 写 pcall / defer / try 这类接收函数的包裹器时，必须先确认传入的是函数引用而非调用表达式，禁止写 `pcall(f(x))` 这种先求值后包裹的形式；不确定时用闭包 `pcall(function() return f(x) end)`。（pcall 被误用于「函数调用结果」而非「函数本身」，异常保护完全失效） `R-univ-gbb83d1`
- [ ] 写 API 文档/OpenAPI 时必须从代码能力清单派生 enum 和能力描述，禁止手写与 handler 不一致的方法列表；删除或裁剪功能时必须同步修改所有声明该能力的文档字段。（API 文档/OpenAPI 声明了不存在的 capabilities（resources）） `R-univ-g5a9ea4`
- [ ] 写 LLM/API 请求构造时必须按模型族/版本分支补齐该族特有的强制参数（如 reasoning_effort），禁止假设一份通用请求体对所有模型成立；写流式/SSE 事件分发时必须检查 stopReason/errorMessage 等错误信号并向上透传，禁止把无 text 的 message_end 静默丢弃。（LLM provider API 隐性约束（reasoning models 拒绝 tools）静默失败且错误被吞掉） `R-rust-gcbb952`
- [ ] 写通配符/前缀匹配时必须把分隔符保留在前缀末尾（或显式校验匹配点位于分隔符边界），禁止用裸 starts_with 裸前缀做路由或规则解析。（通配符前缀匹配缺少分隔符边界，导致不同命名空间互相误匹配） `R-rust-g025931`
- [ ] 写路径/资源分类（partition、bucketing）逻辑时，必须先列举所有可能同时成立的归属条件，并按优先级从最具体/最根本的判断开始；禁止假设每个输入只命中一个分类条件。（类别归属判断缺少更高优先级的包含关系检查，导致内嵌路径依赖被误判为跨仓库） `R-rust-g0d4354`
- [ ] When writing a tool/API handler, every optional input field must be either applied to the result or rejected with an explicit error — never bind it and drop it (`let _ = param.x`). Prohibit returning an empty success for inputs that fail to…（详见 manifest.json）（MCP tool accepts an input field but silently ignores it, and answers invalid input with an empty success instead of an e） `R-rust-gb1037d`
- [ ] 写属性宏/过程宏按名字识别兄弟属性时，必须把同一功能的所有变体（含新加的 *_api、*_routes 等派生名）一次性登记进共享常量；禁止对无法识别的可疑属性静默跳过——能报错就报错。（过程宏白名单遗漏了平行 API 变体，导致 #[middlewares] 与 OpenAPI 宏互斥） `R-rust-g9ff524`
- [ ] 写 LLM 工具路由 prompt 时，必须为每条正向规则配一条显式负向排除和至少一个跨类别的反例；禁止只枚举典型正向场景而不声明'其他情况禁止用更强工具'。（LLM 工具路由靠 prompt 指令约束，语义空缺的输入会被路由到更泛化的工具） `R-univ-g63c838`
- [ ] 写递归/嵌套代理或路径查表逻辑时，必须区分"叶子存在"与"前缀有效"两种判定，禁止用 has/in 全等匹配同时回答这两个问题。凡注册表支持层级 path，有效性判断必须包含前缀匹配。（嵌套 RPC 代理只判断自身叶子是否存在，导致中间路径节点被误判 not found） `R-rust-gb04f3a`
- [ ] 写跨平台 FFI/原生绑定的未实现平台 stub 时，必须使用与合法返回值不同形、且在文档和调用侧被显式检查的错误哨兵或抛错路径；禁止返回 0/空/null 这类与正常值无法区分的占位符。（跨平台 FFI 平台缺口用静默 stub（返回 0）填补，把功能缺失伪装成正常返回值） `R-rust-g2077a6`
- [ ] 写第三方 API 解析代码时必须对响应形状做多候选回退（逐个尝试字段路径），禁止只假设一种 JSON 结构并把解析失败静默归为空集合。写多级回退获取逻辑时禁止用输入格式的先验判断短路掉后续路径，每条路径应自行尝试并按结果（是否为空）决定是否降级。（第三方 API 响应结构用单一假设解析，且前置校验过早短路导致回退链失效） `R-rust-g3219cc`
- [ ] 写 FFI/Objective-C 绑定时，凡是 msg_send new 或 *_create_* 拿到的 +1 返回值必须立即装进 Retained/from_raw 等智能指针，禁止存裸指针后靠『后面再说』；给动态注册的 ObjC 类添加带资源 ivar 的方法时必须同时实现 dealloc；异步回调捕获的共享资源必须配 Drop guard 清理，禁止只在正常完成路径上 unregister/remove。（FFI 边界上手动管理的对象缺少对应释放路径：ObjC handler 未实现 dealloc、原始指针未 reclaim、异步回调缺 drop guard） `R-rust-g363046`

## gateway, plugin-system, security
- [ ] 写共享入口（回调/RPC/公共 handler）的权限或参数限制时，必须先枚举全部现存调用方并核对每类的合法参数范围；禁止把只针对一个调用方设计的白名单或限制应用到整个入口。（在共享回调上加限制时未枚举全部调用方，第一版修复误伤合法调用流） `R-univ-g3607eb`
- [ ] 写本地 HTTP 服务时，必须在路由执行前用框架级中间件/hooks 校验 Origin（解析后精确比较）和 Host（只接受本机名+实际端口），禁止把 CORS 配置当作访问控制，禁止用 startsWith/includes 做来源匹配。（localhost HTTP 服务只靠 CORS/前缀匹配做来源校验，路由仍会执行） `R-univ-g45fa3b`
- [ ] 写'某个引擎/后端支持什么子命令'的判断时必须基于实例级探测结果或让构造函数返回 Result 显式失败，禁止用枚举成员的否定式推断（!matches!）猜能力矩阵，也禁止在配置不兼容时静默删除安全参数（如 --tlsverify）继续执行。（按枚举假设 CLI 能力矩阵，把降级路径静默塞进构造层而不是显式失败） `R-rust-g195743`
- [ ] 写安全/权限门禁时必须用语义谓词函数（白名单集合）代替单一字符串等值比较，且禁止把'未知事件类型'默认放行——安全判断必须 fail-closed。接入多个集成方时，必须为每一方的原生 payload 写守卫测试，而不是只用第一方的格式测。（安全门禁按单一事件名做等值匹配，漏掉其他集成方对同一语义事件的命名） `R-univ-g886770`
- [ ] 写基于进程/可执行路径的防火墙或权限规则时，必须把「路径会被外部自动更新的组件」当作易变实体处理：在使用时重新解析路径或走统一的临时放行租约，禁止在安装期对具体版本路径做一次性固化；错误信息必须携带底层原始错误文本，禁止用自造的占位码（如 HTTP 0）代替。（防火墙按进程路径发白名单时，依赖自动更新的运行时（WebView2/msedgewebview2.exe）路径会漂移，更新后新路径无放行规则导致功能被防火墙切断） `R-rust-g9bd247`
- [ ] 写「以字符串为键的对象，且键来自用户输入」的代码时，必须用 Object.prototype.hasOwnProperty.call()（或 Object.hasOwn/Map/Object.create(null)）做存在性判断，禁止调用 obj.hasOwnProperty(key) 或用 in 运算符判定自有属性；修复一个原型键冲突后，必须全仓搜索同类写法一并修复。（用 obj.hasOwnProperty(key)/key in obj 检查用户可控键，被原型同名键击穿） `R-univ-g6fbf29`

## gateway, plugin-system, storage
- [ ] 实现或修改 HTTP API 时，必须先读取调用方 SDK 的类型定义/源码作为契约依据，禁止从服务端视角自拟字段名和请求格式；编写契约相关测试时必须用客户端实际发送的 payload 形状，禁止用服务端自己的模型构造测试数据。（API 契约按单侧实现：响应/请求字段以服务端自拟为准，未从真实客户端 SDK 反向核对） `R-univ-g7b495d`
- [ ] 当一个决策依赖非确定性探测（写文件试探、网络探测、随机回退）且会被多处消费时，必须探测一次并把结果以值的形式传给所有消费方，禁止让多个函数各自重复探测。凡解析程序路径的基名，必须同时处理 '/' 和 '\\' 分隔符及平台可执行后缀（.exe/.cmd/.bat）。（两次独立调用不可靠探测函数导致 env 与记录的缓存目录不一致） `R-rust-g8f048e`
- [ ] 写对外发布的 schema/IDL（tool inputSchema、API payload、事件 contract）时，必须按消费方实际支持的子集归一化（如根节点内联为 object），禁止直接透传派生库输出的裸 $ref 根。（对外发布的 JSON Schema 根节点不能是裸 $ref，需内联为 object schema） `R-rust-g6774bc`

## gateway, release
- [ ] 写会发出站 HTTPS 的 Dockerfile 时必须安装 ca-certificates（尤其 slim/alpine/distroless 基础镜像）；写服务端优雅关停时必须同时监听 ctrl_c 和 SIGTERM，禁止只等 Ctrl-C。（容器内出站 TLS 与优雅关停：slim 基础镜像缺 CA 证书、只监听 ctrl_c 导致 SIGTERM 不排空） `R-rust-g6b6c55`
- [ ] 写 HTTP 调用链时必须理解每个端点的幂等性和互斥语义，禁止用注释保留废弃调用——删掉它，版本控制会记住。（复制调用时未删除旧请求导致重复触发（首次构建与重建同时 POST）） `R-univ-gd8efcf`
- [ ] 写容器化/远程部署的服务时，必须在启动配置里显式绑定 0.0.0.0（或从环境变量注入），禁止依赖框架默认的 localhost/loopback 绑定；端口在代码、Dockerfile EXPOSE、compose ports 之间必须一致，新增或改动端口时逐一核对所有声明处。（容器内服务默认绑定 localhost 导致部署后外部无法访问） `R-rust-gc61910`
- [ ] 写基于父进程环境变量构造子进程环境（env、PATH、LD_LIBRARY_PATH 等）的代码时，必须意识到打包/沙箱运行时会污染这些变量，按前缀/路径特征过滤后再传递；禁止无条件原样透传继承的环境变量。（AppImage 打包环境下子进程继承污染的 LD_LIBRARY_PATH） `R-rust-g4d89d2`
- [ ] 写涉及路由路径、HTTP header 名、公共字段名的改动时，必须先判定其为对外契约并走版本化/别名/弃用流程；禁止把公共 API 字面量重命名混入普通 refactoring 提交。（把公共 API 路径/响应头改名当作'重构'提交，无版本化、无兼容期） `R-rust-gde1902`
- [ ] 写 health/readiness/liveness 探针端点时必须用 HTTP 状态码表达健康状态（失败=503），禁止只靠响应 body 字段表达失败；同理，写任何供自动化系统（而非人类）消费的接口时，必须遵循该消费方约定的协议语义，禁止套用面向人的响应格式。（健康检查端点失败时必须返回 5xx 状态码，而不是 200 包裹 ok:false） `R-univ-gf055f1`
- [ ] 写包含'停旧服务→替换文件→启动验证'的部署/安装脚本时，必须在该窗口开始处 trap 忽略全部致命信号（含 QUIT/TSTP/PIPE）并 set +e，把成败裁决集中到唯一的健康检查，且回滚（恢复旧版并重启）必须先于任何诊断输出执行；禁止让中间命令（daemon-reload、重启、改名）的失败或输出管道断裂提前终止脚本。（停机窗口内的安装脚本必须屏蔽信号与单步失败，由健康检查决定回滚） `R-univ-g060e97`
- [ ] 写容器 healthcheck 时必须先确认探测命令的二进制在运行镜像内存在（ slim/alpine 基础镜像默认没有 curl/wget）；禁止在 Dockerfile 与 compose 文件分别独立声明探测依赖而不做一致性检查。（容器 healthcheck 依赖未安装的 curl，导致已健康服务被判 unhealthy） `R-univ-gc9e20d`
- [ ] 写含 TLS 的依赖（reqwest 等）时必须显式 default-features = false 并选 rustls-tls，禁止依赖默认 native-tls；写将发布到 crates.io 的 path 依赖时必须同时带 version 字段。涉及交叉编译目标时必须在 CI 中真实跑一次目标平台的 cargo check。（workspace 默认 feature 拉入 native-tls，本地能编译但 aarch64 交叉编译失败） `R-rust-g8bae6a`
- [ ] 写多进程共用一个 Docker 镜像的部署时，必须把可执行文件放进 CMD（被 fly.io/compose/k8s 整体替换的字段），禁止用 ENTRYPOINT 承载角色入口并假设平台会"追加参数"。（Dockerfile 用 ENTRYPOINT 承载可执行文件，部署平台替换 CMD 时 worker 被静默变成 server） `R-rust-gb844c1`
- [ ] 写自动化 push/远端写入步骤时，必须先 rebase/fetch-sync 远端分支并提供失败回退；禁止假设远端在你执行期间保持不变。（自动化脚本 push 前未 rebase 远端分支，导致推送冲突） `R-univ-g47a782`
- [ ] 写 shell 解析 JSON 时必须用 jq 等结构化解析器，禁止用 grep/cut/awk 按文本位置截取 JSON 字段；从外部 API 取值后必须校验非空再使用。（解析 GitHub API JSON 时用 grep/cut 脆弱匹配，逗号换行导致 tag_name 提取失败） `R-univ-g0c530e`
- [ ] 写网络下载代码时，catch/错误分支必须保留 URL、HTTP 状态和原始异常信息，禁止把所有失败翻译成『资源不存在』之类的业务结论；给下载加超时必须区分『连接/响应头超时』与『停滞检测』，禁止用总时长上限掐断慢速下载；禁止用 -q 等静默参数或 `cmd | parse` 管道吞掉下载工具的退出码和诊断输出。（安装脚本把所有下载失败误报为『资源不存在』，且超时/静默参数掩盖真实网络错误） `R-univ-g5e4195`

## gateway, release, security
- [ ] 写 nginx 反向代理配置时必须给 API 前缀 location 加 `^~`、用 `$http_host` 而非 `$host` 传 Host；禁止在 server 级集中 add_header 给 proxied 响应注入安全头，且每个自带 add_header 的 location 必须显式重写所需头（nginx 的 add_header 不继承）。（nginx add_header 继承断裂与正则 location 抢占导致 API 文档三重破坏） `R-univ-g911e9b`

## gateway, release, storage
- [ ] 写从外部列表（release assets、目录、环境变量等）中选取目标的代码时，必须用语义特征（名称前缀/标签/元数据）匹配，禁止依赖列表顺序或 '取第一个匹配' 这类位置假设；对取到的资产还要校验内容特征（如预期的内部文件存在），找不到时报错必须附上实际枚举结果。（按'第一个匹配'而非语义特征选取外部资产，包顺序变化即选错） `R-rust-gb4399c`
- [ ] 写 distroless/static 镜像的 Dockerfile 时必须同步设计镜像内可执行的健康检查（内建子命令优先），禁止使用 curl/wget/sh 等镜像中不存在的工具；写容器内探测地址时必须用 127.0.0.1 而非 localhost；写多个 compose 文件时必须在每个文件显式固定 name 并隔离数据卷路径。（容器健康检查与双 compose 栈隔离的三类部署陷阱） `R-rust-g180486`

## gateway, release, testing
- [ ] 写 CI/冒烟脚本轮询服务健康时，必须在循环内同时检测进程存活（kill -0 或等效）并在失败路径输出服务日志后 exit 非零；禁止只靠 sleep 循环傻等超时、禁止在脚本里多处内联同一端口号（应定义一次变量复用），并用 trap EXIT 保证子进程清理。（CI/冒烟脚本硬编码端口且健康检查轮询无失败退出，进程死掉会静默等满超时） `R-univ-g1bc8e4`

## gateway, security
- [ ] 在实现某种能力时，如果系统的任何接口（契约、文档、schema）声明了它，必须通过生产环境入口点（路由、工作进程、CLI）将其暴露出来，并添加一个守卫测试，对于每个声明，断言存在可达的调用者；禁止在没有端到端调用路径检查的情况下，仅通过直接方法调用的测试来认为功能已完成。（实现的回滚能力无生产调用路径——已声明的可逆性并非已具备） `R-univ-ge4d612`
- [ ] 写错误展示/持久化时必须为每类受众（运维日志 vs 用户界面 vs 传给下游模型）定义唯一出口函数，所有通道复用它；禁止在错误传播的新出口处直接用 to_string()/Display/err.message 输出可能含第三方响应体的错误。修复此类泄漏时必须先枚举错误文本的全部流动路径再逐条封堵，而不是只修报障的那个点。（上游错误对象未经脱敏直接进入面向用户的错误通道） `R-rust-g1b4814`
- [ ] 写依赖平台隐式仲裁顺序（同优先级 tie-break、初始化/安装顺序、回调注册顺序）的代码时，必须在原处注释声明该顺序是 load-bearing 并注明参考依据，禁止把承载语义的语句当作可随意重排的普通代码；凡 match-all catch-all 与其他同权重过滤器共存，优先用显式可区分 weight 替代顺序 tie-break。（同权重 WFP match-all 过滤器的安装顺序是隐式语义，装错顺序使默认拒绝变成默认放行） `R-rust-gba9152`
- [ ] 写安全过滤/白名单类代码时必须确认框架的默认策略方向（default-permit 还是 default-deny），并在 default-permit 框架中显式添加兜底 DENY catch-all；禁止只写允许例外就宣称实现了 deny-by-default。（防火墙启动期只加 PERMIT 白名单，缺 default-deny catch-all 导致早期启动 fail-open） `R-rust-gd4436d`
- [ ] 写任何手工拼接协议格式的代码（HTTP 头、multipart、CSV、SQL、shell）时，必须把每个用户可控插值点通过统一的转义/校验层，禁止裸 format! 拼接或只在一处调用点做转义。含结构性危险字符（\r、\n、分隔符）的输入必须显式拒绝而非转义后放行。（手工拼接协议头时对不可信字符串只做部分转义或完全不转义） `R-rust-gd0e8b0`
- [ ] 写返回 Result 的函数时，内部所有 parse/decode 失败必须用 ? 传播或转为带上下文的 Err，禁止用 .expect()/.unwrap() 处理可能由外部输入触发的错误；expect 只允许用于真正的程序不变量。（库代码中用 .expect()/unwrap() 吞掉可恢复错误导致不必要 panic） `R-rust-g2f33a4`
- [ ] 写本地 daemon/IPC/HTTP 服务时必须做请求来源鉴权（随机 token、Origin/Host 校验或 OS 级 peer credential），禁止把绑定 127.0.0.1 当作唯一的访问控制。（本地 daemon 服务缺少请求来源校验，任何本地进程/浏览器页面都能注入命令） `R-univ-g0f5abb`
- [ ] 写基于名字/标识符的匹配时必须用词边界或完整 token 比较，禁止对裸标识做 `contains` 子串匹配；写 IP/协议分类时必须优先用标准库语义判定（is_private/is_multicast/is_loopback），禁止手写八位组枚举遗漏保留段；同一份关键词/排除表禁止在多个平台文件里复制，必须抽到共享模块并为每个条目写守卫测试。（检测逻辑用裸子串匹配 + 手工枚举白名单，导致误判和跨平台副本漂移） `R-rust-g071e54`
- [ ] 写聚合/汇总判定逻辑时必须先问'这个信号应该使整份报告作废还是只作补充'，禁止在旁路信号分支里清空或丢弃已收集的违规证据；写 IP 地址分类时必须对照 RFC 保留段清单，禁止凭记忆编造网段。（聚合判定中一个旁路信号不应吞掉已发现的真实违规） `R-univ-g56dfaf`
- [ ] 写 HTTP 客户端构造时必须收敛到一个带意图参数的单一工厂函数，禁止在业务模块里直接手写 agent/builder 构造；涉及代理或凭据路由的策略必须由类型（枚举意图）在调用点显式表达，禁止靠注释维护。（散落的 HTTP Agent 构造导致出网策略漂移：用 EgressIntent 单一入口收敛） `R-rust-g59a020`
- [ ] 写基于主机名/IP 的安全校验（黑名单、SSRF 防护）时，必须先解析并规范化到唯一地址形式再判定，禁止逐个枚举已知编码变体打补丁；修一个绕过时必须同时排查同一族的所有等价写法。（SSRF/黑名单校验靠枚举已知变体打补丁，而不是先规范化再判定） `R-univ-g8a56a1`
- [ ] 写跨进程/跨信任边界（Rust→renderer、服务→客户端）的错误返回时，必须映射成固定的错误码枚举，原始 io::Error/上游 error 只允许写入本侧日志；禁止用 to_string() 或直接转发上游 error 字段作为面向前端的 Err 值。（IPC 错误用 error.to_string() 直接透传给渲染进程，泄露内部诊断信息） `R-rust-g419a75`
- [ ] 写任何'用户可见数量上限/配额'逻辑时，必须在构造查询前把上限折叠进分页参数（clamp pageSize、短路越界页、截断 total），禁止在查询返回后用 slice/数组裁剪来模拟配额。（配额上限不能只在数据全量取回后裁剪 slice(0, limit)，必须下推到分页查询边界） `R-univ-gbf16f3`
- [ ] 写 HTTP 安全头（Permissions-Policy、CSP、CORS 等）的合并冲突解决时，必须逐指令取并集并核对 main 现有条目未被删除，禁止简单地二选一或直接接受某一侧整行。（分支合并时权限/安全头冲突未逐字段比对，误用旧分支的安全配置覆盖 main 的超集版本） `R-univ-gb3dd3f`
- [ ] 写任何校验/白名单正则时，必须先枚举系统中该值的全部真实格式（含前缀、序号、裸值）再用例覆盖每一种；禁止只按字符集凭直觉收紧格式。（校验正则凭字符集收紧，漏掉真实 id 的已知前缀，拒绝所有合法会话） `R-univ-gfc371c`
- [ ] 写枚举/清理类 API 时必须区分"模板预过滤"与"应用层归属判断"，需要完整清单时禁止依赖带 actionMask/provider 等隐含过滤的枚举模板，改为全量枚举后手动比对；给带域约束的字段（weight、priority、级别）赋值前必须查文档确认合法范围，禁止凭"最高就用更大数"直觉取值。（WFP filter weight 越界与按 provider 枚举模板清过滤器导致安装/卸载失败） `R-rust-gd8fc7b`
- [ ] 写跟随重定向或自动发现/爬取二级 URL 的 HTTP 客户端时，必须把凭据、Cookie、自定义头、请求体等敏感选项显式绑定到其目标 origin，跨 origin 请求前剥离；禁止把'给首个 URL 配置的选项'当作客户端全局默认传递给后续任意 URL。做安全校验时必须先规范化输入并让被校验的值就是最终传给底层库的值，无法确定语义一致时禁止放行（fail closed）。（为 A 域名配置的凭据/cURL 选项被复用到自动发现的其他 URL） `R-univ-g7a94e0`
- [ ] 写脱敏/过滤/审计等'所有出站数据必须满足'的变换时，必须枚举并覆盖每一条通往客户端的出口（正文、错误消息、合成帧、降级分支），禁止只在主响应字段上调用一次就认为完成。（出站脱敏只走 happy path：错误尾巴绕过了 DLP） `R-univ-g6774c8`
- [ ] 写代理/网关/header 转发逻辑时，必须维护一个'保留控制头'黑名单并在任何转发、镜像、重试路径上剥离它们；禁止把请求自带的协议控制头原样透传到下游。（网关转发用户自定义头（如 x-portkey-forward-headers）时未过滤自身，导致请求自循环放大） `R-univ-gf23ffa`
- [ ] When replaying browser-captured headers (Sec-Fetch-*, Origin, CSRF tokens) to arbitrary URLs, always compute fetch-metadata headers from the relationship between the page origin and the request target per request; never replay a captured Se…（详见 manifest.json）（Captured browser headers replayed verbatim to a different origin than they were captured from） `R-univ-gba8290`
- [ ] 写任何跟随不可信输入（URL 重定向、DNS CNAME、符号链接、引用/别名）的递归或循环时，必须同时加深度上限和 visited-set 环检测；禁止把终止条件寄托在外部数据'总会收敛'上。（递归跟随外部数据（CNAME 链）必须带深度上限与环检测） `R-univ-ga4ed00`
- [ ] 写代理/队列/webhook 等转发边界时必须用 allowlist（或显式前缀通道）决定转发哪些 header，禁止 denylist/默认透传；对可枚举的转换结果必须写守卫测试断言敏感头（authorization、cookie）不出现在输出中。（代理/队列默认透传调用方全部 header，导致凭证泄漏与保留头注入） `R-rust-g16dc5d`
- [ ] 写临时文件/临时资源时必须在同一函数内保证无条件清理（默认开启），禁止用注释掉清理代码 + TODO 的方式保留调试行为；确需保留调试产物必须用显式 opt-in 开关且默认关闭。（调试用临时文件清理被注释禁用，带 TODO 长期留在生产路径） `R-rust-gaf3017`
- [ ] 写任何二进制/结构化格式解析时，必须在把数据交给会按内嵌长度字段预分配的解码器之前，先校验每个 count 与实际剩余字节匹配、乘法用 checked_mul、嵌套深度设上限；禁止直接信任流内长度字段做内存分配。（解析不可信二进制格式时必须先用字节长度校验元素数量，再交给会预分配的解码器） `R-rust-g0ec956`
- [ ] 写错误透传/日志代码时必须先检查错误 Display 是否包含请求 URL、query 或 headers 等请求上下文，禁止把第三方库错误（如 reqwest::Error）的 to_string() 原样暴露给用户、日志或上层 API。禁止把 PIN、token、密码等敏感值放进 URL query string。（HTTP 客户端错误信息未经脱敏直接透传，泄漏 URL/查询参数中的敏感值） `R-rust-g5a6c53`
- [ ] 写任何 HTTP/网络客户端时必须显式设置连接建立超时（connect_timeout 或等价物），禁止只依赖整体 request timeout 或干脆不设；且必须区分'连接建立有界'与'响应等待有界'两类语义，分别测试。（HTTP 客户端缺少 connect 超时，死地址/未完成握手导致无限挂起） `R-dart-g1f7238`
- [ ] 在遍历 schema/配置树（如 JSON Schema、OpenAPI）时，必须递归进入嵌套层级，并显式设定深度限制；禁止在递归输入结构上使用单层的 `.properties` 访问。在将字符串序列化到协议（如 HTTP 头部）时，必须通过共享编码器路由每一个值，并由往返测试（round-trip test）提供支持；禁止通过拒绝特定字符来伪造安全控制。（递归数据结构只遍历一层：schema 遍历与校验者、参数遍历各自不同步） `R-rust-gb45b26`
- [ ] 解析协议 PDU 时必须先查规范确认字段是否可选，可选字段必须提供会话级回退来源或明确的降级路径，禁止对 Option 字段直接 ok_or 硬失败；实现连接器状态机时必须把安全协商阶段的密钥等关键状态传递给所有后续阶段。（协议解析把可选字段当必填，忽略会话中已有的等价状态） `R-rust-ga068bb`
- [ ] 写网络/协议探测代码时，客户端提案或请求必须覆盖现代+legacy 的宽集合，禁止只发库默认的最小集合并假定对端接受；读响应时必须先校验消息类型/帧头再解析，禁止把'下一个包'无条件当作期望类型的回复。（协议探针发送最小/过时提案并假定响应类型固定，导致对现代对端崩溃） `R-univ-g3c400c`
- [ ] 写安全护栏/权限守卫时必须以被拦截程序的真实解析语义为准（选项簇、缩写、转义、间接路径都按其规则解释），禁止用字符串包含或整词枚举近似；凡是解析不出的输入一律拒绝（fail closed），并要求守卫测试覆盖每个包装器/间接形态的对拍用例。（安全护栏按"已知字符串形态"匹配而非按目标程序的语义解析，包装器选项、转义、间接输入处处漏） `R-univ-g66ded0`
- [ ] 写调用第三方/插件 HTTP API 的代码时，禁止只按其声明的 REST 方法直接实现，必须实测或为方法不匹配（405/500）写降级路径；写删除/解封类操作时必须把 'not found' 之类的幂等响应当成功处理。（第三方 API 声明的 HTTP 方法与实际实现不符：unblock 用 DELETE 调只接受 POST 的端点导致 500） `R-rust-gbc41a1`
- [ ] 写解析网络/外部输入的代码时，所有字段校验失败必须返回 Result 错误，禁止用 assert!/assert_eq!/unwrap/panic 表达'上游已检查过'的假设；assert 只允许用于纯内部不变量且不接触不可信输入的路径。（对外部输入使用 assert! 而非返回错误，把可恢复的协议不匹配变成进程崩溃） `R-rust-g7c8f70`
- [ ] 写基于字符串匹配的安全/权限规则时，必须先考虑目标语法中能改变字面形态的等价变换（续接符、引号、变量展开、编码），并对'规范化后命中规则'的情况采取保守降级而非放行；禁止假设用户输入字符串等于运行时语义。（安全规则匹配必须考虑 shell 词法变换（行续接符）绕过） `R-univ-gcced1c`
- [ ] 凡是对字节缓冲做按字节上限截断后再做 UTF-8 解码，必须区分「末尾截断导致的 incomplete sequence」与「真正的非法编码」：前者保留 valid_up_to() 前缀，后者才拒绝。禁止把 from_utf8/decode 的 Err 一律当整体非法数据丢弃。（按字节截断 UTF-8 字符串时把截断当作整体校验失败） `R-rust-g3b1d6e`
- [ ] 写基于熵/长度/随机性的启发式检测时，必须先剥离所有已知结构化格式（IP、hex nibble、base32 分段等）再对剩余部分打分；禁止把检测器的中间产物（如名字里的前缀）不经格式校验直接当结构化值（IP）传给下游消费者。（启发式检测器把结构化前缀（IP-as-labels）当作随机数据） `R-rust-ga4ce19`
- [ ] 写宿主注入对象或外部 API 返回值的链式访问时，必须对每一层做 `|| {}` / optional chaining 兜底，禁止假定字段必然存在。写按请求特征（hostname/端口/路径）分流逻辑时，必须先显式排除已知内部/本机来源，禁止让基准测试、健康检查等工具流量进入业务匹配分支。（外部输入字段未做空值防护即解构/访问，且启发式判定缺少豁免分支） `R-univ-g9d743c`
- [ ] 写解析不可信（网络/用户）文本的代码时，必须用 get()/as_bytes() 等返回 Option 的 API 读取字节，禁止对 str/包装类型做固定字节范围切片或下标访问；为内部字符串包装类型实现 slice/索引时必须显式维护 utf8 与越界不变量并写 fuzz/多字节对抗测试。（解析不可信输入时用 str 字节下标切片，遇多字节 UTF-8 或超短输入即 panic） `R-rust-gb73bd5`
- [ ] 写解析器/反序列化代码时，凡是从不可信输入读出的长度、偏移、计数，必须先与剩余缓冲区对账（remaining()/边界检查）才能传给任何可能 panic 或越界写/读的 API；禁止把截断、前缀输入当作非目标场景——必须配'任意前缀不 panic'的穷举或属性测试。（解析器把不可信输入声明的长度直接传给会 panic 的 advance，无需认证即可远程 DoS） `R-rust-g4d782d`
- [ ] 写解析/反序列化代码时，凡长度、偏移、索引来自不可信输入（wire/文件/用户），必须用返回 Result/Option 的安全 API（如 slice.get(..n)）并显式转为错误，禁止裸切片 `&s[..n]`、`&s[a..b]`；公开 API 禁止依赖'调用方已校验'的隐式前提，校验必须在入口自带。（Length-validated slice must use checked get, not panic-on-bad-range indexing） `R-rust-g23ac88`
- [ ] 写有状态流式解析器（重组/分片/部分接收）时，必须在每个解析入口先校验当前状态是否允许该输入类型，非法交错返回错误而非静默接受或覆盖状态；禁止假设'对端会按协议顺序发送'从而跳过防御性状态检查。（带状态的流式解析器静默接受协议外的乱序输入，导致陈旧状态被错误完成） `R-rust-g586e25`
- [ ] 写任何递归下降解析器（JSON/XML/嵌套结构）时必须在递归入口强制限制深度并在每层递归显式传递/递减深度计数；禁止把深度计数器放在外层 wrapper 而让递归核心函数无感知，也禁止只给其中一条解析路径加限流而另一条同构路径裸奔。（递归解析器必须显式限制嵌套深度，否则恶意输入导致栈溢出崩溃） `R-rust-g19ea76`
- [ ] 写本地监听或有特权的 API 服务器时，禁止 allow_any_origin / Access-Control-Allow-Origin:*，必须默认拒绝跨站请求（校验 Sec-Fetch-Site 或显式 origin 白名单）。前端访问本地后端时禁止硬编码 http://localhost:<port> 跨源直连，必须用同源相对路径 + 开发代理。（本地 API 服务器用 allow_any_origin 等于向任意网站开放后端） `R-rust-g2b72c7`
- [ ] 写启动网络监听进程的命令时，必须同时显式限制监听接口和允许的连接来源（如 --allow），禁止仅凭 bind 到 127.0.0.1 就推断连接只来自本机；引入同类工具替代另一工具时，必须重新核对新工具的默认安全语义，禁止假设行为一致。（ncat fallback 代理绑定 loopback 但未用 --allow 限制访问来源，导致监听暴露给外部接口） `R-univ-gcf727e`
- [ ] 写协议解析/预算限制时必须覆盖流的整个生命周期（每个帧、每个 chunk），禁止只检查首个解析单元就假设后续内容安全；遇到以 stream type 开头的单向流时必须先区分流类型再应用帧规则，禁止把帧判据直接套在流上。（HTTP/3 帧预算只检查第一个帧头，后续超大帧可绕过预解码缓冲限制） `R-rust-g096107`
- [ ] 写 host/IP 分类或安全白黑名单时，必须先归一化输入到解析器期望的规范形态（剥括号、去尾点、统一小写），禁止把'parse 失败'直接当'是域名'的判定；禁止在多个调用点复制分类逻辑，必须收敛到单一共享函数并对无法是合法 DNS 名的形态拒绝（fail-closed）。（host_str() 的括号化 IPv6 让 parse 失败被误判为域名，SSRF IP 黑名单被绕过） `R-rust-gbf82ba`
- [ ] 写解析不可信输入的代码时必须用返回 Result/Option 的 API 并逐字节校验字符集，禁止对 from_utf8/parse 等输入依赖的结果使用 unwrap/expect；长度校验不能替代内容校验。（Hex-decoding untrusted strings with from_utf8().unwrap() panics on multi-byte input; from_str_radix also accepts '+'） `R-rust-ga45eda`
- [ ] 写无鉴权的本地/loopback 服务时必须在最外层路由对所有请求做 Host 白名单校验（仅允许 localhost、*.localhost、IP 字面量和显式配置的主机名），禁止只用 Origin==Host 相等判断作为 CSRF/rebinding 防护或把防护中间件只挂在部分路由上。（本地无鉴权服务只校验 Origin 不校验 Host，DNS rebinding 直接 RCE） `R-rust-g357d91`
- [ ] 写重定向目标构造时必须先拒绝含 `\`、CR/LF/TAB 的输入，再以请求自身 origin 为 base 做标准 URL 解析并校验 host 一致；禁止用 starts_with 之类字符串前缀规则替代 URL 解析，禁止直接输出解析结果的 path（必须再校验不以 `//` 开头）。（从不受信 Referer 构造重定向时需按浏览器 URL 解析规则校验同源） `R-univ-g44c7c1`
- [ ] 写限流/退避类错误响应时必须让错误类型携带派生数据（如 Duration、剩余配额）并在 IntoResponse/handler 中转为标准头（Retry-After、x-ratelimit-*）；禁止丢弃已计算的等待时长，禁止在响应头里填常量或占位值——读不到真实状态就省略该头。（429 响应丢弃已计算的 Retry-After，ratelimit 头是伪造常量） `R-rust-gd0bc6d`
- [ ] 写将值写入需要文本语义的输出（header、文件名、HTML、日志标签）的代码时，必须在传输层校验之外显式做编码/字符集校验（如 to_str/is_ok）；禁止把类型转换成功当作语义合法。（Header 只做字节合法性校验，未校验 UTF-8 导致非法文件名注入 Content-Disposition） `R-rust-gead19b`
- [ ] 写带回溯的解析器时必须区分「确定性失败」与「歧义性失败」两类错误，前者必须立即向上传播，禁止对所有 Err 一律回退重试。涉及多种序列化 feature 组合（flatten/tagged/untagged）时，必须为已知的不可 roundtrip 组合写显式 guard 和 roundtrip 测试，禁止假设组合行为正确。（解析器回溯未对确定性失败短路，导致恶意输入触发二次复杂度 DoS） `R-rust-g8f80c4`
- [ ] 写名称解析、探测或发现类代码时，必须显式禁用协议回退（如 DNS_QUERY_NO_NETBT），禁止直接使用可能隐式向目标主机发送额外探测包的高层 API。（名称解析 API 的隐式回退通道：GetNameInfoW 无 PTR 时外发 NetBIOS 泄露本机名） `R-rust-g1376a1`
- [ ] 写调用 C API/FFI 的错误分支时必须把非零返回码转成 Err 并传播（附带错误码与上下文），禁止用 and_then/map 或 Option::None 静默吞掉失败后继续执行；尤其当失败意味着'安全限制条件被丢弃'时，宁可让操作整体失败也不得降级。（FFI 调用失败被静默吞掉，条件被悄悄丢弃导致规则语义反转（防火墙规则匹配全部程序）） `R-rust-g535798`

## gateway, security, storage
- [ ] 写任何接收用户输入构造文件路径的代码时，必须在 I/O 前 path.resolve 并断言结果位于允许的根目录前缀内（必要时 fs.realpath 消解符号链接）；禁止把用户输入直接 join 进路径后读写。（路径参数未校验解析后真实路径，导致目录穿越任意文件读取） `R-univ-g5f7a77`
- [ ] 写安全限额（长度/大小上限）检查时，必须在客户端实际发送的字节上测量，禁止对 from_utf8_lossy 等 lossy 解码后的文本计数；同一个值的同一项检查在一个请求内只做一次，下游函数禁止静默重查。（字节限长检查在 UTF-8 lossy 解码后测量，把 U+FFFD 的 3 字节膨胀当成客户端超限） `R-python-g31f705`
- [ ] 写 HTTP 结构化头（Link/Retry-After/Set-Cookie 等）的解析时必须写显式状态机或用成熟库并区分'缺失'与'畸形'（畸形必须报错而非返回 undefined），禁止用单条正则近似匹配后把匹配失败当业务语义。写跟随分页/重定向游标的循环时必须维护 visited 集合检测环、禁用自动重定向、对下一跳 URL 做 origin+path+userinfo+hash 全字段白名单校验，禁止只校验 origin。（用随手正则解析结构化 HTTP 头并用外部数据当循环游标） `R-univ-g5117f0`
- [ ] 写状态恢复（restore/load）函数时必须真正把数据写回内存状态并配一条 save→load→restore→状态相等的闭环测试，禁止留下 `let _ = persisted` / 未使用参数的空壳实现或只打"loaded"日志不赋值；持久化与恢复涉及的时间/单位换算必须提取为双方共用的纯函数。（Stub restore function swallows persisted state while pretending to load it） `R-rust-g6773ce`
- [ ] 写解析不可信输入的解码器时，长度前缀只能作为上限约束或读取额度，禁止直接用它 with_capacity/resize 预分配内存；任何按声明长度分配前必须 clamp 到一个远小于真实可用资源的上限。（反序列化器信任不可信的长度前缀做预分配，导致 DoS（内存放大攻击）） `R-rust-g2a01bc`
- [ ] 写反序列化/解析代码时，禁止把输入中声明的长度、数量字段直接传给 with_capacity/allocate/new；必须先 clamp 到常量上限或按实际读取量分配。对可嵌套容器类型，还必须限制总分配量（深度×宽度），而非只看单层长度。（反序列化时按输入中声称的长度预分配 Vec，导致内存放大 DoS） `R-rust-gacf14e`
- [ ] 写 fetch/查询函数时必须让失败抛错或返回可区分的 error 值，禁止用空数组/空对象/低风险默认值吞掉 HTTP 错误；写缓存或索引刷新时必须校验新数据完整性且失败时保留旧值，禁止无条件覆盖。（上游请求失败被吞成空结果，缓存/判定逻辑把失败当'无数据'） `R-univ-gde7319`
- [ ] 写跨 IPC/FFI 的资源句柄时必须实现类型化的 Resource::close 钩子并在所有终止路径（取消、错误、导航、销毁）上触发，禁止让释放只依赖调用方的正常返回路径或闭包 GC；写取消/关闭命令时必须先用类型校验 rid 归属，禁止接受任意 rid 直接 close。（跨生命周期资源泄漏：取消/导航/关窗路径未释放原生资源，取消命令误伤任意 rid） `R-rust-g1fa434`
- [ ] 把用户输入拼进 XML/HTML/模板字符串时，必须对每一个会解析它的下游解析器逐一转义（如 XML 实体 + SQL LIKE 通配符），禁止只做单层转义或直接拼接。（XML 文本节点中嵌入用户查询需双层转义：先业务层（LIKE）再 XML 实体） `R-univ-ge7b257`
- [ ] 把任意用户输入喂给第三方解析器/序列化器前，必须先用廉价预检把输入规模（嵌套深度、字节数）限制在库的安全范围内，并对超限走优雅降级路径；禁止假设库的解析失败一定以错误值返回——库内部 assert/panic 会直接杀死进程。另外，升级会改变输出的依赖版本时必须 bump 对应缓存/持久化 schema。（第三方解析器 grammar 的内部 assert 会在深嵌套输入上 abort 进程：解析前必须先做输入复杂度预检） `R-rust-g396eab`
- [ ] 写任何 SQL 拼接时必须区分'值参数化'和'标识符转义'，表名/列名禁止直接 format! 进查询。写数据库结果到 JSON 时必须按类型枚举逐分支映射，禁止用 SQL 字面量序列化（as_sql/to_string）伪装类型化数据。写 HTTP 错误处理时必须在路由链根部挂上全局 rejection handler 并测试错误路径，禁止只验证 happy path。（MySQL SQL 拼接未做标识符转义、值序列化把所有类型当字符串、warp recover 未挂导致错误无响应） `R-rust-gd6a32a`
- [ ] 写递归解析/反序列化代码处理不可信输入时，必须在每层递归入口检查并递减显式的 depth 参数，超限返回错误；禁止用本机测试'不崩溃'来标定最大深度，也禁止让递归深度仅由输入数据决定。新增错误变体到公开 enum 时必须考虑 semver 兼容（non_exhaustive）。（递归解析器缺深度上限：恶意/深层嵌套输入直接栈溢出） `R-rust-g52769d`

## gateway, security, testing
- [ ] 写安全拦截逻辑时必须提供显式 opt-in 逃生通道，并把该状态纳入可审计的会话摘要/digest；禁止在策略判断处硬编码不可绕过的拒绝，禁止让拦截消息缺少'如何合法绕过'的说明；模拟外部系统行为时必须逐项对照真实系统的事件/结果模型，禁止只修报告暴露的单点。（安全拦截缺逃生通道：硬拒绝让工具无法模拟真实浏览器行为，测试结果失真） `R-rust-g14649c`
- [ ] 写跨类型数值运算（时间戳、计数器、偏移量）时必须先升到足够宽的类型做差，再用 `try_from` 显式检查落回目标类型；禁止对可能超过目标范围的无符号值用 `as` 直接窄化为有符号类型后运算。凡接收外部字节的解析函数必须配 no-panic fuzz 守卫测试。（时间戳运算先升宽类型再做差，禁止窄类型 `as` 转换直接相减） `R-rust-g59a46d`

## gateway, security, ui
- [ ] 写跨进程/跨线程消息传递（WM_USER、PostMessage、共享内存、信号参数）时，载荷必须用 token/句柄间接寻址并由接收端校验回收，禁止把裸指针、usize 地址或 fd 直接塞进可被外部伪造的参数字段；同样禁止在 '?'/早退路径跳过已获取的 OS 资源（DC、句柄、imagelist）的释放。（窗口消息 wparam 传裸堆指针被 Box::from_raw 回收：可伪造整数变任意释放原语） `R-cpp-g4e54ac`
- [ ] 写反序列化结构体时必须把每个字段声明成最小领域类型（String/Number/枚举），禁止用 serde_json::Value / any / object 占位后再在下游做类型检查；把不可信字符串写进日志或广播帧时必须用 Debug/JSON-quote 格式化并施加长度上界，禁止裸 {} 透传。（外部输入字段不做类型收窄和长度上界，原样透传污染下游） `R-rust-g6c9464`

## gateway, storage
- [ ] 写兼容层/后端的底层原语时，必须忠实翻译目标接口的语义（查文档/标准，不要按函数名猜语义），禁止在底层混入只有上层才需要的策略（如排他检查、权限判断）。（FUSE/POSIX create 底层实现误用 O_EXCL，把 create 语义等同于 exclusivity） `R-rust-gc5446e`
- [ ] 写跨层/跨命名空间查找时，必须为每个命名空间维护独立的句柄/inode 变量，禁止用一个变量跨空间复用；遍历中断时必须区分“部分成功”与“完全成功”，禁止把部分遍历的结果当作完整解析结果返回。（Overlay lookup 用 delta 层的 inode 当 base 层的父 inode 查找，跨层路径遍历inode 串层） `R-rust-gc45a89`
- [ ] 写带候选扩充（join/展开/fallback 注入/priority 保底）的检索或列表接口时，必须把用户的 limit 作为流水线最后一道总截断，中间截断只能当性能控制；禁止在流水线中途就当 limit 已生效、之后直接追加结果。任何会改变返回集语义的计数指标字段必须区分'候选总数'和'实际返回数'。（limit 只在扩充前截断，导致扩充结果突破分页上限） `R-univ-gd09c43`
- [ ] 写优雅停机/guard 分支时必须同时处理所有可能导致进程终止的信号（Unix 下至少 SIGINT+SIGTERM，容器内 SIGTERM 是主通道），禁止只依赖 tokio::signal::ctrl_c() 作为唯一停机来源。（优雅停机只监听 Ctrl-C，遗漏 SIGTERM 导致容器/系统停机时数据不落盘） `R-rust-g144ab9`
- [ ] 写 normalize/sanitize 逻辑时必须在采用结果前验证 raw 与 normalized 等价，不等价时明确拒绝（返回错误），禁止静默采用被改写的值。校验必须发生在任何持久化或状态变更之前。（导出前未校验编辑可无损重放，导致有损编辑静默写入工件） `R-univ-gf7fc60`
- [ ] 写'网络/协议数据落盘'的代码时必须消费可写流的背压（检查 write 返回值，pause 时把输入排队且设上限），禁止在流的 finish/close 事件之前发出完成/成功信号；创建唯一文件必须用 O_EXCL/'wx' 原子语义，禁止 existsSync+create 的 check-then-act。（无界消费磁盘写流：忽略背压并把唯一失败路径绑在滞后的事件上） `R-univ-ga2e8e7`
- [ ] 写依赖不受控外部 URL/端点的功能时，必须把目标建模为有序候选列表并在消费端逐个降级尝试，禁止让单个第三方 URL 成为唯一失败点；禁止用字符串替换现场生成未经可达性验证的镜像地址。（下载源只存单一 URL，无镜像兜底与降级策略，网络/ISP 屏蔽即整体失败） `R-rust-g3faf15`
- [ ] 写审计/结算/记录类逻辑读取的字段时，必须保证它是只读事实，禁止任何中间层用 take()/move 消费它来构造输出；改写响应时必须用 clone 派生而非消费源头。凡涉及 fallback/routing 改写模型名的代码，必须新增一条走 fallback 路径的 e2e 断言两侧字段（requested 与 served）分别正确。（消费式读取移走字段后，下游按字段名义语义读取已死值） `R-rust-g933ab1`
- [ ] 写字符串↔语义对象的编解码时，必须在数据入口处判定一次语义并显式存储（如 document 字段），读写共用同一对互逆函数并加 round-trip 守卫测试；禁止在多个调用点各自从已变换/有损的文本重新启发式推断类型，禁止用'看后缀猜语义'处理含分隔符（如点）的标识符。（链接分类判断先剥扩展名再猜语义，导致读写不对称、含点文件名解析错） `R-rust-ge64b6c`
- [ ] 解析含 union/重叠槽位的 FFI 结构体时，必须用结构体自带的判别字段（vflag 等内层标志位）选槽，禁止用外层 family/type 字段推断槽位布局；处理 IPv6 地址时必须显式考虑 v4-mapped 与 v4-compatible 形式并写成对测试钉住判别优先级。（Raw FFI struct fields must be decoded by discriminant flags, not by the outer family） `R-rust-gaf2726`
- [ ] 写文本归一化/清洗函数时必须在返回前检查结果是否退化为空，空时保留字面值或显式报错，禁止静默返回空串；索引与查询共用编码时必须提取为单一函数，禁止两侧各写一份转换逻辑。（归一化函数把仅含标点的输入归约成空串，导致它们在查找与搜索中丢失） `R-rust-g23d12e`
- [ ] 写状态机/验证逻辑时必须区分"广告出来的引用值"和"真实已接受的状态边界"，凡存在多个合法锚点就禁止用单个严格相等比较直接拒绝；对需要回溯历史补桥的场景，必须限定读预算并带 visited-set 防环。（Follow-up pushes to an existing open CL rejected because validation only accepted the frozen base, not the CL's accepted） `R-go-ga94db9`
- [ ] 写反规范化聚合列（xx_count、total 等）时必须同时指定它的维护机制（触发器/事务内同步/派生读取），禁止只定义列和默认值就把维护留给'以后再说'；凡是能被一条 SELECT 直接表达的派生值，优先 derive-on-read，不要存储副本。（存储的聚合计数列无人维护：应派生读取而非依赖写入端更新） `R-univ-g31332f`
- [ ] 写连接探活/健康检查等任何发往同一协议端点的请求时，必须复用代码库里已有的请求构造辅助函数，禁止为 ping/healthcheck 单独手写第二条请求路径。选择 body vs query string 时必须与库内主流路径一致，并考虑目标服务端可能强制要求 Content-Length。（连接探活请求绕过了代码库内已验证的请求构造模式） `R-rust-g857009`
- [ ] 写 HTTP 客户端内的探活/健康检查请求时，必须复用同文件主查询路径的编码方式（SQL 放 body、带头部约定），禁止为 ping 单独发明一条不同的请求构造方式；使用 reqwest 时禁止发送无 body 的 POST 到不接受 bodyless POST 的端点。（HTTP ping/health-check 请求把 SQL 塞进 URL query，缺少 body 导致 ClickHouse Cloud 返回 411） `R-rust-gcfc144`
- [ ] 写大小/数量限额时必须只编码上游平台真实存在的限制，禁止发明上游没有的子限额并在多条代码路径中重复执行；任何 advertised 容量（capabilities、文档、常量）必须有对应的端到端守卫测试证明'最大合法单件输入能通过全链路'。（自造的每部件限额导致容量谎报：advertised 34 MiB budget 被 8 MiB per-part 上限截断） `R-rust-gcfb914`
- [ ] 写多阶段 Dockerfile 且运行时镜像是 scratch/distroless 时，必须同步 COPY CA 根证书（或显式声明 TLS 根证书来源）；禁止只 COPY 二进制就认定 HTTPS 可用。（FROM scratch 容器缺 CA 证书导致运行时 TLS 握手失败，本地 cargo test 全绿） `R-rust-g503c4c`
- [ ] 写二进制协议编解码时必须为每个多字节整数显式指定字节序（_le/_be 后缀），禁止使用无后缀的默认方法（get_u32/put_u32/to_be_bytes 之类按平台默认走的 API）；读写两侧的字节序约定必须来自同一份协议常量/文档。（bytes 默认大端：帧长度编解码用 get_u32/put_u32 导致线上字节序不匹配） `R-rust-g7cc10b`
- [ ] 写涉及存储槽/内存偏移/字节布局的读取代码时，必须把布局视为 '协议+具体实现（fork）' 二元函数并显式按 variant 查表；禁止用单一全局常量假设所有 fork 布局相同。宽类型转窄整数时必须用 try_from 显式处理溢出，禁止 to::<窄类型>() 截断。（EVM 存储槽布局被硬编码为单一 fork，slot offset 偏移导致静默读错数据） `R-rust-g55f14e`
- [ ] 写分页/列表接口时，count 查询与 item 查询的过滤条件必须提取成单一共享函数复用，禁止在两处分别手写同一组 filter。（分页查询的 count 与 fetch 两份查询过滤条件不一致导致数据泄漏） `R-rust-ge14013`
- [ ] 写模糊搜索时必须搭配一个长度无关的精确/子串匹配路径（ILIKE %term% 等）用 OR 兜底，禁止只依赖基于阈值或打分的相似度算子作为唯一过滤条件；且必须用 1~2 字符和纯前缀查询作为边界测试用例。（模糊搜索只用相似度算子，短查询/前缀查不到） `R-univ-g1a5657`
- [ ] 写后台重试队列（outbox/job/mail/推送）时，claim 查询必须同时按状态和 next-attempt 时间过滤，失败路径必须推进 next-attempt 时间；禁止只递增 attempts 计数器就认为实现了退避。（重试型后台 worker 的 claim 查询缺少 due-time 门槛，失败行被立即热重试） `R-rust-gf33425`
- [ ] 解析不可信输入时禁止 unwrap/expect，必须逐字节/逐字符校验并把错误转为显式 Result（HTTP 场景返回 400）；凡是浮点值需要精确比较、存储或往返时，必须显式开启正确舍入的解析选项，禁止依赖序列化库的默认浮点解析。（serde_json float_roundtrip 未启用导致浮点不精确往返；hex id 解码用 unwrap 解析外部输入导致 panic） `R-rust-g02f17c`
- [ ] 写可被重试的远程写操作时必须提供客户端幂等键（idempotency key），并在同一事务内持久化记录它；禁止把'超时/未确认'错误码命名为或归类为'失败'——它们是'结果未知'，必须与确定失败区分返回，且禁止让隐式生成的 id 出现在可能被重发的请求体中。（重试非幂等写操作缺少客户端幂等键，超时后重发导致重复应用） `R-univ-gf33fb2`
- [ ] 写差异/增量检测逻辑时，必须把"基线为空（首次运行）"显式建模为"全部新增"分支，禁止让它落入与"无变化"共享的空值返回路径；下游的过滤/统计必须基于上游已过滤的结果集合做成员判断，禁止用另一套过滤条件重新推导。（首次运行被当作"无新增"：空历史状态被误判为空结果） `R-univ-g1a34da`
- [ ] 写代码生成器或跨语言序列化映射时，输出到 wire format（JSON 键名、枚举字面量、tag 值）的每个字符串必须来自'经序列化框架属性（rename/alias/case）解析后'的数据源，禁止直接使用 AST/语法层的原始标识符字段；即使原字段与 rename 字段在默认情况下相等，也必须统一走 renamed 通道，禁止为省事回退到 original。（代码生成器输出序列化值时使用了源语言的原始标识符而非 rename 后的值） `R-rust-gf0689c`
- [ ] 写分页/遍历循环时，必须让'空结果'和'请求失败'走不同信号（如 Option 与 Result 分层、或 API 层区分状态码），禁止把 None/零值/空集合当作多种语义的统一出口；当库函数把错误折叠成 None 时，禁止在调用点用 break/continue 吞掉它。（把 HTTP 404 当成'空结果'吞掉：Option/None 被误用作错误信号） `R-rust-g690ed5`

## gateway, storage, testing
- [ ] 写 HTTP query/body 反序列化结构时，禁止使用 #[serde(flatten)] 组合参数子结构——把所有字段内联为顶层字段，用访问器方法重建共享 helper 类型；每个 query struct 必须配一条反序列化最小真实 query string 的回归测试。（serde(flatten) on query structs silently breaks the query-string extractor） `R-rust-ge6b0fe`

## gateway, storage, ui
- [ ] 重构'写死 UI 为数据驱动'时必须保留旧渲染路径作为 fallback 直到确认数据源覆盖全部场景，禁止先删后补。写 merge 语义的持久化字段时必须同时提供写空/删除的路径，禁止用 if (arr.length > 0) 门控写入。校验上游数组时必须逐元素验证形态（非 null 且含必需字段）并对坏元素过滤，禁止只 Array.isArray 后直接 .map 取属性。（重构为数据驱动时：先删旧渲染路径不留 fallback、写缓存无清除路径、Array.isArray 验不住脏元素） `R-univ-ga33844`
- [ ] 写 flash/redirect 之类的轻量消息通道时必须区分成功与失败参数（flash vs flash_error），禁止把 Error 映射进成功通道；写'名字全局唯一'约束时必须在服务层为每个写入入口显式校验跨表占用，禁止只依赖单表 UNIQUE 约束。（错误写进成功 flash：数据库拒绝被渲染成绿色成功，且跨表唯一性只有单表 UNIQUE 守着） `R-rust-gefae21`
- [ ] 写聚合/统计字段（count、total、size 类）时必须指明数据来源：要么有 UPDATE 写入路径、要么读时从关联表派生，禁止声明 DEFAULT 后直接透传给 API/UI；若无法派生也无法写入，必须从响应中删除该字段。（DB 字段声明了默认值但没有任何写路径，API 也不接受它，导致永远渲染默认值 0） `R-univ-gdaf4bc`

## gateway, testing
- [ ] 写 mock 断言时必须调用 Mock 的断言方法（如 assert_called_once_with），禁止把断言动词写成属性比较（assert mock.called_once_with(...)）；新增/修复测试时必须先证明它能失败（mutation 检查），禁止提交空测试体和调试 print。（asserting on mock result value instead of calling assert_called_once_with makes tests vacuously pass） `R-python-ga267f1`
- [ ] 写远程调用/IPC 的包装层时，必须先用枚举区分『被调方自身的失败』和『传输层失败』，禁止用单一 String/前缀匹配承载多类错误语义。写『执行了某操作』类命令时，必须回读实际测量值作为返回结果，禁止硬编码 `"done": true`。（把所有下游失败折叠成一个通用错误串，导致传输层故障被误报为业务错误） `R-rust-gf15d05`
- [ ] 写调用第三方 API 的探测/健康检查代码时，必须只发送目标的最小必要参数，兼容性敏感的可选参数必须按目标能力条件构造，禁止硬编码字面量；修复此类兼容性 400 时禁止只删改单个字段，必须先核对各变体的参数契约。（测试连通性时硬编码 max_tokens:1，对 reasoning 模型直接 400） `R-rust-g629223`
- [ ] 解析含 __typename/discriminator 的联合返回时，必须先按类型分支、每分支只读该类型文档中存在的字段，禁止用 `.a // .b` 跨 shape 兜底字段来"兼容"多态。判断"失败"必须穷举所有非成功终态值（如 CANCELLED/TIMED_OUT），禁止只比对单一值（== "FAILURE"）而把其余值静默当成功。（API 返回多种 shape 的联合类型时，不能假设单一字段结构（statusCheckRollup 只按 CheckRun 解析）） `R-univ-gc7fd60`
- [ ] 用第二语言/绑定层重写已有组件时，必须逐字段枚举原实现的对外契约（含 history、headers 等元数据）并为其写跨实现对齐测试；禁止只对齐主输出（状态码+body）就宣布完成，禁止在并发 worker 间共享可变采集状态。（跨语言绑定层重写 HTTP 客户端逻辑时丢失中间跳转等请求元数据） `R-python-g01ecd0`
- [ ] 写前置校验（guard）时必须调用与主流程完全相同的解析/查找函数，禁止为校验重新实现一份简化版解析。测试涉及外部调用的守卫时必须断言「下游调用次数为 0」并至少有一条用例让下游真实失败，禁止只依赖返回空结果的 mock。（前置校验必须复用管线的解析逻辑，且 mock 引擎会掩盖校验漏洞） `R-rust-g60c603`
- [ ] 写健康检查/探针端点时，任何失败分支必须返回非 2xx 的 HTTP 状态码（如 503），禁止只依赖响应体中的 ok:false 字段表达失败；测试必须断言状态码本身。（健康检查端点失败时仍返回 200，导致负载均衡器/编排器认为服务健康） `R-rust-g58980a`
- [ ] 写测试时必须针对生产代码的真实产物（常量、函数、二进制）直接断言或执行；禁止用 split/replace/正则从源字符串里'抠出'片段重组后再测——那是测你自己的拼装逻辑。当一段逻辑难以直接测试时，先重构使其可测，而不是在测试里做字符串手术。（用字符串切割从内嵌命令里'抠出'片段来测试，测试对象是复制品而非真实产物） `R-rust-g3e58f6`
- [ ] 写依赖系统级环境（/etc/hosts、DNS、locale、内核参数）的 CI 测试时，必须在 setup 阶段显式写入或断言这些配置；禁止假设 CI 镜像与本地机器的环境默认值一致。（CI 环境中 /etc/hosts 缺失 localhost 映射导致域名解析类测试失败） `R-univ-gf36e3b`
- [ ] 写错误响应时必须复用项目统一的错误构造器/错误 schema，禁止在同一错误条件的多个执行路径里各自内联手写错误体。当中间件与 handler 都可能处理同一请求时，必须为错误形状写 parity 测试。（同一错误路径的多个实现点各自手写错误体，导致错误形状随绑定/装配漂移） `R-rust-g69f1c1`
- [ ] 写超时类测试时必须用外层硬超时包裹'本应被终止'的分支，把内部超时失效转化为失败而非挂起；禁止用相对墙钟倍数（elapsed > k×timeout）作为唯一断言来推断是哪种超时触发了。（测试通过墙钟断言验证超时行为，在对端流停止时泄漏为挂起而非快速失败） `R-rust-g12eb27`
- [ ] 写任何 HTTP 客户端代码时必须显式设置 User-Agent 并在 send 后调用 error_for_status()（或等价的状态码检查）；禁止依赖无自备客户端的便捷函数（如 reqwest::get）去请求测试/公共端点且不检查响应状态。（HTTP 依赖需自定义 User-Agent、error_for_status 与稳定端点） `R-rust-gb6c637`

## gateway, testing, ui
- [ ] 写协议/任务类型 dispatch 时必须用单一张映射表驱动所有层（UI 选项、后端 match、测试），禁止用字符串子串 indexOf/contains 推断类型，禁止用 catch-all 分支吞掉新类型。修复 bug 时必须先定位类型判定逻辑本身，禁止只改文案、标签或文档就宣布修复。（把 Chat Completions 与 legacy Completions 混为一个任务类型：首次修复只改文案未改类型判定） `R-rust-g0a1c51`

## gateway, ui
- [ ] 写 popstate/URL 判断逻辑时必须比较完整 URL（含 query 和 hash），禁止只用 pathname 判定'是否同一页'；实现 history 管理时必须以 window.location / 原生 API 为事实来源，禁止用内部镜像状态独立判定浏览器导航行为。（URL 相等判断只比 path：查询串被判定为 'same page'，popstate 转换被静默跳过） `R-univ-gd9211f`
- [ ] 写反序列化外部 API 响应的 struct 时，必须列出目标实现/版本矩阵中所有可能出现的字段，必须给每个语义字段提供单一访问点内的非空回退链和空值测试；禁止把 #[serde(default)] 当作'字段一定存在'的依据，禁止在 UI/消费端各自散落地处理空字符串。（外部 API 返回的字段被假设总是有值，serde(default) 把缺失静默吞掉） `R-rust-gedf001`
- [ ] 写'发现/探测类'只读请求（preview、test、probe）时必须允许网络重试并在失败时降级到本地 fallback，禁止因瞬态错误硬失败；写 UI 字段时必须让 label 反映真实语义（metadata vs 运行时 cap），禁止用暗示会生效的名字命名仅作展示的值。（Load-models 失败路径先于空列表检查，且网络失败无降级，导致云模型发现假性失败） `R-rust-g8ebb06`
- [ ] 写'探测某服务属性（地区/出口/状态）'的代码时，必须直接请求该服务自身的端点；禁止借用任何第三方通用端点（如 cdn-cgi/trace）的结果去标注另一个域名，无法探测时必须显式返回 None/未知而不是猜测值。（用通用第三方端点（Cloudflare trace）代理查询目标服务的出口地区） `R-rust-g0593fc`
- [ ] 写 URL/字符串包装、转换、注入函数时必须保证幂等：先检测输入是否已是本函数的输出形态（守卫 + 原样返回），并对'从 UI 组件读回来的值再送回同一转换'的闭环路径写 round-trip 测试；禁止假设输入永远是原始形态。（URL 包装/转换函数必须幂等：同一 URL 两次进入不得二次包裹） `R-univ-g0df6cd`
- [ ] 写异步提交/导出/审批类操作时，必须在请求发出瞬间冻结其作用的可变输入（禁用相关控件、拦截变更消息），并在失败/取消路径显式解冻；禁止只设 busy/sending 标志就认为状态已受控，禁止遗漏任何重放、reload、重连等会重新下发状态的入口。（Freeze UI mutations immediately when a destructive/finishing action becomes pending, not only after it resolves） `R-univ-gd8afb5`
- [ ] 写提交/流水线逻辑时必须把所有会修改数据的钩子（beforeSubmit、beforeSave、格式化器等）放在校验和读取步骤之前显式编排，禁止把钩子调用埋在某个分支内部靠代码位置隐式决定顺序。（beforeSubmit 被放在校验之后执行，导致 formatOnBlur 修饰后的值从未参与提交校验） `R-univ-g70f563`
- [ ] 写多事实联动广播（如主题+外观、配置+版本）时，必须设置单一合并更新入口和『一致性满足才发布』的门，禁止每个字段各自到达即广播；所有新消费者必须通过派生的一致视图函数读取，禁止直接引用原始状态字段；挂起必须带 deadline 兜底，禁止无限等待对端响应。（相关状态对（appearance + background）被拆成两次独立广播，窗口期内新观察者读到不一致组合） `R-rust-gd08401`
- [ ] 写模板/渲染路径可调用的格式化助手时必须对任意字符串输入做到永不 panic（解析失败走降级显示），禁止用 expect/unwrap/unreachable；写面向用户的标识符缩略显示时必须用 Display 或专用格式化，禁止依赖 Debug 输出；写字符串截断时必须按字符（chars/graphemes）而非字节切。（模板调用的格式化助手不得 panic，且显示格式不要依赖 Debug） `R-rust-g67e0c0`
- [ ] 写与外部进程/合成器/网络交互的代码时必须拆成同步捕获资源和异步等待结果两段，在 async 上下文里禁止用 block_on 包裹 IPC 调用；签名里出现 cx/executor 参数仅为了 block_on 时，视为需要改造成 async fn 的信号。（不要在 async 上下文中用 block_on 阻塞 UI 执行器等待合成器往返） `R-electron-g3f6844`
- [ ] 写错误/状态 reason 码时，必须先检查同作用域内已有的上下文数据能否把'unknown/失败'细分为更具体的原因码；禁止把已可诊断的失败折叠进通用 unknown/兜底值。（用单一 unknown 状态掩盖了可诊断的失败原因） `R-univ-g2b0c44`
- [ ] 写 systemd oneshot/定时器/path 触发的脚本时，禁止在其中直接 fork（nohup/&) 任何需要活过脚本退出的进程；必须用 systemd-run 把它放入独立 unit。同理，禁止把 '脚本正常退出' 当作无副作用的路径来推理 cgroup 内子进程的存活性。（从短生命周期 oneshot 服务/脚本内直接 fork GUI 进程会被 cgroup 连坐杀掉） `R-univ-g472ed1`
- [ ] 写间接启动前台应用的代码（经 shell/委托进程/服务代启）时，必须在启动调用之前把调用方的前台权利显式转交（AllowSetForegroundWindow 类机制）；禁止假设最终创建窗口的进程能自行获得前台。（间接启动进程时丢失前台权利，窗口被系统前台锁压到后面） `R-rust-g1cb1fa`
- [ ] 写 cookie、单请求头、单行存储等有隐式上限且静默失败的载体时，必须先测量序列化后的总长度并对超限做优雅降级（丢弃可再生的部分、保留核心结果、记录警告）；禁止无预检地直接写入大 payload。（序列化到单个 cookie/存储槽前必须校验浏览器/协议隐式大小上限） `R-univ-g16b026`
- [ ] 写循环聚合错误/失败原因时必须收集进集合并全部上报（每条带上来源标识），禁止用单个变量在迭代中覆盖或只取集合首/末元素代表整体；当且仅当集合长度为 1 时才可引用原文，多条必须用汇总措辞明示'全部尝试过'。（批量失败汇报只引用最后/第一条原因，掩盖了"每一项都被尝试过"的事实） `R-univ-g440ff7`
- [ ] 写'失败后整页 reload/redirect 到同一 URL'的自愈逻辑时，必须先把'重载后会复现同一失败的所有入口路径'枚举出来并提炼成一个语义化谓词（如 isInfiniteReloadLoopSafe），禁止用单个调用点布尔（isClientSideNavigation 之类）就地负向排除；每新增一条会触发该失败路径的入口（prefetch、hydration、后台任务），必须回改该谓词。（用单个调用点上下文布尔（isClientSideNavigation）判断所有 reload-loop 场景，漏掉首次加载 hydration 的循环） `R-univ-gad912e`
- [ ] 写共享错误处理/守卫谓词时，必须先区分调用方意图（真实用户导航 vs 后台预取/探测）并让预取类路径显式早退，禁止把预取标志和其他导航标志用 `||` 混入同一个『允许重操作』的布尔判定；守卫函数必须用 assert 声明它不接受的输入。（预取（prefetch）路径复用了全量刷新的安全判定，把 hover 预取失败错误升级成了页面跳转） `R-univ-g01a8d6`
- [ ] 写错误处理时必须为不同失败原因（超限、格式错、超时等）建立可区分的错误变体或错误码；禁止把多个失败路径收敛到一个 catch-all 变体并配一条写死的笼统文案。（把'请求体超限'误报为通用表单错误，掩盖真实失败原因） `R-rust-gf10540`
- [ ] 写 strip_prefix 式前缀剥离时，若目标是按分隔符分段的结构（路径、路由、命名空间），必须校验剥离点落在段边界上；禁止把运行时才能检测的配置/注册冲突留给运行时——凡在宏、构建脚本或初始化期有同等校验能力的，必须在编译/启动期拒绝。（字符串前缀剥离必须校验段边界；重复路由冲突应尽量在编译期拦截） `R-rust-gc99979`
- [ ] 写跨层状态传递时必须把业务状态作为显式字段（如 paused: bool）传递，禁止从 Option/可空字段的 is_some()/非空来反推状态语义。凡是'多个原因都会导致同一可观测结果'的场景，必须引入独立状态位。（用'字段缺失'推断状态而不是显式传递状态位） `R-rust-g2c9329`

## i18n
- [ ] 重命名或移动任何被文档/配置引用的路径时，必须先全仓搜索旧路径的所有引用点（包括翻译镜像、示例命令），逐一更新后再提交；禁止只改源目录就认为 rename 完成。（源目录重命名后未机械同步多语言镜像里的路径引用） `R-univ-g30bdb7`
- [ ] 写涉及 Unicode 文本处理的分类函数时，必须按语言的实际排版行为（是否空格分词）划分类别，禁止把 Hangul 与中文/日文归入同一个『无空格』判定；命名要反映行为（如 isUnspacedCJK），禁止用 CJK 这类宽泛名称掩盖语义差异。（把韩文 (Hangul) 误归入 CJK 无空格字符集导致合并文本丢失空格） `R-univ-g903eed`
- [ ] 写依赖外部 API 对象名/键的查找逻辑时，必须优先用语言无关的稳定标识符（identifier/id/key），显示名只作为兜底；禁止在查找失败时静默返回 None/空值，必须抛错或显式降级。（按可翻译的显示名查找 API 对象，缺失稳定标识符回退） `R-univ-g763cd7`
- [ ] 写基于字符串匹配的外部输入分类（MIME/扩展名/协议头）时，必须先列出该类型在现实中的历史别名全集再做匹配，禁止只枚举规范名。凡是'枚举清单决定行为'的代码，要自问：不匹配时走什么路径？该路径是否静默无害？（枚举匹配未覆盖同一类型的旧别名（application/x-javascript 被漏掉）） `R-univ-g022d67`
- [ ] 写解析器/解码器时，凡是输入带有能改变语义的显式标记（wrapper、前缀、声明头），必须在剥离前先检测它并据此路由到对应的解释器，禁止把显式标记的输入与裸输入合并到同一条启发式路径。（带语义包装器的输入被当作无包装字节流解码，丢失了包装器携带的编码语义） `R-rust-g881bcb`
- [ ] 写 char 到固定字母表索引的换算时，必须用与换算假设一致的过滤谓词（is_ascii_alphabetic），禁止用 is_alphabetic/is_letter 等宽 Unicode 判定后做 `as u8` 窄化；凡处理用户文本的解码/解析代码，必须有一条非 ASCII 输入（带变音字母/CJK）的端到端回归测试。（Unicode 字母分类后按 ASCII 索引表：is_alphabetic 放行的字符经 as u8 截断导致越界/下溢） `R-rust-g308f73`
- [ ] 在含多语言/多副本镜像树的仓库里做目录重命名时，必须先按资源标识符（如 frontmatter name）枚举所有 locale 树中的实例并逐一同步，禁止只对主树路径做 grep-and-replace。（重命名共享资源目录时遗漏各语言镜像树，导致翻译副本仍指向已删除的旧路径） `R-univ-gc4c594`
- [ ] 写解析器/游标类代码时必须全链路只使用一种位置单位（Rust/TS 字符串一律字节偏移或一律 char 偏移，取其一），禁止在 char 计数与 byte 索引之间隐式混用或直接相加；对 str 按数字切片时禁止使用非 byte_offset 的来源。（Rust 解析器混用字符偏移与字节偏移，非 ASCII 文本后切片踩进 UTF-8 边界 panic） `R-rust-g0ecd4c`
- [ ] 在 Rust 中写手写解析器/游标推进时，必须全程只用 UTF-8 字节偏移做索引、切片和 find，禁止把字符计数（chars().count()、char_count）与字符串索引混用；字符偏移只允许出现在对外报告的位置信息里，并集中在一处转换。（Rust 手写解析器中字符偏移与 UTF-8 字节偏移混用导致 Unicode 后解析错乱） `R-rust-gb1199e`
- [ ] 写编码/格式归一化的 fast-path 白名单时，必须逐一证明白名单内的值无需处理即与目标格式兼容（字节级或语义级），禁止仅凭「该值常见/是默认值」就跳过处理。（把 windows-1252 当作可跳过编码的 HTTP 默认值，导致非 UTF-8 响应未被转码） `R-univ-gbfdc78`
- [ ] 写 i18n 翻译字符串时，必须在每个占位符（如 __name__、{count}）与非占位符文字之间保留空格或明确分隔，禁止让占位符与相邻单词直接粘连；校验时禁止只检查 key 是否存在而不检查占位符上下文。（翻译字符串中占位符前后缺空格导致句子粘连） `R-univ-g211557`
- [ ] 写 i18n 字符串时必须保持与源语言（en_US）完全相同的 {placeholder} 集合，且禁止把 __desc__、注释或 key 名当译文内容粘贴；新增消息 key 时必须同步补一个占位符一致性守卫测试。（i18n 翻译粘贴了 __desc__ 且丢失占位符，各 locale 占位符集合无守卫校验） `R-univ-ga022ef`
- [ ] 写 i18n 翻译文案时必须逐语言应用该语言的标点与排版规则（如法语 :!? 前加 U+00A0），禁止直接复用源语言（英语）的标点风格。（法语文案缺失冒号前不换行空格（espacement fine insécable）） `R-univ-gcd229d`
- [ ] 写 i18n/多语言资源时必须保证每个 locale 的键集合与基准语言（如 en_US）严格一致，并把'键集合平行性'做成守卫测试；禁止在对象字面量中手工追加 locale 条目而不跑 locale 完整性检查。（新增语言时只补部分键，翻译对象留下键集合不一致） `R-univ-g2d606b`
- [ ] 写本地化/翻译管道时，必须对不同数据来源分别确认其是否真的带目标语言内容，禁止假设'已有 locale 查询就等于已本地化'；对 fallback 返回原文的路径必须加语言/文字探测守卫，禁止静默吞掉语言不一致。（本地化函数对非双语内容源静默回退英文） `R-univ-g6e5240`
- [ ] 写语言/区域代码时必须使用 BCP 47 / ISO 639-1 标准码（ja、zh、en），禁止用国家域名或国旗缩写（jp、cn）代替；同一组语言码禁止在多处硬编码，必须收敛为单一常量清单。（语言代码必须用 ISO 639-1 标准码，日语是 ja 不是 jp） `R-univ-gfd82b8`
- [ ] 写 i18n 翻译文件时必须保证每个键的值已翻译为目标语言，禁止把英文原文原样复制为值来『补齐』键；若某串确实与英文相同（产品名等），必须加入显式白名单而不是静默保留。（翻译文件整段留英文占位：字符串级验证通过但界面仍是未翻译状态） `R-univ-g08aee4`
- [ ] 写翻译/i18n 自动化脚本时，失败回退必须『保留原值并显式上报』，禁止把源语言（英文）字符串写进任何非源语言文件当占位；对接多个 locale 约定不同的外部服务时，必须为每个服务维护独立的 locale 映射，禁止复用同一个语言代码。（i18n 翻译脚本失败时用英文回退覆盖已有译文，且外部翻译服务的 locale 代码映射与 API 不匹配） `R-univ-gf8b8c6`
- [ ] 写文本转换/清洗中间层时，必须在传递结果给外部 API 或下一层前做字符白名单过滤；禁止假设输入是纯净的、禁止把本层无法解释的字符盲目透传。（文本规范化函数只拼接不清洗，导致标点/符号泄漏到下游 API） `R-univ-g8e7578`
- [ ] 写编码/单位转换（字节↔宽字符、UTF-8↔UTF-16）时，必须为源长度和目标长度使用独立命名的变量，禁止把查询目标长度的返回值写回源长度变量再复用。（窄字符长度变量被复用承载宽字符长度导致缓冲区截断/转换错乱） `R-cpp-gf4850d`
- [ ] 写多语言翻译时必须只修改英语源文件，非英语文件必须通过翻译生成命令产出；禁止把生成产物（翻译文件、lock 文件、生成代码）当源文件直接手改。（直接手改非英语翻译文件，绕过生成式翻译工作流） `R-univ-g697f7c`
- [ ] 写 l10n 翻译时必须同 commit 更新 .js 与 .json 两份文件，并保证译文占位符（{x}、%s、%1$s）与源串完全一致；禁止只改单侧文件或在译文中增删占位符。（l10n 翻译必须 .js 与 .json 双文件同步，占位符与结构不可漂移） `R-univ-g7615d6`
- [ ] 写消费上游/共享传入字段的代码时，必须先确认每个调用方填充该字段的真实语义并显式区分（按协议、标记字段或类型守卫），禁止只做真值检查就假定语义一致；为同一接口接入新数据来源时，必须审计所有现有消费方对该字段形状的隐含假设。（同一字段被多个调用方复用时未区分语义（file.url 既可能是 Astro.url 也可能是 file:// 路径）） `R-univ-g052ab3`
- [ ] 写翻译文件时必须先在代码库中搜索同一英文原文和同一术语的既有译法并逐字复用，禁止对已存在译文的句子凭空重新直译或引入术语变体。（补齐 i18n 翻译时凭空直译，不复用代码库中已有的译法） `R-univ-gfbcebf`
- [ ] 写 i18n 翻译字符串时必须遵守目标语言正字法（如德语名词首字母大写），禁止只做逐词直译而不核对语言规范；新增语言包时必须安排母语者或语言校对工具复核。（德语翻译中名词大小写错误（datei → Datei）） `R-univ-g10231c`

## i18n, im-channel
- [ ] 写面向非 HTML 介质（邮件主题、text/plain、终端、日志）的模板时，必须显式禁用 HTML 转义（如 Mustache 三花括号）并用含 &、<、' 的样本断言原始字符原样输出；禁止把 HTML 模板的默认转义写法照搬到纯文本模板而不检查。（模板引擎默认 HTML 转义被误用于纯文本输出（邮件主题/正文）） `R-univ-gb11e62`
- [ ] 写从现有模板/文案复制派生的新变体时，必须搜索全部含旧事件语义的关键词并逐处替换，禁止只改文件名或部分段落；修正文案后必须同步重新生成对应的快照/期望文件。（复制模板时正文沿用旧模板文案，事件语义变了文案没跟着改） `R-univ-g4e1de1`
- [ ] 写 LLM 批处理协议时必须让分隔标记独占语法位置（独占一行或独立包裹），禁止让标记与内容同行共享行首位置；解析器必须按回复首行探测其形态并兼容模型偏离 prompt 的写法。（LLM 批次分隔符与内容文本同构，会被模型输出吞掉或误解析） `R-univ-g31afae`

## i18n, im-channel, security, ui
- [ ] 写任何拼接进 JSON/HTML/SQL/Shell 的字符串时，必须在唯一的序列化/转义函数里对原始值转义，禁止手工拼模板或在赋值时预先转义。用正则从 JSON 提取带引号的字符串字段时，禁止写 `[^"\\]*`，必须用 `([^"\\]|\\.)*` 这类跳过转义序列的模式；该字段若参与安全决策，禁止以'截断是已知限制'为由接受不完整解析。（Untrusted strings must be escaped at the point of JSON serialization, not trusted or pre-escaped, and JSON fields parsed） `R-rust-g238e3c`

## i18n, performance
- [ ] 写请求级/事件级钩子中的初始化代码时，必须先确认目标对象是共享的（进程级、单例、缓存）还是每次新建的：对共享对象执行 use()/register()/subscribe()/addPlugin() 等非幂等副作用调用，必须用 WeakSet/标志位做幂等守卫或移到一次性初始化点；禁止在每次调用都会执行的路径上对共享可变对象做追加式副作用而不设防。（在共享长生命周期的对象上重复执行有副作用的初始化/注册调用） `R-univ-g3dc30d`

## i18n, plugin-system
- [ ] 写 DSL/模板预处理时，若 sigil 字符在目标语言中还有字面用法，必须逐字符按语法上下文条件替换，禁止对整串做 replace(sigil, other)。实现某个特性时先检查已有 builtin/成熟路径是怎么处理同一问题的，保持实现对齐而不是重写简化版。（用全局 replace 转换 sigil 字符，破坏了该字符的字面用法） `R-rust-g55b544`
- [ ] 写跨语言/跨层 DTO 转换时必须逐字段透传源对象的全部字段并封装成单一转换函数，禁止在任何调用点用字面量空值（()、[]、None、""）占位来满足构造器。（FFI 边界桥接时静默丢弃/置空字段而不是完整透传） `R-univ-g2d96af`
- [ ] 写 feature detection/shouldPolyfill 类能力检测时，必须只探测规范强制的行为，禁止把自身 polyfill 的实现策略（别名保留、输出格式细节）编入探针期望值；每条探测项写之前先问'规范是否要求所有合规实现都如此'。（能力检测探针不应把实现细节（别名保持）当作必备能力） `R-univ-gff0f11`

## i18n, plugin-system, security, testing
- [ ] 写需要分发到多目录的脚本时必须建立单一来源并自动分发，禁止手工复制多份再逐个修改；改这类文件时必须让哈希/内容校验进 CI。（工具脚本必须跨多份副本同步修改（含 i18n 与 agent 目录镜像），否则静默漂移） `R-univ-g3f1f90`

## i18n, plugin-system, storage
- [ ] 写跨格式数据转换时，必须为每个语义不同的数值字段定义显式的量纲换算函数（含范围夹取与非有限值防御），禁止把同名但量纲不同的字段直接赋值或透传；且必须用字段值域边界的真实数据（如最大值、负数）做测试，禁止只用小样本默认值。（跨格式转换时把语义不同的数值字段（次数词频 vs 对数权重）直接透传） `R-univ-g185195`

## i18n, plugin-system, storage, ui
- [ ] 在错误产生的最深处（能访问所有上下文的地方）计算并携带语义原因码，禁止让错误只剩一个通用码再由 UI 用正则/字符串切割反推语义；跨进程/IPC 的错误协议必须用结构化字段（枚举 reason + path）传递，字符串匹配只允许做兜底；用路径判冲突时必须先做分隔符和词法别名归一化，禁止用名称代替路径、禁止 split('/') 处理可能来自 Windows 的路径。（路径冲突错误丢失语义分类：通用 TARGET_EXISTS 掩盖了'已托管'与'未登记内容'两种需要不同恢复动作的状态） `R-react-g1d88c5`

## i18n, plugin-system, testing
- [ ] 写路由/分发表时必须把最具体的规则放在宽泛兜底规则之前，且每新增一个目标条目必须同步新增对应路由行与 eval case；禁止在文档散文里硬编码从生成文件可推导的计数、日期等快照元数据。（路由表与目录清单硬编码快照信息，新增专项 skill 后路由规则未同步） `R-univ-g510860`

## i18n, release
- [ ] 写文档、README、工具 description 中的示例时，禁止硬编码会随上游演进的版本号、模型名、下载 URL；必须引用单一来源常量或加 CI 对账守卫，且修改这类事实时必须全库搜索所有副本（含 i18n 翻译文件）同步更新。（文档示例硬编码外部依赖版本号，随上游演进静默过期） `R-univ-gb30d73`
- [ ] 写完任何代码必须先跑项目的 formatter 和 lint 再提交，禁止手写格式后直接 commit；新增/修改 i18n key 时必须同步补齐所有 locale 文件，或确保 CI 有 locale parity 守卫测试。（手写字符串绕过 prettier 与 i18n 校验，提交时靠工具自动修复补漏） `R-univ-ge54906`
- [ ] 写 i18n 资源时必须把源语言文件当作 schema，任何 locale 的 key 树必须与其完全一致，且在构建/CI 中加入自动校验；禁止只更新部分语言文件或依赖运行时 fallback 掩盖 missing key。（i18n locale files drifted from source language: missing keys, stale keys, untranslated English strings） `R-univ-gab39c7`

## i18n, security
- [ ] 写含精确术语（C0/C1、编码范围、字符类）的 docstring 时，必须逐条对照实现的字符集合；禁止让测试照抄现有实现行为来验证文档描述，测试断言必须可追溯到文档承诺。（Docstring 声称 Unicode C1 控制字符，实际只处理 C0+DEL） `R-univ-gaca27a`
- [ ] 修改错误抛出/分支逻辑时必须 grep 资源文件中相关的错误字符串并同步更新；禁止让用户可见文案描述代码已不再可能出现的场景。（资源字符串描述与实际错误路径不符：文案残留旧行为的假设） `R-univ-gb24918`
- [ ] 写面向用户的说明文案时，必须让其中的数字范围、字段清单与实现使用同一常量来源，禁止在文案中硬编码可能与代码漂移的具体值（端口范围、广播字段、频率）。删除功能时必须同一提交清理其全部 i18n key，并 CI 校验无未使用 key。（i18n 文案描述的行为与实际实现不符，仅改字符串无法被测试捕获） `R-univ-gf2012d`

## i18n, security, ui
- [ ] 写 Tauri「隐藏到渲染后再显示」的窗口时，必须同时改三处：窗口 builder 的 visible(false)+兜底 show、前端 reveal 调用、capability JSON 的 allow-show/allow-set-focus 权限，并用守卫测试断言权限列表与前端调用一致；禁止在 build()/mount 后立即 show/set_focus（会闪空白帧），禁止只依赖前端事件通知隐藏中的窗口（要按状态分流或重载 URL），禁止把全部语言包同步 impo…（详见 manifest.json）（Tauri 隐藏窗口必须具备前端显示 + 后端兜底 + 权限三元组） `R-rust-gb6546b`

## i18n, storage
- [ ] 写按字节截断/分块 UTF-8 文本的代码时，必须保证每个切片单独 decode() 成功（或用增量解码器拼接），禁止把找不到分隔符的回退切分点直接设为字节上限。（按字节长度切分 UTF-8 文本时在字节上限处硬切，切断多字节字符） `R-univ-gb2583c`
- [ ] 写数据导出/序列化代码时，必须先确认目标格式每个字段的规范语义（查规范或同类工具的输出样例），禁止根据内部字段名猜测语义并直接映射；同一仓库中存在处理相同格式的兄弟实现时，必须先对齐其行为。（导出格式字段语义凭猜测对齐：把候选排位当词频，静默生成错误数据） `R-univ-g191dba`
- [ ] 写 Rust 字符串切片时必须用 str::get（返回 Option）处理运行时计算出的字节偏移，禁止对 str 使用 `[n..]`/`[..n]` 直接索引，除非偏移是编译期已知的 0 或 len，或已经 is_char_boundary 校验过。（按字节长度回退切分字符串时未校验 UTF-8 字符边界） `R-rust-g06544e`
- [ ] 写字符集/编码映射表时必须为每个已知区域变体建立独立表并显式传入变体参数，禁止用一个'默认'表覆盖所有语种；encode 与 decode 表必须由同一数据源生成或用全码位 roundtrip 测试锁死，禁止手工各写一份。（手写编码表遗漏区域变体：用单一 Western 字符表硬编码所有语种的 Game Boy 字符编码） `R-rust-g9681c3`
- [ ] 写解码/转换外部数据（字体、二进制流、用户输入）的代码时，必须先查阅目标 API 对非法输入是否抛异常并做范围校验；禁止假设来自文件格式字段的数据总是合法码点。（把任意码点直接喂给会抛异常的 char.ConvertFromUtf32，遇孤立代理区值即崩溃） `R-univ-ga049ee`
- [ ] 写实体数据或记录时，必须把唯一标识字段（id/name/key）保持为单一规范形式，变体拼写、缩写、可选成分放入专门的 alternates/notes 字段；禁止用 trim/正则白名单以外的方式放过标识字段中的空白和分隔符。（数据条目的主键字段里混入了变体拼写、可选成分和格式噪声） `R-univ-gb9110b`
- [ ] 写 MultiByteToWideChar/WideCharToMultiByte 两步转换时，必须为源长度和目标缓冲使用独立命名的变量（按单位命名如 srclen/wlen），禁止把查询调用的返回值复用为源长度参数。凡是'先查询所需长度再分配再转换'的 API，都要检查查询返回值的单位与每个下游参数期望的单位是否一致。（MultiByteToWideChar 两段式转换复用第一次返回值当源长度导致截断） `R-cpp-g0bd12d`

## i18n, storage, testing
- [ ] 写字典/映射表查表结果时，必须显式标注 `T | undefined` 并用 undefined（或 Optional/Option）判断 miss，禁止假设哨兵值（如 -1）且禁止把可能 undefined 的值直接传给数值写入 API；手工维护的字符映射表必须配有覆盖目标字符集的编解码往返守卫测试。（字符映射表缺项 + 哨兵值类型混淆导致非法字符静默写入存档） `R-univ-g52ec10`

## i18n, storage, ui
- [ ] 写分面/聚合统计与对应过滤条件时，必须让两者引用同一个 key 归一化表达式（同一函数或同一 SQL 片段），禁止在 GROUP BY 和 WHERE（或前后端各自）复制归一化逻辑；任何别名/规范化表必须镜像到所有消费语言并有用例锁定。（分面统计与过滤条件各自归一化，别名拼写导致 chip 计数与选中集合不一致） `R-react-g4a30c7`

## i18n, testing
- [ ] 写 e2e/UI 测试时必须通过项目已有的 locale/i18n helper 或 data-testid 定位与断言文本，禁止硬编码任何自然语言字面量。写会修改持久化状态（配置、数据库、profile）的测试时必须用隔离的临时 profile 并把清理放进 try/finally，禁止依赖测试结束后的隐式还原。（E2E 测试硬编码英文 UI 字符串，且测试间共享应用数据库导致语言设置互相污染） `R-univ-g75965f`
- [ ] 写 LLM 审阅/评审类 agent 时，必须让审阅者先基于权威来源独立产出一份对照 reading，再进入比较阶段；禁止允许 findings 只引用单边或引用非权威材料作为证据——用结构化校验强制每条 issue 配对引用权威来源，否则拒绝接受。（LLM 审阅者只看待审文本自身，缺少独立来源对照，产出无证据的误报） `R-univ-g95679f`
- [ ] 写快照/基线类测试时必须把基线文件当作只读工具产物，禁止通过手改基线、换测试输入或改写失败原因来'让测试通过'；提交自称 bug fix 但 diff 全在 fixtures 时必须重新定位到实现代码。（用修改 accepted 基线/用例数据的方式'修复'引擎行为 bug，而非修引擎或修推理） `R-univ-g96461a`
- [ ] 写测试修复时必须先判断失败是实现 bug 还是预期错误，只有能引用明确规范依据时才允许改断言；禁止为了让 CI 变绿而把断言改成与已知正确行为相悖的值。（修复宽度计算时把测试断言改成错误值来"让测试通过"） `R-univ-gdf5436`
- [ ] 写动态 new RegExp 时必须对所有外部输入先做元字符转义，禁止把注释里的期望正则当作唯一依据做『看哪不一样改哪』的局部修补；修 regex 必须整条逐 token 对照期望形态或用守卫测试验证。（手拼正则字符串时未转义用户输入与字符类写错，且修一半漏掉替换分支） `R-univ-gb34b1a`
- [ ] 写 prompt（或任何由外部模型/人工评估质量的资产）时必须为它建立内容摘要守卫：改一个字就使旧评测失效并在 CI 报错。禁止只做一次性手动验证而不在 CI 里检测『验证对象已变更』。（改 prompt 后不重跑评测，效果回归没人发现） `R-univ-g91a82e`

## i18n, ui
- [ ] 写 location.href / window.open 等导航赋值时，站内跳转必须以 '/' 开头或显式用 URL 构造绝对路径；禁止在同一三元/分支中混合相对与绝对路径字符串。（location.href 相对路径重定向缺少前导斜杠，导致基于当前 URL 解析到错误路径） `R-univ-g9d2d43`
- [ ] 写'逐 chunk/token 流式处理并即时决策'的代码时，必须先确认决策所需的信息是否超出单个 chunk 的范围；若超出，必须改成两遍式（先在完整输入上全局计算，再消费），禁止把状态查找局限在迭代局部。（换行断点按 chunk 局部计算，跨 ANSI 高亮 chunk 的空白丢失导致词中断行） `R-rust-gab170d`
- [ ] 写 i18n 环境下的表头、标签、按钮等短文本容器样式时，必须显式声明 white-space（通常 nowrap + overflow 处理）；禁止假设文案长度与英文一致。（表格表头未设置 white-space: nowrap，i18n 长词在部分语言下换行） `R-univ-gcb4c7b`
- [ ] 解析带单位的数量时禁止 parseInt/整数正则捕获，必须用 Number.parseFloat 并为小数补回归测试；处理时间值时必须在命名或类型上编码单位（如 delayMs），凡跨单位边界必须显式换算函数，禁止依赖默认约定。（数量-单位分离时不得截断小数，时间单位换算必须显式） `R-univ-gbbfc52`
- [ ] 写面向用户的英文文案时必须使用母语者的惯用表达，禁止把非英语句式逐字直译（如 whether to restart）塞进 UI 字符串；用户可见文案应集中到 i18n 文件便于审校。（非母语直译文案写入用户确认对话框） `R-univ-gd5cb42`
- [ ] 写模板/UI 中任何用户可见字符串时，必须用项目既有的 i18n 机制包裹（先查看同文件相邻写法）；禁止直接硬编码自然语言文案，即使该文件当前只有一处。（模板中新增按钮文案硬编码英文，未走 i18n 翻译标签） `R-univ-g60f559`
- [ ] 写/改任何非默认语言的 locale 文件时，必须检查文件内所有 value 是否仍与默认语言原文相同，禁止只翻译手头涉及的部分而留下英文值。（非英语 locale 文件中混入英文原文字符串） `R-univ-g189a95`
- [ ] 写第三方组件的主题覆盖 CSS 时，必须用显式 opt-in class 精确限定作用域，禁止用 [class*=子串] 或宽泛祖先选择器批量命中；覆盖版本相关 CSS 变量时必须同时声明所有版本/主题的变量名，不能只留一个。（CSS 主题选择器用宽松祖先匹配 .dbc [class*=ag-theme-]，样式泄漏到不相关主题组件） `R-univ-gb4e450`
- [ ] 写基于分类（script、标签、类型）的回退/分发逻辑时，必须为'分类为空/Unknown'的分支显式设计行为，禁止把 None/None 分支当作'走默认即可'处理；凡依赖外部资源（字体、编码表）的映射，必须为边界字符集写守卫测试。（Script-less characters (CJK punctuation, fullwidth forms) missed by script-based font fallback） `R-rust-g6d44e8`
- [ ] 写面向用户的领域状态措辞时，必须收敛到单一的词汇表函数/常量并全局复用，禁止在每个渲染点手写独立字符串字面量；测试断言 UI 文案时改为引用同一常量，禁止拷贝粘贴字符串。（同一状态在不同界面出现不一致的用户可见措辞（"Allow" vs "Allowed"、订阅选项文案）） `R-univ-gb66a03`
- [ ] 写涉及左右方向的 CSS 时必须使用逻辑属性（margin-inline-start/end、padding-inline、inset-inline、inset-inline-start/end），禁止使用 margin-left/right、left/right 定位等物理属性；对称的四边 inset 必须用 inset: 0 简写。（CSS 方向属性用物理值（left/right/margin-left）而非逻辑值，RTL 布局镜像失败） `R-univ-g7cce6e`
- [ ] 写涉及位移/滑块/指示器动画的 CSS 时，必须考虑 dir='rtl' 镜像：要么显式写 [dir='rtl'] 分支，要么用逻辑属性/方向无关实现；禁止只用物理方向（translateX 正值、left/right、margin-left）表达有方向含义的运动。（CSS 用 translateX 正偏移做开关滑块动画，RTL 语言下方向不翻转导致显示错位） `R-univ-ge1b460`
- [ ] 设计面向用户展示的错误类型时，必须在类型或构造函数层面区分"系统/引擎原文"和"应用内部诊断文案"，禁止让内部诊断字符串流入用户可见的字段；写错误消息前必须先问"这句话是给谁看的"。（错误 detail 字段混入应用自己的英文文案，用户提示里出现开发者视角的内向叙述） `R-rust-g057e43`
- [ ] 写任何程序化创建/模板输出 iframe 的代码时，必须在同一处设置本地化的 title（或 aria-label）；禁止只添加功能属性而无 accessible name。（iframe 缺少可访问名称：动态创建的 iframe 必须带本地化 title） `R-univ-g767d64`
- [ ] 写相对时间显示时必须优先复用库/共享组件（TimeAgo、Intl.RelativeTimeFormat 等），禁止手写只枚举分钟/小时粒度的 formatter；若必须手写，最后的分支必须是开放区间兜底并用伪造时钟测长间隔。（手写相对时间格式化只覆盖小时以下粒度，长间隔显示荒谬数值） `R-univ-g83aa47`
- [ ] 写被多种模式复用的 UI 表单时，必须把所有随模式变化的文案/标签集中到单一派生函数，禁止在渲染代码里内联硬编码的 t!/i18n key。（模式相关的表单标签未随连接模式切换，用户名/密码标签硬编码） `R-rust-gc4eb14`
- [ ] 写面向公众的 UI 文案时必须对地名、国别、民族、地图类标签做中性化处理（如 Country/Region、Region），禁止把此类文案硬编码在组件内联模板里。（界面文案含政治/地域敏感表述（Country）未在文案评审中拦截） `R-univ-g040ee7`
- [ ] 写翻译/映射/查表回退函数时，miss 分支必须 return 原始输入而不是查表结果；禁止在 undefined/null 分支返回该变量本身。（i18n fallback 函数在查表失败时返回 undefined 而非原始文本） `R-univ-gc1007c`
- [ ] 写 i18n/字典查找的 fallback 分支时，必须返回函数入参的原始值（透传），禁止返回刚被判定为 undefined/null 的查找结果。（i18n 回退分支应返回原文而非未定义值） `R-univ-g2470d8`
- [ ] 写静态资源引用（script/css/图片）时必须让版本号由构建或服务端按内容 hash 自动生成；禁止手工在 HTML 里写死 ?v=N 这种每次更新都要人肉递增的缓存破除。（静态资源 URL 无缓存版本号，文件更新后浏览器继续用旧缓存） `R-rust-g48128c`
- [ ] 写需要被逐字符匹配或输入的数据/文本字段时，必须使用 ASCII（或明确声明字符集）的可输入字符，禁止为排版美观引入 ⋯、…、弯引号、全角标点等 Unicode 变体；美化字符只允许出现在纯显示字段。（练习数据中的占位符必须使用可输入字符（… 用 ... 而非 U+22F ⋯）） `R-univ-g0d2cc1`
- [ ] 写查表/查找类函数时，范围外或未知输入的返回值必须有明确语义依据并配边界测试；禁止用 0/None/'' 这类在领域内有特殊含义的值当'安全默认'，也禁止为边界分支省略测试。（范围外码点兜底返回 0 宽度：查表函数把'超出表范围'误当作'零宽字符'） `R-univ-g790d6e`
- [ ] 写面向用户的复数文案时必须通过显式映射表或成熟的 i18n/复数化函数生成，禁止用 `${x}s` 字符串拼接；内部枚举/标识符禁止直接当作展示文本复用。（字符串拼接生成用户可见英文时禁止硬编码 +s 复数） `R-univ-gda606d`
- [ ] 写手工拼接标记语言（Markdown/HTML/正则替换模板）的字符串时，必须用小的组合函数按嵌套语义构造输出，并为最终输出写快照断言；禁止只交换字符顺序做'看起来对'的修复且不做渲染验证就提交。（手拼 Markdown/标记语言字符串时仅凭肉眼对齐引号顺序，无渲染快照验证导致修复后又改错） `R-univ-g95902f`
- [ ] 写含多列数据的 HTML 表格模板时必须外包 overflow 滚动容器并加 role="region" 与 tabindex="0"，把区域级 aria 属性挂在容器而非 table 上；禁止用 position:sticky 表头来掩盖宽表溢出问题。（宽表格缺少可横向滚动的包裹层与可访问的 region 标注，导致响应式溢出） `R-univ-g54d93d`
- [ ] 写 CSS 尺寸约束时必须先问"这是下限、上限还是精确值"，下限用 min-width/min-height、上限用 max-*，禁止在内容长度不可预测（i18n、用户输入、动态文案）的元素上用固定 width/height。（用固定 width 而非 min-width 强制按钮等宽，内容变宽时破坏对称 padding） `R-univ-g9ea19a`
- [ ] 写用户可见的字符串字面量时必须假定它会被 i18n 提取并直接展示，提交前须过拼写检查；禁止只依赖编译/测试通过就认为文案正确。（用户可见文案拼写错误（Trach→Trash）未被任何工具捕获） `R-univ-g515dff`

## im-channel
- [ ] 写 mDNS/服务发现 browse 时，browse 参数必须是纯服务类型，实例标识必须在 resolved 回调里用前缀/全名精确匹配，禁止用 ends_with(服务类型) 这类与搜索范围等粒度的谓词；必须处理流终止事件（如 SearchStopped），并在同一进程/调用链中共享 discovery daemon，禁止每次查找都 new + shutdown。（mdns browse 匹配谓词错误且泄漏 ServiceDaemon、忽略 SearchStopped 导致扫描挂死） `R-rust-g01cdcc`
- [ ] 写跨会话/跨 run 的交接 prompt 时，必须把该 agent 持久化的行动记录（tool calls、发出的消息）一并注入并声明"这是你自己的记录"；禁止只拼消息文本并用"可能在别的会话里、这里看不到"之类暗示记录缺失的措辞。（跨会话交接摘要只拼消息文本，丢掉了结构化的行动记录） `R-univ-g7dc424`
- [ ] 写 SMTP/邮件发送代码时必须显式设置 Message-ID（每次发送唯一、域名取自已解析的 From），并对 message.formatted() 的线格式头写守卫测试；禁止只断言'构建成功/返回 Ok'就认为邮件功能正确。（自建 SMTP 邮件缺 Message-ID 头导致被 Gmail 等收件方静默拒收） `R-rust-g8e8e14`
- [ ] 写框架/管道代码向已有对象写入派生字段时，必须先展开原对象再覆盖（{ ...orig, ...derived }），禁止用全新对象字面量整体赋值替换；凡是'补充字段'的语义一律用合并，只有显式文档化的'重置'语义才允许替换。（对象字面量整体赋值覆盖调用方合并好的配置，应用浅合并保留已有键） `R-univ-g6557d2`
- [ ] 实现协议编解码器时，写'复制字面字节'的代码前必须先核对 RFC 中该段字面字节有哪些必须丢弃/规范化的规则（如行尾传输空白），禁止把输入的原始字节无条件 extend 进输出；凡 RFC 明确'应该丢弃'的内容，必须有专门测试证明它真的被丢掉、且同字节的编码形式被保留。（Quoted-Printable 解码器把行尾传输空白当作数据保留） `R-rust-gcb998e`
- [ ] 写 Markdown 链接时，链接文本必须是简短字面量，禁止把含嵌套标记（代码块、删除线、emoji）的富文本整段作为链接文本；涉及 IM 消息渲染时必须考虑多客户端（桌面/移动）解析差异，不能只按桌面端验证。（Markdown 全行链接包裹在移动端客户端不渲染，需用内联链接文本） `R-univ-g04a6f8`
- [ ] 写事件订阅/发布时必须将事件名定义为共享常量或类型约束，禁止在 on() 与 emit() 两处各写裸字符串；写对象字面量时禁止出现重复键。（事件名拼写错误导致注册回调永不触发（'ice_state_chjange' vs 'ice_state_change'）） `R-univ-gda4ca7`
- [ ] 生成交给外部解释器（远程 shell、SQL、模板引擎）执行的命令字符串时，必须使用所有目标解释器都支持的最保守语法（用 \n 转义而非字面换行），禁止把'本地 bash 能跑'当作跨环境正确的证据；必须为最挑剔的目标解释器写守卫测试。（生成给远程 shell 执行的命令字符串时，在引号内嵌入字面换行符，破坏非 POSIX-bash 语法） `R-rust-g69a3bf`
- [ ] 把 Rust String/&str 写入 C 固定缓冲区时必须先经 CString::new 并显式检查目标容量上限，禁止直接 as_bytes 拷贝且假设调用方会处理终止符。（构造 AF_UNIX sockaddr 时字符串未做 NUL 终止/越界处理） `R-rust-g30ee57`
- [ ] 写状态变更方法时必须只做单一职责的变更，禁止在多个调用入口内联复制生命周期收尾副作用；副作用必须集中到唯一的状态迁移处理点。（在同一状态的多个变更入口重复放置生命周期/收尾逻辑） `R-univ-g87b9ba`
- [ ] 写 async 代码时必须对返回 Future 的 IO 方法（flush/write/shutdown/send 等）链上 `.await`；禁止用 `let _ = ...flush()` 这类形式丢弃 Future 并当作调用成功。（Async flush() 少写 .await，返回的 Future 被直接丢弃，刷盘从未真正执行） `R-rust-g764dc7`
- [ ] 写涉及远端系统（服务器/云/其他设备）存在性判断的逻辑时，禁止用本地状态推断远端'不存在'；必须把远端响应分成'确认存在/确认不存在/暂时失败'三态，暂时失败必须保留待重试而不是当作不存在跳过。（布尔谓词把'本地草稿'当成'服务器上没有副本'，靠本地状态推断远端存在性） `R-rust-g4633cd`
- [ ] 写 interop/FFI 读取缓冲区时，必须用对象自带的有效长度（Length/size 字段）切数据，禁止把 GetBuffer/Capacity 返回的容量当数据长度用；当安全 API 已提供等价拷贝方式时，禁止为『零拷贝』绕到底层 raw pointer。（WinRT IBuffer 按容量而非 Length 读取导致读到垃圾/越界） `R-cpp-ga2f355`
- [ ] 写静默期输出过滤时必须用‘剔除我自己注入的带哨兵内容’的逐行过滤模型，禁止用某个外部事件（回显/marker/日志行）的位置做硬截断；禁止假设外部 PTY/进程回显与你关心的输出有固定先后顺序，必须为‘完全不回显’的退化情形补测试。（终端握手静默期按“回显位置”截断恢复输出，吞掉回显之后到达的首屏内容） `R-rust-ge1dd0c`
- [ ] 生成事件/日志/回调时，凡是当前作用域或缓存里已存在更精确的类型/类别信息，必须原样传出，禁止退化为 Any/Unknown/generic 值；当信息在『对象消失后』才需要，必须在对象存活时缓存它，而不是事后借口拿不到而降级。（事件分类里用泛化的 Any/Known 值代替已掌握的具体类型信息） `R-rust-g59340c`
- [ ] 写轮询式 watcher 或事件去重逻辑时，必须在启动瞬间用与主循环完全相同的读取逻辑对当前状态采样作为初始基线；禁止把基线初始化为 None/null/空集等'无历史'哨兵值。（监听型 watcher 的基线状态必须用当前快照初始化，不能从空值开始） `R-rust-g4d04be`
- [ ] 写'生成协议字节/编码序列'的逻辑时，必须封装为单一命名构造函数供所有入口调用，禁止在分发/调用点内联组装字节；修复编码 bug 时必须先全局搜索同一编码模式的所有出现点并一起修。（同一终端输入语义在多条发送路径中重复内联实现，修复一条漏掉其余） `R-rust-g349717`
- [ ] 写'同一个语义事件如何序列化'时必须抽出唯一编码函数供所有入口调用，禁止在每个调用点内联重复构造字节/序列；任何'某平台会这样解析字节'的假设必须显式写成条件分支和测试，禁止当作理所当然。（同一按键语义被两条独立代码路径编码成不同字节序列） `R-rust-gefe5cc`
- [ ] 写通知/推送等副作用代码时必须处理发送失败（日志+重试或死信队列），禁止 fire-and-forget 或用 `_ = send(...)` 吞错误；修复通知 bug 时必须补一条'发送失败不吞错'的守卫测试，禁止只改症状不建失败路径。（通知发送逻辑静默失败，无错误路径兜底） `R-univ-g6f354c`
- [ ] 写幂等 upsert/查找已有资源时，必须只用自己写入的稳定标识（内容 marker、固定 ID）作匹配键，禁止依赖外部实体的类型字段或命名约定（user.type、login 后缀等）来推断归属。（Bot-comment 查找不应依赖作者身份推断，只应匹配内容标记） `R-univ-g399456`
- [ ] 写模糊字符串匹配（搜索结果过滤、去重、实体对齐）时，禁止假设两个数据源的字段命名/顺序约定一致，必须将字段打散成规范化集合做交叉比对，并对 contains 类宽松匹配设置最小长度阈值；禁止在匹配函数中静默 return false 而不留任何可诊断信息。（字符串对匹配假设字段一一对应，忽略分隔符导致的字段位置互换） `R-rust-gd7c61e`
- [ ] 实现协议命令时，禁止用返回空列表/空字符串或 raise NotImplementedError 的占位方法冒充已完成功能；凡生成协议回复（状态码、字段顺序、参数格式）必须对照规范原文，不得凭记忆拼格式，并要求有端到端守卫测试覆盖该命令后再标记完成。（IRC JOIN 回复用 NotImplementedError / 空列表占位，未实现协议语义就返回空数据） `R-univ-g713323`
- [ ] 写『保留最近 N 条』的截断逻辑时必须用尾部切片（[-N:]）或从尾部遍历，禁止对按时间正序存储的列表用头部切片（[:N]）来表达『最近』；并写一条消息数超过 cap 的测试验证被保留的是最新内容。（截断消息历史时取了最旧而非最新的记录） `R-univ-ge5325f`
- [ ] 写基于轮询读数的兜底/补救逻辑时，必须先观察到一次正向证据（目标状态为真）后才允许依据反向读数采取行动，禁止把「API 读不到」当作「目标确实处于反向状态」；对平台查询 API（按键、指针、权限、电源状态等）必须核实该 API 对每一类输入真的维护状态（macOS 修饰键、Windows 左右键、合成输入各有特殊路径），并用真机测试覆盖 API 语义不同的每一类别，不能只测最普通的那个键。（用查询 API 读按键状态时修饰键走了不支持的键码路径，且补救逻辑把「读不到」误判为「已松开」） `R-rust-g0d1866`
- [ ] 写基于『上一次输出』的缓存标志时，必须先快照旧值、并在所有可能返回空的分支显式决定标志去留；禁止把『函数处理过数据』默认等同于『调用者收到了新数据』。（清空缓存状态标志前必须确认本次调用的输出真的交给了调用者） `R-univ-gb9eacd`
- [ ] 写带 timeout 的异步发送/写操作时，必须把超时（Elapsed）与确定失败分成不同分支：超时只能置为进行中/未知态，由确认信号或连接终止裁决终态；禁止在超时分支里标失败、回滚或断言「未成功」。（超时 ≠ 失败：发送超时被当作消息未送达） `R-rust-gb99675`
- [ ] 写任何外部 API 的请求参数键名时，必须逐字对照官方文档/线协议规格，禁止把函数形参名或内部变量名当作 wire key 复用；凡手写序列化键，必须配一条断言完整 JSON 输出的守卫测试。（外部 API 线协议键名被内部字段命名同化：bot_user_id ≠ user_id） `R-rust-g014d47`

## im-channel, performance
- [ ] 写依赖外部时间/拓扑源的状态机时，必须假设源会在会话中途变更并建模显式 handoff/重锚状态（保留旧映射以换算 delta）；禁止把『源身份不匹配』当作静默丢弃或当作与『源不可用』相同的错误处理，且必须有超时后显式失败路径。（时钟/时间线状态假设会话期内 grandmaster 不变，外部拓扑变更（SETPEERS）后样本被静默丢弃、音频永久卡死） `R-rust-g461861`
- [ ] 给已有 trait 新增携带语义（时间戳/epoch/元数据）的方法时，禁止提供『回落到旧方法』的默认实现；写 trait 的 wrapper/adapter 时必须把每个方法显式转发到 inner 的同名方法，禁止委托给语义更宽的旧方法。（Trait wrapper 静默降级 timed write：新增 trait 方法时 wrapper 必须转发而不是回落到 write） `R-rust-ge14227`
- [ ] 写依赖外部黑盒（设备硬件、远端服务）能力的关键路径时，必须默认使用已在全部目标上端到端验证过的普适配置，禁止凭间接信号自动探测能力并动态切换参数；写进程失败降级逻辑时禁止用 sleep + try_wait 当健康检查，必须等待真实成功信号。（设备能力探测 + 动态降级反而把能跑的 H.264 流搞挂：宁用已知普适默认值，不要臆测硬件能力） `R-rust-g5b609b`
- [ ] 写带惰性/按需加载语义的依赖遍历或查询接口时，必须把'未激活时返回什么'与'激活后会引用什么'分成两个显式 API，并让每个消费方通过显式选项声明需要哪种视图；禁止在通用 references()/graph 接口里读全局激活状态返回空结果，也禁止把只需执行一次的连接级校验写成每消息都执行。（惰性激活的模块在按需构建的图中会丢失其引用，需显式区分'激活态引用'与'当前引用'） `R-rust-g1cc8f7`
- [ ] 写基于字段 diff 的去重/增量注入逻辑时，必须先区分'稳定事实字段'与'滚动日志字段'，禁止把 append-only 事件流、时间戳、计数器纳入变更判定；当所有字段都未变化时必须短路返回空，并配一个'连续两次调用第二次输出为空'的守卫测试。（把高频变化字段纳入变更检测，导致去重机制失效、上下文每轮重注入） `R-univ-ge560e0`
- [ ] 写高频输入/消息消费循环时，必须一次性批量读空底层队列再用本地 deque 逐条派发，禁止每条记录各做一次 poll/read 系统调用（每轮等待+查询+读取代价不是零）；同时任何基于时间间隔的批次判定（如 paste 边界）都会被慢速耗尽破坏，批量读取是唯一根治手段。（逐条 poll/read 消费高频输入流：每次读取都付出一次完整系统调用代价，批量耗尽才不吞掉后续输入） `R-rust-g42af0a`
- [ ] 写限流/上限类参数时必须确认底层工具是单向丢弃还是双向重定率，禁止把 ceiling 交给会补齐目标的转换器；写多维质量比较逻辑时必须抽取成单一谓词供所有判定点共用，禁止只按其中一个维度硬编码跳过条件。（限流参数写成目标而非上限，且过滤器语义与调度假设脱节） `R-rust-g34f7f4`
- [ ] 生成外部工具（ffmpeg/编码器/编译器等）的参数时，必须对照官方指南和至少一个同类成熟项目的实际用法逐项核对，禁止凭直觉推导数值或硬编码可配置项；派生参数必须从运行时真实输入（源帧率/分辨率）计算并夹紧，禁止只按配置上限取值。（ffmpeg 转码参数靠直觉拼装而非常规/生态基准对齐） `R-rust-g0e2d68`

## im-channel, performance, storage
- [ ] 写解析'目录/索引/清单'类数据时必须按区间语义（本条起点到下条起点）建模，禁止假设每条记录恰好对应一个文档或文件。写错误类型时必须区分'等待可恢复'与'不可恢复'两类变体，禁止对限流/断连/超时使用与逻辑错误相同的短退避。（TOC 链接被当成章节边界：区间数据被单点化，瞬时错误被硬编码成不可重试） `R-rust-gc96c84`
- [ ] 写依赖 Content-Length/Range/seek 的 HTTP 客户端（音频/视频/大文件下载）时，必须显式禁用请求压缩（no_gzip/no_deflate/no_brotli 或等价物）；禁止让 builder 的隐式 feature 决定 Accept-Encoding，也禁止在多个调用点复制 builder 配置而不收敛为单一工厂函数。（HTTP 客户端默认开启压缩，破坏了依赖 Content-Length/Range 的 seek 能力） `R-rust-g1fd1ef`
- [ ] 写任何分块流式管道（重采样、流式推理、编码器）的关闭逻辑时，必须显式 flush 所有跨块内部缓冲，并为带前瞻窗口的识别器补足尾部 padding（用真实模型实测下限）；禁止假定「喂进去的数据都已产出」或让流结果缺失来源收据时静默回退到配置项默认值。（流式管道关闭时必须冲刷缓冲与补齐尾部，否则最后一段数据静默丢失） `R-rust-gbcecb9`
- [ ] 写容量/配额/预算等门禁检查时，必须在比较前对检查作用域内的 TTL 条目先做主动回收（或显式过滤已过期项），禁止用惰性过期（只隐藏不释放）的读取语义来做核算。写一组高度相似的 metrics 输出函数时必须抽取共享实现，禁止复制粘贴 TYPE/HELP 等元数据行。（惰性过期（lazy expiry）不能作为容量核算依据：门禁类检查必须在判断前主动回收过期项） `R-rust-g9daafd`

## im-channel, performance, ui
- [ ] 写 edge-triggered (EPOLLET/ET 模式) 的事件回调时必须 loop 读到 WouldBlock/EAGAIN 才退出，禁止单次 read 后直接返回；drain 之前必须把 fd 设为非阻塞并用 RAII 恢复原始 flags，禁止对阻塞 fd 做 drain loop。（Edge-triggered poll 回调必须循环 drain fd 直到 WouldBlock） `R-rust-gdd690b`

## im-channel, plugin-system
- [ ] 写每请求/每轮触发（hook、cron、无状态服务）的去重或幂等逻辑时，必须先确定状态该活多久（调用级还是会话级），并把会话标识从调用方显式传入；禁止把跨请求状态存在进程内存里而不提供持久化后端，禁止在没有会话标识时编造全局兜底作用域。（Per-turn hook processes lack shared state: recall re-injects the same winner every turn） `R-univ-g09b7a8`
- [ ] 写 Service 类时必须把'服务能力'与'模型工具注册'拆成独立挂载入口（install_xxx_tools），禁止在 Service 构造/service.py 内顺手注册面向模型的工具；写会触达投递/通知/回调等生命周期绑定路径的写操作时，必须在入口显式校验调用者会话身份并 fail-loud 拒绝，禁止依赖隐式会话语义让非法调用静默成功。（Service 层顺手挂载模型工具且缺少调用者身份门控） `R-univ-gb46372`
- [ ] 写事件订阅/退订的簿记时必须用 list（multiset）存同一 (event, handler) 的注册，每次 add 追加、每次 remove 摘除一条；禁止用 dict/set 以 (event, handler) 为键做唯一化，除非语义明确声明'同一 handler 只允许注册一次'。（事件监听注册表用 dict 存 (event, handler)→listener，导致重复注册被静默覆盖、off 只能删一个） `R-univ-g908b45`
- [ ] 写协议/回调资源时必须在创建时把 owner/parent 的 id 存进资源 data；禁止在请求处理时按 client 反查 '第一个匹配的 owner'——同一 client 可绑定多个实例。（按 client 查找所属资源对象，多实例绑定时找错 owner） `R-rust-g7eae93`

## im-channel, plugin-system, release
- [ ] 做框架/输出目录迁移时，必须先用全局搜索列出所有引用旧输出路径的部署文件（安装器、签名清单、验证脚本、CI）并逐一更新；禁止只改应用代码就宣布迁移完成。跨进程/跨端协议操作（如取消请求）必须等到对端确认或超时后才执行副作用（关窗/退出）。（框架迁移改变了产物输出路径，但安装器/部署脚本仍指向旧路径） `R-cpp-g871e7c`

## im-channel, plugin-system, security
- [ ] 写给会被再解析（拼入双引号字符串、逐字读取）的提示/消息文本时，必须用排版引号 ’ ‘…’ 而非 ASCII ' 和 "，占位符用 NAME 风格而非 <name>；禁止在文档示例代码中使用 password/token/secret 等凭据信号词，改用无害字段名。（ASCII quotes/apostrophes in hook message text break shell parsing downstream） `R-univ-g4ba3c7`

## im-channel, security
- [ ] 写构造 JSON 的代码时必须使用序列化器（jq/JSON.stringify/encoding/json 等）或经转义函数处理每个不可信值，禁止把变量直接插值进 JSON 字符串字面量；写从 JSON 提取字符串值的正则时必须使用 escape-aware 模式（([^"\\]|\\.)*），禁止用 [^"]* 假定值中不含转义引号。（Bash 手工拼接 JSON 时未转义不可信输入，导致 payload 注入/损坏） `R-univ-g5215a9`
- [ ] 写 shell 时，通知/上报等副作用必须独立于前置命令的 && || 退出码链；禁止把副作用调用放在其他命令的成功块 `{ ...; }` 内部，除非业务上明确要求'前者失败则不通知'。（side-effect-wrapped-in-optional-guard: 把通知副作用放进条件块的 {} 里，条件路径变化后通知静默丢失） `R-univ-g69bf72`
- [ ] 写含歧义分隔符的解析器时，必须在跨分隔符续读前同时验证：分隔符字面匹配预期字符、且已读内容属于已知合法值集合（白名单）；禁止用字符串长度、类型猜测等代理启发式决定语法分支。解析安全相关属性（如 Secure/HttpOnly）的分支禁止存在静默吞并路径。（启发式长度判断替代精确验证导致解析器吞掉安全属性） `R-univ-gedbfa9`
- [ ] 写检测/过滤类 regex 规则时必须把"意图动作"纳入匹配锚点（动词/指令词），禁止只凭内容名词本身判定违规；且每条规则必须包含"提及关键词但无恶意"的 counterexample。（regex 关键词规则过宽：匹配内容名词本身而非提取意图） `R-univ-g5a8613`
- [ ] 写协议客户端/探测代码时必须显式传入完整的能力协商参数，禁止依赖库函数内置的默认算法/版本列表；解析对端响应前必须校验消息类型或解析结果非空，禁止把'解析函数没报错'当作'响应是期望类型'。（协议探测脚本用过时默认算法提议且不校验对端响应类型，遇到严格服务器即崩溃） `R-univ-gb01a38`
- [ ] 写检测/匹配类正则时，必须用圆括号 ( ) 做分组和交替，禁止用方括号 [ ] 包裹多字符表达式或替代分组；每个安全/告警规则的正则必须配一条『必须命中』和一条『必须漏报』的断言测试。（正则分组误用方括号代替圆括号，检测规则静默失效） `R-univ-g8c3421`
- [ ] 写同一语义量（天数、百分比、金额等）被多处展示或输出时，必须只计算一次并全处复用，禁止在不同位置用不同舍入方式重复计算。（同一剩余天数在多处重复计算且舍入策略不一致，通知文案与数据字段互相矛盾） `R-univ-gda35ac`
- [ ] 写正则替换原有模糊匹配（contains/substring/大小写不敏感比较）时，必须先枚举旧匹配的全部隐式语义（大小写、空白、多行）并在新写法中显式保留；禁止在改动匹配语义时只测试能通过、不测试大写/混合大小写的变体输入。（contains 换成 regex 时静默丢失大小写不敏感语义） `R-univ-gef19af`
- [ ] 写自定义主机密钥/证书 pin 校验时，必须在握手前根据信任存储中已记录的密钥类型设置算法偏好；禁止在默认协商完成后直接拿协商结果与历史记录比对判定密钥变更。（自实现 SSH 主机密钥校验时未对齐 known_hosts 已记录的密钥算法偏好） `R-rust-g09df9c`
- [ ] 写任何 IPC/流协议客户端时，必须把回复的判定建立在不可伪造的身份字段（如 SENDER/连接归属）和每调用的期望类型签名上，禁止仅凭 serial/序号/连接顺序认领消息；禁止按消息自带的类型声明解码后直接信任。（IPC 回复只校验 serial 不校验 sender 和签名，可被伪造消息冒充） `R-rust-g056973`

## im-channel, security, storage
- [ ] 当为从不可信输入中提取的凭据/令牌（token）编写校验时，必须将 '凭据缺失' 视为显式拒绝，并返回其独特的原因码（fail-closed）；绝不允许未定义/空白的凭据跳过校验。此外，请使用锚定的整行正则来提取安全凭据，且永远不要通过提示词指令来强制执行仅凭凭据才可执行的操作。（缺失的溯源凭据会默认通过——对于破坏性操作，凭据检查必须以失败（fail-closed）为原则） `R-univ-g864af5`

## im-channel, security, ui
- [ ] 写 preview/摘要/缩略图等派生字段时必须在协议边界按字节数设上限并截断，禁止把外部输入全量嵌入渲染路径；写'是消息还是文件'这类语义分类时必须用独立的意图判据，禁止用派生字段（如 preview）的非空性代替分类器——让派生字段变 null 不得改变下游分支行为。（无界的内联预览把整段大文本塞进 UI 渲染路径，且用 preview!=null 充当消息语义判据） `R-dart-g302bd4`
- [ ] 写剪贴板导出/分享/日志等'把字段值送出应用边界'的代码时，必须走一个独立的按用途取值入口并在其中检查敏感字段是否显式揭示，禁止直接复用模型层取值函数；剪切删除操作必须放在成功取得可导出文本之后，禁止先清空后复制。（Masked secret fields leaked mask bullets and plaintext via clipboard copy/cut） `R-rust-g0277d9`

## im-channel, storage
- [ ] 写清理/重建逻辑时，必须只把『无歧义证明资源无主』的信号当作清理依据；禁止把超时类错误（TimedOut/timeout）当作资源失效证据，因为超时只说明慢不说明死。跨平台复用同一错误码时必须按平台 cfg! 门控语义差异。（把 connect 超时当作 stale socket 清理，误杀慢服务器） `R-rust-g106e92`
- [ ] 写资源探测+清理逻辑时，必须按错误语义分级：只有'明确拒绝/路径不存在'类确证性错误才允许执行删除类破坏性操作；禁止把超时、WouldBlock 等'不确定'类错误当作资源已死的证据。（连接超时不等于 socket 已死：清理前必须区分'不可达'与'确证无主'） `R-rust-gff7b2a`
- [ ] 写要传给 C ABI 或将被 cast 成结构体/整数的缓冲区时，必须以目标类型 T（或其 align）为分配单位并向上取整字节数，禁止直接用 Vec<u8>/字节数组按字节分配后再 reinterpret。（手动构造的 C 缓冲区（iov/cmsg）必须按系统要求对齐，用 Vec<u8> 直分配会拿到未对齐指针） `R-rust-g27bc2e`
- [ ] 写二进制序列化/共享内存布局时，必须让大小计算和字段偏移从同一结构体或常量推导；禁止用裸指针 offset/add 手工拼布局并另算一份 size。（手工指针偏移与手算布局不一致导致跨平台消息编码损坏） `R-cpp-g7254a3`
- [ ] When implementing a resource's create/update/delete verbs, every body-embedded feature (attachments, links, embedded assets) must be supported and tested on every mutating verb, not just create. When a verb replaces a payload wholesale, you…（详见 manifest.json）（Replace-style update drops fields the caller didn't re-supply (comment update loses attachments)） `R-univ-gaecfac`
- [ ] 写'整体替换 body/字段'的更新接口时，必须把寄生在 body 里的派生内容（链接、嵌入资源）显式读取回来并合并保留；禁止在没有任何回执（receipt）的情况下重试或重放这类 mutation——结果不明时必须保留现有资源并报失败，仅在确认未应用后才允许重试。（Whole-body comment update silently drops attachments appended by the upload layer） `R-univ-g369a0c`
- [ ] 写'检测远端资源是否被外部修改'的逻辑时，必须查询远端实体本身并与本地记录比对字段值，禁止只检查本地缓存的那份子资源是否还存在或状态异常。任何实体与其子资源(或派生投影)之间不是一一对应时，禁止用子资源的存活/状态代替父实体的版本比对。（Remote-resource drift checks must query the resource itself, not a stale local projection） `R-univ-ge46bdf`
- [ ] 写远程资源的状态变更操作时，必须先校验（并纠正）对象的当前状态/标签再执行；禁止对处于过渡或回收状态的实体直接调用终态 API。多分支重复的"操作+错误恢复"逻辑必须收敛到一个单一封装函数，禁止在多处内联复制。（State-transition operation done directly on an object in an invalid state (sending a draft still in Trash)） `R-univ-g0e3f26`
- [ ] 写 fork/clone/copy 类逻辑时必须把'投递路由、回调、generation、session id 等指向源对象身份的运行时状态'列入不继承的排除集，禁止默认全量复制 metadata/配置到派生对象；给源对象新增运行时字段时必须同步审查所有复制路径。（复制会话/派生对象时不得继承源对象的投递路由等运行时状态） `R-univ-ge0af1c`
- [ ] 写存储键/文件路径/图路径时必须先用有界、字符安全的派生函数（截断+字符替换）处理外部输入，完整标识放在 payload 里；禁止把公钥、token、URL 等长度和字符不受控的字符串直接拼进路径段，且读写两端必须复用同一个派生函数。（用未截断的公钥构造图数据库/文件路径导致 ENOSPC 且毒化无关写入） `R-univ-gc953b7`
- [ ] 写存在性/删除判定时必须只依赖显式的删除标记（tombstone），禁止把最终一致存储中字段的瞬时缺失当作删除依据；校验逻辑禁止回写它不拥有的破坏性状态（如 isPublic:false）。（缺失字段 ≠ 删除：把最终一致系统的瞬时读缺失当作删除信号并回写破坏性状态） `R-univ-g95d4ff`
- [ ] 在阻塞线程或 spawn_blocking 中调用任何外部系统异步 API（WinRT/COM/DBus/HTTP）时，必须在外层编排处包一层显式 timeout，禁止假设它必然返回。多动作共用一个 busy/loading 状态时必须把状态建模为 {target, kind}，禁止只用目标 id。（WinRT 异步 API 在阻塞线程上 .get() 等待会无限挂死，必须外层加超时兜底） `R-react-g7ef651`
- [ ] 写基于外部清单（进程表/套接字表/文件列表）的删除或状态变更逻辑时，必须让快照携带完整性元数据并在证据不完整时拒绝下结论；禁止用单次“未找到”触发不可逆删除，必须要求两次独立确认且期间目标无活动变化。（把一次快照里的“没看到”当成“已消失”来删除状态） `R-rust-geb846f`
- [ ] 写持久化/序列化记录时，凡是引用可变实体属性（名字、标题、状态）必须存稳定 ID 并在读取时解析，禁止在保存点复制当前值进快照。每次序列化实体数据前先问：这个字段未来会被修改吗？（消息持久化快照可变实体：存储时复制当前值，改后再也无法同步） `R-univ-g7162a2`
- [ ] 对分块字节流做 UTF-8 解码时，必须用 Utf8Error 的 error_len()/valid_up_to() 区分「末尾不完整序列」和「中间非法字节」：只有 error_len() 为 None（不完整）且位于块末尾才丢弃等待续块，其余情况禁止截断，应走 lossy 转换保留全部内容。（流式 UTF-8 解码时把任意 invalid 序列当成「被读取边界截断的多字节字符」而丢弃后续内容） `R-rust-g023e9f`
- [ ] 写 Rust 中对 String/切片做字节偏移的 drain/truncate/裁剪时，必须先用 is_char_boundary 回退到字符边界；禁止把 byte index 直接喂给任何 UTF-8 敏感的 API。（按字节偏移裁剪 String 环形尾部会在多字节字符中间 panic） `R-rust-g933b16`
- [ ] 写非阻塞 I/O（O_NONBLOCK、async 套接字、管道）的错误处理时，必须把 EAGAIN/WouldBlock/EINTR 当作'缓冲并稍后重试'的瞬态路径，禁止把它和永久性 IO 错误放进同一个'失败即移除'分支。写有界丢弃逻辑时，丢弃 backlog 必须保留行/记录分隔符，防止半写记录与后续记录拼接。（非阻塞写遇 EAGAIN 被当成永久失败，导致镜像/输出通道被永久禁用） `R-rust-g11d5fe`
- [ ] 写'替换已有状态'（换版本、换配置、换主记录）时必须复用底层已有的原子切换语义，或把破坏性步骤放在新状态成功之后；禁止把 unpublish/delete 之类不可逆操作放在 publish/create 之前。若必须分两步，必须写失败路径的守卫测试证明旧状态在失败时仍完好。（先卸载旧版本再发布新版本：失败的发布让内容处于无已发布状态） `R-univ-g5fcf66`
- [ ] 写状态守卫时必须把它下沉到所有相关操作共用的执行层，并用类型上的谓词方法代替逐个枚举值判断；禁止只在某一个调用点、针对某一种状态做特判。（状态机的特殊情形只在单一入口处理，其他操作路径绕过了守卫） `R-rust-g44b0c3`
- [ ] 写 Rust OpenOptions（或任何 builder 风格的文件打开 API）时必须显式声明所有需要的模式位（read/write/create/truncate），禁止只写部分标志就 open；写完自问：目标文件不存在时会成功吗？（OpenOptions 打开写文件时漏 write(true)/create(true) 导致 panic） `R-rust-g69984b`

## im-channel, storage, ui
- [ ] 写任何'提交后不可撤销'的操作（POST/apply/finish/export）时，必须先持久化不可变快照并附带幂等 delivery token，重试必须复用原 token 和原 payload；禁止把'响应丢失'当'提交失败'处理，禁止在持久化已成功后让后续通知/broadcast 的异常改变接口返回的成功语义，禁止 persist 失败时不回滚内存状态。（丢失响应后重试会重复提交或丢失 UI 提交载荷） `R-univ-g309b2d`
- [ ] 写共享的 pending/queue/staging 状态时必须给每条数据打单调 ID 并让消费者只清理自己认领的那条；禁止在 dismiss/cleanup/complete 路径里无条件 take() 或删除共享槽位内容——清理是破坏性操作，必须先验证归属再执行。（共享待处理槽位被无条件 take，新到达的捕获被旧窗口的清理误删） `R-rust-g5ee5d6`
- [ ] 写 "跳过/冲突/失败计数" 类聚合结果时必须同时携带每个条目的标识与上下文（至少含定位用 ID/路径和另一方信息），禁止只传 count 或裸 ID 集合；错误码必须连同触发时的具体动态值（路径、实体名）一起传递，禁止只匹配错误码选一条静态文案。（聚合的 skipped_count 只给数字不给身份：冲突/跳过信息必须携带可定位的实体标识） `R-react-g795752`

## im-channel, testing
- [ ] 写契约测试时，期望值必须用独立于实现的字面量固定，禁止直接引用被测代码导出的同一常量/枚举来断言自己；写 API 时每个 error 回复分支必须有一条测试，不能只写进文档。（测试用生产常量断言常量本身，形成同义反复无法发现线协议漂移） `R-rust-g0b237f`

## im-channel, ui
- [ ] 写事件日志/时间线类状态的合并逻辑时，必须按位置连续性界定“活跃段”（从尾部回溯、遇异类条目即 break），禁止用全局 find/filter 谓词跨越中间事件合并条目；凡引入 barrier 语义的条目类型（tool、status），必须显式建模其对活跃段的封闭作用。（流式增量合并时全局找“最后一条 assistant 行”，抹平了消息与工具调用的时序） `R-rust-gdfbc3f`
- [ ] 写格式化函数时必须先拼装全部上下文信息（提示、警告、元数据标志）再处理空集合，禁止把『空集合早退 return』放在上下文分支之前；调用方禁止为『空结果』手写兜底文案而绕过统一格式化器——空结果也是格式化器的合法输入。（空结果分支旁路格式化器，丢失附加提示信息） `R-univ-g00b3f8`
- [ ] 写任何『修改后端状态并期望 UI/订阅者感知』的代码时，必须把『持久化 + 发出状态事件』封装成同一个函数并在所有写路径复用；禁止在某个写路径里只写库不发事件。（Mutation followed by missing event emission leaves UI stale） `R-rust-g9019b8`
- [ ] 写跨进程/跨窗口事件时，必须向已存在且前端已订阅事件的常驻窗口/通道 emit，禁止新建一次性窗口后用 sleep 固定延时猜测对端就绪。（不要用 sleep 定时向新建窗口发射事件，应复用已有窗口/事件通道） `R-rust-g546235`
- [ ] 写事件回调时必须把副作用放在拥有完整业务上下文（如发送者身份）的语义层事件里，传输层回调只做事件转发；禁止在 onmessage/socket/channel 等底层回调中直接触发 UI 副作用。（副作用挂在传输层而非业务语义层：收到消息就播放提示音，不区分是否自己发的） `R-univ-g5b4c05`
- [ ] 写共享状态时必须固定其形状并用单一 accessor 收敛所有读写，禁止在同一份数据的不同调用点内联不同的结构假设（平铺 vs keyed）。（scope 状态从平铺数组改为按 key 索引时遗漏部分读写点） `R-univ-g93339d`
- [ ] 写广播类命令（send to all / stop all / sync all）时必须把「目标集合的确定 + 错误收集」封装进单一共享函数，禁止在每个 UI 调用点重新 filter 目标或用 `let _ =` / 空 catch 丢弃发送错误。（Broadcast 修复仍依赖静默丢弃的 fire-and-forget send，Stop 语义靠 UI 层再猜一遍） `R-react-gf673ab`
- [ ] 写通用状态更新/集合维护方法时禁止内嵌基于值相等推断'是不是我自己'的生命周期副作用；自我身份判定必须用显式标识（JID/id/事件来源），昵称等可变显示值不得作为身份比较依据。（状态变更副作用绑定到同名比较：成员移除误判为自身离开导致 UI shutdown） `R-univ-g75df4c`
- [ ] 写异步任务的状态上报/进度接口时，必须在数据模型和协议中显式建模失败终态（failed/error 字段），禁止让失败只停留在产生它的客户端本地或仅靠"进度值消失"来隐式推断。（客户端本地吞掉失败状态，服务端/远端只看到进度而永远看不到失败） `R-rust-g4859bf`
- [ ] 写跨线程/异步调度（run_on_main_thread、postMessage、dispatch、spawn）时必须把 closure/回调的真实结果经 channel 或共享状态带回并检查，禁止把调度器的'入队成功'当成动作成功返回；写用户触发的命令调用时必须把失败渲染到当前可见的 UI 表面（错误行/toast/loading），禁止 catch(() => undefined) 静默吞错。（fire-and-forget UI dispatch swallows the closure's result, leaving failed clicks inert） `R-rust-gbf5fbb`
- [ ] 写显式用户命令（菜单项/命名 action）的处理器时必须无条件执行该意图、禁止叠加为裸按键设计的启发式守卫或降级 fallback；一个函数只服务一种输入语义，禁止让不同语义的输入共用带回退的派发路径。（Explicit copy action hijacked by Smart Copy fallback and sent 0x03 to TUI） `R-rust-g7b64e6`
- [ ] 写事件驱动的 UI 状态转移时，必须在事件回调里同步完成可见性/计时器武装，禁止把 setState+timer 启动放在 await 之后；后台 interval/effect 的运行条件必须用显式状态（如 isOpen）守卫，禁止只依赖数据是否存在。（异步 IPC 等待期间倒计时/可见性未同步武装，导致弹窗竞态失效） `R-react-g989689`
- [ ] 处理无线广播/信标类数据时，必须把链路层发射器唯一标识（MAC/地址/handle）作为参数贯穿回调与状态键，禁止只用 payload 内容识别或区分设备；同一型号可能同时存在多台发射机时，必须做身份锁定与多候选仲裁。（按广播内容而非发射器地址识别 BLE 设备，同型号邻居设备导致状态串扰） `R-rust-g069947`
- [ ] 写模拟输入事件（键记录/注入事件）时必须让每个字段复现真实设备在同一组合键下的取值（实测或查表），禁止因为某个消费方忽略该字段就硬编码 0 或其他简化值。（Windows 控制台 record 路由假设 UnicodeChar 恒为 0，丢失真实键盘携带的控制字符） `R-rust-gd8605e`
- [ ] 写按 id 查找/删除/去重的代码时，必须先确认该 id 在集合内是否唯一；若多个实例可共享同一 id（多进程、多实例、多租户），禁止把它当唯一键，要引入唯一实例 id 做生命周期管理、用分组键做聚合操作，且批量命令必须遍历全部匹配项而不是 find 第一个。（Don't treat a non-unique group identifier as a unique entity key） `R-rust-g4c675a`
- [ ] 写「整块快照 + 增量事件」的状态同步时，必须让监听在取快照之前生效并把早到事件缓存叠加，且任何投递失败（队列满、Lagged、emit 失败、注册失败）必须触发重发整块状态或指数退避重试；禁止把事件丢失降级为仅记日志然后继续，禁止让恢复依赖「下一个事件恰好到来」。（快照+事件流的状态同步中，多处静默丢事件且无恢复路径，UI 永久卡在旧状态） `R-react-g3c70d5`
- [ ] When parsing/stripping ANSI escape sequences, look up the terminator rules per sequence type before writing the scanner — OSC may end at BEL or ST, but DCS/SOS/PM/APC end only at ST.禁止 assume all escape sequences share one terminator.（ANSI string-type sequences (DCS/SOS/PM/APC) must terminate at ST only, never BEL） `R-rust-g173640`
- [ ] 写 GUI 键盘快捷键时必须假设修饰键组合可能在同一帧派发多余的 Text 事件（尤其 Alt+letter 于 X11/Wayland），并在任何文本消费者运行之前剥离副作用；禁止把'Ctrl 组合无文本副作用'推广到其他修饰键，禁止只在渲染后消费输入事件而不检查渲染期间是否已被消费。按钮类交互不能只依赖 response API，被重叠 interact 吞事件时要回退 raw input + 命中区域判断。捕获错误时必须区分'资源正常为空'（静默）与'异常失败'（提示用…（详见 manifest.json）（Alt-only 键在 Linux 会同时派发 Key 和 Text 事件，快捷键在渲染后才消费导致副作用字符已插入） `R-rust-gb87ad6`

## payment, storage
- [ ] 写需要持久化的去重/幂等集合时，必须区分"可淘汰的死条目"与"仍被活跃记录引用需 pin 的条目"并给出容量上限，淘汰须与依赖它的持久化快照原子同步；禁止以"正确性关键所以不设上限"为由让持久化集合无限增长，也禁止不加 pin 保护就按顺序淘汰。（无界持久化集合与"保留集合会话"约束：去重/指纹集合必须带 pinned 感知的上限与原子淘汰） `R-rust-g1a2444`
- [ ] 写'调用外部不可回滚副作用 + 事后记录结果'的代码时，必须先持久化一个可被恢复逻辑识别的 in-flight 标记再执行副作用；禁止把状态推进、日志、恢复依据全部安排在副作用成功之后。（跨进程边界的恢复状态必须在副作用前落库，而不是依赖后续代码会写终态） `R-univ-g523cb9`

## payment, testing, ui
- [ ] 写请求构造时，凡 UI 用哨兵值（"auto"/"default"/"all"）表示『不指定』，必须在发送边界显式转换成省略字段（undefined/不序列化），禁止把哨兵字符串原样塞进请求体。写结果展示时，只要后端返回了真实结算/状态字段，禁止用本地编辑器状态或估算值 fallback 渲染成『真实结果』；fixture/快照必须从同一份源生成或显式声明同源约束，禁止手工编造与运行时环境平行维护的两份数据。（前端把「auto/默认」当作显式值发给后端，同时用估算数据冒充真实结算结果） `R-rust-g0b3f99`

## payment, ui
- [ ] 写条件性 UI（付费墙、升级提示、限流提示）时必须先确认它的触发条件（模式/权限/套餐）并显式判断，禁止在通用结果渲染路径中无条件展示。（付费墙等转化型 UI 不应无条件展示，须与功能模式/权限条件绑定） `R-univ-g68cc32`
- [ ] 写 position:fixed 全屏 shell 时必须用 max(viewportTop, 上方普通流内容底部) 作为 top 并由剩余空间推导 height，禁止直接把 visualViewport.offsetTop/height 原样映射为 fixed 坐标。（Fixed viewport elements positioned from visualViewport ignore in-flow content (banners) above them, leaving a gap on mob） `R-univ-gd144f7`

## performance
- [ ] 写基于监控指标的优化/诊断建议时，必须先确认目标路由/组件的语义（是否框架生成、是否设计为长时运行），并硬编码排除已知特殊路径；禁止仅凭时长、内存等单一指标超阈值就断定是性能问题。（把框架生成的编排路由的墙钟时长当成性能问题来推荐优化） `R-univ-g55f2c0`
- [ ] 写'通过全局 recorder 写入、经同一 crate 读取'的代码时，必须确认写入方与读取方解析到同一个 crate 版本（cargo tree 核对），并写一个端到端守卫测试断言写入的指标出现在读取输出中；禁止只因编译和单测通过就认为隐式全局状态配对成立。（metrics 记录器与 /metrics 读取端使用了不同 prometheus crate 版本，写入与读取落在两个独立 registry 上） `R-rust-gfc8698`
- [ ] 写区间匹配/解析回退逻辑时必须区分精确实体与聚合实体（outline/summary/index），聚合实体禁止与精确实体在同一轮匹配中竞争，只能作为 `.or(fallback)` 级别的最后兜底；当不同实体对区间端点的开闭语义不同（`<` vs `<=`）时禁止共用同一个谓词。（宽泛匹配区间(<=)的 fallback chunk 抢占精确匹配，导致 outline 吞掉成员的结束行） `R-rust-gb109e7`
- [ ] 写面向 LLM/人类的紧凑输出（索引、目录、清单）时，必须打印去重后的最小显示形式，把可由上下文推导的前缀/路径留作文档化的派生规则；禁止为了'格式稳定'把内部完整标识符原样倾倒进输出。凡涉及 token 预算或输出体积的改动，必须在验证中包含体积/压缩率断言，不能只跑测试和 lint。（为可推导信息重复完整前缀，导致面向 LLM 的输出 token 膨胀、抵消优化收益） `R-rust-gb15f14`
- [ ] 写 sum-of-scores 排序/聚合时必须把每项分数减去均匀基线（或除以归一化）再求和，禁止让元素数量成为隐式权重。写带预算上限的贪心装箱时必须先尝试降级表示（摘要/截断/压缩档）再放弃当前项，禁止在放不下最大项时直接 break 丢弃后续所有项。（聚合排序直接累加原始分导致数量偏置；二元取舍缺少降级档位） `R-univ-gdc3d4b`
- [ ] 写数据读取/取值函数时必须在出口处完成归一化、校验等不变式，禁止让调用方各自散落地做同样的转换——发现某处需要转换时，优先把转换下沉到 getter，而不是在调用点修补。（URL 归一化应在读取点统一收敛，而不是在每个消费点零散修复） `R-univ-gd8148c`
- [ ] 写注册/缓存类 side-effect 时必须先检查对应能力开关（watch/enabled/opt-in），禁止在关闭模式下仍无条件写入大数据集；对 map 做路径/prefix 查找时必须按祖先逐级 get，禁止遍历全表逐条 strip/match。（扫描器为非 watch 模式注册依赖目录的 watch 别名，导致查找退化为线性扫描） `R-rust-g0713a7`
- [ ] 写差分/速率计算时必须把'没有上一次采样'建模为独立的缺失状态（HashMap 查不到或 Option::None）并显式跳过首帧，禁止用 0 值哨兵冒充上次样本；禁止用数组下标/枚举位置关联两次采样，必须用稳定业务标识（名字/ID）作 key。（差分计数类指标用位置索引对齐上一次采样，首次样本与0作差产生虚假尖峰） `R-rust-g3aaff0`
- [ ] 写缓存 key 时必须使用调用方的原始输入或做了确定性截断的值，禁止把依赖当前时间/随机数/每请求重算的派生值直接放进 key。（缓存 key 中使用了时间派生的动态值，导致缓存永久失效） `R-rust-g448619`
- [ ] When calculating statistics, always filter non-finite values and floor zero standard deviation to avoid division by zero or NaN propagation.（Handle Non-Finite Values and Zero Variance in Statistical Metrics） `R-rust-g274829`
- [ ] 写目录/条目过滤谓词时必须显式处理遍历根（depth==0 或显式传入的入口）永不命中跳过规则；禁止只按名字匹配而不区分 entry 来源，且剪枝必须用 filter_entry 级别而非遍历后 continue。（目录跳过判定未区分搜索根自身，导致用户显式指定的重目录被静默清空） `R-rust-g6b6e10`
- [ ] 把外部来源（数据库、API、用户输入）的文本拼进 prompt、DDL、日志等长度受限容器时，必须先截断到明确上限并标注省略；禁止假设外部字段长度可控而原样内插。（外部数据（数据库示例值）直接内插进 LLM 提示词，未截断长度） `R-univ-gf313e1`
- [ ] 在每帧/每元素的热路径中构造第三方资源时，必须显式传配置并确认其默认值在所有 feature 组合下的成本；禁止假设构造函数廉价或与 feature flag 无关。（Feature-gated dependency behavior silently changes constructor semantics: default RenderContext::new spawns a thread poo） `R-rust-g3717fc`
- [ ] 调用有 feature 开关的第三方库时，禁止依赖无参默认构造函数承载性能或并发语义，必须显式传入配置把行为固定下来。设计库 API 时，禁止让 cargo feature 改变已有构造函数/默认路径的行为，新行为必须经由显式参数开启。（依赖库可选 feature 会改变同库默认构造函数的行为，必须显式固定关键配置） `R-rust-g2fd42c`
- [ ] 写热路径（循环内逐项执行）代码时必须显式指定所有影响并发/资源创建的配置参数，禁止依赖有全局 feature 开关的默认构造函数；使用第三方库 API 前必须确认其默认行为是否会受其他 crate 的 feature 影响而改变资源创建成本。（默认构造函数隐式继承全局并行特性，热路径每迭代重建线程池） `R-rust-g92d9ce`
- [ ] 写目录遍历过滤逻辑时必须优先使用遍历器 DirEntry 上的 file_type()/is_dir() 等缓存元数据，禁止把 entry 转成 Path 再调 is_file()/metadata() 重新 stat；仅在 file_type 为 symlink/unknown 时才回退到 path 查询。（在目录遍历过滤中用 Path::is_file() 而 DirEntry::file_type() 已免费提供该信息，触发冗余 stat syscall） `R-rust-g338726`
- [ ] 写地址/偏移运算时必须使用 usize 等无符号整型（配合 wrapping_add/wrapping_sub），禁止对未owned的原始指针用 ptr::offset/isize 偏移来表达恒为正的映射偏移；涉及 32 位或高位地址平台时禁止假设地址最高位为 0。（用 isize/ptr::offset 做地址运算在 32 位/高位地址平台上溢出或 UB） `R-rust-g302564`
- [ ] 设计统计/账目类指标时，禁止把'观测计数'与'需要假设的估算'放进同一个加减公式对外展示；写 dashboard 指标时必须优先展示可验证的毛量，净值/成本类指标要么省略要么注明成本模型假设。（Dashboard netted cached-token overhead against gross savings, producing misleading negative metrics） `R-univ-g4fcdb4`
- [ ] 写跨平台系统信息/资源采集代码时，必须查阅每个平台 API 文档确认字段的真实语义而不是按字段名映射，并必须用各平台系统自带工具（任务管理器、top 等）比对数值做守卫测试；禁止把 A 平台的字段直接假设为与跨平台抽象层同义。（Windows MEMORYSTATUSEX 的 PageFile 字段包含物理内存，直接当作 swap 总量返回导致数值虚高） `R-rust-gb44b5e`
- [ ] 写带缩放/单位换算的度量计算时，必须在除法前把整数 cast 成 f64；禁止 `(x / scale) as f64` 这种先整数除法后转浮点的写法。（整数先除后转浮点导致精度丢失，差值归零） `R-rust-g52e0fd`
- [ ] 写 FFI 边界传字符串时，只读调用必须用 as_ptr()（borrow 语义），禁止随手用 into_raw()/C.CString() 这类所有权转移 API，除非有配对的释放/收回代码；凡是把内存所有权交给 C 的调用，必须在同一函数内写出对应的释放路径。（CStr::into_raw 传给 C 后未释放导致每次调用泄漏内存） `R-rust-g1b7b52`
- [ ] 写 PromQL 聚合/rate 函数时必须逐指标单独调用再相加，禁止把 {__name__=~"..."} 多指标正则选择器直接放进 rate()/increase()/deriv() 等会丢弃 __name__ 的函数内，否则会产生 duplicate label sets。（Grafana 多指标选择器在 rate() 内产生重复 label set 导致面板无数据） `R-univ-gf3e3e6`
- [ ] 写 PromQL 时，凡是对 {__name__=~...} 匹配多个指标名的选择器求 rate/irate/delta 等会剥离 __name__ 的函数，必须按指标名分别计算再聚合；禁止把多指标名选择器直接传入单个 rate()。（PromQL 多指标名正则选择后接单次 rate() 会因标签重复而炸） `R-univ-g41976c`
- [ ] 写 FFI/平台 API 的时间、字节等物理量换算时必须定义唯一的带单位类型构造器（如 from_nanoseconds）并让所有字段走同一入口，禁止对裸数值就地做多个魔法系数运算或不同字段用不同换算路径。（Windows 计时器手工单位换算错：100ns tick 被错误除以 HUNDRED_NS_PER_MS 换成毫秒再乘系数） `R-rust-g09abcf`
- [ ] 写分层/渐进式响应时必须为每一层显式声明该层允许执行的工作项，禁止把用户的原始选项对象原样透传给每个阶段。（快速路径直接透传用户的 include 参数，把慢附件带进了必须秒回的第一层） `R-univ-g621299`
- [ ] 写逐字节消费的流式解析/反序列化代码时，必须先用 BufReader 包裹裸流再传入 reader API；禁止直接把 TcpStream/File/stdin 等未缓冲的 Read 实现交给 such API。（流式读取示例缺少 BufReader 导致逐字节 syscall） `R-rust-g94d46c`
- [ ] 写按整型数值模拟逐字节 SIMD 检测的代码时，必须用 from_le_bytes（或 from_be_bytes）显式固定字节序并与位索引方向保持一致，禁止用 from_ne_bytes 配合 cfg!(target_endian) 分支去猜平台行为。（SIMD byte-scan 误用 from_ne_bytes/地址序位索引，破坏大端架构正确性） `R-rust-g1d091a`
- [ ] 手写 Ord/PartialOrd 时必须用 self 与 other 各自调用同一个 self-only 派生函数，禁止在比较两边引用不对称的表达式（如 self.compute(other) 对 other.field）；浮点键必须用 total_cmp 并提供非浮点的最终 tie-breaker，禁止对浮点做 == 或对 Eq 承诺浮点派生值相等。（手写 Ord/PartialOrd 违反全序与反称性，排序结果依赖比较顺序） `R-rust-g34c213`
- [ ] 写任何基于 usage/token/字节数的占比、限额或计费逻辑时，必须先确认每个字段的语义边界并把所有分项求和，禁止直接拿单个聚合名字段的值当总量使用。（计算资源占比时遗漏分项消耗，只统计主计数字段） `R-univ-gda2dda`
- [ ] 写'重复事件检测'类统计时，必须先明确计数语义（哪一次才违规，通常是跳过第一次）并按语义边界分组计数，禁止用全局 Counter 次数直接当作违规并标记全部命中。写文本抽取正则匹配文件路径时，必须用扩展名白名单和 `(?!\w)` 类边界断言，禁止裸 `\.\w+` 匹配扩展名。（文件重访问统计把首次访问也计数，且用全局计数忽略上下文边界） `R-univ-g5d8054`
- [ ] 写依赖隐含输入约束（最小长度、非空、至少 N 个元素）的算法时，必须用 debug_assert 或入口 Result 校验显式声明前置条件；禁止在 panic 发生点就地替换参数做静默降级来'消除 panic'。（在算法内部静默降级参数，而不是在入口校验前置条件） `R-rust-g6fe016`
- [ ] 写分段的带状态循环（多段覆盖同一总步数）时，必须为每段写出覆盖区间并证明不重不漏、且每段的索引不变式恒成立；禁止用运行时 if 条件'顺便'跳过越界写入来掩盖分段设计错误。对有两个以上可变边界参数的算法，必须加参数扫描型对拍守卫测试。（带状态的多循环流水线未覆盖参数相对大小所有组合，导致重复处理与索引越界） `R-rust-g5c130d`
- [ ] 写跨进程/系统事件（睡眠、唤醒、前台后台切换）的状态恢复时，必须把'模式/所有权'与'数值'当作两个独立字段分别重置，并按幂等方式处理可能重放或乱序到达的事件；禁止只恢复数值而保留旧模式标志。（fan 控制权归还 macOS 后唤醒仍沿用 helper 状态，手动模式残留导致唤醒后风扇不自动） `R-rust-gf56c31`
- [ ] 写在每帧/每请求热路径上的数据结构必须默认用 Arc 共享只读数据（写侧 Arc::make_mut COW），禁止用防御性深拷贝来回避并发问题；对像素解码/编码/归一化等数值密集的 crate，必须在 [profile.dev.package.<crate>] 设 opt-level >= 1，否则本地开发性能不代表真实表现。（热路径上按 dirty tile 深拷贝整个帧缓冲，而不是共享只读缓冲） `R-rust-gf29b95`
- [ ] 写采样率/缓冲区等成对调优的流参数时，必须将它们从单个共享函数推导并在改变其中一个时显式重设另一个；禁止让两个参数各自硬编码数字或依赖下游库的隐式默认值。（改变采样率时未重新调整缓冲区大小，破坏了与下游延迟提示的契约） `R-rust-g0dc2aa`
- [ ] 写循环时必须先识别哪些计算只依赖循环不变量（长度、配置、外层状态），把这些解析/拷贝提到循环前或用 OnceCell 惰性缓存一次；禁止在 per-item 路径里重复执行依赖不变量的解析或整容器克隆。（序列化循环内重复做与索引无关的昂贵解析，把 O(n) 变 O(n²)） `R-python-g680fde`
- [ ] 写速率/平均值计算时，禁止把运行时测量出的时长、计数差直接做整数除数，必须先 `.max(1)` 或等价钳制；跨语言同理（Python/C++ 整数除零同样崩）。（时间间隔做除数前未处理 0ms 导致整数除零 panic） `R-rust-g6a823c`
- [ ] 新增协议/类型/枚举值时，必须全局搜索该类型名的所有硬编码列表（白名单、switch、映射表）并同步更新，或改为单一事实源派生；禁止在功能层新增取值后不检查统计/过滤/序列化层是否覆盖。（新增协议/类型时遗漏硬编码白名单，导致统计数据静默不显示） `R-cpp-gee333f`
- [ ] 写「为性能截断输入再搜索/解析」的代码时，必须区分『截断导致失败』和『数据本身无匹配』，找不到时回退到全量输入重试；禁止把优化路径上的失败当作最终结果返回。（多行匹配前视窗口截断后未回退全量搜索，导致列号间歇性丢失） `R-rust-g35a092`
- [ ] 写循环内的查找/扫描时，必须保证每次迭代的扫描范围与游标推进距离成正比，禁止在循环体里调用扫描到远端边界（如闭合符、文件尾）的 find/search；优化快路径时必须用含最坏模式输入（如大量转义/分隔符）的 scaling 测试验证复杂度，禁止只用正常输入测正确性。（循环内 find 语义换成了远端边界，造成每次迭代重扫尾部 → 二次方解析） `R-rust-gc03aa3`
- [ ] 写加载大型只读资源（数据库文件、模型、字体、大配置）的代码时，必须提供进程级共享入口并返回 Arc/Rc（或等价共享句柄）；禁止在多个组件/worker 中各自调用 open/load 同一资源。（重型只读资源被多个 worker 各自加载，缺少进程级共享缓存） `R-rust-g8d26c8`
- [ ] 写共享/复用缓冲区的代码时，必须在每个消费入口主动 reset/clear 建立不变量，禁止用 debug_assert 假设上游已清理。debug-only 断言验证的不变量必须先在测试中覆盖全部状态转移路径（含转义等罕见编码输入），否则视为未验证。（复用缓冲区前用 debug_assert 断言不变量，而该不变量会被懒清理路径破坏） `R-rust-g3adab5`
- [ ] 在使用裸指针加载（ptr::read / read_unaligned / transmute）解析字节缓冲区时，必须通过 from_le/from_be/to_le 显式指定字节序解释；禁止依赖目标本地的字节序，或通过 compile_error! 掩盖不可移植的位运算。（SWAR/位运算代码假设字节序：裸指针读 u64 必须显式 from_le） `R-rust-gc086f4`
- [ ] 写递归解析/遍历代码时必须假设 debug 构建栈帧远大于 release，禁止对帧大的辅助函数使用 #[inline(always)]（或用 cfg_attr 仅在优化构建下 always）；涉及递归深度上限的代码必须配一个固定小栈的 guard 测试。（debug 构建下 #[inline(always)] 强制内联大栈帧函数导致深递归栈溢出） `R-rust-gb24c14`
- [ ] 写任务队列时必须按关键度隔离队列或实现优先级调度，禁止把重型/定时后台任务与用户可见的关键路径任务放入同一 FIFO 队列。（重计算任务与关键路径共享同一队列，低优先级后台任务阻塞核心功能） `R-univ-g6df16d`
- [ ] 写每帧/每请求的热循环时必须先识别循环内哪些值在对象构造后不变，并将其捕获为字段缓存；禁止在热路径里调用会重算派生数据的方法。给结构体新增字段时，必须同步更新所有构造点和 clone/复制逻辑。（热循环里每帧重算不变量：应一次性捕获 entry 级缓存） `R-univ-gd23839`
- [ ] 写带 unsafe unchecked 访问的封装类型时，必须让所有构造路径经过同一个执行校验的入口函数，SAFETY 注释只能引用实际发生的验证；禁止用'序列化/编码成功就默认有效'这类推理链替代真正的 validate，也禁止为了省一次校验在构造函数里抄近路。（unsafe unchecked-access 封装层信任了上游 trait 实现的隐式契约，构造时省略校验） `R-rust-gebbe7b`
- [ ] 写后处理/重排阶段时必须把列表长度视为不变量（记录 orig len 并只截新增），禁止无条件 insert(0, winner) 或按固定 k 截断既有结果；专用查询管线必须显式 pass-through，宽泛文本匹配（contains/starts_with）只允许作 starts_with 级别的窄触发或需伴随正向证据。（后期重排阶段盲目插入/截断破坏已有 Top-K 结果） `R-rust-g4a8fb8`
- [ ] 在编写转换共享有序结果列表（Top-K 插槽）的排序/座位启发式算法时，必须在变动前后捕获原始长度，并始终恢复它（变动后截断），并且仅通过 remove-at-index + insert-at-index 在小于 k 的目标插槽进行变动，禁止在不进行 truncate 的情况下 push/insert 到共享列表，或者独立地变动平行的 turn/session 列表。（启发式排序重排器在原地插入而不截断，破坏已排序集合的不变量） `R-rust-gc3f833`
- [ ] 写会修改有序结果集（top-K、候选列表）的 rerank/筛选阶段时，必须在函数开头记录原长度并在所有退出路径恢复该长度，禁止无条件覆写 Slot 0 或把结果集扩到超过调用方契约；写基于子串/关键词的查询分类时，必须同时列出误触发负样本（常见中性前缀如 "what is"、"new "），禁止对宽泛通用词做 contains 匹配。（启发式重排阶段盲目覆写 Top-K：覆写/挤出既有结果而非预留槽位） `R-rust-g2e80d5`
- [ ] 写「find 查找结果参与算术/删除」的解析循环时，必须先对 npos（或各语言等价哨兵：-1、None、-1 索引）做显式失败分支并 break/return，禁止把哨兵值当作合法区间端点参与减法或长度计算。（HTML 标签清理循环在未闭合 '<' 时越界删除导致死循环假死） `R-univ-g98c804`
- [ ] 写 fold/reduce 累加时必须显式标注初始值类型（如 0u64），禁止让累加器被字段类型静默推断收窄；跨平台 FFI 字段参与算术时必须显式 upcast 并处理溢出。（fold 累加器类型被首个字段类型推断收窄导致 debug 溢出 panic） `R-rust-g7c8bf8`

## performance, plugin-system
- [ ] 写会产出被其他任务/进程读取的共享输出目录的构建任务时，必须禁用缓存 restore 或改用 staging 目录 + 原子 rename 发布；禁止对共享目录做'先删除再重建/解包'的非原子替换。（共享输出目录被构建缓存/并发任务部分覆盖，需禁用共享缓存或改为原子发布） `R-univ-gabb773`
- [ ] 写音频/流式回调时必须以回调参数给出的实际帧数（slice.len() 等）为准，禁止假设固定 buffer 大小或缓存首次拿到的 config 长度。（音频流处理时假设固定缓冲区大小而不使用实际 stream config） `R-rust-g0dde58`
- [ ] 写 unsafe 边界代码时必须在进入循环前显式检查 len()==0 并把长度缓存到局部变量，禁止在 unsafe 内直接使用 len()-1 或裸索引；处理缓冲区时禁止混用来源不同的尺寸字段（src* vs dst*）；对不可恢复的非法输入返回 Result::Err，禁止用 panic 充当错误处理。（unsafe 边界计算假设切片非空且长度不变，空输入或长度不符即 UB/越界） `R-rust-g5b30a4`
- [ ] 写语言解析/高亮/AST 相关代码时，必须区分 language 和 grammar（parser 方言）两个概念，凡是一个语言存在多个语法的（TS/TSX、JS/JSX、C/C++），API 从入口到 Parser 构造必须携带 path/extension；禁止在中间层只传 language 枚举并凭它选语法。新增任何消费 source 的入口必须走同一个 grammar 选择 helper。（同语言多语法（.tsx vs .ts）按扩展名选 grammar，而 API 只传 language） `R-rust-g3e95c2`

## performance, plugin-system, ui
- [ ] 写对象缓存/复用池时，缓存 key 必须包含该对象所属的上下文身份（如 tab id、窗口范围、宿主句柄），禁止只用数据本体指针做全局 key；凡是构造带上下文的句柄，必须在句柄中携带其身份字段并在创建与销毁两侧使用同一套分桶。（跨边界对象引用被缓存时未绑定上下文身份，导致复用失效与 UI 闪烁） `R-rust-g2a370a`

## performance, release
- [ ] 写 Rust 发布产物构建时，strip 等产物裁剪选项必须集中在构建入口（RUSTFLAGS/CI env）注入，禁止同时散落在 Cargo profile 和构建脚本两处依赖 profile 合并生效。（strip 设置写在 Cargo profile 里不生效/不适用时，改用 RUSTFLAGS 环境变量在构建入口控制） `R-rust-g6ecb43`
- [ ] 写依赖工具链隐式行为（constructor、自动注入、隐式链接）的代码时，必须在进程入口显式做兜底初始化，并为核心路径配基准回归测试；禁止把「当前编译器版本会自动处理」当作永久契约。（outline-atomics 需运行时显式启用 LSE，升级工具链后静默回退 LL/SC） `R-rust-gf06746`
- [ ] 写缓存/匹配类配置时必须查证字段是否支持通配符，禁止在只做精确匹配的列表（如 docker cache_from）里放 "*"；凡依赖镜像内联缓存等默认关闭的能力，必须在构建命令里显式传开关（如 BUILDKIT_INLINE_CACHE=1），禁止假设默认行为。（cache_from 配置了通配符 "*" 与 BUILDKIT_INLINE_CACHE，但 BuildKit 实际不生效） `R-univ-g247747`

## performance, release, security
- [ ] 选第三方依赖（尤其 allocator/底层工具类）时必须先查其维护状态与安全告警数据库，禁止为微小体积/性能收益引入已停维护且无补丁版本的 crate；否决依赖时禁止用'换另一个同类小 crate'来修复，应回退到平台默认实现。（引入无修复版本的停维护依赖（wee_alloc）作为体积优化手段） `R-rust-gb11a22`

## performance, release, testing
- [ ] 写性能基准/延迟门禁时必须把一次性 setup 移出计时窗口、用阻塞等待替代轮询；禁止在有 tee/grep 等管道的 CI 脚本里省略 `set -o pipefail`。（Benchmark timing polluted by setup work and pipeline failures swallowed by tee without pipefail） `R-univ-gcd1fc8`
- [ ] 写依赖第三方 CDN/远端 URL 的 import map 时，必须使用 stable 等稳定端点并用 external 显式去重共享依赖，禁止把 CDN 内部版本路径（如 /v122/）当作稳定契约；写 CI 测试命令时必须对远端模块加 --reload（或等价的缓存失效机制），禁止依赖缓存的远端产物得出'测试通过'的结论。（依赖第三方 CDN 的可变 URL 输出，上游改变打包行为导致运行时瀑布式请求） `R-univ-gcbadd6`

## performance, security
- [ ] 写用于'识别/接受某类输入'的正则或启发式时，必须包含区分性锚点（校验位、协议结构、上下文前缀）或配套校验算法；禁止把只校验字符集和长度的宽松模式用作流程的终止/接受条件，宽松规则只能做标注。（纯字符集/长度型正则把解码垃圾误判为已知格式，搜索引擎提前停在错误答案上） `R-univ-g063fee`
- [ ] 在编写针对不可信或无界输入的算法时，必须预先建立索引（HashMap/倒排索引）而不是对每项进行重扫描，并且必须增加显式的每调用成本预算，在预算耗尽时回退到保守/拒绝服务的结果。禁止发布其最坏情况乘积成本（项 × 大小）未被定时保护测试所测试过的每项扫描。（针对不可信输入的 O(n*m) 无界算法路径需要基于预算的回退机制） `R-univ-g30471f`
- [ ] 写'每条目复制字符串'的代码（id、诊断消息、日志）时必须为该类输出设置独立的字节预算并在复制前计费；禁止把未截断的用户可控文本直接拼进循环内产生的消息或标识符。实现截断/采样时必须保留被丢弃条目的最高严重性，禁止让限流改变原判定结论。（每子项复制的诊断/标识符文本没有独立字节预算，恶意小输入可放大输出与内存） `R-univ-g108a21`
- [ ] 写 WASM/体积优化代码时，引入任何小众优化类 crate 前必须先查 RUSTSEC/维护状态；对无补丁版本的 critical advisory 禁止尝试版本升级，唯一正确动作是移除依赖。（默认启用已停止维护、含 critical advisory 且无补丁版本的 wee_alloc） `R-rust-g6b95ab`
- [ ] 写对大输入做文本扫描/正则匹配的脚本时，必须显式设置 locale（如 LC_ALL=C）而不是继承用户环境；禁止假设环境变量默认值对所有输入规模都无害，且启用前必须验证所有模式的编码假设（含非 ASCII 字符类时禁用字节匹配）。（文本处理工具在 UTF-8 locale 下逐字节解码大输入，导致数十倍性能回退） `R-univ-g02fc03`
- [ ] 写任何调用 C/FFI 解析器处理不可信输入的代码时，必须在 parse 之前加一个纯 Rust 的输入复杂度预检（深度/大小估算），禁止假设解析库会把病态输入作为可恢复错误返回。写进程退出相关的测试断言时，必须检查 signal 与 exit code 两者，禁止只用 status.success()。（解析器必须先做输入复杂度守卫，否则语法本身的 C 代码会 abort 整个进程） `R-rust-g4c2e95`
- [ ] 写 `offset + size <= limit` 这类边界检查时必须显式处理无符号下溢（checked_sub / carry flag 检查 / 先验证 offset < limit），禁止直接用 wrapping 加法的结果做上界比较。（零尺寸内存的边界检查漏掉下溢：LEA 免标志位比较绕过了 carry trap） `R-rust-g9b4a4e`
- [ ] 写一次性调整栈指针超过一个内存页的代码时，必须逐页触碰（写一个字）到当前页，禁止假设后续线性写栈会自然触碰 guard page；凡是 SP 发生跳跃的位置（red zone、调用槽、跳板、返回值区）都要走同一个 probe 封装函数，禁止散落手写 sub sp。（大块栈分配未逐页触探，跳过 guard page 导致栈溢出变成段错误） `R-cpp-g7f07bf`
- [ ] 写边界/范围检查时必须对减法先判断下溢或用带溢出检测的运算显式分支（checked_sub、Condition::Carry 等），禁止把 `x - n` 的回绕结果直接送去比较；边界检查必须用退化输入（零大小、零长度）显式验证。（JIT 边界检查用 LEA 隐式回绕，零页内存可整数下溢绕过 OOB 检查） `R-cpp-g291657`
- [ ] 生成多步指令序列或就地更新代码时，必须假设目的位置可能与任一源位置别名，先把活跃输入拷贝到独立临时位置或推迟 dest 的首次写入到序列末尾；禁止在中间步骤写 dest 后继续读取未受保护的源。同时扩容临时寄存器池前必须验证最坏情况（全部溢出）下的寄存器需求。（目标寄存器与源寄存器别名时未保护输入，多步指令序列中途破坏操作数） `R-rust-g0a8d25`
- [ ] 写 FFI 绑定需要跨布局指针转换时，必须停在裸指针层直接传递给 API，禁止用 `&mut *ptr` 临时解引用来制造可变引用以绕过编译器或 linter 警告。（为消 clippy 警告把共享指针强转成 &mut 引用，掩盖了可变别名问题） `R-rust-g44d78b`

## performance, security, storage
- [ ] 在编写递归遍历/循环检测时，必须定义相对于全局文件系统（而不仅仅是已访问的子树）的“循环”，并在启用 follow-links 时保持根目录祖先链的活跃。禁止在比较集中盲目截断到达搜索根目录的循环检测链条。（环检测只在搜索根以下的祖先中查找，导致 follow-symlinks 递归遍历跳出搜索根进入文件系统其余部分） `R-rust-g9694d1`
- [ ] 写解压/反序列化代码时，必须为每个缓冲按其已知结构（元素数 × 定宽）推导精确的 inflate 上界，禁止把全局最大 cap 套用到所有缓冲或先解压后再校验长度。使用带上限参数的 capped 解压 API，禁止无上限解压不可信输入。（解压缓冲一律用全局上限，未按列的实际定宽收紧，攻击者可用小损坏帧触发 GB 级分配） `R-rust-g5d356f`

## performance, security, ui
- [ ] 写'周期性全量刷新并覆盖缓存'的代码时，必须区分哪些字段是高权限/一次性窗口期采集的不可再生数据，并对它们做带身份校验的保留-回填（live 数据优先），禁止在运行时环境可能降级（drop privileges、沙箱化、失去文件访问权）的系统里无条件用低可见度的刷新结果整体覆盖旧状态。（权限降级后的周期性全量刷新会覆盖启动时已有的进程归属信息） `R-rust-g8c8523`

## performance, storage
- [ ] 写 count(*)/sum 等聚合用于统计'结果集条数'时，若内层查询含 GROUP BY/DISTINCT，必须先包子查询再在外层聚合；禁止在多条分支里各自实现同一 SQL 变换而不抽公共函数——一处修复必须同步到所有方言/条件分支。（count(*) 与 GROUP BY 组合时未包子查询，聚合语义错位） `R-univ-gafde1b`
- [ ] 写'是否新增/是否变化'判定时必须比较集合成员身份而非数量，禁止把集合先用 count/sum 聚合成标量再做大小比较；增量缓存逻辑必须配一条与冷构建对齐的 parity 守卫测试，禁止只测单方向（只增不减）的用例。（增量 diff 判定用计数而非集合身份：同换不同实现被误判为'未新增'） `R-rust-g8c51db`
- [ ] 写增量缓存/失效逻辑时，触发条件必须表达"语义事实在前后状态间的差异"（如定义计数、哈希对比），禁止把"对象属于改动集合"直接当作失效依据；修 parity 类 bug 时，为"编辑但不改变语义"的场景补一条 guard 测试。（增量失效判定用"改动文件定义了什么名字"而非"本次新增了什么定义"，导致无关编辑过度失效） `R-rust-gbad86e`
- [ ] 写基于图/引用计数的排序或预算分配时，必须在 teleport/先验层按节点类别（测试 vs 生产）加权，禁止让测试文件与生产代码同权参与排名。识别测试文件只用路径约定，禁止按文件名直接匹配生产辅助模块。（测试文件不降权导致 PageRank 被测试支撑代码霸占索引预算） `R-rust-g3f1c54`
- [ ] 写批处理推进/游标前进逻辑时，必须假设进度点与有效数据之间存在任意宽的空洞（回滚、删除、占位），窗口起点必须定位到第一个有效行；禁止用 progress_point + N 作为扫描起点并假设区间非空。（批处理窗口从游标起点开始，被回滚事务留下的空洞卡住进度） `R-univ-g3e0951`
- [ ] 实现 trait 时若要转发/复用底层类型的同名方法，必须先核对目标 trait 方法的契约语义（单位、含义），不一致就禁止转发，宁可用默认实现；涉及 size_hint、len、count 等计量类方法时尤其要写断言“hint 与实际产出一致”的回归测试。（Stream 实现的 size_hint 被错误地转发为字节计数，语义是“元素个数”） `R-rust-g18b21e`
- [ ] 写文件遍历/扫描器时，必须在 follow 或 canonicalize 符号链接之前完成 ignore/dependency 过滤判定，禁止先解析目标再判断是否需要；判定目录属性时禁止用通配的 { .. } 解构丢弃 is_symlink 等判别字段。（扫描器在判定忽略之前就急切 canonicalize 符号链接，导致跟踪 pnpm 依赖链接并重复索引） `R-rust-g562252`
- [ ] 写从 /proc、/sys、内核 API 或第三方系统读取数值型 limit 的代码时，必须假定可能存在『unlimited 哨兵值』（接近类型上限的巨大数），先用真实物理总量 clamp 再做算术；禁止直接对原始读取值做 saturating_sub/min 等运算。同一语义规则第二次用到时必须抽成带单测的纯函数。（cgroups 哨兵最大值被当作真实 limit 参与运算导致 swap 上限溢出/错误） `R-go-g89d6c4`
- [ ] 写缓存/去重 key 时必须用规范化后的 Display 值拼接，禁止用 {:?}/Debug 格式化 Option、枚举或字符串字段；修 bug 时必须把同一 pattern 内所有同类用法一起改，禁止只改报错的那个字段。（缓存 key 用 Debug 格式化 Option 导致 key 不稳定，且只修了一个字段） `R-rust-g6795a2`
- [ ] 写目录递归遍历（搜索/扫描/统计）时必须复用已有的剪枝谓词或抽成共享构造器，禁止为每个工具重新手写 WalkDir 循环。写 filter_entry 谓词时必须放行 depth()==0 的根条目，禁止让根目录名字匹配排除规则。（grep_search 未剪枝重目录且 WalkDir 剪枝函数误杀搜索根） `R-rust-g6ef9d5`
- [ ] 写 SQLite external-content FTS5 时必须在打开时执行 integrity-check(rank=1) 并把不一致映射为可重建的损坏错误，禁止假设索引与内容表一致；写带 limit 的排序/过滤查询时必须用 O(limit) 有界堆或 SQL 端 LIMIT，禁止全量收集后再 truncate。（SQLite FTS5 external-content 索引与内容表缺乏一致性校验，且删除/搜索路径无界物化整表数据） `R-rust-g313dfa`
- [ ] 写任何"先写临时文件再落盘/合并"的逻辑时，必须把临时文件大小与最终产物大小视为同量级，并对临时目录所在卷做剩余空间检查或提供可配置位置；禁止把临时路径硬编码为固定的 app-data 或目标目录而不考虑卷容量与速度的权衡。修改资源放置策略时，必须同步更新所有读取和清理该资源的路径，禁止只改写入端。（临时文件写到隐式位置，忽略目标盘的容量约束） `R-rust-ge4c073`
- [ ] 写遍历/求和逻辑时必须基于语义本质属性过滤并用 min/max 计算范围，禁止用衍生特征（如“有执行权限”）代替本质属性，禁止用 skip_while/take_while 假设元素连续有序。为 trait 提供带默认实现的方法时，禁止让默认实现退化为另一个方法（如 is_load 默认等于 is_code），必须留出平台差异的表达空间。（把“可执行段”当作“可加载段”导致库长度与加载地址计算错误） `R-rust-g64b510`
- [ ] 写 catch_unwind/fallback 恢复路径时必须保留并检查兜底调用的 Result，再决定是否执行日志、指标、状态写入等副作用；禁止用 unwrap_or_else 吞掉兜底结果后无条件执行『归因/记录』类副作用。（Fallback 兜底路径里，把「兜底被执行过」当成「兜底成功证明了原判断」，副作用在结果未知时就执行） `R-rust-g422d90`
- [ ] 写跨记录/紧凑缓冲区的子串搜索时，必须对每条命中同时校验起点和终点（含边界哨兵字节）都落在同一条记录内，禁止只校验起点或信任 find_iter 的非重叠推进——拒绝一条命中后必须从命中起点+1 手动续扫。（跨记录的 memmem 命中未按记录边界校验尾部，且重叠命中被静默吞掉） `R-rust-g20a439`
- [ ] 写崩溃恢复/降级逻辑时，必须把'资源已损坏'的状态记录在资源入口处供所有访问路径检查，禁止只在个别调用点包裹 catch_unwind 而让其他路径继续访问同一资源；吞掉 panic 前必须确认 panic 确实来自被保护区域，否则应 resume_unwind。（catch_unwind 只保护主索引路径，panic 后的降级路径再次触碰索引导致整个进程崩溃） `R-rust-g162098`
- [ ] 写分批/合并/流式处理时，峰值资源预算必须把操作的输出（新打开的 fd、新分配的 buffer）计入，禁止只按输入数量设上限；写 large buffer 转换时优先消费 self（into_*）边拷边释放，禁止对大结构先 clone 再 concat。（资源上限只按输入计数，漏掉了操作自身产出/拼接过程持有的那份） `R-rust-g41ce88`
- [ ] 写 FFI 绑定时必须遵循 C 库约定：函数返回 -1/NULL 才是失败，错误码一律通过 errno / last_os_error() 读取，禁止把文档中的 errno 常量直接与 C 函数返回值比较；调用接受'元素个数'的容器 API 时禁止把字节数直接传入，必须先除以元素大小换算。（sysctl ENOMEM 必须查 errno 而非返回值，且缓冲区大小换算单位要正确） `R-rust-g430e92`
- [ ] 写 FFI 绑定时必须把每一个会被被调方写回的参数声明为 *mut 并先初始化本地变量；禁止用 Vec::as_mut_ptr()+set_len 冒充 C 函数通过 out 指针移交的缓冲区；凡 C API 文档写明需要 free/deallocate 返回的内存，禁止只用 Rust 的 Drop/Vec 管理。（FFI out-参数误用容器内部指针：把内核写入的缓冲区当成自己的 Vec，且漏掉 vm_deallocate 导致泄漏） `R-rust-ga95df2`
- [ ] 写『保留最近 N 条』的清理逻辑时，禁止用全局自增主键减 N 得到阈值；必须在过滤维度（租户/队列/用户）内部按行数取截止点，并写一个多实体共享存储的测试验证每个实体都保满 N 条。（按全局自增 id 窗口做容量修剪，多租户/多队列共享表时每租户只保留一小份配额） `R-univ-g950422`
- [ ] 写文件内容缓存键时必须包含一个常规复制/解压工具不会保留的字段（如 ctime）或直接校验内容指纹，禁止只用 (path, mtime, size) 断言'内容未变'；设计快速缓存路径时必须与慢路径的内容校验语义一致，禁止 fast path 绕过已有的 staleness 检查。（缓存键用 mtime+size 当文件身份，cp -p/rsync 可伪造两者导致脏命中） `R-univ-g3b7d40`
- [ ] 写缓存命中/失效判断时必须与缓存写入时使用完全相同的派生值（同一个变量，而不是各自重新计算），禁止拿原始输入去和已加工的存储字段比较；凡遇到 A + K 与 K + B 交叉比较要立刻怀疑坐标系不一致。（重映射判断中 offset 与已含 header 的 buffer.offset 坐标系不一致，导致误判 need_remap） `R-rust-g76cbbb`
- [ ] 写文本索引、tokenizer、搜索或任何字符处理逻辑时，必须为多脚本（拉丁带变音符、西里尔、CJK）分别设计行为并写测试；禁止只用英文/ASCII 样例验证后即认为处理逻辑正确——静默退化的算法比报错更危险。（文本索引/搜索的默认 tokenizer 隐式假设拉丁文字，对 CJK 与非拉丁文字静默失效） `R-rust-gd5483b`
- [ ] 写按字节解释整数的位技巧（leading_zeros/trailing_zeros、移位、from_ne_bytes）时，必须显式使用 from_le_bytes/from_be_bytes 固定字节序，禁止用 from_ne_bytes 或裸内存转译并只在开发机架构上验证；优化型扫描代码必须至少跨一个异字节序目标（如 powerpc64、s390x）跑过测试。（位扫描逻辑依赖小端字节序，BE 平台上语义反转） `R-rust-g5c34cb`
- [ ] 写"读取被索引/被序列化过的文件"的代码时，必须复用与写入端相同的解码入口（封装成命名函数），禁止在消费方直接调用 read_to_string 等裸 I/O API 绕过解码语义。（Indexer 与读取端对非 UTF-8 文件的解码方式不一致，字节偏移全部错位） `R-rust-gd4852e`
- [ ] 写 CQRS/event-sourcing 代码时必须在命令完成语义中明确读写一致性（同步投影或显式等待投影）；禁止把'事件已发布'当作'数据已可读'。（CQRS 读模型未保证 read-your-writes） `R-univ-g0207ef`
- [ ] 写缓存/热路径数据结构时必须存储最小原始数据类型（定长数组、整数等 Copy 类型），禁止在缓存中存储 hex/base64/JSON 等派生字符串表示；序列化推迟到输出边界。（LRU 缓存内部存储使用带堆分配的 String，应在边界序列化而非缓存派生表示） `R-rust-g1660f2`
- [ ] 写二分查找定位元素后修改集合时，必须先验证命中元素确为目标（比较 key 相等），未命中必须走显式的插入/跳过/报错分支；禁止把 lower_bound 返回的"插入位置"直接当作"已存在的元素"覆写，禁止让未命中路径静默 fallthrough 到写操作。凡维护派生元数据（如 lastTimePoint），任何插入/删除路径都必须同步更新且只允许单调前进。（二分查找命中后直接覆写：未验证找到的行确实是目标时间点，导致静默删除相邻真实数据） `R-univ-g7f9bc8`
- [ ] 写缓存时必须让 key 等于 get() 入参的完整业务键（为其实现 Hash/Eq），禁止从复合输入中手动拆出单个字段当 key；写平台专属代码时必须在 CI 中对该平台跑编译+测试，禁止只在主力平台验证。（缓存键用单字段 pid 代替完整业务键，导致不同协议/端口的监听互相覆盖或串缓存） `R-rust-g1d8bba`
- [ ] 写参数归一化（把 None/默认值填充进参数变量）时，必须在改写前保存原始值或用独立的新变量承载归一化结果，禁止在原参数变量上就地覆盖后仍依赖'用户是否传了该参数'的语义做分支判断。（边界哨兵变量被就地改写导致区间上界判断失效） `R-univ-gce7f41`
- [ ] 写传感器/外部数据源的失败处理时，必须按错误码区分'瞬时失败'与'身份失效'，瞬时失败只降状态不清缓存、不做长退避；禁止把任何一次读数失败当成设备永久消失来清除缓存、历史或底层读取句柄。（瞬时读数失败被当作永久故障：一次失败就清除缓存值、历史并切换到长退避，导致传感器无法恢复） `R-rust-g09d1a3`
- [ ] 写数据迁移或脚本直接修改被缓存/快照消费的数据时，必须在同一变更中显式 bump 缓存版本或失效缓存；禁止假设派生物会自动感知源数据变化。（直接改数据/规则时忘记失效派生物缓存（sitemap 按 revision 缓存未被更新）） `R-univ-ge5dca1`
- [ ] 写任何持久化缓存/历史表时必须同时定义删除路径（TTL 或行数上限），并把清理放进与写入相同的写事务；禁止只写 INSERT/UPSERT 而不做有界清理。凡是本地存储（尤其闪存设备），新表默认要回答『谁来删它、何时删』。（本地持久化缓存缺少保留期/上限清理，写入路径无限增长直到存储耗尽） `R-rust-gb56309`
- [ ] 写批量清理/GC 循环时必须逐条 try-catch 隔离失败并在循环结束后聚合抛出，禁止让单条记录的异常中断整批；对会重复执行的失败清理必须记录失败状态并做指数退避，禁止每周期无条件重放。（清理循环中单条记录失败会饿死其余记录的重试） `R-univ-gf1536b`
- [ ] 写基于外部可变数据源的缓存/裁决 marker 时，必须给它加过期时间并在读取路径上检查过期（过期即视为 miss 以触发重检）；禁止把一次性查询结果写成永久有效的事实，禁止只在写路径加重检而读路径仍然命中短路。（一次性判定的缓存裁决（placeholder/miss marker）缺少失效与重检机制，导致外部状态更新后缓存永远陈旧） `R-rust-ga594a5`
- [ ] 写 FFI 调用时，凡契约要求调用方释放（deallocate/free/卸载）返回的内存或资源，必须立即用 RAII guard 包裹，禁止让原始指针在多条 return/panic 路径上裸奔；禁止以'函数会正常返回'为由省略释放调用。（调用返回'需调用方释放'缓冲区的 FFI 函数后必须显式 vm_deallocate） `R-cpp-g2d5260`
- [ ] 写『先在大范围搜索、再把结果截断到小子范围』的代码时，必须把搜索范围裁剪到截断上界之内；禁止在循环体内对剩余输入做无界 find/scan/index 这类全量搜索，除非匹配点能影响结果。修复复杂度回归时，必须补一个断言缩放比例（输入翻倍→耗时约翻倍）而非绝对时间的回归测试。（在更大范围上搜索却把结果 clamp 到更小子串：无谓扫描导致隐性二次方复杂度） `R-rust-gaea777`
- [ ] 写 FFI/手动内存管理代码时，释放任何指针/资源后必须立即把它和对应的所有权标志置为安全默认值，再做可失败（?/try/unwrap）的后续操作；禁止在 free 与重赋值之间插入可提前返回的调用。（FFI 手动释放后未置空指针，失败路径留下悬垂指针（use-after-free）） `R-rust-g8f58e3`
- [ ] 写 reset()/clear() 等生命周期方法时必须重置所有可变状态字段（优先用 *self = Default::default() 整体重置）；给结构体新增状态字段时禁止只改使用处而忘记同步更新 reset。（reset() 必须重置全部可变状态，遗漏一个字段就是残留状态 bug） `R-rust-ge4ff8e`
- [ ] 写长期运行的资源 writer/collector 时必须把"可恢复的容量上限"与"不可恢复的写入失败"建模为不同的状态并暴露查询属性（如 limit_reached），采集侧必须捕获上限类异常后停止写入并保留已有数据；禁止让 __exit__ 仅凭"有无异常"决定 finalize 还是丢弃。（资源 writer 达到格式上限后未进入终态，继续写入或 finalize 会抛错丢数据） `R-python-g501028`
- [ ] 写长期运行的进程/守护进程时，任何从数据库或事件流填充的内存集合必须同时有加载过滤（时间窗或数量上限）和运行期淘汰路径；禁止只 insert 不 trim 的无界 map。（长期运行进程中无界增长的内存集合（DNS 主机名堆积）） `R-rust-g20c50c`
- [ ] 写数据库范围查询时必须先确认表主键排序与查询条件的匹配关系；凡是不匹配（按 A 排序、按 B 过滤）的查询，禁止用 first()/next() 全表遍历过滤，必须优先使用现有索引表或 seek 到最小前缀再扫描局部。（数据库查询用全表逐条扫描代替先查专用索引，导致历史查询性能塌方） `R-rust-gaff4b5`
- [ ] 写数值解析/反序列化时，必须从原始字节串按目标类型一次性解析，禁止用宽类型（f64）解析后再 `as` 强转到窄类型（f32）；当精度敏感时宁可重复解析输入原文，也不要信任中间表示。（f64→f32 中间转换造成 off-by-one ULP 精度损失，应按目标类型直接解析原始字符串） `R-rust-g1a0bdd`
- [ ] 写迭代器/流收集代码时，元素是 Result 就必须用 collect::<Result<_,_>>() 或 try_collect 向上传播，禁止用 filter_map(|r| r.ok()) / .ok() 静默丢弃错误；确要跳过坏项时必须显式记录日志。（filter_map(|r| r.ok()) 静默吞掉行级错误，必须用 try_collect 传播 Result） `R-rust-g26d6ef`
- [ ] 写多路径共享的时间序列/键值合并逻辑时，必须把『排序+去重+冲突胜者』抽成单一命名函数供所有读写路径调用，禁止在各处内联 sort 或比较器并各自注释冲突语义；凡用元数据（min/max/计数）做估算或剪枝，必须先显式检测并处理条目重叠的情况。（多路径合并时间序列时只排序不去重，且等时间戳的胜者语义在各查询路径间不一致） `R-rust-gc0fed4`
- [ ] 写数值聚合/序列化时必须先识别协议中的哨兵编码（NaN payload、特殊位模式），所有读取同一数据的路径必须用同一个谓词统一过滤；禁止只修一条路径或散落魔数比较。（窗口聚合把 Prometheus stale-marker NaN 当成普通样本） `R-rust-g7c52a4`
- [ ] 写'按 key 合并/排序数据流'时必须把等值 key 的胜负语义抽成一个共享的 sort+dedupe 函数供所有读写路径复用，禁止在各处手写 > / >= / rank 比较来内联决定相等时的取舍；凡是用元数据/计数做预算或估算的路径，必须显式验证'key 唯一'这个前提，前提可能被乱序或重叠写入打破时禁止依赖元数据。（重复时间戳合并语义不一致：sort 不去重 + 各路径 tie-break 方向相反） `R-rust-gc515cb`

## performance, storage, testing
- [ ] 写惰性/缓存包装类型的访问器时，必须枚举并处理所有内部状态变体（含未解析态），禁止用 unreachable!/unwrap 把单一状态当成唯一不变式；任何 unreachable 都必须有测试证明对应路径确实不可达。（惰性视图 Deref 只覆盖已解析状态，Raw 态首次访问 panic） `R-rust-g9bc024`
- [ ] 写涉及时间戳的代码时必须显式声明并统一单位（类型/常量/唯一换算函数三选一），禁止在不同组件里各自直接调 now()/SystemTime 并以裸 i64 传递；写入路径必须加数量级或时间窗 sanity check，禁止让毫秒/秒混淆静默入库。（时间戳单位不统一：基准工具写毫秒、存储端按 epoch 秒入库，数据静默失真） `R-rust-g127a8b`

## performance, storage, ui
- [ ] 写缓存/渲染键时必须把'内容身份'与'布局或主题参数'拆成独立指纹，禁止把复合 hash 直接当作内容标识暴露给失效逻辑；连续交互（拖拽/缩放/resize）路径必须复用已加载状态并在 settle 后补渲染，禁止每次几何变化都触发重查询。（缓存键用含布局参数的复合指纹做内容标识，导致 resize 触发整段重查/重渲染） `R-rust-g32fff2`
- [ ] 写「预览/列表/详情」类 UI 和对应的查询命令时，必须对所有数量维度（条目数、单条大小、总字节、DOM/表格规模）设显式预算上限，并在截断时返回 truncated 标志告知调用方；禁止无边界地遍历文件系统或 map 渲染全部条目。写渲染/比对类组件时，必须先做 O(1) 的规模门槛检查再进入 O(n²) 计算，禁止同步 mount 大量重型子组件。（未加边界的全量渲染/全量读取：预览组件必须对数据规模设预算上限） `R-react-g0505cf`
- [ ] 写'事件驱动的刷新/预取/预览'逻辑时，必须为每条独立触发通路维护对应的去重锁（或 force 旁路），并在目标切换点显式释放锁；禁止在事件处理器里无条件触发昂贵 IO（网络挂载、子进程、全量扫描）。（预览/异步刷新状态缺少目录级锁，重复 peek 触发对无变化 mount 的反复刷新） `R-rust-g080b51`

## performance, testing
- [ ] 写二进制/事件协议解析时必须把'id→元数据'的映射抽成纯函数并用表驱动测试钉死每个分支和魔法偏移量；禁止把字段偏移、查表判定内联进回调/线程体或分散重复查询。（把二进制协议解析/分类逻辑内联在回调里，魔法偏移量不可单测） `R-rust-g577f36`
- [ ] 写基准/压测/健康检查等'前置流量'逻辑时，必须把目标系统的超时、限流等约束作为条件或参数，禁止无条件执行 warmup 之类的固定仪式性阶段。（基准测试的 warmup 阶段未考虑严格超时的 broker，预热请求被超时判为失败） `R-rust-g356b3d`
- [ ] 写涉及异步初始化组件的时序测试时，必须在测量/断言前显式等待组件收敛（带超时的 poll-until-idle 循环），禁止假设初始化已在测试开始前完成。（异步初始化未在测试前收敛，导致断言时序依赖平台速度） `R-rust-g92c667`
- [ ] 修改任何公共 API 签名时，必须用 `--all-targets`（或等价命令）编译 benches/examples/tests 等所有 target，禁止只跑主测试套件就宣称重构完成。（公共 API 变更后基准测试代码未同步更新导致 benches 编译失败） `R-rust-g999ccf`
- [ ] 写 benchmark 时，所有元数据（b.bytes 等）必须从被测数据派生（x.len()），禁止手抄魔法数字；改动了数据或 API 的 PR 必须跑 `cargo check --benches`，禁止假设 bench 会被默认构建覆盖。（基准测试代码引用不存在的变量且硬编码字节数，长期未被编译导致腐烂） `R-rust-gfa7bf0`
- [ ] 写读取 OS/硬件指标、外部库返回的浮点数时，必须先用 is_finite() 和范围检查归一化再入结构体；禁止把平台 API 返回值当作天然合法直接透传。（系统指标读取未过滤 NaN/负值，直接透传给上层） `R-rust-g92dd93`
- [ ] 写基准或混沌测试时必须固定并记录每组受到的扰动/负载总量（自变量），禁止用被测系统的完成进度或性能作为终止条件；对照实验必须包含一个已知有 bug 的 control，防止检测规则本身失效。（实验结束条件与被测性能耦合导致故障暴露量不均，跨组对比失真） `R-univ-ga89a4f`
- [ ] 做破坏性 API 改动时必须让 CI 编译所有 targets（--all-targets，含 bench/examples/tests），禁止只验证主二进制或库本身；给库加全局 escape hatch（如静态 AtomicBool）时必须保存并恢复旧值，禁止硬编码 set(true) 不还原。（API 重构后基准测试未同步更新，且测试代码需绕过带全局状态的被测库） `R-rust-gb82386`
- [ ] 给库 API 引入隐式守卫/上下文要求时，必须全仓搜索（含 bench、tests、examples、bin）适配每一个直接调用点；禁止只修库内部路径就宣布修复完成。（Benchmark code must opt into codec safety allowlist like production code） `R-rust-g7817a0`
- [ ] 写按类别聚合/统计的解析器时，必须为所有无法识别的输入设置显式兜底桶并保留样本；禁止在统计循环里用 continue/空 else 静默丢弃不匹配的行。（解析器在无匹配时静默丢弃输入而非汇总为'未分类'桶） `R-rust-g71597e`
- [ ] 写断言全局/单例状态（metrics exporter、全局缓存、共享 registry）的测试时，必须在同一测试内先自己制造该状态；禁止让测试依赖同套件内其他测试的副作用。凡是'测试在 -nextest/--test-threads=1/并行模式之间结果不同'的写法都视为 bug。（断言全局 metrics 导出器输出却未先写入样本，依赖测试执行顺序/进程隔离） `R-rust-gf8b65c`
- [ ] 写 before/after 性能或正确性对比时，必须把 before 基线固化为不可变快照（文件/常量），禁止在同一代码路径或同一 commit 里动态重算基线或修改基线。（"before/after" 对比优化效果时改动了基线本身，导致对比不再是 like-for-like） `R-univ-g7a7b7b`
- [ ] 写性能/复杂度契约的测试时，必须优先断言可计数的结构属性（访问次数、迭代范围、调用次数），禁止用墙钟耗时+阈值倍数做断言，除非时长远大于噪声且已做统计处理；禁止为了让'时长可测'而构造大 fixture，那说明测的是错误属性。（用墙钟耗时比值断言性能，改为计数结构属性） `R-univ-g1791f0`

## performance, ui
- [ ] 写给 LLM/人消费的摘要输出时必须剔除可从上下文推导的重复信息（如行前缀里已有的路径），并对不完整的索引显式标注 PARTIAL 并指明回退动作（grep），禁止为'字段绝对完整'而重复渲染冗余前缀。（为满足结构化字段而在展示层重复可推导信息，导致 token/输出膨胀一倍） `R-rust-g69128c`
- [ ] 写解析带单位数值字符串的正则时，必须支持可选符号、前导点小数（如 '.5s'、'-0.5ms'），并给解析结果配表驱动测试；凡是从 quantity/parseQuantity 类函数拿数值做时间或尺寸运算，禁止假设单位固定，必须先按 unit 换算。（quantity() 正则只匹配整数，小数与秒单位被静默截断） `R-univ-g628117`
- [ ] 写事件驱动的渲染循环（TUI/GUI/game loop）时必须在循环体开头放置最小帧间隔 pacer（用 saturating 计时避免超时追赶时累积延迟）；禁止让重绘频率直接由事件到达频率决定。（事件驱动主循环缺少帧率上限导致 CPU 空转重绘） `R-rust-gf1475e`
- [ ] 给一组元素布局时禁止把所有成员赋到同一个共享锚点坐标，必须按网格/力导向等方案生成互不重叠的组内偏移。在碰撞/重叠解算中使用缓存 box 时必须与实体 live 坐标核对（中心漂移超阈值即 recenter），禁止直接信任陈旧快照；高频事件（pointermove/resize）里禁止执行 O(n²) 全量布局或全量重建，重活必须延后到交互结束并做空间分桶。（同组节点共享一个落点导致布局坍缩为一点） `R-univ-gd2418a`
- [ ] 写 Windows Win32/winit GUI 事件循环时，必须意识到 WM_TIMER 优先级低于 WM_PAINT：连续重绘的应用在 RedrawRequested 前必须手动泵到期的 WM_TIMER，否则依赖定时器的输入（触摸板惯性等）会饿死；禁止假设消息循环会公平分派所有消息类型，也禁止只用非 Windows 环境验证跨平台事件循环行为。（Windows GUI 事件循环中 WM_TIMER 因 WM_PAINT 优先级更高而饿死，必须在每次重绘前手动分发到期定时器） `R-cpp-gd6af14`
- [ ] 写跨平台事件循环/渲染循环时，必须检查宿主平台是否有'仅在线程空闲时才派发'的低优先级消息（如 WM_TIMER），若有且动画会连续重绘，必须在每次 repaint 前主动派发到期消息；禁止假设平台消息会自动及时到达。（自绘循环里优先级低的定时器消息会被持续重绘饿死） `R-cpp-gc01b61`
- [ ] 实现任何'可见/加载范围受限'的渲染优化时，必须让交互（点击、编辑、拾取）的有效性判定复用同一个 bounds 来源并在范围变化时重算；禁止仅凭屏幕投影或指针坐标判定输入有效。（交互有效性判定未与可见/加载边界同步，产生隐形编辑） `R-rust-g572c36`
- [ ] 给短寿命/可重复创建的对象订阅长寿命事件源时，必须在生命周期开始和结束处成对写 on/off（或提供 dispose 统一退订）；禁止只在构造/初始化时订阅而不写退订路径。（Event listener registered in constructor but never removed leaks sorter instances with frame Document） `R-univ-gf0a38b`
- [ ] 写展示/聚合逻辑时必须把读数的来源标识（设备 ID、实例索引）与数值一起传递到最终展示单元，禁止只用来源 ID 做 any/exists 布尔过滤后丢弃；多实例标签必须按实例数量分支，单实例时保持原有文案。（GPU 功率读数丢失采样来源的适配器身份，多 GPU 下 watts 张冠李戴） `R-rust-g7397bf`
- [ ] 写渲染/布局代码时，一个元素的占位高度必须只有一个权威来源（由内容产生并随数据携带），禁止在渲染推进处用原始尺寸重新计算；向下游传递事件时禁止丢弃会影响布局的源信息（如尾随空行、换行模式），宁可加字段也不要靠下游猜。（布局推进高度与渲染内容分别计算，导致源文档尾随空行丢失/错位） `R-rust-g33c041`
- [ ] 写 TUI 元素滚动/裁剪逻辑时必须用支持 signed 偏移的库原语（如 SlicedImage + SignedPosition），禁止用 u16 的 saturating_sub 手工计算裁剪矩形；写渲染组件时禁止在解析/构造期就初始化依赖视口尺寸的协议，必须推迟到首次拿到真实宽度时惰性初始化，且只初始化一次并加守卫测试。（TUI 图片组件在解析期用猜测尺寸初始化协议，并把终端裁剪手工算在渲染层） `R-rust-gb8e6f2`
- [ ] 写渲染/热路径代码时必须把只依赖环境的探测结果和派生编码缓存起来（memoize 一次、惰性构建），禁止在每帧或每元素循环里重复查询能力或重新编码派生数据；视口裁剪用 clip 实现，禁止用重新缩放模拟。（渲染热路径中逐元素重复探测终端能力并重新编码图像） `R-rust-g10140c`
- [ ] 写去重/缓存 map 时必须在执行有副作用的操作（insert、append、写文件、发请求）之前先检查 map，禁止只写入标记而不读取判断；任何 Map/Set/dedup 结构若只有赋值没有查询，视为死代码或 bug。（缓存/去重 map 标记与实际副作用脱节，导致重复插入） `R-univ-gd12772`
- [ ] 写常驻挂载的浮层/覆盖层组件时，必须为空内容状态提供早退（不挂载、不注册 deferred），禁止空态也返回 Some(deferred(...)) 之类的占位挂载。当某组件状态被用作全局信号（窗口合成、命中测试、渲染决策）时，必须写守卫测试断言空闲态下该信号为默认值。（常驻浮层无条件挂 deferred 绘制导致空闲窗口 has_deferred_content 恒真，下游按需 cloak 退化为永久 cloak） `R-rust-gd51e83`
- [ ] 写 clamp/数值约束时必须使用固定边界常量，禁止把当前值混入 clamp 区间构造动态边界；写 GUI 失效调用（queue_draw/invalidate/requestUpdate 等）前必须确认框架是否已由 allocate/resize/属性变更自动触发重绘，禁止在同一更新路径上叠加冗余重绘调用。（缩放 clamp 错误地夹住相对当前值的区间，且在已有重绘触发的路径上多余调用 queue_draw） `R-rust-g02f170`
- [ ] 写按相邻行/列配对处理的算法时，必须在函数入口对维度 < 2 的情况显式早退或守卫；禁止假设调用方传入的缓冲区满足算法的隐式最小尺寸。（逐行混合/差分算法未处理最小尺寸输入导致 panic） `R-rust-gccd239`
- [ ] 写'响应式数据更新后立刻驱动 DOM 动画'时，必须用框架提供的 post-patch 同拍原语（或统一的 afterPatch helper），禁止叠用 $nextTick + requestAnimationFrame 的多重延迟组合去'猜'渲染时机。（DOM 同步动画用 $nextTick + requestAnimationFrame 起跑，时机依赖渲染管线，首帧竞态闪烁） `R-univ-gc1ab86`
- [ ] 写 Tauri 命令时必须给任何包含系统调用、文件遍历、子进程或可能等用户交互的命令加 #[tauri::command(async)]；禁止把耗时 IO 写成默认同步命令。（Tauri 同步命令阻塞 UI 线程：耗时操作必须声明 #[tauri::command(async)]） `R-rust-gf832e2`
- [ ] 写 vTaskDelay/xTaskDelay 等以 tick 为单位的调用时，必须先确认 CONFIG_FREERTOS_HZ 并用常量换算（如 delay_ms 封装），禁止把毫秒类 API 的魔法数字直接抄进去。（vTaskDelay 参数是 tick 数不是毫秒数，写死单位换算值导致轮询延迟放大） `R-cpp-g5f6b40`
- [ ] 写 canvas/WebGL 渲染代码时必须用 window.devicePixelRatio（含小数）动态计算 backing buffer 尺寸，禁止用 *2 等魔数近似 retina；移动端页面必须声明 viewport meta。（写 canvas 渲染代码时必须按 devicePixelRatio 缩放，禁止硬编码像素尺寸） `R-react-g20df8e`
- [ ] 写越界/裁剪判断时，必须从实际绘制的锚点重新推导边界坐标，禁止从其他布局分支（如居中 vs 左对齐）复制含魔法系数（/2.0 等）的几何公式而不逐项验证。（边界/越界检查混用了错误的坐标锚点（居中宽度的半宽残留）） `R-rust-g032758`
- [ ] 写批量写操作（clear/removeAll/bulk delete）且底层会逐项发事件时，必须用框架的 batch/transaction/unstable_batchedUpdates 把整段包成一个通知边界；禁止让订阅方在循环里逐项重算。（批量删除/清空操作未包裹 batch，导致每删一项触发一次订阅重算与重渲染） `R-univ-geb9b96`
- [ ] 写「首次跳过/初始化」逻辑时必须用显式的一次性标志（局部布尔、ref、计数器），禁止用某个业务值是否等于哨兵值（0、null、空）来推断是否首次。当该哨兵值本身是合法的业务状态时尤其禁止。（不要用「当前值是否为零」推断「是否首次测量」） `R-univ-g91c93a`
- [ ] 写 teardown/remove 逻辑时必须在破坏对象状态（置空引用、解除链接）之前捕获后续通知所需的上下文，或直接调用不依赖该状态的底层 API；禁止在解链之后再调用内部带『引用为空即 return』守卫的高层封装函数并以为通知已发出。（删除路径中先置空引用再调用依赖该引用的失效函数，导致 remove 不触发重绘） `R-univ-g6f4e34`
- [ ] 写任何派生数值参数（长度、索引、超时）时，必须把它对运行时实际上界的 min/max 钳制写进同一个函数；禁止把'输入合法'的假设留给调用方或靠改测试循环次数让测试通过。（派生参数未对运行时上界做钳制：grain 长度可能超过选区长度） `R-rust-g17730a`
- [ ] 写 GUI/常驻渲染循环时必须事件驱动 + 限帧（poll 带超时、dirty 标记才 draw），禁止 poll(0) 的忙等或无条件每迭代重绘。（窗口可见时 UI 循环全速重绘，缺少按需/限帧机制导致 CPU 空转） `R-rust-gfb7b28`
- [ ] 写任何按可切换上下文（league/tab/账号/环境）变化的数据缓存时，必须把上下文键纳入缓存键（分桶存储）；禁止把带上下文维度的数据存成全局单值变量。写异步 fetch 并写回共享状态时，必须加请求序号守卫或 AbortController 并在 await 后校验，禁止让晚到的 stale 响应直接覆盖状态。（缓存键遗漏上下文维度：全局单例缓存按 league 污染，且竞态响应覆盖新数据） `R-univ-g7d895c`
- [ ] 写实时事件驱动的列表 UI 时，若事件 payload 已含完整实体，必须按 id 原位 patch 单行，禁止全量 refetch/setState 整个数组；禁止用 opacity/loading 遮罩来掩盖由数据流引起的闪烁。（事件触发列表更新时全量刷新导致 UI 闪烁，应改为按 ID 原位 patch） `R-react-g56d0e8`
- [ ] 写返回UI数据的API端点时，必须只做本地/快速读取，把任何远程探测或慢检查拆到独立的懒加载端点；禁止在渲染关键路径的handler里串行调用多个远程API。写前端时禁止在数据加载完成前调用依赖该数据的状态更新函数。（Dashboard endpoint不得内联重型健康探测：分离配置读取与健康检查） `R-univ-g80a016`
- [ ] 写涉及隐藏、cloak、离屏渲染或替身窗口的代码时，必须识别窗口状态是跨进程可观测的 API 而非纯视觉细节，并为已知会轮询该状态的应用（浏览器、shell）留出直通/降级路径；禁止对全部窗口无差别应用改变可见性的优化。（隐藏/伪装真实窗口做动画会触发外部程序对窗口状态的轮询误判） `R-cpp-g384480`
- [ ] 写读取/处理外部文件或集合的预览、列表、diff 类代码时，必须为条目数、单文件大小、总字节数和算法复杂度设显式上限并支持降级展示；禁止假设输入规模小而使用无界 read/map/O(n²) 计算。（全量读取+全量渲染的数据预览缺少输入规模上限，真实大输入导致内存/UI 爆炸） `R-react-gb78211`
- [ ] 写库/框架内部代码时必须直接导入具体模块文件，禁止从组件 barrel（index/统一导出文件）导入；项目若依赖'内部不得经过 barrel'的约束，必须配一条扫描 barrel 导入的守卫测试，禁止只靠 code review 记忆。（内部代码禁止从组件 barrel 文件导入：把 barrel 打进无关页面） `R-univ-ge7e42f`
- [ ] 写 CSS 时，禁止只用 order/flex/grid placement 定义'元素实际显示位置'与 DOM 顺序不一致的布局；必须额外加一条在兄弟节点缺失时仍成立的自足定位约束（如 margin-inline-start:auto），保证流式解析的中间状态无布局跳变。（用 order 而非 margin:auto 定位流式渲染中的侧栏，导致 HTML 分块到达时 TOC 先画在起点再跳到终点） `R-univ-ga4a373`
- [ ] 写布局/尺寸度量缓存时必须把度量成立的布局条件（宽度、viewport 尺寸等）纳入键或失效条件，禁止在首帧/退化布局（bounds 为 0）时写入缓存；必须为远距离元素单独挂载（island），禁止为满足'保持挂载'类约束而扩大窗口/连续区间；按索引回读布局结果前必须校验结构未变（计数指纹），禁止假设上帧索引仍然有效。（布局度量缓存未绑定其测量条件，首次帧垃圾数据被永久化） `R-rust-g0b7b35`
- [ ] 写坐标/单位换算类代码时，必须在引入缩放因子的同时枚举并修改所有从原始值派生的下游量，禁止只改一条路径而让两套坐标系的值混用。涉及因子的派生变量必须用带单位后缀的命名（如 virtualX/domX）区分。（虚拟化坐标与 DOM 坐标混用：引入缩放因子后忘记统一换算所有派生量） `R-univ-gd2bba0`
- [ ] 写 hydration/restore/reconnect 这类“目标已有旧数据”的路径时，必须先读取并校验现状再决定是否写入，禁止直接复用 create/apply 的无条件写入逻辑。（水合时盲目重写已匹配的 DOM 属性会触发副作用） `R-rust-g26364f`

## plugin-system
- [ ] 写合并/冲突解决代码时必须在合并后的快照上完整编译并跑测试，禁止只凭分支各自通过就判定合并成功；凡是新增源文件，必须同步在父模块声明，禁止留下被注释掉的 use 导入。（合并后模块声明与 use 导入丢失：mod.rs 未注册新 builtins） `R-rust-g34b5cd`
- [ ] 写宿主插件/扩展代码时必须对宿主 API 做特性检测或版本判断并提供旧版 fallback；禁止无条件引用最新版宿主才存在的符号、字段或方法。（调用宿主/外部 API 时假设最新版本接口存在，未做向后兼容的特性检测） `R-univ-g0bcaca`
- [ ] 升级有核心/插件 ABI 耦合关系的依赖（tree-sitter、wasmtime、prost、ffi 类）时，必须按官方兼容矩阵成套升级并在 Cargo.toml 注释中锚定版本集；禁止为消除编译错误把参数改名为 `_xxx` 或把穷尽 match 改成 `_ =>` 吞分支。（tree-sitter 核心与语言 crate 版本错配：把生态耦合的插件依赖当作独立版本随意升级） `R-rust-g171bdc`
- [ ] 写占位/桩函数时必须返回显式错误（Err/unimplemented!/todo!()）或用 #[deprecated] 标记，禁止返回 Ok(空值)/0 这类静默成功值；生成或修改 struct/enum 定义时必须先完整写出合法的类型声明，再把 impl 块作为平级项追加，禁止把 impl/ifn 块插入类型声明花括号内部。（AI 生成骨架代码时把 impl 块嵌进 struct 定义，且桩实现一律静默成功） `R-rust-gf11b2f`
- [ ] 修编译错误时必须修调用方式以适配依赖的新 API，禁止用删除实现、换成空桩或移除依赖来让编译通过；任何把非空实现改成占位桩的 diff 都要在 commit 信息中显式声明并说明理由。（为通过编译而把已实现的解析器删成空桩——用删除代码代替修复 API 调用） `R-rust-gdb2fcb`
- [ ] 写 linter/代码改写器时，任何把标识符 A 替换为 A.member 或另一个同名标识符的 autofix，必须先做作用域绑定解析确认目标名未被遮蔽，禁止只按名字文本匹配就生成 "safe fix"；不确定时降级为只报告不修复。（Linter autofix 假设全局标识符未被遮蔽，替换后改变了运行时行为） `R-rust-gf81b75`
- [ ] 写『取出键列表再追加哨兵/默认项』的代码时，必须立即用去重（array_unique 或集合语义）保证键唯一，禁止假设源数据不含哨兵键。任何外部传入的 map 键都可能与你拼进去的字面量冲突。（对 array_keys 结果追加哨兵值时未去重，哨兵已存在时产生重复键） `R-univ-gbadb61`
- [ ] 写'向子进程/管道对端喂 stdin'的代码时，必须容忍 `ErrorKind::BrokenPipe`（对端不读就退出是合法行为），以退出码判断成败；禁止把写 stdin 的错误无条件 `?`/unwrap 当作对端失败。（向可能提前退出的子进程写 stdin 时必须容忍 BrokenPipe） `R-rust-g04b253`
- [ ] 给 LLM 工具/接口新增或内部支持任何参数时，必须在同一提交里更新其 schema（properties、required、additionalProperties）和描述文案；禁止让实现支持的参数在契约中缺席。（工具实现支持参数但 schema 未声明，调用方永远无法发现） `R-rust-g91d993`
- [ ] 写程序化调用外部 CLI 的代码时，必须显式检查该 CLI 所有改变默认行为的幂等/交互保护参数（如 --force、--yes、--non-interactive），并按自动化场景（确保目标状态）而非人工场景（最小参数）选择；禁止照抄人类手动执行的最小命令行。（CLI 安装调用缺少 --force，已装旧版时幂等安装静默失败） `R-univ-g210575`
- [ ] 写按布尔标志过滤集合的代码时，必须显式覆盖标志为 true 和 false 两种情况的排除条件（或用 `item.flag == mode` 对称比较），禁止 `opt.unwrap_or(false) && !x` 这种半侧条件；同一过滤属性必须在且仅在一处判断，禁止在上下游执行路径中重复过滤。（布尔过滤器只处理单侧条件，preload 插件在非 preload 加载路径中被错误跳过） `R-rust-g05c15f`
- [ ] 写事件/hook 驱动的注入或修改逻辑时，必须选择在消费点（请求组装、渲染、写入）之前触发的钩子；禁止挂到'完成后通知'类的观察事件上并假设它能影响当前这次处理。（Memory injected on post-commit event never reaches the same turn it was meant for） `R-univ-g8835a5`
- [ ] 写 match 外部/编译器演化的 enum 时必须穷举变体，禁止用 _ => unimplemented!()/unreachable!() 等无消息 panic；确实需要兜底时，panic 消息必须包含被匹配的实际值和缺失的前置条件（如未注册的 hook）。（Rustc API 重构升级时遗漏 enum 分支且 unreachable!/unimplemented!() 无上下文信息） `R-rust-g1ff60d`
- [ ] 写 Object.defineProperty 的 getter 时，禁止在 getter 体内访问与被定义属性同名的属性（含通过宿主对象间接访问）；monkey-patch 第三方对象属性前必须先取原 descriptor 确认可回退。（Object.defineProperty 的 getter 内引用被定义的同名属性导致无限递归） `R-univ-g4e2a45`
- [ ] 写针对外部生成物/第三方输出的匹配器时，必须只锚定语义稳定的最小锚点并对易变段落做宽松处理，禁止对整段捕获文本做逐字节全等匹配；必须为每个真实失配样本补回归 fixture 和负向变异测试。（用整段字节面量匹配外部生成物，因对方版本演进而静默失配） `R-rust-g7643f7`
- [ ] 封装 IPC/RPC 命令时必须读取并检查服务端回包内容，禁止在收到任何响应的情况下一律返回 Ok。写一个'发出去就算成功'的包装函数前，先确认协议是否用回包文本承载业务错误。（IPC 命令包装层吞掉服务端错误文本，把失败当成功） `R-rust-g63580e`
- [ ] 写基于状态快照的跳过/短路逻辑时，必须把'是否执行副作用'收敛为单一显式决策变量并纳入被操作方声明的能力（capabilities/feature flags），禁止在多个调用点重复展开裸的状态匹配表达式；禁止把'报告为已结束'直接等同于'无需清理'。（用状态快照做跳过决策，忽略特定 harness 的资源清理例外） `R-rust-g73d1fd`
- [ ] 写多信号融合排序/评分时，必须对不同可信度的信号使用乘性衰减系数（或早退满分分级），禁止对 0-1 尺度的相似度分数只做常数偏移来区分强弱；对迭代匹配列表取 max 时必须携带位置/顺序信息参与衰减。（排序/评分函数对所有匹配来源统一加权，导致弱信号（描述、长关键词列表）压过强信号） `R-rust-ge033a4`
- [ ] 写事件回调/注册逻辑时必须保证幂等（None 守卫或先查已注册），禁止把一次性注册放进会被多次触发的事件处理函数里。写 stop/start/restart 这类生命周期包装时必须保持与正常路径相同的事件/通知行为，禁止绕过状态机直接调底层方法。（回调/菜单项重复注册与重启路径遗漏事件通知） `R-univ-gba8014`
- [ ] 写工具/接口的文档契约时，必须枚举所有能使操作失效或结果被丢弃的外部并发条件；禁止只描述乐观路径而隐含无条件成功的承诺。（工具描述遗漏并发丢弃场景，导致 AI agent 误判写操作结果） `R-univ-gdd11a4`
- [ ] 写'从某容器重新加载已加载资源'的工厂方法时，必须先检查容器持有的缓存并复用实例；禁止对加载期已解析过的描述/配置每次重新 parse 生成新对象。（重新解析插件描述文件时绕过了类加载器中已缓存的实例，导致同一插件出现两份不一致的 description） `R-univ-g4236b3`
- [ ] 写 build.rs 里的平台判断时必须用 CARGO_CFG_TARGET_OS / CARGO_CFG_* 环境变量，禁止使用 #[cfg(...)]；只有当依赖不需要在宿主/检查构建中解析时，才允许在 Cargo.toml 使用 target-specific dependencies。（条件编译依赖平台判断泄漏到 build.rs：cfg 属性在 build script 里不可用，Cargo.toml target-specific deps 导致跨平台构建断裂） `R-rust-g48d495`
- [ ] 写插件/扩展时，凡实现一个对外暴露的工具、命令或入口，必须同步在同一 PR 内更新 manifest 清单声明；禁止只改代码不更新清单。（插件实现了工具但未在 manifest contracts 中声明） `R-univ-g08d9c0`
- [ ] 在编写 '取值 -> 清洗 -> 判空 -> fallback' 链时，必须在判空和 fallback 决策之前完成所有归一化/清洗；禁止用未清洗的原始值做有效性判断或短路后续来源。（在 fallback 决策前未先做归一化/清洗，导致空值伪装成有效结果） `R-univ-g415264`
- [ ] 写"返回增量/diff"类 API 时必须返回版本标识（revision/hash）并接受调用方传入其基线版本，禁止让空 diff 同时表达"无变化"和"基线过期"两种语义。文档中禁止宣称 diff 行号对应调用方的原始源码，除非两侧都使用调用方的原文。（Empty diff 被当作"无变化"：基于缓存副本的 diff 协议缺少 staleness 检测） `R-univ-g670fb2`
- [ ] 写给 LLM 或下游程序消费的附加内容时，必须复用接收方已有的结构化标签/协议并在其中携带识别元数据（名字、路径、行号）；禁止用自由格式散文注释承载机器需要解析的信息。（给 LLM 消费的附加内容应复用已有结构化标签而非自由文本注释） `R-univ-gaa8eb3`
- [ ] 写终态/完成/错误回调的事件载荷时，必须从实际执行记录取身份归属，禁止直接复用基于 pending/未消费队列推导的'当前活跃 X'查询函数——终态事件没有订阅者，该查询会静默回退到默认值。（终态事件钩子报告 active_hat 读取 pending 队列，终态无订阅者导致回退到协调者 id） `R-rust-g6bfea1`
- [ ] 写重命名/清理重构时必须先确认该标识符在所有调用点的语义一致，两个不同生命周期的 ID（如会话 id 与应用实例 id）禁止当作同名变量互换来复用；能给 newtype 区分就不要用裸 String。（参数/标识符语义重命名未覆盖所有调用点，cleanup 用了错误的键） `R-rust-g307904`
- [ ] 写 C FFI 绑定/回调签名时，字符串参数必须用 CStr/CString（或 *const c_char），禁止直接用 &str/String，更禁止用 from_utf8_unchecked 等 unchecked 转换来'打通'类型差异。（FFI 边界字符串参数错误地建模为 &str 而非 &CStr） `R-rust-g27249c`
- [ ] 写带 limit/分页参数的搜索或列表接口时，必须区分'排序权重'和'硬过滤'：当全集大小 <= limit 时禁止因相关性过滤丢弃任何条目；fallback 分支必须覆盖'部分匹配+配额有余'而不只是'零匹配'。（搜索结果在配额内仍被无意义地按匹配度过滤，limit 应是截断上限而非过滤阈值） `R-univ-gbaa78f`
- [ ] 写 proc-macro / 代码生成器时必须对所有外部类型和函数使用完整路径（如 `::tauri::Runtime`），禁止依赖调用方 import 环境的裸标识符。（proc-macro 生成代码依赖调用方 crate 预导入的 Runtime 路径） `R-rust-g5d172a`
- [ ] 写宏/代码生成器时，必须把 doc comment 等元数据作为结构化字段存入中间表示，由唯一的渲染层统一格式化；禁止在多个生成点各自手写字符串拼接或重复 quote! #[doc] 逻辑。（过程宏手写文档字符串拼接导致 doc 丢失/重复，应把注释作为结构化数据传递） `R-rust-gbd8e0d`
- [ ] 写任何 IPC/RPC 动作处理函数时必须让"目标不存在/无法执行"返回显式错误类型并由响应层映射为 ok:false，禁止只写日志后返回成功。批量执行器必须遇错即停并把错误上报给调用方。（IPC 动作静默吞掉未知目标名，回给客户端假 ok） `R-rust-g74bb8b`
- [ ] 写 FFI/宿主回调时必须按被调函数的语义分级错误处理：旁路诊断逻辑的失败必须降级吞掉，禁止一律上抛；凡吞掉 trap/panic 继续执行，必须先快照并恢复可能被破坏的执行状态（栈指针、寄存器、事务状态），禁止裸吞。（host↔guest 边界上的辅助调用失败（trap）被当成致命错误直接上抛，污染了不该受影响的主流程） `R-rust-g6f117f`
- [ ] 写可重复注入的脚本/组件时，幂等判重必须检查其真实副作用所在处（DOM 节点、已注册监听器、已挂载实例），禁止用可被外部改写的全局布尔标志做唯一守卫，也禁止外部调用方通过重置守卫标志来强制重入。（注入脚本幂等判重必须以 DOM 为准，不能用外部重置的内存布尔标志） `R-univ-g0ea1a0`
- [ ] 写跨宿主形态（桌面/Web/移动）共享的功能时，必须先确认状态存储和资源解析只有一条代码路径，宿主差异只能通过显式注入的参数或 base 配置表达；禁止为某个宿主形态复制一份 discover/init/路径拼接逻辑。（桌面端插件 iframe 与 Web 端被视为同一运行环境，导致插件资源、注册表状态读取路径分叉） `R-rust-gb87300`
- [ ] 写库代码（可能被编译进 DLL/插件）时，所有与自身模块绑定的全局注册（句柄、类、钩子）必须从自身代码/__ImageBase/GetModuleHandleEx(FROM_ADDRESS) 反查模块，禁止用 GetModuleHandle(null)/exe 句柄；任何 Register*/Add* 类 API 的返回值必须处理，禁止静默忽略'已存在'类失败。（注册全局资源时用错误的模块句柄：RegisterClassExW 挂到可执行文件而窗口过程在被链接模块中） `R-cpp-g00fa3e`
- [ ] 写全局单例/静态初始化时必须只初始化真正全局必需的功能，可选功能一律下沉到首次使用点用 OnceLock 惰性初始化；禁止在应用 setup()/启动路径上对非核心资源用 `?` 上抛初始化错误，禁止用只能缓存成功值的 Cell/OnceCell 包装可失败构造。（全局单例初始化失败会毒化整个应用启动，应在使用点惰性初始化并缓存错误） `R-rust-g523ef3`
- [ ] 写 proc-macro 的风格/迁移类 lint 时必须用能在所有工具链上工作的机制（注入 #[deprecated] 函数、或 unstable 的 --diagnostics），禁止用 emit_warning!/build.rs 探测 nightly 来把同一条诊断在不同通道切换成 error。语义错误才用 emit_error!。（宏内的风格 lint 不要用 emit_error/emit_warning 按工具链分支，改用注入 #[deprecated] 函数让 rustc 发警告） `R-rust-gc170ee`

## plugin-system, release
- [ ] 写 FFI 绑定时必须使用 `unsafe extern "C"`（edition 2024+），禁止依赖引用到裸指针的隐式转换获取 `*mut`，必须用类型提供的显式 API（如 `Retained::as_ptr`）。生成 Rust 代码时必须按最新 edition 语法，而非训练数据中的旧语法。（Rust 工具链升级后 extern "C" 缺 unsafe 与引用转裸指针写法失效） `R-rust-g7f7815`
- [ ] 写被其他工具消费的配置文件（.gitattributes、.editorconfig、lockfile 等）时必须把每个影响行为/校验的字段显式固定为确定值，禁止依赖 auto/默认值这类自适应语义去满足需要确定性的契约。（text=auto 未固定 eol，导致下游校验器拒绝仓库） `R-univ-gfd8ca4`
- [ ] 写 `#[cfg(...)]` 条件编译代码时，必须把仅该分支用到的 `use` 导入加相同的 cfg 属性；禁止只 gate 函数体而不 gate import。多平台 Rust 项目必须在所有目标平台上跑 clippy -D warnings。（跨平台 cfg 分支内的 import 未同步 cfg-gate，Windows 构建因 unused import 报错） `R-rust-gc62b15`
- [ ] 新增 monorepo workspace 包时，必须同步更新所有手工枚举该包清单的构建上下文（Dockerfile COPY 列表、CI 缓存键），并确保每个部署/启动脚本引用的 dist 产物在其之前的构建步骤中被生成；禁止让启动脚本依赖 fresh clone 上不存在的构建产物。（新增 workspace 包未同步更新 Dockerfile 的冻结安装上下文与部署构建步骤） `R-univ-g815682`
- [ ] 写 #[cfg(feature=...)]/平台门控代码时，必须同时为每个目标组合跑 cargo check（含 --all-features 和跨平台 target），禁止假设默认构建通过就等于全部通过；升级 windows-rs/COM 类 crate 时，必须按新版本要求给每个 FFI 调用补显式 unsafe 块。（cfg 门控与平台特定代码绕过了常规构建：依赖升级后 'fix: compile' 才暴露） `R-rust-g5f308a`
- [ ] 写可重复执行的安装/初始化脚本时，必须对每个组件同时定义 fresh 和 already-present 两条路径，且 already-present 路径必须执行更新而非 skip；禁止用 'already installed' 分支短路升级逻辑。（安装脚本把'已存在'当'已是最新'：重装路径跳过更新导致依赖组件版本漂移） `R-univ-g131892`
- [ ] 在编写库/适配器的 peer dependency 范围时，必须使用 ^x.y.z（或明确的上限）在下一个主版本处封顶；绝不要使用 >=、* 或无上限的范围，除非你的 CI 确实针对未来的每个主版本进行了测试。（开放式 peerDependency 范围（>=）会在上游主版本发布后静默适配失败） `R-univ-g758de4`
- [ ] 写会被安装到全局命名空间的名字（skill、plugin、CLI 子命令、包名）时必须加项目/品牌前缀并在 registry 中查重，禁止直接使用生态中可能已被占用的裸名。（Skill/插件名未加项目前缀命名空间，与生态中已有同名包静默互相覆盖） `R-univ-gcb1fc6`
- [ ] 写按架构/平台分目录放置的预编译产物时，必须让构建脚本枚举全部目标并断言产物齐全，禁止只更新手工验证过的那几个目录。（静态二进制产物须覆盖全部目标架构并与子模块同步更新） `R-univ-g3fd03b`
- [ ] 写 #[cfg]/compile_error! 守卫时必须核对 cfg key 是编译器认识的（feature、target_env 等），并开启 unexpected_cfgs lint 或让 CI 在守卫针对的目标上实际验证守卫触发；禁止假设拼错的 cfg 条件会被编译器报错。（cfg 条件键名拼错被编译器静默忽略，compile_error! 守卫从未生效） `R-rust-g14b15a`
- [ ] 做公共 API 重命名/合并时必须用 `--workspace --all-features` 全量编译验证，禁止只跑默认目标就宣称构建通过。（重命名核心 trait 后，未被 CI 覆盖的插件 crate 残留旧 trait 名导致编译失败） `R-rust-gd4ec44`
- [ ] 写 build.rs 里 `cargo:rustc-cfg=` 的值时必须用合法 Rust identifier（下划线而非连字符）；禁止把 Cargo feature 的 kebab-case 命名习惯照搬到 rustc-cfg。（build.rs 中 cargo:rustc-cfg 值必须用下划线，禁止连字符） `R-rust-g8bee93`
- [ ] 写插件/平台声明文件时必须把它放在宿主平台要求的权威位置（通常是仓库根目录）作为单一事实源，任何构建时注入的字段必须回写源文件；禁止把声明文件当作藏在子目录的模板、只把完整版本写到构建产物里。（Obsidian 插件 manifest 必须位于仓库根目录且版本由发布流程回写，藏在 resources/ 并只在 dist 注入版本导致发布清单失真） `R-univ-ga7b776`
- [ ] 向按扩展名做发现/索引的目录写新文件时，必须先检查目录中既有文件的命名约定（尤其是扩展名）并与构建脚本的匹配规则对齐；禁止凭'文件名好看'省略扩展名等元数据。（新条目文件缺少约定的 .html 扩展名，导致构建脚本扫描不到、条目不出现在站点上） `R-univ-g7dfefc`
- [ ] 改源码时，必须把所有由源码派生的生成文件（摘要、账本、快照）在同一变更内重新生成；禁止手改生成文件的哈希、行号或内容，也禁止事后单独补一个刷新 commit。（手动编辑源码后忘记重新生成派生的 API 兼容性账本） `R-univ-g748f1b`
- [ ] 写新增必需编译/构建宏时必须同步更新仓库内全部构建系统清单（gradle、podspec、Package.swift、CMake 等），禁止只改其中一个；改完后必须跑或模拟每种构建路径验证。（新增必需构建宏时漏改部分构建系统（SPM manifest 未定义 WORKLETS_STABLE_API_TARGET）） `R-cpp-ga454bf`
- [ ] 写版本兼容性检查时，必须先用 CHANGELOG、git tag 或 git merge-base 验证功能首次发布的版本号，再写门禁数字；禁止凭注释、记忆或他人说法硬编码版本下限。（版本门禁的下限来自凭记忆的数字而非功能首次引入的发布版本） `R-univ-g076027`

## plugin-system, release, security, storage
- [ ] 写'从字符串剥离前缀得到标识符再用于文件路径/删除操作'的代码时，必须对剥离结果做白名单正则校验（如 ^[a-z0-9-]+$）后才允许拼接路径，禁止仅靠前缀匹配就信任剩余部分；多个脚本使用同一派生值时必须 import 共享的校验函数，禁止各自复制一份派生逻辑。（外部输入切片后未校验字符集就拼接进文件路径，导致 emptyOutDir 删除任意目录） `R-univ-gbfc389`

## plugin-system, release, storage
- [ ] 写多平台原生模块（.node/.node addon/native lib）分发时，必须把支持的平台三元组收敛为单一清单数据源，并由它生成加载逻辑和打包白名单；禁止在 switch 和 package.json files 中各写一份互不校验的平台列表。（原生模块平台分发遗漏 Linux 目标） `R-rust-g7e2ba4`
- [ ] 写'生成/更新库、插件、可执行文件等可能被加载的产物'的代码时，必须写临时兄弟文件再 fs::rename 原子替换，禁止对目标路径 File::create 后原地写入。（生成/更新产物时原地覆写文件，会炸掉仍映射旧版本的宿主） `R-rust-g8b591f`
- [ ] 写库（library/SDK）自带的迁移或 SQL 时，必须给库拥有的每个表、索引、类型加库名前缀，禁止使用无前缀的通用名（如 jobs、users、events）；发布首个版本前必须审查并修正所有库内资源的命名空间，否则发布后就永远改不了。（库内建表用泛化名（jobs）会与宿主应用的表冲突，发布前必须为库自身资源加命名空间前缀） `R-rust-gddb54c`
- [ ] 升级会解析持久化/历史数据的外部依赖时，必须先用旧数据样本验证新版本能否反序列化，breaking 则写回填/迁移层；禁止在同一事实多处手工 pin 版本号而无一致性守卫测试。（外部依赖版本 bump 必须同步迁移持久化历史数据的解析兼容性） `R-rust-g412789`

## plugin-system, release, testing
- [ ] 写会被整体复制/打包发布的目录时，必须只放运行时必需文件，开发/测试资产放独立目录；禁止在分发目录内新增任何非运行时文件，并禁止在面向用户的文档/技能指令中使用仓库相对路径引用脚本。（发布产物按目录整体复制时，开发专用文件混入交付包） `R-univ-gbd6dd9`
- [ ] 写版本兼容性分类时必须把'每条版本线的属性'集中为单一数据表并与依赖 pin 同步更新，禁止为已知版本写 ad-hoc 数值特判；写任何带副作用的探测（probe）时必须在写入前完成能力分类或保证探测可回滚，禁止'先写再降级'。（宿主升级后未同步更新 prerelease 版本分类，探测写入先于分类降级） `R-univ-gfa9e1c`
- [ ] 写 feature-gated 代码时必须让 CI 构建 full 之外的每一个声明组合（至少 `--no-default-features` 和默认）；禁止把 #[cfg] 放在注释/宏上方期望它作用于'整段'，且任何 manifest/注册表声称存在的东西必须有对应的编译产物校验（含聚合函数、插件入口等间接入口）。（Feature tiers only ever built at `full` rot silently: stray cfg gates and missing exports survive green CI） `R-rust-g4ac812`
- [ ] 写跨模块注册/清单代码时，必须检查同一功能是否还有其他平行登记点（导出表、函数表、枚举），并全部同步修改；禁止只改一处就认为功能『已接入』。维护并行合并的仓库时，必须启用 merge queue 或 post-merge CI。（并行合并的 PR 各自通过 CI，但合并结果缺少共享注册表条目） `R-rust-g006a43`

## plugin-system, release, ui
- [ ] 升级/回退含平台后端（输入法、窗口、渲染）的框架依赖时，必须把版本改动视为'组合变更'并在目标 OS 上冒烟验证关键输入路径，禁止只凭开发机编译和单测全绿就宣布升级成功。（GPUI 依赖版本组合升级后 Windows 独有崩溃，非 Windows 开发/CI 环境全绿无法发现） `R-rust-g79d9dd`

## plugin-system, security
- [ ] 写静态检测/告警规则时，匹配到危险 token 后必须先判断它处于执行位置还是被引用的数据位置（引号模式、deny 列表、错误消息），数据位置必须降级并保留原文说明；禁止只凭词边界正则匹配全文就定级。设计这类规则时必须枚举『引号内数据重新变成执行』的逃逸通道（| sh、eval、$()、xargs）并 fail-closed。（静态扫描器用裸正则全文匹配危险 token，把引用中的防御模式当攻击处罚） `R-univ-g1ca7f4`
- [ ] 写针对第三方网站的自动化指引时必须先确认该域在访问策略允许清单内，禁止在没有任务需求和策略审批的情况下预生成'以后可能有用'的领域 skill 文件，禁止在指引中内嵌支付表单操作或反爬规避细节。（为无关网站预先编写领域爬取 skill（含支付/booking 指引）违反最小能力边界，应在用到时再按策略验证生成） `R-univ-g83f2bb`
- [ ] 在沙箱、插件市场或带静态校验器的受限执行环境里写脚本时，必须先枚举宿主允许的命令原语清单，禁止用“再启动一个解释器/程序”（bash -n、command -v、perl -e）来实现自检或能力探测；改用目标工具自带的全局标志（tool --version）和纯文本工具（grep/参数展开）完成同等功能。（沙箱/校验器环境下脚本“自检”与外部程序探测会踩外部禁令） `R-univ-g822b17`
- [ ] 写任何读文件/目录的工具代码时，必须复用统一的安全读取入口（resolve plan + verified handle），禁止直接调用 fs::read/tokio::fs::read_to_string/std::fs 等 bypass 抽象的 API；安全边界构造函数必须要求调用方显式传入权限范围参数，禁止内部默认放宽。（文件读取必须统一走已验证的安全句柄路径，禁止旁路直接 fs 读） `R-rust-g0a7b06`
- [ ] 写权限/边界检查时必须委托给系统唯一的规范安全决策函数，禁止在调用点内联实现'等价'的路径前缀或范围判断；处理外部新增的根/目录时必须先 canonicalize 并显式注册进授权边界，再放行。（安全边界判断自建副本而非委托给规范检查器，外部根路径未绑定导致越权） `R-univ-g530615`
- [ ] 写带'宽松/受限'两种模式的沙箱或能力系统时，必须让默认值为最受限的一档，禁止为了向后兼容把危险能力放进 Default；可信来源必须走显式 opt-in API。（沙箱默认值反向兼容性陷阱：为向后兼容保留不安全的 Permissive 默认值） `R-rust-g83c1d4`
- [ ] 写涉及路径边界的安全检查时，必须把路径解析到『最深的已存在祖先』再 canonicalize，禁止对尚不存在的候选路径只做字符串/文本层面的边界比较。（canonicalize 只能作用于已存在路径：create_dirs 场景下对不存在的候选路径做 ensure_inside 会被符号链接欺骗） `R-rust-g6e2f8f`
- [ ] 写依赖大版本升级的兼容性验证时，必须用冻结的真实旧版本构建跑互操作测试，禁止用手写 fixture 或 mock 的通过来宣告升级完成；关闭 relays/在线服务时必须逐一检查 preset 保留的 hosted 依赖并断言 lookup 服务为空。（依赖大版本升级时以'代理 fixture 通过'冒充'历史应用兼容证明'） `R-rust-g399c22`
- [ ] 写安全/权限提示文案时必须让每个决策分支（自动放行、交宿主裁决、自行询问用户）有独立可区分的理由；禁止让多个语义不同的分支复用同一文案常量或 match 兜底默认值。（安全提示/审批文案复用同一字符串，掩盖了“谁在决策”的差异） `R-rust-gb71128`
- [ ] 写任何"把用户数据发布到公开渠道"的功能时，必须让用户在最终提交前逐字看到公开内容并亲手提交，禁止工具进程内自动调用网络 API（gh/api/fork PR）代用户发布；必须对最终产物跑泄漏检查，禁止在没有 scrub+复核的情况下静默外发数据。（不要让工具代替用户自动上传用户生成内容，改为预填链接让用户自己提交） `R-univ-gb49794`
- [ ] 写删除公开 API（trait/函数/derive）的重构时，必须同步更新其 doc comment、README 示例和派生元数据，并禁止只按代码引用 grep 就宣布完成——所有语言版本的文档都要逐份检查。（重构删除公开 trait 时文档与宏派生声明未同步，留下幽灵 API 引用） `R-rust-g5596b2`
- [ ] 写 agent 上下文拼装时必须按内容的原始来源（而非传递通道）标注信任级别并显式包裹不可信段落，禁止把经可信基础设施（调度器、队列、插件宿主）中转的外部文本当作系统级指令直接拼入 prompt。（Scheduled-task content injected into agent context without trust demarcation） `R-univ-ga95ebf`
- [ ] 写权限/沙箱/CSP 授予逻辑时必须让能力跟随插件清单或显式常量集合声明，禁止用 if plugin == "某个名字" 的硬编码逐个枚举；新增受限功能的插件时必须同步更新能力表并补对应集成测试。（沙箱能力白名单硬编码单个插件 ID，新增内置插件时下载权限被遗漏） `R-rust-gfa36dc`
- [ ] 写需要进程 re-exec/自引用的代码时，必须显式传递可执行文件的绝对路径（通过参数或 builder），禁止依赖 PATH 查找、argv0 或 current_exe() 这类隐式环境假设——尤其在沙箱/容器等会重置环境的场景。（沙箱 re-entry 依赖隐式 PATH/argv0 查找，未显式传递 helper 可执行路径） `R-rust-g6baf75`

## plugin-system, security, storage
- [ ] 写基于路径的文件边界/沙箱逻辑时，必须用不跟随符号链接的谓词（entry.file_type / symlink_metadata / O_NOFOLLOW）并对路径的每一级组件检查，禁止用 is_file/exists/canonicalize 之后的终点判断替代；禁止在多个调用点手写 base.join(key) 拼路径再直接 I/O，必须收敛到一个带边界守卫的构造函数供读写共用。（路径沙箱检查依赖跟随符号链接的谓词，读取与写入入口未共享同一校验） `R-rust-g4a44de`
- [ ] 写 deny-by-default 白名单/权限沙箱时，必须用目标特性在真实引擎上的完整生命周期（读+写+查询）做端到端验证，禁止只验证创建/入口语句就判定特性可用；收紧引擎内部调用的白名单时，必须先用授权探针枚举该特性隐式发出的全部内部请求。（SQLite authorizer deny-by-default 拒绝了 FTS5 内部隐式 PRAGMA，导致虚拟表写入与 MATCH 全挂） `R-rust-geef3ca`
- [ ] 给外部 AI/工具开放数据库访问时，必须在打开连接时就用只读标志，并在执行前逐条语句校验 readonly，禁止只靠关键字白名单或信任外部 server 层；禁止把数据操作委托给第三方启动的 npx/外部进程来承担权限控制。（对 AI 客户端暴露数据库能力时，写权限必须在进程内强制为只读，而不是依赖外部工具层） `R-rust-g9ea70d`
- [ ] 写'外部字符串 → 文件系统路径'的映射时，必须用白名单校验函数按原样判定输入（单一路径段、无 `..`/分隔符/Windows 保留名），禁止 trim/rewrite 后放行；凡是基于持久化记录中的路径做替换或删除，必须先验证该路径严格位于受管根目录内，禁止直接信任数据库里存的路径。（外部输入的 id 直接拼成库内目录路径，且旧记录路径未做库内校验，可致任意路径写入/删除） `R-rust-g4b340a`

## plugin-system, security, testing
- [ ] 修白名单误报时必须精确扩充白名单、禁止删除整个校验分支；改安全相关代码时测试必须断言安全不变量（危险输入仍被拦），禁止把测试断言改成与新行为一致来『让测试通过』。（放宽安全白名单时直接删掉整条规则，而不是精确修正误报） `R-univ-g2642d5`

## plugin-system, security, ui
- [ ] 写任何把变量嵌入 HTML、消息模板或通知的代码时，必须在每个输出点显式转义（htmlspecialchars/escape 等）；禁止以「这个字段来自系统/内部、看起来安全」为由跳过转义。（外部来源字符串（扩展名/用户输入）未经转义直接嵌入 HTML 或反馈消息） `R-univ-g7f8f96`

## plugin-system, storage
- [ ] 写被多种语言/客户端共享的数据格式或 schema 时，必须建立单一来源或跨实现一致性测试；禁止只在单一实现里改 schema 就合入。（多语言 SDK 各自维护同一份 schema 定义，改一处漏其余） `R-python-ga8c59a`
- [ ] 写门面/桥接/适配层时必须同步暴露底层实现的所有公开方法，并用守卫测试枚举断言无遗漏；禁止手工逐条复制接口而不做对齐校验。（桥接/门面层复制核心接口时漏掉方法（inventory.save 缺失）） `R-univ-g78b97e`
- [ ] 写结构化文本（markdown/配置/模板）的解析器时，必须先剥离注释和代码围栏再匹配结构语义，禁止对原始行直接正则判断；写合并/回填逻辑时，必须按最小槽位粒度写入并原样保留无法识别的用户内容，禁止按 section 边界整块替换。（结构化文档解析必须先剥离注释与代码围栏，并区分占位符与真实内容） `R-univ-g364791`
- [ ] 写从外部/持久化来源（localStorage、URL、DB、IPC payload）解析实体引用的查找函数时，必须把"找不到"作为正常返回值（返回 null/undefined），禁止 throw；throw 只保留给真正的编程错误（内部不变量被破坏）。所有使用查找结果的代码必须先判空。（对持久化引用的查找函数把"找不到"当作异常抛错，而不是返回空值） `R-univ-g2f9137`
- [ ] 解析二进制/有头部的文件格式时，必须对每个头部字段核实其真实语义（起始还是结束、相对什么基准），禁止凭偏移位置猜测后直接当循环边界；边界必须与数据起点做 `end <= start` 校验，且解析结果为 0 条但输入非空时必须报错或告警，禁止静默返回空集。（二进制格式的偏移量字段被误读为边界语义，导致整类词条静默解析为 0 条） `R-univ-g9ead03`
- [ ] 写生成 SQL/代码/配置等面向多种后端方言的输出时，必须先查询目标后端的显式能力声明，并对不支持的能力提供降级路径；禁止把某一方言支持的语法当作通用语法硬编码，禁止用默认能力（可能是 enabled-by-default）替代显式声明。（多数据库工具按假设所有方言支持同一 SQL 语法的方式生成语句） `R-rust-gf7c03b`
- [ ] 写'接收不可信输入并持久化/序列化'的代码时，必须在边界处 try 一次序列化并把失败转成带类别码的结构化错误；禁止假设调用方返回值永远可 JSON.stringify。（边界值在序列化边界处炸成不透明崩溃而非结构化失败） `R-univ-ge6c0b5`
- [ ] 在 Tauri v2 项目里新增 command 时，必须同时更新权限 TOML（新增 [[permission]]）和 capability 的 permissions 数组；禁止只改 Rust 端就认为功能可用。（Tauri 新增 command 必须同步注册 capability/permission，否则 IPC 运行时才报错） `R-rust-g6475c9`
- [ ] 写 FFI 绑定的释放逻辑时，必须逐个函数查被调方源码确认所有权，禁止仅凭 `char *`/`const char *` 或头文件注释推断能否 free；新增涉及内存释放的路径必须有一条真实端到端测试（不能只靠 mock/单测）。（FFI 释放所有权不能凭声明类型推断，必须对被调方实现核实） `R-cpp-g5d0bcf`
- [ ] 写调用外部脚本/插件钩子的代码时，必须把传入变量收敛为显式契约清单并做完整性守卫测试，禁止靠零散赋值向动态脚本隐式暴露约定变量。（生命周期钩子引用目录变量时遗漏 persist_dir 等派生路径） `R-univ-g99e9a1`
- [ ] 写'程序自身动作会触发自己的事件监听器'的代码时（模拟按键、程序化写剪贴板/输入、重放事件），必须在动作前用作用域化守卫（RAII/context manager）抑制监听器并覆盖到登记完成的整个窗口，禁止依赖事后按 ID/序号过滤或手工 set/unset 布尔标志；抑制必须可嵌套且异常安全。（自我触发的副作用：模拟输入触发的后台监听器未被抑制导致重复处理） `R-rust-gb5349b`
- [ ] 写'变换管道'时必须让每个校验步骤绑定其语义上正确的数据版本（通常是最初的输入），禁止把后续变换（rename/alias/normalize）的输出直接喂给前置校验；当函数同时需要'原始值'和'变换值'时，显式保留两个变量而不是复用一个。（Validate on original identifiers, not transformed ones） `R-univ-g9f50fe`
- [ ] 写'扫描结果匹配'逻辑时，必须只用稳定来源标识（路径/ID）做查找键，把用户可指定的显示名/重命名作为扫描输入传递并覆写；禁止把用户可变的 name 与来源键拼接成复合匹配条件，或既用它查又用它写。（用内容子路径+名称双重匹配或丢弃选择项，导致同名资源无法区分安装） `R-rust-g834ef1`
- [ ] 写『资源是否已属于系统』的判定时，必须先把所有路径 canonicalize/resolve 成物理路径再做重叠比较，禁止用工具名+字符串路径拼接的 key 做精确匹配；写消费扫描/快照结果的流程时，必须在执行前重新校验状态并把『已完成/已存在』建模为显式的跳过返回值（Ok(None)/哨兵码），禁止把它走错误分支让上层当失败上报。（用「(工具, 字符串路径)」做已管理身份判定，且过期扫描结果不再校验，导致重复导入报错、同步回源误报失败） `R-rust-g29e7ee`
- [ ] 写'迁移资源所有权/来源绑定'的逻辑时，必须提供显式的 takeover 事务（CAS 式 UPDATE + 基线重置 + 回滚），并为核心路径加豁免分支；禁止只复制数据而把旧登记留在原地，禁止让保护性 overlap 检查无条件拦截资源的原始来源路径。（收编 Skill 保留外部来源标记，导致无法回部署且两份副本漂移） `R-rust-gca3d42`
- [ ] 写'按标识查找/去重/判冲突'的逻辑时，必须先列出该标识的命名空间和来源数，多来源实体必须用不可变的来源坐标做身份键，禁止用用户可见的名称做唯一性判断。（用名称当唯一身份标识：多来源同名录入互相覆盖与误判冲突） `R-univ-gbe823d`
- [ ] 写任何对 markdown/标记文本做结构匹配（按标题、块、定位符找内容）的代码时，必须先跳过 fenced code block 等字面区域（抹平或用 fence 状态机）；禁止对原始文本逐行做正则定位后直接改写。若仓库已有 blank_fenced_code 之类的工具，必须复用它。（用正则/逐行匹配定位结构块时必须跳过 fenced code 等字面区域） `R-rust-gb937d0`
- [ ] 写导入/新建实体的代码时，必须同时落盘或显式登记持久化意图，禁止『仅内存』对象与静默 no-op 的保存分支；序列化用户可控值（变量、密码、多行文本）时必须用结构化序列化器并按文件隔离解析错误，禁止手拼字符串格式或以显示名（尤其大小写不敏感的文件名）做实体键。（In-memory-only imported data lost on restart because save path was never wired for non-persisted collections） `R-univ-gca6a76`
- [ ] 写容器化代码中涉及持久化状态的路径时，必须通过统一的 host-relative 解析函数获取路径，禁止在多个调用点直接使用硬编码绝对路径常量；只读/诊断用途必须把解析失败作为 Option 降级处理并记录，禁止用 unwrap 或忽略错误。（容器内使用绝对路径访问宿主状态导致跨容器运行丢失 staging 数据） `R-rust-gcfd67f`
- [ ] 写代码生成器/模板渲染时，必须把'每目标一份'的输出放在循环外、用顶层条件判断，禁止在遍历数据项的闭包内借用当前项的状态来渲染与该项无关的产物；生成 JS 消费端代码时禁止 instanceof 一个生成的自定义类型名，应引用运行时稳定存在的构造器。（代码生成器把生成逻辑塞进数据遍历里，导致依赖字段顺序/存在性的输出不稳定） `R-rust-g3e09d7`
- [ ] 写读取持久化缓存/存储数据的代码时，必须先确认该格式的历史版本并做探测分支兼容，迁移后要清理旧格式；禁止假设磁盘上的数据永远是当前代码写出的最新格式。探测文件是否为 symlink 必须用 lstat/symlink_metadata，禁止用会跟随链接的 stat/read。（缓存中同一文件可能有两种编码形式（真实 symlink 或文本文件），读取时必须先探测再分支） `R-rust-gc705d2`
- [ ] 包装非自有内存（指针、后端缓冲区、C FFI 值）的迭代器必须使用 streaming-iterator 风格（advance/get 分离）或返回 owned 数据，禁止用 next()->Item 的普通迭代器 trait 直接交出借用视图；凡是 unsafe 派生引用作为 Item 的地方，必须审查「下一次迭代是否使上一次 Item 失效」。（FallibleIterator 的 next() 返回借用值导致 use-after-free，应改用 streaming iterator 的 advance/get 两阶段接口） `R-rust-gb73f02`

## plugin-system, storage, testing
- [ ] 写 build.rs / 构建钩子时，必须默认跳过任何会写回源码树的代码生成副作用，只在显式环境变量 opt-in 下执行并警告产物不可提交；禁止让普通构建命令（build/clippy/test）成为生成文件的第二个写入者——一个生成产物只能有一个 canonical 生成路径。（构建脚本默认执行代码生成，覆盖了专用生成器维护的已提交产物） `R-rust-g26b9d3`

## plugin-system, storage, ui
- [ ] 写输入框等有用户固定心智的控件时，必须把固定语义动作（上传、发送等）做成独立、显式的 handler，禁止让插件/配置等动态数据源按顺序占用该控件的行为；选择文件时必须显式声明 accept 类型和大小上限，禁止不设限制。（聊天输入框加号按钮被插件入口占用，文件上传功能无处安放） `R-react-gcc9025`
- [ ] 写任何『向外部系统注册』的代码（RegisterDragDrop、AddHook、AddEventListener、订阅总线等）时，必须在同一抽象层配对写出释放路径，并把注册 key 保存下来供释放用。禁止让可能被外部系统无限期持有的对象通过强引用持有逻辑上的所有者——用 Weak，且在释放前验证资源归属以防句柄复用。（Windows OLE 拖放目标注册后从不 revoke，导致每个关闭的 webview 泄漏四个 IDropTarget） `R-rust-gd62fea`

## plugin-system, testing
- [ ] 写网络/文件系统/进程等平台相关的测试时，必须断言'文档允许的全部结果集合'而不是你开发机上观察到的那一种；确实依赖平台行为的 fixture 必须 cfg_attr(target_os, ignore=...) 门禁并写明原因。禁止用 .expect/.unwrap() 把单一平台内核行为当作唯一正确结果。（Tests assuming Linux network semantics fail on macOS CI (link-local timeout, multicast on lo0)） `R-rust-gb25653`
- [ ] 写 tree-sitter/语法分析代码时必须以打包语法的实际节点名（node-types.json 或 dump 树）为准，禁止凭记忆或其它语法版本硬编码 kind 字符串。任何'按节点名 find 后可静默返回 None'的提取逻辑必须配有 fixture 断言目标节点真的被产出。（Tree-sitter adapter matched node names from a different grammar than the bundled one, silently dropping Kotlin propertie） `R-rust-ga24d05`
- [ ] 写 AST 提取/outline 规则时必须按『每个子项一个匹配』建模分组声明（逐 spec 匹配），禁止用容器节点的一次 has 代替循环；枚举节点 kind 前必须查 tree-sitter 语法定义列出所有同级节点类型（如 type_spec 与 type_alias），禁止凭关键词直觉假设一对一映射。（AST 提取规则按声明容器整体匹配，分组声明只产出第一个子项且遗漏别名节点） `R-univ-g33162c`
- [ ] 写与外部系统（hook/API/webhook）对接的解析代码时，必须以真实生产样本或上游 schema 作为测试 fixture，禁止凭记忆手写'看起来一样'的 mock 字段名；解析外部输入时必须对未知字段结构显式抛错或告警，禁止静默返回 undefined。（测试 fixture 与生产 payload 字段名不一致，hook 在本地全绿但生产完全失效） `R-univ-g76c4d0`
- [ ] 写 shell 脚本时必须按目标机器的最低解释器版本（macOS /bin/bash 3.2、/bin/sh、dash）选择语法，禁止使用 $() 包裹含引号 heredoc 等新式惯用法，除非已确认运行环境；把脚本接入按退出码做决策的宿主（hook、CI gate）时，必须先用该解释器跑 `bash -n` 语法检查并做成守卫测试，禁止只在自己的开发机验证。（bash 3.2 无法解析 $( ) 内含引号的 heredoc，hook 语法错误导致 exit 2 阻断 Claude Code 事件） `R-univ-g472129`
- [ ] 写依赖第三方聚合等待（awaitAll/await/group.Wait）的测试或 runner 时，必须在 await 后显式检查每个子任务的失败状态并重抛其原始错误，禁止用下游间接症状（服务缺失、字段 undefined）作为失败判据；升级任何承担错误传播职责的依赖时，必须先跑一个‘已知失败输入’验证错误仍会冒出。（依赖升级吞掉失败面后，await() 静默返回导致断言只捕获下游症状） `R-univ-g0abc79`
- [ ] 写基于进程扫描的匹配逻辑时，必须同时检查进程名和 cmd[0] 的可执行文件名（或 exec/argv 链），禁止只依赖 p.name()。写测试替身进程时，必须实现显式 ready 握手（打印标记并由父进程读回），禁止用固定 sleep 或裸 spawn 假设进程已可被扫描。（识别外部进程时只看进程名，不看其运行的程序文件名） `R-rust-g117aa9`
- [ ] 写构建工具/编译器包装器（RUSTC_WRAPPER、自定义 driver）时，必须枚举每个 target 的所有编译用途（primary build、rmeta for reverse-deps、--print 探测）并逐一显式分支，禁止只按 primary-package 单条件决策；写产物目录操作时必须考虑 cargo 增量缓存会 memoize 旧产物，禁止假设每次调用都会触发包装器。（cargo 缓存 rmeta 导致 RUSTC_WRAPPER 插件跳过 lib target 的分析） `R-rust-g908104`
- [ ] 锁定语法解析/转译类依赖（lexer、parser、acorn、postcss 等）版本时必须意识到它们面对的是用户代码的语法，而非自己的代码；禁止为这类依赖长期精确锁死旧主版本，且新增 JS/TS 语法特性的测试 fixture 必须经过完整构建链验证。（锁定构建工具链的传递依赖版本导致下游解析行为静默变化） `R-univ-g78fe7b`
- [ ] 写错误码映射表（上游协议错误 → 本地错误分类）时，必须让映射覆盖上游全部可能的拒绝码并用守卫测试断言键集合与上游同步；禁止把未识别的错误静默归入通用兜底类别（如 unavailable），也不要假设错误映射只服务一种调用路径。（新增上游拒绝码时，下游调用方的错误码映射表没有同步更新） `R-univ-g0a38f2`
- [ ] 写语言转换/替换映射表时，必须逐条确认源关键词与目标替换在控制流语义上等价（空语句只能映射为空操作或注释，禁止映射为 return/break/continue 等改变执行流的语句）；写 codemod 工具时必须为每种源构造提供端到端输入/期望输出测试，禁止只靠人工抽查样例。（pass 被翻译成 return：把空语句映射成有控制流副作用的语句） `R-univ-g967df3`
- [ ] 写模板/序列化数据映射时必须让每个模板变量显式对应到具体字段，禁止把整个结构体当单个字段值传入『碰巧能编译』的接口；为每个模板变量补一条断言渲染输出的守卫测试。（模板数据传入整个结构体而非目标字段） `R-rust-g06ab4f`
- [ ] 写代码时必须先确认目标文件是否为生成产物（头注释 DO NOT EDIT / hash 标记）；功能改动禁止落在生成文件上，必须改模板/生成器源，并为生成产物补一条 regen 幂等或模板内容守卫测试。（在生成产物上打补丁而不是改模板源） `R-univ-g009c2d`

## plugin-system, ui
- [ ] 写模式匹配/提取规则时必须自带作用域边界约束（inside/not inside + stopBy: end），禁止假设'外层结构已被其他规则处理'；补齐语言特性覆盖时必须测试'只保留该类节点'的过滤场景，防止嵌套同类节点漏出。（outline 查询规则漏匹配嵌套作用域，导致内部声明被误报为顶层项） `R-rust-g866e7c`
- [ ] 写解析器/校验器文法时，必须以目标语言的规范（而非常见样例）定义每个位置的合法 token 集合，禁止用『最常见的写法』窄化输入；同时禁止把解析失败静默降级为『未知/空值』继续处理——要么显式报错，要么在测试里锁定降级行为。（解析器的文法只覆盖'标准'标识符，遇到带 -- 前缀的函数名直接解析失败） `R-rust-g88480d`
- [ ] 在编写 UI 线程上执行的调用 Windows Shell/COM/UAC（ShellExecuteEx、CoInitialize 系列成员、提升权限重启）的代码时，必须将这些调用卸载到初始化了正确 COM 单元 (STA) 的专用非 UI 线程上，并异步等待结果；禁止在任何回调可以从事件处理程序中重入窗口的地方同步调用会泵取消息的 Shell API。（在 UI 线程上同步调用 Shell/COM 会因消息泵重入导致进程崩溃） `R-cpp-g2ed898`
- [ ] 写操作第三方/外部 DOM 的脚本时，必须对每个 querySelector 结果单独判空并把 null 视为'未就绪'而非错误；禁止用深层层级选择器作为唯一结构契约，优先锚定语义元素（textarea、button、aria 属性）。（依赖第三方页面脆弱 DOM 选择器的注入脚本未对元素缺失做防御性查询） `R-univ-g9ec127`
- [ ] 写'退出/关闭'类菜单或快捷键时必须路由到应用自己的守卫式 shutdown 函数，禁止使用框架预置的 quit/terminate 项或任何直接映射到 OS 级 kill 的便捷 API——只要应用拥有子进程、锁或清理钩子。（预置菜单项绕过应用生命周期钩子：macOS Quit 映射到原生 terminate: 导致受管子进程成孤儿） `R-electron-gf1452e`
- [ ] 写面向用户的错误提示时，其中出现的命名约定/格式示例必须引用与校验逻辑相同的常量或至少在同一 PR 中自查一致，禁止在 message 字符串里手抄一份独立示例。（错误提示文案中的命名约定示例与实际校验规则不一致） `R-univ-g09acd0`
- [ ] 写依赖外部进程/服务（DBus 服务、daemon、 sidecar）就绪的初始化时，必须把'依赖未就绪'与'真正失败'区分开，前者必须等待就绪信号后重试；禁止捕获错误后仅 log::warn 就永久放弃，也禁止用固定 sleep 轮询代替事件订阅。（依赖外部服务就绪的初始化失败后不能只 log::warn 就放弃） `R-rust-gb8ffd0`
- [ ] 写惰性初始化的内部状态字段时，必须用 get_or_insert_with 从已有配置派生默认值，禁止用 expect/unwrap 把初始化时序暴露成 API 前置条件；文档里写'Not valid until X'等于宣告一个会被踩中的 panic。（惰性初始化字段用 expect("not valid until first run") 导致早期访问 panic） `R-rust-g6e502b`
- [ ] 写依赖外部/嵌入式事件循环的集成代码时，必须确认该循环由谁驱动并在宿主每帧（及清理路径）非阻塞 pump，初始化失败必须降级而不是让下游 unwrap。写处理键盘快捷键的逻辑时，必须枚举中间层可能吞掉/改写事件的所有形态（含只有 key-release 的情况）并用真实剪贴板内容消歧，禁止只匹配 pressed:true 的理想路径。（嵌入第三方事件循环的库（wry/WebKitGTK）在宿主不驱动它时静默失效，且中间层会吞掉原始按键事件） `R-rust-ga53932`
- [ ] 在生成指令或代码时，若要将 vendored ESM bundle 内联到页面中，必须保持其为独立的模块（通过单独的 module、blob-URL import 或 script src），并通过其导出子句导入名称；禁止将带有 `export{...}` 的 bundle 内容与调用者粘贴到同一个模块作用域中，也禁止假设导出的名称会成为局部绑定或全局变量。（指令文档要求把 ESM bundle 粘进同一个 module script，导出名从未被绑定） `R-univ-g2005ae`
- [ ] 渲染/索引外部来源（系统枚举、第三方 API、文件解析）的实体列表时，必须先用 filter 守卫掉缺少必需展示字段的条目；禁止假设数据源字段完整并直接遍历渲染。（渲染可选字段实体前未过滤缺失关键字段的条目） `R-rust-g267920`
- [ ] 写'按 ID/名称查找并关联外部实体'的代码时，必须先枚举该实体在协议/规范中定义的所有标识字段并做 fallback 匹配，禁止只依赖单一标识字段并假设它总是存在且唯一。（按单一标识符（app_id）匹配资源，忽略同一实体的其他标准标识符（StartupWMClass）） `R-rust-g8ad96e`
- [ ] 在 WS_EX_NOREDIRECTIONBITMAP / DirectComposition 父窗口下创建承载任意嵌入内容（COM/OLE 宿主、外进程窗口）的子窗口时，必须加 WS_EX_LAYERED 并立即 SetLayeredWindowAttributes 设为不透明，以获得重定向表面；禁止仅因某一种嵌入内容（如 WebView2）显示正常就认定子窗口方案对其他内容也成立。（Windows 嵌套预览容器必须用分层子窗口获得重定向表面，否则部分宿主（PowerPoint）画面透明） `R-rust-g95e747`
- [ ] 写"激活或运行"式窗口/进程复用时，必须确认目标子程序不依赖被激活时的前台焦点做退出收尾；凡是有焦点副作用的外部进程，禁止用激活复用，改为每次干净启动或显式传焦点目标。（复用型窗口唤起函数激活已存在的模态子程序窗口，导致快捷键宿主被抢占） `R-univ-g4491b3`
- [ ] 写 FFI/跨平台句柄转换时必须先查目标 API 对每个字段的 null 语义，禁止用 `.then()`/`unwrap()` 链把非法状态静默推迟成下游 panic；带'不确定能不能跑'注释的平台分支禁止合入，必须先在该平台验证。（跨版本/跨平台句柄字段被错误地映射成 Option，None 导致运行时 panic） `R-rust-g16fdfb`
- [ ] 写绕过外部依赖 bug 的 workaround 时，必须在注释中注明上游 issue、适用版本和移除条件，禁止无标注地永久固化 hack；发现上游已修复时优先删除 workaround 而不是在其上继续叠加修正。（针对宿主应用 bug 的临时 workaround 应可追溯、可移除，而不是永久堆叠） `R-univ-gde9168`
- [ ] 写插件/嵌入场景的 CSS 覆写时，必须把所有针对宿主类名的选择器挂在插件唯一的根类下（如 .my-plugin .host-class），禁止出现裸的第三方全局类选择器。（插件 CSS 直接用全局类名（.cm-search）做覆写，污染宿主其他视图） `R-univ-g7d4cb2`
- [ ] 写引用可选视图、插件或注册表能力的配置时，必须先检查该能力是否已注册并提供基础回退；禁止硬编码假设某个非核心视图类型/组件在所有部署形态下都存在。（硬编码依赖企业版视图类型导致社区版运行时崩溃） `R-univ-g601bb4`
- [ ] 写 create/put 类操作时必须返回实际落盘的实体 id（含去重/规范化后的版本），禁止返回编译期、请求期或内部缓存的 id。写读取接口时必须保证 read→write round-trip 不丢字段：实体状态若分散在文本与 metadata，必须提供单一序列化函数供所有出口（API、导出、链接）复用，禁止各出口自行投影部分字段。（API 返回编译期 id 而非实际放置 id，读取接口丢弃存放在 metadata 中的状态导致 round-trip 不保真） `R-univ-g32c5da`
- [ ] 写「监听变更→刷新 UI」的回调时，必须把变更源的标识（路径/id）作为参数传入处理函数并在处理每个目标前先比对，不匹配立即跳过；禁止在不知道变更来源的情况下对全部目标做无差别重渲染。渲染插入类副作用必须写成幂等的 clear-then-add 替换。（全量重渲染回调未按变更文件过滤，导致无关变更触发重复插入 widget） `R-univ-g63ae60`
- [ ] 写数据模型时必须把'机器唯一标识'和'人类可读显示名'建模为两个独立字段，任何为了唯一性/安全性改写标识符的流程必须同时持久化原始名并在 DTO/API 中透出；禁止让 UI、搜索、排序直接消费可能被合成的内部名而不提供 display fallback（display_name ?? name）。（当内部标识符是合成别名（name+hash）时，DTO 必须同时透出原始显示名，否则所有 UI/搜索/排序都只能用错误的内部名） `R-react-g7d5761`
- [ ] 写任何'向全局注册回调/监听器'的 API 时，必须同时找到或实现资源销毁路径上的反注册；禁止只写 add 不写 remove。注册表的 key 必须能与资源生命周期一一对应。（全局注册的事件回调未随资源销毁而移除，导致闭包及其捕获被永久持有） `R-rust-g0d7b79`
- [ ] 写带早退的请求处理函数时，必须在所有 early return 之后才执行状态修改/清除类副作用，禁止在校验之前触碰共享状态；互斥状态位的设置必须收敛到单一 helper，禁止在多个调用点复制粘贴分支赋值。（状态清除被放在早退 return 之前，导致集合成员与协议状态脱节） `R-rust-gc244c4`
- [ ] 新增枚举/类型成员时，必须 grep 该类型字符串在全仓库的所有白名单、switch 和能力矩阵并逐一登记；禁止假设新类型自动继承既有能力。（新增笔记类型未登记到 READ_ONLY_CAPABLE_TYPES，只读标签无法解锁） `R-univ-gcd9120`
- [ ] 删除或移动启动/初始化代码时必须先枚举其运行时副作用并逐条在新位置等价重建，禁止把引用了历史 issue 的『启动时处理既有状态』代码当作死代码删除；改变 await 初始化顺序必须单独提交并论证依赖关系。（重构启动流程时丢失了浏览器启动前已打开页面的内容脚本补注入） `R-univ-g463156`
- [ ] 写在 Promise executor 或手工管理 resolve 的异步流程中，每个分支（包括清理/退出分支）必须先调用 resolve 或 reject 再 return；禁止只执行清理函数就提前 return。优先用 async 函数 + throw 替代手工 executor，让遗漏的完成路径变成未捕获异常而非静默挂起。（异步初始化流程中失败分支提前 return 导致 Promise 永不 resolve） `R-univ-g532625`
- [ ] 写多阶段处理管线的差异归因时，必须先判断目标阶段是否运行，并用该条记录记录的各阶段命中信息重放、扣除其他阶段能解释的改动；禁止仅凭输入输出两端的整体 diff 把改动归给单一阶段。设计持久化 schema 时必须为每个有副作用的阶段写入是否生效及命中详情，禁止只存首尾文本。（多阶段文本管线的结果被整体归因给单一阶段：差异对比未扣除词典和规则等其他阶段的改动） `R-univ-gf258d7`
- [ ] 写 GUI/框架代码时必须通过容器的官方 setter（move_/put/set_size_request 等）修改子元素几何，禁止直接写底层 allocation 或绕过布局系统；禁止用创建时缓存的布尔/标志表示可变的环境状态（父容器、挂载点），必须在使用时动态查询；做类型分派时必须用类型转换/instanceof（覆盖子类），禁止与类型名字符串精确相等比较。（绕过布局容器的几何管理：对子控件手动 size_allocate 会被下一次布局覆盖） `R-rust-gb9e83e`
- [ ] 写 resource map / registry 时必须用'刚创建的那个实例'自己的 id 做键，禁止在回调/闭包里复用外层作用域里现成的父级或发起者 id；插入前自问：同一发起者触发两次会怎样？（资源生命周期表用外层上下文的 id 做键，同源多实例互相覆盖销毁） `R-rust-gfef12c`

## release
- [ ] 写 CI 配置中的 template/include 引用路径时，必须先核对目标文件在仓库中的真实位置；禁止在移动/重命名文件后只改文件本身而不全局更新引用字符串。（CI 模板引用路径未随文件移动/重命名同步更新） `R-univ-ga34eab`
- [ ] 写 rust-toolchain.toml（或任何被 Nix/flake 用 sha256 固定的文件）升级时必须同步更新引用处的哈希，禁止只改 channel 版本号。（Rust toolchain bump must update flake pinned sha256 in lockstep） `R-rust-g83fb2b`
- [ ] 修改被另一个文件用哈希/checksum 锚定的文件时，必须同步重新生成哈希或让工具代劳，禁止只改版本号内容。（Pin 锁定文件与哈希必须成对更新，避免漂移） `R-univ-g83c0bf`
- [ ] 写批量修改 workspace/monorepo 包版本的脚本时，必须让后续 install/sync/build 命令覆盖与修改相同的范围（--all-packages/--workspaces 等）；禁止依赖其他步骤的隐式副作用来修复环境状态。（bump recipe must sync the full uv workspace, not just the root project） `R-univ-gf47025`
- [ ] 写打包/构建相关改动时，必须先确认产物路径被 .gitignore 覆盖，禁止把 zip/bundle/二进制产物 git add 进版本库。（构建产物/二进制文件被提交进仓库后需删除清理） `R-univ-g660c2e`
- [ ] 在工具脚本中使用版本敏感的 stdlib API（如 tomllib、asyncio 新函数）时，必须做 try/except 兜底或显式声明最低解释器版本；禁止假设执行环境的 Python 版本与你本地一致。（tomllib 仅 Python 3.11+ 可用，脚本硬编码 import 导致旧解释器上炸） `R-python-gda4497`
- [ ] 写版本号/常量展示时必须从单一来源（package.json 或构建注入的常量）读取，禁止把版本硬编码进 UI 文案并用 sed 正则同步多处副本；任何文本替换脚本必须校验替换确实发生（grep 验证或 sed 零匹配即失败）。（版本号散落在多处文本里，靠 release 脚本 sed 正则同步） `R-univ-g4a84af`
- [ ] 写 .gitignore 时必须把 lockfile/依赖解析文件（pnpm-lock.yaml、package-lock.json、Cargo.lock、go.sum、poetry.lock）视为需要提交的源码，禁止将它们删除或加入忽略列表；写忽略条目时必须核对工具实际产出的确切文件名（含点号），禁止凭记忆拼写。（误把 lockfile 当作本地生成物删除并加入 .gitignore） `R-univ-g58c6dc`
- [ ] 写文档或 manifest 时，凡是可由代码/目录/tag 派生的数字（数量、版本），必须由脚本生成或加守卫校验，禁止在多处手写副本。（手写派生统计数字（技能数/版本号）散落多处必然漂移） `R-univ-g9b7aac`
- [ ] 写 #[cfg(target_os)] / #ifdef 等平台分支时，必须在 CI 矩阵中为每个目标平台至少跑一次编译检查；禁止只在当前平台验证后就合入平台专属代码。（平台专属代码（macOS UI）从未在开发/CI 环境编译，直到 release 才暴露编译错误） `R-rust-gc07f35`
- [ ] 写平台特定 FFI/AppKit/WinAPI 调用时必须以所用依赖的实际生成签名（docs.rs 或绑定源码）为准，禁止凭记忆拼写 API；凡是被 cfg(target_os) 隔离的代码，必须在 CI 对每个目标平台执行 cargo check/clippy，禁止只依赖开发机平台编译。（凭记忆手写 AppKit/FFI 调用，只有 macOS release CI 才编译到） `R-rust-ge678ee`
- [ ] 写 Dockerfile/容器构建脚本时必须把它当作从零开始的干净环境，逐一核对 build.rs 或代码生成器调用的外部工具（protoc、cmake、clang 等）是否显式安装；禁止仅凭本地已能编译就假设依赖齐全，改动后必须实际跑一次容器构建。（Dockerfile 缺少构建期代码生成依赖（protoc）导致镜像构建失败） `R-rust-g9078fb`
- [ ] 写结构化文档（CHANGELOG/README 区块）时必须每次追加都补全整个区块骨架（标题、分隔行、空行），禁止只追加裸条目内容到文件顶部。（CHANGELOG 缺少版本标题分隔行导致新条目被归入上一版本） `R-univ-g15c3fb`
- [ ] 写 CI/脚本中调用外部 CLI 时必须用该工具的 --help 或文档核实每个标志属于哪个子命令，禁止凭同工具其他子命令的标志类推；写会被下游工具解析的配置文件（app.json、package.json 等）时必须显式提供全部被消费的字段，并在 CI 早期对派生值（versionCode、版本号）做正数性断言。（CI 配置里的 CLI 标志与生成器输入未验证：eas upload 使用不存在的标志 + app.json 缺 sdkVersion 导致 versionCode=0） `R-univ-g3d8b0c`
- [ ] 写 CI 工作流时，凡是工作流自身会 commit+push 的步骤，必须在 commit message 中加 [skip ci] 或用 actor/paths 条件豁免自身触发；禁止只监听 push 而不加任何自触发防护地生成新 commit。（CI 自动提交未加 [skip ci] 触发无限发布循环） `R-univ-ge393a3`
- [ ] 写项目元数据（联系邮箱、版权主体、品牌名）时必须集中到单一配置源并由守卫测试/CI 校验一致性，禁止在多个文档中硬编码可变字符串后靠手动替换。（开源准备改动混入失效联系邮箱与凭空实体后缀，品牌文案改动缺乏单一事实来源） `R-univ-g693cef`
- [ ] 写 GitHub Actions 等『路径即契约』的配置文件时必须精确复制官方文档中的路径与文件名（.github/workflows/ 复数）；禁止凭记忆拼写约定目录名，创建后必须验证其能被对应平台识别。（GitHub Actions workflow 放错目录导致发布流水线永不触发） `R-univ-g413d98`
- [ ] 解决合并冲突时必须理解两侧变更的业务语义后再选择保留哪一侧，禁止机械删除冲突标记后默认保留 HEAD；含版本号、配置值、依赖版本的冲突解决后必须在提交信息或 PR 中说明选择理由。（解决合并冲突时保留错误版本号，冲突标记被删但版本选择错误） `R-univ-gcc24bb`
- [ ] 为项目新增 target/工具链/平台构建配置时，必须逐项核对已支持 target 的 rustflags/链接选项并显式复制，禁止依赖新工具链的默认链接行为；发布产物必须在不含开发依赖（MSYS2 等）的干净环境验证，禁止只在构建机上跑通就算验证。（新增非 MSVC Windows 目标时未静态链接 C 运行时，产物依赖开发机才有的 DLL） `R-rust-g701d5d`
- [ ] 写 CI/发布 workflow 时，必须保证发布路径在打真实 tag 之前被 CI 至少演练过一次（复用 workflow_call/composite action，publish 步骤加 ref 守卫）；禁止让 tag 触发的 workflow 包含任何从未在 push/PR 流水线中执行过的新步骤或新 action 版本。（CI 不覆盖发布路径：release workflow 直到第一次真实打 tag 才第一次运行） `R-univ-g3e098b`
- [ ] 写多平台 Dockerfile 时，依赖/包安装阶段必须加 `FROM --platform=$BUILDPLATFORM` 并用包管理器的 --os/--cpu/--libc 类标志安装目标平台依赖，禁止在 QEMU 模拟下运行 npm install/pip install 等安装命令或执行原生二进制。写 CI 多平台构建 job 时必须给每个构建步骤设 timeout-minutes 并至少重试一次，禁止让单步故障占满 runner 默认 6 小时上限。（多平台 Docker 构建用 QEMU 模拟跑原生安装，应改为在 BUILDPLATFORM 上用包管理器跨平台标志安装） `R-univ-g86fd9a`
- [ ] 写 shell 脚本调用外部命令时，必须对可能为空的可选变量做 ${var:+...} 展开或空值分支，禁止把可空变量直接引号内插成固定位置参数。（release.sh 中未加引号的变量展开为空参数传给 pip install） `R-univ-gc4594d`
- [ ] 写 Dockerfile COPY shell 脚本时必须同时用 .gitattributes 固定 LF 并在 RUN 里剥离 `\r` 兜底；禁止假设所有贡献者的 checkout 行尾都是 LF。（entrypoint.sh 带 CRLF 行尾导致容器 exec 报 no such file or directory） `R-univ-gba36cb`
- [ ] 写 CI workflow 时，必须把每个第三方命令的安装步骤放进调用它的同一个 job（job 间环境互不共享），并先确认该包管理器装出来的是 CLI 可执行文件而非同名库；禁止用日常 CI 全绿代替对 tag 触发的 release 流水线的实际验证。（CI 依赖装错 job：构建 job 装 xattr、发版 job 用 xattr，tag 触发才当场炸） `R-univ-gc15216`
- [ ] 写 rust-version/工具链要求时必须让它只有一个权威来源并让 CI 校验一致；禁止在 Cargo.toml、CI、Dockerfile 三处各自独立声明版本而没有任何 parity 检查。（MSRV 声明、构建工具链与镜像环境三方漂移） `R-rust-g10ec9e`
- [ ] 写 LICENSE 等标准许可证文件时必须保持逐字原文、禁止追加任何附注或章节；额外的范围说明、免责声明、商标声明必须放到 NOTICE.md 等独立文件，并从 README 链接过去。（向 LICENSE 文件追加附注会破坏 GitHub 的许可证自动识别） `R-univ-g57a0cd`
- [ ] 修改或发布带 manifest（pyproject.toml/package.json/Cargo.toml）的项目时，必须让 version 字段与实际发布版本同步；禁止把版本号当静态占位值一劳永逸。（pyproject.toml 中 version 字段未随发布更新，硬编码占位值残留） `R-univ-ge28110`
- [ ] 初始化任何新项目时，必须在写第一行业务代码之前创建包含构建产物目录（Rust 的 target/、Node 的 node_modules/ 与 dist/ 等）的 .gitignore；禁止将构建产物、二进制、编译缓存提交进版本库。（构建产物目录未写进 .gitignore，导致 target/ 二进制与缓存被提交进仓库） `R-rust-g63779a`
- [ ] 写 CI 交叉编译步骤时必须优先使用 cross / cargo-zigbuild 等成熟封装工具并锁定版本，禁止手写 wget/tar 下载第三方工具链再手动拼 PATH。（CI 中手写工具链下载步骤不可靠，应使用 cross 等成熟工具做交叉编译） `R-rust-g9ec6f8`
- [ ] 写 CI 发布矩阵和构建 target 列表时必须只保留有真实消费者的产物，禁止从模板照搬 universal/ exotic triple；删除一个构建 target 时必须同步清理 package.json targets、npm scripts 和 workflow needs 三处引用。（universal napi 构建产物无真实消费者却全量维护，发布流水线为不存在的目标买单） `R-rust-ge6b6e9`
- [ ] 写 CI 构建矩阵时必须让每一项对应项目实际声明支持的平台/产物，禁止照抄模板里的全平台列表；新增平台支持时同步增删矩阵与包清单。（CI 矩阵照抄上游 napi-rs 模板，包含项目从不支持的目标平台） `R-univ-g991174`
- [ ] 写发布资源 URL（appcast、release 链接、下载直链）时必须以仓库真实 tag 为准并在 CI 中校验 URL 可达，禁止凭记忆硬编码带 v/不带 v 的版本前缀。（Sparkle appcast 下载 URL 带错 v 前缀导致更新无法下载） `R-univ-g388c4f`
- [ ] 写识别自动机器人/外部生成内容的规则时，必须锚定其有契约保证的稳定标识（签名 trailer、作者字段、token 格式），禁止用正则精确匹配其可自由变化的人类可读文案。（豁免自动机器人提交时用脆弱的正则匹配其完整文案） `R-univ-g50799c`
- [ ] 写任何把文件路径交给模板引擎/loader 的代码时，必须确认引擎期望的是 loader 命名空间的相对标识符还是文件系统绝对路径，二者不可混用；禁止把 os.walk 拼出的绝对路径直接当作模板名传给解析/渲染 API。（模板加载路径必须以 loader 相对形式传入，绝不能拼接绝对文件系统路径） `R-univ-g125109`
- [ ] 写解析 CHANGELOG/release notes 等结构化文本的 shell 片段时，必须显式处理标题的可变后缀（如 `- DATE`）并打印/断言提取结果非空；禁止在提取为空时静默降级到 fallback 文案而不输出警告。（CI 中用 awk 正则解析 CHANGELOG 标题时格式假设过窄，导致发布说明提取失败） `R-univ-g9f48f4`
- [ ] 写发布二进制/应用的 Rust（或任何带 lockfile 的）仓库时，必须提交 lockfile 到版本库；禁止在应用类仓库的 .gitignore 中写 Cargo.lock 等锁文件。（发布型 Rust 项目错误地 gitignore Cargo.lock，导致 CI 构建不可复现） `R-rust-g799988`
- [ ] 写 CI 缓存配置时，缓存 key 必须包含一个手工版本号（如 v2-），且任何新增/删除/修改缓存路径的操作必须同步 bump 该版本号；禁止在 CI 中用 'latest' 声明工具链版本。（CI 构建产物缓存 key 未随产物内容演进（缺少构建前置产物 + 未 bump key 导致 stale 缓存）） `R-univ-g0a2ae0`
- [ ] 写版本号时必须在所有清单间建立单一事实来源并由脚本派生，禁止在多个文件手工复制同一版本字符串或在 README 硬编码含版本的下载链接。（版本号散落多个清单文件，靠手工逐一 bump 导致遗漏与漂移） `R-univ-gb30af0`
- [ ] 写 Dockerfile apk/ap-ge t 等滚动淘汰仓库的依赖时，禁止对带 revision（-rN）的包版本做精确 pin，除非包来自你自建的长期保留仓库；可复现性用基础镜像 digest 锁，不依赖上游历史版本可用。更新这类 pin 时必须同步验证该版本在目标 Alpine release 仓库中真实存在。（精确锁定的 Alpine 包版本会从上游仓库消失，Docker 构建随上游静默腐坏） `R-univ-gc07982`
- [ ] 写 Dockerfile pin 精确包版本时，必须同时提供自动 bump 机制（Renovate 等）或在 CI 用干净缓存验证 pin 仍存在于上游仓库；禁止对滚动仓库里的非关键包做精确 pin 而无维护手段。（Dockerfile 精确 pin 的 Alpine 包版本会随上游仓库滚动而失效） `R-univ-g4d348f`
- [ ] 写解析 changelog/README 等外部维护的 markdown 时，必须用结构锚点（如 `startsWith('## [version] ')` 加边界空格）匹配标题，禁止对整行做 `===` 全等匹配；找不到时错误信息必须打印实际存在的标题样例以便诊断格式漂移。（解析结构化文档时用全等匹配标题，格式微小变化即静默失配） `R-univ-g09c17c`
- [ ] 写 CI 发布/鉴权步骤时必须显式钉住或升级涉及新协议（OIDC、trusted publishing 等）的工具版本，禁止假设 runner 预装工具链满足版本要求。（发布工作流硬编码工具链版本假设：npm 内置版本不满足 OIDC 发布要求） `R-univ-g288cc9`
- [ ] 写 LICENSE 等规范/法律类文件时必须逐字复制官方 canonical 全文，禁止自行改写、摘要或在其中插入项目自述；自述内容一律放到 README。（自写许可证摘要替代 canonical 许可证全文导致许可证文件无效） `R-univ-g6dd91b`
- [ ] 写针对外部异步系统的轮询验证时，预算必须是实测最坏值的至少 2 倍，禁止凭直觉填小数字；写失败信息时必须区分'超时可能仍在进行'与'确认失败'两种情况，禁止把超时归因到某个具体配置原因。（对外部异步服务的验证重试预算按猜测设置，且多目标共享预算但完成时间不同） `R-univ-g728930`
- [ ] 写平台专属逻辑（特定文件后缀、注册表、路径分隔符、API）时，必须给函数和调用方加相同的 #[cfg(target_os)] 门控；禁止让平台专属代码在无关平台下无条件编译。（平台专属辅助函数未用 #[cfg] 门控，编译器无法发现 Windows-only 代码） `R-rust-g33aad0`
- [ ] 写 CI 发布流水线时，凡有多个工具会创建/更新同一个 release/artifact，必须把前一步生成的 notes/title 作为显式输出透传给每一个后续写入者，禁止假设先前写入的元数据会保留。向 GITHUB_OUTPUT 写多行内容必须用 key<<定界符 的 heredoc 语法，禁止直接 echo key=${多行变量}。（CI 多工具共写同一 Release：后写者覆盖 notes，元数据必须显式透传） `R-univ-gbfef82`
- [ ] 写自更新/自替换（updater、installer、hot-swap）逻辑时，必须逐平台确认该 API 是否终止当前进程、由谁负责 relaunch；凡 install 成功后返回控制权的平台，必须在成功路径显式调用重启，失败路径禁止重启。禁止假设 install 自带 relaunch。（自更新 install 成功后必须显式请求重启：不能假设 updater 的 install API 跨平台都自带 relaunch） `R-electron-g65a93f`
- [ ] 写 publish/release 打包脚本时必须把所有构建产物的前置命令显式挂到钩子（prepublishOnly/prebuild）或入口守卫上，禁止假设产物已存在或依赖人工记忆执行顺序。（构建产物依赖前置步骤，发布脚本缺少前置守卫） `R-univ-gfc4ce5`
- [ ] 写 CI 部署步骤时必须优先使用官方 action 的扩展点（preCommands、version 输入）或工具自身的配置文件，禁止用 `npm install -g`/`pip install` 手动装工具来绕过版本问题；部署类配置（routes、custom domain、env）必须写进部署工具的声明式配置文件，禁止只留在口头或脚本注释里。（CI 部署用全局 npm install 绕过 wrangler-action，而不用其原生 preCommands/routes 配置） `R-univ-g46ea55`
- [ ] 写自动化 commit / 脚本推进仓库状态时，必须让所有跨文件不变量的每一半都在同一个自动化步骤里落地，禁止把任何一半留给"人下次记得"；带 [skip ci]（或任何跳过校验标记）的 commit，必须在别处用结构化守卫测试覆盖其内容契约。手工修复首次事故时，若根因是自动化缺口，必须同时补自动化，禁止只手工修复后留待复发。（自动化 commit 只改不变量的一半，skip-ci 把红延迟到下一个无关 PR） `R-univ-gb5e834`
- [ ] 写发布流程时必须让 CI 从分支名/tag/package.json 版本号中提取版本并做一致性断言，禁止把'记得打 tag/发 release'留给人工记忆。（发布分支直接 merge，缺少 tag 与 release 一一对应的门禁校验） `R-univ-g2ff32e`
- [ ] 写 CI 脚本安装构建/打包工具时必须钉死版本并锁依赖解析（如 --version + --locked），禁止裸 `cargo install <name>` / `npm i -g <pkg>` / `pip install <pkg>`；写不熟悉的 DSL（Inno Setup、YAML action 语法）时必须查证语法存在，禁止凭记忆发明 flag。（CI 中安装构建工具不锁版本：依赖图漂移导致发布流水线随机炸） `R-rust-gdbc5f9`
- [ ] 写 CI 发布流程时必须从单一事实来源（Cargo.toml/package.json 等）动态解析版本号，禁止在任何 YAML、文件名、UI 文案中硬编码版本字符串；publish-release job 必须显式声明 contents: write 并设 fail_on_unmatched_files；YAML 内嵌文案禁止使用非 ASCII 标点（em-dash 等）。（硬编码版本号与发布流程：tag/文件名/manifest 版本多处重复且发布门禁缺失） `R-univ-g83bc37`
- [ ] 写多步构建/后处理脚本时必须为每个工具显式声明输入与输出文件并在步骤内立即替换回原文件，禁止依赖工具'可能原地修改'的假设或用 glob 清理临时文件来掩盖未回写的产物；管线末尾必须校验最终产物的关键字段而非只看退出码。（构建管线多步后处理时 .fix 中间产物未回写，导致发布的字体里 STAT 表为空） `R-univ-gc746e3`
- [ ] 写构建/生成脚本时，修改产物生成参数前必须先在目标平台验证输出效果（截图、渲染、反编译比对），禁止因 flag 名字含 compatibility/fix 就默认其安全而跳过验证；修复'某平台显示异常'类问题时禁止凭参数名猜测原因叠加补偿性开关。（构建工具的'兼容性'flag 副作用只在目标平台上可见，构建脚本成功≠产物正确） `R-univ-g0cf0d8`
- [ ] 写调用外部工具/参考实现的命令行参数时，必须逐字对照权威来源（官方导出、上游配置）并注明出处，禁止凭记忆增删 flag 或保留注释掉的历史参数。（复制/手写外部工具命令行参数时凭记忆改动，偏离上游参考配置） `R-univ-g3e7b95`
- [ ] 写发布/部署脚本时必须在入口显式校验所有凭据环境变量（缺失即 fail fast），禁止用 os.environ.get 直接拼认证头或硬编码仓库/组织名；写 CI workflow 时，凡是要写（release/artifact/push）的 job 必须显式声明 permissions 块，禁止依赖平台默认权限。（发布流水线依赖隐式特权与硬编码仓库，GHA 平台演进后静默失效） `R-univ-g06626c`
- [ ] 重命名或移动文件/路径时，必须全仓库搜索旧标识符并更新所有引用（含 Makefile、文档、聚合脚本），禁止只改自身和眼前一处调用点就提交。（脚本文件重命名加 .sh 后，Makefile 与文档中的调用路径未同步更新） `R-univ-gaec0bb`
- [ ] 写 Dockerfile 引用任何脚本作为 CMD/ENTRYPOINT 时，必须在镜像内显式 chmod +x 或用 bash/sh 显式调用；禁止假设 git 里的文件保留宿主机可执行位。（Dockerfile 中 CMD 引用脚本前未 chmod +x，容器启动即失败） `R-univ-g5a4335`
- [ ] 写依赖 nightly rustc 内部 API 的项目时，必须把工具链升级、rustc-* import 修正和文档中的版本号当作一个原子变更；禁止在多份文档中各自硬编码工具链版本号。（Nightly 工具链版本硬编码在多处文档，升级时产生漂移） `R-rust-g500627`
- [ ] 给任何符号加 #[cfg(...)] 门控时，必须立即全局搜索该符号的所有引用点并同步加同样的 cfg（或通过统一接口隐藏平台差异）；禁止只在定义处加 cfg 而留下无条件的 pub use / 注册 / 调用。（cfg-gated 类型必须在所有消费点（注册/re-export）同步加 cfg，否则跨平台构建出错） `R-rust-g105efb`
- [ ] 写发布配置时必须确认目标仓库类型满足平台的 release 限制，且仓库 URL/名称只允许在一处定义、其余地方引用；禁止在客户端代码里硬编码 release 页面 URL 而不同步更新发布脚本。（在镜像仓库发布 release 资产被平台拒绝，且客户端硬编码了旧仓库 URL） `R-rust-g3da346`
- [ ] 写 package.json 生命周期钩子时必须按触发命令精确选钩子（改版本号用 preversion/postversion，发 npm 包用 prepublishOnly），禁止把脚本挂到'听起来像'的钩子上。（npm 生命周期钩子选错：prepublishOnly 不会在 version 命令时触发） `R-univ-g173cdb`
- [ ] 写 npm 包打包配置时，必须把 files 字段列出的文件准备好放在包自身的 prepack/build 脚本里；禁止用 CI/发布 workflow 里的 cp 步骤向包目录注入内容。（发布流水线用 CI 步骤复制文件进包目录，导致发布的包内容依赖构建环境） `R-univ-g458c68`
- [ ] 写多包发布脚本时，必须从每个包自己的 manifest 读取版本号，禁止把根 manifest / tag / 环境变量里的单一版本号套用到所有包。（多 crate 发布脚本用单一全局版本号，忽略每个 crate 各自的 version） `R-rust-gd939c6`
- [ ] 写测试断言或文档时，凡涉及包版本号必须从构建系统注入的常量（如 env!("CARGO_PKG_VERSION")）读取，禁止把版本号硬编码成字面量字符串；发布升版本时只允许修改单一事实来源（workspace.package.version），其余位置通过继承自动同步。（硬编码版本号代替 CARGO_PKG_VERSION 导致占位版本 0.0.0 混入断言与文档） `R-rust-gdf25d6`
- [ ] 写 LICENSE/版权头等含年份的元数据时，必须用脚本或 CI 在跨年/发布时自动校验更新，禁止手写字面量后放任不管。（LICENSE 版权年份未随新年/发布自动更新） `R-univ-gfba229`
- [ ] 写 Makefile recipe 时必须在同一逻辑行（用 ; \ 续行）内完成赋值和使用，shell 变量写 $$VAR、子命令写 $$(cmd)；禁止假设 recipe 各行共享 shell 变量，禁止把 $(cmd) 当作 shell 子命令替换。（Makefile 配方中每行独立 shell，$(VAR) 赋值导致子进程拿不到变量） `R-univ-g0fe51a`
- [ ] 从任何分支切出修复分支前，必须先切到集成分支（main）并更新后再切；禁止在非主干分支上直接建修复分支而不显式说明理由。合并 PR 后必须验证提交已可达 origin/main，禁止以'PR 显示 merged'为完成依据。（修复 PR 基于过期分支，合并后没进 main——分支基线必须先对齐再合并） `R-univ-g226792`
- [ ] 写 LICENSE 等静态法律声明文件时，必须把年份视为时间敏感数据并通过脚本注入或 CI 校验，禁止手写死年份后不设任何更新机制。（LICENSE 文件版权年份过期未随时间更新） `R-univ-g318d29`
- [ ] 写 CI 工作流时必须把 runner 镜像视为有 EOL 的依赖，集中管理版本并定期升级；禁止假设 runs-on 里的镜像标签永久可用、也禁止在镜像已进入 deprecated 状态后继续沿用。（CI runner 镜像到期未主动升级，导致流水线突然全红） `R-univ-g6ddf40`
- [ ] 写任何要提交到外部系统的清单/manifest 文件时，必须先用其官方 schema 在本地校验（长度、枚举、格式约束），禁止只依赖远端服务在发布时报错。生成描述性文案时，先查目标字段的硬上限再动笔。（发布清单字段需在本地校验外部 schema 约束（如长度上限），不能等远端拒绝才发现） `R-univ-geb98a6`
- [ ] 写 CI 发布/部署步骤时必须用显式条件（检查是否有待发布内容）处理'无事可做'的空集分支，禁止用 continue-on-error / `|| true` / 忽略退出码的方式让失败步骤变绿。（用 continue-on-error 掩盖发布流程失败，而不是修复失败根因） `R-univ-g7f9d11`
- [ ] 在 YAML/CI 配置里写多行内联 shell 时，每个语句必须以 `;` 结尾，禁止依赖换行作为命令分隔符；复杂逻辑必须提取成独立脚本文件再做语法检查，禁止内联超过 2-3 条命令。（CI 多行 shell 脚本里漏写分号导致语句被吞） `R-univ-g7ea352`
- [ ] 写 CI/构建配置中的路径时必须使用工具文档推荐的最简规范形式，禁止添加 `./` 等装饰性前缀并假设与裸路径语义等价。（CI 配置中路径写法依赖工具对 `./` 前缀的解析，不能假设等价） `R-univ-g95fe85`
- [ ] 写调用外部 CLI 工具的脚本时，必须按该工具文档确认路径参数格式（目录是否允许尾斜杠、相对/绝对），禁止凭 shell 习惯假设路径写法语义无关。（打包脚本向 CLI 工具传目录参数时尾斜杠导致路径语义变化） `R-univ-gf90b60`
- [ ] 在 CI 中编写平台特定的文件/归档操作时，必须直接调用一个保证存在的工具二进制文件（如 Windows 上的 tar.exe）并使用 argv 参数；禁止生成调用 shell 解释器（powershell/pwsh/bash -Command/-c）并带有字符串拼接参数的命令。（CI 中通过外部命令打包压缩文件时，平台分支依赖脆弱的 shell 调用而非可移植工具） `R-univ-g991a9d`
- [ ] 写跨平台分支逻辑时必须显式枚举所有已知平台并对未知值报错，禁止用裸 else 把多平台问题二分化兜底。写 CI 产物上传清单时必须覆盖该构建类型所有可能产物（含符号/调试文件），禁止只枚举上次见过的扩展名。（Release 符号打包脚本只覆盖 darwin/windows，漏掉 linux 的 .so.dwp） `R-univ-ge75c77`
- [ ] 写 Rust edition 升级时必须运行 cargo fix --edition 并执行完整 cargo test，禁止把 edition bump 当成纯格式化 commit（wip: fix fmt）合并。（Rust 2024 edition 迁移不是 fmt --fix 能自动完成的：import 排序/末尾换行是迁移要求而非纯风格） `R-rust-g48157d`
- [ ] 写 commit 时必须让标题覆盖 diff 中所有实质性变更，禁止把 LICENSE/许可 classifier 等法律性文件改动夹带进无关的技术修复 commit；改许可证时必须单独 commit 并在标题中显式声明新旧许可证。（许可证从 MIT 静默换成 GPLv3，被夹带在 ruff 配置修复 commit 中） `R-univ-gdcb0d8`
- [ ] 生成/修改 bat 的 checklist:重定向只有 `>nul 2>nul`;延时用 `ping -n N 127.0.0.1 >nul`;行尾 CRLF;文件名 ASCII（bash 习惯写坏 bat(重定向/timeout/中文文件名) Bash Habits Break Batch Files） `R-univ-g8c065b`
- [ ] 推 CI 前先分辨"本地绿 CI 红"属于哪种形态：目录差异 / 版本差 / 硬件差 / 平台差——对症下药，别盲改（本地绿 CI 红——环境不同构三形态 Local Green CI Red; Environment Skew） `R-rust-g70a2ca`
- [ ] 写依赖升级或 MSRV 提升时，必须全局搜索旧版本号字符串并把所有出现处（Cargo.toml、rust-toolchain.toml、CI workflow）一起改掉；禁止只改手头正在编辑的那个文件就宣布完成。（升级依赖提升 MSRV 时遗漏同步 CI/toolchain 中的版本引用） `R-rust-g79812a`
- [ ] 写版本号、外部文档链接这类事实时必须只有一个权威来源，其余位置由生成或守卫测试派生；禁止把同一信息手动复制到多个文件中各改各的。（文档模板与生成产物中的版本号/链接手动更新导致漂移） `R-rust-g7fed3a`
- [ ] 写 npm/pypi/cargo 等包发布脚本时，必须根据版本号显式计算 dist-tag（prerelease 用其标识符，稳定版用 latest），禁止依赖默认 tag 发布含 prerelease 的版本。写 package.json 的 repository/publishConfig 等字段时必须使用规范要求的对象形态，禁止用简化字符串写法。（npm prerelease 版本必须显式设置 dist-tag，否则会覆盖 latest） `R-univ-g173d98`
- [ ] 写 Dockerfile/安装脚本时，必须为 RUN 中实际调用的每个可执行文件显式安装对应的包，禁止假设语言运行时自带其包管理器（python3≠pip3、node≠npm 的安装）或其他隐式捆绑。（Alpine 的 apk 包与 python 可执行文件分离，装 python3 不等于装 pip3） `R-univ-gd4e224`
- [ ] 写 Dockerfile COPY 二进制/可执行脚本到镜像时必须加 --chmod=0755，禁止依赖源文件权限位穿透 CI artifact 或 build context。（容器 COPY 二进制时丢失文件执行权限） `R-univ-g17529d`
- [ ] 写 SPA 部署到带子路径的静态托管（GitHub Pages 等）时，必须显式配置 Router/构建的 base_path 并放置 .nojekyll（或等价的关闭托管方构建处理），禁止以"本地能跑"替代部署后的真实 URL 冒烟验证。（GitHub Pages 部署 SPA 必须同时处理 Jekyll 处理与 Router base_path） `R-rust-g41be77`
- [ ] 写构建脚本时必须让构建工具（Trunk/Vite/webpack 等）处理所有进入产物目录的 HTML/入口文件，禁止用 cp/手动替换直接覆盖工具生成的产物；需要定制产物时要么传自定义入口给工具，要么从工具输出中提取注入片段后合并。（构建脚本绕过 Trunk 的 HTML 处理，手工拷贝 HTML 导致 WASM/JS 资源引用丢失） `R-rust-g579fb4`
- [ ] 写构建/部署脚本对产物做后处理注入时，必须先 grep 检查目标内容是否已由构建器生成（幂等守卫），禁止假设产物内容与源码一致而直接追加。同一资源只允许一个供给路径，改构建配置时必须全文搜索所有 sed/patch/注入逻辑同步核对。（构建产物注入与源码运行时注入重复：路由初始化脚本被 CI 注入两次） `R-univ-gce5b61`
- [ ] 写子路径部署时必须先用框架原生的 base_path/环境变量机制，禁止用 sed 改配置文件或按 hostname 正则猜部署前缀；禁止在 CI 里临时改写受版本控制的配置文件。（不要用 sed/运行时检测自造 base path 处理，优先用框架官方配置通道） `R-rust-gbae112`
- [ ] 写构建配置时必须把 base/public_url/publicPath 当作按环境区分的值，禁止用一份配置同时服务本地开发和子路径部署；涉及子路径托管时必须在 CI 构建命令里显式传入对应配置。（构建产物部署到子路径时 public_url 必须区分环境） `R-rust-g6aca6b`
- [ ] 构建工具报错时必须先读错误定位到具体配置项并在工具的官方配置点修复；禁止用自定义脚本复刻工具内部流程或维护多份平行构建脚本。（绕过构建工具手写 shell 脚本复制/替换产物，而不是把优化配置交给工具本身） `R-rust-gce52e7`
- [ ] 写带 hash 命名动态 import 的 SPA 时，必须为『页面存活期间资源被重新部署替换』注册 preload/import 失败的恢复逻辑（reload 一次 + 幂等守卫），禁止假设已加载的 chunk 引用永远有效。（重新部署后 code-split chunk 失效：动态 import 404 导致长驻标签页功能失效） `R-univ-g3c6f61`
- [ ] 写 workspace 内私有 crate 的 Cargo.toml 时必须加 publish = false；禁止在 supply-chain 审计配置里留空 ignore 占位，添加任何 advisory ignore 时必须附 reason 说明不可利用原因。（内部 workspace crate 缺少 publish=false，且新出现的 RUSTSEC 告警未配理由化 ignore，导致发布/审计门禁首次运行即失败） `R-rust-g6f92e2`
- [ ] 写 Cargo.toml（或任何包管理器清单）时必须确保所有 path 依赖位于仓库根目录之内；禁止用指向仓库外 sibling 目录的相对路径依赖来'让本地先编译过'。（跨仓库依赖指向仓库外相对路径导致 CI 无法构建） `R-rust-g6685d6`
- [ ] 写含年份的版权声明、版本号、时间戳类'随时间变化的常量'时，必须同时提供更新或校验机制；禁止把它们当一次性静态文本提交后不再维护。（LICENSE 版权年份硬编码过时） `R-univ-ge93bfa`
- [ ] 写提权进程、服务或安装器代码时，必须显式解析每用户资源（注册表 HKCU、用户目录、SendTo 等）的真实属主，禁止隐式依赖当前进程用户的 HKCU/HOME/GetFolderPath；同时文件路径判断和删除必须用 LiteralPath，禁止让路径中的 [] 等字符被当通配符解释。（卸载清理脚本在提权上下文中操作 HKCU/用户路径，清理的是提权账号而非资源属主账号） `R-univ-g70a279`
- [ ] 写模板、生成器或 Dockerfile 引用工具链版本时，必须从清单文件（rust-version、engines、toolchain）单一来源读取或加守卫测试断言一致；禁止手抄版本号且让快照测试忽略该行。（模板硬编码工具链版本与项目 MSRV 无一致性约束） `R-rust-g62fe14`
- [ ] 写解析固定列/带前缀协议（git --porcelain、--format=tsv 等）的代码时必须保留前导字符的语义、把'清洗输出'和'解析数据'分成两层；禁止对将用于结构化解析的命令输出做无条件 .trim()。（通用 trim/清洗吞掉协议前导空格，破坏固定列格式解析） `R-univ-gc452ea`
- [ ] 写 CI/CD workflow 时，凡包含发布、部署、上传产物步骤的 job，必须用不可变引用（tag、release 事件或 workflow_dispatch）做触发/条件，禁止用'push 到默认分支'作为发布条件。（publish 任务绑定 push main 而非 tag，导致每次合入主分支都隐式发布） `R-univ-g05e0d4`
- [ ] 写 cfg_attr(docsrs, feature(...)) 这类仅 nightly 激活的属性时，必须在 CI 里复现 docsrs 构建路径（RUSTDOCFLAGS=--cfg docsrs + nightly doc）；禁止假设 docs.rs 会替你验证从未本地执行的 cfg 分支。（doc_auto_cfg nightly feature was removed; docs.rs builds fail with dead feature flag） `R-rust-g002314`
- [ ] 写打包/沙箱构建（Nix、只读 vendor、容器）时必须假设 build script 会对自己的源目录做 fs::write，预先为其准备可写副本；禁止用 wrapper 包装 make/cc 等工具来运行时 chmod 打补丁。升级带 C build script 的 optional dependency 时必须同时更新对应的打包配置并在启用该 feature 的 CI 任务里验证。（build scripts copying read-only sources must be given a writable copy, not chmod-wrapped around the tool） `R-rust-gbe731a`
- [ ] 升级构建/文档工具版本时，必须检查其 changelog 中是否已内置你正用第三方插件实现的 capability，若内置则必须删除该插件及其配套配置；禁止保留指向 GitHub commit 而非语义化版本的依赖。（工具升级后应移除针对旧版缺陷的第三方 workaround，改用内置能力） `R-univ-g2ba052`
- [ ] 写发布 CI 时必须把 runner 和构建工具链锁定到具体版本，禁止依赖 ubuntu-latest 这类浮动标签做发布构建；升级构建/打包依赖时必须验证最终产物（dry-run 打包并检查关键元数据），禁止只看单元测试通过就发布。（CI runner 漂移 + 依赖升级引发的 Snap 打包路径破坏：发布配置必须在真实目标环境里构建验证） `R-univ-ge48818`
- [ ] 写库的 package.json 时必须逐条区分运行时 import 与仅构建/发布脚本使用的包，后者只能放 devDependencies；禁止把所有 import 一股脑塞进 dependencies。发现传递依赖污染时，修上游分类并升级，而不是在下游锁死或绕过。（构建期依赖被错误声明为 production dependency，经 caret 范围传递污染所有下游） `R-univ-gf1aa1e`
- [ ] 写打包/发布清单时必须盘点构建产物的原生运行时依赖（VC++ redist、.NET runtime 等）并显式声明；禁止只依赖开发机环境已存在的隐式库。（打包配置遗漏运行时原生依赖（VC++ Redistributable）） `R-univ-g52f498`
- [ ] 在 Dockerfile/CI 脚本里下载任何第三方二进制时，必须 pin 精确版本标签并校验 SHA-256，禁止使用 releases/latest/、master 分支或其他可漂移 URL。（Docker 构建中未固定第三方工具版本，依赖上游 latest release URL 导致构建随上游失效） `R-univ-g544f10`
- [ ] 写 PaaS/部署配置文件时必须显式声明 builder 和运行时版本，禁止依赖平台的自动探测或省略 build 段。（部署平台依赖默认构建探测导致构建失败，需显式声明 builder 与运行时版本） `R-univ-g0650bf`
- [ ] 生成多平台原生包发布脚本时，必须由 platform-arch → 目录的单一映射表驱动路径，并在复制/提交前校验二进制架构与目录及 package.json 的 os/cpu 一致；禁止手写或复制粘贴目录路径而不加校验。（发布产物放错平台目录：darwin-arm64 目录里装着 darwin-x64 二进制） `R-rust-g3cd935`
- [ ] 写发布/打包逻辑时必须通过 CI 流水线产出和分发平台二进制产物，禁止为了让文件能提交而删除 .gitignore 中的产物忽略规则或手工 add 二进制文件。（删除 .gitignore 中 *.node 规则并把编译产物直接提交进仓库） `R-univ-ge9f955`
- [ ] 写版本号、hash、字节数等可从构建/SCM 派生的元数据时，必须用构建期注入（env!/ldflags/BuildInfo）或从 manifest 单一来源读取，禁止在代码里手抄常量副本。（版本号写死常量：真实产品版本应从单一来源派生而非手抄） `R-univ-g96b3f8`
- [ ] 写安装器/包管理器的 choices 或组件选择时，必须先确认每个包变体的标识符命名规则并对后缀做归一化；禁止假设变体包（-devel/-dev/static）与基础包共用同一套 choices 配置，且精确匹配失败时禁止静默吞掉。（macOS installer 的 devel 包需要独立的 choices XML，复用 runtime 的会导致组件选择静默失效） `R-univ-g4f8d43`
- [ ] 写发布工具（semantic-release 等）配置时，必须显式设置 tagFormat 并核对目标平台的 tag 约定，禁止依赖工具默认值。凡发布产物需通过外部平台校验的，必须先确认平台对 tag/版本字符串的格式要求。（semantic-release 未显式配置 tagFormat，导致发布 tag 与宿主平台要求不匹配） `R-univ-gbcf9fd`
- [ ] 写发布自动化时，凡是会被原样发布/原样执行的文本产物（release notes、公告、安装命令），门禁必须校验其内容中的版本号等于正在发布的版本（整词匹配，防 1.x.x 被 1.x.y+ 前缀误配）；禁止只检查文件存在或与 HEAD 一致。一个产物要么纯生成要么纯提交，禁止保留相互矛盾的 gitignore 与 workflow 规则。（Release body 文件是静态提交物却无人校验其版本，发布时原样发布导致三个版本带旧 notes） `R-univ-g1c83f3`
- [ ] 写发布/生成类产物文件时，必须让"谁生成、谁提交、谁消费"三者的声明一致（gitignore 注释、脚本逻辑、CI 步骤互相对账），禁止只校验文件与 HEAD 一致而不校验内容包含本次版本/标识；发布守卫中匹配版本号必须用带负向断言的整词匹配，禁止裸 substring 匹配。（发布产物文件被 gitignore 且无版本校验，导致连续多个版本发布陈旧的 release notes） `R-univ-g14bd12`
- [ ] 写 npm 包发布配置时必须让 files 白名单覆盖 package.json 中所有入口字段（main/exports/types/bin/style）及 postinstall 等生命周期脚本引用的文件；禁止只验证本地构建成功就发布，必须用 npm pack --dry-run 或 tarball 安装冒烟测试验证'从 registry 安装后可用'。monorepo 子包必须设置 repository.directory。（npm 发布包清单缺失：files 白名单漏掉 postinstall 依赖与 repository 字段） `R-univ-g9c6c03`
- [ ] 写 HTML 页面时必须在 head 中包含完整的基础 meta 集合（charset、viewport、description、title），或从模板生成；禁止只凭记忆手写 head。（HTML 页面缺失 SEO/归属 meta 标签，靠 commit 才补上） `R-univ-gf48ac5`
- [ ] 创建新 HTML 页面时必须以项目中已满足规范的现有页面或 head 模板为起点复制，禁止手写空 head 逐个添加标签；项目要求多个页面遵守同一 head 规范时必须提供模板或脚手架。（新增 HTML 页面遗漏 description/author 等 meta 标签） `R-univ-g707dde`
- [ ] 新建 HTML 页面时必须先套用包含全部站点必备 meta 的完整 head 模板，禁止只写 charset/viewport 的最小骨架。（新增页面/入口文件遗漏必备 meta 标签（description/author 等）） `R-univ-gd15b8f`
- [ ] 写 HTML 页面时必须包含项目要求的完整 head 模板（至少 charset、viewport、description）；禁止提交缺少必填 meta 标签的页面。（新页面/HTML 文件缺少基础 metatags（description 等）） `R-univ-gae5d90`
- [ ] 写 refactor/fix 类提交时必须保持变更内容与提交类型语义一致，禁止在重构提交中修改依赖清单。（重构提交混入无关的依赖变更） `R-univ-g9cb4b6`
- [ ] 写约定式配置路径（.github、.gitlab-ci.yml、tsconfig.json 等）时必须逐字符核对路径，禁止在 mkdir/mv/git add 命令中引入尾随空格或不可见字符；改动后必须验证平台确实识别了该路径（如 workflow 在 CI 上出现）。（目录名含尾随空格导致 .github 配置整体失效） `R-univ-g89ba5f`
- [ ] 写项目自引用元数据（homepage、repository、文档内链）时必须从单一来源（package.json repository 字段或 CI 校验）派生，禁止把带 owner 的完整 URL 作为字面量复制到多处。（仓库 URL 硬编码在多处且大小写跟随旧账号名，改名后全部失效） `R-univ-g99b033`
- [ ] 写发布用元数据（manifest、action.yml、package 描述）时必须查询目标平台的硬性限制并添加守卫测试断言；禁止把元数据当纯文案交付而不校验。（External platform metadata limits must be enforced by guard tests, not trusted to review） `R-univ-g540e13`
- [ ] 写涉及多工具链（Rust+C、native+托管运行时）的构建/CI 时，必须把共享的版本/目标常量提升到单一位置（job 级 env 或配置文件）并加守卫测试断言各处一致；禁止依赖'不设置就用工具默认值'的隐式行为，也禁止只为其中一个工具链设置该值。（混合 Rust+C iOS 构建中部署目标由两个编译器各读各的，链接期才炸） `R-rust-g028360`
- [ ] 写 Dockerfile 时必须先确认项目实际的包管理器（由根目录锁文件决定）和 Node 版本（如 .nvmrc/package.json engines），禁止凭记忆写 yarn/npm 或硬编码旧版本号；改包管理器时必须同步更新 Dockerfile、CI 脚本和所有 COPY 的锁文件引用。（Dockerfile 中包管理器/Node 版本不一致导致构建失败） `R-univ-ge361ba`
- [ ] 写 Dockerfile 时必须为每个 RUN 的命令显式安装其工具（pnpm/hatch 等）和编译依赖（pkg-config、gcc），禁止假设基础镜像已包含；交付前必须实际 docker build 验证，不能只凭本地开发环境能跑。（Dockerfile 构建镜像缺少工具链依赖导致 autobuild 失败） `R-univ-g1faf83`
- [ ] 写多包发布项目时必须在每个被发布的包目录内确保 license 文件（或其符号链接）存在；禁止假设仓库根目录的 license 会被打包进子包发布产物。（Workspace 子 crate 缺少 license 文件导致发布不合规） `R-rust-g7813ab`
- [ ] 写共享 CI 模板时必须让所有会复用它的调用路径都能通过参数化覆盖关键配置，禁止对只适用单一发布变体的参数做无条件硬编码；新增管道变体时必须验证每条调用路径，不能只验证改动针对的那一条。（CI 管道模板按发布变体硬编码参数，非默认发布路径缺少必要配置导致 dotnet 安装失败） `R-univ-g48077e`
- [ ] 写多产物（多 RID/多平台/多 target）打包流水线时，必须把共享元数据收敛为单一事实来源并在每个装配点统一应用或校验，禁止只修改其中一条生成路径的模板就认为全部产物已更新。（SDK 生成的 RID 子包 nuspec 缺少共享元数据：多产物流水线只改模板不改生成路径） `R-univ-g90e5ac`
- [ ] 写 Dockerfile 时必须选择仍在官方支持期内的基础镜像标签，禁止锁定已 EOL 的语言版本或使用废弃指令（如 MAINTAINER）；凡改动依赖安装步骤，必须实际跑一次 docker build 验证。（Dockerfile 锁定已 EOL 的语言基础镜像导致构建失败） `R-univ-gab91be`
- [ ] 做依赖 major 升级时必须让代码适配与版本号变更出现在同一个 commit/PR，并在合并前跑 cargo check --workspace --all-targets；禁止把清单 bump 单独合并进共享分支、也禁止依赖'只改版本号'的 PR 不经任何编译验证就进入 main。（分组依赖大版本升级只 bump 了 Cargo.toml，没人验证合并后 main 能否编译） `R-rust-g9c9434`
- [ ] 写发布/部署流水线时必须复用（workflow_call / reusable workflow / include）CI 的同一套检查，禁止手抄 job 子集作为'发布版 CI'；凡存在聚合 required check，必须配一个守卫脚本校验其依赖完整性。（发布流程手工复制 CI 检查子集，随时间漂移导致发布时跳过关键门禁） `R-univ-g19c50d`
- [ ] 写 CI 配置时必须用精确版本（镜像标签带日期/版本号、工具链用具体版本号并与仓库锁文件一致），禁止使用 *-latest、stable、beta 等浮动引用，除非该 job 的目的就是尝鲜且被显式标记为 informational。（CI 依赖浮动引用（ubuntu-latest、toolchain: stable），上游单方面变更时仓库无感知） `R-univ-g4e8be0`
- [ ] 写 changelog、release notes 等历史文档时，引用仓库内容必须固定到 tag 或 commit SHA，禁止引用 `main` 等可变分支路径；链接检查报告的真实 404 必须修 URL，禁止加入 exclude 列表掩盖。（文档中引用可变分支 URL 导致链接腐坏，应固定到 tag/SHA） `R-univ-g27fe58`
- [ ] 写 npm package.json 时必须用 files 白名单声明发布内容，禁止依赖 .npmignore 黑名单隐式排除。（发布包内容靠 .npmignore 隐式控制导致打包范围不可控） `R-univ-gbc7117`
- [ ] 写 CI 配置时必须把仓库里所有声明的检查（lint、typecheck、format）各自作为独立 job 纳入流水线；禁止把质量门禁依赖为'开发者本地会跑'。（Lint 未纳入 CI，本地检查形同虚设） `R-univ-g7dffe2`
- [ ] 写跨语言嵌套模板（JS/Python 字符串里生成 Ruby/YAML/Shell）时，必须把宿主语言的特殊符号（如 Ruby 的 #{...}）转义为显式占位符并在 CI 用目标语言的解析器校验生成物；禁止仅因'旧 DSL 还能跑'就继续使用已标弃用的 API。（Homebrew cask 模板沿用已弃用的 postflight DSL 且未转义 Ruby 插值占位符） `R-univ-g5cda3e`
- [ ] 写生成 DSL/manifest（brew cask、helm chart、npm package.json 等）的脚本时，必须在 CI 渲染产物并调用目标工具自身的 lint/audit 命令校验；禁止只校验生成脚本本身而不校验生成的字符串。引用第三方 DSL 时必须以官方当前文档为准，禁止凭记忆使用旧 API。（生成的 Homebrew cask 使用已弃用的 DSL 写法，依赖本地模板字符串而非官方规范校验） `R-univ-g30e3c6`
- [ ] 修复 CI 失败时必须先引用具体失败日志并给出根因归因，禁止在未确认根因前直接猜测性修改环境版本号或配置值。（修 CI 失败只升级镜像小版本，未确认失败根因） `R-univ-gf07705`
- [ ] 写 GitHub Actions 的 `uses:` pin 时，必须从上游真实 tag 解析出 SHA（git ls-remote 或 API 验证），禁止手抄/沿用来源不明的 SHA；同一 action 在多个 step 的引用必须指向同一 SHA，更新时同步改。（Pin 到不可解析的上游 commit SHA 导致 required CI check 无法启动） `R-univ-gb786bc`
- [ ] 写版本号时必须声明单一来源（VERSION 文件/动态字段），其余文件由发布脚本派生，禁止在多个文件里手抄同一版本字面量。维护 CHANGELOG 时必须让 [Unreleased] 区永远存在且可以为空，禁止往结构性占位区里写内容。（发布流程靠手工同步多文件版本号，且把 CHANGELOG 的 [Unreleased] 区当占位内容清空） `R-univ-g72fc76`
- [ ] 收紧任何依赖（尤其 peerDependencies）的版本范围时，必须视为 breaking change 并用 major 版本发布，禁止以"只是声明事实"为由降级为 patch/minor；写版本相关文档时必须让文字与 semver 范围实际语义（`^` 只覆盖当前大版本）一致。（收紧 peerDependencies 版本范围并随 patch 版本发布，导致 npm 用户的常规升级被 ERESOLVE 硬失败） `R-univ-g882b07`
- [ ] 写交叉编译/打包流程时必须锁定与目标用户环境一致的 glibc 基线（用固定发行版镜像而非 :edge/:latest），并用脚本从产物 ELF 反读 GLIBC 符号版本做守卫；禁止假设构建环境版本等于运行环境版本，禁止只靠编译通过就发布平台包。（交叉编译二进制的 glibc/ABI 基线必须锁定并做产物级守卫验证） `R-rust-g7ab28c`
- [ ] 写包含 vendored/shadowed C 头文件的打包脚本时，必须对目标 arch/发行版做条件化并给被 shadow 的编译单元补齐缺失 typedef（追加 EXTRA_CFLAGS，禁止覆盖已有值）；禁止假设依赖内置头文件与所有内核头版本兼容，任何 workaround 必须注明移除条件。（打包系统 + 目标架构组合下的 C 头文件兼容缺失，需在构建打包层用条件化编译参数补 typedef） `R-rust-g634a07`
- [ ] 写 Rust crate 文档时必须确保 include_str! 路径只指向随该 crate 打包的文件（相对于 crate 根而非仓库根），禁止用 `../../` 引工作区外文件；发布涉及 docs.rs 的 crate 前，必须用 `cargo package`/CI 验证文档构建。（include_str! 相对路径引用仓库根 README 导致 docs.rs 隔离构建失败） `R-rust-g94abd3`
- [ ] 写示例代码或文档时必须从包清单（CARGO_PKG_VERSION / package.json version）动态取版本号，禁止把版本号写成硬编码字符串字面量。（硬编码版本号在发布时遗漏同步更新） `R-rust-g20111e`
- [ ] 写公共 API 时必须只暴露自有类型或自有封装函数，禁止 pub use 第三方 crate 的类型作为公共导出；若必须返回依赖类型，须在文档注释中声明并仅通过函数间接访问。（公开 API 不得直接再导出第三方类型） `R-rust-g403c3e`
- [ ] 写 CI 脚本覆盖/物化可能是 symlink 的文件时，必须先 `rm -f` 目标再复制，禁止假设 `cp -f` 能替换 symlink。配置交叉编译/平台镜像参数时禁止依赖 `auto` 推断，必须显式固定版本。（Windows CI 上 cp -f 无法覆盖 symlink 形式的 license 文件，发布产物带出坏的 LICENSE stub） `R-python-g256d34`
- [ ] 迁移任何配置文件到新 schema 版本时必须整体重写并删除所有废弃字段，禁止在新格式旁边保留旧字段；对第三方平台配置（CI/文档/部署）必须在提交前用官方 schema 校验，禁止只靠'看起来对'就合并。（RTD 配置里残留旧版 system_packages 选项导致构建失败） `R-univ-g423995`
- [ ] 写'列出变更/差异'逻辑时必须用版本对象（commit/revision 区间）界定范围，禁止用墙钟时间（--since/-m 时间戳、文件 mtime）作为变更集合的判定依据。（用墙钟时间（git log --since）推算变更范围不可靠，应以 commit 区间替代） `R-univ-g8605a7`
- [ ] 写 include_str!/include_bytes! 时必须以「源文件所在目录」为基准数层级，禁止按仓库根目录或 crate 根目录臆测路径；凡移动了源文件，必须同步重算所有嵌入路径并在 CI 全 workspace 构建验证。（include_str! 相对路径以源文件所在目录为基准，移动文件后按仓库根目录臆写路径导致编译期嵌入失败路径） `R-rust-gda6001`
- [ ] 写 .gitignore 时必须限定忽略规则的目录范围，凡是用 `*.<ext>` 这类宽泛后缀规则，必须同时列出该后缀下所有需要入库的例外（`!pattern`）；禁止假设新文件一定会被 git 跟踪，涉及发布物（package.json、Cargo.toml 等 manifest）时必须在 CI 里校验文件被 git 跟踪。（gitignore 宽泛 ignore 规则吞掉必须入库的包清单文件） `R-univ-ge5f856`
- [ ] 写 Rust 项目改动依赖（Cargo.toml/Cargo.lock）时必须同步运行 `cargo deny check licenses` 并更新 deny.toml；禁止凭记忆猜测依赖的 SPDX 标识，禁止把 MPL-2.0 写成 MPL-2.0+（或反之）。（新增依赖时未同步更新 license 白名单（deny.toml allow 列表滞后于 Cargo.toml）） `R-rust-geb2e93`
- [ ] 写 SPDX 许可证标识符时必须从 SPDX 官方列表复制原文，禁止凭记忆手写或给不支持该后缀的许可证（MPL、Apache、MIT、BSD）附加 "+"/"-or-later"。（cargo-deny license 标识符凭记忆手写导致语法错误） `R-rust-gc623a8`
- [ ] 写 CI/脚本中的 crate/package/package 目标名时必须从 Cargo.toml/package.json 等清单文件复制或生成，禁止凭记忆手写字符串标识符。（CI workflow 引用了不存在的 crate/package 名导致二进制构建失败） `R-rust-g176142`
- [ ] 写 .gitignore 时必须逐条确认每个 glob 不会误匹配需要提交入库的文件，禁止用 `*/<dir>/<name>` 这类宽泛前缀同时覆盖「产物」和「源文件」；凡是 package.json 中声明的 bin/exports/main 入口，必须有 CI 守卫测试验证发布产物中真实存在。（npm .gitignore 用宽泛 glob 误杀了需要入库的 bin shim） `R-univ-ga2a32d`
- [ ] 写代码生成/构建辅助脚本时必须保持单一职责，禁止在脚本内隐式执行全仓库格式化、安装依赖等环境相关的副作用；副作用应拆为 CI 的显式独立步骤。（代码生成脚本内嵌全局格式化步骤，导致 CI 环境失败/产生无关 diff） `R-rust-gb2fb9b`
- [ ] 写修复类 commit 时，diff 必须包含针对问题根源的实际代码变更，禁止只改版本号/变更日志却声称修复了某个 bug；改 version 字符串时必须使用发版语义的 commit message。（修复提交只包含版本号提升，声称修复的问题没有任何代码改动） `R-univ-g94ad47`
- [ ] 删除或迁移 CI 中的校验步骤前，必须先确认该步骤守护的不变量有新的自动化执行位置；禁止以'脚本移出仓库/不需要了'为由删除守卫本身。（从 CI 删除发布门禁时未提供等效的外部守卫，安全网随工具一起消失） `R-univ-g9d5eb4`
- [ ] 配置自动发布工具（release-please、changesets 等）时，只要仓库经历过包重命名或版本/tag 方案变更，必须显式声明上次发布的边界（last-release-sha / previous tag）；禁止让工具在全量历史上重新推断。生成 release PR 后必须人工/脚本核对 changelog 是否包含已发布过的旧条目。（release-please 缺少 last-release-sha 导致包重命名/大版本后重新扫描全量历史，发布注记爆炸） `R-univ-gabb0e0`
- [ ] 写 release/发布流水线时必须把版本号与仓库中最新已发布 tag 做单调性比较（取 max），禁止只信任 package.json/version 字段等本地 manifest 作为发布版本真源。（release 版本只看 package.json，忽略最新 stable tag 导致版本回退） `R-univ-g9c038c`
- [ ] 写会被多个 CI/调用场景复用的校验脚本时，必须为严格校验提供显式豁免开关并默认严格；禁止把校验失败硬编码为唯一退出路径导致新调用方被迫删除校验。（为 CI 场景复用严格校验脚本时必须提供显式豁免开关，而不是事后删除校验） `R-univ-g2ca13d`
- [ ] 写被多场景（CI、发布、本地）复用的校验脚本时，必须把严格度做成显式 CLI 开关并让最严格的调用方默认保持严格；禁止把『校验失败即退出』硬编码为唯一路径而不留逃生口。（CI 与本地/发布脚本共用同一严格校验，未提供按场景放宽的开关） `R-univ-g5451d1`
- [ ] 写 CI 中生成版本号/发布标识的逻辑时，必须以已发布的事实源（git tag、release 列表等）做 max 对账，禁止只读单一静态配置字段就直接产出版本。（发布版本号只读 package.json，未与最新 stable tag 对齐导致重复/回退版本） `R-univ-ga88ece`
- [ ] 写配置模板（cliff.toml、Tera/Jinja 等）引用 env 变量时必须确认消费方与供给方同处可审范围，或对不变量直接内联；禁止让模板依赖另一个文件里才注入的环境变量而不做缺失校验。（模板里依赖未注入的环境变量导致 changelog 链接全部生成失败） `R-univ-g05b9a1`
- [ ] 编辑 YAML/TOML/JSON 配置时，向任何 mapping 追加键之前必须先确认该键不存在，禁止通过新增同名键来'追加条件'；CI 配置文件改动必须本地跑 linter（actionlint/yamllint）后再提交。（CI YAML 文件中重复的 if 键导致 workflow 在作业运行前被整体拒绝） `R-univ-gf061fb`
- [ ] 写 CI job 的 timeout-minutes 时必须按最慢硬件/最慢矩阵组合的耗时乘以 2-4 倍安全系数设置，禁止照抄平均或最近一次的成功耗时；同一 workflow 内各 job 的超时策略必须统一评估，不要只给个别 job 临时补上限。（CI 超时按最快历史耗时设置，忽略慢速 runner 的方差） `R-univ-g03477c`
- [ ] 处理 linter 警告时必须先判断其指向的真实风险（如未 pin 依赖=可复现性/供应链问题），禁止用 ignore 注释默认压制；修 lint 的风格改动必须与实质变更分开提交。（Dockerfile 仅修 lint 警告，未清理 dnf 缓存等镜像卫生问题被顺手忽略） `R-univ-gdf6f1a`
- [ ] 写 Dockerfile 时必须避免绑定已 EOL 或接近 EOL 的发行版代号 tag（如 -buster），优先用通用 slim/alpine tag 或受支持版本；禁止在依赖 apt/yum 源的镜像里沿用归档发行版。（基础镜像使用已 EOL 的 Debian buster tag 导致 apt 源不可用） `R-univ-gd448ea`
- [ ] 维护并行版本分支时，必须把旧 release 分支上的每个 fix 显式搬移或记录到新分支，禁止假设新 major 分支天然包含已发布的修复；发布新 major 前必须用行为测试对照旧版本线确认无回归。（主版本分支未同步已发布的 bug 修复，导致升级到新大版本时旧行为回归） `R-univ-g3e864c`
- [ ] 写打包/CI 脚本引用构建产物路径时，必须用环境变量覆盖 + 存在性断言，或从构建配置解析；禁止凭惯例硬编码目录名。（打包脚本硬编码构建目录名与实际构建输出目录不一致） `R-univ-g287fa6`
- [ ] 写打包/发布脚本时，版本号等关键元数据禁止回退到硬编码默认值，必须 fail-fast 或从单一事实来源推导；禁止用 "${VAR:-literal}" 掩盖上游数据缺失。（脚本打包版本号静默回退到硬编码默认值） `R-univ-g582c32`
- [ ] 写单实例/总线名占用的常驻应用时必须实现完整的版本移交协议：自身声明 ALLOW_REPLACEMENT，启动时探测现有实例版本并在不一致时请求 REPLACE；禁止只设 application-id 就假定单实例行为跨版本安全。（升级后旧实例仍持有 D-Bus 名，单实例应用必须声明 REPLACE/ALLOW_REPLACEMENT） `R-rust-g118006`
- [ ] 写 Dockerfile FROM 时必须核对基础镜像标签仍在维护、且与构建配置里声明的语言/运行时版本一致；禁止照抄模板里过期的版本号而不检查。（Docker 运行时基础镜像滞留在 EOL 版本（JDK 11 alpine），需手动升级到受支持版本） `R-univ-g86b65f`
- [ ] 写文档中的安装/下载 URL 时必须先实际请求验证（或加 CI 链接检查），禁止硬编码分支名和引用未发布的包渠道；文档里的可执行命令应当作代码对待，纳入验证。（文档中的安装 URL/分支名硬编码且从未被验证，指向不存在的路径） `R-univ-g905ee5`
- [ ] 写 Dockerfile 时凡在容器内发起 HTTPS 请求（curl/wget/裸 TLS 客户端），必须与该工具一同安装 ca-certificates（或等价的 OS 证书包）；禁止假设基础镜像自带根证书，也禁止只在宿主机上验证容器内网络操作。（Slim/最小化 Docker 基础镜像缺 ca-certificates，curl 下载 HTTPS 资源构建失败） `R-univ-gc5886e`
- [ ] 写 GitHub Actions 条件时，job/workflow 级 if 禁止引用 secrets context；判断凭据是否存在必须下沉到 step：经 env 注入 shell 判空，输出到 GITHUB_OUTPUT，再用 steps.<id>.outputs 做后续条件。（GitHub Actions job 级 if 不能访问 secrets context，凭据判断必须下沉到 step） `R-univ-gcf6dab`
- [ ] 写 CI 工作流时必须固定编译器/linter 的具体版本（tag 用 SHA 或 rust-toolchain.toml），禁止使用 @stable/@latest 这类浮动引用；允许新增 lint 打破构建应当是一次显式决策而非被动事件。（未固定 CI 工具链版本导致新版本 clippy 引入的 lint 突然让 CI 变红） `R-rust-g844e27`
- [ ] 改变分支模型（把默认分支设为 release-only/保护分支）时，必须逐一显式配置所有依赖默认分支的工具（Renovate baseBranches、gh pr create --base、CI 触发分支），禁止假设文档约定会改变工具默认行为。（Renovate/automation默认依赖 GitHub 默认分支，非默认工作分支需显式 pin） `R-univ-g97b8ed`
- [ ] 写特性实现时必须把无关修复拆成独立提交/PR，禁止在同一批改动里混入部署脚本、无关组件等非特性文件；做大范围回退前必须先列出'搭车落地的保留项'清单并逐项核对。（功能提交里夹带无关修改，导致整批回退时把不相关的工作一起删掉） `R-univ-g2261c0`
- [ ] 写发布/签名流程时，必须先确认 CI secrets 中实际存在的证书类型，禁止引入未验证存在的外部凭据依赖；切换产物文件名/格式时必须全仓同步所有引用点（打包脚本、更新清单、发布匹配、文档），并在 CI 加产物名称一致性校验。（macOS 发布链路依赖不存在的 Developer ID Installer 证书：产物格式、签名身份、清单与文档未同步） `R-univ-g6a41d7`
- [ ] 写与外部工具/系统服务交互的脚本时，必须以该工具自身的查询命令（如 hdiutil info、docker inspect）确认资源真实状态后再操作，禁止用文件系统存在性、inode/dev 号等旁证做'已完成'的判断或早退。（用挂载点存在性/设备号判断 dmg 已卸载，真实状态必须查询 hdiutil info） `R-univ-g7522c4`
- [ ] 写文档、README 或 package.json 时必须用真实 owner/仓库名回填所有 URL 和 author 字段，禁止提交包含 your-username、example.com 等模板占位符的内容。（文档与 package.json 中的仓库/作者信息残留占位符，未回填真实值） `R-univ-ga4ec1a`
- [ ] 写状态机校验/门禁脚本时，必须为每个状态（含终态如 published/completed/done）定义明确动作，终态要幂等短路而非报错或重执行；禁止让副作用步骤（发布、写入、删除）无条件跟随一个只校验'可继续状态'的步骤。（发布门禁把'已终态发布'当非法状态，导致重复发布） `R-univ-g4c9b8d`
- [ ] 写 Dockerfile/Containerfile 时必须按变更频率从低到高排列层：系统依赖→第三方包/模型下载→本地代码；禁止把本地产物安装放在重量级下载层之前。（Dockerfile 层序错排：把易变的本地 wheel 安装放在重量级下载之前） `R-univ-g3cc8bc`
- [ ] 写任何 Rust 代码时必须在提交前运行项目的格式化工具（rustfmt 等），禁止假设'编译和测试通过=格式合规'。（未在本地运行 rustfmt 导致 CI fmt 检查失败） `R-rust-g7c6f83`
- [ ] 写配置/构建脚本中的版本号、产物文件名等元数据时必须引用已有的单一 define/变量，禁止把版本号硬编码为字符串字面量的第二份副本。（安装包文件名硬编码版本号，与版本 define 脱节） `R-univ-gbe8814`
- [ ] 写 PKGBUILD/Dockerfile/CI 等构建脚本时，必须在干净隔离环境中实际运行验证每个路径与命令后再提交；禁止使用 --watch 等阻塞式命令，禁止凭记忆猜测工具子命令和产物路径。（PKGBUILD 打包脚本凭记忆手写、未在干净环境实测，路径/命令/依赖多处想当然） `R-univ-gf664ca`
- [ ] 写依赖审计/许可证白名单配置时必须按'直接 vs 传递路径'区分禁令（如 wrappers 字段）并为每个例外注明来源依赖；禁止写不带路径限定的全量 deny，因为传递依赖闭包会随任何新功能合法增长。（依赖审计 CI 策略把'禁止直接依赖'写成'全面禁止'，新增传递依赖即炸） `R-rust-gbb4f83`
- [ ] 写版本号/URL 带版本时，禁止把占位符（如 x/y/0.0.0/TODO）写进会被用户消费的模板或发布文件；存在版本注入脚本时必须在发布前运行并有 CI 校验其已执行，否则宁可显式硬编码真实版本。（版本占位符 (@vy) 被当真实值写死，发布时未跑 patch 工具导致全量 import map 指向不存在的版本） `R-univ-g9d2a29`
- [ ] 写 pnpm/yarn workspace 的 --filter 调用时必须显式加 `run` 前缀（如 `pnpm --filter pkg run build`），禁止省略 run 让脚本名与包管理器内置命令撞车。（pnpm --filter 命令漏写 run 子命令，脚本静默失效） `R-univ-ge5aff3`
- [ ] 写 Dockerfile 依赖安装层时，必须把包管理器在 install 时会实际读取的所有文件（patches/、.npmrc、postinstall 脚本）与 package.json/lockfile 一起 COPY 进同一 stage；禁止只 COPY 清单文件就假设 install 能成功。（Dockerfile 分阶段构建：依赖安装命令所需的支持文件必须在 RUN 安装之前 COPY 进该 stage） `R-univ-g8019fd`
- [ ] 写多变体/裁剪依赖的 Docker 构建时，必须保留 lockfile（lockfile 是构建可复现性的事实源，cargo 会自行剪除失效条目），禁止用 rm 删除 lockfile 来『避免引用私有包』；任何不带 --locked 的构建路径必须在日常 CI 中至少构建一次。（Docker 构建分支里删除 Cargo.lock 导致重新解析依赖，踩中 pinned toolchain 下新版本 crate 的不稳定特性） `R-rust-gdb2c28`
- [ ] 写 GitHub Actions 时必须使用 actions/* 当前主版本并依赖自动升级工具，禁止复制旧 workflow 里的过期版本号；写含年份的版权声明时必须用动态生成或 CI 校验，禁止硬编码后不管。（CI/文档元数据随时间腐化：过期的 action 版本、版权年份和 lint 错误长期滞留） `R-univ-g9b0290`
- [ ] 写依赖第三方库的配置注入时，必须显式设置所有影响用户可见行为的字段，禁止依赖库默认值静默生效；修复涉及安装器/更新器等跨版本协议时，必须同时覆盖『旧版本进程调用新交付物』的兼容路径，并为每条路径写带反证（证明检查不是因漏看而通过）的守卫测试。（Tauri 应用内更新沿用插件默认 installMode，Windows 上弹出 NSIS 安装器窗口） `R-rust-gd8761a`
- [ ] 写下载/编译/引用平台特定二进制的构建脚本时，必须用 uname -m（或等价探测）动态选择架构，并禁止硬编码单一 arch 字符串；对探测不到的架构要 fail fast。（构建脚本硬编码 x86_64 下载 URL，在 ARM64 构建机上直接失败） `R-univ-g4dc257`
- [ ] 写最低版本声明（rust-version / engines / requires-python 等）时，必须有 CI 守卫在该版本上实际构建验证；禁止只靠本地较新 toolchain 通过就认定声明为真，也禁止升级依赖后不改声明的版本字段。（声明的 MSRV 与实际依赖所需 toolchain 脱节） `R-rust-g38ab32`
- [ ] 写 dotnet publish / MSBuild 条件属性时，必须以目标 SDK 版本的文档确认属性名仍有效，禁止沿用旧版本教程或历史脚本里的属性名而不验证；引用同一属性的 CI 脚本与 csproj 必须同处修改。（单文件发布用了已废弃的 MSBuild 属性 IncludeNativeLibrariesInSingleFile） `R-univ-g016ac9`
- [ ] 写 rust-version / MSRV / engines 等最低版本声明时，必须保证有一个 CI job 用该版本实际编译验证，或由 pinned toolchain 自动派生；禁止手工填一个未经编译验证的版本号。（rust-version 声明与实际 toolchain/语言特性脱节，MSRV 是拍脑袋填的） `R-rust-gac7b3f`
- [ ] 写 CI 中验证"HEAD 等于某 tag"的步骤时，必须用 `git rev-parse refs/tags/$TAG^{commit}` 与 `git rev-parse HEAD` 做哈希等价比较；禁止用 `git describe --exact-match` 等描述性输出做字符串断言。发布 monorepo 多 crate 时，禁止假设一个 commit 只有一个 tag。（用 git describe 校验 tag 归属在多 tag 同 commit 时不可靠，应比较 tag 解析后的 commit hash） `R-rust-g5b7b0a`
- [ ] 写包清单（Cargo.toml/package.json 等）的 license 字段时，必须先读 LICENSE 文件确认真实许可证，禁止凭默认模板填 MIT/Apache；README 中的许可证声明必须与 LICENSE 文件同步。（License metadata drift: Cargo.toml license field disagrees with LICENSE file and README） `R-rust-g71b91a`
- [ ] 写 `const fn` 时必须确认函数体内所有调用（含比较运算符触发的 trait 方法）都是 const 可用的，并且必须在 `--release`（或 `const { ... }` 块）下验证编译；禁止为了'优化'随手给含 trait 方法调用的函数加 `const`，CI 中禁止只验证 debug profile。（const fn 内调用非 const 的 trait 方法（如自定义 PartialEq）导致 release 构建失败） `R-rust-g70aba3`
- [ ] 解决 merge 冲突时，禁止对'两边都改了同一个方法/函数'的冲突任选一边或并列保留两份定义；必须把两侧逻辑整合成一个实现，并在合并后检查重复函数签名 + 跑受影响路径的测试。（merge 冲突解决时把同一 override 方法保留成两份/只留一份，导致上个版本逻辑丢失） `R-univ-g01a2b5`
- [ ] 写任何将被 CI/recipe/流水线直接执行的脚本时，必须 `chmod +x` 后再提交；禁止依赖本地 `bash xxx.sh` 的调用方式验证脚本可用性。（发布/构建脚本缺少可执行位） `R-univ-ga756b3`
- [ ] 写 appstream/发布元数据的 releases 列表时，必须把新条目插入到最前面（按版本/日期降序），禁止 append 到末尾；提交前必须跑 appstream-validate。（metainfo 的 <releases> 条目必须按版本降序排列） `R-univ-g2cac42`
- [ ] 写 CI 发布 job 使用 OIDC/Trusted Publishing 时，必须同时声明与目标平台注册配置一致的 environment，禁止只加 id-token: write 就认为发布可通。评审发布流水线时必须核对'凭证绑定声明'而不只是 permissions。（发布 job 缺少 environment 声明导致 PyPI OIDC 发布被静默拒绝） `R-univ-g848db1`
- [ ] 写 git hook 脚本时必须把副作用（格式化、lint --fix）限定在本次提交涉及的文件上，禁止对整个仓库执行写操作或无条件 `git add <file>`（会吞掉 `git add -p` 的部分暂存）；无匹配文件时必须提前退出。（pre-commit 钩子格式化整个仓库并整体 git add，污染无关文件并吞掉部分暂存内容） `R-univ-g1178e5`
- [ ] 修复构建问题时，提交范围必须只包含源码和构建配置（Package.swift、xcodeproj、CI 脚本），禁止把 .build、target、dist 等构建产物目录加进 git；项目初始化时必须先写 .gitignore。（构建产物目录被当作修复提交进仓库） `R-swift-g6d4efb`
- [ ] 写用户文档中的版本声明时，必须显式标注发布状态（tagged / not yet tagged），禁止用 'Latest' 形容词指向未打 tag 的版本；宣称'已发布/已修复'前先核对 git tag 与 changelog 一致。（文档把未打 tag 的开发分支宣称成 'Latest'，tag 与发布状态脱节） `R-univ-gdd10be`
- [ ] 集成 updater/自动安装类框架时，写 plist 配置必须把'发现更新'和'执行安装'所需的服务开关逐一显式启用并用脚本断言存在；禁止让 CI 冒烟测试走的代码路径与真实用户安装路径不一致。（Sparkle 自动更新依赖 macOS 特有安装服务却未启用 SUEnableInstallerLauncherService，导致更新包被系统拦截无法安装） `R-rust-g320bf8`
- [ ] 写 build.rs 时必须为每个影响构建产物的资源目录打印 cargo:rerun-if-changed，并理解第一条 rerun-if-changed 会关闭 Cargo 的默认全目录监视；禁止假设 build 工具(tauri_build/cmake 之类)会自动监视项目资源文件。（build.rs 未声明 rerun-if-changed 导致图标等资源改动不触发重编译） `R-rust-gc58ad3`
- [ ] 写 Dockerfile 时 FROM 必须引用官方或上游基础镜像并固定 tag/digest，禁止引用本项目自己发布的镜像名；写 docker-compose 时 image: 与 build: 必须二选一，禁止对同一 service 混用造成语义歧义。（Dockerfile 以自身镜像名作为 FROM，造成循环引用与不可复现构建） `R-univ-g7f20b6`
- [ ] 写 CHANGELOG/发布说明时必须以条目搬运（move）代替重写，且中英多语言副本与 release notes 必须由同一结构化来源生成或做数量/PR 链接一致性校验；禁止在发版 commit 里凭记忆重新撰写已合入功能的描述。（发布前整理 CHANGELOG 时把已完成修复从 Unreleased 挪进版本段，但真实修复代码早已合入且分类归档漂移） `R-univ-g9260e6`
- [ ] 写 release notes 时必须从 tag 区间内的 commit/changelog 自动派生并校验覆盖，禁止手工编写与版本历史脱节的文案；分支同步类 commit 必须在发布检查清单中确认 release/tag/notes 三者一致。（发布说明与实际 tag 内容不同步：release notes 靠手工编辑而非从 changelog/tag 派生） `R-univ-g1e2cc7`
- [ ] 写 Dockerfile 基础镜像时必须固定到具体版本号（如 maven:3.8.4-openjdk-11），禁止使用 -alpine、latest 等滚动别名 tag；升级基础镜像前必须先验证该 tag 在 Docker Hub 上真实存在。（Docker 构建基础镜像使用过期/已废弃的 tag 导致构建失败） `R-univ-ga0ee63`
- [ ] 写仓库脚本（scripts/、package.json scripts）时，路径和包名必须引用单一事实来源或动态解析，禁止硬编码包目录名；做目录/包重命名重构时，必须 grep 所有非编译文件（脚本、CI 配置、shell）中的旧路径并同步更新。（仓库重构/重命名后，硬编码旧路径的辅助脚本未同步更新） `R-univ-g96e4ea`
- [ ] 写发布流程时必须让 tag、代码内版本号、release 三者由 CI 脚本校验一致，禁止用普通 merge/push commit 作为发布的触发点和唯一凭证。（发布流程靠手工 merge commit 驱动，缺乏 tag 与 release 一致性门禁） `R-univ-g218f07`

## release, security
- [ ] 管理依赖时，凡是被安全门禁挡住的告警必须先区分'有非破坏性修复（cargo update 可清）'和'只能忽略'两类，禁止无理由、无跟踪 issue、无退出条件地把 advisory 写进 ignore 列表；做 breaking 依赖升级时必须单独成 PR 并显式列出公开 API 变化。（依赖安全告警堆积：锁定文件长期不刷新，security gate 全红才补救） `R-rust-g9db0fe`
- [ ] 写发布/打包脚本时必须对最外层交付物（用户实际下载的文件）做合规验收（如 spctl/stapler validate），禁止仅信任构建框架内部步骤视为已完成；任何远端凭据/协议检查必须放在长构建之前执行。（Tauri 只公证内层 .app，外层 DMG 未提交 Apple notarization） `R-tauri-g01f194`
- [ ] 在 README/文档中嵌入外部服务渲染的资源时必须假设它会失效并留本地生成路径；禁止为了装饰性功能接受第三方要求的长效凭证或 token 嵌入方案。（README 嵌入第三方服务端渲染图表，上游权限/可用性变更导致静默失效） `R-univ-g77ef48`
- [ ] 写安全或启动校验时，禁止把 env!("CARGO_MANIFEST_DIR") 等编译期路径当运行时必须存在的依赖；判断'是否在源码仓库内'必须用语义特征（如祖先目录含 .git），并对'构建机路径缺席'场景写守卫测试。（编译期 CARGO_MANIFEST_DIR 路径被当运行时依赖，打包后环境不同直接崩） `R-rust-g1236db`
- [ ] 写发布包清单（package.json files、构建产物拷贝）时必须只列运行时必需产物，禁止把内部 CLI/自测可执行文件一并发布；构建 Windows 原生二进制时必须嵌入 VERSIONINFO 资源，禁止发布无资源的未签名 PE。（原生构建的辅助可执行文件被顺带打进发布的平台包，导致杀软误报） `R-rust-g455469`
- [ ] 写 Dockerfile 时，digest-pinned 基镜像上禁止叠加 apk upgrade / apt upgrade 等滚动更新命令；确需临时打补丁必须在同一处留下带过期日期的可检测标记，并安排机器守卫在过期后使构建失败。（digest 固定镜像上叠加 apk upgrade 破坏可复现性） `R-univ-g6dbf24`
- [ ] 写打包/打包 CI 时必须为『语义上必须同版本的共享库对』（如 libssl/libcrypto）显式打包并在打包后加产物守卫；禁止依赖打包工具的 DT_NEEDED 自动发现来覆盖 dlopen 加载的库和插件。（打包器按 DT_NEEDED 走会把一对必须成组的共享库只打一半（libssl/libcrypto），且 CI 无守卫） `R-cpp-gad3136`
- [ ] 写依赖升级（cargo update / bump lockfile）时必须把 cargo-deny（或 npm audit / cargo-audit）作为升级验证步骤一起跑并在同一提交里处理许可证白名单；禁止只在发布 preflight 才首次运行安全与许可证扫描。（依赖升级必须同步重跑安全/许可证门禁并提交 lockfile 一致性） `R-rust-g0f1b16`
- [ ] 写依赖清单（Cargo.toml/package.json 等）变更时必须同步运行并附上许可/安全审计结果；禁止只更新依赖而不核对其 license 是否在白名单内。（新增依赖的许可未同步到 license 白名单，cargo-deny 在 CI 才失败） `R-rust-g53589c`
- [ ] 写依赖 override/pin 时必须把'原因 + 前提 + 删除条件'写进与代码同址的注释和升级文档，禁止只留在 PR 描述或旧文档里；且必须重审受影响步骤的现有文档是否因此失效。（依赖 override 解 CVE 时缺注释与升级路径，pin 会随上游升级悄悄变成破坏性钉子） `R-univ-g469cd2`
- [ ] When touching dependency manifests or lockfiles, you must run the package audit tool (pnpm/npm audit) and verify every transitive dep's resolved version against advisories; never assume a dependency is safe because no application code impor…（详见 manifest.json）（Transitive dependency vulnerable sourcemap leak — pin overrides must cover lockfile and be audit-gated） `R-univ-gce4b29`
- [ ] 写 GitHub Actions workflow 时必须在顶层设置 permissions: {} 并在每个 job 按需授予最小权限、显式设置 timeout-minutes；禁止依赖默认权限，禁止在不需要 git push 的 checkout 步骤省略 persist-credentials: false，禁止把部署 secrets 放在仓库级而不使用 environment。（GitHub Actions 工作流默认权限过宽且缺少超时与环境隔离） `R-univ-gd54d76`
- [ ] 写『只执行一次/已执行过』的缓存或跳过逻辑时，必须让失效条件绑定到输入内容的变化（哈希/版本/范围），禁止仅凭调用历史或一次性标志跳过对已变化产物的安全类检查；安全凭证字段上线时必须同时接线到实际调用方，禁止只加可选字段就宣称闭环。（「每轮只跑一次」的审查调度缓存住了旧的已运行状态，修复后的最终代码永远拿不到二次模型复审） `R-univ-gb1625a`
- [ ] 写 CI 中含密钥或发布动作的步骤时，必须同时校验事件来源（非 fork PR / 非外部触发）和目标分支，禁止只用分支名或 tag 名作为执行守卫。（CI 发布步骤仅检查分支名，PR 构建可窃取密钥并推送） `R-univ-g8bb96e`
- [ ] 写 CI 发布/部署步骤时必须用分支和 PR 来源条件守卫，禁止在无条件执行的 hook（after_success/after_script）里使用明文密码登录命令。（CI 部署命令无条件执行导致凭据泄漏与 fork PR 触发发布） `R-univ-gf525b2`
- [ ] 写 CI/远端部署脚本时，必须显式传入期望的完整 commit SHA 并在构建前用 rev-parse 比对，禁止基于'仓库当前 HEAD 就是触发 commit'这一假设直接构建；部署成功后必须落盘实际 revision 和产物哈希。（部署脚本从不校验所构建源码的 revision，导致产物可能与目标 commit 无关） `R-univ-g00baac`
- [ ] 写文档内相对链接时必须与目标文件的真实路径和大小写逐字符一致，禁止以 / 开头猜测站点根；把文件纳入构建 nav 前必须确认它未被 .gitignore 忽略且已提交。（Markdown 相对链接路径大小写与忽略规则不一致，部署后文档链接 404） `R-univ-g83f55a`
- [ ] 写 CI 的 Docker 构建步骤时必须显式声明 pull/no-cache 策略，尤其发布（release/push 镜像）流程禁止依赖隐式缓存层；升级基础镜像或依赖做安全修复时，必须验证构建产物而非只看构建成功。（Docker 构建复用缓存层导致基础镜像漏洞修复不生效） `R-univ-g0e6cf2`
- [ ] 写依赖清单或 CI 配置时必须加入依赖审计（audit/dependabot）门禁；禁止只靠人工记得升级来处理依赖安全漏洞。（依赖安全更新需定期自动化，而非依赖零散人工升级） `R-univ-g0af37d`
- [ ] 写仓库 URL、homepage、security 联系入口时必须以 git remote 或仓库元数据为单一事实源，禁止在文档/元数据/UI 中各自硬编码 org/repo 字面量；做改名迁移时必须先核实目标账号/组织真实存在且归属自己，再做批量替换，并补一条校验所有外链与 remote 一致的 CI 守卫。（仓库改名/转移后，散布在文档、package.json、前端常量中的硬编码仓库 URL 没有随单一事实源同步） `R-univ-g4a0e95`
- [ ] 写 Dockerfile 或 CI 脚本下载外部资源时，必须钉住正式版本号的稳定 URL 并配 checksum，禁止引用 master 快照、动态 latest 路径等易失效链接；关键依赖必须 mirror 到自己控制的存储。（Dockerfile 引用的第三方 release 资产 URL 失效（404），镜像构建在 CI 之外的环境直接失败） `R-univ-gdd3dc1`
- [ ] 写发布/清单更新时必须用脚本从产物重新生成哈希、字节数等派生字段，禁止手抄哈希或在多个文件里手工同步同一份信息；凡是能从构建产物算出来的值，一律视为生成物而不是源文件。（发布时手工维护哈希/元数据副本导致 manifest 与产物脱节） `R-univ-gc79f48`
- [ ] 写『下载后校验再执行』类代码时，必须在校验通过处持有文件句柄（或打开读锁）直到执行/启动完成，且执行必须使用校验时的同一绝对路径；禁止在校验后 drop 句柄、按字符串路径二次打开，禁止让生产者和清理者各自硬编码文件名——文件名必须由单一函数生成并共用。（下载校验与执行使用之间没有持锁绑定：按路径二次打开等于信任未校验的文件） `R-rust-g0990be`
- [ ] 写 CI 或本地 hook 时必须引用本仓库内已提交、可审计的脚本或 pin 到具体版本/commit SHA；禁止在构建/CI 路径里用 `curl ... | bash/python` 执行远程 main 分支代码，禁止让本地 git hook 依赖运行时网络下载。（CI 用 curl | python 拉取远程脚本，供应链与离线双重风险） `R-univ-g4d5b7e`
- [ ] 写 GitHub Actions 时必须把任何 ${{ }} 表达式（尤其是 outputs、PR 标题、分支名等不可信/多行内容）先放进 env: 再在 run 中引用环境变量；禁止在 run/script 的命令文本里直接内联 ${{ }}。（GitHub Actions 中把表达式直接内联进 run: 会因 shell 转义/展开出问题，应先经 env 中转） `R-univ-g837e51`
- [ ] 修复依赖类安全公告时，必须先用 `cargo tree -i <公告crate>` 列出全部传递引入路径，把 pinned git rev 和所有中间依赖一并协同升级；禁止只改一处 Cargo.toml 版本号就宣布修复。涉及 vendored 代码时必须把 vendor 目录也纳入同一 PR。（安全公告驱动的依赖升级在原生链接场景下必须全工作区协同推进，不能只改一处版本号） `R-rust-g01675b`
- [ ] 删除某个功能步骤时，必须逐条审查紧邻的环境校验/assert 是否同时保护着仍保留的副作用操作；禁止仅凭注释或错误文案提到被删功能就把 fail-fast 守卫整块删除。（发布脚本中的前置环境校验被当作'过期检查'整块删除，导致远端写操作失去 fail-fast 保护） `R-univ-ga34828`
- [ ] 写安全扫描/依赖审计结论时，必须先枚举全部告警（包括 informational/unsound）并逐条写入 triage 记录，禁止把工具退出码为零当作“依赖图无可行动问题”的证据；禁止在文档中硬编码告警数量快照而不与当前扫描输出校验。（cargo-audit 退出码绿色 ≠ 无可行动告警：把 informational/unsound advisory 当成图已干净） `R-rust-gb56150`
- [ ] 写依赖安全检查时必须完整审阅扫描器输出的所有告警级别（含 informational/unmaintained），禁止把退出码为 0 等同于'无安全问题'；对公开 RUSTSEC/CVE 已声明修复版本的依赖，必须在 manifest 中把该补丁版本设为最低版本约束。（cargo audit 退出码为绿不等于无漏洞：informational warning 必须逐条 triage） `R-rust-g47846f`
- [ ] 写基于固定 tag 基础镜像的 Dockerfile 时，必须在 apt-get update 之后、install 之前加 apt-get upgrade -y（或改用持续重建的镜像摘要）；禁止假设 apt-get update 能带来任何安全修复。（Dockerfile apt-get update 后缺少 apt-get upgrade，基础镜像内已知 CVE 不被修复） `R-univ-g064247`
- [ ] 修复依赖审计告警时必须把它当破坏性变更处理：升级版本号之前先检查新版本要求的 MSRV、feature 重命名和公共 API 签名变化，并在 changelog 里标注 Breaking Change 与 CVE 编号；禁止只改 Cargo.toml 里的版本号就宣布修复完成。包装库在暴露底层 SQL/命令执行 API 时，必须让不安全路径在类型签名上显式可见（如 AssertSqlSafe 包装），禁止用普通 &str 直通。（依赖审计修复必须当破坏性变更处理：升级传递漏洞依赖牵连 MSRV/公共 API/全仓库版本一致性） `R-rust-gb9b991`
- [ ] 宣称『移除了依赖 X』之前必须检查 Cargo.lock（或对应的 lockfile）确认 X 已不存在；禁止用依赖方 re-export 或仅调宽 lint/audit 配置来『绕过』unmaintained/vulnerable 告警。若 X 是传递依赖且上游未修，唯一完整解是 vendor + [patch] 并记录复审日期与上游 issue 链接。（删除依赖不能只删直依赖：re-export 和 workspace 级扫描会让 crate 留在 Cargo.lock 里） `R-rust-ga93c96`
- [ ] 修依赖告警时必须以 `cargo tree -i <crate>` 为空和锁文件中不再出现该包为准，禁止通过 deny.toml/audit 的 ignore 或调 advisory 作用域来让工具静默；若必须临时 ignore，禁止省略原因、到期日期和上游 issue 链接。（用 deny.toml ignore 压掉传递依赖 advisory 只骗过本地工具，Cargo.lock 扫描器照样报） `R-rust-g03912c`
- [ ] 修依赖漏洞时必须用 cargo tree / npm ls 验证解析图确实收敛到补丁版本，并把直接依赖的最低版本抬高到含修复的版本；禁止 dismiss 告警、npm audit fix --force、全局 override 或改应用代码来"消"告警。（宽松版本范围让有漏洞的传递依赖长期滞留，升级须显式抬高最低版本） `R-rust-gc83855`
- [ ] 写涉及敏感信息（私有标识、凭据、品牌 canonical 资产）的内容时，必须在本地 commit/build 阶段有结构性守卫（hook/gate），禁止依赖'CI 会查'或'人会在 merge 时看一眼'作为唯一防线；设计扫描规则时必须考虑跨文件、跨字段的组合泄漏，禁止按单文件白名单逐 pass 独立判定后即认为覆盖完整。（隐私泄漏防护只靠 CI + 人工审查，且按文件白名单逐 pass 扫描，遗漏了跨字段组合泄漏（handle + 私有 repo 名）） `R-univ-gd4a26c`
- [ ] 写内容白名单/allowlist 规则时必须逐条追问'哪些允许 token 的组合会构成新泄漏'，并补一条对组合整体生效的规则；禁止把安全校验只放在远端 CI——必须在本地 commit（或任何生成不可撤销 SHA 的动作）之前重复同一检查。（按白名单逐项放行内容时，组合泄漏与'靠人自觉'的校验时机会漏过） `R-univ-gc44b6b`
- [ ] 写任何安全/合规/品牌类检查时，必须同时落到至少一个强制执行点（pre-commit、CI 必过 branch protection、或 build gate），禁止只写在 README 或依赖'下次记得跑'。设计 allowlist 型扫描时必须按泄漏语义（组合、跨字段）设计 pass，禁止按文件类型一刀切放行。（靠人工纪律执行的安全/品牌检查必须下沉为结构化门禁（CI + pre-commit + build-time gate）） `R-univ-g07f9e3`
- [ ] 写任何会进入公开仓库/开源发布的检测、校验、过滤类脚本时，必须把真实敏感值(名字、地址、ID、域名)外置到 gitignored 文件或 secrets，公开文件只允许格式化规则和占位符；禁止在公开代码中硬编码'用来检测泄漏的真实数据样本'。提交前必须自问:这个文件里的每个字面量是否都能公开？（隐私扫描脚本本身硬编码了敏感数据，detector 即泄漏源） `R-univ-g6fbdd5`
- [ ] 写依赖漏洞门禁时必须用覆盖多个 advisory 数据库（OSV/GHSA+RustSec）的扫描器，并扫描仓库内所有 lockfile；禁止把单一数据源的工具（如 RustSec-only）当作完整安全检查结论。（单一漏洞数据源门禁（RustSec-only）覆盖不了 GHSA 漏洞，审计盲区被当成安全通过） `R-rust-g70abf8`
- [ ] 写下载外部二进制的脚本时必须比对官方 sha256 校验和后再使用；禁止把构建/下载产物提交进仓库，必须加入 .gitignore。（误提交二进制产物与未校验的下载文件校验和） `R-univ-g547db4`
- [ ] 写安全扫描（secret/license/vuln）workflow 时必须加 schedule 触发并 checkout 完整历史（fetch-depth: 0）；禁止只用 push/PR 触发且默认浅克隆就声称完成了扫描。（Secret-scan CI scanned only shallow checkout and never ran on schedule） `R-univ-g022ace`
- [ ] 修复依赖相关的安全漏洞时，必须提升对外声明的 peerDependencies/版本下限，禁止只更新 lockfile、devDependencies 或示例项目里的版本号。（为安全漏洞修复依赖时，必须提升 peerDependencies 下限，而不是只改自己的 devDependencies） `R-univ-g9d2e5e`
- [ ] 写构建/CI 脚本下载外部二进制或资源时，必须提供 pinned 的备用镜像 URL，且失败重试前必须清空部分写入的数据；禁止在无 SHA-256 校验的情况下缓存或解压下载产物。（构建期外部资源下载无 fallback 且未处理失败时留下的半截数据） `R-rust-gf18041`
- [ ] 写安全/lint 门禁配置时必须把每次放宽当作需要单独论证的决策（附原因、跟踪项），禁止为了让 CI 变绿而删除 deny 列表、调低 lint 级别或批量添加 ignore。（不要靠放松安全门禁来让 CI 变绿） `R-rust-g742214`
- [ ] 写安全扫描 ignore（.trivyignore / osv-scanner.toml / audit exclusions）时，必须为每条写明：传递依赖引入路径、为何在本项目不可达、移除条件（上游发修复即删）和添加日期；禁止不带可达性论证或以 "false positive" 一词搪塞式地忽略 CVE。（安全扫描告警不能静默忽略：每条 ignore 必须带可达性论证与移除条件） `R-univ-g527e4f`
- [ ] 写依赖安全豁免（ignore/audit 豁免）时必须附带过期日期或跟踪 issue，并优先升级依赖而非豁免；禁止在未真正修复漏洞的情况下仅向 ignore 列表追加条目来让扫描变绿。（把新 CVE 加进 deny.toml ignore 而非升级依赖，用 ignore 列表掩盖未修复的安全通告） `R-rust-g88490e`
- [ ] 写 Dockerfile 构建第三方源码时必须 git clone --branch <固定 tag>，禁止 clone 默认分支；写 go install 且产物要在后续阶段 COPY 时必须显式设 GOBIN 到该 COPY 路径，禁止依赖 GOPATH/bin 默认值。（Dockerfile 中工具版本不固定 + go install 产物落到默认 GOBIN 导致 COPY 找不到） `R-univ-g55d123`
- [ ] 写安全门禁时必须确保工具缺失时阻断流程，禁止静默跳过检查。（Security Gate Silent Degradation） `R-univ-g1c6d8c`
- [ ] 在 Rust 项目中混合使用 `reqwest` 和 `rustls` 时，必须显式安装 `CryptoProvider`（如 `ring`）以防止运行时 Panic。集成第三方库时，必须检查其认证协议版本是否更新，避免发送过期的 Token 导致 403 错误。（Rust TLS Provider Panic & Protocol Version Drift） `R-rust-g585bf1`
- [ ] 写涉及 TLS/网络/加密的 Rust 依赖时必须显式 default-features = false 并选择纯 Rust 实现（rustls 等），禁止隐式依赖 native-tls/OpenSSL；为多平台构建时禁止手工为目标架构安装 C 交叉工具链，优先用 cross/dogfooding 纯 Rust 依赖链。（交叉编译失败根源：默认依赖 native-tls 拉入系统 OpenSSL，跨平台构建需显式 rustls） `R-rust-gef6bb1`
- [ ] 写外部下载/依赖 URL 时必须指向不可变的 release/commit 级资产（GitHub releases、tagged archive、git-lfs commit），禁止指向会被发布方清理或重写的目录/列表路径；凡带 pinned URL 的代码必须同时有一个守卫测试锁死 URL+checksum，并配 CI 定期探活。（Pinned download URLs must point at immutable/permanent assets, not listings that expire） `R-rust-ge17691`
- [ ] 写代码时凡是通过 Command::new/exec 调用外部程序，必须把该程序列入 CI 安装步骤和打包依赖清单，禁止只声明编译期依赖就认为依赖完整。（CI 缺少沙箱 helper 的运行时系统依赖（bubblewrap）） `R-rust-g87d464`
- [ ] 写 CI/CD 的 action SHA pin 时必须先确认该提交挂在不被 force-push 的持久分支上（或来自 tag/release），禁止把生成型分支（stable/beta/latest 等会被重建的分支）上的提交当作安全 pin；换 pin 时必须同步检查该 action 在该 ref 下的必需输入是否仍然满足。（把 GitHub Action 的 SHA 钉在会被强制重建的分支上，等于没有钉） `R-univ-g8f3690`
- [ ] 写 CI 里 pin 第三方 action 时，必须确认该 SHA 所在分支是持久分支（master/main 或版本 tag），禁止从 stable/nightly/master-of-the-week 这类会被上游重建的分支上抄 commit SHA；从临时分支切到持久分支时必须同步补齐新分支要求的 `with:` 输入。（Pin 到一次性 SHA：从会被重写的 per-toolchain 分支上取 action commit） `R-univ-ga1e55b`
- [ ] 修改依赖时必须同时检查 Cargo.lock（或等价 lockfile）中是否存在受安全通告影响的版本，禁止只 bump 单个目录而假设仓库其他位置不受影响。生成项目 CI 时必须包含 lockfile 级的漏洞扫描门禁（cargo audit/deny、osv-scanner 等），禁止将安全更新寄希望于外部 bot PR。（tar 安全通告（PAX header desync）靠手动 dependabot bump 补上，仓库缺统一的 OSV/GHSA 版本门禁） `R-rust-gc68dd4`
- [ ] 写打包/发布脚本时必须假定打包工具缓存的可执行文件权限不可信，在调用打包器前放置 SHA-256 钉住、0755 的副本；禁止只以构建者（或 root）身份验证产物可用性，必须以最终用户的权限位（other 的 r/x）做打包后审计，审计的任何中间步骤失败都必须导致构建失败。（打包工具缓存的第三方可执行文件按属主权限(0770)打进发布包，其他用户不可执行） `R-univ-g068756`

## release, security, storage
- [ ] 写路径切分/解析代码时必须按目标平台的分隔符语义处理（Windows 才把 \\ 当分隔符），或直接用内置 path 库；禁止在 split 正则里同时硬编码 / 和 \\ 当作全平台分隔符。（路径分割正则硬编码把反斜杠当分隔符，在 Unix 上误拆文件名） `R-univ-g501eb3`
- [ ] 解析结构化外部输出（git porcelain、CLI 输出、API 响应）时必须保留完整记录（状态码+路径），把裁剪/过滤推迟到消费方；禁止用 slice/substring 提前丢弃字段再按残缺数据做安全判断。（git status --porcelain 解析时丢弃 XY 状态码，门禁只看路径不看过错类型） `R-univ-g1f6b6f`
- [ ] 写任何按外部提供的相对路径落盘的代码（更新器、解压、导入）时，必须先 resolve 并校验目标在受信任根目录内、且不在保护名单中；禁止直接用未校验的相对路径 join 后写文件。（更新器/解压逻辑必须把解析后的目标路径限制在项目根目录内） `R-typescript-gd15018`
- [ ] 写 Rust 网络依赖时必须统一 TLS 后端（优先 rustls + webpki-roots），禁止混用 native-tls/openssl，引入新驱动前必须检查其 features 不拉入 openssl-sys。（Postgres TLS 依赖 native-tls 引入 OpenSSL 系统依赖，应统一用 rustls） `R-rust-g4e1d14`
- [ ] 写代码生成器/编译器到已存在输出目录时，必须记录 provenance（本次拥有的文件清单）并在下次生成时做差集删除，且临时目录必须建在可安装/可分发树之外；禁止依赖 Drop 或正常退出路径清理会被整体拷贝的临时产物。（生成式重写必须经 staging + provenance 驱动的差异清理，防止残留与孤儿污染） `R-rust-g4e148a`

## release, security, testing
- [ ] 写将要公开发布的文档、注释或测试夹具时，必须用泛化措辞和 [REDACTED]/占位值，禁止引用真实客户名、本地路径、内部工单号或未脱敏的真实 API/CLI 输出。脱敏必须按值的格式/模式（正则）覆盖，禁止只枚举已知敏感字符串。（技能/CLI 工具公开文档与测试夹具泄漏客户信息与内部标识） `R-univ-g7c0e85`
- [ ] 写文档/示例命令时必须从 CLI 源码或实际运行结果中提取，禁止凭旧版本或想象编写；选择验证工具时必须考虑它对'坏输入'的解析行为，禁止只用一个会静默吞错的单解析器做唯一守门。（文档示例凭记忆/意图编写，未对照 CLI 真实行为验证） `R-univ-ga36b82`
- [ ] 写测试断言时必须只断言被测代码的行为，禁止断言宿主 OS 安全机制（SIP、ASLR、防火墙等）的执行结果；若行为依赖宿主特性，必须运行时探测并在特性缺失时降级或跳过。写跨平台代码时平台相关 API 与路径构造必须放进对应的 cfg 块内。（测试依赖宿主安全机制（SIP）等不可控环境特性，需运行时探测并降级断言） `R-rust-gdf8001`
- [ ] 写 GitHub Actions 时必须对所有 uses 引用统一 pin 到精确版本或 commit SHA，禁止在同一 workflow 中混用浮动大版本 tag 和精确版本；给测试/构建矩阵新增版本时必须同步更新所有硬编码同一版本的副本（其他 job、classifiers、文档），禁止只改 matrix 数组。（CI action 引用 pin 粒度不一致：混用大版本 tag 与精确版本） `R-univ-g04728f`

## release, security, ui
- [ ] 写依赖升级时，凡是被升级的是构建/转换/生成类工具（postcss 插件、minifier、transpiler、codegen），必须对比升级前后的最终产物差异，禁止只跑测试就判定升级安全。（升级构建链依赖时必须逐项对比产物字节/语义差异，禁止默认新版本转换行为兼容） `R-univ-gca2948`

## release, storage
- [ ] 写持久化的就绪/完成标记时必须同时写入产生它的机制或版本号，替换机制后遇到不认识的旧标记必须按『需要重新初始化』处理，禁止当作就绪凭证直接放行；写就绪探测时超时必须锚定在可观测事件（如首次应答）而非流程起点，禁止在超时分支里删除或重置已有持久化状态。（替换机制时未版本化持久化状态标记：旧机制留下的 setup_done 被新机制直接采信，超时误判还会删除有效状态） `R-rust-gc36dd4`
- [ ] 处理外部命令/安装器退出码时，必须先区分『成功但需重启』（如 3010/ERROR_SUCCESS_REBOOT_REQUIRED）与『失败需重试』两类非零码，前者必须继续完成清理并把重启码向上传播；禁止把任何非零退出码一律当作失败而中止整个流程。（把『需要重启才能完成』误报为卸载失败，强制用户二次卸载） `R-univ-gfc3e0d`
- [ ] 写从外部发布物（release 资产、归档、第三方包）提取文件时，必须使用候选名列表并对每个候选做内容校验、失败时在错误信息中列出实际内容；禁止对资产顺序或单一硬编码文件名做隐式假设。（按硬编码文件名从外部发布包中取单个资产，遇上游布局变化/多变体即失败） `R-univ-g5b33c0`
- [ ] 写'缓存/暂存'状态时必须先确认其消费者是否会跨进程边界读取（重启、自更新、守护进程重建）；只要会，就必须同步写持久层并在启动时 rehydrate，禁止只保留进程内存副本。凡是仓库里已存在一个持久化缓存先例，新增同生命周期缓存时必须镜像它的持久化方案。（进程内存缓存未做 write-through 持久化，自我更新重启后丢失状态） `R-univ-ge674b3`
- [ ] 写 install/setup/deploy 脚本时必须按'可重复执行'设计：凡有 sudo/特权写入的目录，后续覆盖前必须恢复当前用户所有权，且禁止用 || true / 2>/dev/null 吞掉复制失败的错误。（setup 脚本覆盖安装目录前未处理 root 所有导致的权限失败） `R-univ-gc0292b`
- [ ] 写容器化应用的日志/持久化路径时，必须固定为一个由镜像创建并授权的应用数据目录，禁止用 Directory.Exists 探测宿主路径来切换写入位置；改动 Dockerfile/compose 时必须逐一核对代码中引用的容器内路径仍然有效。（Docker 容器内日志路径与挂载卷/部署方式不同步，导致服务器日志丢失） `R-univ-gd670ab`
- [ ] 写从模板复制派生的多平台脚本时，必须把平台相关字面量提为顶部变量并在全文引用，禁止在命令管道中间硬编码平台/架构名；生成副本后必须对旧平台名做全局 grep 确认无残留。（多平台复制脚本中复用模板变量未跟随平台后缀，ETag 预检指向错误平台包） `R-univ-g77c8e6`
- [ ] 写启动/回滚校验时，必须比较承载被切换内容的那个卷，禁止用 root 或任何在某种布局下恒定不变的路径充当比较对象；写读取宿主系统信息（os-release、设备树、内核状态）的代码时，必须显式处理容器化执行路径，禁止假设进程文件系统视图等于宿主。（启动校验比较错了分区：以根分区代表启动分区，且在容器内读的是容器而非宿主的 OS release） `R-rust-g792893`
- [ ] 写入口点（main、bootstrap、index 等）的初始化序列时，必须复用唯一的共享 startup/initialize 函数，禁止在入口内联复制一份步骤列表；当你发现自己在第二个地方抄写'初始化该做的事'时，先抽成共享函数再调用。（入口二进制手抄初始化序列，与共享 startup 函数漂移导致迁移被跳过） `R-rust-g36658c`
- [ ] 写目录迁移或输出布局变更时，必须全局搜索并同步更新所有硬编码该路径前缀的字符串（进程列表、安装脚本、清单），禁止在两个地方各自维护一套'为了兼容旧版'的副本。（平台迁移后残留硬编码路径前缀，导致进程匹配与安装器资产布局失配） `R-cpp-gea11fd`
- [ ] 写数据库代码时必须使用项目实际使用的具体驱动类型（如 sqlx::postgres::Postgres），禁止为'将来可能支持多数据库'提前套 Any/generic 抽象层；锁定依赖版本，禁止让 patch 级依赖升级绕过编译与测试门禁自动合入。（sqlx 0.8 补丁版本引入破坏性变更：Any 驱动抽象层泄漏 mutability 导致 commit 编译失败） `R-rust-g84dd4b`

## release, testing
- [ ] 写 CI/hook 门禁的触发条件时必须精确到'路径 + 文件类型'的实际生效范围，禁止用裸目录前缀充当类别判据；条件变更时必须同步修改变量名与注释，使其描述真实范围。（pre-push 质量检查按目录前缀而非文件类型过滤，脚本改动被误纳入文档检查） `R-univ-gd20b84`
- [ ] 写涉及发布/部署的功能时，必须在 CI 中加一条对'部署后真实 URL/产物'的端到端检查并设为阻塞；禁止用源码树存在性检查、docstring 备注（'a separate check can…'）或 advisory 常红门禁代替对部署结果的验证。（CI 只验证源码树存在，从不验证外部部署产物可达，404 静默存活整个周期） `R-univ-ga2dda1`
- [ ] 写解析外部命令输出的脚本时，必须在匹配到 0 条时显式拒绝（区分'真实为零'与'无法解析'，可用哨兵值或 exit 非零），禁止把空匹配的 reduce 结果当作合法 0。凡依赖工具副作用输出（日志、摘要）时，必须禁用该工具的缓存/跳过机制，禁止依赖'恰好某步先跑过'的顺序假设。（解析器把'解析到零条'当合法结果：缓存命中让计数器静默输出 0 并误报文档过期） `R-univ-g866258`
- [ ] 写任何 proof/check 脚本时必须区分"跳过"与"通过"：跳过必须显式输出且在 CI 中被 grep/断言二次确认，禁止让不可达环境 exit 0。写守卫或负向控制时必须先注入它声称要抓的缺陷、亲眼看到它变红，再提交；禁止只用 clean 输入验证守卫。（Proof steps that silently skip exit 0: a green CI step that verified nothing, plus guards never watched against the defe） `R-univ-g0c2cf4`
- [ ] 写校验/统计脚本时，禁止用 `|| true`、`|| echo 0` 或默认值吞掉'无法取数'的信号后继续把结果当作事实使用；任何依赖子命令的事实必须先显式断言该子命令成功退出，取不到数时让该事实退出清单并说明原因，而不是产出缩水或为 0 的精确数字。写检查器时必须让归因方向偏向怀疑输入而非可疑的对比对象。（校验脚本用 grep 解析测试输出且 `|| true` 吞错，包级失败静默计为 0，反而把红 suite 误报成文档 stale） `R-univ-gfb4bae`
- [ ] 写 PowerShell 脚本时禁止对自动变量（$Args、$input、$args、$Error、$PSItem 等）赋值，局部变量必须用带领域前缀的命名（如 $EvalArgs）；写任何语言时先核对语言保留标识符清单再命名。（PowerShell 脚本覆盖自动变量 $Args 导致参数丢失） `R-univ-g904b2f`
- [ ] 写 Rust（或任何有 linter 的语言）代码并推送前，必须先本地运行与 CI 完全相同的 lint 命令（含 `-D warnings` 等严格参数）；禁止只靠编译/测试通过就提交。（合并前未本地运行 lint，导致 main 分支 CI 红灯） `R-rust-g6e59b6`
- [ ] 执行项目级改名时必须先 grep 旧标识符的全量出现位置（包括 shell 脚本、hooks、CI 配置、文档中的命令示例），区分'会被机器执行的引用'与'刻意保留的历史引用'并分别处理；禁止只按文件类型（如只改 .md）圈定改名范围。（重命名项目时漏掉了非代码文件里的可执行引用（hooks/脚本里的命令字符串）） `R-rust-g6ac881`
- [ ] 写验收/冒烟脚本时必须让真实产品故障导致非零退出，禁止用 'known limitation/recorded' 字样把失败洗成 OK；写'已知限制'时必须同 commit 建立带编号的追踪项和守卫测试，禁止只写进文档。（Acceptance harness marks known failures as OK — real defect laundered into green evidence） `R-univ-g3ebec1`
- [ ] 写通过 eval/sh -c 间接执行的工具调用时，必须给所有 glob 和路径参数加引号（'**/*.md'），禁止让外层 shell 先展开；任何检查器必须配置空输入即失败的守卫。（Unquoted glob passed to eval-based tools silently narrows what the check scans） `R-univ-g807122`
- [ ] 写 YAML 配置（CI workflow、compose、k8s manifest）时，同一映射内禁止出现重复键；生成配置前先想好字段的最终形态，禁止先写默认值再追加覆盖行。（CI workflow YAML 中重复的 runs-on 键被静默覆盖） `R-univ-g9ae19b`
- [ ] 在 CI 矩阵里复制已有条目新增版本时，必须逐字段检查所有内嵌版本号的字符串（如 TOXENV=pyNN、node 版本、镜像 tag），禁止只改顶层字段就提交；能从矩阵变量自动派生的环境名绝不手写第二份。（CI 矩阵中复制上一行 env 后忘记改 TOXENV，导致 Python 3.8 跑的是 py37 测试） `R-univ-g23bd4a`
- [ ] 写发布/版本文档时必须只更新"当前版本"类字段，禁止对历史归属（v0.X 引入的注释、changelog 条目）做全局版本号替换；写"测试已修复/通过率 X%"之前必须运行测试并以真实输出为准，禁止从未验证的意图生成状态声明。（发布提交宣称 "fix test suite" 但实际仍有 7 个测试失败，且文档把历史版本的归属批量改错） `R-univ-gc10a73`
- [ ] 写 CI/容器分层时必须把 build.rs、宏、codegen 等无条件触发的构建期工具放进 base image，禁止只装到某个 lane 的组合容器里；判断标准是『任何 cargo build 都会用到吗』而不是『哪个 lane 引用了它』。（Build-time toolchain (zig) must live in base image, not lane-specific containers） `R-rust-ge0304c`
- [ ] 写身份/路径字符串匹配时必须先从真实数据源复制字面值并做大小写折叠比较，禁止凭记忆手敲精确匹配的标识符；每个匹配分支必须有一条“真实环境变体大小写”的回归测试。（身份/路径匹配必须覆盖大小写折叠：硬编码标识符要与真实环境逐字节核对） `R-univ-gcd21cd`
- [ ] 写 GitHub Actions concurrency 配置时，group 键必须以 `${{ github.workflow }}-` 开头做命名空间；禁止只用 PR 号/run 号等单一实体标识作为跨文件共享的 group 键。（GitHub Actions concurrency group 未按 workflow 命名空间隔离，导致跨 workflow 互相取消） `R-univ-g73f2c3`
- [ ] 写本地验证流程时，必须把'所有检查'作为 push 前的最后一个动作在最终状态下重跑，禁止在验证通过后又改动任何文件（含 lockfile、生成物、格式化）而不重新执行检查；优先用 pre-push hook 或 CI 强制，不依赖记忆。（本地校验在依赖锁文件变更前执行，修好后未重跑，CI 仍红） `R-rust-gd6d687`
- [ ] 写验证/守卫脚本时，绿灯结论必须基于『实际检查了多少项』的正向计数，禁止用『某条失败消息没出现』作为通过条件。写 CI 门禁的正则断言时必须验证守卫结构性地包裹了目标动作（捕获代码块再检查内容），禁止只匹配命令字符串的存在。计算重试循环的等待预算时必须用真实的 sleep 次数（attempts - 1 次），禁止用迭代次数乘间隔。（验证检查通过『 absence of failure message 』而非『 actually verified 』，守卫自身可被空跑骗过） `R-univ-gcbd4e4`
- [ ] 写 CI workflow 时必须给每个 job 显式 timeout-minutes，禁止依赖 runner 默认（GitHub 是 6 小时）；在 CI 中执行包安装时必须加 --ignore-scripts（或等效跳过 lifecycle 钩子），禁止让 prepare/preinstall 在 CI 隐式触发构建；写 cargo 缓存时必须用 rust-cache 或只缓存 ~/.cargo 依赖产物，禁止 path: target 字面缓存 build 目录；用外部…（详见 manifest.json）（CI 只监控红灯不监控成本：无界超时、install 触发 prepare 全量构建、缓存比不缓存还慢） `R-univ-g4201e2`
- [ ] 写 CI/工作流自动生成的提交时，必须让它原子地满足所有下游校验器要求的不变量（同一提交带上全部配套文件），并对重跑做幂等；禁止用 [skip ci] 逃过校验后把收尾留给人工记忆。修复此类故障时禁止只做手工修复不封死复发路径。（skip-ci 自动提交独自打破不变量：失败延迟到下一个无关 PR，且手修不根治） `R-univ-ge268b3`
- [ ] 写 Rust CI 脚本时必须使用 `cargo check/test --all-targets`（或显式 `--benches --examples`），禁止只跑默认目标而让 benches/examples 处于编译盲区。依赖 unstable API（如 rustc_driver）时必须把所有调用点集中并每次升级先全目标编译。（重写 trait 回调签名时盲改 API：after_parsing 改名后 benchmark 未随编译目标一起被 CI 覆盖） `R-rust-g164598`
- [ ] 写 CI 脚本用容器 bind-mount 宿主目录时，必须在 finally/清理阶段把目录属主还给 runner 用户（或让容器 user 与宿主一致），禁止只做 down -v 就依赖 TemporaryDirectory 自动清理。写 docker login 时必须放在所有需要 cache-from registry 的构建步骤之前。（CI 中 bind-mount 的容器内 root 文件会在清理时卡死 runner） `R-univ-gfdbabe`
- [ ] 写带状态缓存的多阶段验证流程时，必须让缓存的失效条件绑定到'被验证的产物是否变化'，禁止只凭'该步骤已执行过'就跳过后续阶段的验证。涉及独立审查者/双通道校验时，必须校验审查者与作者真实不同源（记录可验证的来源并拒绝同源回退），禁止用'跑过了'这个形式信号代替独立性证明。（一次性的跨模型审查被缓存在流程里，修复后的最终代码不再获得第二模型覆盖） `R-univ-g9d21ad`
- [ ] 写绑定 libc/OS 结构体字段的 Rust 代码时，必须用按 cfg(target_arch) 分发的类型别名做公开 API 签名，禁止把整数宽度（i32/i64/usize）直接写死在 trait 签名或结构体字段里。声称支持某个编译目标的仓库，必须在 CI 里用 --target + cross 对该目标做 build（哪怕只验证编译），禁止只依赖本地默认架构的构建结果。（硬编码 libc 整数类型导致跨架构编译失败，Tier 2 平台没有 CI 保护） `R-rust-g011e9b`
- [ ] 写版本 bump / 修改生成文件时，必须重新运行生成命令并提交其输出，禁止手改 codegen 产物中的任何字符串；做产物对齐检查时必须比对整个文件（或哈希），禁止只抽查部分行。（手改生成文件导致版本信息自相矛盾，CI 未校验产物一致性） `R-univ-g258002`
- [ ] 写快照/容差型回归测试时必须同时设计基线更新闭环（自动 PR 或一键命令），禁止在阈值宽松且基线无法自动写回的系统中把 CI 绿当作'无回归'的证据；升级 CI 环境后必须显式重录或审查快照基线。（快照基线漂移但 CI 仍绿：容差型断言 + 无基线更新闭环 = 测试保护力静默流失） `R-univ-ge337a3`
- [ ] 写构建/CI 脚本时必须包含 --examples/--all-targets（或其他语言等价的 demo/sample 编译），禁止只构建 lib/bin 就认为全绿。写多可选参数的公开 API 时优先用 builder/结构体，禁止堆叠超过 5 个 Option 参数。（examples 未纳入 CI 构建导致参数不匹配长期漏检） `R-rust-g179da7`
- [ ] 写平台分支代码（cfg/if os.windows 等）时必须让 CI 矩阵覆盖对应 OS，禁止只在单一平台上验证后就声称跨平台功能已修复。（Windows 下应用检测逻辑在非 Windows 开发环境中从未被验证） `R-rust-g2943fa`
- [ ] 写集成测试的 spawn/就绪等待超时必须当作宽松上界（使用共享常量并在 CI 环境放宽倍率），禁止把本机观测到的启动秒数硬编码成默认值或把『在 X 秒内完成』当作隐式断言；新测试必须复用既有 boot-timeout 常量，禁止新造 magic number。（集成测试服务启动超时写死单机本地经验值，CI 慢机上必然超时） `R-rust-gb68326`
- [ ] 写 build 脚本的 rerun-if-changed 时必须同步把 build 脚本本身纳入 Cargo.toml 的 exclude/publish 清单核对；禁止只加监视声明而不校验『缓存命中时新测试文件会被重编译执行』这一路径。（新增回归测试目录时未声明构建脚本重跑触发条件，CI 缓存下回归测试不生效） `R-rust-gf2cd41`
- [ ] 做分支/目录/包名重命名时必须全局搜索旧名字的所有引用（workflow、release 配置、徽章、脚本）并同步更新，禁止只改一处就提交。（分支重命名后未同步更新所有引用 master→main） `R-univ-gadea5d`
- [ ] 写 CI 配置时禁止用 continue-on-error / `|| true` / 整套 skip 来掩盖已知失败的测试；确需豁免时必须缩到单条用例并附 ticket 编号和删除期限。写测试 job 时必须把失败当作阻塞信号，红灯优先于徽章好看。（CI 测试 job 用 continue-on-error 长期静音失败测试，红灯被吞掉） `R-univ-ga9d097`
- [ ] 写 CI 修复时必须先在本地复现失败命令并定位根因，禁止只靠移动/删除配置步骤来'让 CI 变绿'；禁止把带 skip/开关参数的检查硬编码为无条件执行。（修 CI 时复制粘贴 workflow 步骤导致检查重复且未验证真实失效原因） `R-univ-gb7131c`
- [ ] 写 CI 配置时必须把环境需求不同的检查拆成独立 job 并各自 setup；禁止把依赖不同工具链的检查打包进单个脚本无脑顺序执行。（把异构检查打包进单一 CI job/脚本导致环境依赖互相耦合，一个缺环境全体失败） `R-univ-g38a178`
- [ ] 写 CI 基线/门禁时必须让每份产物在生成时自描述其输入范围（scope/version），禁止在 workflow 或脚本里用手工枚举的文件清单和哈希列表来判断'两次运行是否可比'——凡出现同一清单的第二次拷贝即为设计缺陷。（手工维护的输入哈希清单会漂移：基线可比性应在运行时捕获而非静态枚举） `R-univ-g410f4e`
- [ ] 向已有项目提交代码前，必须先运行项目自带的 lint/format 检查脚本并提交格式化结果；禁止提交包含格式修正噪音的功能 diff（功能改动与格式化分开提交）。（贡献代码未运行格式化检查，格式问题混入功能 PR 被维护者拦截） `R-univ-ga672cb`
- [ ] 写可被 git 文本合并的 JSON/YAML 基线、快照、清单文件时，禁止存储任何能从文件其他内容推导出来的字段（count/total/length/hash）；校验值必须由读取方现算。生成此类文件的脚本必须为『两个分支各加一条目』的场景写合并守卫测试（用 git merge-file 模拟）。（Mergeable JSON 基线文件里不要存派生总数） `R-univ-g0b0cda`
- [ ] 写 `#[cfg(target_os = ...)]` 平台门控代码时，必须为其他平台提供同签名 stub 并在 CI 中对全部目标平台跑 `cargo check`；禁止让平台分支依赖只在目标平台启用的 feature/import 而不做对侧编译验证。（cfg 门控的平台专属代码未参与非目标平台的编译测试，跨平台错误上线才炸） `R-rust-g3452af`
- [ ] 写会 spawn/kill 真实进程、占端口或锁文件的集成测试时，必须假设 test harness 默认并行并在代码或 CI 层显式串行化；禁止把'本地跑得过'当作并行安全的证据。（依赖真实 OS 进程操作（taskkill/terminate）的 e2e 测试不能假设与 cargo test 默认并行执行兼容） `R-rust-g08b19f`
- [ ] 给仓库加格式/静态检查时，必须同时提供本地可执行的 pre-commit hook 和 CI 检查并共享同一份配置；禁止只依赖远端 CI 或让本地与 CI 使用不同版本的 linter。（文档仓库缺少 markdownlint pre-commit 门禁，导致 Markdown 表格格式长期漂移） `R-univ-ge48f1a`
- [ ] 写本地检查/预提交脚本时必须逐字符复用 CI 的命令和 flag（单一事实来源、抽成共享常量或脚本），禁止用 'if command -v X; then ... else skip' 静默降级——工具缺失必须 exit 非零。（本地检查脚本与 CI 命令漂移，绿本地不代表绿 CI） `R-univ-g2d7b06`
- [ ] 写本地预检脚本时必须逐字复用 CI 的命令与 flag（单一来源、共享变量），禁止手写'等价的轻量版'或在工具链缺失时静默 continue；写 CI 矩阵时必须为 analyze/单元测试触不到的平台工具链补一个最便宜的构建 job。（本地检查脚本手工复写 CI 命令导致 flag/覆盖面静默漂移，'green locally' 不等于 'green in CI'） `R-univ-g72ae73`
- [ ] 写本地检查脚本时必须与 CI 使用完全相同的命令和 flag（理想情况下共享定义），禁止在工具缺失时静默 skip 视为通过。写 CI 时必须为每个发布目标平台包含一个 debug 级构建 job，禁止假设 analyze/单元测试能覆盖平台工具链错误。（本地检查脚本与 CI 检查清单漂移，导致'本地全绿'不代表'CI 会绿'） `R-univ-g597619`
- [ ] 写 CI/脚本中的网络请求（curl/wget）时必须加 --retry 与失败重试参数，禁止假设网络一次性成功；写测试断言时禁止用正则硬编码另一模块的版本化常量字面量，必须引用或断言语义不变式。（CI 依赖单次网络请求与测试断言未随存储键版本同步更新） `R-univ-ga63841`
- [ ] 写 Rust 代码时必须在提交/PR 前运行 `cargo fmt`（等效于 clang-format、gofmt、prettier）；禁止手写格式或把格式化积压成一次大型 commit，CI 必须有 fmt --check 守卫步骤。（手写格式化的 Rust 代码绕过了 rustfmt，说明 CI 缺少 fmt 守卫） `R-rust-g081ed4`
- [ ] 写 CI/构建脚本时必须让 lint、fmt 门禁默认开启，禁止用注释掉检查或 TODO 的方式'临时'绕过；确需豁免时必须在具体代码处写带 issue 链接的 allow，并确保 CI 覆盖所有 feature 组合与 workspace 成员。（CI 中的 lint 门禁被注释掉并配 TODO，导致告警长期累积） `R-rust-g23905c`
- [ ] 写 nightly-only 代码（#![feature]、nightly API）时必须用 cfg_attr/cfg(docsrs) 门控并确保 stable 编译路径可用；写互斥 feature 时禁止假定 --all-features 可用，必须在文档/CI 构建中显式排除冲突组合。（docs.rs 构建环境与本地 CI 环境不同：nightly-only 代码和互斥 feature 组合必须在隔离 cfg 下处理） `R-rust-g03b852`
- [ ] 写必须真实执行的集成/发布验证测试时，禁止用 describe.skip、skipIf、if (!env) return 等条件跳过，必须让缺环境变成显式 throw（fail）并在测试入口脚本加环境守卫。判定标准：这类测试的"全部跳过"输出必须被视为失败而非通过。（条件性 describe.skip 让必跑的集成测试静默变空转，绿灯掩盖零覆盖） `R-univ-g67844f`
- [ ] 写 CI 矩阵时，runner 标签与其架构参数必须成对定义或从同一来源推导，禁止对 *-latest 类标签硬编码架构（如 x64）；引用 latest 环境时必须加断言其真实平台的守卫。（CI 模板里 macOS runner 架构写死为 x64，与 macos-latest（ARM）实际架构不符） `R-univ-g1ae192`
- [ ] 在 shell 中写 `tool | tee log` 这类管道守卫时，必须用 `${PIPESTATUS[0]}` 或启用 `pipefail` 来获取工具的真实退出码；禁止在默认 bash（无 pipefail）下用 `$?` 断言管道中非末位命令的成败。（CI 守卫步骤自身失败被掩盖：管道后取 $? 取到的是 tee 的退出码，门槛永远绿） `R-univ-gb97a65`
- [ ] 写 CI 质量门时必须验证它能真正失败：用阴性测试（故意引入应被抓的缺陷）确认门会红；禁止让门在会被 rust-toolchain.toml / feature flag / cfg 隐式改变检查范围的环境下裸跑。写 shell 管道断言退出码时必须用 pipefail 或 PIPESTATUS[0]，禁止在默认 bash 下用 $?。断言布尔谓词时必须同时断言真和假两个分支。（CI 质量门静默失效：门存在但从未真正否决过任何东西） `R-rust-gb48095`
- [ ] 写任何基于统计的质量门禁（覆盖率、mutation、fuzz、扫描）时，必须先断言工具退出码为成功值且样本量非空，禁止把"零个结果/零个目标"当作通过；禁止用 `|| echo 0`、`|| true` 吞掉计数命令的失败——那会把工具故障洗成合法的空数据。（质量门禁从不验证"工具真的测了东西"——空结果被记为满分） `R-univ-g7ae724`
- [ ] 写'验证某事没有发生'的 CI 检查时，必须先放一条必然成功的正向 marker（或对探测本身做一次已知失败的自检），证明断言真的执行了；禁止把探针语句跟在会因错误而中止执行的命令（`-c` 短路、`set -e`、失败即停的 CLI）后面并依赖'没看到坏输出'作为通过。（CI 断言跟在必然失败的语句后面，检查永远无法失败（假绿色）） `R-univ-g93c6c1`
- [ ] 写矩阵分片 CI 时必须给每个分片设 fail-fast: false，并加一个 if: always() 的聚合 gate job 逐个检查 needs.result，禁止让必需检查名直接落在会被 skip/cancel 的分片 job 上；任何'覆盖率/杀伤率'门禁必须先断言被测对象计数非零。（矩阵分片任务必须配 always() 聚合门禁，否则失败/跳过的分片会伪装成绿） `R-univ-g81f452`
- [ ] 写 GitHub Actions 矩阵/条件执行的 CI job 时，必须配一个 `if: always()` 的聚合 gate job 作为 required check，显式校验 `needs.*.result == 'success'`；禁止把可能被 skip 或被 fail-fast 取消的 job 直接挂到分支保护上，矩阵 job 默认必须 `fail-fast: false`。（矩阵分片 job 直接当 required check：被 skip 时分支保护视作通过） `R-univ-g9bcdea`
- [ ] 写 CI 验证脚本时必须对每个'替换/枚举'动作断言实际生效（计数>0、列表非空），禁止让零匹配、零目标、空输出等同于通过。给第三方 action pin commit 时必须 pin 到可达且显式声明 toolchain 的形态；写 feature-gated 项目的 lint/test job 时必须用与目标代码相同的 feature 集合再跑一遍。（CI gate 静默失效：工具链 pin 到已被 GC 的 commit、脚本替换无计数断言、fuzz list 空输出当通过） `R-rust-g601d30`
- [ ] 写 CI/构建脚本解析外部工具（clang-tidy、编译器等）时，必须显式优先使用已固定/版本化的安装路径，禁止直接依赖 command -v / $PATH 查找并假设它会命中 CI 安装的版本；无法命中锚定版本时必须打印警告。（CI 工具链解析依赖 $PATH，实际执行的是与固定版本不同的工具） `R-univ-g16d420`
- [ ] 写或修改 git hook / 工具引导脚本时，必须以当前安装的工具 major 版本的官方模板为准，禁止照抄旧项目或旧版文档中的 `. husky.sh`、`_/husky.sh` 之类内部路径引用；升级此类工具时必须同步迁移其配置脚本并验证 hook 真的触发过一次。（Husky 升级后 hook 脚本仍保留旧版 husky.sh 引导行，导致 v9 下报错/失效） `R-univ-gde3bb8`
- [ ] 写或升级带 optional feature 的 Rust 依赖时，必须用 `cargo check --all-features`（或至少枚举 CI 会用到的 feature 组合）验证编译；禁止只跑默认 `cargo test` 就宣布依赖升级/重构通过。（依赖升级只验证默认 feature，条件编译路径（unwind）在 CI 中从未被编译） `R-rust-g924c93`
- [ ] 写 CI 脚本时，只有明确的非关键步骤（缓存、报告）允许局部忽略失败，禁止在脚本末尾无条件 exit 0 或整体 set +e；禁止在 CI 中硬编码第三方 release 下载 URL 作为构建依赖，必须用受维护的官方镜像或自建并版本化的资源。（CI 脚本结尾 set +e + exit 0 掩盖真实失败，且 VM 构建依赖不可控的外部 box/runner） `R-univ-g220361`
- [ ] 写 build.rs 设置自定义 cfg 时必须先 println!("cargo::rustc-check-cfg=...") 声明；写 CI 安装步骤时禁止在 apt-get update 之前直接 apt-get install，禁止让流水线依赖不可由代码保证的自托管 runner。（build.rs 自定义 cfg 未声明 rustc-check-cfg，且 CI 环境依赖漂移（apt 缓存/自托管 runner/固定工具链过期）） `R-rust-ge1bb49`
- [ ] 写 Rust 代码时必须在提交前本地运行 rustfmt --check 和 clippy -D warnings 并清零，禁止把 lint 修复推迟到 CI 或堆成独立的格式化 commit；能 derive 的 trait（Default 等）禁止手写 impl。（未在 CI 中运行 rustfmt/clippy 导致格式与 lint 告警积压到提交时批量清理） `R-rust-gfe3c46`
- [ ] 写依赖声明时必须显式声明 default-features = false 并只加真实需要的 features；禁止只依赖默认 features 或假设声明下限可用。发布库时必须在 CI 中加入 minimal-versions lockfile 的构建矩阵，禁止只测最新解析版本的依赖。（声明的最低依赖版本从未被实际编译验证，且隐式依赖 default-features 导致 MSRV/features 失真） `R-rust-g03ef2d`
- [ ] 写 #[expect]/#[allow] 等平台或 feature 相关的 lint 断言时，必须加 cfg_attr 条件限定或在 CI 矩阵中覆盖所有 target/feature 组合；禁止在单一构建配置验证后就无条件写死。（跨平台/feature 矩阵下 lint expect 只在单一 CI 配置验证） `R-rust-g4befb2`
- [ ] 写示例、教程或测试 fixture 这类包含故意未使用代码的目标时，必须在构建配置层（Cargo.toml / lint config）统一放行 dead_code，禁止逐文件散加 #![allow] 属性；同步维护 doc 注释与 .rs 文件两份副本时，必须让 doc 隐藏行 (#) 的内容与真实文件语义一致，禁止把 crate 属性伪装成注释行。（示例代码未加 allow(dead_code)，清理 CI 警告时被迫改语义） `R-rust-g0a4edb`
- [ ] 写 build.rs 或任何链接器干预（DELAYLOAD、DEFAULTLIB、link-arg）时，必须考虑传递依赖 import library 是否会抢先解析系统 API 符号，并对关键符号显式声明归属；禁止只在开发机目标上验证链接正确性，每个发布三元组的产物必须做最小启动冒烟测试。（Windows 同步 API 依赖传递导入导致 DLL 错绑：延迟加载前必须显式解析符号） `R-rust-ga4d86d`
- [ ] 写交叉编译 target 的链接参数时必须放进提供方 crate 的 build.rs（cargo:rustc-link-lib/link-search），禁止写进 workspace 级 .cargo/config.toml 并按 target 手工复制；CI 验证交叉构建时必须至少跑一次真实 cargo build（会链接），禁止只用 cargo check 当作通过标准。（链接参数放 .cargo/config.toml 只对当前 crate 生效，且 cargo check 不做链接导致坏构建漏检） `R-rust-g02296b`
- [ ] 做破坏性 API 变更或版本发布时，必须遍历目录树（find/glob）更新所有文档与示例，禁止硬编码文件清单；文档中的代码示例必须随 API 同步修改或在 CI 中做编译/doctest 校验，禁止只改源码不改文档。（文档/示例代码未随 API 破坏性变更同步更新，且版本号批量替换漏掉子目录） `R-rust-gda1479`
- [ ] 写新 Rust crate 时必须在首个 commit 启用目标 lint 等级（pedantic/cargo 至少 warn），禁止把开 lint 攒成后期一次性大修；豁免必须局部加注释，禁止在 crate root 堆一排 allow。（Lint 等级后置导致一次性 lint 大行修复） `R-rust-g646517`
- [ ] 写 CI/测试命令时必须以目标工程当前的实际包/目录清单为准，禁止复制旧配置中的 --exclude/--ignore/--skip 过滤项而不验证目标是否还存在。（CI 配置沿用旧项目时残留对已删除组件的 --exclude 引用，导致测试被静默跳过） `R-univ-g67b45c`
- [ ] 解析 CLI/日志输出提取关键结论时，必须优先用机器可读格式（JSON/结构化文件），禁止对人类可读全文用无锚定的宽松正则；提取结果做 pass/fail 判定时必须校验是否在已知枚举内，未知或缺失值必须按失败（fail-safe）处理，禁止默认通过。（宽松正则在整个命令输出中搜索关键词，被数据行误匹配，导致关键判定（如测试成败）被污染） `R-univ-g79d469`
- [ ] 写 CI 配置时必须调用 package.json 中声明的 script 而不是内联 `pnpm exec/npm exec <工具>` 命令；禁止依赖传递依赖来提供 CI 中直接调用的 CLI 工具，用到的工具必须显式加入 devDependencies。（CI 里内联安装 Playwright 且未声明依赖，应收敛为 package.json script 并固定 devDependency） `R-univ-g09c16f`
- [ ] 写 CI 配置时禁止用 continue-on-error/allow-failure 来"修"失败的步骤——它只会静音信号，必须修根因或用 #[ignore]/显式跳过并注明原因。写涉及外部服务 URL 的测试时必须使用当前受支持的协议（https），禁止硬编码 git://、http:// 等可能被服务方禁用的协议。（用 continue-on-error 掩盖失败测试并用过时 git:// 协议导致 CI 必败） `R-rust-g808c3b`
- [ ] 写文档中的统计数字（计数、列表、示例）时必须由脚本从数据源生成或在 CI 中校验，禁止手写会被增删操作悄悄弄假的字面量。（文档中的规则数量靠手改，永远追不上事实） `R-univ-g00e3a7`
- [ ] 生成修复或取证类改动时，必须在 commit/push 前用 `git diff --name-only` 对照任务允许路径白名单，越界文件一律 revert；禁止把 README 等任务未点名的文件顺手纳入补丁。（修复/取证类分支不得夹带目标文件之外的改动（如 README）） `R-univ-g1092c0`
- [ ] 新增 bin/bench/example/test 等构建目标时，必须同时 `git add` 新建的文件并在提交信息里列出这些路径；禁止只依赖本地编译通过来判断提交完整。发布/合并前必须在干净检出（worktree 或 CI clone）上至少跑一次编译。（Cargo.toml 声明的 bench/目标文件从未提交，导致 CI 克隆后编译失败） `R-rust-gbbeb37`
- [ ] 写按平台/feature 分支的重复实现代码时，必须立刻检查同级的其他平台文件是否有需要同步的副本，并确认 CI 矩阵覆盖每一个发布目标；禁止只依赖本地平台（Linux）的全绿作为'已验证'的证据。（给 struct 加字段时漏改其他平台的实现文件，CI 只编译 Linux 导致 macOS 破坏数天后才发现） `R-rust-g301319`
- [ ] 写 CI job 的 timeout-minutes 时必须参考同类 job 的统一基线并预留至少 30% 余量，禁止按最近一次成功运行的实际耗时贴地上限。（CI job timeout set to barely fit current runtime, so cache-save step gets cut） `R-univ-g0bb311`
- [ ] 写校验/门禁时必须先问'该不变量在实体的每个生命周期状态下由谁检查'，禁止把仓库级或持久不变量的检查范围绑定到单一瞬态状态（如 active/draft）；当工作流本身是状态前置的（如 archive-first CI），必须保证至少一个 CI 可达状态上守卫仍会运行，空集不是通过的理由。（守卫只在实体某一生命周期状态下运行，状态流转后守卫静默失效） `R-univ-g5a9e88`
- [ ] 在编写代码生成模板（Jinja/ERB/Go template）时，必须将控制输出格式的空白符（组与组之间的空行）视为语言语法的一部分，绝不要使用 `{%-`/`-%}` 来裁剪它；禁止手动编辑提交的生成文件——务必在 CI 中重新运行生成器，若重新生成的输出与已提交的内容不一致，则判定为失败。（Jinja 空白符裁剪破坏了 Go 导入分组，且陈旧的生成文件掩盖了偏差） `R-go-g9e0d18`
- [ ] 写 CI trigger 的 paths/branches 过滤器时，必须先核对仓库中真实存在的目录/文件名，禁止凭记忆手写 glob；发布 workflow 改动时必须验证'匹配类改动确实触发该 workflow'这一行为，而不能只跑本地测试。（CI workflow paths 过滤器与实际测试目录名不一致，触发规则静默失效） `R-univ-gb2cbb7`
- [ ] 写构建/CI 脚本时禁止创建固定名称的持久化资源（容器、VM、目录、锁文件）；必须用一次性资源加自动清理，或唯一派生名加退出清理。（构建脚本不应创建固定名称的持久化容器/工作区） `R-univ-g2c1fee`
- [ ] 写修复时必须定位到所有构建目标共享的事实源（公共模块/单一 fix 分支），禁止把修复只合入某个 test/dev build 分支或在代码里按构建目标写 if 分支来'让测试先过'。（修复只打进 test build（'for the test build'）而非根因，后续被迫返工） `R-univ-gd28706`
- [ ] 写 CI 依赖安装步骤时必须只启用本步骤需要的软件源，禁止保留无关第三方 PPA/npm registry 等外部源参与解析；对外部源的可用性故障必须隔离。（CI 步骤依赖无关第三方 apt PPA 导致流水线被外部故障连带打挂） `R-univ-g3022c2`
- [ ] 写 CI 安装/构建脚本时必须假设运行环境有残留的第三方配置，先清理无关源/状态再操作；禁止让一个步骤的成败取决于它不使用的外部依赖。（CI 步骤硬依赖无关的第三方 PPA，外部源故障导致本可成功的流水线失败） `R-univ-g2c23f3`
- [ ] 写 CI 或脚本生成构建工件/证据文件时，必须在生成后立即断言生成物满足契约字段，禁止只执行命令而不校验输出内容。当同一产出存在多条代码路径时，必须让所有路径走同一入口或对每条路径都跑同一契约断言，禁止手工复制简化版调用。（Artifact/发布生成器绕过主执行路径的契约约束，导致生成的证据不满足状态绑定契约） `R-univ-g0582bc`
- [ ] 写 MSRV/最低依赖声明时必须同步更新验证该声明的 CI 矩阵或守卫脚本；禁止只改 rust-version、package.json engines、README 等声明性字段而让验证流水线仍测旧版本。（MSRV 提升必须同步 CI 矩阵最低版本，否则声称的 rust-version 没有任何验证） `R-rust-gb24305`
- [ ] 写 dtolnay/rust-toolchain 时必须用 `@master` 并把版本放进 `with.toolchain`，禁止把版本号写进 `@ref`。写 clippy -D warnings 时必须保留 --all-targets，禁止通过缩小 lint 范围让 CI 变绿。（把版本号误用作 dtolnay/rust-toolchain 的 ref，导致 clippy/rustfmt 组件装错且 --all-targets 缺失） `R-rust-g3a2482`
- [ ] 写"逐字节一致的文件副本"或"版本+SHA256 pin"时，必须提供生成/校验脚本或 CI parity 检查，禁止手工多处同步魔法字符串。写测试时必须只断言契约（包含性、性质、参数化计数），禁止对数组、顺序或拼接消息文本做全等断言。（同一文件多处拷贝导致版本 pin 与哈希漂移；测试用全等断言锁死不确定的集合） `R-univ-gb550bb`
- [ ] 修 lint/编译错误时，禁止只修日志里列出的条目；必须先用与 CI 完全相同的工具链在本地跑全 target 的 gate，确认违规总数归零。写 CI 时禁止用浮动的 @stable/@latest 工具链引用而不在仓库内钉住版本。（只修 lint 报出的 3 处错误：clippy 首个失败 target 即中止，真实问题是 14 处） `R-rust-ga87b61`
- [ ] 写兼容旧设计的分支/参数时必须同时登记一个明确的移除里程碑；删除旧设计的测试前必须先审计哪些断言只有旧测试覆盖，并把它们迁到现役测试套件，禁止让旧测试成为某行为的唯一覆盖。（Dual-design support code lingers and its flag-driven branches hide test coverage gaps） `R-univ-g2992f5`
- [ ] 写代码或生成模板时必须先按已用工具（typos/cspell）自检拼写，禁止引入任何 typo；给生成产物或 fixture 写测试时必须断言关键内容，禁止只验证'命令不报错'就当通过。（拼写错误在无 CI 拼写检查的仓库中长期积累，甚至被永不校验内容的测试 fixture 掩盖） `R-univ-gf05a4d`
- [ ] 写'批量清理/删除文件'的 shell 时必须用 `find ... -exec ... +` 单命令完成，禁止 `find | grep | xargs rm` 管道拼装；禁止用 `|| true` 静默清理命令的失败。（find|grep|xargs 清理管道存在竞态：枚举与删除之间目录树会变化） `R-univ-g2d2b57`
- [ ] 写 CI 步骤时，凡是格式化/整理类工具（fmt、sort、format）必须使用其 check/diff 模式（如 --check、--dry-run、--list-different），禁止使用会就地改写文件的默认写模式；写模式只出现在本地 hook 中。（CI 里的格式化/整理类工具不带 --check，反而悄悄重写文件而不是校验） `R-rust-ga9a064`
- [ ] 写跨平台项目的发布/验证计划时，必须把“CI 通过”和“release artifact 在真实 OS/locale/干净环境下的 smoke 记录”当作两个独立关卡；禁止把 CI 绿灯当作跨平台正确性的充分证据。（CI 全绿不等于跨平台实测：依赖 CI 覆盖平台差异，缺少真机 smoke 验证） `R-python-g6b1882`
- [ ] 写守卫/检查类工具（比较器、回归判定、准入校验）时，输入校验必须在函数入口完成，任何校验失败必须返回非零退出码并输出错误详情；禁止把无效输入当作可跳过分支并返回成功。（基准比较器把无效输入当作跳过条件，异常时静默返回成功） `R-univ-g9b6390`
- [ ] 写 git hook 或任何'修改文件后重新暂存'的脚本时，必须先用 `git diff --name-only` 检测并跳过部分暂存的文件；禁止对全仓库跑格式化工具或无条件 `git add`，修改型 hook 只能作用于显式传入的文件列表。（pre-commit 全仓库格式化并重新 git add，会把未暂存改动一并卷入提交） `R-univ-g112a0d`
- [ ] 写公共 API 的文档示例时，必须保证示例代码能被 doctest 编译（显式 import、正确签名、异步示例配 runtime），并在 CI 中运行 doc tests 和 clippy -D warnings；禁止只更新实现而不更新同 PR 内受影响的示例。（文档示例随 API 演化腐化：doc test 未纳入 CI 导致签名/返回类型悄悄失配） `R-rust-g2eaafc`
- [ ] 写 CI 工具链配置时必须钉死具体版本（或对新 lint 设置过渡白名单），禁止 stable/latest 工具链与 -D warnings 之类的警告即错误门禁直接组合。（钉死 CI 工具链版本，不要让上游 stable 升级单方面打破 warnings-as-errors 门禁） `R-rust-ga9a443`
- [ ] 写构建/文档配置时必须同时添加对应的 .gitignore 规则，禁止用 git add -A 提交任何可再生的构建产物（_build、dist、node_modules、venv、coverage 输出、二进制缓存）。（把构建产物提交进仓库：Sphinx _build 目录与二进制文件入库） `R-univ-g46c791`
- [ ] 写测试数量、文件数等统计性声明时必须用脚本从代码计数生成，禁止凭记忆手写具体数字。（AI 生成的测试统计数字与实际测试数不符：文档声明值靠手抄而非脚本生成） `R-rust-gf9947b`

## release, testing, ui
- [ ] 写断言阈值的测试时必须从被测输入动态计算阈值（先跑一次取基准再测 ±1/边界），禁止把依赖动态数据的魔法数字硬编码进测试。（测试用硬编码绝对宽度断言，被版本号等无关内容变化打崩） `R-rust-g5b27ec`
- [ ] 写"守卫/检查"时必须把检测点放在离根因最近的层（构建脚本、CI、pre-push），禁止在消费方代码里用运行时 throw 或提示语冒充守卫。引用构建产物文件名前必须先读构建配置确认该文件名确实被输出。（用运行时 throw 代替构建期守卫：示例页修复把 dist 产物缺陷推迟到浏览器里才暴露） `R-univ-ga4516a`

## release, ui
- [ ] 写对外发布的页面/README 时，禁止保留占位链接（href="#"、example/google.com、未赋值的插值变量），提交前必须逐一替换为真实 URL。引用静态资源（字体/图片/脚本）时，禁止以 / 开头的绝对路径，必须用相对路径或从构建配置注入的 base-href 拼接。（占位链接与绝对资源路径在发布前未被清理，导致官网 404 与字体加载失败） `R-univ-gc9bd15`
- [ ] 写'从源生成产物'的脚本时，必须在生成后做目录对账（产物集合 == 生成集合，多余即 fail），禁止允许清单外或手工维护的产物静默存在；当产物内容领先于其来源时，必须从产物自带的无损种子重铸，禁止从过时来源重新派生。（生成的资产必须全部由生成器重铸：漂移的手工资产会被刷新脚本悄悄回滚） `R-univ-g6cfdbd`
- [ ] 写静态资源引用时必须使用相对路径或构建工具提供的 base 前缀变量，禁止硬编码以 / 开头的根绝对路径，除非项目明确保证部署在域名根。（静态资源用绝对根路径 /assets/... 部署到子目录（GitHub Pages）时 404） `R-rust-gddf1b1`
- [ ] 写依赖外部浏览器库（CDN script）的前端代码时，必须让构建产物本身包含加载标签或加产物断言测试；禁止只在运行时动态注入后再用 sed/脚本往构建产物里手工补 HTML。（外部库依赖只在运行时代码中引用，构建产物/部署流程未同步加载，页面白屏） `R-univ-g01d5bb`
- [ ] 写 Linux 桌面打包配置时，必须让 StartupWMClass（或 desktop 文件名）与编译进二进制的 application id 一致，并加守卫测试校验；禁止在只改 APPLICATION_ID / app_id / bundle identifier 时不同步检查所有打包产物（deb/rpm/AppImage）中的标识字段。（Linux 桌面入口缺少 StartupWMClass，运行窗口无法关联回图标） `R-univ-g476588`
- [ ] 写系统包依赖时必须声明二进制实际链接的那个库，禁止用 | 备选把不兼容实现当作可互换；写 desktop 文件/窗口标识时必须让文件名与运行时 app id 完全一致，打包工具默认命名不可信时要核对桌面环境（Wayland/KWin/GNOME）的查找键。（deb 依赖用 | 备选导致 apt 装错库；desktop 文件名与 Wayland app id 不一致） `R-univ-g111e3e`
- [ ] 写依赖升级代码时必须同步检查并更新所有调用点以匹配新版 API，禁止在用 `get -u`/`latest` 拉最新版的同时保留旧 API 调用。写 GUI 程序的构建脚本时必须按框架官方文档声明全部系统级依赖并在干净环境验证，禁止假设构建机已预装。（GUI 依赖第三方库 API 变更后未同步更新调用点，且构建环境缺系统级依赖） `R-go-g73a04c`
- [ ] 写新 HTML 页面时必须在 head 中包含 description 等 SEO 基础 meta 标签；禁止只写 charset/viewport/title 就交付。（HTML 页面缺少 description 等基础 meta 标签） `R-univ-gcdb29f`
- [ ] 写新 HTML 页面时必须从包含全部必需 meta 标签的标准模板复制，禁止只写 charset/viewport/title 就交付；生成的每个页面必须能通过 required-meta 检查。（新页面默认缺 meta description/author 等元信息，纯模板复制导致） `R-univ-g81d7e6`

## security
- [ ] 写图遍历检测环时必须区分 path-scoped 的 on-path 集合（回溯时删除）与全局 memo，禁止把共享 visited-set 当环判据；对不可信输入做递归遍历必须迭代化或设深度上限并 fail-closed；写 allow/deny 决策表时未识别的枚举值必须默认到 deny/最严分支，禁止默认到最松一侧。（图遍历把跨分支共享的 seen-set 当环检测，菱形 DAG 被误判成环；递归遍历在深链上抛异常） `R-univ-g29c200`
- [ ] 在编写 `pattern-based` `lint/security rules` 时，必须考虑将匹配归类为用法还是禁止的结构上下文（`deny lists`、`negative assertions`、`test fixtures`），并在 `context resolution` 失败时 `fail closed`。禁止仅依赖文本邻近度的启发式方法来处理 `structured data`。（字符串匹配安全规则忽略声明性配置中的结构性上下文） `R-univ-ga5b2f4`
- [ ] 写安全降级逻辑（把危险发现从 critical/high 改为 info）时，必须先证明该 token 的所有使用点都不到达执行 sink（eval/exec/管道到 shell/变量展开/迭代），禁止仅凭变量名、前缀或局部语法推断'这是数据'；语义模糊时 fail-closed 保留原严重级别。（扫描器把 deny 名义下的变量/元组当守卫数据，未追踪后续执行 sink 导致降级漏报） `R-univ-g2853dd`
- [ ] 写路径解析/白名单等安全守卫时，任何解析失败分支必须拒绝输入（fail-closed），禁止用原始输入继续参与比对；同一解析函数被安全路径与非安全路径共用时，必须把解析做成可失败返回值由调用点各自定严格/宽容，禁止在底层单方面 fallback。做安全加固时逐一列举可达成的逃逸载体（如 `..` 与 symlink），禁止只堵一种就宣布边界闭合。（路径校验守卫在 canonicalize 失败时回退到原始输入，fail-closed 变 fail-open） `R-rust-g19168d`
- [ ] 写安全类教学/检测文档时必须把恶意特征串外置到非源码容器（如 .yar 文件）并使用占位符替代真实 payload 片段；禁止在同一文件内堆叠多个攻击指标原文。（安全教学文档内嵌恶意软件特征串触发杀软误报隔离） `R-univ-g1a23e3`
- [ ] 处理不可信输入时禁止把读取到的长度/计数字段直接传给 Vec::with_capacity 或类似分配调用；要么不预分配（extend 会自动扩容），要么先用解析校验出的合法上限封顶。（不可信输入直接作为 Vec::with_capacity 容量提示导致分配 abort） `R-rust-gd46642`
- [ ] 写 URL/域名等格式化字符串字面量时必须过校验或 trim 后再使用，禁止手写拼接后不做格式断言；向手维护的白名单/允许列表追加条目前必须先检查是否已存在，CI 中对这类列表做去重与格式校验。（URL 字面量首尾空格与手维护白名单重复项：手写字符串配置缺校验） `R-univ-g1b89f3`
- [ ] 写基于词汇的语法/语义判定时，修饰关系必须检查直接相邻并让短语边界（逗号、破折号）打断检查，禁止用固定距离窗口加 any() 近似语法关系；分类词表必须按语法角色严格划分，禁止把感叹词混入动词修饰语表。（否定词判定用'距离内任意匹配'而非'直接相邻'，且把标点邻居误当修饰关系） `R-rust-g504f95`
- [ ] 写多条独立证据/信号的判定时必须用 OR 合并（任一规则命中即成立），禁止用 match Some/None 把「数据是否存在」当成「规则是否启用」的替代开关。（检测规则从「互备」改成「替代」造成漏报：多条启发式证据应 OR 合并而非 fallback 取代） `R-rust-g3fb476`
- [ ] 写'布尔条件选择切片/集合'时必须用显式 if/else 绑定到具名变量；禁止用 then_some(...).unwrap_or(default) 这类 Option 组合子链来模拟条件分支。（用 then_some().unwrap_or() 组合条件切片导致可读性差且易引入逻辑歧义） `R-rust-gf0be38`
- [ ] 写任何放宽安全边界的代码（CSP bypass、devtools、任意导航放行、证书校验跳过）时必须用 cfg(debug_assertions)/等价构建门禁包裹，禁止写进无条件执行的主路径；放行判定禁止用宽松字符串前缀匹配兜底。（开发期便利性策略（devtools / CSP bypass）必须严格限定在调试构建内） `R-electron-gf81724`
- [ ] 写跨平台/受限平台（Android、iOS、沙箱环境）的进程/资源管理代码时，必须先枚举平台的权限分层并为每一层提供降级策略，且必须用"副作用是否达成"（如重查状态）验证成功；禁止把单条 shell 命令的退出码当作操作成功的证据。（目标平台 API 的权限差异未做降级链：单条 kill 命令当作万能原语） `R-rust-g84882a`
- [ ] 写调用外部命令/远程操作的函数时必须检查并传播每条命令的失败，禁止用 `let _ =` 或忽略 Result 后返回硬编码的成功文案；写'授权/配置'类函数时禁止混入降低安全等级的副作用（关校验器、放行敏感权限），必须拆成显式命名并告知用户的独立操作。（安全降级命令被悄悄塞进"授权"函数，且所有外部命令结果被 `let _ =` 吞掉后仍向用户报成功） `R-rust-g12b15c`
- [ ] 写前端页面引入第三方 JS/CSS 时必须 vendored 进仓库（或走带 SRI + 锁版本的可靠 CDN），禁止外链个人/自建域名等无 SLA 的 CDN 资源，尤其是可执行脚本。（第三方 CDN 脚本/样式引入了不受控供应链，应自托管 vendor 静态资源） `R-univ-g6accab`
- [ ] 写安全/策略判定代码时，所有资源上限提前退出路径必须 fail-closed（降级为保守筛选），禁止静默返回默认结果；测试必须在最宽松模式下验证规则本身生效，禁止只依赖附带拒绝。（递归解析器到达深度上限后静默放行，策略被深嵌套绕过） `R-univ-gf08454`
- [ ] 写日志、错误消息、debug 输出时，凡是引用用户可控数据（URL、笔记内容、请求体）必须用索引/ID/计数等定位符代替原文；禁止把用户内容字段 clone/format 进任何 log 或 error message，即使看起来是'失败诊断'。（Logging failure details leaks user content and secrets into logs） `R-rust-gdd0915`
- [ ] 维护黑名单/白名单数据时，凡添加某域名必须同时检查并收录其已知编号/前缀变体子域名，禁止只写裸主域名。（广告域名清单遗漏子域名枚举条目） `R-univ-g79e976`
- [ ] 写检测/告警规则时必须先在真实数据样本上统计误报率，并为已知的合法形态实现显式豁免 guard；禁止只凭合成攻击样本就发布有宽泛前提（位置、大小、存在性）的规则。（安全告警规则不设豁免与真实样本校准，176 条误报淹没真实威胁） `R-rust-g22c82a`
- [ ] 写降级路径时必须保持持久化决策状态不变或显式记录 provenance，禁止在依赖缺失/部分失败时把未验证结果写入基线、缓存或状态文件；凡用 `a != b` 等值比较推断『已处理/已审』的持久化格式，必须带标记字段区分新旧格式数据，并为旧数据设计一次性补偿迁移。（baseline written during degraded run poisons future diff decisions permanently） `R-rust-gd8ab10`
- [ ] 写任何序列化/命令拼接函数时，必须对进入输出的每一个字符串字段（键、值、列表元素）做白名单校验或用成熟转义函数；禁止把引号包裹当作防注入手段。（序列化时只校验键不校验值：引号包裹被误当作转义） `R-univ-g759f54`
- [ ] 写带安全前提（如来源校验、原子性检查）的操作时，必须识别哪些可选参数会破坏该前提，并在解析/入口层显式拒绝互斥组合，报错要说明如何修正；禁止允许安全敏感操作与改变其执行模式的选项自由组合，禁止在文档中把不安全组合写成推荐用法。（逐键输入密钥使 origin 校验与输入不再是同一原子步骤，密钥可能落入焦点被劫持后的其他元素） `R-univ-ged27bf`
- [ ] 写跨多行的多分支正则时必须用 `(?:`…`)` 把整个 alternation 包成一个非捕获组，禁止靠行末 `|` 的有无来维持结构；改 alternation 时禁止只增删 `|`，要先确认整体分组边界。（多行正则 alternation 未整体加括号，删/加一个 | 就改变全局匹配语义） `R-univ-gf8e014`
- [ ] 写涉及密钥、私钥、密码、凭据的代码时必须先有真实调用方，禁止实现'备用'的安全敏感模块或将其字段声明为 pub。删除死代码时遇到加密/凭据相关模块要当作安全清理记录，不能只当作普通 tidy-up。（死代码中遗留未使用的加密/凭据生成模块） `R-rust-ga0d461`
- [ ] 写 HTML/前端入口代码时，禁止未经明确需求就把第三方跟踪/分析脚本（GA、gtag、dataLayer 等）复制进模板；任何外部域名的 preconnect/dns-prefetch 必须与项目中实际存在的资源一一对应。（第三方跟踪脚本被当作'标准模板'复制进 HTML，无人质疑其必要性） `R-univ-g5b2495`
- [ ] 写模板时凡是把 JSON.stringify 的结果放进 HTML 的 <script>，必须先对 '<' 做转义（替换为 \u003c）；禁止假设'JSON 是合法文本所以内嵌是安全的'。（HTML 模板中内嵌 JSON 必须转义 `<`，防止字符串内的 `</script>` 提前闭合标签） `R-univ-g411484`
- [ ] 写调用外部/插件 API 的代码时，必须以该端点文档或实现确认 HTTP 方法和路径，禁止凭 REST 语义惯例推断动词；对不可控版本要设计显式降级路径并处理非 2xx 响应。（调用第三方 API 前未核实其实际支持的方法/端点语义） `R-univ-g9e85af`
- [ ] 写规则/过滤/DSL 转换代码时，凡是"例外/排除/取反"语义必须显式预处理或在输出端收敛作用域，禁止直接交给通用转换器隐式处理；转换语义变更时必须同时变更缓存标识符（identifier/hash），否则下游会继续用旧语义的缓存结果。（例外规则被转换成全局隐藏规则：负向例外必须收敛到其适用域，不能放大成 everywhere） `R-rust-gd1c845`
- [ ] 写安全加固代码时必须同时写守护测试，断言危险配置项（unsafe-inline、宽松 CORS 等）不再出现，禁止只做正向存在性检查。（CSP 加固后缺少守护测试，unsafe-inline 可被静默回退） `R-univ-g9144c2`
- [ ] 写守卫/校验条件时必须让每个布尔子项直接对应被防御的具体风险，禁止复用语义无关或仅'恰好相关'的邻近标志作为代理条件。（不要用无关的布尔标志代理真正的风险条件） `R-univ-g371b77`
- [ ] 写流式/多事件解析器时，对代表'最终结果'的字段必须先判空再赋值（first-writer-wins），禁止在任意事件的 handler 里无条件覆写其他事件已提取的值；不同语义的数据禁止共用同一个结果字段。（状态机回调覆盖已解析字段：后续事件不得无条件覆写早先提取的结果） `R-univ-g06e72c`
- [ ] 写含否定（NEGATE/complement/not）的匹配谓词时，必须把大小写（或任何输入变换）的多个变体在『命中判断』层合并（hit(a) || hit(b)）后再统一取反，禁止对『已取反的完整匹配结果』做布尔组合。（否定字符集在忽略大小写匹配下必须先逐项匹配再取反，不能对整个匹配结果做 OR） `R-python-g05d878`
- [ ] 写从自由文本提取 IP/数值/哈希等结构化值的代码时，必须让分词字符集覆盖该值所属命名空间的全部合法字符（如提取 IP 需含字母数字，因地址可出现在域名内），再对完整 token 做严格全量解析；禁止用只覆盖子集的字符集切分后依赖 parser 兜底——parser 无法识别"被截断的合法前缀"这类假阳性。（从自由文本提取 IP 时，切分字符集太窄导致 DNS 反转地址前缀被误认为 IP） `R-rust-gec7434`
- [ ] 写依赖外部工具/服务输出格式的匹配逻辑时，必须先在目标环境实际验证其输出格式，或兼容所有已知格式；禁止对未实测的输出格式做单一假设。（假设外部工具输出格式固定导致假阳性匹配失败） `R-univ-g7d5464`
- [ ] 写基于 ID 的关联/归属查询时，必须先考虑同一实体是否存在多种命名空间化的 ID 表示（如 scope:type:core），提取共享核心并展开成全部别名后再 IN 匹配；禁止把 email/name 等属性未做小写归一就混入 ID 或 owner 精确匹配集合。（同一实体的多种 ID 表示未归一，导致图查询按单一 ID 匹配漏掉归属关系） `R-univ-g734892`
- [ ] 写子串匹配（contains/裸 substring）检测自由文本字段时，必须先列出该字段里所有合法会包含相同子串的来源（自身路径、目录名、参数拼接），改用锚定正则匹配 token 边界；禁止把过宽匹配一次性收紧成单一正则而不拿全部已知真阳样本做回归验证。（子串 contains 匹配撞上合法路径 token：敏感串必须锚定到字段语义边界） `R-univ-gbf23e6`
- [ ] 写匹配规则/过滤条件时，必须先确认每个字段的真实数据形状（裸值 vs 路径 vs 带前缀），禁止把相似字段的成功写法机械复制；凡是'永不命中'型条件必须用真实样本做正向匹配验证，不能只验证 YAML/语法合法。（匹配 OriginalFileName 时误加路径反斜杠前缀导致规则永不命中） `R-univ-g245137`
- [ ] 写检测/过滤规则时，必须先确认每个匹配值物理上属于哪个字段（参数值用命令行字段，二进制身份用路径字段），禁止把命令行标志匹配到可执行文件路径字段上，也禁止在同一字段上写出逻辑互斥的条件（如同时 endswith '/sh' 和 '-c'）；规则必须用应匹配和应排除的样本各一验证行为，仅语法解析通过不等于规则正确。（检测规则把命令行参数匹配到错误的字段（Image 而非 CommandLine）） `R-univ-gdf6063`
- [ ] 写白名单过滤器时必须完整枚举每个合法值的整体字面量（含环境变量、路径变体），禁止用 startswith + endswith 等多个独立部分匹配条件拼出'前缀对后缀对就算合法'的组合——那会给中间任意路径留下绕过。新增过滤器前必须自问：构造一个前缀合法、后缀合法但中间任意的字符串，是否仍会被误过滤？（宽匹配选择器 + 独立的前缀/后缀过滤会在中间留出绕过缝隙） `R-univ-gab6785`
- [ ] 在编写白名单/排除条目（路径、域名、常量）时，必须针对已知的真实世界数值验证每个字面量，而不仅仅是进行语法有效性检查；禁止在没有断言合法输入被抑制的守卫测试的情况下，仅凭记忆复制字面值。（过滤器中已知的路径/白名单值拼写错误（Systems32）会静默地禁用整个白名单） `R-univ-gd908b1`
- [ ] 写检测/匹配规则时必须同时维护一组 must-match 真阳性用例，任何收窄查询的排除条件落地前先跑该用例集并量化覆盖损失；禁止只靠跑良性数据验证降误报、禁止把被故意弄哑或仅供关联的规则保留成可独立调度的高危 alert。（降误报靠收窄查询造成静默检测盲区，未同步声明/验证覆盖损失） `R-univ-g423d74`
- [ ] 调用第三方库时必须只用其公开 API/accessor，禁止解引用、赋值或 memset 库结构体的内部字段；必须假设库随时会把结构体改为 opaque。（直接访问 OpenSSL 不透明结构体字段，升级后构建失败） `R-cpp-gd9aab0`
- [ ] 写 eBPF/钩子代码时必须先核对挂载点的参数签名与 helper 的执行上下文语义，禁止把 bpf_get_current_pid_tgid()、bpf_get_current_comm() 等 current 类 helper 当作与挂载点无关的通用取值 API。（在 sched_switch tracepoint 中用 current-task 类 helper 读取进程上下文，拿到的是被换出的旧任务） `R-rust-g62d41f`
- [ ] 写跨语言/跨边界的 FFI、BPF CO-RE、序列化读取时必须显式标注内核/远端侧的真实类型，禁止让编译器从本地接收变量推断对端类型；诊断'两个数据源对同一事实给出矛盾结果'时必须先排除类型/编码错配，禁止在未验证的情况下归因为竞态并围绕它叠加检测逻辑。（CO-RE 探针读取未显式指定内核侧类型，类型错配被误诊为跨通道竞态） `R-rust-gad6056`
- [ ] 写安全修复补丁时必须由一个未参与推导、无继承上下文的独立验证方批准后才能提交，禁止让产生发现的同一 agent/上下文自证补丁有效。写补丁前必须枚举所有同型兄弟路径和仓库内合法调用方，凡补丁要求仓库外调用方改变的，禁止提交该部分，只能写成待 owner 决策的整改计划。（Self-approved fixes and single-agent analyze-and-patch pipelines） `R-univ-ga5cb36`
- [ ] 写要对外发布、分享或上报的报告/日志时，必须把脱敏作为显式参数或独立白名单序列化，禁止直接复用面向本地用户的展示函数；拼接人类可读文本时禁止无条件内嵌 id、路径等本地标识符。（对外分享的报告复用内部展示逻辑，泄漏本地标识符） `R-univ-g652f01`
- [ ] 升级含密码学/安全原语的依赖时，必须查新版文档按库推荐 API 重写用法，禁止用'能编译的手写替代'绕过 trait/签名变更。（依赖升级后 AEAD trait 变更导致 generate_nonce 误用与 nonce 生成方式降级） `R-rust-g00c42f`
- [ ] 写沙箱/容器挂载参数时必须显式把默认可写的基座（tmpfs 根、可写层）设为只读，禁止只对白名单条目加 ro 就声称 deny-by-default；顺序敏感的 CLI 参数要显式保证 remount 排在挂载之后。（沙箱 tmpfs 根默认可写：只加只读挂载点却漏了 remount-ro 根） `R-rust-g319817`
- [ ] 把 raw fd 传给外部进程参数时必须假设对方可能消费或关闭它，禁止对多个调用复用同一个打开文件的 fd；凡是被外部接口"消耗"的资源（fd、id、token）禁止用懒初始化单例模式共享。（复用同一个 File 的 raw fd 给会消费 fd 的外部命令，第二次调用 EBADF） `R-cpp-g564885`
- [ ] 写任何成对资源 API（start/stop、acquire/release、register/unregister）时，必须在同一个生命周期对象或回调对中同时写两端，并加注释互指；禁止只在启动路径调用而把释放留在'以后再补'。禁止把真实个人标识数据（MAC、名字、密钥）硬编码为常量或占位数据。（资源在 scene/view 退出路径未释放：启动/停止必须成对出现在同一生命周期钩子） `R-univ-g65f3f2`
- [ ] 写字节序/序列化函数（qToBigEndian、htons、memcpy 等）时，目标缓冲区的元素类型必须与函数期望的写入宽度一致，禁止用 reinterpret_cast 强行把 char/string 缓冲区伪装成更宽的类型（如 uint16_t*）来'让编译通过'。（qToBigEndian 等字节序写入函数的目标缓冲区类型不匹配导致静默错误编码） `R-cpp-g8240bf`
- [ ] 处理依赖 advisory 时，必须在 lockfile/依赖图层面验证目标 crate 真的消失，禁止只把直接依赖换成 re-export 或调整扫描范围（unmaintained = "workspace" 之类）就删 ignore 宣告完成；每个 vendor/patch/ignore 必须附带移除条件和上游 issue 链接。（为甩掉一个传递依赖的 advisory 而过早删掉 deny.toml ignore，结果只是把问题从工具视野里藏起来） `R-rust-g8a2770`
- [ ] 写 hook/拦截器输出时必须先分清"提醒"与"裁决"：提示信息只走上下文注入通道，禁止用 permissionDecision=ask 这类会被宿主当硬权限处理的值做软提醒；写之前必须查宿主对该字段的真实优先级语义。（hook 里用 permissionDecision=ask 做软提醒，被宿主提升为硬权限弹窗绕过 bypassPermissions） `R-univ-g4a70e8`
- [ ] 向缓冲区偏移指针（buf + offset / &buf[len]）写入外部输入时，必须显式传入 sizeof(buf) - offset 的剩余容量并使用带边界的拷贝函数；禁止把复合缓冲区的偏移指针当成独立数组直接交给只按源长度写入的 API。（将外部文件名直接写入固定大小缓冲区导致潜在缓冲区溢出） `R-cpp-g2ad64e`
- [ ] 写解析不可信二进制/网络数据的代码时，必须把缓冲区长度作为参数传给每一层解析函数，并在每次按文件内声明的 offset/size 解引用前与缓冲区长度比较，比较运算必须用无溢出的宽整型；禁止仅凭魔数或签名匹配就信任文件内的偏移/长度/数量字段。（解析不可信二进制格式时缺少以缓冲区长度为参数的边界校验） `R-cpp-g25f889`

## security, storage
- [ ] 写任何把用户文本持久化或喂给 LLM prompt 的代码时，必须在写入前经过统一的脱敏入口，禁止在新路径上绕过或复制粘贴私有正则；新增敏感数据模式时必须更新唯一权威定义，禁止在调用处内联散落的 pattern。（凭据脱敏必须覆盖所有持久化入口，且密钥模式要有单一权威来源） `R-univ-gefe8af`
- [ ] 写脱敏/打码逻辑时必须覆盖敏感值的所有序列化形态（裸值、双引号、单引号、JSON 转义），并为每种形态写测试；禁止只用内存中的原始值做精确匹配后即认为安全。（敏感值脱敏/打码逻辑只覆盖一种出现形态，漏掉引号包裹等变体） `R-univ-gb32115`
- [ ] 写路径/资源安全边界检查时，必须在候选方 resolve 失败（canonicalize/stat 报错）时直接拒绝，禁止把 fallback 拼写拿去参与比较；一个 normalize/lookup 函数的 fallback 若同时被安全判断复用，必须区分 root 与 candidate 两种角色。同时：修复越界拒绝时必须处理'被拒绝的持久状态卡死后续操作'的问题（重置到安全默认并报告），否则拒绝本身就是新的可用性 bug。（沙箱边界检查在 canonicalize 失败时按原始字符串比较，等于对无法解析的路径 fail-open） `R-rust-g17b933`
- [ ] 写脱敏/掩码逻辑时必须对每一个敏感字段（username、password、query 中的 token 等）逐一判断，禁止用单一字段的存在性推断整条数据是否含敏感信息；为'仅密码''仅用户名'等边界组合补测试用例。（URL 净化函数用 username 存在性做快捷判断，漏掉只有 password 的 URL） `R-univ-g688039`
- [ ] 写文件路径安全校验时必须先 path.resolve/fs.realpath 归一化，再用包含 path.sep 的边界比较验证真实路径在受信根目录之下；禁止用 indexOf/startsWith 对未归一化的 join 结果做前缀判断，更禁止让用户输入直接拼进文件名——应先做类型/格式白名单校验（如强制整数 id）。（路径穿越防护用 indexOf 前缀比对，绕过同级目录与编码变体） `R-univ-gd137f7`
- [ ] 写手写 SQL/QueryBuilder 涉及软删除（deleted_at/discard/deleted 列）的表时，必须显式排除已删除行，禁止依赖 ORM 全局 scope（join/原生查询不会自动应用）。（软删除过滤遗漏：手写权限/列表查询未排除 soft-deleted 记录） `R-univ-g2e09e1`
- [ ] 写二进制/结构化解析器时必须把每个定长块和链式指针当作可能截断或成环的不可信数据处理：遍历 chunks(N) 后禁止直接用固定偏移索引而不检查 c.len() == N；沿指针/索引跳转的 while 循环必须带步数上界（≤ 记录/扇区总数）并禁止 unwrap/panic（用 ok_or 返回错误）。对任何解析不可信输入的代码，默认输入是恶意的。（解析不可信输入时假定固定长度结构完整：短尾块固定偏移读取 panic、链式索引无上界导致 OOM） `R-rust-g08e4e0`
- [ ] 写含敏感数据（凭据、token、用户命令记录）的日志/缓存/临时文件时，必须显式设置 0600/0700 权限（umask 077 或 open 的 mode 参数），并对已存在的旧文件同样收紧，禁止依赖 umask 默认值。从 JSON 提取字段做安全判断时，禁止用 [^"]* 这类不处理 \ 转义的正则；要么用真正的 JSON 解析器，要么正则必须正确匹配转义序列并在注释中声明其局限性。（创建含敏感内容的日志/临时文件时使用默认权限，且用正则从 JSON 手工提取字段） `R-univ-g5ecdee`
- [ ] When opening files from user-writable or scanned directories, you must check metadata(...).is_file() (or use O_NOFOLLOW + fstat) before reading, and bound reads with take(max); never call fs::read_to_string on a path assembled from director…（详见 manifest.json）（Reading user-path files without verifying they are regular files lets FIFOs block reads） `R-rust-geb249f`
- [ ] 写数据库自校验/探测代码时，必须区分『预期的约束拒绝错误』和『环境故障错误』，只有前者可算通过，禁止用 `let _ =` 或宽泛的 `Err(_) => Ok` 把任何错误当成功或吞掉清理步骤的错误；验证约束强度时必须探测多个非法值而非单点。（Database self-check probes must fail closed and never swallow cleanup errors） `R-rust-gfe6a3f`
- [ ] 写错误分类逻辑时必须只依赖结构化错误码/类型字段，禁止对错误 message 做子串匹配来决定接受或拒绝；当判定不确定时必须 fail closed，禁止用模糊匹配放宽接受条件。（错误消息子串匹配不能替代结构化错误码判定） `R-rust-ge4654d`
- [ ] 写安全判定时必须基于真正决定下游行为的属性（响应 Content-Type、实际解析结果），禁止用文件名/扩展名等代理信号做黑名单枚举；写'危险项强制处理'逻辑时必须在资源构造处统一设置，禁止在响应生成后按路径修补。（按扩展名黑名单做安全判定被 MIME 类型完整表击穿） `R-rust-gf06f30`
- [ ] 写“外部输入映射到实体字段”的代码时，必须通过统一的 sanitize+唯一化入口，禁止在调用点直接给字段赋值。写文件名/URL 解析时必须集中到一个模块处理多来源优先级（header > URL > 默认值），禁止在各调用点复制手写 split/unwrap 逻辑。（客户端命名的外部输入未经 sanitize/去重直接写入记录） `R-rust-g902806`
- [ ] 写任何持久化状态文件时必须使用 temp+原子替换（含 sync/fsync）并保留旧版本备份，禁止用 fs::write/Write 直接原地覆写；加载解析失败时必须走备份/隔离恢复路径，禁止把损坏当作空数据或直接报错了事；路径/标识符比较必须收敛到一个规范化函数，禁止在调用点各自 to_lowercase/eq_ignore_ascii_case。（持久化状态文件用 fs::write 直接覆写且无备份，解析失败即全量丢失） `R-rust-g244f72`
- [ ] 写查询读取不可信来源（CI run、用户提交、外部输入）产生的数据表时，必须默认加上与同表既有查询一致的信任/来源过滤子句，禁止'只复制 WHERE 业务条件、省略安全过滤'；新增读路径前先 grep 同表其他查询对照权限过滤是否齐全。（信任过滤只在部分查询上加了：新增读路径遗漏 trust_level 过滤） `R-rust-g276c7b`
- [ ] 写任何包含用户敏感内容的临时/暂存文件时，必须在创建时显式设置 owner-only 权限（0600 文件 / 0700 目录），禁止依赖 umask 的默认创建；文件被外部进程或 rename 覆写后必须重新校验权限，且用 rename 替换目标文件时禁止假设目标保留原权限——替换后要显式收紧。（临时暂存文件用默认权限创建，机密内容在被接管前对其他用户可读） `R-rust-g82c061`
- [ ] 写安全消毒/黑名单过滤时必须先按消费方的解析语义（实体解码、空白剥离、大小写折叠）归一化输入再判断，禁止在原始字符串上用正则前缀匹配做安全决策；能用经过审计的成熟消毒库时禁止手写正则消毒器。（用正则黑名单做 HTML/XSS 消毒必然被浏览器解析器语义绕过） `R-univ-g12d3a4`
- [ ] 写检测/告警规则时必须先列出"合法用户和生态会产出哪些命中该规则的正常产物"并对每类做内容级严格豁免，禁止把"文件存在或内容形态匹配"直接当成恶意；豁免判定必须只豁免"无任何可执行语义"的内容，且豁免的文件每次仍要复查，内容演化立即恢复告警。（检测规则未覆盖真实世界产生的良性模式，导致误报淹没真信号） `R-rust-g21f660`
- [ ] 写白名单/放行规则时必须先枚举该意图的所有合法实现形态（空、注释、纯文本等），并对'仍要拒绝的恶意伪装'逐条写负样本测试；禁止用单一观察到的样本或插件名/路径硬编码来定义放行条件。（白名单判定器按单一样本建模，漏掉同一意图的其他合法形态） `R-rust-gf839ba`
- [ ] 写首次快照/基线/watermark 逻辑时，必须区分'扫描执行过'和'扫描观测到内容'，只有捕获到非空数据才能提交基线；禁止让对空集合的一次遍历关闭 'first-ever' 阶段。（空快照不能当作基线：'什么都没记录'的状态机事件被当成有效阶段转换） `R-rust-gb98a56`
- [ ] 写涉及 RLS/行级过滤的权限 provision 脚本时，必须显式授予 BYPASSRLS（或以表所有者身份运行）并用非空表正向断言可见性；禁止假设 pg_read_all_data 或任何内置特权角色自动绕过行级安全。（pg_read_all_data 被误认为绕过 RLS，审计角色读到 0 行） `R-univ-g222af7`
- [ ] 写依赖 /proc、进程句柄等易失外部状态的逻辑时，必须设计基于事件内证据（dev/inode 等身份校验）的 fallback 路径，并把它安排在数据完整之后的阶段执行；禁止把『禁用某子特性』的配置值（如 cache=0）同时实现为『禁用整个功能』的开关，也不得让早退（early-return）依赖可选缓存的存在与否。（TOCTOU 类系统观测：被观测对象退出后数据静默丢失，禁用缓存的配置却禁用了整个功能） `R-rust-gea4cf7`
- [ ] 写加密相关的参数接收代码时必须在边界校验 IV/nonce/salt 的长度与非空（fail-fast 抛异常），禁止把空值或定长校验推迟到加密库内部；写 nonce/IV 生成函数时必须每个分支都使用 CSPRNG 填充，禁止用零填充或常量充当 nonce。（加密构造函数接受空/零 IV 无校验，错误在底层库才爆出） `R-cpp-g404a69`
- [ ] 写增量游标/watermark 逻辑时必须用严格 >（或记录已处理的最大 UtcTicks）排除边界事件，且只在成功写出数据后推进游标；禁止用 PowerShell Out-File -Encoding utf8 写需要下游逐行解析的输出——Windows PowerShell 5.1 会加 BOM，必须显式 [System.Text.UTF8Encoding]::new($false)；禁止混用 DateTime/DateTimeOffset 或假设 ToString("o…（详见 manifest.json）（PowerShell 时间戳/编码双重缺陷：本地时区 ToString("o") 进 XML 过滤器导致边界事件丢失，Out-File -Append utf8 写入 BOM 且书签可能指向已写事件导致重复） `R-univ-g734c1b`
- [ ] 写面向排障的结构化日志时必须为每条记录附带人类可读的身份字段（名称/路径/key），禁止只打内部 ID；写跨进程（提权 helper、子进程）操作时必须在 spawn 前由父进程落盘诊断日志，禁止假设子进程日志会回流；日志中嵌入用户可控字符串前必须清洗换行、截断超长值，且禁止打印命令行参数等敏感字段。（日志诊断丢失条目身份：结构化日志只记内部 ID，遗漏人类可读标识与提升进程前的现场） `R-rust-g48d1da`
- [ ] 写"所有权/完整性证明"类标记文件时必须用 create_new（O_EXCL）排他创建，禁止 fs::write/File::create 这类会跟随符号链接并截断已有内容的写入；读取/校验标记文件前必须用 symlink_metadata 拒绝链接和目录。（标记文件（proof/tombstone）必须用 create_new 创建，禁止 write 覆盖或跟随已有链接） `R-rust-gb5aab1`
- [ ] 写 PostgreSQL SECURITY DEFINER 函数（尤其 trigger）时必须 SET search_path = pg_catalog, pg_temp，并且动态 SQL 访问控制/状态表必须用 %I 加 TG_TABLE_SCHEMA（或固定 schema）限定，禁止裸表名走 search_path 解析。安全检查（fence/guard/权限门槛）必须 fail-closed：查询目标不存在时报错拒绝，禁止静默放行。修 migration 时禁止用 do…（详见 manifest.json）（SECURITY DEFINER 触发器函数未绑定 TG_TABLE_SCHEMA，且 search_path 未锁定，导致围栏可被同名表/临时表遮蔽） `R-rust-g8bedbc`
- [ ] 写基于文本的关键词守卫/扫描器时，必须先屏蔽所有非执行词法上下文（字符串、注释、引号标识符）再做匹配，禁止对原始未归一化文本做 denylist 判断；为屏蔽逻辑同时写'应放行'与'应拒绝'两组回归测试。（基于正则/关键词扫描的 SQL 守卫未先剥离注释，导致注释里的关键词误伤合法语句） `R-rust-g077b52`
- [ ] 写路径授权/白名单/黑名单比较逻辑时，必须保证『生成比较键的路径变换』与『消费比较键的匹配方式』完全对称；凡调用 canonicalize/realpath/abs_path 等规范化函数，禁止把规范化结果当作唯一比较键，必须同时保留原始输入文本作为别名，并至少为一条已知符号链接路径（macOS /etc、/tmp）写守卫测试。（路径授权在 canonicalize 后丢失原始文本：macOS 符号链接（/etc→/private/etc）导致权限比对永远失败） `R-go-g0af353`
- [ ] 写'归档/退役/重命名关键凭证'的代码时，必须复用调用方已持有的材料或显式传入，禁止在受限执行环境（raw mode、非交互 CLI、后台任务）内隐式回读外部密钥库；且返回值禁止用 bool 表达'操作成功'之外还携带'备份是否真的可用'的语义，必须用枚举让 UI/文案能区分并如实告知用户。（销毁/退役外部密钥时回读密钥库，并用 bool 抹平'备份是否真的可用'的差异） `R-rust-g86fb2c`
- [ ] 写“先做外部副作用、后验证、再落盘”的多步流程时，必须为每个已产生的副作用准备失败补偿（删除/回滚），禁止验证失败时直接 return 丢弃中间产物。与外部子进程交互多个管道时，必须每个管道独立并发排水，禁止串行排空一个再排另一个。（外部副作用(写 keychain/子进程管道)必须在验证失败时回滚并并发排水） `R-rust-g09b8a0`
- [ ] 写带认证的请求时，必须在发请求的瞬间注入凭据并保持 URL 本身干净；禁止把 user:password 拼进 URL 字符串后让其传给持久化、日志或跨 origin 的请求。（给 URL 附加凭据后，带密码的完整 URL 一路传播并写入明文库库字段） `R-rust-gb71e3e`
- [ ] 写删除/覆写类批量操作时必须只作用于显式列出的且验证通过的目标，禁止把空列表、缺省值或'全部验证失败'兜底成补集（'删其余全部'）；输入不足以确定目标时必须跳过或报错，而不是选择最激进的默认动作。（空/无效删除列表被兜底扩展为'删除其余全部成员'） `R-univ-g7bb8b4`
- [ ] 写涉及用户可控长度/数量的整数算术时必须使用 checked_add/checked_mul（或溢出时返回 None/Saturating），禁止裸 +/*；在 match 中对未实现或'理论上不可达'的分支禁止写 unreachable!()/todo!()/panic!，必须返回语义化结果（None/Err/默认值）。（max_size 手写算术用裸 +/* 且枚举分支用 unreachable!/todo!，边界输入触发 panic） `R-rust-g688ed7`
- [ ] 写'下载后校验再执行'的脚本时，必须让校验通过的同一份字节直达解释器（sh -s / stdin / 内存 buffer），禁止校验后按文件路径二次打开执行；禁止在共享 /tmp 使用固定可预测路径，必须用 mktemp -d 或带 $$ 的私有目录并 umask 077；外层 timeout 必须覆盖校验与下载的耗时并留余量。（远程脚本经 /tmp 固定路径落地后再执行：哈希校验与执行解耦，存在 TOCTOU 与路径劫持面） `R-univ-g6c82ea`
- [ ] 写动态 SQL 拼接标识符（表名、schema 名、列名）时必须用 quote_ident 或等效标识符转义；禁止直接用 || 或 f-string 拼接裸标识符，即使测试库里全是合法小写名。（SQL 拼接标识符时未用 quote_ident，大小写/特殊字符 schema 与表名导致权限检查静默失败） `R-univ-gdf6e60`
- [ ] 写「解析外部文件并原地改写」的代码时，必须在写入前显式验证每一字节的索引都在已读长度内且格式符合预期，并为超限/格式坏的情况提供跳过路径；禁止用 assert 承担输入校验（release 下会被剥离），也禁止在需要字符串语义时 malloc(size) 而不留 NUL 终止空间。（在缓冲区上做原地写入/断言前未验证长度与格式，导致越界读写） `R-cpp-g08ed87`
- [ ] 写删除/移除类操作时必须把"目标不存在"（not-found/missing）视为成功（幂等删除），禁止把底层 API 的 NotFound 错误原样当失败抛出；错误码判断必须与真实错误码比对并单测覆盖。（删除操作把"目标已不存在"当错误上报，幂等删除未处理 not-found） `R-rust-g45de6f`
- [ ] 写路径包含性判断时必须先对两个路径做归一化（resolve/abs/clean）再比较，禁止对原始字符串做正则或 startswith 前缀匹配；安全相关路径比较禁止依赖默认大小写敏感语义。（路径包含检查用字符串前缀匹配，未解析 . / .. 相对段导致 containment 逃逸） `R-univ-g9543a5`
- [ ] 写针对日志/审计表查询的 SQL 时，必须先用真实数据样本验证每个字段的实际类型与路径，再引用嵌套子字段；禁止对 protopayload/request 等半结构化字段凭直觉使用点号下钻。（审计日志中 protobuf 结构化字段无法按子字段直接访问，需 JSON_VALUE 提取） `R-univ-g77b10f`
- [ ] 写路径前缀/白名单校验时必须对比较双方施加完全相同的规范化（包括大小写折叠，若平台路径不区分大小写），禁止只 normalize 一侧就用 indexOf/startsWith 做安全判断。（路径比较前只归一化了一侧，导致 Windows 上安全前缀检查失效） `R-univ-g71f238`
- [ ] 写反序列化/处理不可信输入的数值或时间运算时，必须使用 checked_* / saturating_* / wrapping_* 等可失败变体并把溢出映射为解析错误，禁止使用会 panic 的 `+`/`-`/`*` 运算符或 unwrap。（反序列化路径上用算术运算构造时间值，超出范围直接 panic） `R-rust-gcf55b5`
- [ ] 写反序列化/解析代码时，凡是把外部提供的长度或 size_hint 传给 with_capacity 等预分配 API，必须先经过封顶（cautious size_hint）处理；禁止对不可信的 usize 直接做 `- 1` 之类减法，必须用 saturating_sub。（用不可信的 size/len 直接调用 with_capacity，恶意输入触发容量溢出 panic（DoS）） `R-rust-g5ab059`
- [ ] 写任何作为唯一标识进入数据库键/唯一索引/WHERE 匹配的字符串时，必须先哈希（或列足够长且从不截断），禁止用 substr 截断来满足列长度。存原文另设一列，键列一律定长哈希。（用截断代替哈希做数据库键：截断后不同输入可能变成同一键） `R-univ-gdcfb75`
- [ ] 写检测/告警规则时必须枚举目标平台上所有合法产生同一事件的来源（发行版、包管理器、构建工具），禁止只按 PoC/exploit 样本路径建模 selection。（检测规则遗漏发行版合法路径导致误报） `R-univ-g6ca6e7`
- [ ] 写路径分量/名称校验时必须在字符白名单之外显式拒绝 `.`、`..` 及全点名称；禁止把 split 出来的分段默认当作非空，尾随分隔符必须按非法输入拒绝。所有非法输入必须在解析期产生带行号归因的警告，禁止推迟到文件系统/API 层才报错。（字符白名单校验漏掉保留路径分量 `.`/`..`，空分隔符尾缀未拒绝） `R-rust-g08e51b`
- [ ] 写『检查后修改文件』的逻辑时必须用原子原语（RENAME_NOREPLACE/RENAME_EXCL 或 compare-and-swap 预条件）提交，并在提交前一刻复检状态；禁止把 exists/stat 检查当作提交依据直接覆盖写。（check-then-act 文件写入存在 TOCTOU：授权/存在性检查与落盘提交之间必须原子化） `R-rust-gaff31e`
- [ ] 写主机密钥/证书验证时，必须在握手前把信任锚（known_hosts/pinned keys）支持的算法设为偏好，禁止让对端任选算法后再拿不同类型的密钥去比对新存储的锚。（SSH host key 校验前未按 known_hosts 已记录的密钥类型设置算法偏好，导致误报 host key changed） `R-rust-gfd9996`
- [ ] 写接收 unknown/any 运行时数据的代码（尤其代码生成器产出的 JS）时，必须先用 `typeof x === "string"` 等运行时守卫收窄类型，禁止依赖 TypeScript `as` 断言代替检查。生成条件表达式列表时，必须让每个元素自含完整条件、用纯操作符 join，禁止把条件模板片段塞进分隔符字符串。（生成 TypeScript 代码时用 `value as string` 强转代替 `typeof value === "string"` 守卫） `R-rust-g3066b9`
- [ ] 写集合/Map 的去重键时必须保留原始结构化类型（靠其 PartialEq 判等），禁止用 .to_string()/format! 把键降级为字符串再比较。（用字符串替代结构化键去重，丢失类型化等值语义） `R-rust-g6fa328`
- [ ] 写多租户代码时，租户隔离必须由存储/框架层内部注入，禁止把 tenant id 作为调用方可选参数手动传递；写包装/代理层时，options 必须用共享类型整体透传，禁止逐字段手工抄写（每抄一个字段就是一次静默丢失的机会）；为此绕路改用更宽作用域的 API（global store + 手动 scope）时视为设计缺陷信号，先补齐正确 API 而不是绕过。（绕过租户感知存储层、手动拼 scope 导致跨租户数据泄漏） `R-univ-g30b37b`
- [ ] 写内核/系统级匹配条件（路径、SID、标识符）时，必须使用目标子系统自身要求的规范格式（如用官方转换 API 生成），禁止直接传递用户态/业务层格式的字符串，即使 API 不报错。凡是'添加成功但可能永不匹配'的静默失效场景，必须配套一个端到端守卫测试验证匹配行为，不能只测添加结果。（WFP APP_ID 条件必须使用 NT 内核路径，DOS 路径会静默失效） `R-rust-gef81b6`
- [ ] 写 '写临时文件再 rename 覆盖已有文件' 的代码时，必须在 rename 前从目标文件 metadata 显式复制权限位（set_permissions）及 owner；禁止假设新 inode 会继承旧文件的 mode 或只迁移 uid/gid 就完事。（temp-file-then-rename 丢失原文件权限） `R-rust-g44061b`
- [ ] 向不受信任方控制的路径（对方磁盘、挂载点、远端目录）写文件时，必须逐级 lstat 校验同一设备并用 O_NOFOLLOW 打开、打开后复核句柄，禁止 `cat >`/WriteFile 之类直接按路径重定向写入；读取不可信方产生的输出流（远程命令 stdout、body、日志）时必须显式设最大字节数，禁止 `$(cmd)`、read-all 式无上限读取。（跨信任边界按路径写文件未防符号链接、无上限 slurp 对方输出：主机被 guest 任意覆盖并遭内存 DoS） `R-univ-gf7b85a`

## security, storage, testing
- [ ] 写脱敏/打码函数时必须按‘数据流全覆盖’验证（构造全字段填充的样本，脱敏后对整个序列化输出做原文包含断言），禁止逐字段手动枚举并假设没有遗漏；同一份数据有多个序列化视图（snapshot/config/日志）时，禁止在每个视图各写一条脱敏路径，必须收敛到单一出口。（脱敏函数只覆盖“已知字段”，快照新增字段即泄露原始敏感数据） `R-rust-gf0d3de`
- [ ] 写仅供测试使用的模块、实现或导出（测试替身、假实现、降低安全/一致性的 stub）时，必须用 #[cfg(test)]（Rust）或等价的 test-only 门控（Python 的测试目录、TypeScript 的 *.test.ts + dev-only 导出）隔离；禁止让'没人调用'替代显式隔离。（测试专用的不安全实现被编译进生产二进制，必须用 #[cfg(test)] 隔离） `R-rust-g77a09b`

## security, storage, ui
- [ ] 写"确认后覆盖文件"的逻辑时，必须用可校验的文件身份（inode/时间戳指纹或等价物）锚定被确认的那个文件，禁止用布尔标志表达覆盖授权。写将被沙箱打包（Flatpak/Snap/portal/App Sandbox）分发的文件导出时，禁止假设可以在用户选定路径旁新建目录或文件；必须把临时文件放在应用自身有授权的位置，最后一步用单步原子操作落到授权路径。（用布尔标志而非文件身份表达"可覆盖哪个文件"，且沙箱打包下把临时文件建在目标旁未获授权的目录） `R-rust-g566ebd`
- [ ] 写'改动归属/来源追踪'功能时，必须用强证据（工具自身输出的写入回执）做正向归属，禁止把时间窗口内的所有变化默认算作本会话产物；展示 diff 时必须先验证路径属于当前快照且读取范围限定在已授权的工作树根。（按时间窗口归属的会话改动把并发/外部修改误算进本会话，且缺少逐文件 diff 查看） `R-rust-gcb4c9c`

## security, testing
- [ ] 写修复代码时必须先判断'测试期望'与'实现'哪一边是正确语义，禁止通过把必填字段改成 Option/默认值或删除日志/审计字段来让测试变绿。凡是被清空的数据（审计、日志、事件负载）必须在修复说明中显式声明并给出理由。（为让测试通过而削弱 API 契约与审计数据：修复应该改实现而不是改语义） `R-rust-g74781e`
- [ ] 写任何示例、模板或 mock 服务时，凭据必须从环境变量读取并对缺失值显式抛错，token 必须用 CSPRNG 生成；禁止在代码中写出非空的字面量密码或固定 token 字符串。（示例代码与模板中的硬编码凭据/静态令牌） `R-univ-g77fb68`
- [ ] 写安全/风险检测器时，凡输入缺失、非有限或不可解析，必须 fail closed（视为命中/可疑），禁止把 Option::None 或 NaN 走 "未命中" 分支；写用于对抗性判定的聚合统计量时，禁止对整段用单一 mean 类指标，必须按子区域取最小值并用 median 而非 mean 做能量基准，且为每个绕过路径补对抗输入测试。（检测器在输入缺失/NaN 时 fail-open，指标可被攻击者用掩蔽噪声抬高而绕过） `R-rust-gcc71b6`
- [ ] 写基于统计量（均值/flatness/占比）的判定逻辑时，必须先确认判定粒度与证据粒度一致，混合区域内局部信号会被聚合平均稀释；禁止对可能含多种成分的区域只用单一汇总指标做通过/不通过判定。判定输入缺失或字段不可读时必须 fail closed。（对聚合区域用单一汇总指标判定，稀释了局部子带的结构证据） `R-rust-gddac14`
- [ ] 写对抗/校验类检测器时必须先列出威胁模型中攻击者可控的维度（顺序、位置、重复、编码），并保证匹配算法不丢弃这些维度；禁止把有序/结构化比较简化为无序集合成员检查来'宽容'处理。算法变更时必须把算法版本写入产物身份并同步更新。（安全检测器用集合覆盖替代位置/顺序信号，攻击者散布词汇即可绕过） `R-rust-gda1934`
- [ ] 写扫描器/linter 自检豁免时必须用显式结构化标记（START/END 注释对）在扫描阶段划定范围并保留行号，禁止用正则替换或改写源码内容来压制规则，也禁止只在某一条读取路径上做豁免。（用正则对自身源码做内容手术以绕过自扫描误报，导致删除大块无关代码） `R-univ-g4bcf4a`
- [ ] 写安全检测/告警规则的路径豁免时，必须按规则各自的威胁模型拆成最小粒度的谓词再组合，禁止为压误报给多条规则挂同一个宽泛的'非生产路径'守卫。修复误报后必须全局审计该守卫/新枚举值的每一个消费者（排序、计数、渲染），并对'修误报可能引入漏检'补真阳性回归用例；需要'任一匹配'语义时禁止用无 /g 的 .match()。（用粗粒度豁免谓词修误报，导致真实威胁被同一规则静默漏检） `R-univ-g6cd9b1`
- [ ] 写逐字节哈希比对或 golden-file 校验时，必须同时提交 .gitattributes 钉死 eol=lf 并豁免二进制文件；禁止依赖 core.autocrlf 或运行平台默认行尾。（依赖默认行尾策略导致逐字节哈希校验在 Windows 上失败） `R-univ-g08081a`
- [ ] 写 [patch.crates-io] 或 vendor 第三方库时必须逐条记录对上游的每处改动并保留上游原件以便 diff，同时为被改的对外行为补真实依赖的端到端测试；禁止只让 advisory 扫描器和单测变绿就宣称修复。（为除掉传递依赖而 vendor 并改写第三方库：必须验证协议语义并补真实端到端测试，不能只靠静态扫描变绿） `R-rust-g7ee97d`
- [ ] 写基于 token/正则的模式匹配器时，必须先用格式谓词（分隔符、扩展名等）筛出合法候选形态，再做语义正则；禁止把正则边界断言当作类型/形态校验。凡是过滤敏感命令的守卫，新增匹配逻辑时必须同时补误报（不含真实路径不应命中）和漏报（真实路径仍命中）两组用例。（模式匹配器把裸 token 当路径，误报触发守卫） `R-univ-g0a24d6`
- [ ] 写敏感词/禁止词检测守卫时必须枚举该实体的全部词形变体（全名、昵称、缩写、用户名），并对每个变体做'注入违规必须 FAIL'的负向测试；禁止只按曾出现过的字符串字面量建规则。（隐私/敏感词守卫的正则只匹配完整长形式，漏掉短形式变体） `R-univ-g2b9517`
- [ ] 在编写 JSON Schema 校验或引用解析时，必须将无法解析的 `$ref` 视为硬性错误（抛出/全局失败），绝不能作为子模式失败返回，因为 `not`/`if`/`oneOf`/`contains` 会将其反转为通过。禁止在测试套件中遗漏“$ref 指向缺失的 definition”的情况。（悬空 $ref（无法解析的引用）在包含 not/if/oneOf/contains 的校验逻辑中被静默判定为通过） `R-univ-g66639f`
- [ ] 写跨平台测试 runner 时必须列出主平台的完整测试单元清单并逐项标注启用/跳过及原因，禁止因依赖搭建麻烦而静默省略整个测试族；新增可选依赖路径时必须提供显式开关和缺失时的显式报错。（Windows CI 跳过了 TLS 单测：平台测试套件默认覆盖不完整） `R-univ-g4d7fc3`
- [ ] 写依赖运行环境属性（权限、token、OS 配置）的安全测试时，必须先用 API 探测该属性再决定断言分支，禁止无条件断言只有特定环境才成立的结果。（安全断言测试假设环境恒定：写死 token 过滤结果，未探测宿主实际权限） `R-rust-gd73cdc`
- [ ] 写日志/事件匹配的字面量值时必须从真实事件样本逐字复制，禁止凭常识或记忆推断日志源的输出格式。（检测规则中的字面量值格式必须与真实日志源产出格式逐字对齐） `R-univ-g5957e3`
- [ ] 写匹配/检测规则中的文件名、路径、关键字等字面量时，必须从权威来源或仓库内已有正确引用复制并交叉比对，禁止凭记忆拼写；新增匹配规则时必须附带一条真实正向样例事件作为守卫测试。（检测规则中的字符串字面量拼写错误导致规则静默失效） `R-univ-g81cf72`
- [ ] 写模式匹配规则里的字面量值（路径、正则、常量）时，必须从真实样例或文档复制粘贴，并为每条值配一个端到端命中断言；禁止只靠语法/schema 测试判定规则正确，禁止凭记忆手打系统路径或标识符。（检测规则中的路径/常量值拼写错误导致静默失效——语法校验通过但匹配永假） `R-univ-g2d3c87`
- [ ] 写声明式检测/查询规则（Sigma、YARA、SQL、alert 表达式）时，必须先确认 logsource/数据 schema 与 selection 字段一致，并对每个 condition 做布尔语义推演或用样例事件回放验证；禁止用复制 selection 加 OR 的方式覆盖变体，禁止在无样例数据佐证时使用 endswith 这类精确边界修饰词匹配路径。（Sigma 规则检测逻辑写错：组合条件过度约束/放宽、logsource 与 detection 字段语义不匹配） `R-univ-gc2d491`
- [ ] 写解析器/校验器时必须为『无法识别但可能合法』的输入单独建状态或错误码，禁止把它与『确认非法/超限』合并成同一条失败路径；为『某 token 可出现在多个语法位置』（如 shell 重定向、注释、括号）时必须为每个位置写独立的消费分支和对应测试。（手写有界解析器把合法语法当解析失败：未把『重定向可出现在可执行名之前』纳入文法） `R-univ-g8eaae4`
- [ ] 写测试 fixture 时，被测策略字段必须显式赋与测试意图一致的具体值；禁止用空数组/null 占位后依赖框架默认行为让断言通过。（测试夹具中的安全策略配置被空值占位，断言靠默认拒绝而非真实策略通过） `R-univ-g4d9f76`
- [ ] 对不可控的第三方/混淆 JS 做转换时，禁止展平或重排其函数结构；必须保留原始作用域边界（参数列表、调用形态、顶层初始化语句），只做点状过滤，并为每种目标脚本形态写回归 fixture。在嵌入式 JS 引擎里编译大脚本时，必须用栈增长守卫（如 stacker::maybe_grow）包裹求值调用。（解析混淆 JS 时展平 IIFE 包装函数，丢失闭包参数与顶层初始化） `R-rust-g41b6f9`

## security, ui
- [ ] 写跨进程/跨窗口消息（WM_USER、自定义消息、wparam/lparam）时必须传进程内安全的 token 或 ID，禁止把裸指针装箱成整数传递或用 from_raw 还原不可信整数。写手动资源管理（GDI/句柄/FFI）时必须保证所有早退和错误路径都有释放，禁止让 `?` 或提前 return 跳过 cleanup。（WM_USER 消息用裸堆指针当 wparam（任意 free / 类型混淆）+ 多处 GDI 资源泄漏） `R-cpp-g16054d`
- [ ] 写跨进程/窗口消息传递时必须传不可伪造的 token 或 ID，禁止把裸指针/堆地址放入 wparam/lparam 并在接收端 from_raw。写 Win32/GDI 等手动释放的 FFI 资源时必须包 RAII guard 或在所有 return 路径（含 `?` 错误路径）释放，禁止假设快路径收尾代码总会执行。（跨进程窗口消息传递裸指针 + FFI/GDI 资源泄漏） `R-cpp-g5adfae`
- [ ] 在跨线程/跨进程消息（wparam/lparam、自定义事件、IPC）中传递堆数据时，必须传递 token/slot id 并由接收端查表，禁止直接传递裸指针或使用 from_raw 还原不可信整数。凡是手动获取（Acquire/Create/Get）的 FFI 句柄（DC、font、imagelist、malloc），必须在每一条提前退出路径上释放，禁止使用 `?`/early-return 直接穿透未清理的作用域。（跨进程消息 wparam 携带裸指针 + `?`/提前 return 跳过资源释放） `R-cpp-gad458c`
- [ ] 写跨线程/跨进程消息传递携带堆数据时，必须传 ID/token 并由可信侧持有真值，禁止把裸指针或 Box::into_raw 的结果放进任何外部可伪造的字段（wparam/lparam/事件 payload）后用 from_raw/raw pointer cast 还原；对消息参数只做 null 检查不算验证。（禁止把原始堆指针当作窗口消息 wparam 传给 Box::from_raw：用 token 池替代） `R-rust-g9b766c`
- [ ] 写 FFI 调用时，凡是失败分支会绕过手动所有权资源（Box::into_raw 指针、pool/slab token）的，禁止用 `.ok()?` 或 `let _ =` 吞掉返回值，必须 match 并在错误分支先回收资源。写传给无长度参数 API 的 FFI 数据时，必须按数据内部自声明的长度字段校验缓冲区实际长度，禁止只检查非空。（FFI 失败路径泄漏手动所有权资源，且长度无关缓冲区直接交给无长度参数的 Win32 API） `R-rust-g6bf06b`
- [ ] 写 HTML 净化/白名单配置时，必须把它当作与编辑器/渲染端能力清单一一对应的契约，任何新增标签或属性必须同时出现在两端；禁止只在一端添加能力并假设另一端会透传。（白名单式 HTML 净化器会把未显式放行的合法属性静默剥掉，新增属性支持必须补净化配置） `R-univ-g09ef93`
- [ ] 启用 upgrade-insecure-requests 或强制 https 升级时，必须先核实所有被引用的外部资源支持 https，并禁止假设升级对调用方无副作用；写加载外部 URL 的代码时必须显式处理 http: 协议的降级路径。（CSP upgrade-insecure-requests 会使页面内 http 音频加载失败，需按协议降级处理） `R-univ-g2f57d5`
- [ ] 修复 XSS/注入时，必须先全局搜索同类的 sink（innerHTML、html 字符串拼接、v-html 等）修掉整个类别，禁止只修报告的那个具体入口或靠调用方选择性转义。（tooltip XSS 只修 lines 系列一个入口，未在富文本渲染层统一转义） `R-univ-gee1fe0`
- [ ] 写任何删除文件、批量清理、退出前改变持久状态的操作时，必须先经过统一的确认抽象（枚举所有"要问的事"），禁止把确认对话框硬编码为单一场景的布尔开关。写状态转换时必须先列出该字段隐含的所有关联状态（如"有计时器 ⇒ 放行"），转换函数内一次性恢复全部不变量，禁止只改触发字段。（破坏性/不可逆操作被写成静默立即执行，且状态转换遗漏隐含不变量） `R-rust-g5e4259`
- [ ] 写"限时/临时授权"时，撤销入口必须同时恢复授权前的默认状态，禁止只删除计时字段；写依赖进程存活的机制（倒计时、缓存、会话）时，必须在退出/关闭路径加守卫处理"前置条件提前失效"，禁止让进程退出静默改变安全语义。（结束限时授权时只清了计时刻度，没有撤销授权本身；关闭窗口会静默终结计时） `R-rust-g07b234`
- [ ] 写『移除限制/豁免』类代码时必须同时恢复其底层默认（拒绝）状态，禁止只删覆盖字段；写删除文件、批量清除、关闭进程等不可逆操作时必须先经确认对话框再执行，禁止一击直达。（结束限制型计时器/关闭应用时未恢复被限制的默认状态，且破坏性操作无确认） `R-rust-g41c6f9`
- [ ] 写'限时放行/临时权限'类状态时，必须把'取消或到期'与'恢复默认(拒绝)状态'绑定为同一个原子操作，禁止只清定时字段；任何会让该状态隐式失效的路径（窗口/进程关闭、会话结束）必须显式处理或先向用户确认。（清除计时器时未同时禁用应用，导致应用保持永久放行） `R-rust-g26061f`
- [ ] 写 preg_replace 处理正文/文档内容时，必须用 '?? $content'（或显式报错）处理 null 返回，禁止 '?? ""' 或忽略失败；对无界文本做否定预查时必须给量词加上限（如 {0,1000}），禁止裸 [^>]* ；给 HTML 标签注入属性前必须确认该属性在规范上对该标签有效。（正则改写 HTML 时失败/超限未降级，且给不支持的标签塞 loading="lazy" 导致回归） `R-univ-gebefd2`
- [ ] 写不可逆/破坏性操作的表单时，必须把确认步骤做成服务端渲染的 HTML（展开确认、警告文案或服务端校验的确认输入），禁止把唯一防线放在 onsubmit/onclick 等 inline JS 事件属性里。（onsubmit=return confirm() silently no-ops inside <details> and when blocked by CSP, so destructive buttons execute with） `R-univ-gcbb72e`
- [ ] 写前端/客户端读取系统状态（ARP、路由、进程等）时必须优先使用平台已有的 RPC/服务接口（如 ubus getHostHints），禁止直接 fs.read /proc、/sys 等内核伪文件并手工 split 解析；凡为前端读文件而在 ACL 白名单新增条目时，先停下确认是否存在等价的受控接口。（前端直接读 /proc 等内核伪文件，绕过 ACL 且格式脆弱，应改用 ubus RPC 接口） `R-univ-g850a43`
- [ ] 写把文档/内容渲染进 WebView（或任何非文件系统基址的加载器）的功能时，必须在渲染管线内解析相对资源引用并内联（data URL）或重写为绝对可访问 URL，禁止把相对 src 原样留给 WebView 去猜基址。（Markdown 预览依赖 WebView 本地文件访问渲染相对路径图片，改为主线渲染时内联 base64 data URL） `R-rust-g48f464`
- [ ] 写『把文件交给第三方解析器/外部程序』的代码时，必须在转发前自己做一次廉价的输入真实性校验（magic bytes/结构探测），校验失败走自己的回落分支；禁止只用扩展名或 MIME 声明作为唯一信任依据。（按扩展名就把文件交给外部解析器，内容不符时第三方程序在用户桌面弹模态框） `R-rust-gcfda0f`
- [ ] 写任何接收密钥/token/密码的输入控件时，必须默认打码并提供显式切换；禁止把'是否脱敏'写成调用点布尔字面量，必须集中到单一判定函数或字段元数据里。（凭据输入框默认明文渲染：新增密钥字段时忘记打码） `R-rust-g5492ec`
- [ ] 编写任何“条件警告”UI 时，必须将计算限制在相关状态/配置变更之后发生的事件内（持久化一个状态变更的时间戳）；禁止使用可能包含变更前数据的固定回顾窗口。（状态横幅统计窗口未锚定到状态变更时间，导致旧数据掩盖新状态） `R-univ-g049b9c`
- [ ] 写外部 CDN/静态资源 URL 时必须先实际请求验证返回 200，禁止凭包名和目录约定推测路径（npm 包结构 ≠ GitHub 仓库结构 ≠ 各 CDN 的镜像路径）。（CDN 迁移时凭记忆拼 npm 包路径，未验证 URL 真实可达） `R-univ-gb8c9ce`
- [ ] 写 Tauri（或任何白名单式权限框架）的前端 IPC 调用时，必须先在 capabilities 清单中登记对应 allow-* 权限，并为每个 promise 调用加 catch；禁止用裸 `void promise()` 吞掉拒绝。（Tauri 自定义窗口操作未声明 capability 权限，只在运行时静默失败） `R-rust-g6b6db9`
- [ ] 生成或修补含开合标签（span/anchor/括号等嵌套结构）的片段时，必须保证片段自身自平衡：先扫描运行余额的最小值来决定前缀补齐，禁止只按全局净值追加闭合标签。拼接嵌套标签时必须按打开的逆序关闭（后开先关），禁止把关闭语句写在对应结构闭合之后。（生成增量 HTML 时用净值 delta 补 span 导致标签错配） `R-rust-g6c7eb5`
- [ ] 写事件处理代码时必须在事件入口统一做模态/覆盖层短路，禁止依赖在各 handler 里手工逐个加 guard；新增一个 action handler 时必须先声明它属于哪个事件路由分支，确保拦截在分发层覆盖它。（模态对话框打开时事件处理器未统一短路，导致动作绕过对话框在背后执行） `R-rust-g8234a5`

## storage
- [ ] 写 load/find/get 这类读语义 API 时必须 fail closed：禁止对 miss 隐式 create/upsert；写重放/覆盖/重建逻辑时必须在写入任何数据前对目标做 emptiness 或 ownership 前置校验，禁止静默 clear() 复用旧容器。破坏兼容的异常类要用多继承（如兼作 FileNotFoundError）保住既有 except 路径。（load/create 混在同一入口 + replay 前不检查目标投影是否为空，导致幽灵 run 和脏投影） `R-univ-g8f767f`
- [ ] 写引用其他模型/表产出的列名时，必须从上游 schema、manifest 或源码验证列存在且语义正确，禁止凭'合理猜测'的命名模式（如 valid_from）手写。批量生成的模板改错时必须先修正模板源头，禁止逐文件补丁。（PIT hook 用业务时间戳而非记录有效时间列，静默产生错误快照键） `R-univ-g9b7c2b`
- [ ] 写之后还要被程序读取的持久状态文件（账本/manifest/计数器/配置）时，必须用『写同目录临时文件 → fsync → rename 原子替换』或仓库既有的原子写助手，禁止对目标文件本身 truncate/set_len(0)/直接覆写（包括 std::fs::write、fs.writeFileSync）；读端遇到解析失败必须可重置或降级，禁止把单次损坏固化成永久失败。（持久状态文件被 truncate+write 就地重写：崩溃窗口留下永久损坏的账本，故障粘滞到会话终结） `R-rust-g40a21f`
- [ ] 在实现 POSIX 系统调用包装器时，必须根据标准明确处理所有标志/模式变体（例如 UtimeNow, UtimeOmit），禁止假设字段是直接映射的（实现 utimensat/FUSE 文件系统时间戳语义时的字段映射与错误处理错误） `R-rust-g714ed4`
- [ ] 写多层覆盖/合并逻辑时，凡是'复用已有 ID/句柄'必须同步刷新所有指向它的索引，禁止只在返回值上做替换；凡是删除标记（tombstone/whiteout）必须在对象可见性的所有入口（lookup/getattr/readdir/属性操作）统一用同一个谓词过滤，禁止只在一个入口处理。（Overlayfs 白名单（whiteout）条目在 inode 复用与合并路径中被当作普通文件泄漏给用户） `R-rust-g428c8b`
- [ ] 写逐组件路径解析/分层查找时，必须用 Option（或 Result + 完整性标志）表达'未解析到全部组件'并跳过降级查找，禁止把 walk 中断时的中间 inode 当作有效父句柄继续使用；跨层的同路径 inode 必须各自独立跟踪，禁止假设一层句柄对另一层有效。（分层 lookup 失败时把中间态句柄当正确父节点使用） `R-rust-gc311bb`
- [ ] 写文件系统/IO 封装层时必须把调用方的 open flags、mode 等语义参数透传到底层，禁止为了简化而硬编码 O_RDWR、0666 等通用值；'请求写权限的打开操作'本身就要过权限检查，与是否真的写入无关。（封装层打开文件时硬编码 O_RDWR，丢弃调用方传入的 open flags） `R-rust-g638ca8`
- [ ] 写'在某层/缓存创建影子或派生实体'的代码时，必须同步更新该实体的所有元数据缓存（层归属、ino 映射等）；禁止让下游逻辑依赖可能陈旧的单字段分支而不做兜底合并。（覆盖层实体被创建后未提升到 delta 层，导致基于 layer 字段的分支判定静默跳过） `R-rust-g8823c3`
- [ ] 写合并/覆盖多层视图的读取路径时，必须让否决规则（whiteout/tombstone/filter）对所有数据源统一生效，禁止只对其中一个来源应用过滤或让任何路径绕过否决检查直接 copy-up/恢复。（Overlay/merged-view filters applied to only one layer let deleted entries resurrect） `R-rust-g397a6e`
- [ ] 写返回无限期缓存（TTL=MAX、永不过期的 ETag/版本号）的组件时，必须为每个删除/改名/移动操作配对实现主动失效通知；禁止只在读取路径设置缓存策略而不审查所有变更路径。（缓存 TTL=MAX 必须配合主动失效通知，删除/重命名后不能只改数据不改缓存） `R-rust-g5ad4f7`
- [ ] 写"实体去重/自引用/冲突校验"逻辑时，必须让所有相关判定（placement、存在性检查、self-check）使用同一个身份键，禁止对一部分用路径/位置判定、对另一部分用名字/内容判定。当实体可以在命名空间或分组间迁移时，优先用派生名字而非存储路径作为唯一身份键。（身份判定用路径而实体判定用名字：两个不一致的键导致替身被拒） `R-univ-g667e3c`
- [ ] 写基于逐行/逐 token 的解析器或切分器时，必须先维护块级状态机（如 fenced code、引号、嵌套块），禁止在未知上下文里直接套用单行正则规则。（Markdown chunker 在 fenced code block 内仍按标题切分，破坏代码块完整性） `R-univ-g4901a5`
- [ ] 凡是写入持久化存储（文件、数据库、索引）的路径都是数据契约，必须显式 as_posix()/to_slash() 归一化，禁止直接 str(Path) 后落盘；读取端在做任何前缀/遍历安全校验前必须先 normalize 历史数据，禁止假设存储里的分隔符与当前平台一致。（跨平台存储路径分隔符：序列化时用平台原生分隔符，读取时只认 POSIX 格式） `R-go-g373dba`
- [ ] 写跨层共享的枚举/状态值时必须先确定单一命名来源并让各层字面量逐一对应，禁止在 DDL 里凭直觉手写同义词；修改已提交的迁移文件时禁止改写历史迁移，必须追加新迁移。（SQL 枚举值与代码层状态命名不一致导致语义漂移） `R-univ-ga1d594`
- [ ] 写日志、审计记录等累积型文件时必须显式使用 append 模式（"a" / O_APPEND / .append(true)），禁止使用默认 truncate 的写模式（"w"、os.Create、std::fs::write）。只有当文件确实是单次完整输出的产物时才允许覆盖写。（日志/输出文件用写模式打开导致重复运行时覆盖历史数据） `R-univ-g2f641c`
- [ ] 写动态 SQL 生成器、为表/别名计算投影列或子查询列清单时，必须扫描整个查询（所有 JOIN 的 ON、WHERE、ORDER BY）收集对该别名的全部列引用，禁止只取当前子句自身的 key；数据库允许时优先 SELECT * 回退而不是手工列投影。（手写 SQL 子查询投影列时，必须收集跨 JOIN 引用的全部列，禁止只取本表 ON key） `R-univ-ge031cd`
- [ ] 写'为满足方言语法/平台约束而自动补默认子句或默认值'的代码时，必须先枚举前提失效的退化输入（如投影被聚合/分组改写、结果恒为一行）并显式跳过；禁止对默认值引用的列/字段做存在性假设。涉及多后端方言的 SQL 生成，必须为每个方言分支写生成结果断言测试。（自动补 ORDER BY 未考虑单聚合查询：为满足方言语法而生成的子句反而造出非法 SQL） `R-univ-ge86360`
- [ ] 写依赖外部库/服务的元数据 getter（dimension、version、count 等）时，必须对其返回值做有效性校验并提供显式配置兜底，禁止直接透传用于建表、分配等不可逆操作；测试 fake 必须复现生产实现的关键怪癖（如返回占位 0）。（不要信任外部依赖的元数据 getter，用显式配置兜底） `R-rust-g7c9f00`
- [ ] 写由多个文件组成的持久化产物（索引/缓存/导出集）时，必须在最后落盘的 manifest 中记录每个成员的内容校验和，加载时先比对指纹再使用；禁止只用计数、大小或 schema 版本当完整性检查，禁止把"单文件原子替换"当作"整组原子提交"的证据。（多文件复合产物只做单文件原子写，部分失败留下互相不一致的文件集仍能通过加载校验） `R-rust-g997fa6`
- [ ] 写快照/恢复（undo、revert、serialize roundtrip）时必须从单一 schema/字段派生清单或做全量拷贝，禁止手写两份字段列表靠人工保持对称；新增可变字段时必须同步更新恢复路径并加 roundtrip 守卫测试。（快照恢复只枚举部分字段：新增可变字段时 restore 不同步导致 revert 丢失状态） `R-univ-gc23419`
- [ ] 写派生命名/路由匹配的第二份实现时，必须找到并复用权威解析规则的精确语义（符号、前导零、数值上限），禁止用自造正则凭直觉近似；两端判定必须在边界值（最大值、超界值、带符号变体）上有对齐测试。（用宽松正则近似实现路由层的派生命名规则，导致保留策略对极端名字误判） `R-rust-g810bfd`
- [ ] 写任何把数据库时间戳格式化给用户看的代码时，必须先显式转换到用户时区再 format；禁止对存储层返回的原始 datetime 直接调用 format/toLocaleString。（审计日志时间戳未在存储/展示边界做时区转换，UTC 时间被当作本地时间显示） `R-univ-g3918b5`
- [ ] 解析外部输入（文件格式、/proc、协议、第三方 API）时必须用分隔符/结构本身驱动解析，禁止为微优化把'文档中的典型上限'硬编码成搜索窗口或缓冲区大小；若必须设上限，必须用 min(len, bound) 兜底并写边界测试覆盖上限值。（硬编码外部协议字段长度上限：comm 字段 16 字节假设在内核线程上失效） `R-rust-g98315e`
- [ ] 解析外部提供的带分隔符的记录（proc 文件、环境变量、协议报文）时，必须先用 split/split_once 切出第一个字段并容许分隔符缺失，禁止在原始串上做『遇到分隔符才截止』的单次扫描切片；凡标注『按规范应分隔』的输入都要补一条分隔符缺失的测试用例。（解析 /proc/<pid>/cmdline 时假定 NUL 分隔符必然存在） `R-rust-gf2d37e`
- [ ] 写无零符号编码（bijective base-26、Excel 列名、类似 1-based 编号）转换时，必须用 (n-1)%26 / (n-1)/26 的统一循环，禁止按普通进制手写循环再手工修补边界；写解析二进制打包位字段的代码时，必须先掩码出有效位并解出标志位，禁止把原始 word 直接传给下游或硬编码标志；实现前必须搜索同项目已有的同类转换并委托或做差分测试，禁止并行维护两份实现。（手写 bijective base-26（Excel 列名）转换丢最高位，且复制同库正确实现即可避免） `R-rust-gc2e34b`
- [ ] 写二进制/流式格式的 record-type 分发循环时，必须先找出所有边界/容器类 record（BOF、EOF、chunk header 等）并跟踪嵌套深度，禁止假设流内只包含当前层级的记录。测试构造必须包含会真正触发嵌套的输入（如跨表引用的嵌入对象），只用同表场景的 fixture 无法暴露此类 bug。（二进制记录流解析器未处理嵌套子流，导致嵌入对象记录被当作宿主数据） `R-rust-g6573e6`
- [ ] 写二进制文件格式解析时，必须先查规范中名称/路径的比较语义（大小写、Unicode 归一化），并在单一查找函数中统一实现；禁止在调用处通过枚举大小写变体或多重 or_else 来猜测匹配。（文件格式内部路径/name 查找需按规范做大小写不敏感比较，不能用枚举变体硬凑） `R-rust-g44e0da`
- [ ] 写"从区间端点扣除计数以得到子区间"的代码时，必须用 checked/saturating 算术并显式验证 start <= end，把空结果建模为 None/空集而不是继续构造范围；禁止对可能为 0 的长度字段做裸 `-=` 或假设偏移后的区间必然非空。（范围偏移计算用裸加减导致下溢/反转，未处理空结果集） `R-rust-g1b15a3`
- [ ] 写'按格式解释原始值'的转换时，必须让所有数值编码路径（float/int/定点缩放）都通过同一个格式检查入口，禁止只在某一个编码分支做检查；同一转换存在多个数值类型重载时，必须让次要类型委托主类型，禁止复制逻辑。（类型分支漏掉整数路径：日期转换只处理 float，忽略 int RK 编码） `R-rust-g80fd2d`
- [ ] 实现二进制格式/协议解析时必须覆盖同一实体的所有已定义变体记录（含 compact/short 变体），禁止只实现常用的主形态并把其余变体静默丢弃。遇到省略字段的变体，必须按规范推导缺失字段并归一化到统一布局后再分发，同时为每种变体写包含真实样本文件的测试。（XLSB short cell records (BrtShort*) silently dropped because reader only implements long record layout） `R-rust-g1bf6a6`
- [ ] 写硬删除（purge/truncate）代码时必须通过 schema 外键（ondelete=CASCADE 或显式级联清单）覆盖所有引用表，禁止只手工枚举'记得住的'关联模型；新增外键引用某主表时必须同步更新其删除路径。（级联删除只删主对象，遗漏关联表导致外键 IntegrityError） `R-univ-g4e16e6`
- [ ] 生成实体 ID 时，禁止从容器长度/索引派生并假设集合 append-only；必须检查候选 id 不与现有元素冲突，或改用全局唯一（UUID/单调计数器）方案。凡是按 id 寻址会触发写/删操作的，id 冲突即静默数据破坏，必须优先杜绝。（ID 生成算法假设集合只增不减，删除后派生 ID 撞上已存条目） `R-rust-ga3aeee`
- [ ] 写按行切分/编号的代码时，必须通过统一的 split_lines helper 处理，禁止直接对文本做 text.split("\n") 后按元素数当行数使用；当写入索引的行号语义发生变化时，必须 bump 索引版本号并评估全量重建成本。（Split-on-newline off-by-one: a trailing newline must not create a phantom line） `R-univ-gdda6ec`
- [ ] 写会被传给 FFI/C ABI 的字符串常量时，必须用带 \0 的字面量、c"..." 字面量或 CString 类型统一封装，禁止在同一函数的多个分支里各自手写裸字面量副本。（FFI 边界上 C 字符串字面量缺少 NUL 终止符） `R-rust-gb782df`
- [ ] 写同步/审计类元数据表的 schema 时，归属字段（author/node/site id）必须 NOT NULL 并给出生成期默认值，禁止允许 NULL 来表示'稍后补'；对应测试断言必须用运行时查询动态获取节点 id，禁止硬编码或断言 None。（时钟表 site_id 列允许 NULL 导致同步元数据丢失） `R-python-g361181`
- [ ] 写数据库迁移时必须考虑项目支持的所有数据库方言，禁止对已存在的表使用依赖 ALTER ADD CONSTRAINT 语法的外键操作（SQLite 不支持）；重复运行的迁移操作必须做存在性检查，down() 必须精确撤销 up() 的所有变更。（Migration 使用 SQLite 不支持的特性：对外键/索引操作未做数据库方言防护） `R-univ-g020136`
- [ ] 写任何可能超过分钟级的长时操作（游标、流、分页拉取、RPC）时，必须显式设置或透传超时配置并带安全默认值，禁止静默依赖框架默认超时或无条件禁用超时。（长任务依赖驱动隐式超时，失败症状与根因脱节） `R-univ-g004522`
- [ ] 写长时间运行的数据库游标/流式读取时，必须显式设置游标超时（或确认并记录默认值），禁止用 noCursorTimeout/无限超时来"修"超时异常——那只是把中断问题换成服务端资源泄漏。（长时游标查询必须处理服务端游标超时，且禁止用 noCursorTimeout 掩盖问题） `R-univ-g3761a6`
- [ ] 写 #[cfg] 平台分支时，必须让每个分支都实现完整等效语义，或显式标记未实现（todo!/warn!）；禁止在非主平台留空函数体来'让编译通过'。平台相关的路径/资源获取必须收敛为单一平台无关函数，禁止在调用点散落裸的平台路径调用。（平台特化代码写一半：Linux 分支空实现导致功能静默失效） `R-rust-g42d539`
- [ ] 写状态建模时，必须先列出所有正交维度并各给独立字段，禁止用单一互斥枚举/桶同时表达多个维度；写删除/批量操作时必须覆盖所有状态组合（尤其'异常态/归档态 × 分组态'的交叉项），禁止只匹配主路径。（会话状态被单一互斥维度建模，归档态覆盖分组态导致删除路径失效） `R-univ-g035be0`
- [ ] 写持久化状态变更时必须'先写盘成功、后更新内存引用'，用不可变替换（新建对象）而非原地 push/赋值；禁止对 get() 返回的共享对象直接做 mutation 后再调用 persist。（先改内存再 persist：持久化失败时内存态已被污染） `R-univ-ge2f616`
- [ ] 写批量导入/数据迁移的行级转换时，必须让函数返回 Result<Option<T>, E>，单行校验失败降级为 Ok(None)/continue 跳过并继续处理其余行，禁止用 ? / ok_or_else 把行级 Option 升级为整批致命 Err；禁止用当前版本的业务限制（大小/长度上限等）追溯拒绝历史数据。（旧版数据导入把单行转换失败升级为整批致命错误：一条超限旧记录让整个迁移报错中止） `R-rust-g56875b`
- [ ] 写快速路径的准入门禁时，必须按约束实际作用的粒度（每个 token/元素/字段）逐项判定，禁止用整串长度、总数等聚合值代替逐项检查；当任一元素会让快速路径整条失效（如 AND 语义归零）时，必须把整条输入降级到兜底路径。（FTS/LIKE 路由门禁按整串长度判定，短分词经 AND 语义把整条 FTS 查询拖成 0 结果） `R-rust-g750dd0`
- [ ] 写文件去重/重命名逻辑时必须先用 path.extname 分离扩展名并把唯一 id 插在扩展名之前，禁止对整个路径字符串直接追加后缀；同时禁止任何在 existsSync 检查后不重新校验就覆盖已有文件的写法。（去重后缀追加在扩展名之后，破坏文件类型识别） `R-univ-g5d273c`
- [ ] 写'遍历外部输入并逐条插入有关联唯一约束的表'的代码时，必须先按唯一键去重（或显式处理冲突），禁止假设解析层产出已无重复。解析层去重和持久层去重至少要有一层，且要知道是哪一层负责。（外部数据入库前未去重：重复输入项撞唯一索引导致整个导入失败） `R-rust-g12293c`
- [ ] 表示内存地址或重定位偏移时必须使用无符号整数类型（usize/u64），禁止用指针类型或有符号类型承载地址语义；当发现自己需要写 assert 来'验证'地址能放进某个类型时，应当怀疑是类型建模错了，而不是加断言。（指针类型表示地址导致 32 位/非 x86-64 平台断言崩溃） `R-cpp-g246391`
- [ ] 写 check-then-act（check-then-rename / exists 后 write）到共享路径时，必须用锁或 no-replace 原子操作把『检查→动作』包成一个临界区；禁止假设『只有外部程序会竞争』而忽略同应用其他窗口/任务/实例对同一目的地的并发写入。（应用内并发导出绕过了跨进程身份检查：check-then-rename 之间的窗口对自身进程不设防） `R-rust-g898b8e`
- [ ] 写『外部引擎/子进程产出文件并替换旧文件』的代码时，必须在实际解析验证产物语义完整后才允许覆盖，禁止只用存在性、退出码或魔数头部当完整性证明；解析器带自动恢复（xref rebuild、容错模式）时必须显式拒绝恢复式加载的结果。（魔数/头部检查被当成输出完整性验证，截断的 PDF 差点覆盖好文件） `R-rust-gb4ad3f`
- [ ] 写任何'创建/打开文件'的代码时，必须先用框架 API（Path.GetDirectoryName / mkdir -p 等价物）确保父目录存在；禁止假设目录已存在，也禁止用字符串切割手工推导目录路径。（写日志文件前未确保日志目录存在） `R-univ-g74f8be`
- [ ] 写'重试/恢复/复活实体'的路径时，必须重估所有派生（缓存）状态字段，禁止只重置主状态字段就提交；给实体加列时，必须同步给所有镜像表（归档、快照、副本）加列并在复制与回读两端使用它。（镜像表缺列导致归档恢复丢字段；手动复活任务未重估派生的 dependency_status） `R-rust-g543030`
- [ ] 写涉及 libc/FFI 结构体字段的算术时，必须先用 u64::from()/as u64 显式拓宽到固定宽度再运算，禁止直接使用字段原始类型参与乘法或加法；引用平台专属常量/字段时必须检查目标平台是否定义，禁止只在自己开发机上验证。（libc 结构体字段宽度按目标平台变化，未提升到 u64 就做乘法导致溢出） `R-rust-g08a8d1`
- [ ] 写基于分隔符（null/逗号/换行）的解析循环时，必须把'空条目/连续分隔符/空输入'当作显式终止或跳过分支处理，禁止假设每个分隔符之间必有有效数据。（解析 null 分隔的字符串块时缺少对空串/双 null 终止的判断） `R-rust-g81d76f`
- [ ] 写'查不到就返回默认值'的查找函数时，必须区分'真缺失'和'查询失败'：只有行确实不存在才允许用默认值，禁止用 unwrap_or/default 分支吞掉 Err。任何能把存储损坏伪装成正常空状态的 catch-all 都必须改为向上传播错误。（数据库查找错误被吞掉并返回默认值，把存储损坏伪装成合法空结果） `R-rust-g84ffcc`
- [ ] 写文件/流解析器时，字段缺失必须区分「可降级补默认值」和「确属无效行」两类，禁止用统一的 `length < N → skip` 静默丢弃；任何丢弃路径必须带日志或计数，并配一条含『缺字段行』的解析测试。（解析器遇到不符合预期字段数的行时静默丢弃词条） `R-univ-g6d52ee`
- [ ] 写需要与既有实现二进制兼容的序列化/压缩代码时，必须先取一份上游工具的真实产物作为 golden file 做逐字节对比测试，并把上游的缓冲、flush、close 等实现细节当作契约复刻；禁止以"协议等价/能被正确解码"为由用简化的标准库调用替代上游链路。（压缩/序列化产物需与既有实现逐字节兼容时，不能用"等价"的简化压缩调用替代原实现的完整链路） `R-cpp-g42d09d`
- [ ] 写 undo/rollback/inverse 逻辑时，必须记录原始源文本片段（raw span + 位置）用于恢复，禁止只记录语义值再用正向写入路径重建。涉及 parse→modify→serialize 的编辑器，凡声称"字节级还原"，必须有 round-trip 守卫测试（编辑→撤销→断言与原文完全相等）。（Undo inverse reconstructs value from parsed data instead of preserving raw source text） `R-rust-gd5e3f1`
- [ ] 写 undo/rollback/replay 这类回放历史的逻辑时，必须在执行每条 inverse 前校验原操作的前提仍然成立（still-holds guard），不成立就拒绝；禁止假设记录时的状态到回放时未变。（Undo/drop 会盲目回放 inverse，覆盖后续外部编辑） `R-rust-g682a26`
- [ ] 写 ORM row struct 时，凡是数据库 JSON 列必须用框架提供的 json 映射属性（如 #[sqlx(json)]）直接声明为业务类型，禁止手工套 Json<T>/serde_json::Value newtype 再在使用点用 .0 解包；可空列必须表达为 Option<T>，禁止把 NULL 语义埋进嵌套 wrapper。（sqlx Json<T> newtype 与 NULL 列语义混淆：nullable JSON 列被错误解包/类型不匹配） `R-rust-g4a1e84`
- [ ] 写含 $n 占位符的手写 SQL 时，必须逐列核对列名与参数序号的语义一一对应，禁止在改列顺序或增删参数时只改 VALUES 一侧；提交前必须有回读断言测试覆盖每个绑定参数。（SQL 多参数 INSERT 列顺序与 $n 占位符错位，同名列被静默写错） `R-rust-gd41d46`
- [ ] 写批量破坏性/改写型操作（删除、重命名、合并）时，必须实现为一次遍历、以完整目标集合为谓词的集合级原语，单目标只是它的退化调用；禁止在调用方循环调用单目标版本再 merge 结果，也禁止在新代码里同时维护单目标和批目标两份逻辑。（逐个执行单目标删除再合并结果，丢掉了跨目标的链接清理） `R-rust-g5a0ddf`
- [ ] 写 search/index 的 tokenizer 时，必须把 Document 索引侧和 Query 查询侧视为两个独立的 token 空间，索引 token 集合必须是查询 token 集合的超集；禁止两端共用同一个无差别分词函数，禁止只按拉丁语词边界设计分词（CJK/泰语等无空格语言必须保证最小语义单元可独立命中）。（CJK tokenization must differ between index and query: bigram-only indexing makes single-character queries silently match） `R-rust-g419769`
- [ ] bat 拍平/合并目录一律 `robocopy /E /MOVE`（或 `xcopy /E`），**禁止 `move *.*`**——它对子目录静默跳过（move 通配拍平目录丢子目录致资源路径错乱 move Glob Flatten Drops Subdirs） `R-univ-g422631`
- [ ] 写'从输入派生输出的转换函数'时，必须让输出的元数据（维度、精度、编码）由输入数据决定，禁止在出口处硬编码维度标志或维度降级；当派生值无法诚实地从输入还原时，必须报错并给出显式降级 API（如 Force2D），禁止静默返回低维结果。分类判断要从数据出发（坐标是否为输入顶点），禁止维护手工的'哪些函数保留 X'清单。（维度降维时静默丢失 Z：派生几何的输出维度必须由数据决定，而不是由函数名清单或硬编码 has_zm:false 决定） `R-rust-gc2c952`
- [ ] 写依赖可选标识符字段的匹配/副作用逻辑时，必须显式处理"字段缺失"分支（回填或告警），禁止让它静默返回空集或跳过副作用。（实体标识符可为空时，状态匹配与副作用都会静默失效） `R-rust-g206196`
- [ ] 写近似/模拟另一个系统匹配语义的代码时，必须把该系统的词元规则（边界、前缀、大小写）显式建模并写成独立可测函数，禁止用 contains/starts_with 等宽松子串操作代替；写歧义消解或去重时必须按真实唯一标识（完整哈希/id）判断，禁止只按展示维度去重后静默择一。（手写近似匹配用子串 contains 而非词元边界，与真实引擎（FTS/全文检索）语义不一致） `R-rust-gb85035`
- [ ] 写 event-sourcing 事件 schema 时必须做向后兼容的 additive 变更（新字段可选/带默认值/加版本与 upcaster），禁止直接改名、删字段或改字段类型；改事件结构必须附带'旧事件 fixture 回放'守卫测试。（修改事件/证据 schema 时未做向后兼容，破坏已持久化的历史事件） `R-univ-gb5e713`
- [ ] 写数据库迁移/建表代码时必须为每个 index 和 unique 约束显式指定短索引名（含未限定表名前缀），禁止依赖框架隐式命名或直接使用带 schema 前缀的表名生成标识符；同时记住 MySQL 标识符上限是 64 字符。（隐式生成的数据库索引名可能超出 MySQL 64 字符标识符上限） `R-rust-g4f2b6e`
- [ ] 写 serde Serialize 结构体时必须把字段声明顺序当作输出契约，禁止在重构中随意移动字段；凡是字段移动的 commit 必须附带序列化快照/顺序守卫测试。（serde 结构体序列化顺序跟随字段声明顺序，重排字段会静默改变输出格式） `R-rust-ge5b68d`
- [ ] 写 parse/serialize 往返逻辑时，匹配必须在与写入同一层级的文本表示上进行；禁止在解码/归一化后的文本上做会重新引入被转义内容的模式匹配；每个双向转换必须有 export→import→export 幂等的守卫测试。（序列化/反序列化匹配的文本表示与往返契约不一致，导致导出的转义文本被重新解析为不同节点） `R-univ-g19a022`
- [ ] 在将指标或序列化值写入窄类型（i64/f64 gauge、计数器、protobuf 字段）时，必须使用带有饱和或错误处理的 `try_from`/显式缩放，禁止使用 `as` 类型转换，且禁止为了通过 clippy 而添加 `#[expect(cast_possible_truncation)]`——该 lint 的存在正是为了标记这个 bug。（将 10^18 缩放的 u128 强制转换为 i64 指标导致溢出为负数） `R-rust-g729e0b`
- [ ] 写检索/召回逻辑时必须先应用业务过滤条件再做 top-K 截断，禁止在 LIMIT 之后过滤；凡是把生成内容(引用、来源 ID)落库，必须先校验它们存在于本次输入数据中，禁止直接信任 LLM/外部生成的输出。（检索先截断后过滤导致事实召回错序，引用与来源未验证批次一致性） `R-univ-g7f240a`
- [ ] 写涉及键值存储的代码时，必须先查清引擎的 key/size 硬性限制并在 API 边界校验或降级；禁止把用户可控输入未经处理直接用作存储 key。（存储引擎限制键长上限，调用方未在边界处校验导致运行时错误） `R-univ-g74c7c0`
- [ ] 给模型/实体新增字段时必须在同一个变更里新增迁移（或更新 init 迁移），禁止只改模型层就提交；验证迁移改动必须从空库跑全部 up 迁移，禁止只依赖已有数据库或单元测试。（软删除字段加入模型后未同步到迁移脚本，schema 与模型漂移） `R-univ-g39f9c1`
- [ ] 写查询 DSL / 表达式拼接时必须用一个统一的子句构造函数 + join 来生成，禁止手写 format! 字符串逐段 push_str；生成 SQL、搜索语法、正则等结构化字符串时禁止假设前后文有分隔符。（手拼查询 DSL 字符串时子句之间缺分隔符且引号风格不一致，导致搜索语法静默失效） `R-rust-g73c5bc`
- [ ] 写读取可空列的查询时，必须在 SQL 层加 `IS NOT NULL` 过滤或用 `Option<T>` 接收；禁止对 schema 允许 NULL 的列直接解为非空类型。（查询忽略可空列导致 NULL 行破坏非空假设） `R-rust-g95b404`
- [ ] 写对同一张表做遍历/匹配/查重的每个查询时，必须在每个入口都应用同一行的过滤条件（如排除哨兵/特殊记录），禁止假设'所有行都有合法业务字段'；为这类不变量加 guard 测试。（遍历/查重集合时遗漏特殊哨兵行（无地址的本地账户），导致邮箱匹配查到错误账号） `R-rust-ga1a3dc`
- [ ] 写传感器/资源缓存时，失效 key 必须包含产生读数的物理来源标识（设备 id 集合），禁止只用卷 id、路径等逻辑身份；凡是有多个写入入口的缓存，失效检查必须在每个入口统一执行，禁止依赖单一调用方主动 reset。（缓存/采样器用「卷身份」当作「物理设备身份」，换盘不失效旧读数） `R-rust-g397411`
- [ ] 写有界的审计/历史详情列表时，必须让列表只承载一种已确认的结果状态，失败和遗漏用聚合计数字段表达；禁止把多种互斥状态混进同一个列表再靠排序+截断决定保留哪些，也禁止把原始错误消息文本写入持久化记录。（审计详情列表把成功项与失败项混在一个截断列表里，截断后反而丢失了真正被执行的操作证据） `R-rust-g5f735e`
- [ ] 写 Cypher WITH/RETURN 含聚合函数（collect/count/sum）时，投影中的其他表达式必须是纯变量分组键；禁止把列表构造、函数调用等非分组表达式与聚合混在同一投影，需要拼接就先聚合到变量再在下一步操作。（Cypher WITH 投影里把非分组表达式与聚合函数混在同一投影，查询无法通过规划） `R-univ-g4e3fd1`
- [ ] 写『打开 mmap → 读 → 重写同一文件』的代码时，必须把 mmap 放进最小块作用域并在写入前 drop，所有后续需要的数据在块内拷贝为 owned 值；禁止让 mmap 视图跨越对该文件的任何写入调用。（Open mmap kept alive across read-modify-write of the same file breaks on Windows (os error 1224)） `R-rust-g232adf`
- [ ] 写 FFI/syscall 调用传整型参数时必须使用平台别名类型（off_t、c_* 等）或 `as _` 按目标签名推断，禁止硬编码 i64/u64 等具体宽度类型。多平台项目必须在 32 位目标上跑 CI 编译检查。（32位平台硬编码 i64 类型转换导致偏移量类型错误） `R-rust-g5eb5f7`
- [ ] 写流式/字节协议解码器时，必须把'读下一个标记'与'解释该标记'拆成独立函数，任何可能已 peek 的状态都要能显式传入；禁止在多层反序列化逻辑中调用内部隐式做 lookahead 的高层辅助函数。（反序列化辅助函数隐式读 marker，破坏外层已缓冲的 lookahead） `R-rust-g36c93b`
- [ ] 写 serde/解析器格式的 deserialize 实现时，必须先列出哪些类型会被 visitor 递归/分层多次调用，禁止假定每次回调都对应流里一个新 token；需要 lookahead 的解码器必须提供 pending/peek 缓冲来承载多次回调间的状态。（deserialize_option 每层重读 marker，嵌套 Option 无法 round-trip） `R-rust-g8ccaa9`
- [ ] 写'从存储/缓存/远端读取再反序列化'的代码时，必须先处理读取结果为 null/undefined（key 不存在）的分支并回退到默认状态；禁止假设 key 一定存在或只测试'有数据'的路径。（从持久化存储读取数据时未处理空值/键不存在的情况，直接把 null 交给下游反序列化） `R-univ-g44a695`
- [ ] 写'恢复/重置到某基准'的逻辑时，必须以基准（远端/源）枚举差异全集，禁止只从本地当前状态反推需要处理的文件集合；禁止通过替换 checkout 的 ref 来修补单个症状而不修正集合定义。（Git 恢复逻辑未覆盖'本地未改动但上游已删除'的文件，reset 不完整） `R-univ-g763cdc`
- [ ] 写'检测两端最终差异'类代码时必须使用直接比较两状态的 API（git diff、树 diff、集合差集），禁止用枚举逐项历史/事件再自行聚合来模拟 diff 语义。（用 git log 检测上游变更混淆了提交历史与实际内容差异） `R-univ-gc0bc5f`
- [ ] 写跨命名空间/跨租户的查找表（map key、索引）时，必须用带作用域限定的复合 key（index + namespace），禁止用裸 id 当 key；两实体互相关联（如 veth peer）时必须成对写入，禁止拆到两个循环里分别处理。（关联键未带命名空间限定导致容器-接口映射互相覆盖） `R-rust-gbf1e0d`
- [ ] 写错误映射时必须在失败分支保留并转换底层错误（如 io::Error 映射为具体 ErrorKind），禁止用 unwrap_or/兜底默认值把失败和条件不满足合并后统一报 Generic 类错误；实现多个平台后端时必须让同一语义失败返回相同的错误类型。（Windows 后端用 Generic 吞掉 stat 失败的具体错误类型） `R-rust-g96a42b`
- [ ] 写依赖升级迁移代码时必须先识别旧 API 隐式承担的容错/降级行为，并为每条行为写显式替代或标注'有意放弃'；禁止只做机械 API 替换后用全合法输入的现有测试当作通过依据。检查漏洞修复时必须用 lockfile/依赖树确认所有传递副本都升级，禁止只看直接声明的版本号。（依赖升级悄悄改变容错语义：解析器新版本拒绝非 UTF-8，流式路径在真实脏输入上才炸） `R-rust-gb6d1b0`
- [ ] 在 Tauri/Electron/IPC 等需要多点手工注册的桥接层新增命令时，必须同步更新所有注册点（宏列表、分发 match、前端封装、类型声明）并在 PR 中逐点核对；禁止只凭单处编译通过就认为命令可用。（新增跨层命令时漏注册任一 manifest/invoke 分发点导致运行时才失败） `R-rust-gc4da69`
- [ ] 写"判断语句/查询属于某类"的逻辑时，必须基于类型或 AST 结构判断，禁止用格式化后的 SQL/代码字符串前缀匹配作为主要判定；修复此类误判时必须枚举所有语法变体（WITH、UNION、括号开头等）补测试，禁止只测最常见形态就宣布修复。（用 SQL 字符串前缀判断查询类型，漏掉 CTE/UNION 等复合查询） `R-univ-g509334`
- [ ] 写涉及 OS/外部系统异步状态变更的代码时，必须轮询验证目标状态实际收敛后才向用户报告成功，禁止用固定 sleep + 单次读取或仅凭 API 返回码推断完成。涉及多存储/多协议端点的资源，必须对所有副本逐一清理或验证。（依赖单一 OS API 结果与固定 sleep 确认异步系统状态变更，未验证真实生效） `R-rust-g860e29`
- [ ] 写需要定长读取的代码时必须用 read_exact（或循环检查 read 返回的 n），禁止假设单次 read 会填满 buffer。（std::io::Read::read 不保证读满，需要 read_exact） `R-rust-g511876`
- [ ] 写依赖外部工具行为的回退逻辑时，必须先用独立的探测调用确认该工具能力（且只认明确的成功信号如 rc==0），禁止用某个退出码魔法数字同时推断'工具缺失'和'目标缺失'两种语义。（Shell 退出码 127 被误读为 'command -v' 不存在，实际也是'目标命令不存在'） `R-univ-g1f9cea`
- [ ] 写包含缓存/派生字段的结构体时，任何修改本体字段的构造必须同步重算派生字段，禁止从旧实例逐字段复制缓存值；优先把派生值收进方法或单一 new()，禁止多处手写结构体字面量构造。（复制构造体时沿用了源对象的派生字段，路径已变但 is_dir 缓存未重算） `R-rust-gd869b1`
- [ ] 写'从多个目录/来源合并条目列表'的代码时，必须假设来源路径可能嵌套重叠，合并后按规范化完整路径（而非文件名）去重；禁止在只按文件名分组或比较的逻辑里认定条目身份唯一。（合并文件集合时未对同一物理路径去重，输入路径包含目标目录导致文件被处理两次） `R-rust-ge4b128`
- [ ] 写删除/级联移除逻辑时必须先找出所有引用该记录的表（或配置数据库外键级联删除），并在同一事务中清理；禁止只 Remove 主实体而留下悬挂外键。（删除实体时未级联删除关联记录，留下孤儿数据） `R-univ-g4e7225`
- [ ] 写 unwrap_or 默认值时必须选择对用户/系统副作用最小（保守）的一侧，禁止对状态型布尔字段默认取 true 这类肯定断言，除非能明确论证缺失即成立的业务规则。（Option 字段 unwrap_or 的默认值编造了语义：缺少观看进度被当作"已看完"） `R-rust-g727ed9`
- [ ] 写 FFI 回调包装用户闭包时，必须把包裹裸指针的临时结构体以引用（借用）传入闭包，禁止按值传递任何生命周期不超过当前回调调用的包装类型。（FFI 回调按值传参导致 use-after-free，应改为按引用传参） `R-rust-g4aa504`
- [ ] 对外部输入（DB 值、网络、文件）做固定偏移切片或 parse().unwrap() 前必须先校验长度/格式并把失败映射为返回错误，禁止直接 &s[n..] 或 unwrap 让畸形输入引发 panic。（字符串切片前未做长度检查：解析外部输入时盲目按固定偏移切片导致 panic） `R-rust-g0d8b10`
- [ ] 写 unsafe FFI 分配代码时，必须在任何可能失败的调用之前就把裸指针包装进 RAII/Drop 类型；禁止先在裸 slice 上执行 fallible 操作再事后包装。（错误路径提前 return 导致裸指针分配的缓冲区泄漏） `R-rust-g031dc2`
- [ ] 写 unsafe FFI 错误处理时，必须在解引用任何 out 参数指针前判 is_null()，并给出无错误消息的降级路径；禁止假定「返回错误码 ⇒ out 参数已填充」。错误分支也要有专门的负向测试（如传不存在表名）覆盖。（FFI 出参指针未判 NULL 就解引用，错误路径自身崩溃） `R-rust-g58bb26`
- [ ] 调用任何数值格式化/序列化 API 前必须阅读其 Special cases/Panics 文档，确认 NaN 与无穷大的行为；禁止只凭函数签名做依赖版本升级，升级序列化依赖后必须补非有限浮点的回归测试。（ryu::Buffer::format 不检查 NaN/inf，升级浮点格式化库后静默输出垃圾值） `R-rust-g4f3548`
- [ ] 读取汇总表、快照、缓存行或派生字段时，必须先确认仓库中存在维护它的写路径（INSERT/UPDATE），否则禁止将其作为权威数据源，改为从底层明细实时聚合。（Lifetime 聚合读取了从未被写入/更新的单行汇总表，导致统计失真） `R-univ-ga1b9f8`
- [ ] 写完整性/异常检测守卫时，必须先确认数据存在哪些'合法减少'路径（retention、修剪、去重），并把守卫的统计口径限定在被保护窗口内；禁止用全量计数作为守卫基线。（数据留存修剪（retention trim）被完整性守卫误判为异常收缩） `R-univ-gbb6bcc`
- [ ] 写“从存储中选最新版本”的代码时，必须使用语义版本比较器（Compare-Version / semver 库），禁止对文本存储的版本号用 SQL ORDER BY 或字符串排序取最大值。（不要用 SQL 字典序 ORDER BY 选“最新版本”） `R-univ-g2fae52`
- [ ] 写返回结构体/序列化结果的函数时，未实现的字段必须用 Option、哨兵值或返回 Err 表达，禁止用 0、空串、空集合等合法默认值加 TODO 充数。解码打包位域（多字段共享一个整数）时必须同时写 mask+shift 和目标类型的符号（二补数）转换，禁止直接 cast 了事。（不要把 TODO 占位返回值当作真实实现交付：跨语言位域解码必须显式处理符号扩展） `R-rust-gfcc01c`
- [ ] 写实体/标识符的'精确匹配'时，必须先对两侧做规范化（to_lowercase / case-fold）再比较，禁止用裸 ==/!= 直接比较来自用户输入或自然语言文本的名称；布尔匹配开关的默认值必须与该 API 对外承诺的语义（精确 vs 模糊）一致，禁止默认取宽松分支。（实体名匹配默认用子串包含而非大小写不敏感的精确匹配） `R-rust-gfd68f3`
- [ ] 写批量清理/删除逻辑时必须用被删项自身的 key 定位持久化资源，禁止引用循环外闭包变量；删除内存对象与持久层数据时禁止用 && 链式表达副作用顺序，必须写成显式语句并先删外部资源。（清理过期缓存时用旧变量拼 key，删除了错误的存储项） `R-univ-gf1eb42`
- [ ] 写 SQL 模板或查询文件时必须先通过目标引擎的 parse/dry-run（如 bq query --dry_run）再提交；禁止在 IN 列表里用 OR 连接字面量、禁止凭肉眼 review 未经执行验证的 SQL。（SQL 模板未经 dry-run 验证：IN (A OR B)、多余逗号、尾分号等语法错误直接提交） `R-univ-ga80333`
- [ ] 写"生成唯一文件/目录名"的代码时，禁止直接用时钟读数当 ID——必须用"时钟种子 + 原子自增"或 UUID；任何向固定路径写入文件的操作必须先做存在性检查或用独占创建（create_new/O_EXCL），禁止允许 last-write-wins。（时间戳当唯一 ID：循环内调用毫秒分辨率 ID 生成器导致同名路径互相覆盖） `R-rust-g6e268d`
- [ ] 写持久化 JSON 列时，必须指定唯一一个类型同时负责序列化和反序列化（write/read 用同一类型）；禁止让 wire/API 类型直接反序列化存储数据，也禁止在两个类型上各写一份相同的解析函数。凡带 deny_unknown_fields 的类型，禁止用于读取任何非本服务写出的或由其他类型写入的 JSON。（存储 JSONB 列的写入/读取使用不同类型导致 serde 格式漂移） `R-go-gbaa2f6`
- [ ] 判断领域数据是否为空必须调用类型自身的谓词方法（is_empty/len），禁止用字符串匹配、序列化形态或 parse 结果为 None 来推断空；解析失败必须当错误处理，禁止把『解析不出』降级为『当作空』。（以序列化形态判断集合为空，上游格式变更后被静默判空、数据永不落库） `R-rust-gc861b8`
- [ ] 写任何 QueryBuilder join/where 条件时，必须通过 expr()->eq() 等表达式构造器生成，禁止手写含列名的裸 SQL 字符串作为条件参数。（QueryBuilder join 条件必须用表达式构造器，禁止手写裸 SQL 字符串） `R-univ-g076a9a`
- [ ] 写跨数据库 SQL（join/where/order by 中的别名与列名）时必须对所有非生成标识符显式加引号或走 DB 抽象层的 quoting API；禁止裸写标识符并假设所有数据库大小写语义一致。（SQL join 条件中的列别名未加引号，Oracle 大小写折叠导致 500） `R-univ-g020492`
- [ ] 写数据库连接代码时，必须先 parse 成 Config 对象并检查必需字段（如 hosts）是否为空再补默认值，禁止把原始连接字符串直接透传给底层 connect API 并假设库会处理所有平台默认回退。（Postgres 连接字符串未提供 host 时缺少本地 socket 回退，直接把原始 URL 交给 connect） `R-rust-g7e8cb8`
- [ ] 写 format!/模板拼接 SQL 时，必须对所有表名/列名等标识符用数据库的引用符号（PostgreSQL 双引号、MySQL 反引号）包裹，禁止裸插值；禁止用单引号包裹标识符传给函数。（format! 拼接 SQL 时 PostgreSQL 标识符未加双引号，PascalCase/保留字表名列名在运行时报错） `R-rust-g267542`
- [ ] 写动态拼接 SQL 时必须对所有插值的标识符（表名/列名/索引名）统一经方言专属的 quote_ident 类函数引号+转义，禁止把元数据返回的名字当字面量直接 format! 进查询，也禁止混用字符串引号（'）包裹标识符。多方言项目必须在每个方言模块集中定义 quoting 函数，而不是在每个调用点手写。（动态拼接 SQL 时标识符未加引号/转义，保留字表名列名导致运行时报错） `R-rust-gb7ca15`
- [ ] 写查询 information_schema / catalog 类元数据 SQL 时必须显式加 table_schema（或等价作用域）过滤条件，禁止只按 table_type 等属性过滤后假设结果只属于当前 schema。（查询 information_schema 时未按 schema 过滤，导致列出系统/附属 schema 的对象） `R-univ-gab15af`
- [ ] 在编写多阶段副作用操作（提交后删除、提交后清理）时，必须根据提交阶段对故障进行分类：一旦任何写入操作被提交，后续的失败应作为警告与成功结果一起返回，而不是返回 Err。禁止在幂等性尚未被明确建立的情况下，从提交后的步骤中传播 Err。当外部工具报告成功时，必须验证所承诺的不变量（例如加密）是否真正成立，若未成立则撤销更改。（提交后阶段的失败返回 Err 会引发破坏性重试，而不是警告） `R-rust-g8d8690`
- [ ] 处理携带分类信息的错误（如 Utf8Error::error_len、io::ErrorKind）时，必须先按错误子类别分支、只对预期的那一类做丢弃/截断，禁止把所有 Err 归并为同一种'丢弃剩余数据'的处理。凡是'丢弃'或'截断'输入的代码，必须为'数据中段损坏'和'末尾被切断'两种情况分别写测试。（把合法截断与非法字节混为一谈：UTF-8 校验失败一律截断到 valid_up_to()） `R-rust-g3c8010`
- [ ] When adding an entity reference inside a JSON column, you must enumerate every lifecycle operation (delete/cascade, validation, listing, counting) and add explicit handling for the JSON path — never assume FK cascade or column-keyed queries…（详见 manifest.json）（JSON-embedded entity references are invisible to FK cascade: deleting steps left multi-step quote annotations orphaned） `R-univ-g15391f`
- [ ] 写'枚举磁盘/系统状态并用缺失判定删除'的同步逻辑时，必须在返回值中显式区分'确认不存在'和'本次未观察'，禁止让 walker 因临时条件静默省略条目而不通知消费者。任何产生部分结果的观察者都要向下游传递 incompleteness 标志。（缺失即删除：同步器把临时排除的条目当成删除证据） `R-rust-gc70a65`
- [ ] 写“删除实体”的代码时，必须从单一来源（常量列表或派生函数）枚举该实体的全部磁盘产物，禁止在写路径新增伴生文件（如 .part/.tmp/.lock/.meta）时不更新删除路径；新增任何持久化文件时必须同步加/改一个 guard test，断言删除后所有产物消失且不影响无关文件。（删除实体时遗漏其派生/临时伴生文件（.part 未随主文件清理）） `R-univ-g619cb1`
- [ ] 写任何'替换/整体写入'类操作（set_value、覆盖文件、replace 全文）时，必须先检查目标已有内容且新值会丢失的情况并拒绝/要求确认，禁止把覆盖当成无副作用的填充；为这类操作写测试时必须包含'目标已有非空内容'的用例并断言操作未执行。（自动化代理的写操作未对已有用户内容做破坏性覆盖防护） `R-rust-g3a009c`
- [ ] 写输出文件的代码必须在 OpenOptions 上显式声明 create(true)（或用 fs::write），禁止用 exists() 预检查分支代替，也禁止让 NotFound 错误直接冒泡成崩溃。（Export 文件不存在时崩溃而非创建：OpenOptions 未加 create(true)） `R-rust-g5eda09`
- [ ] When constructing paths for remote protocols, do not use Path::join or PathBuf::push directly; explicitly normalize separators to forward slashes or use a protocol-aware path utility.（Remote Path Separator Mismatch on Windows） `R-rust-g41f404`
- [ ] 写任何对整数偏移/索引做算术运算的代码时，必须使用 checked_add/checked_sub/saturating_* 或显式溢出处理，禁止对来自外部输入（API 参数、文件偏移、用户数据）的整数使用裸 `+=`/`+`。当单个操作数无法表达所需总量时，必须设计多步操作分解而非忽略。（带缓冲偏移的相对 seek 使用裸加法，忽略 i64 溢出） `R-rust-g5d21de`
- [ ] 写涉及整数偏移量合并（seek、游标、位置计算）的代码时必须使用 checked_add/checked_sub 等 checked 运算并定义溢出分支；禁止对可能是任意 i64 值的偏移量使用 += / + 直接累加。（相对 seek 加缓冲偏移时忽略 i64 溢出） `R-rust-g50dbf2`
- [ ] 写"移除来源/宿主"逻辑时，必须区分"删除关系"和"删除实体"：只要实体带可空 owner 且挂有用户数据，禁止级联 DELETE，改用置 NULL + 状态标记，并提供重新挂接路径。（移除文件夹时级联硬删歌曲记录，连带丢掉收藏/歌单等用户数据） `R-react-g3abaef`
- [ ] 写多步数据库写操作时必须包在一个事务（RAII 事务对象或 ORM transaction closure）里，禁止用裸 BEGIN/COMMIT/ROLLBACK SQL 字符串手工管理事务边界；每新增一条会连带写多张表的函数，必须自问'中途失败会留下什么'并用事务回答。（多步 SQLite 写操作缺少事务，失败后留下半完成状态） `R-rust-gc08a72`
- [ ] 写匹配标准化格式（时间戳、URL、版本号等）的正则时，必须先查规范列出全部可选变体（小数秒、时区偏移等）再落笔；禁止凭单一 observed 样本写锚定全匹配的白名单正则，且识别失败的分支必须可观测或抛错，不允许静默 fallback。（生成代码里的正则锚定全匹配却漏掉 ISO8601 可选的小数秒，导致带毫秒的时间戳被静默丢弃） `R-rust-gac1f68`
- [ ] 写惰性创建（lazy materialization）的容器/资源时，必须把所有校验、抛错和 no-op 短路放在创建调用之前，禁止把 ensure_created/create 之类的物化步骤写在方法开头当固定仪式。（惰性创建型容器中，校验/无操作写路径必须先于 ensure_created 执行） `R-univ-ga65f4f`
- [ ] 写搜索引擎查询构造时必须让查询侧规范化与索引侧 analyzer 的分词行为一致：凡 analyzer 会切词的字符（如 /、-）必须转成空格而非转义，查询语法保留字（AND/OR/NOT）必须消歧；禁止在通配符/未分析查询里直接拼接用户原文。（全文搜索词未按索引分词器对齐规范化，含 / 或大写 AND/OR/NOT 时查询失配） `R-univ-g0f2ab3`
- [ ] 写 Drop/析构/defer 清理时，必须对照构造函数列出所有分配点，每个分配点对应一次无条件释放；禁止把共享资源的释放放进某个模式分支的 if/else 里。（Drop 实现中 if/else 分支让资源释放只覆盖一半创建路径） `R-cpp-g48a6ec`
- [ ] 写跨平台文件/系统调用封装时必须以运行时错误类别（ErrorKind）触发 fallback，禁止用 cfg 分支让兜底逻辑只存在于某一个平台；凡依赖平台薄封装 API（fs::copy、set_times 等）必须假设其在非主力开发平台会以不同错误失败，写降级路径。（std::fs::copy 在 macOS/受限权限场景下会失败，且按平台分叉的复制实现天然不会全平台测试） `R-rust-g15cd25`
- [ ] 实现框架回调（FUSE op、VFS method、syscall shim）时必须先查该回调在宿主中的真实触发条件，禁止照抄用户态 API 的字面 flag（如 O_EXCL）作为回调语义；回调测试必须覆盖'目标已存在'的路径。（FUSE create op must not use O_EXCL: open(O_CREAT) on existing files is legal and must truncate） `R-rust-g9095c8`
- [ ] 写按固定偏移切片/取子串的解析代码时，必须先检查输入长度（len >= offset 或用 get() 返回 Option），禁止假定输入格式完整。在 Result 风格解析层里，所有坏输入都必须走错误返回路径，禁止留下会 panic 的索引/unwrap。（字符串先切片再判断内容：短输入触发 panic 而非解析错误） `R-rust-g89ab34`

## storage, testing
- [ ] 写依赖最终一致性的后续读操作时，必须用带 deadline 的轮询等待预期结果（计数或条件），禁止用固定 sleep 猜延迟，禁止只判'返回非空'就当作完全可见。（用固定 sleep 处理最终一致性写入，应轮询等待预期数量） `R-univ-g1c6218`
- [ ] 写评测/指标代码时必须先确认 ground truth 与检索返回的粒度一致（文档级 vs chunk 级），禁止直接拿底层存储的 id 类型当作指标单位；凡是有'恒为 0/恒为空也通过'风险的指标断言，必须加 >0 或非平凡值的 guard 测试。（评估指标单位与检索/索引粒度不匹配，chunk 级 relevance 永远近似为 0） `R-rust-gd74dd5`
- [ ] 写乐观锁/ETag/revision 类并发令牌时，必须在每次写操作前重新读取，禁止跨多次写入缓存复用；若确需缓存，必须同时处理来自其他写入方的失效。（客户端缓存的乐观锁 revision 会被服务端自增操作悄悄作废） `R-univ-g29db1e`
- [ ] 写会读写文件系统的脚本时，必须把 home/env/platform 作为参数注入并加 assertInside 类沙箱守卫，禁止在函数体内直接读 process.env 或全局 HOME；写守卫检查时，观测不到预期信号必须判失败或显式标记不可验证，禁止把它当作通过。（环境探测脚本读取真实用户目录，fixture 写到了沙箱之外） `R-univ-gfd6d25`
- [ ] 写比较/合并函数的测试时，必须为每个比较因子构造'该因子方向与结果相反'的用例，禁止只用所有因子方向一致的输入测试 happy path。（测试只覆盖'显然赢'的冲突分支，漏掉比较规则中副作用相反的组合分支） `R-univ-g1d56a2`
- [ ] 写泄漏/资源清理类测试时必须使用与生产一致的真实资源后端（文件、真实连接），禁止只用内存实现假设它等价；新增测试函数时必须同时确认它被自动发现或显式注册进执行入口，禁止只定义不调用。（泄漏检测测试从未被执行且用内存库无法触发泄漏条件） `R-rust-gc0d571`
- [ ] 写"不变性/无操作"类测试时，必须同时断言底层真实状态（数据/内容）和代理指标（计数器/版本号/时钟），禁止只用代理指标做断言；测试失败时禁止用 printf 或 TODO 注释代替 assert 或显式的 expected-failure 标记来"修复"。（测试断言只比较版本号，未断言数据值，导致无差异时也可能推进时钟（仅 TODO 注释，非完整修复）） `R-univ-g75de2b`
- [ ] 用 sqlx/字符串参数绑定 Postgres 自定义枚举列时，必须在 SQL 占位符上加 ::enum_type 显式 cast 或实现 sqlx::Type，禁止裸 bind 枚举字符串。任何 ORM/驱动写库代码，凡涉及数据库侧自定义类型（enum、自定义 domain），都要显式声明类型契约。（Rust enum 字符串绑定 Postgres 枚举列时缺少显式 ::type cast 导致运行时类型不匹配） `R-rust-g665883`
- [ ] 写解析无元数据裸数据（bit 数组、state 文件、二进制日志）的代码时，必须用独立可校验的尺寸/结构关系确认字节的语义单位，禁止按媒体类型或上下文假设单位后直接做计数和布尔判定；范围判定必须区分覆盖范围的边缘区域和内部数据区域。（把无自描述的度量文件按假设的单位解释：.state 字节被一律当 sector，实际 CD 上是 4 字节 sample） `R-rust-g88a0c4`
- [ ] 写“用内容哈希做缓存键/校验和”的代码时，必须先把对象序列化成普通 JSON 快照（一次、在根层级），之后所有 hash 和持久化都只用这个快照；禁止对同一个活对象做多次序列化，或把它嵌进不同 holder key 再哈希。（Record/replay fixture keys must hash a snapshot at the JSON root, not re-serialize live objects under different holder k） `R-univ-g6f1946`
- [ ] 写跨切面的故障恢复/降级逻辑时必须收敛成统一入口包装（每个依赖方都过同一道闸），禁止只在最初发现问题的那条调用路径上处理；必须写参数化的故障注入测试覆盖全部公开入口，禁止只测触发 bug 的那一个。（错误恢复只覆盖了主路径（search），同一故障注入在其他动词入口未被处理，逐点打补丁而非统一守卫） `R-rust-g0948b1`
- [ ] 写测试替身/in-memory 实现时，必须复用生产代码同一份判定逻辑（抽成共享函数），并为替身与真实实现编写同一套泛型 parity 测试；禁止在替身里手写第二份业务规则或'简化'状态枚举、过滤条件。（测试替身（TestQueue）手动复刻生产逻辑，语义漂移后无人察觉） `R-rust-g154be8`
- [ ] 写同一字段的多条查询路径（过滤器/facet/导出/排序）时，必须抽取共享的匹配谓词或写一条 parity guard test 对齐两者结果集；禁止通过改写测试输入（把断言值改成实现恰好能命中的字面量）来让回退后的行为通过测试。（同一字段的过滤器与 facet 搜索语义不一致（LIKE+嵌套范围 vs 精确匹配仅主字段）） `R-univ-gf70381`
- [ ] 写 `scheme://` + 文件路径的拼接时必须先做平台归一化（`\` → `/`）或用结构化 URL API；禁止把 `Path::display()` 的输出直接嵌进 URL 字符串。（Windows 路径直接拼进 URL scheme 导致 url::Url::parse 解析失败） `R-rust-gb3f219`
- [ ] 写依赖文件系统或平台语义的测试时，必须在测试开头运行时探测该前提是否成立，不成立就显式 skip 并注明由哪个 CI 平台覆盖；禁止在测试 fixture 中构造仅在特定平台才能成立的文件/路径/权限场景而不加守卫。（测试假设依赖平台文件系统语义：大小写敏感性差异导致测试本身不可运行） `R-univ-gd8e006`
- [ ] 写解析/提取函数的 fallback 分支时，必须区分'解析失败'与'解析成功但无命中'，后者必须返回解析后的产物而非原始输入；禁止让测试断言照抄当前实现的输出。（fallback 返回原始输入而非解析后的内容，导致嵌入文本混入 frontmatter 噪音） `R-univ-gbbfada`
- [ ] 写依赖传递依赖行为的代码时，必须在 Cargo.toml/版本约束里钉住含修复的最小版本并注明原因；禁止只覆盖默认配置——凡有配置项的序列化/编码路径，测试必须遍历配置矩阵做 roundtrip。（依赖上游 bug 修复时只改代码不锁版本，且缺少全配置矩阵的 roundtrip 测试） `R-rust-gdaefeb`
- [ ] 添加依赖时必须先确认它只被测试/示例/bench 使用，是则写入 [dev-dependencies]，禁止放 [dependencies]（等价：npm 用 devDependencies、Go 用 _test.go 的 imports）。写 unsafe 块时必须在块上方写 SAFETY 注释说明不变量；用 allow 压 lint 时必须带 reason。（测试专用依赖误放进 [dependencies]，污染发布产物并触发未使用告警） `R-rust-gf33799`
- [ ] 调用任何转换/压缩/序列化类第三方库时，必须先查清其默认行为是否会丢弃输入的元数据或附属信息，并把'元数据保留'写入显式选项和回归测试；禁止只断言输出的核心属性而忽略信息保真度。（第三方库有损/转换操作默认剥离元数据，必须显式开启 preserve 选项） `R-univ-g9d78a0`
- [ ] 写会读取 XDG_DATA_HOME/HOME/用户目录等全局环境路径的代码时，必须提供测试专用的 setup/preload 钩子把这些 env 指向临时目录，禁止让测试进程直接写真实用户数据目录。凡是需要清理真实用户文件的脚本，默认必须 dry-run，删除类操作必须先隔离到 quarantine。（测试未隔离 XDG_DATA_HOME，fixture 工作区污染真实用户数据） `R-univ-g616cb6`
- [ ] 写『把外部协议输入映射为内部集合』的代码时，必须显式声明对重复条目的语义（去重 or 拒绝）并对每个描述符独立校验，禁止假定上游字段天然唯一。写 spawn 子进程/改 umask/改权限的测试时，必须隔离环境注入的输出路径（LLVM_PROFILE_FILE、TMPDIR 等），禁止假设测试框架自身文件不受子进程影响。（对 manifest 描述符按 digest 去重时假设 blob 身份唯一，且 umask 测试忽略运行环境注入的文件） `R-rust-g5b2719`
- [ ] 写 .gitignore 时必须按'产物类型'（测试报告、数据库附属文件 journal/wal/bak）用 ** 前缀或通配后缀建模，禁止只按当前已知目录路径逐个枚举。新增会生成产物的工具时，必须同步确认其输出目录/附属文件已被通配规则覆盖。（gitignore 用根路径模式无法匹配子目录产物，须用 ** 前缀或通配扩展） `R-univ-g6ec2d0`
- [ ] 写 agent prompt 时必须把所有确定性、可枚举的修复操作实现在代码中并加测试，prompt 只描述需要语义判断的任务；禁止让 LLM 通过'DO these directly'指令执行删除、改写等破坏性数据变更。（把'修复数据'的职责从 LLM prompt 里抽出来，改成确定性代码；LLM 只做判断与报告） `R-univ-g49ac17`
- [ ] 写 reset/clear/restart 这类批量重置方法时，必须保证它能覆盖结构体的全部可变字段（用 Default 整体替换或字段清单核对）；禁止在新增字段时只在使用点赋值而不同步更新重置路径。（reset/重置方法遗漏部分内部状态字段） `R-rust-g52bc0c`
- [ ] 写状态机/迭代器的完成标志（eof、done、finished）时，必须把置位放进确认进入终态的具体分支，禁止在分支判断之前无条件置位；修复此类 bug 时必须枚举所有到达终态的路径并逐一验证，禁止只改一条路径就提交。（状态标志提前置位：EOF 标志应在确认终态后再设置） `R-rust-ge440a2`
- [ ] 写外部系统的常量（存储槽、offset、opcode、协议号）时必须标注权威来源并加一条对照真实数据的守卫测试，禁止凭记忆或'通常/typically'猜测硬编码。（硬编码 EVM 存储槽常量与实际合约布局不一致（tickBitmap 是 slot 6 不是 5）） `R-univ-g0c07d9`
- [ ] 写幂等/去重逻辑时必须区分『业务重复可忽略』与『主键/id 冲突应报错』，禁止用 INSERT OR IGNORE、catch{} 之类的粗粒度吞错掩盖结构性错误；修改测试断言来适配新行为时，必须在 commit/PR 中显式说明行为契约变更，禁止让测试悄悄迁就实现。（把唯一约束冲突改成静默忽略时，同步弱化测试来迁就实现） `R-univ-gd3e746`
- [ ] 写 Rust fs::OpenOptions 时，若意图是『写一个全新/完整覆盖的文件』，必须显式加 .truncate(true) 或直接用 fs::File::create；禁止假设 .create(true) 会清空已存在的文件。写测试辅助的文件创建代码时，必须考虑目标路径已存在的情况。（OpenOptions::create(true) 不加 truncate(true) 时既有文件内容不会被清空） `R-rust-g2bbff5`
- [ ] 写 SQL 分析查询时禁止提交含具体字面量（人名、ID、单值）的调试 WHERE 过滤；临时过滤必须用 DEBUG-FILTER 之类标记注释，并在验证后删除。（SQL 分析查询硬编码单条 WHERE 过滤被提交进生产查询） `R-univ-g4b3440`
- [ ] 写『多个执行上下文写入同一目录』的代码时，输出文件名必须包含写入者/实例的唯一标识；禁止假设相同输入路径派生出相同文件名就代表相同内容。跨单元共享可变文件时必须显式警告或隔离，禁止静默共享。（共享输出目录中的文件名派生自输入路径，多个写入者静默互相覆盖） `R-univ-g4ea731`

## storage, testing, ui
- [ ] 写持久实体（flow/run/job/订单等）的属性或分类标签时，必须在该属性首次被判定时物化到实体自身的存储里；禁止把它实现为对有 TTL、会 purge 或会被重建的事件/日志表的运行时 JOIN 推导。（把持久实体的派生结论只存在会被清理的事件日志里，14 天后标签静默消失） `R-rust-g56a688`

## storage, ui
- [ ] 写状态/类型过滤条件时，若语义是'处理除某个明确非法情形外的所有情况'，必须用排除式判断（!== / not in set），禁止用等值白名单（=== 只匹配一个值）。每写一个状态等值过滤时，必须自问：状态机里还有哪些值？它们应被处理还是拒绝？（状态过滤应基于排除非法状态而非枚举合法状态） `R-univ-gdfee74`
- [ ] 写 fire-and-forget 的异步副作用时必须至少记录一条降级日志或指标，禁止用空 catch `.catch(() => {})` 完全吞错；副作用结果对用户可见时，必须提供区分『尚未发生』和『发生但失败』的状态。（fire-and-forget 副作用调用用 .catch(() => {}) 吞错，功能看似成功实则静默失效） `R-univ-g550273`
- [ ] 写桌面应用退出流程时，必须枚举所有退出入口（窗口关闭、应用菜单 Quit/快捷键、托盘、程序化 exit）并统一走同一个守卫函数；禁止只守卫 WindowEvent::CloseRequested 就认为退出流程完整。区分'用户发起'与'程序化发起'退出时必须显式建模（如 exit code 是否为 None），禁止让程序化退出再次触发用户确认流程。（macOS 应用菜单 Quit 绕过退出守卫：须拦截 RunEvent::ExitRequested 而非只处理窗口关闭事件） `R-electron-g40d395`
- [ ] 写 Tauri/Electron 等 IPC 边界调用时，必须保证参数名与宿主端声明逐字符一致（Rust 侧默认 snake_case），并用类型化 wrapper 或 satisfies 约束参数对象；禁止裸字符串 invoke 传无类型参数对象。写任何'更新状态/写库'的 command 时必须配套发出对应的变更事件，禁止只改存储不广播。（Tauri invoke 参数命名不匹配：前端 camelCase vs 后端 snake_case） `R-rust-g2879e1`
- [ ] 写数值校验时必须先确认字段的取值域（整数还是小数、可否为负、0 是否合法），禁止复用名字相似但域不同的钳制/规范化函数；静默 round/截断输入的函数只能用于确有舍入语义的字段。（复用'整数钳制'校验器丢失小数偏移） `R-univ-gdd09cc`
- [ ] 写'值既是展示文案又是筛选/分组键'的字段（语言、标签、枚举名）时，必须在筛选和聚合两侧统一做大小写折叠，且前端、后端、SQL 用同一折叠语义；禁止对大小写来源不可控的存储值做精确 == 或 IN 匹配。（过滤与分面聚合的字符串比较大小写敏感，导致同一语言出现多个桶且旧保存的筛选值失效） `R-react-g429710`
- [ ] 写基于 key/path 前缀的过滤、删除或聚合时，必须要求分隔符边界（`prefix + '.'/['/'/'/'`），禁止裸 startsWith 把任意字符串前缀当层级关系。涉及层级 key 的级联删除必须配一个'兄弟 key 只差非边界后缀'的守卫测试。（deleteField 用裸 startsWith 匹配子字段，误删同名前缀的兄弟字段） `R-univ-g20e802`
- [ ] 写跨数据库 SQL 日期/时间提取时必须逐一核对每个方言该函数的真实语义并配该方言的守卫测试，禁止把 MySQL 方言字符串原样复制到其他方言子类；对时间区间做整数除法分桶时必须先平移锚点保证非负，且分桶 key 与桶数必须由同一常量定义。（SQL 日期分组跨方言不一致：INT 写一套、PG 复制一套却忘了方言差异） `R-univ-g7388a7`
- [ ] 处理用户“允许覆盖”确认时，必须把授权绑定到确认瞬间的存在性快照并在写盘前复核，禁止把 replace/overwrite 当成对路径的持久许可直接透传给后续写操作。（保存对话框的 replace 授权是决策时点的快照，不能当成路径上的持久许可） `R-rust-gf50a9d`
- [ ] 调用返回系统/环境路径（如 documentDir、homeDir、configDir）的 API 时必须用 .catch(() => null) 等方式处理 reject 并给出降级路径；禁止把'标准目录必然存在'当作无需错误处理的前提。（跨平台路径 API 可能 reject：await 时必须处理失败，不能假设系统文件夹总存在） `R-kotlin-g43e069`
- [ ] 写'同一数据多副本'的读写逻辑时必须为每个副本附带单调版本号/时间戳并以最新者为准，禁止用固定来源优先级（widget||backup 之类）替代新鲜度比较。（双源状态用固定优先级而非版本号裁决，旧备份覆盖新数据） `R-univ-g0a91cc`
- [ ] 写多来源/多形态数据收集时必须先抽象一个统一解析函数，所有消费点都走它；禁止在使用点就地 JSON.parse 并只覆盖部分字段。导出/打包逻辑必须先收集『当前活跃』引用的数据，才允许回退到全量字段。（打包导出应优先收集时间线上活跃引用的图片路径，而非回退到全量参考图） `R-univ-gbc5266`
- [ ] 写涉及媒体/文件的持久化 schema 时，必须同时持久化『原始源的可定位引用』和『派生预览』，禁止用有损派生物（截图、缩略图、转码产物）替代源引用作为唯一落盘数据；为新字段必须考虑旧数据的迁移/修复路径。（媒体导入只保留有损派生物（JPEG 预览条），丢弃原始可播放源，导致回放和内嵌音频失效） `R-univ-g0a011c`
- [ ] 写内部错误类型时必须让其携带结构化元数据（错误类别/阶段/平台码）并贯穿到最终输出结构，禁止在层间用 `.map_err(|e| e.to_string())` 或 `format!("{e}")` 把富错误压平成裸字符串。（错误在跨层传递时退化为裸字符串，丢失结构化元数据） `R-rust-g60b6aa`
- [ ] 写'持久化外部资源引用'（recent lists、历史记录、收藏）时必须在打开前验证资源仍存在，并对失败路径自身做防御（错误处理代码里的每个调用都可能再抛）；禁止把 provider 授予的 content:// URI 或会过期的引用当作长期主键，应缓存自托管副本。（持久化引用的 URI/路径失效时未做防御，直接当作可重开资源使用） `R-java-g2707f1`
- [ ] 写文本净化/清洗函数时必须假设输入可能被上游（分块、截断、换行折叠）在任意位置切断，对配对标记要加孤儿标记兜底清除；禁止假设输入是完整、格式良好的原文。（文本净化按'配对标记'匹配，处理不了被上游切块切断的残留标记） `R-univ-g1b3872`
- [ ] 写长生命周期表单/对话框的提交逻辑时，必须在提交前按当前权威数据源收敛载荷，禁止把打开时捕获的快照状态原样上送；写服务端面向用户的错误消息时，禁止引用 UI 从不展示的内部 id。（长生命周期表单提交快照状态而非按当前列表收敛） `R-react-g5efb21`
- [ ] 写客户端持久化 UI 状态（localStorage 等）时，必须存储可回溯的真实实体 ID 而非事件标记，禁止只增不删——凡是被持久化的状态都必须有对应的删除/清理路径，且宿主实体被删除时必须触发它。（客户端持久化状态只增不删，且不存回溯键，删除源实体后 UI 状态永久残留） `R-univ-gecbcf6`
- [ ] 展示来自采样/统计/缓存的数值时必须在文案中标注估算性质（如 est.、~），禁止把估算值伪装成精确事实。（把统计估算值当作精确值展示，未在 UI 上标注不确定性） `R-rust-g16d1c9`
- [ ] 写用户交互触发的文件/网络/外部进程调用时必须匹配并处理 Result 错误分支（至少 log + 用户可见反馈），禁止在事件回调或任何依赖运行时状态的路径上使用 unwrap()/expect()/panic!()。（回调中对外部 IO 结果使用 unwrap()，文件不存在即 panic） `R-rust-g0954e6`
- [ ] 写被多个调用点共享的函数时，必须把调用点之间的行为差异作为参数由调用方显式传入，禁止在共享函数体内硬编码布尔/常量来猜测调用方身份；当布尔参数导致行为分叉时优先改用带语义的枚举。（根目录列表被当作子目录刷新，硬编码布尔参数掩盖了调用点差异） `R-rust-g4ab840`
- [ ] 写'写命令'时必须定义一个针对本次写入效果的确认谓词并读回轮询，确认后才能把状态作为成功结果返回或持久化；禁止直接信任写 reply 中携带的当前状态快照。任何确认重试必须受外层 RPC/IPC 超时预算约束，禁止无界等待。（写后读回旧状态：命令成功后立即用当前读数当作命令结果，把'写入前'的状态发布/持久化） `R-univ-g21cff0`
- [ ] 写持久化记录时，凡是存在多种计算模式/来源的字段，必须把『来源或模式标识』作为独立字段一起保存，禁止用三元 fallback 静默选一条默认路径；消费端渲染可选字段时必须做 Number.isFinite/存在性防御，禁止直接链式调用 toFixed。（会话阈值写入时未区分计算模式，历史记录无法还原真实口径） `R-univ-g474cf8`
- [ ] 写确认/预览弹窗时，必须把用户确认的完整列表作为一次原子操作的载荷传给后端，登记与执行在同一事务内并在失败时整组回滚；禁止 UI 展示组粒度却复用单条执行路径，禁止把状态登记和实际写入拆成独立的、无回滚的两次调用。（确认提示覆盖一组工具，执行却只落一个工具：确认范围与执行范围不一致） `R-univ-gd492e4`
- [ ] 写 format! 拼 SQL 引用表名/列名等标识符时必须用双引号（标识符引用），禁止用单引号（字符串字面量）。把动态值拼进 URL path 段时必须先 encodeURIComponent，禁止裸插值。（标识符必须用双引号引用且路径段必须 URL 编码：单引号当标识符引号、前端拼 URL 不做 encodeURIComponent） `R-rust-gd25060`
- [ ] 写'枚举集合再逐项查详情'的代码时，必须把每个成员的查询视为可能失败并做单项降级或收集错误，禁止在循环体内用 `?`/throw 直接让整个枚举失败；对用户可见列表排序时必须提供确定性的次级排序键。（批量枚举外部对象时把单条失败当全局失败：一个不可查询的表毁掉整个列表） `R-rust-g4b774a`
- [ ] 写持久化（LocalStorage/缓存/配置文件）key 时必须定义为单一命名常量并在所有读写点复用；禁止在调用点内联字符串字面量或对同一个存储槽使用多个不同的 key。（LocalStorage key 用临时字符串字面量导致读写 key 不一致，需收敛为单一命名常量） `R-rust-g6c901b`
- [ ] 写错误处理/兜底分支时必须区分'读取失败（未知）'与'读取成功但为空'，禁止把 Err 兜底成一个伪装成已知状态的良性默认值（empty/0/None）。写涉及外部共享资源的回滚/取消逻辑时必须为'资源原本为空'和'资源状态未知'显式定义恢复策略，禁止只为'非空'主路径写恢复。给状态机新增输出模式（如只复制、只下载）时必须重审所有依赖'将输出到 X'假设的守卫分支。（资源读取失败被当作'空'处理，且取消路径漏掉资源为空的恢复分支） `R-rust-gc581ac`
- [ ] 写 Objective-C/AppKit 代码时，凡是来自外部数据（文件、备份、网络、C 字符串转换）的 NSString 在赋给控件前必须做非 nil 守卫并给安全默认值；禁止把可能为 nil 的转换结果直接传入 stringValue:/setText: 等 UI API。复用单元格时禁止依赖初始化状态，必须显式重置每个文本字段。（外部数据转 nil 后直接喂给 AppKit 控件导致运行时崩溃） `R-cpp-g44bfc4`
- [ ] 写展示/预览逻辑时必须对共享数据先克隆再修饰，禁止就地修改后续要提交的原始数据；用 diff/patch 做文件复制时必须只包含与该目的相关的 hunk，禁止复用整文件 diff。（预览缩放污染了发送用的原始数据：展示路径不得就地修改共享数据） `R-rust-gf9748f`
- [ ] 写 Drop/析构/defer 清理逻辑时，必须先确认被释放的资源是否由当前结构体拥有；凡是接受外部句柄、指针、fd 或窗口作为输入的字段，禁止在 Drop 中无条件销毁，必须记录所有权标志或用类型区分 owned/borrowed。（Drop 实现无条件销毁外部句柄：只有所有权归属自己的资源才能在 Drop 中销毁） `R-cpp-g1088af`
- [ ] 写失效/删除/变更事件处理时，必须穷举所有持有目标数据的容器（含历史、缓存、快照等派生结构）并同步清理；禁止只更新当前可见状态。新增状态容器时必须注册进对应的失效/同步流程并配联动测试。（失效处理只刷新可见状态，遗漏了持有同一数据的派生结构（backstack）） `R-rust-g681803`
- [ ] 写异步写操作（复制/移动/删除/重命名）的成功回调时，必须显式枚举所有受影响路径（含父目录）并逐一通知/失效每一个缓存该数据的模块；禁止只通知单一订阅方（如 watcher/event bus）就认为 UI 会自行刷新。（异步文件操作完成后未失效受影响目录的缓存） `R-rust-g1c155f`

## testing
- [ ] 写任何从原始输入推导分数/等级的函数时，必须先对原始输入做有效性门槛（如最小样本量、最小有效时长），不满足时返回显式的 None/Option，禁止让退化输入走完打分逻辑或用 .get(key, 0.0) 之类默认值把'无数据'伪装成数值。（Heuristic scoring functions must return None for absent signal, never clamp empty input into an extreme score） `R-go-ga9bafb`
- [ ] 写重放/验证器时必须在每个记录到的副作用点（derived 事件）排空队列以保真交错，禁止把输入事件批量化后统一 drain；跨两个运行/作用域区分事件归属时必须用位置（cutoff 之后即本侧），禁止用事件 ID 的集合成员判断。（重放/比对时按事件 ID 做成员匹配破坏顺序语义，且重放批量排空队列改变交错顺序） `R-univ-g011c84`
- [ ] 写测试需要临时文件/目录时必须用 tempfile::tempdir() 等语言标准临时目录 API，禁止手工拼 std::env::temp_dir() 再自己清理；写涉及可执行文件名、路径分隔符等平台差异的代码时必须用 cfg!(windows) 或条件编译显式分支，禁止假设 POSIX 命名在所有平台成立。（测试自建固定路径临时目录与平台相关文件名，跨平台 CI 才暴露） `R-rust-g2337bd`
- [ ] 写测试时必须断言行为契约而非实现细节；禁止在没判断过错在哪边的情况下修改测试使其通过。（测试用例与实际实现脱节，修复测试需以验证行为为准） `R-univ-gcc4130`
- [ ] 写'用集合包含/相等判断两条结果等价'的逻辑时，必须让比较键覆盖所有有语义的字段（路径、深度、级别等），禁止在信息可能被截断/剪枝的一侧做包含判定。做'去重/折叠'前必须先确认两侧数据的完整度是对等的。（报告去重按名字比较，忽略深度与截断状态，导致误折叠） `R-rust-g2e9574`
- [ ] 写生成产物（报告/日志/导出文件）的脚本时，必须在同一条命令里显式传入产出该产物的配置，禁止只 echo 路径而不验证文件真的会生成；凡脚本宣告产物路径，必须配一个守卫测试断言该路径存在且内容可解析。（脚本声明产出 JSON 报告却未配置对应 reporter，宣告路径与实际产出脱节） `R-univ-g521636`
- [ ] 写 LLM eval 的 must_contain 断言时必须断言完整规范 token/整句契约，禁止拆成可被无关文本凑齐的独立关键词；同时必须在 prompt 中用'exactly/exact status field'措辞锁定该 token，并加守卫测试保证 prompt 与 eval 引用同一字符串。（断言用松散关键词（UNKNOWN/availability）匹配导致 eval 无法锁定行为） `R-univ-g636307`
- [ ] 写 Git hook 或 CI 脚本时，凡是要在其中再执行 git 命令（含测试沙箱内的 git init/commit），必须先用 `git rev-parse --local-env-vars` 清除继承的 GIT_* 环境变量；禁止假设 hook 子进程的环境是干净的。（Git hook 内运行嵌套 Git 操作时未清除外部注入的 Git 环境变量） `R-univ-g499b7d`
- [ ] 写评测断言时必须以单一事实源生成/比对整张期望清单，禁止在断言文件和校验测试里各手抄一份再用逐项包含的方式弱校验；断言短语禁止用会大面积误配的泛化子串（单词级如 production），必须用可锚定的完整短语或 token。（eval 断言先于被测行为写死，判据短语与实际产出不齐导致评测假绿） `R-univ-g777cca`
- [ ] 写状态类校验（PASS/OK/success）时必须把状态与数值条件（退出码、计数、布尔标志）绑定校验，禁止只校验字段存在与类型而不校验语义一致性；在 Python 中判断整数必须用 type(x) is int，禁止用 isinstance(x, int)。（PASS 状态缺少退出码强校验，非零退出也能标记测试通过） `R-univ-g7da5cd`
- [ ] 写 use 导入时必须只导入当前代码实际引用的类型，禁止'顺手多导几个以防万一'；CI 必须以 -D warnings 运行 clippy。（测试模块导入未使用的类型导致 clippy 警告） `R-rust-g38e8fd`
- [ ] 写测试辅助构造器（noop Waker、空 handler 等）时，必须先查标准库是否已有官方 no-op 实现，禁止手写空 trait 实现来替代。（手写 noop Waker 应用标准库提供的 Waker::noop()） `R-rust-g3ff661`
- [ ] 写'集合 A 必须覆盖集合 B 引用的所有值'这类静态分析时，必须在解引用/追踪 B 的过程中收集沿途经过的所有中间变量与别名，并把它们加入已覆盖集合；禁止只返回最终值而丢弃追踪路径。（依赖完整性检查未将被分析对象自身的组成部分视为已覆盖，导致误报） `R-rust-g508c11`
- [ ] 写测试断言时，期望值必须从测试夹具/被测对象派生（如 $user->id），禁止用硬编码字面量指代运行时生成的 ID、时间戳或 UUID。改测试使其'通过'之前必须先判断失败暴露的是产品缺陷还是测试过时，禁止无条件对齐实现。（测试用魔法常量代替从被测代码生成的真实值，掩盖查询逻辑错误） `R-univ-gd02b05`
- [ ] 写会检查/校验外部输入的脚本时，结果状态必须用单一枚举字段（如 status: 'pass'|'fail'|'error'）表达，所有失败模式都要 try/catch 后归入该枚举；禁止用某个布尔字段（exists/ok）隐式代替错误判定，禁止在统计处用派生条件重推错误。新增失败模式时必须先扩展状态枚举而不是加新的布尔标志。（错误判定绑定单一布尔字段(exists)，无法覆盖多种失败模式导致错误漏报） `R-univ-g7e8291`
- [ ] 写验证/审计流程时，必须把每个有副作用的步骤（起停进程、改结构化文件、跑 oracle）封装成确定性脚本并产出含身份指纹和期望退出码的机器可读记录；禁止把执行机制留在 prose 里让 agent 每次用 shell 即兴拼装。（把验证流程留给 agent 每次即兴执行，而不是固化成确定性脚本，导致证据不可信） `R-univ-gdfe487`
- [ ] 写 Rust 代码时，构造带部分覆盖字段的结构体必须使用字面量语法 + `..Default::default()`，禁止先 `Type::default()` 再逐字段赋值。（用字段逐一赋值代替结构体字面量初始化，触发 clippy::field_reassign_with_default） `R-rust-g3c0686`
- [ ] 写测试断言 Result 必须是 Err 时，禁止用 .expect_err()/.unwrap_err()，必须用 `let Err(err) = ... else { panic!(...) }` 或 matches!，避免给被测类型强加 Debug bound；也禁止为通过测试而给生产类型补 derive(Debug)。（expect_err 隐式要求 Ok 类型实现 Debug，给被测类型强加无谓 trait bound） `R-rust-g566c57`
- [ ] 写测试时必须先从需求/规格推导期望输出，禁止先运行实现再把实际输出复制成断言。当测试暴露现有行为不符合规格时，禁止写'断言 bug 行为'的通过型测试；要么修实现，要么用 xfail(strict=True) 显式标记并附 issue 链接。（测试断言了现有 bug 的行为，把缺陷固化成'预期结果'） `R-univ-gcceb5e`
- [ ] 写测试断言时，涉及身份、租户、站点等系统生成标识的字段必须通过被测 API 动态获取后再比较，禁止在断言里硬编码 None/哨兵/魔法字节值来代表“本地或默认”。（测试断言硬编码 NULL 哨兵值，未随站点身份语义变化更新） `R-python-g350713`
- [ ] 写测试夹具文件内容时，必须用与生产相同的序列化路径（serde 序列化 + 显式换行），禁止手拼带转义的 JSON 字符串字面量；在普通字符串里需要真实换行时写 \n，禁止写 \\n。（测试夹具字符串中转义符写错（\\n 而非 \n），文件内容与真实格式不符） `R-rust-g52cbf2`
- [ ] 写解析/匹配用户源码文本的关键字比较时，必须用 ASCII 大小写不敏感比较（或先统一 normalize 一次），禁止用 == / 字符串字面量直接比较 token 名。写按语言规范定位行列/偏移的代码时，必须使用该语言规范的换行定义（CSS 含 \f 和非 CRLF 配对的 \r），禁止假设输入已被 LF 归一化。（Keyword matching against author-written source must be ASCII case-insensitive and use the language's own line-break defi） `R-univ-g62d0d7`
- [ ] 写 mock/拦截器匹配规则时，必须匹配请求发出的最终 URL（含 baseURL 前缀），并让 URL 与匹配模式从同一常量派生；禁止在两处独立手拼路径字符串。（Mock 拦截正则未包含真实请求的 baseURL 前缀，导致 mock 规则静默失配） `R-univ-g74e47e`
- [ ] 写测试断言查询时必须保证结果确定：要么通过实例 related manager 收窄范围，要么加唯一化过滤/order_by；禁止对可能匹配多行的裸 queryset .filter(...).first() 的结果做精确断言。（测试查询用裸 queryset 过滤时，同条件多行导致 .first() 结果不确定） `R-univ-g8bc680`
- [ ] 写序列/递增类不变量测试时，必须用被测函数的第一个真实输出作基线，禁止用 0 或其他硬编码常量充当 prev/baseline；同时循环次数要与断言覆盖次数对应，避免静默少测首元素。（单调性测试用硬编码 0 作基线，掩盖了首个序列值的真实不变量） `R-rust-g578680`
- [ ] 写 #[cfg(...)] 门控的代码时，必须同时检查它引用/定义的辅助类型、trait 实现是否需要相同门控；禁止只给调用点加 cfg 而让被引用项留在无条件编译中。（测试辅助类型未跟随调用方的 cfg 平台门控，导致非 Windows 平台 dead_code / 未使用编译失败） `R-rust-gad6a52`
- [ ] 写平台专属 FFI/API 代码时必须用 Cargo feature（或对应语言的编译开关）隔离并纳入 CI 矩阵测试；写接收闭包的泛型函数调用时禁止依赖推断，须显式标注闭包参数/返回类型。（平台专属模块默认编译导致跨平台 CI 盲区与泛型推断缺失） `R-rust-g8d0532`
- [ ] 写自动归因/诊断/建议回滚类输出时，必须把启发式结论和实验验证过的结论区分标记（如 proven/unproven），禁止把仅由静态分析推断出的候选直接当作因果结论呈现，或给出不带置信度限定的修复命令。（将基于启发式的归因当作已证明的结论展示给用户） `R-univ-g72a5ff`
- [ ] 写自动验收/判定逻辑时必须区分“存在性断言”与“缺失性断言”，后者不可能提供正向证据，禁止对二者套用同一种证据要求；凡采信模型口头判断的判定必须显式打上 basis 标记供人审计，禁止静默当作强证据。（验收标准里的“不存在性”断言无法用 diff 引文验证，会被误判为 unclear 卡住流程） `R-univ-g07d7dc`
- [ ] 写有实时流+最终报告双来源的状态时，必须保证每个子级实体都有从实时态到终态的结算路径，禁止只结算聚合结果而让子级停在临时态；source/枚举到展示语义的映射必须只写一份并处处复用，禁止在多个函数里各自手写映射。（最终报告只结算聚合结果，从不结算子级记录，留下永久 Provisional 的子项） `R-rust-ge4aa3b`
- [ ] 写测试或工具 spawn '会自己派生子进程' 的外部程序（浏览器、docker、语言服务器）时，必须用 process_group(0) + Drop 中 killpg 清理整组进程，并在 panic 路径验证也能清理；禁止只依赖 kill_on_drop 或 Child::kill 认为进程树已清理。（测试启动的子进程必须在测试生命周期内被清理，kill_on_drop 不覆盖进程树） `R-rust-g818eb0`
- [ ] 写解析外部工具输出的代码时，必须先捕获并提交一份真实的工具输出作为 fixture，测试必须 include 真实样本；禁止凭文档或想象编造样例数据，也禁止在日志裁剪/截断逻辑中丢弃可能含错误信息的行。（解析外部工具的输出前必须先捕获真实样本，禁止凭想象编造 fixture） `R-rust-g01f6ca`
- [ ] 使用 rustc_driver/rustc 接口等不稳定内部 API 时，必须跟随当前工具链版本核对 API 签名，禁止凭记忆套用旧版本的调用形态；升级依赖后必须让所有 target（含 benches/examples）都参与编译检查。（rustc driver API 升级后仍使用已移除的旧 API 调用方式） `R-rust-g3d8a62`
- [ ] 写涉及文件/目录身份的断言或比较时，必须从系统的发现/解析 API 取规范 ID，禁止用原始路径字符串做 === 等值判断；测试涉及路径身份时必须至少覆盖一条符号链接别名场景。（会话身份用原始路径字符串比较，规范化路径与符号链接别名不等导致 macOS CI 挂死） `R-univ-g29022c`
- [ ] 写 fallback/salvage/grace 等兜底路径时，必须复用与主路径相同的验证契约函数，且验证失败必须将结论降级到安全值，禁止只丢弃失败字段就放行依赖它的主判定。凡是"证据被丢弃"时，必须追问：主结论失去证据后还成立吗？（Fallback/salvage 路径必须重新执行主路径的验证契约，而不是放行原判定） `R-univ-gfd277e`
- [ ] 写基于封闭枚举的过滤/准入谓词时必须用白名单（matches! 正向列出允许项），禁止用 `!matches!` 黑名单取反。写任何『存活/超时/截止』类目标时必须用相对 tick/相对偏移从起点计时，禁止绑定绝对日历值或依赖外部换算配置。（领域谓词用排除列表（!matches! 黑名单）且时间目标绑定绝对日历值，新枚举值/配置变化静默破坏模拟逻辑） `R-rust-gc5b6cf`
- [ ] 写序列/顺序验证正则时必须把完整序列的每一步都放进链中，禁止只挑部分元素用 .* 连接充作顺序检查；生成后必须逐一核对链中元素集合与逐项存在性检查的元素集合完全一致。（验证序列性/有序性时只做子串存在检查，漏检顺序错误） `R-univ-g50309b`
- [ ] 写测试调用外部命令/子进程时必须先断言退出状态（status.success() / returncode == 0），禁止只断言 stdout 内容；空输出必须能证明是'正确的空'而不是'失败的空'。（子进程测试只断言输出内容，不断言退出状态，命令失败时静默通过） `R-rust-g691e9b`
- [ ] 写文档或注释引用代码路径/外部仓库 URL 时，必须优先指向稳定标识（crate 名、符号名），确需文件路径则必须有 CI 校验其存在；禁止在重构/移动文件时只改代码不动文档，必须全局搜索旧路径字符串。（文档中硬编码的仓库路径和 URL 在代码/仓库迁移后失效） `R-rust-g52d2b0`
- [ ] 写测试替身（fake/in-memory impl）时必须复用真实实现的共享规则函数，禁止在替身里重新手写一份等价逻辑；新增或修改接口行为时必须同步更新替身并跑跨实现的 parity 测试，禁止只跑替身路径就宣布通过。（手写内存版测试替身（TestQueue）与真实实现语义漂移，测试全绿但验证失真） `R-rust-g54a505`
- [ ] 写 Rust crate 级 lint 配置时必须包含 `#![allow(unknown_lints)]` 作为工具链升级的兜底，且逐条 allow 时必须附上原因注释/issue 链接；禁止在无 unknown_lints 兜底的情况下对 nightly 工具链使用大面积 deny/warn。（Nightly rustc lint 回归导致 CI 全红：deny 名单对工具链升级零防御） `R-rust-gbefefd`
- [ ] 写守卫/断言的汇总值时，必须让聚合的输入集合与守卫语义范围一一对应，禁止为"完整性"顺手多 chain 一个来源；写测试 fixture 时必须从规格（下游真正的拒绝逻辑）推导边界，禁止从实现代码复制同样的遍历范围。（Guard 的输入集合与它的语义范围不一致：汇总统计了 release_shards，但拒绝逻辑和下游只看 debug_shards） `R-rust-g9ebaa1`
- [ ] 写临时目录脚本的 trap 时，必须先装 EXIT trap（保留 $?）再把每个信号 trap 成 exit 128+N，禁止先 mktemp 后装 trap；写访问 $HOME/用户配置的测试时，必须在沙箱内显式构造完整的 fake home，禁止让被测代码读到真实机器的用户文件。（测试脚本未隔离 $HOME 且 trap 在 mktemp 之后安装，导致依赖宿主机文件、信号泄漏临时目录） `R-univ-g9481a6`
- [ ] 写 doc comment 中的示例代码时，必须把它当作会编译的真实代码（异步示例显式挂 runtime、返回类型用 crate 的 Result、调用当前真实 API）；禁止在重命名/改签名时只改实现不改文档示例。（文档示例中的 async 代码缺少运行时且与真实 API 脱节） `R-rust-g1f4b4b`
- [ ] 处理包含多个修改目标的请求时，必须把每个目标枚举为独立条目并要求逐项返回选区或缺失说明，禁止压缩成单个摘要字段或用空串/首条匹配代替全部匹配。任何'整周/整月'等时间间隔断言必须先经确定性算术工具验证并显式检查余量非零即拒绝，禁止模型心算；且验证必须在真实执行链路中原生重放，禁止以只读定位单次通过替代。（批量编辑请求被压缩成单个最显著目标，且日期断言无算术验证） `R-univ-g33f86a`
- [ ] 写'不得留下副作用'的守卫测试时，必须断言状态输出的完整期望集合（如 git status --untracked-files=all），禁止用 filter 白名单豁免被测产物本身。写会产生多步副作用的操作时，必须按数据依赖排序（先写文件、后写覆盖它的忽略规则），禁止顺序随意。（测试断言过滤掉了它本该覆盖的产物，且忽略文件的创建时机晚于被它应掩盖的写入） `R-rust-g255c8c`
- [ ] 写任何代码修复时，必须在提交前跑一次编译/类型检查并确认通过；禁止提交包含语法错误或未验证的 diff。生成代码涉及 dbg!/print 时，禁止对非 Copy 值按值传参（应传引用），并在产出后逐字校验 token 是否损坏。（修复提交本身无法编译：手改代码产生损坏 token（7time），最终只能整体回滚） `R-rust-g75de5f`
- [ ] 写嵌入文档/教程/测试的可执行命令时，必须用显式 flag 钉死期望语义，禁止依赖工具默认行为或自身环境的观察结果来隐含断言输出。（教学/演示内容中的命令依赖工具默认行为，未显式声明结果语义） `R-univ-g313ebe`
- [ ] 写测试时禁止裸调用 set_current_dir / chdir 等改变进程全局状态的 API，必须用 RAII/Drop（或 try/finally）守卫保证恢复；写代码读取 fixture 或相对路径资源时必须基于编译期/源码锚定的绝对路径（如 CARGO_MANIFEST_DIR），禁止依赖进程当前工作目录。（测试修改进程 CWD 后不恢复，且 fixture 路径依赖当前工作目录） `R-rust-g52765b`
- [ ] 写进程清理/测试 teardown 逻辑时必须以启动时记录的 PID（$! / wait）为准；禁止按猜测的进程名叠加 pkill -x 行，进程名只能取自实际启动命令或 unit 文件。（测试清理脚本按猜测的进程名 pkill，杀不掉或误杀目标进程） `R-univ-ge4c76d`
- [ ] 写 shell 中停止进程的命令时，pkill/pgrep 必须加 -x 精确匹配进程名，且必须先确认目标的全部入口名（含 .py 等解释器后缀变体）逐一覆盖；禁止裸 pkill <name> 当作精确名使用。（pkill 按模式模糊匹配进程名，必须用 -x 精确匹配并覆盖所有入口名） `R-univ-gd0c33d`
- [ ] 写快照/黄金文件测试时必须先归一化所有非确定字段（浮点取固定位数或用容差比较，时间戳/随机值打桩）；禁止对含浮点数或环境相关值的输出做逐字节 cmp/diff/字符串相等断言。（快照测试直接逐字节 cmp 含浮点数的输出，未归一化精度导致脆弱比较） `R-univ-gd1905e`
- [ ] 写测试断言时必须让期望值引用与被测代码同源的常量/变量，禁止在测试中手抄实现里的路径名、事件名等字符串字面量。（测试期望字符串与被测系统的路径/标识硬编码漂移） `R-univ-g6a10eb`
- [ ] 写 pkill/kill 清理脚本时必须只针对确认存在的精确进程名（先 pgrep 验证），禁止凭猜测追加多个候选进程名；pkill 后若依赖后续退出码，禁止忽略 pkill 对 wait 时序的影响。（pkill 双进程名冗余：pkill -x aminer 误杀不存在的同名目标并掩盖真实退出码） `R-univ-gb3c06b`
- [ ] 修改任何函数/命令/接口签名时，必须同步更新所有以字符串形式硬编码调用它的测试脚本和文档；禁止只改实现不改引用点就提交。（测试脚本中的接口调用未与被测 API 签名同步更新） `R-univ-g45c8d7`
- [ ] 写测试轮询/等待超时时必须给足数量级余量（≥ 预期耗时的 10 倍），禁止用刚够本机通过的紧巴巴常数；超时只用于防挂死，不得让正常流程贴着它跑。（测试轮询超时阈值过短，把慢环境当成了 bug） `R-rust-g21be4e`
- [ ] 写测试轮询循环时必须用真实时间 deadline（Instant/timeout）判断超时，禁止用递减计数器当'熔断'；循环体内每次迭代必须 sleep 或 yield，禁止忙等。（测试轮询用递减计数器当熔断，忙等且不依赖真实时间） `R-go-g240d5a`
- [ ] 写修改或读取进程级状态（env vars、cwd、全局配置）的测试时，必须通过共享互斥锁序列化，禁止让多个并行测试同时触碰同一进程全局状态。写带时间上界的异步断言时，必须以内部轮询/重试周期的倍数设上界（至少 2-3 个周期），禁止用理想路径耗时做超时阈值。（测试中的进程级环境变量与宽松超时断言导致并行测试套件偶发失败） `R-rust-g554b7a`
- [ ] 写 #[cfg] 平台守卫时必须列出全部不支持的目标（用 not(any(...)) 组合 OS 和 target_arch），禁止假设"排除一个 OS 后其余平台都成立"；新增编译目标时必须让该目标真实跑一次 cargo check/test，禁止只依赖本地 native CI 变绿。（跨目标编译的平台条件遗漏：cfg 守卫只按 OS 写，未覆盖新 target（wasm32）） `R-rust-g001cae`
- [ ] 写测试修复时必须先判定失败属于哪一层（生产逻辑 vs 测试数据 vs 环境配置），禁止为了消掉红测试而向生产代码添加仅服务于测试的行为（如归一化、容错、特殊分支）；凡 fixture 依赖文件字节内容，必须在 .gitattributes 显式钉死 eol。（在运行时打补丁修复本应属于测试环境/仓库配置的换行符问题） `R-univ-gb83051`
- [ ] 写测试断言时必须只依赖被测接口的文档化契约，禁止对依赖库的内部缓冲/计数/顺序等实现细节做精确相等断言；凡涉及第三方实现的可观测副作用，改用区间或不变量断言。（测试对底层读取器的消费字节数做了过度精确断言） `R-rust-g793af1`
- [ ] 写浮点往返/相等断言时必须用 to_bits 比较 or NaN-aware helper，禁止直接用 ==；修测试失败时禁止加入任何使断言恒真的条件（true ||、if false 之类），绿灯必须来自真实的验证路径。（浮点 mirror 测试忽略 NaN 语义，且断言被写成恒真的 true || ... 使测试失效） `R-rust-gd7384f`
- [ ] 写修复时必须让失败的测试恢复有效断言并保留；禁止用 describe.skip、哑断言 expect(true).toBe(true) 或删除测试来让构建通过。（用 describe.skip 哑测试换取构建通过：修 bug 时把失败的测试删掉而不是修好） `R-univ-gbb4626`
- [ ] 修 lint 时只允许机械性、语义不变的改动；禁止删除或 skip 测试文件/用例来消除报错，废弃测试必须单独提交并在描述中给出理由。（借 'fix lint' 之名删除测试文件和跳过测试，用清理掩盖覆盖率的流失） `R-univ-g52e9ae`
- [ ] 写交互状态测试时必须先把被测状态驱离默认值并断言偏离成功，再执行被测交互；禁止只用与初始渲染相同的值做断言（这种断言恒真，测不出任何回归）。（测试只在默认状态下断言，等于什么都没测） `R-univ-gb10670`
- [ ] 写验证/CI 检查时必须只校验可机器判定的事实（结构化数据、schema、文件存在性等硬契约），禁止对自由格式文本做 includes/正则式启发式判定并以此产生 pass/fail 状态；宁可不做这个检查，也不要加一个只会产生 skip/warn 噪声的假检查。（验证流水线中基于脆弱正则/字符串匹配的启发式检查只会产生噪声并被删除） `R-univ-g726299`
- [ ] 写多阶段 agent/流水线时，阶段间必须传递文件路径或产物键并让下游自己去读，禁止把上游返回的 text 快照当作实现内容塞进 prompt；给 agent 加 schema 输出前必须先确认所选 runtime 支持结构化返回，禁止对不支持 schema 的 runtime 强加 schema 且无重试。（Pipeline 阶段间传 text 快照而非落盘产物，且验证者读不到真实文件） `R-univ-gcccab1`
- [ ] 写启动子进程的测试代码时必须实现超时（spawn + try_wait/deadline + kill），禁止裸用 .output()/.wait() 无限期阻塞；当测试共享 daemon、端口、HOME 等全局资源时必须加 #[serial] 或等效互斥，禁止依赖'按顺序跑就没事'。（集成测试子进程必须带超时，共享外部状态（daemon/env）的测试必须串行化） `R-rust-g9a92f7`
- [ ] 写解析或统计 Markdown 等结构化文本的脚本时，必须先用小型状态机处理围栏代码块和标题块归属，再把内容交给正则；禁止对整文件直接 grep/regex 计数并假设匹配次数等于真实条目数，禁止在多个脚本里复制同一解析逻辑。（对结构化文档（Markdown）做计数时用全文 grep 正则，忽略了 fenced code block 和语义归属） `R-univ-gae0f5d`
- [ ] 写'无进展则放行/跳过'类守卫时，必须枚举全部进展信号源并全部接入判定，禁止只用单一代理指标；读取带语义的计数/状态文件时，缺失或解析失败必须返回合法值域之外的哨兵（-1/null/Option），禁止用 0 兜底。（进度判定只用单一代理指标，且把'无历史状态'与'状态为0'混为一谈） `R-univ-ge22187`
- [ ] 写 CI 安装系统依赖时必须把系统包名视为随发行版版本可变的输入：要么固定 runner OS 版本，要么用探测/条件回退；禁止在 ubuntu-latest 等滚动镜像上硬编码发行版包名。（OS 升级后 apt 包名变更导致 CI 安装依赖失败，需用版本探测而非硬编码包名） `R-univ-g983fd3`
- [ ] 写跨平台测试夹具时必须把平台差异收敛到单独的辅助函数或用跨平台可执行体，禁止在通用夹具里写死平台专属 API；修平台兼容问题时禁止用 #[cfg] 静默跳过测试，屏蔽必须用 #[cfg_attr(..., ignore)] 加 TODO 并让 CI 报告跳过数。（E2E 测试硬编码 Unix shell 与 chmod 0o755，Windows 上不是修复兼容而是用 #[cfg(not(windows))] 静默跳过几乎全部测试） `R-rust-g1d4dde`
- [ ] 写跨平台测试时必须让每个平台分支都能确定性达成测试前提（如 '必然失败的命令' 用 cmd /c exit 1 或 false），禁止对错误消息的具体文案做 contains 硬断言——错误文案是实现细节不是 API 契约，断言失败状态/错误类型即可。（跨平台测试写成单一平台断言：脚本命令与错误文案假设了 Unix/Windows 之一） `R-rust-g1630a2`
- [ ] 在编写或保留测试时，必须确保每个测试对应至少一个实现缺陷（最好是通过变异测试或缺陷植入进行验证）；禁止编写期望值是从被测代码的输出中直接复制的测试——此类测试是死的且无用的。在删除测试时，必须同步更新每一个引用它们的文档、README 和头文件声明。（通过变异测试（mutation testing）发现死测试：若断言（assertions）在任何植入缺陷下均不会失败，则该测试毫无价值） `R-univ-gbb1841`
- [ ] 写测试/评估脚本时必须显式注入被测程序读取的所有配置路径并指向临时目录，禁止默认读 $HOME 下的真实用户配置；脚本要在多平台跑时禁止直接调用 GNU 专有命令（timeout 等），必须封装可移植 wrapper。（评估脚本依赖宿主机环境：用户配置泄漏、平台命令不可移植、测试在仓库自身目录运行） `R-univ-g316460`
- [ ] 写全文件类 linter（editorconfig、whitespace、CI 校验）的调用时，必须从仓库根目录扫描并把例外收进该工具自身的 exclude 配置；禁止照抄其他语言限定型工具（ruff/mypy/eslint）的窄路径参数。（Lint 工具被限定到 Python 包路径，导致根目录与 .github 下非 Python 文件全部漏检） `R-univ-g7f7d49`
- [ ] 写测试或 fixtures 涉及时间时，禁止把任何'未来日期'写成绝对字面量；必须用相对时间（now + timedelta）或断言区间/非空，且同一日期不得在多处独立硬编码。（测试断言中硬编码绝对日期会随时间自然过期） `R-univ-g47e593`
- [ ] 在字符串模板里拼接 shell 命令时，写完每个 flag 必须显式核对 flag 与参数之间有空格；禁止把 `-q` 这类短 flag 与紧随其后的参数写成一个粘连 token。（shell 命令字符串中缺少 grep 模式与参数间的空格导致匹配失败） `R-univ-g765e5b`
- [ ] 写指向仓库内部文件的硬编码 URL 时，必须在提交前验证目标文件当前真实存在（ls/API 校验），禁止凭旧记忆或从其他文件复制链接后直接沿用；包/目录被移动或重命名时，必须同步把文档中的路径字符串纳入搜索替换范围。（文档外链随包重命名失效：硬编码仓库路径的链接必须纳入链接检查） `R-univ-g4ffe7d`
- [ ] 写需要等待内部状态迁移的测试时，必须基于被测对象自身的时序参数或轮询条件来确定等待长度，禁止用任意魔法数字（迭代次数、固定 sleep）赌时序。（测试等待用魔法迭代次数，未按状态生命周期长度等待） `R-rust-g490f29`
- [ ] 写 CI workflow 时必须把脚本用到的每个工具/依赖显式安装（或通过一条包管理器命令引入全部 dev 依赖），禁止假设 runner 环境已包含本地开发机上的任何包。（CI workflow assumes preinstalled validation dependencies） `R-univ-gad19b7`
- [ ] 写 Rust 文档示例代码时必须为不打算真实执行的片段显式标注 no_run（或 ignore）；禁止让演示性代码块默认参与 doctest。（Rust doc 示例代码块默认会被 doctest 执行，纯演示片段必须标注 no_run 或不写语言标签） `R-rust-gf20700`
- [ ] 写多尝试/fallback 验证循环时必须收集并分类每一次尝试的错误，禁止只保留最后一次的 stderr。写'宽容跳过'启发式时必须先检查不可辩驳的硬错误码，禁止让形状/文本匹配有否决真实错误的能力。（Checker kept only the last error, letting a fallback attempt's parse error mask the real type error） `R-python-gfb1750`
- [ ] 写文档/教程里的代码示例时必须用锚点 include 引用可编译的真实源码，禁止手抄整段代码形成第二副本；确需裁剪时必须显式注明与源码的差异。（文档手抄代码副本随源码漂移，应改用锚点 include 单一来源） `R-rust-g0d4a5c`
- [ ] 写重试逻辑时必须按错误语义类别（如'对端连接中断'）枚举所有可能的 ErrorKind/errno，禁止只匹配最常见的单一错误类型就当作完备。（Loopback 测试只重试 ConnectionReset，遗漏其他连接中断错误类型） `R-rust-ge9941b`
- [ ] 写测试中涉及回环网络、端口、文件系统等环境性 I/O 时，必须对所有瞬态错误类型（Reset/Aborted/BrokenPipe/Timeout）统一重试并加入退避 sleep，重试上限要按最差环境（高负载 CI）取值；禁止仅针对本地见过的一种错误种类、以本地频率推断的小次数做重试。（Loopback 测试重试次数上限过低且重试间无退避，偶发失败被本地绿灯掩盖） `R-rust-g0ce8b9`
- [ ] 写给 LLM agent 的工具使用指引时，必须为'输出不可截断/不可过滤'这类契约配上显式 WRONG/RIGHT 对照和禁止性语句，禁止只写正向描述期待 agent 自行推断。（LLM agent 通过管道截断/过滤工具输出导致上下文不完整） `R-univ-gfd2507`
- [ ] 写测试或新模块时必须只导入当前代码实际引用的符号，禁止'预留性'导入可能用到的 API；提交前必须运行 linter 并清零警告。（测试代码引入未使用的导入只为'可能用到'，被 linter 拒绝） `R-rust-ga1092f`
- [ ] 写针对压缩/编码响应的测试时，必须先确认测试客户端对 body 做了哪些隐式转换，只解码一次；禁止把客户端返回的 body 直接再喂给解压/反序列化函数。（测试断言压缩响应时忽略了 HTTP 客户端已自动解压 body） `R-univ-gc443dc`
- [ ] 写需要文件系统的测试时，必须用语言标准临时目录工具（tempfile::tempdir / t.TempDir() / tempfile.TemporaryDirectory），禁止在 temp_dir 下拼固定名字符串并手动 create/remove 目录。（测试用固定名临时目录代替 tempfile，导致并行/残留冲突） `R-go-gee0d92`
- [ ] 为某个集合/容器类型实现序列化或 schema trait 时，必须先枚举同族所有变体（有序/无序、去重策略、包装类型）逐一实现，禁止只覆盖需求里点名的那个类型。凡新增类型族成员，必须附带断言其行为/schema 与基准成员一致的守卫测试。（JSON Schema 只为一种集合类型定义，忽略了其他等价集合类型） `R-rust-g4b7492`
- [ ] 写集成测试时必须让请求的目标地址与被测规则/绑定配置引用同一个字面地址常量，禁止一边写 localhost 一边写 127.0.0.1 并假设二者等价。（测试用 URL 与被测服务器地址必须指向同一 host（localhost vs 127.0.0.1）） `R-python-ge05298`
- [ ] 写快照/黄金文件测试时必须确认被断言内容完全确定；禁止对包含版本号、时间戳、路径等动态字段的输出使用固定快照，改用模板/参数化断言注入变量上下文。（快照断言含动态字段导致快照失效，应使用带上下文的模板断言） `R-rust-g120c04`
- [ ] 写'给产物加前缀/标记'的变换时，必须在测试中用真实解析器重新加载变换结果并断言关键字段；禁止只断言标记字符串出现在文本中。（前缀注入破坏目标格式：只断言'前缀存在'而不验证变换结果仍可被解析） `R-univ-ga1487c`
- [ ] 写 Rust 测试断言时必须优先用 assert_eq!/assert_ne! 携带期望值，禁止对 is_empty()、比较结果等布尔表达式裸用 assert!；改这类 lint 报错时保持测试语义不变，只提升断言表达力。（用 assert!(x.is_empty()) 断言空集合时丢失了'具体期望值'信息，应改写为 assert_eq!） `R-rust-g670a23`
- [ ] 写评估/基准集时必须在观察到任何失败之前生成并哈希封存（seal-then-fix 时间顺序），禁止在修复 commit 之后补造号称'held-out'的测试样例来验证该修复。（Held-out 测试集必须在知道失败案例之后、修复之前封存，否则评估就是自欺） `R-univ-gc8177b`
- [ ] 写评估/盲测集时，必须先封存用例再改实现，禁止由知道实现或修复清单的同一作者在同一 commit 里生成并 seal 测试集。（Held-out 测试集由知道实现细节的人 seal，封锁与修复同 commit 发生，失去盲测效力） `R-univ-g651705`
- [ ] 写递归测试数据/fuzz 输入生成器时，必须保证每层最多一个递归分支、其余槽位用定长内容，并在生成前断言输出规模有可推导的解析上界；禁止在循环体内无条件递归或用未经推导的线性公式估算缓冲区容量。（递归测试数据生成器每层多个递归子节点导致输出指数膨胀与容量低估） `R-rust-gf3f8cb`
- [ ] 写权威检查/对比类逻辑时必须让文件系统遍历的每个错误（read_dir、entry、metadata）成为带路径的一等结果并触发"无法判断"拒绝，禁止用 ok()/unwrap_or_default()/flatten() 把错误吞成空集。（目录遍历把 I/O 错误当空目录，产生假"需求丢失"报告） `R-rust-g584898`
- [ ] 写测试夹具/fixture 初始化 struct 时必须使用 Default::default() 加 .. 更新语法（或构造函数），禁止手写全字段字面量；给 struct 加字段时必须全局搜索该类型的所有字面量初始化点（含 tests/mod tests）。（给 struct 新增字段时遗漏测试夹具里的字面量初始化） `R-rust-g36d9e0`
- [ ] 写 mock/stub/fake CLI 时，必须先确认宿主程序通过哪个参数或 fd 获取其状态信号（日志文件、退出码、标记行）并对齐，禁止只写到 stderr/stdout 就完事；替身必须显式处理宿主会传入的 `--` 等分隔符语义。提交可执行脚本时必须验证 git 中的 file mode 为 100755。（Mock CLI 必须精确复刻真实 CLI 的可观测契约（-E 日志通道、-- 分隔符），否则 demo 录制/集成测试静默失真） `R-univ-g546035`
- [ ] 写按事件分支的 CI workflow 时，必须为 workflow_dispatch（及 schedule 等）显式补检出目标 ref 的步骤，禁止假设 runner 已停在要校验的代码上。写文件类型过滤时，禁止在多个位置各写一份扩展名白名单——收敛为单一常量/函数。（PR-check workflow 只认 .yml 且 workflow_dispatch 不检出 PR 代码，手动触发的 CI 校验的是旧代码） `R-univ-g072c1c`
- [ ] 写包装/转发到带调用位置上报（#[track_caller]、Location::caller、panic 位置）的公共 API 时，必须给包装函数加 #[track_caller]，禁止让它静默丢失调用者位置；为某个 cfg 特性添加测试时，必须确认 CI 对包含该测试的每个 crate 都启用该 cfg 并实际编译运行。（包装 spawn 的公共 API 缺少 #[track_caller]，导致调用位置归因到库内部） `R-rust-g79af85`
- [ ] 写'在容器集合中查找再操作'的代码时，必须把查找命中的目标容器身份（id/句柄/引用）与查到的数据一起返回，并在操作时使用该容器身份；禁止只返回数据再用查找起点/当前对象去操作。泛化规则：find_map/find 的闭包里一旦命中，应返回 (owner, value) 而非裸 value。（查找目标与作用目标分离：找到了父 span 的字段却 record 到子 span 上） `R-rust-g30b558`
- [ ] 写提前终止/短路逻辑（fail-fast、early return、break）时，必须把它嵌套在『触发条件成立』的分支内部，禁止把终止动作写成与结果判定平级的独立语句。（fail-fast 提前返回未与失败判定放在同一条件分支，导致通过的测试也中止运行） `R-rust-gbe507d`
- [ ] 写解析器/查找函数时必须区分『未找到』(Ok(None)) 与『找到但非法』(Err)，禁止用统一空值或仅 warn 来吞掉格式错误；解析失败必须带位置信息（文件/行号）向上传播。（容错解析器把格式错误的输入静默降级为警告/空结果） `R-rust-ge68756`
- [ ] 写 rustdoc 示例时，禁止对可编译/不确定能否编译的代码块标注 compile_fail；只有演示真实编译错误时才用它，展示性代码默认用 ```rust，刻意跳过检查用 ```ignore 并注明原因。（文档示例被错误标注 compile_fail，实际可编译导致 doctest 失败） `R-rust-g14f3f5`
- [ ] 写 Python（尤其是代码生成器里输出的 Python 模板）做布尔组合时必须用 `and`/`or`，禁止用 `&`/`|` 代替，除非操作数显式是 int/bool 位运算语义；不要给 bool 条件附加冗余的长度/非空检查再拼接。（生成 Python 代码时用 & 代替 and 导致布尔逻辑因运算符优先级而错乱） `R-python-g9ad168`
- [ ] 写代码生成器/模板字符串时，必须把生成的目标语言代码当作可执行产物在 CI 里实际运行验证，禁止只做字符串快照对比就认为正确；引用外部库 API 时必须核对真实的调用方式（实例方法 vs 类方法）和类型名是否存在。（生成代码模板时把语言语义当文本拼凑，未实际执行验证（datetime.strftime 误用）） `R-python-ga5b663`
- [ ] 写格式化类 commit 时必须让 diff 与工具输出完全一致且不包含任何语义变化；禁止用 fmt/style/chore 标题包装未验证的功能或修复改动。（格式化提交以 fmt 之名混入语义改动） `R-univ-gf0d003`
- [ ] 写 Rust 测试时必须为每个 unsafe 块就近加 #[allow(unsafe_code, reason = "...")] 和 SAFETY 注释，禁止假设测试代码豁免 unsafe lint；写 map(...).unwrap_or(默认值) 判定布尔时改用 is_ok_and/is_some_and。（Rust 2024 strict unsafe_code lint：测试中的 libc/set_var unsafe 调用必须带局部 allow(reason) 而不是等 CI 报错） `R-rust-g9cd5cd`
- [ ] 写基于 spawn/exec 的探测或健康检查时，必须按 io::ErrorKind 区分瞬时错误（ETXTBSY 等自愈错误）与永久错误（NotFound/EACCES），只对瞬时错误做有界重试；禁止把'任何 spawn 错误'直接折叠为'目标不可用'。写测试中并行写+spawn 临时可执行文件的代码时，必须预期 Linux ETXTBSY 并让被测函数处理它，禁止只靠 macOS/单线程跑通就认为正确。（把瞬时性 spawn 错误（ETXTBSY）当作最终失败，导致探针在并发环境下误报工具缺失） `R-rust-g687035`
- [ ] 写 spawn/exec/探测可执行文件的代码时，必须区分瞬时错误（如 ETXTBSY/ExecutableFileBusy）并做有界重试，禁止把任何 spawn 错误一律当作'工具不存在/不可用'的最终结论；写'写完文件立刻 spawn 它'的测试时，必须假设 Linux 会报 text file busy。（把 spawn 的 ETXTBSY 当作工具缺失：探测/执行可执行文件时必须区分瞬时 busy 错误） `R-rust-g2c0eec`
- [ ] 写 fuzz/测试基础设施时必须验证检测器本身已启用（sanitizer/coverage/strict mode），禁止把'本地全绿'当作有效信号；引用外部命令的文档必须与实际构建配置逐字对齐。（Fuzz target 默认构建缺少 sanitizer 特性，导致 fuzzer 实际检测不到内存错误） `R-rust-ga6c7e3`
- [ ] 写 Haskell 列表组装时，若第一项是单个已知元素，禁止写成 `[x] ++ rest`，必须用 `x : rest`；组装'固定头 + 可选尾'优先用 cons 而非 `++`。（避免用 `++` 拼接可能为空的单元素列表，改用 cons `:`） `R-univ-g4faff5`
- [ ] 写 LLM prompt 模板时必须把分隔符/关键词抽成命名常量或资源文件，禁止在字符串字面量里手打 'Input'、'Response' 这类语义标记；拼写难辨的词（l/I、O/0）禁止裸写。（Prompt 模板中的关键词拼写错误（lnput→Input）静默破坏 LLM 指令解析） `R-univ-g683eed`
- [ ] 写条件测试时，前置条件不满足必须显式标记 skipped/ignored，禁止用 early-return 让测试静默通过；禁止在测试断言里硬编码环境特定标识（接口名、路径、端口），必须从环境动态枚举；禁止在 CI 里用环境变量开关反向强制打开测试。（环境变量门控测试在 CI 中静默跳过，制造虚假绿灯） `R-rust-g261859`
- [ ] 写文件格式生成器时，encoding/charset/Content-Type 等声明必须从实际写出时使用的编码参数派生，禁止硬编码常量到拼接的文本里；无法保证一致时宁可省略该声明。（硬编码的 XML encoding 声明与实际字节编码不一致） `R-univ-g4798b7`
- [ ] 调用任何函数前必须核对当前签名（尤其测试/fixture中），禁止凭旧示例或惯性传参；写 #[cfg(...)] 条件编译的代码时必须确认该目标平台会在 CI 中执行 cargo check/clippy --all-targets，禁止只依赖本地平台验证。（Test fixture passes stale parameter type (PathBuf) after API signature changed to Command） `R-rust-gb4dc35`
- [ ] 写测试 stub/fake 脚本时，必须按被调函数签名构造它要求的类型（如 Command::new 包装 PathBuf），禁止把原始路径/字符串当作进程句柄传入；给带 #[cfg] 门控的测试代码时，必须本地跑 --all-targets 编译检查，禁止只跑默认目标。（测试辅助脚本未包装为 Command 就传入期望 Command 的 API） `R-rust-gbf2ceb`
- [ ] 写示例、demo、fixture 时必须保证引用的每个数据文件已提交、类型已声明、语法与当前版本一致，且必须有一条 CI 任务实际执行它们；禁止因为'只是示例'就跳过可执行验证，禁止用隐性 allowlist 掩盖未知失败。（示例/fixture 引用了仓库中不存在的数据文件，且无 smoke 测试兜底导致长期腐坏） `R-univ-g66de7b`
- [ ] 写 CI 安装/构建步骤时必须复用项目声明的完整依赖集（extras、dev-dependencies、lockfile），禁止照抄最小安装命令；新加依赖到 extras 时必须同步检查所有引用该 extras 的 CI job。（CI 中安装包时遗漏 extras，导致 dev 依赖在流水线缺失） `R-univ-gf8635c`
- [ ] 写涉及字符串字面量的语义比较（去重、映射、等价判断）时，必须先按语言/格式规范解码转义序列再比较，禁止直接使用源码原始 token 文本或 raw slice 作为比较键。测试用例必须覆盖转义形式（\uXXXX、代理对）与未转义形式等价的场景。（比较字符串键时使用原始 token 文本而非转义解码后的语义值，导致重复键漏报） `R-rust-g21e053`
- [ ] 写"临时切换可变状态后恢复"的代码时，必须在修改前保存原始值并在 finally/作用域结束时恢复该快照；禁止从容器取第一个元素、硬编码或重新推导默认值来"还原"。对遍历顺序敏感的集合（HashMap、BTreeMap 排序差异）尤其禁止用 `.values().next()` 当默认。（临时切换可变状态后用"容器第一个元素"当作默认值恢复，而非记录原始值） `R-rust-g89857a`

## testing, ui
- [ ] 写元素查询/等待/计数这类语义定位时，必须复用同一个 lookup 实现作为唯一入口，禁止在任何调用点内联手写 querySelector 或其他简化副本；重构返回值契约时必须同步修改所有读取端并用精确比较（== Some(true)）而非 unwrap_or 默认值掩盖形状变化。（语义定位器绕过 shadow DOM / iframe：每个查询入口都要走同一套 lookup 实现） `R-rust-g7f01c8`
- [ ] 写浏览器自动化或任何跨边界异步动作时，必须在返回前用确定性条件（rAF+宏任务 settle、事件循环 flush）确认页面/消费者已处理完副作用，禁止把传输层 ack 或固定 sleep 当作'已完成'。同时禁止把返回 Promise 的 wait 谓词当真值立即判定。（输入动作在浏览器确认分发后即返回，未等页面跑完事件排队的宏任务） `R-rust-g2cce7e`
- [ ] 写浏览器自动化/远程驱动的键鼠模拟时，必须区分'运行控制端的平台'与'目标浏览器的平台'，平台相关行为永远以目标平台为准；禁止假设合成输入事件（CDP dispatchKeyEvent、Playwright keyboard 等）会自动携带 OS/浏览器原生命令语义，需要 select-all、copy 等原生命令时必须显式传递 commands 等参数。同一能力在新入口实现前，先检索旧入口是否修过同类问题。（CDP 键盘模拟时按代码运行平台而非目标平台选修饰键/编辑命令） `R-rust-g0f50bf`
- [ ] 写捕获/读取类操作（截图、导出、dump）时必须选择不改变被测对象可观察状态的实现路径，禁止通过 resize 视口、注入全局样式等有副作用的方式间接实现裁剪；涉及浏览器 clip/viewport API 时必须先查 layoutMetrics 判断 clip 是否在可视区内。（元素截图通过扩大视口实现越界裁剪，触发 resize 重绘导致捕获空白） `R-rust-g0b28bc`
- [ ] 写点击/交互可达性检查时，必须以「事件实际接收者是否与目标有激活关系（自身子树或关联 label）」为判据，禁止用几何祖先包含或自身 bounding box 非零来推断可点；自动化动作上报成功前必须回读目标状态（如 checked）确认生效。（自动化点击对 0x0 隐藏控件误判可点：祖先命中当作投递成功，且不回退到可见 label） `R-univ-ga74ab3`
- [ ] 写任何元素状态谓词（enabled/checked/visible）时必须同时覆盖原生属性和对应 ARIA 属性（aria-disabled/aria-checked/aria-hidden），且禁止在不同引擎或调用路径上各自内联一份语义判断——必须收敛为一个共享谓词并用契约测试锁定每条路径都调用它。（启用状态谓词只查原生 disabled，忽略 ARIA 无障碍状态） `R-rust-g23a53b`
- [ ] 写 hit-test/命中归属判定逻辑时，必须先把命中结果归一化为真实 Element（处理 CSSPseudoElement、shadow host 等非普通节点再比较归属）；禁止把 DOM 探针返回的任何节点直接当作普通 Element 参与 contains/祖先判断。（点击遮挡检查把元素自身的伪元素当成外来遮挡物） `R-univ-gd7ed56`
- [ ] 写注入浏览器/环境的判定与交互脚本时，必须枚举引擎可能返回的所有节点类型（伪元素、shadow root、跨 frame）并在不识别时 fail-closed；禁止用源码子串断言代替真实调用行为测试，禁止对语义属性（aria-*）只检查 DOM property。（浏览器自动化 DOM 判定脚本未处理伪元素/隐藏控件/aria-disabled 等边界 DOM 形态） `R-rust-ga67631`
- [ ] 写 Angular 动态组件/命令式 DOM 时，必须把 ViewContainerRef 锚在模板内的 ng-container 上（@ViewChild 获取），禁止直接 inject(ViewContainerRef) 到组件宿主；凡含命令式节点的子树，必须在组件 host 上声明 ngSkipHydration，并用含 provideClientHydration() 的 SSR 测试验证。（在宿主元素上直接注入 ViewContainerRef 会让组件宿主变成 LContainer，破坏 SSR hydration） `R-univ-gf19719`
- [ ] 写测试遇到偶发 flake 时必须先排查依赖包版本是否已含修复并升级，禁止用 waitForTimeout/retry 掩盖竞态；改 minimumReleaseAgeExclude 时必须在注释或 PR 里说明豁免理由。（内部共享包带竞态缺陷未及时升级，测试用 workaround 掩盖） `R-univ-gbebe37`
- [ ] 写派生数据（计数、列表、状态）时必须从单一来源推导，并为它们之间的不变量写守卫测试；禁止在同一信息的多个渲染/计算点各自硬编码或用独立条件分支维护副本。（引导清单各数据源不一致：步骤数、步骤列表、状态判定三处独立维护导致错位） `R-rust-g1b6742`
- [ ] 在 Rust 里写任何 str 切片、字符串搜索步进或跨函数传递位置偏移时，必须假定索引是字节而非字符：切片前用 is_char_boundary/floor_char_boundary 对齐，步进用 char::len_utf8，禁止用 +1/-1 或线性算术裸推进字节偏移；禁止把在一个字符串上算出的偏移直接套到另一个（如 to_lowercase/to_uppercase 后的）字符串上。（对 Rust str 按字节下标/步进导致 panic 和偏移错乱） `R-rust-gbc71f5`
- [ ] 写派生统计/聚合指标的展示文案时，必须让标签和计数说明与真实统计口径逐字对齐（过滤了什么、是否截断、以什么为参照点）；禁止用比数据定义更直觉化的词命名一个口径更宽的数字。（派生指标的文案承诺了与实际聚合不一致的语义（Flaky 计数含通过样本、strip 计数终点含糊）） `R-rust-gf31516`
- [ ] 写自动化检查/验证逻辑时，禁止把截图、像素或测量输入传回被测页面执行判定；页面只允许返回它独有的事实（声明、选择器、几何），所有比较与测量必须在宿主进程独立环境中完成。写注入式 browser 脚本时，禁止在其中内联与宿主侧重复的纯逻辑（'keep in sync' 即坏味道）。（测量代码不得把截图交回被测页面：像素比较与判定必须在宿主进程完成） `R-univ-g24ebd8`
- [ ] 写测试断言时必须只表达设计约束本身，禁止为了让当前值通过而添加 `x == 0 or ...` 类豁免分支或把 < 放宽成 <=；若实现值确实合法，去改数据/fixture，绝不改断言逻辑。（为绕过测试而放宽断言：把'平色面豁免'写进断言后，真 bug 反而被合法化） `R-univ-g043873`
- [ ] 写排序比较器/key 时必须保证 key 有区分度，并用路径/id 等唯一值做 tie-breaker；禁止用扩展名、后缀等低基数派生值作为唯一排序依据，禁止在 key 可相等时依赖 sort 的翻转/稳定性。（排序 key 派生时把有区分度的信息截掉，退化成常量导致排序/稳定性崩坏） `R-rust-gd7cd3e`
- [ ] 写覆盖全局布局的 CSS 时必须用 media query 在明确断点内生效，禁止无条件覆盖框架默认样式；写 npm scripts 时禁止用单引号包裹 glob/参数，必须用双引号（或转义双引号）保证 Windows 兼容。（全局放宽 CSS 容器宽度应加断点约束，并注意 npm script 引号在 Windows shell 下的兼容性） `R-univ-gae5c6c`
- [ ] 写解析/识别函数时必须把'空输入是合法中间态'与'不匹配'区分开（显式分支或三态返回），禁止在增量编辑场景用 `parser(input)?` 直接吞掉空值。（解析器把语法上的空合法值当成非法值，导致交互状态机在空状态下失效） `R-rust-g649a40`
- [ ] 写生成型 HTML/文件导出功能时，必须让产物在断网环境下自包含（依赖内联或随产物分发），禁止在生成内容中引用 CDN 或任何远程 URL；同时必须加守卫测试断言产物不含外链主机名。（生成离线 HTML 时依赖 CDN <script src>，断网环境图表白屏） `R-rust-ge0aa86`

## ui
- [ ] 写事件回调里修改元素状态（class/样式）时，必须操作 event.currentTarget 或显式捕获的绑定元素引用，禁止使用 event.target，除非明确要求子元素级联且已用 closest() 锚定容器。有全局副作用的状态切换应有一份独立状态变量，禁止仅靠 class 反推状态。（mute 按钮状态改在 event.target 上：子元素(svg)点击时目标漂移，状态与元素失配） `R-univ-g28c1a5`
- [ ] 写媒体播放代码时必须在用户手势监听器的同步路径内调用 play() 并 catch 其 promise 拒绝；禁止把数值映射写成裸魔法数换算（/10、/100），必须提取命名常量并注释单位含义。（浏览器自动播放策略：audio.play() 必须在用户手势同步调用栈内，且媒体速率换算勿用魔法数硬编码） `R-univ-g24a86d`
- [ ] 写条件 UI/状态同步函数时，必须在函数入口无条件先重置旧状态（remove/clear），再按当前状态重建；禁止把清理逻辑只放在某个分支内或用『查一下有没有再加』来代替重置。（状态清理逻辑放在分支内，切换路径时旧 DOM 标记残留） `R-univ-g0538a4`
- [ ] 写资源/状态清理逻辑时，必须以'目标数据是否存在'为条件（遍历容器按内容匹配），禁止用'当前是否处于某视图/模式'的布尔标志作为清理的门控条件；生命周期钩子（进入/退出模式）应做全量 reconcile 而非增量补丁。（状态清理被'当前是否处于某模式'门控，导致退出模式后数据残留） `R-univ-gc13fac`
- [ ] 写多分支状态相关文案时必须让字符串由状态/动作映射派生或逐分支独立编写，禁止复制相邻分支的字符串后只改局部内容。（分支状态与 UI 文案不一致：复制粘贴分支忘了改硬编码字符串） `R-univ-ge3c132`
- [ ] 写移动端/ PWA 的 padding 或 margin 时必须逐边覆盖以保留 env(safe-area-inset-*)，顶部用 max(基础值, env(...)) 兜底；禁止在媒体查询中用 padding 简写覆盖含 env() 的规则，禁止假设 iframe 内 env() 非 0，flex 容器禁止省略 display:flex 只写 flex-direction。（PWA 移动端固定底部导航缺失 safe-area 与 env() 覆盖/iframe 失效问题） `R-univ-g0567fc`
- [ ] 写响应式覆盖样式时必须把 @media 块放在所有基准规则之后（文件末尾），或用更高特异性选择器，禁止依赖 @media 本身来'赢'层叠；修改样式时必须检查文件中后部是否有同特异性规则会反覆盖。（移动端 CSS 覆盖规则与桌面规则特异性相同且位置在前，被后出现的桌面规则反向覆盖） `R-univ-g2617bb`
- [ ] 写功能入口可见性/判存逻辑时，必须检查的路径必须是目标用户运行环境下进程真正会写/读的实体，禁止用开发期重定向、占位或 fallback 路径充当判存依据。把功能路由到新入口时，必须为每个入口重新应用该实体的全部既有守卫（保护标志、权限、tab 归属），禁止假设旧入口的检查会覆盖新入口。（GUI 接线指向错误的实体来源：写死辅助路径/写死目标索引，导致功能对真实用户永远不可达） `R-rust-g2682d4`
- [ ] 写跨来源路径比较/查找（Windows 平台）时必须在入 Map、Set 或做等值判断前统一 to_ascii_lowercase 归一化；禁止直接用 PathBuf 作键或用 contains/== 做精确路径匹配。（Windows 路径做 HashMap 键/集合成员比较时未做大小写归一化） `R-rust-g2f605e`
- [ ] 写硬编码的外部 URL 时必须集中到常量表并为每条链接写可达性守卫测试（或至少跑一次真实访问验证），禁止凭记忆手写域名/路径后直接提交。（外链 URL 手写且未验证，域名格式过时（v5.pro → v5-pro）） `R-univ-gf90f08`
- [ ] 写 FFI/平台绑定代码时必须优先使用绑定库提供的 ::new()/构造器和 setter，禁止手写 alloc/init 风格的 msg_send 消息序列；跨平台项目必须在 CI 用发布工具链对每个目标平台跑 cargo check，禁止只在开发机工具链上验证。（Rust objc 手写 alloc/init 依赖不稳定 msg_send! 宏，stable 工具链编译失败） `R-rust-g1790f6`
- [ ] 写 @media print / 打印 CSS 时，必须给容器最后一个子元素清零 margin-bottom/padding-bottom 并设置 break-after: avoid（或 page-break-after: avoid）；禁止只调整内容布局而不验证分页行为。（打印预览尾部空白页：忽略打印分页引擎对最后一元素剩余空间的敏感性） `R-univ-gf1d384`
- [ ] 写 @media print 样式时必须让页面容器保持在正常文档流（position: static 或 relative），禁止对打印容器使用 absolute/fixed 配合 inset: 0，否则内容只能打印一页。（打印样式用 absolute/inset 定位容器导致打印内容被裁剪、无法分页） `R-univ-ga8f606`
- [ ] 写 @media print 覆盖样式时必须同时清除屏幕端全局设置的所有高度约束（height、min-height、max-height），禁止只覆盖 width/margin/padding 而假设其余样式不影响分页。（打印布局复用屏幕端全局样式，min-height:100vh 在打印上下文溢出导致尾部空白页） `R-univ-ge79e40`
- [ ] 写全局元素选择器样式（如 code、pre、img）时必须限定作用域或显式声明其在其他容器（表格、列表）中的行为，禁止依赖事后用 !important 补丁对抗全局规则。（表格单元格内 code 元素被全局 word-break 规则破坏排版） `R-univ-gcbf9c1`
- [ ] 写 HTML 的 href/src 引用时必须先确认目标文件真实存在，禁止写'应该会有'的占位路径；项目中所有静态资源引用必须有构建期或 CI 的存在性校验。（HTML 引用了不存在的静态资源文件（index.css 链接指向空）） `R-univ-gd51f31`
- [ ] 写基于正则的文本替换/模板展开时，必须处理目标语法中的嵌套括号并递归解析替换结果（带环检测），禁止假设单次字面匹配即为完整表达式；替换后的输出必须做合法性校验，未知/未解析项必须显式报错而不是静默保留。（用朴素正则做 var() 替换：不处理嵌套括号与变量别名，静默产出非法颜色） `R-univ-g97af3d`
- [ ] 写 guard-clause 早退重构时，必须先确认被跳过的代码块里没有 preventDefault/stopPropagation/cleanup 等副作用；禁止把事件副作用留在 if 块末尾靠 fall-through 隐式执行。（重构布尔守卫为提前 return 时丢失了副作用（preventDefault/stopPropagation）） `R-univ-gdfb2c7`
- [ ] 写平行的状态追踪（如 ANSI SGR 属性、协议标志位）时，必须让'新增一项'只修改单一数据结构或表，禁止把 on/off 分支和输出格式散布在多个 match/格式串里靠记忆同步；给一个属性加字段时，必须先 grep 该字段所有同类字段的出现位置，逐一确认。（新增 SGR 属性时遗漏枚举点：状态机新增字段必须同步所有处理分支与输出格式） `R-rust-ge2729e`
- [ ] 写响应式样式时，凡在窄屏断点保留 fixed/sticky 定位或给 overflow:hidden 容器加 box-shadow，必须同时在移动视口下验证浮层/菜单不被裁剪；禁止只在桌面视口验证浮层组件。（Mobile: fixed-position action bar and box-shadow cause context menu clipping） `R-univ-g7ab3fb`
- [ ] 写组件 transition/animation 时必须考虑全局主题或通配选择器的级联覆盖，关键动画属性要么加优先级保护（!important/@layer），要么禁止在全局写 * { transition } 这类高波及规则。（transition 被主题样式覆盖时缺少优先级保护） `R-univ-ga96a19`
- [ ] 写带否定的功能开关（如 hideX / disableX）的条件守卫时，必须先把“何时 return/skip”翻译成正向陈述句再编码，禁止直接在 if 里堆否定词；复合条件（开关 && 状态）必须逐项核对与注释语义一致。（hideIfAppIsVisible 可见性条件写反，通知在应用可见时仍然弹出） `R-univ-g0a37a9`
- [ ] 写格式化/排版逻辑时，同一格式决策（如缩进豁免）必须在所有兄弟代码路径中保持一致——新增一个 list/rule 格式化路径前，先找已存在的同层级实现并复制其条件豁免；禁止对新路径只写通用分支。（嵌套选择器列表缩进未复用顶层对 compound selector 的豁免，导致双重缩进） `R-rust-g3d9c6e`
- [ ] 写处理 JSX/HTML 属性的 lint 规则时，必须从文件来源或项目依赖推断框架并接受该框架的所有合法属性拼写，禁止硬编码 React 命名（如 tabIndex）作为唯一查找目标；重构属性查找逻辑时，必须区分"未找到属性"与"无法分析属性值"，禁止让后者短路跳过规则的其他检查分支。（Linter 硬编码 React 属性拼写（tabIndex），忽略框架对属性大小写的差异） `R-rust-g323940`
- [ ] 在 Sass/SCSS 中做数值除法时，必须用 `math.div()` 或乘以小数（`* 0.5`），禁止用 `/` 运算符。（Sass 中用 / 做数值除法，在 Dart Sass ≥1.33 deprecation 后静默改变构建行为） `R-univ-g4c83ee`
- [ ] 写数字/日期等格式校验正则时，必须先枚举业务域的全部合法形态（正负号、前导零、小数、空串），禁止只按眼前测试样例写字符集；凡是'校验失败就静默降级到另一条逻辑分支'的地方，必须补一个覆盖被拒绝形态的守卫测试。（判断字符串是否为数字的正则遗漏负号，导致排序按字典序处理负数字符串） `R-univ-ged5fe9`
- [ ] 写 CSS 属性值时必须以规范/MDN 为准，禁止凭『其他属性也支持 auto』的直觉填值；写 SCSS/Sass 嵌套选择器时禁止带尾冒号，且 CI 中必须对编译产物 CSS 跑合法性校验（stylelint/csstree-validator），不能只依赖 JS 单测。（CSS 值想当然：max-height 写成 auto、SCSS 嵌套冒号多打生成非法属性） `R-univ-gea339c`
- [ ] 写 :not() / :is() / :where() 的参数时必须用合法选择器形态（.class、[attr]、:pseudo），禁止把状态名当裸标签名直接写进去。（CSS :not() 中把属性选择器写成裸标签名 disabled） `R-univ-g8a720f`
- [ ] 写 CSS/SCSS 声明块时必须保证每个属性只出现一次；禁止在同一规则块内重复声明同一属性，即使值相同也不留重复行。（同一规则块内重复声明同一 CSS 属性） `R-univ-g2aaa86`
- [ ] 写调用共享 mixin/基类的样式时，必须只补充 mixin 未产出的属性，禁止把 mixin 或父类已生成的属性（如 height、padding）再显式声明一遍。（在覆盖 Bootstrap 变量的 SCSS 选择器中重复声明 height 导致输入框高度被硬编码） `R-univ-g6f8583`
- [ ] 写 CSS 选择器引用 HTML 属性时必须用方括号语法 [attr]（如 :not([disabled])），禁止写成裸标识符 :not(disabled)——那会变成类型选择器并静默失效。（CSS 选择器把 HTML 属性当成标签选择器写：:not(disabled) 永远匹配不到） `R-univ-gf4bef5`
- [ ] 写基于比例/百分比计算绘制或写入范围时，必须先把结果坐标 clamp 到 [start, end-1] 再构造区间，禁止直接把可能等于边界的坐标当作 exclusive 上界；写 TUI 绘制循环时必须用 0% 和 100% 两个边界值各测一次。（TUI 绘制范围计算把"满值"端点算进了排除性范围，100% 时越界一格） `R-rust-g133aa8`
- [ ] 写 UI 渲染/绘制代码时必须把固定装饰（边框、箭头、图标、header）视为可省略项，渲染前检查可用空间是否 ≥ 装饰开销 + 核心内容最小尺寸，不足时降级只画核心；禁止无条件绘制装饰后假设内容仍有空间。（固定装饰符号占满最小绘制空间，导致极小尺寸下核心内容（滚动条 thumb）完全不渲染） `R-rust-g11f342`
- [ ] 在 Cargo.toml 写依赖时，若目标平台对终端/系统能力有最低版本要求，必须显式写 default-features = false 并逐项列出 feature；禁止依赖"某个 feature 应该只是个 backend"的假设而不检查它传递启用了什么。（传递依赖默认 feature 引入不兼容渲染路径，仅靠单测/CI 无法发现旧平台故障） `R-rust-g4e1168`
- [ ] 凡是对『可被过滤的集合』计算的派生数组（宽度、偏移、缓存索引），写每个消费方时必须用与生产方相同的过滤条件先过滤再 zip/enumerate；禁止用全量集合的索引直接对齐过滤后的序列，跨索引空间的映射必须显式转换。（同一列集合的多处消费方对 hidden 列的过滤口径不一致，导致索引/宽度错位） `R-rust-g5260ab`
- [ ] 写依赖外部系统能力的代码时，必须直接探测该系统的真实接口（协议、版本握手、能力查询），禁止用环境变量、品牌名或主机名等身份标识推断能力存在与否。（从桌面环境变量猜测合成器能力，而不是直接向 Wayland registry 查询） `R-rust-gaa1a5e`
- [ ] 写 UI 时必须使用项目已有的组件封装/包装函数（如统一 btn()、样式辅助），禁止在每个调用点直接实例化底层组件库的裸组件；凡显式缓存 UI 状态（滚动、选中、展开）的，必须同时定义并实现在视图重新进入时的重置逻辑。（绕过项目统一按钮封装导致对齐/样式不一致，以及切页不重置滚动位置） `R-rust-g01b190`
- [ ] 写颜色适配（light/dark theme 变换）时必须逐色相检查对比度，对黄色等在白底上感知偏淡的色相单独分支处理，禁止用单一线性/HSV 公式对所有色相统一映射。（浅色背景下低饱和度亮度映射让黄色不可读：特殊色相需特判） `R-rust-g5895d9`
- [ ] 写 CSS 覆盖宽度约束时，禁止只解除一个方向（如 min-width:0）而不显式声明目标宽度；使用 table-layout: fixed 时必须同块内显式设置 width。（媒体查询里的响应式表格缺少显式 width:100%，依赖默认 auto 宽度导致容器适配失败） `R-univ-ga85050`
- [ ] 写固定百分比宽度集合时必须让总和恰好等于 100%，禁止凭感觉逐列赋值而不核算总和；能用 fr/grid 比例单位时优先用比例单位替代百分比。（百分比列宽手动累加导致总和超过 100%） `R-univ-g4205f8`
- [ ] 写 position:sticky 的侧边栏/导航容器时必须同时设置 max-height（calc(100dvh - top偏移 - header高度)）和 overflow-y:auto；禁止假设 sticky 元素内容超高时会自动可滚动。在嵌套滚动容器中高亮某项时，必须手动计算相对滚动容器的位置并设置 scroller.scrollTop，禁止依赖 window.scrollIntoView（会移动整个页面）。（sticky 定位容器未加 max-height + overflow-y-auto，内容超高时被裁剪且不可滚动） `R-univ-g81c791`
- [ ] 写文档/富文本样式时，凡是表格、pre、svg 等可能宽于视口的元素，必须自带 overflow-x: auto 的独立滚动容器；禁止依赖整页横向滚动来查看宽内容。（宽表格缺少独立横向滚动容器导致移动端整页横向溢出） `R-univ-gaa3a3a`
- [ ] 写带可见文本的按钮时必须让可访问名与可见文本一致，禁止用 aria-label 覆盖已有的可见子节点文本；按钮内的装饰性内容（kbd 快捷键、图标）必须加 aria-hidden="true"；纯图标/无文本按钮的可访问名优先用 sr-only 文本。（aria-label 覆盖了可见文本，导致读屏用户听到错误/冗余的按钮名） `R-univ-gbdbc77`
- [ ] 给事件处理函数追加分支时，必须先梳理并置于所有早退 return 之前，禁止把新逻辑写在函数末尾指望兜底；写 Enter/Escape 等按键提交逻辑时必须检查修饰键（shift/ctrl/meta）并显式调用 preventDefault。（键盘事件处理分支被早退拦截且缺少修饰键/默认行为控制） `R-univ-gfafbc3`
- [ ] 在不受控/第三方页面上注入样式或 DOM 时，必须假设宿主框架会随时替换节点：用 MutationObserver 或轮询保证目标节点出现且被移除后都能重新应用；禁止在初始化时做一次性 querySelector 写样式，禁止用 !important 全局 CSS 依赖宿主的 class 名/aria-label 当作稳定 API。（向第三方 SPA 注入 UI 时依赖一次性 DOM 查询，页面重渲染后布局样式丢失） `R-univ-g3b7818`
- [ ] 写依赖其他元素尺寸的布局代码时，必须把'测量值'和'偏移/间距语义'分成两个变量并给偏移量一个显式命名常量；禁止把 clientHeight/offsetHeight 等测量值直接当作 padding/margin 目标值使用。（注入样式时未预留偏移量导致标题栏遮挡内容） `R-univ-g16b4f3`
- [ ] 写 text-truncate（或 overflow:hidden + ellipsis）时必须同时给出 max-width/固定宽度或父级 min-w-0 约束；禁止在同一容器链上叠加 text-nowrap/whitespace-nowrap 等反换行类，除非有意保留滚动。（table 上同时用 text-nowrap 与 text-truncate 导致截断失效撑爆容器） `R-univ-gf5d302`
- [ ] 写 Bootstrap 栅格时必须为每个带断点的列类（col-md-N 等）同时声明最小屏幕的回退类（如 col-12）；禁止使用无断点的固定比例类 col-N（N<12）作为唯一列类，除非确认页面不需要窄屏适配。（Bootstrap 固定列宽 col-N 未提供小屏回退，移动端布局溢出） `R-univ-g0a7a5d`
- [ ] 写媒体/iframe 等嵌入资源时必须用与页面同协议（或协议无关）的 URL，禁止在 https 页面写死 http:// 资源，更禁止用 location.href 跳转来代替资源加载。（HTTPS 页面直接给媒体元素设置 http:// 音频 URL 被浏览器 mixed-content 拦截） `R-univ-g795012`
- [ ] 写流式/异步任务时必须把输出绑定到任务发起时的目标标识（ID/快照），禁止直接读写可被 UI 并发改变的'当前激活'状态；若做不到解耦，必须在任务生命周期内用单一入口禁用相关交互，禁止散落的手动 DOM style 开关加 setTimeout 防抖。（流式生成期间允许切换对话导致状态错乱，且补丁以禁用交互而非隔离状态来修复） `R-univ-g20594b`
- [ ] 删除或覆盖某个视觉属性时，必须先全库搜索该属性名及其所有语义等价的 utility class 名（如 antialiased ↔ -webkit-font-smoothing），逐处同步删除；禁止只改一处声明就认为效果已被移除。（删除全局 CSS 中的 font-smoothing 声明时遗漏布局层的 antialiased class） `R-univ-g10a21f`
- [ ] 写全局布局（body/根容器）的 class 时必须只保留有明确设计依据的类，禁止凭惯性加 antialiased、subpixel-antialiased 这类影响全局渲染的装饰类。（body 上随手加 antialiased 等装饰类导致字体渲染与设计规范不一致） `R-univ-g66e7f4`
- [ ] 写带 min-w-0 + overflow-hidden（文本截断）的 flex 容器时，必须给不希望被裁的子元素显式 flex-shrink:0，禁止在其中叠加 scale/transform 类 hover 动画（改用颜色/阴影过渡）；收缩态（collapsed）样式必须逐个检查固定宽度与压缩行为。（溢出裁剪容器内放缩放动画/无 flex-shrink 的子元素，导致 hover 或收缩态下边缘被裁） `R-univ-g443306`
- [ ] 写 CSS 折叠/隐藏态时必须同时归零子元素的 margin（尤其 ml-auto）、padding、min-width 和 border-width，禁止只用 width:0 隐藏仍在 flex 容器里的元素；用 auto margin 对齐时禁止再依赖父级 justify-content: center。（折叠态隐藏元素保留 ml-auto/padding/min-width，破坏 justify-content: center 对齐） `R-univ-g0410fd`
- [ ] 写深色主题文字色 token 时必须计算并注释其对实际背景的 WCAG 对比度（正文 ≥4.5:1），禁止仅凭直觉挑 muted 灰；禁止给浅色文字加 -webkit-font-smoothing: antialiased；使用 CSS 变量的内联样式中的 fallback 色值必须与变量定义保持同步或省略。（深色主题文字色凭直觉挑灰、未对背景计算对比度，且内联 fallback 硬编码绕过变量） `R-univ-gd7830a`
- [ ] 写文档站/markdown 链接时必须先确认渲染器的路径解析模式（relativePath 开关）再决定写根路径还是相对路径，禁止凭直觉混用；favicon/logo 等静态资源必须放本仓库本地引用，禁止热链第三方 CDN。（Docsify 相对路径链接与外站 favicon 引用导致 404） `R-univ-gc8615c`
- [ ] 写 TUI/终端 UI 布局时必须按可用 frame 尺寸和内容 display width 动态计算，禁止硬编码固定列宽/行数，禁止用 chars().count() 或字节数做文本宽度与截断；长内容区域必须提供滚动方案，不能靠压缩或裁剪来'装下'。（固定尺寸/字符计数布局在窄终端和信息面板中静默裁剪内容） `R-rust-geb31b1`
- [ ] 写 TUI/终端布局时，凡是用 Block padding 包裹内容的区域，其内容高度计算（分页、截断、viewport）必须经由同一个'窗格高度→内容高度'的换算函数；禁止在渲染处内联 padding 字面量而让逻辑层另行计算可用高度。（布局容器使用 padding 时，分页/内容高度未扣除 padding，导致最后一行永远不可见） `R-rust-g147f76`
- [ ] 写 TUI/终端布局时，凡是减去 padding/border/margin 得到的内容区尺寸必须封装成单一函数供分页、截断、viewport 等所有消费方共用，禁止在某处直接用外层 rect 尺寸、在另一处用 inner 尺寸。禁止在多个绘制分支重复内联同一 Padding/offset 字面量。（分页高度与绘制高度各算各的：padding 被两处重复计算导致页面间内容丢失） `R-rust-g1567df`
- [ ] 写『按模式取显示资源』的代码时必须保证每个枚举模式都有非空回退表示（在资源层处理），禁止调用方用 is_empty()/字符串空值判断后静默跳过展示逻辑。（图标降级模式（icon_mode=none）下状态徽标静默消失：empty-string哨兵导致分支只处理了部分模式） `R-rust-gf2ccf7`
- [ ] 写树形/可折叠列表交互时，任何改变可见行数的操作（折叠/展开/删除行）后必须立即把选中索引重映射到变换后仍存在的行（通常是父行或 clamp 到新范围）；禁止把子行折叠逻辑写成只判断光标是否在父行，必须覆盖光标落在该组任意子行的所有情况；为导航键补别名时必须与同分支其他按键一起写成一个模式匹配分支。（树形/分组列表收起父行时未同步选中索引到父行） `R-rust-g1d02e3`
- [ ] 写宿主编辑器（Vim/Neovim）popup/floating window 更新逻辑时，必须把复用的窗口/缓冲区视为'状态可能脏'，优先在窗口上下文内重建内容（win_execute + 重新 edit buffer）来重置 fold/监听器状态；禁止假设同一个窗口切换 buffer 后内部状态（fold、buffer listeners）会自动失效。任何 popup 创建/更新必须用 try/finally 保证失败时清理自建资源。（复用宿主编辑器 popup 内部缓冲区时残留 fold 状态导致 E340 内部错误） `R-univ-gd31fdd`
- [ ] 写依赖按键确认的交互式 UI（弹层、建议、确认对话框）时，必须在触发和渲染入口同时检查非交互状态（宏录制/批量/headless/脚本驱动）并直接禁用；禁止假设用户永远以交互方式逐键输入。（交互式弹层（补全/浮窗）未感知宏录制，录制时按键语义错乱） `R-univ-gb552c0`
- [ ] 写编辑器交互功能（弹窗、自动触发、按键接管）时，必须在入口守卫中检查录制/回放/脚本化等全局状态，禁止让功能行为依赖于仅交互会话中存在的瞬时 UI（如补全菜单是否弹出）。（编辑器交互副作用未考虑宏录制等录制态，导致录制的按键依赖瞬时 UI 状态） `R-univ-gd2af14`
- [ ] 写事件/生命周期回调时，若回调副作用会触发宿主 UI 重绘，必须用调度机制（vim.schedule / nextTick / postMessage 等）把它推迟到宿主完成本次事件内的状态恢复之后；禁止在回调里同步调用会反向触发 UI 更新的刷新函数。（在宿主尚未恢复状态前同步触发 UI 刷新导致闪烁） `R-univ-ga53e57`
- [ ] 写全局主题/皮肤 CSS 时，禁止对宽泛元素选择器（a、button、input 等）加 `!important`；必须先排查页面上所有动态组件（tooltip/弹层/modal）是否会命中该规则，或改用 CSS 变量分发颜色。（全局 !important 选择器覆盖局部 UI，破坏子组件链接可辨识性） `R-univ-g1744b9`
- [ ] 写会输出 HTML/AST 的渲染代码时，必须让数据结构天然兼容目标 CSS（如换行归属其行），禁止用内联 style 去对抗或覆盖消费方的类选择器——内联样式是最高特异性，等于剥夺所有下游定制能力。修 CSS 冲突时优先改数据布局，禁止叠样式补丁。（不要用内联 style 锁死 DOM 元素的表现来修 CSS 冲突） `R-univ-ge96424`
- [ ] 写依赖运行时属性的代码时，必须同时接受其 SSR/序列化时期的 attribute 形态，禁止假设'已被其他组件迁移为 property'；修复此类 bug 时必须修在收集/源头，禁止用关闭下游清理逻辑（如隐藏兜底）来掩盖症状。（Slot collection must honor SSR attribute form, not only hydrated property form） `R-univ-gc67492`
- [ ] When registering multiple listeners for the same event channel (menu, tray, hotkey, IPC), you must route by owner so each listener accepts only its own ids, and add a guard test that simulates the event being dispatched through ALL listener…（详见 manifest.json）（Menu event broadcast: route ids to a single owner, not any-listener routing） `R-rust-g9aff3d`
- [ ] 写 CSS @layer 时必须在首次使用前用一条 @layer a, b, c 语句完整声明所有层的顺序；禁止把层序拆成多个分散的 @layer 声明或依赖'后面再补'。（CSS @layer 层序必须一次性完整声明，不能拆散成多次声明再补） `R-univ-g67277b`
- [ ] 写文本输入/多行容器的样式时，必须同时显式声明垂直 padding 和 line-height（leading-* 或 line-height），禁止只靠调 padding 数值去'修'垂直对齐问题。（输入框垂直 padding 过大且未显式设置 line-height，导致多行文本视觉不对称/溢出） `R-univ-g2e5c4c`
- [ ] 写移动端 Web 全屏/固定高度布局时必须用 visualViewport.height 同步 CSS 变量并监听其 resize 事件；禁止只用 100vh/100dvh 处理会弹键盘的 iOS 页面。（100dvh/100vh 在 iOS 键盘弹出时不可靠，需用 visualViewport 同步 --vh 变量） `R-univ-g09f902`
- [ ] 写含 placeholder/多行文本的输入组件样式时，必须先确定 line-height 再配 padding，并保持间距值来自单一来源（全部 Tailwind 工具类或全部手写 CSS）；禁止混用 @apply 预设间距和裸 CSS 数值互相覆盖。（组件类里混用 Tailwind 预设 padding 与手写覆盖值导致 placeholder 垂直失准） `R-univ-g876197`
- [ ] 写 CSS calc(100vh - Npx) 这类偏移量时必须用共享变量或 flex/grid 自适应，禁止硬编码依赖其他元素高度的魔法数字；在媒体查询里覆盖组件尺寸时必须检查并显式重置基础样式中的全部约束（max-width/min-width 等）。（响应式布局用硬编码魔法数计算高度/宽度，叠加媒体查询约束后互相冲突） `R-univ-g9411b9`
- [ ] 写带 transition 的可折叠/可展开面板时，必须为参与动画的属性（width/height/max-width 等）声明显式数值起止值；禁止在尺寸不确定的元素上使用 `transition: all`。（可动画折叠的侧边栏必须显式声明基准宽度，不能依赖隐式/内容驱动的宽度） `R-univ-gf87d95`
- [ ] 写 flex/grid 子元素的可变尺寸时必须用 max-width/百分比/flex-basis 表达约束，禁止用固定 width+min-width 双写硬锁定需要过渡动画的容器。（导航栏用固定 width 而非 max-width，折叠态被硬编码宽度撑破） `R-univ-g0891a5`
- [ ] 写 CSS 值时必须使用标准属性/值或先查 caniuse 支持矩阵；禁止把 -webkit-/-moz- 前缀私有值作为唯一实现，必须用 @supports 或标准 fallback 包裹。设置元素尺寸时宽高必须成对声明或用明确的布局属性。（CSS 使用非标准 -webkit-fill-available 导致 Firefox 布局失效） `R-univ-gb50cfc`
- [ ] 写依赖元素内联属性值的 CSS 属性选择器时，必须同时覆盖原始值和 var() 表达式两种形态；禁止假设 var() 在属性选择器中的匹配在所有浏览器一致。（暗色主题站点级修复遗漏了跨浏览器不一致的选择器属性值） `R-univ-g5a7c70`
- [ ] 写第三方站点/外部系统适配规则时，必须选语义稳定的选择器并注明针对的症状，禁止依赖构建哈希类名或对方实现的具体 bug（如无效样式值）作为匹配条件。（Per-site CSS override relies on fragile site-specific selectors without validation） `R-univ-ga4b6cb`
- [ ] 写暗色主题/CSS 覆盖规则时，必须检查目标颜色的声明方式：内联 style 或 CSS 变量(var())引用的颜色不会被字面规则命中，须用 [style*="..."] 属性选择器或覆盖变量本身并加 !important；禁止只按类名假设所有背景都会被全局转换。（暗色主题遗漏显式 white 内联背景：动态修复需按属性值选择器覆盖） `R-univ-g172408`
- [ ] 写 placeholder、辅助提示等弱化文本样式时，必须使用语义上次于正文的颜色 token（如 secondary/muted），禁止直接复用正文颜色 token，也禁止用 !important 锁定未确认语义的颜色值。（placeholder 误用 body-color 导致占位符文本与输入文本无法区分） `R-univ-g4a3367`
- [ ] 写 querySelectorAll（或任何可能返回多个元素的集合查询）时，禁止用 [length-1] 或 [0] 直接取单个元素赋值，必须遍历处理全部匹配项；除非能断言并注释匹配数恰好为 1。（客户端选择器只改最后一个匹配元素，多主题样式表场景下其余元素未更新） `R-univ-g4bf1d9`
- [ ] 写主题覆盖 CSS 时必须使用目标组件上下文对应的语义变量（如 body-bg、card-bg），禁止为'视觉接近'而引入固定色阶/硬编码色值。（CSS 主题覆盖变量硬编码近似色，应绑定主题语义变量） `R-univ-gb7cd8f`
- [ ] 写禁用/不可用态样式时必须用 opacity 或 muted 色弱化，禁止套用 primary 等强主题色实心填充；写 border 简写时必须带 style（solid 等），禁止只写宽度+颜色。（覆写第三方组件主题样式时，用透明度退化替代硬编码颜色覆盖） `R-univ-gc124f0`
- [ ] 写批量修改 DOM 上同类节点（如多个 stylesheet link）的代码时，必须考虑文档顺序与 CSS 级联生效顺序的差异，禁止假设'全部同步改一遍'是无副作用的；涉及视觉过渡时优先用错峰更新消除中间态闪烁。（批量替换样式表 href 时未考虑多主题样式表并存的闪烁与覆盖顺序） `R-univ-g788514`
- [ ] 写主题适配/样式 shim 的 CSS 时必须只覆盖真正必要且最小的属性集合，禁止用 !important 覆盖颜色或背景；任何 background-color 显式覆盖必须先确认它在所有支持的主题下都有意义。（CSS 主题覆盖不应滥用 !important 与背景色硬覆盖） `R-univ-g83718f`
- [ ] 写覆盖第三方组件/框架样式的 CSS 时，必须先查该组件的原生值或使用框架的 CSS 变量，禁止硬编码凭感觉选的像素值和颜色。（主题覆盖 CSS 使用过重的边框粗细与主题不符） `R-univ-g8e3545`
- [ ] 写跨平台 GUI/系统集成功能时，必须把'依赖哪些运行时服务、目标环境是否提供'列为验证项；禁止把交叉编译通过和 CI 绿当作平台行为（事件回调、系统服务交互）已被验证的证据。启用某 crate 的平台 feature 后必须确认它改变了运行时后端分支，并写注释绑定该依赖到上游版本。（跨平台桌面功能依赖平台后端未验证：Linux target 只编译不实测，CI 绿不等于功能可用） `R-rust-g87b4e1`
- [ ] 写 '先检查状态再监听变更' 的逻辑时必须先订阅事件、后检查当前状态；禁止把同步状态检查放在事件订阅之前，否则检查与订阅之间的变更会丢失。（事件订阅前先做同步状态检查会丢窗口期内的变更） `R-rust-g7984c4`
- [ ] 写缓存/上限/丢弃类常量的注释时，必须精确说明『何时保留、何时丢弃、丢弃是否可见』，禁止使用意图性修辞（如 'must not …'）替代机制描述。（注释与常量语义漂移：MAX_BUFFERED 文档描述的行为是错的） `R-univ-g94ecec`
- [ ] 写 setTimeout/setInterval/轮询/订阅等可重复触发的异步效果时，必须把返回的句柄保存到可全局访问的位置并在下一次调用前先清除；禁止创建后丢弃句柄导致旧计时器残留。（setTimeout 返回的 timer ID 未保存，连续调用导致定时器泄漏、UI 状态互相干扰） `R-univ-g905b60`
- [ ] 写 HTML/模板属性序列化时必须先区分布尔属性与值属性，布尔属性的 falsy 值必须移除属性而非写入 "false" 字符串；禁止对单个属性名（如 checked）做硬编码特判来代替维护完整的属性类别清单。（布尔属性 falsy 值应删除属性而非写入 "false"） `R-rust-g48440d`
- [ ] 写增量 diff/placement 逻辑时必须通过每个节点的当前 mount/权威视图读取状态，禁止把 diff 前缓存的旧数据结构与新分配的句柄（mount id、索引）混用成对。（Diff 时混用旧 VNode 与新 Mount：读兄弟节点必须经由其当前 mount 的最新视图） `R-rust-gb0fe68`
- [ ] 写 sekizai/区块收集标签时必须按块的语义分类（"js" 只放可执行 JS 资源），禁止凭标签名是 <script> 就归入 js 块；text/ng-template、application/json 等数据型 script 必须留在模板原位。（模板脚本应放独立 partial，不应包进 sekizai addtoblock "js"） `R-univ-gb8ecce`
- [ ] 写 font-family 覆盖或用文本字符（✓ × ★）当图标时，必须检查并剔除字体栈中的 emoji 字体（Apple Color Emoji、Noto Color Emoji 等），禁止让 emoji 字体位于栈中截胡需要上色的符号字形。（覆盖 Bootstrap 字体栈变量时未把 Apple Color Emoji 从栈尾移除，导致彩色 emoji 字体截胡符号字形） `R-univ-g24fdcf`
- [ ] 写模板时，凡是往已有 flex/grid 容器里加条件渲染元素，必须先确认该元素应作为 flex item 参与布局还是独立成行；禁止仅凭模板缩进判断 DOM 层级，改动后必须人工或截图验证视觉布局。（模板中条件渲染的元素必须放在布局容器内部，否则脱离 flex/grid 布局上下文） `R-univ-gbd0f7a`
- [ ] 写涉及 FFI/原生框架桥接（ObjC、Win32、JNI）的依赖或插件时，必须在所有目标平台做真实交互冒烟并加平台门控；禁止只在单一平台验证后默认全平台启用。（引入原生桥接插件未做跨平台验证，macOS 上 ObjC 异常穿透 Rust 边界导致崩溃） `R-react-g787937`
- [ ] 写 webview/桌面应用的整页缩放时，必须调用原生 zoom API（set_zoom / webview.zoom / setZoomFactor），禁止用 CSS `zoom` 或 transform: scale 模拟视口缩放。（用 CSS zoom 模拟页面缩放导致布局溢出，应使用 webview 原生 set_zoom） `R-electron-g2fd4a5`
- [ ] 写带进度回调/事件流的循环时，必须让每一个 return/early-exit 出口（尤其是 return Err）都先发出对应的终态事件再返回；禁止假设'返回错误值=通知了错误'。（提前返回的错误路径漏发终态进度事件，UI 停留在中间态） `R-rust-g74fc18`
- [ ] 写状态清理/重置函数时，必须同时重置所有由它派生的 UI 文本和标记（grep 该状态变量在哪些地方被写入 DOM）；禁止在事件处理分支里直接写展示层状态而绕过统一渲染点。（状态清理副作用只重置数据，不重置派生的 UI 状态） `R-univ-g10fda9`
- [ ] 修跨模块共享行为的 bug 时，必须先把正确性约束识别为'共享不变量'并统一到一个计算来源，禁止在单个调用点加条件分支打症状补丁；凡是'修复后同一功能还有多个 issue 未关'的，必须怀疑不变量本身没修对。（alignTicks 修复只对齐了刻度数却没统一刻度精度，多轴标签精度仍由各轴独立计算） `R-univ-g254862`
- [ ] 写平台 workaround 时若要禁用某项 OS 能力（focusable=false、禁用事件/权限/鼠标穿透等），必须先枚举该能力的全部隐式依赖方，并把 workaround 实现为有进入/退出配对恢复的显式模式；禁止用固定键位的合成事件桥（OS 钩子、手动 emit）替代原生文本输入/IME。（为防抢焦点一刀切禁用窗口聚焦，OS 钩子合成键盘事件救不了文本输入） `R-react-g2569cd`
- [ ] 写解析外部格式（HTML 注释、转义、字符串字面量等）的判定函数时，必须以该格式的官方规范为蓝本实现一个共享 scanner，并让所有消费者（解析、高亮、渲染）调用同一实现；禁止在多个模块里各写一个'差不多就行'的简化匹配。（手写简化版 HTML 注释匹配，偏离标准 tokenizer 规则导致多消费者行为分裂） `R-rust-g314a47`
- [ ] 写撤销/历史系统时，必须让"一个用户语义单元 = 一步 undo"由显式边界标记（屏障/分组 API）声明，禁止只凭文本 delta 的连续性启发式（try_merge）自动决定合并；编辑触发的派生重写（如重编号、格式化）必须折入触发它的同一 undo 步，并为其写守卫测试（连续 N 次同操作后一次 undo 只回退一步）。（撤销合并策略与命令边界冲突：连续 Normal 命令被 try_merge 合成一个 undo step） `R-rust-g41b346`
- [ ] 写'对序列中元素派生新内容'的功能时，必须为每个端点元素（第一个/最后一个/空序列）定义明确语义或显式拒绝，禁止用 `return false`/默认分支把端点静默降级到通用 fallback；必须为端点各写至少一条测试。（边界操作被建模为'从相邻元素派生'，首元素缺失邻居时直接回退默认行为） `R-rust-g11858c`
- [ ] 凡是把字符串/缓冲区按某个计数重复、展开或拼接时，必须先用 checked_mul 计算结果总字节数并与显式常量上限比较，超限走可拒绝的错误路径；禁止直接调用 repeat/join/循环 push 而不先做总量预算检查。（无界重复/展开：先算乘积再分配，必须 checked_mul + 字节上限前置） `R-rust-g9bcf0e`
- [ ] 在实现用户可见的编辑时，必须将任何派生修复（重新编号、重新格式化、派生状态更新）组合到与触发编辑相同的 undo 组中——绝不作为单独记录的编辑；并且必须通过所有产生相同编辑的代码路径（操作符、粘贴、视觉替换）进行路由，而不是使用针对每个命令的钩子。禁止让自动修复在触发编辑之后记录其自己的历史条目，禁止在计算重复/计数的乘积之前忘记进行上限检查（例如 `text.repeat(count)`）。（副作用修复作为独立的 undo 步骤记录在触发它的编辑之后） `R-rust-g43f423`
- [ ] 修改全局 UI 状态（光标、焦点、滚动锁、class）时必须把恢复逻辑写进同一封装或生命周期 cleanup 中，禁止在设置点之外靠手动调用恢复。（退出预览模式后光标样式未恢复） `R-univ-g038265`
- [ ] 当在编写触发外部副作用（启动子进程、导航、加载文件）的用户操作时，必须在分发前检查先决条件，并通过面向用户的通知报告失败；禁止仅通过 tracing/log 或外部工具的退出状态来记录故障。（失效链接操作静默失败：错误仅记录日志，或仅体现在外部打开器的退出状态中） `R-rust-ga9be8e`
- [ ] 写撤销/清理临时 UI 状态的代码时，必须使用与设置该状态对称且同粒度的操作；禁止调用 removeFormat、innerHTML=''、reset() 这类'清除全部'的宽语义 API 来完成单一目的的清理。（removeFormat 清除 fake background 时连带清掉所有富文本格式） `R-univ-g1fdace`
- [ ] 写"先过滤再决定是否显示"的 UI 时，必须在最终渲染的叶子集合（items）上判空守卫，禁止用过滤前的上层集合（tools/modules）数量代替；对每个被过滤的子集合，过滤后立即检查 length === 0 并跳过，禁止把可能为空的集合直接 push 进结果。（过滤条目后仍保留空集合并计数外层容器：菜单项在过滤后必须在最终 items 层判空） `R-univ-g9a04a3`
- [ ] 写'每实例 builder 配置 + 动态创建子实例'的代码时，必须在新建实例的初始化路径上实现配置继承（子实例未显式设置时回退到父/根实例的值）；禁止只在根实例入口处读取一次配置就假设对全局生效。（子视口未继承根视口的 transparent 设置导致透明窗口失效） `R-rust-gd55aa8`
- [ ] 在根据字形/元素矩形计算装饰位置（下划线、背景、边框）时，必须使用代表元素视觉范围的矩形，而不是代表其布局/分配空间的矩形。禁止在布局代码中将单个矩形结构重用于具有不同语义的用途；当覆盖配置（例如 line_height）仅影响其中一个语义时，必须引入一个单独的 accessor。（字形装饰与背景误用含 line_height 的逻辑矩形，应使用字体本身的度量矩形） `R-rust-g426fde`
- [ ] 写涉及混合字体/混排脚本的基线或行高计算时，必须用行级（主字体）的共享度量做锚点，禁止用每个 glyph 来源字体的局部 metrics（face ascent/height）逐个推导位置；为这类逻辑写测试时必须构造触发 fallback/边界路径的前提并显式断言该前提成立，禁止只测单一字体或只断言元素间互相一致。（混排文字时用 fallback 字体的自身 metrics 而不是行基线，导致基线不齐和裁剪） `R-rust-gdd8e78`
- [ ] 写绘制锚定（下划线/背景/光标等）时必须明确它属于字体度量还是行框度量，为语义不同的 rect 提供不同命名的方法，禁止一个通用 rect API 被两种语义共用。（文本装饰应锚定字体度量而非布局行框，否则 line_height 拉高后下划线/背景溢出行外） `R-rust-g4c6428`
- [ ] 写依赖字形/元素包围盒的绘制代码时，必须为每个用途选用语义正确的包围盒（墨迹盒 vs 布局盒），禁止让一个 rect 同时服务'定位'和'装饰锚定'两种语义；给元素新增可变尺寸参数（如 line_height/padding）时，必须审计所有消费现有包围盒的代码路径并补可视化快照守卫测试。（文字装饰（背景/下划线/删除线）错用行高矩形而非字体矩形） `R-rust-gab1887`
- [ ] 写 widget/组件的隐式 id 或 key 时必须提供单一的工厂函数供创建方与消费方共用，禁止在多个调用点手写重复的 id 拼接表达式；写事件消费逻辑时必须挂在所有代码路径共享的入口，禁止只放进某一条特定组装分支。（UI 状态 ID 由多处各自拼接，两处写法漂移导致交互事件永远读不到） `R-rust-g7030e2`
- [ ] 写'从已有配置派生子资源/子对象'的代码时，必须逐项检查每个可继承的父级配置项并实现'子项显式设置否则继承父级'的回退；禁止假设子 builder 的默认值已包含父级设置，禁止因为视觉/非功能属性就不做继承。（Child viewport 创建时未继承根 viewport 的 transparent 配置，wgpu 后端下透明失效） `R-rust-ge168e5`
- [ ] 写布局/绘制代码时，凡'这条空隙/这条线是什么'存在多种互斥语义，必须用封闭枚举一个字段表达，禁止用多个布尔+浮点字段隐式编码；凡是会画形状的地方必须在绘制前统一检查 stroke/颜色是否为空或透明，占位与绘制必须分离。（边界情形靠叠加布尔标志区分，导致分隔线绘制逻辑分叉漏画/多画） `R-rust-g62ce00`
- [ ] 写滚动列表/表格容器时必须同时给出高度约束（max-height、height 或 flex:1+min-height:0）并使用 overflow:auto；禁止只设置单轴 overflow（如 overflow-x）而不管另一轴的溢出去向。（滚动容器只有横向 overflow，纵向内容溢出时不可滚动且不可达） `R-univ-g810ca0`
- [ ] 写 UI 事件处理时必须先判断同一手势有哪些消费者（自己、第三方库、内嵌程序），若应用要处理就必须在捕获阶段 stopPropagation 并补回库监听器被跳过的副作用（如 focus）；禁止让两个监听器独立消费同一个事件，禁止在逻辑分支里读取库的私有/未公开字段而非公开 API（如 term.modes.mouseTrackingMode）。（一次 UI 手势被两个消费者同时响应：拦截事件时必须确定唯一所有者） `R-univ-g20b65b`
- [ ] 写表单/序列化代码时必须先验证'已有值'能被目标控件或格式无损往返（round-trip），不能就降级为更宽松的表示；禁止只按字段语义选输入类型/格式而忽略实际存量数据。（type=date 输入框静默清空带时间的既有值，造成数据丢失） `R-univ-g8d61b3`
- [ ] 渲染表单时，禁止给可能包含多种格式（日期+时间）的既有值固定绑定语义化 input type；必须先按值的内容判断控件能否表示它，不能表示就退回 type="text"，并写守卫测试验证含时间/异常格式的值能完整回显和提交。（切换 input type 会静默清空不兼容的既有值（date input 吃掉带时间的 expiry）） `R-univ-g69c3e4`
- [ ] 写 placeholder、示例文本时必须用明确的示例语义（"e.g. …"），禁止写可能被读成真实数据的裸值；生成重复标签（如 name==role）时必须在渲染层去重；CSS 主题化时必须同时声明 color-scheme 并为可变内容预留固定占位。（字符串拼接生成的 HTML/CSS 细节（placeholder 当示例、占位宽度、可读性）只有人工 UI 审查能发现，代码审查无法兜底） `R-rust-g305b4c`
- [ ] 写 CSS :hover 交互时必须包在 @media (hover: hover) 内（或确认产品只面向鼠标设备）；禁止用 hover 改变布局尺寸（width/height/font-size）这类会在触屏上滞留的属性。（hover 交互未限定到支持 hover 的设备，在触屏上产生持久错误状态） `R-univ-gb14ec6`
- [ ] 生成或复制导航/链接模板时，必须逐项替换 href、class、文案三者并保持一致；禁止发布 href="#" 的占位链接，除非有明确的 TODO 注释说明。（占位链接 href="#" 和复制粘贴的 class 未替换就发布） `R-univ-gc6f86a`
- [ ] 写 CSS reset 或富文本容器样式时，必须同步恢复 ul/ol/blockquote 等依赖浏览器默认值的元素样式；禁止只 reset 不补默认样式，禁止只为部分元素补样式。（渲染富文本内容的容器缺少列表的默认 padding/margin 重置补偿） `R-univ-gbded46`
- [ ] 写 CSS 折叠/隐藏状态时，必须让被隐藏元素真正退出布局流（display:none 或清零所有影响布局的属性含 gap、padding、min-width、border），禁止只写 opacity:0/max-width:0 就认为布局已收起。（折叠态隐藏元素只用 opacity/max-width:0，残留 gap 与 padding 导致错位） `R-univ-g5baa65`
- [ ] 写自定义 AST/语法树渲染器时必须为每个节点类型显式处理或提供 '降级为纯文本' 的兜底分支，禁止对未支持节点画占位符或静默丢弃内容；升级解析器后必须用覆盖各节点类型（HTML entities、标签、特殊语法）的 fixture 做回归快照对比。（自定义渲染器遇到不认识的 AST 节点时静默降级为占位符，导致 HTML entities 停止渲染） `R-rust-g3b1a33`
- [ ] 写任何对字符串做手动推进/切片的搜索或扫描循环时，必须保证推进步长是字符边界对齐的（用 find_iter/char_indices/len_utf8），禁止对可能含非 ASCII 的文本写 `start + 1` 或 `pos + n` 式的字节推进再切片；在 byte offset 和 char index 之间传值前必须显式转换并在字段/函数名或文档中标明单位，禁止混用两套坐标；禁止用 to_lowercase/to_uppercase 的结果做偏移再用于原文，禁止用…（详见 manifest.json）（手动字节偏移搜索循环在多字节字符上 panic：用 find_iter/字符索引代替手写 start+1 推进） `R-rust-g0bf671`
- [ ] 写任何渲染用户可控文本的 UI 时，必须假设码点覆盖是数据依赖的，为字体族显式配置 fallback 链（主字体在前、符号字体在后）；禁止假设默认等宽字体覆盖全部码点，也禁止为图标字符无条件 bundle 大字体文件——优先运行时探测系统字体并静默降级。（Nerd Font glyph 显示为豆腐块：渲染管线未做字体回退（glyph coverage fallback）） `R-rust-gbd997a`
- [ ] 写 Slint/QML 类声明式 UI 时，同一元素同一属性禁止出现多条绑定（编译器 duplicate binding 警告必须当作错误处理）；需要条件值时必须把条件写进唯一绑定表达式，禁止用后置无条件绑定覆盖。（Slint 重复属性绑定导致条件高度被覆盖，过滤分支永不生效） `R-rust-gd85ecc`
- [ ] 写图标/小 UI 元素尺寸时必须使用设计令牌（变量或 em/rem）且不低于可辨识最小值（≥16px 或 1em），禁止随手硬编码过小的任意像素值。（图标尺寸硬编码过小导致可见性差） `R-univ-g3f785a`
- [ ] 写绝对定位的浮层/tooltip 时，必须先看锚点在容器中的位置选择对齐方向（贴右缘用 right 对齐，贴左缘用 left 对齐），禁止无脑套用 left:50% + translate(-50%) 的居中模板；浮层宽度大于锚点时必须验证不会撑出容器溢出。（绝对定位弹层用居中 transform 定位，未考虑与父容器右缘的碰撞） `R-univ-gc6ed89`
- [ ] 写 grid/flex 布局时必须给内容列加 minmax(0, 1fr) 或给子项设 min-width: 0，禁止让 fr 列依赖内容固有宽度；写可能含长 token（URL、ID、哈希）的文本容器时必须加 overflow-wrap: break-word。（CSS 网格 fr 比例列不设 minmax(0,1fr) 导致长内容撑破布局，消息文本换行未加 overflow-wrap） `R-univ-g657ba7`
- [ ] 写 user-select: none 的全局样式时，必须为所有承载用户内容（消息、代码、日志、URL）的组件显式声明 user-select: text；禁止只做全局禁选而不恢复内容区。（全局 user-select: none 导致聊天消息文本无法选中） `R-univ-gfd5d87`
- [ ] 写派生状态（如 modified/dirty/pristine 标志）时必须保证每条修改其数据源的代码路径都重算它，或直接改为 getter 实时计算；禁止把可从现有状态推导的量缓存成只在单一事件里写入的独立标志。（Derived state flags not recomputed when their source of truth changes） `R-univ-gd35f33`
- [ ] 写派生量（偏移、尺寸、坐标、配置副本）时必须从源头量推导或用断言锁定一致性，禁止为同一几何/数据关系维护两个独立硬编码的魔数。（重构共享字形组件时偏移量与几何尺寸联动失调，长箭头双线断裂） `R-univ-g95b22e`
- [ ] 写执行删除文件、批量删除条目、关闭/终结有副作用的运行状态等不可逆操作时，必须先弹确认框描述后果，禁止把破坏性动作直接绑在单击回调上一步执行。（破坏性/难撤销操作必须先确认，而不是直接执行） `R-univ-g02297d`
- [ ] 写与带内部状态缓存的框架（winit/egui、虚拟 DOM、状态机）交互的代码时，必须通过框架公开的 API 或其监听的消息路径变更状态，禁止用底层 API（ShowWindow、直接 DOM 操作、直改字段）旁路修改后沉淀的真实状态。（Tray 最小化/恢复绕过 WM_SYSCOMMAND，与 winit 的窗口状态缓存脱同步导致窗口困在 -32000） `R-rust-g151b79`
- [ ] 写布局/尺寸计算时必须先把坐标系的边界（rect 是否含 margin/frame）确认清楚，并为每对相互耦合的魔数提取同一个命名常量；禁止假设固定尺寸元素在任何容器宽度下都放得下——固定项必须能按比例收缩，且总和要写成守卫测试断言等于可用宽度。（布局计算混用'内容坐标'与'含 margin 框架坐标'，且固定宽度列不随容器收缩） `R-rust-g44590c`
- [ ] 写模板中的重复列表时，必须把 ng-repeat/v-for/x-if 等循环指令放在语义上对应单条记录的元素（li/tr/option）上，禁止把循环指令放在 ul/table 这类只允许特定子元素的容器标签上；同时禁止输出非标准属性（如裸 logservice），需要自定义数据时用 data-* 前缀。（嵌套列表误用 ul 重复包裹导致无效 HTML（W3C 校验失败）） `R-univ-gac5c16`
- [ ] 写异步回调里的 UI 副作用时必须挂在语义正确、真正代表流程完成的事件/状态上；禁止用 setTimeout 延迟来'猜测'其他异步操作何时完成。（副作用（关闭模态框）挂在错误的异步回调上，导致 UI 状态与真实业务流程脱节） `R-univ-g4c7b85`
- [ ] 写依赖异步操作结果的 UI 状态变更时，必须把它放进该操作的 success/error 回调（或 await 之后），禁止用 setTimeout 固定延时模拟'等它完成'；同时禁止给 setTimeout 传字符串形式的代码。（登录模态框在请求成功回调关闭而非调用点立即关闭） `R-univ-g4a8bb3`
- [ ] 写绑定临时/带签名 URL 到有状态媒体元素（video/audio/img）的 UI 时，必须让元素持有自己的当前 src 并只在为空或加载失败时采纳新值，禁止把每次数据刷新的 fresh URL 直接绑给 src。外层条件渲染必须依赖稳定的派生值（Memo），禁止在响应式闭包里每次调用都重新构造数据集合。（反应式 UI 中刷新数据源会让正在播放的媒体元素被重建/重新加载） `R-react-ga95aa7`
- [ ] 写 Bootstrap（或同类）UI 时，禁止把 tooltip/popover 与 dropdown/modal 绑定在同一触发元素上；当两个浮层组件可能同时出现时，必须在组件的事件（show.bs.*）里显式写互斥 hide/disable 逻辑，不能依赖默认行为。（Bootstrap tooltip 与 dropdown 事件互相干扰：tooltip 挂在触发按钮上导致 dropdown 无法关闭） `R-univ-g3498f0`
- [ ] 设计跨进程/跨工具的位置或坐标协议时，必须采用消费方（编辑器、协议规范）的原生编码（line/column），禁止自造绝对偏移编码；且必须在 CRLF/Windows 环境下验证，不能只在 LF 环境测试。（位置编码用绝对字节偏移而非行/列，跨平台编辑器集成时才炸） `R-rust-g5b655e`
- [ ] 写需要被后续代码导航/注入的资源（标签页、窗口、文件）时，必须显式指定中性的初始状态（如 about:blank），禁止用 undefined/null/省略参数依赖平台默认行为充当占位符。（chrome.tabs.create 用 url: undefined 依赖默认新标签页，被系统搜索流程导航覆盖） `R-univ-g3d3c6b`
- [ ] 写 CSS/SCSS 间距时必须引用 spacing token 或至少组件内单一变量，禁止在不同断点/作用域重复硬编码同一属性；删除或修改父级值时必须检查并同步清理媒体查询内的覆盖声明。（首页代码块 padding 手写魔法值，移动端媒体查询残留无效规则） `R-univ-g925357`
- [ ] 写 CSS 渐进增强/兼容降级代码时，必须同时处理 @supports 守卫内部和外部的声明，并在改写后判断守卫是否仍有存在意义、无意义就解开；禁止假设一遍 walkDecls 能覆盖嵌套在 at-rule 里的声明，禁止在插件管线中用 Once() 读取依赖前序插件转换后的值（必须用 OnceExit()）。（CSS 渐进增强降级时只改了一半：color-mix 改写了但 @supports 守卫里的透明降级没跟上） `R-univ-g3cf801`
- [ ] 写 SCSS 嵌套时必须把所有属性声明放在嵌套规则之前，禁止在同一选择器块内让声明出现在 & 规则之后；若确需保持旧语义，必须用 `& {}` 显式包裹声明。（SCSS 声明写在嵌套规则之后，触发 sass mixed-decls 弃用警告） `R-univ-g3f15b2`
- [ ] 写 setTimeout/requestAnimationFrame 等延迟回调时，回调开头必须重新校验触发时的状态前提是否仍成立（或用可取消的定时器/AbortSignal）；禁止在延迟回调里无条件执行依赖'发起时刻状态'的副作用。（setTimeout 延迟回调未检查状态是否已失效，竞态下恢复旧 UI 状态） `R-univ-g9f2e6d`
- [ ] 写批量覆写共享配置（scale/domain/主题/样式）的代码时，必须先检测目标集合是否存在独立/分裂的实例（如双轴、独立 scale），存在则跳过对应字段；禁止假设集合内所有元素共享同一坐标轴或同一 domain。（brushFilter 对所有 mark 统一覆写 y scale domain，忽略双 Y 轴各自独立 scale） `R-univ-g5bda0a`
- [ ] 写框架/库内部运行时注入配置时，必须用专门命名的低优先级选项或 defaults-first 合并，禁止把内部值写进用户可配置的公共配置槽位（如 transform/custom/override 类字段）；凡是以 deepMix/assign 覆盖用户 options 的内部更新，先问'用户同名配置会不会被吞'。（内部注入配置用最高优先级覆盖用户设置，静默丢弃用户的 transform 配置） `R-univ-ge64b49`
- [ ] 在编写四舍五入/去噪格式化函数时，必须使用基于量级的有效数字（通过 log10 计算小数位数），而不是固定的小数位数；禁止对可能在多个数量级范围内接收值的数值使用固定的 `toFixed(N)`。务必使用极小（1e-11）和极大输入对该函数进行测试。（固定小数位数的 toFixed 丢弃了极小数值的有效数字） `R-univ-g62a8e6`
- [ ] 处理来自用户/磁盘的文件路径时，必须先校验存在、非空和扩展名再解码，失败走显式 fallback；禁止对可能为空串的 API 结果（如 Path.GetExtension）直接调用 Substring/索引，禁止用 try/catch 代替输入校验。（解码图片前未校验文件存在且非空，路径校验也不判空扩展名） `R-univ-g596e1c`
- [ ] 写浮层/弹窗关闭逻辑时，必须考虑关闭动作对下层可点击元素的事件穿透，禁止只调用 Hide/Remove 而不吞掉事件或设置冷却期守卫；凡是有多个处理器响应同一物理点击的场景，必须引入共享状态标志做互斥。（点击关闭搜索框时事件穿透误触列表项：缺关闭后的输入冷却窗口） `R-univ-g370c4c`
- [ ] 写涉及屏幕坐标/位图取样的 UI 代码时，必须先确认所有坐标处于同一 DPI 坐标系，跨 GDI/Win32 与 WPF 边界必须显式换算；禁止在窗口渲染完成（Loaded 后）之前截取窗口快照并用鼠标逻辑坐标索引物理像素位图。（拾色器在高DPI缩放下用GDI+ Bitmap物理像素坐标取色错位，应改为WPF内渲染快照按逻辑坐标取色） `R-univ-g9c4b31`
- [ ] 写事件/热键/消息回调时必须先套统一的防抖或节流包装再注册，禁止在回调体内用共享 bool + new Thread(Thread.Sleep) 手写节流；需要延时复位时用单个可复用的 Timer，禁止为每次事件新建线程。（手写 flag + Thread.Sleep 节流热键回调，未防重入泄漏且未用现成防抖机制） `R-univ-g1eae97`
- [ ] 写 WPF/XAML 中需要接收鼠标点击的元素时，禁止把 Background 设为 Transparent 或 Opacity=0——改用 alpha ≥ 0.01 的纯色画刷保证命中测试；事件处理必须挂在承载选择语义的容器（如 ListBoxItem）上，禁止依赖 DataTemplate 内层子元素转发点击。（WPF 中完全透明的元素（Opacity=0 / Transparent）不参与命中测试，点击事件失效） `R-univ-g70a91c`
- [ ] 写'枚举 -> 值'的转换器/映射函数时必须对未处理分支 throw 而不是返回默认值；给枚举新增成员时必须 grep 全仓该枚举的所有消费点（转换器、switch、字典）并逐一补齐，禁止只改定义和使用现场。（枚举新增值时漏改转换器分支，静默落入默认宽度导致列表显示不全） `R-univ-g5d8465`
- [ ] 写事件处理器时，若处理器内部会修改触发该事件的同一属性，必须先解绑/抑制事件再修改再恢复；禁止把 UI 焦点/激活事件当作窗口生命周期的唯一真实来源，必须配显式状态标志（如 lock/paused）守卫自动隐藏类行为。（WPF 窗口失焦依赖事件回调但缺少状态锁，且程序化改 Text 会重入自身事件处理器） `R-univ-gc088d0`
- [ ] 写主题/分级配色时，必须先确认每个槽位的语义方向（哪档最接近背景、哪档对比最强），禁止按调色板自身的明暗顺序直接填入有序槽位；新增主题后必须写跨主题一致性守卫测试。（Dracula 主题色阶顺序颠倒：调色板值被按数值直觉套入语义分级槽位） `R-univ-g1ce6de`
- [ ] 在树形结构上聚合子节点标志位时，必须先确认标志的作用域是「直接子节点」还是「任意后代」；凡属后者，禁止用单层 for-of children 循环，必须递归（或维护自底向上的传播计数）。（脏标记向 clip 容器传播时只查一层直接子节点，漏掉深层嵌套的脏后代） `R-univ-gdb77c8`
- [ ] 写跨库坐标/索引映射时必须先确认两套坐标系的轴方向和原点约定，换算逻辑必须收敛到单一函数并被所有写入/查询路径复用；禁止在多处直接复制构造坐标对象或依赖注释性假设代替公式。（引擎网格坐标系与应用逻辑坐标 Y 轴方向不一致，写入时未做显式翻转） `R-rust-g4ce888`
- [ ] 写『放宽过滤条件以保留缓存数据』的代码时，必须区分数据来源并考虑缓存值的过期语义；禁止把『字段非空』直接当作『字段当前有效』来为所有实体（尤其是持久存储的离线对象）回填实时状态（信号强度、在线状态等）。（放宽缓存富化条件时把『有缓存值』当作『当前有效』，导致过期状态永久显示） `R-univ-g25ef59`
- [ ] 写涉及文字/徽章的固定行高或 min-height 时必须以实际字体渲染度量为准（先用浏览器或视觉回归验证），禁止用算术推算的 rem 数值当作精确布局尺寸。（CSS min-height 硬编码小于实际渲染高度导致跨卡片对齐失败） `R-univ-g19ccd9`
- [ ] 写多分支渲染函数时必须把跨分支共享的结构性元素（占位/对齐/骨架）放到分支汇合后统一生成，禁止在一个分支里 early return 绕过共享布局逻辑。（在渲染列表项时提前 return 必须先保证所有分支都产出对齐所需的结构） `R-univ-g079875`
- [ ] 在 switch/分支分发前禁止对循环变量或共享输入重新赋值做分支特定变换；需要变换时在目标分支内部用局部变量或纯函数完成。写循环体时应把循环变量视为只读。（不要在分支分发前就地修改共享循环变量来服务单一显示模式） `R-univ-ga4323e`
- [ ] 写对比度相关的前景色逻辑时必须针对文字实际绘制其上的背景色计算（而不是面板背景），且必须收敛为调色板上的单一方法；禁止在每个渲染文件里复制粘贴 helper 或硬编码颜色假设。（前景色从错误的背景色推导，且对比度逻辑散落多处副本） `R-rust-g34e5b2`
- [ ] 写 flex-wrap 容器时必须核查每个直接子元素的宽度（w-full/flex-1 会强制换行），禁止让全宽子元素与自适应宽度兄弟共处同一个 wrap 容器。（flex-wrap 容器里全宽子元素会把旁边可变宽兄弟挤到下一行） `R-univ-g7474b9`
- [ ] 写 opacity-0/appearance-none 隐藏原生控件（select、input[type=date/file/color]）时必须显式设置系统色关键字（color: CanvasText; background-color: Canvas），禁止只靠容器配色假定弹层可读；键盘态样式用 :focus-visible 而非 :focus-within。（Invisible-styled native select leaks unreadable dropdown colors） `R-univ-g00e7f0`
- [ ] 写 flex 布局时必须给含长文本的子项加 min-width:0 并启用换行，给固定宽度的子项加 flex-shrink:0；禁止依赖默认 min-width:auto。（flex 子项缺少 min-w-0/shrink-0 导致长文本溢出不换行） `R-univ-g007cc0`
- [ ] 写 HTML 时，凡是要在'段落'里再分多个段落或包含块级内容，必须用 <div>/<figure> 等支持 flow content 的元素做容器；禁止在 <p> 内嵌套 <p> 或任何块级元素。（HTML 不允许嵌套 <p>：块级段落结构应使用 div 容器） `R-univ-gc6ac44`
- [ ] When writing a grid/flex container, any conditional or transient child (error flash, banner, toast placeholder) must be given an explicit layout rule (full-row span or absolute position) so its presence cannot reflow siblings; never leave i…（详见 manifest.json）（Inline error/message nodes must not occupy grid cells in card grids） `R-univ-g8b852e`
- [ ] 写 skip-link 时必须让 href 指向包裹全部主内容、且可接收键盘焦点（main 或带 tabindex="-1"）的元素；禁止只给任意 section 配一个匹配 id 就当完成无障碍。（跳转链接目标必须指向真正可聚焦的 main 区域） `R-univ-gc1c840`
- [ ] 写内联 SVG 时必须区分装饰性与语义性：装饰性必须加 aria-hidden="true"，语义性必须有可访问名称。禁止只靠 tooltip、title 或视觉样式传达控件含义；icon-only 控件必须有 aria-label 或 sr-only 文本；禁止用 hidden/visibility 类做对屏幕阅读器的隐藏，需用 sr-only。（装饰性 SVG 未标 aria-hidden、纯图标按钮缺少可访问名称） `R-univ-ge17f58`
- [ ] 写内联 SVG（纯装饰）时必须加 aria-hidden="true"；写 icon-only 按钮或 role="progressbar"/alert 等语义角色时必须提供可访问名称（aria-label 或 aria-labelledby）；禁止只用图标形状或颜色传达状态而不在 DOM 文本层补充等价信息（如 sr-only 标签）。（Decorative icons and icon-only controls shipped without ARIA semantics） `R-univ-gbcc074`
- [ ] 在修复对比度或任何状态相关样式 bug 时，必须列举出每一个产生该配对的状态×变体组合（hover/focus/active × light/dark），并对每一个组合进行修复和测试；禁止仅替换基础状态类并验证默认渲染情况。（无障碍修复遗漏深色模式下的 hover 状态，对比度 bug 在修复后依然存在） `R-univ-ga12ace`
- [ ] 写开关/手风琴/移动菜单等 toggle 控件时必须用原生 button + aria-expanded + aria-controls，禁止用隐藏 checkbox + label 的 CSS hack 或把 ARIA 状态属性挂在非交互元素上；做互斥选择器时必须用 fieldset+radio 继承原生键盘语义，禁止用装饰性 button 模拟；写 name/email/phone 输入框时必须加对应 autocomplete 属性。（用隐藏 checkbox + label 冒充开关控件，ARIA 属性放错元素导致可访问性失效） `R-univ-gf466e4`
- [ ] 写 grid/flex 布局时必须给可能包含不可断行内容（长命令、URL、代码块）的子项加 min-w-0 并在内部用 overflow-x-auto 处理溢出；禁止假设 1fr 列会自动收缩到内容宽度以下。可访问性 WCAG 1.4.10 要求任意视口（含 320px）下页面不得出现双向滚动。（栅格/flex 子项内容（不可断行长代码）撑破列宽导致 320px 横向滚动） `R-univ-g8ec849`
- [ ] 写 fixed/sticky 悬浮 UI 时，必须用 pointer-events-none 的全屏包装容器定位，并给可交互子元素设 pointer-events-auto；禁止让 fixed 元素以自身盒模型直接占据流外空间，除非确认其命中区域与视觉区域完全一致。（固定定位悬浮元素必须用 pointer-events-none 的全屏包装容器） `R-univ-gee8acd`
- [ ] 写 flex/grid 内部滚动容器时必须同时给 min-height:0（或 height:0）和 overflow，缺一不可；当页面宿主（canvas/地图/编辑器）会注册全局 wheel 监听时，禁止依赖浏览器默认滚动派发，必须在目标容器上用 { passive:false } 监听 wheel 并自行 preventDefault + 驱动 scrollTop。（嵌套滚动容器未自行处理 wheel 事件，被宿主 canvas 的 capture 监听器劫持为缩放） `R-univ-g1ab90a`
- [ ] 写『重置/同步 UI 状态为默认值』的逻辑时必须先判断当前值是否已等于目标值（幂等守卫），禁止无条件覆写会吞掉用户调整或序列化恢复的值。当某状态字段会被框架/外部代码写入时，必须明确唯一合法写入方，必要时用只读属性隔离外部写入，禁止用『每次强制写回』来对抗污染。（重置节点尺寸时无条件覆盖 widget.width，丢失外部/序列化的尺寸） `R-univ-g5b5ba5`
- [ ] 写属性/配置名归一化逻辑时，必须把元素类型或命名空间作为参数传入并据此选择映射表；禁止只依据数据值本身做全局查找，也禁止用"仅匹配某一个标签名"来近似整个类别。（属性名标准化转换未按元素类型区分作用域（HTML/SVG 属性表混用）） `R-univ-ga3f726`
- [ ] 写 ShortcutsItem / 快捷键帮助条目时必须用 accelerator 字段给出实际键位组合，禁止只用 action-name 代替快捷键声明。（快捷键帮助文档用 action-name 冒充 accelerator，展示的快捷键实际未注册） `R-univ-ge6de94`
- [ ] 写'边遍历边删除'的循环时，必须只在未删除元素时推进索引，或改为倒序遍历/收集后统一删除；禁止在同一循环里对有序索引容器调用 remove/removeAt/delete 后仍无条件 i++。（在按索引遍历容器的循环中调用 remove() 会改变索引语义，导致跳过元素） `R-univ-gd1720e`
- [ ] 写 icon-name / image 资源引用时必须先在官方图标库确认该名称（含 -symbolic 后缀等约定）确实存在，禁止凭语义猜一个字符串。（icon-name 必须使用当前主题实际存在的图标名，不能用想当然的语义名） `R-univ-g8c8098`
- [ ] 在 flex/grid 容器内写 position:sticky 时，必须同时给该子项 align-self: flex-start（或确认父容器不是默认 stretch）；禁止假设 sticky 在任意布局里默认生效，必须验证实际滚动行为。（position:sticky 在 flex 子项上失效：缺少 align-self:flex-start） `R-univ-ga43cb3`
- [ ] 写引用外部资源的 URL 时必须集中为常量并用守卫测试/CI 脚本校验可达性，禁止把完整 URL 作为魔法字符串内联复制到多处。（硬编码外部 CDN 资源 URL 指向过期仓库/错误文件名） `R-univ-g61cb2d`
- [ ] 写调用点时必须解构函数返回的完整元组，旁路信息（notice/warning/诊断）必须汇入统一的用户可见通道，禁止用 .0、_ 或单独 let 丢弃元组元素；给函数增加返回值时必须 grep 所有旧调用点并逐一更新。（Caller ignores secondary return values (notices), silently dropping user-facing information） `R-rust-g268f74`
- [ ] 写窗口/覆盖层定位代码时必须显式区分逻辑尺寸与物理像素并只用 scale_factor 做换算，禁止把 outer_size/inner_size 等运行时读取值当作布局依据。（混用逻辑坐标与物理坐标导致窗口定位在多 DPI 下错位） `R-rust-g285798`
- [ ] 写无框（decorations:false）窗口时必须自己补回 resize 能力：前端 8 方向热区 + startResizeDragging + 对应 capability 权限，缺一不可；写 Linux/桌面窗口初始尺寸时必须运行时读取 current_monitor().work_area() 和 scale_factor() 后 clamp，禁止静态换算 GDK_SCALE/GDK_DPI_SCALE 模拟 Wayland 分数缩放。（Wayland 分数缩放依赖 GDK 整数缩放换算，且窗口尺寸硬编码未按 monitor 工作区裁剪） `R-react-gac2942`
- [ ] 写涉及 HiDPI/缩放的窗口或布局代码时，必须先确定每个数值是逻辑像素还是物理像素，并选定一种单位贯穿整条计算链（推荐：前端上报真实 devicePixelRatio，统一乘成物理像素）；禁止用环境变量、GTK scale_factor 等间接量去猜测 webview 实际渲染比例并在 Logical/Physical API 间写 if 分支。（不要混用逻辑像素与物理像素来设置窗口尺寸——以测得的 devicePixelRatio 统一换算后再统一使用物理像素） `R-electron-g480f15`
- [ ] 写涉及显示器/窗口尺寸的代码时，必须显式声明并区分逻辑像素与物理像素两个坐标系，任何乘除 scale 的换算只做一次且注明对象；禁止把 UI 队列的 slice(0, limit) 结果直接当作与渲染方向一致的顺序——若视觉是从底部堆叠，必须 reverse 或取队尾。禁止用宿主窗口 padding/shadow 等视觉 hack 来补偿 webview 缩放误差。（DPI 缩放与物理/逻辑坐标混用导致窗口和提示堆叠尺寸错位） `R-rust-g0feec8`
- [ ] 写 SCSS/BEM 样式时，如果元素会被移动、复用或需要约束元素类型，必须用 @at-root 或独立顶层选择器显式声明完整选择器；禁止依赖嵌套 `&__` 写法隐式继承父级层级。（SCSS BEM 嵌套编译出错误选择器导致标签样式失效） `R-univ-ga932ba`
- [ ] 写 HTML/XML 时必须在创建开标签的同一编辑步内写好闭合标签；禁止以局部 diff 方式插入结构标签后不做整体配对检查即提交。（HTML 中嵌套容器只开不闭导致布局塌陷） `R-univ-g7524c6`
- [ ] 写'勾选即生效'的开关控件时必须让每个控件独立成 form 并 onchange 自动提交到幂等的单行端点；禁止把这类开关并入需要额外点 Save 的大表单、禁止对它们用 replace-all 全删重插。（把独立开关复选框塞进大表单的 replace-all 保存模型，与用户'勾选即生效'的心智模型冲突） `R-rust-g26cf9e`
- [ ] 改写第三方库消费的 DOM 元素类型或属性名时，必须先确认库读取的是 DOM property 还是 attribute，并禁止只在与库交互的下游回调里逐点补救；应保留标准契约或集中适配，并补 e2e 断言库的可见输出而非仅断言资源加载成功。（把依赖标准 DOM 属性的第三方组件数据源换成非标准元素后，仅靠自定义 title 函数修补标题，未恢复属性契约本身） `R-univ-g522281`
- [ ] 写移动端窄屏媒体查询时必须对每个压缩容器显式决定'隐藏什么、可滚动什么'，禁止依赖 flex/min-width 默认收缩让内容自然挤压；凡是 sticky/fixed 悬浮在其他内容之上的元素（含 disabled 态），禁止使用 opacity < 1 表达状态，必须用不透明背景色。（移动端窄屏压缩 UI 时，把弹性收缩空间分配给错误容器且忽略覆盖层穿透） `R-univ-g24acc0`
- [ ] 写 commit 时必须让改动范围与 commit 消息声明的目的一致，禁止把格式压缩/重构混入 bug 修复 commit；源码 CSS 禁止手动 minify，压缩必须由构建工具完成。（手写压缩 CSS 破坏样式且 commit 内容与标题不符） `R-univ-g505ea3`
- [ ] 写用户可见文案时必须过拼写检查（codespell/cspell 入 CI）；禁止在 format 字符串里手拼未经校验的长文案。（用户可见字符串中的拼写错误（Environemnt→Environment）） `R-univ-gb20054`
- [ ] 写字符串匹配/查找逻辑时，必须在比较点对两侧数据做同一归一化（lowercase/trim 等），禁止假设'某一边已经在别处处理过'。任何 contains/eq 比较前先确认两边口径一致。（搜索匹配前未将查询字段与输入统一为小写，导致大小写不一致时匹配失败） `R-rust-g2c24ee`
- [ ] 写大小写不敏感匹配时必须对比较双方（haystack 和 needle）做同一种归一化，禁止只折叠其中一侧就调用 contains/eq。归一化应在循环外对查询做一次，而不是混在每个比较表达式里。（大小写折叠只做了一边：haystack 转小写但查询串没转，导致大小写敏感匹配） `R-rust-g40f7b3`
- [ ] 写跨桌面环境的启动/激活封装时，必须让平台专属参数（action 名、timestamp、platform-data）作为显式参数贯穿整个调用链；禁止用吞掉参数的统一接口或 Default 值来'简化'签名。（桌面入口激活时传错 action/context，GNOME/COSMIC 下激活行为不一致） `R-rust-g60be51`
- [ ] 写模糊/评分匹配时必须按词粒度拆分候选字段并基于真实样本校准阈值，禁止把长字符串整体拼接进匹配向量、也禁止使用未经校准的魔法阈值（如 >0.6）。（模糊匹配阈值过低且匹配字段过粗导致窗口标题误匹配桌面应用） `R-rust-g42ed3c`
- [ ] 写路由跳转时必须引用集中声明的路由常量/枚举，禁止在组件里硬编码裸路径字符串；临时禁用路由或功能调试后，提交前必须恢复并用 CI 冒烟测试验证每个 Link 的目标路由存在。（调试期禁用的路由/链接被遗留，且硬编码绝对路径未适配子目录部署） `R-rust-g4c2a68`
- [ ] 写被构建工具消费的 HTML/模板文件时，必须保留框架要求的全部占位符（如 {HEAD}、{SCRIPT}、{{content}}），禁止把它们当作可删除的标记；自定义第三方脚本时先检查默认模板与框架期望的差异。（自定义 index.html 模板缺少 Dioxus 占位符，导致构建产物丢失框架注入的脚本和样式） `R-rust-g077acc`
- [ ] 写跨语言副作用（eval/生成 JS 字符串）时必须让每个 prop/signal 变化都重新生成并执行对应代码，禁止把运行时值一次性 format 进只跑一次的字符串；禁止用固定 setTimeout 数值来等待 DOM 或实例就绪，必须轮询到目标存在才执行。（Props 值被烘焙进一次性生成的 JS 字符串，后续更新失效） `R-rust-g1fb7b2`
- [ ] 写 SPA 的 index/根组件里的静态资源引用时必须用以 / 开头的绝对路径或框架 asset API；禁止在 history 路由的 SPA 中用 ./ 或 ../ 相对路径引用 CSS/JS/图片。（SPA 内静态资源引用用相对路径，子路由刷新后 CSS 失效） `R-rust-g762cb5`
- [ ] 写供模板/渲染层调用的格式化助手时必须把解析失败当作正常输入处理并回退到通用展示（如中间省略），禁止 expect/unwrap/数组越界切片；任何按索引截断字符串必须按字符（chars/grapheme）操作，禁止按字节索引。（在模板/渲染层调用的格式化助手禁止 panic：解析失败要回退，不能 expect/unwrap） `R-rust-g6fba09`
- [ ] 写'刷新 + 加载更多'共用数据加载函数时，必须在刷新入口先重置页码和已累加数组（或用 replace 语义），禁止在回调里无条件 concat 到旧列表。（下拉刷新未先清空列表，分页 concat 导致数据重复） `R-univ-gc1173d`
- [ ] 写 HTML 模板或拼接 UI 模板代码时，必须先扫描页面中已存在的 <script>/<link> 引入再新增依赖，禁止对同一第三方库重复引入；生成 <script> 标签时必须核对协议一致性（本例还混用了 http:// 导致 HTTPS 页面 mixed content）。（模板拼接时重复引入 jQuery，旧版本覆盖新版本导致运行时 API 缺失） `R-univ-g959895`
- [ ] 处理 UI 交互事件时，必须检查当前组件状态（如是否已打开/聚焦），禁止在组件已激活时重复触发唤醒逻辑。（已激活 UI 状态下仍响应唤醒事件） `R-rust-g5b3c82`
- [ ] When registering a Windows window class, you must explicitly set hCursor to a valid system cursor; do not rely on defaults or null values.（Windows WNDCLASS Missing Cursor Defaults to Busy Hourglass） `R-rust-gc373f5`
- [ ] 写状态开关（modal/session/feature flag）时，必须在每个'打开/启用'入口显式设置全部相关字段的初值，禁止把初始化只放在'关闭'回调里假设下次打开前会经过它；同一属性快速往返（关了又开）不会可靠触发 change 回调。（状态复位依赖 change 回调：关→开同一帧内回调不触发，复位逻辑必须放在打开侧） `R-univ-gc983f3`
- [ ] 写任何会改变状态的操作时，必须先枚举它对所有附着/关联状态（定时任务、后台流程、跨设备同步）的副作用；凡副作用不可逆或非用户预期的，禁止直接执行，必须先向用户显式确认并在确认文案中说明哪些部分不可恢复。（带副作用的破坏性操作未经确认直接改变隐藏状态） `R-rust-gf972b0`
- [ ] 写条件分支时必须先自问"这个条件的两个分支是否都可能为真"，凡是比较函数结果与其输入（如 ceil(x)>=x）必然恒真，禁止把死分支当作回退逻辑。对值域做 clamp/wrap 时必须用 >= / <= 处理边界越界，禁止只用 === 判定精确边界值。（恒真分支条件让取整逻辑退化为向上取整，且范围约束只覆盖精确边界值） `R-univ-g241d6e`
- [ ] 写基于 offsetTop/scrollTop 的区间定位逻辑时，必须先用单一单调谓词（如 itemTop <= max）遍历求解，禁止依赖'前一个兄弟元素'的关系或加 contentHeight/padding 等魔法补偿值来修补特例；发现需要第三个以上特例分支时必须停下来重设计判定条件。（滚动同步边界条件用组合不等式判断元素是否越界，特例补丁越打越复杂） `R-univ-g2c318e`
- [ ] 写布局/排版代码时必须在所有会改变可见文本的变换（隐藏、替换、截断、装饰）之后计算宽度和坐标；禁止用源文本宽度作为布局依据。凡是后处理会修改 span 内容的管道，度量阶段必须拿到变换后的最终 span。（布局列宽在文本变换(装饰/隐藏URL)之前计算，导致错位） `R-rust-gea89c8`
- [ ] 写'可重新加载/可重放的状态源'枚举时，必须让每个变体携带重载所需的原始数据快照（或显式标注不可重载）；禁止在 reload/refresh 逻辑里用只匹配部分变体的 if-let/match 静默吞掉其余分支。（源状态只存了路径引用，stdin 等一次性输入没有保留原文，resize 重载时静默跳过） `R-rust-g41ad68`
- [ ] 写终端 TUI（ratatui/crossterm 等）时必须让 view/render 函数返回它依赖的所有终端状态（光标位置、标题等），禁止在渲染/提交层硬编码位置常量；当某默认值『恰好看起来正确』时必须当作坏味道而非兜底。（view 函数只产出画面不产出光标，渲染层硬编码光标位置导致输入态下光标错位） `R-rust-ga96e36`
- [ ] 写启用 break_words 的文本换行时，必须先检查首个单词能否放进一个完整行，放得下就先断行，禁止让残宽直接触发词中断开。（文字换行时残宽极小导致单词被从中间截断） `R-rust-gd489b3`
- [ ] 写枚举消费逻辑时必须用穷尽 match 并为'忽略其他变体'写出显式 `_ =>` 分支；禁止用 `if let`/`let-else` 单变体解构处理'功能应覆盖所有变体'的场景。新增枚举变体时必须 grep 该枚举的所有解构点并同步更新。（新增枚举变体后 match 只处理旧变体，代码块内容被静默跳过） `R-rust-ga6179c`
- [ ] 写滚动/定位/分页逻辑时，必须把目标坐标 clamp 到 [0, content_height - viewport_height] 的合法区间；禁止直接把目标 y 或 index 赋给 scroll/offset 而不校验视口边界。涉及文档末尾的目标要用端到端测试覆盖。（滚动到目标位置时未考虑剩余内容不足一屏导致的视口越界） `R-rust-g3f8bce`
- [ ] 写文本布局/定位逻辑时，必须从实际渲染输出反查元素位置，禁止对换行/折行行为做静态列数心算或用'assumes X'注释代替验证。任何'元素不会被换行'的假设必须用覆盖折行场景的测试显式证明。（不要用静态列偏移假设布局——从渲染结果反查元素位置） `R-rust-g40f105`
- [ ] 写多分支副作用处理（如 open/navigate/dispatch）时，必须用互斥的 if/else-if 显式区分输入类型，禁止把不同分支的动作写成顺序执行的平级语句；分发函数在无法处理输入时必须返回错误而不是无条件 Ok(())。（处理链接时未区分本地路径与 URL，且分支间存在隐式 fallthrough） `R-rust-g3279ee`
- [ ] 写客户端 DOM 增强/后处理代码时，必须枚举该语义元素所有可能的 DOM 形态（自己产出的、服务端/插件预渲染的），并用幂等方式统一处理；禁止把‘缺少我方标记’当作跳过条件。（客户端增强器只识别自己产出的 DOM，服务端/上游已渲染的元素被静默跳过） `R-rust-g1af29e`
- [ ] 写内嵌 WebView/JS 与原生宿主交互的功能时，必须把 Web 侧逻辑导出为全局具名入口并通过消息通道回传结构化结果（含失败分支），禁止把功能写成一次性闭包副作用或静默吞掉错误后只改 UI。（Web 端自动更新检查的结果无法触达原生侧，手动检查必须作为独立入口重新桥接） `R-rust-g57d474`
- [ ] 写程序化 focus()/scrollIntoView() 时必须传 preventScroll:true（或先存后恢复 scroll 位置），禁止裸 focus 大容器内元素；写模式切换逻辑时，互斥操作必须在入口处 return 拒绝并隐藏对应 UI，禁止用“静默退出当前模式”来消解冲突。（focus() 隐式滚动劫持：进入编辑模式时程序化 focus 把长文档滚到底部） `R-rust-g27999e`
- [ ] 给已有 UI 加新功能时，禁止重写既有 DOM 结构、类名或 CSS 视觉样式；只能在现有结构上增量添加节点，并为关键界面写『结构保持』守卫断言（旧类名/标记必须仍存在）。（新增功能时重写既有 UI 结构与视觉样式，导致已验证的空状态界面回归） `R-rust-g944188`
- [ ] 写自定义渲染/预览页面且存在 <base href> 或 file:// 协议环境时，必须用事件委托显式接管纯 #fragment 锚点点击并 preventDefault，禁止依赖浏览器对锚点的默认导航行为。涉及非 ASCII 标题锚点时必须先 decodeURIComponent 再查 getElementById。（页面存在 base href 时 in-page 锚点被解析成相对 URL 导航） `R-rust-g41601c`
- [ ] 写'夺回 DOM 状态（焦点/选区/滚动位置）'的代码时，必须在快照后于多个异步时机（setTimeout 0、requestAnimationFrame、短延时）重复恢复，禁止只依赖单个 setTimeout(0) 就认为时序安全；会破坏该状态的操作（window.find、重排、条件渲染）之前必须先快照 selectionStart/selectionEnd。（setTimeout 一次性恢复焦点不足以对抗后续异步重排/重绘，需多时机重复恢复） `R-univ-gd8b261`
- [ ] 写文本布局/渲染的宽度计算时，必须在 wrap（换行）之前确定所有会占用行宽的前缀（缩进、序号、边框）的最大宽度，并把它们从可用宽度中预留；禁止在换行完成后再修改任何行的前缀宽度而不重新校验总宽。写布局测试时必须覆盖宽度进位边界（9→10、99→100）并断言每个渲染行不超过视口宽度。（换行之后再追加缩进会导致文本溢出视口被裁剪） `R-rust-gfe7993`
- [ ] 写“把 AST/嵌套结构拍平成文本”的代码时，必须为每个节点边界显式恢复源文本中的分隔符（空格/换行）；禁止直接拼接节点字符串而假设空白信息仍在。对跨行/跨节点的 span 必须加渲染测试。（Flattening markdown AST nodes drops whitespace introduced by soft line breaks） `R-rust-gac39fe`
- [ ] 写视口/渲染重排逻辑时，必须在重建布局前把 scroll 位置换算成与布局无关的语义锚点（源行/元素 id），重建后用锚点反算新 offset；禁止直接沿用旧的渲染行 offset 或在查找函数越界时返回默认初始值（应 clamp 到最近的有效元素）。（重排视图（re-wrap/resize）时丢失用户滚动位置） `R-rust-g9a190e`
- [ ] 在编写 TUI 组件时，必须在绘制时从单一状态字段派生显示状态；禁止在事件处理器中突变与绘制内容平行的镜像状态。在设置面板尺寸时，必须从内容中计算高度/宽度（rows.len()、最长行等）；禁止使用与内容解耦的硬编码幻数尺寸或坐标。（TUI 帮助面板状态镜像陈旧与硬编码尺寸） `R-rust-ga9f0b8`
- [ ] 编写 TUI/分割布局代码时，必须根据面板当前的可见性状态来计算每个面板的高度（关闭 = 0 行或最小值），并且严禁仅通过设置/配置标志来限制保留区域。所有光标/分页逻辑必须重用相同的计算高度，严禁自行重新计算。（保留型 TUI 面板按『打开时』的尺寸预留空间，即使它当前是关闭状态） `R-rust-g7f83c5`
- [ ] 写响应式 CSS 时，修改父容器高度（height:auto、移除定高）必须同步检查所有 height/百分比/100% 子级是否依赖该确定高度；禁止只改父级媒体查询而留下子级 height:100%，用 min-height 或 absolute inset 替代。（百分比高度依赖父级确定高度，移动端 height:auto 下静默塌陷） `R-univ-g5bb0b9`
- [ ] 写 CSS 对齐时必须先确认目标是「盒子的左/右边缘对齐」还是「盒内文本对齐」：边缘对齐禁止只写 text-align 就收工，必须让相邻元素共享同一容器宽度与 padding（box-sizing:border-box）；见到 margin-inline:auto + text-align:start 组合声称'左对齐'时要警惕。（text-align:start 不等于左边缘对齐：块级盒仍在居中） `R-univ-g08e74a`
- [ ] 修移动端贴边问题时必须先定位是容器缺统一 gutter 还是单元素问题，禁止只给触发报错的那一个选择器手补 padding；修复必须说明为何同类元素不会复现。（移动端 padding 修补只治单一选择器，未统一容器内边距策略） `R-univ-g379aaa`
- [ ] 写 flex 布局切换 flex-direction 时必须重置子项的 flex-basis（以及按主轴语义设置的 grow/shrink、width/height），禁止假设子项尺寸提示在轴向翻转后仍然成立。（Media query 改 flex-direction 后未重置 flex-basis，宽度提示泄漏为主轴高度） `R-univ-gd755a4`
- [ ] 写 flex/grid 行内含固定尺寸子项（圆形、图标、徽章）时必须加 flex-shrink:0 或 min-width；写含可换行文本的双栏 flex 行时必须提供窄屏断点降级为堆叠布局，禁止假设内容只占一行。（桌面优先的 flex 布局未在窄屏/挤压场景下验证，导致重叠与变形） `R-univ-g15e348`
- [ ] 写移动端 Web 的 input/textarea/select 样式时必须把 font-size 设为至少 16px；禁止给可聚焦表单控件设小于 16px 的字号，即使设计稿标的是 15px。（移动端输入框 font-size 小于 16px 触发 iOS Safari 自动放大页面） `R-univ-ga0d4ba`
- [ ] 写键盘导航/游标移动时必须让视图状态（滚动、可见性）跟随逻辑状态，禁止只改索引不处理越出视口；使用 scroll_to_item 这类按子元素下标工作的 API 前必须确认列表是扁平渲染的，行有分组/折叠嵌套时禁止直接用；在绘制/测量回调里改滚动并触发重绘时必须有收敛条件，禁止每帧无条件 notify。（键盘选择列表项时未把游标行滚进视口，且不能盲用 scroll_to_item） `R-rust-gf6e843`
- [ ] 写「移除/收起一个可能持有键盘焦点的 UI 组件」的代码时，必须在收起后把焦点显式交回存活的宿主（容器或弹窗根）；禁止只清状态不迁移焦点，禁止同一个关闭动作用户入口（按钮/Esc/保存）各写一份收起逻辑。（收起子表单前不交还焦点，焦点悬空导致 Esc 等键位事件失效） `R-rust-gff48b0`
- [ ] 写任何可被键盘（Esc/方向键/快捷键）操作的浮层、弹窗时，必须在打开它的同一段代码里检查并接管焦点，禁止只改『打开标志』而假设焦点会随点击自然迁移。（弹出浮层被点击打开后必须把焦点收进自己的容器，否则快捷键处理随焦点漂移而失效） `R-rust-g46fa72`
- [ ] 写 GUI/框架代码调用可能重入事件循环的平台 API（嵌套 runloop、COM pump、模态对话框）时，必须先在借用作用域内把所需状态收集为 owned 数据、放掉 &mut 借用再调用；禁止在持有框架全局状态可变借用期间执行这类调用。不要因为'在 macOS/Linux 上没事'就认为借用纪律正确。（GUI 事件回调里嵌套建窗口资源时持长借用导致重入/死锁） `R-rust-g2d1e2c`
- [ ] 写 hover/悬停状态判定时，必须确认所用 API 在滚动、键盘输入等输入抑制窗口内的语义（是否会被 freeze 或模态清零），并用几何 hit-test 或专用查询替代瞬态信号；禁止只监听单一事件源（如 MouseMove）来驱动 hover 状态刷新——滚动、退出事件也必须触发重绘。（悬停判定不要用 hover 冻结态的 is_hovered，滚动期间用 hit-test/scroll 查询） `R-rust-g3368c5`
- [ ] 写基于滚轮事件的离散步进（缩放/翻页/切档）时必须先把 Lines delta 按系统每格行数折回格数再乘步长，禁止直接用固定像素行高换算；连续触控板（Pixels）才原样用像素值。（滚轮缩放直接按 Lines 折像素，倍数随系统每格行数设置漂移） `R-rust-g82c8f4`
- [ ] 写等宽/特殊字体时必须通过项目统一的字体 helper 指定具体字体名并配置 fallback 链，禁止直接写 "monospace" 等 CSS 通用族名。为语义状态选色时必须用调色板中专为本语义定义的那一档，并在暗色/亮色主题下校验相邻档位可区分，禁止凭色相近似随手复用。（依赖平台无关的通用字体族名（如 "monospace"），在 DirectWrite/原生文字系统下静默回落） `R-rust-g630633`
- [ ] 在使用 CSS 变量主题系统时，禁止让任何颜色值绕过 token 层；当预处理器函数（lighten/darken/fadeout）不能作用于 var() 时，必须改用 color-mix() 等运行时函数派生，而不是回退到硬编码字面量。（预处理器颜色函数无法作用于 CSS 变量，导致硬编码色值在暗色主题下漏改） `R-univ-gd88936`
- [ ] 写全局样式重置或 body/svg 级规则时，禁止声明 fill、stroke 等 SVG 可继承呈现属性；确需着色时必须限定到具体图标类作用域，或用 :where() 保持零特异性。（全局 CSS 选择器给 SVG 图标设置 fill，覆盖第三方图标的 fill 属性） `R-univ-gc0be0c`
- [ ] 凡是把外部/平台返回的列表与另一个按下标对应的输入做配对时，必须先显式排序或显式断言顺序契约，禁止依赖枚举返回顺序作为隐式映射。（外部枚举结果未排序即按下标消费，导致 URL 与显示器错位） `R-rust-g983fe0`
- [ ] 写 CSS 单行截断（text-overflow:ellipsis）时必须确保它作用在 block 或 flex item 上，压缩 sibling 内容时给文字侧 min-width:0、给图标/徽章 flex-shrink:0；禁止把 ellipsis 与 max-width 直接挂在 inline 元素上。（text-overflow:ellipsis 在 inline 元素上失效，需包一层 block/flex 容器并给 min-width:0） `R-univ-g12f992`
- [ ] 写 position:fixed/absolute 且提升 z-index 的覆盖层（drawer/modal/tooltip/toast）时，必须显式声明 background（可用主题变量），禁止依赖继承或默认 transparent。（Fixed-position overlay/drawer must declare its own background, not inherit transparency） `R-univ-gc2a1ff`
- [ ] 为位数会随内容增长的列（行号、序号、计数器）设置宽度时，禁止写死 2ch/3ch 等最小猜测值，必须用 auto/min-width 自适应或按真实上限（如 4 位行号）验证。（代码行号列宽硬编码为 2ch，超过 99 行后数字被截断） `R-univ-g1bc0a9`
- [ ] 写 CSS 排版比例体系（标题阶梯、间距）时必须统一使用同一种相对单位（全 em 或全 rem），禁止在同组规则里混用；修改 body/根字号或媒体查询基础排版时必须重新核对所有依赖它的 em/rem 尺寸。（CSS 标题字号单位混用 em/rem 导致层级缩放不一致） `R-univ-g3b01c6`
- [ ] 写上下文切换（tab/窗口/会话/路由切换）时必须枚举并重置所有共享的瞬态状态（模式、缓冲、选区、pending 操作），禁止假设瞬态状态只属于单个上下文；复位时优先整体重建状态对象而非逐字段清理，并为每个切换入口配守卫测试。（全局 UI 状态未在上下文切换（tab 切换）时重置，瞬态模式跨上下文泄漏） `R-rust-gf237aa`
- [ ] 写键盘/输入事件处理时必须把 modifiers（以及按键 kind）纳入模式匹配条件，禁止只解构 KeyCode 就当作普通字符输入；文本输入分支必须显式 guard 允许的修饰符组合，其余修饰键事件必须显式忽略或交给快捷键处理。（键盘事件匹配只看 KeyCode 不看 modifiers，Ctrl 组合键被当成普通字符输入） `R-rust-ga87518`
- [ ] 调用 clamp(min, max) 时必须先证明 min <= max 在所有输入下成立；凡是上界来自用户/环境输入（终端尺寸、视口、文件大小）的场景，禁止直接用 clamp，改用 .min(upper).max(lower.min(upper)) 并对上界 <= 0 提前返回。UI 布局测试必须覆盖极端小尺寸（如 1x1）而不只是常规分辨率。（u16::clamp panics when min > max — size clamping must not assume lower bound <= upper bound） `R-rust-g245f76`
- [ ] 写 HTML/模板标签时，闭合标签必须依赖编辑器自动补全或格式化工具，禁止在自动补全生成的 </div> 之后手工追加字符；提交前必须用 HTML 解析器/linter 校验模板输出。（HTML 模板手写闭合标签时留下残缺的 </divdiv>） `R-univ-gc27c61`
- [ ] 写 design token / 主题常量时必须逐字拷贝权威参考实现的值并注明来源，禁止'凭印象'微调数值；对标某框架的 port 项目必须与参考做 token 级 parity 校验。（Design token values hand-tuned instead of copied from the canonical reference） `R-univ-gb33e3d`
- [ ] 写组件深色主题样式时必须覆盖所有主题切换机制（class 切换与 prefers-color-scheme），禁止只写媒体查询一条路径；新增颜色规则前先确认组件的主题入口是哪一种。（深色主题只写了 prefers-color-scheme 媒体查询，漏掉 .dark 类选择器路径导致强制深色模式下对比度失效） `R-univ-g50ef42`
- [ ] 写 UI 组件的 CSS class、token 或枚举值时必须先从库的文档或源码抄写确切名称，禁止凭缩写习惯臆造类名。（演示页使用臆造的 CSS 类名 btn-tn，库中实际是 btn-xs，样式静默失效） `R-univ-g5ca0cc`
- [ ] 写 CSS 位移/开合动画时必须使用 translate3d(x,y,0) 并只过渡 transform/opacity，禁止对 width/height 等布局属性做 transition 或只用 translateX 百分比作为跨浏览器动画的唯一实现。（CSS transform 动画只用 translateX 触发 IE/Firefox 下定位/重绘 bug） `R-univ-g8a36f3`
- [ ] 写 README、文档和 UI 模板中的外链时必须直接使用真实目标 URL（可带显式 UTM 参数），禁止使用 hubs.ly 等第三方跳转短链承载关键入口链接。（文档/README 中使用第三方营销短链（hubs.ly）代替可直接追踪的真实链接） `R-univ-g6e6374`
- [ ] 写『替换 deprecated API』代码时必须先读替代函数的文档确认语义等价，禁止把废弃警告当作纯重命名任务机械改名。（用已废弃的 API 替代函数没有语义等价时直接机械替换） `R-rust-g566f4e`
- [ ] 在编写手动像素位打包（shift/OR 到 u32 缓冲区）时，必须使用常量 alpha 设置所有 4 个字节（32 位）；禁止仅打包 R/G/B 而将高位字节留空。（位打包像素缓冲区时省略 alpha 通道） `R-rust-gf26417`
- [ ] 写 cfg!()/#[cfg()] 条件时必须使用 std/cargo 定义的已知谓词（debug_assertions、test、target_os 等）或 Cargo.toml/check-cfg 中显式声明的自定义 cfg，禁止凭其他语言直觉杜撰谓词名。CI 必须开启 unexpected_cfgs 为 deny/warn 使拼写错误在编译期暴露。（cfg!(debug) 静默求值为 false，调试断言分支永远不触发） `R-rust-g45fc3a`
- [ ] 写带嵌入语法（数学公式、代码块、自定义围栏）的文本解析时，必须先确认宿主解析器的块级规则是否与嵌入内容冲突，冲突时用可还原的屏蔽预处理；禁止直接信任解析器对嵌套上下文的判定。凡是改动解析逻辑，必须同时为转义、未闭合、CRLF、嵌套容器等边界补回归测试。（Markdown 公式块内的行首等号被 Setext 标题语法误判，需在解析前按上下文屏蔽） `R-rust-g833088`
- [ ] 写任何文本换行、截断、宽度对齐代码时，必须以 grapheme cluster 为最小单元并用 UAX #14 断行库找断点；禁止按 char/code point 计宽或用 is_whitespace 作为唯一断行依据。（文本换行按 char/空格切分而非 grapheme/Unicode linebreak，组合 emoji 被拆碎且列宽错位） `R-rust-g82a399`
- [ ] 写 UI 命中区域/布局注册时，必须使用绘制函数实际采用的值（clamp/裁剪后的返回值），禁止从原始状态二次读取同一输入；凡是副作用函数返回了“生效值”，后续消费一律用它。（点击区域注册必须使用渲染时实际生效的（clamp 后的）偏移，而非原始状态偏移） `R-rust-g0cfc17`
- [ ] 写按键/快捷键分发时必须先处理所有显式修饰键组合，再用一个兜底守卫丢弃带 Ctrl/Alt/Super 的字符键，最后才匹配裸键；禁止只按 KeyCode/字符匹配而不校验 modifiers。（TUI 键位匹配只看 KeyCode 不排除修饰键，Ctrl 变体误触发裸字母命令） `R-rust-g38ffb2`
- [ ] 写内联定界符（highlight/code/emphasis 等成对标记）解析时必须先验证 closer 在同一行内存在且中间有内容，未配对的定界符必须原样可见、保持普通样式；禁止用简单翻转状态的方式消费开标记，禁止让跨块残留的开关状态替代配对验证（block 边界重置只能是兜底）。同理，渲染降级路径（如 stacked table）必须覆盖退化输入（只有表头/空体），不能假设 rows.len() > 1。（Markdown inline-delimiter parser assumes every opener gets a closer, leaking style across blocks） `R-rust-gf15433`
- [ ] 写固定尺寸布局/TUI 绘制时必须把布局算成纯函数并对传入 area 做 fit 校验，放不下必须降级渲染，禁止直接 clamp 到最小值继续画、禁止假设面板尺寸永远足够。（TUI 布局硬编码尺寸绘制，未校验结果是否溢出面板 Rect） `R-rust-g9bdcd7`
- [ ] 写 UI 选中项/状态机的属性读取时，必须假设存在过渡态或哨兵变体使属性缺失，禁止对可返回 None 的派生属性直接 unwrap/expect；确信不变量成立时用 expect("理由") 并在注释中说明依赖的状态约束。（对可能缺失的派生属性用 unwrap/expect 造成 UI 状态边缘触发 panic） `R-rust-g0bea78`
- [ ] 写修复/重构 commit 时必须先删除所有 dbg!/println!/print! 调试语句；禁止把同一业务边界值（上限/下限/默认值）硬编码在多处，必须提取为命名常量并单一引用。（调试图与魔法数字残留进提交：dbg!/硬编码缩放范围混在“修复”里） `R-rust-g510cec`
- [ ] 写需要连续/即时反馈的交互（拖拽、手势平移、跟随滚动）时必须直接、同步地应用状态（如直接 set adjustment），禁止把目标值暂存进延迟到下一布局/渲染周期的队列；禁止让同一个状态字段承载多种语义（绝对位置与相对偏移）。（拖拽/滚动位置用 queued_scroll 延迟到下次 allocate 生效，破坏连续拖动手势） `R-rust-gbfd94c`
- [ ] 使用带 run() 入口的高阶框架封装（Application::run、Relm4 等）时，禁止手动调用底层 init 函数（gtk::init、adw::init 等）；先确认封装是否已内置初始化。（不要手动调用框架的 init：使用高阶框架入口时重复初始化 GTK） `R-rust-g32d8d0`
- [ ] 写状态读取时必须区分消费式（take/swap）与非破坏式（get/borrow）API；禁止对需要跨多次调用保持的字段使用 take()，除非该调用点明确语义是『取出并重置』一次性事件。（用 take() 消费式读取瞬态指针位置，导致缩放锚点被清空） `R-rust-g3fbc03`
- [ ] 写几何回退值/默认坐标时必须先明确坐标系语义（坐标 vs 尺寸），用 extent/2 表示中心；禁止把 width()/height() 等尺寸 API 的返回值直接当作坐标点使用。（默认回退值语义错误：缺省 pointer 坐标回退到了画布右下角而非中心） `R-univ-g364d6a`
- [ ] 在 GUI 框架中写 snapshot/draw/measure 类操作时，必须先确认目标 widget 已有有效 allocation（必要时显式 queue_allocate）；禁止在同一回调里先改无关 widget 的属性再立即渲染，而假设布局状态不受影响。（对未完成布局的 GTK 部件做快照前未触发 queue_allocate） `R-rust-gbfe317`
- [ ] 写页面布局间距时必须只采用一种机制（框架 utility class 或统一的自定义样式），禁止在 HTML 上叠 utility class 的同时保留/新增自定义 CSS 的硬编码 margin/padding。（用硬编码 padding 排版布局容器，改间距时删 CSS 又加框架工具类，双轨残留） `R-univ-g4191de`
- [ ] 写 egui 嵌套/可调整面板时必须在 show 闭包内用 new_child(UiBuilder) 隔离子面板，并在闭包结束前 advance_cursor_after_rect 归还空间；禁止直接把子 Panel 画在外层传入的 ui 上。（egui 嵌套 Panel 直接复用外层闭包 ui，导致 resizable panel 布局错位） `R-rust-g08451b`
- [ ] 写 workaround 时必须注明针对的上游 bug/版本范围和移除条件；禁止为宿主环境的历史 bug 添加无过期说明的永久性覆盖。（针对宿主环境历史 bug 的 CSS 补丁未随宿主升级而移除/复审） `R-univ-g60735d`
- [ ] 写针对宿主框架/编辑器环境的 CSS 覆盖时，必须在自己的组件根元素作用域内重置并使用可调变量，禁止对宿主动态类名的子元素逐个硬编码数值补丁；删除已失效的覆盖补丁与新增它同样重要。（用点命中式 CSS 覆盖（line-height: 1.0）修补宿主环境渲染差异，修一个坏一处） `R-univ-g1e0f8f`
- [ ] 写 flex 容器布局时必须同时声明子项的伸缩策略：文本/可伸缩子项加 flex:1 1 auto（或 1 1 0%）且 min-width:0，固定控件加 flex-shrink:0；禁止只写 display:flex 就认为布局完成。（Flex 容器缺 flex-wrap/收缩约束导致按钮溢出换行出屏） `R-univ-g6ef4d3`
- [ ] 写表单校验/错误提示时必须先判断字段是否为组级字段（同 name 的多个 checkbox/radio），禁止把浏览器 per-element 的 validationMessage 原样逐控件回显。（checkbox 组的必填错误提示逐控件复制浏览器 validationMessage，语义错误） `R-univ-ga55738`
- [ ] 写嵌套滚动布局时必须给内部滚动元素同时加 flex:1 1 0、min-height:0 和 overflow:auto；禁止让可滚动的父容器里的子元素按内容撑开高度（flex:none + overflow:auto 是典型双滚动反模式）。（嵌套 flex 布局中子元素独占全高导致父容器双重滚动） `R-univ-g78db3d`
- [ ] 写引用可选视图/可选模块/可选插件能力的动作配置时，必须先用运行时能力查询（如 registry.contains）判断可用并提供基础回退；禁止在可能缺失该能力的环境下只声明单一高级视图。（动作硬编码企业版专属视图类型，未做视图可用性回退） `R-univ-g7ea740`
- [ ] 写可视化/画布类代码时，可见性切换必须用 CSS 类 + 每元素度量（getBoundingClientRect）实现，禁止用『修改渲染深度常量后整树重渲染』来响应缩放；凡是做 fit/zoom-to-fit 的缩放计算，上限必须引用与其他能力（渲染深度、MAX_SCALE）共享的常量，禁止就地写魔法数字上限；对按比例缩小的嵌套容器必须加 clip-path/overflow 裁剪兜底。（基于 maxDepth 的动态重渲染代替渐进 CSS 显隐，导致深层嵌套图溢出与 fitView 失效） `R-univ-g5754b0`
- [ ] 写几何/数值/行为参数的迁移或重构代码时，必须逐项对照旧版本参考实现并抽取为带注释的命名常量，禁止在构造函数里引入新的魔法数字或随手调整系数；对有历史基线的输出必须补快照回归测试。（版本重写时硬编码常量与固定点数被静默更改，导致几何行为退化） `R-univ-g7a0cee`
- [ ] 在解析外部工具 stdout 并对行进行分类时，必须通过独立观察到的实际生命周期阶段（例如 'download started'）来限制分类，且禁止假设固定数量的阶段或流——基于声明的计数来推导缩放，并以保守的后备方案处理未知情况。当将 CLI 标志绑定到 UI 更新频率时，必须选择较小/安全的默认值，且禁止假设工具不会更改其报告粒度。（外部工具进度解析假设固定输出序列：预先归类后处理行、硬编码双流百分比缩放、 oversized 缓冲区导致事件稀疏） `R-rust-gdfef45`
- [ ] 写新 HTML 页面时必须在 <head> 补齐 description（和署名类 meta）；禁止只给 title 就交付。（页面缺少 SEO/作者元数据（meta description/author）） `R-univ-gdb85a8`
- [ ] 写 HTML 页面时必须包含 charset、viewport、description 等基本 meta；禁止只留 charset+title 就交付。（HTML 页面缺少基本 head 元数据（description/viewport 等）） `R-univ-g148571`
- [ ] 移除某个框架/依赖时，必须同时消除它在调用侧留下的命名痕迹（类名、API 形状），禁止保留框架原名却删掉实现来源。（移除 CSS 框架后手写补齐其类名，形成无归属的伪框架层） `R-univ-g84563c`
- [ ] 写独立 HTML 页面/入口文件时必须在 <head> 提供 <meta name="description">（和作者信息）；禁止只写 title 和 favicon 就交付。（单文件 HTML 页面缺少 SEO/分享类 meta 标签） `R-univ-g652f8d`
- [ ] 寫依賴框架 DOM patch 完成時機的動畫／量測代碼時，必須用框架提供的 post-patch hook，禁止用裸 $nextTick / setTimeout 猜時機；重構觸發時機時禁止把不相關的副作用（scroll 還原等）留在同一回呼裡一起搬。（切換動畫時機錯用 $nextTick：在 Alpine reactive patch 之外起跑導致新畫面先全亮一幀） `R-univ-g24ef4a`
- [ ] 寫『改狀態後起跑 DOM 動畫』的代碼時，必須確認時機晚於框架重繪及其派生的 watch 回呼、且早於下一次繪製，不得直接依賴單次 $nextTick；用 GSAP（或類似動畫庫）操縱元素行內樣式時，禁止只在正常路徑結束，必須在 onComplete 與 onInterrupt（含提前中斷路徑）都 clearProps 歸還樣式。（換片動畫用 $nextTick 起跑早於 Alpine 重繪與 $watch 回呼，且 GSAP timeline 結束/中斷時不清行內樣式殘值） `R-univ-g75634b`
- [ ] 写有异步 teardown/动画回调的组件时，禁止在任何路径只翻转状态布尔而不取消 pending 定时器/动画；所有会重置状态的入口必须复用同一个 teardown 函数，并用 generation 令牌使过期回调失效。（异步关闭 Lightbox 时直接清状态标志，绕过进行中的动画定时器与 teardown 链） `R-univ-gcdabd9`
- [ ] 写伪元素扩大点击热区时，必须先计算垂直/水平方向最近邻元素的中心距，各方向分别给 inset 值，禁止使用四边等量的单值负 inset（如 inset: -14px）；热区任何方向的外扩不得超过该方向邻元素间距的一半。（伪元素扩大点击热区时 inset 四边等量外扩，导致相邻行元素被误命中） `R-univ-g96c817`
- [ ] 写触控热区外扩（伪元素 inset 负值 / 负 margin 放大热区）时必须先计算相邻交互元素的间距，外扩量不得越过邻元素边界并留 ≥1px 命中容差；禁止只按 44px 目标无脑全向外扩。（触控热区外扩不得跨入相邻交互元素的命中区域） `R-univ-gf8b52f`
- [ ] 写响应式绝对定位偏移时，凡是值依赖断点内其他属性（padding/container 尺寸）推导的，必须同步检查并修改所有对应 @media 覆盖块；禁止只改基础规则就认为完成。（断点相关的绝对定位偏移量只调桌机值，手机端间距被压缩） `R-univ-gc1e839`
- [ ] 写「setTimeout 延迟清理/卸载 UI 状态」的代码时，必须在所有能重新进入该状态的生命周期入口（open/show/mount）先 clearTimeout 并置 null，禁止让延迟回调无条件按当前状态执行清理；更稳妥的做法是给回调加代次/token 校验。（打开新模态时未清除前一个模态的延迟关闭定时器，导致淡出中重开内容被清空） `R-univ-g123be6`
- [ ] 寫強制重置元素 CSS transition/動畫的程式碼時，必須先用 getAnimations()（或等價手段）檢查是否存在其他進行中的轉場並讓路或只重置自己的屬性；禁止無條件設 transition='none' 配合強制 reflow 來『保證』樣式落地。（強制重置元素轉場前未檢查進行中的 hover 轉場，導致落地幀跳到放大尺寸） `R-univ-gc64f90`
- [ ] 寫『刪除項目 + 播放退出動畫』的功能時，必須為淡出期間保留被刪資料的快照，並在動畫結束外的任何時機（重新開啟、清單有新資料）立即清掉快照；禁止讓渲染 getter 在動畫期間直接讀已變空的集合。（刪除集合最後一筆時快照被清空，動畫淡出期間 UI 退化為空殼） `R-univ-g6bc691`
- [ ] 写放大点击热区（负 margin、scale、绝对定位外扩）时，必须在伸出的每个轴上显式加 overflow: hidden/clip 收口，并检查窄屏（≤360px）横向溢出；禁止假设 padding+负margin 抵消在水平轴与垂直轴行为一致。（放大触控热区用负 margin 外伸，会在水平方向撑出滚动/推移相邻布局） `R-univ-g08740f`
- [ ] 寫由 100vh/100vw 推導的元素尺寸時必須同時加 max-width: 100%（或 max-height）作為容器邊界兜底；禁止只依單一視口維度計算尺寸而不約束另一維度。（燈箱內容缺少 max-width 約束，封面固定寬度在窄視窗撐出橫向捲軸） `R-univ-g2d77f6`
- [ ] 写任何 focus/hover/active 等交互态样式前，必须先找到项目里同类元素的既有写法并复用同一 token 组合；禁止为单个组件另造一套视觉方案。（局部组件样式另起炉灶：focus 态用 outline 自造，未复用设计系统统一的 focus token/写法） `R-univ-g5f4969`
- [ ] 写 z-index 修复时必须先列出所有会互相遮挡的层并定义全局顺序契约（token/常量），禁止只针对当前冲突对调数值或在状态切换时抬升整个容器层。（用提升 z-index 修遮挡：只治当前一对层的冲突，制造下一对冲突） `R-univ-g1b3c67`
- [ ] 写 CSS focus 样式时必须先声明所有权：要么只在输入元素自身用 :focus-visible 画 ring，要么只在容器用 :focus-within 画，禁止两层都画后再用局部选择器压制其中一层；禁止用提升优先级的覆盖作为全局样式的修复手段。（聚焦态双重描边：外层容器和内部输入各自画 focus 样式导致叠加） `R-univ-gdb7c19`
- [ ] 写数据过滤/校验时必须先枚举数据的语义类别（如 free/paid/unknown），对每类定义独立的有效性谓词；禁止用单一'关键字段非空'判断同时服务多个类别的数据。（过度严格的输入校验把'合法但字段缺失'的零值当脏数据丢弃） `R-univ-gac1c4f`
- [ ] 写销毁/关闭 webview 窗口的代码时必须先 hide 再延迟 destroy，禁止在事件回调里同步销毁可能仍在提交帧的窗口；多端（前端+后端）都能触发关闭时必须指定单一销毁所有权，禁止两处都无条件 close。（立即 destroy/close 正在提交帧的 webview 会导致 macOS WebKit 崩溃，必须先 hide 延迟销毁） `R-react-g112ad2`
- [ ] 写用于判等/去重的哈希时必须覆盖全部输入字节；禁止为了性能截断/采样输入，性能问题应换更快的哈希算法或增加二次精确比对，而不是缩小指纹覆盖面。（哈希去重指纹采样截断，把只差尾部的数据判为相同） `R-rust-gd8dfdb`
- [ ] 写嵌套滚动/事件拦截时必须先判断事件是否真的被当前容器消费（越界部分应放行），禁止在 on_scroll/wheel 回调里无条件调用 stop_propagation。框架先改后通知的更新顺序（bubble 阶段 offset 已变且未 clamp）必须在回调里补偿 clamp。（嵌套滚动容器用 stop_propagation 截断滚动，导致到达边界后外层无法继续滚动） `R-rust-g48da57`
- [ ] 写「复制/导出/读取全部数据」类功能时必须以上游数据源的自然边界（缓冲区容量、文件大小）为唯一上限，禁止叠加魔法数字截断且不做提示；确需限制时必须把上限作为显式参数由调用方声明，并对截断结果加省略标记。（复制命令输出被硬编码 400 行/24000 字符上限截断） `R-rust-g23d674`
- [ ] 写 UI 条件渲染时，必须为每个独立的交互能力单独提取布尔变量并各自分支，禁止把权限类条件（只读、流式中）与内容类条件（长度、非空）用 && 串联进同一个渲染分支。（UI 状态条件被硬编码进组件分支，导致折叠/操作按钮在只读或流式状态下整体消失） `R-rust-g68d6d9`
- [ ] 写插件/组件 CSS 时必须最小化对宿主全局样式的假设，禁止为容器成对硬编码 margin-top + margin-bottom，间距优先交给父级 gap 或单个方向控制。（CSS 间距用双向 margin 硬编码，宿主样式冲突时引发布局塌陷） `R-univ-g0b1770`
- [ ] 写依赖 OS/框架/上游库'隐式提供'的 UI 或行为（窗口装饰、滚动条、系统对话框等）时，必须在目标环境做显式探测并主动兜底实现，禁止只设一个 flag 就假设环境会补齐；凡涉及平台分支的平台相关代码，必须在真实目标平台环境冒烟验证，禁止只在一种桌面环境测试通过就合并。（依赖运行环境/依赖库隐式行为（compositor 服务端装饰）的平台路径，升级后未自检兜底） `R-rust-gf841d5`
- [ ] 写 htmx（或任何局部刷新/swap）交互时，必须让 hx-target 容器包含所有会因该操作而变化的内容（触发器与数据一起）；禁止把数据列表留在 target 容器的兄弟节点里。（htmx hx-target 的容器边界没有覆盖需要整体刷新的区域，局部 swap 只换掉按钮不动列表） `R-univ-gdcce84`
- [ ] 写图片自适应容器的样式时必须用 max-width: 100%（单向约束），禁止用 width: 100% 或固定宽度来'适配'，除非同时明确处理小图不放大。（图片预览 modal 用固定/100%宽度导致小图被拉伸放大） `R-univ-ge0dbe2`
- [ ] 写 flex/grid 工具栏等需要'右对齐一组按钮'的布局时，必须用显式 order（或分组容器）表达排列意图，禁止让关键位置依赖元素在 DOM 中的出现顺序；新增会影响排布的元素时必须检查已有的 auto margin 假设是否被破坏。（工具栏按钮依赖 DOM 顺序 + margin-left:auto 排列，新增按钮导致布局错位） `R-univ-g917f93`
- [ ] 写空状态（empty state）时必须区分‘数据源为空’与‘过滤/搜索无匹配’两条互斥分支，分别给出文案；禁止只用 filtered/derived 列表的 length === 0 判断数据缺失并展示安装/配置类排障指引。（空状态未区分“过滤无匹配”与“数据源为空”，误导排障方向） `R-univ-geb2633`
- [ ] 写带 #[serde(default)] 的集合字段且消费方按'字段是否存在'分支时，必须加 skip_serializing_if = "Vec::is_empty"（或消费方改用 isNullOrEmpty），禁止让空集合跨边界伪装成显式设置；判断集合分支时禁止只用 != null。（空集合不是 null：默认空 Vec 跨 FFI 变成空数组，误触发下游 null 检查） `R-kotlin-g0c9408`
- [ ] 写跨语言/跨进程传递的可选集合字段时，必须让'缺失'与'空集合'语义一致：要么 skip_serializing_if 空时不序列化，要么消费端用 isNullOrEmpty/empty 判断；禁止仅用 `!= null` 区分集合的有无。（空列表 != null 判断导致序列化空集合触发下游 UI 样式错误） `R-kotlin-g35963a`
- [ ] 写参与高度/尺寸动画的容器时必须避免在其中建立嵌套滚动上下文（overflow auto/hidden），并在过渡期间用 scrollbar-width: none / ::-webkit-scrollbar { display: none } 隐藏滚动条；禁止给动画元素同时套内层滚动 + 外层裁剪两层溢出控制。（高度动画期间保留可滚动上下文导致滚动条闪烁与布局抖动） `R-univ-gae8a5a`
- [ ] 写多个事件处理器操作同一组派生 UI 状态时，必须提取单一 render/sync 函数，禁止在 handler 内各自内联更新 DOM；初始化时也必须调用该函数一次。（重复的内联 UI 状态同步代码导致不同步；纯样式调优） `R-univ-gd3a064`
- [ ] 写无边框/透明窗口时，必须把 OS 层圆角（DWMWCP_*）与前端 CSS border-radius 视为同一份数值的两个投影，随视觉模式同步设置并在失败路径回滚；禁止在 Rust 代码里硬编码与窗口配置文件重复的窗口尺寸常量。（无边框窗口的圆角/尺寸被 Rust 与前端两处各自定义，导致透明与 Acrylic 模式不对齐） `R-react-g3ef967`
- [ ] 写框架封装的窗口/控件操作时必须只通过框架公开 API 改变状态，禁止绕过框架直接调原生句柄修改框架已缓存的状态（可见性、焦点、样式）；若必须用原生调用兜底，必须先查询原生实际状态，且同一语义只能有一个来源（配置或代码 flag 二选一）。（绕过框架 API 直接调 Win32 ShowWindow，导致 tao 内部可见性状态失同步，hide() 失效） `R-rust-g02da9b`
- [ ] 写依赖异步/实时数据源的 UI 时，必须为'持久化状态已就绪但实时数据未到'的中间态设计独立分支和占位提示；禁止把单一 Option/null 同时当作'无数据'和'无设备'两种语义直接落到兜底空态。（启动态依赖异步数据流，未处理'已连接但尚无数据'的中间态） `R-react-g7b235c`
- [ ] 写平台原生视觉修复（DWM/窗口样式/渲染属性）时必须一次只应用一个可单独解释的 hack 并保留 API 返回值日志，禁止在同一次改动里堆叠多个作用层不同的 workaround 或用 `let _ =` 吞掉结果。（用多层叠加的 Win32 hack 修视觉 bug，缺乏验证手段导致修复本身成了新 bug） `R-electron-gfa86e7`
- [ ] 写修改系统或框架托管的窗口/进程状态（DWM、Win32 属性、窗口标志）的代码时，必须实现为幂等函数并在可能重置该状态的生命周期事件上重放，禁止只调用一次就假设永久生效。（一次性 Win32/DWM 样式调用会被系统或框架后续操作覆盖，必须幂等重放） `R-rust-g42028a`
- [ ] 写平台特定 UI 修复时，必须先枚举该平台上能产生同一症状的所有 API/样式层并逐层处理；禁止只改第一个想到的 API 就宣布修复完成。（平台特定 UI 修复只改了单一 API 层，未覆盖 Windows 边框样式的所有来源） `R-rust-g6a3d7d`
- [ ] 写跨平台 GUI 应用时，凡调用平台特定能力（截屏、录屏、剪贴板、系统二进制）必须按 target_os 显式 cfg 分派到各平台原生实现；禁止假设在开发构建上验证通过的能力在签名/打包产物上行为一致。（macOS 截图依赖 HTML 窗口截图 API，签名沙箱应用下失效，未按平台分派原生实现） `R-rust-g8be109`
- [ ] 写图标按钮/操作控件的 CSS 时必须引用统一的尺寸 token 或共享组件类，禁止在 feature 级样式里硬编码 width/height 像素值或为单个选择器私设状态样式（如 :hover）。（硬编码像素宽度 + 特例 hover 规则导致 UI 间距调不准） `R-univ-g2b0c86`
- [ ] 为 DOM 元素、缓存或注册表生成标识符时，禁止用业务字段拼接的'自然键'直接当唯一 id，必须叠加实例级唯一量（自增计数器/uuid），并确认该键在允许重复创建的场景下不会碰撞。（用坐标拼接做资源/DOM 标识符在键可重复时会互相覆盖） `R-univ-g6a0fb3`
- [ ] 写复用/透传配置字段（如 attribution、license、copyright）的代码时，必须核对场景要求的完整内容并显式拼接补齐，禁止假设上游字段的值已经完整合规。（attribution 直接转发上游库默认值导致漏掉数据源署名） `R-univ-g967b67`
- [ ] 调用地理/坐标 API 时必须先查该 API 的坐标顺序约定（lng,lat vs lat,lat），并优先使用 {x, y} 这类命名字段代替裸数组；禁止凭另一个库的惯例猜测参数顺序。（坐标参数传数组时纬经度顺序错误） `R-univ-g06c9bc`
- [ ] 写 hit-testing/事件路由时必须与渲染/绘制顺序使用同一个 z 序数据源并从顶层向下遍历；禁止为每个新手势（wheel、drag、tilt）单独重写命中逻辑；写集成测试时必须通过真实输入入口（客户端事件流），禁止直连服务端 handler 伪造覆盖。（客户端命中测试只覆盖 tiled pane，浮层 pane 的输入被透传给底层被遮挡的 pane） `R-rust-g9544d3`
- [ ] 在编写相对于当前光标/流位置的终端转义序列（或任何相对遍历）时，必须首先通过一个 clamp-safe 的绝对操作来锚定位置；禁止假设外部事件（调整大小、重新换行）后先前的位置保持不变。（相对光标数学依赖未经锚定的光标位置） `R-univ-g521544`
- [ ] 写"hook/返回环境状态的对象"时必须返回 reactive 代理（属性访问时读取），禁止返回一次性快照除非明确是 API 契约；写带相等早退优化的渲染循环时必须提供外部事件触发的 force-repaint 通道，且重绘宽度变化时必须把被动换行计入视觉足迹。（hooks 返回的快照对象要做成 reactive 代理；全屏重绘路径需显式 force 标志 + wrap-aware 擦除） `R-univ-g17f2ab`
- [ ] 写布局 gap/间距分配逻辑时，必须基于测量后的实际尺寸（visible mask）计算槽位数，禁止直接用 children 数组长度推导；同理，任何 justify/space 分布算法中参与计数的 n 必须过滤掉零尺寸元素，且需与标准实现（CSS flexbox / yoga）语义对齐。（flexbox gap 按 len(children) 计数，未跳过 collapsed（零尺寸）child） `R-univ-g96e535`
- [ ] 写富文本行（token/前缀/gutter 多片段）时，必须让每行只暴露一个可折行的 Text 叶子，样式用内联 ANSI 字符串承载；禁止把每个 token/前缀拆成独立 flex 子叶放进 row Box，禁止让截断型 shrink 作用于不可丢字符的内容。（富文本行拆成多个 flex 子叶：shrink 静默吃字符而非折行） `R-univ-g9c00e9`
- [ ] 写文本测量/截断/wrap 逻辑时，必须以 grapheme cluster（用户感知字符）为最小单位，先委托给已知 grapheme-aware 的库函数（并验证该实现版本真的 grapheme-aware），禁止自己按 codepoint/char 循环累加宽度或按字符索引切字符串。（逐 codepoint 求宽：字符串显示宽度测量忽略 grapheme cluster 边界） `R-go-g9ff258`
- [ ] 修编译错误新增函数参数时，必须先问'这条调用路径上这个值到底该由谁决定'，禁止就近从数据结构挖一个默认字段塞进去来消编译错误；调用方专属的行为策略必须由该调用方显式注入，禁止提升到所有路径共享的引擎层或依赖结构体默认值。（为满足编译在共享渲染引擎里注入调用方专属状态，默认值污染了所有下游路径） `R-rust-gd518d4`
- [ ] 写流式/终端类仿真逻辑时，遇到'到达边界'必须查规范定义的边界行为（scroll、wrap 等）并显式实现，禁止把越界简单 clamp 成静默 no-op。为这类逻辑写测试时必须包含真实上游程序（pager/shell）输出的端到端验证，禁止只用单元测试验证 clamp 本身。（LF at scroll bottom clamped instead of scrolling, freezing pager/shell output） `R-rust-gf1f6b3`
- [ ] 写任何模态输入（search/overlay/prompt/insert mode）时，必须在同一个改动里给事件循环加模式拦截分支并让消费事件短路全局派发；禁止只设模式标志和状态层逻辑就提交。为模态写测试时必须驱动真实事件路径（按键→循环→派发），禁止只单测状态函数来声称功能可用。（Mode flag set but no event-interception branch: input-mode keystrokes leak to global keybindings while unit tests bypass） `R-rust-g69863f`
- [ ] 写状态迁移/对象替换逻辑时，必须遍历迁移值内部所有对旧对象的引用（key 和 value 都要查），禁止只替换外层 map 的 key 就认为迁移完成。（重建实例时，捕获态里缓存的引用没有跟着换新对象） `R-univ-gc107b4`
- [ ] 写客户端会缓存其标识符做去重/dedup 的实体时，必须把标识符当作内容指纹：内容字段变化时轮换 ID，只有纯状态切换才原 ID update；禁止对可变内容做原 ID 原地更新并期望客户端重新展示。（更新客户端会缓存的实体时保持主键不变，导致 dismissed/cached 状态错误地压制新内容） `R-univ-gbbd099`
- [ ] 写 split 分隔符含 \s 的代码时，必须先 .trim() 再 split；禁止假设分隔符正则能处理字符串首尾的空白。解析数字列表后禁止直接消费结果而不校验 NaN。（用多空白分隔符 split 前未 trim，前后空格产生空 token 解析为 NaN） `R-univ-gc71d39`
- [ ] 写成对/镜像分支（dark vs light、send vs recv）时必须提取公共变换为命名函数，禁止在多个分支里重复粘贴同一串魔法数变换链。（深浅色分支复制粘贴的调色魔法数，改一处漏一处） `R-rust-g3e7dcb`
- [ ] 写颜色派生/对比度计算时，必须以可度量的目标（对比度阈值、亮度区间）驱动或校验结果，禁止把人眼调出的 shade/saturate 魔法数字当作最终逻辑且不留守卫测试。（魔法数值微调式配色：shade/saturate 系数无依据手调，导致生成的前景色对比度偏差） `R-rust-g082ce1`
- [ ] 写取色/端点基准色逻辑时，禁止对已知的极值颜色（最暗/最亮端点）再叠加 shade/brighten 等明度变换魔法系数；端点色原样引用，变换只用于中间调。（从配色方案生成黑白基准色时叠加多余 shade/saturate 偏移导致色值偏离终端调色板） `R-rust-gb29f3b`
- [ ] 写 reformat/文案提交时必须与删除文件、改默认值的行为性变更分离成独立 commit；禁止让同一信息的多个静态展示副本靠手工保持一致，必须从单一数据源生成。（改文案/配色的 reformat 提交混入删除组件文件和硬编码默认值漂移） `R-univ-gf14c30`
- [ ] 写含颜色的 CSS/Tailwind 规则时必须为每条 text-*/bg-*/border-* 同步写 dark: 变体（或引用已双主题化的组件类），禁止只写浅色值就提交；新增选择器覆盖已有元素时必须检查其继承色在双模式下的对比度。（深色模式下新增/复用的元素未补 dark: 变体，导致文字颜色与深色背景融为一体不可见） `R-univ-geebe28`
- [ ] 写全局/批量默认配置改动时，必须先 grep 所有对这些默认值敏感的互斥属性并逐一核对；禁止在跨切面重构中假设'所有实例都兼容新的统一默认值'。（全局改窗口默认样式后未检查 AllowsTransparency 等互斥属性导致崩溃） `R-univ-g93d956`
- [ ] 升级 CSS/UI 框架大版本后写组件类名时必须查目标版本的类名表（如 BS5 用 bg-*/text-bg-*/rounded-pill），禁止照搬旧版类名（badge-*、badge-pill）；做框架迁移时禁止只迁移代码不清理 markup 中被弃用的类。（Bootstrap 4 旧类名（badge-* / badge-pill）在 Bootstrap 5 项目中静默失效） `R-univ-gbacdba`
- [ ] 写 Bootstrap 5+ 的样式时必须使用逻辑方向类（text-start/text-end、ms-*/me-*），禁止使用 text-left/text-right、ml-*/mr-* 等 v4 物理方向类；升级 CSS 框架大版本时必须 grep 全库排查已移除的旧类名。（Bootstrap v4 物理方向类 text-left/text-right 在 v5 中被静默移除，需改用逻辑方向类 text-start/text-end） `R-univ-g453974`
- [ ] 写长表单或长列表页时必须把提交/主操作按钮固定在视口（fixed/sticky）或独立工具栏中；禁止将其作为文档流末尾的普通元素埋进滚动内容。（长表单页的提交按钮必须固定可见，避免滚出视口） `R-univ-g4041d6`
- [ ] 写 CSS 遇到水平溢出时，必须先定位并修复超宽元素（box-sizing/max-width/min-width:0），禁止只在 body 或容器上加 overflow-x: hidden 当作修复。（用 overflow-x: hidden 掩盖水平溢出，而不是定位真正超宽的元素） `R-univ-gd81619`
- [ ] 写闭包/回调/不透明句柄的 PartialEq 时，禁止用 Rc::ptr_eq/Arc::ptr_eq/引用相等替代逻辑相等；凡类型会被 From/Default/clone 重包装，必须携带显式 id 字段做判等，或显式注明'仅在同一克隆链内比较'。（用 Rc::ptr_eq 判等包装的回调句柄，重包装后等价性失效导致 memo/状态比较出错） `R-react-g23715c`
- [ ] 写 z-index 时必须同时为该元素设置非 static 的 position（或建立 stacking context），禁止孤立地只加 z-index。（固定/覆盖元素被默认 z-index 的内容遮挡时未建立 stacking context） `R-univ-g34018a`
- [ ] 写文本布局/换行/裁剪逻辑时，必须显式追踪每个派生片段的区域型样式（背景、下划线、边框类），并对填充空白施加同样样式；禁止假设新产生的 segment 会自动继承或无需样式。（软换行分段后丢失背景样式：文本布局改变时样式属性必须随段传播） `R-univ-ge21bc2`
- [ ] 写'对多行/含换行的输出流施加样式或其他有状态修饰'的代码时，必须以行为单位应用并在每行末尾显式重置状态；禁止把修饰整体包裹在包含换行符的内容块外层。（对整段渲染结果施加样式时，必须在每行末尾重置样式，而不是包在整块外层） `R-univ-ga60079`
- [ ] 写终端 ANSI 彩色输出时，若使用背景色（SGR 4x/10x），必须在 reset 后追加 \x1b[K 清除残留；禁止假设 SGR reset 能清除已渲染单元的背景。（SGR reset 后未清除背景色残留（BCE）） `R-univ-g653b81`
- [ ] 写维护字符串内光标/偏移量（usize 字节索引）的代码时，必须按 len_utf8() 或 char_indices 移动和删除，禁止 ±1 硬编码步进；对 String 做切片、insert、remove 前必须保证偏移在 is_char_boundary 上。凡涉及文本编辑，测试用例必须包含多字节字符（中文/emoji/重音字母）。（TUI 文本编辑器按字节推进光标，落入多字节 UTF-8 字符中间导致 panic） `R-rust-g6838cf`
- [ ] 写跨视图/跨模块的过滤或显示策略时，必须提取为唯一的命名函数并让所有消费方调用它；禁止在第二处重新内联同一业务条件，且必须为'多个视图对同一数据展示一致'写一条跨视图守卫测试。（同一可见性策略在多个视图间重复内联，新增视图时漏拷一份） `R-rust-ga37b6a`
- [ ] 在 TUI/终端 UI 中给区块加标题时，必须同时修改该区块的高度分配（constraints/height 计算预留标题行），禁止只改渲染内容而跳过 layout 数字。凡是 `height`/`saturating_sub` 与段落渲染配合的区块，改内容前先核对高度预留是否覆盖新增的每一行。（区块内容未预留标题行导致布局吃掉标题） `R-rust-g865faa`
- [ ] 写自适应 TUI/终端 UI 时，多个组件展示同一数据必须通过共享的可见性状态去重，禁止在某个组件里无条件硬编码输出或靠直接删行去重；任何警告、降级、回退类信息即使与其他区域重复也必须始终显式展示。（同一信息在多个 UI 区域独立渲染导致重复，去重时静默丢弃仍需展示的信息） `R-rust-g4c9e0f`
- [ ] 写异步/后台执行的用户动作时，必须把后台调用的返回值回传给 UI 做成功/失败反馈，并立即（乐观地）更新驱动该 UI 的本地状态；禁止让按钮/操作项的可见性依赖与持久化状态脱节的独立布尔标志——必须从真实数据源派生。（后台执行用户动作后不更新 UI 状态、也不给反馈：按钮依赖独立标志而非真实持久化状态） `R-rust-g723f36`
- [ ] 写即时模式 GUI（egui 等）中 anchored/floating 容器内的换行文本时，必须显式计算并传入 wrap/最大宽度（如 painter().layout 的 wrap_width 参数），禁止依赖容器自动给 label 定宽。（锚定 Area 内的自动换行 label 需显式布局宽度，否则文本缩成竖条） `R-rust-ga32798`
- [ ] 写启动/初始化代码时禁止用语句顺序隐式保证异步数据就绪；跨模块依赖的数据必须由消费方按需拉取或显式 await 就绪信号。（启动期一次性副作用调用依赖隐式加载时序，导致依赖数据未就绪即被消费） `R-univ-g665b5a`
- [ ] 写 CSS 表头/表格类 UI 时必须先检索项目里同类组件使用的语义化背景 token 并复用，禁止用 --bg-card 之类的通用卡片变量充当表头/分组表面背景。（复用通用卡片背景色导致语义化表面配色不一致） `R-univ-g4bfd16`
- [ ] 写响应式布局时必须用 grid-template-areas 或语义化 CSS 变量表达顺序，禁止在媒体查询里用 nth-child + order 逐个枚举元素位置。（移动端 stat 卡片顺序错乱：用 CSS order 硬编码 DOM 索引映射） `R-univ-gc24b71`
- [ ] 写 fallback/multi-source 读取链时必须按数据权威度从高到低排列，且禁止只判 null/undefined——必须在消费入口同时拒绝空串等会经 Number()/隐式转换变成合法默认值（如 0）的输入。（回退读取顺序颠倒：先读粗粒度顶层字段导致空值/0 值假命中） `R-univ-gd28390`
- [ ] 写响应式 grid/flex 覆盖时必须按该断点下实际渲染的列数和内容宽度重算列模板，禁止照抄桌面端数值或只改个别数字；等宽数值列禁止省略 tabular-nums/nowrap。（移动端 CSS Grid 列宽沿用桌面固定像素导致列错位） `R-univ-g5fee2a`
- [ ] 写 zoom/pan/滚动位置等派生视图状态时，必须保证其生命周期与所依附的内容项绑定（用 key 重挂载或显式重置）；禁止在切换底层内容时只更新索引而遗留旧变换。（Lightbox 放大状态下切换图片时 zoom/pan 状态未重置或未随导航同步） `R-univ-g024af8`
- [ ] 写复合输入控件时必须指定唯一一个元素承载 focus 指示（通常容器 :focus-within），并显式清零所有内层 input 的 outline/box-shadow；禁止让容器和内部 input 同时渲染 focus 样式。（外层容器与内层输入同时渲染 focus 样式导致双重 focus ring） `R-univ-g02e5e4`
- [ ] 写 flex 布局的固定容器（footer/toolbar）时必须加 flex-wrap: wrap 并避免子项 nowrap + 大 padding 的组合；禁止假设按钮/标签文本长度不变。（侧边栏底部按钮行溢出：固定单行 space-between 布局缺少换行与收缩余地） `R-univ-g86b1b0`
- [ ] 写面向用户的文案（banner、README、错误提示）时必须先核实对应功能的当前实际行为，行为变更的 PR 必须同步检查并更新所有描述该行为的字符串；禁止凭旧知识或旧文案复制粘贴承诺产品未实现的行为。（文档/UI 文案声称的行为与实际产品机制不符（自动拾取 vs 手动同步）） `R-univ-g218c29`
- [ ] 写任何 position:fixed/sticky/absolute 且参与层叠的元素时，必须先检索同 stacking context 下已有 z-index 并建立统一层级表，禁止凭感觉写魔法数字。（Fixed-position overlay 元素的 z-index 未对齐页面内其他层级导致被遮挡） `R-univ-ga1df2c`
- [ ] 写依赖窗口/弹层生命周期的轮询或监听时，必须用可见性等与打开方式无关的信号，禁止用 focus 事件（hover/程序化打开的窗口不获焦）；写耗时的异步刷新时，必须先把本地缓存快照推给 UI、完成后再次推送，禁止让 UI 等到扫描结束才有数据；重复触发的高开销操作必须用原子标志去重，长生命周期外部句柄必须缓存复用而非每次调用重建。（弹层扫描循环依赖 focus 触发且首扫不返回缓存数据，导致 Wi-Fi 列表首开为空） `R-rust-g8cdf49`
- [ ] 写 CSS 状态覆盖选择器（如 .active/.sorted-asc）时，必须把基态中改过的每个非默认属性显式重置回期望值；禁止假设'改了颜色就够了'或依赖兄弟状态类帮你补属性。（排序箭头升序态漏写 opacity:1，伪元素样式继承基态低透明度） `R-univ-g461dac`
- [ ] 写列表/表格渲染时，必须把数据源的原始索引作为可选排序键保留下来，且默认排序必须是保序而非按字段排序；禁止在重写 UI 时私自改变对用户可见的默认行为（默认值、排序、顺序），除非明确记录为有意变更。（列表重写时丢掉了数据源天然顺序，默认排序不应偏离配置/输入顺序） `R-univ-gae9a67`
- [ ] 写主题/模式切换时，CSS 变量覆盖选择器必须同时覆盖 class 可能挂载的所有层级（如 html.light,body.light），禁止假设 class 一定挂在某一个特定元素上；同一状态属性的 DOM 宿主必须在 CSS 与 JS 两端约定一致。（主题选择器只挂在 body 上，主题 class 加到 html 时整套变量失效） `R-univ-g231fbd`
- [ ] 写弹窗/抽屉时必须优先用原生 <dialog> 的 showModal()/close()，并实现 Tab 焦点陷阱和关闭后焦点归还；禁止用 div + display:none 手写 modal，禁止用一次性全局 keydown 监听处理 Esc。写全量重渲染列表时，必须在重渲染前保存焦点位置、渲染后恢复。（手写 div modal 缺少焦点管理与键盘可达性，应改用原生 <dialog>） `R-univ-g6fc782`
- [ ] 写逐项布尔/覆盖/合并逻辑时，必须检测每次操作后结果是否退化（差异体积/重叠为 0），完全被吞的项要显式跳过并在产物元数据中注明，禁止把退化项静默写入输出；写来源/署名等全局归因时，必须按实际被使用的最小实体粒度判定，禁止用部件级或汇总级 source 一票决定整个产物的归属。（几何要素被其他实体完全覆盖时仍被当作有效输出，属性归因也用粗粒度来源） `R-univ-g2dc869`
- [ ] 写 FFI/平台 API 调用时必须让参数类型与 API 声明精确匹配；禁止为了消除编译警告而加无注释的裸强制转换——强转只能用于你已验证内存布局兼容的场合，且优先改调用本身而非包装函数。（Win32 API 指针类型不匹配：用强转掩盖错误，而非修对类型） `R-cpp-g8c2dfd`
- [ ] 写 Rust 闭包或 match 的多个分支时必须核对所有分支返回的具体类型完全一致（String vs &str），禁止混用 String::new() 与 "" 这类看似等价但类型不同的表达式。（闭包各分支返回类型不一致导致推断为 ()） `R-rust-gfd9b29`
- [ ] 写同构 UI 实体（按钮/标签/卡片）时必须以一份配置对象为单一数据源循环生成，禁止为每个实体声明独立变量并在多处逐个点名；废弃代码必须删除，禁止用注释保留旧实现；新增第三方资源 URL 时必须走统一的资源声明结构，禁止散落硬编码。（硬编码按钮集合导致逐站点复制粘贴，新增一个图标需要改 N 处） `R-univ-g32f985`
- [ ] 写嵌套 UI 的展示规则时，必须让外层包装响应内层元素的 hidden/sr-only 状态（用 :has() 上提状态）；禁止对 wrapper 的直接子元素写无视内层隐藏语义的无条件 display 规则。（隐藏标题的锚点链接：组件层包装掩盖了元素级 hidden 状态） `R-univ-g91947c`
- [ ] 嵌入任何带 viewBox 的 SVG/图形资产时，必须验证内容 bbox 严格落在 viewBox 内（留容差），禁止依赖默认 overflow 裁剪来隐藏微小溢出；修复资产数据类 bug 时必须同时加自动化守卫测试，禁止只改一处数据了事。（SVG 图标路径溢出 viewBox 且默认 overflow 裁剪，缩放时边缘被切） `R-univ-g7c4cfa`
- [ ] 写 CSS 修复时，必须先全局搜索目标属性在 reset/基础样式中的所有声明点，禁止只给直接出问题的元素加规则而忽略其子元素上的覆盖声明。（Print/table 样式修复遗漏 reset.css 造成的属性覆盖链） `R-univ-g72d229`
- [ ] 写 CSS 时，若同一元素的样式分散在多个文件，必须用 @layer 子层显式声明优先级顺序，禁止依赖文件引入顺序或在使用处硬编码覆盖值来'修'层叠冲突。（CSS @layer 顺序：两个入口渲染同一组件时样式层叠被隐式顺序决定） `R-univ-gdbc526`
- [ ] 写涉及 setTimeout/setInterval/订阅回调并触达组件视图（ChangeDetectorRef/ViewRef/模板绑定）的代码时，必须在回调内先判 destroyed（并在 ngOnDestroy 里取消定时器和订阅）；禁止假设异步回调触发时组件仍然存活。（对已销毁组件调用 detectChanges 抛异常：异步回调里访问生命周期外的视图引用必须先判 destroyed） `R-univ-g9863a6`
- [ ] 写终端/编辑器/画布这类'填充空白'逻辑时，必须用一个统一的 blank/factory 方法基于当前活动属性生成空白，禁止在各擦除/插入/滚动路径直接引用全局默认模板；凡是'擦除'语义都用当前状态填充，只有显式 reset 才用出厂默认。（擦除/插入空白格必须携带当前 SGR（背景色擦除 BCE），不能用屏幕默认空白） `R-rust-g2d33ad`
- [ ] 写声明式 UI/路由/配置条目时必须同时提供机器标识（id）和人类可读展示字段（caption/title/label），禁止假设框架会从 id 自动生成展示文案。（声明式资源条目缺少人类可读的字段（caption）时框架回退显示内部 id） `R-univ-g1d9977`
- [ ] 写 from_icon_name/fromTheme 等字符串式资源引用时必须先核对图标主题或资源清单中的确切名称，禁止凭记忆猜测图标名。（图标名引用未对照实际资源清单导致运行时图标空白） `R-univ-gb2ed1d`
- [ ] 写依赖升级提交时必须同步检查项目中手工拷贝（vendored）的该依赖构建产物并一并替换；禁止只 bump package.json 版本号而留下旧快照文件。（Vendored third-party 静态资源与依赖声明脱节，升级依赖时必须同步重新生成拷贝） `R-univ-ge0bbd4`
- [ ] 写'X 可以简化为 Y 形式'的降级判断时，必须让简化路径复用完整谓词（按条件分派），禁止在同一逻辑上并列多个真子集判断（如 `a === b || fullCheck(a, b)`）。（裸 URL 降级判断绕过已有规范化等价检查） `R-univ-g048229`
- [ ] 写'一次性初始化/自动迁移'的 useEffect 时必须用 ref 哨兵（hasRun.current）限定只执行一次，禁止把它依赖到会随用户交互变化的 state 上反复触发；写 async effect 时必须在 await 恢复后重新检查用户意图（取消/新输入）再继续副作用。（React useEffect 自动迁移逻辑依赖易变依赖，重复执行覆盖了用户正在进行的交互） `R-react-g211d7e`
- [ ] 写模糊搜索/排序的打分函数时，必须把字符串相似度与查询词覆盖率（或字段级证据）组合缩放，禁止让单一整体相似度标量独占排名权重。（Fuzzy match score dominated by partial string likeness ignores word coverage of the query） `R-rust-gb1d645`
- [ ] 写主题分支/状态覆盖 CSS 时，凡是重写 box-shadow（或 outline）的同选择器 :focus-visible 规则，必须显式包含 focus ring 变量；禁止让某个主题分支没有对应的状态选择器。（深色主题下共享样式覆盖丢失 focus ring） `R-univ-g1993e9`
- [ ] 写 GUI 绝对定位子部件时，必须放进支持固定坐标的容器（Fixed/Absolute 布局类），禁止放进 Box/Stack 等自动堆叠布局容器；计算子部件的相对尺寸/位置比例时，必须以该部件实际被布局系统分配的空间为分母，禁止直接用窗口 inner_size/client_size，除非确认窗口没有菜单栏、装饰等其他占用空间的子元素。（用窗口 inner_size 推导子部件布局比例，忽略 GTK 其他子部件占用的空间） `R-rust-g442990`
- [ ] 写绝对定位的嵌入控件时必须用支持坐标定位的容器（GtkFixed/absolute layout）并从容器实际 allocation 读可用空间，禁止把子控件塞进堆叠容器（GtkBox/HStack）或用窗口 inner_size 推算子控件尺寸；禁止用滚动容器包裹来掩盖布局溢出。（子控件尺寸用窗口 inner_size 而非实际可用空间，且用堆叠容器定位绝对坐标控件） `R-rust-g7dc686`
- [ ] 编写表示外部资产（色板、品牌色、API 规格）的代码时，必须从引用的来源复制精确值并注明来源链接；禁止凭记忆编造十六进制值或常量。（AI 凭空编造主题色，而非采用官方品牌色板） `R-univ-gf44472`
- [ ] 写第三方主题/品牌色 token 时必须从权威源（官方仓库、palette 文件）逐值拷贝并注明出处，禁止凭记忆或视觉印象手写 hex 值。能导入原始数据源时优先程序化生成而非转抄。（手工编写的主题色值凭印象填写，未对照官方调色板源） `R-univ-gf3998e`
- [ ] 写增量渲染/缓存时，必须把所有影响视觉输出的派生状态（选中、高亮、焦点、禁用）纳入缓存键或 diff 输入；禁止仅以内容本身作为片段复用依据。（选择高亮在重渲染时丢失：状态派生的视觉样式未纳入渲染缓存/差异比较） `R-univ-gde7796`
- [ ] 写跨帧/异步持有节点引用并在稍后使用的代码时，必须在使用点显式检查节点仍 attached/仍在同一棵树，否则优雅降级返回；禁止对'两个引用有公共祖先'这类前提不做验证就调用会抛异常的 API，可失败的查找函数必须提供 default 参数。（跨节点协作逻辑假设双方节点始终存活且同树，未防御节点已分离/被移除） `R-univ-g671124`
- [ ] 写图片/媒体组件时必须让尺寸由内容或宽高比约束决定，禁止硬编码与图片固有比例不符的固定 size_request/width/height；提交前必须清除 dbg!、println!、console.log 等临时调试语句。（硬编码 size_request 强制拉伸图片导致 SVG 渲染变形，同时遗留 dbg! 调试宏） `R-rust-gaf5664`
- [ ] 写 CSS 修复溢出时必须在溢出的源头容器上约束宽度（如 calc(100%-X) + mx-auto），禁止用祖先级 overflow-hidden 裁剪来掩盖横向溢出；往 flex 链条里插入 wrapper 时必须延续原有的 flex 布局上下文（如 flex flex-1 flex-col），禁止插入普通 div 打断 grow/flex-col 链。（用全局 overflow 裁剪掩盖子元素越界，而不是从源头约束宽度） `R-univ-g2cd455`
- [ ] 写依赖'窗口/组件当前可见'的逻辑时，必须使用单一的显式可见性判定（所属 output + 是否在隐藏 workspace），禁止用'被 map/挂载/在容器里'来代替可见性；同一套归属判定必须抽取成共享函数，禁止在各调用点复制内联版本。（Mapped ≠ visible: focus resolution ignored windows kept on hidden workspaces） `R-rust-g68b3aa`
- [ ] 写有多个触发入口（keydown/blur/change）的提交逻辑时，必须只保留一个真正的 commit 路径，其他入口只负责触发它；禁止在一个处理器里既直接调用 commit 又调用会级联触发 commit 的事件（如 blur()）。每次用户交互只允许产生一次提交副作用。（事件处理里同时直接 commit 又触发 blur，导致同一动作被提交两次） `R-univ-g3d7932`
- [ ] 写 hover/focus 显隐 UI 时，必须保证显示前后宿主元素的布局盒尺寸不变（用 visibility/opacity 常驻布局，或锁定宿主高度）；禁止用 display:none↔flex 加负 margin 手工凑行高。（Hover 显隐切换改变行布局导致行高跳动） `R-univ-g6ed2c8`
- [ ] 写菜单/选项列表时必须用枚举或常量标识每个动作，禁止用数组下标或魔法数字作为选择与分发的依据；测试禁止断言'第 N 项是 X'，只断言语义。（用行号/索引当菜单项标识，菜单项增删后选中逻辑静默错位） `R-rust-g1fd762`
- [ ] 写自定义 UI 组件的子元素/区域命名时，必须先查框架运行时事件绑定或路由逻辑用什么模式匹配这些名字，并让命名包含匹配所需的关键字；禁止只按视觉结构自由命名而假设纯装饰。（自定义 ttk 元素命名必须以框架绑定匹配的关键字结尾，否则交互失效） `R-univ-gc322c6`
- [ ] 写 UI 派生状态（padding、预留高度、占位空间）时必须让它成为纯派生值，或让所有改变其输入的事件路径都更新它；禁止新增一个会被多处消费、却只在单一事件里写入的持久状态字段。（滚动推进时未同步扣减已渲染内容的预留 padding） `R-rust-gde8ee3`
- [ ] 写状态机时必须在事件/数据到达点做完整、确定性的转换，禁止用魔法哨兵值（如 0、-1、空串）延迟初始化，禁止在 render/draw 等纯展示函数里修改状态或执行业务逻辑。（用哨兵值 0 延迟初始化状态，依赖渲染帧时机，导致流式预览滚动失效） `R-rust-ge31803`
- [ ] 写 TUI/终端布局时必须让高度/宽度公式与渲染循环产出的实际行数由同一常量或同一函数推导，禁止在渲染代码里手动 push 空白行/占位行来制造间距。（UI 渲染高度计算与内容生成重复建模导致空白行不渲染） `R-rust-g599fbf`
- [ ] 写滚动/视口布局逻辑时，必须在数据模型里创建真实存在的占位内容，禁止通过伪造 scroll offset 或越界索引来'虚拟'预留空间；凡是涉及终端渲染的视觉效果，必须有截图/快照类验证而不是只跑逻辑单测。（TUI 预留滚动空间时用虚假的 scroll offset 而非真实占位内容） `R-rust-gcd71d1`
- [ ] 写状态机分支时必须保证每个状态对每种输入组合都有可达的出口（含超时/兜底转移），禁止留下'不满足条件就保持原状'且无兜底的 else 分支；修复状态转移 bug 时必须先枚举所有状态×条件组合，禁止只改观察到的那个 case。（修复流式滚动时遗漏状态机出口，导致 Streaming 状态永久卡死） `R-rust-gc61f94`
- [ ] 写 canvas 绘制代码时必须把 CSS 尺寸（style.width/height）与位图尺寸（width/height）分开设置，位图尺寸乘以 devicePixelRatio，且所有绘制坐标经过同一个换算函数；禁止把 CSS 像素直接赋给 canvas.width/height。（Canvas 尺寸只设 CSS 尺寸未乘 devicePixelRatio，高分屏示例图形模糊） `R-univ-g369e9d`
- [ ] 写「按需显隐」类 UI 状态时必须绑定行为信号（如滚动/聚焦事件驱动属性），禁止用容器级 :hover 等指针位置作为行为代理；若需指针反馈，只允许绑定到目标元素本身（如 ::-webkit-scrollbar-thumb:hover）。（滚动条显隐用 :hover 而非滚动状态，悬停无关容器误触发） `R-univ-g638f05`
- [ ] 写跨平台桌面应用的窗口/标题栏/拖拽配置时，必须从一开始就按平台条件分支（cfg!(target_os) 或运行时 platform class），并用单一工厂函数收敛所有窗口 builder 的装饰参数，禁止在每个窗口调用点复制粘贴无条件配置。启用自绘标题栏（decorations:false 或 titleBarStyle）时必须同步添加对应 capabilities 权限（如 core:window:allow-start-dragging），禁止只改一处。（Tauri 无边框窗口硬编码 Windows 行为，跨平台缺 macOS 分支导致窗口无标题栏/拖拽失效） `R-react-g44aa09`
- [ ] 写编辑器文本操作时必须用局部修改 API（setRangeText/execCommand insertText）或应用层 undo 栈，禁止用 set_value 全量回写 textarea；程序化修改后必须自行维护撤销记录，禁止假设浏览器原生 undo 会覆盖程序化写入。（textarea 编辑工具栏按钮用 set_value 全量替换导致撤销栈/光标状态丢失） `R-react-g5701a9`
- [ ] 写 pointer-events:none 做交互屏蔽时必须同时显式声明 cursor，禁止依赖下层元素的光标行为；同一 CSS 规则存在多份副本时禁止只改一份，必须全局搜索所有变体同步修改后再提交。（Overlay 加 pointer-events:none 后光标形状由底层元素决定导致闪烁，且同一 CSS 规则多副本只修了一份） `R-univ-gf533d0`
- [ ] 修改函数签名（增删参数）时，必须先全局搜索所有调用点并逐一更新，禁止只改定义和部分调用；在无静态类型的语言中，签名变更必须配合全量引用检查或 guard 测试。（修改函数签名后遗漏单个调用点（normalizeTabURL 缺少 tabId 参数）） `R-univ-g27b676`
- [ ] 在多端共享 UI registry 的项目里写新组件前，必须先检查兄弟端同名功能的实现是否行为等价；发现平行实现时禁止继续沿用本端版本，必须收敛到共享运行时。（平行实现兄弟端已有组件：Dioxus 自研 toast 与 Leptos Sonner 行为漂移） `R-rust-g17c89c`
- [ ] 写 SVG 描边型 logo/图标时，必须在每个需要 unfilled 的 <path> 上显式写 fill='none'，禁止只依赖根 <svg> 的 fill='none' 继承。（SVG path 隐式继承根 fill='none' 被显式 fill 覆盖，描边型 logo 被意外填充） `R-univ-g2b46c8`
- [ ] 写 Tailwind/utility CSS 时必须把每个全局行为开关（prefers-reduced-motion、dark、rtl）内联进 @utility 定义本体，禁止在 utility 之外用独立 media 块为单个裸类重复实现同一降级；一个行为只允许一个事实来源。（Reduced-motion fallback defined on a plain class misses utility variants） `R-univ-g3490af`
- [ ] 写 position:fixed 或 portal 类弹出层时，必须检查渲染链上是否存在 backdrop-filter/filter/transform/will-change 祖先，并把 overlay 显式挂载到 body；禁止把受框架(vdom)管理的 DOM 节点在运行时 reparent 到别的位置。（position:fixed 元素被祖先的 backdrop-filter 隐式 containing block 捕获） `R-univ-g4fa1dc`
- [ ] 写条件样式时必须先提取单一布尔状态变量，所有相关 class 都从它派生；禁止在多个 UI 节点上各自内联重复判断同一状态。（Nav active state derived twice: link class missed bg-accent because only text color was derived from active flag） `R-rust-g6d2b05`
- [ ] 写 Tailwind 命名 group 变体时必须用描述交互模式的语义名（group/link、group/card），禁止用具体业务实体名（group/eco、group/hero）；新增同类 UI 时必须先检查是否已有可复用的交互模式。（为每个外部链接复制一套专属 hover 动画类名，而不是复用共享的 group/link 交互模式） `R-univ-gaf9792`
- [ ] 在编写 SSR/同构 not-found 分支时，除了渲染回退 UI 外，还必须通过框架的状态 API 提交真实的 HTTP 404（以及 noindex meta）；禁止只通过渲染 "not found" 文案，同时让响应以 200 状态码发送。（SSR 404 页面必须提交真实 HTTP 404 状态码，而不是只渲染 "not found" 文案） `R-rust-g2dfac9`
- [ ] 删除主题变体（资产、常量、class 分支）时，必须先全局搜索该变体的所有消费点并在同一 commit 清理干净；禁止只删资源定义而留下 dark:hidden / light:block 之类的孤儿切换分支。频繁成对出现的双主题资源应封装为单一组件。（移除主题变体资产时残留半套双主题切换代码） `R-react-g9bdac5`
- [ ] 写 Tailwind 的 group-hover:/peer-hover: 时必须使用带名字的变体（group-hover/xxx:），禁止依赖匿名 group 在嵌套结构中的隐式匹配。（Tailwind 命名 group 未加 scoped 名称，hover 效果泄漏到整个父容器） `R-univ-gdf87be`
- [ ] 写任何 UI 颜色/边框/背景时必须使用主题语义 token（如 bg-card、text-foreground、border-border），禁止硬编码 hex、rgba、bg-white、text-black 等字面色值，除非该元素明确声明不随主题变化。（硬编码亮色主题颜色导致暗色模式失效） `R-react-g7cdf85`
- [ ] 写弹出层/dropdown/modal 的关闭逻辑时，必须先让元素进入退出动画态并等待动画完成（回调或与时长匹配的 timeout），再切换到最终关闭状态；禁止在同一同步代码块里同时移除动画属性和设置关闭状态，也禁止条件渲染直接卸载带 exit animation 的元素。（关闭弹出层时先同步移除动画属性，导致退出动画被跳过） `R-rust-gab8d1a`
- [ ] 写 Closure::wrap 后跟 .forget() 的回调时，必须让回调体第一行检查共享的 mounted/epoch 标志（Arc<AtomicBool> 等）再触碰任何组件态；禁止在未加守卫的情况下 forget 一个引用组件 state 的回调，也不得假设已有回调的守卫会自动复制到新回调。（wasm-bindgen forget() 的永久回调触碰组件 state 前必须用 is_mounted 守卫） `R-rust-g937fbe`
- [ ] 写基于配置字段的分支守卫时，必须先枚举该语义的所有等价配置入口（含 *Provider / *Fn 等惰性形式），禁止只检查单一字段。当新增配置入口时，必须全局搜索并更新所有依赖同语义的判断。（组件提供方式的多入口配置只检查部分字段，导致生命周期钩子重复触发） `R-univ-ge768b3`
- [ ] 写文档内链时必须用可被构建校验的方式（或提交前跑 link checker），禁止在页面重命名后留下未验证的旧路径字符串。（文档内链指向已改名的页面） `R-univ-ge13700`
- [ ] 写自定义窗口 chrome（自绘 titlebar、inset 控件、装饰区）时必须同时枚举窗口状态分支（fullscreen/maximized/undecorated）并让控件偏移从布局常量推导；禁止只按目标 OS 分支、禁止手调与布局无关联的像素魔法数。（自绘 titlebar 未处理 macOS 全屏状态：窗口状态相关的 UI 必须按状态分支） `R-rust-g051ca6`
- [ ] 凡是把外部子系统传入的（UTF-16/字节）偏移换算到本地文本时，必须先在原始未修改的文本上完成换算，再对换算结果做规范化投影；禁止先 replace/压缩/清洗文本再换算偏移。凡用外部来源的偏移做索引或切片，必须 get() 越界检查并用 floor_char_boundary 修正到合法 UTF-8 边界。（先做文本规范化再做 UTF-16→UTF-8 偏移换算，导致 IME 插入后选区偏移错乱甚至切片越界 panic） `R-rust-g6cc984`
- [ ] 写跨平台 GUI 应用的"打开文件"逻辑时，必须同时覆盖 argv、平台 open-file/open-URLs 事件和运行中再次打开三种入口，并复用同一条打开路径；禁止把文件接收假设为只有命令行参数单一渠道。（GUI 应用注册文档类型后仍只从 argv 读启动文件，忽略平台 open-file 事件） `R-rust-g3890a9`
- [ ] 写 flex-wrap/inline-flow 混排 UI 时必须把长文本 run 切成词级子元素再交给容器换行，禁止把整段文本作为单个子元素与 math/图片等 inline 视觉元素混排。（flex-wrap 行内富文本整段元素占满一行，把 inline math 挤到新行） `R-rust-g23758c`
- [ ] 写编辑/变换逻辑时，必须从权威序列化表示（而非渲染视图或折叠文本）读取并修改，再重新解析；禁止为'快捷'新增绕过主编辑路径的 fallback 分支——所有含结构标记的内容必须复用同一条无损路径。（编辑 fallback 路径从渲染后的纯文本重建内容，静默丢失不可见的标记） `R-rust-g1e450c`
- [ ] 写解析/序列化 round-trip 代码时，必须为'用户未声明'与'显式等于默认值'建立不同的表示（单独的 Default 变体或 Option），禁止用一个具体值同时充当两者。写宽容格式（GFM 等）的解析器时必须按规范做 normalize（pad/truncate），禁止因局部不匹配而整体拒绝。（用枚举值硬编码默认语义，把'未声明'与'显式声明为默认值'混为一谈，导致序列化时静默改写用户数据） `R-rust-g27aa2c`
- [ ] 写增量编辑器中驱动 UI 状态的解析逻辑时，必须把「空区间」视为合法的待填充中间态显式分支处理，禁止用 `?` 或 Err 让空输入走失败路径。（Parser rejects empty input where grammar allows empty: incremental editors need empty-state handling） `R-rust-g0fbde4`
- [ ] 写生成 CSS/HTML 的模板时，必须把 color-scheme 等主题语义字段从主题数据推导，禁止在 format! 字符串里硬编码 light/dark 或任意主题默认值。（生成导出 HTML 时硬编码 color-scheme: dark，浅色主题下浏览器/打印引擎套用 UA 深色默认样式导致黑边） `R-rust-g3b94c5`
- [ ] 写固定高度/最小高度卡片内的贴底元素时，必须用 flex 的 margin-top:auto 等文档流内手段，禁止对会被动态文本顶到的元素使用 position:absolute + bottom。（卡片底部绝对定位元素在文本变长时溢出重叠） `R-univ-gcda53a`
- [ ] 写响应式断点时必须以内容实际溢出的实测宽度为依据（多区间逐档验证），禁止仅按 960/768 等常见设备宽度惯性设置断点。（响应式断点只在窄端处理，中宽区间菜单溢出未被覆盖） `R-univ-g542d41`
- [ ] 写「复用的隐藏→显示窗口」时必须在每次显示时显式抬高 Z 序（SetWindowPos/RESTACK，而非调用幂等的 set_always_on_top），并处理被其他置顶窗口覆盖的情况；禁止把「置顶标志为 true」当作「在最上层」的依据。凡有「延迟后执行隐藏/关闭」的代码，必须在执行前校验期间目标状态未被重新进入。（置顶标志不等于置顶位置：复用已隐藏的置顶窗口必须每次重新抬高） `R-rust-ge811dd`
- [ ] 写依赖第三方库跨平台行为的桌面应用时，必须在进程入口最早处（任何线程/运行时初始化前）做平台兼容性探测并设置对应环境变量；禁止在多线程进程的任意位置调用 std::env::set_var，禁止假设 CI 能覆盖依赖真实 GPU/显示会话的故障路径——必须用可注入的文件系统根伪造硬件事实来写测试。（Linux 图形栈组合崩溃需在首个线程前按环境探测设置兼容性环境变量） `R-rust-gce6a38`
- [ ] 写弹层/浮层定位时必须先确认 CSS 定位参照系：position:fixed 配 e.clientX/e.clientY，position:absolute（挂在文档流）配 e.pageX/e.pageY，禁止混用两套坐标系。（固定定位浮层误用 pageX/pageY：滚动页面后菜单位置偏移） `R-univ-g9fef9c`
- [ ] 写字符串转 Date 的代码时必须做跨引擎兼容处理（'-' 换 '/' 或用日期库显式解析），禁止直接 new Date('YYYY-MM-DD' 或 'YYYY-MM-DD HH:mm:ss' 格式的非 ISO 字符串)。涉及浏览器 API 的工具函数必须在多引擎（至少 WebKit）下测试。（new Date('YYYY-MM-DD') 在 Safari/IE 返回 Invalid Date） `R-univ-gfefa9b`
- [ ] 写渲染/布局初始化时，必须保证每个被渲染层消费的派生字段（如 xxxWidth、measuredSize）对所有分支（含'看起来不需要计算'的固定值分支）都产出；禁止假设声明配置可以直接替代计算结果或延迟到 resize 再算。（初始化时固定宽度列未计算渲染宽度 renderWidth） `R-univ-gbe27ec`
- [ ] 写布局/尺寸初始化时必须保证每条分支都产出最终的渲染值，禁止假定'声明值即渲染值'而跳过固定配置项的换算。（初始化时固定宽度列缺少渲染宽度计算） `R-univ-g4ff227`
- [ ] 写虚拟列表/滚动定位类修复时，必须先让所有定位计算共用单一坐标系，并对滚动、锚定、resize、跳转到未渲染项各路径加回归测试；禁止用坐标缩放/换算补偿来消除跳动症状。（只按复现路径打 UI 坐标补丁，未覆盖同根因的兄弟场景导致回滚） `R-univ-g045670`
- [ ] 写逐行渲染的代码视图/表格单元格时，必须为可能为空的元素设置与行高一致的 min-height 或占位符；禁止让元素高度完全依赖文本内容。写 CSS 时对空字符串输入要像对长输入一样做视觉边界测试。（代码行高亮单元格缺少 min-height 导致空行折叠不可见） `R-rust-gd22d26`
- [ ] 写行号/标尺等与内容逐行对齐的 UI 时，必须按"视觉行数"测量对齐（getClientRects 行盒去重 + --rows 变量），禁止用 split("\n").length 等逻辑行数直接当布局高度；凡是 toggling 换行/字体/容器尺寸的代码路径，必须挂 ResizeObserver + document.fonts.ready + toggle 处的显式同步，禁止假设 input 事件会覆盖这些时机。（行号列按逻辑行计数，未按 soft-wrap 的视觉行数折算） `R-univ-g8108e2`
- [ ] 写被多个路由/入口复用的模板或组件时，必须把来源入口作为显式字段传入数据结构，禁止在模板里硬编码跳转/提交路径。新增一个会渲染已有共享视图的路由时，必须检查该视图中所有 form action、redirect、链接的目标路径对新入口是否仍成立。（共享表单模板硬编码提交路径，多入口视图共用时丢上下文） `R-univ-g146fae`
- [ ] 写共享/继承模板时，必须把决定导航和分支的派生状态（如内容类型）在每个视图处理器中显式计算并注入上下文，禁止依赖硬编码默认路径或只在一个视图里修分支。新增视图形态时必须审计所有复用该模板的页面。（视图变体模板复用基础模板时，未同步条件分支导致导航链接回退到原始路径） `R-rust-g1eff1d`
- [ ] 写模板继承时，父模板中每个条件渲染的共享 UI 块必须用 block 包裹，子页面必须显式覆盖（即使置空）；禁止让子页面隐式继承不适用的控件，也禁止在 handler 中用硬编码布尔值驱动模板分支而不核对其语义。（模板复用子页面时未覆盖共享导航块，导致按钮重复/缺失） `R-rust-g15c9c2`
- [ ] 写带负 margin 拉伸的容器样式时，必须同步补一条 `> :last-child { margin-bottom: 0 }`（及 top 对应的 first-child 规则）；禁止只调 padding 数值而不检查子元素默认 margin 的叠加。（Admonition/警告块 padding 需按最后子元素单独收紧） `R-univ-g484c7f`
- [ ] 写 SVG 图标时必须从成熟图标库复制 path 数据并保持其原始 viewBox 和配套 stroke-width，禁止凭空手写或改动坐标而不同步 viewBox。（手绘 SVG 图标坐标与 viewBox 不匹配导致图标显示破碎） `R-univ-gb3cc55`
- [ ] 写 hover/focus 态样式时必须先确认所用 CSS 变量是否随主题（dark/light class）变化，随主题变化的属性禁止在其上无条件声明 transition；默认不给 hover 项加 transition，除非确认只在不受主题切换影响的属性上过渡。（为主题切换项等被 hover 高亮替代的元素添加 transition 导致闪烁） `R-univ-g7932e0`
- [ ] 写动态拼接 CSS 选择器（querySelector / querySelectorAll / document.querySelector 的字符串）时必须对每个插值的 id/class/tag 片段调用 CSS.escape，禁止用 '+' 或模板字符串裸拼 DOM 属性值。（拼接 CSS 选择器时必须用 CSS.escape 转义 id/class） `R-univ-g507c41`
- [ ] 写"多端/多入口行为必须一致"的逻辑时，必须把判定收敛到一个共享谓词或集中定义的常量，禁止在每个客户端各写一份独立启发式；各端的边界测试必须用同一组夹具。（多端同行为的启发式阈值分散在各客户端，各自定义导致行为漂移） `R-rust-gfe9bb8`
- [ ] 写列表/流式渲染的样式规则时，必须同时考虑条目属性和会话时序状态（是否最新），关键反馈类条目要显式豁免折叠；禁止让'产生新条目'的动作反而隐藏刚产生的条目。（TUI 中状态驱动的折叠/淡出规则误把'最新一条系统响应'也折叠） `R-rust-g009458`
- [ ] 写 Drop/cleanup/close 逻辑时必须先确认每个被释放的资源是本对象创建的还是外部传入的，只释放自有资源；禁止对'同一字段可能来自外部'的资源无条件调用 destroy/free/close。构造 API 接收外部资源时，必须把所有权语义显式编码为字段或枚举。（Drop/析构实现无条件释放了不属于自己的外部资源） `R-rust-g47b1dd`
- [ ] 写平台数据交换代码（剪贴板/拖放/序列化）时，必须为'主格式构造失败'提供降级 API 路径，禁止把单一格式的读取失败直接当作'用户没提供数据'。写跨事件的有状态 handler 时，必须在每次事件入口重置上次残留的状态字段，禁止依赖前次事件留下的值。（Windows 拖放只读 CF_HDROP，遇 MAX_PATH 长路径整次拖放被静默拒绝） `R-cpp-g6f4898`
- [ ] 调用会改变真实状态的系统/外部 API（SetParent、rebind、chown、rename 等）成功后，必须在紧邻的下一行更新本地缓存的对应状态；禁止把缓存更新推迟到后续业务逻辑中段，禁止在同一代码块里先读旧缓存再更新它。（调用系统 API 移动/转移资源所有权后，未同步更新本地缓存的句柄/引用） `R-rust-g7ab76e`
- [ ] 写去除 focus 样式的 CSS 时必须用 :focus-visible 或提供替代焦点指示，禁止直接 outline: none 隐藏键盘焦点；非必要禁止使用 !important 覆盖浏览器默认行为。（用 !important 全局移除 focus outline 牺牲可访问性） `R-univ-g1263d6`
- [ ] 写'更新有状态列表/集合'的代码时，必须把'内容变更 ⇒ 重排序 ⇒ 恢复派生状态（光标/选中/滚动）'封装进单一更新入口并强制执行，禁止在每个调用点手动挑选步骤或依赖隐式副作用恢复派生状态。（目录列表变更后忘记重排序/恢复光标，悬停状态丢失） `R-rust-gf2cc4a`
- [ ] 写依赖 DOM 的生命周期/副作用调度时，必须以『DOM 已进入 live tree』为触发条件，禁止用『本组件渲染完成』代替——凡存在延迟挂载（Suspense/Offscreen/Portal/虚拟窗口）机制，commit 与 DOM 可见就不是同一事件。（Suspended 边界内 effects 在 DOM 移入 live tree 之前触发） `R-rust-g0c1d15`
- [ ] 写状态更新方法时，必须先同步更新所有被外部直接读取的缓存引用，再走延迟/批处理通道；禁止把会被立即消费的引用只放进 pending 队列等下一轮刷新。（组件复用时缓存引用未同步更新，导致延迟生效的 DOM 插槽失效） `R-rust-g86340b`
- [ ] 写固定定位横幅/通知条时必须用 padding 或 min-height 让高度随内容自适应，禁止用固定 height + 在别处硬编码同一像素值做补偿；窄屏断点下必须考虑其降级布局。（固定高度+补偿 padding 的横幅在移动端溢出） `R-univ-gc32164`
- [ ] 写位置式（unkeyed）列表 diff 时必须从用户可见顺序的头部锚定配对，长度变化只在尾部增删；禁止为了内部数据结构的方便反转存储顺序后再从尾部配对。任何 diff/pairing 算法改动时必须写断言 DOM/输出节点身份（same-node）在列表增长/收缩后保持不变的测试。（Unkeyed list reconciliation paired children from the back, destroying stateful leading DOM nodes on list resize） `R-rust-geaac65`
- [ ] 写跨平台原生集成时必须先确认每个平台上该系统资源的真正拥有者（谁优先、谁冲突），并为冲突平台做显式 cfg/分支门控，禁止假设'一套注册代码全平台通用'或用部分功能的偶然成功作为整条链路的验证依据。（在 WebKit 平台与系统级媒体会话竞争而非驱动它） `R-rust-g1ce7fe`
- [ ] 写状态恢复/初始化逻辑时必须显式覆盖 else（或用 classList.toggle(x, bool) 双向归一化）确保默认态由代码确定，禁止把默认状态隐式寄托在 HTML/CSS 初始值或上次残留的 DOM 状态上。（条件分支外未初始化默认状态，导致默认主题依赖 HTML/CSS 初始值） `R-univ-gc64e24`
- [ ] 写 objc2/macOS 绑定代码时必须使用框架提供的 new(mtm) 类构造器并集中到一个 helper，禁止复刻 alloc+init 的 Cocoa 传统模式；每出现一次新 unsafe 块都要先问框架是否有安全封装。（objc2 下不要手动 alloc+initWith 模式，用带 MainThreadMarker 的 new 构造） `R-rust-g857ed8`
- [ ] 写'区分程序触发的状态变化与用户输入'的逻辑时，必须由写入方打显式的单次消费标记（echo/expect flag），禁止用时间窗计时器（Instant + 短 duration）一刀切屏蔽输入。写将被 binary_search 消费的输出集合时，必须在生成端按查找 key 排序，禁止假设遍历顺序天然有序。（用时间窗计时器过滤程序性滚动回声，导致连续同步滚动失效） `R-rust-g5ce953`
- [ ] 写复合坐标/向量/配置的'只更新一个分量'逻辑时，必须逐字段显式选择每个分量的来源，禁止用乘 0 遮罩、按位与掩码等算术技巧整体筛选轴；测试必须覆盖偏移量非零的情形，禁止只用全零默认值做断言。（坐标归零式遮罩运算：用乘法'丢弃'轴时误清零应保留的父容器偏移） `R-rust-gd49600`
- [ ] 重命名符号时必须使用 LSP/语言服务器的语义化 rename 或先 rg 全量列出引用再逐一修改，禁止只改当前编辑器里看到的文件；改名后必须运行 rg 旧名 确认零残留。（部分重命名遗留旧符号名：全局改名后未覆盖所有引用/文件） `R-rust-gd55d4f`
- [ ] 写'最新 N 条内保留'类 UI 逻辑时，必须显式维护 latest 标记并让最新项豁免衰减规则，禁止用统一的消息计数器对所有同类项一视同仁；测试涉及 UI 可见性时必须断言渲染产物（buffer/DOM 快照），禁止只断言内部数据结构。（最新系统回执按'衰减计数'判淡出，而非按'是否仍是最新'判保留，导致关键操作结果被后续对话吞掉） `R-rust-g8e0efc`

## 通用
- [ ] 写 LICENSE 或版权头时必须用范围年份（如 2022-2025）或在 CI 中校验年份是否为当前年，禁止裸写死单个历史年份且无任何更新机制。（LICENSE 版权年份硬编码过期未随年份更新） `R-univ-g2f637c`
- [ ] 移动或重命名任何文件时，必须在同一变更中全局搜索并更新所有引用该文件名/路径的字符串，禁止只改被移动文件本身；删除文档前先列出全部引用方。（文档重排/改名后未同步更新所有交叉引用，导致悬空链接） `R-univ-g9304c6`
- [ ] 写按大小截断字符串的代码时必须先确认切片/切分点是 char boundary（is_char_boundary 或基于字符的 API），禁止对可能含非 ASCII 的内容直接按字节下标 `s[..N]` 切片；截断逻辑必须用多字节字符跨边界的测试用例覆盖。（按字节下标截断 UTF-8 字符串会在多字节字符中间 panic） `R-rust-g4d23f0`
- [ ] 写文档引用外部规范时必须使用官方 canonical URL，禁止硬编码镜像域名、临时路径或易过期的锚点格式；README 中的外链必须纳入 CI 链接检查。（README 中硬编码外部文档链接使用易过期/易失效的 URL 形式） `R-univ-g12f925`
- [ ] 在文档、docstring、注释中引用标识符或配置项名称时，必须从代码定义处复制真实名字，禁止凭记忆或语义直觉拼写。（文档中引用了不存在的配置参数名（max_retries vs max_tries）） `R-univ-g4d02ba`
- [ ] 写复合守卫条件时必须把每个子条件先赋给语义化布尔变量再组合，禁止在 if 行内混用 == 0、is None、not 等否定形式直接拼接；对涉及备份/恢复等副作用分支的条件，必须配一条反向测试（条件不满足时不执行副作用）。（守卫条件写出与意图相反的布尔：把'需要备份'写成'无需备份'） `R-univ-geaf816`
- [ ] 写跨类型数值转换时必须使用 checked/try 类转换并处理溢出与精度，禁止裸 as/强转窄化；写文件路径时必须用语言内置 path/join API，禁止字符串拼接分隔符或依赖 process.cwd() 定位资源。（修复强制类型转换和硬编码路径） `R-univ-gdf796d`
- [ ] 写派生数据（计数/徽章/汇总）时必须复用与真实数据源相同的遍历或查询逻辑，禁止为了'快速/简单'另写一套浅层实现；写目录/树遍历时必须在测试中包含嵌套子目录用例。（浅层遍历导致计数与真实索引不一致（应为共享遍历逻辑）） `R-rust-gfa7888`
- [ ] 生成或粘贴含字符串字面量/正则的代码时，必须只用显式 ASCII 并对来自外部的文本做 NFKC 归一化；禁止在源码中留下不可见 Unicode 字符（nbsp、零宽空格、弯引号）。（代码/字符串中混入不可见 UTF 字符导致逻辑错误） `R-univ-gd4d3dc`
- [ ] 写重命名改动时必须用 LSP rename 或全库搜索确认旧名零残留（含字符串、注释、文档）；禁止只改编译器可见的引用就认为完成。（重命名改动只改了部分引用，遗漏调用点/文档/绑定名） `R-univ-g952e9a`
- [ ] 写任何逐行文本解析器（大纲提取、切块、行号定位）时，必须先识别所有块级结构并把行语义编码为扫描器状态，供所有下游消费方复用；禁止让多处独立遍历同一文本各自做行级启发式判断。（逐行解析 Markdown 时把代码块内的 # 注释当成标题） `R-univ-gdfda76`
- [ ] 写面向用户的消息文案时，必须以用户视角描述结果，禁止出现实现主体、品牌名、内部机制或内部权衡解释（如'可能不会改代码'）。为文案写测试时，禁止逐字断言整句文案，必须同时用正向匹配核心内容和 doesNotMatch 黑名单术语来锁风格。（用户可见文案里混入内部/品牌术语，测试断言反过来固化了错误文案） `R-univ-g98a558`
- [ ] 写依赖 LLM/外部生成器输出约束的代码时，必须为每条不变式提供确定性的运行时校验或后处理；禁止把 prompt 指令当作唯一保障。凡'多个各自合法的实体组合起来非法'的场景，消费侧必须有归一化/去重安全网。（LLM 生成内容靠提示词约束不足，必须在运行时加确定性安全网去重） `R-univ-g5f2de2`
- [ ] 写日志和错误消息时必须使用代码中实际存在的标识符/字段名（如 tool_calls），禁止手写首字母大写或旧版命名（如 ToolCall）；重命名字段时必须同步 grep 所有字符串文案。（Log/error 文案沿用首字母大写旧术语，未随 API 命名统一） `R-univ-g786397`
- [ ] 写 LLM 提示词时必须让每条指令语义自洽，禁止在同一上下文里写出相互矛盾的 MUST 约束再用段尾补充声明去打补丁；涉及'某产物只读/不可执行'的约束必须与该产物的定义写在一起，禁止用指代不清的代词（it/this）连接行动指令。（提示词中把规划文档写成可执行的指令，导致 LLM 把 TODO 块当执行源反复执行） `R-univ-g816037`
- [ ] 写 LLM 提示词时，禁止把否定性/约束性元指令放在段落末尾当'IMPORTANT 补丁'；必须让约束与示例同处并前置，且示例本身不要包含会被模仿的可执行细节。（提示词中指令与示例语义冲突，导致 LLM 把规划文档当作执行脚本） `R-univ-g43a218`
- [ ] 写 systemd unit / crontab / supervisor 等执行入口时，必须使用与安装目标一致的真实路径，禁止凭惯例硬编码 /usr/bin、/opt 等路径。（systemd unit 路径写的是开发机路径而非真实安装路径） `R-univ-gc93549`
- [ ] 写导出标识符和全局常量时必须使用标准英文拼写，禁止自造自洽的错拼词；提交前运行 cspell 等拼写检查。（标识符拼写错误（isChorme）未被编译器或 review 捕获） `R-univ-g37dab0`
- [ ] 写 reduce/fold 聚合时必须始终显式提供初始值（accumulator 初值）；禁止依赖默认取第一个元素的隐式行为。（reduce/concat 未处理空数组导致 TypeError） `R-univ-g042607`
- [ ] 写解析外部/用户输入的代码时，必须在任何位置索引或解包前先校验 len() 达到该格式要求的最小字段数，非法输入返回显式错误而非崩溃；禁止假设 split/解包结果字段完整。（解析外部输入后直接按位置索引字段，未校验最小长度导致 IndexError） `R-univ-g882537`
- [ ] 写文档示例代码时必须与真实 API 签名逐字核对（参数名、类型、返回值），禁止凭记忆或直觉手写示例。（文档示例中 API 参数名拼写错误（seconds vs second）） `R-univ-gba3151`
- [ ] 写任何 start/init/registerXxx 时必须同时写对称的 stop/close/destroyXxx，并在关闭流程中先停定时器/句柄再清理状态；禁止在已有 Promise API 外层手工 new Promise，尤其是把 resolve 放在 if 分支里——直接 return/链式传递内层 Promise。（资源生命周期方法必须对称：启动时注册的定时器/句柄在 close 中必须显式停掉，且 close 内等待/resolve 逻辑不能混合 fire-and-forget 与 then 链） `R-univ-gc8f40d`
- [ ] 写带首字符约束的正则时必须显式计算最小匹配长度，并为最小/最大边界各写一个测试用例；禁止在字符类后无脑跟 + 来表达'用户名/标识符'语义。（SSH 用户名正则量词写 + 导致单字符用户名被误判非法） `R-univ-g5df570`
- [ ] 写平台专属 API（AppKit/Win32/objc 绑定）时必须先查绑定 crate 的真实签名再写代码，禁止凭其他框架的类比捏造 trait、导入或 setter；平台专属改动必须在目标平台 target 上编译通过后才算完成。（Objective-C/Swift 互操作时凭记忆拼 API：错误导入 AllocAnyThread、错用 NSSavePanel name 属性） `R-rust-g8ca785`
- [ ] 写 build.rs 用 cc 编译 Apple 平台 C/ObjC 代码时，必须把部署目标（MACOSX_DEPLOYMENT_TARGET 或 -mmacosx-version-min）显式对齐到 Rust 链接侧的目标；对 NSClassFromString 运行时解析的类禁止用 @available 编译期守卫，只用 nil 检查。（构建脚本编译 ObjC 时未对齐 macOS deployment target，且 @available 守卫导致默认工具链链接失败） `R-cpp-gfe4957`
- [ ] 写 Rust 派生宏/declare_class!（objc2 等 FFI 宏）生成的类时，必须显式标注 ivar/生成字段的可见性使其匹配类型的 pub 用途，禁止假设默认私有可见性在宏展开后仍然合法；启用平台特定 feature 的代码必须在对应平台（macOS）跑一次 cargo check --release 才算验证。（objc2 派生宏生成的 ivars 需要显式 pub 可见性） `R-rust-gbfbe0b`
- [ ] 引入任何'会写入全局 registry/静态状态'的适配 crate 时，必须先用 cargo tree（或等价的依赖树工具）核对其内部依赖与本体使用的是同一 major 版本；禁止假设同名 crate 不同 0.x 版本共享全局状态，并必须配一条端到端断言输出非空的回归测试。（metrics-prometheus 0.9 写入 prometheus 0.13 的 registry，导出时用 0.14 编码导致 /metrics 恒为空） `R-rust-g2c23a6`
- [ ] 写校验/守卫条件时，禁止手写 3 个以上 !=/||/&& 混合的否定表达式；必须先写出合法值的白名单再取反（!allowed.includes(x)），或为每条分支补一个'应被拒绝的输入'的单测。（校验器布尔条件写反：!= 与 &&/|| 组合导致验证恒真/恒假） `R-univ-gb21a51`
- [ ] 写依赖外部参数的过滤/预计算逻辑时必须区分'参数已确定'和'参数稍后才确定'两种状态（用 Option/enum 显式建模），禁止在参数未定型的早期阶段用占位值做过滤或裁剪。（Prescan filtering by rotation before rotation is settled silently drops landmark models） `R-rust-g048697`
- [ ] 写'编码/标签 → 语义'的映射时必须先列出所有决定语义的数据源，把分类做成接受全部相关输入的组合函数并只写一次供各方共用；禁止对某个源做单键 match 后在其他消费方重复同样的判断，禁止让未知/特殊标签值静默落入默认通用处理管线。（硬编码单一数据源映射，忽略多源上下文组合导致生物群系/建筑语义错乱） `R-rust-g661633`
- [ ] 写启发式分类函数时必须为'未知/默认'分支要求正向证据（默认为 false 或要求额外 tag），禁止 `Unknown => true` 这类通配放行；当某个行为只适用于特定实体（某面墙、某个入口）时，必须把该判定作为参数显式传入，禁止用全局 config/flag 一刀切地决定所有实例；枚举真实世界概念的 tag 匹配必须穷举各 key 下的同义值，并用边界表测试覆盖。（Heuristic predicates defaulting to true (or matching too narrow a tag set) poison inference for everything they touch） `R-rust-g76fccb`
- [ ] 写分类/判定谓词时必须内联写出该谓词自己的匹配条件，禁止为了省代码复用语义更宽的现有辅助函数；复用任何"取值/回退"类辅助函数前必须确认其回退语义与当前上下文一致。（启发式谓词复用旧辅助函数导致误分类：应内联窄化匹配条件而非贪心复用） `R-rust-gc486c9`
- [ ] 写'是否命中'类标记时必须先问该属性是否有程度/区间维度；凡是能想到未来会按数值区分的（高度、深度、优先级），禁止用 Set<bool> 或裸布尔字段，应直接存数值并用单一谓词方法供全部消费方调用。（布尔标记吞掉维度信息：party 列只有 is/is-not，后续要按高度区分时被迫改动所有消费方） `R-rust-gbc5dc9`
- [ ] 写'某种输入必须走特殊分支'的规则时，必须把它封装成一个纯决策函数并在所有产出该字段的调用点调用，禁止把 unwrap_or_else 链内联在某一条路径里；写语义谓词（is_xxx）时必须让枚举集合覆盖概念全集（如 timber 包含 log），禁止只列眼前用到的字面量。（Special-case override logic duplicated at two call sites drifts apart） `R-rust-g5929c9`
- [ ] 写『调用专用放置/写入函数后 continue 或 return』时必须先检查该函数的成功返回值，禁止对返回 Result/bool 的副作用函数做 fire-and-forget 后直接改变控制流。（Fire-and-forget 副作用函数的返回值被忽略后无条件 continue，失败分支吞掉了 fallback） `R-rust-g86276b`
- [ ] 重构 Option/Iterator 链时必须保持谓词与选择操作的原相对位置（filter 在 find/find_map 内则不得移出），改写前先写出两种形式的语义差异；凡做 .len() - 1 等长度运算必须用 saturating_sub/checked_sub，禁止裸减法。（重构迭代器链时把过滤条件从 find 内移到 find 后，静默改变语义） `R-rust-gb3f024`
- [ ] 写状态合并/同步逻辑时必须以当前实际状态为准，禁止直接信任历史操作记录（如 cleared/dirty/diff 列表）作为最终真相；凡是'先清后写'两阶段写入的共享状态，合并点必须重查每个单元的最新内容。（跨区域合并时把'清除记录'当权威，覆盖了本 tile 清除后又写入的方块） `R-rust-g228c27`
- [ ] 写被多处调用的渲染/生成函数时，必须把全局模式开关作为显式参数穿透到底层，禁止让底层函数只依赖局部上下文而隐式忽略全局配置；对会产生随机变化的效果，禁止用局部坐标或无种子随机，必须用世界/全局坐标做确定性哈希，且新增参数时必须同步更新所有（含并行和串行重复的）调用点。（全局模式开关未穿透所有重复渲染路径，导致并行分块路径漏掉新行为） `R-rust-g1a532d`
- [ ] 写分类/判定函数时，若一个实体可同时属于多个类别且各类别有不同下游行为，必须为每个类别返回独立的位（元组/结构体/enum with data），禁止用单个 bool 或'首个匹配即返回'的 match 压缩类别空间；写多条件布尔组合时必须先提取命名中间变量，禁止超过两个子条件的裸 &&/|| 链。（用单个布尔丢失多重角色：cover 只有 shed 标志，无法同时表达'也可作 canopy'） `R-rust-g7fe31e`
- [ ] 写输入清洗时必须在数据的消费点用一个谓词函数(白名单/有效性判定)过滤，禁止在解析边界用枚举坏值的黑名单 remove；同一字段的"值是否有效"判定必须只存在一处。（值级过滤散落在解析层、靠枚举坏值而非在使用点做有效性判定） `R-rust-g152daf`
- [ ] 从其他项目复制或衍生任何文件（包括 markdown/配置/示例）时，必须在保留原版权声明的前提下追加来源标注，并同步更新 README/NOTICE；禁止只套用本项目模板头而抹掉上游归属。（引入第三方衍生代码时遗漏 Apache 2.0 归属声明） `R-univ-ga18b7d`
- [ ] 写语言/框架语义的解析逻辑时必须以该语言规范或权威文档的解析顺序为准，禁止按路径拼接或实现直觉硬编码 fallback 顺序；禁止在中间表示中合并语义不同的实体再用字符串后缀反推。（from-import 解析按「子模块优先」排序，违背 Python 的属性优先语义） `R-rust-g8896b6`
- [ ] 写跨语言代码索引/符号解析时，必须把影响符号可达性的语言特有语义（C++ linkage、文件作用域、匿名命名空间）显式建模进中间表示，禁止在唯一同名候选时就判 Exact 而不先按可见性/链接性过滤。用单字母/布尔字段复用已有语义（如 visibility）承载新含义时，必须在文档里写清每种语言下的解释，并让所有消费该字段的语言共享同一约定。（静态分析索引忽略 C++ 内部链接，把文件级 static/匿名命名空间函数误绑成跨文件 Exact 调用） `R-cpp-g9f9f31`
- [ ] 写 AST/符号表等区间结构时，禁止用 max(end) 把逻辑上归属父节点的成员并进父节点的物理范围；必须让「归属关系」走 children 树、「文本范围」只覆盖自身声明，两者分离。凡语言允许成员与类型声明位置分离（Go 方法、C++ 类外定义），用区间切片源码前必须先验证 range 不含第三方声明。（用「并集区间」建模成员归属，把语言声明的物理间隙吞进父符号范围） `R-go-g1fae5e`
- [ ] 写路径/标识符解析时必须先枚举输入的语法形态（相对前缀、分隔符、命名字段）再分支处理，禁止用 strip_suffix/ends_with 对拼出来的字符串做逐个特例修补；每修一个 case 必须同时补一个反例测试。（用字符串后缀裁剪解析模块路径，把 `./tools` 误当成目录 `./tools/`） `R-python-g270fb1`
- [ ] 写聚合/统计逻辑时，必须先问'同一事件会不会有多个表示进入总数'，并在数据模型的边身份（含列号等完整位置）层去重；禁止在某个展示函数里按局部键手工 retain 来消除跨视图重复。（同一调用点经'函数侧'与'类型侧'两条视图各报一次，修复在展示层按 (source,file,line) 打补丁去重而非在数据模型层统一身份） `R-rust-g129752`
- [ ] 写名字/符号解析时必须先枚举目标语言完整的名字查找顺序（作用域→import→内建→receiver），每个查找路径做成独立过滤谓词并让冷构建与增量路径共用同一函数；禁止只按『名字在项目里唯一』就绑定候选，禁止为单个 bug 逐条打补丁而不检查同类查找路径是否也被违反。（解析器按名字匹配裸调用时忽略语言的作用域规则：Python 裸名字不会跨模块解析） `R-univ-gd70c45`
- [ ] 写基于'记录中不存在'做排除的静态分析规则时，必须先证明该数据源对要排除的情形是完备的（封闭集合、或已知所有录入路径），否则只能对完备子集应用规则；禁止把 '查不到绑定' 直接当作 '不可能被绑定' 的证明。同时，凡是冷构建路径上新增的解析规则，必须在增量更新路径做等价镜像并配 parity 测试。（过宽的"无绑定即排除"规则：用不完整的绑定记录推断名字解析） `R-rust-gd1e7b4`
- [ ] 写自定义模板/插值语法解析器时，必须让所有出现变量语法的位置（pattern、template、rewrite）共用同一套『合法变量名』校验函数，禁止各自实现导致规则漂移；解析失败的占位符必须回退为字面文本或显式报错，禁止静默替换为空串；按字符偏移切割 UTF-8 字符串时禁止用 +1，必须用 char.len_utf8()。（模板/插值解析器把未识别的 $N 当变量静默替换为空） `R-rust-gdf2ce2`
- [ ] 写 LSP/编辑器协议的位置（character 列号）时必须先确认协议的 positionEncoding 并把内部偏移换算成该编码的 code unit 数；禁止把字符数、字节数或 grapheme 数直接当列号输出。为这类转换写测试时，夹具必须包含 emoji 或 CJK 等多单位字符。（LSP 列号按字符数计算，未按协议默认的 UTF-16 code unit 换算） `R-rust-gd35720`
- [ ] 写基于字符类别假设的解析/状态机时，必须在消费每个记录的状态前重新验证其类别（如 is_uppercase），禁止假设上一轮分类过的字符一定属于预期类别；并为数字、uncased 字符、组合记号等非字母输入补齐测试用例。（状态机字符分类时假设每个字符都是大写/小写二选一） `R-rust-g9d237f`
- [ ] 写 AST/regex/tree 匹配 pattern 时必须枚举目标语法的所有等价变体（括号、多行、通配、别名），可变长度序列必须用多节点元变量（如 $$$），禁止用单节点捕获去匹配可能为列表的位置；并且测试样例必须包含 formatter 产出的多行形态。（AST pattern 用单节点元变量匹配可选列表，漏掉括号/多元素语法变体） `R-univ-g65bef4`
- [ ] 写 Rust 时必须先确认被标下划线的变量/参数是否本应被消费，禁止用 _前缀、expect() 或删 import 来让编译器闭嘴；提交代码前必须确认 target/、node_modules/ 等构建产物已被 .gitignore 排除。（用 cast/expect/下划线前缀压编译错误，而不是修复逻辑，误提交 build 产物） `R-rust-g1130ef`
- [ ] 写原生扩展/构建脚本时必须显式声明代码实际用到的每个系统库链接（如数学函数必须 -lm/libm），禁止依赖当前开发平台的隐式传递链接。修完后必须在非开发平台（不同 libc/架构）上做一次 import 级冒烟测试。（C 扩展使用了 libm 数学函数但未显式链接 -lm） `R-cpp-gfb128c`
- [ ] 写 float→int 音频采样转换时必须显式处理 NaN/Inf（优先按位分类而非浮点比较）并把 ±满幅端点作为整数常量直接赋值；禁止只写 `if (v>max) v=max` 式 clamp 后直接乘系数强转。（float→int 转换前未处理 NaN 与端点饱和，clamp 靠浮点比较形同虚设） `R-cpp-gd5baf1`
- [ ] 写协议/版本号比较时必须引用协议层导出的命名常量，禁止手抄数字字面量到调用侧；新增 cfg!(target_os) 平台分支时必须同时在对应平台 CI 上跑测试或加编译期断言，禁止只在本机平台验证。（平台协议版本用魔法数字硬编码，未引用 wire 协议层的常量） `R-rust-g35eeb2`
- [ ] 写 CI 配置引用外部 CLI 工具参数时，必须对照该工具当前版本的官方文档验证每个 flag 存在；禁止照搬旧模板或记忆中的参数名。（复制过期 CLI 参数导致 CI 工具直接退出而非执行） `R-univ-ga36173`
- [ ] 在编写返回 Result 的 Rust 函数时，必须保持 Err 变体在 128 字节以下（对像 Response 这样的大体积负载进行装箱或使用小体积的错误枚举），或者使用注释说明理由并使用 #[allow(clippy::result_large_err)]；禁止在返回大体积具体类型（如 http::Response）作为 Err 的同时，还指望 CI 在 -D warnings 模式下能够通过。（在返回 Result 时直接使用大体积类型作为 Err，触发 clippy::result_large_err 并导致 CI 失败） `R-rust-g8ad369`
- [ ] 写依赖升级 PR 时必须对所有 workspace 成员、示例、子项目运行完整编译检查（cargo check --workspace --all-targets 或等价物）；禁止只验证主 crate 就提交并声称修复完成。（示例/子项目依赖未随核心 crate 升级，版本矩阵冲突只在 CI 才暴露） `R-rust-g20b644`
- [ ] 写 module externals/别名映射时必须让匹配规则的作用域与映射目标一一对应，一个映射目标一条精确规则；禁止用通配正则把多个会映射到不同目标（不同全局变量/不同入口）的包名吞进同一条分支。（过宽的正则把子包错误吞进同一个 external 映射） `R-univ-g27ab81`
- [ ] 写处理 Option/可空结果的 skip/过滤逻辑时，必须先区分『空/否』和『拿不到信息』两种语义，显式处理 None 分支；禁止用 unwrap_or(false)/unwrap_or_default/!!x 把三态静默折叠成二值。（Option::unwrap_or(false) 把『信息缺失』误当成『否定答案』） `R-rust-g70537f`
- [ ] 写'查找最近/第一个匹配'的循环时必须在命中后立即 break（或直接用 findIndex/findLastIndex）；禁止在赋值型命中后继续遍历导致远匹配覆盖近匹配。（nearestElementIndex 缺少 break，扫描到数组边界而非最近匹配） `R-univ-gcb62d6`
- [ ] 写 Markdown 表格时，表格每一行（含行内容）必须顶格书写，禁止行首出现 ≥4 空格或 tab。（Markdown 表格行不能有前导缩进，否则被视为代码块破坏表格） `R-univ-ge3ecc1`
- [ ] 写正则解析外部 DSL/语言语法时，必须先从语言规范枚举所有合法形式并逐一写成参数化测试用例，禁止只按自己见过的典型写法建模。（解析外部 DSL 语法时，正则只覆盖自己假设的写法，没枚举语言规范里的全部合法形式） `R-univ-gef8c66`
- [ ] 写正则/解析器匹配外部系统语法（SQL、URL、文件路径）时，必须先列出该语法的全部合法变体再动手；禁止用碰巧见过的样例反推完备模式。（正则匹配 BigQuery 表引用时漏掉项目 ID 前缀，导致部分表分析不到） `R-univ-g7a53d1`
- [ ] 写按列对齐测量空白（tab 展开、缩进上限）的解析/扫描代码时，必须把'当前绝对列'和'缩进计数的基线列'都作为显式参数并在返回值中带上新列；禁止在函数内部把列清零或假设测量从行首/文档起点开始。（缩进/列宽测量假定起点为列 0，忽略前缀标记已消耗的列） `R-rust-gf256ee`
- [ ] 在解析器/格式化器中确定嵌入内容或文本边界时，必须使用 trimmed range（排除 trivia），禁止把 token 的 full text_range 直接交给内容提取或子格式化逻辑；凡是 range 会被'两个消费方'使用的场景，必须先写注释声明谁负责打印 trivia。（嵌入代码块边界使用了包含 trivia 的 token 全范围，导致前导注释被重复输出） `R-rust-g253964`
- [ ] 写 linter 自动修复（safe fix / --fix）时，必须验证删除或改写目标代码后运行时语义完全等价，凡有分支（如 var vs let）导致不等价的，禁止提供自动修复或降级为 unsafe fix；宁可只报诊断不修。（移除初始化器的自动修复必须先判断声明是否真的与省略写法等价） `R-rust-g3bac8f`
- [ ] 写递归下降/列表式解析器时，parse_element 对任何未消费输入的路径必须返回 Absent（或显式消费），禁止返回零进度的空节点；复用同一解析函数于多个语法上下文时，必须逐上下文审计结束 token 集合，包含嵌套作用域的闭括号。（语法列表的 parse_element 在意外 token 处返回空元素，导致外层循环原地打转 panic） `R-rust-g977206`
- [ ] 写版本型/枚举型配置（edition、apiVersion、framework 版本）时必须取自官方文档或工具输出，禁止凭版本序列外推'下一个'值；改完配置后必须跑一次会读取该配置的命令（如 cargo check）而不是只跑单测。（LLM 幻觉出不存在的 Rust edition 2024 并写入配置） `R-rust-g42390d`
- [ ] 处理 lint/warning 时禁止把重命名当作无语义的机械操作；凡是对外部协议、常量表、魔法数字的重命名，必须逐条核对名字-值的对应关系（最好与权威来源 diff），而不是只改标识符。（手抄 keysym 常量表时大小写/X11 符号名写错，编译器警告掩盖不了语义错误） `R-rust-gc80c4a`
- [ ] 写 deprecation/告警修复时必须先判断被兜底的 null 是否有合法语义，禁止无脑加 `?? 默认值` 或替换常量来压告警；替换运行时行为常量（如 ZipArchive flags）必须注释说明意图。（PHP 8.x 弃用告警修复中把 ?? '' 当万能补丁，可能掩盖空值语义） `R-univ-g927e6f`
- [ ] 写类型敏感函数（如 is_finite、数学/比较 API）时必须先用显式 cast（floatval/intval）窄化 mixed 输入，禁止依赖隐式类型杂耍；修改数据结构（数组字段、对象属性）时必须同步更新对应的 phpdoc/类型声明。（类型谓词函数收到错误类型入参：is_finite(string) 需先显式 floatval 转换） `R-univ-gc0d5b2`
- [ ] 写参数透传的包装/兼容函数时，必须对每个位置参数做 undefined/null 归一化后再转发，禁止直接用 ...rest spread 转发给对参数槽数量/类型敏感的下游 API。（API 兼容层转发可变参数时未处理 undefined 参数） `R-univ-g9f2614`
- [ ] 写含年份的元数据文件（LICENSE、NOTICE、页脚）时必须接入自动更新或 CI 年份校验，禁止把年份作为无人守护的静态字面量。（Hardcoded copyright year in LICENSE goes stale） `R-univ-g319a9e`
- [ ] 写跨进程生命周期的握手/竞态等待时，必须区分“目标消失”和“瞬态错误”两种失败信号并分别决定重试或放弃；禁止把单次 connect/lock/探测失败当作最终结论，也禁止用固定 sleep 猜退出时机——用 bounded retry + 明确的退出条件。（重启交接用固定 100ms 睡眠重试旧实例 socket，首次连接失败即放弃） `R-rust-g1e3db8`
- [ ] 写 fallback/降级/重试逻辑时必须在每个走降级分支的点上打日志或发事件；禁止 except 后静默吞掉并继续执行可被外部观察到的替代路径。（静默降级/重试路径必须留下日志，否则行为不可观测） `R-univ-g21f33b`
- [ ] 写 Rust 自引用/链式数据结构时必须评估链深，深度不受控时禁止依赖编译器自动 Drop，必须写迭代式显式 Drop；写公开枚举/结构体时必须默认加 #[non_exhaustive]，除非确有理由锁死形状。（在 Drop 中递归 drop 深链表导致栈溢出，且公开类型未加 #[non_exhaustive] 锁死演化空间） `R-rust-g30754e`
- [ ] 写 examples 或文档示例代码时必须让它们可执行并被 CI 验证（至少编译+启动+一个冒烟请求）；禁止把'仓库里能跑通的旧描述'当作事实复制进文档而不核实当前代码。（文档示例与 examples 目录长期无人运行，代码漂移至无法启动） `R-univ-g34d990`
- [ ] 写 #[cfg(feature = ...)] 时必须让该属性覆盖『声明 + 所有使用该声明的代码』这一完整闭包；禁止只给 let/变量声明单独加 cfg 而让其他 feature 组合引用不存在的绑定。改动 feature 门控代码后必须用 --no-default-features 和 --all-features 各跑一次 cargo check。（cfg(feature) 属性只包住了变量声明，却没包住依赖该变量的代码路径） `R-rust-gca26dd`
- [ ] 写涉及序列化的 struct 时必须用 serde rename 显式固定 wire 字段名、字段名用完整语义词，禁止用单字母缩写字段名同时给公开 API 起另一套名字；重命名公开方法必须按 breaking change 处理，不得随手改。（序列化字段名与 API 参数名不一致：语义为 count 的字段应保持稳定命名） `R-rust-g2cade3`
- [ ] 写 README/文档中的计数、版本号、文件路径时，必须从代码或单一事实源程序化推导并加一致性校验，禁止手写硬编码数字和未校验存在的脚本/文件引用。（文档中的硬编码指标与实现脱节：写数字进文档时必须从代码/清单自动推导） `R-univ-g8efbbd`
- [ ] 写 doc 注释里的 fenced code block 时必须用 3 个及以上反引号开合，且行首 `//! ` 前缀只出现一次；禁止让 cargo build/test 通过就当作文档没问题——必须跑 `cargo doc` 或 CI lint 验证。（doc 注释里的代码围栏没闭合，rustdoc 渲染/验证静默失效） `R-rust-g068ae6`
- [ ] 写二进制/分帧协议解析循环时，必须让每个 match 分支（包括 _ 默认分支）完整消费当前记录的 id+size+body；禁止用空分支或 continue 跳过未识别记录而留下未读的字节。（二进制记录流解析中未消费的 record body 导致流位置错位（丢数据或 panic）） `R-rust-gf5b3fb`
- [ ] 写 length-prefixed 二进制流（record/TLV/帧）解析器时，match 的通配分支必须 drain 掉 payload 再继续，禁止用空分支 `_ => ()` 跳过未知 record。新增 record 分支或改解析循环时，必须逐分支核对'每条路径消费的字节数 == 该 record 的全部字节数'。（解析器 record 循环的通配分支必须消费变长 record body，否则字节流错位） `R-rust-g2c10ab`
- [ ] 写解析不可信输入的代码时，必须把每个定长切片/读取当作可失败操作：先检查剩余长度并返回 Err（或用返回 Result 的 take/peek 助手），禁止裸的 `buf[n..]`、`buf[n..m]` 索引或对 get 结果 unwrap。修复解析器 panic 时禁止只补当前触发的那一个分支，必须排查同一函数内所有同构切片点（本例已因此重复出现 6 次）。（解析器按固定步长切片推进游标前未检查剩余长度，导致畸形输入触发 panic） `R-rust-gea21f0`
- [ ] 写二进制/流式格式解析器时，长度校验必须按'至少需要 N 字节'接受超长输入并忽略尾部字节，禁止用 `len == N` 的精确匹配作为唯一合法分支；对不承载语义的辅助记录（容量预留、元数据），解析失败必须降级为警告而非整个文件报错。（二进制记录长度校验应容忍尾部多余字节而非硬性匹配固定长度） `R-rust-gd38a3b`
- [ ] 写流式 XML/标记解析器时，必须在兜底错误分支之前显式忽略纯空白 Text 事件（is_whitespace/all-blank 判断）；禁止让 Text 事件无条件落入错误分支。测试解析器时必须包含带换行缩进的真实格式化文件，不能只用程序生成的紧凑文件。（XML 事件解析器只匹配标签事件，把元素间的纯空白 Text 当作非法数据） `R-rust-g3d666b`
- [ ] 写 Capacitor/Ionic 插件方法注册时，凡是 TS 端暴露为 Promise（包括 Promise<void>）的方法必须声明 CAPPluginReturnPromise，禁止因为返回值是 void 而使用 CAPPluginReturnNone；TS 签名、方法表 returnType、原生 resolve/reject 调用三者必须逐一比对一致。（Capacitor iOS 原生方法声明为 CAPPluginReturnNone 导致 JS Promise 永远直接 resolve） `R-swift-g186be8`
- [ ] 设置 minSdkVersion / deployment_target 等平台最低版本时，必须先核对所有底层依赖声明的最低要求并取可用下限，禁止按开发机环境或'用到最新特性'的版本随手抬高；同一最低版本在多个 manifest（podspec、Package.swift、gradle、pbxproj）出现时必须同步修改，功能限制应做运行时可用性检查而非靠抬高最低 OS 排除设备。（平台最低 SDK 版本不得随手抬高到超出依赖实际要求的值） `R-dart-g9fae92`
- [ ] 编写 .gitignore 例外模式（`!pattern`）时，必须始终使用前导 `/` 进行锚定（或完整的目录前缀），除非你确实希望在所有层级都生效；禁止在未验证目标路径是否仍被忽略的情况下写入未锚定的否定模式。（gitignore 反向规则缺少根锚定导致意外重新跟踪文件） `R-univ-g2d25b5`
- [ ] 写文档/API 示例中的枚举、预设名、配置项取值时，必须先在源码中找到该枚举的定义并逐字照抄；禁止按语义发明看似合理的取值。（文档示例代码使用臆造的枚举值，从未对照真实 API 校验） `R-univ-gc63e87`
- [ ] 写第三方平台/工具的配置文件时必须先查其官方 schema 或抄一份可用的官方示例再改，禁止凭记忆臆造字段名和嵌套层级；对'未知字段被静默忽略'类配置，写完后必须用官方校验器或部署预览验证生效，禁止只验证 JSON 合法。（凭记忆臆造第三方配置 schema：Mintlify docs.json 导航结构写错整体被忽略） `R-univ-ga4523b`
- [ ] 写初始化/启动路径代码时必须显式处理 Result（log + 降级或带上下文返回 Err），禁止用 unwrap()/expect() 处理依赖用户环境的调用。（初始化路径上的 unwrap 吞掉构建失败：应记录错误而非 panic） `R-rust-g1fc7d1`
- [ ] 修视觉 bug 时必须先定位布局根因（inline 空白、baseline 对齐等）并用有因果关系的属性修复；禁止用 document.body / 全局选择器的魔法数值样式副作用去'碰巧'消除症状。（用魔法数值 lineHeight=0.5 压缩图片间隙，属于视觉 hack 而非根因修复） `R-univ-g8d4da8`
- [ ] 写带解构默认值的函数参数时必须同步更新所有调用方传参键名，禁止只改函数签名就提交；重命名公共 API 参数后必须全局搜索旧名确认无残留。（解构参数重命名后调用方仍用旧名，默认值静默吞掉传参导致功能失效） `R-univ-g7a2fc2`
- [ ] 写文本匹配/统计逻辑时，必须让匹配两侧（登记格式与正文格式）经过同一个 normalize 函数，并对同一语义枚举所有同义触发词、用真实语料样本写测试；禁止在一侧做格式假设（去标点、字数上限、单一关键词）而不在另一侧对齐，禁止让统计类函数静默返回 0 而不加断言。（文本匹配只认单一格式：档案登记与正文对白的句式差异导致统计恒为零） `R-univ-gb0a91c`
- [ ] 写基于正则的名称/标识符匹配时，必须让校验正则覆盖数据域的全部合法字符类（含拉丁字母），禁止把单一脚本字符集硬编码为唯一白名单；用子串方式统计实体出现次数时，必须对含拉丁字母的词加词边界并按『长名优先、命中后掩码』处理包含关系，禁止直接对多个名称求子串计数之和。（文本计数器硬编码中文字符集/子串匹配，漏掉拉丁名并产生误命中与重复计数） `R-univ-g8ed287`
- [ ] 写流式消息循环时必须先完整消费当前 chunk 的数据字段（content/payload），再检查终止/错误等控制信号并 break；禁止假设终止 chunk 不携带数据而提前退出。（流式处理循环在收到 finish_reason 后立即 break，丢弃终止 chunk 仍携带的最后一段内容） `R-univ-gea905d`
- [ ] 写 async fetch 包装函数时，禁止用裸 null 表示失败，必须返回带 error 标记的对象或抛出异常，并且调用方必须先处理错误分支再访问数据属性。（异步数据获取函数失败时返回 null，调用方未区分 null 与正常数据导致后续解引用报错） `R-univ-g887c1f`
- [ ] 写'候选结果接受/分类'的判定逻辑时，必须先用真实搜索空间产出的负样本建立 precision/recall 基准 harness，禁止只用正例手测；禁止让功能开关（flag/config 名）的实际行为与命名语义不符（名为 enhance 实为放宽阈值）；禁止把只检查 charset+长度的模式当作唯一接受判据。（用 charset/长度类弱模式做候选判定，导致启发式高假阳性且无基准护栏） `R-rust-gf60e83`
- [ ] 写 Rust 字符串处理时，长度计算与遍历必须使用同一单位：遍历用 chars() 就必须用 chars().count() 取长度，禁止把 str.len()（字节）与字符迭代混用；ASCII 之外的输入必须进测试用例。（Rust 字符串按字节长度配对字符迭代器，多字节文本错位） `R-rust-gac9077`
- [ ] 写过滤/校验 gate 时，禁止把复合启发式得分直接用作一票否决；凡复用打分函数做硬性判断，必须先为每个分量在合法输入全区间上写边界断言（property/guard test），否则得分中隐含的分量极值会变成无人知晓的业务规则。（复合质量分数隐式埋入硬性长度上限，把合法长输入整段静默拒绝） `R-rust-gfa0a8e`
- [ ] 在为解析器编写快速路径预检时，必须先对所有前导的可忽略/归一化输入进行归一化（跳过空行、BOM、注释）；禁止检查解析器尚未进行预处理的原始字节。每一个快速拒绝优化都必须只针对“第一条有意义的记录”，而不是“第一个字节”。（解析器的快速路径预检绕过了已声明的输入格式规则） `R-rust-gfcd948`
- [ ] 写'字符集过滤 + 索引换算'时必须让谓词与换算使用同一字符集假设（如 is_ascii_alphabetic 配 ASCII 算术），禁止用 Unicode 谓词（is_alphabetic）为窄域算术（to_ascii_* / as u8 / 减基值）把关；同一数据流上的多个函数禁止各自使用不同过滤谓词。（Unicode 判字 + ASCII 算索引：is_alphabetic 放进来的字符被 to_ascii_uppercase 后越界或下溢） `R-rust-g24f675`
- [ ] 写 SPA 文档渲染器（docsify/vuepress/docusaurus 等）的 Markdown 内链时必须使用站点根绝对路径，禁止用 ./ 相对路径互链；新建文档站时必须同时配置 CI 链接检查，禁止只靠本地肉眼看。（docsify SPA 内部链接用相对路径 ./xxx.md 导致路由解析后 404） `R-univ-gdcf772`
- [ ] 写自动化批量操作（清扫、关闭、删除、迁移）时必须先为高价值/已确认状态的条目定义豁免清单，并在每个有副作用的分支前检查豁免；禁止让单一自动规则无差别覆盖人工已确认的信号。（自动化批量操作必须对“高价值条目”设豁免清单） `R-univ-gcca82c`
- [ ] 写文档/站点内的跨文件链接时，必须确认链接在每个目标渲染环境（GitHub、静态站点生成器）下的路径基准一致，禁止只在单一渲染器里目测可用就提交。（Markdown 相对链接依赖渲染器的 relativePath 假设，站点可用但 GitHub 上 404） `R-univ-g2b6648`
- [ ] 写涉及模型/平台/依赖的规格数值时，必须注明版本或时间点并优先用区间表述；禁止把当前观测值写成永久事实。（文档硬编码模型规格随时间过期） `R-univ-g8d2b44`
- [ ] 写多步骤收尾流程（commit/发布/导出 + 生成说明文档）时必须按数据依赖排序：被快照引用的内容先写、随快照一起提交；禁止在 commit 之后才 append 说明文件或引用尚不存在的 hash。（会话收尾笔记在 commit 之后才写入，笔记永远不进 commit） `R-univ-gf4ef3c`
- [ ] 写消费有向边/方向性字段（source/target、from/to）的代码时，必须先查数据构造处的约定注释并在代码中就地重述该约定，且必须写双向测试（一条健康方向不报、一条违规方向报）。禁止凭直觉假定字段方向；对路径做子串匹配前必须先归一化分隔符和前导斜杠。（消费有向边时把 source/target 语义读反，检测器输出与事实完全相反） `R-univ-g15aeee`
- [ ] 写批量数据获取/聚合分析时必须统计并暴露失败项（数量与清单），禁止在 catch 中静默跳过后照常产出完整结论；凡基于'部分输入'输出结果，必须在结果中显式声明覆盖率，禁止让残缺输入伪装成全量数据。（静默吞掉批量抓取失败导致分析器在残缺输入上输出可信的错误结论） `R-univ-g010931`
- [ ] 写用户输入解析的锚定正则时，必须把分隔符视为可选尾随字符（`\/?$`）或先做归一化（trim/去尾斜杠）再匹配；禁止只按单一理想格式写 `^...$`，并必须为每个分支补'带尾随分隔符能通过、多余段仍拒绝'的测试。（输入校验正则漏掉尾随斜杠等无害变体） `R-univ-g22e8dc`
- [ ] 写针对 JSON Schema（或任何『数据自带元语言』如 GraphQL SDL、OpenAPI）的遍历/校验/改写时，必须按规范的位置关键词白名单递归，禁止对所有 object/array 子值做通用递归或把任意 contains_key 报告为结构违规。（Schema 变换器盲目递归所有字段，把用户数据当作子 schema 改写） `R-univ-gcd38f6`
- [ ] 写多分支解析器时，分支的匹配条件必须完全编码该分支能处理的全部约束（把值域写进正则或在匹配后验证解析结果）；禁止匹配成功后仅因内部解析失败就静默消费输入且不回退到下一分支。（宽松正则吞掉不匹配预期的语法分支，静默丢弃信息） `R-univ-gd18182`
- [ ] 写解析器/反序列化代码时，禁止用内容长度或空值判断来静默丢弃节点——空但有语义的值必须原样保留。'清理不完整输入'的职责必须放在显式开关控制的边界层，禁止内联进核心解析路径。（解析器把'空但有语义'的节点当作无效值静默丢弃） `R-univ-g2f5340`
- [ ] 写 except 块时必须显式构造符合函数返回契约的错误值，禁止把 try 块里的中间变量随手 return；写多路径返回的函数时必须保证所有 return 形状/类型一致，中间变量与返回值不得共用一个名字。（异常处理器返回了中间变量而不是统一的错误契约对象） `R-univ-g43f93c`
- [ ] 修复新版本 lint 时必须先判断 lint 是否揭示真实缺陷：有惯用替代 API 就迁移，恒等/包装式改写禁止；确属误报时用带注释的局部 #[allow]，禁止为消 lint 引入 Box/clone 等额外分配。（为满足新版 Clippy 盲改代码：用 Box 包装等 hack 消除 lint 而不是选择惯用替代方案） `R-rust-g9f2e50`
- [ ] 写文档、README、示例代码时必须先读取对应源码、schema 或运行 CLI 确认每个声明，禁止凭记忆或'合理猜测'生成 API 名称、字段名、示例 ID 和默认值。（文档中的事实性声明与实际代码行为脱节（未对照源码核实的文档）） `R-univ-g09d068`
- [ ] 写长期修复分支时必须在生命周期内定期（每天或每次主干合入后）rebase/merge main，禁止把合并主干留到 PR 收尾时一次性处理。（修复分支未及时合并主干导致内存修复与 main 上并行改动冲突/漂移） `R-univ-g52a216`
- [ ] 写'对结构化序列做区间替换'的代码时，必须保留所有未命中区间的原始元素原样不动，只重建命中部分；禁止把序列内容先累积进字符串/中间变量再整体重建（这会静默丢弃非文本元素并重复拼接碎片）。（拼接式重建 segment 序列时丢弃/压平了范围外的整体 segment，导致重复文本） `R-rust-gbc2875`
- [ ] 写'把源格式数据派生为多种输出'的管道时，必须在管道入口做一次统一的格式转换，禁止在各个输出消费点各自零散转换或原样透传假设格式一致；转换函数对无法识别的输入必须原样返回而不是丢弃或报错。（JSDoc {@link} 标签未转换为 markdown，文档输出中链接渲染失败） `R-univ-g5d2ca5`
- [ ] 写'前缀/后缀修饰符 + 名称归一化'的派发逻辑时，必须先剥离修饰符再用裸名称做白名单/原型查表；禁止把组合形态的属性直接拿去查表然后静默落进 fallback 分支。（事件名规范化只覆盖单词事件，多词事件 + Capture 后缀被当作自定义事件静默失效） `R-univ-g7cec35`
- [ ] 写解析用户可控内容（标题、文件名、消息）的正则时，禁止假设内容中不含任何定界字符；凡是用正则做白名单过滤列表的，必须统计并上报被过滤掉的行，禁止静默丢弃。（正则字符类 [^\]]* 无法匹配标题中含 ] 的条目，导致压缩索引静默丢行） `R-univ-ge2f0c0`
- [ ] 写"用户明确要求持久化"的指令时，必须把该信号硬绑定到唯一会被下游加载的目标，并显式声明写到别处不算数；禁止用"rare/last resort"类抑制措辞覆盖明确请求，禁止把落点选择留给自由裁量。（用户明确要求记住的信息被写入非主记忆文件，未来会话加载不到） `R-univ-g9b4260`
- [ ] 写基于字符串匹配的解析/提取器时，必须为每个歧义记号（注释起点、标签前缀、URL 中的 //、属性中的 =）区分"语法结构 vs 普通字面量"并验证记号完整形态；禁止对 unclosed 定界符或子串匹配结果做"吞到结尾/整行删除"的激进假设。（启发式文本扫描器把源码/模板里的普通字面量误当语法结构吞掉） `R-rust-gfceafb`
- [ ] 写'复刻另一个实现的移植代码'时，必须先提取共享测试向量并加双端一致性守卫测试，禁止仅凭读源码逐行重写并依赖注释承诺一致。（双语言参考实现手工复刻导致行为漂移，修复只补一处症状不改复刻机制） `R-rust-g8beecd`
- [ ] 调用 LLM 做结构化选择时，必须把 max_tokens 设为远超答案长度（reasoning 模型的思考也计费），必须解析整个回复文本提取答案而非只看最后一行/严格格式；歧义时必须拒绝并重试，禁止把格式偏离静默当作'无回答'降级。（LLM 输出预算过小 + 只解析最后一行，把能读到的回答当空回复丢弃） `R-rust-g0b2b51`
- [ ] 写 LLM 选择/路由逻辑时必须把语义可判的完整候选集一次性交给模型（含显式弃权选项），禁止用关键词重合之类的弱召回器预截断候选或把弃权只挂在级联第一跳；禁止紧超时触发静默 fallback——任何 fallback 必须有可观测痕迹，超时值须用实测延迟数据（p99）校准。（级联 LLM 路由 + 词面重合短名单：两跳决策放大误差并造成词法盲区） `R-univ-g92266e`
- [ ] 写 proc-macro 时必须保留 quote_spanned!/span 转发等 IDE 集成机制，禁止为了消除 clippy/lint 警告而删除 span 相关代码；消 lint 应优先用带注释的局部 #[allow]。（为消除 clippy lint 移除 span 转发，牺牲 IDE 源码映射） `R-rust-g2b4247`
- [ ] 写会被 `pub use *` re-export 的公共模块时，必须给所有 pub 项用带领域前缀的名字，禁止定义与 std/prelude 标准类型同名的 `pub type`；生成条件编译（cfg）下的公共 API 时，必须对所有目标平台各跑一次 check/CI，禁止只用默认 target 验证后发布。（pub type 与核心类型同名并通过 glob re-export 进入 prelude，导致下游 deny-by-default 歧义错误） `R-rust-gc74549`
- [ ] 写过程宏生成代码时必须假设下游以 `-D warnings` 编译，并在 CI 中对生成产物跑 deny(warnings) 测试；禁止用闭包包装类型可能为 Infallible/never 的值，优先传函数路径（variant constructor），万不得已才加作用域最小的 #[allow] 并注释编译器版本依据。（过程宏生成的代码在 -D warnings 下因 never 类型误触 unreachable_code） `R-rust-g0b0c08`
- [ ] 写'先变更再处理'的流程时，必须在第一个 mutating 调用之前快照所有后续判断要用的字段；禁止把会覆写状态的调用（cancel/mark/update）放在读取其目标字段的代码之前。清理型副作用（删文件/删临时资源）禁止用 `?` 直接冒泡导致主流程失败，应记录后继续。（先变更状态后读取状态：cancel 抹掉了删除文件所需的原始 status） `R-rust-g54f088`
- [ ] 写解析 URL/路径/标识符的正则时，排除某种后缀必须用惰性捕获 `(X+?)(?:suffix)?` 加结尾前瞻，禁止在否定字符类里排除后缀中的字符（如 `[^/.]`），否则会吞掉标识符中所有该字符。（解析标识符的正则用否定字符类误吞名字中的合法字符） `R-univ-gf03fc6`
- [ ] 写自定义 panic hook / 错误捕获器时，必须对 payload() 逐个 downcast_ref::<&str> 和 <String> 取真实消息并记录 location()；禁止直接用 Debug/Display 打印 PanicInfo 或 payload。对其他语言的等价场景（JS error 对象直接 stringfy 得到 {}）同样适用：先解构真实错误字段再打印。（panic hook 直接 Debug 打印 PanicInfo，payload 未 downcast 导致日志只输出 Any { .. }） `R-rust-g708389`
- [ ] 写 CPU 特性检测时必须先确认字段语义是"运行机器支持"还是"本二进制编译配置"，前者用 is_x86_feature_detected!、后者用 cfg!(target_feature)，禁止混用；使用对编译器版本敏感的宏（如 is_x86_feature_detected! 的 token 集）时，必须在 CI 用发布工具链做编译验证，禁止只在本地工具链编译通过就提交。（运行时检测宏 is_x86_feature_detected! 在不同工具链下的 token 集不一致，导致编译失败，误用 cfg!(target_feature) 顶替） `R-rust-g6f81e4`
- [ ] 写 await 之后的副作用语句（写时间戳/计数器/状态标记）时，必须评估'await 抛异常时这条语句是否仍需执行'，若需要则放进 try/finally；禁止把节流/冷却时间戳的更新放在可 throw 的 await 之后作为顺序语句。（副作用写入必须放在 finally，否则 await 抛异常后节流/时间戳永不推进） `R-univ-g7c27b0`
- [ ] 写平台专有代码时必须为每个 #[cfg(windows)] 项同时提供 #[cfg(not(windows))] 存根（或整个 item 双版本），并在所有目标平台运行 cargo check/clippy；禁止让 cfg 块共享块尾的返回语句。（cfg(windows) 专有代码缺少 cfg 门控与非 Windows 存根，导致 Linux/macOS 编译失败） `R-rust-g0076f0`
- [ ] 写任何数学公式（缓动、插值、几何、颜色空间转换）时，必须逐字符对照参考来源的括号结构，禁止凭记忆重写表达式；且禁止只用端点值和值域断言来验证此类函数——必须对照参考实现对区间内部多点采样比较。（easing 公式抄错位置：sqrt 作用在 t 而不是整个表达式） `R-rust-g08ce09`
- [ ] 写文档示例时必须使其成为可编译验证的 doctest 或由同一代码片段生成；禁止在 README/注释中手写从未被编译器检查过的导入路径和代码块。（文档示例代码里的类型路径与语法残缺不会自愈，随版本漂移而腐烂） `R-rust-gdc6895`
- [ ] 重命名或删除 pub 项时，必须同步更新所有 doc comment 中的示例代码；禁止假设 IDE rename 会覆盖 `//!` 注释内的代码块。项目必须启用 doctest 运行，使文档示例可编译。（Rustdoc 示例代码与实际 API 脱节：导出项改名后未同步文档示例） `R-rust-g8064cd`
- [ ] 写 #[cfg(...)] 平台门控代码时，必须对所有受影响 target 各跑一次 cargo check/clippy；禁止只在 host target 验证就认为编译通过。未使用的参数一律改名 _param，禁止留裸变量名。（cfg 门控代码未在目标平台编译验证，wasm32 构建才暴露未用参数/签名不匹配） `R-rust-g673503`
- [ ] 写 #[cfg] 平台门控时必须从'目标三元组全集'（os × arch）角度列出真实现的条件，禁止用单一维度的 not(...) 取反当兜底；多目标 crate 必须在 CI 里对所有支持的目标跑 cargo check 而不仅是 host 平台。（cfg 门控平台函数时必须覆盖所有目标三元组，否则 wasm/交叉编译目标下产生未使用代码或缺失实现） `R-rust-gb2d456`
- [ ] 写 Markdown 文档标题时禁止在标题文本里加 `**` 等强调标记；写文档间相对链接时必须以目标文件相对当前文件的目录深度推导 `../` 层数，禁止凭模板复制；批量改文档后必须跑 `mkdocs build --strict` 或等价链接检查器。（文档批量修改中手写 Markdown 标题加粗与相对链接层级，且不做渲染校验） `R-univ-gd73764`
- [ ] 写示例或日志文案时，字符串字面量中的标识符名必须与实际引用的变量保持同步；禁止复制粘贴后只改表达式不改文本。（示例/文档代码中硬编码的字符串标签与实际变量/配置不符） `R-rust-g46aa59`
- [ ] 写 Rust 枚举默认值时必须使用 #[derive(Default)] 配合 #[default] 属性标注变体，禁止再手写 impl Default 块；删除手写 impl 前必须确认 #[default] 已标注且指向同一变体。（手写 Default impl 应迁移为 #[derive(Default)] + #[default]） `R-rust-g5b68a6`
- [ ] 写 Rust trait impl 时必须使用 dyn Trait / impl Trait 显式语法，禁止使用裸 trait 对象类型（bare trait syntax）；修 warning 前先核对官方签名而不是猜测。（实现 trait 方法时凭记忆签名，缺少 dyn 显式写法） `R-rust-g8e2d9b`
- [ ] 写 Rust 字符串 trim/strip 逻辑时必须使用 start/end 语义的 API（trim_start_matches、trim_end_matches），禁止使用已弃用的 left/right 版本。（Deprecated directional string APIs: trim_left_matches renamed to trim_start_matches） `R-rust-g2668ff`
- [ ] 写带品牌/项目名的对外链接时必须使用集中定义的 URL 常量，禁止在模板里硬编码完整域名；链接文案与其目标站点语义不一致时必须视为 bug。（文档/演示页外链指向旧品牌域名，未随品牌迁移更新） `R-univ-g7270ba`
- [ ] 写 LICENSE/版权声明等法律文本时，必须使用显式配置的法律实体名，禁止直接从 GitHub org slug、仓库名或目录名推导。（License 文件公司名用了 GitHub org 名而非法律实体名） `R-univ-g497088`
- [ ] 写第三方页面/响应的分类判定时必须用'带具体取值的字段条件 + 排他性信号组合'，禁止只用变量名/字符串是否出现在页面里做类型判断；把上游字段当纯文本使用前必须先校验其是否为 HTML 片段。（HTML 页面分类用子串标记匹配导致不同页面类型误判，正文标记（含 HTML 片段）未做结构校验） `R-univ-g435da8`
- [ ] 写日志辅助函数时必须让每一处输出（console 和文件）都受统一配置开关门控，禁止在请求热路径埋无条件 console.log 或在多个日志调用里重复拼接同一段标题信息；临时调试日志合并代码前必须删除或收编进受控的 log 工具。（日志调用不受日志开关控制，请求路径里无条件 console.log 且重复记录） `R-univ-g868ce8`
- [ ] 初始化 Tauri 2 Windows 项目时必须同时落盘 build.rs、capabilities/default.json、icons/icon.ico，确保 Cargo name 不以数字开头且 tsconfig.json 开启 skipLibCheck: true。（Tauri 2 Windows 项目缺少 build.rs / icon.ico 或 tsconfig 缺 skipLibCheck 导致首次构建失败） `R-rust-ext57ed1e3`
- [ ] 写属性/字段解析时必须枚举同一语义的所有规范拼写（新旧版本、别名），新规范写法优先；禁止把单个硬编码属性名当作该语义的唯一形式。（SVG 解析只认 xlink:href，遗漏 SVG2 plain href 导致渐变引用失效） `R-univ-gb598c0`
- [ ] 写 split 解构解析 key:value / key=value 格式时，必须检查解构出的值是否为 undefined 再使用，禁止用 `if (!chunk)` 这类字符串真值判断充当结构校验；曾经修过的解析器边界情况必须在修复时留下守卫测试，禁止只靠老代码注释延续防御。（字符串分割解析器必须验证分割结果再取值，空片段不能依赖字符串真值判断） `R-univ-g3c44e2`
- [ ] 处理 Windows 路径前缀（`\\?\`、`\\.\`）时必须用 `std::path::Component/Prefix` 语义 API 解析重组，禁止用 `trim_start_matches`/字符串替换剥离前缀，也禁止在路径处理链路里插入 `to_string_lossy()`。（Windows verbatim 路径前缀不能用字符串 trim 剥离，必须按 Component 语义重写） `R-rust-g2990d0`
- [ ] 写需要广泛分发的 C/C++ 代码时必须显式声明目标语言标准并按最老支持标准写（变量声明前置），禁止依赖开发机编译器的宽松默认值；发布跨平台扩展前必须在最老目标编译器上验证编译。（C 扩展代码依赖 C99 特性（for 内声明变量），在旧编译器/严格 C89 模式下编译失败） `R-cpp-gda9cef`
- [ ] 写任何 Rust 字符串偏移/切片/搜索推进代码时必须按 UTF-8 语义处理：切片前确保 char 边界、用 len_utf8 推进、用 chars().count() 转 char 偏移；禁止把 str::len() 当字符数、禁止对 to_lowercase() 前后偏移混用、禁止在未验证边界的情况下 unwrap 字符索引。查找偏移量必须统一 byte 或 char 之一并显式转换。（Rust 字符串按字节偏移切片/推进：多字节字符导致 panic 或偏移漂移） `R-rust-gd5c682`
- [ ] 写 Rust 字符串扫描/切片代码时必须假设 str 索引是字节偏移：推进用 len_utf8() 或 char_indices/find_iter，切片前保证 char boundary，禁止用 len() 推断字符个数、禁止 pos+1 式推进；定义任何 offset 字段时必须在命名或类型中标明 Byte 还是 Char，禁止混用两种单位的偏移量。（Rust 字符串按字节下标切片与推进，遇多字节字符 panic/错位） `R-rust-gc8a6e0`
- [ ] 写任何在 UTF-8 字符串上做索引、切片或循环 advance 的代码时，禁止用字节数（len()/find 返回值+1）当作步进或字符数，必须用 find_iter 或 char::len_utf8 推进，并在做边界切片前保证 is_char_boundary；对字符串做 case fold 后禁止再把得到的偏移应用到原字符串。混用 byte offset 与 char offset 时必须给变量/字段命名标注单位并在单一函数处转换。（Rust 字符串按字节索引与 to_lowercase 长度漂移导致 CJK/多字节输入 panic 与偏移错位） `R-rust-gb683d6`
- [ ] 写被 move 捕获的闭包时，凡是需要在闭包内赋值、闭包外读取的状态，必须用共享容器（Cell/RefCell/Mutex/Arc<Atomic*>）承载，禁止对 Copy 类型变量做'闭包内改、闭包外读'的写法；跨回调传递决策时同理。（闭包内修改捕获的 bool 不会传回外部：move 闭包里的状态决策要用共享容器（Cell/RefCell/Arc）传出） `R-rust-gd70cee`
- [ ] 写代码时必须先确认被调用的函数在当前代码库中真实存在（grep/引用已见过的定义），禁止幻觉出辅助函数直接调用；使用需要显式启用 feature/依赖的能力时，必须同步修改 manifest 声明，提交前必须跑一次 cargo check/build 全量验证。（调用不存在的辅助函数并假设 crate feature 默认开启） `R-rust-g973ed7`
- [ ] 写风险指标（downside deviation/Sortino）时必须对全部收益序列计算 sqrt(mean(min(r,0)^2))，禁止先用布尔掩码过滤负值再求 std；写年化公式时必须把 periods-per-year 作为参数传入，禁止硬编码 252/365；写 ratio 时必须区分'分母为零但分子>0'(=inf/上限) 与'分子也为零'(=0)，禁止把两者都归为默认值 0。（Sortino/下行偏差用'仅负收益的std'代替标准定义 sqrt(mean(min(r,0)^2))） `R-python-g822c75`
- [ ] 写跨平台库代码时，必须让所有 target 都能编译通过：不支持的平台提供 stub/noop 实现和一个 SUPPORTED 常量，禁止在 build.rs 或 cfg 分支的 else 里 panic!/unimplemented!()。（跨平台 crate 在 build.rs 对不支持平台 panic，应提供 noop/stub 实现加运行时支持标志） `R-rust-g183f2a`
- [ ] 写裸指针 `as *const/_mut T` 强制转换时必须显式写出目标类型，禁止用 `_` 依赖类型推断决定转换语义。（指针强制转换使用推断类型而非显式目标类型，编译器升级后语义随推断结果漂移） `R-rust-g54f411`
- [ ] 写解析外部输入（文件格式、网络、二进制）的代码时，必须对校验失败做降级/跳过处理，禁止用 assert!/panic! 充当输入校验；assert 只留给真正的内部不变量，且优先用 debug_assert!。（解析器中用 assert 校验外部数据的不变量导致整线程 panic） `R-rust-g3d00ff`
- [ ] 写文档和 README 中的外部链接时必须使用 https://，禁止引用 http:// 的第三方 badge 服务或任何未验证存活的 URL。（Use HTTPS for external links and badges in docs） `R-univ-g2ac918`
- [ ] 写 macro_rules! 时必须为每个片段规则使用语言规范允许的合法 follow set（ident 后不得直接跟 ty/path 等受限片段），必要时在规则和调用点插入显式关键字（如 type、fn）作为分隔；禁止依赖'当前编译器不报错'的宏语法。（声明宏匹配片段应有显式片段说明符（type 前缀）避免 stable 编译歧义） `R-rust-gf280af`
- [ ] 在编写代理/优化循环以迭代重新生成输出（修订、重试、细化轮次）时，必须将每次尝试及其确定性质量分数持久化为可恢复的历史记录，并且当新的尝试分数低于之前最佳结果时进行回滚；绝不要假设重新生成的结果会好于其替换的结果，或者仅保留最新的尝试。（带修订循环的 Agent 允许修订使输出变差，因为没有保留历史记录和回滚机制） `R-univ-g51beee`
- [ ] 写资源/格式校验时，凡是被施加全局不变量（如 monospace 全字体等宽）的集合，禁止给任何成员（包括零宽、私有区、装饰性成员）开'看起来无害'的特例；校验器必须同时校验'每个值合法'和'各变体/各副本之间一致'，只查单值合法集合的校验是漏的。（等宽字体中零宽字形宽度不一致导致 fontconfig 丢弃字重变体） `R-univ-g0060ec`
- [ ] 写复合字形（或任何可组合资源）时必须引用已有组件/子资源并只给偏移，禁止复制粘贴一份近似轮廓当独立数据。（复合字形中重复手绘轮廓而不用组件引用） `R-univ-g01671e`
- [ ] 写数据文件/schema 时，禁止在自由文本字段里用魔法前缀或约定格式编码结构化元数据——必须放专用字段或独立配置；升级构建工具链版本时，必须先在 CI 用新版本跑一次完整构建再合入。（自由文本字段里用魔法前缀编码元数据，随工具链升级的严格校验而失效） `R-univ-ga25b48`
- [ ] 写任何'解析 LLM 回复并落盘/执行'的管线时，必须把目标元数据（文件路径、目标名）传入解析器并对内容做一致性剥离/校验；禁止把模型标签内的文本未经清洗直接当作文件内容。剥离逻辑必须带保护条件（内容与原文件已有内容相同时不剥离），避免误删合法代码。（LLM 输出的文件内容被原样落盘：模型回显的路径头行混入代码文件） `R-univ-gb898df`
- [ ] 写 lint 清理时必须把『机械风格修复』和『疑似语义问题的警告（重复键、未使用导出、被覆盖赋值）』分成独立 commit/PR；禁止用『fix all lint warnings』这类笼统提交一次性混改两者。（批量「修复全部 lint 警告」的提交在纯风格改动中夹带语义改动，无法用回归测试验证） `R-univ-gfd4009`
- [ ] 写函数表达式赋值（`var x = function() {...}` / `obj.fn = function() {...}`）时必须以分号结尾；禁止依赖 ASI 隐式补分号，新项目必须在第一天就配置 lint 的分号/ASI 规则并接入 CI。（缺少分号：函数表达式赋值后漏写分号，靠 jsHint 事后补齐） `R-univ-ga3fa36`
- [ ] 写 API 文档时必须逐字段核对 handler 真实的参数解析代码，禁止描述实现中不存在的字段或包装结构；当 API 用 **kwargs 透传请求体时，必须显式声明透传语义而不是发明嵌套 schema。（API 文档虚构不存在的请求字段（options 包装层），与实现的真实透传语义不符） `R-univ-g8ffbf4`
- [ ] 写 docstring/markdown 中的 HTTP 请求示例时，必须在请求行末尾加上 HTTP 版本（如 ` HTTP/1.1`）；禁止只写 `METHOD /path` 而不带版本号。（docstring 中的 HTTP 示例请求行缺少 HTTP 版本后缀） `R-univ-g6deadd`
- [ ] 写示例/演示代码调用内部 API 时，必须用 API 提供的转换方法构造真实语义值，禁止用 START/zero/default 之类的占位常量顶替；修改内部 API 语义时必须同步更新并实际运行所有 examples。（使用内部 API 默认坐标（Location::START）代替真实 domain 值导致示例失效） `R-rust-g1fba6c`
- [ ] 使用框架回调/钩子时，必须在钩子文档声明其阶段状态就绪的前提下才访问深层对象；禁止在早期生命周期钩子里通过懒初始化入口（如 queries/global_ctxt/ensure 之类）强行提前获取数据来绕过框架阶段顺序。（在过早的编译器回调里获取 TyCtxt，跳过编译器应执行的中间阶段） `R-rust-g0f9665`
- [ ] 写 Rust 模式匹配处理上游 AST/枚举时，必须显式列出所有期望变体，禁止用 `_ => continue` 之类的兜底分支吞掉新变体；升级 AST/解析器依赖后必须让编译器穷尽性检查（去掉通配分支跑一次编译）确认没有变体落入兜底。（上游 AST 枚举变体被拆分/改名后，match 只覆盖旧变体导致静默丢分支） `R-rust-gd7714b`
- [ ] 写对外部 crate enum 的 match 时，升级该依赖必须检查 variant 是否增删重命名，关键分支禁止依赖 `_ =>` catch-all 静默兜底；做依赖版本 bump 的 PR 必须附带行为回归测试，而不是只确认编译通过。（依赖升级后枚举 variant 被 catch-all 静默吞掉，应穷举而非落入默认分支） `R-rust-g74b8f2`
- [ ] 写站点/应用配置引用第三方资源时必须优先自托管（npm 安装后随构建输出同域引用），禁止对运行时必需的 CSS/JS 依赖公共 CDN 外链；只在必须用 CDN 时提供本地兜底。（文档站外链 CDN 资源不可靠，缺少可用性兜底） `R-univ-ga36753`
- [ ] 写滑动窗口/token 预算截断时，必须先把 system/角色设定等固定头部单独摘出保护，只对可变历史部分截断；禁止对包含角色指令的消息列表做无差别的 list[-n:] 或 del[:n]。（滑动窗口截断 prompt 列表时把 system 消息一起截掉） `R-univ-g3b6436`
- [ ] 写任何带前置状态约束的流程（忙锁、权限、配额）时，必须在流程入口提供并调用一个只读的就绪探针命令，禁止把状态检查只埋在高代价副作用（打开对话框、写文件）的深处；跨端超时/放弃的锁，必须在两端共享同一个'是否忙'的判定来源。（前置检查缺失：忙状态只在写文件时才暴露，用户先走完整个保存对话框才被告知 Busy） `R-rust-g00fa7e`
- [ ] 写 `#[cfg(...)]` 包裹的可变使用（`&mut x`）时，必须在声明处加对应的 `#[cfg_attr(not(...), allow(unused_mut))]` 或让 mut 使用不依赖 cfg；禁止只为当前开发平台编译验证。（cfg 包裹的 builder 方法调用让非目标平台的 mut 变量变成 unused_mut 警告） `R-rust-g2029e8`
- [ ] 写工具描述/API 文档时必须只陈述可从代码验证的行为，禁止使用 atomic、single-write 等强机制断言词除非你刚读过对应实现；改并发/时序相关实现时必须同步搜索并更新所有提及该机制的 prose（含 prompt 文件）。（工具/文档描述的实现机制与真实机制不符（宣称 atomic 实为 paced）） `R-univ-g772c4a`
- [ ] 给 LLM agent 写行为规则时必须显式标注优先级、枚举具体可执行的按钮/文本、并覆盖任务中途出现的边界场景；禁止只写一句笼统的'总是先做 X'。（LLM agent prompt 中模糊指令被弱化为可选建议，必须用无条件、枚举化的高优先级指令） `R-univ-g0ff786`
- [ ] 写 Dockerfile 的 COPY/CMD 时必须使用绝对路径并显式处理文件权限（chmod 或 --chmod），禁止依赖 WORKDIR 的隐式相对路径作为镜像入口。（Dockerfile 中相对路径 COPY/CMD 导致可执行文件不在期望位置且无执行权限） `R-univ-g1282ca`
- [ ] 写基于错误分类的状态机时，必须把"识别错误"收敛为单一类型/单一函数并用编译器穷尽性检查（enum match），禁止用字符串 reason 谓词在多个调用点各自手写 match 分支；修复此类 bug 时必须先枚举所有分发该错误的代码路径并逐一补齐，禁止只改报障的那一两个分支。（在同一错误字串被多处 match 的状态机里，逐点补丁只覆盖了两个分发点，漏掉其他分支/包装路径） `R-rust-g33df3b`
- [ ] 写文档引用文件路径、脚本名或命令时必须先验证其在当前分支上存在（grep/test），禁止凭记忆或旧版本复述路径与命令；做结构性重构时必须同步更新所有引用被移动实体的文档。（贡献指南引用已不存在的文件路径和命令，未随代码结构迁移同步更新） `R-univ-g680a10`
- [ ] 写 panic/异常恢复守卫时，必须只包住被怀疑的故障域（如索引执行段），禁止用守卫的位置来推断故障来源或把守卫内所有失败都归咎于同一组件；当恢复动作有破坏性（删快照、触发重建）时，必须先做归因验证（换一条路径复跑成功才执行恢复），禁止无差别执行。（catch_unwind 守卫包住整个动词而非索引执行路径，把任何 panic 误判为索引损坏并丢弃健康索引） `R-rust-g7a4001`
- [ ] 写遍历切片/Vec 的循环时必须用迭代器（for x in coll / .iter().enumerate() / .take()），禁止用 `for i in 0..n` 手动索引访问元素。（手动索引循环应改为迭代器/enumerate 遍历，避免越界与克隆式访问） `R-rust-g238b2d`
- [ ] 写任何会产生统计/积分/审计类副作用的写入口时，必须在主写库成功后的同一代码路径里调用统一追踪函数（追踪失败只 log，不得影响主响应）；禁止把统计写入散落在“开发者记得调用”的约定上，能收敛到单一写入层就用单一写入层。（新增产生“可计量事件”的写入口时漏调贡献追踪，导致统计面静默少算） `R-univ-g22d2d0`
- [ ] 写 JSDoc/Markdown 的 ``` 围栏时必须在同一代码块内立即闭合，禁止嵌套未闭合围栏；写指向 slug 化锚点（文档标题、API 成员）的链接时必须使用全小写锚点，禁止照抄驼峰原名。（JSDoc/Markdown 中代码围栏未闭合与锚点大小写错误静默破坏文档渲染） `R-univ-g98abf8`
- [ ] 写 Rust 时必须显式导入每一个被调用其方法的 trait（尤其 TryFutureExt/StreamExt 等组合子 trait），禁止依赖碰巧在作用域内的间接导入；发布跨平台 crate 时必须在 CI 对所有声明的 target 跑 cargo check。（缺 TryFutureExt 导入致非 x86 架构编译失败） `R-rust-g9ef653`
- [ ] 写变长（variable-size）FFI 结构体的缓冲区交互时，必须用原始字节 Vec 加按 Size 字段推进的迭代器封装，并在 ERROR_INSUFFICIENT_BUFFER 时重试；禁止用 size_of::<T>() 当步长把变长结构体当定长数组分配和遍历，禁止忽略探查缓冲区大小那次调用的返回值。（变长 FFI 结构体缓冲区被错误地当作定长结构体数组分配） `R-rust-gb1601a`
- [ ] 写 #[cfg(target_os)] 跨平台模块时必须为每个声明的目标平台建立对应的 mod.rs/stub 文件并确保编译干净（未用 import、未用参数一律删除或加下划线）；禁止只在主平台验证编译后即提交。（跨平台条件模块缺少目标平台的 stub 文件，导致其他平台编译失败） `R-rust-ga6384a`
- [ ] 写 target-specific 依赖时必须让 Cargo.toml 的 cfg 条件与源码中的 #[cfg] 完全对齐，涵盖 os 和 arch 两个维度；禁止只为仅支持特定架构的 crate 按 target_os 单维度声明依赖。（target-specific dependency 未同步限制 target_arch，导致非 x86 架构编译失败） `R-rust-g0f982b`
- [ ] 写跨平台代码时，凡是用 cfg 门控某个 API 调用，必须同时门控其依赖的 import 和同段的相邻调用；禁止只对'这次报错的那一行'打补丁式加 cfg。支持矩阵不完整的 crate，CI 必须对所有声明支持的 target 跑 cargo check。（示例代码缺少跨平台 cfg 门控，Windows 编译失败） `R-rust-g3a9f63`
- [ ] 写文档时，引用本仓库代码必须用相对路径或当前 org 下的仓库 URL，禁止硬编码个人 fork 或旧仓库的绝对链接；仓库/目录迁移时必须同步全量搜索并更新文档中所有指向旧位置的链接。（文档中硬编码的外部仓库链接随仓库迁移失效） `R-univ-g2d7418`
- [ ] 写文档中的外部链接时必须先验证 URL 真实可达（或由 CI 链接检查器兜底），禁止凭记忆手敲仓库路径和大小写；链接到具体文件时应优先链接到更稳定的目录。（文档硬编码 GitHub 链接指向不存在的文件路径且大小写错误） `R-univ-gfa7019`
- [ ] 写 agent 循环或任何 LLM 行为约束时，必须用硬约束（移除工具声明/权限/能力）来保证'必须停止/不得调用'类规则，禁止只靠在 prompt 里加一句话来限制模型行为。（用提示词约束 LLM 行为而非移除触发条件（最后一步仍给工具）） `R-univ-g757bb1`
- [ ] 写时间相关代码时必须全程使用 UTC 时间戳（Date.now()/.getTime()），展示时区交给显示层处理；禁止用 getTimezoneOffset() 手工加减毫秒来'修正'时间。（手工减去 getTimezoneOffset 造成的时区双偏移） `R-univ-g8a3bf6`
- [ ] 写 PR 时必须先 rebase/merge 最新 main 并解决冲突再请求合并；禁止把 diff 中删除他人近期新增的导出、参数、测试当作正常改动合入而不显式说明。（并行 PR 基于过期 base 合并，静默回滚了他人的改动） `R-univ-gbc51b3`
- [ ] 写 #[cfg] 平台/特性门控代码时，必须在 CI 中对所有相关 target 跑 cargo check（或等价编译检查）；禁止假设『本地编译通过 = 所有平台编译通过』。（跨平台条件编译模块遗漏 trait 导入：CI 平台盲区导致编译失败） `R-rust-g28114b`
- [ ] 写 #[cfg(target_os)] 平台专属代码时，必须在 CI 中对该 target 执行 cargo check（交叉检查），禁止只依赖当前平台的构建结果判断代码正确。（平台专属模块只在目标平台编译，CI 全绿不代表 Windows 代码能编译） `R-rust-g1741e2`
- [ ] 写 Rust 裸指针判空时必须用 `.is_null()`，禁止与 `ptr::null()`/`null_mut()` 做相等比较；为非当前平台的 `#[cfg(...)]` 分支写代码时，必须在 CI 中对该 target 运行 clippy/rustc（加 `-D warnings`），禁止只验证宿主平台。（Windows 专用代码绕过了主平台 linter：C 语言式指针判空与非 snake_case 命名泄漏到条件编译分支） `R-rust-ga9bebb`
- [ ] 写函数签名时若返回类型是含引用字段的自定义结构体，必须在类型后写 `<'_>` 显式省略生命周期；禁止凭旧写法裸用类型名。（借用结构体缺少显式生命周期省略导致警告） `R-rust-g2a96f9`
- [ ] 写 Rust 指针判空时必须使用 `.is_null()`，禁止与 `std::ptr::null_mut()` / `ptr::null()` 直接做 `==`/`!=` 比较。（裸指针判空应使用 .is_null() 而非与 null_mut() 直接比较） `R-rust-g903898`
- [ ] 写带生命周期参数的类型的签名时必须显式写出生命周期参数（如 Commands<'a> 而非 Commands），禁止在返回类型中裸用带 'a 的类型名。（泛型结构体作为返回类型时省略生命周期参数） `R-rust-g656c82`
- [ ] 写 macro_rules! 时必须把更具体的 arm 放前、含 $($x:expr),* 可变片段的 arm 放最后；禁止让可变参数 arm 出现在任何它可能抢占的具体 arm 之前。（声明式宏中多参数匹配 arm 排在可变参数 arm 之后导致永不匹配） `R-rust-g520a54`
- [ ] 写 Rust CI 时必须运行 `cargo clippy -- -D warnings` 作为门禁；禁止让 lint 警告静默通过或只在本地手动清理。（忽略 clippy 警告导致代码味道累积） `R-rust-g71cefe`
- [ ] 写封装外部系统命令的绑定代码时，必须逐字核对目标系统的官方文档/源码中的参数取值，并用快照测试断言最终生成的命令字符串；禁止仅凭类型名或参数名联想选择参数类型。（为外部协议建模时参数类型照抄表面语义而非实际传参格式，导致同类语义被错误复用） `R-rust-g92b66a`
- [ ] 写 Rust 代码时必须保证 `cargo clippy -- -D warnings` 通过；禁止在明知有 lint 警告的情况下提交代码或依赖'后续统一清理'。（Clippy 警告修复经验：CI 缺少 lint 门禁导致警告持续累积） `R-rust-g76cc37`
- [ ] 写全局实例注册表（Map/对象池）时必须用实例级唯一键（掺时间戳/自增 id/对象引用），禁止用路径、名称等业务可重复值做键。写 effect cleanup 时必须先判空并只回收自己持有的引用，禁止按共享键无条件删除；消费注册表的读取点必须对缺失返回降级而非抛错。（实例注册表用可碰撞的键（路径）做唯一 ID，卸载时误删他人实例） `R-univ-gf014db`
- [ ] 写 prompt 组装时必须为'指令/建议'与'事实/资料'使用不同的结构化字段，禁止把 instruction、plan、brief 之类的指导性文本作为 {source, excerpt} 资料项混入 references/contextPackage。（修订指令与既定事实混在同一通道，LLM 无法区分约束与建议） `R-univ-g3a41bd`
- [ ] 写命令/事务类接口时必须提供复合命令变体，使语义上原子的多步操作能一次提交、一次回滚、一次 undo；禁止让调用方用多条独立命令拼装原子动作。新增枚举变体时必须递归遍历所有 match/守卫/schema 补齐分支，禁止只改主 apply。（多步关联编辑缺复合原子操作：逐条提交导致半成品状态且无法一次撤销） `R-rust-g09c745`
- [ ] 写跨 FFI 边界（extern "C"、N-API、JNI 等）的函数时必须返回 Result 并把所有状态码/Option 转为错误传播，禁止使用 unwrap()/expect()/assert!/panic!——panic 穿越 FFI 边界是 UB 或直接崩溃进程。（FFI 回调里用 unwrap/assert_eq 处理 N-API 状态码导致 panic） `R-rust-g3b91fd`
- [ ] 重命名公共枚举/结构体字段时必须使用编译器驱动工具（IDE rename 或 cargo fix）并用 `cargo check --all-targets` 验证，禁止手工查找替换；修改平台特定代码（cfg(windows)/unsafe WinAPI）时必须在 CI 为对应 target 配置编译检查，否则禁止提交。（拼写错误的枚举变体在跨 crate/FFI 边界被大量复制，重命名修复时平台特定代码引入语法错误） `R-rust-g0c0f7e`
- [ ] 写 match 多分支时禁止保留单表达式形式遗留的闭合括号；每次改写括号结构后必须立即运行编译器检查，禁止依赖人工目检。（map_err match 分支尾部多出右括号导致编译错误） `R-rust-g9c8b1a`
- [ ] 写条件编译（#[cfg]/cfg_attr）共享代码时，unused 类 allow 必须用 #[cfg_attr(条件, allow(...))] 与生效平台绑定，禁止写无条件 #[allow]；修警告前先在所有目标平台上跑 cargo clippy --all-targets。（跨平台 cfg 代码的 unused 警告必须用 cfg_attr 条件化，否则任一平台编译失败） `R-rust-g203e29`
- [ ] 写 parse→normalize→serialize 管线时必须把解析器输出的类型/标志信息带入中间模型并在写回端分派，禁止在 normalize 函数里对所有字符串 URL 一刀切或用『文本等于 URL』启发式反推源语法。（文档转换管线丢弃语法细节，roundtrip 重写把有效输入改成损坏输出） `R-rust-ge7ef69`
- [ ] 写序列化/格式化逻辑时，输出决策必须只依赖逻辑文本内容，禁止依赖 parser 内部的分段方式；凡改变自身输入表示的转换，必须附带 '运行两次结果与一次相同' 的幂等性守卫测试。（Parser-to-writer piece boundary leaks into escaping decision, causing non-idempotent normalize） `R-rust-g9e5208`
- [ ] 写宏或辅助函数时，凡是修改共享状态（计数器、深度、锁、标志），必须用 RAII/drop-guard 或显式 finally 恢复，禁止依赖『后面的语句一定会执行』的假设；在可能 `?`/early-return 的调用前不要手工做 acquire/release 配对。（宏展开中在提前返回路径上泄漏资源守卫状态） `R-rust-g435d61`
- [ ] 写'保留原始文本/字节'的旁路表示时，必须在入口处对其做与主序列化路径相同的规范化；禁止让同一逻辑值存在多种输出字符串。引入或更换格式化库时，必须同步更新所有旁路透传路径。（同一数值的多条序列化路径必须产出同一规范字符串） `R-rust-gf7cd23`
- [ ] 修改任何含 #[cfg]/#[cfg(feature = ...)] 分叉的代码时，必须在每个 feature 组合下分别编译测试，禁止只验证默认配置就提交；为 cfg 差异新增逻辑时，优先把每个分支收敛为单一局部表达式而不是复制整段 match。（feature-gated 构造器只改了默认分支，任意精度 feature 分支漏改导致编译失败） `R-rust-g41398c`
- [ ] 写导出宏时必须用 $crate:: 限定展开代码中的所有标识符，禁止依赖调用方恰好引入了 prelude 或某个 use。（导出宏展开中裸调用 prelude 宏导致依赖使用方环境不完整） `R-rust-g25b74a`
- [ ] 写任何代码时禁止在行尾或空行中保留空格；生成文件后必须跑一次项目格式化工具（formatter/pre-commit）再提交。（Docstring/code trailing whitespace left behind by AI-generated code） `R-univ-g49ae06`
- [ ] 给已有函数新增参数时必须同步检查 README/文档中的调用示例；禁止对超过 3 个的同类型位置可选参数继续追加，改用参数结构体或 builder；文档代码示例必须放进编译验证（doctest / examples 目录引用）。（扩展 API 时文档和示例中的代码片段没有同步更新） `R-rust-g975434`
- [ ] 写 OpenAPI/代码生成消费方时，必须把缺失类型的 override 写进生成器的 patch/override 配置文件，禁止直接编辑 generated_* 文件或把 Value/String 当作最终接口类型提交。（OpenAPI 代码生成缺少类型映射时退化为 String/Value，需用 patch 配置补齐强类型） `R-rust-gd9c891`
- [ ] 写 Rust（或任何有官方格式化器的语言）提交代码前必须先跑格式化器的 check 模式（如 `cargo fmt --check`），禁止把格式化当作可选的手动步骤；跨仓库/跨会话改动必须确认目标仓库有 fmt/lint CI 门禁。（提交前未运行 rustfmt，格式违规被 CI/检查拦截后才补修） `R-rust-g077e98`
- [ ] 写跨边界（IPC/回调/序列化）传来的 ID 查表代码时，必须在边界处显式转换成与存储键一致的类型并对查不到的分支显式报错；禁止依赖隐式类型契约或让 dict.get/map.get 的 None/undefined 静默流向下游。（外部回调传入的 window_id 未做类型规范化就当 map 键，平台间 int/str 不一致导致二次窗口在 mac 上取不到父窗口） `R-univ-g2d1e46`
- [ ] 写调用返回 Result 的函数时必须传播或显式处理错误，禁止用 `let _ =`/`.ok()`/`unwrap_or_default()` 来消除警告；禁止把 `todo!()`/`unimplemented!()` 提交进可执行主路径。（用 `let _ =` 吞掉 Result 来让新代码编译通过，并以 todo!() 占位核心逻辑） `R-rust-g7ad20e`
- [ ] 写 fold/reduce/累积 max 时，乘性或加性修正因子必须先作用于当前元素得分再与累积值合并，禁止直接修 accumul于累积变量本身；任何 'acc *= ...' 或 'v = acc.max(...); v *= ...' 的写法都要怀疑衰减是否被复合叠加。（惩罚衰减因子应在取 max 前乘到每个候选得分上，而不是乘在全局 max 之后） `R-rust-g12d0bc`
- [ ] 写文本匹配/搜索逻辑时，必须对分词产生的 token 先做归一化（剥离标点、统一大小写）再匹配；禁止假设 split 的结果已是干净标识符。（搜索匹配前未剥离词条中的标点符号，导致括号/符号包裹的关键词无法命中） `R-rust-g3dcc6d`
- [ ] 写"选择某个变体/设备/后端"的逻辑时，必须按需求本身的正向属性匹配（如 discrete、primary、preferred），禁止对现有布尔字段取反来近似表达另一语义；取反只有在该字段本来就表达同一个二元语义时才允许。（选择默认 GPU/变体时用否定的间接条件而非正向属性匹配） `R-rust-g6f7a65`
- [ ] 写 panic/错误消息时必须用 unwrap_or_else(|_| panic!(...)) 或 expect 内联字面量，禁止 expect(&format!(...))；写'只有一个非空分支'的 Option 匹配时必须用 if let，禁止 match + 空 wildcard；写 impl 块时生命周期参数能用 '_ 就用 '_'，并在 CI 里跑 clippy -D warnings 而不是靠人工记得这些规则。（手写冗余惯用法长期堆积：可省的生命周期参数、急切求值的 expect(&format!)、空 wildcard 分支的 match） `R-rust-g0473ff`
- [ ] 写 FFI 调用或字节序转换时必须使用与目标类型宽度一致的转换（依赖类型推断或 `from`/`try_from`），禁止随手加 `as` cast 掩盖平台相关的宽度差异；单字符匹配/裁剪必须用 char literal，禁止用单字符串。（从 C FFI / 外部字节到 Rust 类型时不要用 `as` 强转替代正确宽度转换） `R-rust-g197b55`
- [ ] 写 `byte_string.into()` 转换目标涉及数组到切片（&[u8; N] -> &[u8]）时，必须显式写 `b"..."[..].into()` 或 `.as_slice()`，禁止裸依赖编译器推断补 unsize coercion。（b"str".into() 到 &[u8] 的类型推断随编译器版本变化，需写明切片 b"str"[..].into()） `R-rust-g8c287d`
- [ ] 写任何 release/dispose/unlock/teardown 方法时必须先检查资源或状态是否处于'已获取'，未获取时静默早退；禁止把状态标志做成只写不读的单向开关。（释放/注销类方法缺少幂等守卫，双重调用抛错） `R-univ-g8cc09a`
- [ ] 写序列化/格式化输出中的'简写或美化'捷径时，必须在输出前验证简写形式往返解析后仍编码相同数据，否则回退到完整形式；禁止仅凭存储的样式标记或历史状态就选择有损输出。（序列化捷径必须重新验证简写形式仍编码相同数据） `R-univ-gb35c3c`
- [ ] 写依赖版本敏感的 API 调用时必须显式写出精确类型（不依赖隐式转换/重载推断），禁止只在本地单一依赖版本上验证编译就宣布修复完成；声明支持的最低依赖版本必须有对应的 CI 编译检查。（qToBigEndian 跨 Qt 版本参数类型不匹配：只在自己能编译的环境验证） `R-cpp-gb43554`
- [ ] 写依赖编译器/框架提供的诊断上下文（file/line/函数名）的代码时，必须先判空并假设 release 构建可能全部为空；禁止在未验证各构建配置输出的情况下直接解引用或拼接这些字段。（依赖 Qt 调试版才填充的 QMessageLogContext，release 日志输出空上下文） `R-cpp-ge0a653`
- [ ] 写依赖库 API 调用时必须优先选用项目声明版本范围内存在的符号，禁止顺手使用'更新更好'的枚举/方法而不提升或声明显式版本要求；格式类参数优先用显式字面量而非版本敏感的常量。（依赖新版枚举常量导致旧版本库编译失败，应显式写格式字符串） `R-cpp-g96a1b0`
- [ ] 写 owning 裸指针成员时必须要么改用 std::unique_ptr，要么手写移动构造/赋值转移所有权；禁止对含 owning 裸指针的类使用 `= default` 的移动构造或让编译器隐式生成移动操作。（Raw pointer + `= default` move constructor causes double-free of Pimpl d-pointer） `R-cpp-gb4dbe0`
- [ ] 写 Rust 时凡是定义 pub fn new() -> Self 必须同时提供 Default（derive 或 impl），且本地必须跑与 CI 相同的 clippy -D warnings；禁止只靠 cargo check/publish 验证。（impl Default 手写委托遗漏导致 clippy -D warnings CI 失败） `R-rust-g6c2de5`
- [ ] 写清理 compiler warnings 的改动时，必须每删一个 import 或加一个 `_` 前缀后立即重新编译验证，禁止在批量 diff 里一次性删除多个 import 而不验证。（清理 unused import 时误删实际使用的 trait 导入） `R-rust-gb55e1d`
- [ ] 修编译错误时必须先判断每个错误暴露的设计问题，禁止用 #[allow(unused)]、placeholder 模块或临时 owned 变量来压制/绕过编译器；borrow checker 报错时应重新设计数据所有权，而不是造临时值喂给它。（为绕过借用检查创建临时 owned 默认值，掩盖未使用的真实错误） `R-rust-g787a05`
- [ ] 写跨平台分支代码时必须让各平台同名结构体的 derive 列表保持一致（宁可多派生 Eq/PartialEq/Hash），禁止只在开发平台验证编译；CI 必须对所有声明的目标平台执行 cargo check/build。（平台专属类型被用作 HashMap/HashSet 键时漏派生 Eq/Hash，仅非开发平台编译失败） `R-rust-g6e0105`
- [ ] 写日志、warning、错误信息时，凡插入路径、环境变量、配置值等可能为空或含特殊字符的值，必须用带定界符的格式化（Rust 用 {:?}，其他语言用 JSON.stringify 或显式引号），禁止裸 Display 插值。（诊断日志中路径用 Display 而非 Debug 打印，空路径输出成空字符串导致告警失去信息量） `R-rust-g870f42`
- [ ] 修改函数签名或公共接口时，必须用 grep 全仓库找出所有 #[cfg(...)] 平台分支中的调用点并逐一更新；禁止只依赖本机编译通过来确认改动完整。（平台特定代码未在 CI 编译，Windows-only 签名不匹配漏到主干） `R-rust-g11bf7d`
- [ ] 写缓存/memoize 时必须保留失败与空值区分，禁止用 .ok()/.unwrap_or_default() 把 Err 压成哨兵值写入有状态的存储；凡是『结果可能随时间变化』的计算，禁止把失败结果永久缓存。（用 .ok() 把错误压扁成 None 后写入缓存，把一次瞬时失败变成永久失败） `R-rust-g5c2028`
- [ ] 写 cfg/平台门控代码时必须保证 CI 里至少对该 target 跑一次 `cargo check`（哪怕没有 runner 也可用 cross 或 --target 工具链检查）；禁止假设『没编译过的文件是对的』——重命名/重构后必须全 target 重新检查，未编译分支里的标识符不会被 IDE/rust-analyzer 完整校验。（FreeBSD 平台分支长期未编译，let-chains 元组解构缺括号 + 变量改名后引用不同步） `R-rust-g0bf51a`
- [ ] 写 #[cfg(target_os)] 平台分支里的代码时，必须确保该分支在 CI 中按对应 target 真实编译（cargo check --target）；禁止凭记忆手写外部 crate 的深层模块路径，应从源码或文档复制。（平台专属模块拼写错误因本地不编译而漏到 Windows 构建） `R-rust-g4ef06b`
- [ ] 写方法签名时必须先判断函数体是否 move 非 Copy 字段，需要消费就写 self 而非 &self；禁止只在单一宿主平台验证含 cfg 分支的项目，CI 必须对所有支持的平台 target 跑编译检查。（平台特定模块里 &self 方法移动非 Copy 字段，只有对应平台编译时才暴露） `R-rust-g9f33b3`
- [ ] 修改 Dockerfile 的 ENTRYPOINT/CMD 时必须替换为可用的启动命令并实际 docker run 验证，禁止仅因报错就整段删除入口定义；写容器镜像时必须区分'构建成功'和'能启动'两个验证层级。（Dockerfile 修复时直接删除 ENTRYPOINT/CMD 导致镜像失去默认启动命令） `R-univ-g5618b8`
- [ ] 写 Protocol/接口签名时必须按生态惯例和调用方实际依赖来定最小契约，禁止把返回类型收窄到'我自己的实现恰好返回的值'；不需要返回值时用 Any 而不是 None（当惯例是返回有意义值时）。（Protocol 返回类型写得过严导致兼容的流对象被类型检查拒绝） `R-python-g079edd`
- [ ] 写'同一分数/状态派生多个输出'的代码时，所有分支阈值必须引用同一个常量或先算出的中间值，禁止在分支里重新硬编码数字或条件副本。凡是从同一事实来源派生的两条输出，必须有一条守卫测试断言它们互相一致。（评分分级与建议文案使用两份独立的阈值副本导致自相矛盾的输出） `R-univ-g6da9c8`
- [ ] 写调用外部 CLI 的命令时必须先核对目标平台该二进制真实支持的参数（man/--help/源码），禁止从其他工具的接口习惯类推或编造 flag；对可能被静默忽略的参数，加一次最小冒烟验证。（凭直觉给外部 CLI 编造不存在的参数（logread -p notice）） `R-univ-g4737a4`
- [ ] 在 Tauri（或任何自管 tokio runtime 的框架）里写异步任务启动时，必须使用框架的 async_runtime::spawn，禁止在 setup/同步初始化代码中裸调 tokio::spawn；除非能证明当前线程已在 tokio runtime 上下文内（如已在 async fn 或 #[tokio::main] 中）。（在无 ambient reactor 的上下文中裸调 tokio::spawn 导致启动即 panic） `R-rust-g8e69ee`
- [ ] 写 LLM 工具/参数描述时，必须声明输出内容的最终接收者（人类用户还是另一个模型）及对应的措辞约束；禁止只写动作不写受众。（LLM 工具参数描述未说明输出最终去向，导致生成的消息面向机器而非人类） `R-univ-g3bd995`
- [ ] 写 .gitignore 时必须逐条确认每个 pattern 不会匹配到需要版本控制的源文件（如 migrations、static 源资源、编译产物同名的源码目录）；禁止直接套用模板忽略整个通用目录名。（过宽的 .gitignore 忽略了迁移和静态资源等应入库文件） `R-univ-g11f261`
- [ ] 写整数减法（尤其是循环内、值来自上游分支）时必须用 saturating_sub/checked_sub，禁止假设左操作数一定不小于右操作数。写迭代器/解析器的过滤分支时必须有对应输出的守卫测试，禁止用 continue 无声丢弃输入。（裸减法在循环里下溢 panic，且异常分支吞掉输出） `R-rust-gab8bb4`
- [ ] 写递归下降/PEG 解析器的子规则时，必须只消费该规则语义必需的最少终止符（如一个换行），禁止贪婪吞掉连续空白或换行；块边界判定权必须留给外层块级解析器。凡实现这类解析器，必须补'多个相邻同类块'的回归测试，不能只测单个块。（递归下降/PEG 解析器中贪婪吞掉行结束符导致相邻块被合并） `R-rust-g8fa83d`
- [ ] 写『系统自动行为』时必须把它与『用户产生的内容』区分开，禁止在核心写路径内部硬编码面向用户展示的副作用（评论、通知、日志表条目）；泛型/策略参数应随该副作用一起删除，而不是保留空壳 trait。（系统自动产生的记录（如机器人评论）不应混入用户内容的写路径） `R-rust-g19056c`
- [ ] 写告警/报告/检测类逻辑时，必须把'检测到异常'和'值得行动'拆成两个独立谓词，并为天然例外（结构性角色、宽限期）显式建白名单；禁止把单一原始指标直接当作行动清单输出。（启发式报告把所有零入链对象当作需要行动的孤儿，造成警报疲劳） `R-univ-g069306`
- [ ] 写身份/引用匹配逻辑（链接解析、ID 查找、依赖映射）时必须先对两边做统一的归一化（至少 lowercase + trim）再比较；禁止用原始输入对存储键做精确字符串等值判断。（标识符匹配未做大小写归一化，导致误报（大小写敏感性应由匹配器统一处理，而非要求调用方精确拼写）） `R-univ-g0be1b1`
- [ ] 写基于时间戳的宽限/冷却/新鲜度逻辑时，必须使用创建时间等不可变字段，禁止使用每次写操作都会刷新的 modified/updated 字段；写去重/成员判断时，必须先把两边归一化为 canonical 标识（经过 resolver/规范化函数），禁止直接比较原始用户输入或别名形式的字符串。（宽限期/去重判定误用可变字段和原始字符串，而应使用不可变字段和规范化标识） `R-univ-g6864e0`
- [ ] 写排序 comparator 时，任何在语义上可能区分结果的质量维度必须排在字母序/插入序这类确定性兜底之前；禁止用仅保证确定性的键（slug/id/时间戳）作为唯一 tiebreak。设计打分结构时必须连同记录匹配位置/来源等上下文字段，禁止只存最终分数导致事后无法细化排序。（排序 tiebreak 只求确定性（slug 字母序）不求相关性，导致语义上更相关的结果被字母序淹没） `R-univ-g82bea0`
- [ ] 移除一个功能/概念时，必须先全库搜索其所有符号与关键词（含注释、docstring、配置键、import），一次 PR 内全部清掉；禁止只删核心调用点就宣布完成。（移除功能时只删核心代码，留下孤儿引用与过时注释） `R-univ-g83c793`
- [ ] 写 Rust FFI/unsafe 代码时，凡是要通过裸指针写入的内存，其绑定必须声明为 mut 并用 std::ptr::addr_of_mut! 取址；禁止对不可变绑定取 & 再 as *const T as *mut U 强转后写入。（对不可变变量取引用再转 *mut 写入是 UB） `R-rust-g1cf71e`
- [ ] 写 Rust trait impl 时必须使用 `Formatter<'_>` 这类匿名生命周期显式标注；禁止在 crate 根省略 `#![warn(rust_2018_idioms)]`/`#![warn(future_incompatible)]` 等 lint 组——新库开启这些组应作为脚手架默认动作。（Rust trait 签名省略生命周期 elision 写法与 2018 idioms 脱节） `R-rust-g68a5a6`
- [ ] 写 cfg(target_os = ...) 平台分支时必须先列出该后端支持的全部目标三元组并用 any() 合并，禁止只枚举你熟悉的那个平台；为某 cfg 谓词新增 mod 时，Cargo.toml 的 target 依赖必须使用完全相同的谓词表达式。（为 Apple 系新增平台 cfg 时漏掉 ios，只覆盖 macos） `R-rust-g36dd21`
- [ ] 写 C FFI 回调取参时必须用 &mut *(arg as *mut T) 的显式指针转换，禁止用 mem::transmute 把裸指针直转成引用；关心 Result 结果时用 .is_err()，禁止 if let Err(_) 吞掉错误值。（不要用 mem::transmute 把裸指针转成引用，改用 &mut *(ptr as *mut T)） `R-rust-g17a721`
- [ ] 写 FFI 绑定/unsafe 调用 C 函数时必须使用 c_char/c_int/c_ulong 等平台抽象类型并让 CI 覆盖交叉编译目标；禁止把 C 类型硬编码为 i8/u64 等固定宽类型。（C FFI 绑定硬编码平台相关的指针类型（*const i8 / c_char）导致跨架构编译失败） `R-rust-g50f870`
- [ ] 写 FFI/第三方绑定结构体初始化时，对不理解的保留字段必须用 zeroed()/Default 填充，禁止手写硬编码的字段值去匹配上游字段类型。（依赖 FFI 结构体字段的静态布局假设，上游 crate 改字段类型后编译断裂） `R-cpp-gdf5668`
- [ ] 写 FFI 调用需要 *mut/*const c_void 时，必须用 addr_of_mut!/addr_of!（或 as ptr::NonNull）显式取地址，禁止用 mem::transmute 转换引用。（FFI 中用 mem::transmute 把引用硬转成裸指针，应改用 addr_of_mut） `R-rust-g05d697`
- [ ] 写 FFI 代码访问 #[repr(packed)]（或 packed(n)）结构体字段时，必须用 std::ptr::addr_of! 取原始指针再读，禁止直接 `&field` 创建引用。遇到 packed 字段且长度固定时，禁止依赖 .len()，应显式写明字段实际字节数。（对 packed 字段取引用造成未对齐访问，必须用 addr_of! 取原始指针） `R-rust-g952142`
- [ ] 写 Rust 时验证编译必须跑 `--all-targets`（覆盖 bins、tests、benches），禁止只跑单一 target 或仅依赖编辑器内联诊断就声称构建通过；给 struct 新增字段时必须把'所有字面量初始化点编译失败'视为该变更的一部分同步修复。（编译失败被当作行为修复：本地只跑测试绿，二进制/集成目标从未进验证循环） `R-rust-g49b0ef`
- [ ] 修改 struct/enum 定义加字段时必须全仓库搜索所有字面量构造点并同步更新（或提供 Default + 更新调用点），改完必须跑全量编译/测试而不是只跑改动路径。写 if-else 表达式给 & 引用传值时禁止内联 format!() 等临时值，必须先 let 绑定。（结构体加字段后未同步全部构造点 + 把 format! 临时值直接内联进借用表达式） `R-rust-g45e913`
- [ ] 写 Rust doc 注释中的 intra-doc link 时必须使用 `crate::` 前缀指向本 crate 路径，禁止使用 2015 edition 风格的 `::模块` 路径；提交涉及 doc 注释的改动时必须验证 `cargo doc` 无 broken link 警告。（Rustdoc intra-doc links 使用 2015 路径形式 `::de` 在 2018 edition 下失效） `R-rust-g2315db`
- [ ] 写 macro_rules! 宏体时，每个 $x:expr 占位符在展开体中必须只出现一次；若需多次使用，必须先通过 match 或 let 将其绑定到局部变量。禁止在宏体中直接重复引用 $expr 占位符。（宏规则中重复求值 $c:expr 导致副作用执行多次） `R-rust-g7ce7df`
- [ ] 写 UUID 常量时必须用标准库生成（uuid5/uuid4 或等价物），禁止手工拼凑'看起来像 UUID'的字符串；任何 ID 常量入库前必须经过对应解析器验证。（手工编造的 UUID 不符合任何合法版本号） `R-univ-g43bef6`
- [ ] 写外部命令/资源的探测代码时，必须让它返回解析后的具体路径并缓存，spawn/调用处必须使用该返回值；禁止 availability 返回 boolean 而调用处重新按裸名解析。（可用性检查与实际调用分离：验证的是绝对路径，spawn 的却是裸命令名） `R-univ-g2d242f`
- [ ] 写任何解析/格式化/逐行比较文本的函数时，必须在函数入口显式归一化行尾（\r\n、\r → \n）后再处理，禁止假设输入是 LF。涉及文本 fixture 的仓库必须用 .gitattributes 锁定 eol，禁止依赖 checkout 默认行为。（文本处理器未归一化 CRLF，导致跨平台输出不一致） `R-univ-gd5badf`
- [ ] 写文档/README/对外宣传时，必须逐条核对每个声明对应的测试或代码证据，禁止把 stubbed 单测描述为端到端验证、禁止把“设计意图”写成“已实现行为”。改代码触及已文档化的行为时，必须同步修正文档。（文档/营销文案声称的验证强度超出实际（stubbed 单测被说成端到端验证）） `R-univ-g586f20`
- [ ] 写 FFI 相关代码时，必须把 C 侧类型（c_int、c_long、size_t 等）显式转换成 Rust 侧类型并检查取值范围，禁止直接当作 usize 或依赖类型推断。写 collect/迭代链时必须显式标注目标类型（let x: Vec<T> = ...），禁止让推断决定容器和元素类型。（FFI 返回的 C 类型直接喂给需要 usize 的 API，靠类型推断掩盖平台差异） `R-rust-g6daead`
- [ ] 写 `#[cfg(target_os)]` 平台专属代码时必须对该 target 执行 `cargo check --target ...` 验证后再提交；禁止凭记忆书写不常用模块的完整路径（应从 IDE/编译器补全确认），且 unsafe FFI 调用必须逐字段核对签名（如 `*mut` vs `*const`）。（跨平台 unsafe FFI 代码未经目标平台编译验证，留下路径/类型错误） `R-rust-g6c49db`
- [ ] 写 FFI 调用时必须先核对 extern 声明（及平台 API 文档）中每个参数的类型，尤其是 `Option<*const T>` / `Option<unsafe extern fn>` 形态；禁止凭直觉把裸指针或函数直接传入可空参数位。（FFI 调用裸指针实参未包 Some，导致 ABI 语义与编译器检查脱节） `R-rust-g750485`
- [ ] 写 #[cfg(target_os = ...)] 平台分发时必须把语义上同属一系的平台（如 android 与 linux、ios 与 macos）一起列入 any()，禁止只用单个 target_os 覆盖整个平台家族；新增 cfg 分支时必须为每个目标平台配置交叉编译检查。（Android 被当作 Linux 的同义词遗漏：cfg(target_os) 分支未覆盖 android） `R-rust-g2c448e`
- [ ] 写 split/slice/into-前缀这类'消耗 self 并返回新对象'的方法时，必须让新对象的字段由方法参数推导（或先快照原值再改 self），禁止在修改 self 之后读取 self 的字段赋给新对象。（split/slice 返回的新对象错误复制原对象字段，应使用拆分参数） `R-rust-gbcafb3`
- [ ] 写字符串→数字的归一化/转换时必须验证往返无损（String(Number(x)) === x）才转换，否则保留原值；禁止用"长得像数字"的正则作为转换依据。（数字化归一化破坏有损往返的字符串 ID） `R-univ-g13150a`
- [ ] 写解析不可信输入（网络字节、文件、用户数据）的 match 时，未知分支必须返回错误或显式降级，禁止用 unreachable!()/panic!/unimplemented!() 做兜底。仅在编译器可证明、且输入完全由内部构造保证的前提下才允许 unreachable!()。（解析外部字节流时禁止用 unreachable!() 作为 match 兜底） `R-rust-gee6b14`
- [ ] 写 FFI 回调时，lParam/用户指针只允许转成裸指针并收集最小的不透明句柄，禁止 transmute 成 &mut 引用或在回调内做超出'存指针'的工作；结构体信息查询必须移到回调外的安全代码中，并用类型化绑定 API（如 windows crate）替代手写 cast。（不要将 FFI 回调的整型上下文参数 transmute 成 &mut 引用后再跨 unsafe 边界使用） `R-rust-g45dc92`
- [ ] 写循环内聚合/计数变量时必须用 +=（或先收集再 reduce），禁止在循环体内对循环外声明的计数器用 = 赋值；对返回 result 的函数在循环里取值时，先问这个量是'每轮独立'还是'跨轮累计'。（循环内累加计数器被赋值覆盖（= 误写为 +=）） `R-univ-g192b4b`
- [ ] 写基于字符串枚举的多分支开关时，必须把枚举值到行为的映射集中为一张表或 Enum，禁止在多处重复写 in (...) 白名单；新增枚举值时必须全文搜索该值的既有判断点并逐一核对。（新增 variant 枚举值后未同步更新所有按 variant 分支的白名单） `R-univ-g4c80c7`
- [ ] 对『同一 ID 多条记录』做去重时必须先确认它们是重复副本还是互补分段：是分段就禁止整条覆盖，必须按字段合并（互补字段取并集、恒等字段取快照）。为合并结果新增任何统计字段时，必须新增覆盖多分段场景的 fixture 测试。（Dedup-keep-last 丢弃流式分段消息的内容块） `R-univ-g433cf8`
- [ ] 写多个函数读取同一外部数据结构时，必须让它们共用同一个解析/归一化 helper，禁止在不同函数里各自直读原始字段；若 helper 含回退逻辑，所有消费者都必须走该 helper。（同一外部数据的两个消费者绕过共享解析 helper 各自直读字段） `R-univ-gef7e6f`
- [ ] 写第三方 SDK/自托管分析服务的集成代码时，必须以当前部署版本的实际 API（脚本路径、全局方法名）为准，禁止凭训练记忆里的旧版 API 硬编码；防御性存在检查必须校验到具体方法（typeof === 'function'），禁止只检查对象存在。（Umami 埋点 API 与脚本路径跟随旧版本文档，未随服务端升级更新） `R-univ-g79ea26`
- [ ] 写 finally/deferred 代码要读的状态时，必须在同一函数入口处、任何可失败调用之前完成写入；禁止把状态初始化放在深层成功路径里并假设前面的步骤都已执行。（进程内存中的标志只在正常路径的深处写入，失败/重启路径的读者读到默认值） `R-univ-g4335f5`
- [ ] 写库的运行时代码 import 任何第三方包时，必须同时把它加入 package.json 的 dependencies；禁止放在 devDependencies 或依赖传递依赖兜底。（依赖库应声明为直接依赖而非放在 devDependencies 或缺失） `R-univ-gf13a60`
- [ ] 写对外部 CLI 工具的封装时，必须假设其行为随版本变化，对每个输入状态组合做显式处理，禁止把'匹配某条件'当作静默跳过的过滤依据；为状态转换分支补一个针对每种组合的守卫测试。（对文件'删除冲突'的处理绕过外部工具版本行为变化，需显式 checkout 而非静默跳过） `R-univ-ga0dd8b`
- [ ] 在宏展开或泛型/trait 边界写方法调用时，必须用 `Trait::method(receiver, ...)` 显式限定目标 trait，禁止依赖隐式方法解析（易被同名 inherent 方法遮蔽）。（在 trait impl 里用接收者调用方法名时未限定 trait，会被未来新增的 inherent 同名方法遮蔽） `R-rust-g21675d`
- [ ] 写'输入与输出是否共享内存'的判断时，必须逐元素解引用比较指针值，禁止对指针数组/容器整体做 ==/!= 来推断 in-place；涉及 raw pointer 缓冲的分支必须对混合/部分重叠布局写守卫测试。（in-place 判断比较指针数组容器而非逐通道指针值，导致部分 in-place 布局被误判） `R-cpp-g92ed12`
- [ ] 写 nightly feature gate / 实验性 API 名时必须查当前工具链的准确名称，禁止凭记忆或旧版本经验硬编码；启用 docs-only 特性的项目必须把文档构建纳入 CI。（nightly feature 名要跟上游工具链演进同步，不能用旧的/想当然的名字） `R-rust-g85edba`
- [ ] 在 Lua 中引用或转发对象方法时必须保持调用约定一致：需要 self 的方法禁止用 `=` 点号别名/裸赋值到别的表，必须用闭包 `function(...) return obj:method(...) end` 或直接冒号调用。（Lua 方法引用错用点号赋值，丢失 self 隐式参数） `R-univ-gf04f62`
- [ ] 给解析器加文本预处理/投影时，必须把它做成单一入口的包装类型并在仓库内所有该解析器的调用点统一使用，禁止只在出错的那条路径上加补丁；任何修改喂给解析器的文本的变换必须保持字节偏移不变并提供还原函数。（Setext 下划线与显示数学块中的独立 '=' 行产生语法冲突，需在所有解析调用点统一做投影预处理） `R-rust-gc90b5b`
- [ ] 写数据过滤/排序不变量时必须把阈值常量定义在领域层并导出，禁止在每个视图/消费方内重复定义魔法常量或各自实现同一过滤条件。当一个不变量有多个消费方时，新增消费方必须复用同一守卫，不得重写判断逻辑。（派生视图各自重复最小样本量阈值，导致同一数据在不同展示中结论不一致） `R-rust-g0ce31d`
- [ ] 写涉及 Option<T> 的相等匹配时，必须先判断内层值是否为 Some（或用 zip/unwrap 扁平化），禁止让两个 Option 直接用 == 做业务匹配，因为 None == None 会造成假命中。（直接 == 比较 Option 会把 None == None 当成命中） `R-rust-gee5127`
- [ ] 写 #[macro_export] 的 macro_rules! 时必须用 $crate:: 引用本 crate 的路径，禁止裸写 crate:: 或 self::；凡是要被外部使用的宏都需在下游 crate 做编译验证。（宏导出必须用 $crate 而非 crate 引用路径） `R-rust-gc696e0`
- [ ] 写异步/GUI 回调处理可恢复错误（网络、I/O、外部资源）时必须用 if let Err 或 match 记录日志并降级，禁止用 expect/unwrap 直接 panic；打错误日志时必须用 {:?}/Debug 格式保留错误链，禁止 {} 丢弃上下文。（异步 UI 回调中用 expect/unwrap 处理可恢复错误导致不必要 panic） `R-rust-g8ecf6d`
- [ ] 调用外部库/系统返回 Result 的 API 时禁止 unwrap/expect 传播为 panic，必须用 ? 上抛或在边界捕获后记录并降级；包装外部资源的门面方法不得吞掉错误类型信息。（外部资源状态切换失败时禁止 unwrap panic，应将错误上抛或记录） `R-rust-ga60467`
- [ ] 写 Rust 公开库的 pub enum / 可能扩展的 pub struct 时必须加 #[non_exhaustive]，文档和示例中的 match 必须带通配臂；禁止在库代码中发布'穷尽匹配当前全部变体'且无演化保护的公开枚举。（公开枚举缺 #[non_exhaustive]，匹配端在库加变体后编译失败或语义漂移） `R-rust-gf1b7ee`
- [ ] 写原始指针行式缓冲（rowbytes/stride）代码时，必须全程以字节为唯一单位，只在最终 slice 长度处除以 size_of::<T>()；禁止在指针偏移前把 stride 先除以元素大小。（负 rowbytes 指针重定基时把字节步长误算成元素步长） `R-cpp-g5a5449`
- [ ] 修复 unused-import 警告时必须先确认该符号是否真的未被使用；仍在使用的符号禁止从顶层 use 删除并改为内联全限定路径。消警告以最小语义改动为原则，禁止为压警告重写调用点代码。（把 use 声明改成内联路径仅为消除警告，牺牲可读性） `R-rust-g6ff727`
- [ ] 写'仅处理部分输入变体'的转换函数时，必须用 Option/Result 表达'不适用'，禁止返回空容器/默认值充当合法结果；不支持的分支禁止静默产出残缺记录。（转换函数对不支持分支返回空壳记录而非 None，导致下游拿到无意义数据） `R-rust-g1a4082`
- [ ] 写字符串截断时必须用 slice(0, N) 从索引 0 起，禁止用 slice(1, N) 这类把"第几个字符"误当起点的写法；截断逻辑必须封装为具名工具函数并在一处定义阈值，禁止内联手写索引。（字符串截断用了错误的起点索引 slice(1,30) 吞掉首字符） `R-univ-gc379a5`
- [ ] 做大版本依赖升级时，禁止只按编译错误机械改类型；必须先读 changelog 找出'解码/转义/校验等职责在库与调用方之间移动'的变化，并在原代码有 lossy/fallback 兜底的位置显式重建该语义。凡迁移涉及文本解码，必须新增一条非 UTF-8 / 非 ASCII 输入的守卫测试。（依赖大版本升级时忽略解码语义变化：字节→str 迁移会静默改变非 UTF-8 输入的行为） `R-rust-g8e23e2`
- [ ] 写 HTML 页面时必须在 <head> 包含 charset、viewport、description 三件套；禁止提交无 description 的页面，description 文案须经过拼写检查。（HTML 页面缺少 description/author 等 SEO 元数据且文案随手拼凑） `R-univ-g82e90e`
- [ ] 写独立 HTML 页面时必须在 head 中包含 meta description 和 author；禁止只写 charset/viewport/title 就提交页面。（HTML 页面遗漏 SEO/署名元数据） `R-univ-g8fa8b9`
- [ ] 写新的入口/页面文件时必须按仓库约定的模板生成，包含所有要求的 meta/manifest 字段；禁止只复制最小可运行模板就提交。（新页面/入口文件缺少必需的元数据标签） `R-univ-g76f985`
- [ ] 写多态/判别返回值时，必须由输入类型决定返回形状，禁止在某个值'为空/未变化'的分支上降级返回类型；凡调用方需要 `x.field` 判别的契约，所有路径都返回同形状对象。（条件性返回形状：对象在'无变化'分支被坍缩为裸值，导致调用方无法区分两种来源） `R-univ-g111175`
- [ ] 写任何'总计+分解'的报表时必须保证分解之和等于总计，无法归因的差额必须显式输出为 remainder 行或触发断言，禁止让两个数字各自独立计算后静默不一致。（汇总数字必须与其分解项核对一致，缺口要显式归因而非静默截断） `R-univ-g2e4568`
- [ ] 写『从业务字段派生唯一 ID/哈希键』的代码时，必须先明确回答『哪些字段组合才唯一区分一个实体』并把全部区分性字段纳入派生；禁止只挑显眼的少数字段拼哈希，并且必须为『其余字段不同、派生字段相同』的输入写碰撞守卫测试。（从部分状态派生唯一 ID（PID）时遗漏关键字段，导致不同实体碰撞） `R-rust-g9847a3`
- [ ] 写流式分片（streaming chunk / delta）处理时必须只对 len==0 做空判断，禁止对分片使用 TrimSpace 或把空白分片当作可丢弃内容；只有在对『聚合后的完整文本』做规范化时才允许 trim。（流式分片处理中对每个 chunk 做 TrimSpace/空判断，丢掉空白分片导致下游渲染粘连） `R-univ-gcfb497`
- [ ] 写 shell 生命周期/清理脚本时，凡是 `kill -负数pgid` 按进程组广播，必须先取出 `$$` 的 pgid 并在不等于目标 pgid 时才执行，否则禁止使用组 kill；补一条单进程 kill 作为回退。（按进程组 kill 前未排除自身进程组，dev-down 可能杀掉调用者） `R-univ-g1100e2`
- [ ] 写『从字符串 ID 解析类型/枚举』的逻辑时，必须把所有已知的命名变体收敛到一个显式映射表并放在单一函数里，且解析失败禁止静默返回默认值（要 log 或抛错）；禁止在每个调用点用裸 if/prefix 字符串硬编码分散判断。（用字符串前缀猜测实体类型：多 ID 命名格式并存时 infer 逻辑静默漏判） `R-univ-gf59c3b`
- [ ] 在编写或重命名 feature-gated 代码时，必须验证重命名后的代码可以在所有特性组合下编译（例如 `--all-features`）；禁止仅因默认构建通过了就认为重命名已完成。（重命名 API 后，feature-gated 代码路径中的旧调用点未被编译器发现） `R-rust-gea7fef`
- [ ] 写 #[cfg] 条件分支时必须保证每条分支的依赖（trait 导入、宏、依赖项）在该分支的 feature 组合下全部满足；禁止只在开发默认的 feature 配置下验证编译。（nightly-only API 在 stable 构建下缺 polyfill 导入导致编译失败） `R-rust-g62b639`
- [ ] 写 Rust 全局可变静态时必须用 UnsafeCell/Mutex 等内部可变性容器并经 get()/lock() 访问，禁止对 `static mut` 直接取引用（含字段引用），因为它随时会被编译器升级为硬错误。（Rust nightly 编译组合下的 static mut UnsafeCell 访问：直接取字段引用在 const 静态与引用检查收紧后失效） `R-rust-g352921`
- [ ] 写 build.rs / 链接参数时必须只使用跨链接器（ld/gold/lld/mold）通用的 flag；禁止把单一链接器的扩展 flag 无条件地硬编码进示例或模板而不注明适用工具链。（链接器/工具链特定参数硬编码进示例或构建脚本，未注明适用范围） `R-rust-g590ef5`
- [ ] 写按平台/架构 cfg 隔离的代码时，必须在提交前对所有受影响目标跑 cargo check --target <target> 验证；禁止只凭默认目标的编译通过就认为代码正确。（平台条件编译代码缺少对非目标架构的编译验证） `R-rust-g71421b`
- [ ] 写 Rust match 表达式（尤其是事件分发/回调返回值）时，必须让每个臂的尾表达式承载同一语义类型的返回值；禁止在返回值的 match 臂里残留 `Some(())`、`Ok(())` 之类仅表示『执行完毕』的占位尾表达式。（match 臂内残留的 `Some(())` 尾表达式吞掉了原函数返回值语义） `R-rust-g344d4a`
- [ ] 写'同一实体的对外标识/URL 生成逻辑'时必须收敛到一个命名函数并在所有消费点复用，对根/默认实例显式特判；禁止在多处独立用字符串模板拼接对外 URL 或路径。（首页 canonical/sitemap URL 写成 index.html，与实际链接的 / 形成重复页面） `R-univ-gbd1779`
- [ ] 写 README/文档时必须让图片、徽章、链接裸写不包任何代码围栏；禁止用 ```markdown 围栏包裹期望被渲染的内容。（README 里把图片引用包进 markdown 代码块导致渲染失效） `R-univ-g892204`
- [ ] 写文档/站点配置时必须把版本号、分支名等会随发布变化的引用收敛为单一命名常量，并在版本升级时全局搜索旧版本号；禁止在多处硬编码版本字符串后只改其中一处。（文档站版本分支引用未随大版本升级同步更新） `R-univ-geac47e`
- [ ] 写正则解析数值文本时必须先查该格式的规范（是否允许小数/指数/空白分隔），禁止用只覆盖当前测试样例的过窄模式，且禁止用 parseInt/截断函数解析可能含小数的字段。（解析数值文本时用过窄的正则 + parseInt 截断小数与科学计数法） `R-univ-g76c6e4`
- [ ] 写接受可选字段的入口 API 时，必须在每个依赖该字段的分支入口处显式校验并抛出带领域前缀的错误，禁止让 undefined 流入通用工具函数靠下游崩溃来暴露问题。（未校验前置条件就把可选字段传给下游解析器） `R-univ-g6d1306`
- [ ] 写指向外部文档（MDN 等）的 @see/注释链接时必须使用该文档体系的官方 API 名，禁止照抄代码里的本地类型/接口名拼 URL；写完必须验证链接可访问（如 curl 返回 200）。（文档链接用内部接口名拼 MDN URL，指向 404） `R-univ-ge7d6e2`
- [ ] 写基于文件 stat 的变更检测/乐观锁时，必须先枚举自己代码会触发的元数据变更（rename、chmod、touch），禁止把会被自身流程改变的字段（如 ctime）纳入身份令牌；状态记录必须能容忍流程在任意步骤中断后重试恢复。（用 ctime 做 inode 身份令牌会被 rename 自己破坏，需选 rename 后仍稳定的字段） `R-univ-g8fedf0`
- [ ] 写自定义文本格式解析器时，必须先列出目标格式规范中所有'内容不应被解析'的上下文（代码块、引用块、HTML 块等）并逐一处理或改用标准解析器，禁止只排除已知的 fence；写需要同步到多份拷贝的脚本时，必须建立单一源 + 生成机制或在 CI 校验副本一致性，禁止人工多处复制粘贴修改。（Markdown 解析器忽略引用块上下文：结构化解析必须覆盖全部引用语义（blockquote）） `R-univ-g069513`
- [ ] 写文档或注释中的可执行命令时，必须对字面意义的 `*`、`?`、`$` 等 shell 元字符加引号；禁止在示例代码中裸写会被 glob/变量展开的元字符。（文档/示例中未引用的 shell 通配符 * 会被本地 shell 展开） `R-univ-g6a29ca`
- [ ] 写 rustdoc 链接时必须使用 item path（`crate::path::to::Item`）或 intra-doc link（`[`SerFlavor`]`），禁止手写 `*.html` 链接目标。（Rust 文档内链使用了过时的 rustdoc HTML 链接语法，导致悬空链接） `R-rust-g27b760`
- [ ] 写 CI 时必须把 linter 以 -D warnings 方式纳入必过检查，禁止只跑编译/测试而让 lint 可选或缺席。（工具链升级后未运行新版本 lint 导致代码长期累积过时写法） `R-rust-g12b802`
- [ ] 为含借用字段（&str/&[u8]/&T）的类型写 serde Deserialize 时，必须拆分 'de 与 'a 两个生命周期并按 serde 指南写 'de: 'a 约束；禁止把结构体的借用生命周期直接复用为 Deserialize<'de> 的生命周期参数。（serde Deserialize impl 混用单一生命周期：借用类型应拆分 'de 与 'a 并加 'de: 'a 约束） `R-rust-g045ea2`
- [ ] 提交 Rust 代码前必须运行 `cargo fmt`；禁止手工维护 use 语句顺序等任何可被格式化工具机械判定的内容。（提交前未运行 cargo fmt 导致格式检查在 CI 失败） `R-rust-g98d841`
- [ ] 写批量文本替换时必须先确认每个匹配点的语义角色，禁止对裸年份等常见 token 做无模式约束的全局替换；历史/事实性日期永远不随当前年份更新。（全局年份批量替换污染历史事实日期） `R-univ-gb3b944`
- [ ] 写重命名改动时必须先全局搜索旧标识符的所有引用并一次改完，提交前跑全量编译检查；禁止只改定义处就提交、把修引用留给后续 commit。（crate 重命名后遗留旧名引用导致构建失败） `R-rust-g598e63`
- [ ] 写依赖 major 升级（0.x 的 minor bump 也算 major）时必须同一提交内迁移所有编译失败的调用点，禁止只改清单版本号就宣布完成；任何被允许跳过 CI 的自动化 PR，合并前必须有人或脚本实际跑过一次构建。（自动依赖机器人合并 major 版本升级后未适配调用方代码，main 分支编译失败） `R-rust-g38e5bb`
- [ ] 写依赖升级相关改动时，必须把 'Cargo.toml/lockfile 的 minor bump' 视为可能含 breaking API 变更（尤其 0.x crate），禁止合并任何未经完整 `cargo build` + `cargo test` 验证的 bump PR。（自动合并的依赖组升级未跟随 API 变化，main 不再编译） `R-rust-gaaad96`
- [ ] 写依赖环境/宿主能力探测的代码时，禁止复用任何曾是 bug 根因的探测函数，判定必须来自可验证的来源（版本号、握手应答）而非共享流中出现的内容；当辅助函数返回 None/Option 表示"无安全形式"时，禁止 unwrap_or_else 回退到本次正在修复的坏编码——回退目标必须被证明与 bug 无关。（Bug 修复复用了正是根因的环境探测函数，并用 unwrap_or_else 回退到已知会被误读的编码） `R-rust-g1a168b`
- [ ] 写'临时编码/掩码保护文本再逐 pass 正则替换'的 pipeline 时，必须把解码/还原步骤放在最后一个 pass，且每新增一个转换 pass 都要检查它是否位于保护区间内；禁止把还原调用插在任意中间位置。（字符串掩码/编码的还原时机过早：解码后字符串内容重新暴露给后续转换 pass） `R-univ-g874f26`
- [ ] 在闭包/回调里写变量比较前，必须确认该变量在本作用域已被赋值且字面量格式与 API 返回值约定（是否含点、大小写）一致，禁止引用外层同名但未初始化的变量。写 if/else 分支时必须逐分支核对副作用清单（通知、列表、计数、日志）是否对称完整，禁止只在单个分支里补通知类调用。（文件遍历回调中扩展名比较未先提取/归一化，且遗漏成功分支的副作用） `R-univ-g38c588`
- [ ] 写 README/setup.py/包元数据里的 URL 时必须优先用项目稳定域名或仓库内文档路径，禁止硬编码博客文章、release note 等易变深层链接。（文档与元数据中的 URL 失效后指向替代页而非官方稳定入口） `R-univ-g04802e`
- [ ] 写错误映射代码时必须为 guard/校验器返回的每个失败变体建立独立的错误类型或错误码，禁止用 `let Ok(...) else` 或单分支 catch-all 把多个失败原因折叠成一个通用错误；序列化路径的错误消息必须与校验路径保持同一套语义分类。（把递归深度超限误报为循环引用：单一错误类型掩盖了两种不同故障） `R-python-g462715`
- [ ] 写文档、安装脚本、包元数据时必须把项目 URL/slug 视为可失效的硬编码资产；禁止在新地址启用后让旧域名、旧 slug 残留在任何文件中，改名时必须跑全仓库搜索而非手工改几处。（项目改名/域名退役后文档与配置里的硬编码 URL、slug 未同步更新） `R-univ-g43c3fe`
- [ ] 写 JSON Schema / OpenAPI 的 type 字段时必须使用规范枚举（boolean、integer、number、string、array、object、null），禁止照抄宿主语言的类型名（bool、int、float、str、list、dict）。校验 schema 元数据本身是否合法，别只测默认值能否跑通。（JSON/OpenAPI schema 中布尔类型写成 'bool'（沿用语言类型名而非 JSON Schema 规范名）） `R-univ-g278419`
- [ ] 写镜像/成对代码（L3/R3、left/right、send/receive 等）时，复制后必须对整个块做一致的标识符替换，禁止只改可执行代码而保留旧实体的注释和 docstring。（复制粘贴代码后文档字符串/注释未更新，R3 的说明留在了 L3 的方法上） `R-univ-g8b8ba5`
- [ ] 写分支保护/合并流程时必须把 'required conversation resolution' 与至少一名 reviewer 的批准设为硬性门槛；禁止在 review 评论未全部 resolved 时启用 auto-merge 或允许作者自行合并。（PR 未处理完 review 意见即被合并，事后只能整体回滚） `R-univ-gbbc927`
- [ ] 写含分支名的 README/徽章/配置时必须先用 `git branch --show-current` 或仓库设置确认真实默认分支，禁止照抄模板默认值或凭记忆假设 main/master。（徽章/文档链接硬编码默认分支名，与仓库实际分支不一致） `R-univ-g35a278`
- [ ] 写第三方平台/CI 的 YAML 或 manifest 配置时，必须逐字段对照官方 schema（或跑官方 schema 校验），禁止凭语义直觉自造字段名。（.readthedocs.yml install extras 字段名写错，应为 extra_requirements） `R-univ-g0054d5`
- [ ] 解析外部系统（CLI/协议/日志/文件格式）输出时，必须用 parts[:n] 或 maxsplit 容忍多余字段，禁止对 split 结果做恰好 N 个字段的拆包赋值。（解析外部协议输出时禁止假定字段数固定，多字段会导致拆包赋值崩溃） `R-univ-g5fd69b`
- [ ] 写 guard clause（if x is None / if not x）时必须在其中 return 或 raise，或把剩余逻辑放进 else；禁止只做副作用赋值后继续执行依赖该参数非空的代码。（get_subdict 中 key=None 分支未提前返回，None 路径落入正则匹配导致崩溃/错误结果） `R-univ-g0e55ca`
- [ ] 写新增/重命名文件时必须与同目录命名约定（大小写风格、分隔符）保持一致，禁止仅凭本地（大小写不敏感）构建通过就认为路径正确；做纯大小写改名时必须显式处理 git 的 case-insensitivity，并核对所有清单/引用中的字面路径。（文件名大小写不一致导致跨平台/大小写敏感文件系统构建失败） `R-cpp-g6bfc79`
- [ ] 写 C/C++ 指针判断时必须用 `!= NULL` 或与同类型指针比较，禁止写 `ptr >= 0` 这类指针-整数混比；宏生成的常量必须显式转换到字段的目标类型。代码必须至少在两个编译器（如 MSVC + GCC/MinGW）下编译验证。（指针与整数 0 比较在 64 位/严格编译器下是未定义比较，必须与指针自身基类型比较） `R-cpp-gabaea1`
- [ ] 写编译器/平台兼容层时，禁止用 #define 把一个关键字映射成语义不同的另一个构造（如 __try→try、__except→catch(...)）；宏重定义语言关键字前必须验证语义等价，否则显式分叉并注明保护缺失。（用 #define 把 SEH 的 __try/__except 映射成 C++ try/catch，防护静默失效） `R-cpp-geb9db5`
- [ ] 写 Win32 API 调用时必须用与函数签名完全一致的类型接收返回值（GetFullPathName/GetLongPathName 等返回 DWORD 表示'所需字符数'，禁止用 BOOL 接收）；调用带缓冲区参数的 API 时必须假设缓冲区可能不够，必须检查返回值是否 ≥ 缓冲区大小并做二次调用，禁止假设 MAX_PATH 足够。（将 Win32 API 的 DWORD 返回值存入 BOOL 变量并用固定 MAX_PATH 缓冲区调用，导致缓冲区过小被误判为成功） `R-cpp-g1d1f50`
- [ ] 调用 Win32/POSIX 缓冲区填充类 API 时必须把返回值保持为原始整型并与缓冲区容量比较，禁止收窄到 BOOL 或只用'非零即成功'判断；当返回值可能表示'所需缓冲区大小'时必须实现分配重试（two-call pattern）。（Win32 固定 MAX_PATH 缓冲区 + DWORD 返回值收窄成 BOOL：缓冲区不够时静默返回空/未初始化结果） `R-cpp-g95c3ab`
- [ ] 写耗时/延迟测量时必须让计时区间覆盖真正产生耗时的阻塞点（在进入 read/请求/await 之前取起点），禁止把起点放在阻塞调用之后或在区间内夹入无关操作；避免用同名变量 shadowing 计时起点，防止区间语义被掩盖。（计时器测量区间错位：耗时统计把阻塞等待排除在外，ping 显示为 0） `R-rust-g7d264c`
- [ ] 把 exactMatch/fullmatch/anchor 类 API 迁移到部分匹配 API（match/search/test）时，必须显式加锚定（anchoredPattern、^...$ 或 fullmatch），禁止只换类名和方法名。迁移任何被废弃 API 前，先对照文档确认旧方法携带的隐式语义（匹配范围、默认 flag、null 行为），并逐项显式保留。（迁移废弃 API 时逐字搬运语义：QRegExp::exactMatch 与 QRegularExpression::match 的锚定差异） `R-cpp-gbe8655`
- [ ] 写错误处理时必须走显式的受控路径（返回错误、抛异常或 std::abort），禁止用空指针解引用、assert(false) 之外的 UB 或随机崩溃来充当控制流；检查失败的"修复"如果只是换语法而语义未变，必须标记为未修复。（用空指针解引用作为刻意的程序中断手段） `R-cpp-g612c41`
- [ ] 写日志打印 anyhow/eyre 错误时必须用 {:#}（或自定义单行 Display），禁止对带 context 的 Error 用 {:?}，否则多行输出会撕裂日志采集。（用 {:?} 打印 anyhow::Error 导致日志多行嵌套、难读难解析） `R-rust-g01e66d`
- [ ] 写版本迁移/升级文档时，必须 grep 全文搜索旧版本号（如 v3、旧 API 名），确认链接文本、锚点和正文都指向新版本；禁止只改主体段落而保留旧版本交叉引用。（迁移文档中版本链接与锚点文案未随版本升级同步） `R-univ-g97dc9f`
- [ ] 写任何新编译期宏或构建配置时，必须先找出仓库中全部构建描述文件（podspec、CMakeLists.txt、Package.swift、build.gradle 等）并逐一同步，禁止只改自己正在使用的那个构建入口；C 与 C++ settings 需分别声明。若某构建系统未被 CI 覆盖，必须显式补一条守卫测试或标注风险。（多构建系统项目中新增编译期配置只覆盖部分包管理器，SPM manifest 被遗漏） `R-cpp-g8dd637`
- [ ] 写递归展开/遍历树节点（token、AST、组件树）的代码时，必须先用节点 type 判断哪些类型的 children 是「待展开内容」，禁止把「存在 children」直接当作展开条件；对结构型节点（如带 alt/caption 属性数据的节点）禁止下钻，否则会丢失父节点语义。（Token 展开函数对任意 children 递归展开，抹掉了承载语义的父节点） `R-univ-gb9e97c`
- [ ] 写文档/注释引用外部站点时必须优先使用稳定入口页或项目自有域名；禁止在无 CI 外链校验的仓库里硬编码第三方深层路由和锚点。（文档中硬编码的外部 URL 因上游站点改版而失效） `R-univ-g1e4366`
- [ ] 写生成固定画布/页面/图片输出的模板时，必须显式设置画布尺寸并核对它能容纳最大合法输入；禁止依赖环境或库的隐式默认几何去承载用户可控的任意长度内容。（LaTeX 嵌入渲染用固定默认纸张高度，长文档内容溢出页面产生错位输出） `R-univ-gaae77b`
- [ ] 写浮点色彩/数值转换时必须先处理 NaN（is_finite 检查或 NaN→0 饱和函数）再用 f64 计算，禁止直接用 f32 clamp 当饱和；写前缀剥离时必须用 strip_prefix 一次性删除，禁止用 trim_start_matches 等重复删除函数处理 '#'、'/' 这类分隔前缀。（颜色转换使用近似矩阵/忽略 NaN 与 gamut 处理） `R-rust-g262440`
- [ ] 写基于函数指针/callback 分发逻辑时，必须用数据表中的显式标志（flags/枚举/字段）区分变体，禁止用函数指针相等性判断语义身份；开启 ICF/-ffunction-sections 等链接优化的构建必须把此类比较视为未定义。（用函数指针身份判断命令变体，被链接器 ICF 折叠破坏） `R-cpp-geb21a5`
- [ ] 写模板字符串包裹插值时必须成对书写引号并让插值处于完整引号内；禁止让格式化分隔符（引号/括号）跨越插值表达式单独维护。（模板字符串拼接错误消息时遗漏收尾引号） `R-univ-gdb015e`
- [ ] 写错误信息断言时必须对完整消息做全等匹配（或至少断言到最末一个字符），禁止只 toContain 前缀。写带引号包裹值的模板字符串时，值插值后必须立刻补闭合引号，多处同类消息必须抽成共享格式化函数而不是各自手拼。（错误信息模板中引号未闭合，且测试只断言消息前缀导致漏检） `R-univ-g7da8d8`
- [ ] 写会被构建管道后处理的模板片段（内联 SVG/MathML/pre 格式化内容）时，必须使用管道明确提供的保护/跳过机制包裹输出；禁止假设 helper 的返回值会原样到达最终产物。（HTML 清理器改写模板注入的 SVG 路径数据，需用注释标记包裹保护） `R-univ-g817641`
- [ ] 写正则过滤/匹配时，必须先为每条规则明确其输入形态（全路径/无扩展名路径/文件名/stem）并显式构造该形态，禁止把同一个原始字符串复用给语义各异的规则；凡是用 $ 或 ^ 锚定的正则，必须有一个匹配目标恰好落在锚点边界上的测试用例。（过滤器把带扩展名的完整路径喂给针对无扩展名路径的 regex，导致 x$ 类锚定匹配失败） `R-rust-g87e2f4`
- [ ] 写条件分支共享的辅助函数/闭包时，必须先确认每个调用点对它的语义完全一致；只要一个调用点的含义会随模式变化，就禁止复用，必须拆成按用途命名的独立函数。（一个闭包承担两种语义（排序键 vs 起始序号），修一处必然错另一处） `R-rust-g556c93`
- [ ] 写辅助解析/提取函数时必须接受数据作为参数（纯函数），禁止把它绑成读取某份固定状态字段的方法；当实体存在 original 与 current 两份名称/状态时，rename 之后所有派生计算必须显式切换到 current 值。（数据提取方法读取过期状态而非重命名后的新值） `R-rust-g1beaf4`
- [ ] 给字段引入模式化/派生访问器时，必须全局搜索并替换所有直读该字段的点（排序键、比较函数、断言等），禁止让旁路逻辑继续读原始字段；若语义关键，直接把字段设为私有。（排序键绕过模式相关的序列访问器，导致 full 模式序列重置失效） `R-rust-g1dc5a8`
- [ ] 写 bug 修复 PR 时必须在描述中给出 before/after 行为对比并关联 issue，禁止只写口号式标题或留空模板字段；涉及 SEO/可访问性/渲染语义的改动必须附带行为断言测试。（SEO H1 标签修复缺少行为验证与可审阅的变更说明） `R-univ-g27c1a3`
- [ ] 写目录遍历/树遍历时，必须把过滤器当作剪枝条件：一旦节点被排除，立即终止对其子树的递归；禁止只跳过节点本身却继续遍历其子节点。（递归遍历目录时对被过滤的目录继续下钻，导致隐藏目录内容泄漏进结果） `R-rust-gfa789d`
- [ ] 对 Path/PathBuf 判断文件名特征时必须先用 file_name() 提取再匹配，禁止把 Path::starts_with 当字符串前缀判断用；写路径过滤逻辑时必须想清楚 API 是组件级还是字节级语义。（Path::starts_with 逐组件比较，不能用来判断文件名是否以点开头） `R-rust-g24e0ec`
- [ ] 写解析类函数（拆分、正则、格式化）的测试时必须枚举语法边界值（空前缀、前导符号、转义、空段）并与每个布尔开关做笛卡尔积；禁止只按'看起来典型'的输入复制粘贴用例。（文件名解析测试遗漏隐藏文件（dotfile）边界用例） `R-rust-gda89ac`
- [ ] 写手动 Clone impl 时必须逐字段检查类型是否为 Copy：Copy 字段直接赋值，禁止对 Copy 类型调用 .clone()。（Manual Clone impls must not call .clone() on Copy fields） `R-rust-gc48533`
- [ ] 写 use 导入时必须无条件导入 std/core 的通用 trait（如 Future、Send、Sync），禁止把仅因习惯从第三方 crate 导入的标准库类型放进 feature gate；修改 cfg-gated 导入后必须用 --no-default-features 与各 feature 组合各编译一次再提交。（Feature-gated import leaves code path without trait import when feature disabled） `R-rust-g2b84c1`
- [ ] 在 tokio::select! 中写 channel 接收分支时，必须先绑定整个 Result 再用 if let 匹配，禁止直接用 `Ok(..) = rx` 模式解构——任何 mpsc/oneshot 接收端都可能因发送端 drop 而返回 Err，这会触发 select 的运行时 panic。（tokio::select! 中 Err 分支忽略 channel 关闭导致 unwrap/panic） `R-rust-g9e0f4f`
- [ ] 写 map/zip 时必须优先传函数或构造器引用（如 map(Ok)），禁止包一层只转发参数的闭包；禁止冗余 .into_iter()；match 臂不再需要提前退出时禁止用 return，写 ()。（闭包包装单参函数应改用函数引用，避免冗余闭包与多余迭代器适配） `R-rust-g0b9b7d`
- [ ] 写 std 类型（Instant/SystemTime 等）的平台替身时，必须实现与原类型相同的完整 trait 集（Eq/Ord/Hash/Add/Sub 等）并用整数存储，禁止只实现当前编译路径恰好需要的最小接口或用 f64 表示时间。（WASM 平台自造 Instant 类型时用 f64 毫秒且缺少算术运算符实现） `R-rust-g784964`
- [ ] 写 parse_nested_meta/syn 属性解析时，跳过不认识的属性必须显式消费其值（手动扫描到当前层级的逗号），禁止直接返回 Ok(()) 而留下未消费的 `= value` token。（proc macro 解析未知 nested meta 属性时未消费其值，导致含 = 的属性解析错乱） `R-rust-gcd533a`
- [ ] 写调用未文档化/版本敏感系统 API 的代码时，必须用具名常量替代魔数，并对所有'失败但带回数据'的返回做显式校验和容量上界检查，禁止用'实测总是这样'的隐式行为当契约、禁止用大魔数（如 65536）静默兜底。（跨平台 cmdline 依赖未文档化 NT API 且用魔数 60 和'失败才返回 size'的隐式约定） `R-rust-g0b22c9`
- [ ] 写二进制格式（ELF/Mach-O/PE）字段换算公式时必须以格式规范的不变式为准，禁止把『常见产物恰好对齐』当作隐含前提；凡假设了对齐或布局，必须显式归一化（% align / align_down）或加断言守卫。（ELF vaddr→file offset 换算必须按 p_align 页对齐，不能假设 p_vaddr 已对齐） `R-cpp-g57acf5`
- [ ] 写涉及外部输入的整数减法/索引时必须先校验被减数不小于减数（或使用 checked_sub/saturating_sub），禁止假设文件/网络数据的布局不变式无条件成立。（地址减法前未校验被减数不小于减数，导致 u64 下溢 panic） `R-cpp-g7d5651`
- [ ] 写 build.rs 链接配置时必须先确认 rustc/标准库是否已隐式注入同名库（如 musl 目标的 libunwind），禁止盲目 rustc-link-lib 与内置 rlib 同名的静态库；若必须自带副本，用带 crate 名的重命名隔离符号来源。（静态链接同名库引发符号冲突，靠复制重命名绕过） `R-rust-g4d2c87`
- [ ] 写解析器处理 `xxx (载荷) 其余字段` 这类带定界符格式时，必须假定载荷本身可能包含定界符，用贪婪匹配（找最后一个闭合符）或配对计数定位边界；禁止用'找第一个定界符'或非贪婪 `(.*?)` 来切分自由文本字段。凡解析外部格式（/proc、日志、配置文件），必须为载荷包含定界符/特殊字符/非法 UTF-8 补测试用例。（解析带括号包裹的自由文本字段时用第一个定界符而非最后一个） `R-rust-g2e5fd9`
- [ ] 写清理/析构代码时必须用 if let Err 记录错误日志，禁止裸调用丢弃 Result；写对系统调用结果的封装时必须同时校验 Err 和语义上的空/无效成功值（如空字符串、空路径）。（忽略系统调用/清理路径的返回值与空结果，错误被静默吞掉） `R-rust-g45b923`
- [ ] 重构移动或删除 API 时，必须同步更新所有文档、示例和 README 中的调用点，并把文档代码纳入可编译/可测试的 doctest 或守卫；禁止只改实现和测试就认为完成。（文档示例 API 与实际 API 不一致：symbolicate 从 unwinder 移到 symbolicator 后示例未更新） `R-rust-gb05999`
- [ ] 写 trait 对象参数/返回值时必须显式加 dyn（&mut dyn FnMut、&dyn Error），禁止写裸 &Trait 或 &mut Trait；引入 FFI 声明时必须处理 improper_ctypes 类警告，禁止让警告静默留在构建输出里。（裸 trait 对象语法（&mut FnMut / &Error）与 FFI improper_ctypes 未显式处理） `R-rust-g379f7f`
- [ ] 写 split/parse 逻辑时必须先确认源数据是否以分隔符结尾（NUL 结尾、换行结尾），split 结果必须过滤空段或显式处理；禁止把 split 输出直接当作等长的有效字段序列使用。（分割 /proc 文件中的 NUL 分隔字段时未过滤空段） `R-rust-gbb2851`
- [ ] 写文档中的命令、脚本路径、包名、环境变量示例时，必须逐一核对它们在当前代码库中真实存在且签名一致，禁止在重命名/删除功能时只改代码不改文档。（文档中的命令、路径、URL 必须与实际产物一致，改名/删功能时需同步审计文档） `R-univ-g6ce9c4`
- [ ] 写"生成/计算"函数时，把前置条件检查提取为独立的谓词（如 is_empty/validate），在调用方任何 mutation 之前执行；禁止在有副作用的循环体内用 let-else + return 处理可预期的前置条件失败，禁止让 compute 函数以 Option 形式隐式携带守卫职责。（把"能否生成"的守卫藏在叶子函数的 Option 里，导致调用方在 drain 之后 mid-loop return 丢失状态） `R-rust-g650771`
- [ ] 写自定义容器（有 index/位图/稀疏存储的）时，所有有序访问器必须经逻辑索引表解析，禁止直接读底层存储的第 0 个/最后一个槽位；为实体分配 ID 时必须用 ID 语义的计数器推导，禁止用任何内部 vec 的 len() 当 ID 基数。（有序容器用底层存储顺序冒充逻辑顺序） `R-rust-g565ee2`
- [ ] 写'把集合收缩到 N 个'的逻辑时，必须用统一谓词 retain/filter 表达'谁该留下'，禁止用 len 差值算术 + keys().take() 按迭代序删除。（缩容时按计数顺序删 Map 条目，导致账户算术出错且删错对象） `R-rust-g04b764`
- [ ] 写逐字符/逐行解析用户或跨平台文本时，必须在入口先归一化行尾（CRLF→LF），禁止在循环体内用逐字符 continue 的方式打补丁。（逐字符解析文本时未跳过 \r，Windows CRLF 破坏解析） `R-univ-ge831b4`
- [ ] 写 Rust 代码时必须在提交/PR 前运行 `cargo fmt --all -- --check`（或直接 `cargo fmt`），禁止手写格式后跳过格式化工具直接提交。（rustfmt import grouping not enforced before commit） `R-rust-g2536e7`
- [ ] 写跨模块/跨语言共享的数值契约（栈深、页数、缓冲区大小、超时）时必须提取为单一常量并加构建期或启动期一致性断言，禁止在两处独立硬编码必须相等的魔数。（栈预留页数跨模块硬编码失配：panic handler 保留深度与 Rust 侧守护栈不一致） `R-cpp-g0de6ad`
- [ ] 修复 rustc/clippy 的生命周期类 lint 时，必须先判断该函数是否处于 unsafe 或 FFI 边界（含裸指针强转、extern 绑定）；若是，禁止机械套用编译器建议或 cargo fix，必须人工核对生命周期与真实借用来源的对应关系。（rustc lint 修复必须带语义审查：anonymous lifetime 泛化改动可能扩大 unsafe FFI 边界的生命周期承诺） `R-rust-g138c0b`
- [ ] 写面向外部消费者的序列化/协议输出时，必须以消费者的解析粒度为准重新切分内部事件，禁止把引擎/内核的事件粒度直接透传到已发布的输出协议里。当内核事件粒度发生变化（如从逐行改为整块处理）时，必须视为协议 breaking change 并增加跨界/不跨界两种回归测试。（多行模式下聚合匹配破坏逐行输出协议） `R-rust-gbaccf1`
- [ ] 写序列化/导出层时必须按对外契约（schema/文档）决定事件粒度，禁止把内部数据结构（缓冲区、批、chunk）的边界直接当作输出事件边界；跨后端/引擎实现同一输出格式时，必须为每个后端做格式对拍测试。（聚合输出把跨行结果当原子块：逐行消费者被迫合并本应分离的事件） `R-rust-g1ab35c`
- [ ] 写对含转义序列（反斜杠/引号）的文本做 trim、split 或逐字符判断的代码时，必须用带转义状态的扫描，禁止调用无状态的 trim/strip 或用 ends_with 特例打补丁。修改解析器里已有的 trim 逻辑时，必须先构造含『转义字符+后续普通空白』组合的测试用例。（尾随空白 trim 破坏转义字符：strip 必须感知转义序列） `R-rust-g3f246a`
- [ ] 写带回退/重试/重入的解析逻辑时，必须在回退点之前完成所有对输入流的派生（前缀、符号、模式），并把派生结果作为参数显式传递；禁止让被重入的函数内部重新 consume 输入来推导这些上下文。（后缀重解析路径丢失进制前缀信息：上下文应在回退前解析一次并显式传递） `R-rust-g4537b1`
- [ ] 在实现自定义 serde Deserializer 时，必须将反序列化器配置（选项/扩展标志）传播到所有子反序列化器和 MapAccess 辅助器中；绝不要在 `forward_to_deserialize_any!` 中列出你打算通过某种降级逻辑来处理的变体——为它编写明确的实现。（NumberDeserializer 把 newtype_struct 转发给 deserialize_any，忽略了序列化器扩展标志） `R-rust-g1d3c9b`
- [ ] 写 Rust 时，凡用 #[cfg] 条件编译隐藏枚举变体或字段，必须给所有引用它的 match 臂加相同的 cfg 属性；禁止假设'本地测试通过等于 docs.rs 构建通过'，涉及 cfg(doc)/cfg(docsrs) 的改动必须在 CI 里跑一次带该 cfg 的 cargo doc。（docs.rs 特殊编译环境下 cfg(doc) 排除的枚举变体导致 match 失效） `R-rust-gd73529`
- [ ] 写 Rust 代码时，match/if/loop 作为语句结尾禁止加 `};`，仅当作为表达式赋值给 let 时才加分号；生成代码后必须跑 clippy 并将警告当错误处理。（match 表达式后多余分号，纯 clippy 样式修正） `R-rust-g9206bc`
- [ ] 写派生文件（generated artifact）时必须找到并执行其生成命令，禁止手改派生产物；维护生成链路时必须加 CI 一致性检查，禁止只靠人的记忆维系流程。（文档模板生成链路被遗忘导致 crate 文档与 README 双份维护） `R-rust-gfac25b`
- [ ] 写 C/C++ 时必须在函数内用本地显式容量的缓冲区完成字符串拼接，禁止向调用方传入的缓冲区尾部追加内容或假设其剩余空间；借用缓冲区前必须知道其真实容量并据此计算总长度。（向调用方的缓冲区追加格式化内容导致缓冲区溢出） `R-cpp-g493263`
- [ ] 写 FFI/所有权边界上替换已拥有的指针资源时，必须先完成可能失败的分配/校验再释放旧值，或释放后立即将指针与所有权标志一起置空；禁止在 free 与新值安装之间留下任何可能失败且错误可被忽略的操作。（FFI 替换可释放资源时先 free 后 fallible alloc，失败路径留下悬垂指针） `R-rust-g1db729`
- [ ] 写 FFI 交接代码（Box::into_raw / into_foreign / mem::forget）时，必须把所有可失败的参数验证和 ? 提前到分配之前，或用 RAII 守卫保证失败路径释放；禁止在 into_raw 与 FFI 调用之间插入任何可能提前返回的操作。（FFI 边界上的资源分配必须放在可失败的输入验证之后） `R-rust-gfb9682`
- [ ] 写 FFI/extern 回调把 C 指针+长度转成 Rust 切片时，必须处理 len<=0 的情况（归一化为空切片），禁止把 c_int 直接 as usize 后调用 std::slice::from_raw_parts；即使当前调用方'保证'非空/非负，也要按 C ABI 允许的零长度+空指针组合做防御。（FFI 回调中 slice::from_raw_parts 未处理 len<=0 与空指针组合，零参数调用即 UB panic） `R-rust-g1f2695`
- [ ] 写框架/工具的模板或配置 override 时必须只覆盖真正需要定制的最小片段，或与工具版本锁定同步维护；禁止整份拷贝内置文件当自定义起点而不跟随升级。（整份拷贝框架模板做 override，升级后模板契约变化导致 404） `R-univ-g99e70a`
- [ ] 写将被长期发布的文档或示例时，必须引用稳定锚点（主干/tag/commit SHA），禁止引用特性分支名或临时工作分支。（文档中硬编码分支名引用导致链接随分支删除而失效） `R-univ-g3aed41`
- [ ] 写 rustdoc 内联链接时必须用 intra-doc 链接（`[`Foo`](crate::path::Foo)`）或正确的相对路径；禁止手写裸 `.html` 相对链接而不核对当前模块层级。（Rust doc 内联链接漏掉相对路径前缀，指向不存在的锚点） `R-rust-g989c51`
- [ ] 为内部使用连续 buffer/序列化表示的复合类型实现 PartialEq/Eq/Hash 时，必须按语义单元（字段/元素）逐个比较，禁止直接比较底层字节切片或原始内部表示；委托比较时必须复用同一个比较实现，禁止在包装类型里复制粘贴一份。（对带边界的复合类型实现 PartialEq 时偷懒用底层字节/原始表示比较） `R-rust-g08ad30`
- [ ] 写 Rust 函数/impl 签名时必须优先依赖生命周期省略规则，引用参数上的多余 'a 必须删除；返回含引用的类型时必须用匿名 '_ 标注并保持全项目语法一致，禁止混用裸类型与 '_ 两种写法。（Rust 签名中冗余显式生命周期应省略或用匿名 '_） `R-rust-g1279ac`
- [ ] 写 Rust 绑定时必须默认不加 mut，仅在编译器要求可变绑定或需要重新赋值时才添加；禁止『预防性』地给绑定加 mut。理解 mut 修饰的是绑定而非数据，`let x = &mut y;` 之后 x 的目标仍是可变的。（不必要的 mut 声明：变量绑定加了 mut 却从未重新赋值） `R-rust-g0df4d2`
- [ ] 写'查询条件 vs 记录类型'的匹配逻辑时，必须显式识别查询侧的通配/哨兵值（ANY=255、*、ALL 等）并单独分支；禁止把查询侧枚举值直接与记录侧值做双向相等比较。（DNS ANY (QTYPE=255) answers mismatched by exact TYPE equality, misclassifying success as NODATA） `R-rust-g7fbdc8`
- [ ] 写数值类型收窄转换（bigint/大整数→float）时必须封装成单一带边界语义文档的函数供全部调用点复用，禁止在调用点内联 to_f64 + is_finite 过滤；凡涉及溢出边界，必须用'刚好溢出/刚好不溢出'一对值写测试。（BigInt→f64 转换直接用 to_f64()，丢失溢出边界语义并分散在多个调用点） `R-rust-gc4e1cb`
- [ ] 在为以前从基类继承 dunder（如 `__repr__`、`__str__` 等）的类型编写 dunder 覆盖时，必须审计所有子类以防止动态行为（例如 `type(self).__name__`）被静态代码替换；禁止将表示格式硬编码为静态类型名称，除非文档明确说明这种子类标识的丢失是预期的。（新增 __repr__/__str__ 覆盖会静默改变子类的默认表示形式） `R-python-g24efc2`
- [ ] 写 optional feature 依赖的结构体字段/构造器初始化时，必须给字段和初始化都加 #[cfg(feature = "...")]；禁止只给使用处加 cfg 而让声明处裸奔。改完必须至少跑一次 --no-default-features 和 --all-features 两个构建。（Feature-gated struct fields missing #[cfg(feature)] cause build failure with default features off） `R-rust-g1c61e1`
- [ ] 在 tokio::spawn（或任何线程池/异步运行时提交）里挂 tracing span 时，必须用 `.instrument(span)` 或 `#[instrument]` 修饰 Future/async fn；禁止在 spawned task 体内用 `span.enter()` + `let _enter` 这种 thread-local scope 写法。（在 tokio::spawn 的 async move 里用 span.enter() 手动进入 span：spawn 后立即脱离线程，日志丢失 trace 上下文） `R-rust-g86bc3d`
- [ ] 写由 linter 驱动的语法迁移（let-chains、try blocks 等）时，必须迁移完成后立即运行 formatter 并肉眼核对作用域边界，禁止保留旧结构的缩进当作新代码的格式。（let-chains 重构嵌套 if-let 时括号/作用域错位导致代码语义漂移） `R-rust-gfa20fd`
- [ ] 写 Makefile recipe 时必须记住每行是独立 shell，跨行的 source/cd/activate 不生效；禁止依赖换行前一行设置的 shell 状态，要么 && 串成一行，要么直接使用工具的绝对路径（如 ./venv/bin/pip）。（Makefile recipe 每行独立 shell：pip install 未装进 virtualenv） `R-univ-gada847`
- [ ] 写可组合（flatten/allOf/oneOf 嵌入）的子约束时，必须只声明允许的集合，禁止在内层写拒绝性关键字（deny/additionalProperties:false 等封闭性决策），封闭决策必须唯一地放在组合最外层，并确认所用语言/规范版本的关键字能否穿透组合关键字生效。（deny_unknown_fields 与 flatten 组合生成不可满足的 schema） `R-rust-g3e3ff9`
- [ ] 写属性转译/兼容映射层时，禁止用静态关键字白名单静默忽略未知键；必须为上游支持集的每一项写最小守卫测试，并对未知键给出可见的警告或错误。（镜像/兼容层维护关键属性枚举清单时，遗漏新增目标属性导致静默忽略） `R-rust-g76b8ea`
- [ ] 写成对的只读/可变 API（pointer/pointer_mut、get/get_mut 等）时，必须让二者经过同一预处理路径，禁止只给其中一个版本添加转换/解码等增强逻辑；每增强一个方法必须同步检查其 _mut 兄弟方法并补镜像对照测试。（pointer_mut() 与 pointer() 行为不一致：新增预处理逻辑时漏改可变版本） `R-rust-g0b7c98`
- [ ] 写 `#[cfg(...)]` 时必须只使用标准 cfg（target_arch、target_os、target_has_atomic 等）或 Cargo 声明过的 feature 名；禁止凭空发明 cfg 标志名，并在 crate 顶层启用 `unexpected_cfgs` lint 使拼错立即报警。（cfg 门控属性用错：非标准 cfg 名不会报错，只会静默整段不编译） `R-rust-ge2d3e0`
- [ ] 写 Rust 函数签名时，除非调用方需要所有权，必须接收引用而不是按值传参再让调用方 clone；禁止用 `.map(..).unwrap_or(false)`/`unwrap_or_else` 代替 is_some_and/map_or_else，禁止写带尾随分号的语句式 match。（Clippy lint 债积累：拿到所有权却只读、尾随表达式误用等惯用法偏离） `R-rust-gc02dbd`
- [ ] 写 Rust doc 注释时必须用最简 intra-doc link 形式（[`Type`] 或 [`Type`](Self::method)），禁止对已知路径重复加冗长的 `(crate::...)` 链接目标；同时 CI 必须运行 `cargo doc -D warnings`，禁止只依赖 cargo test 作为全部验证。（rustdoc 链接与文档告警只在 docs.rs 构建中暴露，本地 cargo test 全绿） `R-rust-gab4aa1`
- [ ] 写 match 兜底分支时必须区分'类型保证不可达'与'依赖运行环境/feature/输入假设才不可达'；后者禁止 unreachable!/panic!，必须降级为可描述的错误或值。（unreachable!() 把'当前未覆盖的输入形态'错当'不可能发生'） `R-rust-gd70adc`
- [ ] 写 quote!/macro_rules! 拼接用户提供的表达式时，必须给每个插入的 expr 加括号（(#expr)），禁止假设它是独立的完整表达式。（过程宏生成的表达式未加括号：引用展开变量时应写成 (#expr) 而非 #expr） `R-rust-g39f5ac`
- [ ] 修编译错误时必须保持原有运行时行为，禁止用删除函数体、返回空 stub、传空对象（如 DependencyGraph::new()）等方式让代码“编译通过”；如果功能确实要下线或暂缓，必须显式失败（501/todo!()）并让用户可见，禁止静默降级。（用删除功能/塞空实现来消编译错误，把“能编译”当成了修复目标） `R-rust-gf00614`
- [ ] 写 tree-sitter/AST 查询时必须对照目标语言的官方 node-types 枚举所有命名节点变体（方法、属性、枚举各有不同 kind），禁止把一种语言的节点类型名外推到其他语言；每新增语言支持必须附一条含方法/成员声明的提取守卫测试。（AST 查询按单语言'样例驱动'编写，遗漏语法变体（Go 方法名 field_identifier）导致解析静默降级） `R-rust-g2e4243`
- [ ] 写 include_str!/include_bytes! 时必须以源文件所在目录为基准心算相对路径，或用 CARGO_MANIFEST_DIR 锚定；禁止按项目根目录的直觉写 ../ 层数，移动/复制源文件后必须逐条重算这类路径。（include_str! 相对路径按源文件位置而非 crate 根解析，移动/复制文件后路径静默失效） `R-rust-g4b5473`
- [ ] 重构某个变量/返回值的形态（字符串改对象、标量改结构）时，必须用引用搜索找出全部消费点并逐一同步更新，禁止只改生产端而留下旧形态的比较或取值。对可能多形态的值，禁止直接用 === 与字面量比较，必须先取字段或做显式类型收窄。（对象被字符串比较替换后，残留旧字符串形态的比较导致回环条件永假） `R-univ-gdf2d88`
- [ ] 判断 API 调用的业务结果时，必须以响应体中的结构化字段（code/error 码）为准，禁止用 HTTP 200 或错误消息文案的正则匹配来推断业务成功/失败。（用 HTTP 状态码判断业务成败：API 返回 200 但业务已失败） `R-univ-g184ad2`
- [ ] 写跨宿主/跨平台运行的脚本时，必须对所有非语言标准或依赖宿主注入的全局（setTimeout/clearTimeout、$notify、$persistentStore 等）用 typeof 做存在性检测或收敛到统一适配层；禁止在环境分支中裸调用未验证存在的 API。（多平台脚本直接调用宿主专有全局函数（clearTimeout），未做存在性检测导致 Shadowrocket 崩溃） `R-univ-g6ad2df`
- [ ] 写 shell 脚本时，检查命令成败必须用 `cmd || { ...; exit 1; }` 紧邻写法，或验证该命令的实际产物；禁止在中间隔了其他语句后用 `$?` 判断早前命令的结果。（Bash 中依赖 `$?` 检查命令成败会被中间命令污染，应检查实际产出物） `R-univ-gcb5954`
- [ ] 写与外部工具产物的路径/格式耦合的校验时，必须先查证该工具的实际输出约定并实测一次，禁止凭假设拼接路径或文件名。（验证文件路径时凭假设拼接路径，未与工具实际产出路径对齐（acme.sh ECC 证书目录带 _ecc 后缀）） `R-univ-gb441bb`
- [ ] 写函数签名时必须只包含函数体实际使用的参数，禁止为'将来可能用到'或'调用方碰巧有'而保留死参数；遇到 clippy unused 警告时必须查根因（参数该删还是逻辑漏用了），禁止用 #[allow] 或 `let _ =` 压制了事。（未被使用的函数参数应删除而非压制或留下死参数） `R-rust-g326887`
- [ ] 写 `.into()` 时必须确认目标类型能被编译器唯一推断；在 map_err/闭包/泛型返回等推断上下文中禁止对 &str 裸用 `.into()`，改用 `String::from(...)` 或显式类型标注。（&str 字面量 `.into()` 在目标类型不可唯一推断的上下文中导致 E0283 歧义错误） `R-rust-gcc5179`
- [ ] 写分析型 SQL（报表/仪表盘/日志查询）时必须对真实或代表性数据源执行一次并核对列名与聚合粒度后才算完成；禁止只写不跑、或仅凭记忆假设 schema。（分析型 SQL 查询未在真实日志数据上验证，字段/聚合写错才被发现） `R-univ-g55047c`
- [ ] 写 SQL 的 FROM 子句时必须在混用逗号和 JOIN 关键字前统一风格，禁止在最后一个表/JOIN 项之后留尾随逗号。（SQL 查询最后一个 JOIN 后多写逗号导致语法错误） `R-univ-g2696cc`
- [ ] 写文档和 display_name 等用户可见文案时必须过一遍拼写检查工具（如 typos/codespell）；禁止在 README 与索引中手工复制同一文案而不加自动校验。（README/索引与显示文案中的拼写错误（attemting → attempting）） `R-univ-geed8f3`
- [ ] 写'同一值有多个数据源'的读取逻辑时必须优先实时/watched 源、把缓存源仅作 fallback，禁止取'第一个非空返回值'；枚举设备/实体集合时必须在查询层过滤在线/Present 状态，禁止把'历史存在过的'当作'当前有效的'。（优先读取缓存陈旧数据源而非实时数据源，且未过滤残留的幽灵设备节点） `R-rust-g079ca0`
- [ ] 写 .gitignore 时必须把目录模式锚定到明确层级（用 /logs/ 而非 logs/），禁止用可能匹配源码目录的宽泛通配；新建任何文件/目录后必须用 git check-ignore 或 git status 确认它真的被跟踪。（宽泛的 .gitignore 模式（logs/、*.log*）静默吞掉了源码目录 pages/logs/） `R-univ-gac43a9`
- [ ] 创建目录、文件或任何标识符时，名称必须只含 [A-Za-z0-9_.-]，禁止前后空格或不可见字符；生成脚本后必须用 find/ls 校验实际文件名与引用完全一致。（目录名含前导空格导致 add_subdirectory 找不到路径） `R-univ-g82f845`
- [ ] 写带过滤条件的检索/查询管道时，必须明确 filter 是 post-filter（只能删）还是 recall source（能增），并在 top-K 截断之前决定其作用点；禁止假设一个只做删除的 filter 能满足'列出该分类下所有内容'的语义。（过滤器被当成只增约束，遗漏其'集合扩大'语义） `R-univ-g4d9ebd`
- [ ] 写重命名/替换实现时必须 grep 旧标识符的全部引用（含字符串日志、注释、派生变量）并在同一变更内迁移，禁止只删调用点留下孤儿消费者；提交前必须对改动文件跑 lint 以暴露重复 import。（切换实现路径时残留旧路径的引用与变量） `R-univ-g47fa88`
- [ ] 写模块顶层变量时必须显式使用 const/let/var 声明，禁止依赖非严格模式的隐式全局赋值；新 JS 项目必须在入口或文件级启用 'use strict' 并开启 no-undef lint 规则。（未声明 var 的模块级 debug 变量泄漏为全局变量） `R-univ-g446521`
- [ ] 写手动索引递减（`idx -= n`）遍历字符串/数组分段时，必须使用 `saturating_sub`/`checked_sub` 或先证明步长在所有边界（含最左/首个元素）都有足够的可减量；禁止裸 `-=` 依赖隐含的"不会越界"假设。（手动索引左移扫描在到达最左段时下溢 panic） `R-rust-g45ca29`
- [ ] 写模块/包路径匹配时必须保留完整标识符并只在分隔符边界做前缀（strip_prefix + '/' 检查）匹配，多个候选时取最长匹配；禁止取路径最后一段当 key 或用 rsplit/ends_with 等子串式匹配来判定身份。（把分层标识符（Go module path）按最后一段匹配，导致不同模块误配/漏配） `R-go-g9571f8`
- [ ] 写依赖/路径解析时：如果目标字符串已确认是前缀匹配，必须用 strip_prefix 之类的确定性移除，禁止用 find/rfind 重新搜索定位再切片。（Use strip_prefix on the matched prefix instead of rfind(dep.name) when slicing import remainders） `R-rust-gb18e3c`
- [ ] 写跨仓库/跨包符号解析时必须把入口文件的 re-export（`pub use`、`export { x } from`）当作一层间接跳转去跟随，禁止把 entry point（lib.rs/index.ts）直接当作符号定义位置。（跨仓库依赖图解析只落到入口文件，未跟随 pub use 再导出） `R-rust-g0b1040`
- [ ] 写宏/代码生成器拼接返回引用的代码时，必须让被引用的值与引用处在同一可存活作用域（或让引用作用于整个块表达式），禁止在内部块中定义局部值再取引用返回到块外。（宏生成的临时值引用了块表达式内部的局部变量，生命周期不足） `R-rust-ge8df24`
- [ ] 写 proc-macro 生成代码时，必须在所有 quote! 块中通过单一的 ident/Var 变量引用内部标识符，禁止在多处重复硬编码同名 token 字面量；宏注入用户作用域的临时变量名必须使用用户不可能写的保留前缀（如 __ 开头）。（过程宏生成代码时硬编码标识符导致卫生问题） `R-rust-g7a6b36`
- [ ] 写 cfg_attr 启用 nightly-only 语言特性（feature(...)）时，必须用 all(feature = "x", docsrs) 或等价环境谓词限定生效范围；禁止只用自身 feature flag 单一条件开启不稳定属性。（feature-gated 不稳定语言特性必须同时限定 docsrs/nightly 环境） `R-rust-g999cd8`
- [ ] 写泛型 blanket impl 时必须先确认将来不会有针对具体类型的新 impl 与它重叠；禁止在已有 blanket impl 的情况下再为具体类型补 impl，应改用宏按具体类型展开。（Blanket JsonSchema impl over any T overlaps with concrete-collection impls causing duplicate schema definitions） `R-rust-g347823`
- [ ] 在处理不可信输入（反序列化、解析、网络数据）的代码路径中，禁止使用会 panic 的运算符和 API（`+`、`unwrap`、`[]` 索引），必须改用 `checked_*` / fallible 版本并将失败映射为错误值。写算术转换边界值时必须问：这个操作的最坏输入是什么。（反序列化中用 Panicking 运算符（+ 等）处理不可信输入，导致恶意/极端值触发 panic） `R-rust-g3a3cfe`
- [ ] 写镜像/成对字段（max_x/min_x、add/remove）的相邻分支时，禁止复制行后只改变量名而忘记改字段名——每改一处必须让绑定名与被访问字段名逐字符一致。为镜像逻辑迁移版本化依赖代码时，必须为每对镜像字段补组合用例测试，禁止只跑已有测试。（复制粘贴迁移代码时字段名与变量名不匹配：max_properties 被当成 min 用） `R-rust-g578c61`
- [ ] 修任何逻辑 bug 前必须先 grep 该逻辑的所有实现拷贝（尤其 cfg/feature 分版本兼容代码），禁止只修第一个找到的版本就宣称修复完成。（Backport 修复遗漏旧版本代码路径：schemars v0.8 的 min_properties 处理未同步） `R-rust-g50522a`
- [ ] 写 Rust 方法时必须按所有权语义选前缀：消耗 self 的转换用 into_，借用且廉价的用 to_，禁止对按值取 self 的方法用 to_/as_ 前缀。（消耗 self 的转换方法应遵循 Rust 命名约定用 into_ 而非 to_） `R-rust-g65980b`
- [ ] 写文档示例时必须直接引用或复制真实代码签名，禁止凭记忆手写'简化版'签名放进不会被编译的注释块；隐藏代码块里的类型/签名要随真实实现同步更新。（文档中被省略的示例代码片段与真实 trait impl 签名不一致） `R-rust-gbe4d9f`
- [ ] 封装有状态的 FFI/外部状态机时，写每次调用入口必须先检查并处理已有的错误/脏状态，禁止用 unreachable! 表达'按理不会发生'的跨边界不变量——要么防御性返回错误，要么在 Err 后使对象不可复用。（FFI 状态机出错后重复进入会触发 unreachable：调用前必须先检查并清空已有错误状态） `R-rust-gc8bd7b`
- [ ] 写错误类型的 Debug/Display 实现时，必须先把承载错误消息的核心字段输出，再补 mark/offset/kind 等辅助字段；禁止只格式化元数据而遗漏 message 本体。（手写 Debug 实现遗漏关键字段导致错误信息为空） `R-rust-gccd84f`
- [ ] 写 strip_prefix/split_first 之类剥离逻辑时必须考虑'剥离后为空'的分支：若被剥离字符可能本身就是合法值，禁止无条件取剩余部分。给每个剥离函数补一个'只含前缀字符'的边界测试。（前缀剥离逻辑未处理剩余为空的情况，导致保留语义的前缀被误剥） `R-rust-gcf679d`
- [ ] 启用严格 lint 时必须区分机械可修 lint 与语义契约 lint：前者可批量修，后者禁止用模板文本凑数，必须 scoped allow + 记录 follow-up 计划。遇到 too_many_arguments 这类设计气味 lint，禁止 workspace 级 blanket allow，必须逐个修根因。（启用严格 lint 时，文档契约类 lint 禁止用无信息样板文本机械满足） `R-rust-gbeb924`
- [ ] 写 lint/编译器驱动的清理时，必须先确认被删符号对应的逻辑是否仍然需要（对照 git 历史），禁止把'删除警告源'当作修复本身——warning 常是缺失逻辑的信号而非冗余代码的信号。（Clippy 修复中顺手删掉 exit 导入：机械消 warning 可能改变程序退出语义） `R-rust-g63a08b`
- [ ] 写 Rust 函数签名时，禁止给 `&mut T` 类型的参数加 `mut`，除非你要重新赋值该引用本身；转发 `&mut` 参数时直接传变量名，不要再写 `&mut`。（冗余的 `mut warnings: &mut Vec` 双重可变声明） `R-rust-g1a721d`
- [ ] 写涉及打开句柄/锁的资源（repo、文件、数据库连接）后紧接着对同一路径做 rename/delete 操作时，必须先用显式作用域或显式 close 确保资源已释放，禁止依赖'逻辑上用完了'的假设。（资源句柄未释放就重命名/移动其持有的目录，导致 PermissionDenied） `R-rust-g41385a`
- [ ] 写 Rust 函数调用传参时，禁止对本身已是引用或实现了 AsRef/Deref 的值再手动加 &；先确认参数类型再做 deref coercion，用 cargo clippy -- -D warnings 常态化兜底。（Rust 多余借用：对已可解引用的类型再取 & 引用） `R-rust-g487d74`
- [ ] 写'把若干片段拼成展示字符串'的代码时，必须用带显式分隔符的 join（如 ' '.join(...)），禁止把空格内嵌到单个片段末尾再 ''.join。修改拼装逻辑时必须检查所有片段是否仍隐式携带分隔符。（命令行展示串用隐式空格拼接片段，片段变化即丢分隔符） `R-univ-g53a3a8`
- [ ] 写 URL 编码时必须先区分目标位置：路径段用 percent-encoding（EscapeDataString/encodeURIComponent/quote），只有 query 参数值才用 form 编码（UrlEncode/quote_plus）；禁止把 form 编码函数的输出拼接进 URL 路径。（URL 路径段编码误用 form 编码的 UrlEncode） `R-univ-gee0189`
- [ ] 声明带平台/架构约束的二进制依赖时必须用构建变体开关条件化，并默认保持生产路径完整；禁止让单个可选功能依赖阻塞整个平台构建。写依赖该功能的调用点时必须提供运行时降级路径。（闭源原生依赖缺架构切片时未用条件开关隔离，导致目标平台构建/验收被整体阻塞） `R-univ-g6f4973`
- [ ] 写环境准备/依赖安装脚本时，必须在创建任何符号链接或生成目录之前把它们写入 .gitignore；禁止在未检查 git status 的情况下用 git add -A 提交。（误将 node_modules 以符号链接形式提交进仓库，指向开发者本机绝对路径） `R-univ-gd8f7a8`
- [ ] 写任何向文本文件追加内容的代码时，必须先确保内容以换行符结尾（或用按行 API）；禁止直接把新行字符串拼接到原文件字节尾部并假设原文件已换行。（向行分隔文本文件追加内容前未确保以换行符结尾） `R-rust-g1781cf`
- [ ] 写输入校验时必须同时校验字符白名单和保留/特殊值（`.`、`..`、空串等），禁止把'字符都合法'当作'整个值合法'。写分隔符解析时必须检查 split 后每一段非空，禁止让分隔符残留在解析结果里。（Parser validation must reject special path components and empty suffixes, not just match charset regex） `R-rust-g06618b`
- [ ] 写远程资源同步/更新循环时，必须把「远端确认不存在」建模为独立终止态并让调度器跳过它，禁止把它归入通用 error 走重试路径；错误信息不得暗示用户配置有误。（上游资源被删除被当作可重试的临时错误，缺少终止态） `R-react-g170241`
- [ ] 写递归遍历外部数据的代码时，必须在每层递归入口对'下一步输入'做存在性检查并提供明确回退值；禁止假设外键/引用字段必然解析成功。（递归查找父节点时未判空子查询结果，导致无限递归） `R-univ-gd54ca5`
- [ ] 写 Rust 公开类型时，凡是提供无参数 new() 构造函数的必须同时实现 Default（委托到 new()）；禁止只写 new() 而省略 Default。（缺少 clippy::new_without_default：实现 new() 的公开类型应同时实现 Default） `R-rust-g45951e`
- [ ] 写批量生成/推断有向关系（supersedes、contradicts、depends-on、parent-of 等）的代码时，必须在插入前查询同一对节点是否有反向边并跳过；禁止假设逐对独立调用（尤其是 LLM 判定）之间语义一致。（批量推断有向关系时未检查反向边，导致同一对节点双向冲突边并存） `R-univ-g2465dc`
- [ ] 写嵌套 if/let 条件时必须优先使用 let-chain（或 early return）拍平，禁止默认产生深层嵌套；重排条件时必须保持原短路求值顺序，禁止为了 lint 通过改变语义。（嵌套 if let+条件手动合并成 let-chains，避免仅做纯语法折叠） `R-rust-gb853bb`
- [ ] 写"对缺失/null 状态自动物化容器"的逻辑时，必须从后续路径段（如 "-"、数字索引）推导容器类型，禁止硬编码单一容器类型作为缺省回退；每个 descend 层级都要独立做这个检查。（JSON Patch 缺省容器被硬编码为 ObjectNode，忽略路径形状暗示的类型） `R-univ-g9b357e`
- [ ] 写 shell/CI 步骤时必须用 $GITHUB_WORKSPACE 等绝对路径锚点引用跨目录产物，禁止手写两层以上的 ../ 相对路径；若必须用相对路径，必须紧跟 test -x 或 test -d 断言。（CI 相对路径层级错误：cd 进深层目录后用 ../../ 回仓库根时数错层数） `R-univ-g55567d`
- [ ] 手写 serde Deserializer/VariantAccess 的分支时，必须枚举该类型在 serde 数据模型中的全部合法物理表示（map/seq/newtype/unit），禁止只处理自己最常遇到的一种。任何支持多条反序列化入口（from_str / from_value）的库，必须用同一组输入做跨入口一致性守卫测试。（Value 反序列化器遗漏 serde 的多形态输入（struct variant 可写成 sequence）） `R-rust-g038efd`
- [ ] 在经过有损变换/规范化/重编码得到的副本上解析出的偏移量、索引、长度，禁止直接用于原始输入；必须显式换算两个缓冲区的坐标系（差值或位置映射），并单独处理越界分支。写 parser 的 eat/consume/seek 逻辑时必须先确认偏移量属于哪个 buffer。（utf8_lossy 解析副本的偏移量被当作原始输入偏移量使用） `R-rust-g4d21f7`
- [ ] 写对称 API（Occupied/Vacant、get/insert 等）的 getter 时必须让每个分支返回语义上对应的字段，禁止因为类型恰好匹配就 coerce（as_str().unwrap()）借用相邻字段；写 getter 回归测试时必须覆盖所有枚举分支，禁止只用一个『值恰好长得像返回值』的用例。（Entry::key on Occupied 误用 value handle 当 key，unwrap 导致对非字符串值 panic） `R-rust-g32a091`
- [ ] 写'从字符串中解析数字/枚举'的逻辑时必须验证解析器消费了整个输入（无剩余字符/无 peek），禁止把'前缀解析成功'当作'整段输入有效'。同一数据的多条解析路径（如文本路径与内存路径）必须保证对非法输入的接受/拒绝行为一致。（数字 map key 解析只认前缀，未校验整段 key 都被消费） `R-rust-ga04adb`
- [ ] 写文档/配置解析器时必须把块边界、分隔符等解析约定抽成单一共享函数，所有读写路径引用它；禁止在同一约定上写第二份手写字符串匹配（如 find("\n### ")），并在新用法出现时先收敛到共享函数。（同一条 Markdown 块边界规则在两处独立实现，校验器只匹配更浅层级导致合法块被判冲突） `R-rust-g32cd3c`
- [ ] 写目录递归/遍历校验逻辑时必须把每个条目的 IO 错误保留并绑定路径，遇到读不了的条目输出'无法判断/拒绝'；禁止用 flatten()、unwrap_or(vec![])、collect::<Vec<_>>() 等把遍历错误静默压平的写法来给'不存在'下结论。（目录扫描用 flatten()/忽略遍历错误，把读不了当成了确认丢失） `R-rust-g52ee77`
- [ ] 写消费外部进程 stderr/stdout 的读取循环时，必须按字节（split(b'\n')）读到 EOF 再逐行 lossy 解码，禁止用 `lines().map_while(Result::ok)` 或任何把解码/解析 Err 当作流结束的循环。（BufRead::lines().map_while(Result::ok) 把非 UTF-8 stderr 当 EOF，读线程静默退出并关管道） `R-rust-gc14e29`
- [ ] 写引用外部资源的清单/配置时必须假设链接会腐化，必须接入持续链接校验并在源头数据修复后重新生成派生产物；禁止手改生成产物、禁止把 deprecated 状态与 URL 健康度脱钩维护。（外部链接和项目状态未随真实世界腐化而更新，只有链接检查器报错后才被动修补） `R-univ-g72f0fd`
- [ ] 写目录/索引类数据时必须优先引用代码仓库、包管理器或官方市场等长寿命 URL，禁止把易腐的自有营销域名作为 homepage 或文档链接；产品/项目停运时必须显式加 deprecated 标记，禁止只删链接丢失信息。（失效链接与产品下架状态靠 CI 链接检查发现，数据源应指向最稳定的 URL） `R-univ-gd0c85b`
- [ ] 写跨平台 API 的文档/注释时，必须逐平台标注行为差异和失败模式（用 guaranteed/best-effort/may not deliver 分级），禁止只按单一平台的行为写成统一契约；当文档描述的语义与实现不符时，优先怀疑文档错了，而不是顺手改文档了事。（文档声称的语义与平台实际行为不一致：interrupt/wait/EOF 被写成跨平台统一，实际 Windows 是 best-effort） `R-python-g59165e`
- [ ] 写 Rust 函数签名时必须先用最短形式（&、省略生命周期），禁止为能被省略规则推断的引用手动标注 'a；需要显式生命周期仅限于编译器要求或多个输入引用需要区分时。（Rust 显式生命周期标注往往是多余的，依赖 clippy 才发现） `R-rust-g11d347`
- [ ] 写跨平台 spawn/exec 类 API 时，必须在统一的 dispatch 层归一化“空集合=继承父环境”这类哨兵语义，禁止把原始空容器直接下推给各平台分支各自解释；写 write_all/retry 循环时必须把单次返回 0（Ok(0)）当作终止条件并报 WriteZero，禁止假设每次写入字节数 >0。（跨平台 spawn 的空 env 参数被静默解释为“清空环境”而非“继承环境”，平台语义分叉） `R-rust-g4468a1`
- [ ] 写跨平台 API 时，若某平台无法等价实现某操作，必须返回显式 Unsupported 错误并附替代方案，禁止用名字相近的 API 做 best-effort 静默成功；文档中的 'best-effort/may not reach' 字样只应作为迁移说明存在，不应作为运行时契约。（Windows 上用 GenerateConsoleCtrlEvent 模拟 SIGINT，静默 best-effort 掩盖了不可送达） `R-python-gdf81aa`
- [ ] 写 Rust 时，凡是要对结构体某字段做 iter_mut() 的循环，必须先把依赖的其他字段（如游标、索引）快照为局部变量；禁止在可变借用存续期间通过 self 读取或写入其他字段。（索引循环 + 每次现读可变状态字段：改写为迭代器时未先快照游标导致借用冲突） `R-rust-g9bd89b`
- [ ] 写 cfg 门控分支内的代码时，必须先确认该目标下调用的函数签名再决定是否转换，禁止凭猜测加 `as` 强转'保险'；改动的条件编译分支必须在 CI 覆盖的对应 target 上编译验证（cargo check --target / clippy --all-targets）。（cfg 门控分支里盲目 as 转换，类型错误只在 CI 的目标平台编译时暴露） `R-rust-g4e3edf`
- [ ] 写跨平台封装层的 Option 参数时，必须在入口处 unwrap_or_else 成单一明确默认值再分发，禁止把 None 原样透传给平台后端并依赖其各自解释。（Option 参数为 None 时各后端静默回落到平台原生行为，而不是文档承诺的默认值） `R-rust-g13bc60`
- [ ] 写有持久化产出的流程时，必须先把核心产出落库/提交，再把可失败的增强交付物作为后续更新附加；禁止把附属产出（补丁、附件、优化）与主产出捆绑成一个原子步骤或由同一角色在末尾一次性完成。（不要把持久化产出与附带交付物捆绑：记录先落库，修复后追加） `R-univ-g9a7aed`
- [ ] 写注释、文档和字符串文案时必须让拼写/重复词检查工具过一遍；禁止只靠肉眼校对非代码文本。（文档与注释中的拼写/重复词错别字） `R-univ-g20c385`
- [ ] 写 format!/panic!/expect 的参数时必须直接传值表达式，禁止手动加 & 取引用（宏会自动借用）。（错误消息 format! 中对借用引用取 & 引发不必要的借用嵌套） `R-rust-ge9ccd4`
- [ ] 给类型写构造/构建器入口时，禁止用 default/new/clone 等 Rust 惯例名做语义不同的固有方法；要实现就实现对应的 std trait（Default），否则换个明确的名字（如 opts()、builder()）。生成代码时优先使用类型本身的 Default 实现而非借道另一类型的方法。（自定义 default() 方法伪装构造语义，与 Default trait 约定冲突） `R-rust-gf30dbb`
- [ ] 写论文/设计文档时，所有核心术语必须用宏（如 \newcommand）单点定义，同一概念禁止在不同 section 出现两个名字；修改摘要中的主张时必须同步检查正文对应论证段落是否仍然成立。（论文摘要/引言措辞与系统术语不一致：改设计后未同步改稿） `R-univ-gd32df7`
- [ ] 在解析包含自由格式（未校验）ID 或数据且嵌入其中的自定义 scheme URL 时，必须从原始字符串中提取可变段，并且仅将 `new URL()` 用于 scheme/host/port/hash 校验；绝不要从 `url.pathname` 中读取数据，因为路径规范化会破坏任何逐字存储的 `.`/`..`/百分号编码值。当序列化器可能发出此类 ID 时，必须使用非平凡值（`"."`, `".."`, `"%2e"`）进行往返测试。（URL 解析器静默规范化掉 `.`/`..` 路径段，破坏自定义 scheme 中逐字存储的 ID 的往返（round-trip）） `R-univ-g51c26e`
- [ ] 写聚合/统计函数时必须先过滤无效值再计算，禁止遇到单个脏值就对整组提前返回 undefined；给现有行为补测试前必须先确认该行为与同模块兄弟实现的约定一致，禁止照抄实现写出"文档化 bug"的断言。（聚合函数遇脏数据应过滤跳过，而不是整体提前返回 undefined） `R-univ-gc12aa6`
- [ ] 写跨模块的哨兵 key/事件名/错误码匹配时，必须封装成生产与消费共用的单一方法或常量，禁止在消费方用裸字符串做逐字 == 比较；测试必须用生产方的真实构造函数造数据，禁止手工拼一个'理想形态'的值。（Sentinel feedback key 匹配时忽略命名空间前缀，导致 not_configured 判定在生产/消费两侧字符串不一致） `R-rust-g228ba7`
- [ ] 写自定义 scheme（non-special）的根 URL 时必须显式追加尾随 `/`（format!("{origin}/")），禁止依赖 Url::parse 对根地址自动补斜杠；同一 URL 格式必须由单一函数生成，禁止在各调用点重复硬编码字符串。（自定义(非 special) scheme 的根 URL 必须带尾随斜杠） `R-rust-gaef692`
- [ ] 写文档或 doc comment 时必须与依赖的实际主版本对齐，禁止硬编码旧主版本的官方文档 URL；升级依赖主版本时必须同时 grep 并更新所有版本化链接。（文档链接与生成产物指向过时的 v1 资料，升级后未同步更新） `R-univ-gb6e8b7`
- [ ] 写 Rust 文档示例时必须能用完整 crate 路径原样复制运行；禁止在标注 ```rust 的代码块里写未经 cargo test --doc 验证的内容，无法编译的必须显式标注 ignore。（未验证的文档示例代码与宏名拼写错误） `R-rust-g1dbf50`
- [ ] 写任何改动函数默认行为/分支逻辑的代码时，必须同步检查并更新其 doc comment 与 README 描述；禁止让注释保留已删除或已变更的行为描述。（文档注释描述已不存在的默认导出行为） `R-univ-ga7fb14`
- [ ] 写文档中的可执行命令示例时，必须逐字从真实运行成功过的命令复制，禁止凭记忆拼接包管理器前缀（如 npx + dlx、yarn + npm 混用）。（文档中示例命令误写 `npx dlx` 而非 `npx`） `R-univ-gadb81e`
- [ ] 写 FFI/跨进程/跨版本数据交换代码时必须通过对方声明的稳定封装层或显式版本化的 ABI 契约，禁止为省依赖而本地 #[repr(C)] 复制外部 crate 的内部结构；禁止在读取外部内存时用 from_utf8_unchecked / 直接指针偏移代替带校验的解析。（FFI 边界手工镜像外部结构体布局，绕过上游稳定的 FFI 抽象层） `R-rust-g690e9a`
- [ ] 解析输入/协议时，凡协议字段直接携带最终语义（如关联文本），必须优先使用该字段；禁止用本地映射表从底层编码反推语义。（从键码+修饰键推断字符而非使用协议上报的关联文本，导致 shift 组合字符映射错误） `R-univ-g778157`
- [ ] 写会内部调用 spawn/panic/日志等依赖调用位置的 API 的包装函数时，必须加 `#[track_caller]`（Rust）或显式透传调用点参数；禁止让诊断元信息静默指向库内部。（包装 spawn/回调的库函数缺少 #[track_caller] 导致调用方位置信息被吞掉） `R-rust-gbf7651`
- [ ] 修改函数签名、错误路径或返回语义时必须同步更新其 doc comment，禁止让注释描述已删除的行为；提交前应自查注释与实现是否一致。（Doc comment describes removed/changed API contract and contains typo） `R-rust-gf5d06c`
- [ ] 写 rustdoc link definition 时必须让标签与 target 指向同一实际条目并尽量省略消歧符；禁止用手写 URL 或错误路径绕开 intra-doc link 解析，禁止只靠 cargo test 验证文档改动。（rustdoc 链接定义写错目标（路径/条目类型不符或手写 URL 绕开校验）） `R-rust-g7d750d`
- [ ] 写 Rust crate 时，需要暴露某个类型必须用 `pub use` re-export 到顶层，禁止为方便而把内部模块提升为 `pub mod`；公开任何项前问一句『这是否是打算长期承诺的公共 API』。（不要顺手把 crate 内部模块改成 pub 以暴露内部类型） `R-rust-g3ae7dc`
- [ ] 写或改示例/测试代码时必须与主代码执行同样的 lint 标准，禁止留下未使用的 import 或「以备后用」的占位代码；提交前运行覆盖 --all-targets 的 linter。（示例/文档代码中的未使用 import 累积） `R-rust-g6c96a7`
- [ ] 写 package.json author、README 联系方式等元数据时，必须保持单一来源或全局一致；禁止在不同文件硬编码可变的事实性信息（邮箱、URL、版本号）的多份拷贝。（项目元数据中的联系邮箱过时且分散在多处文档） `R-univ-g0db57f`
- [ ] 写匹配 cfg 条件编译的枚举变体时，必须使用 `Variant { .. }` 形式；禁止假设变体在所有 target 下结构相同。修复此类错误后必须让 CI 至少编译所有支持的 target。（cfg-gated enum 变体带字段时，match 分支必须用 `{ .. }` 兜住字段） `R-rust-g7c2294`
- [ ] 写状态机/错误恢复逻辑时必须显式处理每一种动作/转移类型（尤其代表终态的 accept/error/return），禁止用 switch default 或哨兵值（0/-1/null）静默吞掉未处理的 case 或同时编码多种语义。（解析器错误恢复遗漏『接受输入』这一动作类型，导致 EOF 缺失 token 修复失效） `R-cpp-g559638`
- [ ] 写'状态/集合合并'类优化时，必须先枚举所有影响运行时行为的属性并把每个维度写成守卫条件，禁止只针对已报告的 bug 打补丁式地增加判断条件。（lex state 合并等价性判断遗漏 separator 维度导致空 token 抢占匹配） `R-rust-g6d0447`
- [ ] 写布尔标志聚合多种来源的属性时，必须改用枚举区分来源并逐一显式判定，禁止对任一来源直接假设默认值（如假设 token 非空）而不验证；为 DSL 写不变量校验时，必须覆盖所有能产生该不变量违例的构造路径，并补 fixture 级错误用例断言报错文本。（DSL 构造器对可产生空匹配的组合缺少前置校验，坏语法被静默接受） `R-rust-g67e04f`
- [ ] 写任何受格式化工具（rustfmt/gofmt/prettier 等）管理的代码时，必须只写内容不手工排版，并在提交前运行 `cargo fmt --check` 或等效本地检查；禁止依赖 CI 来发现格式问题。（手写格式化导致 CI 卡住：格式检查必须在本地跑 rustfmt，不要靠 CI 兜底） `R-rust-g14f547`
- [ ] 写错误分支时必须用 error!/warn! 级别记录，禁止在 Err/失败路径使用 debug!/trace!；import 日志宏时按用途导入全家桶而不是只 import debug!。（Error branches logged at debug level, silently swallowed in release） `R-rust-g57f970`
- [ ] 写 VHS/.tape 等演示 DSL 中的按键时必须核对目标 DSL 的键名大小写规范（VHS 要求 Ctrl+X 大写），禁止照抄代码里 keybinding 配置的写法。（VHS tape 中按键修饰符大小写写错导致演示快捷键失效） `R-univ-g6f0f1c`
- [ ] 写文档链接时必须引用稳定的 slug 标识符，禁止把带序号/排序值的文件名当作引用目标；在会重排编号的目录中新增文件时必须 grep 全仓库对旧编号的引用。（硬编码的编号示例文件链接在文件增删后失效） `R-univ-ge4b347`
- [ ] 写 Rust 代码时必须在提交/生成 diff 前运行 rustfmt（或项目等价格式化器）并以 `--check` 模式自检；禁止手工排版换行、缩进或双空格对齐。任何与功能无关的格式改动禁止混入功能 commit。（Rust 代码未跑 rustfmt 就提交，产生格式噪音 commit） `R-rust-g762a5a`
- [ ] 写多行字符串/代码生成模板时必须提交前运行项目的 formatter --check；禁止在 diff 中留下行尾空白或纯空白行。（手写生成代码模板里留下行尾空白导致 fmt 失败） `R-rust-g364f41`
- [ ] 写由多个布尔标志组合决定输出的逻辑时，必须按特征维度独立累积（if-push 后统一 join），禁止用 match/switch 穷举布尔元组；新增标志时禁止复制旧分支，必须重新核对特征间是否正交。（多布尔标志组合生成输出时，用 match 穷举布尔元组易漏分支且复制冗余） `R-univ-g5b04c7`
- [ ] 写 lint 抑制时必须用最小作用域（按 impl/函数级 allow），禁止把误报 workaround 提升到 crate 级或全局 allow；每个 workaround 必须注释上游 issue 链接和适用版本，便于工具链升级后删除。（工具链 lint 误报需要 workaround 时，必须限定最小作用域并注明 lint 版本边界） `R-rust-g6ba077`
- [ ] 写浮点表达式时必须优先保持数值舍入语义不变，禁止为消除 lint 警告把普通乘法/减法重写成 mul_add 等语义不同的 API；确认是误报的警告应显式 `#[allow]` 并注释原因，而不是改写代码。（不要为压 clippy 警告把乘法重写成 mul_add 而改变浮点运算语义） `R-rust-gf99ec2`
- [ ] 写 Display/to_string/序列化等'从内部结构生成文本'的实现时必须保证对解析器能接受的全部输入空间无 panic（未覆盖组合降级保守输出），禁止 unreachable!/unimplemented! 作为合法输入的兜底；同时必须配套 round-trip 或 property-based 测试覆盖枚举组合空间。（Display/渲染实现对未覆盖的枚举组合 panic，只在罕见输入下触发） `R-rust-gf856fc`
- [ ] 写 shell 脚本拼接文件路径时，必须先赋值给一个带语义命名的变量再复用，禁止在 if 判断和后续 stat/cat 等操作里各自内联拼写长路径；多个仅扩展名不同的文件路径尤其禁止复制粘贴后局部修改。（解析文件 mtime 时 stat 目标文件与实际校验/业务语义文件不一致） `R-univ-g0b8fe0`
- [ ] 写解析器/matcher 时必须优先采用规范定义的 unambiguous 规则（如 first-match、shortest-match），禁止为个别输入子集加'继续找更远匹配'的特例分支；当两个 token 形态不可区分时，禁止用贪心策略猜测意图。（贪心匹配闭合围栏导致相邻代码块被吞并——应遵循规范的 first-match 语义） `R-rust-g5a4144`
- [ ] 解决合并冲突时必须逐块判断两侧改动是否语义等价，等价的只保留一份；禁止机械地'两侧都保留'或重复粘贴整段代码。合并后必须检查同一文件内是否有重复的常量/函数/测试名。（合并冲突解决后未做去重，导致常量与回归测试被重复提交） `R-univ-gba6e54`
- [ ] 写字符串截断/切片时必须按字符（char boundary）操作或使用 is_char_boundary 校验边界，禁止对可能含非 ASCII 的文本直接用字节索引切片。（按字节索引切片 UTF-8 字符串导致 panic 或截断多字节字符） `R-rust-g63966a`
- [ ] 写多阶段共享可变排序/列表的 pipeline 时，必须定义明确的槽位所有权契约（哪些槽位默认只读、后段只能 additive 写哪些区间），禁止任何阶段无 gate 就驱逐或重建其他阶段的产出。（Pipeline 后段 rerank 阶段用驱逐式写覆盖前段已校准的 Top 槽位） `R-rust-g1f8fbd`
- [ ] 写 &str 切片/长度判断时必须使用 strip_suffix/strip_prefix/char_indices 等字符边界安全 API，或先用 is_ascii() 守卫；禁止把 s.len() 当字符数、禁止写 s[..len-k] 这类字节偏移切片假设输入是 ASCII。（对 &str 用字节索引/字节长度切片处理非 ASCII 输入，导致 UTF-8 边界 panic） `R-rust-g01ff15`
- [ ] 写 README 或任何 GitHub 渲染的 Markdown 时，禁止使用 <video>、<audio>、<canvas> 等非白名单 HTML 标签；需要展示动态内容一律用 GIF 或外链。（GitHub README 不支持 HTML5 <video> 标签） `R-univ-gf9aebf`
- [ ] 写「把代码/结构化内容嵌入 LLM 提示词」的代码时，必须用带语言标签的围栏（或等效分隔符）明确边界；禁止裸插值代码片段到 prompt 模板里。（LLM 提示中嵌入代码片段未加语言围栏，导致下游模型解析质量下降） `R-univ-g763c3e`
- [ ] 解析结构化文本（URL、cookie、头）时必须使用内建解析器（如 URLSearchParams）或逐段找第一个分隔符，禁止对整串做全局 replace 再拼成 JSON 字符串交给 JSON.parse。（不要用正则+JSON.parse 手工拼接解析查询串） `R-univ-g7c10ab`
- [ ] 写解析/格式化类工具函数时，必须在入口对 null 和 undefined 做显式降级处理，并为每种空态写守卫测试；禁止用 arguments.length 或仅省参默认值作为唯一空态判断。（工具函数对 null/undefined 入参缺少防御校验，导致上游空值直接抛错） `R-univ-ge736ed`
- [ ] 写 API 封装/转发层时必须原样透传参数对象，或显式声明每个被挑选字段的来源契约；禁止凭主观假设解构调用方的数据形状后只传子字段。（API 封装层错误丢弃参数对象结构，只透传内部字段导致过滤参数静默丢失） `R-univ-g2e00eb`
- [ ] 在既有 if/else 链中新增互斥分支时，必须使用 `} else if (...)`，禁止写成 `} if (...)`；凡分支语义互斥（如按 mode/枚举值分发）一律走单一 if/else-if/else 链。（手写 if-else 分支链时漏写 else 导致多个条件同时执行） `R-univ-gdebb7c`
- [ ] 生成多步指令序列时，必须先判断输出寄存器是否与任一输入寄存器别名；只要序列存在'读 src 后写 dest'的顺序，禁止让 dest 直接复用输入寄存器，应先拷贝 src 到 scratch 或为 dest 分配独立临时寄存器。（多操作数指令中 dest 允许与 src 寄存器别名时，先写 dest 会破坏仍要读取的输入） `R-rust-g8b6668`
- [ ] 写跨 FFI/运行时边界的错误传播时，必须使用接收方可识别还原的包装类型（如 Trap::user），禁止依赖默认的字符串化转换（JsValue::from / to_string / Display）。系统中若已有一条保真的错误路径，新增路径必须复用同一个包装 helper，禁止另起转换。（跨语言边界抛错时丢失类型化错误，只传字符串导致 downcast 失败） `R-rust-g4c42b1`
- [ ] 写长期存在的内容/文档时，禁止硬编码有 TTL 的外部 URL（活动邀请、临时链接、带 token/参数的分享链接）；必须引用集中定义的常量，并在 CI 中加入定期外链可达性检查。（Markdown 文档中硬编码易失效的外部链接（Discord 邀请/事件链接）） `R-univ-g7be39b`
- [ ] 写文档/博文时，凡引用仓库文件必须用 commit SHA permalink，凡引用可能迁移的第三方页面必须附 web.archive.org 快照；禁止在冻结的历史内容里硬编码指向 main 分支、站点锚点或裸 http:// 的活链接。CI 中必须配置 link check 脚本。（历史文档中的可变链接未固化为 permalink/存档副本，且缺少自动链接检查） `R-univ-gb8e518`
- [ ] 写 use 语句时必须从模块的公共 API/facade 导入，禁止直接 import 实现模块内部的函数，尤其当该函数涉及校验或安全语义时。（从错误模块引用辅助函数：绕过统一入口导致校验语义漂移） `R-rust-g4fdf86`
- [ ] 写 use std::os::unix::* / std::os::windows::* 等平台专属导入时必须加 #[cfg(target_family)]（或 #[cfg(unix)]）条件编译，禁止无条件引入任何平台限定路径。（平台专属 trait 导入缺少条件编译，导致跨平台编译失败） `R-rust-g88e8b1`
- [ ] 写从 GUI 应用/后台服务派生子进程的代码时，必须在所有平台上显式控制子进程的窗口行为（Windows 用 creation_flags(CREATE_NO_WINDOW)），禁止裸用 Command::spawn 并依赖 OS 默认终端分配。（Windows 后台子进程未设 CREATE_NO_WINDOW 导致弹出控制台窗口并被粗暴终止） `R-rust-g9c090c`
- [ ] 写跨模块/跨线程的消息参数、回调标志位时必须先查发送方的约定（极性、非零含义）并在接收处用具名常量和注释固化；禁止凭"非零=TRUE=成功"的直觉用裸三目翻译 LPARAM/WPARAM 这类无类型整数。（Windows 消息 lParam 布尔语义反转：取消标志被当成功处理） `R-cpp-g9e36d3`
- [ ] 写消费动态队列/缓冲区的代码时，必须用 while + shift/pop（或先 splice 取快照）逐条取出，禁止用索引 for 循环遍历一个在遍历中或跨调用间会被增删的共享集合。（异步增量加载用索引遍历消费队列，重复渲染已处理的节点） `R-univ-g1ac289`
- [ ] 写 Rust 循环并把循环变量传给函数时，必须确认目标参数类型，已有引用就不要再取 &；项目启用 -D warnings 时，必须在提交前本地运行与 CI 完全相同的 clippy 命令，禁止只跑 cargo test/build 就提交。（循环变量多余借用导致 Clippy -D warnings 下 CI 失败） `R-rust-gc97e71`
- [ ] 写循环体调用时，禁止对本身已是引用的循环变量再取 `&`；提交前必须运行 `cargo clippy -- -D warnings` 而不是只跑 `cargo build`。（循环中传引用变量给期望值所有权的迭代器，多余 & 触发 Clippy needless_borrow） `R-rust-g9b2253`
- [ ] 写手动 FFI/COM 资源的枚举循环时，必须在每次迭代作用域内用 RAII 守卫（VariantClear/Release 等）包裹原始资源，禁止把清理挂在派生指针的 clone 上或留给下一次覆盖；枚举终止条件必须以实际取回数量（pceltfetch==0）为准，禁止信任远端 API 返回的 Count()。（FFI 枚举循环中手动管理的 VARIANT/COM 资源未按迭代逐一清理，且按预估次数而非取回次数循环） `R-rust-ga3cd4e`
- [ ] 写 Rust 方法时，默认不加 const fn，只有存在真实的 const 上下文调用需求时才标注；禁止把 const 当作'更优'的装饰给 getter 批量添加。（过度标注 const fn：把实现细节锁死成 API 承诺） `R-rust-g10b996`
- [ ] 写 Rust 代码时必须在 CI 里开启 `cargo clippy -D warnings` 作为门禁，禁止把 lint 修复堆积成一次性批量 commit。（忽略 clippy lint 让代码风格噪音长期堆积） `R-rust-g525f59`
- [ ] 写调用第三方/本仓库 crate 的代码时必须先核对目标函数/结构的真实签名（读源码或文档），禁止按记忆或常见模式脑补 API。示例代码也必须过 cargo check，不得因'只是 demo'跳过编译验证。（示例代码凭想象调用不存在的库 API（错误签名/静态方法 vs 实例方法）） `R-rust-g30062f`
- [ ] 给对象 X（或其所属 manager）注册回调/闭包时，禁止在闭包内强捕获 X 自身，必须先 downgrade/WeakRef/[weak] 捕获并在回调内 upgrade。涉及引用计数体系（GObject、Rc、Swift ARC）时，任何被注册的回调都要先问：捕获了谁？它是不是注册目标的拥有者？（对象在自己的回调/信号处理器中被强捕获，形成自引用所有权环导致泄漏） `R-cpp-g693db1`
- [ ] 解决 merge conflict 时必须逐个成员做语义合并而不是整块接受一侧；凡改动含 override/方法定义的冲突，解决后必须先编译通过才能提交。（合并冲突解决后遗留重复的 WebViewClient 回调 override） `R-kotlin-gec4d47`
- [ ] 写任何'向系统/运行时/外部宿主注册回调或对象'的代码时，必须同时给出配对的注销路径并在宿主销毁之前执行；系统持有的回调禁止用强引用（Rc/Box/Arc）持有，必须用 Weak 并在触发时 upgrade，使最坏情况泄漏的是空壳而非携带业务数据的闭包。（向系统/外部服务注册的资源必须在析构前显式注销，且回调应持弱引用） `R-cpp-g84fcca`
- [ ] 写 Drop/析构/finally 清理逻辑时必须先确认每个被释放的资源是自己创建的还是外部传入的，对非拥有的资源禁止调用 destroy/free/close；把资源状态重构进新结构体时必须同时迁移并保留所有权判断分支。（Drop 实现销毁了不属于自己的外部资源（所有权丢失导致 XDestroyWindow 外部窗口）） `R-cpp-g2b9ed0`
- [ ] 写代码生成/翻译逻辑时，必须对每个被翻译操作做可支持性检查，编译期已知运行时必失败时禁止生成代码块，必须降级为注释或显式诊断；复用已有的降级约定而不是为每个新路径重写无条件分支。（代码生成器对不支持的语义必须降级为注释而非生成注定失败的代码） `R-rust-ga6012c`
- [ ] 写基于输入的启发式/语义判断（大小写、字符类、转义检测）时，必须在归一化、展开、转义等变换之前的原始输入上执行；禁止把编译后或派生出的表示当作判断依据。（智能大小写检测应作用于原始输入而非归一化后的模式） `R-rust-gf08bdd`
- [ ] 写文档或注释引用外部资源 URL 时，必须配 CI 链接检查；禁止把不受本仓库控制的第三方域名当作永久链接硬编码而无人守护。（文档硬编码第三方项目域名，域名迁移后链接集体失效） `R-univ-g351643`
- [ ] 在 Rust 表达式位置（match 臂、闭包体、函数尾表达式）调用声明宏时，必须用显式 `{ ...; }` 块包裹宏调用；禁止依赖宏展开后的'裸调用'直接充当尾表达式。（宏在表达式位置带尾分号：把表达式语句化导致类型/期望不匹配） `R-rust-g1c0635`
- [ ] 写 #[cfg(...)] 平台分支时必须把分支用到的所有局部变量、辅助函数、依赖一起放进同一 cfg 作用域（块或 cfg 标注的函数）；禁止让平台专属代码在非目标平台编译成 dead_code 而不处理。CI 禁止只构建单一平台。（平台条件编译代码在另一平台上产生警告，暴露跨平台代码从未被非目标平台编译验证） `R-rust-g247035`
- [ ] 写跨平台 Rust 时，use 导入必须与它的使用点处于相同 #[cfg] 条件下；禁止在单一平台上开发后跳过其他 target 的编译检查就合入，禁止用无注释的 #[allow(dead_code)] 压制警告。（导入与辅助函数只在单一平台编译，其他平台修复/验证时才暴露） `R-rust-g1450cc`
- [ ] 写 Tauri（或任何基于宏注册字符串路由的 IPC/命令系统）时必须保证 generate_handler! 里的名字与 #[tauri::command] 函数名逐字相同；禁止为'避免命名冲突'而发明一个从未定义过的 _cmd 后缀标识符去注册。（Tauri invoke_handler 注册名与 #[tauri::command] 函数名不一致导致前端 invoke 全部失败） `R-rust-g553b6d`
- [ ] 在 Rust 中写 const/static 关联常量的引用类型时必须显式写 &'static str（及对应生命周期），禁止依赖编译器隐式省略生命周期。（Rust 关联常量的类型必须显式标注 'static 生命周期） `R-rust-gdfa068`
- [ ] 写带 #[cfg(feature)] 门控代码的文件时，必须在每个 feature 组合下编译验证（cargo hack / cargo check --each-feature），禁止把仅被门控代码使用的类型放在文件顶层无条件 use 里；优先在使用点写全限定路径或用 cfg 门控导入。（模块顶层 use 在 feature-gate 下产生未使用导入警告，应内联全限定路径） `R-rust-g74b630`
- [ ] 写文档或 UI 中的外部链接时必须收敛到单一域名常量/配置，禁止在多处硬编码指向其他项目内部路径的完整 URL；改域名时必须用 link-checker CI 全量验证，禁止只靠肉眼 review。（文档/示例硬编码外链指向已迁移域名，形成静默死链） `R-univ-g4af248`
- [ ] 写注释时必须只解释代码无法自表达的'为什么'或不变量，禁止复述实现步骤、禁止保留'以前如何如何'的历史叙述（交给 git）。（Comments narrating code should be trimmed to explain the non-obvious invariant only） `R-univ-gc9d9a6`
- [ ] 写 lint/静态分析规则时必须按 source_type/dialect 区分语义，并对预处理或编译期会移动、改写代码的构造（mixin、宏、模板）建模展开后的真实归属；禁止在单一语言视角下把'当前语法树位置不合法'直接判为用户错误。修复遍历逻辑时必须让遍历方向和终止条件与规则的声明语义一致，禁止无边界地 ancestors() 全程爬升。（linter-rule-missing-superset-language-semantics） `R-rust-gef0461`
- [ ] 写 .lock() 时必须先确认目标锁类型的返回值（Result 还是 Guard），禁止凭 std::sync::Mutex 的习惯盲目追加 .unwrap()。（Mutex lock 惯性写 unwrap：把 std::sync 的 API 记忆套到 parking_lot 等无 Result 的锁上） `R-rust-g6dc93c`
- [ ] 修改公共 API 签名时必须同步更新并编译所有 examples/与文档示例；禁止只跑主 crate 测试就提交 API 变更。（API 变更后 examples 未同步更新，示例代码长期处于无法编译的漂移状态） `R-rust-gc82584`
- [ ] 写读取环境变量的代码时必须用 *_os() 系列（vars_os/var_os）并显式处理非 UTF-8 条目，禁止对 env::vars()/env::var() 的结果做隐式 unwrap 或 panic 路径；环境变量属于不可信外部输入，不得假设其编码合法。（env::vars() 在遇到非 UTF-8 环境变量时 panic，导致含非 ASCII 路径的进程启动即崩） `R-rust-gdbf0be`
- [ ] 写 match 上游 0.x crate 的公开 enum 时必须包含通配兜底分支（或升级时同步补齐新增变体）；禁止假设依赖升级只改版本号而不破坏 API，升级 commit 必须附带能触发受影响代码路径的编译/CI 验证。（依赖升级后枚举变体改名/新增导致 match 不 exhaustive、常量名变更破坏编译） `R-rust-g2bfc99`
- [ ] 写校验/分类用的正则或白名单时，必须从规范（RFC/官方文档）拷贝合法字符全集或直接用成熟校验库，禁止凭记忆手写'显然合法'的字符子集；每个格式判定必须配含边缘合法字符（如 . + _ - %）及至少一条反例的黄金样例测试。（手写校验正则凭记忆从简：email 本地部分漏掉 . _ + - % 等规范合法字符，被静默误判为纯文本） `R-rust-ga70e48`
- [ ] 写 printf/PyErr_Format 等变参格式化时必须让格式符与实参类型精确匹配（size_t 用 %zu，指针用 %p），禁止用 %d 兜底；必须保持 -Wformat 类编译警告开启且零容忍。（printf 格式符与实参类型不匹配：用 %d 打印 size_t） `R-cpp-g589ede`
- [ ] 解析 ELF/Mach-O/PE 等二进制格式时，必须明确区分文件坐标（offset/filesz）与内存坐标（vaddr/memsz）两套字段，运行时寻址一律用内存视图字段；禁止对不可信的二进制字段值做裸 `+` 指针运算，必须用 checked_add/wrapping_add 并处理溢出分支。（解析 ELF/二进制结构时混用文件偏移与内存虚拟地址） `R-cpp-gad9be5`
- [ ] 写 From<T> for Error 时必须先确认 T 是否为 Infallible/Never 的别名；若是，禁止用包装成 Other 的通用转换，必须写 `match e {}` 表达不可达。（对 Infallible/Never 类型的错误值不要包成 Other，应写 match e {}） `R-rust-g253de8`
- [ ] 写 #[cfg(...)] 门控 async 方法时，必须先核对方法体内所有被调用函数是否有相同的 cfg 门控，并保持同一 impl 块内条件完全一致；禁止凭'这个方法看起来是 async'直觉单独打 cfg 或遗漏 cfg。（特征门控放错位置：cfg 挂在依赖 async 运行时的方法上，导致非 async 构建暴露无法编译的 trait 方法、async 构建反而漏掉 async 方法） `R-rust-gb813a6`
- [ ] 在 Rust doc comment、README 或任何 markdown 中写类型或代码引用时，必须用反引号包裹（如 `&[u8]`）；禁止用 \[ \] 转义方括号来规避 markdown 解析。（Rust doc comment 中的类型引用缺少反引号导致 rustdoc 渲染损坏） `R-rust-g80be43`
- [ ] 写 rustdoc 时，同一文档块内出现同名但不同路径的类型必须使用完整路径链接，禁止只用短名加一条自定义 link 定义；改 API 路径后必须同步更新 doc link 定义。（Doc links resolved to wrong item when two types share the same name (RandomState)） `R-rust-g2b74e7`
- [ ] 写 pub 字段或导出 API 时必须给出完整准确的文档注释并消掉所有 FIXME/TODO；禁止带着占位注释合入实现代码。（文档注释遗留 FIXME 占位符，字段语义未随实现更新） `R-rust-gcc0987`
- [ ] 写 match/if-let 模式匹配时必须意识到绑定变量的借用状态由匹配 ergonomics 决定，传参前先确认类型，禁止对已是引用的绑定再取 &。（match 模式绑定的引用已经存在，多加 & 只是无谓克隆） `R-rust-g70a75d`
- [ ] 写 unsafe 代码访问 static mut 时必须先用 ptr::addr_of_mut! 构造裸指针再解引用，禁止直接写 &mut STATIC 或 &STATIC 形式的引用。（对 static mut 直接取引用产生 aliasing 引用，需用 addr_of_mut! 构造裸指针再解引用） `R-rust-g9308ef`
- [ ] 写移动/重命名文件或目录的改动时，必须同步 grep 全仓所有旧路径字符串（含 docs、docstring、注释）并全部更新；禁止认为'只是文档/注释'而跳过检查。（文档/注释中的文件路径引用在目录重构后未同步更新） `R-univ-ga13ebc`
- [ ] 处理 lint/clippy 警告时，必须先判断该警告是否触及语义或契约，涉及生命周期、并发、 unsafe 的提示要么保留并 #[allow] 并注释原因，要么由人确认；禁止为了让 CI 变绿而机械照改 lint 建议。（为消 clippy 警告而删显式生命周期标注，掩盖真实的借用意图） `R-rust-g50555d`
- [ ] 写文档注释内的 [`Item`] intra-doc 链接时必须确认目标存在；重命名/删除任何公开 API 时必须同时 grep 并更新所有引用它的 doc link。（重构 API 后未同步更新文档中的 intra-doc 链接） `R-rust-g2c2acc`
- [ ] 写多因子缩放/权重计算时，必须先把每个 Option/可空输入提前解构为显式标量（unwrap_or 固定默认值），再在同一处集中按固定顺序相乘；禁止在 map 闭包内混入部分因子后再对 Option 直接下标访问 [0]/[1]。（scale_factor 在 map 内部乘 video 缩放后 panic：Option 索引 [0]/[1] 假定 always-some） `R-rust-g23494a`
- [ ] 写 addr_of!/addr_of_mut!（以及其他依赖重导出的宏）时必须写全限定路径（如 core::ptr::addr_of!），禁止依赖 prelude 隐式汇入。（裸 addr_of!/addr_of_mut! 依赖 prelude 汇入，编译配置一变就失效） `R-rust-gdb3f82`
- [ ] 写包装/门面方法时必须显式调用并委托到内部被包装对象的同名操作，禁止只复制签名不复制调用；禁止在包装层用'记录日志后返回原 Result'的方式处理错误——要么用 ? 传播，要么明确标注 TODO。（包装方法漏掉底层调用：emu.mem_write 从未真正写入 unicorn） `R-rust-g9f0867`
- [ ] 写 trait 库或序列化框架时必须为每个可选 feature 建立编译期守卫测试验证对应类型实现了目标 trait；禁止只靠人工记忆维护类型覆盖清单。（新类型接入 trait 体系时遗漏外部 crate 类型的 impl 覆盖） `R-rust-gf77054`
- [ ] 写 doc comment 时禁止手抄函数签名的泛型/参数清单，必须用链接或泛化描述；修改函数签名时必须把同处的 doc comment 一并更新，禁止只改代码不动注释。（API 签名变更后 doc comment 未同步更新） `R-rust-gef95ef`
- [ ] 写把 string_view/span 的 data() 传给任何要求 NUL 结尾的 C 接口（stoll、atoi、printf %s、C 库 API）的代码时，必须先拷贝成容器或改用带长度的 API（如 std::from_chars）；禁止假设 view::data() 以 '\0' 结尾。（把 std::string_view/wstring_view::data() 当 C 字符串传给要求 null 结尾的 API） `R-cpp-g80de71`
- [ ] 写注释时必须保证条件连词（if/when/unless）拼写正确，因为 of/for 等 '合法单词型' typo 拼写检查抓不到；提交前重读一遍与代码逻辑对照。（注释拼写错误：of → if 改变语义的 typo） `R-univ-g3db1f2`
- [ ] 写路径拼接/展示时必须依赖 Path API 自身的分隔符约定（join、Display），禁止手动在格式串里补 '/' 或 '\\'。（手动拼接路径时预置分隔符导致双斜杠） `R-rust-gb96b46`
- [ ] 写类型转换时，禁止用 try_into().unwrap() 仅为了让编译通过；遇到 Deref 目标缺少方法时，必须修正 Deref 目标类型、补 DerefMut 或直接访问内部字段。生成 unwrap/expect 前必须自问：这个转换失败在什么输入下会发生？（用 try_into().unwrap() 绕过 Deref 目标类型不匹配，而不是修正 Deref/直接用原生方法） `R-rust-g90d509`
- [ ] 写 rustdoc intra-doc 链接时必须使用 item 的规范公开路径，禁止凭记忆硬编码带模块前缀的旧路径；改 API 路径或 re-export 时必须同步更新文档链接并在 CI 跑 cargo doc。（intra-doc link path must match actual module path） `R-rust-g037fd1`
- [ ] 写高度对称的成对模块（sender/receiver、client/server、producer/consumer）时，必须在生成完一份后逐字段核对另一份中每个结构体字段引用是否翻转，禁止直接复制后只改部分引用；条件判断与后续操作必须引用同一角色字段。（对称结构中复制粘贴导致 sender/receiver 角色互换） `R-rust-gbed455`
- [ ] 写平台 API 时必须使用按 target 条件导出的常量/类型别名（如 winapi 的 CONTEXT_FULL、IMAGE_FILE_MACHINE_*），禁止硬编码某单一架构的十六进制魔数或常量；涉及架构相关寄存器/布局的代码必须至少在一个非 x86_64 目标上编译并在 CI 矩阵中测试。（Windows 上下文/栈回退常量按 AMD64 硬编码，ARM64 上静默退化为单帧） `R-rust-gfb6da7`
- [ ] 写 FFI 错误码封装时必须把裸整型映射为带官方常量名的枚举并集中处理符号约定，禁止用 catch-all 分支把未知错误码吞成默认值。（封装 FFI 错误码时丢弃符号位并笼统包装，导致诊断信息退化） `R-rust-gcbbc21`
- [ ] 写供外部 match 的'可能扩展'枚举时，必须用 inhabited 但无法构造的包装类型（而非空 enum）承载 non-exhaustive 哨兵，并用 compile_fail doctest 在每种 feature 组合下锁死'用户穷尽 match 必然编译失败'这一契约；禁止让 non-exhaustive 语义依赖用户复制文档里的 match *x {} 写法，禁止只在单一 feature 组合下验证此类契约。（公开枚举用空类型变量做 non-exhaustive 时，feature 组合会让用户侧 match 再次漏掉变体） `R-rust-g89f7ac`
- [ ] 写依赖第三方库行为时禁止引用其 __private/内部模块或用类型名字符串匹配其内部类型；必须通过公开 API 构造运行时探针（TypeId、派生路径复现）来识别，并配守卫测试使上游升级时显式失败。（依赖上游 crate 私有类型细节导致升级即坏） `R-rust-g12463d`
- [ ] 写 Rust doc 注释时必须使用 rustdoc 标准 section 头（# Examples / # Panics / # Errors / # Safety），禁止自造标题如 # Failure 或 # Exceptions。（Rust doc 注释需用标准 section 头（# Errors / # Panics），而非自造的 # Failure） `R-rust-g8e1a14`
- [ ] 写框架注册的 dunder/slot 实现时必须用 Self 做 downcast、保持 slot 声明的返回签名，禁止抽成改变签名的 helper。写 cfg 平台条件编译代码时必须意识到它本地不编译，禁止只在本地跑通就提交。（Dunder 方法注册时用具体类型做 downcast 和返回签名叫 helper，偏离 slot ABI） `R-rust-gc9cf17`
- [ ] 写依赖冲突 workaround 时必须绑定可追踪的失效条件（issue 链接、CI 检查或升级测试），禁止只用注释承诺'以后改回来'；上游修复落地时禁止保留过期的版本 pin。（用版本上界 `<x.y.z` 钉住传递依赖是过期补丁，应随上游升级及时移除） `R-rust-ga57236`
- [ ] 处理可能多形态的外部输入（JSON Value、配置、动态数据）时，必须用穷举 match 显式区分『为空』『形态不符』『形态匹配』三种情况，禁止用不带 else 的 if-let 解构让形态不符静默变成空处理；形态不符时必须给出符合语义的降级产物或显式报错。（flatten 非 object 输入被静默丢弃：pattern match 失败当成空成功处理） `R-rust-ga6e8ba`
- [ ] 写从相邻分支复制的代码时必须把所有标识符（变量名、字段名）按新分支语义重命名；禁止保留与实际类型或用途矛盾的旧名字。（复制粘贴分支后变量名与类型/语义不符，仅误导阅读不改行为） `R-rust-gbd9ab5`
- [ ] 写 Dockerfile 时每一条要执行的命令必须以 RUN（或 COPY/ENV 等指令关键字）开头，禁止裸写 shell 命令；生成后应做一次'docker build'级别的验证而不是只验证本机环境。（Dockerfile 中安装命令漏写 RUN 前缀） `R-univ-g48276a`
- [ ] 写迭代器适配器（any/map/filter/all 等）时，若闭包体只是把参数原样传给单个函数，必须直接传函数名；禁止写 `|x| f(x)` 形式的冗余闭包。（闭包只是包装单函数调用时应直接传函数名） `R-rust-g3ac317`
- [ ] 写库代码时禁止在隐式执行的启动路径里用 unwrap()/expect() 运行非核心副作用（代码生成、缓存写入、日志文件创建），必须返回 Result 或降级为日志；禁止为副作用提供隐式默认路径或默认开启，必须由用户显式 opt-in。（库内部隐式副作用（自动导出文件）导致在只读/受限环境（Android）启动即崩溃） `R-rust-g843dd4`
- [ ] 写 doc comment 内联链接时必须指向当前真实存在的项，跨 crate/外部目标用完整 URL；禁止凭记忆写 `fn@...` 路径且不跑 rustdoc 校验。（文档注释中的内联链接引用不存在的 API 项或使用会腐烂的短路径） `R-rust-gae6486`
- [ ] 写注释和 docstring 时必须按发音选择 a/an（如 "a signed"、"an allocation"），并把注释当作需要校对的一等公民；禁止认为注释不影响编译就可以不检查语言正确性。（Docs written without proofreading: 'an signed' grammar slips persist in merged code） `R-univ-g5bfba7`
- [ ] 写 Rust doc comment 的 intra-doc link 时必须用可解析路径（Self::item、Type::item 或 crate::path），禁止对关联项用裸标识符；库 crate 必须在 CI 中启用 rustdoc::broken_intra_doc_links 检查。（Doc intra-doc link must resolve: use path-qualified or Self:: links for associated items） `R-rust-g002145`
- [ ] 写校验/不变量检查时必须无条件一致，禁止用 is_first、index==0 等位置标志为特定调用路径开豁免；写测试时禁止只 assert is_err()，必须断言具体错误变体和消息。（特殊分支豁免（is_first 跳过校验）掩盖了本应统一的错误处理） `R-rust-g4c0d45`
- [ ] 写代码生成器/模板输出 X 语言代码时，必须按 X 语言的 idioms（如 TS 用 ===）审查生成结果，禁止把宿主语言的等价写法直接套用到目标语言。（生成 TypeScript 代码时用 == 而非 ===，靠宽松相等掩盖类型语义） `R-rust-g7e2d09`
- [ ] 写条件分支时必须用 if/else 表达条件语义，禁止用 `.then(...).unwrap_or_default()` 这类 Option 组合子把布尔条件伪装成 Option 链条；组合子只留给值本身就是 Optional 的场景。（用 bool.then().unwrap_or_default() 模拟 if/else 牺牲可读性） `R-rust-ga29c08`
- [ ] 写多阶段数据变换管线时，必须把'保护性约束'（如槽位锁定）提升为共享上下文里的显式契约，让每个后置阶段入口统一检查，禁止让某个阶段的锁只存活在局部变量里；写位置卫语句时用 `pos <= slot` 这类区间语义，禁止只比较相等。（多阶段排序管线中，后置变异阶段可覆盖前置阶段的 Slot-0 锁定，守卫条件各自为政） `R-rust-g72e702`
- [ ] 写文档注释中的外部 URL 时，必须先在同仓库内搜索是否已有指向同一站点的链接并沿用其风格；禁止凭记忆手写站点的路由路径而不做可达性验证。（文档中的硬编码外链未随站点信息架构更新而失效） `R-rust-g3a4bf3`


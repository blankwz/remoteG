# rd-ssh

供桌面程序复用的系统OpenSSH适配层，无Tauri、窗口、被控核心或Win32依赖。

| 场景 | 来源 | 执行端 | 生效时机 | 模块 |
|---|---|---|---|---|
| GUI密码登录、流式上传及远程命令 | OpenSSH `SSH_ASKPASS_REQUIRE=force` | 控制端启动本机ssh，命令在服务器执行 | 用户核对主机身份后，本次连接 | `Connection`、`askpass.rs` |
| 首次/已知/变化的主机身份 | OpenSSH keyscan/keygen、known_hosts | 控制端 | 发送登录凭据前 | `inspect_host`、`HostPin` |
| 共享SSH传输底座 | 项目独立封装 | 任意桌面宿主 | 显式调用 | `run_command`、`Connection::run` |

宿主在进入GUI或runtime之前调用 `try_askpass_main()`；返回 `Some(code)` 时直接退出。这样宿主自己的可执行文件可作为OpenSSH辅助程序，无需另装脚本或辅助包。另提供独立 `rd-ssh-askpass` 二进制供其他宿主及测试使用。

密码不放入argv、环境变量或文件。环境变量只携带随机令牌和本机回环地址；辅助程序鉴权后从本次连接的内存通道读取密码，仅回答登录密码提示，拒绝主机确认、私钥口令、改密码和验证码提示。后台任务随连接释放，密码由zeroize容器持有。stdout/stderr返回宿主前替换密码文本；不要在宿主另行记录原始请求。

调用流程：

1. `inspect_host(host, port, known_files)` 返回选定公钥、SHA256指纹及new/known/changed；支持OpenSSH散列known_hosts查询，撤销公钥拒绝连接。
2. 已知匹配密钥可继续；新/变化密钥必须由宿主展示并让用户核对。`ssh-keyscan`本身不证明服务器可信。
3. 用该公钥创建 `Connection`。临时known_hosts仅包含它，ssh使用严格检查并限定该密钥类型；即使扫描后服务器换钥，也会在密码认证前失败。
4. 密码用 `Some(password)`，密钥/ssh-agent用 `None`；`run`接受可选私钥路径、绑定IP、远程命令、stdin字节和超时。
5. 已认证的命令成功后可调用 `remember_host`，原子保存宿主管理的主机记录。此模块不改用户 `~/.ssh/known_hosts`。

stdin/stdout/stderr并行处理，避免上传与日志互相堵塞。输出每路最多2MiB，超时/输出超限会终止并回收本地ssh进程。终止本地连接不能保证撤销已在远端执行的命令，宿主需要检查部署状态。

当前依赖系统的ssh、ssh-keyscan、ssh-keygen，实测Windows OpenSSH 9.5p1；macOS/Linux走相同接口但仍需本机验收。移动端没有系统OpenSSH时返回不可用，不宣称移动SSH部署已完成。

规范参考：[OpenSSH ssh](https://man.openbsd.org/ssh.1)、[ssh_config](https://man.openbsd.org/ssh_config)、[ssh-keyscan](https://man.openbsd.org/ssh-keyscan)。

回归命令及真实服务fixture见 [SSH部署验证报告](../../09_test/2026-12-04-SSH密码部署验证.md)。

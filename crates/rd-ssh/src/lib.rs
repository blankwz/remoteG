//! Reusable system-OpenSSH transport: pinned host identity, in-memory askpass,
//! bounded subprocess I/O and cancellation. No Tauri or platform UI dependency.
mod askpass;
mod host;
pub use sb_svc_ssh;
pub use askpass::try_askpass_main;
use askpass::PasswordBroker;
pub use host::{inspect_host, remember_host, HostInspection, HostKey, HostPin};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    process::Command,
};

pub(crate) fn hidden(command: &mut Command) {
    command.kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
}

pub struct Output {
    pub success: bool,
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

async fn read_bounded(mut stream: impl AsyncRead + Unpin) -> Result<Vec<u8>, String> {
    let mut result = Vec::new();
    let mut buffer = [0; 8192];
    loop {
        let count = stream.read(&mut buffer).await.map_err(|e| e.to_string())?;
        if count == 0 {
            return Ok(result);
        }
        if result.len() + count > 2 * 1024 * 1024 {
            return Err("SSH输出超过2MiB，请在服务器检查日志".into());
        }
        result.extend_from_slice(&buffer[..count]);
    }
}

/// Concurrent stdin/stdout/stderr avoids deadlock during streamed uploads.
pub async fn run_command(
    mut command: Command,
    input: &[u8],
    timeout: Duration,
) -> Result<Output, String> {
    hidden(&mut command);
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动SSH工具失败：{e}"))?;
    let mut stdin = child.stdin.take().ok_or("SSH stdin不可用")?;
    let stdout = child.stdout.take().ok_or("SSH stdout不可用")?;
    let stderr = child.stderr.take().ok_or("SSH stderr不可用")?;
    let result = tokio::time::timeout(timeout, async {
        tokio::try_join!(
            async {
                let written = stdin.write_all(input).await;
                drop(stdin);
                Ok::<_, String>(written.map_err(|e| e.to_string()))
            },
            read_bounded(stdout),
            read_bounded(stderr),
            async { child.wait().await.map_err(|e| e.to_string()) }
        )
    })
    .await;
    match result {
        Ok(Ok((written, stdout, stderr, status))) => {
            if status.success() {
                written.map_err(|e| format!("SSH输入上传中断：{e}"))?;
            }
            Ok(Output {
                success: status.success(),
                code: status.code(),
                stdout: String::from_utf8_lossy(&stdout).into_owned(),
                stderr: String::from_utf8_lossy(&stderr).into_owned(),
            })
        }
        failure => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            Err(match failure {
                Err(_) => "SSH操作超时，已停止本地SSH进程；远端状态请重新检查".into(),
                Ok(Err(e)) => format!("SSH通信失败：{e}"),
                _ => unreachable!(),
            })
        }
    }
}

pub struct Connection {
    host: String,
    port: u16,
    user: String,
    pin: HostPin,
    password: Option<PasswordBroker>,
}
impl Connection {
    /// `key` must come from the host identity shown/approved by the caller.
    pub async fn new(
        host: &str,
        port: u16,
        user: &str,
        key: HostKey,
        password: Option<String>,
        helper: &Path,
    ) -> Result<Self, String> {
        host::validate_endpoint(host, port)?;
        if user.is_empty()
            || user.len() > 64
            || user.starts_with('-')
            || !user
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        {
            return Err("SSH用户名无效".into());
        }
        let pin = HostPin::new(host, port, key).await?;
        let password = match password {
            Some(password) => Some(PasswordBroker::start(password, helper).await?),
            None => None,
        };
        Ok(Self {
            host: host.into(),
            port,
            user: user.into(),
            pin,
            password,
        })
    }
    pub fn key(&self) -> &HostKey {
        &self.pin.key
    }
    pub async fn run(
        &self,
        key_path: Option<&Path>,
        bind: Option<&str>,
        remote_command: &str,
        input: &[u8],
        timeout: Duration,
    ) -> Result<Output, String> {
        let mut command = Command::new("ssh");
        command.args([
            "-T",
            "-o",
            "ConnectTimeout=10",
            "-o",
            "ConnectionAttempts=1",
            "-o",
            "ServerAliveInterval=10",
            "-o",
            "ServerAliveCountMax=2",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "CheckHostIP=no",
            "-o",
            "GlobalKnownHostsFile=none",
            "-o",
            "ClearAllForwardings=yes",
        ]);
        let path = self.pin.path().to_string_lossy().into_owned();
        #[cfg(windows)]
        let path = path.replace('\\', "/");
        command.arg("-o").arg(format!(
            "UserKnownHostsFile=\"{}\"",
            path.replace('"', "\\\"")
        ));
        let algorithm = if self.pin.key.algorithm == "ssh-rsa" {
            "rsa-sha2-512,rsa-sha2-256"
        } else {
            &self.pin.key.algorithm
        };
        command
            .arg("-o")
            .arg(format!("HostKeyAlgorithms={algorithm}"));
        if let Some(password) = &self.password {
            command.args([
                "-o",
                "BatchMode=no",
                "-o",
                "NumberOfPasswordPrompts=1",
                "-o",
                "PreferredAuthentications=password,keyboard-interactive",
                "-o",
                "PubkeyAuthentication=no",
            ]);
            password.configure(&mut command);
        } else {
            command.args([
                "-o",
                "BatchMode=yes",
                "-o",
                "PubkeyAcceptedAlgorithms=+ssh-rsa",
            ]);
            if let Some(key_path) = key_path {
                command.arg("-i").arg(key_path);
            }
        }
        if let Some(bind) = bind {
            let _: std::net::IpAddr = bind.parse().map_err(|_| "SSH绑定IP无效")?;
            command.arg("-b").arg(bind);
        }
        command
            .arg("-p")
            .arg(self.port.to_string())
            .arg(format!("{}@{}", self.user, self.host))
            .arg(remote_command);
        let mut result = run_command(command, input, timeout).await?;
        if let Some(password) = &self.password {
            password.redact(&mut result.stdout);
            password.redact(&mut result.stderr);
        }
        Ok(result)
    }
}

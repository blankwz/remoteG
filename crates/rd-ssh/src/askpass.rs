use std::{
    io::{Read, Write},
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    process::Command,
};
use zeroize::Zeroizing;

const ADDRESS: &str = "RD_SSH_ASKPASS_ADDRESS";
const TOKEN: &str = "RD_SSH_ASKPASS_TOKEN";
fn supported_prompt(prompt: &str) -> bool {
    prompt.contains("password")
        && !["new password", "current password", "retype", "passphrase"]
            .iter()
            .any(|text| prompt.contains(text))
}

pub(crate) struct PasswordBroker {
    address: SocketAddr,
    token: String,
    helper: PathBuf,
    password: std::sync::Arc<Zeroizing<String>>,
    task: tokio::task::JoinHandle<()>,
}
impl PasswordBroker {
    pub async fn start(password: String, helper: &Path) -> Result<Self, String> {
        if password.is_empty() || password.len() > 4096 || password.contains(['\n', '\r', '\0']) {
            return Err("SSH密码不能为空、超过4096字节或包含换行/NUL".into());
        }
        if !helper.is_file() {
            return Err("SSH密码辅助程序不可用".into());
        }
        let password = std::sync::Arc::new(Zeroizing::new(password));
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("启动本机密码通道失败：{e}"))?;
        let address = listener.local_addr().map_err(|e| e.to_string())?;
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let expected = token.clone();
        let secret = password.clone();
        let task = tokio::spawn(async move {
            let mut supplied = 0;
            while supplied < 16 {
                let Ok((stream, peer)) = listener.accept().await else {
                    break;
                };
                if !peer.ip().is_loopback() {
                    continue;
                }
                let mut stream = BufReader::new(stream);
                let mut request = Vec::new();
                // Bounded token read: an unauthenticated local peer cannot
                // allocate unbounded memory or indefinitely hold the listener.
                let read = tokio::time::timeout(Duration::from_millis(500), async {
                    while request.len() <= 65 {
                        let buf = stream.fill_buf().await?;
                        if buf.is_empty() {
                            break;
                        }
                        let byte = buf[0];
                        stream.consume(1);
                        request.push(byte);
                        if byte == b'\n' {
                            break;
                        }
                    }
                    std::io::Result::Ok(())
                })
                .await;
                if !matches!(read, Ok(Ok(()))) || request != format!("{expected}\n").as_bytes() {
                    continue;
                }
                supplied += 1;
                let _ = tokio::time::timeout(Duration::from_secs(2), async {
                    stream
                        .write_all(&(secret.len() as u32).to_be_bytes())
                        .await?;
                    stream.write_all(secret.as_bytes()).await?;
                    stream.shutdown().await
                })
                .await;
            }
        });
        Ok(Self {
            address,
            token,
            helper: helper.into(),
            password,
            task,
        })
    }
    pub fn configure(&self, command: &mut Command) {
        command
            .env("SSH_ASKPASS", &self.helper)
            .env("SSH_ASKPASS_REQUIRE", "force")
            .env("DISPLAY", "rd-ssh:0")
            .env("LC_ALL", "C")
            .env(ADDRESS, self.address.to_string())
            .env(TOKEN, &self.token);
    }
    pub fn redact(&self, text: &mut String) {
        *text = text.replace(self.password.as_str(), "[SSH密码已隐藏]");
    }
}
impl Drop for PasswordBroker {
    fn drop(&mut self) {
        self.task.abort();
    }
}

/// Called before GUI/runtime initialization by the main executable. `Some(code)`
/// means this invocation is an OpenSSH helper, and the caller must exit.
pub fn try_askpass_main() -> Option<i32> {
    let address = std::env::var(ADDRESS).ok()?;
    Some(
        (|| -> Result<(), ()> {
            let prompt = std::env::args().nth(1).ok_or(())?.to_ascii_lowercase();
            if !supported_prompt(&prompt)
                || std::env::var("SSH_ASKPASS_PROMPT").as_deref() == Ok("confirm")
            {
                return Err(());
            }
            let address: SocketAddr = address.parse().map_err(|_| ())?;
            if !address.ip().is_loopback() {
                return Err(());
            }
            let token = std::env::var(TOKEN).map_err(|_| ())?;
            if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(());
            }
            let mut stream =
                TcpStream::connect_timeout(&address, Duration::from_secs(2)).map_err(|_| ())?;
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .map_err(|_| ())?;
            stream
                .set_write_timeout(Some(Duration::from_secs(2)))
                .map_err(|_| ())?;
            stream
                .write_all(format!("{token}\n").as_bytes())
                .map_err(|_| ())?;
            let mut length = [0; 4];
            stream.read_exact(&mut length).map_err(|_| ())?;
            let length = u32::from_be_bytes(length) as usize;
            if !(1..=4096).contains(&length) {
                return Err(());
            }
            let mut secret = Zeroizing::new(vec![0; length]);
            stream.read_exact(&mut secret).map_err(|_| ())?;
            let mut stdout = std::io::stdout().lock();
            stdout.write_all(&secret).map_err(|_| ())?;
            stdout.write_all(b"\n").map_err(|_| ())?;
            Ok(())
        })()
        .map_or(1, |()| 0),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_answers_login_password_prompts() {
        assert!(supported_prompt("fixture@127.0.0.1's password:"));
        assert!(supported_prompt("password:"));
        for prompt in [
            "enter new password:",
            "retype new password:",
            "enter current password:",
            "enter passphrase:",
            "verification code:",
        ] {
            assert!(!supported_prompt(prompt));
        }
    }
    #[tokio::test]
    async fn rejects_unauthorized_local_requests_and_closes_after_drop() {
        let broker =
            PasswordBroker::start("private-fixture".into(), &std::env::current_exe().unwrap())
                .await
                .unwrap();
        let address = broker.address;
        let mut peer = tokio::net::TcpStream::connect(address).await.unwrap();
        peer.write_all(b"incorrect-token\n").await.unwrap();
        let mut byte = [0];
        use tokio::io::AsyncReadExt;
        assert_eq!(
            tokio::time::timeout(Duration::from_secs(1), peer.read(&mut byte))
                .await
                .unwrap()
                .unwrap(),
            0
        );
        let mut command = Command::new("ssh");
        broker.configure(&mut command);
        assert!(!format!("{command:?}").contains("private-fixture"));
        drop(broker);
        tokio::task::yield_now().await;
        assert!(tokio::net::TcpStream::connect(address).await.is_err());
    }
}

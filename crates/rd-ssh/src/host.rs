use crate::run_command;
use serde::{Deserialize, Serialize};
use std::{io::Write, path::Path, time::Duration};
use tempfile::TempPath;
use tokio::process::Command;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostKey {
    pub algorithm: String,
    pub public_key: String,
    #[serde(default)]
    pub fingerprint: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInspection {
    pub host: String,
    pub port: u16,
    /// known / new / changed. `selected` pins a single inspected algorithm.
    pub status: String,
    pub selected: HostKey,
    pub previous_fingerprints: Vec<String>,
}
pub(crate) fn validate_endpoint(host: &str, port: u16) -> Result<(), String> {
    if port == 0
        || host.is_empty()
        || host.len() > 253
        || host.starts_with('-')
        || !(host.parse::<std::net::IpAddr>().is_ok()
            || host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-')))
    {
        return Err("SSH服务器地址或端口无效".into());
    }
    Ok(())
}
fn name(host: &str, port: u16) -> String {
    if port == 22 {
        host.into()
    } else {
        format!("[{host}]:{port}")
    }
}
fn parse_keys(lines: &str) -> Vec<HostKey> {
    lines
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let first = fields.next()?;
            if first.starts_with('#') || first.starts_with('@') {
                return None;
            }
            let algorithm = fields.next()?;
            let key = fields.next()?;
            if !matches!(
                algorithm,
                "ssh-ed25519"
                    | "ecdsa-sha2-nistp256"
                    | "ecdsa-sha2-nistp384"
                    | "ecdsa-sha2-nistp521"
                    | "ssh-rsa"
            ) || key.is_empty()
                || key.len() > 16384
                || !key
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
            {
                return None;
            }
            Some(HostKey {
                algorithm: algorithm.into(),
                public_key: key.into(),
                fingerprint: String::new(),
            })
        })
        .collect()
}
async fn fingerprint(mut key: HostKey) -> Result<HostKey, String> {
    // Reparse rather than trusting any client-supplied fingerprint/algorithm.
    let keys = parse_keys(&format!("host {} {}", key.algorithm, key.public_key));
    if keys.len() != 1 || keys[0].algorithm != key.algorithm || keys[0].public_key != key.public_key
    {
        return Err("SSH主机公钥格式无效".into());
    }
    let mut command = Command::new("ssh-keygen");
    command.args(["-l", "-E", "sha256", "-f", "-"]);
    let result = run_command(
        command,
        format!("{} {}\n", key.algorithm, key.public_key).as_bytes(),
        Duration::from_secs(5),
    )
    .await?;
    if !result.success {
        return Err("SSH主机公钥无法解析".into());
    }
    let value = result
        .stdout
        .split_whitespace()
        .nth(1)
        .filter(|v| v.starts_with("SHA256:"))
        .ok_or("SSH主机指纹不可用")?;
    key.fingerprint = value.into();
    Ok(key)
}
pub struct HostPin {
    pub key: HostKey,
    file: TempPath,
}
impl HostPin {
    pub async fn new(host: &str, port: u16, key: HostKey) -> Result<Self, String> {
        validate_endpoint(host, port)?;
        let key = fingerprint(key).await?;
        let mut file = tempfile::Builder::new()
            .prefix("rd-ssh-host-")
            .tempfile()
            .map_err(|e| e.to_string())?;
        writeln!(
            file,
            "{} {} {}",
            name(host, port),
            key.algorithm,
            key.public_key
        )
        .map_err(|e| e.to_string())?;
        file.flush().map_err(|e| e.to_string())?;
        Ok(Self {
            key,
            file: file.into_temp_path(),
        })
    }
    pub fn path(&self) -> &Path {
        &self.file
    }
}
pub async fn inspect_host(
    host: &str,
    port: u16,
    known_files: &[&Path],
) -> Result<HostInspection, String> {
    validate_endpoint(host, port)?;
    let mut scan = Command::new("ssh-keyscan");
    scan.args([
        "-T",
        "5",
        "-p",
        &port.to_string(),
        "-t",
        "ed25519,ecdsa,rsa",
        host,
    ]);
    let result = run_command(scan, &[], Duration::from_secs(20)).await?;
    let scanned = parse_keys(&result.stdout);
    if scanned.is_empty() {
        return Err("未取得SSH主机公钥，请检查地址、SSH端口及服务器连通性".into());
    }
    let mut previous = Vec::new();
    let mut revoked = Vec::new();
    for path in known_files.iter().filter(|p| p.is_file()) {
        let mut command = Command::new("ssh-keygen");
        command.args(["-F", &name(host, port), "-f"]).arg(path);
        let result = run_command(command, &[], Duration::from_secs(5)).await?;
        for line in result
            .stdout
            .lines()
            .filter_map(|line| line.strip_prefix("@revoked "))
        {
            revoked.extend(parse_keys(line));
        }
        previous.extend(parse_keys(&result.stdout));
    }
    if scanned.iter().any(|candidate| {
        revoked.iter().any(|old| {
            old.algorithm == candidate.algorithm && old.public_key == candidate.public_key
        })
    }) {
        return Err("服务器SSH公钥已在known_hosts中撤销，已停止连接".into());
    }
    let matched = scanned.iter().find(|candidate| {
        previous.iter().any(|old| {
            old.algorithm == candidate.algorithm && old.public_key == candidate.public_key
        })
    });
    let status = if matched.is_some() {
        "known"
    } else if previous.is_empty() {
        "new"
    } else {
        "changed"
    };
    let selected = fingerprint(matched.unwrap_or(&scanned[0]).clone()).await?;
    let mut previous_fingerprints = Vec::new();
    for key in previous.into_iter().take(32) {
        if let Ok(key) = fingerprint(key).await {
            if !previous_fingerprints.contains(&key.fingerprint) {
                previous_fingerprints.push(key.fingerprint);
            }
        }
    }
    Ok(HostInspection {
        host: host.into(),
        port,
        status: status.into(),
        selected,
        previous_fingerprints,
    })
}
/// Only call after a successfully authenticated command under this exact pin.
pub fn remember_host(path: &Path, host: &str, port: u16, key: &HostKey) -> Result<(), String> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _lock = LOCK.lock().map_err(|_| "SSH主机记录锁不可用")?;
    validate_endpoint(host, port)?;
    let parsed = parse_keys(&format!("host {} {}", key.algorithm, key.public_key));
    if parsed.len() != 1
        || parsed[0].algorithm != key.algorithm
        || parsed[0].public_key != key.public_key
    {
        return Err("SSH主机公钥格式无效".into());
    }
    let parent = path.parent().ok_or("SSH主机记录路径无效")?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let old = match std::fs::read_to_string(path) {
        Ok(value) => value,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    if old.len() > 1024 * 1024 {
        return Err("SSH主机记录超过容量".into());
    }
    let host_name = name(host, port);
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    for line in old
        .lines()
        .filter(|line| line.split_whitespace().next() != Some(host_name.as_str()))
    {
        writeln!(temp, "{line}").map_err(|e| e.to_string())?;
    }
    writeln!(temp, "{host_name} {} {}", key.algorithm, key.public_key)
        .map_err(|e| e.to_string())?;
    temp.flush().map_err(|e| e.to_string())?;
    temp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}
